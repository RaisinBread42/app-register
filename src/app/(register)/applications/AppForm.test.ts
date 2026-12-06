/** [143] The application form's Code link field, rendering the real AppForm to static markup. Fictional data only. */
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import {APP_KIND} from '@/lib/constants';
import {emptyAppForm} from '@/lib/ui/forms';
import {AppForm} from './AppForm';

vi.mock('next/navigation', () => ({useRouter: () => ({push: vi.fn(), replace: vi.fn(), refresh: vi.fn()})}));
vi.mock('../actions', () => ({updateAppAction: vi.fn()}));

describe('[143] the Code link field on the application form', () => {
  it('AC8: says the Code link is needed for the packages to be read from a connected source, with an example address', () => {
    const html = renderToStaticMarkup(createElement(AppForm, {idempotencyKey: 'key-edit', initial: {...emptyAppForm(APP_KIND.inHouse), name: 'Harbour Bookings'}, people: [], appId: 'harbour-id'}));

    expect(html).toMatch(/Repository[\s\S]*?The Code link: where the code lives, as an https:\/\/ address such as https:\/\/github\.com\/your-org\/your-app\. Needed for its packages to be read from a connected GitHub or Azure DevOps source\./);
  });
});
