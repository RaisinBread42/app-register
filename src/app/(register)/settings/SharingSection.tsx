'use client';

import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {SHARE_LINK_DEFAULT_DAYS, SHARE_LINK_MAX_DAYS} from '@/lib/constants';
import type {ShareLink} from '@/lib/ui/api-client';
import {formatDate, formatDateTime} from '@/lib/ui/register-view';
import {createShareLinkAction, revokeShareLinkAction} from '../actions';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {PanelCard} from '../_components/Cards';
import {useAction} from '../_components/use-action';

type Props = {shareLinks: ShareLink[]; keys: {create: string; revoke: Record<string, string>}};

/**
 * [90] Settings › Sharing (Admins only): make a read-only link to the workspace summary, see the links that still work
 * with their expiry, and revoke one. A new link's address is shown once: only its hash is kept.
 */
export function SharingSection({shareLinks, keys}: Props) {
  const [isCreating, setCreating] = useState(false);
  const [days, setDays] = useState(SHARE_LINK_DEFAULT_DAYS);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const create = useAction();
  const revoke = useAction();

  function openCreate() {
    setDays(SHARE_LINK_DEFAULT_DAYS);
    create.clearError();
    setCreating(true);
  }

  function submitCreate() {
    create.run(
      () => createShareLinkAction(keys.create, days),
      (result) => {
        setCreatedUrl(result.shareLink?.url ?? null);
        setCreating(false);
      },
    );
  }

  async function copyUrl() {
    if (createdUrl && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(createdUrl);
    }
  }

  return (
    <VStack gap={5}>
      {createdUrl && (
        <Banner
          status="success"
          title="Share link created: copy it now"
          description="This is the only time the link is shown. Anyone with it can read the summary until it expires or you revoke it."
          isDismissable
          onDismiss={() => setCreatedUrl(null)}
          collapsible={false}
          endContent={<Button label="Copy link" variant="secondary" size="sm" onClick={() => void copyUrl()} />}>
          <Text weight="bold" style={{fontFamily: 'var(--font-family-code)', wordBreak: 'break-all'}}>
            {createdUrl}
          </Text>
        </Banner>
      )}
      <FormError error={revoke.error} />
      <PanelCard
        title="Share links"
        subtitle={`${shareLinks.length} working`}
        action={<Button label="Create share link" variant="primary" size="sm" onClick={openCreate} />}
        isFlush>
        <Table
          aria-label="Share links"
          data={shareLinks}
          idKey="id"
          emptyState={<EmptyState title="No share links" description="Create one to let someone without an account read this workspace’s summary." isCompact />}
          columns={[
            {key: 'createdBy', header: 'Shared by'},
            {key: 'createdAt', header: 'Created', renderCell: (link: ShareLink) => formatDateTime(link.createdAt)},
            {key: 'expiresAt', header: 'Expires', renderCell: (link: ShareLink) => formatDate(link.expiresAt)},
            {
              key: 'actions',
              header: '',
              renderCell: (link: ShareLink) => (
                <HStack justify="end">
                  <Button
                    label="Revoke"
                    variant="ghost"
                    size="sm"
                    isLoading={revoke.isPending}
                    onClick={() => revoke.run(() => revokeShareLinkAction(keys.revoke[link.id], link.id))}
                  />
                </HStack>
              ),
            },
          ]}
        />
      </PanelCard>
      <EditDialog
        title="Create a read-only share link"
        isOpen={isCreating}
        onClose={() => setCreating(false)}
        onSave={submitCreate}
        isSaving={create.isPending}
        error={create.error}
        saveLabel="Create link">
        <NumberInput
          label="Expires after (days)"
          description={`${SHARE_LINK_DEFAULT_DAYS} days unless you choose otherwise; at most ${SHARE_LINK_MAX_DAYS}.`}
          value={days}
          onChange={setDays}
          min={1}
          max={SHARE_LINK_MAX_DAYS}
          isRequired
        />
        <Text type="supporting" color="secondary">
          The link opens the Overview counts, the applications needing attention, coming dates and portfolio health. It names you as the sharer; owners show as initials and no email is shared.
        </Text>
      </EditDialog>
    </VStack>
  );
}
