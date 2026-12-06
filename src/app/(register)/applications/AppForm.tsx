'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {DateInput} from '@astryxdesign/core/DateInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_FORM_SECTION, NOTICE_ALERT_OFFSET_DAYS, appRoute, type AppFormSection} from '@/lib/constants';
import {CRITICALITY_OPTIONS, ENVIRONMENT_OPTIONS, KIND_OPTIONS} from '@/lib/ui/copy';
import type {AppFormValues} from '@/lib/ui/forms';
import {updateAppAction} from '../actions';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';
import {isoDate} from '../_components/iso-date';

export type PersonOption = {value: string; label: string; description?: string};

/** [119] The form's sections in order: each heading's anchor and title, which "On this page" lists beside the form. */
export const APP_FORM_SECTIONS: readonly {id: AppFormSection; title: string}[] = [
  {id: APP_FORM_SECTION.identity, title: 'Identity and ownership'},
  {id: APP_FORM_SECTION.licence, title: 'Licence and dates'},
  {id: APP_FORM_SECTION.runtime, title: 'Runtime'},
];
const SECTION_TITLE = Object.fromEntries(APP_FORM_SECTIONS.map(({id, title}) => [id, title])) as Record<AppFormSection, string>;

function SectionHeading({id}: {id: AppFormSection}) {
  return (
    <Heading level={2} id={id}>
      {SECTION_TITLE[id]}
    </Heading>
  );
}

type AppFormProps = {
  /** Rendered once per page view, so a double-click or retry of this Save reuses it. */
  idempotencyKey: string;
  initial: AppFormValues;
  people: PersonOption[];
  appId: string;
};

export function AppForm({idempotencyKey, initial, people, appId}: AppFormProps) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const {run, isPending, error} = useAction();
  const set = <K extends keyof AppFormValues>(key: K) => (value: AppFormValues[K]) =>
    setValues((current) => ({...current, [key]: value}));
  const text = (key: keyof AppFormValues) => (value: string | undefined) => set(key)(value ?? '');

  function save() {
    run(() => updateAppAction(idempotencyKey, appId, values), () => router.push(appRoute(appId)));
  }

  return (
    <VStack gap={6}>
      <FormLayout defaultOptionality="optional">
        <SectionHeading id={APP_FORM_SECTION.identity} />
        <TextInput label="Application name" value={values.name} onChange={text('name')} placeholder="e.g. Atlas Board" isRequired />
        <Selector label="Application type" options={KIND_OPTIONS} value={values.kind} onChange={text('kind')} isRequired />
        <Selector
          label="Owner"
          options={people}
          value={values.ownerId || undefined}
          onChange={text('ownerId')}
          hasSearch
          isRequired
        />
        <Selector
          label="Criticality"
          description="How much the business depends on it. Weighs its findings later."
          options={CRITICALITY_OPTIONS}
          value={values.criticality || null}
          onChange={(value) => set('criticality')(value ?? '')}
          hasClear
          placeholder="Not set"
        />
        <Selector
          label="Backup owner"
          description="Optional. A different person from the owner, who covers when they are away."
          options={people}
          value={values.backupOwnerId || null}
          onChange={(value) => set('backupOwnerId')(value ?? '')}
          hasSearch
          hasClear
          placeholder="No backup owner"
        />
        <CheckboxList label="Environments" description="Where it runs." value={values.environments} onChange={set('environments')}>
          {ENVIRONMENT_OPTIONS.map((option) => (
            <CheckboxListItem key={option.value} value={option.value} label={option.label} />
          ))}
        </CheckboxList>
        <TextInput label="Supplier" value={values.vendor} onChange={text('vendor')} />
        <TextInput
          label="Website"
          description="The application's own site, as an http:// or https:// address. Its icon is fetched from there."
          value={values.websiteUrl}
          onChange={text('websiteUrl')}
          placeholder="https://www.example.com"
        />
        <TextInput
          label="Repository"
          description="Where the code lives, as an https:// address."
          value={values.repositoryUrl}
          onChange={text('repositoryUrl')}
          placeholder="https://github.com/your-org/your-app"
        />
        <TextInput label="Category" value={values.category} onChange={text('category')} placeholder="e.g. Finance, HR" />
        <TextArea label="Description" value={values.description} onChange={text('description')} />

        <SectionHeading id={APP_FORM_SECTION.licence} />
        {/* Two equal columns with no helper text inside, so the inputs line up even when one shows its own error below. */}
        <Grid columns={{minWidth: 190, max: 2}} gap={3} align="start">
          <DateInput label="Notice deadline" value={isoDate(values.noticeDeadline)} onChange={text('noticeDeadline')} hasClear width="100%" />
          <DateInput label="Renewal date" value={isoDate(values.renewalDate)} onChange={text('renewalDate')} hasClear width="100%" />
        </Grid>
        <Text type="supporting" color="secondary">
          {`The notice deadline is the last day to give notice; typed here, it is kept as a deadline set by hand. To work it out from a notice period and time zone, use the contract on the Licences tab. Alerts go out ${NOTICE_ALERT_OFFSET_DAYS.join(', ')} days before.`}
        </Text>
        <HStack gap={3} wrap="wrap">
          <NumberInput label="Cost" value={values.cost} onChange={(cost) => set('cost')(Number.isFinite(cost) ? cost : null)} min={0} step={0.01} hasClear />
          <TextInput
            label="Billing cycle"
            value={values.billingCycle}
            onChange={text('billingCycle')}
            placeholder="e.g. annual"
          />
        </HStack>

        <SectionHeading id={APP_FORM_SECTION.runtime} />
        <TextInput
          label="Where it runs"
          description="Optional. Most useful for in-house and citizen-built apps."
          value={values.runtimeLocation}
          onChange={text('runtimeLocation')}
        />
        <TextArea
          label="Data and keys it touches"
          description="Optional. Most useful for in-house and citizen-built apps."
          value={values.dataAndKeys}
          onChange={text('dataAndKeys')}
        />
        <TextArea
          label="What breaks if it stops"
          description="Optional. Most useful for in-house and citizen-built apps."
          value={values.whatBreaksIfStopped}
          onChange={text('whatBreaksIfStopped')}
        />
      </FormLayout>
      <FormError error={error} />
      <HStack gap={2}>
        <Button label="Save changes" variant="primary" isLoading={isPending} onClick={save} />
        <Button label="Cancel" href={appRoute(appId)} />
      </HStack>
    </VStack>
  );
}
