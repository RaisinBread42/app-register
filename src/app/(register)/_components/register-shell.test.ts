/**
 * [115] The redesigned shell (Figma 30:2598 light, 32:4382 dark), rendering the real RegisterShell and PageFrame to
 * static markup: the side nav's sections and counts, and the top bar's Demo badge, search and help. Fictional data only.
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE, ROUTES} from '@/lib/constants';
import {PageFrame} from './PageFrame';
import {RegisterShell, type NavCounts} from './RegisterShell';

vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  usePathname: () => '/applications',
}));
vi.mock('../actions', () => ({removeDemoDataAction: vi.fn(), switchWorkspaceAction: vi.fn(), joinInvitationAction: vi.fn(), changePasswordAction: vi.fn(), signOutAction: vi.fn()}));

const WORKSPACE = {id: 'ws-1', name: 'Default workspace'};
const USER = {id: 'user-1', name: 'Alex Morgan', email: 'alex@example.test', role: MEMBER_ROLE.admin};

function renderShell({counts = {today: 3, apps: 8, notices: 7}, hasDemoData = false}: {counts?: NavCounts; hasDemoData?: boolean | null} = {}) {
  const frame = {crumbs: [{label: 'Applications'}], children: createElement('p', null, 'Page body')};
  const shell = {
    counts,
    user: USER,
    workspaces: {current: WORKSPACE, mine: [{...WORKSPACE, role: MEMBER_ROLE.admin}], invitations: []},
    hasDemoData,
    hasPasswordSignIn: true,
    children: createElement(PageFrame, frame),
  };
  return renderToStaticMarkup(createElement(RegisterShell, shell));
}

/** The side nav item linking to a route (not the brand heading, which also links home). */
const navLink = (html: string, route: string) => html.match(new RegExp(`<a[^>]*astryx-side-nav-item[^>]*href="${route}"[^>]*>[\\s\\S]*?</a>`))?.[0] ?? '';

/** The text of that nav item, tags removed. */
const linkText = (html: string, route: string) =>
  navLink(html, route)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('[115] the redesigned shell', () => {
  it('AC4: the side nav shows the brand, a visible Workspace section with its counts, Settings, and the workspace and person at its foot', () => {
    const html = renderShell();
    expect(html).toMatch(/<a[^>]*astryx-side-nav-heading[^>]*href="\/"/);
    expect(html).toContain('App Register');
    expect(html).toContain('by Obsidian Software');
    expect(html).toMatch(/>Workspace</);
    expect(linkText(html, ROUTES.home)).toBe('Overview 3');
    expect(linkText(html, ROUTES.applications)).toBe('Applications 8');
    expect(linkText(html, ROUTES.notices)).toBe('Notices 7');
    expect(linkText(html, ROUTES.settings)).toBe('Settings');
    expect(html).toContain(`href="${ROUTES.governance}"`);
    expect(html).toContain(`href="${ROUTES.governanceCima}"`);
    expect(html).toContain('Alex Morgan · Admin');
  });

  it('AC4: what needs you today is counted in the error colour; the other counts stay quiet', () => {
    const html = renderShell();
    expect(navLink(html, ROUTES.home)).toContain('var(--color-text-error)');
    expect(navLink(html, ROUTES.applications)).not.toContain('var(--color-text-error)');
  });

  it('AC5: the top bar keeps the workspace switcher, breadcrumb, search, the help button and the account menu', () => {
    const html = renderShell();
    expect(html).toContain('Default workspace');
    expect(html).toMatch(/aria-label="Breadcrumb"/);
    expect(html).toMatch(/type="search"/);
    expect(html).toContain('Search applications or sources…');
    expect(html).toMatch(/aria-label="About this data"/);
    expect(html).toContain('Alex Morgan');
  });

  it('AC5: in demo mode the top bar shows a Demo badge and the Demo banner still explains it', () => {
    const html = renderShell({hasDemoData: true});
    expect(html).toMatch(/>Demo</);
    expect(html).toContain('Demo data');
  });

  it('edge: without demo data there is no Demo badge and no banner', () => {
    const html = renderShell({hasDemoData: false});
    expect(html).not.toMatch(/>Demo</);
    expect(html).not.toContain('Demo data');
  });

  it('edge: when demo data could not be checked, the warning shows and no Demo badge claims either way', () => {
    const html = renderShell({hasDemoData: null});
    expect(html).toContain('Demo data could not be checked');
    expect(html).not.toMatch(/>Demo</);
  });

  it('edge: an unknown or zero count shows no number beside its item', () => {
    const html = renderShell({counts: {today: 0, apps: null, notices: null}});
    expect(linkText(html, ROUTES.home)).toBe('Overview');
    expect(linkText(html, ROUTES.applications)).toBe('Applications');
    expect(linkText(html, ROUTES.notices)).toBe('Notices');
  });
});
