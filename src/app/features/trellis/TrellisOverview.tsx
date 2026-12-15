/*
Trellis: the overview sidebar.
SPDX-License-Identifier: AGPL-3.0-only

All spaces in one compact list, one row per entry: a space is a section header with a
collapse caret, its sub-spaces are indented sub-headers. Each section shows DMs first, then
rooms, both limited to a budget (see sidebarModel.ts) with "… N more" for the rest.
*/
import React, { CSSProperties, MouseEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import FocusTrap from 'focus-trap-react';
import { Badge, Box, Icon, Icons, Menu, MenuItem, PopOut, RectCords, Text, config } from 'folds';
import { useTrellisPrefs } from './cinny';
import {
  OverviewShell,
  useOpenRoom,
  useOpenSpace,
  useOverviewRooms,
  usePrefsSync,
  useSelectedRoomId,
  useSidebarOrder,
  useSpaceFocus,
} from './cinnyOverview';
import {
  FLASH_MS,
  flashColor,
  flattenSidebar,
  iconIdFor,
  spaceColorAt,
  underlayColor,
} from './links';
import { SpaceLink, SpaceLinks } from './SpaceLinks';
import {
  buildModel,
  DM_SECTION,
  firstUnread,
  hueOf,
  moveSpace,
  OTHER_SECTION,
  OverviewRoom,
  pick,
  Picked,
  recordVisit,
  Section,
  sectionPath,
  sectionRooms,
  setExtraSpace,
  togglePin,
  unreadSum,
} from './sidebarModel';
import * as css from './TrellisOverview.css';

const depthStyle = (depth: number) => ({ '--trellis-depth': depth } as CSSProperties);
const isSpaceSection = (id: string) => id !== DM_SECTION && id !== OTHER_SECTION;
const byAttr = (name: string, value: string, within: Element | Document = document) =>
  within.querySelector(`[${name}="${CSS.escape(value)}"]`);

type OpenMenu =
  | { kind: 'room'; roomId: string; anchor: RectCords }
  | { kind: 'space'; spaceId: string; siblings: string[]; anchor: RectCords };

function Count({ count, highlight }: { count: number; highlight?: boolean }) {
  return (
    <Badge variant={highlight ? 'Success' : 'Secondary'} fill="Solid" radii="Pill" size="400">
      <Text as="span" size="L400">
        {count}
      </Text>
    </Badge>
  );
}

/**
 * Scrolls the room list so that the section's header is level with its icon in the icon bar
 * (a sub-space's own icon, else the top-level space's or its folder's), as far as the list
 * can scroll: it never shows empty room above its first or below its last row. Without an
 * icon the section goes to the top.
 */
function alignWithIcon(place: Element, iconId?: string) {
  const spaceId = place.getAttribute('data-space-block') ?? place.getAttribute('data-section');
  const header = (spaceId && byAttr('data-section', spaceId, place)) || place;
  const icon =
    (spaceId && byAttr('data-sub-space', spaceId)) || (iconId && byAttr('data-id', iconId));
  let scroller = place.parentElement;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
    scroller = scroller.parentElement;
  if (!icon || !scroller) {
    place.scrollIntoView({ block: 'start' });
    return;
  }
  const centre = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  };
  /* the browser keeps scrollTop within what the list has */
  scroller.scrollTop += centre(header) - centre(icon);
}

