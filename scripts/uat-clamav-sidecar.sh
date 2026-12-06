#!/usr/bin/env bash
# [127] Puts ClamAV (clamd) beside the app in the UAT container app, so [95] can scan CIMA evidence files on
# localhost:3310. Run by .github/workflows/deploy-uat.yml before the rollout. UAT only: never point it at PROD.
#
# With $CLAMAV_CONTAINER already there on $CLAMAV_IMAGE with its environment as below it does nothing (and reads no
# secret). Without an $APP_CONTAINER container it refuses. Otherwise (no clamav yet, an older image or another
# environment) it sends one ARM PATCH, a JSON Merge Patch (Container Apps - Update), with only `location` and
# `properties.template.containers`: the current containers as they are, with clamav from the registry added or swapped in.
#
# Guard, because the PATCH must never leave UAT without its secrets or change the app:
# - Before the PATCH it saves the app container (whole), the scale, the ingress and registries, and the secrets with
#   their values to $SECRETS_FILE (0600 from its first byte; every value masked in the job log before anything else).
# - After it, the app container and scale must be exactly as saved (compared inside jq). If not, a second PATCH sends
#   the saved ones back; if they still differ, the run fails.
# - The secrets are read again with their values into a second 0600 file and compared inside jq. If any name or value
#   differs, or they cannot be read, every saved secret is set again and checked once more; the run then fails.
# - A changed ingress or registry fails the run. Messages name fields and secret names, never a value.
# - Both files are deleted when the script ends (and by the workflow's always() step).
#
# Env: AZURE_SUBSCRIPTION_ID, RESOURCE_GROUP, APP_NAME, APP_CONTAINER, ACR_NAME, CLAMAV_IMAGE (repository:tag in the
# registry), CLAMAV_CONTAINER, ARM_API_VERSION (the one infra/main.bicep uses), SECRETS_FILE.
set -euo pipefail

REQUIRED_ENV=(AZURE_SUBSCRIPTION_ID RESOURCE_GROUP APP_NAME APP_CONTAINER ACR_NAME CLAMAV_IMAGE CLAMAV_CONTAINER ARM_API_VERSION SECRETS_FILE)
# ClamAV documents a 3 GiB minimum: its signatures take upwards of 1.2 GiB, and the daily reload briefly needs double.
# With the app's 0.25 / 0.5Gi the total is 1.75 vCPU / 3.5Gi, a Consumption combination (product owner, 6 Dec 2026).
CLAMAV_CPU=1.5
CLAMAV_MEMORY=3Gi
# [142] How many times a day freshclam looks for new signatures. The clamav image runs it once a day unless told
# otherwise; 12 (every 2 hours) is freshclam's own default and within the ClamAV mirrors' limits. Keep it equal to
# freshclamChecks in infra/main.bicep.
FRESHCLAM_CHECKS=12
PROVISIONING_DONE=Succeeded
PROVISIONING_RUNNING=InProgress
WAIT_TRIES=60
WAIT_SECONDS=10
UNREADABLE="could not be read"

for name in "${REQUIRED_ENV[@]}"; do
  [ -n "${!name:-}" ] || { echo "::error::$name is not set."; exit 1; }
done
SECRETS_AFTER_FILE="$SECRETS_FILE.after"
trap 'rm -f "$SECRETS_FILE" "$SECRETS_AFTER_FILE"' EXIT

clamav_ref="$ACR_NAME.azurecr.io/$CLAMAV_IMAGE"
app_url="https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/$RESOURCE_GROUP/providers/Microsoft.App/containerApps/$APP_NAME?api-version=$ARM_API_VERSION"
problems=()

read_app() {
  az rest --method GET --url "$app_url" -o json
}

# The next three read the app's JSON on stdin. The app container as compared before and after the PATCH, or null when
# there is none: whole, except resources.ephemeralStorage, which is read-only and Azure may recompute once clamav is added.
app_container_of() {
  jq -c --arg app "$APP_CONTAINER" '[.properties.template.containers[]? | select(.name == $app) | del(.resources.ephemeralStorage)][0]'
}

scale_of() {
  jq -c '.properties.template.scale'
}

