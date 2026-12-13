/*
Trellis: lines from the space icons in Cinny's icon bar to the spaces' sections in the
overview.
SPDX-License-Identifier: AGPL-3.0-only

One fixed <svg> over the whole window (clicks pass through). Positions are read from the
page: an icon is `[data-id="<space or folder id>"]` (set by Cinny's SpaceTabs), a section is
`[data-space-block="<space id>"]` with its header `[data-section="<space id>"]`. A line is
drawn only while the icon and some of the section are in view; it ends at the header, or,
when the header is scrolled out, at the top of the section's visible part.
*/
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { splinePath } from './links';

export type SpaceLink = {
  /** The top-level space. */
  spaceId: string;
  /** `data-id` of the icon showing it in the bar (its own or its folder's). */
  iconId?: string;
  /** CSS color of the line. */
  color: string;
};

type Drawn = { spaceId: string; d: string; color: string; x: number; y: number };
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
      x: ir.right,
      y: iy,
      d: splinePath({ x: ir.right, y: iy }, { x: br.left, y }),
    });
  });
  return out;
}

const same = (a: Drawn[], b: Drawn[]) =>
  a.length === b.length && a.every((x, i) => x.d === b[i].d && x.color === b[i].color);

export function SpaceLinks({ links }: { links: SpaceLink[] }) {
  const [drawn, setDrawn] = useState<Drawn[]>([]);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const next = measure(links);
      setDrawn((current) => (same(current, next) ? current : next));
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

  return createPortal(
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
      {drawn.map(({ spaceId, d, color, x, y }) => (
        <g key={spaceId} style={{ opacity: 0.8 }}>
          <path
            data-space-link={spaceId}
            d={d}
            fill="none"
            strokeWidth={1.5}
            strokeLinecap="round"
            style={{ stroke: color }}
          />
          {/* marks the icon end, whose own color is Cinny's, not the space's */}
          <circle cx={x} cy={y} r={3} style={{ fill: color }} />
        </g>
      ))}
    </svg>,
    document.body
  );
}
