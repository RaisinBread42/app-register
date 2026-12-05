import {API_HEADER, ENV, ROUTES, UI_QUERY} from '@/lib/constants';

/**
 * [59] The address people reach App Register at, for links handed to them: APP_PUBLIC_URL when it is set (APP_URL is
 * often the loopback the UI server uses), otherwise the address the request came in on.
 */
export function publicOrigin(request: Request): string {
  const configured = process.env[ENV.appPublicUrl]?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const url = new URL(request.url);
  const host = request.headers.get(API_HEADER.forwardedHost)?.split(',')[0]?.trim() || url.host;
  const protocol = request.headers.get(API_HEADER.forwardedProto)?.split(',')[0]?.trim() || url.protocol.replace(':', '');
  return `${protocol}://${host}`;
}

/** The page where a user approves an AI agent's request, with its code filled in. */
export function agentApprovalUrl(request: Request, userCode: string): string {
  return `${publicOrigin(request)}${ROUTES.connectAgent}?${new URLSearchParams({[UI_QUERY.code]: userCode})}`;
}

/** [90] The public, read-only page a share link opens. */
export function shareUrl(request: Request, token: string): string {
  return `${publicOrigin(request)}${ROUTES.share}/${token}`;
}
