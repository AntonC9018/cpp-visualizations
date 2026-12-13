// Pointer arrows, standard overhead arcs, and cross-row routed arcs for flush byte views.
import { animateTransform, animateValue } from '../anim/track.ts';
import { T } from '../constants.ts';
import { type PointerLink, links } from '../geometry.ts';
import { arrival, fills, slideOf } from '../model.ts';
import { arrowhead, fade, round } from '../svg.ts';
import { type SceneContext, dim } from './focus.ts';

export function linkMarkup(
  c: SceneContext,
  l: PointerLink,
  { grow = null, fadeOut = null }: { grow?: number | null; fadeOut?: number | null } = {}
): string {
  const [x, y] = l.head;
  const color = l.from.color;
  const head = arrowhead(x, y, 90, color, 11, 6.5);
  const growing = grow !== null ? ` data-grow="${round(grow)}"` : '';
  // A reference's arrow is dashed, as its cell is.
  const dash = 'ref' in l.from && l.from.ref && grow === null ? ' stroke-dasharray="9 6"' : '';
  // An arrow dims with the pointer it leaves.
  return dim(
    c,
    l.from.name,
    `<g>` +
      (fadeOut !== null ? fade(1, 0, 0.3, fadeOut) : '') +
      `<path d="${l.d}" fill="none" stroke="${c.P.bg}" stroke-width="9"${growing}/>` +
      `<path d="${l.d}" fill="none" stroke="${color}" stroke-width="2.5"${growing}${dash}/>` +
      (grow !== null ? `<g opacity="0">${fade(0, 1, 0.15, grow + 0.5)}${head}</g>` : head) +
      '</g>'
  );
}

/**
 * A pointer written a computed address, as `p = p + 1`, slides its arc from the cell its operand
 * pointed at, `from`, to where it points now; null when the arcs differ in shape, which the
 * written pointer then grows as any other does.
 */
function slide(c: SceneContext, moving: PointerLink, from: string): string | null {
  const { g, step, prev } = c;
  const name = moving.from.name;
  const old = links(g, { ...step, targets: { ...step.targets, [name]: from } }).find(l => l.from.name === name);
  const shape = (l: PointerLink): string => l.d.replace(/-?[\d.]+/g, '#');
  if (!old || shape(old) !== shape(moving)) return null;
  // A pointer that pointed elsewhere, or nowhere, shows its arc at the operand's target first.
  const stays = prev?.targets[name] === from;
  const at = arrival(c.op!);
  const begin = at + (stays ? 0 : 0.35);
  const morph = animateValue({ attributeName: 'd', from: old.d, to: moving.d, dur: 0.7, begin });
  const [hx, hy] = moving.head;
  const offset = `${round(old.head[0] - hx)} ${round(old.head[1] - hy)}`;
  return dim(
    c,
    name,
    `<g${stays ? '' : ' opacity="0"'}>${stays ? '' : fade(0, 1, 0.25, at)}` +
      `<path d="${old.d}" fill="none" stroke="${c.P.bg}" stroke-width="9">${morph}</path>` +
      `<path d="${old.d}" fill="none" stroke="${moving.from.color}" stroke-width="2.5">${morph}</path>` +
      `<g transform="translate(${offset})">` +
      animateTransform({ type: 'translate', from: offset, to: '0 0', begin, dur: 0.7 }) +
      `${arrowhead(hx, hy, 90, moving.from.color, 11, 6.5)}</g>` +
      '</g>'
  );
}

