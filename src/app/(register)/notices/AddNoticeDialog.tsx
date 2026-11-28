'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {DateInput} from '@astryxdesign/core/DateInput';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ENTERED_NOTICE_CATEGORIES, ENTERED_NOTICE_SEVERITIES, NOTICE_CATEGORY, NOTICE_SEVERITY, type EnteredNoticeCategory, type NoticeSeverity} from '@/lib/constants';
import type {EnteredNoticeInput} from '@/lib/ui/api-client';
import {MANUAL_COVERAGE, NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL} from '@/lib/ui/copy';
import {enterNoticeAction} from '../actions';
import {EditDialog} from '../_components/EditDialog';
import {isoDate} from '../_components/iso-date';
import {useAction} from '../_components/use-action';

const KIND_OPTIONS = ENTERED_NOTICE_CATEGORIES.map((value) => ({value, label: NOTICE_CATEGORY_LABEL[value]}));
const SEVERITY_OPTIONS = ENTERED_NOTICE_SEVERITIES.map((value) => ({value, label: NOTICE_SEVERITY_LABEL[value]}));
const EMPTY: EnteredNoticeInput = {
  category: NOTICE_CATEGORY.pricing,
  severity: NOTICE_SEVERITY.medium,
  title: '',
  summary: '',
  effectiveOn: null,
  sourceUrl: null,
  appIds: [],
};

/**
 * [36] Add a licensing or pricing notice by hand: no public source reports these, so a
 * person records what changed, when, where they read it and how much it matters, for each
 * application it concerns. It then shows in the inbox like any other notice.
 */
export function AddNoticeDialog({apps, saveKey, isOpen, onClose}: {apps: {id: string; name: string}[]; saveKey: string; isOpen: boolean; onClose: () => void}) {
  const [values, setValues] = useState(EMPTY);
  const save = useAction();
  const set =
    <K extends keyof EnteredNoticeInput>(key: K) =>
    (value: EnteredNoticeInput[K]) =>
      setValues((current) => ({...current, [key]: value}));
  const close = () => {
    setValues(EMPTY);
    save.clearError();
    onClose();
  };

  return (
    <EditDialog
      title="Add a licensing or pricing notice"
      subtitle="Entered by a person"
      isOpen={isOpen}
      saveLabel="Add notice"
      isSaving={save.isPending}
      error={save.error}
      onClose={close}
      onSave={() => save.run(() => enterNoticeAction(saveKey, values), close)}>
      <Banner status="info" title="Coverage is manual" description={MANUAL_COVERAGE} collapsible={false} />
      <Selector label="Kind" options={KIND_OPTIONS} value={values.category} onChange={(value) => set('category')((value as EnteredNoticeCategory | null) ?? NOTICE_CATEGORY.pricing)} />
      <MultiSelector
        label="Applications it affects"
        options={apps.map(({id, name}) => ({value: id, label: name}))}
        value={values.appIds}
        onChange={set('appIds')}
        triggerDisplay="labels"
        placeholder="Choose one or more"
        hasSearch
        isRequired
        width="100%"
      />
      <TextInput label="Title" value={values.title} onChange={set('title')} isRequired description="One line, e.g. “Per-seat price rises 8% at renewal”." />
      <TextArea label="What changed" value={values.summary} onChange={set('summary')} isRequired description="What the supplier changed, and what it means for you." />
      <DateInput label="Effective date (optional)" value={isoDate(values.effectiveOn ?? '')} onChange={(value) => set('effectiveOn')(value || null)} hasClear width="100%" />
      <TextInput label="Link (optional)" type="url" value={values.sourceUrl ?? ''} onChange={(value) => set('sourceUrl')(value || null)} description="Where you read it: an https:// address." />
      <Selector label="Severity" options={SEVERITY_OPTIONS} value={values.severity} onChange={(value) => set('severity')((value as NoticeSeverity | null) ?? NOTICE_SEVERITY.medium)} />
    </EditDialog>
  );
}
