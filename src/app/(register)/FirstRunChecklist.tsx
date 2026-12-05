'use client';

import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {List, ListItem} from '@astryxdesign/core/List';
import {Text} from '@astryxdesign/core/Text';
import {ONBOARDING_STEP, ROUTES, SETTINGS_SECTION, settingsRoute, type OnboardingStep} from '@/lib/constants';
import type {Onboarding} from '@/lib/ui/api-client';
import {dismissChecklistAction} from './actions';
import {PanelCard} from './_components/Cards';
import {FormError} from './_components/FormError';
import {useAction} from './_components/use-action';

/** What each step asks and where it is done (spec Journey E step 18). */
const STEP_COPY: Record<OnboardingStep, {label: string; description: string; href: string}> = {
  [ONBOARDING_STEP.addApps]: {
    label: 'Add your applications',
    description: 'Find them where you already keep them (GitHub, Azure DevOps, Entra ID or a CSV file), or add one at a time.',
    href: ROUTES.getStarted,
  },
  [ONBOARDING_STEP.connectSources]: {
    label: 'Connect sources',
    description: 'On an application’s page, import its package-lock.json or record its hosting, so the sources can check it.',
    href: ROUTES.applications,
  },
  [ONBOARDING_STEP.configureNotices]: {
    label: 'Configure notices',
    description: 'Choose who gets renewal and notice-deadline reminders, then turn them on (an Admin, in Settings).',
    href: settingsRoute(SETTINGS_SECTION.notifications),
  },
};

/** [38] The three-step first-run checklist on the Overview: what is done, where to do the rest, and a way to hide it. */
export function FirstRunChecklist({onboarding}: {onboarding: Onboarding}) {
  const dismiss = useAction();
  const done = onboarding.steps.filter((step) => step.isDone).length;
  return (
    <PanelCard
      title="Get started"
      subtitle={`${done} of ${onboarding.steps.length} done`}
      action={<Button label="Dismiss" variant="secondary" size="sm" isLoading={dismiss.isPending} onClick={() => dismiss.run(() => dismissChecklistAction())} />}>
      <List hasDividers listStyle="decimal">
        {onboarding.steps.map(({step, isDone}) => (
          <ListItem
            key={step}
            label={STEP_COPY[step].label}
            description={<Text type="supporting">{STEP_COPY[step].description}</Text>}
            href={STEP_COPY[step].href}
            endContent={<Badge label={isDone ? 'Done' : 'To do'} variant={isDone ? 'green' : 'neutral'} />}
          />
        ))}
      </List>
      <FormError error={dismiss.error} />
    </PanelCard>
  );
}