settings_of() {
  jq -cS '{ingress: (.properties.configuration.ingress | {fqdn, targetPort}), registries: (.properties.configuration.registries // [])}'
}

# The clamav container as it should be.
clamav_container() {
  jq -cn --arg name "$CLAMAV_CONTAINER" --arg image "$clamav_ref" --arg checks "$FRESHCLAM_CHECKS" --argjson cpu "$CLAMAV_CPU" --arg memory "$CLAMAV_MEMORY" \
    '{name: $name, image: $image, env: [{name: "FRESHCLAM_CHECKS", value: $checks}], resources: {cpu: $cpu, memory: $memory}}'
}

# The clamav container's image and environment (each variable's name and value only), as compared with the wanted ones;
# null when there is none.
clamav_settings_of() {
  jq -cS --arg name "$CLAMAV_CONTAINER" '[.properties.template.containers[]? | select(.name == $name) | {image, env: [(.env // [])[] | {name, value}]}][0]'
}

# Only `location` (the Update operation requires it; same value) and the containers: the current ones without any
# clamav, then clamav from the registry.
patch_body_of() {
  jq -c --arg name "$CLAMAV_CONTAINER" --argjson clamav "$(clamav_container)" '{
    location: .location,
    properties: {template: {containers: ([.properties.template.containers[] | select(.name != $name)] + [$clamav])}}
  }'
}

# The names of the top-level fields that differ between two JSON values; never a value.
changed_fields() {
  jq -rn --argjson before "$1" --argjson after "$2" \
    '[(($before // {}) | keys) + (($after // {}) | keys) | unique[] | select($before[.] != $after[.])] | join(", ")'
}

# What changed in the app container and the scale since they were saved, e.g. "app container (env)"; empty if nothing.
template_changes() {
  local now app_fields scale_fields
  now="$(read_app)" || { echo "app container and scale ($UNREADABLE)"; return; }
  app_fields="$(changed_fields "$app_before" "$(app_container_of <<<"$now")")" || app_fields="$UNREADABLE"
  scale_fields="$(changed_fields "$scale_before" "$(scale_of <<<"$now")")" || scale_fields="$UNREADABLE"
  local changes=""
  [ -z "$app_fields" ] || changes="$APP_CONTAINER container ($app_fields)"
  [ -z "$scale_fields" ] || changes="${changes:+$changes, }scale ($scale_fields)"
  echo "$changes"
}

