// PROTOTYPE ONLY (issue #92, iteration 2): unified function-execution SVG renderer.
// - Pre-rendered dimmed memory (no slow pop-in), flush regular cells with inset borders,
//   struct frames that break cell pairing, marked hoverable alignment cut-outs,
//   hoverable call-bookkeeping slivers between stack frames (addresses bumped +16 B),
//   Variant C frame boxes without (), hollow int& pills without "alias"/"ref" text +
//   tangent-aligned arrowheads, single-motion pane->param argument flights, and
//   animated shrinking suspended caller panes with animated striped borders & dimmed tethers.

import {
  CELL,
  CHAR,
  CODE_CHAR,
  CODE_GUTTER,
  CODE_SIZE,
  DIM,
  EASE,
  FRAME,
  GAP,
  KEYWORDS,
  LINE,
  MARGIN,
  type Palette,
  T,
} from './constants.ts';
import {
  animateAttr,
  animated,
  esc,
  fade,
  glide,
  hide,
  markBox,
  pulse,
  rect,
  round,
  scaleAbout,
  show,
  text,
} from './svg.ts';
import type {
  BookkeepingSliver,
  FnScenario,
  FnStep,
  FnStepOp,
  FrameSnapshot,
  SlotDef,
  StructDef,
} from './fn_proto_scenarios.ts';

export type CellSpacingMode = 'flush' | 'original';

export interface TooltipEntry {
  range: string;
  label: string;
  detail: string;
}

export interface TooltipData {
  id: string;
  title: string;
  entries: TooltipEntry[];
  footnote?: string;
}

export interface RenderInput {
  scenario: FnScenario;
  stepIndex: number;
  P: Palette;
  animate: boolean;
  spacing: CellSpacingMode;
}

export interface RenderResult {
  width: number;
  height: number;
  codeX: number;
  codeW: number;
  lineYs: number[];
  svg: string;
  tooltips: Record<string, TooltipData>;
}

const FN_KEYWORDS = new Set([...KEYWORDS, 'void', 'return', 'char']);
const PANE_SIZE = 27;
const PANE_CHAR = PANE_SIZE * CHAR;
const SUSP_SCALE = 0.72;
const SUSP_H = 50;
const SUSP_GAP = 10;
const ACTIVE_PANE_H = 78;
const SLIVER_W = 24;
const STRUCT_BREAK = FRAME.side + FRAME.stroke + 4;

function slotColor(P: Palette, def: SlotDef): string {
  if (def.fieldColorIdx !== undefined) {
    return P.fields[def.fieldColorIdx % P.fields.length];
  }
  return P.vars[def.colorIdx % P.vars.length];
}

function structColor(P: Palette, s: StructDef): string {
  return P.vars[s.colorIdx % P.vars.length];
}

export function stepDuration(step: FnStep): number {
  const op = step.op;
  if (!op) return 0.4;
  switch (op.kind) {
    case 'copy':
      return T.copyBegin + T.copyTravel + 0.15;
    case 'read':
    case 'addr':
      return T.prepare + T.travel + T.settle;
    case 'eval':
      return 1.1;
    case 'write':
      return T.prepare + T.travel + T.writeHold * 0.7;
    case 'pass_arg':
      return T.prepare + T.travel + 0.4;
    case 'enter':
      return 0.95;
    case 'claim_uninit':
      return 0.85;
    case 'alias':
    case 'deref':
      return T.prepare + T.follow + 0.5;
    case 'return_eval':
      return T.prepare + T.travel + 0.45;
    case 'return_sub':
      return 1.5;
    case 'teardown':
      return 1.05;
  }
}

// ============================================================================
// Text & token coloring
// ============================================================================

function colorForToken(
  token: string,
  P: Palette,
  scenario: FnScenario,
  frameId: string,
  extraNames?: Record<string, string>,
  isMember = false
): string {
  if (FN_KEYWORDS.has(token)) return P.context;
  if (isMember) {
    const field = Object.values(scenario.slotDefs).find(
      d => d.structId && d.label === token
    );
    if (field) return slotColor(P, field);
  }
  if (extraNames && extraNames[token]) {
    const def = scenario.slotDefs[extraNames[token]];
    if (def) {
      if (def.structId && scenario.structs[def.structId]) {
        return structColor(P, scenario.structs[def.structId]);
      }
      return slotColor(P, def);
    }
  }
  const directStruct = Object.values(scenario.structs).find(
    s => s.frameId === frameId && s.name === token
  );
  if (directStruct) return structColor(P, directStruct);
  const direct = Object.values(scenario.slotDefs).find(
    d => d.frameId === frameId && !d.structId && d.name === token
  );
  if (direct) return slotColor(P, direct);
  const inMain = Object.values(scenario.slotDefs).find(
    d => d.frameId === 'main' && !d.structId && d.name === token
  );
  if (inMain) return slotColor(P, inMain);
  return P.fg;
}

function renderColoredText(
  x: number,
  y: number,
  str: string,
  size: number,
  P: Palette,
  scenario: FnScenario,
  frameId: string,
  extraNames?: Record<string, string>,
  mutedContext = false
): string {
  let out = '';
  let cx = x;
  let isMember = false;
  for (const token of str.split(/(\b[A-Za-z_]\w*\b)/)) {
    if (!token) continue;
    const color = mutedContext
      ? P.context
      : colorForToken(token, P, scenario, frameId, extraNames, isMember);
    out += text(cx, y, token, size, color);
    isMember = /(\.|->)$/.test(token);
    cx += token.length * size * CHAR;
  }
  return out;
}

function renderPaneText(
  x: number,
  y: number,
  pane: string,
  a: number,
  b: number,
  expr: [number, number] | undefined,
  P: Palette,
  scenario: FnScenario,
  frameId: string,
  size = PANE_SIZE
): string {
  const ch = size * CHAR;
  if (!expr) {
    return renderColoredText(x, y, pane.slice(a, b), size, P, scenario, frameId);
  }
  const cuts = [a, Math.min(b, Math.max(a, expr[0])), Math.min(b, Math.max(a, expr[1])), b];
  let out = '';
  for (let i = 0; i < 3; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    if (from >= to) continue;
    const px = x + (from - a) * ch;
    const part = pane.slice(from, to);
    out += renderColoredText(px, y, part, size, P, scenario, frameId, undefined, i !== 1);
  }
  return out;
}

function exprBg(
  x: number,
  y: number,
  expr: [number, number] | undefined,
  P: Palette,
  size = PANE_SIZE
): string {
  if (!expr || expr[0] === expr[1]) return '';
  const ch = size * CHAR;
  const bx = x + expr[0] * ch - 4;
  const bw = (expr[1] - expr[0]) * ch + 8;
  return rect(bx, y - size - 5, bw, size + 14, P.highlight, 'none', 6);
}

function flyingPill(
  value: string,
  color: string,
  path: string,
  begin: number,
  travel: number,
  end: number,
  P: Palette,
  size = PANE_SIZE
): string {
  const ch = size * CHAR;
  const half = Math.max(24, (value.length * ch) / 2 + 11);
  return (
    `<g opacity="0">${fade(0, 0.55, 0.2, begin)}${fade(0.55, 0, 0.2, end - 0.15)}` +
    `<path d="${path}" fill="none" stroke="${color}" stroke-width="3"/></g>` +
    `<g opacity="0">${fade(0, 1, 0.12, begin)}${hide(end)}` +
    rect(-half, -22, 2 * half, 44, P.panel, color, 9, 2.5) +
    text(0, 9, value, size, P.fg, 'middle') +
    `<animateMotion begin="${round(begin)}s" dur="${round(travel)}s" path="${path}" keyPoints="0;1" ${EASE} fill="freeze"/></g>`
  );
}

// ============================================================================
// Tangent-aligned curved arrows (arrowheads align to the arrow curve!)
// ============================================================================

