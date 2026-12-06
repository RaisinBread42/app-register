import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {NOTICE_ALERT_OFFSET_DAYS, ROUTES, appRoute} from '@/lib/constants';
import {apiClient} from '@/lib/ui/api-client';
import {appToForm} from '@/lib/ui/forms';
import {PanelCard} from '../../../_components/Cards';
import {PageFrame} from '../../../_components/PageFrame';
import {PageHeader} from '../../../_components/PageHeader';
import {APP_FORM_SECTIONS, AppForm} from '../../AppForm';
import {ownerOptions} from '../../people-options';
import {loadApp} from '../load-app';

/** [119] Figma 05: the form in a card, and beside it "On this page" with what to know before changing contract dates. */
export default async function EditAppPage({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  const [app, people] = await Promise.all([loadApp(id), apiClient().listPeople()]);
  return (
    <PageFrame
      crumbs={[
        {label: 'Applications', href: ROUTES.applications},
        {label: app.name, href: appRoute(app.id)},
        {label: 'Edit'},
      ]}>
      <PageHeader
        title={`Edit ${app.name}`}
        description="Change owners, dates or details. A new notice deadline reschedules its alerts."
      />
      <HStack gap={6} vAlign="start" wrap="wrap">
        <VStack style={{flex: '2 1 30rem', minWidth: 0}}>
          <Card padding={6}>
            <AppForm
              idempotencyKey={crypto.randomUUID()}
              initial={appToForm(app)}
              people={ownerOptions(people, app.backupOwner ? [app.owner, app.backupOwner] : [app.owner])}
              appId={app.id}
            />
          </Card>
        </VStack>
        <VStack style={{flex: '1 1 16rem', minWidth: 0, maxWidth: '25rem'}}>
          <EditGuide />
        </VStack>
      </HStack>
    </PageFrame>
  );
}

/** The form's sections as in-page links, then what a notice deadline is and what changing one does. */
function EditGuide() {
  return (
    <PanelCard title="On this page">
      <VStack gap={4}>
        <VStack as="nav" gap={3} aria-label="Sections of the form">
          {APP_FORM_SECTIONS.map(({id, title}) => (
            <Link key={id} href={`#${id}`} size="sm" weight="medium">
              {title}
            </Link>
          ))}
        </VStack>
        <Divider />
        <VStack gap={3}>
          <Text weight="semibold">Before changing contract dates</Text>
          <Text size="sm" color="secondary">
            The notice deadline is the last day to give notice. It is not the renewal date.
          </Text>
          <Text size="sm" color="secondary">
            To calculate it from a notice period and time zone, use the contract on the Licences tab.
          </Text>
          <Text size="sm" color="secondary">
            {`Changing a deadline reschedules its reminders, ${NOTICE_ALERT_OFFSET_DAYS.join(', ')} days before.`}
          </Text>
        </VStack>
      </VStack>
    </PanelCard>
  );
}
