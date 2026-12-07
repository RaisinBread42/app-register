/** Shared constants — no magic strings for compared/repeated literals. */

export const PRODUCT_NAME = 'App Register';

export const PRODUCT_TAGLINE =
  'Know what your applications depend on — and what needs attention.';

/** Primary navigation (spec §4, ADR 0003): Overview, Applications, Notices; Settings at the bottom. */
export const ROUTES = {
  /** [59] Where a user approves an AI agent's request (`?code=`). */
  connectAgent: '/connect',
  /** [59] The guide an AI agent follows to connect and help fill in the register, as a Markdown download. */
  agentGuide: '/applications/agent-guide',
  home: '/',
  applications: '/applications',
  notices: '/notices',
  governance: '/governance',
  /** [50] What changed across the portfolio, and who did it. */
  governanceHistory: '/governance/history',
  /** [51] The board as a PDF for the chosen period (`?period=`, or custom `from` and `to`). */
  governanceReport: '/governance/report',
  /** [45] The portfolio report as a CSV download. */
  governancePortfolio: '/governance/portfolio',
  /** [39] The applications as a CSV file to save. */
  applicationsExport: '/applications/export',
  /** [41] Every record of the workspace as a ZIP of CSV files to save. */
  workspaceExport: '/settings/export',
  /** [38] Whether the workspace holds demo data, read by the Demo banner on each page change. */
  demoState: '/demo-state',
  settings: '/settings',
  /** [79] A person's page in Settings › People: what they own, back up and have access to, and the leaver checklist (`/settings/people/:id`). */
  settingsPeople: '/settings/people',
  /** [37] Signing in, and the first-run setup that creates the first Admin. Outside the signed-in shell. */
  signIn: '/sign-in',
  setup: '/setup',
  /** [82] Starts sign-in with AWS Cognito's managed login (`?next=`), and where Cognito sends the browser back. */
  cognitoSignIn: '/auth/sign-in',
  authCallback: '/auth/callback',
  /** [81] Create a workspace, from the top bar's switcher. */
  workspaceNew: '/workspaces/new',
  /** [85] New this week: proposals to decide, facts recorded automatically, notices resolved by a deploy. */
  changes: '/changes',
  /** [91] The free public stack check (no sign-in), a stored result (`/check/r/:token`), and keeping one (`?result=`, signed in). */
  check: '/check',
  checkResult: '/check/r',
  checkKeep: '/check/keep',
  /** [83] What the free and the paid plan include, and how to upgrade. */
  pricing: '/pricing',
  /** [90] A public, read-only summary of a workspace (`/share/:token`): open without a session, for that path only. */
  share: '/share',
  /** [84] "Where are your apps?": connect the sources, then review what they found and add it in one go. */
  getStarted: '/get-started',
  getStartedReview: '/get-started/review',
  /** [93] Governance › CIMA: the legal entities the person can see; each entity's tabs are under `/governance/cima/:id`. */
  governanceCima: '/governance/cima',
} as const;
/** [37] UI paths anyone may open without a session. [82] And the two steps of signing in with Cognito. */
export const PUBLIC_UI_ROUTES: readonly string[] = [ROUTES.signIn, ROUTES.setup, ROUTES.cognitoSignIn, ROUTES.authCallback];

/** Sections of Settings, chosen with `?section=`. Sources and People live here (ADR 0003). */
export const SETTINGS_SECTION = {
  sources: 'sources',
  people: 'people',
  apiKeys: 'api-keys',
  /** [59] The AI agents connected to someone's account; every user sees their own. */
  agents: 'ai-agents',
  scoring: 'scoring',
  notifications: 'notifications',
  users: 'users',
  /** [41] Export everything, and the retention policy (Admin only). */
  data: 'data',
  /** [81] The workspace's name, its members and pending invitations (Admin only). */
  workspace: 'workspace',
  /** [90] Read-only share links to the workspace summary (Admin only). */
  sharing: 'sharing',
} as const;
export const SETTINGS_SECTIONS = Object.values(SETTINGS_SECTION);
/** [37] The Settings sections a Member sees; Admins see them all. */
export const MEMBER_SETTINGS_SECTIONS: readonly SettingsSection[] = [SETTINGS_SECTION.sources, SETTINGS_SECTION.people, SETTINGS_SECTION.agents];
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** [121] Settings › Notifications › Delivery history: the reminder deliveries or the weekly digests. */
export const DELIVERY_HISTORY_TAB = {reminders: 'reminders', digests: 'digests'} as const;
export type DeliveryHistoryTab = (typeof DELIVERY_HISTORY_TAB)[keyof typeof DELIVERY_HISTORY_TAB];

export function settingsRoute(section: SettingsSection): string {
  return `${ROUTES.settings}?${new URLSearchParams({[UI_QUERY.section]: section})}`;
}

/** `/applications/:id` and `/applications/:id/edit`; the id is encoded so it can never leave its path segment. */
export function appRoute(id: string): string {
  return `${ROUTES.applications}/${encodeURIComponent(id)}`;
}
export function editAppRoute(id: string): string {
  return `${appRoute(id)}/edit`;
}
/** [80] The app's stored icon, through the signed-in UI; `version` (its fetch time) makes a new icon a new URL. */
export function appIconRoute(id: string, version: string): string {
  return `${appRoute(id)}/icon?${new URLSearchParams({[ICON_VERSION_QUERY]: version})}`;
}
export function appTabRoute(id: string, tab: AppTab): string {
  return `${appRoute(id)}?${new URLSearchParams({[UI_QUERY.tab]: tab})}`;
}

/** [79] `/settings/people/:id`; the id is encoded so it can never leave its path segment. */
export function personRoute(id: string): string {
  return `${ROUTES.settingsPeople}/${encodeURIComponent(id)}`;
}

/** Query parameters the UI pages read. */
export const UI_QUERY = {
  tab: 'tab',
  /** [37] Where sign-in returns to: a path on this site. */
  next: 'next',
  /** [82] Why signing in with Cognito did not work: one of SIGN_IN_ERROR, shown in words on the sign-in page. */
  signInError: 'error',
  /** [59] The code an AI agent shows its user, on the approval page. */
  code: 'code',
  /** Search text the topbar hands to the applications list. */
  search: 'q',
  /** [91] The stack check result to keep watching (its token). */
  result: 'result',
  /** `?add=1` opens the add-application dialog on the applications list. */
  add: 'add',
  /** Applications list filters and sort, kept in the URL so Back and shared links restore them. */
  kind: 'kind',
  criticality: 'criticality',
  owner: 'owner',
  health: 'health',
  /** `?open_notices=1` keeps only applications with an open notice. */
  openNotices: 'open_notices',
  /** `?state=archived` shows the archived applications, each with Unarchive. */
  state: 'state',
  /** [69] `?attention=1` keeps only the applications that need attention (the list's first view). */
  needsAttention: 'attention',
  sort: 'sort',
  /** Which Settings section is open. */
  section: 'section',
  /** Notices inbox: filters, grouping and the open notice (a match id). */
  status: 'status',
  severity: 'severity',
  category: 'category',
  app: 'app',
  group: 'group',
  notice: 'notice',
  /** [50] Governance history filters (with `app` and `owner`) and the page to start from. */
  period: 'period',
  from: 'from',
  to: 'to',
  change: 'change',
  before: 'before',
  /** [85] `?all=1` on New this week lists every recorded change, not just the latest. */
  all: 'all',
} as const;
export const UI_QUERY_ON = '1';

/** [144] Choices one browser remembers (localStorage keys): never sent to the server. */
export const UI_STORAGE_KEY = {
  /** Whether an application page's "Open notices" section is collapsed, for every application. */
  openNoticesCollapsed: 'app-register:open-notices-collapsed',
  /** [160] Whether an application page's "Score history" section is collapsed, for every application. */
  scoreHistoryCollapsed: 'app-register:score-history-collapsed',
} as const;
export type UiStorageKey = (typeof UI_STORAGE_KEY)[keyof typeof UI_STORAGE_KEY];
/** [144] What a collapsible section's stored choice holds; anything else reads as expanded. */
export const SECTION_STATE = {collapsed: 'collapsed', expanded: 'expanded'} as const;

/** Tabs on the application detail page. [77] No Overview tab: Dependencies opens first, and `?tab=overview` falls back to it. */
export const APP_TAB = {
  dependencies: 'dependencies',
  hosting: 'hosting',
  licence: 'licence',
  /** [44] What the app depends on, and what depends on it. */
  relationships: 'relationships',
  /** [79] The people who have access to the app, and the access removed. */
  access: 'access',
  /** [128] The app's deploy reports, newest first, and what each changed. */
  deploys: 'deploys',
  activity: 'activity',
} as const;
export const APP_TABS = Object.values(APP_TAB);
export type AppTab = (typeof APP_TABS)[number];

/** [119] The edit application form's sections, as in-page anchors that "On this page" links to. */
export const APP_FORM_SECTION = {
  identity: 'identity-and-ownership',
  licence: 'licence-and-dates',
  runtime: 'runtime',
} as const;
export type AppFormSection = (typeof APP_FORM_SECTION)[keyof typeof APP_FORM_SECTION];

/** Health filter of the applications list. */
export const APP_HEALTH_FILTER = {
  /** Any score below healthy, or resting on out-of-date data. */
  attention: 'attention',
  /** Of those, the critical ones, and the ones whose score rests on out-of-date data. */
  critical: 'critical',
  stale: 'stale',
  healthy: 'healthy',
  /** Nothing recorded to check, so no score: never counted as healthy. */
  notMonitored: 'not_monitored',
} as const;
export const APP_HEALTH_FILTERS = Object.values(APP_HEALTH_FILTER);

/** Which apps `GET /api/apps?state=` lists: active ones (the default) or archived ones. */
export const APP_STATE = {active: 'active', archived: 'archived'} as const;
export const APP_STATES = Object.values(APP_STATE);
export type AppState = (typeof APP_STATES)[number];

/**
 * [69] The applications list's groups, in their order: needs attention (an open issue, an overdue deadline, a low or
 * stale score, a failed check); nothing checked yet, which is never ranked below healthy ([23]); then healthy, the quiet ones.
 */
export const APP_GROUP = {attention: 'attention', notMonitored: 'not_monitored', good: 'good'} as const;
export const APP_GROUPS = Object.values(APP_GROUP);
export type AppGroup = (typeof APP_GROUPS)[number];

/** [69] The applications list's view switch. */
export const APP_LIST_TAB = {attention: 'attention', all: 'all', notMonitored: 'not_monitored', archived: 'archived'} as const;
export type AppListTab = (typeof APP_LIST_TAB)[keyof typeof APP_LIST_TAB];

/** Sort orders of the applications list (sorted in the browser over the loaded apps). `attention` is the default. */
export const APP_LIST_SORT = {
  attention: 'attention',
  name: 'name',
  health: 'health',
  deadline: 'deadline',
} as const;
export const APP_LIST_SORTS = Object.values(APP_LIST_SORT);
export type AppListSort = (typeof APP_LIST_SORTS)[number];


/** Environment variables the UI server reads. Never exposed to the browser. */
export const ENV = {
  /** Base URL the UI server uses to call `${APP_URL}/api/*` (often loopback in UAT). */
  appUrl: 'APP_URL',
  /**
   * Public base URL for links in outbound email. Falls back to `APP_URL` when unset
   * (local/dev). UAT sets this to the ingress URL so mail never points at localhost.
   */
  appPublicUrl: 'APP_PUBLIC_URL',
  /** An unrestricted bearer key for scripts and the daily job (`npm run api-key:create -- "Jobs"`). The UI acts with each user's session instead ([37]). */
  apiKey: 'APP_REGISTER_API_KEY',
  /** [37] The old shared UI password: now only asked for by the first-run setup, before any user exists. Remove it once the first Admin has signed in. */
  uiPassword: 'UI_PASSWORD',
  /** From-address for notice-deadline alert emails. */
  emailFrom: 'EMAIL_FROM',
  /** Email backend: sink in tests and early UAT, or a real provider id later. */
  emailProvider: 'EMAIL_PROVIDER',
  /** [42] 32 random bytes (base64) that encrypt source tokens at rest (D11). Without it no token can be added. */
  credentialsKey: 'CREDENTIALS_KEY',
  /** [82] How people sign in: `local` (email and password, the default) or `cognito` (AWS Cognito managed login). */
  authProvider: 'AUTH_PROVIDER',
  /** [82] The Cognito user pool's region and id, the public app client's id (no secret), and the managed-login domain (a host name). */
  cognitoRegion: 'COGNITO_REGION',
  cognitoUserPoolId: 'COGNITO_USER_POOL_ID',
  cognitoClientId: 'COGNITO_CLIENT_ID',
  cognitoDomain: 'COGNITO_DOMAIN',
  /** [83] Where "Contact us to upgrade" on the pricing page writes to: a team mailbox, never a person's own email. */
  upgradeContactEmail: 'UPGRADE_CONTACT_EMAIL',
  /**
   * [95] C5: where clamd (ClamAV) listens, as host:port (`localhost:3310` beside the app). Unset: no scanner, so every
   * evidence file waits for its scan and cannot be downloaded.
   */
  clamavAddress: 'CLAMAV_ADDRESS',
  /** Set by Next.js: which runtime runs the code (`nodejs` or `edge`). */
  nextRuntime: 'NEXT_RUNTIME',
} as const;

/** [142] NEXT_RUNTIME's value on the Node.js server, where clamd can be reached over TCP. */
export const NODE_RUNTIME = 'nodejs';

/** [82] How people sign in. Anything but `cognito` is the local email and password ([37]). */
export const AUTH_PROVIDER = {local: 'local', cognito: 'cognito'} as const;
export type AuthProvider = (typeof AUTH_PROVIDER)[keyof typeof AUTH_PROVIDER];

/**
 * [82] Signing in with AWS Cognito managed login: OAuth 2.0 authorization code with PKCE (S256), `state` and `nonce`.
 * The verifier, state, nonce and the page to return to wait in a short-lived httpOnly cookie scoped to the callback.
 */
export const COGNITO_FLOW_COOKIE = 'app_register_cognito_flow';
export const COGNITO_FLOW_MINUTES = 10;
/**
 * [82][111] Who signed in with Cognito but is in no workspace yet, for a few minutes: a sealed reference (their user id
 * and when it ends), so the sign-in page asks the API for their email and every open invitation each time it renders.
 * No invitation and no email in any cookie.
 */
export const COGNITO_SIGN_IN_REFERENCE_COOKIE = 'app_register_sign_in_reference';
export const COGNITO_SIGNED_IN_AS_MINUTES = 5;
/** [111] What a sign-in reference is for, sealed inside it, so nothing else sealed with the same key reads as one. */
export const SIGN_IN_REFERENCE_PURPOSE = 'cognito-sign-in-reference';
export const COGNITO_SCOPES = 'openid email profile';
export const COGNITO_RESPONSE_TYPE = 'code';
export const COGNITO_GRANT_TYPE = 'authorization_code';
export const COGNITO_CODE_CHALLENGE_METHOD = 'S256';
/** Cognito's managed-login and token paths, on the domain; the JWKS path on the issuer. */
export const COGNITO_PATH = {authorize: '/oauth2/authorize', token: '/oauth2/token', logout: '/logout', jwks: '/.well-known/jwks.json'} as const;
/** The query parameters Cognito reads and answers with. */
export const OAUTH_PARAM = {
  responseType: 'response_type',
  clientId: 'client_id',
  redirectUri: 'redirect_uri',
  scope: 'scope',
  state: 'state',
  nonce: 'nonce',
  codeChallenge: 'code_challenge',
  codeChallengeMethod: 'code_challenge_method',
  grantType: 'grant_type',
  code: 'code',
  codeVerifier: 'code_verifier',
  logoutUri: 'logout_uri',
  error: 'error',
} as const;
/** The only signature accepted on an ID token (Cognito signs with RS256); `none` and HS* are refused. */
export const JWT_ALGORITHM_RS256 = 'RS256';
export const JWK_KEY_TYPE_RSA = 'RSA';
/** A JWK's `use` for a signing key; a key marked for anything else never verifies a token. */
export const JWK_USE_SIGNATURE = 'sig';
export const ID_TOKEN_USE = 'id';
/** How far a token's `exp` and `iat` may be off from this server's clock. */
export const TOKEN_CLOCK_SKEW_SECONDS = 60;
/** Random bytes in each of the verifier, state and nonce. */
export const COGNITO_RANDOM_BYTES = 32;
export const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';
/**
 * [82] Why signing in with Cognito did not work, as `?error=` on the sign-in page (the words are on that page), and as
 * the API's `code` on a 403: an unverified email, an account linked to a different sign-in, an email that belongs to
 * another account, or a person in no workspace yet ([111]: they can start their own). [111] Too many workspaces were
 * started from one address or by one person in the last hour (the API's 429).
 */
export const SIGN_IN_ERROR = {
  notConfigured: 'not-configured',
  failed: 'failed',
  expired: 'expired',
  unverifiedEmail: 'unverified-email',
  linkedElsewhere: 'linked-elsewhere',
  emailTaken: 'email-taken',
  noWorkspace: 'no-workspace',
  tooManyWorkspaces: 'too-many-workspaces',
  invitationClosed: 'invitation-closed',
} as const;
export const SIGN_IN_ERRORS = Object.values(SIGN_IN_ERROR);
export type SignInError = (typeof SIGN_IN_ERRORS)[number];
/**
 * [82] Stored as the password hash of a user who signs in with Cognito: not a scrypt hash, so no password ever matches it
 * (`verifyPassword` refuses any other scheme). The column stays NOT NULL; nothing is narrowed.
 */
export const EXTERNAL_SIGN_IN_PASSWORD_HASH = 'external-sign-in';

/** Backends the email port can use. Start with a test sink; real providers come later. */
export const EMAIL_PROVIDER = {
  sink: 'sink',
} as const;
export const EMAIL_PROVIDERS = Object.values(EMAIL_PROVIDER);
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

/** Every JSON API path starts with this; the UI's Basic auth never applies to it. */
export const API_PATH_PREFIX = '/api';

/** JSON API collections the UI's API client calls (item paths add `/:id`). */
export const API_ROUTES = {
  /** [37] `POST` signs in (email and password → a session token); `GET /current` says who is signed in; `DELETE /current` signs out. */
  sessions: `${API_PATH_PREFIX}/sessions`,
  /** [37] `GET` says whether the first Admin still has to be created; `POST` creates it. */
  setup: `${API_PATH_PREFIX}/setup`,
  /** [91] `POST` (no token) runs the free stack check; `GET /:token` reads a result; `POST /:token/application` keeps watching it. */
  stackChecks: `${API_PATH_PREFIX}/stack-checks`,
  /** [82] `POST` (no token) finishes signing in with Cognito: the code, its PKCE verifier and the nonce → a session. */
  cognitoSessions: `${API_PATH_PREFIX}/sessions/cognito`,
  /** [111] `POST` (no token) with the sign-in reference: the email and open invitations of someone in no workspace yet. */
  cognitoSignInInvitations: `${API_PATH_PREFIX}/sessions/cognito/invitations`,
  /** [37] The workspace's users and their roles (Admin only). */
  users: `${API_PATH_PREFIX}/users`,
  apps: `${API_PATH_PREFIX}/apps`,
  people: `${API_PATH_PREFIX}/people`,
  noticeAlerts: `${API_PATH_PREFIX}/notice-alerts`,
  apiKeys: `${API_PATH_PREFIX}/api-keys`,
  /**
   * [59] `POST` (no token) starts an AI agent's request; `…/token` (no token) is where the agent picks up its session
   * once approved; `GET …/requests/:code`, `POST …/requests/:code/decision` let a signed-in user see and answer it;
   * `GET` lists active agent sessions and `DELETE …/:id` revokes one.
   */
  agentConnections: `${API_PATH_PREFIX}/agent-connections`,
  monitoringSources: `${API_PATH_PREFIX}/settings/monitoring-sources`,
  scoringSettings: `${API_PATH_PREFIX}/settings/scoring`,
  /** [46] Whether long notices get a generated, extractive summary (off by default; Admin only to change). */
  noticeSummarySettings: `${API_PATH_PREFIX}/settings/notice-summaries`,
  notificationSettings: `${API_PATH_PREFIX}/settings/notifications`,
  notices: `${API_PATH_PREFIX}/notices`,
  noticeMatches: `${API_PATH_PREFIX}/notice-matches`,
  auditEvents: `${API_PATH_PREFIX}/audit-events`,
  /** [39] CSV import (a dry run, then the commit) and export of the applications. */
  appsImportDryRun: `${API_PATH_PREFIX}/apps/import/dry-run`,
  appsImport: `${API_PATH_PREFIX}/apps/import`,
  appsExport: `${API_PATH_PREFIX}/apps/export`,
  /** [45] The portfolio report: every active application's score, coverage, scoring version and open notices, as CSV. */
  portfolioReport: `${API_PATH_PREFIX}/reports/portfolio`,
  /** [50] What changed across the portfolio over a period, a page at a time. */
  governanceHistory: `${API_PATH_PREFIX}/governance/history`,
  /** [38] The first-run checklist and whether the workspace holds demo data; `/dismiss` hides the checklist. */
  onboarding: `${API_PATH_PREFIX}/onboarding`,
  onboardingDismiss: `${API_PATH_PREFIX}/onboarding/dismiss`,
  /** [38] `POST` loads the demo data into an empty workspace, `DELETE` removes it (Admin only). */
  demoData: `${API_PATH_PREFIX}/demo-data`,
  /** [40] Who gets the weekly digest, whether it is sent, and in which time zone its weeks run (Admin only). */
  digestSettings: `${API_PATH_PREFIX}/settings/digest`,
  /** [40] `POST /dry-run` lists what the next run would send; `POST /send` is the daily job's sender. */
  digests: `${API_PATH_PREFIX}/digests`,
  /** [41] Every record of the workspace as a ZIP of CSV files (Admin only). */
  workspaceExport: `${API_PATH_PREFIX}/workspace/export`,
  /** [41] Removes deliveries older than the retention period (the daily job; Admin only). */
  retention: `${API_PATH_PREFIX}/retention/apply`,
  /** [42] Code-host tokens, stored encrypted: list and add; `/:id/rotate` and `/:id/revoke` (Admin only). */
  sourceCredentials: `${API_PATH_PREFIX}/settings/source-credentials`,
  /** [42] The daily job syncs every linked repository (Admin only); [86] and reads Azure. */
  sourcesSync: `${API_PATH_PREFIX}/sources/sync`,
  /** [87] The Microsoft Entra ID connection (Admin only): `GET` its status, `POST` connects it; `POST …/disconnect`. */
  entraConnection: `${API_PATH_PREFIX}/settings/entra`,
  /** [87] Reads Microsoft Entra ID now (Admin only); the daily job reads it with `POST /api/sources/sync`. */
  entraSync: `${API_PATH_PREFIX}/sources/entra/sync`,
  /** [86] The Azure connection: `GET`, `POST` connects or replaces it, `DELETE` disconnects (Admin only). */
  azureSettings: `${API_PATH_PREFIX}/settings/azure`,
  /** [86] Reads Azure now (Admin only). */
  azureSync: `${API_PATH_PREFIX}/sources/azure/sync`,
  /** [86] An Azure resource: `/:id/link` links it to an app (Admin only). */
  azureResources: `${API_PATH_PREFIX}/settings/azure/resources`,
  /** [88] Every connected source with its status, last sync, next run and how many applications it feeds (Admin only). */
  connectedSources: `${API_PATH_PREFIX}/settings/connected-sources`,
  /** [79] CSV import of who has access to which application (a dry run, then the commit). */
  accessImportDryRun: `${API_PATH_PREFIX}/access/import/dry-run`,
  accessImport: `${API_PATH_PREFIX}/access/import`,
  /** [79] People who left with something still to hand over or remove (no emails). */
  leavers: `${API_PATH_PREFIX}/leavers`,
  /** [81] `GET` the signed-in person's workspaces, `POST` creates one; `POST …/:id/switch` moves the session there. */
  workspaces: `${API_PATH_PREFIX}/workspaces`,
  /** [81] `GET` the current workspace's name (agents read it too); `PATCH` renames it (Admin only). */
  workspace: `${API_PATH_PREFIX}/workspace`,
  /** [85] `GET` New this week: open proposals, recorded facts and notices resolved by a deploy. */
  changes: `${API_PATH_PREFIX}/changes`,
  /** [85] `POST …/:id/decision` accepts or ignores a proposal. */
  proposals: `${API_PATH_PREFIX}/proposals`,
  /** [83] `GET` the workspace's plan and how much of its limits is used. */
  workspacePlan: `${API_PATH_PREFIX}/workspace/plan`,
  /** [81] Pending invitations of the current workspace: list and invite; `…/:id/revoke` (Admin only). */
  workspaceInvitations: `${API_PATH_PREFIX}/workspace/invitations`,
  /** [111] The signed-in person's own open invitations; `POST …/:id/accept` joins that workspace. */
  invitations: `${API_PATH_PREFIX}/invitations`,
  /** [90] An Admin's share links, and the public summary a link opens (`/api/shared/:token`, no token needed). */
  shareLinks: `${API_PATH_PREFIX}/share-links`,
  shared: `${API_PATH_PREFIX}/shared`,
  /** [84] `GET` the sources and the applications they found; `POST …/find` reads the sources; `POST …/add` adds the ticked ones. */
  discovery: `${API_PATH_PREFIX}/discovery`,
  discoveryFind: `${API_PATH_PREFIX}/discovery/find`,
  discoveryAdd: `${API_PATH_PREFIX}/discovery/add`,
  /** [84] `POST …/candidates/:id/link`: links a candidate to the application of its name already in the register. */
  discoveryCandidates: `${API_PATH_PREFIX}/discovery/candidates`,
  /**
   * [93] CIMA legal entities: `GET` those the caller can see, `POST` adds one (Admin only). Everything about one entity
   * is under `/:id` (`/archive`, `/roles`, `/roles/:roleId/remove`), so every route can check the caller's entity role.
   */
  cimaEntities: `${API_PATH_PREFIX}/cima/entities`,
} as const;

/** [41] Alert and digest deliveries are kept this long, then removed (D10); audit events and score history are kept. */
export const DELIVERY_RETENTION_YEARS = 2;
/** [41] The workspace export's file type. */
export const ZIP_CONTENT_TYPE = 'application/zip';
/** [41] What a person whose personal data was removed is called everywhere they still appear. */
export const REMOVED_PERSON_NAME = 'Removed person';
/** [41] The domain of a removed person's address: reserved never to resolve (RFC 2606), so no mail can reach it. */
export const REMOVED_EMAIL_DOMAIN = 'removed.invalid';

