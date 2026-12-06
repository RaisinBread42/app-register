#!/usr/bin/env bash
# [127] Adds ClamAV (clamd) beside the app in the UAT container app, once, so [95] can scan CIMA evidence files on
# localhost:3310. Run by .github/workflows/deploy-uat.yml before the rollout. UAT only: never point it at PROD.
#
# With a container named $CLAMAV_CONTAINER already in the app it does nothing (and reads no secret). Otherwise it sends
# one ARM PATCH, a JSON Merge Patch (Container Apps - Update), with only `location` and
# `properties.template.containers`: the current containers as they are, plus clamav from the registry.
#
# Guard, because the PATCH must never leave UAT without its secrets:
# - Before the PATCH it records the secret names, the ingress address and port, the registries and the app container's
#   env names, and saves the secrets with their values to $SECRETS_FILE (0600). Every value is masked in the job log
#   before anything else runs. The copy is deleted when the script ends (and by the workflow's always() step).
# - After it, a secret that is gone is restored from that copy, and the run fails naming it. A changed ingress,
#   registry or env name fails the run. A secret value is never printed.
#
# Env: AZURE_SUBSCRIPTION_ID, RESOURCE_GROUP, APP_NAME, APP_CONTAINER, ACR_NAME, CLAMAV_IMAGE (repository:tag in the
# registry), CLAMAV_CONTAINER, ARM_API_VERSION (the one infra/main.bicep uses), SECRETS_FILE.
set -euo pipefail

REQUIRED_ENV=(AZURE_SUBSCRIPTION_ID RESOURCE_GROUP APP_NAME APP_CONTAINER ACR_NAME CLAMAV_IMAGE CLAMAV_CONTAINER ARM_API_VERSION SECRETS_FILE)
# ClamAV documents a 3 GiB minimum: its signatures take upwards of 1.2 GiB, and the daily reload briefly needs double.
# With the app's 0.25 / 0.5Gi the total is 1.75 vCPU / 3.5Gi, a Consumption combination (product owner, 6 Dec 2026).
CLAMAV_CPU=1.5
CLAMAV_MEMORY=3Gi
PROVISIONING_DONE=Succeeded
PROVISIONING_RUNNING=InProgress
WAIT_TRIES=60
WAIT_SECONDS=10

for name in "${REQUIRED_ENV[@]}"; do
  [ -n "${!name:-}" ] || { echo "::error::$name is not set."; exit 1; }
done
trap 'rm -f "$SECRETS_FILE"' EXIT

clamav_ref="$ACR_NAME.azurecr.io/$CLAMAV_IMAGE"
app_url="https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/$RESOURCE_GROUP/providers/Microsoft.App/containerApps/$APP_NAME?api-version=$ARM_API_VERSION"

read_app() {
  az rest --method GET --url "$app_url" -o json
}

secret_names() {
  az containerapp secret list --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" -o json | jq -c '[.[].name] | sort'
}

# What the PATCH must leave as it is, apart from the secrets: the ingress address and port, the registries and the
# app container's env names. None of it is secret. Reads the app's JSON on stdin.
settings_of() {
  jq -cS --arg app "$APP_CONTAINER" '{
    ingress: {fqdn: .properties.configuration.ingress.fqdn, targetPort: .properties.configuration.ingress.targetPort},
    registries: (.properties.configuration.registries // []),
    appEnvNames: ([.properties.template.containers[] | select(.name == $app) | .env[]?.name] | sort)
  }'
}

# Only `location` (the Update operation requires it; same value) and the containers: the current ones plus clamav.
patch_body_of() {
  jq -c --arg name "$CLAMAV_CONTAINER" --arg image "$clamav_ref" --argjson cpu "$CLAMAV_CPU" --arg memory "$CLAMAV_MEMORY" '{
    location: .location,
    properties: {template: {containers: (.properties.template.containers + [{name: $name, image: $image, resources: {cpu: $cpu, memory: $memory}}])}}
  }'
}

# The copy is written 0600 from its first byte. Then each line of each value is masked (escaped as the runner reads
# workflow commands) before anything can echo it.
save_secrets() {
  (umask 077 && az containerapp secret list --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" --show-values -o json >"$SECRETS_FILE")
  chmod 600 "$SECRETS_FILE"
  jq -r '.[] | .value // empty | split("\n")[] | select(length > 0) | "::add-mask::" + (gsub("%"; "%25") | gsub("\r"; "%0D"))' "$SECRETS_FILE"
}

# The PATCH may answer 202 and finish later: wait until the app is no longer provisioning.
wait_for_provisioning() {
  local state=""
  for _ in $(seq 1 "$WAIT_TRIES"); do
    state="$(read_app | jq -r '.properties.provisioningState')"
    [ "$state" = "$PROVISIONING_RUNNING" ] || break
    sleep "$WAIT_SECONDS"
  done
  echo "$state"
}

# Puts one secret back from the saved copy; its value goes to az as an argument, never to the log.
restore_secret() {
  local name="$1" value
  value="$(jq -r --arg name "$name" '.[] | select(.name == $name) | .value // empty' "$SECRETS_FILE")"
  [ -n "$value" ] || return 1
  az containerapp secret set --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" --secrets "$name=$value" -o none
}

app="$(read_app)"
if jq -e --arg name "$CLAMAV_CONTAINER" 'any(.properties.template.containers[]; .name == $name)' <<<"$app" >/dev/null; then
  echo "The $CLAMAV_CONTAINER container is already in $APP_NAME: nothing to add."
  exit 0
fi

save_secrets
secrets_before="$(jq -c '[.[].name] | sort' "$SECRETS_FILE")"
settings_before="$(settings_of <<<"$app")"
body="$(patch_body_of <<<"$app")"

echo "Adding $CLAMAV_CONTAINER ($clamav_ref, $CLAMAV_CPU vCPU, $CLAMAV_MEMORY) beside $APP_CONTAINER in $APP_NAME."
problems=()
if ! az rest --method PATCH --url "$app_url" --body "$body" -o none; then
  problems+=("The PATCH that adds $CLAMAV_CONTAINER was refused or failed.")
fi
state="$(wait_for_provisioning)"
[ "$state" = "$PROVISIONING_DONE" ] || problems+=("$APP_NAME ended provisioning as '$state', not $PROVISIONING_DONE.")

if secrets_after="$(secret_names)"; then
  restored=()
  for name in $(jq -rn --argjson before "$secrets_before" --argjson after "$secrets_after" '$before - $after | .[]'); do
    if restore_secret "$name"; then
      restored+=("$name")
    else
      problems+=("Secret $name is gone and could not be restored from the saved copy: restore it by hand.")
    fi
  done
  [ "${#restored[@]}" -eq 0 ] ||
    problems+=("The PATCH lost secrets; restored from the saved copy: ${restored[*]}. Check the app, then run the deploy again.")
else
  problems+=("Could not read $APP_NAME's secrets after the PATCH: check them by hand (az containerapp secret list).")
fi

settings_after="$(read_app | settings_of)" || settings_after="(could not read the app)"
[ "$settings_before" = "$settings_after" ] ||
  problems+=("The PATCH changed the ingress, registries or app env names. Before: $settings_before After: $settings_after")

if [ "${#problems[@]}" -gt 0 ]; then
  for problem in "${problems[@]}"; do echo "::error::$problem"; done
  exit 1
fi
echo "Added $CLAMAV_CONTAINER beside $APP_CONTAINER; secrets, ingress and registries are as they were."
