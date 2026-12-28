/*
Trellis: the adapter to Cinny's room list, routing and account data.
SPDX-License-Identifier: AGPL-3.0-only

With cinny.ts and cinnyMessages.tsx, one of the three Trellis files that import from Cinny.
*/
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, Route, useMatch, useNavigate, useParams } from 'react-router-dom';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { Box, Icon, IconButton, Icons, Scroll, Text } from 'folds';
import { putAccountData } from 'neurone/lib/api/matrix/client/v3/user';
import { AccountDataEvent } from 'neurone/lib/api/types';
import { useClient } from '../../hooks/useClient';
import { useObservableValue } from '../../hooks/useObservableValue';
import { useAccountData } from '../../hooks/storage/useAccountData';
import { useGetRoomName } from '../../hooks/storage/useGetRoomName';
import { useRoomHeroes } from '../../hooks/storage/useRoomHeros';
import { useSelectedRoom } from '../../hooks/router/useSelectedRoom';
import { useSearchParamsViaServers } from '../../hooks/router/useSearchParamsViaServers';
import { IsDirectRoomProvider, RoomProvider } from '../../hooks/useRoom';
import { allRoomsAtom } from '../../state/room-list/roomList';
import { useOrphanSpaces } from '../../state/hooks/roomList';
import { roomToParentsAtom } from '../../state/room/roomToParents';
import {
  InCinnySpacesContent,
  makeCinnySpacesContent,
  parseSidebar,
} from '../../hooks/useSidebarItems';
import { AccountDataType } from '../../../types/matrix/accountData';
import { mDirectAtom } from '../../state/mDirectList';
import { roomToNotificationsAtom } from '../../state/room/roomToNotifications';
import { unreadRoomsAtom } from '../../state/room/roomToUnread';
import { getRoomTotalNotifications } from '../../state/hooks/roomNotifications';
import { JoinBeforeNavigate } from '../join-before-navigate';
import { Room } from '../room';
import {
  Page,
  PageContent,
  PageHeader,
  PageNav,
  PageNavContent,
  PageNavHeader,
  PageRoot,
} from '../../components/page';
import { SequenceCard } from '../../components/sequence-card';
import { SettingTile } from '../../components/setting-tile';
import { SequenceCardStyle } from '../settings/styles.css';
import { SidebarAvatar, SidebarItem, SidebarItemTooltip } from '../../components/sidebar';
import { MobileFriendlyPageNav } from '../../pages/MobileFriendly';
import { WelcomePage } from '../../pages/client/WelcomePage';
import { getTrellisRoomPath, TRELLIS_PATH, TRELLIS_ROOM_SEGMENT } from './paths';
import {
  loadPrefs,
  PREFS_ACCOUNT_DATA_TYPE,
  remotePrefsAtomFor,
  setPrefsPusher,
  TrellisPrefs,
} from './prefs';
import type { OverviewRoom } from './sidebarModel';
import { BarItem, flattenSidebar, moveInSidebar } from './links';
import {
  BUDGET_ROWS,
  BudgetPreview,
  BudgetResetButton,
  BudgetSlider,
  useBudget,
} from './BudgetSettings';

/* ---------- rooms ---------- */

