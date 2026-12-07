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

type Props = {
  /** The accessible name: it says what is copied, so an icon-only button still names its row. */
  label: string;
  text: () => string;
  /** What is copied, in a sentence: "fix instructions", "GitHub Actions step". */
  what: string;
  variant?: 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  isIconOnly?: boolean;
};

const sentenceStart = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/**
 * [77] The copy button: copies the text and confirms with a toast ("Fix instructions copied"). When the browser refuses
 * the clipboard, a dialog shows the text so it can be copied by hand. [88] Shared by the deploy steps and the MCP address.
 */
export function CopyButton({label, text, what, variant = 'secondary', size = 'md', isIconOnly = false}: Props) {
  const copied = `${sentenceStart(what)} copied`;
  const {copy} = useClipboard({announce: copied});
  const showToast = useToast();
  const [shown, setShown] = useState<string | null>(null);
  const copyNow = async () => {
    const value = text();
    if (await copy(value)) {
      showToast({body: copied});
    } else {
      setShown(value);
    }
  };
  return (
    <>
      <Button label={label} tooltip={isIconOnly ? label : undefined} variant={variant} size={size} icon={<Icon icon={CopyIcon} />} isIconOnly={isIconOnly} onClick={() => void copyNow()} />
      <Dialog isOpen={shown !== null} onOpenChange={(isOpen) => !isOpen && setShown(null)} purpose="info" width={640} padding={4}>
        <VStack gap={4}>
          <DialogHeader title={`Copy the ${what}`} onOpenChange={(isOpen) => !isOpen && setShown(null)} />
          <Text color="secondary">The browser did not allow copying. Select the text below and copy it, or try again.</Text>
          <TextArea label={sentenceStart(what)} isLabelHidden isReadOnly rows={14} value={shown ?? ''} onChange={() => undefined} />
          <HStack gap={2} hAlign="end">
            <Button label="Close" variant="secondary" onClick={() => setShown(null)} />
            <Button label="Copy" variant="primary" onClick={() => void copy(shown ?? '').then((isCopied) => isCopied && (setShown(null), showToast({body: copied})))} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
