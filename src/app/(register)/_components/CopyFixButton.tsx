'use client';

import {CopyButton} from './CopyButton';

/**
 * [77] #119 "Copy fix instructions": copies Markdown for an AI agent and confirms with a toast. When the browser refuses
 * the clipboard, a dialog shows the Markdown so it can be copied by hand. `label` names what it copies (its accessible
 * name), so an icon-only button in a table row still says which package it is for.
 */
export function CopyFixButton({label, markdown, variant = 'secondary', size = 'md', isIconOnly = false}: {label: string; markdown: () => string; variant?: 'secondary' | 'ghost'; size?: 'sm' | 'md'; isIconOnly?: boolean}) {
  return <CopyButton label={label} text={markdown} what="fix instructions" variant={variant} size={size} isIconOnly={isIconOnly} />;
}
