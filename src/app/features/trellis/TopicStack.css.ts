/*
Trellis: styles of the topic stack.
SPDX-License-Identifier: AGPL-3.0-only
*/
import { style } from '@vanilla-extract/css';
import { color, config, toRem } from 'folds';

export const ViewBar = style({
  padding: `${config.space.S100} ${config.space.S400}`,
  borderBottom: `${config.borderWidth.B300} solid ${color.Surface.ContainerLine}`,
  minHeight: toRem(36),
});

export const Stack = style({
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'flex-end',
  gap: config.space.S200,
  minHeight: '100%',
  padding: `${config.space.S400} ${config.space.S400} ${config.space.S200}`,
});

export const Note = style({
  padding: `${config.space.S200} 0`,
  textAlign: 'center',
});

export const LinkButton = style({
  all: 'unset',
  cursor: 'pointer',
  color: color.Surface.OnContainer,
  opacity: config.opacity.P300,
  padding: `${config.space.S100} 0`,
  selectors: {
    '&:hover, &:focus-visible': {
      opacity: 1,
      textDecoration: 'underline',
    },
  },
});

export const Topic = style({
  border: `${config.borderWidth.B300} solid ${color.Surface.ContainerLine}`,
  /* the stripe's colour is set inline, per topic */
  borderLeft: `${toRem(4)} solid transparent`,
  borderRadius: config.radii.R400,
  backgroundColor: color.Surface.Container,
  color: color.Surface.OnContainer,
});

export const TopicHeader = style({
  all: 'unset',
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  gap: config.space.S200,
  width: '100%',
  minHeight: toRem(36),
  padding: `${config.space.S100} ${config.space.S300}`,
  cursor: 'pointer',
  borderRadius: config.radii.R400,
  selectors: {
    '&:hover, &:focus-visible': {
      backgroundColor: color.Surface.ContainerHover,
    },
  },
});

export const TopicTitle = style({
  flexGrow: 1,
  minWidth: 0,
});

export const TopicTitleStrong = style({
  fontWeight: config.fontWeight.W600,
});

export const TopicMeta = style({
  flexShrink: 0,
  opacity: config.opacity.P300,
});

export const TopicMessages = style({
  borderTop: `${config.borderWidth.B300} solid ${color.Surface.ContainerLine}`,
  padding: `${config.space.S200} 0`,
});

export const TopicComposer = style({
  padding: `${config.space.S200} ${config.space.S300} 0`,
});

export const Why = style({
  padding: `0 ${config.space.S400} 0 ${toRem(64)}`,
  opacity: config.opacity.P300,
});

/* a message that is in the topic but not in the topic's Matrix thread; the padding makes
   room for the button between the dashed line and the message */
export const Outside = style({
  position: 'relative',
  marginLeft: config.space.S100,
  paddingLeft: config.space.S200,
  borderLeft: `${config.borderWidth.B600} dashed ${color.Surface.ContainerLine}`,
});

/* a message with a button that shows on hover */
export const Hoverable = style({
  position: 'relative',
});

export const MarkNote = style({
  padding: `0 ${config.space.S400} 0 ${toRem(64)}`,
  opacity: config.opacity.P300,
});

/* a small button in the gap left of a message */
export const GutterButton = style({
  all: 'unset',
  boxSizing: 'border-box',
  position: 'absolute',
  left: 0,
  top: config.space.S100,
  zIndex: 1,
  width: toRem(20),
  height: toRem(20),
  textAlign: 'center',
  fontSize: toRem(11),
  lineHeight: toRem(20),
  cursor: 'pointer',
  borderRadius: config.radii.R300,
  color: color.Surface.OnContainer,
  opacity: config.opacity.P300,
  selectors: {
    '&:hover, &:focus-visible': {
      opacity: 1,
      color: color.Critical.Main,
      backgroundColor: color.Surface.ContainerHover,
    },
  },
});

/* shown only while the pointer or the keyboard focus is on the message */
export const GutterButtonQuiet = style({
  visibility: 'hidden',
  selectors: {
    [`${Hoverable}:hover > &, ${Hoverable}:focus-within > &`]: {
      visibility: 'visible',
    },
  },
});

/* the line above the composer that says where the message goes */
export const ComposerNote = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: config.space.S200,
  padding: `0 ${config.space.S100} ${config.space.S100}`,
});

export const Faint = style({
  opacity: config.opacity.P300,
});

export const Target = style({
  all: 'unset',
  cursor: 'pointer',
  padding: `0 ${config.space.S200}`,
  borderRadius: config.radii.R300,
  border: `${config.borderWidth.B300} solid transparent`,
  opacity: config.opacity.P300,
  selectors: {
    '&:hover, &:focus-visible': {
      opacity: 1,
    },
  },
});

export const TargetOn = style({
  all: 'unset',
  padding: `0 ${config.space.S200}`,
  borderRadius: config.radii.R300,
  border: `${config.borderWidth.B300} solid ${color.Surface.ContainerLine}`,
  backgroundColor: color.Surface.ContainerActive,
  fontWeight: config.fontWeight.W600,
});