# Writes the secrets with their values to $1, 0600 from its first byte, then masks each line of each value (escaped as
# the runner reads workflow commands). Never call it inside $(…): the masks must reach the job log.
read_secrets_to() {
  (umask 077 && az containerapp secret list --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" --show-values -o json >"$1") || return 1
  chmod 600 "$1"
  jq -r '.[] | .value // empty | split("\n")[] | select(length > 0) | "::add-mask::" + (gsub("%"; "%25") | gsub("\r"; "%0D"))' "$1"
}

# The saved secrets that are missing from $1 or hold another value there, as names. Values are compared inside jq.
secrets_differing_in() {
  jq -r --slurpfile saved "$SECRETS_FILE" '(map({key: .name, value: .value}) | from_entries) as $now
    | [$saved[0][] | .name as $name | select(($now | has($name) | not) or $now[$name] != .value) | $name] | join(", ")' "$1"
}

# Sets secrets_off to the saved secrets that are not as saved now: "" when all are, or "could not be read".
check_secrets() {
  if read_secrets_to "$SECRETS_AFTER_FILE" && secrets_off="$(secrets_differing_in "$SECRETS_AFTER_FILE")"; then
    return
  fi
  secrets_off="$UNREADABLE"
}

# Sets every saved secret again (idempotent). A value goes to az as an argument, never to the log. A secret saved
# without a value (a Key Vault reference) is left to the check that follows.
restore_secrets() {
  local name value
  for name in $(jq -r '.[].name' "$SECRETS_FILE"); do
    value="$(jq -r --arg name "$name" '.[] | select(.name == $name) | .value // empty' "$SECRETS_FILE")"
    [ -z "$value" ] || az containerapp secret set --name "$APP_NAME" --resource-group "$RESOURCE_GROUP" --secrets "$name=$value" -o none || true
  done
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

# One PATCH, then the wait. A refusal or a failed provisioning is added to the problems.
patch_app() {
  local body="$1" purpose="$2" state
  az rest --method PATCH --url "$app_url" --body "$body" -o none || problems+=("The PATCH that $purpose was refused or failed.")
  state="$(wait_for_provisioning)"
  [ "$state" = "$PROVISIONING_DONE" ] || problems+=("$APP_NAME ended provisioning as '$state', not $PROVISIONING_DONE.")
}

app="$(read_app)"
app_before="$(app_container_of <<<"$app")"
if [ "$app_before" = null ]; then
  echo "::error::$APP_NAME has no container named $APP_CONTAINER, so $CLAMAV_CONTAINER is not added beside it."
  exit 1
fi
clamav_now="$(jq -r --arg name "$CLAMAV_CONTAINER" '[.properties.template.containers[] | select(.name == $name) | .image][0] // ""' <<<"$app")"
clamav_wanted="$(clamav_container | jq -cS '{image, env: [.env[] | {name, value}]}')"
if [ "$(clamav_settings_of <<<"$app")" = "$clamav_wanted" ]; then
  echo "The $CLAMAV_CONTAINER container is already in $APP_NAME on $CLAMAV_IMAGE with FRESHCLAM_CHECKS=$FRESHCLAM_CHECKS: nothing to change."
  exit 0
fi

read_secrets_to "$SECRETS_FILE"
scale_before="$(scale_of <<<"$app")"
settings_before="$(settings_of <<<"$app")"
body="$(patch_body_of <<<"$app")"

if [ -n "$clamav_now" ]; then
  echo "Swapping $CLAMAV_CONTAINER from $clamav_now to $clamav_ref (FRESHCLAM_CHECKS=$FRESHCLAM_CHECKS) beside $APP_CONTAINER in $APP_NAME."
else
  echo "Adding $CLAMAV_CONTAINER ($clamav_ref, $CLAMAV_CPU vCPU, $CLAMAV_MEMORY, FRESHCLAM_CHECKS=$FRESHCLAM_CHECKS) beside $APP_CONTAINER in $APP_NAME."
fi
patch_app "$body" "adds $CLAMAV_CONTAINER"

changes="$(template_changes)"
if [ -n "$changes" ]; then
  echo "::warning::The PATCH changed the $changes. Sending the saved ones back."
  patch_app "$(jq -c --argjson scale "$scale_before" 'if $scale == null then . else .properties.template.scale = $scale end' <<<"$body")" \
    "puts back the $APP_CONTAINER container and scale"
  changes="$(template_changes)"
  [ -z "$changes" ] ||
    problems+=("The PATCH changed the $changes, and sending the saved ones back did not fix it. A person must check $APP_NAME in the Azure portal: Containers › $APP_CONTAINER (image, resources, environment variables) and Scale.")
fi

check_secrets
if [ -n "$secrets_off" ]; then
  first_off="$secrets_off"
  restore_secrets
  check_secrets
  if [ -z "$secrets_off" ]; then
    problems+=("Secrets were not as saved after the PATCH ($first_off). Every saved secret was set again, and they now match.")
  else
    problems+=("Secrets are still not as saved after setting them again ($secrets_off). A person must check $APP_NAME in the Azure portal: Settings › Secrets ($(jq -r '[.[].name] | join(", ")' "$SECRETS_FILE")) and Containers › $APP_CONTAINER › Environment variables.")
  fi
fi

settings_after="$(read_app | settings_of)" || settings_after=null
settings_fields="$(changed_fields "$settings_before" "$settings_after")" || settings_fields="ingress, registries"
[ -z "$settings_fields" ] ||
  problems+=("The PATCH changed the app's $settings_fields. A person must check $APP_NAME in the Azure portal: Ingress and Registries.")

if [ "${#problems[@]}" -gt 0 ]; then
  for problem in "${problems[@]}"; do echo "::error::$problem"; done
  exit 1
fi
echo "$CLAMAV_CONTAINER is beside $APP_CONTAINER on $CLAMAV_IMAGE with FRESHCLAM_CHECKS=$FRESHCLAM_CHECKS; the app container, scale, secrets, ingress and registries are as saved."
