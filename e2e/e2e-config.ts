/** Shared settings for the e2e run; scripts/e2e.sh sets the same environment variables. */
export const E2E = {
  baseUrl: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
  /** [37] The old shared password: first-run setup asks for it to create the first Admin. */
  uiPassword: process.env.UI_PASSWORD ?? '',
  /** [37] The fictional first Admin the run signs in as (scripts/e2e.sh sets the password). */
  adminName: 'Morgan Admin',
  adminEmail: 'e2e.admin@example.test',
  adminPassword: process.env.E2E_ADMIN_PASSWORD ?? '',
  adminState: 'e2e/.auth/admin.json',
  /** The same name as SESSION_COOKIE in src/lib/constants.ts (e2e files do not import app code). */
  sessionCookie: 'app_register_session',
  artifactsDir: 'e2e-artifacts',
  screenshotsDir: 'e2e-artifacts/screenshots',
} as const;

/** The widths every primary screen is captured at (spec §11 Responsive). */
export const VIEWPORTS = [
  {name: 'mobile', width: 360, height: 780},
  {name: 'tablet', width: 768, height: 1024},
  {name: 'desktop', width: 1280, height: 900},
] as const;

/** WCAG 2.2 A and AA rules (spec §11 Accessibility). */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