/** [38] The first-run checklist (spec Journey E step 18), in order. */
export const ONBOARDING_STEP = {addApps: 'add_apps', connectSources: 'connect_sources', configureNotices: 'configure_notices'} as const;
export const ONBOARDING_STEPS = Object.values(ONBOARDING_STEP);
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Path segments under `/api/apps/:id` and `/api/notice-alerts/:id`. */
export const API_SUB_ROUTE = {
  /** [59] `/api/agent-connections/token`, `/requests/:code` and (with `decision`) `/requests/:code/decision`. */
  token: 'token',
  requests: 'requests',
  /** [42] `/api/apps/:id/repository` (and `/sync`), `/api/settings/source-credentials/:id/rotate`. */
  repository: 'repository',
  /** [113] `GET /api/settings/source-credentials/:id/repositories`: the repositories a token can see. */
  repositories: 'repositories',
  /** [44] `/api/apps/:id/relationships` (and `/:relationshipId`). */
  relationships: 'relationships',
  /** [85] `POST /api/apps/:id/deploy-reports`, and `POST /api/proposals/:id/decision`. */
  deployReports: 'deploy-reports',
  /** [33][45] `GET /api/apps/:id/score-history`. */
  scoreHistory: 'score-history',
  /** [128] `GET /api/apps/:id/last-deployed`. */
  lastDeployed: 'last-deployed',
  sync: 'sync',
  rotate: 'rotate',
  /** [41] `POST /api/people/:id/remove-personal-data`. */
  removePersonalData: 'remove-personal-data',
  /** [79] `/api/apps/:id/access` (and `/:accessId/remove`), `GET /api/people/:id/footprint`, `POST /api/people/:id/hand-over`. */
  access: 'access',
  remove: 'remove',
  footprint: 'footprint',
  handOver: 'hand-over',
  status: 'status',
  assign: 'assign',
  undo: 'undo',
  archive: 'archive',
  unarchive: 'unarchive',
  dependencies: 'dependencies',
  hosting: 'hosting',
  acknowledge: 'acknowledge',
  /** `POST /api/apps/:id/dependencies/import` */
  import: 'import',
  /** [129] `POST /api/apps/:id/dependencies/:dependencyId/not-affected` (and `/withdraw`). */
  notAffected: 'not-affected',
  withdraw: 'withdraw',
  /** [91] `POST /api/stack-checks/:token/application` */
  application: 'application',
  /** `POST /api/apps/:id/contract` and `POST /api/apps/:id/contract/decision` ([34]) */
  contract: 'contract',
  decision: 'decision',
  /** `POST /api/apps/:id/dependencies/refresh` */
  refresh: 'refresh',
  /** [130] `GET /api/apps/:id/indirect-packages`: every indirect runtime package a lockfile gave; AC8 `…/:packageId/not-affected` (and `/withdraw`). */
  indirectPackages: 'indirect-packages',
  /** `POST /api/api-keys/:id/revoke`, [81] `POST /api/workspace/invitations/:id/revoke` */
  revoke: 'revoke',
  /** [87] `POST /api/settings/entra/disconnect` */
  disconnect: 'disconnect',
  /** [81] `POST /api/workspaces/:id/switch` */
  switch: 'switch',
  /** [111] `POST /api/invitations/:id/accept` */
  accept: 'accept',
  /** `POST /api/notice-alerts/dry-run` and `POST /api/notice-alerts/deliveries/:id/retry` ([35]) */
  dryRun: 'dry-run',
  deliveries: 'deliveries',
  retry: 'retry',
  /** `POST /api/notices/:id/links` ([36]) links an entered notice to more applications. */
  links: 'links',
  /** `POST /api/sessions/current/password` ([37]) changes the signed-in user's password. */
  password: 'password',
  /** [80] `GET /api/apps/:id/icon` serves the stored icon; `POST .../icon/refresh` fetches it again; `POST .../icon/initials` clears it. */
  icon: 'icon',
  initials: 'initials',
  /** [93] `/api/cima/entities/:id/roles` (and `/:roleId/remove`). */
  roles: 'roles',
  /**
   * [97] `/api/cima/entities/:id/providers` (and `/export`, `/:providerId`, `/:providerId/apps`, `/:providerId/arrangements`),
   * and `/api/cima/entities/:id/arrangements/:arrangementId` (and `/terminate`).
   */
  providers: 'providers',
  providerApps: 'apps',
  arrangements: 'arrangements',
  terminate: 'terminate',
  export: 'export',
  /** [94] `/api/cima/entities/:id/controls` (and `/:controlId`, `/:controlId/approve`), `/packs` (and `/:packId/review`, `/:packId/publish`). */
  controls: 'controls',
  packs: 'packs',
  review: 'review',
  publish: 'publish',
  approve: 'approve',
  /** [96] `/api/cima/entities/:id/assets` (`/:assetId`, `/:assetId/remove`, `/:assetId/evidence`, `/import`, `/import/dry-run`). */
  assets: 'assets',
  evidence: 'evidence',
  /**
   * [95] `/api/cima/entities/:id/evidence/:evidenceId` (`/versions`, `/review`, `/archive`, `/legal-hold`, `/delete-files`,
   * `/download-links`), `/evidence-downloads/:token`, `/evidence-scans`, `/evidence-retention`, and `/findings`
   * (`/:findingId`, `/:findingId/retests`, `/:findingId/close`).
   */
  versions: 'versions',
  legalHold: 'legal-hold',
  deleteFiles: 'delete-files',
  downloadLinks: 'download-links',
  evidenceDownloads: 'evidence-downloads',
  evidenceScans: 'evidence-scans',
  evidenceRetention: 'evidence-retention',
  findings: 'findings',
  retests: 'retests',
  close: 'close',
  /**
   * [99] `/api/cima/entities/:id/risks` (and `/:riskId`, `/:riskId/approve`), `/risk-policy`, and on an arrangement
   * `/due-diligence` (and `/review`) and `/exceptions` (and `/:exceptionId/approve`).
   */
  risks: 'risks',
  riskPolicy: 'risk-policy',
  dueDiligence: 'due-diligence',
  exceptions: 'exceptions',
  /**
   * [98] `/api/cima/entities/:id/agreements` (and `/:agreementId`, `/:agreementId/versions`, `/:agreementId/obligations`),
   * `/api/cima/entities/:id/clauses/:clauseId` (and `/approve`), `/obligations/:obligationId` and `/contract-reminders`.
   */
  agreements: 'agreements',
  obligations: 'obligations',
  clauses: 'clauses',
  contractReminders: 'contract-reminders',
  /**
   * [101] `/api/cima/entities/:id/assessments` (and `/:assessmentId`, `/:assessmentId/attestations`, `/submit`, `/return`,
   * `/approve`), `/assessment-schedule`, `/board-decisions` (and `/:decisionId/actions`), and `/board-actions/:actionId`
   * (`/complete`, `/verify`).
   */
  assessments: 'assessments',
  assessmentSchedule: 'assessment-schedule',
  attestations: 'attestations',
  submit: 'submit',
  return: 'return',
  boardDecisions: 'board-decisions',
  actions: 'actions',
  boardActions: 'board-actions',
  complete: 'complete',
  verify: 'verify',
  /**
   * [103] `/api/cima/entities/:id/security` (its tasks and notices), `/security/tasks` (set up, `/:taskId`,
   * `/:taskId/approve`) and `/security/results/import` (and `/dry-run`).
   */
  security: 'security',
  tasks: 'tasks',
  results: 'results',
  /**
   * [104] `/api/cima/entities/:id/continuity-plans` (`/:planId`, `/:planId/providers/:providerId`, `/:planId/exercises`),
   * `/exercises/:exerciseId/result`, `/arrangements/:arrangementId/exit-tasks` and `/exit-tasks/:taskId/complete`.
   */
  continuityPlans: 'continuity-plans',
  exercises: 'exercises',
  result: 'result',
  exitTasks: 'exit-tasks',
  /** [102] `/api/cima/entities/:id/calendar` (`/reminders`, `/deliveries/:deliveryId/retry`). */
  calendar: 'calendar',
  reminders: 'reminders',
  /**
   * [106] `/api/cima/entities/:id/reports` (and `/:kind`, a preview), `/report-snapshots` (and `/:snapshotId/approve`),
   * `/report-links` and `/report-downloads/:token`.
   */
  reports: 'reports',
  reportSnapshots: 'report-snapshots',
  reportLinks: 'report-links',
  reportDownloads: 'report-downloads',
} as const;

/** `POST` here re-checks every active app's dependencies. */
export const API_MONITORING_DEPENDENCIES_REFRESH = `${API_PATH_PREFIX}/monitoring/dependencies/refresh`;
/** `POST` here re-checks every active app's hosting. */
export const API_MONITORING_HOSTING_REFRESH = `${API_PATH_PREFIX}/monitoring/hosting/refresh`;
/** `POST` here runs both checks for the workspace; the daily scheduled job calls it. */
export const API_MONITORING_REFRESH = `${API_PATH_PREFIX}/monitoring/refresh`;
/** `GET` here lists the hosting providers, services and runtimes the add-hosting dialog offers. */
export const API_HOSTING_CATALOG = `${API_PATH_PREFIX}/hosting/catalog`;

/** Who set a hosting row's end-of-support date. A manual date is never overwritten by a check. */
export const END_OF_SUPPORT_SOURCE = {
  manual: 'manual',
  endOfLifeDate: 'endoflife.date',
} as const;
export const END_OF_SUPPORT_SOURCES = Object.values(END_OF_SUPPORT_SOURCE);
export type EndOfSupportSource = (typeof END_OF_SUPPORT_SOURCES)[number];

/** How bad a provider says an incident is (their words, normalised). */
export const INCIDENT_IMPACT = {
  major: 'major',
  minor: 'minor',
  maintenance: 'maintenance',
} as const;
export const INCIDENT_IMPACTS = Object.values(INCIDENT_IMPACT);
export type IncidentImpact = (typeof INCIDENT_IMPACTS)[number];

/** `service`: the feed names this row's service or region. `provider`: it only names the provider. */
export const INCIDENT_SCOPE = {
  service: 'service',
  provider: 'provider',
} as const;
export const INCIDENT_SCOPES = Object.values(INCIDENT_SCOPE);
export type IncidentScope = (typeof INCIDENT_SCOPES)[number];

/** The shapes of provider status feed the hosting check can read. */
export const STATUS_FEED_KIND = {
  statuspage: 'statuspage',
  azureRss: 'azure-rss',
  awsHealth: 'aws-health',
  gcpIncidents: 'gcp-incidents',
} as const;
export type StatusFeedKind = (typeof STATUS_FEED_KIND)[keyof typeof STATUS_FEED_KIND];

/** Points a hosting finding takes off the 100-point health score. */
export const HOSTING_POINTS = {
  pastEndOfSupport: 25,
  endOfSupportSoon: 12,
  outage: 8,
  notice: 3,
} as const;

/** "End of support soon" means within this many days. */
export const END_OF_SUPPORT_SOON_DAYS = 90;

/** Longest provider, service, region or runtime name a hosting row stores; longer is a 400. */
export const HOSTING_NAME_MAX_LENGTH = 100;
/** Longest version or runtime version a hosting row stores; longer is a 400. */
export const HOSTING_VERSION_MAX_LENGTH = 50;

/** Limits on what is stored of one provider incident; longer text is cut, extra incidents are left out. */
export const INCIDENT_TITLE_MAX_LENGTH = 200;
export const INCIDENT_URL_MAX_LENGTH = 500;
export const HOSTING_MAX_INCIDENTS = 20;
/** Longest stored note on why a hosting check gave no full answer. */
export const HOSTING_CHECK_ERROR_MAX_LENGTH = 300;

/** Limits on what is read from one status feed or endoflife.date document; more than this counts as no answer. */
export const FEED_MAX_INCIDENTS = 200;
/** Fewer from a free-text feed (Azure's RSS), whose every item is searched for service and region names. */
export const FEED_MAX_TEXT_INCIDENTS = 50;
export const FEED_NAME_MAX_LENGTH = 200;
/** Most of one RSS item that is read, markup included, and most of its text that is searched. */
export const FEED_ITEM_MAX_LENGTH = 20_000;
export const FEED_TEXT_MAX_LENGTH = 2_000;
export const END_OF_LIFE_MAX_RELEASES = 500;
/** The only scheme an incident link may use. */
export const HTTPS_PROTOCOL = 'https:';
/** [80] An application's website may also be plain http. */
export const HTTP_PROTOCOL = 'http:';
export const WEB_PROTOCOLS: readonly string[] = [HTTP_PROTOCOL, HTTPS_PROTOCOL];

export const MS_PER_DAY = 86_400_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_SECOND = 1000;
export const HOURS_PER_DAY = 24;
/**
 * A source that last answered longer ago than this is treated as out of date, so no
 * page says "nothing needs attention" from it. The checks run daily; this leaves a
 * margin for one late run. Durable per-source health comes with [31].
 */
export const SOURCE_FRESH_HOURS = 36;

/** Notice-deadline alert offsets in days (MVP email alerts). */
export const NOTICE_ALERT_OFFSET_DAYS = [90, 60, 30] as const;

export const APP_KIND = {
  saas: 'saas',
  inHouse: 'in_house',
  citizenBuilt: 'citizen_built',
  vendorService: 'vendor_service',
  /** [96] Servers, networks and cloud accounts the business runs on. */
  infrastructure: 'infrastructure',
  /** [96] A physical asset, such as a laptop fleet, a firewall or a door-entry system. */
  physical: 'physical',
  /** [96] An interface between systems, such as a file transfer or a payment feed. */
  interface: 'interface',
} as const;
export const APP_KINDS = Object.values(APP_KIND);
/** Kinds bought from a supplier (a contract and dates to track); the others are built (code to check). */
export const BOUGHT_APP_KINDS: readonly string[] = [APP_KIND.saas, APP_KIND.vendorService];
/** The register's software kinds (the MVP four); [96] added the CIMA asset kinds after them. The demo covers these. */
export const SOFTWARE_APP_KINDS: readonly string[] = [APP_KIND.saas, APP_KIND.inHouse, APP_KIND.citizenBuilt, APP_KIND.vendorService];
/** [96] Kinds that are not software of their own: no code to check on their setup checklist. */
export const NO_CODE_APP_KINDS: readonly string[] = [APP_KIND.infrastructure, APP_KIND.physical];

/** The setup checklist on a new app's page ([24]); each item ticks itself off from the app's data. */
export const SETUP_ITEM = {supplier: 'supplier', hosting: 'hosting', code: 'code', firstCheck: 'first_check'} as const;
export type SetupItemKey = (typeof SETUP_ITEM)[keyof typeof SETUP_ITEM];

export type AppKind = (typeof APP_KINDS)[number];

/** Business criticality of an app (spec §3 P0, Journey B). Null means not set yet. */
export const APP_CRITICALITY = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  critical: 'critical',
} as const;
export const APP_CRITICALITIES = Object.values(APP_CRITICALITY);
/** The catalog's criticality filter value for apps whose criticality is not set yet, so they can be found and set. */
export const CRITICALITY_FILTER_NOT_SET = 'not_set';
export type AppCriticality = (typeof APP_CRITICALITIES)[number];

/** Environments an app runs in; production exposure feeds health scoring later ([32]). */
export const APP_ENVIRONMENT = {
  production: 'production',
  staging: 'staging',
  development: 'development',
  other: 'other',
} as const;
export const APP_ENVIRONMENTS = Object.values(APP_ENVIRONMENT);
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/** What a notice is about (spec §3 P0 Relevant notices). */
export const NOTICE_CATEGORY = {
  security: 'security',
  lifecycle: 'lifecycle',
  outage: 'outage',
  licensing: 'licensing',
  pricing: 'pricing',
  deadline: 'deadline',
} as const;
export const NOTICE_CATEGORIES = Object.values(NOTICE_CATEGORY);
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];

/** [70] The Notices inbox's groups, in their order: open critical and high; open deadlines; the other open ones; then snoozed or handled. */
export const NOTICE_URGENCY = {actNow: 'act_now', dueSoon: 'due_soon', toLookAt: 'to_look_at', notOpen: 'not_open'} as const;
export const NOTICE_URGENCIES = Object.values(NOTICE_URGENCY);
export type NoticeUrgency = (typeof NOTICE_URGENCIES)[number];

/**
 * [36] The kinds of notice only a person enters: no free public source reports licensing or
 * pricing changes, so App Register never claims to monitor them (spec §9, §10 item 32).
 */
export const ENTERED_NOTICE_CATEGORIES = [NOTICE_CATEGORY.licensing, NOTICE_CATEGORY.pricing] as const;
export type EnteredNoticeCategory = (typeof ENTERED_NOTICE_CATEGORIES)[number];

/** Potential impact, kept apart from status (spec §6): handling a critical notice leaves it critical. */
export const NOTICE_SEVERITY = {
  critical: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
  /** The source gave no severity. */
  unknown: 'unknown',
} as const;
export const NOTICE_SEVERITIES = Object.values(NOTICE_SEVERITY);
export type NoticeSeverity = (typeof NOTICE_SEVERITIES)[number];
/** [36] The severities a person picks for a notice they enter ("unknown" is for sources that give none). */
export const ENTERED_NOTICE_SEVERITIES = [NOTICE_SEVERITY.critical, NOTICE_SEVERITY.high, NOTICE_SEVERITY.medium, NOTICE_SEVERITY.low] as const;
export type EnteredNoticeSeverity = (typeof ENTERED_NOTICE_SEVERITIES)[number];

/** Where a notice came from. `manual` is a fact a person entered; the rest are outside claims (spec §9). */
export const NOTICE_SOURCE = {
  osv: 'osv',
  endOfLifeDate: 'endoflife_date',
  statusFeed: 'status_feed',
  manual: 'manual',
} as const;
export const NOTICE_SOURCES = Object.values(NOTICE_SOURCE);
/** Who a notice comes from, as its `sourceName` reads ([50] activity lines tell a person's entry from a source). */
export const NOTICE_SOURCE_NAME = {
  osv: 'OSV',
  endOfLifeDate: 'endoflife.date',
  manual: 'Entered by a person',
} as const;
export type NoticeSource = (typeof NOTICE_SOURCES)[number];

export const NOTICE_ORIGIN = {
  external: 'external',
  person: 'person',
} as const;
export const NOTICE_ORIGINS = Object.values(NOTICE_ORIGIN);
export type NoticeOrigin = (typeof NOTICE_ORIGINS)[number];

/** How sure the match between a notice and an app is (spec §8: unverified links are never high). */
export const MATCH_CONFIDENCE = {
  high: 'high',
  medium: 'medium',
  low: 'low',
} as const;
export const MATCH_CONFIDENCES = Object.values(MATCH_CONFIDENCE);
export type MatchConfidence = (typeof MATCH_CONFIDENCES)[number];

/** Which notices a list shows: open (not resolved upstream, still matching an app), resolved, or all. */
export const NOTICE_STATE = {
  open: 'open',
  resolved: 'resolved',
  all: 'all',
} as const;
export const NOTICE_STATES = Object.values(NOTICE_STATE);
export type NoticeState = (typeof NOTICE_STATES)[number];

/** Where a notice stands for one app. Kept apart from severity (spec §6). */
export const MATCH_STATUS = {
  new: 'new',
  reviewing: 'reviewing',
  snoozed: 'snoozed',
  handled: 'handled',
} as const;
export const MATCH_STATUSES = Object.values(MATCH_STATUS);
export type MatchStatus = (typeof MATCH_STATUSES)[number];
/** Statuses that still need someone's attention. */
export const OPEN_MATCH_STATUSES: readonly MatchStatus[] = [MATCH_STATUS.new, MATCH_STATUS.reviewing];

/** What an audit event records (append-only history, spec §3 P0 Action workflow). */
export const AUDIT_ACTION = {
  noticeStatusChanged: 'notice.status_changed',
  noticeAssigned: 'notice.assigned',
  noticeStatusUndone: 'notice.status_undone',
  noticeAssignmentUndone: 'notice.assignment_undone',
  noticeSnoozeEnded: 'notice.snooze_ended',
  /** The source reported a handled notice again for the app, so it is open again. */
  noticeReopened: 'notice.reopened',
  appArchived: 'app.archived',
  appUnarchived: 'app.unarchived',
  /** [32] The workspace switched its health scoring (the note says who approved it). */
  scoringChanged: 'workspace.scoring_changed',
  /** [46] An Admin turned generated notice summaries on or off (from and to: off or on). */
  noticeSummariesChanged: 'workspace.notice_summaries_changed',
  /** [34] Someone recorded what happens at a contract's cancellation deadline. */
  contractDecided: 'contract.decided',
  /** [33] An app's score changed; the note names the cause and the deductions that came or went. */
  scoreChanged: 'app.score_changed',
  /** [35] Who gets deadline reminders, or whether they are sent, changed (the note says how; never an address). */
  notificationsChanged: 'workspace.notifications_changed',
  /** [36] A person entered a licensing or pricing notice for the app. */
  noticeEntered: 'notice.entered',
  /** [36] A person linked an entered notice to one more app. */
  noticeLinked: 'notice.linked',
  /** [37] A user was given access to the workspace (to: the role), had their role changed, or lost access (from: the role). */
  userAdded: 'user.added',
  userRoleChanged: 'user.role_changed',
  userRemoved: 'user.removed',
  /** [82] An existing user's account was linked to their Cognito sign-in by their verified email (to: the provider). */
  userSignInLinked: 'user.sign_in_linked',
  /** [82] Someone new signed up through Cognito and got an account (to: the provider). */
  userSignedUp: 'user.signed_up',
  /** [82] A user's Cognito email changed to one another account here has, so App Register kept the old one (never an address). */
  userEmailChangeRefused: 'user.email_change_refused',
  /** [59] A user approved an AI agent's request (to: the agent's name), or revoked its session. */
  agentApproved: 'agent.approved',
  agentRevoked: 'agent.revoked',
  /** [59] Every change an AI agent saves, whatever it changed: who, when, and which call. */
  agentChanged: 'agent.changed',
  /** [41] An Admin removed a person's name and email; their entries now read "Removed person". */
  personDataRemoved: 'person.data_removed',
  /** [41] An Admin (or a full-access key) downloaded every record of the workspace. */
  workspaceExported: 'workspace.exported',
  /** [42] A code-host token was added, rotated or revoked (to: which; the note names the token's label, never the token). */
  sourceCredentialChanged: 'source.credential_changed',
  /** [86] The Azure connection was made, its secret replaced, or it was disconnected (to: which; never the secret). */
  azureConnectionChanged: 'source.azure_changed',
  /** [37] Someone acknowledged a deadline reminder for the app (the note says which one). */
  alertAcknowledged: 'notice_alert.acknowledged',
  /** [37] Someone put a failed deadline reminder back in the queue for the app. */
  alertRetried: 'notice_alert.retried',
  /** [37] Someone ran the deadline-reminder dry run (the note says how many would be sent). */
  alertsDryRun: 'workspace.alerts_dry_run',
  /**
   * [50] An app's owner or backup owner changed. From and to hold the person ids, never names:
   * the name is read from People when shown, so it goes when the person's record does ([41]).
   */
  appOwnerChanged: 'app.owner_changed',
  appBackupOwnerChanged: 'app.backup_owner_changed',
  /** [44] A verified relationship from the app to another app, an API, a data store or a service was recorded or removed (the note says which). */
  relationshipAdded: 'app.relationship_added',
  relationshipRemoved: 'app.relationship_removed',
  /** [79] A person was recorded as having access to the app, or their access was marked removed. From and to hold the person id, never an email; the note says how (source) or why (reason). */
  accessAdded: 'app.access_added',
  accessRemoved: 'app.access_removed',
  /**
   * [50] A source reported a notice for the app (first time, or again after it stopped). `toValue` is the
   * severity and `note` the reason it matched, as they were then: history keeps them when a later check changes them.
   */
  noticeOpened: 'notice.opened',
  /** [50] The source stopped reporting the notice for the app; `toValue` and `note` as last reported. */
  noticeResolved: 'notice.resolved',
  /** [81] Someone created the workspace (to: its name) and became its Admin. */
  workspaceCreated: 'workspace.created',
  /** [81] An Admin renamed the workspace (from and to: the names). */
  workspaceRenamed: 'workspace.renamed',
  /** [81] An Admin invited an email that has no account yet (to: the role), or revoked the invitation; never the email itself. */
  invitationCreated: 'workspace.invitation_created',
  invitationRevoked: 'workspace.invitation_revoked',
  /** [81] Someone signed in with an invited email and became a member (to: the role). */
  invitationAccepted: 'workspace.invitation_accepted',
  /** [83] An operator switched the workspace's plan (from and to: free or paid; from is empty for a workspace from before plans). */
  workspacePlanChanged: 'workspace.plan_changed',
  /** [90] An Admin made a read-only share link to the workspace summary (to: its expiry date), or revoked one; never the token. */
  shareLinkCreated: 'share_link.created',
  shareLinkRevoked: 'share_link.revoked',
  /** [84] An application was added from what a source found (to: the source; the note names what it found there). */
  appAddedFromSource: 'app.added_from_source',
  /** [143] An application was linked to the repository its Code link names (to: the code host; never the repository's name, which may name a person). */
  repositoryLinked: 'app.repository_linked',
  /** [93] A CIMA legal entity was added (to: its licence type), its profile changed (the note names the fields), or it was archived. */
  entityCreated: 'cima.entity_created',
  entityChanged: 'cima.entity_changed',
  entityArchived: 'cima.entity_archived',
  /** [93] Someone was given a role on a legal entity (to: the role), or it was removed (from: the role). The subject is the role row, never a name. */
  entityRoleGranted: 'cima.role_granted',
  entityRoleRemoved: 'cima.role_removed',
  /** [97] A provider was added or changed (the note names the fields, never their values), or apps were linked to it (to: the app id, one event each). */
  providerAdded: 'cima.provider_added',
  providerChanged: 'cima.provider_changed',
  providerAppLinked: 'cima.provider_app_linked',
  /** [97] An outsourcing arrangement was added, changed (the note names the fields) or terminated (to: the termination date). */
  arrangementAdded: 'cima.arrangement_added',
  arrangementChanged: 'cima.arrangement_changed',
  arrangementTerminated: 'cima.arrangement_terminated',
  /** [94] A control pack version was loaded for an entity (to: its version), its source mapping reviewed (note: the reviewer's note), or published (note: the change summary). */
  packLoaded: 'cima.pack_loaded',
  packReviewed: 'cima.pack_reviewed',
  packPublished: 'cima.pack_published',
  /** [94] A control's applicability or owner changed (to: the applicability; the note names the fields), or its not-applicable rationale was approved. */
  controlChanged: 'cima.control_changed',
  controlApproved: 'cima.control_approved',
  /**
   * [96] A legal entity's asset register changed. The subject is the entity; `to` (or `from` when removed) is the asset's
   * id. A change's note names the facts changed, an import's note its counts; never a name, an email or a value typed.
   */
  entityAssetLinked: 'cima.asset_linked',
  entityAssetChanged: 'cima.asset_changed',
  entityAssetRemoved: 'cima.asset_removed',
  entityAssetEvidenceAdded: 'cima.asset_evidence_added',
  entityAssetsImported: 'cima.assets_imported',
  /** [100] A CIMA incident was recorded, changed (the note names the fields, never their values), reclassified (from/to: materiality), or closed. */
  incidentRecorded: 'cima.incident_recorded',
  incidentChanged: 'cima.incident_changed',
  incidentClassified: 'cima.incident_classified',
  incidentClosed: 'cima.incident_closed',
  /** [100] The immediate alert on a material or potentially material classification (to: the materiality). */
  incidentAlerted: 'cima.incident_alerted',
  /** [100] A correction was appended (the note names the field; the reason is stored with the correction), or a chronology entry. */
  incidentCorrected: 'cima.incident_corrected',
  incidentChronologyAdded: 'cima.incident_chronology_added',
  /** [100] A regulator notification was drafted (to: its kind), exported, approved by a person, or recorded as sent (to: the method). */
  notificationDrafted: 'cima.notification_drafted',
  notificationExported: 'cima.notification_exported',
  notificationApproved: 'cima.notification_approved',
  notificationSent: 'cima.notification_sent',
  /**
   * [95] Evidence of a legal entity (subject: the evidence). Added (to: its kind), a field changed (one event per field:
   * note the field, from and to its values; free text by field name only), replaced (from and to: the version numbers),
   * its version reviewed (to: the version), archived, put on or taken off legal hold (from and to: on or off), its files
   * deleted (to: how many versions), scanned for malware (to: clean or infected), and each download (to: the version).
   */
  evidenceAdded: 'cima.evidence_added',
  evidenceChanged: 'cima.evidence_changed',
  evidenceReplaced: 'cima.evidence_replaced',
  evidenceReviewed: 'cima.evidence_reviewed',
  evidenceArchived: 'cima.evidence_archived',
  evidenceHoldChanged: 'cima.evidence_hold_changed',
  evidenceFilesDeleted: 'cima.evidence_files_deleted',
  evidenceScanned: 'cima.evidence_scanned',
  evidenceDownloaded: 'cima.evidence_downloaded',
  /** [95] An entity's evidence retention for one measure was set (subject: the entity; note: the measure; from and to: months). */
  evidenceRetentionChanged: 'cima.evidence_retention_changed',
  /**
   * [95] A finding (subject: the finding): opened (to: its severity), a field changed (as for evidence), a retest
   * recorded (to: pass or fail), and closed (to: what it was closed on, a passing retest or an approved rationale).
   */
  findingOpened: 'cima.finding_opened',
  findingChanged: 'cima.finding_changed',
  findingRetested: 'cima.finding_retested',
  findingClosed: 'cima.finding_closed',
  /** [99] A risk was added, changed (one event per field: from/to, or the free-text field's name only) or its assessment approved by a person. */
  riskAdded: 'cima.risk_added',
  riskChanged: 'cima.risk_changed',
  riskApproved: 'cima.risk_approved',
  /** [99] The entity's risk policy changed: the tolerance its governing body approved, or the review intervals (from/to per field). */
  riskPolicyChanged: 'cima.risk_policy_changed',
  /** [99] One due diligence area of an arrangement was recorded (note: the area and field; from/to its result or date), or the whole was reviewed by a person. */
  dueDiligenceRecorded: 'cima.due_diligence_recorded',
  dueDiligenceReviewed: 'cima.due_diligence_reviewed',
  /** [99] An exception to the due diligence review was requested (to: its expiry) or approved by another person (to: its expiry). */
  dueDiligenceExceptionRequested: 'cima.dd_exception_requested',
  dueDiligenceExceptionApproved: 'cima.dd_exception_approved',
  /** [98] A contract agreement was added, changed (one event per field: from, to; notes by name), or given a new version (to: its number). */
  agreementAdded: 'cima.agreement_added',
  agreementChanged: 'cima.agreement_changed',
  agreementVersionAdded: 'cima.agreement_version_added',
  /** [98] A clause of the checklist was recorded (one event per field: from, to; page and evidence by name), or a person approved an extracted one. */
  clauseRecorded: 'cima.clause_recorded',
  clauseApproved: 'cima.clause_approved',
  /** [98] A contract obligation was added, changed (one event per field), or met (to: the date). */
  obligationAdded: 'cima.obligation_added',
  obligationChanged: 'cima.obligation_changed',
  obligationMet: 'cima.obligation_met',
  /** [98] The entity's contract reminder offsets were changed (from, to: the days before the notice deadline, largest first). */
  contractRemindersChanged: 'cima.contract_reminders_changed',
  /**
   * [101] The annual self-assessment (spec F06, T06). Its schedule set and approved (subject: the entity; note: the field;
   * from and to: its values), an assessment started (subject: the assessment; to: the due date of its cycle), changed
   * (note: the fields; risk appetite by name only), a control attested (note: the control; from and to: the result),
   * submitted, returned to draft, and approved (from and to: the status).
   */
  assessmentScheduleSet: 'cima.assessment_schedule_set',
  assessmentStarted: 'cima.assessment_started',
  assessmentChanged: 'cima.assessment_changed',
  controlAttested: 'cima.control_attested',
  assessmentSubmitted: 'cima.assessment_submitted',
  assessmentReturned: 'cima.assessment_returned',
  assessmentApproved: 'cima.assessment_approved',
  /**
   * [101] A board decision recorded (subject: the decision; to: the day it was taken), an action added to one (subject:
   * the action; to: its due date), completed and verified (from and to: its status).
   */
  boardDecisionRecorded: 'cima.board_decision_recorded',
  boardActionAdded: 'cima.board_action_added',
  boardActionCompleted: 'cima.board_action_completed',
  boardActionVerified: 'cima.board_action_verified',
  /**
   * [103] Technical security evidence: the evidence tasks set up (subject: the entity; to: how many), a task changed (subject:
   * the task; note: the field; from and to), its policy cadence approved (to: months), and outside results imported (subject:
   * the entity; note: the counts). A failed result's finding and a retest are the finding's own events.
   */
  securityTasksSetUp: 'cima.security_tasks_set_up',
  securityTaskChanged: 'cima.security_task_changed',
  securityCadenceApproved: 'cima.security_cadence_approved',
  securityResultsImported: 'cima.security_results_imported',
  /**
   * [104] A continuity plan (subject: the plan): added, a field changed (one event per field: note the field, from and to
   * its values; free text by field name only; linked assets and providers as their ids), and one provider's continuity
   * facts changed (note: the provider id and the fields changed, without free text).
   */
  continuityPlanAdded: 'cima.continuity_plan_added',
  continuityPlanChanged: 'cima.continuity_plan_changed',
  continuityProviderChanged: 'cima.continuity_provider_changed',
  /** [104] A recovery exercise (subject: the exercise): scheduled (to: its date), and its result recorded (to: pass, fail or unknown). */
  exerciseScheduled: 'cima.exercise_scheduled',
  exerciseRecorded: 'cima.exercise_recorded',
  /** [104] An exit task of an arrangement (subject: the task): added (to: its kind; by a person, or on termination) and completed (to: done; note: the disposal method). */
  exitTaskAdded: 'cima.exit_task_added',
  exitTaskCompleted: 'cima.exit_task_completed',
  /**
   * [102] The calendar: the entity's reminder offsets changed (subject: the entity; from, to: the days before the due day,
   * largest first), and a failed or interrupted reminder put back in the queue by a person (subject: the entity; note: the
   * delivery id; from, to: its status).
   */
  calendarRemindersChanged: 'cima.calendar_reminders_changed',
  calendarReminderRetried: 'cima.calendar_reminder_retried',
  /**
   * [106] Inspection reports: a snapshot of the nine generated (subject: the snapshot; to: its as-of date) and approved
   * (subject: the snapshot), and every report or bundle downloaded (subject: the snapshot, or the entity for its current
   * state; note: the file's name; to: its SHA-256).
   */
  reportSnapshotGenerated: 'cima.report_snapshot_generated',
  reportSnapshotApproved: 'cima.report_snapshot_approved',
  reportExported: 'cima.report_exported',
  /**
   * [129] A person marked an advisory Not affected on one package version, or withdrew that record (subject: the app;
   * from or to: the advisory id; the note names the package and version, and the reason by its field name only).
   */
  notAffectedMarked: 'dependency.not_affected_marked',
  notAffectedWithdrawn: 'dependency.not_affected_withdrawn',
} as const;
export const AUDIT_ACTIONS = Object.values(AUDIT_ACTION);
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_SUBJECT = {
  noticeMatch: 'notice_match',
  app: 'app',
  workspace: 'workspace',
  user: 'user',
  /** [41] A person in People (an application's owner or backup). */
  person: 'person',
  /** [81] An invitation to join the workspace. */
  invitation: 'workspace_invitation',
  /** [90] A read-only share link to the workspace summary. */
  shareLink: 'share_link',
  /** [93] A CIMA legal entity, and someone's role on one. */
  legalEntity: 'legal_entity',
  entityRole: 'entity_role',
  /** [97] A CIMA provider, and one outsourcing arrangement with it. */
  cimaProvider: 'cima_provider',
  cimaArrangement: 'cima_arrangement',
  /** [94] A control pack version of a legal entity, and the entity's own decisions on one control. */
  controlPack: 'control_pack',
  entityControl: 'entity_control',
  /** [100] A CIMA incident, and a regulator notification drafted for one. */
  cimaIncident: 'cima_incident',
  incidentNotification: 'incident_notification',
  /** [95] An evidence record of a legal entity, and a finding. */
  evidence: 'cima_evidence',
  finding: 'cima_finding',
  /** [99] A risk in a legal entity's risk register. Its policy is recorded on the entity; due diligence on the arrangement. */
  cimaRisk: 'cima_risk',
  /** [98] A contract agreement with a provider, one clause of a version's checklist, and one obligation. */
  cimaAgreement: 'cima_agreement',
  agreementClause: 'agreement_clause',
  agreementObligation: 'agreement_obligation',
  /** [101] An annual self-assessment of a legal entity, a board decision and a board action. */
  cimaAssessment: 'cima_assessment',
  boardDecision: 'cima_board_decision',
  boardAction: 'cima_board_action',
  /** [103] A technical security evidence task of a legal entity. */
  securityTask: 'cima_security_task',
  /** [104] A continuity plan, a recovery exercise, and an exit task of an outsourcing arrangement. */
  continuityPlan: 'continuity_plan',
  recoveryExercise: 'recovery_exercise',
  exitTask: 'exit_task',
  /** [106] A snapshot of a legal entity's nine inspection reports. */
  reportSnapshot: 'cima_report_snapshot',
} as const;
export const AUDIT_SUBJECTS = Object.values(AUDIT_SUBJECT);
export type AuditSubject = (typeof AUDIT_SUBJECTS)[number];