/** Every joined room and space, in the shape the sidebar model needs. */
export function useOverviewRooms(): Map<string, OverviewRoom> {
  const ct = useClient();
  const allRooms = useAtomValue(allRoomsAtom);
  const mDirects = useAtomValue(mDirectAtom);
  const notifications = useAtomValue(roomToNotificationsAtom);
  const unreadRooms = useAtomValue(unreadRoomsAtom);
  const spaceRooms = useObservableValue(ct.spaceRooms);
  const childEvents = useObservableValue(ct.roomToChildEvents);
  const latestEvents = useObservableValue(ct.roomToLatestEvent);
  const getRoomName = useGetRoomName(useRoomHeroes());

  return useMemo(() => {
    const rooms = new Map<string, OverviewRoom>();
    allRooms.forEach((id) => {
      const space = spaceRooms.has(id);
      const total = getRoomTotalNotifications(notifications.get(id));
      rooms.set(id, {
        id,
        name: getRoomName(id) || 'Unnamed room',
        space,
        /* a child with an empty `via` has been removed from the space */
        children: space
          ? (childEvents.get(id) || [])
              .filter((e) => Array.isArray(e.content.via) && e.content.via.length > 0)
              .map((e) => e.state_key)
          : [],
        dm: mDirects.has(id),
        ts: latestEvents.get(id)?.origin_server_ts ?? 0,
        unread: total.count,
        highlight: total.highlight ? 1 : 0,
        dot: total.count === 0 && unreadRooms.has(id),
      });
    });
    return rooms;
  }, [
    allRooms,
    mDirects,
    notifications,
    unreadRooms,
    spaceRooms,
    childEvents,
    latestEvents,
    getRoomName,
  ]);
}

/* ---------- routing ---------- */

/** Id of the room open in the pane, if any. */
export const useSelectedRoomId = (): string | undefined => useSelectedRoom();

/** Opens a room next to the Trellis overview. */
export function useOpenRoom(): (roomId: string) => void {
  const ct = useClient();
  const navigate = useNavigate();
  return useCallback(
    (roomId: string) => navigate(getTrellisRoomPath(ct.roomToAlias.read.get(roomId) ?? roomId)),
    [ct, navigate]
  );
}

/* Like Cinny's Home/Direct/Space room providers, but for any joined room: the overview
   shows a room wherever the user filed it, not only under its own space. */
function TrellisRoomProvider({ children }: { children: ReactNode }) {
  const mDirects = useAtomValue(mDirectAtom);
  const allRooms = useAtomValue(allRoomsAtom);
  const { roomIdOrAlias, eventId } = useParams();
  const viaServers = useSearchParamsViaServers();
  const roomId = useSelectedRoom();

  if (!roomId || !allRooms.includes(roomId)) {
    return (
      <JoinBeforeNavigate
        roomIdOrAlias={roomIdOrAlias ?? ''}
        eventId={eventId}
        viaServers={viaServers}
      />
    );
  }
  return (
    <RoomProvider key={roomId} value={roomId}>
      <IsDirectRoomProvider value={mDirects.has(roomId)}>{children}</IsDirectRoomProvider>
    </RoomProvider>
  );
}

/**
 * The /trellis/ routes, for Cinny's Router.tsx: the overview as the navigation column and
 * the open room beside it.
 *
 * @param overview the overview sidebar element.
 * @param mobile as in Router.tsx: on a phone there is no welcome page beside the list.
 */
export function trellisRoute(overview: ReactNode, mobile: boolean) {
  return (
    <Route
      path={TRELLIS_PATH}
      element={
        <PageRoot
          nav={<MobileFriendlyPageNav path={TRELLIS_PATH}>{overview}</MobileFriendlyPageNav>}
        >
          <Outlet />
        </PageRoot>
      }
    >
      {mobile ? null : <Route index element={<WelcomePage />} />}
      <Route
        path={TRELLIS_ROOM_SEGMENT}
        element={
          <TrellisRoomProvider>
            <Room />
          </TrellisRoomProvider>
        }
      />
    </Route>
  );
}

/* ---------- the space icon bar ---------- */

export type SidebarOrder = {
  /** The icons of Cinny's icon bar: space ids and folders, in order. */
  items: BarItem[];
  /** Moves the icon holding the space (or its folder) and saves the bar's new order. */
  move: (spaceId: string, to: 'top' | number) => void;
};

/** The order of Cinny's space icon bar (account data `in.cinny.spaces`), as SpaceTabs reads
    and writes it. */
