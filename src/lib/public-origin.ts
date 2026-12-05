import {API_HEADER, ENV, ROUTES, UI_QUERY} from '@/lib/constants';

/**
 * [59] The address people reach App Register at, for links handed to them: APP_PUBLIC_URL when it is set (APP_URL is
 * often the loopback the UI server uses), otherwise the address the request came in on.
 */
export function publicOrigin(request: Request): string {
  const url = new URL(request.url);
  return originOf(request.headers, url.host, url.protocol.replace(':', ''));
}

/** [91] The same for a page, which has the request's headers but not its URL. */
export function publicOriginOfPage(headers: Headers): string {
  return originOf(headers, headers.get(API_HEADER.host) ?? '', PLAIN_PROTOCOL);
}

/** Without a forwarded protocol, a page request reached the UI server directly (local development). */
const PLAIN_PROTOCOL = 'http';

function originOf(headers: Headers, host: string, protocol: string): string {
  const configured = process.env[ENV.appPublicUrl]?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedHost = headers.get(API_HEADER.forwardedHost)?.split(',')[0]?.trim() || host;
  const forwardedProtocol = headers.get(API_HEADER.forwardedProto)?.split(',')[0]?.trim() || protocol;
  return `${forwardedProtocol}://${forwardedHost}`;
}

/** The page where a user approves an AI agent's request, with its code filled in. */
export function agentApprovalUrl(request: Request, userCode: string): string {
  return `${publicOrigin(request)}${ROUTES.connectAgent}?${new URLSearchParams({[UI_QUERY.code]: userCode})}`;
}

/** [90] The public, read-only page a share link opens. */
export function shareUrl(request: Request, token: string): string {
  return `${publicOrigin(request)}${ROUTES.share}/${token}`;
}
