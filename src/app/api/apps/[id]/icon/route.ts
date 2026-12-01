import {API_HEADER, API_KEY_SCOPE, ICON_CACHE_CONTROL, ICON_TYPE, NOSNIFF, SVG_ICON_CSP} from '@/lib/constants';
import {file, handle} from '@/lib/api/http';
import {getAppIcon} from '@/lib/services/app-icons';

/**
 * GET /api/apps/:id/icon → the stored icon's bytes ([80]); 404 when the app has none or is not in the workspace.
 * Never sniffed as another type, cached privately (its URL changes with the icon), and an SVG may run no script
 * and load nothing.
 */
export async function GET(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId}) => {
      const icon = await getAppIcon(db, workspaceId, id);
      const headers: Record<string, string> = {[API_HEADER.cacheControl]: ICON_CACHE_CONTROL, [API_HEADER.contentTypeOptions]: NOSNIFF};
      if (icon.contentType === ICON_TYPE.svg) {
        headers[API_HEADER.contentSecurityPolicy] = SVG_ICON_CSP;
      }
      return file(icon.bytes, icon.contentType, headers);
    },
    {requiredScope: API_KEY_SCOPE.appsRead},
  );
}
