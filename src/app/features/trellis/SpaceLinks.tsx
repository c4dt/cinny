/*
Trellis: lines from the space icons in Cinny's icon bar to the spaces' sections in the
overview.
SPDX-License-Identifier: AGPL-3.0-only

One fixed <svg> over the whole window (clicks pass through), and a stylesheet that rings
each space's icon in its color. Positions are read from the
page: an icon is `[data-id="<space or folder id>"]` (set by Cinny's SpaceTabs), a section is
`[data-space-block="<space id>"]` with its header `[data-section="<space id>"]`. A line is
drawn only while the icon and some of the section are in view; it ends at the header, or,
when the header is scrolled out, at the top of the section's visible part.
*/
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { color as theme } from 'folds';
import { boxCss, FADE_CSS, fadedColor, NO_RING_IN_BOX_CSS, ringCss, splinePath } from './links';

/* how far the ring (ringCss) reaches out of the icon; lines start at its edge */
const RING_OUT = 5;

export type SpaceLink = {
  /** The top-level space. */
  spaceId: string;
  /** `data-id` of the icon showing it in the bar (its own or its folder's). */
  iconId?: string;
  /** CSS color of the line. */
  color: string;
};

type Drawn = { spaceId: string; d: string; color: string };
type Box = { top: number; bottom: number };

/** The part of the element's ancestors' scroll areas that is visible, vertically. */
function visibleBox(el: Element): Box {
  let box: Box = { top: 0, bottom: window.innerHeight };
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY !== 'visible') {
      const r = p.getBoundingClientRect();
      box = { top: Math.max(box.top, r.top), bottom: Math.min(box.bottom, r.bottom) };
    }
  }
  return box;
}

const byAttr = (name: string, value: string) =>
  document.querySelector(`[${name}="${CSS.escape(value)}"]`);

function measure(links: SpaceLink[]): Drawn[] {
  const out: Drawn[] = [];
  links.forEach(({ spaceId, iconId, color }) => {
    if (!iconId) return;
    const icon = byAttr('data-id', iconId);
    const block = byAttr('data-space-block', spaceId);
    const header = block?.querySelector(`[data-section="${CSS.escape(spaceId)}"]`);
    if (!icon || !block || !header) return;

    const ir = icon.getBoundingClientRect();
    const iy = ir.top + ir.height / 2;
    const iv = visibleBox(icon);
    if (ir.width === 0 || iy < iv.top || iy > iv.bottom) return;

    const br = block.getBoundingClientRect();
    const bv = visibleBox(block);
    const top = Math.max(br.top, bv.top);
    if (br.width === 0 || top >= Math.min(br.bottom, bv.bottom)) return;
    const hr = header.getBoundingClientRect();
    const hy = hr.top + hr.height / 2;
    const y = hy >= bv.top && hy <= bv.bottom ? hy : top + 6;

    out.push({
      spaceId,
      color,
      d: splinePath({ x: ir.right + RING_OUT, y: iy }, { x: br.left, y }),
    });
  });
  return out;
}

/** The spaces with some of their section in view in the overview, as a sorted list. */
function sectionsInView(links: SpaceLink[]): string[] {
  return links
    .filter(({ spaceId }) => {
      const block = byAttr('data-space-block', spaceId);
      if (!block) return false;
      const br = block.getBoundingClientRect();
      const bv = visibleBox(block);
      return br.width > 0 && Math.max(br.top, bv.top) < Math.min(br.bottom, bv.bottom);
    })
    .map((l) => l.spaceId)
    .sort();
}

const same = (a: Drawn[], b: Drawn[]) =>
  a.length === b.length && a.every((x, i) => x.d === b[i].d && x.color === b[i].color);

export function SpaceLinks({ links }: { links: SpaceLink[] }) {
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  /* ids of the spaces whose section is in view; their icons are highlighted */
  const [inView, setInView] = useState<string[]>([]);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const next = measure(links);
      setDrawn((current) => (same(current, next) ? current : next));
      const seen = sectionsInView(links);
      setInView((current) => (current.join() === seen.join() ? current : seen));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    schedule();
    /* scroll does not bubble, so listen while it is captured */
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    /* folders opening, icons reordered, sections collapsed, rows added */
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'data-id'],
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [links]);

  /* A ring in the space's color around its icon (a folder holds several spaces, so it gets
     none), or, while its sub-spaces are unfolded, one rectangle around them all instead.
     Faded for a space whose section is not in view. */
  const rings = useMemo(() => {
    const colorOf = (l: SpaceLink) => (inView.includes(l.spaceId) ? l.color : fadedColor(l.color));
    return [
      `:root { --trellis-ring-gap: ${theme.Background.Container}; }`,
      ...links.filter((l) => l.iconId === l.spaceId).map((l) => ringCss(l.spaceId, colorOf(l))),
      ...links.map((l) => boxCss(l.spaceId, colorOf(l))),
      NO_RING_IN_BOX_CSS,
      FADE_CSS,
    ].join('\n');
  }, [links, inView]);

  return createPortal(
    <>
      <style>{rings}</style>
      <svg
        aria-hidden
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      >
        {drawn.map(({ spaceId, d, color }) => (
          <path
            key={spaceId}
            data-space-link={spaceId}
            d={d}
            fill="none"
            strokeWidth={1}
            strokeLinecap="round"
            style={{ stroke: color, opacity: 0.6 }}
          />
        ))}
      </svg>
    </>,
    document.body
  );
}
