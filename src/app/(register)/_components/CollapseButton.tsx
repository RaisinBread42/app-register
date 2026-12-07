'use client';

import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';

/**
 * [144][160] The chevron in a collapsible section's header ("Open notices", "Score history"): down while collapsed,
 * turned up while open, its label and tooltip naming the section.
 */
export function CollapseButton({section, isCollapsed, controls, onToggle}: {section: string; isCollapsed: boolean; controls: string; onToggle: () => void}) {
  const label = `${isCollapsed ? 'Expand' : 'Collapse'} ${section}`;
  return (
    <Button
      label={label}
      tooltip={label}
      variant="ghost"
      size="sm"
      isIconOnly
      icon={<Icon icon="chevronDown" style={isCollapsed ? undefined : {transform: 'rotate(180deg)'}} />}
      aria-expanded={!isCollapsed}
      aria-controls={controls}
      onClick={onToggle}
    />
  );
}
