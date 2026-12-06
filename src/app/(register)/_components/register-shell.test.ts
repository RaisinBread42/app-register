/**
 * [115] The redesigned shell (Figma 30:2598 light, 32:4382 dark), rendering the real RegisterShell and PageFrame to
 * static markup: the side nav's sections and counts, and the top bar's Demo badge, search and help. Fictional data only.
 */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {MEMBER_ROLE, ROUTES, SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import type {SignedInUser} from '@/lib/ui/api-client';
import {PageFrame} from './PageFrame';
import {RegisterShell, type NavCounts} from './RegisterShell';

const location = vi.hoisted(() => ({pathname: '/applications', search: ''}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()}),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));
vi.mock('../actions', () => ({removeDemoDataAction: vi.fn(), switchWorkspaceAction: vi.fn(), joinInvitationAction: vi.fn(), changePasswordAction: vi.fn(), signOutAction: vi.fn()}));

const WORKSPACE = {id: 'ws-1', name: 'Default workspace'};
const USER: SignedInUser = {id: 'user-1', name: 'Alex Morgan', email: 'alex@example.test', role: MEMBER_ROLE.admin};

function renderShell({
  counts = {today: 3, apps: 8, notices: 7},
  hasDemoData = false,
  user = USER,
}: {counts?: NavCounts; hasDemoData?: boolean | null; user?: typeof USER} = {}) {
  const frame = {crumbs: [{label: 'Applications'}], children: createElement('p', null, 'Page body')};
  const shell = {
    counts,
    user,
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

describe('[121] the Settings navigation in the side nav', () => {
  afterEach(() => {
    location.pathname = '/applications';
    location.search = '';
  });
  const openSettings = (section: string) => {
    location.pathname = ROUTES.settings;
    location.search = `section=${section}`;
  };
  /** The nav item linking to a Settings section, `&` escaped as in the markup. */
  const sectionLink = (html: string, section: (typeof SETTINGS_SECTION)[keyof typeof SETTINGS_SECTION]) => navLink(html, settingsRoute(section).replace('?', '\\?').replace('&', '&amp;'));

  it('AC1: on a Settings page the sections show under Settings in their groups, in the Figma order, with the open one marked', () => {
    openSettings(SETTINGS_SECTION.notifications);
    const html = renderShell();
    const order = ['Monitoring', 'Sources and syncing', 'Health scoring', 'Notifications', 'People &amp; access', 'People', 'Users', 'API keys', 'AI agents', 'Administration', 'Workspace', 'Data', 'Sharing'];
    const positions = order.map((label) => html.indexOf(`>${label}<`, html.indexOf('>Settings<')));
    expect(positions.every((position) => position > 0), 'every group and section shows after Settings').toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(sectionLink(html, SETTINGS_SECTION.notifications)).toContain('aria-current="page"');
    expect(sectionLink(html, SETTINGS_SECTION.sources)).not.toContain('aria-current');
  });

  it('AC1: off Settings the side nav shows Settings alone, with no sections under it', () => {
    const html = renderShell();
    expect(linkText(html, ROUTES.settings)).toBe('Settings');
    expect(html).not.toContain('Health scoring');
  });

  it('[37] a Member sees only the sections they may open, and an Admin-only section asked for marks their first', () => {
    openSettings(SETTINGS_SECTION.apiKeys);
    const html = renderShell({user: {...USER, role: MEMBER_ROLE.member}});
    expect(html).toContain('>Sources and syncing<');
    expect(html).toContain('>People<');
    expect(html).toContain('>AI agents<');
    for (const hidden of ['API keys', 'Users', 'Health scoring', 'Notifications', 'Administration', 'Sharing']) {
      expect(html, hidden).not.toContain(`>${hidden}<`);
    }
    expect(sectionLink(html, SETTINGS_SECTION.sources)).toContain('aria-current="page"');
  });

  it('edge: a page under Settings that does not exist marks no section', () => {
    location.pathname = `${ROUTES.settings}/no-such-page`;
    const html = renderShell();
    expect(html).toContain('>Sources and syncing<');
    expect(html.slice(html.indexOf('>Settings<'))).not.toContain('aria-current="page"');
  });

  it("edge: a person's own page keeps People marked", () => {
    location.pathname = `${ROUTES.settings}/${SETTINGS_SECTION.people}/person-1`;
    const html = renderShell();
    expect(sectionLink(html, SETTINGS_SECTION.people)).toContain('aria-current="page"');
  });
});
