'use client';

import {useState} from 'react';
import {useImperativeAlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {NOT_AFFECTED_REASON_MAX_LENGTH, NOT_AFFECTED_REASON_MIN_LENGTH} from '@/lib/constants';
import type {Advisory, Dependency} from '@/lib/ui/api-client';
import {reasonLength} from '@/lib/ui/app-detail';
import {ADVISORY_SEVERITY_LABEL} from '@/lib/ui/copy';
import {suggestedNotAffectedReason} from '@/lib/ui/off-registry';
import {markIndirectNotAffectedAction, markNotAffectedAction, withdrawIndirectNotAffectedAction, withdrawNotAffectedAction} from '../actions';
import {EditDialog} from './EditDialog';
import {FormError} from './FormError';
import {useAction} from './use-action';
import {Icon} from '@astryxdesign/core/Icon';
import {ShieldCheckIcon} from '@/lib/ui/icons';

/** A direct package, or ([130] AC8, `isIndirect`) an indirect one with its installed version as `currentVersion`. */
/** [157] `sourceHost`: where it was downloaded from when not the npm registry; the form then starts with a suggested reason. */
type Package = Pick<Dependency, 'id' | 'name' | 'currentVersion' | 'sourceHost'> & {isIndirect?: boolean};

const advisoryLabel = (advisory: Advisory) => `${advisory.id} (${ADVISORY_SEVERITY_LABEL[advisory.severity]})`;

/**
 * [129] "Not affected…": a person records, with why, that an advisory monitoring found does not affect the version of the
 * package this application uses. The same dialog on the Dependencies tab, the application's open notices and the notice
 * panel. While it applies the advisory counts nowhere; it stops applying when the version in use changes.
 */
export function NotAffectedButton({appId, dependency, advisories}: {appId: string; dependency: Package; advisories: Advisory[]}) {
  const [isOpen, setIsOpen] = useState(false);
  const [advisoryId, setAdvisoryId] = useState('');
  const [reason, setReason] = useState('');
  const [key, setKey] = useState('');
  const mark = useAction();
  const what = advisories.length === 1 ? advisories[0].id : 'an advisory';
  const characters = reasonLength(reason);
  const isTooLong = characters > NOT_AFFECTED_REASON_MAX_LENGTH;

  function open() {
    mark.clearError();
    setAdvisoryId(advisories[0]?.id ?? '');
    setReason(suggestedNotAffectedReason(dependency.sourceHost));
    setKey(crypto.randomUUID());
    setIsOpen(true);
  }

  function save() {
    if (advisoryId) {
      const action = dependency.isIndirect ? markIndirectNotAffectedAction : markNotAffectedAction;
      mark.run(() => action(key, appId, dependency.id, advisoryId, reason.trim()), () => setIsOpen(false));
    }
  }

  return (
    <>
      <Button label={`Mark ${what} Not affected on ${dependency.name}`} tooltip="Not affected…" icon={<Icon icon={ShieldCheckIcon} />} isIconOnly variant="ghost" size="sm" onClick={open} />
      <EditDialog
        title={`Not affected on ${dependency.name} ${dependency.currentVersion}`}
        subtitle="It covers this application's version only, and stops applying when the version changes."
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSave={save}
        isSaving={mark.isPending}
        error={mark.error}
        saveLabel="Mark not affected"
        isSaveDisabled={!advisoryId || characters < NOT_AFFECTED_REASON_MIN_LENGTH || isTooLong}>
        {advisories.length > 1 ? (
          <Selector label="Advisory" options={advisories.map((advisory) => ({value: advisory.id, label: advisoryLabel(advisory)}))} value={advisoryId} onChange={(value) => setAdvisoryId(value ?? '')} isRequired />
        ) : (
          advisories[0] && <Text>{`${advisoryLabel(advisories[0])}: ${advisories[0].summary}`}</Text>
        )}
        <TextArea
          label="Why this version is not affected"
          description={`What you checked, e.g. a build that already has the fix. ${NOT_AFFECTED_REASON_MIN_LENGTH} to ${NOT_AFFECTED_REASON_MAX_LENGTH} characters.`}
          value={reason}
          onChange={setReason}
          status={isTooLong ? {type: 'error', message: `${characters} characters: shorten it to ${NOT_AFFECTED_REASON_MAX_LENGTH}`} : undefined}
          isRequired
        />
      </EditDialog>
    </>
  );
}

/** [129] Withdraws the Not affected record in force on one advisory, after a confirmation: it counts again at once. */
export function WithdrawNotAffectedButton({appId, dependency, advisory}: {appId: string; dependency: Package; advisory: Advisory}) {
  const withdraw = useAction();
  const confirm = useImperativeAlertDialog();

  function ask() {
    confirm.show({
      title: `Withdraw Not affected on ${advisory.id}?`,
      description: `${advisory.id} counts again on ${dependency.name} ${dependency.currentVersion} at once: in its status, score and notices.`,
      actionLabel: 'Withdraw',
      onAction: () => {
        confirm.hide();
        const action = dependency.isIndirect ? withdrawIndirectNotAffectedAction : withdrawNotAffectedAction;
        withdraw.run(() => action(crypto.randomUUID(), appId, dependency.id, advisory.id));
      },
    });
  }

  return (
    <>
      <Button label="Withdraw" aria-label={`Withdraw Not affected on ${advisory.id}`} variant="ghost" size="sm" isLoading={withdraw.isPending} onClick={ask} />
      <FormError error={withdraw.error} />
      {confirm.element}
    </>
  );
}