export function useSidebarOrder(): SidebarOrder {
  const ct = useClient();
  const roomToParents = useAtomValue(roomToParentsAtom);
  const orphanSpaces = useOrphanSpaces(ct, allRoomsAtom, roomToParents);
  const { value: event } = useAccountData<AccountDataEvent<InCinnySpacesContent>>(
    AccountDataType.CinnySpaces
  );
  const parsed = useMemo(
    () => parseSidebar(ct, orphanSpaces, event?.content),
    [ct, orphanSpaces, event]
  );
  /* shown until the account data comes back from the server */
  const [echo, setEcho] = useState<BarItem[]>();
  useEffect(() => setEcho(undefined), [parsed]);
  const items = echo ?? parsed;

  const move = useCallback(
    (spaceId: string, to: 'top' | number) => {
      const next = moveInSidebar(items, spaceId, to);
      setEcho(next);
      ct.requestAuthJSON(
        putAccountData({
          pathParams: { userId: ct.session.userId, type: AccountDataType.CinnySpaces },
          body: makeCinnySpacesContent(next, event),
        })
      ).catch(() => setEcho(undefined));
    },
    [ct, items, event]
  );

  return { items, move };
}

/* ---------- clicks on the space icons ---------- */

/* the space whose icon was clicked, until the overview has shown it */
const spaceFocusAtom = atom<string | undefined>(undefined);

/** The space the overview is asked to show (its icon was clicked), and how to say "done". */
export function useSpaceFocus(): [string | undefined, () => void] {
  const [spaceId, setSpaceId] = useAtom(spaceFocusAtom);
  const done = useCallback(() => setSpaceId(undefined), [setSpaceId]);
  return [spaceId, done];
}

/**
 * The first click on a space's icon in Cinny's icon bar goes to the overview (which then
 * shows that space and opens its first unread room); only the next click on the same icon
 * reaches the icon's own handler and opens Cinny's view of that space. After that, or after
 * a click anywhere else, the count starts afresh.
 *
 * The click is caught on the document before React sees it. A space's icon is
 * `[data-id="<space id>"]` (Cinny's SpaceTabs, as for the lines in SpaceLinks.tsx).
 */
