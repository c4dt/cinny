/*
Trellis: styles of the overview sidebar.
SPDX-License-Identifier: AGPL-3.0-only
*/
import { style } from '@vanilla-extract/css';
import { color, config, toRem } from 'folds';

const ROW_HEIGHT = toRem(30);
/* indentation per level; the level is set inline as --trellis-depth */
const indent = `calc(${config.space.S200} + var(--trellis-depth, 0) * ${toRem(14)})`;

export const List = style({
  display: 'flex',
  flexDirection: 'column',
  padding: `${config.space.S200} ${config.space.S200} ${config.space.S400}`,
});

const rowBase = style({
  all: 'unset',
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  gap: config.space.S200,
  minHeight: ROW_HEIGHT,
  minWidth: 0,
  flexGrow: 1,
  paddingLeft: indent,
  paddingRight: config.space.S100,
  cursor: 'pointer',
  borderRadius: config.radii.R300,
  color: color.Background.OnContainer,
});

export const Line = style({
  display: 'flex',
  alignItems: 'center',
  borderRadius: config.radii.R300,
  selectors: {
    '&:hover, &:focus-within': {
      backgroundColor: color.Background.ContainerHover,
    },
    '&[data-selected=true]': {
      backgroundColor: color.Background.ContainerActive,
    },
  },
});

/* a top-level space with everything in it; the left border is set inline to the space's
   color, and SpaceLinks.tsx draws a line from its icon to here */
export const SpaceBlock = style({
  marginTop: config.space.S100,
  marginLeft: toRem(6),
  borderLeft: `${toRem(3)} solid transparent`,
  borderRadius: toRem(2),
});

export const SectionHeader = style([
  rowBase,
  {
    marginTop: config.space.S200,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    opacity: config.opacity.P500,
  },
]);

export const SubHeader = style({
  marginTop: 0,
  textTransform: 'none',
  letterSpacing: 0,
});

export const Caret = style({
  flexShrink: 0,
  width: toRem(10),
  fontSize: toRem(9),
  transition: 'transform 100ms',
  selectors: {
    '[aria-expanded=false] > &': {
      transform: 'rotate(-90deg)',
    },
  },
});

export const Row = style([rowBase]);

export const RoomIcon = style({
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: toRem(18),
  height: toRem(18),
  fontSize: toRem(11),
  fontWeight: config.fontWeight.W600,
  opacity: config.opacity.P500,
});

/* a DM shows the first letter of the name on a coloured disc; the colour is set inline */
export const DmIcon = style({
  borderRadius: '50%',
  color: '#fff',
  opacity: 1,
});

export const Name = style({
  flexGrow: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const Unread = style({
  fontWeight: config.fontWeight.W600,
});

export const Mark = style({
  flexShrink: 0,
  fontSize: toRem(11),
  opacity: config.opacity.P500,
});

export const Mention = style({
  flexShrink: 0,
  fontWeight: config.fontWeight.W600,
  color: color.Success.Main,
});

export const Dot = style({
  flexShrink: 0,
  width: toRem(8),
  height: toRem(8),
  marginRight: config.space.S100,
  borderRadius: '50%',
  backgroundColor: color.Background.OnContainer,
  opacity: config.opacity.P500,
});

export const MenuButton = style({
  all: 'unset',
  boxSizing: 'border-box',
  flexShrink: 0,
  width: toRem(26),
  height: ROW_HEIGHT,
  textAlign: 'center',
  cursor: 'pointer',
  borderRadius: config.radii.R300,
  color: color.Background.OnContainer,
  opacity: 0,
  selectors: {
    [`${Line}:hover > &, ${Line}:focus-within > &, &[aria-expanded=true]`]: {
      opacity: config.opacity.P500,
    },
    '&:hover, &:focus-visible': {
      opacity: 1,
      backgroundColor: color.Background.ContainerActive,
    },
  },
  /* no hover on touch screens: always visible there */
  '@media': {
    '(pointer: coarse)': {
      opacity: config.opacity.P500,
    },
  },
});

export const More = style([
  rowBase,
  {
    flexGrow: 0,
    opacity: config.opacity.P500,
    selectors: {
      '&:hover, &:focus-visible': {
        opacity: 1,
        backgroundColor: color.Background.ContainerHover,
      },
    },
  },
]);

export const Note = style({
  padding: config.space.S400,
  opacity: config.opacity.P500,
});

export const MenuHeading = style({
  padding: `${config.space.S200} ${config.space.S200} ${config.space.S100}`,
  opacity: config.opacity.P500,
});