function drawTangentArrow(
  sx: number,
  sy: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  ex: number,
  ey: number,
  color: string,
  P: Palette,
  opts: {
    dashed?: boolean;
    dimmed?: boolean;
    strokeWidth?: number;
    growAt?: number | null;
    followAt?: number | null;
    fadeOutAt?: number | null;
  } = {}
): string {
  // Compute exact tangent vector at t = 1 of the cubic Bezier: (ex - c2x, ey - c2y).
  let dx = ex - c2x;
  let dy = ey - c2y;
  if (Math.hypot(dx, dy) < 1e-3) {
    dx = ex - c1x;
    dy = ey - c1y;
  }
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const angle = Math.atan2(dy, dx) * (180 / Math.PI);

  // Pull the line endpoint back slightly along the tangent so the stroke never pokes past the tip.
  const lx = ex - ux * 5;
  const ly = ey - uy * 5;
  const d = `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(lx)} ${round(ly)}`;
  const dFull = `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(ex)} ${round(ey)}`;

  const head = `<path d="M -11 -6 L 0 0 L -11 6 Z" fill="${color}" transform="translate(${round(ex)} ${round(ey)}) rotate(${round(angle)})"/>`;
  const grow = opts.growAt !== null && opts.growAt !== undefined ? ` data-grow="${round(opts.growAt)}"` : '';
  const dash = opts.dashed ? ' stroke-dasharray="7 5"' : '';
  const sw = opts.strokeWidth ?? 2.5;

  let g = '<g>';
  if (opts.fadeOutAt !== null && opts.fadeOutAt !== undefined) {
    g += fade(1, 0, 0.35, opts.fadeOutAt);
  }
  g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="${sw + 5.5}"${grow}/>`;
  g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash}${grow}/>`;
  if (opts.growAt !== null && opts.growAt !== undefined) {
    g += `<g opacity="0">${fade(0, 1, 0.15, opts.growAt + 0.42)}${head}</g>`;
  } else {
    g += head;
  }
  if (opts.followAt !== null && opts.followAt !== undefined) {
    g += `<path d="${dFull}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" data-follow="${round(opts.followAt)}"/>`;
  }
  g += '</g>';
  return opts.dimmed ? `<g opacity="${DIM}">${g}</g>` : g;
}

// ============================================================================
// Code Panel
// ============================================================================

function codePanelWidth(scenario: FnScenario): number {
  const maxChars = Math.max(...scenario.source.map(s => s.length));
  return Math.max(380, Math.ceil(CODE_GUTTER + 14 + maxChars * CODE_CHAR + 30));
}

function renderCodePanel(
  scenario: FnScenario,
  step: FnStep,
  prev: FnStep | null,
  P: Palette,
  animate: boolean,
  x: number,
  y: number,
  w: number,
  h: number
): { markup: string; lineYs: number[] } {
  const gutterExtra = 12;
  const topPad = 48;
  const lineYs = scenario.source.map((_, i) => y + topPad + i * LINE);
  let out = rect(x, y, w, h, P.panel, 'none', 8);

  // Paused caller lines (dimmed highlight + subtle gutter marker).
  const pausedFrames = step.frames.filter(f => f.status === 'paused' && f.pausedLine !== undefined);
  for (const pf of pausedFrames) {
    const py = lineYs[pf.pausedLine!];
    const lineText = scenario.source[pf.pausedLine!];
    const trimmed = lineText.trimStart();
    const lead = lineText.length - trimmed.length;
    const hlX = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR - 4;
    const hlW = trimmed.replace(/;\s*$/, '').length * CODE_CHAR + 8;
    out += `<g opacity="0.42">${rect(hlX, py - 29, hlW, 38, P.highlight, 'none', 6)}</g>`;
    out += rect(x + 8, py - 30, 4, 40, P.tether, 'none', 0);
  }

  // Active line stripe + highlight.
  const curY = lineYs[step.line];
  const srcLine = scenario.source[step.line];
  const trimmed = srcLine.trimStart();
  const leadSpaces = srcLine.length - trimmed.length;
  const hlX = x + CODE_GUTTER + gutterExtra + leadSpaces * CODE_CHAR - 4;
  const hlW = trimmed.replace(/;\s*$/, '').length * CODE_CHAR + 8;
  const stripeColor =
    step.op?.kind === 'write'
      ? P.write
      : step.op?.kind === 'return_eval' || step.op?.kind === 'return_sub'
        ? P.vars[4]
        : step.op?.kind === 'teardown'
          ? P.muted
          : P.read;

  const lineChanged = animate && prev !== null && prev.line !== step.line;
  let stripe = rect(x + 8, curY - 30, 4, 42, stripeColor, 'none', 0);
  let hl = rect(hlX, curY - 29, hlW, 38, P.highlight, 'none', 6);
  if (lineChanged && prev) {
    const oldY = lineYs[prev.line];
    const oldLine = scenario.source[prev.line];
    const oldTrim = oldLine.trimStart();
    const oldLead = oldLine.length - oldTrim.length;
    const oldHlX = x + CODE_GUTTER + gutterExtra + oldLead * CODE_CHAR - 4;
    const oldHlW = oldTrim.replace(/;\s*$/, '').length * CODE_CHAR + 8;
    stripe = animated(stripe, animateAttr('y', oldY - 30, curY - 30, 0.35));
    hl = animated(
      hl,
      animateAttr('x', oldHlX, hlX, 0.35) +
        animateAttr('y', oldY - 29, curY - 29, 0.35) +
        animateAttr('width', oldHlW, hlW, 0.35)
    );
  }
  out += stripe + hl;

  // Source lines.
  scenario.source.forEach((line, i) => {
    const scope = scenario.lineScopes[i];
    out += text(x + 22 + gutterExtra, lineYs[i], i + 1, 18, P.muted);
    out += renderColoredText(
      x + CODE_GUTTER + gutterExtra,
      lineYs[i],
      line,
      CODE_SIZE,
      P,
      scenario,
      scope.frameId,
      scope.names
    );
  });

  return { markup: out, lineYs };
}

// ============================================================================
// Physical Stack Layout (flush regular vars, struct breaks, cut-outs, slivers)
// ============================================================================

interface PlacedCell {
  physId: string;
  col: number;
  address: number;
  size: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** True if this slot is a hollow reference pill rather than a memory cell. */
  isRef: boolean;
}

interface PlacedCutout {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  startAddress: number;
  size: number;
  frameId: string;
  reason: string;
}

