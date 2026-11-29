'use client';

import {Switch} from '@astryxdesign/core/Switch';
import {VStack} from '@astryxdesign/core/VStack';
import {GENERATED_SUMMARY_MAX_CHARS, GENERATED_SUMMARY_MIN_SOURCE_CHARS} from '@/lib/constants';
import {setNoticeSummariesAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

/**
 * [46] Settings › Health scoring › Notice summaries (Admins only): off by default. Says what a summary is before it is
 * turned on: extractive, quoted and labelled, worked out here, with nothing sent anywhere.
 */
export function NoticeSummariesSection({isEnabled, saveKey}: {isEnabled: boolean; saveKey: string}) {
  const save = useAction();
  return (
    <PanelCard
      title="Notice summaries"
      subtitle={`A notice whose text is at least ${GENERATED_SUMMARY_MIN_SOURCE_CHARS} characters long shows its first sentences (at most ${GENERATED_SUMMARY_MAX_CHARS} characters), quoted word for word and marked "Generated summary", above the full text.`}>
      <VStack gap={3}>
        <FormError error={save.error} />
        <Switch
          label="Show generated summaries on long notices"
          value={isEnabled}
          isLoading={save.isPending}
          onChange={(checked) => save.run(() => setNoticeSummariesAction(saveKey, checked))}
        />
        <FootNote>
          Nothing is sent to an AI or any other service: the summary is cut from the notice&apos;s own text when it is shown. It never changes a notice&apos;s severity, which applications it matches, or any score.
        </FootNote>
      </VStack>
    </PanelCard>
  );
}
