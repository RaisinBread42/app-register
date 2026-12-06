import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {ROUTES, cimaEntityRoute} from '@/lib/constants';

/** [120] The Governance layout's frame: one tab strip for the board, History and CIMA; a CIMA entity keeps its own. */

const pathname = vi.hoisted(() => ({current: '/governance'}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  usePathname: () => pathname.current,
}));
vi.mock('../_components/AccountMenu', () => ({AccountMenu: () => null}));
vi.mock('../_components/WorkspaceSwitcher', () => ({WorkspaceSwitcher: () => null}));
vi.mock('../_components/DemoBanner', () => ({DemoBadge: () => null}));

async function render(path: string) {
  pathname.current = path;
  const {GovernanceFrame} = await import('./GovernanceTabs');
  return renderToStaticMarkup(createElement(GovernanceFrame, null, createElement('p', null, 'Page body')));
}

const tabHrefs = (html: string) => [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?(Portfolio|History|CIMA)</g)].map((match) => match[1]);

describe('[120] Governance tabs', () => {
  it('the board, History and CIMA each show the same three tabs, in order, above the page', async () => {
    for (const path of [ROUTES.governance, ROUTES.governanceHistory, ROUTES.governanceCima]) {
      const html = await render(path);
      expect(tabHrefs(html), path).toEqual([ROUTES.governance, ROUTES.governanceHistory, ROUTES.governanceCima]);
      expect(html.indexOf('Portfolio'), path).toBeLessThan(html.indexOf('Page body'));
    }
  });

  it('a CIMA entity page passes straight through: it has its own frame and tabs', async () => {
    const html = await render(cimaEntityRoute('00000000-0000-4000-8000-0000000000aa'));
    expect(html).toBe('<p>Page body</p>');
  });
});
