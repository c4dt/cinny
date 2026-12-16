/*
Trellis: the adapter to Cinny's room list, routing and account data.
SPDX-License-Identifier: AGPL-3.0-only

With cinny.ts and cinnyMessages.tsx, one of the three Trellis files that import from Cinny.
*/
import React, {
  ComponentType,
  Fragment,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Outlet, Route, useMatch, useNavigate, useParams } from 'react-router-dom';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  Avatar,
  Box,
  Chip,
  Icon,
  IconButton,
  Icons,
  Scroll,
  Text,
  color,
  config,
  toRem,
} from 'folds';
import { putAccountData } from 'neurone/lib/api/matrix/client/v3/user';
import { AccountDataEvent } from 'neurone/lib/api/types';
import { useClient } from '../../hooks/useClient';
import { useObservableValue } from '../../hooks/useObservableValue';
import { useAccountData } from '../../hooks/storage/useAccountData';
import { useGetRoomName } from '../../hooks/storage/useGetRoomName';
import { useRoomHeroes } from '../../hooks/storage/useRoomHeros';
import { useSelectedRoom } from '../../hooks/router/useSelectedRoom';
import { useSelectedSpace } from '../../hooks/router/useSelectedSpace';
import { useGetRoomAvatar } from '../../hooks/storage/useGetRoomAvatar';
import { useMediaAuthentication } from '../../hooks/useMediaAuthentication';
import { mxcToHttp } from '../../../client/mxcToHttp';
import { nameInitials } from '../../utils/common';
import { RoomAvatar } from '../../components/room-avatar';
import { UnreadBadge, UnreadBadgeCenter } from '../../components/unread-badge';
import {
  NavCategory,
  NavCategoryHeader,
  NavItem,
  NavItemContent,
  NavLink,
} from '../../components/nav';
import { RoomNavCategoryButton } from '../room-nav';
import { RoomItemCard } from '../lobby/RoomItem';
import { useRoomsUnread } from '../../state/hooks/unread';
import { useSearchParamsViaServers } from '../../hooks/router/useSearchParamsViaServers';
import { IsDirectRoomProvider, RoomProvider } from '../../hooks/useRoom';
import { allRoomsAtom } from '../../state/room-list/roomList';
import {
  useOrphanSpaces,
  useRecursiveChildScopeFactory,
  useSpaceChildren,
} from '../../state/hooks/roomList';
import { roomToParentsAtom } from '../../state/room/roomToParents';
import { getAllParents } from '../../utils/room';
import {
  InCinnySpacesContent,
  makeCinnySpacesContent,
  parseSidebar,
} from '../../hooks/useSidebarItems';
import { AccountDataType } from '../../../types/matrix/accountData';
import { mDirectAtom } from '../../state/mDirectList';
import { RoomToNotifications, roomToNotificationsAtom } from '../../state/room/roomToNotifications';
import { unreadRoomsAtom } from '../../state/room/roomToUnread';
import {
  getRoomTotalNotifications,
  TotalNotifications,
  useRoomsNotifications,
  useRoomsTotalNotifications,
} from '../../state/hooks/roomNotifications';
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
import {
  SidebarAvatar,
  SidebarItem,
  SidebarItemBadge,
  SidebarItemTooltip,
} from '../../components/sidebar';
import { MobileFriendlyPageNav } from '../../pages/MobileFriendly';
import { WelcomePage } from '../../pages/client/WelcomePage';
import { getSpaceLobbyPath } from '../../pages/pathUtils';
import { getTrellisRoomPath, TRELLIS_PATH, TRELLIS_ROOM_SEGMENT } from './paths';
import {
  loadPrefs,
  PREFS_ACCOUNT_DATA_TYPE,
  prefsAtomFor,
  remotePrefsAtomFor,
  setPrefsPusher,
  TrellisPrefs,
} from './prefs';
import { filedRooms, OverviewRoom } from './sidebarModel';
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

