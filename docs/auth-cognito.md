# Signing in with AWS Cognito ([82])

App Register can send people to AWS Cognito's own sign-in pages (managed login) instead of asking for a password itself. People sign up with a username, their email and a password, confirm the email with a code, and then sign in with their email (or username) and password. If an Amazon SES sender is set up, they can also sign in with a one-time code sent by email. App Register never sees a password: Cognito hands it a code, App Register exchanges the code (with PKCE) for an ID token, checks the token, and starts its own session. API keys and AI agent connections do not change.

It is **off until configured**: while `AUTH_PROVIDER` is `local` (the default), UAT signs in exactly as before.

**Who gets in ([111]):** anyone can sign up and start a free workspace. Cognito's pages create the account (sign-up is open), and only people in a workspace can use App Register:

- Existing users keep their workspaces (they are linked by verified email).
- An invitation ([81]) becomes a membership only when its invitee chooses **Join**, never by signing in alone: anyone can sign up, become an Admin of their own workspace and invite any email, so nobody is put into a stranger's workspace without their click.
- Someone invited who is in no workspace sees **You're invited** first: every open invitation, newest first, as **Join ‹workspace›** with its role and who invited them: their name and their email's domain, never the address ("As Member, invited by Morgan Admin · contoso.com"; "invited with an API key" when a key made it), and **Create your workspace** below. Cognito verified that email, so someone copying a workspace's and an Admin's names cannot copy their domain. The domain shows in ASCII, as browsers show it, so a look-alike letter (a Greek "ο" in "cοntoso.com") shows as `xn--…` instead of passing for the real one; a domain that cannot be written in ASCII shows none. That does not hold for a public mail domain (gmail.com and the like): anyone can get an address there, so a real invitation from such an address can still be copied; verified organisation domains would close that (a follow-up). With one invitation its Join is the primary action; with several, none is, so a stranger's invitation never stands out. The page reads them all from the database each time it shows: nothing about them is kept in a cookie, so however many there are and however long their names, every one is listed. They are not asked to create a workspace first. Join signs them in with Cognito once more (Cognito still knows them, so it comes straight back) carrying that invitation, and they land on its Overview. It is accepted only if it is still open and is for their verified email; otherwise the sign-in page says "That invitation is no longer open".
- Someone already in a workspace who gets invited sees **Join ‹workspace›**, with the role and who invited them (name and email domain), in the workspace switcher; joining opens that workspace.
- Inviting is rate limited too: each person sends at most 20 invitations an hour, in all their workspaces (an API key counts with its workspace's keys), counted from the invitations themselves. Past it, "Too many invitations were sent in the last hour. Please try again later."
- Someone in no workspace and with no invitation (new, or removed from every workspace) sees **Create your workspace**: "You're signed in as <email>, but you're not in any workspace yet. Start a free one: you will be its Admin." It is the same form as Create a workspace, with Sign out under it for someone waiting for an invitation. The name is checked by the same rule as the API before leaving the page. Create signs them in with Cognito once more, and only then is the workspace made: on the free plan ([83]), with them as its Admin, opening on its Overview.
- No session is given before the person has a workspace, so nobody reaches any workspace's data before then.
- A workspace name is one line of plain text, at most 80 characters, with every auth provider (control characters, line and paragraph separators are refused).
- Creating workspaces is rate limited, for sign-ups and signed-in people alike, with every auth provider: at most 10 an hour per person and 10 an hour per visitor address (an IPv6 /64 counts as one). Against bulk sign-up, someone in no workspace starts one only while everyone together made fewer than 100 in the hour; sign-ups take turns at that count, so a burst never goes past it, and people already in a workspace are never held up by it. Only workspaces actually made count: a refused name or a repeated request costs nothing. Past a limit, the sign-in page says "Too many workspaces were started in the last hour. Please try again later." The per-person and everyone counts come from the workspaces themselves, so every server shares them; the per-address count is kept in the app's memory (addresses are never stored), so a restart resets it.

With `AUTH_PROVIDER=local` none of this applies: there is no sign-up, and someone with no workspace is told to ask an Admin.

The steps below are for the product owner, who has the AWS and Azure accounts. AWS cannot be reached from the build environment, so none of this has been run yet. UAT only; never PROD.

## What the template creates

`infra/cognito/uat.yaml` (CloudFormation):

| Resource | What it is |
| --- | --- |
| User pool | Essentials tier. Sign-up with a username; email required and verified automatically by code; the verified email also signs in (an alias). Password policy: at least 12 characters with upper case, lower case and a number (the same minimum App Register uses). Choice-based sign-in: password, plus one-time code by email when an SES sender is given. Deletion protection on; CloudFormation keeps the pool if the stack is deleted. |
| Domain | A Cognito prefix domain, `https://<prefix>.auth.<region>.amazoncognito.com`, with managed login (version 2). |
| App client | Public (no secret): authorization code with PKCE; scopes `openid email profile`; callback `<AppUrl>/auth/callback`; sign-out URL `<AppUrl>/sign-in`; flows `ALLOW_USER_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH`. |
| Managed login branding | Cognito's default style for the app client. Without one, an app client made outside the console has no managed login pages. |

Outputs: `Region`, `UserPoolId`, `ClientId`, `Domain` (a host name) and `OneTimeCodeByEmail`.

### What Cognito cannot do as asked

- **One-time code by email needs Amazon SES.** Cognito sends one-time sign-in codes by email only from your own SES sender (`EmailSendingAccount: DEVELOPER`), and only on Essentials or Plus. Without an SES sender, the template offers password sign-in only. Sign-up confirmation codes still go out from Cognito's own sender, which has a small daily quota.
- **SES starts in a sandbox.** Until the AWS account is moved out of the SES sandbox in that region, SES only delivers to addresses you have verified in SES. For a UAT trial, verify each tester's address; for real use, ask AWS for production access (step 2).
- **Email sign-in works once the email is verified.** With a username and an email alias, Cognito only accepts the email for sign-in after it has been confirmed. Sign-up confirms it, so this matches the requirement.
- **PKCE is not enforced by Cognito.** The Cognito documentation we checked describes no app-client setting that makes PKCE mandatory. App Register always sends it, and also checks `state` and `nonce`.

## Before you start

- The AWS CLI v2, signed in to the AWS account, with rights to create Cognito user pools and CloudFormation stacks (and, for step 2, SES identities and `iam:CreateServiceLinkedRole`: Cognito creates a service-linked role to send through SES).
- The Azure CLI, signed in, with rights on `rg-app-register-uat`.
- Pick an AWS region for the pool (for example `us-east-1`) and use it in every command.
- Pick a domain prefix that is unique in that region, with lowercase letters, numbers and hyphens, and not containing `aws`, `amazon` or `cognito`, for example `app-register-uat-obsidian`.

## Steps

### 1. Deploy the template

From the repository root:

```bash
aws cloudformation deploy --region us-east-1 --stack-name app-register-uat-cognito --template-file infra/cognito/uat.yaml --parameter-overrides DomainPrefix=app-register-uat-obsidian
```

Then read the outputs:

```bash
aws cloudformation describe-stacks --region us-east-1 --stack-name app-register-uat-cognito --query "Stacks[0].Outputs" --output table
```

**Check:**

- The deploy ends with `Successfully created/updated stack`.
- The outputs list `Region`, `UserPoolId`, `ClientId` and `Domain`.
- After about a minute, this opens Cognito's sign-in page (put in your `Domain` and `ClientId`):
  `https://<Domain>/oauth2/authorize?response_type=code&client_id=<ClientId>&redirect_uri=https://appreg-uat.salmongrass-5614a0a0.centralus.azurecontainerapps.io/auth/callback&scope=openid+email+profile`
  It must not say `redirect_mismatch`. Do not sign in yet.

### 2. Optional: one-time code by email (SES)

Skip this step if password sign-in is enough for now.

1. Verify a sender address in SES, in the same region as the pool:

   ```bash
   aws sesv2 create-email-identity --region us-east-1 --email-identity sign-in@your-domain.example
   ```

   Open the email AWS sends to that address and select the link.

2. **Check:** `aws sesv2 get-email-identity --region us-east-1 --email-identity sign-in@your-domain.example --query VerifiedForSendingStatus` answers `true`.

3. While the account is in the SES sandbox, verify each tester's own address the same way. To send to anyone, request production access in the SES console (Account dashboard › Request production access). **Check:** `aws sesv2 get-account --region us-east-1 --query ProductionAccessEnabled` answers `true` when it is granted.

4. Deploy the template again with the sender (your account id in the ARN):

   ```bash
   aws cloudformation deploy --region us-east-1 --stack-name app-register-uat-cognito --template-file infra/cognito/uat.yaml --parameter-overrides DomainPrefix=app-register-uat-obsidian SesIdentityArn=arn:aws:ses:us-east-1:<account-id>:identity/sign-in@your-domain.example
   ```

   **Check:** the `OneTimeCodeByEmail` output reads `yes`, and the sign-in page from step 1 now offers a choice of a code by email.

### 3. Put the outputs into UAT's settings

UAT's settings come from `infra/main.bicep`. It now takes `authProvider` (`local` by default) and the four Cognito values. Apply it with the outputs, keeping `authProvider=local` for now, so nothing changes for anyone yet.

The template also takes UAT's secrets. Pass **exactly the values in use today** (from your password manager or the Azure portal): a different `postgresPassword` changes the database password, and an empty `credentialsKey` or `uiApiKey` removes it from the app or the daily job. Keep the running image:

```bash
image="$(az containerapp show --name appreg-uat --resource-group rg-app-register-uat --query "properties.template.containers[0].image" -o tsv)"
az deployment group create --resource-group rg-app-register-uat --template-file infra/main.bicep --parameters image="$image" postgresPassword='<current>' uiApiKey='<current>' credentialsKey='<current>' authProvider=local cognitoRegion=us-east-1 cognitoUserPoolId='<UserPoolId>' cognitoClientId='<ClientId>' cognitoDomain='<Domain>'
```

**Check:**

- `az containerapp show --name appreg-uat --resource-group rg-app-register-uat --query "properties.template.containers[0].env[].name" -o tsv` lists `AUTH_PROVIDER`, `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` and `COGNITO_DOMAIN`, as well as `CREDENTIALS_KEY`. [111] With Cognito sign-in `CREDENTIALS_KEY` must be set: it also seals the sign-in page's short reference to someone in no workspace. Without it, that person is told signing in is not set up yet.
- UAT still shows the email and password sign-in, and you can sign in as before.

### 4. Switch sign-in to Cognito

Run the same command as in step 3 with `authProvider=cognito`.

Or, without re-applying the template (no secrets needed), set the five values on the app container only:

```bash
az containerapp update --name appreg-uat --resource-group rg-app-register-uat --container-name app --set-env-vars AUTH_PROVIDER=cognito COGNITO_REGION=us-east-1 COGNITO_USER_POOL_ID='<UserPoolId>' COGNITO_CLIENT_ID='<ClientId>' COGNITO_DOMAIN='<Domain>'
```

The Deploy UAT workflow keeps them (it only changes the image), but the next apply of `infra/main.bicep` replaces them with its parameters: pass `authProvider=cognito` and the four Cognito values every time, or UAT goes back to password sign-in.

**UAT today (6 Dec 2026):** switched with this command, so the template has not been applied with the Cognito values yet.

**Check:**

- `/sign-in` shows one button, **Sign in or create an account**.
- Password sign-in is off: `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://appreg-uat.salmongrass-5614a0a0.centralus.azurecontainerapps.io/api/sessions -H 'content-type: application/json' -d '{}'` answers `404`.
- The app's log (Log Analytics) has no line `Cognito sign-in is not configured`. If it has one, it names the setting that is missing or wrong; fix that and apply again.

### 5. Sign in and confirm existing users are linked

1. On UAT, choose **Sign in or create an account**, then **Create an account** on Cognito's page. Use a username, **the same email your App Register account has**, and a password. Enter the code Cognito emails you.
2. **Check:** you land in your own workspace, with your applications, as the same user (Settings › Users shows you once, with your role).
3. **Check:** Governance › History shows that you linked your AWS Cognito sign-in.
4. Ask each colleague to do the same with the email App Register already has for them. Someone whose email App Register does not know gets a new account: with a pending invitation ([81]) they see **You're invited** and join it with **Join**; with none, they see **Create your workspace** ([111]). **Check** this once with an address that has no invitation: name a workspace, select **Create**, and you land on its Overview as its Admin, on the free plan.
5. **Check sign-out:** account menu › Sign out returns to `/sign-in`, and **Sign in or create an account** asks for your email or username again (the Cognito session ended too).

## Rolling back

Rolling back is for emergencies. Run the step 3 command again with `authProvider=local` (keep the Cognito values; they do nothing while it is `local`). For a quicker switch that the next template apply overwrites:

```bash
az containerapp update --name appreg-uat --resource-group rg-app-register-uat --set-env-vars AUTH_PROVIDER=local
```

**Check:** `/sign-in` shows the email and password form again.

- People who had an App Register password before keep it: linking never changes it. (Their sessions opened with it ended when they first signed in with Cognito.)
- People who signed up through Cognito have no App Register password, so they cannot sign in with local sign-in until Cognito is switched back on. Workspaces they started ([111]) stay as they are until then.
- Nothing is deleted: the user pool stays (deletion protection), and the database change is additive (`users.auth_subject`, `auth_issuer`, `email_verified_at`).

## How it works (for reviewers)

- `GET /auth/sign-in` makes a PKCE verifier, `state` and `nonce`, keeps them with the page to return to in a short-lived httpOnly cookie scoped to `/auth/callback`, and sends the browser to `/oauth2/authorize` (S256).
- `GET /auth/callback` reads that cookie once (and deletes it), checks `state`, and calls `POST /api/sessions/cognito`, which exchanges the code at `/oauth2/token` and verifies the ID token with Node's crypto: RS256 only, a key from the pool's JWKS (cached; fetched again for an unknown `kid`), issuer, audience (the client id), `token_use` = `id`, expiry and issue time (60 seconds of clock skew), the nonce, and `email_verified` = true.
- The person is matched by Cognito subject in this pool (their App Register email then follows Cognito's verified one, unless another account has it: that is refused, with an audit event). Otherwise they are linked by verified email, plain ASCII only; an account linked to another user of the same pool is never taken over, one linked to a replaced pool is re-linked, and linking ends the account's earlier sessions. Otherwise a new user is created. Signing in accepts no invitation ([111]); with no workspace there is no session (a 403 with code `no-workspace`, the email, the open invitations and a sealed reference to the person). The callback keeps only that reference, for 5 minutes, in an httpOnly cookie scoped to `/sign-in`: their user id and when it ends, sealed with `CREDENTIALS_KEY` (AES-256-GCM, as source tokens are), so it cannot be read, made or changed without the server's key. Each time the sign-in page shows, it sends the reference to `POST /api/sessions/cognito/invitations` and lists the email and every open invitation the API answers. A changed, made-up or ended reference is a 401, and so is one whose person has since joined or started a workspace; the page then asks them to sign in again. Sign-out deletes the reference's cookie (Sign out on **You're invited** too), and so does any sign-in that gives a session, so the next person at that browser never sees someone else's email or invitations. Without `CREDENTIALS_KEY` no reference can be made, so someone in no workspace is told that signing in with Cognito is not set up yet (logged as an error), rather than being shown a page that could hide an invitation. **Join** keeps the invitation id, and **Create your workspace** the name, in the flow cookie with a fresh `state`, `nonce` and verifier and goes to `/oauth2/authorize` again; the callback sends it as `invitationId` or `workspaceName`. The API, in the same transaction as the sign-in and with the person proved again by a new ID token, accepts only that invitation if it is still open and for their verified email (else a 403 with code `invitation-closed`), or makes the workspace only when they are still in no workspace, within the rate limit (`visitorAddress()`: the last X-Forwarded-For entry; 429 with Retry-After). Someone with a session joins with `POST /api/invitations/:id/accept` (the same checks; `GET /api/invitations` lists theirs). A sign-in under way when the flow cookie's format changed (this release) does not finish: the person signs in again. The session starts in their starting workspace. Each link is an audit event in each of the person's workspaces; a sign-up (`user.signed_up`) is one in the first workspace the person enters themselves, by Join or Create, in the same transaction, whether that is in the sign-in that made their account or a later one: once per person, and only for an account a Cognito sign-in made (not one an Admin added that Cognito later linked by email).
- Sign-out always ends at Cognito's `/logout` (which ends Cognito's session and returns to `/sign-in`), even when App Register's session had already ended.

## Sources checked (1 December 2026)

- [AWS::Cognito::UserPool](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpool.html), [PasswordPolicy](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-cognito-userpool-passwordpolicy.html), [UserPoolDomain](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpooldomain.html), [UserPoolClient](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpoolclient.html), [ManagedLoginBranding](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-managedloginbranding.html)
- [Email settings (OTP needs Essentials and SES)](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html), [Authentication flows (passwordless)](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-authentication-flow-methods.html), [Choice-based sign-in](https://docs.aws.amazon.com/cognito/latest/developerguide/authentication-flows-selection-sdk.html)
- [User attributes and aliases](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html), [Managed login](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-managed-login.html), [Prefix domain](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-assign-domain-prefix.html)
- [Token endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/token-endpoint.html), [PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html), [Logout endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/logout-endpoint.html), [Verifying JWTs](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html)