export function arrows(c: SceneContext): string {
  const { g, step, prev, op } = c;
  const now = links(g, step);
  const writesPointer = fills(op) && g.cellsOf(op.name).some(l => l.kind === 'ptr');
  if (writesPointer && prev) {
    const at = arrival(op);
    const changed = new Set(g.cellsOf(op.name).map(l => l.name));
    const from = slideOf(op);
    const slid = new Map(
      now.flatMap(l => (from && changed.has(l.from.name) ? [[l.from.name, slide(c, l, from)] as const] : []))
    );
    let out = '';
    for (const l of links(g, prev)) {
      // The arc that slides is the one that stood there.
      if (slid.get(l.from.name) && prev.targets[l.from.name] === from) continue;
      out += linkMarkup(c, l, changed.has(l.from.name) ? { fadeOut: at } : {});
    }
    for (const l of now) {
      if (changed.has(l.from.name)) out += slid.get(l.from.name) ?? linkMarkup(c, l, { grow: at + 0.1 });
    }
    return out;
  }
  let out = now.map(l => linkMarkup(c, l)).join('');
  if (op && op.kind === 'deref') {
    const l = now.find(link => link.from.name === op.via);
    if (l) {
      // It dims with its pointer too, as `h.p` in `*h.p` once its value is in the pane.
      out += dim(
        c,
        l.from.name,
        `<path d="${l.d}" fill="none" stroke="${l.from.color}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`
      );
    }
  }
  return out;
}

export interface RoutedArrowsOptions {
  posOf: (addr: number) => { x: number; y: number };
  byteW: number;
  punNames: ReadonlySet<string>;
  prevPunNames?: () => ReadonlySet<string>;
  activeArcPtrs: ReadonlySet<string>;
}

/**
 * Overhead pointer arcs lifted clear of the per-byte address ruler, with dedicated left-margin
 * tracks and overhead lanes for cross-row links (kept in sync with `geometry.ts` flush spacing).
 */
