import {apiClient} from '@/lib/ui/api-client';
import {upgradeMailto} from '@/lib/ui/plan-limits';
import {upgradeContactEmail} from '@/lib/upgrade-contact';
import {PricingView} from './PricingView';

/**
 * [83] The pricing page: what the free and the paid plan include, and "Contact us to upgrade". There are no payments
 * yet: the email goes to the configured mailbox (UPGRADE_CONTACT_EMAIL) and an operator switches the workspace.
 */
export default async function PricingPage() {
  const client = apiClient();
  const [plan, workspace] = await Promise.all([client.getPlan(), client.getWorkspace()]);
  const email = upgradeContactEmail();
  return <PricingView plan={plan} contactHref={email ? upgradeMailto(email, workspace) : null} />;
}