/** Who did it, when no person or key did: a scheduled job or a check. Until sign-in ([37]) people act through an API key. */
export const ACTOR_SYSTEM_NAME = 'System';
/** [83] Who switched a workspace's plan with `scripts/set-plan.ts`: the service's operator, not a member. */
export const ACTOR_OPERATOR_NAME = 'Operator';
/** [107] Who recorded the fictional demo data's CIMA records: the seed, not a member. */
export const ACTOR_DEMO_NAME = 'Demo data';
/** [83] The longest `--by` label set-plan records with the operator (who asked, or the ticket). */
export const OPERATOR_LABEL_MAX_LENGTH = 100;
/** [83] set-plan's required argument naming who switched the plan. */
export const SET_PLAN_BY_FLAG = '--by';
/** The session setting a retention job sets to delete expired audit events ([41]); nothing else may delete them. */
export const AUDIT_RETENTION_SETTING = 'app.audit_retention';
export const ACTION_NOTE_MAX_LENGTH = 1000;
/** Largest page of audit events one request returns. */
export const AUDIT_PAGE_MAX = 200;
export const AUDIT_PAGE_DEFAULT = 50;

/** [50] Governance history: how far back to look. `custom` takes a from and a to date (UTC days, both included). */
export const HISTORY_PERIOD = {last7: '7d', last30: '30d', last90: '90d', custom: 'custom'} as const;
export const HISTORY_PERIODS = Object.values(HISTORY_PERIOD);
export type HistoryPeriod = (typeof HISTORY_PERIODS)[number];
export const HISTORY_PERIOD_DAYS: Record<Exclude<HistoryPeriod, typeof HISTORY_PERIOD.custom>, number> = {
  [HISTORY_PERIOD.last7]: 7,
  [HISTORY_PERIOD.last30]: 30,
  [HISTORY_PERIOD.last90]: 90,
};
export const DEFAULT_HISTORY_PERIOD: HistoryPeriod = HISTORY_PERIOD.last30;
/** The longest custom range, so one request never spans years of events. */
export const HISTORY_MAX_DAYS = 366;
/** No history is older than this; an earlier date is refused. */
export const HISTORY_EARLIEST_DAY = '2000-01-01';
export const HISTORY_PAGE_SIZE = 50;
/**
 * [39] The application CSV: these headers, in this order, on export; an import names any of them in any order
 * (name, kind and owner_email are required). Owners and backup owners are matched to People by email.
 */
export const APP_CSV_COLUMN = {
  name: 'name',
  kind: 'kind',
  criticality: 'criticality',
  category: 'category',
  supplier: 'supplier',
  description: 'description',
  ownerName: 'owner_name',
  ownerEmail: 'owner_email',
  backupOwnerName: 'backup_owner_name',
  backupOwnerEmail: 'backup_owner_email',
  renewalDate: 'renewal_date',
  noticeDeadline: 'notice_deadline',
  billingCycle: 'billing_cycle',
  cost: 'cost',
  repositoryUrl: 'repository_url',
  environments: 'environments',
  runtimeLocation: 'runtime_location',
  dataAndKeys: 'data_and_keys',
  whatBreaksIfStopped: 'what_breaks_if_stopped',
} as const;
export const APP_CSV_COLUMNS = Object.values(APP_CSV_COLUMN);
/** [45] The portfolio report's headers, in this order: one row per active application. Coverage is how many monitorable items have a reading. */
export const PORTFOLIO_CSV_COLUMN = {
  name: 'name',
  kind: 'kind',
  criticality: 'criticality',
  score: 'score',
  status: 'status',
  coverageChecked: 'coverage_checked',
  coverageTotal: 'coverage_total',
  scoringVersion: 'scoring_version',
  openNotices: 'open_notices',
} as const;
export const PORTFOLIO_CSV_COLUMNS = Object.values(PORTFOLIO_CSV_COLUMN);
/** [45] How many of an app's latest score changes its page shows (the API answers them all). */
export const SCORE_HISTORY_SHOWN = 50;
export const APP_CSV_REQUIRED = [APP_CSV_COLUMN.name, APP_CSV_COLUMN.kind, APP_CSV_COLUMN.ownerEmail] as const;
/** Several values in one CSV cell (environments). */
export const CSV_LIST_SEPARATOR = ';';
export const CSV_IMPORT_MAX_BYTES = 1024 * 1024;
export const CSV_IMPORT_MAX_ROWS = 1000;
/** What an import does with each row. */
export const IMPORT_ROW_ACTION = {create: 'create', update: 'update', skip: 'skip', error: 'error'} as const;
export const IMPORT_ROW_ACTIONS = Object.values(IMPORT_ROW_ACTION);
export type ImportRowAction = (typeof IMPORT_ROW_ACTIONS)[number];
/** What to do with a row that matches an application already registered (same name and supplier). */
export const ON_DUPLICATE = {update: 'update', skip: 'skip'} as const;
export const ON_DUPLICATES = Object.values(ON_DUPLICATE);
export type OnDuplicate = (typeof ON_DUPLICATES)[number];

/** [51] The longest list in the board's PDF; the rest is counted ("and 12 more"), so the document stays small. */
export const REPORT_LIST_MAX = 25;
/** [51] The PDF's own limits: a report bigger or slower than this is a bug (tested). */
export const REPORT_MAX_BYTES = 1_500_000;
export const REPORT_MAX_MS = 5_000;

/** [50] The kinds of change Governance history shows, each one or more audit actions or notice events. */
export const HISTORY_CHANGE = {
  opened: 'opened',
  resolved: 'resolved',
  handled: 'handled',
  status: 'status',
  assigned: 'assigned',
  score: 'score',
  decision: 'decision',
  archive: 'archive',
  owner: 'owner',
  reminder: 'reminder',
  workspace: 'workspace',
  /** [44] A relationship recorded or removed. */
  relationship: 'relationship',
  /** [79] Someone's access to an application recorded or marked removed. */
  access: 'access',
} as const;
export const HISTORY_CHANGES = Object.values(HISTORY_CHANGE);
export type HistoryChange = (typeof HISTORY_CHANGES)[number];

/** How far back "handled recently" looks (the inbox view and the Governance Board). */
export const HANDLED_RECENTLY_DAYS = 30;
/** Governance Board ([49]): the windows for upcoming dates, each listing the days after the one before. */
export const GOVERNANCE_UPCOMING_DAYS = [30, 60, 90] as const;
/**
 * [78] Why an item on the Governance Board needs a decision, loudest first: the hero orders its rows by it, and an
 * item with several reasons takes its next step from the loudest.
 */
export const DECISION_REASON = {
  ownerLeft: 'owner_left',
  /** [79] Someone who left still has access to an application: remove it and mark it removed. */
  accessToRemove: 'access_to_remove',
  unassigned: 'unassigned',
  deadlinePassed: 'deadline_passed',
  datePassed: 'date_passed',
  noBackup: 'no_backup',
  reopened: 'reopened',
} as const;
export const DECISION_REASONS = Object.values(DECISION_REASON);
export type DecisionReason = (typeof DECISION_REASONS)[number];

/** Overview (spec §4.1): how far ahead Coming up looks ([77]: the next 30 days), and list lengths. A passed deadline stays until it is decided ([34]). */
export const OVERVIEW_DATES_DAYS = 30;
export const OVERVIEW_QUEUE_LIMIT = 5;
/** [68] A coming date within this many days is flagged as soon; later ones read as quiet text. */
export const COMING_UP_SOON_DAYS = 14;
/** [68] How loudly a coming date reads on the Overview: passed with no decision, soon, or later. */
export const COMING_UP_TONE = {passed: 'passed', soon: 'soon', later: 'later'} as const;
export type ComingUpTone = (typeof COMING_UP_TONE)[keyof typeof COMING_UP_TONE];
/** [117] The state colour of an Applications row's status dot and word (Astryx StatusDot variants), loudest first. */
export const STATUS_TONE = {error: 'error', warning: 'warning', success: 'success', neutral: 'neutral'} as const;
export type StatusTone = (typeof STATUS_TONE)[keyof typeof STATUS_TONE];
export const OVERVIEW_ACTIVITY_LIMIT = 3;
// [77] Overview, as the approved mockup
/** "N handled this week" at the foot of the Overview's hero counts notices handled in the last this many days. */
export const OVERVIEW_HANDLED_DAYS = 7;
// [77] end

/**
 * [34] Contracts and deadlines (Journey D). The cancellation deadline is the renewal date
 * minus the notice period, unless a person set it by hand; it passes at the end of that
 * day in the contract's time zone, and stays overdue until someone records a decision.
 */
export const CONTRACT_DECISION = {renew: 'renew', cancel: 'cancel', renegotiate: 'renegotiate'} as const;
export const CONTRACT_DECISIONS = Object.values(CONTRACT_DECISION);
export type ContractDecision = (typeof CONTRACT_DECISIONS)[number];
export const DEFAULT_CONTRACT_TIME_ZONE = 'UTC';
/** [40] The weekly digest covers Monday to Sunday in this time zone until a workspace picks another. */
export const DEFAULT_DIGEST_TIME_ZONE = 'UTC';
/** [40] The digest lists deadlines in these windows ahead of the day it is sent (spec §3 P1). */
export const DIGEST_DEADLINE_WINDOWS_DAYS = [30, 60, 90] as const;
/** [40] How an audit event records a setting switched on or off. */
export const SETTING_SWITCH = {on: 'on', off: 'off'} as const;
/** [40] Days in the week a digest covers, Monday to Sunday. */
export const DIGEST_WEEK_DAYS = 7;
/** Longest notice period a contract takes (10 years); longer is a 400. */
export const CONTRACT_NOTICE_PERIOD_MAX_DAYS = 3650;
/** Longest note on a decision; longer is a 400. */
export const CONTRACT_DECISION_NOTE_MAX_LENGTH = 1000;
/** A cancellation deadline within this many days raises a notice in the Deadline category; within the second, it is medium severity. */
export const DEADLINE_NOTICE_DAYS = 90;
export const DEADLINE_NOTICE_SOON_DAYS = 30;
/** What on the app a deadline notice is about. */
export const CONTRACT_COMPONENT = 'Contract';
/** The two dialogs of the Licences tab. */
export const LICENCE_DIALOG = {contract: 'contract', decision: 'decision'} as const;
export type LicenceDialog = (typeof LICENCE_DIALOG)[keyof typeof LICENCE_DIALOG];
/** Who made a contract version that the migration copied from the application's own dates. */
export const CONTRACT_COPIED_BY = 'Copied from the application (migration 0013)';

/** The kinds of date the Overview lists. */
export const DATE_KIND = {notice: 'notice', renewal: 'renewal'} as const;
export type DateKind = (typeof DATE_KIND)[keyof typeof DATE_KIND];

/** How many audit events an application's Activity tab shows. */
export const APP_ACTIVITY_LIMIT = 50;

/** Longest text kept for a notice title and summary. */
export const NOTICE_TITLE_MAX_LENGTH = 300;
export const NOTICE_SUMMARY_MAX_LENGTH = 2000;

/** Longest repository URL accepted. */
export const REPOSITORY_URL_MAX_LENGTH = 500;
/** [80] Longest application website accepted. */
export const WEBSITE_URL_MAX_LENGTH = 500;

/**
 * [80] Fetching an application's icon from its website (a URL a user typed, so every limit is tight): the whole
 * fetch, redirects included, gets this long; at most this many redirects per address; the page and the image are
 * read up to these sizes.
 */
export const ICON_FETCH_TIMEOUT_MS = 5_000;
export const ICON_MAX_REDIRECTS = 3;
/** Only the page's head is read, up to `</head>` or this many bytes, whichever comes first. */
export const ICON_HEAD_MAX_BYTES = 64 * 1024;
export const ICON_MAX_BYTES = 256 * 1024;
/** How long a host name may take to resolve (one try), within the fetch's own time limit. */
export const ICON_DNS_TIMEOUT_MS = 2_000;
/** "Fetch again" within this long of the last fetch answers that fetch, without fetching. */
export const ICON_FETCH_AGAIN_AFTER_MS = 60_000;
/** Browsers cache a served icon this long; its URL carries `?v=<fetchedAt>`, so a new icon is a new URL. */
export const ICON_CACHE_CONTROL = 'private, max-age=86400';
/** [80] Served with an SVG icon so no script or outside resource in it can run or load. */
export const SVG_ICON_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; sandbox";
export const NOSNIFF = 'nosniff';
/** [80] The query parameter on an icon's URL that changes when the icon does. */
export const ICON_VERSION_QUERY = 'v';
/** Where browsers look for a site's icon when its page names none. */
export const FAVICON_PATH = '/favicon.ico';

/** [80] The image types an icon may be stored as: the type its first bytes show, never only what the server said. */
export const ICON_TYPE = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
} as const;
export const ICON_TYPES = Object.values(ICON_TYPE);
export type IconType = (typeof ICON_TYPES)[number];
/** Content types a server may answer an icon with; `image/vnd.microsoft.icon` is the registered name of `.ico`. */
export const ICON_ANSWER_TYPES: readonly string[] = [...ICON_TYPES, 'image/vnd.microsoft.icon'];

/** [80] Why the last icon fetch stored no icon. The words are in `ICON_FAILURE_WORDS` (UI copy). */
export const ICON_FAILURE = {
  /** The address, or one it redirected to, is not public (private, loopback, link-local, metadata), or not http(s). */
  blockedAddress: 'blocked_address',
  /** The site did not answer in time, or not at all. */
  unreachable: 'unreachable',
  /** The site answered, but no icon it names (nor /favicon.ico) could be read. */
  notFound: 'not_found',
  /** What came back was not an image of an allowed type, or was too large. */
  notAnImage: 'not_an_image',
  tooManyRedirects: 'too_many_redirects',
  /** The address, or one it redirected to, names a port other than 80 (http) or 443 (https). */
  blockedPort: 'blocked_port',
} as const;
export const ICON_FAILURES = Object.values(ICON_FAILURE);
export type IconFailure = (typeof ICON_FAILURES)[number];


/** The one workspace every request uses until sign-in exists. */
export const DEFAULT_WORKSPACE_SLUG = 'default';
export const DEFAULT_WORKSPACE_NAME = 'Default workspace';
/** [107] The second tenant the local and e2e seed (scripts/db-seed.ts) adds beside the default workspace, for tenant isolation checks. */
export const DEMO_SECOND_TENANT_SLUG = 'lagoon-demo-tenant';
export const DEMO_SECOND_TENANT_NAME = 'Lagoon Demo Tenant';
/** [81] The longest workspace name. */
export const WORKSPACE_NAME_MAX_LENGTH = 80;
/** [81] An invitation not accepted within this many days expires: it is never accepted after, and shows as expired. */
export const INVITATION_DAYS = 14;
/**
 * [111] Sign-up is open, so anyone can be an Admin and invite: each person (or, for an API key, each workspace's keys)
 * sends at most this many invitations per window, counted from the invitations themselves.
 */
export const INVITATION_RATE_LIMIT = 20;
export const INVITATION_RATE_WINDOW_MS = MS_PER_HOUR;
/** [90] How long a read-only share link works: 14 days unless the Admin picks another length, never more than 90. */
export const SHARE_LINK_DEFAULT_DAYS = 14;
export const SHARE_LINK_MAX_DAYS = 90;
/** [90] Random bytes in a share link's token (256 bits), written as base64url: 43 characters. */
export const SHARE_TOKEN_BYTES = 32;
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** [90] The public summary answers at most this many requests per visitor address per window. */
export const SHARE_VIEW_RATE_LIMIT = 30;
export const SHARE_VIEW_RATE_WINDOW_MS = 60_000;
/** [81] The browser channel the register's tabs share: a tab that lands in another workspace tells the others to reload. */
export const WORKSPACE_CHANNEL = 'app-register-workspace';
/** [81] The slug of a workspace whose name has no letters or digits to make one from. */
export const WORKSPACE_SLUG_FALLBACK = 'workspace';
/**
 * [111] Sign-up is open, so workspace creation is limited: at most this many new workspaces per person, and as many per
 * visitor address (an IPv6 /64 counts as one), in each window; and against bulk sign-up, a sign-up (a workspace started
 * by someone in no workspace) only while everyone together made fewer than WORKSPACE_CREATE_RATE_LIMIT_TOTAL in the
 * window (as [91] caps everyone's checks). People already in a workspace are never held up by that cap.
 */
export const WORKSPACE_CREATE_RATE_LIMIT = 10;
export const WORKSPACE_CREATE_RATE_LIMIT_TOTAL = 100;
export const WORKSPACE_CREATE_RATE_WINDOW_MS = MS_PER_HOUR;
/** [111] What a request's address is counted as when it cannot be read: all such requests share one count. */
export const WORKSPACE_CREATE_UNKNOWN_ADDRESS = 'unknown';
/** [111] The advisory lock sign-ups take in turn, so a burst of them never counts past WORKSPACE_CREATE_RATE_LIMIT_TOTAL. */
export const WORKSPACE_SIGN_UP_LOCK = 'workspace-sign-ups';

export const PERSON_STATUS = {
  active: 'active',
  left: 'left',
} as const;
export const PERSON_STATUSES = Object.values(PERSON_STATUS);
export type PersonStatus = (typeof PERSON_STATUSES)[number];

export const NOTICE_ALERT_STATUS = {
  scheduled: 'scheduled',
  /** Its deliveries are queued (one per recipient); each delivery has its own state. */
  sent: 'sent',
  acknowledged: 'acknowledged',
} as const;

/**
 * [35] One email to one recipient for one alert checkpoint. `sending` is claimed by a run;
 * a claim the run never finished (a crash) becomes `interrupted` and is never resent on its
 * own, because it may have gone out: a person retries it from Settings. `failed` is retried
 * with backoff. `skipped` was no longer right to send (the person left, the deadline moved or
 * passed, a decision was recorded, a later reminder for the same deadline was due): the
 * reason is kept in `last_error`, and it is never sent.
 */
export const DELIVERY_STATUS = {pending: 'pending', sending: 'sending', sent: 'sent', failed: 'failed', interrupted: 'interrupted', skipped: 'skipped'} as const;
export const DELIVERY_STATUSES = Object.values(DELIVERY_STATUS);
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
/** A failed delivery is tried this many times in all, waiting 1, 2, 4, 8 hours between tries. */
export const DELIVERY_MAX_ATTEMPTS = 5;
export const DELIVERY_RETRY_BASE_MINUTES = 60;
/** A `sending` claim older than this is a run that stopped mid-send. */
export const DELIVERY_STALE_MINUTES = 15;
/** Longest stored delivery error (the error's name only: never an address or a message that could quote one). */
export const DELIVERY_ERROR_MAX_LENGTH = 200;
/** How many recent deliveries Settings › Notifications lists. */
export const DELIVERY_LIST_LIMIT = 50;
/** Most extra people one workspace's reminders can go to; a longer list is a 400. */
export const ALERT_RECIPIENTS_MAX = 100;
export const NOTICE_ALERT_STATUSES = Object.values(NOTICE_ALERT_STATUS);
export type NoticeAlertStatus = (typeof NOTICE_ALERT_STATUSES)[number];

export const OWNERSHIP_ROLE = {
  owner: 'owner',
  backupOwner: 'backup_owner',
} as const;
export const OWNERSHIP_ROLES = Object.values(OWNERSHIP_ROLE);

export const OWNERSHIP_CHANGE_REASON = {
  leaver: 'leaver',
  manual: 'manual',
} as const;
export const OWNERSHIP_CHANGE_REASONS = Object.values(OWNERSHIP_CHANGE_REASON);

/** [79] How access to an application was recorded: by hand in App Register, from a CSV file, or through the API (a script or an AI agent). */
export const ACCESS_SOURCE = {manual: 'manual', csv: 'csv', api: 'api'} as const;
export const ACCESS_SOURCES = Object.values(ACCESS_SOURCE);
export type AccessSource = (typeof ACCESS_SOURCES)[number];
/** [79] The longest note on someone's access, and the longest reason for its removal. */
export const ACCESS_NOTE_MAX_LENGTH = 500;
/** [79] The reason the leaver checklist gives when it marks access removed. */
export const ACCESS_REMOVAL_REASON_LEAVING = 'Leaving';
/** [79] What a leaver hand-over moves to someone else: an app they own or back up, or an open notice assigned to them. */
export const HAND_OVER_ITEM = {owner: 'owner', backupOwner: 'backup_owner', notice: 'notice'} as const;
export const HAND_OVER_ITEMS = Object.values(HAND_OVER_ITEM);
export type HandOverItem = (typeof HAND_OVER_ITEMS)[number];
/** [79] The access CSV: these headers in any order (app_name and person_email are required). People are matched by email. */
export const ACCESS_CSV_COLUMN = {appName: 'app_name', personEmail: 'person_email', personName: 'person_name', note: 'note'} as const;
export const ACCESS_CSV_COLUMNS = Object.values(ACCESS_CSV_COLUMN);
export const ACCESS_CSV_REQUIRED = [ACCESS_CSV_COLUMN.appName, ACCESS_CSV_COLUMN.personEmail] as const;

/** Sort orders accepted by `GET /api/apps?sort=`. */
export const APP_SORT = {
  name: 'name',
  noticeDeadline: 'notice_deadline',
} as const;
export const APP_SORTS = Object.values(APP_SORT);
export type AppSort = (typeof APP_SORTS)[number];

/** Query parameter names the JSON API reads. */
export const API_QUERY = {
  kind: 'kind',
  sort: 'sort',
  noticeDeadlineWithinDays: 'noticeDeadlineWithinDays',
  status: 'status',
  appId: 'appId',
  severity: 'severity',
  category: 'category',
  state: 'state',
  noticeId: 'noticeId',
  matchId: 'matchId',
  limit: 'limit',
  before: 'before',
  /** [50] Governance history: the period, its custom dates, an owner and a kind of change. */
  period: 'period',
  from: 'from',
  to: 'to',
  ownerId: 'ownerId',
  change: 'change',
  /** [39] CSV import: what to do with duplicates, and the dry run's plan the commit must still match. */
  onDuplicate: 'onDuplicate',
  planHash: 'planHash',
  /** [96] The asset import: the lines of the file the person accepted. */
  accept: 'accept',
  /** [113] The organisation (and Azure DevOps project) whose repositories a token without one lists. */
  organization: 'organization',
  project: 'project',
} as const;

/** Postgres error codes the services translate into user errors. */
export const PG_ERROR_CODE = {
  uniqueViolation: '23505',
  checkViolation: '23514',
} as const;