export function routedArrows(c: SceneContext, opts: RoutedArrowsOptions): string {
  const { g, P, step, prev, op, animate } = c;
  const { posOf, byteW, punNames, activeArcPtrs } = opts;
  const at = op ? arrival(op) : 0;

  const assignCrossTracks = (list: PointerLink[]): Map<PointerLink, number> => {
    const cross = list
      .filter(l => Math.abs(l.from.y - posOf(l.to.address).y) >= 1)
      .sort((a, b) => a.from.address - b.from.address || a.to.address - b.to.address);
    const tracks = new Map<PointerLink, number>();
    cross.forEach((l, i) => tracks.set(l, i));
    return tracks;
  };

  const arcGeom = (
    l: PointerLink,
    isPun: boolean,
    crossTrack: number
  ): { d: string; hx: number; hy: number } => {
    const toPos = posOf(l.to.address);
    const ex = isPun ? toPos.x + byteW * 0.5 : l.head[0];
    const ey = toPos.y - 26;
    if (Math.abs(l.from.y - toPos.y) < 1) {
      const sx = l.from.x + l.from.w / 2;
      const sy = l.from.y - 2;
      const apex = toPos.y - 92 - l.level * 36;
      return {
        d: `M ${round(sx)} ${round(sy)} C ${round(sx)} ${round(apex)}, ${round(ex)} ${round(apex)}, ${round(ex)} ${round(ey - 8)}`,
        hx: ex,
        hy: ey,
      };
    }
    // Cross-row pointer: each cross-row link gets its own left-margin track and overhead lane,
    // clearing any source-row siblings by exiting upward into the inter-row channel first.
    const gx = Math.max(10, g.memX - 24 - crossTrack * 14);
    const topY = toPos.y - 54 - crossTrack * 18;
    const hasLeftSibling = l.from.x > g.memX + 1;
    if (!hasLeftSibling && l.from.y > toPos.y) {
      const sx = l.from.x;
      const sy = l.from.y + l.from.h * 0.5;
      const r = Math.min(18, Math.max(6, sx - gx), Math.max(6, (sy - topY) / 2));
      const er = Math.min(16, Math.max(6, (ex - gx) / 2));
      return {
        d:
          `M ${round(sx)} ${round(sy)} ` +
          `Q ${round(gx)} ${round(sy)}, ${round(gx)} ${round(sy - r)} ` +
          `L ${round(gx)} ${round(topY + r)} ` +
          `Q ${round(gx)} ${round(topY)}, ${round(gx + r)} ${round(topY)} ` +
          `L ${round(ex - er)} ${round(topY)} ` +
          `Q ${round(ex)} ${round(topY)}, ${round(ex)} ${round(ey - 8)}`,
        hx: ex,
        hy: ey,
      };
    }
    const sx = l.from.x + l.from.w / 2;
    const sy = l.from.y - 2;
    const laneY = l.from.y - 34 - crossTrack * 14;
    const dir = topY < laneY ? -1 : 1;
    const r = Math.min(12, Math.abs(topY - laneY) / 2, Math.max(4, (sx - gx) / 2));
    const er = Math.min(16, Math.max(6, (ex - gx) / 2));
    return {
      d:
        `M ${round(sx)} ${round(sy)} ` +
        `L ${round(sx)} ${round(laneY + 8)} ` +
        `Q ${round(sx)} ${round(laneY)}, ${round(sx - 8)} ${round(laneY)} ` +
        `L ${round(gx + r)} ${round(laneY)} ` +
        `Q ${round(gx)} ${round(laneY)}, ${round(gx)} ${round(laneY + dir * r)} ` +
        `L ${round(gx)} ${round(topY - dir * r)} ` +
        `Q ${round(gx)} ${round(topY)}, ${round(gx + r)} ${round(topY)} ` +
        `L ${round(ex - er)} ${round(topY)} ` +
        `Q ${round(ex)} ${round(topY)}, ${round(ex)} ${round(ey - 8)}`,
      hx: ex,
      hy: ey,
    };
  };

  const arcFor = (
    l: PointerLink,
    isPun: boolean,
    crossTrack: number,
    arcOpts: { grow?: number | null; fadeOut?: number | null; keepBright?: boolean } = {}
  ): string => {
    const col = l.from.color;
    const { d, hx, hy } = arcGeom(l, isPun, crossTrack);
    const grow = arcOpts.grow != null ? ` data-grow="${round(arcOpts.grow)}"` : '';
    const head = arrowhead(hx, hy, 90, col, 10, 6);
    const body =
      '<g>' +
      (arcOpts.fadeOut != null ? fade(1, 0, 0.3, arcOpts.fadeOut) : '') +
      `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="9"${grow}/>` +
      `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.6"${grow}/>` +
      (arcOpts.grow != null ? `<g opacity="0">${fade(0, 1, 0.15, arcOpts.grow + 0.47)}${head}</g>` : head) +
      '</g>';
    return arcOpts.keepBright ? body : dim(c, l.from.name, body);
  };

  const now = links(g, step);
  const nowTracks = assignCrossTracks(now);
  const writesPtr =
    animate && op?.kind === 'write' && g.cellsOf(op.name).some(l => l.kind === 'ptr');
  if (writesPtr && prev) {
    const prevPuns = opts.prevPunNames ? opts.prevPunNames() : punNames;
    const changed = new Set(g.cellsOf(op.name).map(l => l.name));
    const prevLinks = links(g, prev);
    const prevTracks = assignCrossTracks(prevLinks);
    let out = '';
    for (const l of prevLinks) {
      const isOutgoing = changed.has(l.from.name);
      const isPun = isOutgoing ? prevPuns.has(l.from.name) : punNames.has(l.from.name);
      out += arcFor(l, isPun, prevTracks.get(l) ?? 0, {
        ...(isOutgoing ? { fadeOut: at } : {}),
        keepBright: activeArcPtrs.has(l.from.name),
      });
    }
    for (const l of now) {
      if (changed.has(l.from.name)) {
        out += arcFor(l, punNames.has(l.from.name), nowTracks.get(l) ?? 0, {
          grow: at + 0.08,
          keepBright: activeArcPtrs.has(l.from.name),
        });
      }
    }
    return out;
  }

  let out = now
    .map(l =>
      arcFor(l, punNames.has(l.from.name), nowTracks.get(l) ?? 0, {
        keepBright: activeArcPtrs.has(l.from.name),
      })
    )
    .join('');
  if (animate && op?.kind === 'deref') {
    const l = now.find(link => link.from.name === op.via);
    if (l) {
      const isPun = punNames.has(l.from.name);
      const { d } = arcGeom(l, isPun, nowTracks.get(l) ?? 0);
      const pulsePath = `<path d="${d}" fill="none" stroke="${l.from.color}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`;
      out += isPun ? pulsePath : dim(c, l.from.name, pulsePath);
    }
  }
  return out;
}