interface PlacedSliver {
  sliver: BookkeepingSliver;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PlacedStruct {
  def: StructDef;
  x: number;
  y: number;
  w: number;
  h: number;
}

function cellWidthFor(def: SlotDef): number {
  if (def.kind === 'ref') return Math.max(102, Math.ceil(def.name.length * 20 * CHAR + 34));
  if (def.size === 1) return Math.max(58, Math.ceil(def.label.length * 20 * CHAR + 20));
  if (def.size === 8) return Math.max(100, Math.ceil(def.label.length * 21 * CHAR + 24));
  return Math.max(82, Math.ceil(def.label.length * 21 * CHAR + 22));
}

function isSlotTargeted(step: FnStep, slotId: string): boolean {
  const op = step.op;
  if (!op) return false;
  if (op.kind === 'read' || op.kind === 'write' || op.kind === 'addr' || op.kind === 'claim_uninit') {
    return op.slotId === slotId;
  }
  if (op.kind === 'pass_arg') {
    return op.arg.paramId === slotId || op.arg.targetSlotId === slotId;
  }
  if (op.kind === 'alias') return op.refSlotId === slotId || op.targetSlotId === slotId;
  if (op.kind === 'deref') return op.ptrSlotId === slotId || op.targetSlotId === slotId;
  if (op.kind === 'return_eval') return op.readSlotId === slotId;
  return false;
}

function slotHighlightColor(op: FnStepOp | null, slotId: string, P: Palette): string | null {
  if (!op) return null;
  if ((op.kind === 'read' || op.kind === 'addr') && op.slotId === slotId) {
    return op.kind === 'read' && op.garbage ? P.error : P.read;
  }
  if (op.kind === 'write' && op.slotId === slotId) return P.write;
  if (op.kind === 'pass_arg' && op.arg.paramId === slotId) return P.write;
  if (op.kind === 'pass_arg' && op.arg.targetSlotId === slotId) return P.fg;
  if (op.kind === 'deref' && op.targetSlotId === slotId) return P.fg;
  if (op.kind === 'alias' && op.targetSlotId === slotId) return P.fg;
  if (op.kind === 'return_eval' && op.readSlotId === slotId) return P.read;
  if (op.kind === 'claim_uninit' && op.slotId === slotId) return P.write;
  return null;
}

// ============================================================================
// Main Unified Renderer
// ============================================================================

export function renderUnified(input: RenderInput): RenderResult {
  const { scenario, stepIndex, P, animate, spacing } = input;
  const step = scenario.steps[stepIndex];
  const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
  const op = animate ? step.op : null;
  const uid = scenario.id;

  const tooltips: Record<string, TooltipData> = {};

  const codeX = MARGIN;
  const codeW = codePanelWidth(scenario);
  const tetherChannelW = 58;
  const rightX = codeX + codeW + tetherChannelW;

  const hasArc = scenario.slotOrder.some(
    id => scenario.slotDefs[id].kind === 'ptr' || scenario.slotDefs[id].kind === 'ref'
  );
  const hasStruct = Object.keys(scenario.structs).length > 0;
  const frameTopY = hasArc ? 112 : 58;
  const cellY = frameTopY + (hasStruct ? 68 : 48);
  const frameH = CELL + (hasStruct ? 132 : 84);

  // Lay out physical columns, structs, alignment cut-outs, and inter-frame bookkeeping slivers.
  const placedPhys = new Map<string, PlacedCell>();
  const placedStructs = new Map<string, PlacedStruct>();
  const placedCutouts: PlacedCutout[] = [];
  const placedSlivers: PlacedSliver[] = [];
  const frameBoundsByFrameId = new Map<string, { x: number; y: number; w: number; h: number }>();

  const regularGap = spacing === 'flush' ? 0 : GAP;

  let cursorX = rightX;
  for (const colDef of scenario.frameColumns) {
    // Inter-frame bookkeeping sliver before this column?
    const sliver = scenario.slivers.find(s => s.beforeFrameCol === colDef.col);
    if (sliver) {
      cursorX += 8;
      placedSlivers.push({ sliver, x: cursorX, y: cellY, w: SLIVER_W, h: CELL });
      const prevColFrame = step.frames.find(f => f.col === colDef.col - 1);
      const dynamicLine = prevColFrame?.pausedLine !== undefined ? prevColFrame.pausedLine + 1 : null;
      tooltips[sliver.id] = {
        id: sliver.id,
        title: sliver.title,
        entries: sliver.entries.map(e => ({
          range: `${sliver.startAddress + e.offset}–${sliver.startAddress + e.offset + e.size - 1} (${e.size} B)`,
          label: e.label,
          detail:
            dynamicLine !== null && e.label === 'Return address'
              ? `Instruction address to resume ${prevColFrame!.fnName} (line ${dynamicLine})`
              : e.detail,
        })),
        footnote: 'Managed automatically by the call; not directly named in C++.',
      };
      cursorX += SLIVER_W + 8;
    }

    // Collect distinct physical slots in this column, sorted by address.
    const colSlotsAll = scenario.slotOrder
      .map(id => scenario.slotDefs[id])
      .filter(d => colDef.frameIds.includes(d.frameId));

    const physOrder: SlotDef[] = [];
    const seenPhys = new Set<string>();
    for (const d of colSlotsAll) {
      if (!seenPhys.has(d.physId)) {
        seenPhys.add(d.physId);
        physOrder.push(d);
      }
    }

    const padX = 14;
    const colStartX = cursorX;
    let cx = colStartX + padX;
    let prevStructId: string | undefined;
    let prevEndAddr: number | null = null;

    physOrder.forEach((d, idx) => {
      const sameStruct = Boolean(d.structId && d.structId === prevStructId);
      if (idx > 0) {
        if (sameStruct) {
          // Inside a struct: check for alignment padding cut-out between fields.
          if (prevEndAddr !== null && d.address > prevEndAddr) {
            const padBytes = d.address - prevEndAddr;
            const cutW = Math.max(28, padBytes * 12);
            const cutId = `cut-${uid}-${d.structId}-${prevEndAddr}`;
            placedCutouts.push({
              id: cutId,
              x: cx,
              y: cellY,
              w: cutW,
              h: CELL,
              startAddress: prevEndAddr,
              size: padBytes,
              frameId: d.frameId,
              reason: `Alignment padding before ${d.type} ${d.label}`,
            });
            tooltips[cutId] = {
              id: cutId,
              title: `Alignment padding (${prevEndAddr}–${d.address - 1}, ${padBytes} B)`,
              entries: [
                {
                  range: `${prevEndAddr}–${d.address - 1} (${padBytes} B)`,
                  label: 'Unused padding',
                  detail: `Inserted so ${d.type} ${d.label} starts at ${d.size}-byte aligned address ${d.address}`,
                },
              ],
            };
            cx += cutW;
          }
        } else {
          // Top-level boundary between items inside a frame:
          // Structs break flush cell pairing so their outer frame clears adjacent cells.
          if (prevStructId || d.structId) {
            cx += STRUCT_BREAK;
          } else {
            cx += regularGap;
          }
        }
      } else if (d.structId) {
        cx += FRAME.side + 2;
      }

      // Compute width as max across all slots sharing this physId (so reuse names fit).
      const sharers = colSlotsAll.filter(s => s.physId === d.physId);
      const w = Math.max(...sharers.map(cellWidthFor));
      placedPhys.set(d.physId, {
        physId: d.physId,
        col: colDef.col,
        address: d.address,
        size: d.size,
        x: cx,
        y: cellY,
        w,
        h: CELL,
        isRef: d.kind === 'ref',
      });
      cx += w;
      prevStructId = d.structId;
      prevEndAddr = d.address + d.size;
    });

    if (prevStructId) cx += FRAME.side + 2;
    const colRightX = cx + padX;

    // Compute per-frame bounding box for every frameId that can live in this column!
    // (In Scenario 7, `seed` wraps just `84`, while `peek` expands to wrap `84, 88, 92`!)
    for (const fid of colDef.frameIds) {
      const fSlots = colSlotsAll.filter(d => d.frameId === fid);
      const boxes = fSlots.map(d => placedPhys.get(d.physId)!);
      const minX = Math.min(...boxes.map(b => b.x)) - padX - (fSlots[0]?.structId ? FRAME.side + 2 : 0);
      const maxX = Math.max(...boxes.map(b => b.x + b.w)) + padX + (fSlots[fSlots.length - 1]?.structId ? FRAME.side + 2 : 0);
      const tabLabel = scenario.steps[0]?.frames.find(f => f.id === fid)?.fnName ?? fid;
      const tabW = Math.max(58, tabLabel.length * 16 * CHAR + 20);
      const hasOutgoingArc = fSlots.some(d => d.kind === 'ptr' || d.kind === 'ref');
      const minWForArc = hasOutgoingArc ? tabW + 46 : 108;
      frameBoundsByFrameId.set(fid, {
        x: minX,
        y: frameTopY,
        w: Math.max(minWForArc, maxX - minX),
        h: frameH,
      });
    }

    cursorX = colRightX;
  }

  // Place struct bounding boxes around their field cells.
  for (const s of Object.values(scenario.structs)) {
    const fCells = s.fieldIds.map(id => placedPhys.get(scenario.slotDefs[id].physId)!);
    const minX = Math.min(...fCells.map(c => c.x));
    const maxX = Math.max(...fCells.map(c => c.x + c.w));
    placedStructs.set(s.id, {
      def: s,
      x: minX,
      y: cellY,
      w: maxX - minX,
      h: CELL,
    });
  }

  const slotCell = (slotId: string): PlacedCell | undefined => {
    const def = scenario.slotDefs[slotId];
    return def ? placedPhys.get(def.physId) : undefined;
  };

  const rightW = Math.max(540, cursorX - rightX);

  // Reserve vertical space for suspended caller panes + active execution pane below memory.
  const maxPausedDepth = scenario.id === 'nested' ? 2 : 1;
  const suspTopY = frameTopY + frameH + 26;
  const suspW = Math.round(rightW * 0.80);
  const slotY = (idx: number): number => suspTopY + idx * (SUSP_H + SUSP_GAP);
  const activePaneY = suspTopY + maxPausedDepth * (SUSP_H + SUSP_GAP) + 12;
  const rightBottom = activePaneY + ACTIVE_PANE_H + 22;

  const codeH = Math.max(scenario.source.length * LINE + 38, rightBottom - MARGIN);
  const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
  const width = rightX + rightW + MARGIN;

  // SVG <defs> for animated diagonal-striped border, alignment cut-out hatch, and bookkeeping sliver stripes.
  const stripeId = `cv-stripe-${uid}`;
  const hatchId = `cv-hatch-${uid}`;
  const sliverPatId = `cv-sliver-${uid}`;
  const stripeAnim =
    animate && op?.kind === 'enter'
      ? `<animate attributeName="x" from="0" to="16" dur="0.55s" begin="0.05s" ${EASE} fill="freeze"/>`
      : '';

  let out =
    `<defs>` +
    `<pattern id="${stripeId}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    stripeAnim +
    `<rect width="12" height="12" fill="${P.panel}"/>` +
    `<rect width="5" height="12" fill="${P.tether}" opacity="0.85"/>` +
    `</pattern>` +
    `<pattern id="${hatchId}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">` +
    `<line x1="0" y1="0" x2="0" y2="9" stroke="${P.gapStroke}" stroke-width="2.5" opacity="0.65"/>` +
    `</pattern>` +
    `<pattern id="${sliverPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect width="8" height="8" fill="${P.deadFill}"/>` +
    `<line x1="0" y1="0" x2="0" y2="8" stroke="${P.gapStroke}" stroke-width="2.2" opacity="0.85"/>` +
    `</pattern>` +
    `</defs>`;

  // 1. Code Panel
  const codeRendered = renderCodePanel(scenario, step, prev, P, animate, codeX, MARGIN, codeW, codeH);
  out += codeRendered.markup;

  // 2. Tethers (dimmed tethers for paused callers + bright tether for active pane!)
  const pausedCallers = step.frames.filter(f => f.status === 'paused' && f.pausedPane && f.pausedLine !== undefined);
  const prevPausedCallers = prev
    ? prev.frames.filter(f => f.status === 'paused' && f.pausedPane && f.pausedLine !== undefined)
    : [];

  const activeTetherX = codeX + codeW + tetherChannelW - 18;
  const pausedLaneX = (idx: number): number => codeX + codeW + 14 + idx * 11;
  const makeTetherPath = (line: number, laneX: number, targetY: number): string =>
    `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(laneX)} V ${round(targetY)} H ${round(rightX)}`;

  const activeMidY = activePaneY + ACTIVE_PANE_H / 2;

  // Draw dimmed tethers for paused callers.
  pausedCallers.forEach((pf, idx) => {
    const lane = pausedLaneX(idx);
    const targetY = slotY(idx) + SUSP_H / 2;
    const dNow = makeTetherPath(pf.pausedLine!, lane, targetY);
    const justEntered = animate && op?.kind === 'enter' && pf.id === op.callerFrameId;
    if (justEntered) {
      // Animate tether smoothly from active pane up to its shrunk suspended slot, dimming along the way!
      const dFrom = makeTetherPath(pf.pausedLine!, activeTetherX, activeMidY);
      out +=
        `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2" opacity="1">` +
        animateAttr('d', dFrom, dNow, 0.5, 0.05) +
        `<animate attributeName="opacity" from="1" to="0.42" dur="0.5s" begin="0.05s" ${EASE} fill="freeze"/>` +
        `</path>`;
    } else {
      out += `<path d="${dNow}" fill="none" stroke="${P.tether}" stroke-width="1.8" opacity="0.42"/>`;
    }
  });

  // Draw active tether (animating cleanly on line move, enter, or return_sub / void teardown!).
  const activeD = makeTetherPath(step.line, activeTetherX, activeMidY);
  const returningCallerFrame =
    animate && (op?.kind === 'return_sub' || op?.kind === 'teardown') && prev
      ? prevPausedCallers.find(f => f.id === op.callerFrameId)
      : undefined;

  if (animate && op?.kind === 'enter') {
    out +=
      `<g opacity="0">${fade(0, 1, 0.3, 0.28)}` +
      `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>` +
      `</g>`;
  } else if (returningCallerFrame) {
    const prevIdx = prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id);
    const fromLane = pausedLaneX(Math.max(0, prevIdx));
    const fromY = slotY(Math.max(0, prevIdx)) + SUSP_H / 2;
    const dFrom = makeTetherPath(returningCallerFrame.pausedLine!, fromLane, fromY);
    const beginAt = op?.kind === 'return_sub' ? 0.85 : 0.15;
    out +=
      `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2.2" opacity="0.42">` +
      animateAttr('d', dFrom, activeD, 0.45, beginAt) +
      `<animate attributeName="opacity" from="0.42" to="1" dur="0.45s" begin="${round(beginAt)}s" ${EASE} fill="freeze"/>` +
      `</path>`;
  } else if (animate && prev && prev.line !== step.line) {
    const oldD = makeTetherPath(prev.line, activeTetherX, activeMidY);
    out += animated(
      `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`,
      animateAttr('d', oldD, activeD, 0.35)
    );
  } else {
    out += `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`;
  }

