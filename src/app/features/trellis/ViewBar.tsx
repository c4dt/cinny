/*
Trellis: the bar above the message pane, with the Topics / Timeline switch.
SPDX-License-Identifier: AGPL-3.0-only
*/
import React, { ReactNode } from 'react';
import { Box, Chip, Text } from 'folds';
import { useTrellisPrefs } from './cinny';
import { TopicPrefs } from './prefs';
import * as css from './TopicStack.css';

type ViewBarProps = {
  /** Shown on the left, e.g. "120 messages in 14 topics". */
  summary?: ReactNode;
};

export function ViewBar({ summary }: ViewBarProps) {
  const [prefs, setPrefs] = useTrellisPrefs();
  const { view } = prefs.topics;
  const setView = (next: TopicPrefs['view']) =>
    setPrefs((p) => ({ ...p, topics: { ...p.topics, view: next } }));

  return (
    <Box className={css.ViewBar} shrink="No" alignItems="Center" gap="200">
      <Box grow="Yes" style={{ minWidth: 0 }}>
        <Text size="T200" priority="300" truncate>
          {summary}
        </Text>
      </Box>
      <Chip
        variant={view === 'stack' ? 'Primary' : 'SurfaceVariant'}
        radii="Pill"
        aria-pressed={view === 'stack'}
        onClick={() => setView('stack')}
      >
        <Text size="T200">Topics</Text>
      </Chip>
      <Chip
        variant={view === 'time' ? 'Primary' : 'SurfaceVariant'}
        radii="Pill"
        aria-pressed={view === 'time'}
        onClick={() => setView('time')}
      >
        <Text size="T200">Timeline</Text>
      </Chip>
    </Box>
  );
}
