import {API_HEADER, HTTP_STATUS, NO_STORE, PDF_CONTENT_TYPE} from '@/lib/constants';
import {todayIso} from '@/lib/notice-alerts';
import {renderGovernancePdf} from '@/lib/pdf/governance-pdf';
import {ApiError, apiClient} from '@/lib/ui/api-client';
import {historyApiQuery, historyViewFrom} from '@/lib/ui/governance-history';
import {governanceReport} from '@/lib/ui/governance-report';

/**
 * GET /governance/report?period= ([51]): the Governance Board and its History as a PDF, made on the server.
 * It reads the very lists the board reads, through the API as the signed-in user, so the PDF is workspace-scoped,
 * authorised like the board, and its numbers are the board's.
 */
export async function GET(request: Request): Promise<Response> {
  const view = historyViewFrom(Object.fromEntries(new URL(request.url).searchParams));
  const {period, from, to} = historyApiQuery(view);
  const client = apiClient();
  try {
    const [apps, people, notices, sources, history, session, scoring, onboarding] = await Promise.all([
      client.listApps(),
      client.listPeople(),
      client.listNotices(),
      client.listMonitoringSources().catch(() => null),
      client.governanceHistory({period, from, to}),
      client.currentSession(),
      client.getScoringSettings(),
      client.getOnboarding(),
    ]);
    const generatedAt = new Date();
    const report = governanceReport({
      workspaceName: session.workspace.name,
      apps,
      activePersonIds: people.map((person) => person.id),
      notices,
      sources,
      history,
      scoringVersion: scoring.version,
      today: todayIso(),
      generatedAt: generatedAt.toISOString(),
      isDemo: onboarding.demoLoadedAt !== null,
    });
    const bytes = await renderGovernancePdf(report, generatedAt);
    return new Response(new Uint8Array(bytes), {
      headers: {
        [API_HEADER.contentType]: PDF_CONTENT_TYPE,
        [API_HEADER.contentDisposition]: `attachment; filename="governance-report-${history.range.from}-to-${history.range.to}.pdf"`,
        [API_HEADER.cacheControl]: NO_STORE,
      },
    });
  } catch (error) {
    // A period the API refuses (a backwards custom range, say) is said as such.
    if (error instanceof ApiError && error.status === HTTP_STATUS.badRequest) {
      return new Response(error.message, {status: HTTP_STATUS.badRequest});
    }
    throw error;
  }
}