  // 3. Inter-frame bookkeeping slivers (hoverable!)
  for (const ps of placedSlivers) {
    const nextFrame = step.frames.find(f => f.col === ps.sliver.beforeFrameCol);
    const isLit = nextFrame && (nextFrame.status === 'active' || nextFrame.status === 'paused');
    const sliverOpacity = isLit ? 0.92 : 0.48;
    const cx = ps.x + ps.w / 2;
    const cy = ps.y + ps.h / 2;
    out +=
      `<g class="proto-tip-target" data-tip-id="${esc(ps.sliver.id)}" tabindex="0" role="button" ` +
      `aria-label="${esc(ps.sliver.title)}" opacity="${sliverOpacity}">` +
      // Subtle vertical guide ticks above/below sliver
      `<line x1="${round(cx)}" y1="${round(frameTopY + 12)}" x2="${round(cx)}" y2="${round(ps.y - 20)}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="3 4"/>` +
      `<line x1="${round(cx)}" y1="${round(ps.y + ps.h + 6)}" x2="${round(cx)}" y2="${round(frameTopY + frameH - 8)}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="3 4"/>` +
      // Address bump caption above sliver
      text(cx, ps.y - 10, `+${ps.sliver.size}`, 12, P.grey, 'middle') +
      // Narrow striped sliver body
      `<rect class="proto-sliver-box" x="${round(ps.x)}" y="${round(ps.y)}" width="${round(ps.w)}" height="${round(ps.h)}" rx="3" ` +
      `fill="url(#${sliverPatId})" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="4 3"/>` +
      // Subtle 3-dot affordance indicating hoverable hidden details
      `<circle cx="${round(cx)}" cy="${round(cy - 8)}" r="1.8" fill="${P.muted}"/>` +
      `<circle cx="${round(cx)}" cy="${round(cy)}" r="1.8" fill="${P.muted}"/>` +
      `<circle cx="${round(cx)}" cy="${round(cy + 8)}" r="1.8" fill="${P.muted}"/>` +
      // Expanded transparent hit box so it's easy to hover
      `<rect x="${round(ps.x - 5)}" y="${round(ps.y - 22)}" width="${round(ps.w + 10)}" height="${round(ps.h + 32)}" fill="transparent"/>` +
      `</g>`;
  }