function useSpaceIconClicks() {
  const navigate = useNavigate();
  const onTrellis = !!useMatch({ path: TRELLIS_PATH, caseSensitive: true, end: false });
  const { items } = useSidebarOrder();
  const setFocus = useSetAtom(spaceFocusAtom);
  const lastClicked = useRef<string>();

  useEffect(() => {
    const spaces = new Set(flattenSidebar(items));
    const onClick = (evt: MouseEvent) => {
      const icon = evt.target instanceof Element ? evt.target.closest('[data-id]') : null;
      const spaceId = icon?.getAttribute('data-id');
      if (!spaceId || !spaces.has(spaceId)) {
        lastClicked.current = undefined;
        return;
      }
      if (lastClicked.current === spaceId) {
        /* the second click is Cinny's; a third one comes back to the overview */
        lastClicked.current = undefined;
        return;
      }
      lastClicked.current = spaceId;
      evt.preventDefault();
      evt.stopPropagation();
      setFocus(spaceId);
      if (!onTrellis) navigate(TRELLIS_PATH);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [items, onTrellis, navigate, setFocus]);
}

/** The entry in Cinny's icon sidebar that opens the overview. */
export function TrellisTab() {
  useSpaceIconClicks();
  const navigate = useNavigate();
  const selected = !!useMatch({ path: TRELLIS_PATH, caseSensitive: true, end: false });

  return (
    <SidebarItem active={selected}>
      <SidebarItemTooltip tooltip="Overview">
        {(triggerRef) => (
          <SidebarAvatar
            as="button"
            ref={triggerRef}
            outlined
            onClick={() => navigate(TRELLIS_PATH)}
          >
            <Icon src={Icons.Category} filled={selected} />
          </SidebarAvatar>
        )}
      </SidebarItemTooltip>
    </SidebarItem>
  );
}

/* ---------- layout ---------- */

type OverviewShellProps = {
  header: ReactNode;
  children: ReactNode;
};

/** Cinny's navigation column: a header and a scrolling list. */
export function OverviewShell({ header, children }: OverviewShellProps) {
  return (
    <PageNav>
      <PageNavHeader>{header}</PageNavHeader>
      <PageNavContent>{children}</PageNavContent>
    </PageNav>
  );
}

/* ---------- prefs in account data ---------- */

const PUSH_DELAY = 1500;
/* per user: what the account holds as far as we know, and whether a push is on its way */
const syncState = new Map<string, { known?: string; pending: boolean; timer?: number }>();

/**
 * Keeps the prefs in step with the account data type `app.matrix-overview.prefs`: what the
 * account holds wins when it changes, and changes made here are written back after 1.5 s.
 * May be mounted more than once.
 */
export function usePrefsSync() {
  const ct = useClient();
  const { userId } = ct.session;
  const applyRemote = useSetAtom(remotePrefsAtomFor(userId));
  const remote = useAccountData(PREFS_ACCOUNT_DATA_TYPE).value?.content;

  useEffect(() => {
    let state = syncState.get(userId);
    if (!state) {
      state = { pending: false };
      syncState.set(userId, state);
    }
    const sync = state;

    setPrefsPusher(userId, (prefs: TrellisPrefs) => {
      sync.pending = true;
      window.clearTimeout(sync.timer);
      sync.timer = window.setTimeout(() => {
        sync.known = JSON.stringify(prefs);
        ct.requestAuthJSON(
          putAccountData({
            pathParams: { userId, type: PREFS_ACCOUNT_DATA_TYPE },
            body: prefs,
          })
        )
          .catch(() => undefined)
          .finally(() => {
            sync.pending = false;
          });
      }, PUSH_DELAY);
    });
    /* not removed on unmount: another mounted copy of this hook may rely on it */
  }, [ct, userId]);

  useEffect(() => {
    const sync = syncState.get(userId);
    if (!remote || !sync || sync.pending) return;
    const json = JSON.stringify(remote);
    if (json === sync.known) return;
    sync.known = json;
    applyRemote(loadPrefs(remote));
  }, [remote, userId, applyRemote]);
}

/* ---------- settings ---------- */

type TrellisSettingsPageProps = {
  requestClose: () => void;
};

/** Settings → Trellis: the room budget of the overview, laid out like Cinny's settings pages. */
export function TrellisSettingsPage({ requestClose }: TrellisSettingsPageProps) {
  usePrefsSync();
  const [budget, setBudget, resetBudget] = useBudget();

  return (
    <Page>
      <PageHeader outlined={false}>
        <Box grow="Yes" gap="200">
          <Box grow="Yes" alignItems="Center" gap="200">
            <Text size="H3" truncate>
              Trellis
            </Text>
          </Box>
          <Box shrink="No">
            <IconButton onClick={requestClose} variant="Surface">
              <Icon src={Icons.Cross} />
            </IconButton>
          </Box>
        </Box>
      </PageHeader>
      <Box grow="Yes">
        <Scroll hideTrack visibility="Hover">
          <PageContent>
            <Box direction="Column" gap="100">
              <Text size="L400">Visible rooms</Text>
              {BUDGET_ROWS.map((row) => (
                <SequenceCard
                  key={row.key}
                  className={SequenceCardStyle}
                  variant="SurfaceVariant"
                  direction="Column"
                >
                  <SettingTile
                    title={row.title}
                    description={row.description}
                    after={
                      <BudgetSlider
                        budgetKey={row.key}
                        value={budget[row.key]}
                        unit={row.unit}
                        label={row.title}
                        onChange={setBudget}
                      />
                    }
                  />
                </SequenceCard>
              ))}
              <SequenceCard
                className={SequenceCardStyle}
                variant="SurfaceVariant"
                direction="Column"
              >
                <SettingTile
                  description={<BudgetPreview budget={budget} />}
                  after={<BudgetResetButton onReset={resetBudget} />}
                />
              </SequenceCard>
            </Box>
          </PageContent>
        </Scroll>
      </Box>
    </Page>
  );
}
