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