  // 4. Stack Frame Containers (Variant C style, NO `()` after function name!)
  for (const f of step.frames) {
    const fr = frameBoundsByFrameId.get(f.id);
    if (!fr) continue;
    const prevF = prev?.frames.find(pf => pf.col === f.col);
    const prevFr = prevF ? frameBoundsByFrameId.get(prevF.id) : undefined;

    const active = f.status === 'active';
    const unused = f.status === 'unused';
    const dead = f.status === 'dead';
    const stroke = active ? P.read : unused || dead ? P.deadStroke : P.tether;
    const dash = unused || dead ? ' stroke-dasharray="6 5"' : '';
    const tabLabel = f.fnName; // No () after function name!
    const tabW = Math.max(58, tabLabel.length * 16 * CHAR + 20);

    const widthChanged = animate && prevFr && prevFr.w !== fr.w;
    let frameRect =
      `<rect x="${round(fr.x)}" y="${round(fr.y)}" width="${round(fr.w)}" height="${round(fr.h)}" rx="9" ` +
      `fill="${dead || unused ? P.deadFill : 'none'}" stroke="${stroke}" stroke-width="${active ? 2.5 : 1.8}"${dash}/>`;
    if (widthChanged && prevFr) {
      frameRect = animated(frameRect, animateAttr('width', prevFr.w, fr.w, 0.4));
    }

    let box =
      frameRect +
      `<rect x="${round(fr.x + 10)}" y="${round(fr.y - 13)}" width="${round(tabW)}" height="24" rx="6" ` +
      `fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` +
      text(
        fr.x + 10 + tabW / 2,
        fr.y + 4,
        tabLabel,
        15,
        active ? P.bg : unused || dead ? P.grey : P.muted,
        'middle'
      );

    const tearing = animate && op?.kind === 'teardown' && op.frameId === f.id;
    if (tearing) {
      box = `<g opacity="1">${fade(1, 0.45, 0.45, 0.15)}${box}</g>`;
    } else if (unused || dead) {
      box = `<g opacity="0.45">${box}</g>`;
    }
    out += box;
  }

  // 5. Marked alignment padding cut-outs (hoverable!)
  for (const cut of placedCutouts) {
    const ownerFrame = step.frames.find(f => f.id === cut.frameId);
    const frameOn = ownerFrame && (ownerFrame.status === 'active' || ownerFrame.status === 'paused');
    const opVal = frameOn ? 0.9 : 0.45;
    const cx = cut.x + cut.w / 2;
    const cy = cut.y + cut.h / 2;
    out +=
      `<g class="proto-tip-target" data-tip-id="${esc(cut.id)}" tabindex="0" role="button" ` +
      `aria-label="${esc(cut.reason)}" opacity="${opVal}">` +
      `<rect class="proto-cutout-box" x="${round(cut.x + 1.5)}" y="${round(cut.y + 1.5)}" ` +
      `width="${round(cut.w - 3)}" height="${round(cut.h - 3)}" fill="url(#${hatchId})" ` +
      `stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 4"/>` +
      text(cx, cy + 5, `${cut.size}B`, 12, P.grey, 'middle') +
      `<rect x="${round(cut.x)}" y="${round(cut.y)}" width="${round(cut.w)}" height="${round(cut.h)}" fill="transparent"/>` +
      `</g>`;
  }

  // 6. Struct frames (around their field cells, breaking regular cell pairing!)
  for (const ps of placedStructs.values()) {
    const f = step.frames.find(fr => fr.id === ps.def.frameId);
    if (!f) continue;
    const fieldSnaps = ps.def.fieldIds.map(id => step.slots[id]);
    const anyLive = fieldSnaps.some(sn => sn?.state === 'live');
    const anyDead = !anyLive && fieldSnaps.some(sn => sn?.state === 'dead');
    const col = anyLive ? structColor(P, ps.def) : P.deadStroke;
    const frameBox = {
      x: ps.x - FRAME.side,
      y: ps.y - 30,
      w: ps.w + 2 * FRAME.side,
      h: ps.h + 62,
    };
    const isDimmed = f.status === 'paused' && !ps.def.fieldIds.some(id => isSlotTargeted(step, id));
    const tearing = animate && op?.kind === 'teardown' && op.frameId === ps.def.frameId;

    let markup =
      rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, 'none', col, 6, FRAME.stroke) +
      (!anyDead
        ? text(
            ps.x + ps.w / 2,
            frameBox.y + frameBox.h + 24,
            ps.def.name,
            20,
            anyLive ? col : P.grey,
            'middle'
          )
        : '');

