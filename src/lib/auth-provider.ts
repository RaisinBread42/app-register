import {AUTH_PROVIDER, ENV, ROUTES, type AuthProvider} from '@/lib/constants';
import {NotFoundError} from '@/lib/services/errors';

/**
 * [82] How people sign in, read from the environment. `local` (the default) is the email and password of [37];
 * `cognito` is AWS Cognito managed login. Cognito needs all of its settings: with one missing, sign-in with
 * Cognito refuses to start and the log names what is missing (names only, never values).
 */

type Env = Record<string, string | undefined>;

export type CognitoSettings = {
  region: string;
  userPoolId: string;
  clientId: string;
  /** The managed-login host, such as `name.auth.region.amazoncognito.com` (no scheme). */
  domain: string;
  /** `${APP_PUBLIC_URL}/auth/callback`: where Cognito sends the browser back with a code. */
  callbackUrl: string;
  /** `${APP_PUBLIC_URL}/sign-in`: where Cognito's sign-out sends the browser. */
  signOutUrl: string;
};

export type CognitoConfig = {settings: CognitoSettings; missing: []} | {settings: null; missing: string[]};

const REQUIRED = [ENV.cognitoRegion, ENV.cognitoUserPoolId, ENV.cognitoClientId, ENV.cognitoDomain, ENV.appPublicUrl] as const;
/** A host name only: a scheme, path or port here would send people somewhere else. */
const HOST_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

function authProvider(env: Env = process.env): AuthProvider {
  return env[ENV.authProvider] === AUTH_PROVIDER.cognito ? AUTH_PROVIDER.cognito : AUTH_PROVIDER.local;
}

export function isCognitoSignIn(env: Env = process.env): boolean {
  return authProvider(env) === AUTH_PROVIDER.cognito;
}

/**
 * [82] For the routes that only exist with local sign-in (password sign-in and change, first-run setup, adding a user
 * with a starting password): with Cognito they answer 404, as if they were not there.
 */
export function assertPasswordSignIn(env: Env = process.env): void {
  if (isCognitoSignIn(env)) {
    throw new NotFoundError('Not available: people sign in with AWS Cognito');
  }
}

/** The Cognito settings, or the names of those missing or unusable. */
export function cognitoConfig(env: Env = process.env): CognitoConfig {
  const value = (name: string) => env[name]?.trim() ?? '';
  const missing: string[] = REQUIRED.filter((name) => !value(name));
  if (value(ENV.cognitoDomain) && !HOST_NAME.test(value(ENV.cognitoDomain))) {
    missing.push(ENV.cognitoDomain);
  }
  const publicUrl = parsedUrl(value(ENV.appPublicUrl));
  if (value(ENV.appPublicUrl) && !publicUrl) {
    missing.push(ENV.appPublicUrl);
  }
  if (missing.length > 0 || !publicUrl) {
    return {settings: null, missing};
  }
  return {
    settings: {
      region: value(ENV.cognitoRegion),
      userPoolId: value(ENV.cognitoUserPoolId),
      clientId: value(ENV.cognitoClientId),
      domain: value(ENV.cognitoDomain).toLowerCase(),
      callbackUrl: new URL(ROUTES.authCallback, publicUrl).toString(),
      signOutUrl: new URL(ROUTES.signIn, publicUrl).toString(),
    },
    missing: [],
  };
}

/** The settings, or null after logging which are missing (names only). */
export function cognitoSettingsOrLog(env: Env = process.env): CognitoSettings | null {
  const config = cognitoConfig(env);
  if (!config.settings) {
    console.error('Cognito sign-in is not configured: missing or invalid settings', {missing: config.missing});
  }
  return config.settings;
}

function parsedUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}
