/**
 * [85] A curated map from an npm package to the third-party service it sends data to. When a deploy or a repository
 * re-read adds one of these packages to an application, the sync engine proposes recording that service on it; a
 * person decides. Only packages whose whole purpose is talking to one vendor are listed: a general library is not.
 */

export type PackageVendor = {
  /** Stable key: one proposal per application and vendor, however many of its packages arrive. */
  key: string;
  name: string;
  /** What the service does, in a few words, shown beside its name. */
  detail: string;
};

const TWILIO: PackageVendor = {key: 'twilio', name: 'Twilio', detail: 'SMS and voice'};
const SENDGRID: PackageVendor = {key: 'sendgrid', name: 'SendGrid', detail: 'email'};
const STRIPE: PackageVendor = {key: 'stripe', name: 'Stripe', detail: 'payments'};
const SENTRY: PackageVendor = {key: 'sentry', name: 'Sentry', detail: 'error tracking'};
const AUTH0: PackageVendor = {key: 'auth0', name: 'Auth0', detail: 'sign-in'};
const MAILGUN: PackageVendor = {key: 'mailgun', name: 'Mailgun', detail: 'email'};
const POSTMARK: PackageVendor = {key: 'postmark', name: 'Postmark', detail: 'email'};
const SLACK: PackageVendor = {key: 'slack', name: 'Slack', detail: 'messages'};
const ALGOLIA: PackageVendor = {key: 'algolia', name: 'Algolia', detail: 'search'};
const SEGMENT: PackageVendor = {key: 'segment', name: 'Segment', detail: 'analytics'};
const POSTHOG: PackageVendor = {key: 'posthog', name: 'PostHog', detail: 'product analytics'};
const OPENAI: PackageVendor = {key: 'openai', name: 'OpenAI', detail: 'AI models'};
const ANTHROPIC: PackageVendor = {key: 'anthropic', name: 'Anthropic', detail: 'AI models'};
const PUSHER: PackageVendor = {key: 'pusher', name: 'Pusher', detail: 'real-time messages'};
const HUBSPOT: PackageVendor = {key: 'hubspot', name: 'HubSpot', detail: 'CRM'};
const SUPABASE: PackageVendor = {key: 'supabase', name: 'Supabase', detail: 'hosted database'};
const FIREBASE: PackageVendor = {key: 'firebase', name: 'Firebase', detail: 'hosted database and sign-in'};
const MAILCHIMP: PackageVendor = {key: 'mailchimp', name: 'Mailchimp', detail: 'email marketing'};
const PAYPAL: PackageVendor = {key: 'paypal', name: 'PayPal', detail: 'payments'};
const DATADOG: PackageVendor = {key: 'datadog', name: 'Datadog', detail: 'monitoring'};

/** Package name (lower case) → its vendor. */
const PACKAGE_VENDORS: ReadonlyMap<string, PackageVendor> = new Map([
  ['twilio', TWILIO],
  ['@sendgrid/mail', SENDGRID],
  ['@sendgrid/client', SENDGRID],
  ['stripe', STRIPE],
  ['@stripe/stripe-js', STRIPE],
  ['@sentry/node', SENTRY],
  ['@sentry/nextjs', SENTRY],
  ['@sentry/react', SENTRY],
  ['@sentry/browser', SENTRY],
  ['auth0', AUTH0],
  ['@auth0/nextjs-auth0', AUTH0],
  ['@auth0/auth0-react', AUTH0],
  ['mailgun.js', MAILGUN],
  ['postmark', POSTMARK],
  ['@slack/web-api', SLACK],
  ['@slack/bolt', SLACK],
  ['algoliasearch', ALGOLIA],
  ['@segment/analytics-node', SEGMENT],
  ['@segment/analytics-next', SEGMENT],
  ['posthog-node', POSTHOG],
  ['posthog-js', POSTHOG],
  ['openai', OPENAI],
  ['@anthropic-ai/sdk', ANTHROPIC],
  ['pusher', PUSHER],
  ['@hubspot/api-client', HUBSPOT],
  ['@supabase/supabase-js', SUPABASE],
  ['firebase', FIREBASE],
  ['firebase-admin', FIREBASE],
  ['@mailchimp/mailchimp_marketing', MAILCHIMP],
  ['@paypal/checkout-server-sdk', PAYPAL],
  ['dd-trace', DATADOG],
]);

/** The vendor a package talks to, or null for a package that is not on the curated list. */
export function vendorOfPackage(name: string): PackageVendor | null {
  return PACKAGE_VENDORS.get(name.toLowerCase()) ?? null;
}