/** HTTP headers the API reads. */
export const API_HEADER = {
  authorization: 'authorization',
  idempotencyKey: 'idempotency-key',
  contentType: 'content-type',
  contentLength: 'content-length',
  userAgent: 'user-agent',
  wwwAuthenticate: 'www-authenticate',
  /** [51] The governance PDF downloads as a file and is never cached. */
  contentDisposition: 'content-disposition',
  cacheControl: 'cache-control',
  /** [59] Where a request really came in, behind the platform's proxy: for links handed to people. */
  forwardedHost: 'x-forwarded-host',
  forwardedProto: 'x-forwarded-proto',
  /** [91] The host a page request was sent to, for a share link when APP_PUBLIC_URL is not set. */
  host: 'host',
  /** [90] The visitor's address, for rate-limiting the public share page; the UI server passes it on. */
  forwardedFor: 'x-forwarded-for',
  retryAfter: 'retry-after',
  /** [156] How many requests GitHub's rate limit has left: 0 when it is spent. */
  rateLimitRemaining: 'x-ratelimit-remaining',
  /** [80] Served with every stored icon; and where a redirect points. */
  contentTypeOptions: 'x-content-type-options',
  contentSecurityPolicy: 'content-security-policy',
  location: 'location',
  accept: 'accept',
  /** [106] Where the browser says a request came from (Fetch Metadata): page downloads refuse another site. */
  secFetchSite: 'sec-fetch-site',
} as const;

/** [106] The Sec-Fetch-Site values a page download accepts: this site itself, or the person typing or bookmarking it. */
export const FETCH_SITE = {sameOrigin: 'same-origin', none: 'none'} as const;

export const JSON_CONTENT_TYPE = 'application/json';
export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';
/** [59] The AI agent guide downloads as a Markdown file. */
export const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';
export const AGENT_GUIDE_FILE_NAME = 'app-register-agent-guide.md';

/** [89] The MCP server for AI assistants: where it is served, how it names itself, and its tools. */
export const MCP_PATH = '/api/mcp';
export const MCP_SERVER_NAME = 'app-register';
/** Kept equal to `version` in server.json (a test checks it). */
export const MCP_SERVER_VERSION = '1.0.0';
/** One JSON-RPC body: room for the largest deploy report, which a tool call carries. */
export const MCP_REQUEST_MAX_BYTES = 4 * 1024 * 1024;
/** What a client must accept to talk Streamable HTTP. */
export const MCP_ACCEPT = 'application/json, text/event-stream';
export const MCP_TOOL = {
  currentWorkspace: 'current_workspace',
  listApplications: 'list_applications',
  addApplication: 'add_application',
  recordPackages: 'record_packages',
  recordAccess: 'record_access',
  listNotices: 'list_notices',
  listPeople: 'list_people',
  addPerson: 'add_person',
} as const;
/** [89] JSON-RPC 2.0's code for a request the server will not take (here: a batch, which MCP 2025-06-18 dropped). */
export const JSON_RPC_INVALID_REQUEST = -32600;

/**
 * [46] Generated notice summaries (D12: extractive only, no LLM). A notice whose source text is at least this long gets
 * one: its first sentences, quoted as they are, at most this many characters.
 */
export const GENERATED_SUMMARY_MIN_SOURCE_CHARS = 400;
export const GENERATED_SUMMARY_MAX_CHARS = 240;
/** What the audit trail records for the setting. */
export const SETTING_STATE = {on: 'on', off: 'off'} as const;
export const PDF_CONTENT_TYPE = 'application/pdf';
export const NO_STORE = 'no-store';

/**
 * [110] What a daily job call covered, in its answer: `all` when the operator's job credential ran it for every workspace.
 * An answer without `scope` covered the caller's own workspace only, as before.
 */
export const DAILY_JOB_SCOPE = {all: 'all'} as const;
/**
 * [110] How long one daily job call keeps starting work: workspaces, and their outbound reads (each repository, each
 * Azure and Entra ID call, each package and hosting lookup). A read already started is cut off at it. The job waits
 * 280 s per call (infra/main.bicep): 240 s of reads + 40 s for the database writes of the workspace in progress = 280 s.
 */
export const DAILY_JOB_CALL_DEADLINE_MS = 240_000;
/**
 * [110] How long one workspace's package checks may take in a daily job call, never past the call's deadline. Then the
 * call moves on to that workspace's other work and the next workspace, so no workspace's packages use the whole call.
 */
export const DAILY_JOB_DEPENDENCY_SHARE_MS = 60_000;
/** [110] The error a workspace's entry names when the daily job call's deadline passed before its turn: it was not started. */
export const DAILY_JOB_NOT_REACHED = 'NotReached';
/**
 * [102] An answer's count of the parts of a workspace's work that failed (a CIMA entity whose calendar run threw) while
 * the rest ran: above 0, the daily job reads that workspace as failed, with this error name, so a part failing every
 * day never looks green.
 */
export const DAILY_JOB_PART_ERRORS = 'errors';
export const DAILY_JOB_PART_FAILED = 'PartFailed';
/**
 * [110] A source the daily job call's deadline stopped before its read could start or go on: it keeps what it had.
 * Also the name of an answer's count of such sources or rows.
 */
export const SOURCE_NOT_READ = 'notRead';
/** [110] Postgres' time before every other: in the daily job's order, a source never read or checked counts as the oldest. */
export const NEVER_DONE_TIME = '-infinity';

/** HTTP status codes the API answers with and the UI reacts to. */
export const HTTP_STATUS = {
  ok: 200,
  created: 201,
  noContent: 204,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  unprocessable: 422,
  tooManyRequests: 429,
  serverError: 500,
  serviceUnavailable: 503,
} as const;

export const BEARER_PREFIX = 'Bearer ';

/** Every API key starts with this, so a leaked one is easy to spot in code or logs. */
export const API_KEY_PREFIX = 'ar_';

/**
 * [37] A user's role in a workspace (spec §9). Admin manages users, sources, API keys and
 * notification rules; Member works on notices and apps.
 */
export const MEMBER_ROLE = {admin: 'admin', member: 'member'} as const;
export const MEMBER_ROLES = Object.values(MEMBER_ROLE);
export type MemberRole = (typeof MEMBER_ROLES)[number];
/** [37] Session tokens start with this, so the API tells them apart from API keys. */
export const SESSION_TOKEN_PREFIX = 'ars_';
/** [37] The httpOnly cookie that carries a signed-in user's session token in the browser. */
export const SESSION_COOKIE = 'app_register_session';
/** [37] A session ends this many days after sign-in, or at sign-out. */
export const SESSION_DAYS = 7;

/**
 * [59] Connecting an AI agent: the agent asks for a connection and shows its user a short code; the user approves it
 * in the browser while signed in; the agent then picks up, once, a session that acts as that user for a short while.
 */
export const AGENT_SESSION_MINUTES = 60;
/** How long a request waits for the user's approval and for the agent to pick up its session. */
export const AGENT_REQUEST_MINUTES = 10;
/** How often the guide tells an agent to ask whether its request was approved. */
export const AGENT_POLL_SECONDS = 5;
export const AGENT_NAME_MAX_LENGTH = 60;
export const AGENT_DEFAULT_NAME = 'AI agent';
/** The code's letters: no vowels (no words) and nothing easy to misread (0/O, 1/I). Two groups of four. */
export const AGENT_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';
export const AGENT_CODE_GROUP = 4;
export const AGENT_CONNECTION_STATUS = {pending: 'pending', approved: 'approved', denied: 'denied', delivered: 'delivered'} as const;
export const AGENT_CONNECTION_STATUSES = Object.values(AGENT_CONNECTION_STATUS);
export type AgentConnectionStatus = (typeof AGENT_CONNECTION_STATUSES)[number];
/** What an agent is told when it asks for its session: the stored status, or expired once its time is up. */
export const AGENT_PICKUP_STATUS = {...AGENT_CONNECTION_STATUS, expired: 'expired'} as const;
export const AGENT_PICKUP_STATUSES = Object.values(AGENT_PICKUP_STATUS);
export type AgentPickupStatus = (typeof AGENT_PICKUP_STATUSES)[number];
/** The approver's answer to an agent's request. */
export const AGENT_DECISION = {approve: 'approve', deny: 'deny'} as const;
export const AGENT_DECISIONS = Object.values(AGENT_DECISION);
export type AgentDecision = (typeof AGENT_DECISIONS)[number];
/** [37] Password rules (D8: email and password, hashed with scrypt). */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;
/** [37] After this many failed sign-ins in a row, the account is locked for SIGN_IN_LOCK_MINUTES. */
export const SIGN_IN_MAX_FAILURES = 5;
export const SIGN_IN_LOCK_MINUTES = 15;
export const USER_NAME_MAX_LENGTH = 100;

/** [37] The `GET`/`DELETE /api/sessions/:id` segment for the caller's own session. */
export const CURRENT_SESSION = 'current';

/**
 * Fine-grained permissions a Settings-created API key may hold. Stored as rows
 * in `api_key_scopes`. A key with no scope rows is unrestricted (CLI / UI server).
 */
export const API_KEY_SCOPE = {
  appsRead: 'apps:read',
  appsWrite: 'apps:write',
  dependenciesRead: 'dependencies:read',
  dependenciesWrite: 'dependencies:write',
  hostingRead: 'hosting:read',
  hostingWrite: 'hosting:write',
  /** [85] Post deploy reports from a CI pipeline, and nothing else. */
  deploysWrite: 'deploys:write',
} as const;
export const API_KEY_SCOPES = Object.values(API_KEY_SCOPE);
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Scopes Settings attaches to every key it creates for the applications register. */
export const APPLICATIONS_REGISTER_SCOPES: readonly ApiKeyScope[] = [
  API_KEY_SCOPE.appsRead,
  API_KEY_SCOPE.appsWrite,
  API_KEY_SCOPE.dependenciesRead,
  API_KEY_SCOPE.dependenciesWrite,
  API_KEY_SCOPE.hostingRead,
  API_KEY_SCOPE.hostingWrite,
];
/** [85] The one scope of a deploy key, made for a CI pipeline. */
export const DEPLOY_REPORT_SCOPES: readonly ApiKeyScope[] = [API_KEY_SCOPE.deploysWrite];
/** [85] What a key from Settings or `POST /api/api-keys` is for: the applications register (default) or deploy reports. */
export const API_KEY_PURPOSE = {register: 'register', deploys: 'deploys'} as const;
export const API_KEY_PURPOSES = Object.values(API_KEY_PURPOSE);
export type ApiKeyPurpose = (typeof API_KEY_PURPOSES)[number];

/** How Settings and the API describe a key's scope list to a person. */
export const API_KEY_SCOPE_LABEL = {
  applicationsRegister: 'Applications register',
  deployReports: 'Deploy reports',
  fullAccess: 'Full access',
} as const;

/** Lifecycle of a listed API key. */
export const API_KEY_STATUS = {
  active: 'active',
  expired: 'expired',
  revoked: 'revoked',
} as const;
export const API_KEY_STATUSES = Object.values(API_KEY_STATUS);
export type ApiKeyStatus = (typeof API_KEY_STATUSES)[number];

/** Longest name a person may give an API key. */
export const API_KEY_NAME_MAX_LENGTH = 100;

/**
 * Monitoring data sources the app actually calls. Status is configured (keyless
 * and wired), reachable (at least one successful check stored), or unavailable
 * (checks have only failed).
 */
export const MONITORING_SOURCE_ID = {
  npmRegistry: 'npm_registry',
  osv: 'osv',
  endOfLifeDate: 'endoflife_date',
} as const;

export const MONITORING_SOURCE_STATUS = {
  configured: 'configured',
  reachable: 'reachable',
  unavailable: 'unavailable',
} as const;
export const MONITORING_SOURCE_STATUSES = Object.values(MONITORING_SOURCE_STATUS);
export type MonitoringSourceStatus = (typeof MONITORING_SOURCE_STATUSES)[number];

/** How long a repeat of a request with the same Idempotency-Key is answered without running it again. */
export const IDEMPOTENCY_KEY_TTL_HOURS = 24;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/**
 * What a POST or PATCH answered about. A repeat of the request (same
 * Idempotency-Key) reads that row again instead of replaying a stored body.
 */
export const RESOURCE_KIND = {
  app: 'app',
  person: 'person',
  dependency: 'dependency',
  hosting: 'hosting',
  noticeAlert: 'notice_alert',
  /** An import answers with counts, not a row; they are stored beside the key. */
  dependencyImport: 'dependency_import',
  /** [39] A CSV import of applications; like a dependency import, it is replayed from its counts. */
  appImport: 'app_import',
  apiKey: 'api_key',
  noticeMatch: 'notice_match',
  notice: 'notice',
  user: 'user',
  /** [44] A recorded relationship. */
  relationship: 'relationship',
  /** [79] Someone's access to an application (recorded, or marked removed). */
  access: 'app_access',
  /** [79] A CSV import of access; replayed from its counts. */
  accessImport: 'access_import',
  /** [79] A leaver hand-over: replayed as the person's footprint as it is now. */
  handOver: 'hand_over',
  /** [81] A workspace created or renamed, and an invitation sent or revoked. */
  workspace: 'workspace',
  invitation: 'workspace_invitation',
  /** [53] A code-host token (add, rotate, or revoke). */
  sourceCredential: 'source_credential',
  /** [85] A proposal decided (accepted or ignored). */
  proposal: 'proposal',
  /** [87] The Microsoft Entra ID connection (connected or disconnected); a replay never shows the secret. */
  entraConnection: 'entra_connection',
  /** [90] A read-only share link (created or revoked); a replay never shows the token again. */
  shareLink: 'share_link',
  /** [86] The workspace's Azure connection (connected or its secret replaced); a replay never shows the secret. */
  azureConnection: 'azure_connection',
  /** [84] "Add N applications": replayed from its counts, with the apps still added without their repository. */
  discoveryAdd: 'discovery_add',
  /** [93] A CIMA legal entity (added, changed or archived), and a role on one (given or removed). */
  legalEntity: 'legal_entity',
  entityRole: 'entity_role',
  /** [97] A CIMA provider (added, changed or apps linked), and an outsourcing arrangement (added, changed or terminated). */
  cimaProvider: 'cima_provider',
  cimaArrangement: 'cima_arrangement',
  /** [94] A control pack version (loaded, reviewed or published), and one control of an entity (applicability changed or approved). */
  controlPack: 'control_pack',
  entityControl: 'entity_control',
  /** [96] A legal entity's asset: an application of the register linked to it, with its CIMA facts. */
  entityAsset: 'entity_asset',
  /** [100] A CIMA incident: every incident write answers with the incident as it is now. */
  cimaIncident: 'cima_incident',
  /** [95] An evidence record of a legal entity, and a finding. */
  evidence: 'cima_evidence',
  finding: 'cima_finding',
  /** [95] A legal entity's evidence retention periods (its id is the entity's). */
  evidenceRetention: 'cima_evidence_retention',
  /** [99] A risk (added, changed or approved), and an entity's risk policy (its id is the entity's). */
  cimaRisk: 'cima_risk',
  cimaRiskPolicy: 'cima_risk_policy',
  /** [98] A contract agreement: every write to it, its versions, clauses and obligations answers with it. And an entity's contract reminders. */
  cimaAgreement: 'cima_agreement',
  contractReminders: 'contract_reminders',
  /** [101] A legal entity's assessments and board (its id is the entity's): every write answers with all of it as it is now. */
  cimaAssessments: 'cima_assessments',
  /** [103] One technical security evidence task; the tasks set up (the entity's id); a CSV import of results (counts). */
  securityTask: 'cima_security_task',
  securityTasks: 'cima_security_tasks',
  securityImport: 'cima_security_import',
  /** [104] A continuity plan, a recovery exercise and an exit task: each write answers with the record as it is now. */
  continuityPlan: 'continuity_plan',
  recoveryExercise: 'recovery_exercise',
  exitTask: 'exit_task',
  /** [102] An entity's calendar reminder offsets (its id is the entity's), and one calendar reminder delivery. */
  calendarReminders: 'calendar_reminders',
  calendarDelivery: 'calendar_delivery',
  /** [106] A snapshot of a legal entity's inspection reports: generating and approving it answer with it. */
  reportSnapshot: 'cima_report_snapshot',
} as const;
export const RESOURCE_KINDS = Object.values(RESOURCE_KIND);
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
/** Resource kinds whose replay is the counts stored with the key, not a row read again. */
export const COUNTED_RESOURCE_KINDS = [RESOURCE_KIND.dependencyImport, RESOURCE_KIND.appImport, RESOURCE_KIND.accessImport, RESOURCE_KIND.discoveryAdd, RESOURCE_KIND.securityImport] as const;
export type CountedResourceKind = (typeof COUNTED_RESOURCE_KINDS)[number];
export function isCounted(kind: string): kind is CountedResourceKind {
  return (COUNTED_RESOURCE_KINDS as readonly string[]).includes(kind);
}

export const HTTP_METHOD = {
  get: 'GET',
  post: 'POST',
  patch: 'PATCH',
  delete: 'DELETE',
} as const;

/** Methods that must send an Idempotency-Key. */
export const IDEMPOTENT_METHODS = [HTTP_METHOD.post, HTTP_METHOD.patch] as const;

/** Widest `noticeDeadlineWithinDays` window (100 years); wider is a 400 from the API. */
export const NOTICE_WINDOW_MAX_DAYS = 36_500;

/** Selector value meaning "no filter" on list pages. */
export const FILTER_ALL = 'all';

/** The API stores money as whole cents; the UI shows and takes currency units. */
export const CENTS_PER_UNIT = 100;

/** How a dependency got on an app. An import only ever removes rows it created itself. */
export const DEPENDENCY_SOURCE = {
  manual: 'manual',
  import: 'import',
} as const;
export const DEPENDENCY_SOURCES = Object.values(DEPENDENCY_SOURCE);
export type DependencySource = (typeof DEPENDENCY_SOURCES)[number];

export const BYTES_PER_KB = 1024;
export const BYTES_PER_MB = 1024 * BYTES_PER_KB;

/**
 * [55] How many rows the workspace export reads at a time while streaming a table into the ZIP.
 * Small enough that peak memory stays bounded as the audit trail grows; large enough to keep the export moving.
 */
export const WORKSPACE_EXPORT_BATCH_SIZE = 1000;

/**
 * [55] Unread ZIP bytes allowed in the response stream before the producer waits for the consumer (backpressure).
 */
export const WORKSPACE_EXPORT_STREAM_HIGH_WATER_BYTES = 64 * 1024;

/**
 * [55] A download that reads nothing for this long is stopped: its snapshot rolls back and its database connection
 * is freed, so a stalled client cannot hold one of the pool's connections.
 */
export const WORKSPACE_EXPORT_STALL_MS = 60 * MS_PER_SECOND;

/** [55] Longest a workspace export may run, checked between chunks; past it the snapshot rolls back. */
export const WORKSPACE_EXPORT_MAX_MS = 15 * 60 * MS_PER_SECOND;

/** [55] The only error a reader of the export stream sees: never the database's message, which can hold names. */
export const WORKSPACE_EXPORT_FAILED_MESSAGE = 'Workspace export failed';

/** [55] Why an export stopped early, as the error's name (the log keeps only the name and the database code). */
export const WORKSPACE_EXPORT_STOP = {
  cancelled: 'WorkspaceExportCancelled',
  stalled: 'WorkspaceExportStalled',
  tooLong: 'WorkspaceExportTooLong',
} as const;

/**
 * [55] Extra JS heap (`heapUsed`) the streaming export may hold while the consumer discards chunks.
 * Batches, ZIP headers and temporary strings fit under this; buffering the ZIP (or each large CSV) whole again
 * does not. Native/WASM growth from the database driver is not counted (PGlite's arrayBuffers swell when
 * reading a long audit trail). ADV41-8 / ADV41-8b assert against this budget.
 */
export const WORKSPACE_EXPORT_MEMORY_BUDGET_BYTES = 48 * BYTES_PER_MB;

/** Largest package.json / package-lock.json the import accepts (5 MB of text). */
export const DEPENDENCY_IMPORT_MAX_BYTES = 5 * BYTES_PER_MB;

/** npm's own limit for a package name; also the longest dependency name the register stores. */
export const DEPENDENCY_NAME_MAX_LENGTH = 214;
/** Longest version (or range, tag, URL) the register stores; semver's own limit. */
export const DEPENDENCY_VERSION_MAX_LENGTH = 256;
/** The range that means "any version"; an empty range in a package.json means the same. */
export const ANY_VERSION_RANGE = '*';

/** Why the last registry check of a dependency gave no full answer. */
export const DEPENDENCY_CHECK_ERROR = {
  /** Not on the public npm registry: private, misspelt, or not an npm package. */
  notFound: 'not_found',
  /** The registry or advisory source did not answer (or answered nonsense); the previous result is kept. */
  unavailable: 'unavailable',
  /** The tracked version is a range or tag, so advisories cannot be checked for it. */
  invalidVersion: 'invalid_version',
} as const;
export const DEPENDENCY_CHECK_ERRORS = Object.values(DEPENDENCY_CHECK_ERROR);
export type DependencyCheckError = (typeof DEPENDENCY_CHECK_ERRORS)[number];

export const ADVISORY_SEVERITY = {
  critical: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
  /** The advisory source gave no severity. */
  unknown: 'unknown',
} as const;
export const ADVISORY_SEVERITIES = Object.values(ADVISORY_SEVERITY);
export type AdvisorySeverity = (typeof ADVISORY_SEVERITIES)[number];

/**
 * [130] Indirect packages: the runtime packages a lockfile installs that are not direct dependencies. Critical and High
 * advisories on them count (status, at-risk counts, score, notices, alerts, digest), and so does an unrated one, as on
 * a direct package: unknown is a gap, never a pass. Moderate and Low ones are shown only.
 */
export const COUNTED_INDIRECT_SEVERITIES: readonly AdvisorySeverity[] = [ADVISORY_SEVERITY.critical, ADVISORY_SEVERITY.high, ADVISORY_SEVERITY.unknown];
/** [130] Most direct packages stored as bringing in one indirect package; `via_count` keeps how many there are. */
export const INDIRECT_VIA_MAX = 20;
/** [130] How many indirect packages one check asks OSV about before it writes their answers (OSV only, no npm call). */
export const INDIRECT_CHECK_SLICE = 1000;
/** [130] Most rows one insert writes, so a 3,000-package lockfile is a few statements, never one per package. */
export const INDIRECT_WRITE_CHUNK = 1000;
/**
 * [130] Most folders looked in when working out what brings each indirect package in, across a whole lockfile: each
 * folder Node would try for each dependency link counts. Past this the packages are still read, without "brought in
 * by", so a crafted file cannot hold a request for long.
 */
export const INDIRECT_WALK_MAX_STEPS = 1_000_000;
/**
 * [130] Most `node_modules` folders a lockfile path may nest. npm 7+ hoists, so a real lockfile nests a few deep; a
 * package nested deeper is still read, without "brought in by", and what it needs is not followed.
 */
export const INDIRECT_NESTING_MAX = 32;
/** [130] Between the versions of one indirect package name in a notice match ("2.6.9, 3.2.7"), and in a list of them. */
export const INDIRECT_VERSIONS_SEPARATOR = ', ';
/** [130] The subject of the one change fact an import, read or deploy records for its indirect packages. */
export const INDIRECT_PACKAGES_SUBJECT = 'indirect packages';

/** Who recorded an advisory on a dependency: a person by hand, or the OSV check. */
export const ADVISORY_SOURCE = {
  manual: 'manual',
  osv: 'osv',
} as const;
export const ADVISORY_SOURCES = Object.values(ADVISORY_SOURCE);
export type AdvisorySource = (typeof ADVISORY_SOURCES)[number];

/** What an app's health score is made of. Each dimension reports its own deductions. */
export const HEALTH_DIMENSION = {
  dependencies: 'dependencies',
  hosting: 'hosting',
  licence: 'licence',
  pricing: 'pricing',
} as const;
export const HEALTH_DIMENSIONS = Object.values(HEALTH_DIMENSION);
export type HealthDimension = (typeof HEALTH_DIMENSIONS)[number];

export const HEALTH_STATUS = {
  ok: 'ok',
  attention: 'attention',
  critical: 'critical',
  /** Nothing recorded to check. */
  na: 'na',
  /** [31] The last check failed: the last good reading is kept but never shown as healthy. */
  stale: 'stale',
} as const;
export const HEALTH_STATUSES = Object.values(HEALTH_STATUS);
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

/** A score starts here and loses points per deduction, never going below zero. */
export const HEALTH_MAX_SCORE = 100;
/** Below this a score is `critical`. */
export const HEALTH_CRITICAL_BELOW = 80;
/** Below this (and not critical) a score is `attention`; at or above it the app is healthy. */
export const HEALTH_ATTENTION_BELOW = 95;

/** Points one known advisory costs, by severity. Unknown severity counts as medium so it is never ignored. */
export const ADVISORY_POINTS: Record<AdvisorySeverity, number> = {
  critical: 10,
  high: 5,
  medium: 2,
  low: 0,
  unknown: 2,
};
/** Points a runtime dependency costs when its tracked version is a major / a minor version behind the latest. */
export const MAJOR_BEHIND_POINTS = 3;
export const MINOR_BEHIND_POINTS = 1;
/** Points a dependency costs when its tracked version is a range or tag: its advisories cannot be checked. */
export const RANGE_VERSION_POINTS = 1;
/**
 * [36] Points a licensing or pricing notice a person entered, or an undecided cancellation deadline,
 * takes off, by severity. On the hosting scale, so a critical one makes the app critical and a
 * high or medium one makes it need attention.
 */
export const ENTERED_NOTICE_POINTS: Record<EnteredNoticeSeverity, number> = {critical: 25, high: 12, medium: 6, low: 2};
/** [36] Which health dimension an entered notice counts under. */
export const ENTERED_NOTICE_DIMENSION: Record<EnteredNoticeCategory, HealthDimension> = {
  [NOTICE_CATEGORY.licensing]: HEALTH_DIMENSION.licence,
  [NOTICE_CATEGORY.pricing]: HEALTH_DIMENSION.pricing,
};
/** [36] What the match of an entered notice names as the part of the app it concerns. */
export const ENTERED_NOTICE_COMPONENT: Record<EnteredNoticeCategory, string> = {[NOTICE_CATEGORY.licensing]: 'Licence terms', [NOTICE_CATEGORY.pricing]: 'Pricing'};
/** [36] Longest link a person can give with an entered notice. */
export const ENTERED_NOTICE_URL_MAX_LENGTH = 500;
/** [36] Most apps one entered notice can be linked to in one request. */
export const ENTERED_NOTICE_APPS_MAX = 100;

/**
 * [32] Which scoring a workspace uses. v1 is 100 minus fixed points per finding (the
 * default); v2 weighs each finding for the app (docs/product/scoring.md) and needs
 * stakeholder approval before it is turned on in UAT or PROD.
 */
export const SCORING_VERSION = {v1: 'v1', v2: 'v2'} as const;
export const SCORING_VERSIONS = Object.values(SCORING_VERSION);
export type ScoringVersion = (typeof SCORING_VERSIONS)[number];
export const DEFAULT_SCORING_VERSION: ScoringVersion = SCORING_VERSION.v1;

/** v2: how much a finding counts for the app's business criticality; not set counts as medium. */
export const SCORING_CRITICALITY_FACTOR: Record<AppCriticality, number> = {low: 0.75, medium: 1, high: 1.25, critical: 1.5};
/** v2: a finding on an app recorded only outside production counts half; no environments recorded counts in full. */
export const SCORING_NON_PRODUCTION_FACTOR = 0.5;
/** v2: a finding we are less sure of counts less; a low-confidence one (a provider-wide notice) never lowers the score. */
export const SCORING_CONFIDENCE_FACTOR: Record<MatchConfidence, number> = {high: 1, medium: 0.75, low: 0};
/** v2: an end of support still ahead counts more the closer it is (within N days → factor); one already past counts in full. */
export const SCORING_DEADLINE_FACTOR: readonly {withinDays: number; factor: number}[] = [
  {withinDays: 30, factor: 1.5},
  {withinDays: 60, factor: 1},
  {withinDays: 90, factor: 0.5},
];
/**
 * [33] What made a score change (spec §8 check 24): a source check, an edit to the data
 * the score reads, or time passing (a date such as an end of support came). Notices from a
 * source do not move scores; the findings behind them do. [36] A notice a person entered is
 * its own finding: entering, linking or handling it does.
 */
export const SCORE_CAUSE = {
  dependencyCheck: 'dependency_check',
  hostingCheck: 'hosting_check',
  dailyCheck: 'daily_check',
  appEdit: 'app_edit',
  dependencyEdit: 'dependency_edit',
  hostingEdit: 'hosting_edit',
  contractEdit: 'contract_edit',
  scoringChange: 'scoring_change',
  /** Recorded just before an edit, so a change that dates brought since the last reading is not blamed on the edit. */
  timePassed: 'time_passed',
  noticeEntered: 'notice_entered',
  noticeAction: 'notice_action',
  /** [36] Every app re-scored when the server starts: a new release can change the scoring rules. */
  startUp: 'start_up',
} as const;
export const SCORE_CAUSES = Object.values(SCORE_CAUSE);
export type ScoreCause = (typeof SCORE_CAUSES)[number];
/** How many deductions that came or went a score-change note names, each way. */
export const SCORE_CHANGE_NOTE_ITEMS = 3;

