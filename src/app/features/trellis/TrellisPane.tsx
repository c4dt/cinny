/*
Trellis: the message pane of a room.
SPDX-License-Identifier: AGPL-3.0-only

Takes the place of the box around Cinny's <RoomTimeline> in RoomView. Shows the topic stack,
or, when the user switched to "Timeline", Cinny's timeline (passed in as children).
*/
import React, { ReactNode } from 'react';
import { Box } from 'folds';
import { TrellisTimeline, useRoomId, useTrellisPrefs } from './cinny';
import { TrellisEditor } from './cinnyMessages';
import { TopicStack } from './TopicStack';
import { ViewBar } from './ViewBar';

type TrellisPaneProps = {
  timeline?: TrellisTimeline;
  editor: TrellisEditor;
  /** Cinny's timeline. */
  children: ReactNode;
};

export function TrellisPane({ timeline, editor, children }: TrellisPaneProps) {
  const [prefs] = useTrellisPrefs();
  const roomId = useRoomId();
  const stack = !!timeline && prefs.topics.view === 'stack';

  return (
    <Box grow="Yes" direction="Column">
      {stack ? (
        <TopicStack key={roomId} timeline={timeline} editor={editor} />
      ) : (
        <>
          <ViewBar />
          {children}
        </>
      )}
    </Box>
  );
}