export function TrellisOverview() {
  usePrefsSync();
  const [prefs, setPrefs] = useTrellisPrefs();
  const rooms = useOverviewRooms();
  const selected = useSelectedRoomId();
  const openRoom = useOpenRoom();
  const openSpace = useOpenSpace();

  /* "… N more" lists the user expanded, by `${section id}:dm` or `${section id}:r` */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<OpenMenu>();

  /* top-level spaces follow Cinny's icon bar; prefs.order still orders sub-spaces and
     spaces that are not in the bar */
  const bar = useSidebarOrder();
  const { extra, budget } = prefs;
  const order = useMemo(
    () => [...flattenSidebar(bar.items), ...prefs.order],
    [bar.items, prefs.order]
  );
  const model = useMemo(
    () => buildModel(rooms, { order, extra, budget }),
    [rooms, order, extra, budget]
  );
  const links: SpaceLink[] = useMemo(
    () =>
      model.sections.map((s, i) => ({
        spaceId: s.id,
        iconId: iconIdFor(bar.items, s.id),
        color: spaceColorAt(i),
      })),
    [model.sections, bar.items]
  );
  /* every space with its depth, for the "Show in spaces" list */
  const allSpaces = useMemo(() => {
    const list: { id: string; name: string; depth: number }[] = [];
    const walk = (s: Section) => {
      list.push({ id: s.id, name: s.name, depth: s.depth });
      s.subs.forEach(walk);
    };
    model.sections.forEach(walk);
    return list;
  }, [model]);

  /* A click on a space's icon in the icon bar: show the space (open it and the sub-spaces
     down to its first unread room, if they are collapsed), open that room, then scroll. */
  const [focus, focusDone] = useSpaceFocus();
  const [reveal, setReveal] = useState<{ spaceId: string; iconId?: string; roomId?: string }>();
  useEffect(() => {
    if (!focus) return;
    focusDone();
    const chain = sectionPath(model.sections, focus);
    if (!chain) return;
    const target = firstUnread(chain[chain.length - 1]);
    const open = [...chain.map((s) => s.id), ...(target?.path ?? [])];
    const listedIn = target?.path[target.path.length - 1];
    setPrefs((p) => {
      const next = p.collapsed.filter((id) => !open.includes(id));
      if (!target && next.length === p.collapsed.length) return p;
      return {
        ...p,
        collapsed: next,
        rvisits: target ? recordVisit(p.rvisits, target.roomId, Date.now()) : p.rvisits,
        visits: listedIn ? recordVisit(p.visits, listedIn, Date.now()) : p.visits,
      };
    });
    if (target) openRoom(target.roomId);
    setReveal({
      spaceId: focus,
      iconId: iconIdFor(bar.items, chain[0].id),
      roomId: target?.roomId,
    });
  }, [focus, focusDone, model, bar.items, setPrefs, openRoom]);
  /* after the render that opened the sections */
  useEffect(() => {
    if (!reveal) return;
    /* a top-level space is a block; a sub-space pinned to the icon bar only has a header */
    const block = byAttr('data-space-block', reveal.spaceId);
    const place = block ?? byAttr('data-section', reveal.spaceId);
    if (!place) return;
    alignWithIcon(place, reveal.iconId);
    /* a short flash in the space's color: the whole section, or a sub-space's header */
    const spaceColor = place.closest<HTMLElement>('[data-space-color]')?.dataset.spaceColor;
    if (spaceColor)
      place.animate(
        [
          { backgroundColor: flashColor(spaceColor) },
          { backgroundColor: block ? underlayColor(spaceColor) : 'transparent' },
        ],
        { duration: FLASH_MS, easing: 'ease-out' }
      );
    /* a long section: the room wins over the header */
    if (reveal.roomId) {
      const row = byAttr('data-room-id', reveal.roomId, block ?? place.parentElement ?? document);
      row?.scrollIntoView({ block: 'nearest' });
    }
  }, [reveal]);

  const now = Date.now();
  const collapsed = new Set(prefs.collapsed);

  /* ---- actions ---- */
  const handleOpenRoom = (roomId: string, sectionId: string) => {
    setPrefs((p) => ({
      ...p,
      rvisits: recordVisit(p.rvisits, roomId, Date.now()),
      visits: isSpaceSection(sectionId) ? recordVisit(p.visits, sectionId, Date.now()) : p.visits,
    }));
    openRoom(roomId);
  };

  const toggleCollapsed = (sectionId: string) =>
    setPrefs((p) => ({
      ...p,
      collapsed: p.collapsed.includes(sectionId)
        ? p.collapsed.filter((id) => id !== sectionId)
        : [...p.collapsed, sectionId],
    }));

  const toggleExpanded = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const anchorOf = (evt: MouseEvent<HTMLButtonElement>) =>
    evt.currentTarget.getBoundingClientRect();

  /* ---- rows ---- */
  /* `path` is the chain of section ids down to the row's section. Keys are built from it,
     because a section's rows and those of its sub-spaces are siblings in one list, and a
     room (or a sub-space) can be in several of them. */
  const renderRoom = (room: OverviewRoom, sectionId: string, depth: number, path: string) => {
    const unread = room.unread > 0 || room.dot;
    const menuOpen = menu?.kind === 'room' && menu.roomId === room.id;
    return (
      <div
        key={`${path}:${room.id}`}
        className={css.Line}
        data-selected={room.id === selected}
        data-unread={unread}
        data-room-id={room.id}
        data-section-id={sectionId}
      >
        <button
          className={css.Row}
          style={depthStyle(depth)}
          type="button"
          title={room.name}
          onClick={() => handleOpenRoom(room.id, sectionId)}
        >
          <span
            className={room.dm ? `${css.RoomIcon} ${css.DmIcon}` : css.RoomIcon}
            style={room.dm ? { backgroundColor: `hsl(${hueOf(room.id)} 45% 45%)` } : undefined}
            aria-hidden
          >
            {room.dm ? room.name.slice(0, 1).toUpperCase() : '#'}
          </span>
          <Text as="span" size="T300" className={unread ? `${css.Name} ${css.Unread}` : css.Name}>
            {room.name}
          </Text>
          {prefs.pins.includes(room.id) && (
            <Icon className={css.Mark} size="50" src={Icons.Pin} filled aria-label="pinned" />
          )}
          {room.highlight > 0 && (
            <Text as="span" size="T300" className={css.Mention} aria-label="mentions you">
              @
            </Text>
          )}
          {room.unread > 0 && <Count count={room.unread} highlight={room.highlight > 0} />}
          {room.unread === 0 && room.dot && (
            <span className={css.Dot} role="img" aria-label="unread messages" />
          )}
        </button>
        <button
          className={css.MenuButton}
          type="button"
          aria-label={`Options for ${room.name}`}
          aria-expanded={menuOpen}
          onClick={(evt) => setMenu({ kind: 'room', roomId: room.id, anchor: anchorOf(evt) })}
        >
          ⋯
        </button>
      </div>
    );
  };

  const renderMore = (key: string, picked: Picked, depth: number, path: string) => {
    if (!picked.expanded && picked.hidden.length === 0) return null;
    const hiddenUnread = unreadSum(picked.hidden);
    return (
      <button
        key={`${path}:${key}:more`}
        className={css.More}
        style={depthStyle(depth)}
        type="button"
        onClick={() => toggleExpanded(key)}
      >
        <Text as="span" size="T200">
          {picked.expanded ? 'Show less' : `… ${picked.hidden.length} more`}
        </Text>
        {!picked.expanded && hiddenUnread > 0 && <Count count={hiddenUnread} />}
      </button>
    );
  };

  const renderSection = (section: Section, siblings: string[], parentPath = ''): ReactNode[] => {
    const path = `${parentPath}/${section.id}`;
    const isCollapsed = collapsed.has(section.id);
    const { depth } = section;
    const inside = isCollapsed ? sectionRooms(section) : [];
    const collapsedUnread = unreadSum(inside);
    const menuOpen = menu?.kind === 'space' && menu.spaceId === section.id;

    const out: ReactNode[] = [
      <div key={path} className={css.Line} data-section={section.id}>
        <button
          className={depth ? `${css.SectionHeader} ${css.SubHeader}` : css.SectionHeader}
          style={depthStyle(depth)}
          type="button"
          aria-expanded={!isCollapsed}
          onClick={() => toggleCollapsed(section.id)}
        >
          <span className={css.Caret} aria-hidden>
            ▼
          </span>
          <Text as="span" size={depth ? 'T300' : 'L400'} className={css.Name}>
            {section.name}
          </Text>
          {collapsedUnread > 0 && <Count count={collapsedUnread} />}
          {collapsedUnread === 0 && inside.some((r) => r.dot) && (
            <span className={css.Dot} role="img" aria-label="unread messages" />
          )}
        </button>
        {isSpaceSection(section.id) && (
          <button
            className={css.MenuButton}
            type="button"
            aria-label={`Options for ${section.name}`}
            aria-expanded={menuOpen}
            onClick={(evt) =>
              setMenu({ kind: 'space', spaceId: section.id, siblings, anchor: anchorOf(evt) })
            }
          >
            ⋯
          </button>
        )}
      </div>,
    ];
    if (isCollapsed) return out;

    /* rooms of a sub-space sit one step further in than its header */
    const rowDepth = depth + (depth ? 1 : 0);
    const common = { pins: prefs.pins, rvisits: prefs.rvisits, selected, now };
    const dmKey = `${section.id}:dm`;
    const roomKey = `${section.id}:r`;
    const dms = pick(section.dms, section.dmBudget, {
      ...common,
      dm: true,
      expanded: expanded.has(dmKey),
    });
    const others = pick(section.rooms, section.roomBudget, {
      ...common,
      dm: false,
      expanded: expanded.has(roomKey),
    });
    out.push(
      ...dms.shown.map((r) => renderRoom(r, section.id, rowDepth, path)),
      renderMore(dmKey, dms, rowDepth, path),
      ...others.shown.map((r) => renderRoom(r, section.id, rowDepth, path)),
      renderMore(roomKey, others, rowDepth, path)
    );
    const subIds = section.subs.map((s) => s.id);
    section.subs.forEach((sub) => out.push(...renderSection(sub, subIds, path)));
    return out;
  };

  /* ---- menus ---- */
  const closeMenu = () => setMenu(undefined);

  const renderMenu = (open: OpenMenu) => {
    if (open.kind === 'space') {
      const move = (to: 'top' | number) => {
        /* a space shown in the icon bar moves there (with its folder, if it is in one) */
        if (iconIdFor(bar.items, open.spaceId)) bar.move(open.spaceId, to);
        else
          setPrefs((p) => ({
            ...p,
            order: moveSpace(p.order, open.siblings, open.spaceId, to),
          }));
        closeMenu();
      };
      return (
        <>
          <MenuItem
            size="300"
            radii="300"
            onClick={() => {
              openSpace(open.spaceId);
              closeMenu();
            }}
          >
            <Text size="T300">Open space</Text>
          </MenuItem>
          <MenuItem size="300" radii="300" onClick={() => move(-1)}>
            <Text size="T300">Move up</Text>
          </MenuItem>
          <MenuItem size="300" radii="300" onClick={() => move(1)}>
            <Text size="T300">Move down</Text>
          </MenuItem>
          <MenuItem size="300" radii="300" onClick={() => move('top')}>
            <Text size="T300">Move to top</Text>
          </MenuItem>
        </>
      );
    }

    const { roomId } = open;
    const pinned = prefs.pins.includes(roomId);
    const shownIn = prefs.extra[roomId] || [];
    return (
      <>
        <MenuItem
          size="300"
          radii="300"
          onClick={() => {
            setPrefs((p) => ({ ...p, pins: togglePin(p.pins, roomId) }));
            closeMenu();
          }}
        >
          <Text size="T300">{pinned ? 'Unpin' : 'Pin (always visible)'}</Text>
        </MenuItem>
        {allSpaces.length > 0 && (
          <Text className={css.MenuHeading} size="L400">
            Show in spaces
          </Text>
        )}
        {allSpaces.map((s) => {
          const on = shownIn.includes(s.id);
          return (
            <MenuItem
              key={s.id}
              size="300"
              radii="300"
              role="menuitemcheckbox"
              aria-checked={on}
              style={depthStyle(s.depth)}
              after={on ? <Icon size="100" src={Icons.Check} /> : undefined}
              onClick={() =>
                setPrefs((p) => ({ ...p, extra: setExtraSpace(p.extra, roomId, s.id, !on) }))
              }
            >
              <Text size="T300" truncate style={{ paddingLeft: `calc(${s.depth} * 0.75rem)` }}>
                {s.name}
              </Text>
            </MenuItem>
          );
        })}
      </>
    );
  };

  const topIds = model.sections.map((s) => s.id);
  const empty =
    model.sections.length === 0 &&
    model.dmSection.dms.length === 0 &&
    model.otherSection.rooms.length === 0;

  return (
    <OverviewShell
      header={
        <Box grow="Yes">
          <Text size="H4" truncate>
            Overview
          </Text>
        </Box>
      }
    >
      <div className={css.List}>
        {empty && (
          <Text className={css.Note} size="T300">
            No rooms yet.
          </Text>
        )}
        {model.dmSection.dms.length > 0 && renderSection(model.dmSection, [])}
        {model.sections.map((s, i) => (
          <div
            key={s.id}
            className={css.SpaceBlock}
            data-space-block={s.id}
            data-space-color={spaceColorAt(i)}
            style={{
              borderLeftColor: spaceColorAt(i),
              backgroundColor: underlayColor(spaceColorAt(i)),
            }}
          >
            {renderSection(s, topIds)}
          </div>
        ))}
        {model.otherSection.rooms.length > 0 && renderSection(model.otherSection, [])}
      </div>
      <SpaceLinks links={links} />
      {menu && (
        <PopOut
          anchor={menu.anchor}
          position="Bottom"
          align="Start"
          content={
            <FocusTrap
              focusTrapOptions={{
                initialFocus: false,
                returnFocusOnDeactivate: false,
                onDeactivate: closeMenu,
                clickOutsideDeactivates: true,
                isKeyForward: (evt: KeyboardEvent) => evt.key === 'ArrowDown',
                isKeyBackward: (evt: KeyboardEvent) => evt.key === 'ArrowUp',
              }}
            >
              <Menu style={{ maxWidth: '16rem', maxHeight: '70vh', overflowY: 'auto' }}>
                <Box direction="Column" gap="100" style={{ padding: config.space.S100 }}>
                  {renderMenu(menu)}
                </Box>
              </Menu>
            </FocusTrap>
          }
        />
      )}
    </OverviewShell>
  );
}
