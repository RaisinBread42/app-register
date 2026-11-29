import {AGENT_GUIDE_FILE_NAME, API_HEADER, MARKDOWN_CONTENT_TYPE, NO_STORE} from '@/lib/constants';
import {agentGuide} from '@/lib/agent-guide';
import {publicOrigin} from '@/lib/public-origin';

/** GET /applications/agent-guide ([59]): the Markdown guide an AI agent follows to connect, with this environment's address. */
export async function GET(request: Request): Promise<Response> {
  return new Response(agentGuide(publicOrigin(request)), {
    headers: {
      [API_HEADER.contentType]: MARKDOWN_CONTENT_TYPE,
      [API_HEADER.contentDisposition]: `attachment; filename="${AGENT_GUIDE_FILE_NAME}"`,
      [API_HEADER.cacheControl]: NO_STORE,
    },
  });
}