/** Longest approval note when switching scoring; longer is a 400. */
export const SCORING_APPROVAL_NOTE_MAX_LENGTH = 500;
/** v2: below this share of monitorable items with a reading, an app that would read healthy shows "Insufficient data" instead. */
export const SCORING_MIN_COVERAGE_PERCENT = 50;

export const VERSION_LAG = {
  major: 'major',
  minor: 'minor',
} as const;
export type VersionLag = (typeof VERSION_LAG)[keyof typeof VERSION_LAG];

/** The free, keyless sources dependency monitoring reads. Only package names and versions are ever sent. */
export const NPM_REGISTRY_URL = 'https://registry.npmjs.org';
/**
 * [157] Hosts a lockfile's download URL (`resolved`) names for a package from the npm registry: npm's own, and the
 * mirror yarn writes by default. A package downloaded from any other host (a vendor's CDN, a git host) is recorded with
 * that host, as the advisory database tracks npm's versions only.
 */
export const NPM_REGISTRY_HOSTS: readonly string[] = ['registry.npmjs.org', 'registry.yarnpkg.com'];
/**
 * [159] The path of a tarball in an npm registry's layout (`…/<name>/-/<name>-<version>.tgz`). A download URL of this
 * shape on another host is a private mirror of the npm registry (Artifactory, Nexus, Verdaccio): the same npm versions,
 * so no host is recorded. A vendor's tarball (cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz) and GitLab's /-/archive/…
 * do not match.
 */
export const NPM_TARBALL_PATH_PATTERN = /\/-\/[^/]+\.tgz$/;
/** [157] The longest host name stored for a package from elsewhere (DNS's limit). */
export const SOURCE_HOST_MAX_LENGTH = 253;
/** [157] A host name as stored and shown: lower-case DNS labels of letters, digits and hyphens, dot-separated; no port, path or credentials. */
export const SOURCE_HOST_PATTERN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
/** [157] A git URL as npm writes it (`git+https://…`, `git+ssh://…`): the prefix comes off before the URL is read. */
export const GIT_URL_PREFIX = 'git+';
/** [157] What every download URL holds after its scheme (https://, git+ssh://). */
export const URL_SCHEME_SEPARATOR = '://';
export const OSV_API_URL = 'https://api.osv.dev/v1';
/** [42] GitHub's REST API (read-only calls only). */
export const GITHUB_API_URL = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';
/** [43] Azure DevOps Services' REST API (read-only calls only). */
export const AZURE_DEVOPS_URL = 'https://dev.azure.com';
export const AZURE_DEVOPS_API_VERSION = '7.1';
/** [87] Microsoft's sign-in host (the client-credentials token) and Microsoft Graph (read-only calls only). */
export const ENTRA_LOGIN_URL = 'https://login.microsoftonline.com';
export const MICROSOFT_GRAPH_URL = 'https://graph.microsoft.com';
/** [87] The Graph permissions the app registration is granted, as one client-credentials scope. */
export const MICROSOFT_GRAPH_SCOPE = `${MICROSOFT_GRAPH_URL}/.default`;
/**
 * [87] The tenants that own Microsoft's own (first-party) applications, such as Graph Explorer and Office 365 apps:
 * Microsoft Services and Microsoft's corporate tenant. Their service principals are never proposed.
 */
export const MICROSOFT_FIRST_PARTY_TENANTS = ['f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47'] as const;
/** [87] How far back sign-ins are counted: the people who signed in to each app in the last 30 days. */
export const ENTRA_SIGN_IN_WINDOW_DAYS = 30;
/** [87] Most pages of service principals (999 each) and of sign-ins (1000 each) one read follows; more is a failure, never a cut list. */
export const ENTRA_MAX_APP_PAGES = 20;
export const ENTRA_MAX_SIGN_IN_PAGES = 200;
/** [87] Longest client secret accepted (Entra secrets are about 40 characters). */
export const ENTRA_SECRET_MAX_LENGTH = 400;
/** [87] What an audit event says happened to the Entra ID connection. */
export const ENTRA_CONNECTION_CHANGE = {connected: 'connected', disconnected: 'disconnected'} as const;
export type EntraConnectionChange = (typeof ENTRA_CONNECTION_CHANGE)[keyof typeof ENTRA_CONNECTION_CHANGE];

/** [44] What an app can depend on. */
export const RELATIONSHIP_TARGET = {app: 'app', api: 'api', dataStore: 'data_store', service: 'service'} as const;
export const RELATIONSHIP_TARGETS = Object.values(RELATIONSHIP_TARGET);
export type RelationshipTarget = (typeof RELATIONSHIP_TARGETS)[number];
/** [44] How a relationship was verified: entered by a person, or imported from a named source. There is no unverified kind. */
export const RELATIONSHIP_VERIFICATION = {person: 'person', source: 'source'} as const;
export const RELATIONSHIP_VERIFICATIONS = Object.values(RELATIONSHIP_VERIFICATION);
export type RelationshipVerification = (typeof RELATIONSHIP_VERIFICATIONS)[number];

/** [42] Code hosts a repository can be linked from. */
export const SOURCE_PROVIDER = {github: 'github', azureDevOps: 'azure_devops'} as const;
export const SOURCE_PROVIDERS = Object.values(SOURCE_PROVIDER);
export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];
/**
 * [42] The only files read from a linked repository, at its root on the default branch: a lockfile first (exact
 * versions), else package.json (decision D18). [132] Which lockfile, when there are several, follows `chooseManifest`
 * (`src/lib/lockfile-choice.ts`). No other content is read or stored.
 */
export const MANIFEST_FILE = {npmLockfile: 'package-lock.json', pnpmLockfile: 'pnpm-lock.yaml', yarnLockfile: 'yarn.lock', packageJson: 'package.json'} as const;
export const MANIFEST_FILES = Object.values(MANIFEST_FILE);
export type ManifestFile = (typeof MANIFEST_FILES)[number];
/** [132] The lockfiles a repository may hold, in the order a tie between them is settled. */
export const LOCKFILES = [MANIFEST_FILE.npmLockfile, MANIFEST_FILE.pnpmLockfile, MANIFEST_FILE.yarnLockfile] as const;
export type Lockfile = (typeof LOCKFILES)[number];
/** [133] The files a repository read asks for, in order, when package.json names no lockfile (`chooseManifest`). */
export const MANIFEST_READ_ORDER = [MANIFEST_FILE.packageJson, ...LOCKFILES] as const;
/** [132] package.json's `packageManager` field ("pnpm@9.15.0") names the tool, and so the lockfile, the project uses. */
export const PACKAGE_MANAGER_LOCKFILE: Record<string, Lockfile> = {npm: MANIFEST_FILE.npmLockfile, pnpm: MANIFEST_FILE.pnpmLockfile, yarn: MANIFEST_FILE.yarnLockfile};
/** [132] The pnpm-lock.yaml formats read: pnpm 8 writes 6.0 (6.1 by some), pnpm 9 and 10 write 9.0. */
export const PNPM_LOCKFILE_FORMATS = ['6.0', '6.1', '9.0'] as const;
/** [132] The importer of a pnpm workspace that is the project at the repository root; the others are not read. */
export const PNPM_ROOT_IMPORTER = '.';
/** [132] Most other importers of a pnpm workspace listed as not read. */
export const UNREAD_IMPORTERS_MAX = 50;
/** [132] What a package file read left aside, so the Dependencies tab can say so: another lockfile, or a workspace project. */
export const PACKAGE_FILE_SKIP = {otherLockfile: 'other_lockfile', unreadImporter: 'unread_importer'} as const;
export const PACKAGE_FILE_SKIPS = Object.values(PACKAGE_FILE_SKIP);
export type PackageFileSkip = (typeof PACKAGE_FILE_SKIPS)[number];
/**
 * [132] A dependency on a local folder or file (pnpm `link:` and `file:`, npm `file:`): no registry knows it, so it cannot be
 * checked. [133] Nor a yarn `portal:` folder, a `patch:` applied to a package, or a `workspace:` package.
 */
export const LOCAL_VERSION_PREFIXES = ['link:', 'file:', 'portal:', 'patch:', 'workspace:'] as const;
/**
 * [155] What a GitHub repository read found of its production deploys (GitHub deployments): the newest successful one was
 * read, its commit has no lockfile, there is none, the token cannot read Deployments, [156] GitHub's rate limit was
 * reached, or GitHub's answer could not be used this time (an error, a file over the limit): the read goes on either way.
 */
export const GITHUB_DEPLOY_READ = {read: 'read', noLockfile: 'no_lockfile', none: 'none', noAccess: 'no_access', rateLimited: 'rate_limited', failed: 'failed'} as const;
export const GITHUB_DEPLOY_READS = Object.values(GITHUB_DEPLOY_READ);
export type GithubDeployRead = (typeof GITHUB_DEPLOY_READS)[number];
/** [155] The build id of a deploy report recorded from a GitHub deployment: this prefix, then the deployment's id. */
export const GITHUB_DEPLOYMENT_BUILD_PREFIX = 'github-deployment-';
/** [155] Most production deployments, newest first, whose latest status one read asks for. */
export const GITHUB_DEPLOYMENT_STATUS_READS_MAX = 5;
/** [131] What Check now's repository read came to: read a package file, failed (or found none), or no repository is linked. */
export const CHECK_READ_STATUS = {read: 'read', failed: 'failed', notLinked: 'not_linked'} as const;
export const CHECK_READ_STATUSES = Object.values(CHECK_READ_STATUS);
export type CheckReadStatus = (typeof CHECK_READ_STATUSES)[number];
/**
 * [131] What came of Check now's notice update: done, failed (the sync logged an error), or not started because Check
 * now ran out of time before the check. Only `updated` makes what is resolved and still open current.
 */
export const CHECK_NOTICES = {updated: 'updated', failed: 'failed', notChecked: 'not_checked'} as const;
export const CHECK_NOTICES_STATUSES = Object.values(CHECK_NOTICES);
export type CheckNoticesStatus = (typeof CHECK_NOTICES_STATUSES)[number];
/**
 * [131] Where an app's stored package versions came from, by the change log's latest fact for each package: a production
 * deploy report or a repository read. `unknown`: no fact gives the version (entered by hand, or from a file sent to the
 * import API, neither of which is recorded as a fact, or set before facts were kept), so neither who nor when is known.
 */
export const STORED_VERSIONS_ORIGIN = {deployReport: 'deploy_report', repository: 'repository', unknown: 'unknown'} as const;
export const STORED_VERSIONS_ORIGINS = Object.values(STORED_VERSIONS_ORIGIN);
export type StoredVersionsOrigin = (typeof STORED_VERSIONS_ORIGINS)[number];
/**
 * [131] How long Check now keeps starting work: the repository read, then the package checks with the time left. Well
 * inside the 240 s a request may take, so the writes after the last read and the answer always fit.
 */
export const CHECK_NOW_DEADLINE_MS = 120_000;
/** [131] The Dependencies tab's repository panel, which Check now's "See Source repository" scrolls to. */
export const REPOSITORY_PANEL_ANCHOR = 'source-repository';
/** [143] The most connected tokens tried, one after another, to read the repository an application's Code link names. */
export const CODE_LINK_MAX_TOKENS = 5;
/** [143] How long linking the Code links of saved applications may take, after the save answers; Check now links any it does not reach. */
export const CODE_LINK_ON_SAVE_DEADLINE_MS = 30_000;
/** [143] How long linking a workspace's Code links on a code host may take after a token for it is connected; Check now links any it does not reach. */
export const CODE_LINK_ON_CONNECT_DEADLINE_MS = 300_000;
/** [143] Applications Sources and syncing names on a code host's row before "and N more". */
export const CODE_LINK_APPS_NAMED = 5;
/** [143] A Code link's web hosts: Azure DevOps (`dev.azure.com/{organization}/{project}/_git/{repository}`), its older `{organization}.visualstudio.com/{project}/_git/{repository}`, and a clone address's suffix. */
export const AZURE_DEVOPS_WEB_HOST = 'dev.azure.com';
export const AZURE_DEVOPS_LEGACY_HOST_SUFFIX = '.visualstudio.com';
export const AZURE_DEVOPS_GIT_SEGMENT = '_git';
export const GIT_SUFFIX = '.git';
/** [42] Labels and owner or repository names are short. */
export const SOURCE_NAME_MAX_LENGTH = 100;
/** [42] How long a call to a code host may take. */
export const SOURCE_TIMEOUT_MS = 15_000;
export const OSV_ADVISORY_PAGE_URL = 'https://osv.dev/vulnerability';
export const OSV_ECOSYSTEM_NPM = 'npm';
/** Sent as User-Agent on every monitoring request. No personal or workspace data. */
export const MONITORING_USER_AGENT = 'app-register';
export const MONITORING_TIMEOUT_MS = 8_000;
/** At most this many monitoring requests are in flight at once. */
export const MONITORING_CONCURRENCY = 6;
/** OSV accepts up to 1000 queries per batch. */
export const OSV_BATCH_SIZE = 500;
/** Most pages of advisory ids followed for one batch (OSV pages long answers with `next_page_token`). */
export const OSV_MAX_PAGES = 10;
/** Largest answer read from the registry or OSV; anything longer counts as no answer. */
export const MONITORING_MAX_RESPONSE_BYTES = BYTES_PER_MB;
/** Largest status feed or endoflife.date document read (the big provider feeds run to a few hundred KB); longer counts as no answer. */
export const HOSTING_FEED_MAX_RESPONSE_BYTES = 4 * BYTES_PER_MB;
/**
 * Longest the check that follows a write (import, add, edit) may hold up its response.
 * Whatever is not checked by then stays unchecked until the next refresh.
 */
export const MONITORING_FOLLOW_UP_BUDGET_MS = 15_000;
/**
 * [110] How many of an app's packages a check asks npm, then OSV, about before it writes their answers and goes on to
 * the next slice, in least recently tried order. A check cut short keeps every slice it finished, so an app too big for
 * one check is checked through over a few.
 */
export const DEPENDENCY_CHECK_SLICE = 200;
/** Limits on what is stored of one advisory; anything longer is cut (or, for an id, dropped). */
export const ADVISORY_ID_MAX_LENGTH = 100;
export const ADVISORY_SUMMARY_MAX_LENGTH = 300;
export const ADVISORY_MAX_ALIASES = 20;
/** [129] A Not affected record's reason, trimmed: at least this long (a real explanation) and at most this long. */
export const NOT_AFFECTED_REASON_MIN_LENGTH = 10;
export const NOT_AFFECTED_REASON_MAX_LENGTH = 1000;
/** [129] How a sync's closing note starts when a Not affected record closed the match; who marked it is added when read. */
export const NOT_AFFECTED_CLOSING_NOTE = 'marked Not affected';

// [77] Application detail
/** What a package's Status cell says on the Dependencies tab, worst first. */
export const PACKAGE_STATE = {
  /** Known advisories: their severity pills. */
  advisories: 'advisories',
  /** The status pill and why: not checked, check failed, stale or a version range. */
  check: 'check',
  updateAvailable: 'update_available',
  upToDate: 'up_to_date',
} as const;
export type PackageState = (typeof PACKAGE_STATE)[keyof typeof PACKAGE_STATE];

// [85] Sync engine: deploy reports, the change log and proposals
/** Where a fact or a proposal came from. Later sources ([86] Azure, [87] Entra ID) add theirs here. */
export const SYNC_SOURCE = {deployReport: 'deploy_report', github: 'github', azureDevOps: 'azure_devops', azure: 'azure', entraId: 'entra_id', fileImport: 'file_import'} as const;
export const SYNC_SOURCES = Object.values(SYNC_SOURCE);
export type SyncSource = (typeof SYNC_SOURCES)[number];
/** How a source is named to people, and as the source of a relationship an API key accepts. */
export const SYNC_SOURCE_LABEL: Record<SyncSource, string> = {
  [SYNC_SOURCE.deployReport]: 'Deploy report',
  [SYNC_SOURCE.github]: 'GitHub',
  [SYNC_SOURCE.azureDevOps]: 'Azure DevOps',
  [SYNC_SOURCE.entraId]: 'Microsoft Entra ID',
  [SYNC_SOURCE.azure]: 'Azure',
  /** [130] A package file someone imported: only its indirect packages' one line is a fact. */
  [SYNC_SOURCE.fileImport]: 'Package file import',
};
/** The sync source of a repository read from each code host. */
export const SYNC_SOURCE_OF_PROVIDER: Record<SourceProvider, SyncSource> = {
  [SOURCE_PROVIDER.github]: SYNC_SOURCE.github,
  [SOURCE_PROVIDER.azureDevOps]: SYNC_SOURCE.azureDevOps,
};
/** What a fact in the change log records. Facts are applied for you; they never need a decision. */
export const CHANGE_KIND = {
  packageAdded: 'package_added',
  packageRemoved: 'package_removed',
  packageChanged: 'package_changed',
  /** A notice's match closed: after a production deploy, the check found the advisory no longer applies to what runs. */
  noticeResolved: 'notice_resolved',
  /** [87] How many people signed in to a SaaS app in the register, in the last 30 days, changed (Microsoft Entra ID). */
  signInPeopleChanged: 'sign_in_people_changed',
  /** [86] An Azure resource linked to the app reports another runtime (subject: the resource's name). */
  runtimeChanged: 'runtime_changed',
  /** [130] One line for every indirect package an import, read or deploy moved (subject INDIRECT_PACKAGES_SUBJECT, to: how many). */
  indirectPackagesChanged: 'indirect_packages_changed',
  /** [130] A Critical or High advisory the check after a deploy found on an indirect package (subject: the package). */
  advisoryFound: 'advisory_found',
} as const;
export const CHANGE_KINDS = Object.values(CHANGE_KIND);
export type ChangeKind = (typeof CHANGE_KINDS)[number];
/** [131] The change log's facts about a package (what Check now dates the stored versions by). */
export const PACKAGE_CHANGE_KINDS: readonly ChangeKind[] = [CHANGE_KIND.packageAdded, CHANGE_KIND.packageChanged, CHANGE_KIND.packageRemoved];
/** What a proposal asks a person to decide. Judgements are never applied without one. */
export const PROPOSAL_KIND = {
  thirdPartyService: 'third_party_service',
  /** [87] A SaaS app staff sign in to that the register does not list yet: accepting adds it to the register. */
  saasApp: 'saas_app',
  /** [86] An Azure resource no tag links, whose repository or name points at the app: link it to the app? */
  azureLink: 'azure_link',
  /** [86] The same, in an environment the app does not list yet: add it as that environment of the app? */
  azureEnvironment: 'azure_environment',
  /** [84] A repository of a connected GitHub organisation or Azure DevOps project: accepting adds an in-house app linked to it. */
  repositoryApp: 'repository_app',
  /** [84] An Azure resource no tag links that matches no app: accepting adds an in-house app linked to it. */
  azureApp: 'azure_resource_app',
} as const;
export const PROPOSAL_KINDS = Object.values(PROPOSAL_KIND);
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export const PROPOSAL_STATUS = {open: 'open', accepted: 'accepted', ignored: 'ignored'} as const;
export const PROPOSAL_STATUSES = Object.values(PROPOSAL_STATUS);
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];
/** The answer to a proposal, as `POST /api/proposals/:id/decision` takes it. */
export const PROPOSAL_DECISION = {accept: 'accept', ignore: 'ignore'} as const;
export const PROPOSAL_DECISIONS = Object.values(PROPOSAL_DECISION);
export type ProposalDecision = (typeof PROPOSAL_DECISIONS)[number];
/** Package ecosystems a deploy report may list: npm first (the register's dependencies are npm packages). */
export const PACKAGE_ECOSYSTEM = {npm: 'npm'} as const;
export const PACKAGE_ECOSYSTEMS = Object.values(PACKAGE_ECOSYSTEM);
export type PackageEcosystem = (typeof PACKAGE_ECOSYSTEMS)[number];
/** Most packages one deploy report may list; a longer one is refused whole (a cut list would read as removals). */
export const DEPLOY_REPORT_MAX_PACKAGES = 5000;
/** Largest deploy report body read. */
export const DEPLOY_REPORT_MAX_BYTES = 2 * BYTES_PER_MB;
/** Longest build id, environment, component or commit a deploy report may carry. */
export const DEPLOY_FIELD_MAX_LENGTH = 200;
/** The environment whose deploy reports change an app's packages and notices; a report that names none is about it. */
export const DEPLOY_ENVIRONMENT_PRODUCTION = APP_ENVIRONMENT.production;
/** The pipeline component of a report that names none: an app deployed by one pipeline. */
export const DEPLOY_COMPONENT_DEFAULT = 'main';
/** While an app has a production deploy report this recent, the nightly repository re-read only adds packages it lacks. */
export const DEPLOYS_ARE_TRUTH_DAYS = 30;
/** [128] How many deploy reports one page of an app's deploy history lists, unless asked for fewer or more (at most the max). */
export const DEPLOY_HISTORY_PAGE_DEFAULT = 20;
export const DEPLOY_HISTORY_PAGE_MAX = 100;
/** [128] Most facts listed with one deploy report (a first deploy can add thousands); its counts still count them all. */
export const DEPLOY_REPORT_FACTS_MAX = 100;
/** [128] Most environments "Last deployed" names (production first, then the most recently deployed); the rest are counted. */
export const LAST_DEPLOYED_MAX_ENVIRONMENTS = 4;
/** [128] How many characters of a commit the Deploys tab shows; the copy button copies all of it. */
export const SHORT_COMMIT_LENGTH = 7;
/**
 * [150] A branch name a deploy report or a repository read may name: letters, digits and `. _ / + -`, as git branches
 * are in practice. Anything else is recorded as none by the API, and never shown or put in an AI agent's instructions.
 */
export const BRANCH_NAME_PATTERN = new RegExp(`^[A-Za-z0-9._/+-]{1,${DEPLOY_FIELD_MAX_LENGTH}}$`);
/**
 * [150] What the linked repository's last read has of a package that a production advisory names: a version at or
 * above the highest fixed version OSV lists for the advisory (`fixed`), the affected version itself (`same`), not the
 * package at all (`gone`), or another version App Register cannot confirm fixes it (`other`).
 */
/** [150] A full or short git commit: only such a commit is named in a notice's "where it runs" line. */
export const COMMIT_SHA_PATTERN = /^[0-9a-f]{7,64}$/i;
export const REPOSITORY_FIX = {fixed: 'fixed', same: 'same', gone: 'gone', other: 'other'} as const;
export const REPOSITORY_FIXES = Object.values(REPOSITORY_FIX);
export type RepositoryFix = (typeof REPOSITORY_FIXES)[number];
/** [40] Most changes the weekly digest names for one application; the rest are counted. */
export const DIGEST_CHANGES_PER_APP = 10;
/** How far back "New this week" reads facts and resolved notices. */
export const CHANGES_WINDOW_DAYS = 7;
// [84] Connect sources and bulk review
/** The proposals that are a new application ("candidates"): what the bulk review lists and adds. */
export const CANDIDATE_KINDS: readonly ProposalKind[] = [PROPOSAL_KIND.saasApp, PROPOSAL_KIND.repositoryApp, PROPOSAL_KIND.azureApp];
/**
 * [84] Candidates whose accepting links a source to the new app (a repository, an Azure resource): only an Admin with
 * full rights decides them (D18), and they wait in the bulk review instead of New this week (a source can find hundreds).
 */
export const LINKING_CANDIDATE_KINDS: readonly ProposalKind[] = [PROPOSAL_KIND.repositoryApp, PROPOSAL_KIND.azureApp];
/**
 * Most repositories one organisation or project is read for (one page of the code host's list): each costs 3 to 4 calls
 * inside the find request. Past it the find and the review say "Read the first 100 of N repositories".
 */
export const DISCOVERY_MAX_REPOSITORIES = 100;
/** Longest repository description kept; a longer one is cut. */
export const REPOSITORY_DESCRIPTION_MAX_LENGTH = 200;
/** Most candidates one "Add N applications" adds. */
export const DISCOVERY_MAX_ADD = DISCOVERY_MAX_REPOSITORIES + 200;
/** Why a candidate starts unticked: it does not look like an application. */
export const LEFT_OUT_REASON = {archived: 'archived', fork: 'fork', test: 'test'} as const;
export const LEFT_OUT_REASONS = Object.values(LEFT_OUT_REASON);
export type LeftOutReason = (typeof LEFT_OUT_REASONS)[number];
/**
 * [84] Why a candidate starts unticked in the review: a repository's stored reason, an Azure group of databases only, an
 * active application of its name already in the register (`inRegister`: Link to it instead), or that application already
 * holding another repository (`appHasRepository`). None of these but the stored reason is kept in the database.
 */
export const CANDIDATE_LEFT_OUT_REASON = {...LEFT_OUT_REASON, onlyDatabases: 'only_databases', inRegister: 'in_register', appHasRepository: 'app_has_repository'} as const;
export type CandidateLeftOutReason = (typeof CANDIDATE_LEFT_OUT_REASON)[keyof typeof CANDIDATE_LEFT_OUT_REASON];
/** A repository name that reads as tests or a sandbox: one of these words between separators. */
export const TEST_REPOSITORY_PATTERN = /(^|[-_. ])(test|tests|testing|sandbox)([-_. ]|$)/i;
/** The sources "Where are your apps?" offers. [86] Azure subscriptions joins when it is built: until then it is not listed. */
export const DISCOVERY_SOURCE = {github: 'github', azureDevOps: 'azure_devops', azure: 'azure', entraId: 'entra_id', csv: 'csv', aiAgent: 'ai_agent'} as const;
export const DISCOVERY_SOURCES = Object.values(DISCOVERY_SOURCE);
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];
// [91] The free public stack check
/** Largest pasted package.json, or one read from a public GitHub repository. */
export const STACK_CHECK_INPUT_MAX_BYTES = 256 * BYTES_PER_KB;
/** Most packages one check looks up: a bigger file is refused with words. */
export const STACK_CHECK_MAX_PACKAGES = 300;
/** Longest one check may take, outside calls included; past it the check answers "took too long". */
export const STACK_CHECK_BUDGET_MS = 20_000;
/** How long a result (and its share link) is kept. */
export const STACK_CHECK_RESULT_DAYS = 30;
/** Checks one visitor's address may run per day (UTC), and checks everyone together may run per day. */
export const STACK_CHECK_DAILY_LIMIT_PER_ADDRESS = 20;
export const STACK_CHECK_DAILY_LIMIT_TOTAL = 2000;
/**
 * Repository-URL checks everyone together may run per UTC hour: the check reads GitHub without an account, which
 * GitHub allows 60 times an hour per server address; the rest is left for retries and other reads. Past it, pasting
 * the package.json still works.
 */
export const STACK_CHECK_GITHUB_HOURLY_LIMIT = 40;
/** An IPv6 visitor is counted by their /64 network (what one home or server is usually given), not each address in it. */
export const STACK_CHECK_IPV6_PREFIX_GROUPS = 4;
/** The rate-limit row that counts every visitor's checks of the day; a visitor's row holds a 64-character hash. */
export const STACK_CHECK_ALL_VISITORS = 'all';
/** The rate-limit row that counts the day's repository-URL checks in one UTC hour: this prefix and the hour (`github-07`). */
export const STACK_CHECK_GITHUB_HOUR_PREFIX = 'github-';
/**
 * What a dependency that is not a registry version (a local path, a git or tarball URL, a workspace link) is stored and
 * shown as: never its text, which can hold a home folder's name or a token. It is not looked up anywhere.
 */
export const STACK_CHECK_SPEC_KIND = {localPath: 'local path', gitUrl: 'git URL', tarballUrl: 'tarball URL', other: 'not a registry version'} as const;
export const STACK_CHECK_SPEC_KINDS: readonly string[] = Object.values(STACK_CHECK_SPEC_KIND);
/** What a request's address is counted as when it cannot be read. */
export const STACK_CHECK_UNKNOWN_ADDRESS = 'unknown';
/** Longest project name kept from a package.json. */
export const STACK_CHECK_PROJECT_NAME_MAX_LENGTH = 100;
/** What one finding of the check is about. */
export const STACK_CHECK_FINDING = {advisory: 'advisory', endOfSupport: 'end_of_support', outdated: 'outdated'} as const;
export const STACK_CHECK_FINDINGS = Object.values(STACK_CHECK_FINDING);
export type StackCheckFinding = (typeof STACK_CHECK_FINDINGS)[number];
/** Where a runtime's version is read from in a package.json; shown as the finding's place. */
export const STACK_CHECK_NODE_ENGINE = 'engines.node';
/** endoflife.date's product for Node.js, and the npm packages whose releases endoflife.date tracks, with the name people know them by. */
export const STACK_CHECK_NODE_PRODUCT = {product: 'nodejs', label: 'Node.js'} as const;
export const STACK_CHECK_EOL_PACKAGES: Readonly<Record<string, {product: string; label: string}>> = {
  '@angular/core': {product: 'angular', label: 'Angular'},
  react: {product: 'react', label: 'React'},
  vue: {product: 'vue', label: 'Vue'},
  next: {product: 'nextjs', label: 'Next.js'},
  nuxt: {product: 'nuxt', label: 'Nuxt'},
  electron: {product: 'electron', label: 'Electron'},
  jquery: {product: 'jquery', label: 'jQuery'},
  '@nestjs/core': {product: 'nestjs', label: 'NestJS'},
  'ember-source': {product: 'emberjs', label: 'Ember'},
};
/** Public pages a finding links to as its source. */
export const END_OF_LIFE_PAGE_URL = 'https://endoflife.date';
export const NPM_PACKAGE_PAGE_URL = 'https://www.npmjs.com/package';
/** The only web hosts a repository URL may name; it is never fetched, only read for its owner and name. */
export const GITHUB_WEB_HOSTS: readonly string[] = ['github.com', 'www.github.com'];