/** Opens Cinny's own view of a space or sub-space (its lobby and room list). */
export function useOpenSpace(): (spaceId: string) => void {
  const ct = useClient();
  const navigate = useNavigate();
  return useCallback(
    (spaceId: string) => navigate(getSpaceLobbyPath(ct.roomToAlias.read.get(spaceId) ?? spaceId)),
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
/* the spaces whose sub-spaces are shown as icons below them in the icon bar: the top-level
   space that was clicked last, and the sub-spaces clicked below it */
const unfoldedSpacesAtom = atom<string[]>([]);

/** The space the overview is asked to show (its icon was clicked), and how to say "done". */
export function useSpaceFocus(): [string | undefined, () => void] {
  const [spaceId, setSpaceId] = useAtom(spaceFocusAtom);
  const done = useCallback(() => setSpaceId(undefined), [setSpaceId]);
  return [spaceId, done];
}

/**
 * The first click on a space's icon in Cinny's icon bar goes to the overview (which then
 * shows that space and opens its first unread room) and unfolds the space's sub-spaces as
 * icons below it; only the next click on the same icon reaches the icon's own handler and
 * opens Cinny's view of that space alone. After that, or after a click anywhere else, the
 * count starts afresh. Sub-space icons work the same way.
 *
 * The click is caught on the document before React sees it. A space's icon is
 * `[data-id="<space id>"]` (Cinny's SpaceTabs, as for the lines in SpaceLinks.tsx), a
 * sub-space's is `[data-sub-space="<id>"]` with the spaces above it in `data-sub-path`.
 */
function useSpaceIconClicks() {
  const navigate = useNavigate();
  const onTrellis = !!useMatch({ path: TRELLIS_PATH, caseSensitive: true, end: false });
  const { items } = useSidebarOrder();
  const setFocus = useSetAtom(spaceFocusAtom);
  const setUnfolded = useSetAtom(unfoldedSpacesAtom);
  const lastClicked = useRef<string>();

  useEffect(() => {
    const spaces = new Set(flattenSidebar(items));
    const onClick = (evt: MouseEvent) => {
      const icon =
        evt.target instanceof Element ? evt.target.closest('[data-id],[data-sub-space]') : null;
      const subId = icon?.getAttribute('data-sub-space');
      const spaceId = subId ?? icon?.getAttribute('data-id');
      if (!spaceId || !(subId || spaces.has(spaceId))) {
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
      const above = subId ? (icon?.getAttribute('data-sub-path') ?? '').split(' ') : [];
      setUnfolded([...above.filter(Boolean), spaceId]);
      if (!onTrellis) navigate(TRELLIS_PATH);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [items, onTrellis, navigate, setFocus, setUnfolded]);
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

/* ---------- sub-spaces: icons in the bar, and Cinny's space view as a file browser ---------- */

/** The joined sub-spaces of a space, ordered as in the overview (prefs.order, then name). */
function useSubSpaces(spaceId: string): string[] {
  const ct = useClient();
  const allRooms = useAtomValue(allRoomsAtom);
  const spaceRooms = useObservableValue(ct.spaceRooms);
  const childEvents = useObservableValue(ct.roomToChildEvents);
  const getRoomName = useGetRoomName(useRoomHeroes());
  const { order } = useAtomValue(prefsAtomFor(ct.session.userId));

  return useMemo(() => {
    const ids = (childEvents.get(spaceId) || [])
      .filter((e) => Array.isArray(e.content.via) && e.content.via.length > 0)
      .map((e) => e.state_key)
      .filter((id) => id !== spaceId && spaceRooms.has(id) && allRooms.includes(id));
    const index = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? 1e6 : i;
    };
    const name = (id: string) => getRoomName(id) || 'Unnamed room';
    return [...new Set(ids)].sort((a, b) => index(a) - index(b) || name(a).localeCompare(name(b)));
  }, [spaceId, childEvents, spaceRooms, allRooms, order, getRoomName]);
}

/**
 * For the unread badge of a space icon (Cinny's SpaceTabs.tsx, around its `useSpaceChildren`
 * or `useSpacesChildren`): the space's rooms plus the rooms and DMs the user filed under it
 * or one of its sub-spaces with "Show in spaces". Cinny only knows the space's own children,
 * so a filed DM was missing from the badge.
 *
 * @param spaces the space, or the spaces of a closed folder.
 * @param childRooms the rooms Cinny found below them.
 */
export function useTrellisSpaceRooms(spaces: string | string[], childRooms: string[]): string[] {
  const ct = useClient();
  const { extra } = useAtomValue(prefsAtomFor(ct.session.userId));
  const allRooms = useAtomValue(allRoomsAtom);
  const roomToParents = useAtomValue(roomToParentsAtom);
  const spaceRooms = useObservableValue(ct.spaceRooms);

  return useMemo(() => {
    const tops = typeof spaces === 'string' ? [spaces] : spaces;
    const joinedSpace = (id: string) => spaceRooms.has(id) && allRooms.includes(id);
    const inside = (id: string) => {
      if (!joinedSpace(id)) return false;
      if (tops.includes(id)) return true;
      const parents = getAllParents(roomToParents, id);
      return tops.some((top) => parents.has(top));
    };
    const filed = filedRooms(extra, inside).filter(
      (id) => allRooms.includes(id) && !spaceRooms.has(id) && !childRooms.includes(id)
    );
    return filed.length ? [...childRooms, ...filed] : childRooms;
  }, [spaces, childRooms, extra, allRooms, roomToParents, spaceRooms]);
}

/**
 * For the same badge, around Cinny's `useRoomsTotalNotifications`: a DM with notifications
 * marks the badge like a mention does (owner's request, 16 Dec 2026).
 */
export function useTrellisSpaceTotal(
  total: TotalNotifications,
  roomsNotifications: RoomToNotifications
): TotalNotifications {
  const mDirects = useAtomValue(mDirectAtom);
  return useMemo(() => {
    if (total.highlight) return total;
    const dm = [...roomsNotifications].some(
      ([id, n]) => mDirects.has(id) && getRoomTotalNotifications(n).count > 0
    );
    return dm ? { ...total, highlight: true } : total;
  }, [total, roomsNotifications, mDirects]);
}

/** Unread state of all rooms below a space, as Cinny's SpaceTab counts it. */
function useSpaceUnread(spaceId: string) {
  const ct = useClient();
  const roomToParents = useAtomValue(roomToParentsAtom);
  const childRooms = useTrellisSpaceRooms(
    spaceId,
    useSpaceChildren(allRoomsAtom, spaceId, useRecursiveChildScopeFactory(ct, roomToParents))
  );
  const roomsNotifications = useRoomsNotifications(childRooms, roomToNotificationsAtom);
  const notifications = useTrellisSpaceTotal(
    useRoomsTotalNotifications(roomsNotifications),
    roomsNotifications
  );
  const unreadRooms = useRoomsUnread(childRooms, unreadRoomsAtom);
  return {
    count: notifications.count,
    highlight: notifications.highlight,
    any: notifications.count > 0 || unreadRooms.size > 0,
  };
}

type SubSpacePath = {
  /** The spaces from the top-level one in the bar down to the one whose sub-spaces these are. */
  path: string[];
};

/* One sub-space in the icon bar: like Cinny's SpaceTab inside a folder, without drag and menu.
   Its click handler is only reached by the second click (see useSpaceIconClicks). */
function SubSpaceTab({ spaceId, path }: SubSpacePath & { spaceId: string }) {
  const ct = useClient();
  const useAuthentication = useMediaAuthentication();
  const openSpace = useOpenSpace();
  const selected = useSelectedSpace() === spaceId;
  const heroes = useRoomHeroes();
  const name = useGetRoomName(heroes)(spaceId) ?? spaceId;
  const avatarMxc = useGetRoomAvatar(heroes)(spaceId);
  const avatarUrl =
    avatarMxc &&
    mxcToHttp(ct.session.baseUrl, avatarMxc, useAuthentication).thumbnail({
      height: 96,
      width: 96,
    });
  const unread = useSpaceUnread(spaceId);

  return (
    <SidebarItem active={selected}>
      <SidebarItemTooltip tooltip={name}>
        {(triggerRef) => (
          <SidebarAvatar
            as="button"
            ref={triggerRef}
            size="300"
            data-sub-space={spaceId}
            data-sub-path={path.join(' ')}
            onClick={() => openSpace(spaceId)}
          >
            <RoomAvatar
              roomId={spaceId}
              src={avatarUrl}
              alt={name}
              renderFallback={() => <Text size="H6">{nameInitials(name, 2)}</Text>}
            />
          </SidebarAvatar>
        )}
      </SidebarItemTooltip>
      {unread.any && (
        <SidebarItemBadge hasCount={unread.count > 0}>
          <UnreadBadge highlight={unread.highlight} count={unread.count} />
        </SidebarItemBadge>
      )}
    </SidebarItem>
  );
}

/* The sub-space icons below a space's icon, once that space was clicked; below each of
   them its own sub-spaces, once it was clicked. */
function SubSpaceTabs({ path }: SubSpacePath) {
  const spaceId = path[path.length - 1];
  const unfolded = useAtomValue(unfoldedSpacesAtom);
  const subs = useSubSpaces(spaceId);
  if (!unfolded.includes(spaceId)) return null;
  return (
    <>
      {subs
        /* spaces that contain each other */
        .filter((id) => !path.includes(id))
        .map((id) => (
          <Fragment key={id}>
            <SubSpaceTab spaceId={id} path={path} />
            <SubSpaceTabs path={[...path, id]} />
          </Fragment>
        ))}
    </>
  );
}

/**
 * For Cinny's SpaceTabs.tsx, in place of its `<SpaceTab>`: the same tab (`tab={SpaceTab}`,
 * all other props passed on), followed by the icons of the space's sub-spaces while they
 * are unfolded, with a rectangle around them all (`[data-space-box]`, in the space's color
 * on the overview: boxCss() in links.ts).
 */
export function TrellisSpaceTab<P extends { spaceId: string }>({
  tab: Tab,
  ...rest
}: P & { tab: ComponentType<P> }) {
  const props = rest as unknown as P;
  const { spaceId } = props;
  const unfolded = useAtomValue(unfoldedSpacesAtom);
  const subs = useSubSpaces(spaceId);
  /* a rectangle around the space and its unfolded sub-spaces. The <div> is always there
     (without a box of its own while folded), so the tab is not mounted anew on unfolding. */
  const boxed = unfolded.includes(spaceId) && subs.length > 0;
  return (
    <div
      data-space-box={boxed ? spaceId : undefined}
      style={
        boxed
          ? {
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: config.space.S300,
              /* as the ring around a single icon (ringCss): a gap of 2px, then 3px of
                 color, so the rectangle is as wide as a ringed icon */
              padding: toRem(2),
              border: `${toRem(3)} solid ${color.Background.ContainerLine}`,
              borderRadius: `calc(${config.radii.R400} + ${toRem(5)})`,
            }
          : { display: 'contents' }
      }
    >
      {/* eslint-disable-next-line react/jsx-props-no-spreading */}
      <Tab {...props} />
      <SubSpaceTabs path={[spaceId]} />
    </div>
  );
}

/**
 * For Cinny's Space.tsx: of the space's hierarchy (one entry per space and sub-space with
 * joined rooms) only the space's own entry, so its room list shows its own rooms and leaves
 * those of the sub-spaces to TrellisSpaceNav.
 */
export function useTrellisOwnRooms<T extends { spaceItem: { roomId: string } }>(
  spaceId: string,
  hierarchy: T[]
): T[] {
  return useMemo(
    () => hierarchy.filter((entry) => entry.spaceItem.roomId === spaceId),
    [spaceId, hierarchy]
  );
}

/**
 * For Cinny's Lobby.tsx: of the lobby's sections (one per space and sub-space) only the
 * space's own ("Rooms"), so the joined sub-spaces are listed by TrellisLobbySpaces without
 * their rooms. A direct sub-space the user has not joined keeps its section: that is where
 * it can be joined.
 */
export function useTrellisLobbySections<T extends { space: { roomId: string; parentId?: string } }>(
  spaceId: string,
  hierarchy: T[]
): T[] {
  const allRooms = useAtomValue(allRoomsAtom);
  return useMemo(
    () =>
      hierarchy.filter(
        ({ space }) =>
          space.roomId === spaceId ||
          (space.parentId === spaceId && !allRooms.includes(space.roomId))
      ),
    [spaceId, hierarchy, allRooms]
  );
}

/** The spaces above a sub-space, top-most first. Of several parents, the one the user came
    through (unfolded in the icon bar) is taken, else the first by name. */
function useParentSpaces(spaceId: string): string[] {
  const ct = useClient();
  const roomToParents = useAtomValue(roomToParentsAtom);
  const allRooms = useAtomValue(allRoomsAtom);
  const spaceRooms = useObservableValue(ct.spaceRooms);
  const unfolded = useAtomValue(unfoldedSpacesAtom);
  const getRoomName = useGetRoomName(useRoomHeroes());

  return useMemo(() => {
    const chain: string[] = [];
    const seen = new Set([spaceId]);
    const name = (id: string) => getRoomName(id) || '';
    const rank = (id: string) => (unfolded.includes(id) ? 0 : 1);
    for (let current = spaceId; ; ) {
      const [parent] = [...(roomToParents.get(current) ?? [])]
        .filter((id) => !seen.has(id) && spaceRooms.has(id) && allRooms.includes(id))
        .sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b)));
      if (!parent) break;
      chain.unshift(parent);
      seen.add(parent);
      current = parent;
    }
    return chain;
  }, [spaceId, roomToParents, allRooms, spaceRooms, unfolded, getRoomName]);
}

type SpaceNavRowProps = {
  spaceId: string;
  kind: 'parent' | 'sub';
};

/* One space in the room list of Cinny's view of a space, like a room there: avatar, name,
   unread count. A click opens that space. */
function SpaceNavRow({ spaceId, kind }: SpaceNavRowProps) {
  const ct = useClient();
  const useAuthentication = useMediaAuthentication();
  const roomToAlias = useObservableValue(ct.roomToAlias);
  const heroes = useRoomHeroes();
  const name = useGetRoomName(heroes)(spaceId) ?? 'Unknown';
  const avatarMxc = useGetRoomAvatar(heroes)(spaceId);
  const avatarUrl =
    avatarMxc &&
    mxcToHttp(ct.session.baseUrl, avatarMxc, useAuthentication).thumbnail({
      height: 96,
      width: 96,
    });
  const unread = useSpaceUnread(spaceId);

  return (
    <NavItem
      variant="Background"
      radii="400"
      highlight={unread.any}
      data-space-row={spaceId}
      data-kind={kind}
    >
      <NavLink to={getSpaceLobbyPath(roomToAlias.get(spaceId) ?? spaceId)}>
        <NavItemContent>
          <Box as="span" grow="Yes" alignItems="Center" gap="200">
            <Avatar size="200" radii="400">
              <RoomAvatar
                roomId={spaceId}
                src={avatarUrl}
                alt={name}
                renderFallback={() => <Icon src={Icons.Space} size="100" />}
              />
            </Avatar>
            <Box as="span" grow="Yes">
              <Text as="span" size="Inherit" truncate>
                {name}
              </Text>
            </Box>
            {unread.any && (
              <UnreadBadgeCenter>
                <UnreadBadge highlight={unread.highlight} count={unread.count} />
              </UnreadBadgeCenter>
            )}
          </Box>
        </NavItemContent>
      </NavLink>
    </NavItem>
  );
}

type SpaceListProps = {
  title: string;
  kind: 'parent' | 'sub';
  ids: string[];
};

/* A heading as "Rooms" has it in the room list (a click folds the list), and the spaces. */
function SpaceNavCategory({ title, kind, ids }: SpaceListProps) {
  const [closed, setClosed] = useState(false);
  return (
    <NavCategory data-space-list={kind}>
      <NavCategoryHeader>
        <RoomNavCategoryButton closed={closed} onClick={() => setClosed((c) => !c)}>
          {title}
        </RoomNavCategoryButton>
      </NavCategoryHeader>
      {!closed && ids.map((id) => <SpaceNavRow key={id} spaceId={id} kind={kind} />)}
    </NavCategory>
  );
}

/**
 * For Cinny's Space.tsx, in a space's room list just above "Rooms": "Parent spaces" (the
 * spaces above the open one, top-most first) and "Sub-spaces" (without their rooms), each
 * only if there are any. A click on a space opens it.
 */
export function TrellisSpaceNav({ spaceId }: { spaceId: string }) {
  const parents = useParentSpaces(spaceId);
  const subs = useSubSpaces(spaceId);
  return (
    <>
      {parents.length > 0 && <SpaceNavCategory title="Parent spaces" kind="parent" ids={parents} />}
      {subs.length > 0 && <SpaceNavCategory title="Sub-spaces" kind="sub" ids={subs} />}
    </>
  );
}

const noDragging = () => undefined;

/* A heading as "Rooms" has it in the lobby (a click folds the list), and the spaces as the
   lobby's own room cards: avatar, name, members, topic, and an arrow that opens the space. */
function LobbySpaceSection({ title, kind, ids }: SpaceListProps) {
  const [closed, setClosed] = useState(false);
  const openSpace = useOpenSpace();
  return (
    <Box direction="Column" gap="100" data-lobby-spaces={kind}>
      <Box style={{ paddingBottom: config.space.S100 }}>
        <Chip
          variant="Surface"
          size="500"
          /* as the lobby's own "Rooms" heading (its HeaderChip) */
          style={{ paddingLeft: config.space.S200 }}
          onClick={() => setClosed((c) => !c)}
          after={<Icon src={closed ? Icons.ChevronRight : Icons.ChevronBottom} size="50" />}
        >
          <Text size="H4" truncate>
            {title}
          </Text>
        </Chip>
      </Box>
      {!closed &&
        ids.map((id, i) => (
          <RoomItemCard
            key={id}
            data-lobby-space={id}
            item={{ roomId: id, content: {}, ts: 0, parentId: '' }}
            loading={false}
            error={undefined}
            summary={undefined}
            joined
            firstChild={i === 0}
            lastChild={i === ids.length - 1}
            onOpen={() => openSpace(id)}
            onDragging={noDragging}
            canReorder={false}
          />
        ))}
    </Box>
  );
}

/**
 * For Cinny's Lobby.tsx, below the space's name and just above "Rooms": "Parent Spaces" and
 * "Sub Spaces" as lists of cards like the rooms', each only if there are any.
 */
export function TrellisLobbySpaces({ spaceId }: { spaceId: string }) {
  const parents = useParentSpaces(spaceId);
  const subs = useSubSpaces(spaceId);
  if (parents.length === 0 && subs.length === 0) return null;
  return (
    <Box direction="Column" gap="500" style={{ paddingBottom: config.space.S500 }}>
      {parents.length > 0 && (
        <LobbySpaceSection title="Parent Spaces" kind="parent" ids={parents} />
      )}
      {subs.length > 0 && <LobbySpaceSection title="Sub Spaces" kind="sub" ids={subs} />}
    </Box>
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