    if (tearing) {
      markup =
        rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, 'none', col, 6, FRAME.stroke) +
        `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` +
        text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, col, 'middle') +
        `</g>`;
    }
    if (!anyLive && !anyDead) {
      markup = `<g opacity="${DIM}">${markup}</g>`;
    } else if (isDimmed || anyDead) {
      markup = `<g opacity="${DIM}">${markup}</g>`;
    }
    out += markup;
  }

  // 7. Physical Memory Cells & Reference Pills (all rendered from step 0; dimmed until used!)
  // Map each physical slot to whichever SlotDef currently owns it (from the active frame in that column).
  for (const phys of placedPhys.values()) {
    const colFrame = step.frames.find(f => f.col === phys.col);
    const owningDef = colFrame
      ? Object.values(scenario.slotDefs).find(d => d.physId === phys.physId && d.frameId === colFrame.id)
      : undefined;

    if (!owningDef) {
      // Unclaimed stack memory slot (e.g. addresses 88, 92 while `seed` only uses 84):
      // drawn dimmed as unused memory so nothing pops in later!
      out +=
        `<g opacity="${DIM}">` +
        text(phys.x + 3, phys.y - 10, phys.address, 15, P.grey) +
        rect(phys.x, phys.y, phys.w, phys.h, P.deadFill, 'none', 0) +
        rect(phys.x + 1.5, phys.y + 1.5, phys.w - 3, phys.h - 3, 'none', P.deadStroke, 0, 3) +
        `</g>`;
      continue;
    }

    const snap = step.slots[owningDef.id];
    const prevSnap = prev?.slots[owningDef.id];
    const isUnused = snap.state === 'unused';
    const isDead = snap.state === 'dead';
    const isLive = snap.state === 'live';
    const col = slotColor(P, owningDef);

    // Reference parameter (`int&`): hollow rounded pill with ONLY its name (no "alias"/"ref" text)!
    if (owningDef.kind === 'ref') {
      const pillCx = phys.x + phys.w / 2;
      const pillCy = phys.y + phys.h / 2;
      const binding = animate && op?.kind === 'pass_arg' && op.arg.paramId === owningDef.id;
      const aliasing = animate && op?.kind === 'alias' && op.refSlotId === owningDef.id;
      const tearing = animate && op?.kind === 'teardown' && op.frameId === owningDef.frameId;

      const pillStroke = isLive ? col : P.deadStroke;
      const pillTextCol = isLive ? col : P.grey;
      let pill =
        `<rect x="${round(phys.x + 4)}" y="${round(pillCy - 22)}" width="${round(phys.w - 8)}" height="44" rx="22" ` +
        `fill="${P.bg}" stroke="${pillStroke}" stroke-width="${isLive ? 2.5 : 2}"${isUnused || isDead ? ' stroke-dasharray="5 4"' : ''}/>` +
        text(pillCx, pillCy + 7, owningDef.name, 20, pillTextCol, 'middle');

      if (aliasing) {
        pill +=
          `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.4, 0.85)}` +
          `<rect x="${round(phys.x + 4)}" y="${round(pillCy - 22)}" width="${round(phys.w - 8)}" height="44" rx="22" fill="${col}"/>` +
          `</g>`;
      }
      if (binding) {
        pill =
          `<g opacity="${DIM}">${hide(0.25)}${rect(phys.x + 4, pillCy - 22, phys.w - 8, 44, P.bg, P.deadStroke, 22, 2)}` +
          text(pillCx, pillCy + 7, owningDef.name, 20, P.grey, 'middle') +
          `</g><g opacity="0">${show(0.25)}${pill}</g>`;
      } else if (tearing) {
        pill = `<g opacity="1">${fade(1, 0.4, 0.45, 0.15)}${pill}</g>`;
      } else if (isUnused || isDead) {
        pill = `<g opacity="${DIM}">${pill}</g>`;
      }
      out += pill;
      continue;
    }

    // Standard memory cell (with inset 3px border inside `[x, x+w]`!)
    const isWriting =
      animate &&
      ((op?.kind === 'write' && op.slotId === owningDef.id) ||
        (op?.kind === 'pass_arg' && op.arg.paramId === owningDef.id));
    const isTearing = animate && op?.kind === 'teardown' && op.frameId === owningDef.frameId;
    const isClaimingUninit = animate && op?.kind === 'claim_uninit' && op.slotId === owningDef.id;
    const isEnteringReuse =
      animate && op?.kind === 'enter' && op.frameId === owningDef.frameId && Boolean(snap.reusedFrom);
    const writeAt = T.prepare + T.travel;

    const framePaused = colFrame?.status === 'paused' && !isSlotTargeted(step, owningDef.id);
    const strokeCol = isLive ? (snap.garbage ? P.write : col) : P.deadStroke;
    const fillCol = isLive ? P.panel : P.deadFill;
    const addrCol = isLive ? P.muted : P.grey;
    const nameCol = isLive ? col : P.grey;

    let cellMarkup = '';
    // Address label
    cellMarkup += text(phys.x + 3, phys.y - 10, phys.address, 15, addrCol);

    // Cell fill + inset 3px inner border (border completely INSIDE cell bounds!)
    const drawBox = (fill: string, stroke: string, dashed = false): string =>
      rect(phys.x, phys.y, phys.w, phys.h, fill, 'none', 0) +
      `<rect x="${round(phys.x + 1.5)}" y="${round(phys.y + 1.5)}" width="${round(phys.w - 3)}" height="${round(phys.h - 3)}" ` +
      `fill="none" stroke="${stroke}" stroke-width="3"${dashed ? ' stroke-dasharray="6 4"' : ''}/>`;

    if (isWriting && prevSnap?.state === 'unused') {
      // Cell stays dimmed until flying value arrives, then lights up!
      cellMarkup += `<g>${hide(writeAt)}${drawBox(P.deadFill, P.deadStroke)}</g>`;
      cellMarkup += `<g opacity="0">${show(writeAt)}${drawBox(P.panel, col)}</g>`;
    } else {
      cellMarkup += drawBox(fillCol, strokeCol, Boolean(isLive && snap.garbage));
    }

    // Subtle amber warning wash inside uninitialized / reused-garbage cells
    if (isLive && snap.garbage) {
      cellMarkup += `<rect x="${round(phys.x + 3)}" y="${round(phys.y + 3)}" width="${round(phys.w - 6)}" height="${round(phys.h - 6)}" fill="${P.write}" opacity="0.1"/>`;
    }

    // Value text inside cell
    const renderVal = (val: string, colorOverride?: string): string => {
      const size = Math.min(28, (phys.w - 14) / (Math.max(1, val.length) * CHAR));
      const c = colorOverride ?? (val === '?' ? P.error : isDead ? P.grey : P.fg);
      return text(0, size * 0.34, val, round(size), c, 'middle');
    };

    const valCx = phys.x + phys.w / 2;
    const valCy = phys.y + phys.h / 2;
    const prevVal = prevSnap?.value ?? null;
    const curVal = snap.value;

    if (isWriting && curVal !== null) {
      cellMarkup += `<g transform="translate(${round(valCx)} ${round(valCy)})"><g>${pulse(writeAt - 0.15)}`;
      if (prevVal !== null && prevVal !== curVal) {
        cellMarkup += `<g>${hide(writeAt)}${renderVal(prevVal)}</g>`;
      }
      cellMarkup += `<g opacity="0">${show(writeAt)}${renderVal(curVal)}</g>`;
      cellMarkup += `</g></g>`;
    } else if (curVal !== null) {
      const valGroup =
        `<g transform="translate(${round(valCx)} ${round(valCy)})">` +
        (isClaimingUninit || isEnteringReuse ? `<g>${pulse(0.15)}` : '<g>') +
        renderVal(curVal, isDead ? P.grey : snap.garbage ? (curVal === '?' ? P.error : P.write) : undefined) +
        `</g></g>`;
      cellMarkup += isDead ? `<g opacity="0.58">${valGroup}</g>` : valGroup;
    }

    // Variable / field name below cell (disappears on teardown — names disappear, values stay!)
    const nameY = phys.y + phys.h + (owningDef.structId ? 24 : 28);
    const nameSize = owningDef.structId ? 17 : 20;
    if (isTearing) {
      cellMarkup +=
        `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` +
        text(valCx, nameY, owningDef.label, nameSize, col, 'middle') +
        `</g>`;
    } else if (!isDead) {
      if (isWriting && prevSnap?.state === 'unused') {
        cellMarkup +=
          `<g>${hide(writeAt)}${text(valCx, nameY, owningDef.label, nameSize, P.grey, 'middle')}</g>` +
          `<g opacity="0">${show(writeAt)}${text(valCx, nameY, owningDef.label, nameSize, col, 'middle')}</g>`;
      } else {
        cellMarkup += text(valCx, nameY, owningDef.label, nameSize, nameCol, 'middle');
      }
    }

    // Highlight wash & outline during read/write/deref/alias
    const hlCol = slotHighlightColor(op, owningDef.id, P);
    if (animate && hlCol) {
      const hlBegin = op?.kind === 'deref' || op?.kind === 'alias' ? T.prepare + T.follow - 0.15 : 0.08;
      const hlEnd = isWriting ? writeAt + 0.35 : T.prepare + T.travel;
      cellMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, hlBegin)}${fade(1, 0, 0.25, hlEnd)}` +
        `<rect x="${round(phys.x + 3)}" y="${round(phys.y + 3)}" width="${round(phys.w - 6)}" height="${round(phys.h - 6)}" fill="${hlCol}" opacity="0.22"/>` +
        `<rect x="${round(phys.x + 4.5)}" y="${round(phys.y + 4.5)}" width="${round(phys.w - 9)}" height="${round(phys.h - 9)}" fill="none" stroke="${hlCol}" stroke-width="3"/>` +
        `</g>`;
    }

    // Wrap unused / paused / dead cells at DIM opacity (no popping in!)
    if (isUnused && !isWriting) {
      out += `<g opacity="${DIM}">${cellMarkup}</g>`;
    } else if (framePaused) {
      out += `<g opacity="${DIM}">${cellMarkup}</g>`;
    } else if (isDead && !isTearing) {
      out += `<g opacity="0.6">${cellMarkup}</g>`;
    } else {
      out += cellMarkup;
    }
  }

  // 8. Reference (`int&`) and Pointer (`int*`) Curved Arrows with Tangent-Aligned Arrowheads!
  for (const id of scenario.slotOrder) {
    const def = scenario.slotDefs[id];
    if (def.kind !== 'ref' && def.kind !== 'ptr') continue;
    const snap = step.slots[id];
    const prevSnap = prev?.slots[id];
    const targetId = snap.targetId ?? prevSnap?.targetId;
    if (!targetId) continue;

    const from = slotCell(id);
    const to = slotCell(targetId);
    if (!from || !to) continue;

    const col = slotColor(P, def);
    const wasLive = prevSnap?.state === 'live' && Boolean(prevSnap.targetId);
    const isLive = snap.state === 'live' && Boolean(snap.targetId);

    if (def.kind === 'ref') {
      // Smooth curved arc exiting to the right of the function tab pill -> top-right of target cell,
      // approaching diagonally so the tangent-aligned arrowhead follows the curve & clears the tab!
      const fromFr = frameBoundsByFrameId.get(def.frameId);
      const fromFrame = step.frames.find(f => f.id === def.frameId);
      const tabW = Math.max(58, (fromFrame?.fnName ?? def.frameId).length * 16 * CHAR + 20);
      const tabClearX = fromFr ? fromFr.x + 10 + tabW + 10 : from.x + from.w - 22;
      const sx = Math.min(from.x + from.w - 14, Math.max(from.x + from.w * 0.65, tabClearX));
      const sy = from.y + from.h / 2 - 22;
      const ex = to.x + to.w - 14;
      const ey = to.y - 2;
      const archY = frameTopY - 62;
      const spanX = sx - ex;
      const c1x = sx + 4;
      const c1y = archY;
      const c2x = ex + spanX * 0.28;
      const c2y = archY;

      if (isLive) {
        const binding = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
        const aliasing = animate && op?.kind === 'alias' && op.refSlotId === id;
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          strokeWidth: 2.8,
          dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
          growAt: binding ? 0.35 : null,
          followAt: aliasing ? T.prepare : null,
        });
      } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasLive) {
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          strokeWidth: 2.8,
          fadeOutAt: 0.12,
        });
      }
    } else {
      // Pointer (`int*`) arc anchored cleanly right of the function tab pill, tangent-aligned arrowhead!
      const fromFr = frameBoundsByFrameId.get(def.frameId);
      const fromFrame = step.frames.find(f => f.id === def.frameId);
      const tabW = Math.max(58, (fromFrame?.fnName ?? def.frameId).length * 16 * CHAR + 20);
      const tabClearX = fromFr ? fromFr.x + 10 + tabW + 10 : from.x + from.w - 16;
      const sx = Math.min(from.x + from.w - 8, Math.max(from.x + from.w - 18, tabClearX));
      const sy = from.y;
      const ex = to.x + to.w - 18;
      const ey = to.y - 2;
      const archY = frameTopY - 68;
      const spanX = sx - ex;
      const c1x = sx + 4;
      const c1y = archY;
      const c2x = ex + spanX * 0.26;
      const c2y = archY;

      if (isLive) {
        const growing = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
        const following = animate && op?.kind === 'deref' && op.ptrSlotId === id;
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          strokeWidth: 2.5,
          dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
          growAt: growing ? T.prepare + T.travel : null,
          followAt: following ? T.prepare : null,
        });
      } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasLive) {
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          strokeWidth: 2.5,
          fadeOutAt: 0.12,
        });
      }
    }
  }

  // 9. Suspended Caller Execution Panes (shrunk, animated striped border, NO extra text, highlighted call!)
  const renderSuspendedPane = (
    pf: FrameSnapshot,
    idx: number,
    animMode: 'steady' | 'enter_shrink'
  ): string => {
    const sy = slotY(idx);
    const pText = pf.pausedPane!;
    const pSpan = pf.callSpan;
    const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;

    // Inner expression content in local origin (0, 0) so we can cleanly scale + translate it!
    const innerExpr =
      exprBg(0, 0, pSpan, P, baseSize) +
      renderPaneText(0, 0, pText, 0, pText.length, pSpan, P, scenario, pf.id, baseSize);

    if (animMode === 'enter_shrink') {
      const dur = 0.52;
      const beg = 0.05;
      // Outer striped border rect animates from full active pane -> shrunk suspended pane & fades stripes in!
      const stripeRect =
        `<rect x="${round(rightX)}" y="${round(activePaneY)}" width="${round(rightW)}" height="${ACTIVE_PANE_H}" rx="8" fill="url(#${stripeId})" opacity="0">` +
        animateAttr('y', activePaneY, sy, dur, beg) +
        animateAttr('width', rightW, suspW, dur, beg) +
        animateAttr('height', ACTIVE_PANE_H, SUSP_H, dur, beg) +
        `<animate attributeName="opacity" from="0" to="0.95" dur="0.45s" begin="${round(beg + 0.08)}s" ${EASE} fill="freeze"/>` +
        `</rect>`;
      // Inner solid pane background inset by 3.5px reveals the animated striped border cleanly!
      const innerRect =
        `<rect x="${round(rightX + 3.5)}" y="${round(activePaneY + 3.5)}" width="${round(rightW - 7)}" height="${ACTIVE_PANE_H - 7}" rx="5" fill="${P.pane}">` +
        animateAttr('y', activePaneY + 3.5, sy + 3.5, dur, beg) +
        animateAttr('width', rightW - 7, suspW - 7, dur, beg) +
        animateAttr('height', ACTIVE_PANE_H - 7, SUSP_H - 7, dur, beg) +
        `</rect>`;
      // Text + highlighted call span smoothly glide up and scale down!
      const contentG =
        `<g transform="translate(${round(fullTx)} ${round(fullTy)})">` +
        `<animateTransform attributeName="transform" type="translate" from="${round(fullTx)} ${round(fullTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` +
        `<g transform="scale(1)">` +
        `<animateTransform attributeName="transform" type="scale" from="1" to="${SUSP_SCALE}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` +
        innerExpr +
        `</g></g>`;
      return stripeRect + innerRect + contentG;
    }

    // Settled shrunk suspended pane: striped border + highlighted call expression, ZERO extra text!
    return (
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95"/>` +
      `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}"/>` +
      `<g transform="translate(${round(smallTx)} ${round(smallTy)}) scale(${SUSP_SCALE})">${innerExpr}</g>`
    );
  };

  pausedCallers.forEach((pf, idx) => {
    const justEntered = animate && op?.kind === 'enter' && pf.id === op.callerFrameId;
    out += renderSuspendedPane(pf, idx, justEntered ? 'enter_shrink' : 'steady');
  });

  // 10. Main Active Execution Pane (including return_sub & void-teardown expand animations!)
  const maxLen = Math.max(step.pane.length, prev?.pane.length ?? 0, 14);
  const paneSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (maxLen * CHAR)));
  const paneChar = paneSize * CHAR;
  const tx = rightX + 20;
  const ty = activePaneY + ACTIVE_PANE_H / 2 + paneSize * 0.34;

  if (animate && op?.kind === 'return_sub' && prev && returningCallerFrame) {
    // Choreography:
    // 1) Callee's `return X` pane stays briefly at bottom while `X` flies UP into the shrunk caller pane!
    // 2) Inside the shrunk caller pane, the call span collapses into `X` at t = 0.72s.
    // 3) Callee pane fades out (0.55..0.85s), and the caller pane expands down to full size (0.85..1.35s)
    //    as its striped border fades away!
    const prevIdx = Math.max(0, prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id));
    const sy = slotY(prevIdx);
    const before = returningCallerFrame.pausedPane!;
    const [s, e] = op.callSpan;
    const newLen = op.value.length;
    const baseSize = Math.min(
      PANE_SIZE,
      Math.max(20, (rightW - 40) / (Math.max(before.length, step.pane.length, 14) * CHAR))
    );
    const bChar = baseSize * CHAR;
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const landAt = 0.72;
    const expBeg = 0.85;
    const expDur = 0.45;

    // Fading callee pane at bottom
    const calleeSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(prev.pane.length, 14) * CHAR)));
    const calleeTy = activePaneY + ACTIVE_PANE_H / 2 + calleeSize * 0.34;
    out +=
      `<g opacity="1">${fade(1, 0, 0.28, 0.55)}` +
      rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, 'none', 8) +
      exprBg(tx, calleeTy, prev.expr, P, calleeSize) +
      renderPaneText(tx, calleeTy, prev.pane, 0, prev.pane.length, prev.expr, P, scenario, prev.activeFrameId, calleeSize) +
      `</g>`;

    // Returning caller pane: collapses call span at landAt, then expands down to activePaneY!
    const sxLocal = s * bChar;
    const dxLocal = (newLen - (e - s)) * bChar;
    const oldCall = scaleAbout(
      renderPaneText(sxLocal, 0, before, s, e, op.callSpan, P, scenario, op.callerFrameId, baseSize),
      sxLocal + ((e - s) * bChar) / 2,
      -10,
      1,
      0.4,
      landAt - 0.18,
      0.18
    );
    const newVal = scaleAbout(
      renderPaneText(sxLocal, 0, step.pane, s, s + newLen, step.expr, P, scenario, op.callerFrameId, baseSize),
      sxLocal + (newLen * bChar) / 2,
      -10,
      0.4,
      1,
      landAt,
      0.22
    );
    const localContent =
      `<g>${hide(landAt)}${exprBg(0, 0, op.callSpan, P, baseSize)}</g>` +
      `<g opacity="0">${show(landAt)}${exprBg(0, 0, step.expr, P, baseSize)}</g>` +
      renderPaneText(0, 0, before, 0, s, op.callSpan, P, scenario, op.callerFrameId, baseSize) +
      `<g>${hide(landAt)}${oldCall}</g>` +
      `<g opacity="0">${show(landAt)}${newVal}</g>` +
      glide(
        renderPaneText(e * bChar, 0, before, e, before.length, op.callSpan, P, scenario, op.callerFrameId, baseSize),
        dxLocal,
        landAt + 0.04,
        0.24
      );

    out +=
      // Striped border fades out as pane expands back down
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95">` +
      animateAttr('y', sy, activePaneY, expDur, expBeg) +
      animateAttr('width', suspW, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H, ACTIVE_PANE_H, expDur, expBeg) +
      `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `</rect>` +
      `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}">` +
      animateAttr('x', rightX + 3.5, rightX, expDur, expBeg) +
      animateAttr('y', sy + 3.5, activePaneY, expDur, expBeg) +
      animateAttr('width', suspW - 7, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) +
      `</rect>` +
      `<g transform="translate(${round(smallTx)} ${round(smallTy)})">` +
      `<animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `<g transform="scale(${SUSP_SCALE})">` +
      `<animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      localContent +
      `</g></g>`;

    // Return value flies straight from callee's `return X` pane up into the highlighted call span in the shrunk pane!
    const fromX = tx + ((prev.expr ? (prev.expr[0] + prev.expr[1]) / 2 : prev.pane.length - 1) * calleeSize * CHAR);
    const fromY = calleeTy - 10;
    const toX = smallTx + ((s + e) / 2) * bChar * SUSP_SCALE;
    const toY = smallTy - 8 * SUSP_SCALE;
    const midY = (fromY + toY) / 2;
    out += flyingPill(
      op.value,
      P.vars[4],
      `M ${round(fromX)} ${round(fromY)} C ${round(fromX)} ${round(midY)}, ${round(toX)} ${round(midY)}, ${round(toX)} ${round(toY)}`,
      0.08,
      0.62,
      landAt,
      P,
      paneSize
    );
  } else if (animate && op?.kind === 'teardown' && returningCallerFrame && prev) {
    // Void function returning: expand shrunk caller pane back down to full size!
    const prevIdx = Math.max(0, prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id));
    const sy = slotY(prevIdx);
    const pText = step.pane;
    const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const expBeg = 0.15;
    const expDur = 0.45;
    const innerExpr = renderPaneText(0, 0, pText, 0, pText.length, step.expr, P, scenario, step.activeFrameId, baseSize);

    out +=
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95">` +
      animateAttr('y', sy, activePaneY, expDur, expBeg) +
      animateAttr('width', suspW, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H, ACTIVE_PANE_H, expDur, expBeg) +
      `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `</rect>` +
      `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}">` +
      animateAttr('x', rightX + 3.5, rightX, expDur, expBeg) +
      animateAttr('y', sy + 3.5, activePaneY, expDur, expBeg) +
      animateAttr('width', suspW - 7, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) +
      `</rect>` +
      `<g transform="translate(${round(smallTx)} ${round(smallTy)})">` +
      `<animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `<g transform="scale(${SUSP_SCALE})">` +
      `<animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      innerExpr +
      `</g></g>`;
  } else {
    // Standard active execution pane
    let pMarkup = rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, 'none', 8);
    pMarkup += exprBg(tx, ty, step.expr, P, paneSize);

    if (animate && op && prev && (op.kind === 'read' || op.kind === 'addr' || op.kind === 'eval' || op.kind === 'return_eval')) {
      const before = prev.pane;
      const [s, e] = op.span;
      const newText = op.value;
      const at = op.kind === 'eval' ? 0.55 : T.prepare + T.travel;
      const sx = tx + s * paneChar;
      const dx = (newText.length - (e - s)) * paneChar;
      const markColor = op.kind === 'read' && op.garbage ? P.error : op.kind === 'eval' ? P.fg : P.read;
      const markFill = op.kind === 'eval' ? P.derefFill : P.readFill;

      pMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}` +
        `${markBox(sx, ty, (e - s) * paneChar, markColor, markFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
      const oldPart = scaleAbout(
        renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize),
        sx + ((e - s) * paneChar) / 2,
        ty - 10,
        1,
        0.4,
        at - 0.2,
        0.2
      );
      const newPart = scaleAbout(
        renderPaneText(sx, ty, step.pane, s, s + newText.length, step.expr, P, scenario, step.activeFrameId, paneSize),
        sx + (newText.length * paneChar) / 2,
        ty - 10,
        0.4,
        1,
        at,
        0.25
      );
      pMarkup += `<g>${hide(at)}${oldPart}</g>`;
      pMarkup += `<g opacity="0">${show(at)}${newPart}</g>`;
      pMarkup += glide(
        renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
        dx,
        at + 0.05,
        0.28
      );
    } else if (animate && op && prev && (op.kind === 'alias' || op.kind === 'deref')) {
      const before = prev.pane;
      const [s, e] = op.span;
      const at = T.prepare + T.follow;
      const sx = tx + s * paneChar;
      const dx = (op.replacement.length - (e - s)) * paneChar;
      pMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}` +
        `${markBox(sx, ty, (e - s) * paneChar, P.fg, P.derefFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
      pMarkup += `<g>${hide(at)}${renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
      pMarkup += `<g opacity="0">${show(at)}${renderPaneText(sx, ty, step.pane, s, s + op.replacement.length, step.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
      pMarkup += glide(
        renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
        dx,
        at + 0.05,
        0.28
      );
    } else if (animate && op?.kind === 'write') {
      const [s, e] = op.span;
      pMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.08)}${fade(1, 0, 0.25, T.prepare + T.travel)}` +
        `${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
    } else if (animate && op?.kind === 'pass_arg') {
      // Highlight the exact argument span in the execution pane as it lifts off!
      const [s, e] = op.arg.fromSpan;
      pMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.08)}${fade(1, 0, 0.25, T.prepare + T.travel)}` +
        `${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
    } else {
      pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
    }

    if (animate && op?.kind === 'enter') {
      out += `<g opacity="0">${fade(0, 1, 0.35, 0.28)}${pMarkup}</g>`;
    } else if (animate && op?.kind === 'copy') {
      out += `<g opacity="0">${fade(0, 1, 0.3, T.copyBegin)}${pMarkup}</g>`;
    } else {
      out += pMarkup;
    }
  }

  // 11. Value Flights (reads, addr, writes, and single-motion pane -> param pass_arg flights!)
  if (animate && op) {
    const flightTy = ty - 10;
    const spanCx = (sp: [number, number]): number => tx + ((sp[0] + sp[1]) / 2) * paneChar;
    const p = (...vals: number[]): string => vals.map(round).join(' ');
    const midY = frameTopY + frameH + 14;

    if (op.kind === 'read' || (op.kind === 'return_eval' && op.readSlotId)) {
      const sid = op.kind === 'read' ? op.slotId : op.readSlotId!;
      const cell = slotCell(sid);
      if (cell) {
        const sx = cell.x + cell.w / 2;
        const sy = cell.y + cell.h / 2;
        const dx = spanCx(op.span);
        const col = op.kind === 'read' && op.garbage ? P.error : P.read;
        out += flyingPill(
          op.value,
          col,
          `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, flightTy)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneSize
        );
      }
    } else if (op.kind === 'addr') {
      const cell = slotCell(op.slotId);
      if (cell) {
        const sx = cell.x + 16;
        const sy = cell.y - 10;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx - 20, midY)}, ${p(dx, midY)}, ${p(dx, flightTy)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneSize
        );
      }
    } else if (op.kind === 'write') {
      const cell = slotCell(op.slotId);
      if (cell) {
        const sx = spanCx(op.span);
        const ex = cell.x + cell.w / 2;
        const ey = cell.y + cell.h / 2;
        out += flyingPill(
          op.value,
          P.write,
          `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneSize
        );
      }
    } else if (op.kind === 'pass_arg' && op.arg.kind !== 'ref') {
      // Single-motion flight directly from the argument in the execution pane into the parameter cell!
      const dest = slotCell(op.arg.paramId);
      if (dest) {
        const sx = spanCx(op.arg.fromSpan);
        const ex = dest.x + dest.w / 2;
        const ey = dest.y + dest.h / 2;
        out += flyingPill(
          op.arg.value,
          P.write,
          `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneSize
        );
      }
    }
  }

  return {
    width,
    height,
    codeX,
    codeW,
    lineYs: codeRendered.lineYs,
    svg: out,
    tooltips,
  };
}