/**
 * [83] A workspace's plan. New workspaces start free; a workspace from before plans has no plan stored (null) and is
 * never limited: it counts as paid. Only an operator changes it (`scripts/set-plan.ts`); there are no payments yet.
 */
export const PLAN = {free: 'free', paid: 'paid'} as const;
export const PLANS = Object.values(PLAN);
export type Plan = (typeof PLANS)[number];
/** [83] What the free plan holds per workspace: active applications, and connected sources (code hosts, Azure, Entra). Monitoring, notices, digests and share links are never limited. */
export const FREE_PLAN_LIMIT = {apps: 10, sources: 1} as const;
/** [83] What a plan limits, as the plan usage names it: active applications or connected sources. */
export const PLAN_ALLOWANCE = {apps: 'apps', sources: 'sources'} as const;
export type PlanAllowance = (typeof PLAN_ALLOWANCE)[keyof typeof PLAN_ALLOWANCE];
/** [83] The API's `code` on a 403 when a free workspace is at its limit, so the UI, scripts and agents can tell it apart. */
export const PLAN_LIMIT_ERROR = {apps: 'plan-limit-apps', sources: 'plan-limit-sources'} as const;
export const PLAN_LIMIT_ERRORS = Object.values(PLAN_LIMIT_ERROR);
export type PlanLimitErrorCode = (typeof PLAN_LIMIT_ERRORS)[number];

// [86] Azure connector (Resource Graph)
/** The only Azure hosts called: Microsoft sign-in for a token, and Azure Resource Manager for Resource Graph. Read-only. */
export const AZURE_LOGIN_URL = 'https://login.microsoftonline.com';
export const AZURE_MANAGEMENT_URL = 'https://management.azure.com';
export const AZURE_RESOURCE_GRAPH_API_VERSION = '2022-10-01';
/** Rows per Resource Graph page (its maximum), and most pages read; a larger estate is a failure, not a cut list. */
export const AZURE_PAGE_SIZE = 1000;
export const AZURE_MAX_PAGES = 10;
/** The tag that links a resource to an app by the app's id or exact name. Tag names are compared in lower case (Azure's are not case-sensitive). */
export const AZURE_APP_TAG = 'app-register';
/** Tags read for a resource's environment, in this order, compared in lower case. No other tag is used. */
export const AZURE_ENVIRONMENT_TAGS = ['environment', 'env'] as const;
/** Most tags a resource can have in Azure; a bag with more is not one Azure could answer, and none of it is used. */
export const AZURE_TAGS_MAX = 50;
/** One workspace's whole Azure read, every call included; past it, nothing is written. [110] In a daily job call each call is also cut off at the call's deadline (DAILY_JOB_CALL_DEADLINE_MS). */
export const AZURE_READ_DEADLINE_MS = 120_000;
/** What App Register reads from Azure. */
export const AZURE_RESOURCE_KIND = {appService: 'app_service', functionApp: 'function_app', containerApp: 'container_app', database: 'database'} as const;
export const AZURE_RESOURCE_KINDS = Object.values(AZURE_RESOURCE_KIND);
export type AzureResourceKind = (typeof AZURE_RESOURCE_KINDS)[number];
export const AZURE_RESOURCE_KIND_LABEL: Record<AzureResourceKind, string> = {
  [AZURE_RESOURCE_KIND.appService]: 'App Service',
  [AZURE_RESOURCE_KIND.functionApp]: 'Function App',
  [AZURE_RESOURCE_KIND.containerApp]: 'Container App',
  [AZURE_RESOURCE_KIND.database]: 'Database',
};
/** How a resource came to be linked to its app: by its tag, or by a person accepting a proposal. */
export const AZURE_LINK = {tag: 'tag', person: 'person'} as const;
export const AZURE_LINKS = Object.values(AZURE_LINK);
export type AzureLink = (typeof AZURE_LINKS)[number];
/** Longest resource name, group, subscription name, location or runtime kept; an id is longer. */
export const AZURE_NAME_MAX_LENGTH = 260;
export const AZURE_ID_MAX_LENGTH = 1000;
/** Most unlinked resources the Azure card lists by name; the rest are counted. */
export const AZURE_UNLINKED_SHOWN = 20;

// [88] Settings › Sources and syncing
/**
 * When the daily job runs, in UTC: the schedule of the Container Apps job in infra/main.bicep (`cronExpression: '17 5 * * *'`).
 * "Next run" is worked out from it, and `connected-sources.test.ts` fails if the two ever differ.
 */
export const DAILY_JOB_UTC = {hour: 5, minute: 17} as const;
/** The connected sources Sources and syncing lists, in this order (failing ones first). A code host's kind is its provider. */
export const CONNECTED_SOURCE_KIND = {
  github: SOURCE_PROVIDER.github,
  azureDevOps: SOURCE_PROVIDER.azureDevOps,
  azure: 'azure',
  entra: 'entra',
  deployReports: 'deploy_reports',
  mcp: 'mcp',
} as const;
export const CONNECTED_SOURCE_KINDS = Object.values(CONNECTED_SOURCE_KIND);
export type ConnectedSourceKind = (typeof CONNECTED_SOURCE_KINDS)[number];
/**
 * How a connected source's last read went. Failing: the last read failed, so it is never shown as fine. Partial: it
 * answered, but part of what it reads could not be (Entra ID sign-ins). Not read yet: it has never answered.
 */
export const SOURCE_SYNC_STATUS = {upToDate: 'up_to_date', partial: 'partial', failing: 'failing', notReadYet: 'not_read_yet'} as const;
export const SOURCE_SYNC_STATUSES = Object.values(SOURCE_SYNC_STATUS);
export type SourceSyncStatus = (typeof SOURCE_SYNC_STATUSES)[number];
/**
 * [85] The CI step's composite action, pinned to the full SHA of the commit that last changed it; docs/api.md shows the
 * same step. When `.github/actions/deploy-report/` changes, set `sha` to that commit and update docs/api.md with it.
 */
export const DEPLOY_ACTION = {
  repository: 'RaisinBread42/app-register',
  path: '.github/actions/deploy-report',
  script: 'deploy-report.mjs',
  sha: '3f84db0dc1734a95ed24b706df4467dfb0758250',
} as const;
/** Where a file of the action is shown on GitHub (`/<repository>/blob/<sha>/<path>`). */
export const GITHUB_WEB_URL = 'https://github.com';
/** [85] The secret a pipeline keeps its deploy key in, as the CI step names it. */
export const DEPLOY_KEY_SECRET = 'APP_REGISTER_DEPLOY_KEY';
/** [85] The address the CI step shows when this App Register is not served over https: the step refuses plain http. */
export const EXAMPLE_REGISTER_URL = 'https://register.example.com';
/** [88] Where "Connect a source" takes an Admin on Sources and syncing: the heading above the connector cards. */
export const CONNECT_A_SOURCE_ANCHOR = 'connect-a-source';

// [93] CIMA readiness: legal entities and entity roles (spec F01, §4 and §5; decisions C1, C2 and C9)
/** The licence a legal entity holds. An investment fund is a mutual fund or a private fund: R1 3.1 footnote 1 treats them apart. */
export const LICENCE_TYPE = {
  corporateServices: 'corporate_services',
  banking: 'banking',
  mutualFund: 'mutual_fund',
  privateFund: 'private_fund',
  insurance: 'insurance',
  vasp: 'vasp',
  other: 'other',
} as const;
export const LICENCE_TYPES = Object.values(LICENCE_TYPE);
export type LicenceType = (typeof LICENCE_TYPES)[number];
/** Whether CIMA regulates the entity. Null until someone records it, and then it shows as a gap. */
export const REGULATED_STATUS = {regulated: 'regulated', applying: 'applying', notRegulated: 'not_regulated'} as const;
export const REGULATED_STATUSES = Object.values(REGULATED_STATUS);
export type RegulatedStatus = (typeof REGULATED_STATUSES)[number];
/** The entity's own risk profile. Null until someone records it, and then it shows as a gap. */
export const ENTITY_RISK_PROFILE = {low: 'low', medium: 'medium', high: 'high'} as const;
export const ENTITY_RISK_PROFILES = Object.values(ENTITY_RISK_PROFILE);
export type EntityRiskProfile = (typeof ENTITY_RISK_PROFILES)[number];
/** C9: a new legal entity's time zone. */
export const DEFAULT_ENTITY_TIME_ZONE = 'America/Cayman';
export const LEGAL_NAME_MAX_LENGTH = 200;
export const GOVERNING_BODY_MAX_LENGTH = 200;
/** Most reporting contacts one entity names. */
export const ENTITY_CONTACTS_MAX = 20;

/** C2: the roles a signed-in person can have on one legal entity. A workspace Admin is the tenant admin of every entity (C1). */
export const ENTITY_ROLE = {
  complianceOwner: 'compliance_owner',
  contributor: 'contributor',
  independentReviewer: 'independent_reviewer',
  readOnlyAuditor: 'read_only_auditor',
} as const;
export const ENTITY_ROLES = Object.values(ENTITY_ROLE);
export type EntityRole = (typeof ENTITY_ROLES)[number];

/**
 * [93] S02: what a CIMA route does to a legal entity's records. Every CIMA route names one in `handle()` (`entity`), and
 * the server checks the caller's role against ENTITY_ACTION_ROLES. `manage` is the compliance owner's alone: changing the
 * entity's profile and settings, and publishing control packs. What only a tenant admin may do (add or archive an entity,
 * give or remove roles) is `isAdminOnly` as well.
 */
export const ENTITY_ACTION = {read: 'read', record: 'record', approve: 'approve', manage: 'manage'} as const;
export const ENTITY_ACTIONS = Object.values(ENTITY_ACTION);
export type EntityAction = (typeof ENTITY_ACTIONS)[number];
/** Which entity roles may do each action. A read-only auditor only reads; a contributor records but never approves or publishes. */
export const ENTITY_ACTION_ROLES: Record<EntityAction, readonly EntityRole[]> = {
  [ENTITY_ACTION.read]: ENTITY_ROLES,
  [ENTITY_ACTION.record]: [ENTITY_ROLE.complianceOwner, ENTITY_ROLE.contributor],
  [ENTITY_ACTION.approve]: [ENTITY_ROLE.complianceOwner, ENTITY_ROLE.independentReviewer],
  [ENTITY_ACTION.manage]: [ENTITY_ROLE.complianceOwner],
};
/** Whether a tenant admin, or someone with `role` on the entity (null: none), may do `action`. The server and the pages share it. */
export function mayOnEntity(action: EntityAction, role: EntityRole | null, isTenantAdmin: boolean): boolean {
  return isTenantAdmin || (role !== null && ENTITY_ACTION_ROLES[action].includes(role));
}
/**
 * [93] Audit subjects of CIMA records. Their events are read only behind the entity's role check, never in the
 * register's activity (`GET /api/audit-events`) or Governance › History, which every member of the workspace reads.
 */
export const CIMA_AUDIT_SUBJECTS: readonly string[] = [
  AUDIT_SUBJECT.legalEntity,
  AUDIT_SUBJECT.entityRole,
  AUDIT_SUBJECT.controlPack,
  AUDIT_SUBJECT.entityControl,
  AUDIT_SUBJECT.cimaIncident,
  AUDIT_SUBJECT.incidentNotification,
  // [97]
  AUDIT_SUBJECT.cimaProvider,
  AUDIT_SUBJECT.cimaArrangement,
  // [95]
  AUDIT_SUBJECT.evidence,
  AUDIT_SUBJECT.finding,
  // [99]
  AUDIT_SUBJECT.cimaRisk,
  // [98]
  AUDIT_SUBJECT.cimaAgreement,
  AUDIT_SUBJECT.agreementClause,
  AUDIT_SUBJECT.agreementObligation,
  // [101]
  AUDIT_SUBJECT.cimaAssessment,
  AUDIT_SUBJECT.boardDecision,
  AUDIT_SUBJECT.boardAction,
  // [104]
  AUDIT_SUBJECT.continuityPlan,
  AUDIT_SUBJECT.recoveryExercise,
  AUDIT_SUBJECT.exitTask,
  // [106]
  AUDIT_SUBJECT.reportSnapshot,
];

/** [93] The tabs of Governance › CIMA for one legal entity (spec §4), in order. Overview is the entity's own page. */
export const CIMA_TAB = {
  overview: 'overview',
  controls: 'controls',
  assets: 'assets',
  providers: 'providers',
  contracts: 'contracts',
  risks: 'risks',
  calendar: 'calendar',
  incidents: 'incidents',
  continuity: 'continuity',
  evidence: 'evidence',
  /** [101] The annual self-assessment, its attestations and the board's decisions and actions (spec F06). */
  assessment: 'assessment',
  reports: 'reports',
  settings: 'settings',
} as const;
export const CIMA_TABS = Object.values(CIMA_TAB);
export type CimaTab = (typeof CIMA_TABS)[number];
/** `/governance/cima/:id` (Overview) or `/governance/cima/:id/:tab`; the id is encoded so it can never leave its path segment. */
export function cimaEntityRoute(id: string, tab: CimaTab = CIMA_TAB.overview): string {
  const entity = `${ROUTES.governanceCima}/${encodeURIComponent(id)}`;
  return tab === CIMA_TAB.overview ? entity : `${entity}/${tab}`;
}

// [97] CIMA providers and outsourcing arrangements (spec F03; R1 §6.5, R2 outsourcing guidance)
export const PROVIDER_NAME_MAX_LENGTH = 200;
/** Free text on a provider or an arrangement: its services, exit plan, recovery commitments, evidence notes. */
export const PROVIDER_TEXT_MAX_LENGTH = 2000;
export const PROVIDER_URL_MAX_LENGTH = 500;
/** Most apps linked to a provider in one request, and most countries an arrangement names for each kind. */
export const PROVIDER_APPS_MAX = 100;
export const ARRANGEMENT_COUNTRIES_MAX = 30;
/** The materiality decision. Null is unknown: never read as not material (F03). */
export const MATERIALITY = {material: 'material', notMaterial: 'not_material'} as const;
export const MATERIALITIES = Object.values(MATERIALITY);
export type Materiality = (typeof MATERIALITIES)[number];
/** How critical the arrangement is to the entity. Null until someone records it. */
export const ARRANGEMENT_CRITICALITY = {critical: 'critical', high: 'high', medium: 'medium', low: 'low'} as const;
export const ARRANGEMENT_CRITICALITIES = Object.values(ARRANGEMENT_CRITICALITY);
export type ArrangementCriticality = (typeof ARRANGEMENT_CRITICALITIES)[number];
/** Where an arrangement stands. Terminated is set only by terminating it, which keeps it and its history. */
export const ARRANGEMENT_STATUS = {proposed: 'proposed', active: 'active', terminated: 'terminated'} as const;
export const ARRANGEMENT_STATUSES = Object.values(ARRANGEMENT_STATUS);
export type ArrangementStatus = (typeof ARRANGEMENT_STATUSES)[number];
/** The statuses a person sets by changing an arrangement; terminated has its own route. */
export const ARRANGEMENT_OPEN_STATUSES: readonly ArrangementStatus[] = [ARRANGEMENT_STATUS.proposed, ARRANGEMENT_STATUS.active];
/** Due diligence on the provider for this arrangement. Null is unknown, and a gap on a material arrangement. */
export const DUE_DILIGENCE_STATUS = {notStarted: 'not_started', inProgress: 'in_progress', complete: 'complete'} as const;
export const DUE_DILIGENCE_STATUSES = Object.values(DUE_DILIGENCE_STATUS);
export type DueDiligenceStatus = (typeof DUE_DILIGENCE_STATUSES)[number];
/** A country an arrangement names: where the service is run from, or where its data is held. */
export const LOCATION_KIND = {service: 'service', data: 'data'} as const;
export const LOCATION_KINDS = Object.values(LOCATION_KIND);
export type LocationKind = (typeof LOCATION_KINDS)[number];
/** An ISO 3166-1 alpha-2 country code, upper case. */
export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;
/** Every officially assigned ISO 3166-1 alpha-2 code: what the server accepts and the country pickers offer. */
export const ISO_COUNTRY_CODES: readonly string[] = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ', 'BA', 'BB', 'BD', 'BE',
  'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD',
  'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM',
  'DO', 'DZ', 'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM', 'HN', 'HR', 'HT', 'HU',
  'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN',
  'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME',
  'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM',
  'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI',
  'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK',
  'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
];
/** What an arrangement is missing. Each shows as a gap, never as a pass. */
export const ARRANGEMENT_GAP = {
  materialityUnknown: 'materiality_unknown',
  rationaleMissing: 'rationale_missing',
  contractMissing: 'contract_missing',
  dueDiligenceMissing: 'due_diligence_missing',
  exitEvidenceMissing: 'exit_evidence_missing',
  dataReturnEvidenceMissing: 'data_return_evidence_missing',
  ownerMissing: 'owner_missing',
  criticalityUnknown: 'criticality_unknown',
  serviceCountriesUnknown: 'service_countries_unknown',
  dataLocationsUnknown: 'data_locations_unknown',
  exitPlanMissing: 'exit_plan_missing',
  /** [99] The due diligence review is past its next review date (the reassessment policy). */
  dueDiligenceOverdue: 'due_diligence_overdue',
} as const;
export const ARRANGEMENT_GAPS = Object.values(ARRANGEMENT_GAP);
export type ArrangementGap = (typeof ARRANGEMENT_GAPS)[number];
/** Where a suggested provider name comes from in the register (AC4): an app's supplier, or its hosting provider. */
export const PROVIDER_SUGGESTION_SOURCE = {vendor: 'vendor', hosting: 'hosting'} as const;
export const PROVIDER_SUGGESTION_SOURCES = Object.values(PROVIDER_SUGGESTION_SOURCE);
export type ProviderSuggestionSource = (typeof PROVIDER_SUGGESTION_SOURCES)[number];
/** The register export's columns, in order. */
export const PROVIDER_CSV_COLUMNS = [
  'provider',
  'affiliate',
  'service',
  'non_it',
  'cyber_exposure',
  'materiality',
  'materiality_rationale',
  'criticality',
  'accountable_owner',
  'service_countries',
  'data_locations',
  'subcontractors',
  'start_on',
  'end_on',
  'status',
  'due_diligence',
  'due_diligence_on',
  'next_review_on',
  'exit_plan',
  'recovery_commitments',
  'contract_url',
  'linked_apps',
  'gaps',
] as const;
/** How the export writes an unknown value: named, so it is never read as a no. */
export const CSV_UNKNOWN = 'unknown';
/** [97] `/governance/cima/:id/providers/:providerId`: one provider's page. */
export function cimaProviderRoute(entityId: string, providerId: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.providers)}/${encodeURIComponent(providerId)}`;
}
/** [97] `/governance/cima/:id/providers/export`: the outsourcing register as a CSV file. */
export function cimaProvidersExportRoute(entityId: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.providers)}/${API_SUB_ROUTE.export}`;
}

// [99] CIMA risk register and due diligence (spec F05; R1 §6.1, R2 §6.5, §7.2, §10.2 and §13.3)
export const RISK_TITLE_MAX_LENGTH = 200;
export const RISK_TEXT_MAX_LENGTH = 2000;
/** Likelihood and impact are each scored 1 (lowest) to 5 (highest); null is not assessed yet, a gap. */
export const RISK_RATING_MIN = 1;
export const RISK_RATING_MAX = 5;
/** The product default score: likelihood × impact, so 1 to 25. The tolerance is a score on the same scale. */
export const RISK_SCORE_MAX = RISK_RATING_MAX * RISK_RATING_MAX;
/** How the entity treats a risk. Null until someone decides, a gap. */
export const RISK_TREATMENT = {mitigate: 'mitigate', accept: 'accept', transfer: 'transfer', avoid: 'avoid'} as const;
export const RISK_TREATMENTS = Object.values(RISK_TREATMENT);
export type RiskTreatment = (typeof RISK_TREATMENTS)[number];
/** What a risk is missing. Each shows as a gap, never as a pass. */
export const RISK_GAP = {
  inherentUnknown: 'inherent_unknown',
  residualUnknown: 'residual_unknown',
  treatmentMissing: 'treatment_missing',
  ownerMissing: 'owner_missing',
  reviewDateMissing: 'review_date_missing',
  reviewOverdue: 'review_overdue',
  notApproved: 'not_approved',
} as const;
export const RISK_GAPS = Object.values(RISK_GAP);
export type RiskGap = (typeof RISK_GAPS)[number];
/**
 * AC4, C9: the reassessment interval is a product policy (labelled "policy", not a CIMA rule), configurable per entity:
 * annual by default, and shorter for high-risk providers (arrangements whose criticality is critical or high).
 */
export const DEFAULT_REVIEW_MONTHS = 12;
export const REVIEW_MONTHS_MIN = 1;
export const REVIEW_MONTHS_MAX = 36;
export const HIGH_RISK_CRITICALITIES: readonly ArrangementCriticality[] = [ARRANGEMENT_CRITICALITY.critical, ARRANGEMENT_CRITICALITY.high];
export const TOLERANCE_APPROVAL_MAX_LENGTH = 200;
/** F05: what due diligence on a provider covers (R2 §13.3), one area each. */
export const DUE_DILIGENCE_AREA = {
  capability: 'capability',
  financialViability: 'financial_viability',
  security: 'security',
  independentAssurance: 'independent_assurance',
  jurisdictions: 'jurisdictions',
  subcontractors: 'subcontractors',
  dataIsolation: 'data_isolation',
  recovery: 'recovery',
  exit: 'exit',
} as const;
export const DUE_DILIGENCE_AREAS = Object.values(DUE_DILIGENCE_AREA);
export type DueDiligenceArea = (typeof DUE_DILIGENCE_AREAS)[number];
/** What was found for one area. An area not recorded yet is unknown: the review cannot be marked done. */
export const DUE_DILIGENCE_RESULT = {satisfactory: 'satisfactory', concern: 'concern', notApplicable: 'not_applicable'} as const;
export const DUE_DILIGENCE_RESULTS = Object.values(DUE_DILIGENCE_RESULT);
export type DueDiligenceResult = (typeof DUE_DILIGENCE_RESULTS)[number];
/** Results that need a note saying why. */
export const DUE_DILIGENCE_RESULTS_WITH_NOTE: readonly DueDiligenceResult[] = [DUE_DILIGENCE_RESULT.concern, DUE_DILIGENCE_RESULT.notApplicable];
/**
 * An exception to the review: requested, approved by another person, past its expiry day in the entity's time zone (the
 * gap is open again), or ended once the review it stood in for is marked done.
 */
export const EXCEPTION_STATUS = {pending: 'pending', inForce: 'in_force', expired: 'expired', ended: 'ended'} as const;
export const EXCEPTION_STATUSES = Object.values(EXCEPTION_STATUS);
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];
/** The furthest an exception may run: it covers a gap for a while, never for good. */
export const EXCEPTION_MAX_MONTHS = 12;
/**
 * The arrangement gaps an exception may cover. It covers only those open when it was approved (kept with it), and they
 * stay listed: an exception never erases a gap.
 */
export const EXCEPTION_COVERED_GAPS: readonly ArrangementGap[] = [ARRANGEMENT_GAP.dueDiligenceMissing, ARRANGEMENT_GAP.dueDiligenceOverdue];
/** The history note when a changed assessment withdraws a risk's approval (from the approver's id to none). */
export const RISK_APPROVAL_NOTE = 'approval';
/** The history notes of an exception: its expiry when asked for, its status when approved or ended (from/to). */
export const DUE_DILIGENCE_NOTE = {expiresOn: 'expiresOn', exceptionStatus: 'exceptionStatus'} as const;
/** The fields of an area the history names: `security.result` from/to, `security.notes` by name only. */
export const DUE_DILIGENCE_AREA_FIELD = {result: 'result', checkedOn: 'checkedOn', notes: 'notes'} as const;
export type DueDiligenceAreaField = (typeof DUE_DILIGENCE_AREA_FIELD)[keyof typeof DUE_DILIGENCE_AREA_FIELD];
export const dueDiligenceAreaNote = (area: DueDiligenceArea, field: DueDiligenceAreaField) => `${area}.${field}`;
/** The arrangement fields only the due diligence review writes: one source of truth for its status and dates. */
export const DUE_DILIGENCE_REVIEW_FIELDS = ['dueDiligenceStatus', 'dueDiligenceOn', 'nextReviewOn'] as const;
// [98] CIMA contract obligations and renewals (spec F04; R2 outsourcing guidance)
export const AGREEMENT_TITLE_MAX_LENGTH = 200;
/** Free text on an agreement: a clause's page reference and evidence, an obligation. */
export const AGREEMENT_TEXT_MAX_LENGTH = 2000;
/** Most arrangements one agreement covers. */
export const AGREEMENT_ARRANGEMENTS_MAX = 50;
/** The years an agreement's or an obligation's date may fall in: a typo such as 0999 or 20277 is refused, not worked with. */
export const AGREEMENT_DATE_MIN_YEAR = 1900;
export const AGREEMENT_DATE_MAX_YEAR = 2999;
/** How the agreement renews at its end date. Null until someone records it: a gap. */
export const RENEWAL_TYPE = {automatic: 'automatic', byAgreement: 'by_agreement', none: 'none'} as const;
export const RENEWAL_TYPES = Object.values(RENEWAL_TYPE);
export type RenewalType = (typeof RENEWAL_TYPES)[number];
/** An ISO 4217 currency code, upper case; the server checks it against the runtime's list of currencies. */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
/** The clause checklist every version of an agreement carries (F04), in this order. */
export const CONTRACT_CLAUSE = {
  serviceLevels: 'service_levels',
  security: 'security',
  privacy: 'privacy',
  auditAccess: 'audit_and_regulator_access',
  incidentNotification: 'incident_notification',
  subcontracting: 'subcontracting',
  continuity: 'continuity',
  backup: 'backup',
  exitAndData: 'exit_and_data_return',
} as const;
export const CONTRACT_CLAUSES = Object.values(CONTRACT_CLAUSE);
export type ContractClause = (typeof CONTRACT_CLAUSES)[number];
/** Where a clause stands in the contract. Pending until someone records it: a gap, never a pass. */
export const CLAUSE_STATUS = {present: 'present', missing: 'missing', notApplicable: 'not_applicable', pending: 'pending'} as const;
export const CLAUSE_STATUSES = Object.values(CLAUSE_STATUS);
export type ClauseStatus = (typeof CLAUSE_STATUSES)[number];
/** Who read the clause: a person, or an AI extraction, which stays unverified until a person approves it (C4). */
export const CLAUSE_SOURCE = {person: 'person', ai: 'ai'} as const;
export const CLAUSE_SOURCES = Object.values(CLAUSE_SOURCE);
export type ClauseSource = (typeof CLAUSE_SOURCES)[number];
/**
 * Why a clause is a gap: missing from the contract, not reviewed yet, or not verified: read by an AI (or recorded
 * without a signed-in person), or audit and regulator access marked not applicable, until another person approves it.
 */
