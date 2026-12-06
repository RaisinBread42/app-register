'use client';

import Link from 'next/link';
import {Theme} from '@astryxdesign/core/theme';
import {LinkProvider} from '@astryxdesign/core/Link';
import {themes, defaultThemeSlug} from '@/astryx-themes';

export function Providers({children}: {children: React.ReactNode}) {
  return (
    // [115] No mode: the theme follows the reader's system light or dark setting (prefers-color-scheme); no toggle.
    <Theme theme={themes[defaultThemeSlug]}>
      <LinkProvider component={Link}>{children}</LinkProvider>
    </Theme>
  );
}
