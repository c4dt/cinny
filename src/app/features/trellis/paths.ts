/*
Trellis: its routes.
SPDX-License-Identifier: AGPL-3.0-only

Kept here, and not in Cinny's src/app/pages/paths.ts, so that file stays as upstream has it.
*/
import { generatePath } from 'react-router-dom';

export const TRELLIS_PATH = '/trellis/';
/* same room segment as Cinny's _ROOM_PATH, so Cinny's useSelectedRoom() works */
export const TRELLIS_ROOM_SEGMENT = ':roomIdOrAlias/:eventId?/';
export const TRELLIS_ROOM_PATH = `${TRELLIS_PATH}${TRELLIS_ROOM_SEGMENT}`;

export const getTrellisRoomPath = (roomIdOrAlias: string, eventId?: string): string =>
  generatePath(TRELLIS_ROOM_PATH, {
    roomIdOrAlias: encodeURIComponent(roomIdOrAlias),
    eventId: eventId ? encodeURIComponent(eventId) : null,
  });

/** Where the app lands after sign-in or picking an account. */
export const getTrellisPath = (): string => TRELLIS_PATH;