export const CLAUSE_GAP = {missing: 'missing', pending: 'pending', unverified: 'unverified'} as const;
export const CLAUSE_GAPS = Object.values(CLAUSE_GAP);
export type ClauseGap = (typeof CLAUSE_GAPS)[number];
/** An obligation is open until someone records it met (a one-way step; a met obligation is closed). */
export const OBLIGATION_STATUS = {open: 'open', met: 'met'} as const;
export const OBLIGATION_STATUSES = Object.values(OBLIGATION_STATUS);
export type ObligationStatus = (typeof OBLIGATION_STATUSES)[number];
/** What an agreement is missing. Each shows as a gap, never as a pass. */
export const AGREEMENT_GAP = {
  noArrangement: 'no_arrangement',
  endDateUnknown: 'end_date_unknown',
  renewalTypeUnknown: 'renewal_type_unknown',
  noticePeriodUnknown: 'notice_period_unknown',
  costUnknown: 'cost_unknown',
  ownerMissing: 'owner_missing',
  clausesOpen: 'clauses_open',
  obligationOverdue: 'obligation_overdue',
  obligationOwnerMissing: 'obligation_owner_missing',
  /** The notice period is longer than the term: the deadline falls before the start date. */
  noticeBeforeStart: 'notice_before_start',
  /** It renews automatically and its end date has passed: the new term is not recorded. */
  renewalDatePassed: 'renewal_date_passed',
} as const;
export const AGREEMENT_GAPS = Object.values(AGREEMENT_GAP);
export type AgreementGap = (typeof AGREEMENT_GAPS)[number];
/** An entity's contract reminders: at most this many offsets, each 1 to this many days before the notice deadline. */
export const CONTRACT_REMINDERS_MAX = 6;
export const CONTRACT_REMINDER_MAX_DAYS = 365;
/** [98] `/governance/cima/:id/contracts/:agreementId`: one agreement's page. */
export function cimaAgreementRoute(entityId: string, agreementId: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.contracts)}/${encodeURIComponent(agreementId)}`;
}

// [94] CIMA control packs, applicability, review and readiness (spec F01, §4, §6, F13; decisions C3, C4 and C9)
/** The packs App Register can load for a legal entity. Each is versioned in `src/lib/cima/packs.ts`. */
export const PACK_KEY = {
  cimaCyber2023: 'cima_cyber_2023',
  /** [105] F13, C3: the 7 October 2026 consultation drafts, each a preview pack only: a proposal, not in force. */
  cimaCyberProposal2026: 'cima_cyber_2026_proposal',
  /** [105] The VASP profile: the draft for virtual asset service providers, which supplements the one above. */
  cimaVaspProposal2026: 'cima_vasp_2026_proposal',
} as const;
export const PACK_KEYS = Object.values(PACK_KEY);
export type PackKey = (typeof PACK_KEYS)[number];
/** [105] What every preview pack's title starts with: the draft watermark travels with the pack into every list and export. */
export const PROPOSAL_TITLE_PREFIX = 'Proposal, not in force';
/**
 * C4: a loaded pack version starts unreviewed; a compliance owner or an Admin reviews its source mapping, then publishes
 * it, which makes it the entity's active version and supersedes the one before. Superseded versions are kept.
 */
export const PACK_STATUS = {unreviewed: 'unreviewed', reviewed: 'reviewed', active: 'active', superseded: 'superseded'} as const;
export const PACK_STATUSES = Object.values(PACK_STATUS);
export type PackStatus = (typeof PACK_STATUSES)[number];
/** What a source clause is: a rule, guidance, a proposal (preview only) or a product default. */
export const SOURCE_CLASSIFICATION = {rule: 'rule', guidance: 'guidance', proposal: 'proposal', productDefault: 'product_default'} as const;
export const SOURCE_CLASSIFICATIONS = Object.values(SOURCE_CLASSIFICATION);
export type SourceClassification = (typeof SOURCE_CLASSIFICATIONS)[number];
/** The catalog's first reading of a clause (docs/research/cima/sources.md). Definitions, administration and scope set no obligation of their own. */
export const OBLIGATION_TYPE = {administrative: 'administrative', scope: 'scope', definition: 'definition', obligation: 'obligation', guidance: 'guidance'} as const;
export const OBLIGATION_TYPES = Object.values(OBLIGATION_TYPE);
export type ObligationType = (typeof OBLIGATION_TYPES)[number];
/** How a clause is covered (spec §6): by a workflow in App Register, by evidence from outside, not at all (no obligation), or not mapped yet. */
export const CONTROL_COVERAGE = {nativeWorkflow: 'native_workflow', externalEvidence: 'external_evidence', notApplicable: 'not_applicable', pending: 'pending'} as const;
export const CONTROL_COVERAGES = Object.values(CONTROL_COVERAGE);
export type ControlCoverage = (typeof CONTROL_COVERAGES)[number];
/** C9: how often a control is checked. Each cadence cites a verified clause or is labelled policy (`cadence_basis`). */
export const CONTROL_CADENCE = {annual: 'annual', perEvent: 'per_event', none: 'none'} as const;
export const CONTROL_CADENCES = Object.values(CONTROL_CADENCE);
export type ControlCadence = (typeof CONTROL_CADENCES)[number];
/** The basis of a cadence no clause sets. */
export const CADENCE_POLICY = 'policy';
/**
 * [105] AC3: the basis of a preview control's cadence. No trigger, deadline, retention or approval is mapped from a
 * proposal until its final text and commencement are verified, so it has no cadence and sets no date.
 */
export const CADENCE_NOT_MAPPED = 'not_mapped';
/**
 * The catalog source ids each CIMA control comes from: the Rule (R1; R1v2 is its current file), the Statement of Guidance
 * (R2) and [105] the consultation drafts (R4: R4A for all regulated entities, R4B for VASPs), which are proposals only.
 */
export const CIMA_SOURCE = {rule: 'R1', guidance: 'R2', proposal: 'R4'} as const;
export type CimaSource = (typeof CIMA_SOURCE)[keyof typeof CIMA_SOURCE];
/** [105] Every control reference of a preview pack starts with this, and no in-force one does: a proposal, not in force. */
export const PROPOSAL_CONTROL_REF_PREFIX = `CIMA-${CIMA_SOURCE.proposal}`;
/** AC3: a control applies, does not apply (only once its rationale is approved), or nobody has decided yet. */
export const APPLICABILITY = {applicable: 'applicable', notApplicable: 'not_applicable', pending: 'pending'} as const;
export const APPLICABILITIES = Object.values(APPLICABILITY);
export type Applicability = (typeof APPLICABILITIES)[number];
/** Whether a control's evidence is missing, out of date, or current. Stale is never healthy. */
export const EVIDENCE_STATE = {missing: 'missing', stale: 'stale', current: 'current'} as const;
export type EvidenceState = (typeof EVIDENCE_STATE)[keyof typeof EVIDENCE_STATE];
/** AC4, spec §4: a control's status, in order of precedence (the first that holds wins). */
export const CONTROL_STATUS = {
  notApplicable: 'not_applicable',
  pendingApplicability: 'pending_applicability',
  failed: 'failed',
  overdue: 'overdue',
  missingEvidence: 'missing_evidence',
  staleEvidence: 'stale_evidence',
  pendingReview: 'pending_review',
  verified: 'verified',
} as const;
export const CONTROL_STATUSES = Object.values(CONTROL_STATUS);
export type ControlStatus = (typeof CONTROL_STATUSES)[number];
/** What a new pack version did to one control, against the version it replaces. */
export const PACK_CHANGE = {added: 'added', changed: 'changed', removed: 'removed'} as const;
export const PACK_CHANGES = Object.values(PACK_CHANGE);
export type PackChange = (typeof PACK_CHANGES)[number];
/** The handoff's features (F01–F13) and acceptance tests (T01–T13, S01–S07), as the traceability matrix cites them. */
export const SPEC_FEATURE_IDS = Array.from({length: 13}, (_, index) => `F${String(index + 1).padStart(2, '0')}`);
export const SPEC_TEST_IDS = [...Array.from({length: 13}, (_, index) => `T${String(index + 1).padStart(2, '0')}`), ...Array.from({length: 7}, (_, index) => `S0${index + 1}`)];
/** [107] Whether a spec test is covered by tests that run (or a measurement run on demand), or is a known gap with its reason (docs/compliance/cima/spec-tests.csv). */
export const SPEC_TEST_STATUS = {covered: 'covered', knownGap: 'known_gap'} as const;
export const SPEC_TEST_STATUSES = Object.values(SPEC_TEST_STATUS);
export const CONTROL_RATIONALE_MAX_LENGTH = 1000;
export const PACK_REVIEW_NOTE_MAX_LENGTH = 1000;
// [96] CIMA asset register (spec F02, T02, S03): the register's applications linked to a legal entity, with their CIMA facts
/** Where an asset is in its life. Null until someone records it, and then it shows as a gap. */
export const ASSET_LIFECYCLE = {planned: 'planned', inUse: 'in_use', retiring: 'retiring', retired: 'retired'} as const;
export const ASSET_LIFECYCLES = Object.values(ASSET_LIFECYCLE);
export type AssetLifecycle = (typeof ASSET_LIFECYCLES)[number];
/** How sensitive the data an asset holds is. Null until someone records it, and then it shows as a gap. */
export const DATA_CLASSIFICATION = {public: 'public', internal: 'internal', confidential: 'confidential', restricted: 'restricted'} as const;
export const DATA_CLASSIFICATIONS = Object.values(DATA_CLASSIFICATION);
export type DataClassification = (typeof DATA_CLASSIFICATIONS)[number];
/** Longest recovery objective (RTO or RPO) that can be recorded, in hours: a year. */
export const RECOVERY_HOURS_MAX = 8760;
export const BUSINESS_FUNCTION_MAX_LENGTH = 200;
export const INVENTORY_TEXT_MAX_LENGTH = 200;
/** An inventory or evidence link. */
export const ASSET_LINK_MAX_LENGTH = 500;
export const EVIDENCE_LABEL_MAX_LENGTH = 200;
/** Most evidence links one asset keeps. */
export const ASSET_EVIDENCE_MAX = 20;
/** What an asset still lacks. Each is shown as a gap; nothing unknown is shown as done. */
export const ASSET_GAP = {
  /** Its criticality is not recorded, so whether it needs recovery objectives is unknown. */
  criticality: 'criticality',
  /** Its owner has left People. */
  owner: 'owner',
  /** A critical asset without both an RTO and an RPO. */
  recoveryObjective: 'recovery_objective',
  /** Its lifecycle stage is not recorded. */
  lifecycle: 'lifecycle',
  /** Its data classification is not recorded. */
  dataClassification: 'data_classification',
  /** The business function it serves is not recorded. */
  businessFunction: 'business_function',
  /** No date of its last review is recorded. */
  lastReview: 'last_review',
} as const;
export const ASSET_GAPS = Object.values(ASSET_GAP);
export type AssetGap = (typeof ASSET_GAPS)[number];
/** Why an item of the register is listed as an orphan on the Assets tab. */
export const ORPHAN_REASON = {
  noOwner: 'no_owner',
  noEntity: 'no_entity',
  archivedRelationship: 'archived_relationship',
} as const;
export const ORPHAN_REASONS = Object.values(ORPHAN_REASON);
export type OrphanReason = (typeof ORPHAN_REASONS)[number];
/** The asset CSV: the application columns, then these CIMA columns (all optional). */
export const ASSET_CSV_COLUMN = {
  businessFunction: 'business_function',
  lifecycle: 'lifecycle',
  dataClassification: 'data_classification',
  rtoHours: 'rto_hours',
  rpoHours: 'rpo_hours',
  lastReviewedOn: 'last_reviewed_on',
  inventorySystem: 'inventory_system',
  inventoryRef: 'inventory_ref',
  inventoryUrl: 'inventory_url',
} as const;
export const ASSET_CSV_ONLY_COLUMNS = Object.values(ASSET_CSV_COLUMN);
export const ASSET_CSV_COLUMNS = [...APP_CSV_COLUMNS, ...ASSET_CSV_ONLY_COLUMNS];
/** `?accept=2,5,9`: the lines of the file the person accepted; only valid rows among them are saved. */
export const ASSET_IMPORT_ACCEPT_SEPARATOR = ',';

// [100] CIMA incidents and regulator notification (spec F09; R1v2 §8, R2 §7.2.4 and §16)
/** How serious the incident is, by the entity's own incident management framework (R1v2 8.2). Unknown until someone classifies it. */
export const CIMA_INCIDENT_SEVERITY = {low: 'low', medium: 'medium', high: 'high', critical: 'critical', unknown: 'unknown'} as const;
export const CIMA_INCIDENT_SEVERITIES = Object.values(CIMA_INCIDENT_SEVERITY);
export type IncidentSeverity = (typeof CIMA_INCIDENT_SEVERITIES)[number];
/** Whether it is material (R1v2 8.1). Unknown is a gap: it asks for an urgent review and never counts as not material. */
export const CIMA_INCIDENT_MATERIALITY = {material: 'material', potentiallyMaterial: 'potentially_material', notMaterial: 'not_material', unknown: 'unknown'} as const;
export const CIMA_INCIDENT_MATERIALITIES = Object.values(CIMA_INCIDENT_MATERIALITY);
export type IncidentMateriality = (typeof CIMA_INCIDENT_MATERIALITIES)[number];
/** R1v2 8.1: these must be notified to CIMA immediately, in writing. */
export const NOTIFIABLE_MATERIALITIES: readonly IncidentMateriality[] = [CIMA_INCIDENT_MATERIALITY.material, CIMA_INCIDENT_MATERIALITY.potentiallyMaterial];
/** What an affected item is: one of the entity's assets (an application from the register, or named) or a provider. */
export const CIMA_INCIDENT_AFFECTED_KIND = {asset: 'asset', provider: 'provider'} as const;
export const CIMA_INCIDENT_AFFECTED_KINDS = Object.values(CIMA_INCIDENT_AFFECTED_KIND);
export type IncidentAffectedKind = (typeof CIMA_INCIDENT_AFFECTED_KINDS)[number];
/** The checks closing an incident needs (spec F09; R2 7.2.5 b): each done, or not applicable with a note. */
export const CIMA_INCIDENT_CHECK = {systemsRecovery: 'systemsRecovery', integrity: 'integrity', dataRecovery: 'dataRecovery'} as const;
export const CIMA_INCIDENT_CHECKS = Object.values(CIMA_INCIDENT_CHECK);
export type IncidentCheck = (typeof CIMA_INCIDENT_CHECKS)[number];
export const CIMA_INCIDENT_CHECK_STATUS = {unresolved: 'unresolved', done: 'done', notApplicable: 'not_applicable'} as const;
export const CIMA_INCIDENT_CHECK_STATUSES = Object.values(CIMA_INCIDENT_CHECK_STATUS);
export type IncidentCheckStatus = (typeof CIMA_INCIDENT_CHECK_STATUSES)[number];
/** What can be corrected after it was recorded: the original stays, the correction is appended with who and why. */
export const CIMA_INCIDENT_CORRECTION_FIELD = {discoveredAt: 'discovered_at'} as const;
export const CIMA_INCIDENT_CORRECTION_FIELDS = Object.values(CIMA_INCIDENT_CORRECTION_FIELD);
export type IncidentCorrectionField = (typeof CIMA_INCIDENT_CORRECTION_FIELDS)[number];
/** A notification to CIMA: the first one (R1v2 8.1), or a follow-up update (R2 16.2, 16.3). */
export const NOTIFICATION_KIND = {initial: 'initial', followUp: 'follow_up'} as const;
export const NOTIFICATION_KINDS = Object.values(NOTIFICATION_KIND);
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
/** A draft until a person approves it; sent only when someone records that they sent it outside App Register. */
export const NOTIFICATION_STATUS = {draft: 'draft', approved: 'approved', sent: 'sent'} as const;
export const NOTIFICATION_STATUSES = Object.values(NOTIFICATION_STATUS);
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
/** How a notification was sent, outside App Register. R1v2 8.1 asks for writing; no channel is named in the verified sources. */
export const NOTIFICATION_METHOD = {email: 'email', portal: 'portal', letter: 'letter', other: 'other'} as const;
export const NOTIFICATION_METHODS = Object.values(NOTIFICATION_METHOD);
export type NotificationMethod = (typeof NOTIFICATION_METHODS)[number];
/** Where an incident stands against the notification clock, most urgent first. */
export const NOTIFICATION_CLOCK = {
  overdue: 'overdue',
  notifyNow: 'notify_now',
  reviewUrgently: 'review_urgently',
  sentLate: 'sent_late',
  sent: 'sent',
  notRequired: 'not_required',
} as const;
export const NOTIFICATION_CLOCKS = Object.values(NOTIFICATION_CLOCK);
export type NotificationClock = (typeof NOTIFICATION_CLOCKS)[number];
/**
 * [100] The notification deadlines, each from a verified clause in docs/research/cima/ (catalog-r1.csv, catalog-r2.csv,
 * retrieved 2026-12-05). `outerLimitHours` null means the verified sources set no deadline: it is shown as a gap, never
 * guessed. A test reads the catalogs and fails if a clause or its 72 hours stop matching.
 */
export const CIMA_NOTIFICATION_SOURCE = {
  initial: {sourceId: 'R1v2', clauseRef: '8.1', outerLimitHours: 72},
  followUp: {sourceId: 'R2', clauseRef: '16.2', outerLimitHours: null},
  affectedPersons: {sourceId: 'R1v2', clauseRef: '8.4', outerLimitHours: null},
} as const;
export type CimaNotificationSource = keyof typeof CIMA_NOTIFICATION_SOURCE;
export const CIMA_INCIDENT_TITLE_MAX_LENGTH = 200;
export const CIMA_INCIDENT_TEXT_MAX_LENGTH = 5000;
export const CIMA_INCIDENT_REASON_MAX_LENGTH = 1000;
/** Most affected assets and providers one incident names. */
export const CIMA_INCIDENT_AFFECTED_MAX = 50;
/** Path segments under `/api/cima/entities/:id/incidents/:incidentId`. */
export const CIMA_INCIDENT_SUB_ROUTE = {
  incidents: 'incidents',
  chronology: 'chronology',
  corrections: 'corrections',
  close: 'close',
  notifications: 'notifications',
  approve: 'approve',
  sent: 'sent',
  export: 'export',
} as const;
/** `/governance/cima/:id/incidents/:incidentId`: one incident's page. */
export function cimaIncidentRoute(entityId: string, incidentId: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.incidents)}/${encodeURIComponent(incidentId)}`;
}
/** The notification text as a download, through the signed-in UI. */
export function cimaNotificationExportRoute(entityId: string, incidentId: string, notificationId: string): string {
  return `${cimaIncidentRoute(entityId, incidentId)}/${CIMA_INCIDENT_SUB_ROUTE.notifications}/${encodeURIComponent(notificationId)}/${CIMA_INCIDENT_SUB_ROUTE.export}`;
}
export const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
/** [100] The dialogs on one incident's page. */
export const CIMA_INCIDENT_DIALOG = {details: 'details', checks: 'checks', chronology: 'chronology', correction: 'correction', close: 'close'} as const;
export type CimaIncidentDialog = (typeof CIMA_INCIDENT_DIALOG)[keyof typeof CIMA_INCIDENT_DIALOG];

// [95] CIMA evidence vault and findings (spec F10, T10, S03; decisions C5 and C9)
/** An evidence record's version is a file kept in the database (C5, like an app's icon) or a link to evidence kept elsewhere. */
export const EVIDENCE_KIND = {file: 'file', link: 'link'} as const;
export const EVIDENCE_KINDS = Object.values(EVIDENCE_KIND);
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
/**
 * C5: a stored file's malware scan (ClamAV). Pending until the scanner answers, and never downloadable until it is
 * clean; an infected file stays quarantined and is never served. A link has no file to scan (null).
 */
export const SCAN_STATUS = {pending: 'pending', clean: 'clean', infected: 'infected'} as const;
export const SCAN_STATUSES = Object.values(SCAN_STATUS);
export type ScanStatus = (typeof SCAN_STATUSES)[number];
/** S03: the largest evidence file kept, in bytes. A page's upload goes through a server action, which accepts 6 MB of base64 text. */
export const EVIDENCE_FILE_MAX_BYTES = 4 * BYTES_PER_MB;
/** The largest upload request: the file as base64 (4 characters per 3 bytes), with room for the other fields. */
export const EVIDENCE_UPLOAD_MAX_BODY_BYTES = Math.ceil((EVIDENCE_FILE_MAX_BYTES * 4) / 3) + 64 * BYTES_PER_KB;
/** S03: the evidence files accepted, by file name extension; each is checked against the file's own first bytes. */
export const EVIDENCE_FILE_EXTENSION = {pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpeg', docx: 'docx', xlsx: 'xlsx', csv: 'csv', txt: 'txt'} as const;
export const EVIDENCE_FILE_EXTENSIONS = Object.values(EVIDENCE_FILE_EXTENSION);
export type EvidenceFileExtension = (typeof EVIDENCE_FILE_EXTENSIONS)[number];
/** The content type kept for each accepted extension; a download is always served as an attachment of OCTET_STREAM. */
export const EVIDENCE_CONTENT_TYPE: Record<EvidenceFileExtension, string> = {
  [EVIDENCE_FILE_EXTENSION.pdf]: 'application/pdf',
  [EVIDENCE_FILE_EXTENSION.png]: 'image/png',
  [EVIDENCE_FILE_EXTENSION.jpg]: 'image/jpeg',
  [EVIDENCE_FILE_EXTENSION.jpeg]: 'image/jpeg',
  [EVIDENCE_FILE_EXTENSION.docx]: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  [EVIDENCE_FILE_EXTENSION.xlsx]: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [EVIDENCE_FILE_EXTENSION.csv]: 'text/csv',
  [EVIDENCE_FILE_EXTENSION.txt]: 'text/plain',
};
export const EVIDENCE_CONTENT_TYPES = [...new Set(Object.values(EVIDENCE_CONTENT_TYPE))];
export const OCTET_STREAM = 'application/octet-stream';
/** [95] A downloaded file can run nothing and load nothing, even if a browser were to open it. */
export const DOWNLOAD_CSP = "default-src 'none'; sandbox";
/** The longest evidence file name kept, after it is cleaned. */
export const EVIDENCE_FILE_NAME_MAX_LENGTH = 120;
/** The name kept for a file whose own name cleans down to nothing (one in another script, say): `evidence.pdf`. */
export const EVIDENCE_FALLBACK_FILE_STEM = 'evidence';
/** The part every Office Open XML file (DOCX, XLSX) has: a ZIP without it is not one. */
export const OOXML_CONTENT_TYPES_PART = '[Content_Types].xml';
export const EVIDENCE_TITLE_MAX_LENGTH = 200;
export const EVIDENCE_TEXT_MAX_LENGTH = 1000;
/** Most controls, or assets, one evidence record or finding links to. */
export const EVIDENCE_LINKS_MAX = 50;
/** AC4: a download link works once, for this long, for the person who asked for it. */
export const EVIDENCE_DOWNLOAD_LINK_MS = 5 * 60_000;
/** AC8: uploads and downloads per person (or API key) in each window, kept in this server's memory. */
export const EVIDENCE_UPLOAD_RATE_LIMIT = 20;
export const EVIDENCE_DOWNLOAD_RATE_LIMIT = 60;
export const EVIDENCE_RATE_WINDOW_MS = 10 * 60_000;
/** C5: clamd's INSTREAM: chunks of this size, the whole scan within the time limit, and its answer read up to this size. */
export const CLAMAV_CHUNK_BYTES = 64 * BYTES_PER_KB;
export const CLAMAV_TIMEOUT_MS = 30_000;
export const CLAMAV_REPLY_MAX_BYTES = 1024;
/** [139] The error code Node gives a TCP connection nothing listens for: clamd is down, or still loading its signatures. */
export const CONNECTION_REFUSED = 'ECONNREFUSED';
/** [139] The scanner check's public path (no sign-in): the Deploy UAT workflow calls it after every rollout. */
export const SCANNER_CHECK_PATH = '/api/health/scanner';
/** [149] The running build's version (Next's build id), public like the scanner check: an open page compares it with its own. */
export const APP_VERSION_PATH = '/api/health/version';
/** [149] How often an open, visible page asks which version the server runs (it also asks when the tab is shown or focused). */
export const APP_VERSION_CHECK_INTERVAL_MS = 60_000;
/** [149] A server without a build (unit tests, `next dev`) has no version, so no page asks to reload. */
export const NO_APP_VERSION = '';
/** [149] The browser events on which an open page asks which version the server runs: its tab shown again, or focused. */
export const PAGE_RETURN_EVENT = {visibilityChange: 'visibilitychange', focus: 'focus'} as const;
/** The document's visibility while its tab is the one shown. */
export const DOCUMENT_VISIBLE = 'visible';
/**
 * [139] What the scanner check found. Only `detected` passes: clamd answered, has signatures and found the EICAR test
 * string. `unreachable` also covers an answer that is not clamd's.
 */
export const SCANNER_CHECK_STATUS = {
  detected: 'detected',
  notDetected: 'not_detected',
  noSignatures: 'no_signatures',
  unreachable: 'unreachable',
  timeout: 'timeout',
} as const;
export const SCANNER_CHECK_STATUSES = Object.values(SCANNER_CHECK_STATUS);
export type ScannerCheckStatus = (typeof SCANNER_CHECK_STATUSES)[number];
/** [139] At most this many real checks in each window, for the whole server; any other call gets the last result at once. */
export const SCANNER_CHECK_RATE_LIMIT = 1;
export const SCANNER_CHECK_RATE_WINDOW_MS = 60_000;
/** [139] A call made while a check runs is told to ask again after this many seconds (Retry-After). */
export const SCANNER_CHECK_RUNNING_RETRY_SECONDS = 5;
/** [139] Each clamd command of the check (VERSION, then INSTREAM of 68 bytes) must answer within this. */
export const SCANNER_CHECK_TIMEOUT_MS = 10_000;
/**
 * [139] While clamd refuses the connection (it opens its port only once its signatures are loaded, about a minute
 * after the replica starts), the check connects again every SCANNER_CHECK_RETRY_MS, for at most this long.
 */
export const SCANNER_CHECK_STARTUP_WAIT_MS = 90_000;
export const SCANNER_CHECK_RETRY_MS = 1000;
/** [139] Signatures older than this many days are reported as stale: a warning in the deploy log, not a failure. */
export const SCANNER_SIGNATURES_STALE_DAYS = 3;
/**
 * [142] Signatures older than this many days make clamd load its database again (RELOAD): freshclam may have fetched
 * newer ones before clamd was listening, so clamd was never told. ClamAV publishes about one daily build a day, so a
 * working clamd can hold signatures a little over a day old: 2 days means something was missed. At most once per
 * SCANNER_RELOAD_INTERVAL_MS for the whole server, because a reload briefly doubles clamd's memory.
 */
export const SCANNER_SIGNATURES_RELOAD_DAYS = 2;
export const SCANNER_RELOAD_INTERVAL_MS = 60 * 60 * 1000;
/**
 * [142] How often the server looks at clamd's signatures (VERSION) on its own, so a replica or clamav container that
 * restarts without a deploy still reloads them.
 */
export const SCANNER_SIGNATURES_WATCH_MS = 5 * 60 * 1000;
/** Most files one scan request scans; the rest wait for the next one. */
export const EVIDENCE_SCAN_BATCH = 20;
/**
 * AC7: the measures an entity sets evidence retention for (the Rule and the Statement of Guidance, by their catalog
 * source id). A control's measure is the one its source id starts with. No retention period is assumed for any of them.
 */
export const RETENTION_MEASURES = [CIMA_SOURCE.rule, CIMA_SOURCE.guidance] as const;
export type RetentionMeasure = (typeof RETENTION_MEASURES)[number];
/** The longest retention that can be set, in months: a century. */
export const RETENTION_MONTHS_MAX = 1200;
/** [95] A finding's severity. */
export const FINDING_SEVERITY = {low: 'low', medium: 'medium', high: 'high', critical: 'critical'} as const;
export const FINDING_SEVERITIES = Object.values(FINDING_SEVERITY);
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
/** [95] Open until someone with the approve role closes it, on a passing retest or an approved rationale. Closed means closed. */
export const FINDING_STATUS = {open: 'open', closed: 'closed'} as const;
export const FINDING_STATUSES = Object.values(FINDING_STATUS);
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export const RETEST_RESULT = {pass: 'pass', fail: 'fail'} as const;
export const RETEST_RESULTS = Object.values(RETEST_RESULT);
export type RetestResult = (typeof RETEST_RESULTS)[number];
/** What a finding was closed on: its latest retest passed, or a rationale someone other than its writer approved. */
export const FINDING_CLOSURE = {retest: 'retest', rationale: 'rationale'} as const;
export const FINDING_CLOSURES = Object.values(FINDING_CLOSURE);
export type FindingClosure = (typeof FINDING_CLOSURES)[number];
/** The history's value for a legal hold put on or taken off. */
export const HOLD_STATE = {on: 'on', off: 'off'} as const;
/** [95] What an evidence record still lacks. Each is shown as a gap; nothing unknown is shown as done. */
export const EVIDENCE_GAP = {
  /** Nobody accountable: no owner, or one who is no longer a member of the workspace. */
  owner: 'owner',
  source: 'source',
  scope: 'scope',
  classification: 'classification',
  /** Its current version is not reviewed by a person. */
  review: 'review',
  /** Its current version has expired. */
  expired: 'expired',
  /** Its current file has not been scanned for malware yet. */
  scan: 'scan',
  /** Its current file failed the malware scan. */
  infected: 'infected',
} as const;
export const EVIDENCE_GAPS = Object.values(EVIDENCE_GAP);
export type EvidenceGap = (typeof EVIDENCE_GAPS)[number];
/** [95] What a finding still lacks while it is open. */
export const FINDING_GAP = {owner: 'owner', action: 'action', dueDate: 'due_date', overdue: 'overdue'} as const;
export const FINDING_GAPS = Object.values(FINDING_GAP);
export type FindingGap = (typeof FINDING_GAPS)[number];
/** [95] The page's download of one version's file, which asks the API for a single-use link and passes the file on. */
export const EVIDENCE_DOWNLOAD_SEGMENT = 'download';
export const EVIDENCE_VERSION_PARAM = 'version';
/** `/governance/cima/:id/evidence/:evidenceId/download?version=N`; the ids are encoded so they can never leave their path segment. */
export function cimaEvidenceDownloadRoute(entityId: string, evidenceId: string, version: number): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.evidence)}/${encodeURIComponent(evidenceId)}/${EVIDENCE_DOWNLOAD_SEGMENT}?${EVIDENCE_VERSION_PARAM}=${version}`;
}
/** [95] The query that opens one evidence record or finding beside the Evidence & Findings list. */
export const EVIDENCE_TAB_PARAM = {evidence: 'evidence', finding: 'finding'} as const;
export type EvidenceTabParam = (typeof EVIDENCE_TAB_PARAM)[keyof typeof EVIDENCE_TAB_PARAM];
/** `/governance/cima/:id/evidence?evidence=:evidenceId` (or `?finding=:findingId`). */
export function cimaEvidenceItemRoute(entityId: string, param: EvidenceTabParam, id: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.evidence)}?${param}=${encodeURIComponent(id)}`;
}

