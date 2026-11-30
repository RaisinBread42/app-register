'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {useClipboard} from '@astryxdesign/core/hooks';
import {HStack} from '@astryxdesign/core/HStack';
import {Icon} from '@astryxdesign/core/Icon';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {CopyIcon} from '@/lib/ui/icons';

const COPIED = 'Fix instructions copied';

/**
 * [77] #119 "Copy fix instructions": copies Markdown for an AI agent and confirms with a toast. When the browser refuses
 * the clipboard, a dialog shows the Markdown so it can be copied by hand. `label` names what it copies (its accessible
 * name), so an icon-only button in a table row still says which package it is for.
 */
export function CopyFixButton({label, markdown, variant = 'secondary', size = 'md', isIconOnly = false}: {label: string; markdown: () => string; variant?: 'secondary' | 'ghost'; size?: 'sm' | 'md'; isIconOnly?: boolean}) {
  const {copy} = useClipboard({announce: COPIED});
  const showToast = useToast();
  const [shown, setShown] = useState<string | null>(null);
  const copyNow = async () => {
    const text = markdown();
    if (await copy(text)) {
      showToast({body: COPIED});
    } else {
      setShown(text);
    }
  };
  return (
    <>
      <Button label={label} variant={variant} size={size} icon={<Icon icon={CopyIcon} />} isIconOnly={isIconOnly} onClick={() => void copyNow()} />
      <Dialog isOpen={shown !== null} onOpenChange={(isOpen) => !isOpen && setShown(null)} purpose="info" width={640} padding={4}>
        <VStack gap={4}>
          <DialogHeader title="Copy the fix instructions" onOpenChange={(isOpen) => !isOpen && setShown(null)} />
          <Text color="secondary">The browser did not allow copying. Select the text below and copy it, or try again.</Text>
          <TextArea label="Fix instructions" isLabelHidden isReadOnly rows={14} value={shown ?? ''} onChange={() => undefined} />
          <HStack gap={2} hAlign="end">
            <Button label="Close" variant="secondary" onClick={() => setShown(null)} />
            <Button label="Copy" variant="primary" onClick={() => void copy(shown ?? '').then((isCopied) => isCopied && (setShown(null), showToast({body: COPIED})))} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
