'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {useClipboard} from '@astryxdesign/core/hooks';
import {HStack} from '@astryxdesign/core/HStack';
import {Icon} from '@astryxdesign/core/Icon';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import type {StackCheck} from '@/lib/ui/api-client';
import {CopyIcon} from '@/lib/ui/icons';
import {timeAgo} from '@/lib/ui/register-view';
import {checkedLine, findingRows, findingsSummary, keepUrl, quietLine, shareUrl} from '@/lib/ui/stack-check';
import {useAction} from '../(register)/_components/use-action';
import {runCheckAction} from './actions';
import {PublicFrame} from '../_public/PublicFrame';

export type CheckedStack = {token: string; check: StackCheck};

const LINK_COPIED = 'Link copied';

/**
 * [91] The free stack check (mockup 6): paste a package.json or a public GitHub repository address, see how many things
 * need fixing and why, share the result, and keep watching it. `now` comes from the server so both draw the same words.
 */
export function CheckView({initial, origin, now}: {initial: CheckedStack | null; origin: string; now: string}) {
  const [input, setInput] = useState('');
  const [checked, setChecked] = useState<CheckedStack | null>(initial);
  const [drawnAt, setDrawnAt] = useState(now);
  const action = useAction();
  const runCheck = () =>
    action.run(
      () => runCheckAction(input),
      (result) => {
        if (result.token && result.check) {
          setChecked({token: result.token, check: result.check});
          setDrawnAt(new Date().toISOString());
        }
      },
    );

  return (
    <PublicFrame
      endContent={
        <Text type="supporting" color="secondary">
          Free · no sign-up
        </Text>
      }>
      <VStack gap={1}>
        <Heading level={1}>Is your stack out of date?</Heading>
        <Text color="secondary">
          A free check against public security advisories and end-of-support dates. What you paste is not kept: only the packages and their result, for 30 days, so you can share it.
        </Text>
      </VStack>

      <HStack gap={6} wrap="wrap" vAlign="start">
        <VStack gap={0} style={{flex: '2 1 20rem', minWidth: 0}}>
          <Card padding={5}>
            <VStack gap={3}>
              {action.error && (
                <VStack role="alert">
                  <Banner status="error" title="Not checked" description={action.error} collapsible={false} />
                </VStack>
              )}
              <TextArea
                label="Paste a package.json or a public GitHub repository URL"
                value={input}
                onChange={setInput}
                rows={13}
                hasSpellCheck={false}
                width="100%"
                placeholder="https://github.com/owner/repository"
              />
              <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
                <Text type="supporting" color="secondary">
                  {checked ? `Checked ${timeAgo(checked.check.checkedAt, new Date(drawnAt))}` : 'Checked against OSV.dev, endoflife.date and npm'}
                </Text>
                <Button label={checked ? 'Check again' : 'Check my stack'} variant={checked ? 'secondary' : 'primary'} isLoading={action.isPending} onClick={runCheck} />
              </HStack>
            </VStack>
          </Card>
        </VStack>

        <VStack gap={0} style={{flex: '3 1 28rem', minWidth: 0}}>
          {checked ? <Result checked={checked} origin={origin} now={new Date(drawnAt)} /> : <NoResultYet />}
        </VStack>
      </HStack>
    </PublicFrame>
  );
}

function NoResultYet() {
  return (
    <Card padding={6}>
      <VStack gap={1}>
        <Text weight="semibold">Your result appears here</Text>
        <Text color="secondary">Known security advisories, packages past end of support and packages a major version behind, each with its source.</Text>
      </VStack>
    </Card>
  );
}

function Result({checked: {token, check}, origin, now}: {checked: CheckedStack; origin: string; now: Date}) {
  const rows = findingRows(check, now);
  const quiet = quietLine(check);
  const link = shareUrl(origin, token);
  const {copy} = useClipboard({announce: LINK_COPIED});
  const showToast = useToast();
  const copyLink = async () => {
    if (await copy(link)) {
      showToast({body: LINK_COPIED});
    }
  };
  return (
    <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
      <VStack gap={0}>
        <VStack gap={2} padding={6} style={{background: rows.length > 0 ? 'var(--color-error-muted)' : 'var(--color-background-muted)'}}>
          <Text type="supporting" color="secondary">
            {checkedLine(check)}
          </Text>
          <Heading level={2} style={{fontSize: 'var(--font-size-xl)'}}>
            <Text
              type="display-1"
              display="block"
              hasTabularNumbers
              style={{fontSize: 'calc(var(--text-display-1-size) * 1.5)', color: rows.length > 0 ? 'var(--color-text-error)' : 'var(--color-text-primary)'}}>
              {rows.length}
            </Text>{' '}
            {rows.length === 1 ? 'thing to fix' : 'things to fix'}
          </Heading>
          <Text color="secondary">{findingsSummary(check)}</Text>
        </VStack>
        {rows.length > 0 && (
          <List aria-label="Things to fix" hasDividers density="spacious">
            {rows.map((row) => (
              <ListItem
                key={row.key}
                align="start"
                label={
                  <VStack gap={1}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Badge label={row.badge} variant={row.variant} />
                      <Text weight="semibold">{row.title}</Text>
                    </HStack>
                    <Text color="secondary">{row.detail}</Text>
                    <Text type="supporting" color="secondary">
                      {row.place} ·{' '}
                      <Link href={row.sourceUrl} size="sm" isExternalLink>
                        {row.sourceName}
                      </Link>{' '}
                      · {row.checked}
                    </Text>
                  </VStack>
                }
              />
            ))}
          </List>
        )}
        {quiet && (
          <HStack paddingInline={5} paddingBlock={3}>
            <Text type="supporting" color="secondary">
              {quiet}
            </Text>
          </HStack>
        )}
        <Divider />
        <VStack gap={4} padding={5}>
          <VStack gap={1}>
            <Text weight="semibold">New advisories come out every week</Text>
            <Text color="secondary">We check this stack every day and email you when something needs you. Free for up to 10 applications.</Text>
          </VStack>
          <HStack gap={3} vAlign="end" wrap="wrap">
            <HStack style={{flex: '1 1 18rem', minWidth: 0}}>
              <TextInput label="Share this result" value={link} onChange={() => undefined} isReadOnly width="100%" />
            </HStack>
            <Button label="Copy link" variant="secondary" icon={<Icon icon={CopyIcon} />} onClick={() => void copyLink()} />
          </HStack>
          <HStack>
            <Button label="Keep watching this, free" variant="primary" size="lg" href={keepUrl(token)} />
          </HStack>
        </VStack>
      </VStack>
    </Card>
  );
}