// [101] CIMA annual self-assessment, per-control attestations, board decisions and actions (spec F06, T06, T11 and §4 Overview)
/** An assessment is recorded in draft, submitted for approval, then approved (signed off). Approved means closed. */
export const ASSESSMENT_STATUS = {draft: 'draft', submitted: 'submitted', approved: 'approved'} as const;
export const ASSESSMENT_STATUSES = Object.values(ASSESSMENT_STATUS);
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];
/** T06: where the entity stands against its approved schedule. No approved schedule is a gap, never a pass. */
export const ASSESSMENT_CYCLE_STATE = {notScheduled: 'not_scheduled', scheduled: 'scheduled', dueSoon: 'due_soon', overdue: 'overdue'} as const;
export const ASSESSMENT_CYCLE_STATES = Object.values(ASSESSMENT_CYCLE_STATE);
export type AssessmentCycleState = (typeof ASSESSMENT_CYCLE_STATES)[number];
/** Product default, labelled policy (C9): how many days ahead a date counts as coming up, and an assessment as due soon. */
export const UPCOMING_DAYS = 30;
/** What one control's attestation says. Satisfied needs current evidence a person reviewed and no open finding: a file alone never satisfies it (T06). */
export const ATTESTATION_RESULT = {satisfied: 'satisfied', partiallySatisfied: 'partially_satisfied', notSatisfied: 'not_satisfied'} as const;
export const ATTESTATION_RESULTS = Object.values(ATTESTATION_RESULT);
export type AttestationResult = (typeof ATTESTATION_RESULTS)[number];
/**
 * T06: how someone worked on an assessment. Kept for good, never cleared by a return or a new attestation: nobody who
 * started, changed, attested or ever submitted it approves it. (Where independence is required, nobody named in its
 * responsible personnel as it stands approves it either: that is read from the personnel, not kept here.)
 */
export const ASSESSMENT_PART = {started: 'started', changed: 'changed', attested: 'attested', submitted: 'submitted'} as const;
export const ASSESSMENT_PARTS = Object.values(ASSESSMENT_PART);
export type AssessmentPart = (typeof ASSESSMENT_PARTS)[number];
/** AC1: what a document linked to an assessment is. Each is an evidence record of the entity's vault ([95]). */
export const ASSESSMENT_DOCUMENT_PURPOSE = {
  policy: 'policy_document',
  riskAppetite: 'risk_appetite',
  independentAssurance: 'independent_assurance',
  externalAssessment: 'external_assessment',
} as const;
export const ASSESSMENT_DOCUMENT_PURPOSES = Object.values(ASSESSMENT_DOCUMENT_PURPOSE);
export type AssessmentDocumentPurpose = (typeof ASSESSMENT_DOCUMENT_PURPOSES)[number];
/** T06: a board action is open until someone other than whoever completed it verifies it. Only verified closes it. */
export const BOARD_ACTION_STATUS = {open: 'open', completed: 'completed', verified: 'verified'} as const;
export const BOARD_ACTION_STATUSES = Object.values(BOARD_ACTION_STATUS);
export type BoardActionStatus = (typeof BOARD_ACTION_STATUSES)[number];
/** AC2: regulatory readiness as a colour. An overdue assessment, or a failed or overdue control, is red; any gap is amber. */
export const READINESS_LEVEL = {red: 'red', amber: 'amber', green: 'green'} as const;
export type ReadinessLevel = (typeof READINESS_LEVEL)[keyof typeof READINESS_LEVEL];
export const ASSESSMENT_TEXT_MAX_LENGTH = 2000;
export const BOARD_TITLE_MAX_LENGTH = 200;
/** Most people one assessment names as responsible, and most documents it links. */
export const ASSESSMENT_PERSONNEL_MAX = 20;
export const ASSESSMENT_DOCUMENTS_MAX = 50;
/** AC1: what an assessment still lacks. Each is a gap; unknown applicability and unattested controls keep it from being submitted. */
export const ASSESSMENT_GAP = {
  pendingApplicability: 'pending_applicability',
  unattested: 'unattested',
  policyDocument: 'policy_document',
  riskAppetite: 'risk_appetite',
  personnel: 'personnel',
  independentAssurance: 'independent_assurance',
} as const;
export const ASSESSMENT_GAPS = Object.values(ASSESSMENT_GAP);
export type AssessmentGap = (typeof ASSESSMENT_GAPS)[number];
/** What an open board action still lacks: nobody accountable (none named, or they left), no due date, or past it. */
export const BOARD_ACTION_GAP = {owner: 'owner', dueDate: 'due_date', overdue: 'overdue'} as const;
export const BOARD_ACTION_GAPS = Object.values(BOARD_ACTION_GAP);
export type BoardActionGap = (typeof BOARD_ACTION_GAPS)[number];
// [103] CIMA technical security evidence (spec F07, T07; R2 §§7.2.3, 9, 12, 14; C9)
/** AC1: the areas technical security evidence is kept for. Each entity has one evidence task per area. */
export const SECURITY_AREA = {
  accessReview: 'access_review',
  privilegedAccess: 'privileged_access',
  configurationBaseline: 'configuration_baseline',
  loggingMonitoring: 'logging_monitoring',
  patching: 'patching',
  changeControl: 'change_control',
  secureDevelopment: 'secure_development',
  vulnerabilityAssessment: 'vulnerability_assessment',
  penetrationTest: 'penetration_test',
  networkSecurity: 'network_security',
  encryption: 'encryption',
  training: 'training',
  dataProtection: 'data_protection',
} as const;
export const SECURITY_AREAS = Object.values(SECURITY_AREA);
export type SecurityArea = (typeof SECURITY_AREAS)[number];
/**
 * The CIMA control (docs/compliance/cima/traceability.csv) each area is evidence for: a failed result's finding is about
 * it, so the control reads as failed while the finding is open. A test checks each is a control of the pack.
 */
export const SECURITY_AREA_CONTROL: Record<SecurityArea, string> = {
  [SECURITY_AREA.accessReview]: 'CIMA-R2-9.1',
  [SECURITY_AREA.privilegedAccess]: 'CIMA-R2-9.1',
  [SECURITY_AREA.configurationBaseline]: 'CIMA-R2-9.1',
  [SECURITY_AREA.loggingMonitoring]: 'CIMA-R2-7.2.3',
  [SECURITY_AREA.patching]: 'CIMA-R2-9.1',
  [SECURITY_AREA.changeControl]: 'CIMA-R2-9.1',
  [SECURITY_AREA.secureDevelopment]: 'CIMA-R2-9.1',
  [SECURITY_AREA.vulnerabilityAssessment]: 'CIMA-R2-9.1',
  [SECURITY_AREA.penetrationTest]: 'CIMA-R2-9.1',
  [SECURITY_AREA.networkSecurity]: 'CIMA-R2-9.1',
  [SECURITY_AREA.encryption]: 'CIMA-R2-9.2',
  [SECURITY_AREA.training]: 'CIMA-R2-12.3',
  [SECURITY_AREA.dataProtection]: 'CIMA-R2-14.1',
};
/**
 * C9, AC1: the cadences a verified clause sets. R2 9.1(h): vulnerability assessments and penetration tests "at a minimum,
 * be carried out annually" (catalog-r2.csv, retrieved 2026-12-05; a test fails if the clause stops saying so). Every other
 * area's cadence is the entity's own policy, which counts only once a second person approves it.
 */
export const SECURITY_CLAUSE_CADENCE: Partial<Record<SecurityArea, CadenceClause & {months: number}>> = {
  [SECURITY_AREA.vulnerabilityAssessment]: {sourceId: CIMA_SOURCE.guidance, clauseRef: '9.1(h)', months: 12},
  [SECURITY_AREA.penetrationTest]: {sourceId: CIMA_SOURCE.guidance, clauseRef: '9.1(h)', months: 12},
};
/** Where a task's cadence comes from: a verified clause, or the entity's policy (approved by a second person). */
export const CADENCE_BASIS = {clause: 'clause', policy: 'policy'} as const;
export const CADENCE_BASES = Object.values(CADENCE_BASIS);
export type CadenceBasis = (typeof CADENCE_BASES)[number];
/** The policy cadence a new task proposes when no clause sets one: a product default, shown as policy until approved. */
export const SECURITY_POLICY_DEFAULT_MONTHS = 12;
export const SECURITY_CADENCE_MONTHS_MAX = 60;
/** T07: where a task stands, most urgent first. Stale is never healthy; no evidence is a gap, never a pass. */
export const SECURITY_TASK_STATE = {failed: 'failed', noEvidence: 'no_evidence', stale: 'stale', current: 'current'} as const;
export const SECURITY_TASK_STATES = Object.values(SECURITY_TASK_STATE);
export type SecurityTaskState = (typeof SECURITY_TASK_STATES)[number];
/** What a task still lacks. Each is shown as a gap. */
export const SECURITY_TASK_GAP = {owner: 'owner', cadenceUnapproved: 'cadence_unapproved'} as const;
export const SECURITY_TASK_GAPS = Object.values(SECURITY_TASK_GAP);
export type SecurityTaskGap = (typeof SECURITY_TASK_GAPS)[number];
/** An outside scanner's or tester's result, as imported: it passed or it failed. */
export const SECURITY_RESULT = {pass: 'pass', fail: 'fail'} as const;
export const SECURITY_RESULTS = Object.values(SECURITY_RESULT);
export type SecurityResult = (typeof SECURITY_RESULTS)[number];
/** AC2: the results CSV's columns. Severity is for a fail only; remediation is optional. */
export const SECURITY_CSV_COLUMN = {
  area: 'area',
  tool: 'tool',
  reference: 'reference',
  scope: 'scope',
  performedOn: 'performed_on',
  result: 'result',
  severity: 'severity',
  remediation: 'remediation',
} as const;
export const SECURITY_CSV_COLUMNS = Object.values(SECURITY_CSV_COLUMN);
export const SECURITY_CSV_REQUIRED = [SECURITY_CSV_COLUMN.area, SECURITY_CSV_COLUMN.tool, SECURITY_CSV_COLUMN.reference, SECURITY_CSV_COLUMN.scope, SECURITY_CSV_COLUMN.performedOn, SECURITY_CSV_COLUMN.result];
/**
 * What an import does with each row: a new result (a fail opens a finding), a retest of the open finding with the same
 * area and reference, a row already imported, or an error.
 */
export const SECURITY_ROW_ACTION = {add: 'add', retest: 'retest', duplicate: 'duplicate', error: 'error'} as const;
export const SECURITY_ROW_ACTIONS = Object.values(SECURITY_ROW_ACTION);
export type SecurityRowAction = (typeof SECURITY_ROW_ACTIONS)[number];
/** The longest tool name or reference: a failed result's finding is titled "<reference> (<tool>)", within the finding title's limit. */
export const SECURITY_TEXT_MAX_LENGTH = 90;
/** What a critical dependency notice still lacks for one affected app: nobody assigned, or the assignee has left. */
export const NOTICE_REMEDIATION_GAP = {unassigned: 'unassigned', assigneeLeft: 'assignee_left'} as const;
export const NOTICE_REMEDIATION_GAPS = Object.values(NOTICE_REMEDIATION_GAP);
export type NoticeRemediationGap = (typeof NOTICE_REMEDIATION_GAPS)[number];
/** `/governance/cima/:id/evidence/security`: the technical security evidence, under Evidence & Findings. */
export function cimaSecurityRoute(entityId: string): string {
  return `${cimaEntityRoute(entityId, CIMA_TAB.evidence)}/${API_SUB_ROUTE.security}`;
}
// [104] CIMA continuity, recovery and exit (spec F08; R2 §7.2.5, outsourcing guidance)
export const CONTINUITY_TITLE_MAX_LENGTH = 200;
/** Free text on a plan, an exercise or an exit task: its scope, backups, exceptions, follow-up, an alternative provider. */
export const CONTINUITY_TEXT_MAX_LENGTH = 2000;
/** Most assets, or providers, one continuity plan links to. */
export const CONTINUITY_LINKS_MAX = 50;
export const MINUTES_PER_HOUR = 60;
/** The longest recovery, or data loss, an exercise records, in minutes: the longest recovery objective (a year). */
export const RECOVERY_MINUTES_MAX = RECOVERY_HOURS_MAX * MINUTES_PER_HOUR;
/**
 * [104] T08: how a recorded exercise went against its app's objectives. Pass only when the app was recovered within its
 * RTO and lost no more data than its RPO allows; a measure or an objective nobody recorded is unknown, never a pass.
 */
export const EXERCISE_RESULT = {pass: 'pass', fail: 'fail', unknown: 'unknown'} as const;
export const EXERCISE_RESULTS = Object.values(EXERCISE_RESULT);
export type ExerciseResult = (typeof EXERCISE_RESULTS)[number];
/** [104] What a continuity plan still lacks. Each is shown as a gap; a missing recovery test or exit plan is never a pass. */
export const CONTINUITY_GAP = {
  /** Nobody accountable: no owner, or one who is no longer a member of the workspace. */
  owner: 'owner',
  planDocument: 'plan_document',
  /** No critical app linked to the plan. */
  noApps: 'no_apps',
  /** A linked app without an RTO or an RPO. */
  objectives: 'objectives',
  backups: 'backups',
  backupEvidence: 'backup_evidence',
  /** A linked provider without evidence of its recovery commitments (a SOC report, a DR test). */
  providerRecovery: 'provider_recovery',
  /** A linked provider with no alternative named. */
  alternative: 'alternative',
  /** A linked provider without an exit plan. */
  exitPlan: 'exit_plan',
  /** A linked app with no recorded recovery test. */
  untested: 'untested',
  /** A linked app whose latest recorded test failed, or whose result is unknown. */
  testFailed: 'test_failed',
  testUnknown: 'test_unknown',
  /** A scheduled exercise whose day has passed without a result. */
  exerciseOverdue: 'exercise_overdue',
  /** Data returned or destroyed, whose evidence was archived since: no longer evidenced. */
  disposalEvidence: 'disposal_evidence',
} as const;
export const CONTINUITY_GAPS = Object.values(CONTINUITY_GAP);
export type ContinuityGap = (typeof CONTINUITY_GAPS)[number];
/** [104] An exit task of an outsourcing arrangement: one exit step, or returning or destroying the entity's data. */
export const EXIT_TASK_KIND = {exitStep: 'exit_step', dataDisposal: 'data_disposal'} as const;
export const EXIT_TASK_KINDS = Object.values(EXIT_TASK_KIND);
export type ExitTaskKind = (typeof EXIT_TASK_KINDS)[number];
/** Open until a person records it done. Done means done. */
export const EXIT_TASK_STATUS = {open: 'open', done: 'done'} as const;
export const EXIT_TASK_STATUSES = Object.values(EXIT_TASK_STATUS);
export type ExitTaskStatus = (typeof EXIT_TASK_STATUSES)[number];
/** How the provider dealt with the entity's data at exit: returned to the entity, or destroyed. */
export const DISPOSAL_METHOD = {returned: 'returned', destroyed: 'destroyed'} as const;
export const DISPOSAL_METHODS = Object.values(DISPOSAL_METHOD);
export type DisposalMethod = (typeof DISPOSAL_METHODS)[number];
/** T08: the tasks terminating an arrangement adds, as their titles are stored. */
export const EXIT_TASK_PROMPT = {
  dataDisposal: 'Return or destroy the entity’s data',
  exitPlan: 'Carry out the exit plan',
} as const;

// [102] The CIMA calendar: scheduling and notifications (spec F11, T11, S06)
/** AC1: what a dated task on an entity's calendar is about. */
export const CALENDAR_KIND = {
  assessment: 'assessment',
  vendorReview: 'vendor_review',
  contractNotice: 'contract_notice',
  testing: 'testing',
  boardReporting: 'board_reporting',
  remediation: 'remediation',
} as const;
export const CALENDAR_KINDS = Object.values(CALENDAR_KIND);
export type CalendarKind = (typeof CALENDAR_KINDS)[number];
/** The register record a task's date is read from. A task points back to it and never copies its other facts. */
export const CALENDAR_SOURCE = {
  /** [101] The annual self-assessment's schedule: the cycle in hand. */
  assessmentSchedule: 'assessment_schedule',
  /**
   * [101] The monthly board pack (its id is the entity's): each month's pack is due on the month's last day and is its own
   * item and task (keyed on that day). A month is owed when the pack was on at its month end (in the entity's time zone,
   * from the schedule's history of the switch) and no board decision is recorded in it; once owed it stays owed whatever
   * is switched later. Switching off and on within a month leaves it owed; a month switched off and still off at its end
   * is not. Switching the pack off drops only the month not yet due: the owed months stay listed, overdue.
   */
  boardPack: 'board_pack',
  /** [97] An outsourcing arrangement's next review date. */
  arrangement: 'arrangement',
  /** [98] An agreement's notice deadline (its current version), and a contract obligation's due date. */
  agreement: 'agreement',
  obligation: 'obligation',
  /** [103] A technical security evidence task (due once its cadence has run from the last evidence), and [104] a recovery exercise's day. */
  securityTask: 'security_task',
  recoveryExercise: 'recovery_exercise',
  /** [95] An open finding's remediation date, and [101] an open board action's due date. */
  finding: 'finding',
  boardAction: 'board_action',
} as const;
export const CALENDAR_SOURCES = Object.values(CALENDAR_SOURCE);
export type CalendarSource = (typeof CALENDAR_SOURCES)[number];
/** AC1: how a task comes round: on a cadence (every year, every month, every so many months) or once, when its record sets a date. */
export const CALENDAR_RECURRENCE = {annual: 'annual', monthly: 'monthly', months: 'months', event: 'event'} as const;
export const CALENDAR_RECURRENCES = Object.values(CALENDAR_RECURRENCE);
export type CalendarRecurrence = (typeof CALENDAR_RECURRENCES)[number];
/** AC1: where a task stands on the entity's today. Overdue once its day is over; no date is a gap, never a pass. */
export const CALENDAR_STATE = {overdue: 'overdue', dueSoon: 'due_soon', upcoming: 'upcoming', noDate: 'no_date'} as const;
export const CALENDAR_STATES = Object.values(CALENDAR_STATE);
export type CalendarState = (typeof CALENDAR_STATES)[number];
/** The verified clause a cadence rests on. */
export type CadenceClause = {sourceId: CimaSource; clauseRef: string};
/**
 * AC3: the clause each source's cadence cites, from the verified catalogs in docs/research/cima/; null is labelled
 * policy (the entity's own or the product's default). Security tasks cite their own area's clause ([103]
 * SECURITY_CLAUSE_CADENCE) while their cadence rests on it. Never a clause that is not in the catalogs.
 */
export const CALENDAR_CADENCE_CLAUSE: Record<CalendarSource, CadenceClause | null> = {
  [CALENDAR_SOURCE.assessmentSchedule]: {sourceId: CIMA_SOURCE.guidance, clauseRef: '5.3'},
  [CALENDAR_SOURCE.boardPack]: null,
  [CALENDAR_SOURCE.arrangement]: null,
  [CALENDAR_SOURCE.agreement]: null,
  [CALENDAR_SOURCE.obligation]: null,
  [CALENDAR_SOURCE.securityTask]: null,
  [CALENDAR_SOURCE.recoveryExercise]: null,
  [CALENDAR_SOURCE.finding]: null,
  [CALENDAR_SOURCE.boardAction]: null,
};
/** AC4: a reminder before the due day, or the one escalation once the task is overdue. */
export const CALENDAR_REMINDER_KIND = {reminder: 'reminder', escalation: 'escalation'} as const;
export const CALENDAR_REMINDER_KINDS = Object.values(CALENDAR_REMINDER_KIND);
export type CalendarReminderKind = (typeof CALENDAR_REMINDER_KINDS)[number];
/** The escalation's offset: it falls the day after the due day. A reminder's offset is the days before it, always above 0. */
export const CALENDAR_ESCALATION_OFFSET_DAYS = -1;
/** An entity's own reminder offsets: at most this many, each from 1 to CALENDAR_REMINDER_MAX_DAYS. None: NOTICE_ALERT_OFFSET_DAYS. */
export const CALENDAR_REMINDERS_MAX = CONTRACT_REMINDERS_MAX;
export const CALENDAR_REMINDER_MAX_DAYS = CONTRACT_REMINDER_MAX_DAYS;
/** The latest deliveries the calendar lists. */
export const CALENDAR_DELIVERY_LIST_LIMIT = 50;
/**
 * An overdue task escalates only while it is at most this many days past its due day: the escalation is about a date
 * that has just passed. One that passed longer ago (on the first run after deploy, or after sending was off) shows as
 * overdue on the calendar and is not emailed; an escalation queued but not sent by then (it failed, sending was off,
 * the job was down) is skipped, never sent late.
 */
export const CALENDAR_ESCALATION_WINDOW_DAYS = 7;
/**
 * [101] The assessment schedule's history notes each changed field by its name, with its earlier and new value: this is
 * the board pack's switch. Every time it was switched on and off, read from there, says which months the pack is owed for.
 */
export const SCHEDULE_BOARD_PACK_FIELD = 'hasMonthlyBoardPack';
/**
 * Who a calendar delivery went to, as the calendar may show it: by name only while they are a member of the workspace
 * with a role on the entity; otherwise a workspace admin (no role on the entity), someone still in the workspace who no
 * longer holds a role on it, or a former member of the workspace, never by name.
 */
export const CALENDAR_RECIPIENT = {named: 'named', workspaceAdmin: 'workspace_admin', noRole: 'no_role', formerMember: 'former_member'} as const;
export const CALENDAR_RECIPIENTS = Object.values(CALENDAR_RECIPIENT);
export type CalendarRecipient = (typeof CALENDAR_RECIPIENTS)[number];
// [106] CIMA reports, snapshots and the inspection bundle (spec F12, T12)
/** The nine inspection reports, in the order the bundle and the Reports tab list them. */
export const CIMA_REPORT_KIND = {
  providers: 'providers',
  assets: 'assets',
  risks: 'risks',
  contracts: 'contracts',
  controls: 'controls',
  board: 'board',
  findings: 'findings',
  continuity: 'continuity',
  incidents: 'incidents',
} as const;
export const CIMA_REPORT_KINDS = Object.values(CIMA_REPORT_KIND);
export type CimaReportKind = (typeof CIMA_REPORT_KINDS)[number];
/** A snapshot is a draft until someone other than who generated it approves it; approved means it never changes. */
export const REPORT_STATUS = {draft: 'draft', approved: 'approved'} as const;
export const REPORT_STATUSES = Object.values(REPORT_STATUS);
export type ReportStatus = (typeof REPORT_STATUSES)[number];
/** What a download link gives: one report as PDF or CSV, or every report with the manifest as a ZIP. */
export const REPORT_FORMAT = {pdf: 'pdf', csv: 'csv', zip: 'zip'} as const;
export const REPORT_FORMATS = Object.values(REPORT_FORMAT);
export type ReportFormat = (typeof REPORT_FORMATS)[number];
/** A report download link works once, for this long, for the person or key that asked for it. */
export const REPORT_DOWNLOAD_LINK_MS = 5 * 60_000;
/** Snapshots generated and download links asked for, per person (or API key) in each window, kept in this server's memory. */
export const REPORT_EXPORT_RATE_LIMIT = 30;
export const REPORT_RATE_WINDOW_MS = 10 * 60_000;
/** The most register rows a report's PDF and its preview show; the CSV always holds every row. */
export const REPORT_PDF_ROWS_MAX = 200;
/** The most evidence file bytes one bundle carries; the files past it are listed as left out, to download from the vault. */
export const REPORT_BUNDLE_ATTACHMENTS_MAX_BYTES = 40 * BYTES_PER_KB * BYTES_PER_KB;
/** The columns every report's CSV starts and ends with: the record's id, then its unresolved gaps and evidence. */
export const REPORT_COLUMN = {recordId: 'Record id', gaps: 'Gaps', evidence: 'Evidence', evidenceDetail: 'Evidence detail'} as const;
/** What a redacted export writes in place of a sensitive value. */
export const REDACTED = '[redacted]';
/** The page's download of a report or the bundle: `/governance/cima/:id/reports/download?snapshot=&kind=&format=&redacted=`. */
export const REPORT_DOWNLOAD_SEGMENT = 'download';
export const REPORT_DOWNLOAD_PARAM = {snapshot: 'snapshot', kind: 'kind', format: 'format', redacted: 'redacted'} as const;
export const REPORT_PREVIEW_PARAM = 'preview';
/** A query flag that is on: `?redacted=true`. */
export const REPORT_FLAG_ON = 'true';
/** The page's download of one report (PDF or CSV) or the bundle (ZIP), of a snapshot or of the current state. */
export function cimaReportDownloadRoute(entityId: string, link: {format: ReportFormat; kind?: CimaReportKind | null; snapshotId?: string | null; isRedacted?: boolean}): string {
  const query = new URLSearchParams({[REPORT_DOWNLOAD_PARAM.format]: link.format});
  if (link.kind) query.set(REPORT_DOWNLOAD_PARAM.kind, link.kind);
  if (link.snapshotId) query.set(REPORT_DOWNLOAD_PARAM.snapshot, link.snapshotId);
  if (link.isRedacted) query.set(REPORT_DOWNLOAD_PARAM.redacted, REPORT_FLAG_ON);
  return `${cimaEntityRoute(entityId, CIMA_TAB.reports)}/${REPORT_DOWNLOAD_SEGMENT}?${query}`;
}
/** The Reports tab with one report's preview open beside it. */
export function cimaReportPreviewRoute(entityId: string, kind: CimaReportKind, snapshotId?: string | null): string {
  const query = new URLSearchParams({[REPORT_PREVIEW_PARAM]: kind});
  if (snapshotId) query.set(REPORT_DOWNLOAD_PARAM.snapshot, snapshotId);
  return `${cimaEntityRoute(entityId, CIMA_TAB.reports)}?${query}`;
}
/** The bundle's own files beside the reports. */
export const REPORT_BUNDLE_FILE = {readme: 'README.txt', manifest: 'manifest.csv', reports: 'reports', attachments: 'attachments'} as const;
/** The manifest's columns; `note` is empty, or says why a file a snapshot cites is not in the ZIP. */
export const REPORT_MANIFEST_COLUMNS = ['file', 'sha256', 'size_bytes', 'records', 'record_ids', 'note'] as const;
/** [106] What a file name says of its state: the bundle's own name, the current state, a redacted export. */
export const REPORT_FILE_PART = {bundle: 'inspection-bundle', current: 'current', redacted: 'redacted'} as const;
/** [106] The advisory lock that orders generating a snapshot and removing a person's data in one workspace. */
export const REPORT_SNAPSHOT_LOCK = 'cima_report_snapshots';
/**
 * [107] S07: how many cited evidence versions one insert of a snapshot writes. Each row takes 7 parameters, and one
 * Postgres statement takes at most 65,534, so a snapshot citing more is written in several inserts in its transaction.
 */
export const REPORT_CITATION_BATCH = 1_000;
/**
 * [107] S05: what a restore check finds wrong with a restored copy. A stored file whose bytes no longer hash to the
 * SHA-256 recorded with it (an evidence version, or a report snapshot's frozen CSV or PDF), an evidence file the copy lost
 * (no bytes, never deleted past retention), or a snapshot that cites an evidence version the copy no longer holds.
 */
export const RESTORE_PROBLEM = {
  evidenceChecksum: 'evidence_checksum',
  reportCsvChecksum: 'report_csv_checksum',
  reportPdfChecksum: 'report_pdf_checksum',
  missingCitedVersion: 'missing_cited_version',
  /** An evidence version whose bytes are gone though they were never deleted past retention (no files_deleted_at). */
  evidenceFileMissing: 'evidence_file_missing',
} as const;
export type RestoreProblem = (typeof RESTORE_PROBLEM)[keyof typeof RESTORE_PROBLEM];
/** [107] How many stored files a restore check reads at a time, so a large copy never sits in memory at once. */
export const RESTORE_CHECK_BATCH = 50;
/** [107] The hosts of a database on this machine: the only ones db:seed and the S07 run (scripts) write fictional data to. */
export const LOCAL_DATABASE_HOSTS = ['localhost', '127.0.0.1', '::1'];

/** The key under which the unit tests' global setup hands each test file the path of the migrated test database. */
export const MIGRATED_TEST_DB_KEY = 'migratedTestDbPath' as const;
