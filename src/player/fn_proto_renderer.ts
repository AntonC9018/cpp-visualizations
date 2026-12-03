// PROTOTYPE ONLY (issue #92, iteration 3): refined unified function-execution renderer.
// - Uncalled frames do not appear ahead of time; 2-step allocation (params, then locals enlarge frame).
// - Apparent function call jump (gutter jump arc + header function-name flash + code-to-pane slide).
// - Tidy stacked frames (vertical stack default, horizontal toggleable) & tight stacked caller panes.
// - Sharp-bordered stack frames (rx=0) with 3 switchable decorations (brackets / spine / header).
// - References (int&) as real 8-byte dashed cells with addresses + dashed tangent-aligned arrows.
// - Original scene.ts struct frames & plain dashed padding gaps (no extra text), atomic struct steps.
// - Clean uninitialized/reused memory styling (muted italic ghost values + crisp ⚠ UB on read).
// - Minimalist bookkeeping sliver and ultra-clean 2-row hover note.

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
  BookkeepingEntry,
  BookkeepingSliver,
  FnScenario,
  FnStep,
  FnStepOp,
  FrameSnapshot,
  SlotDef,
  StructDef,
} from './fn_proto_scenarios.ts';

export type CellSpacingMode = 'flush' | 'original';
export type StackLayoutMode = 'stacked' | 'horizontal';
export type FrameDecorationStyle = 'brackets' | 'spine' | 'header';

export interface TooltipData {
  id: string;
  entries: BookkeepingEntry[];
}

export interface RenderInput {
  scenario: FnScenario;
  stepIndex: number;
  P: Palette;
  animate: boolean;
  spacing: CellSpacingMode;
  stackLayout: StackLayoutMode;
  frameStyle: FrameDecorationStyle;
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
const SUSP_H = 44;
const SUSP_GAP = 2; // Tidy tight stack!
const ACTIVE_PANE_H = 74;
const SLIVER_H = 12;
const SLIVER_W = 14;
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
    case 'alloc_params':
      return 0.75;
    case 'read':
    case 'addr':
      return T.prepare + T.travel + T.settle;
    case 'eval':
      return 1.05;
    case 'write':
      return T.prepare + T.travel + T.writeHold * 0.7;
    case 'pass_arg':
      return T.prepare + T.travel + 0.35;
    case 'enter':
      return 1.1;
    case 'alias':
    case 'deref':
      return T.prepare + T.follow + 0.5;
    case 'return_eval':
      return T.prepare + T.travel + 0.45;
    case 'return_sub':
      return 1.45;
    case 'teardown':
      return 1.0;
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
// Tangent-aligned curved arrows (arrowheads always align to the arrow curve!)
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
// Code Panel with Prominent Function-Call Jump Arc & Function-Name Flash
// ============================================================================

function codePanelWidth(scenario: FnScenario): number {
  const maxChars = Math.max(...scenario.source.map(s => s.length));
  return Math.max(390, Math.ceil(CODE_GUTTER + 22 + maxChars * CODE_CHAR + 32));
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
  const gutterExtra = 18;
  const topPad = 48;
  const lineYs = scenario.source.map((_, i) => y + topPad + i * LINE);
  let out = rect(x, y, w, h, P.panel, 'none', 8);

  const op = animate ? step.op : null;

  // Paused caller lines (dimmed highlight + gutter marker).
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

  // Active callee function header highlight & call-jump arc!
  const activeFrame = step.frames.find(f => f.id === step.activeFrameId);
  const enteringNow = op?.kind === 'enter';

  // Draw persistent subtle call-jump arcs for every active caller -> callee pair,
  // and a bright animated jump arrow + function-name flash on `enter`!
  const liveChain = step.frames.filter(f => f.status === 'paused' || f.status === 'active');
  for (let i = 0; i < liveChain.length - 1; i++) {
    const caller = liveChain[i];
    const callee = liveChain[i + 1];
    if (caller.pausedLine === undefined) continue;
    const isLatestJump = enteringNow && op.frameId === callee.id;
    const fromY = lineYs[caller.pausedLine] - 10;
    const toHeaderY = lineYs[callee.headerLine] - 10;
    const anchorX = x + 22;
    const bulgeX = x - 14 - i * 8;

    // Highlight the callee's function name on its header line (`int add(...)`)!
    const hdrLine = scenario.source[callee.headerLine];
    const fnIdx = hdrLine.indexOf(callee.fnName);
    if (fnIdx >= 0) {
      const fnX = x + CODE_GUTTER + gutterExtra + fnIdx * CODE_CHAR - 4;
      const fnW = callee.fnName.length * CODE_CHAR + 8;
      const fnY = lineYs[callee.headerLine] - 28;
      if (isLatestJump) {
        // Bright flash on the target function name when jumping!
        out +=
          `<g opacity="0">${fade(0, 1, 0.16, 0.08)}${fade(1, 0.38, 0.35, 0.72)}` +
          rect(fnX, fnY, fnW, 36, P.readFill, P.read, 5, 2) +
          `</g>`;
      } else {
        out += `<g opacity="0.35">${rect(fnX, fnY, fnW, 36, P.readFill, P.read, 5, 1.5)}</g>`;
      }
    }

    // Highlight the caller's function call name at the call site too on enter!
    if (isLatestJump) {
      const callLine = scenario.source[caller.pausedLine];
      const cIdx = callLine.indexOf(callee.fnName);
      if (cIdx >= 0) {
        const cx = x + CODE_GUTTER + gutterExtra + cIdx * CODE_CHAR - 4;
        const cw = callee.fnName.length * CODE_CHAR + 8;
        const cy = lineYs[caller.pausedLine] - 28;
        out +=
          `<g opacity="0">${fade(0, 1, 0.15, 0)}${fade(1, 0, 0.3, 0.6)}` +
          rect(cx, cy, cw, 36, P.readFill, P.read, 5, 2) +
          `</g>`;
      }
    }

    // Curved jump arc in the left margin from caller call line -> callee header line!
    const c1x = bulgeX;
    const c1y = fromY;
    const c2x = bulgeX;
    const c2y = toHeaderY;
    out += drawTangentArrow(anchorX, fromY, c1x, c1y, c2x, c2y, anchorX + 2, toHeaderY, P.read, P, {
      dashed: !isLatestJump,
      dimmed: !isLatestJump && callee.id !== step.activeFrameId,
      strokeWidth: isLatestJump ? 2.6 : 1.8,
      growAt: isLatestJump ? 0.04 : null,
      followAt: isLatestJump ? 0.08 : null,
    });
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
      : step.op?.kind === 'read' && step.op.ub
        ? P.error
        : step.op?.kind === 'return_eval' || step.op?.kind === 'return_sub'
          ? P.vars[4]
          : step.op?.kind === 'teardown'
            ? P.muted
            : P.read;

  const lineChanged = animate && prev !== null && prev.line !== step.line;
  let stripe = rect(x + 8, curY - 30, 4, 42, stripeColor, 'none', 0);
  let hl = rect(hlX, curY - 29, hlW, 38, P.highlight, 'none', 6);
  if (enteringNow && activeFrame) {
    // On enter, step highlight visibly down from the function header line into the first statement!
    const hdrY = lineYs[activeFrame.headerLine];
    stripe = animated(stripe, animateAttr('y', hdrY - 30, curY - 30, 0.35, 0.38));
    hl = `<g opacity="0">${fade(0, 1, 0.25, 0.45)}${hl}</g>`;
  } else if (lineChanged && prev) {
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
    out += text(x + 28 + gutterExtra - 6, lineYs[i], i + 1, 18, P.muted);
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
// Frame & Cell Layout (supports stacked vertical AND horizontal modes)
// ============================================================================

interface PlacedCell {
  slotId: string;
  def: SlotDef;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PlacedGap {
  x: number;
  y: number;
  w: number;
  h: number;
  frameId: string;
}

interface PlacedStruct {
  def: StructDef;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PlacedFrameBox {
  frame: FrameSnapshot;
  x: number;
  y: number;
  w: number;
  h: number;
  paramsW: number;
  fullW: number;
}

function cellWidthFor(def: SlotDef): number {
  if (def.size === 1) return Math.max(58, Math.ceil(def.label.length * 20 * CHAR + 20));
  if (def.size === 8) return Math.max(96, Math.ceil(def.label.length * 21 * CHAR + 24));
  return Math.max(82, Math.ceil(def.label.length * 21 * CHAR + 22));
}

function frameSlotsFor(scenario: FnScenario, frameId: string, phase: 'params' | 'full'): SlotDef[] {
  return scenario.slotOrder
    .map(id => scenario.slotDefs[id])
    .filter(d => d.frameId === frameId && (phase === 'full' || d.isParam));
}

function measureFrameSlots(
  slots: SlotDef[],
  regularGap: number,
  padX: number
): {
  relCells: Map<string, { rx: number; w: number }>;
  relGaps: Array<{ rx: number; w: number }>;
  width: number;
} {
  const relCells = new Map<string, { rx: number; w: number }>();
  const relGaps: Array<{ rx: number; w: number }> = [];
  let cx = padX;
  let prevStructId: string | undefined;
  let prevEndAddr: number | null = null;

  slots.forEach((d, idx) => {
    const sameStruct = Boolean(d.structId && d.structId === prevStructId);
    if (idx > 0) {
      if (sameStruct) {
        if (prevEndAddr !== null && d.address > prevEndAddr) {
          const padBytes = d.address - prevEndAddr;
          const gw = Math.max(24, padBytes * 10);
          relGaps.push({ rx: cx, w: gw });
          cx += gw;
        }
      } else {
        cx += prevStructId || d.structId ? STRUCT_BREAK : regularGap;
      }
    } else if (d.structId) {
      cx += FRAME.side + 2;
    }

    const w = cellWidthFor(d);
    relCells.set(d.id, { rx: cx, w });
    cx += w;
    prevStructId = d.structId;
    prevEndAddr = d.address + d.size;
  });

  if (prevStructId) cx += FRAME.side + 2;
  return { relCells, relGaps, width: Math.max(114, cx + padX) };
}

function isSlotTargeted(step: FnStep, slotId: string, scenario: FnScenario): boolean {
  const op = step.op;
  if (!op) return false;
  const def = scenario.slotDefs[slotId];
  const matchesId = (target: string): boolean =>
    target === slotId || Boolean(def?.structId && target === def.structId);
  if (op.kind === 'read' || op.kind === 'write' || op.kind === 'addr') {
    return matchesId(op.slotId);
  }
  if (op.kind === 'pass_arg') {
    return matchesId(op.arg.destId) || (op.arg.targetSlotId ? matchesId(op.arg.targetSlotId) : false);
  }
  if (op.kind === 'alias') return matchesId(op.refSlotId) || matchesId(op.targetSlotId);
  if (op.kind === 'deref') return matchesId(op.ptrSlotId) || matchesId(op.targetSlotId);
  if (op.kind === 'return_eval') return op.readSlotId ? matchesId(op.readSlotId) : false;
  return false;
}

function slotHighlightColor(op: FnStepOp | null, slotId: string, scenario: FnScenario, P: Palette): string | null {
  if (!op) return null;
  const def = scenario.slotDefs[slotId];
  const matches = (target: string): boolean =>
    target === slotId || Boolean(def?.structId && target === def.structId);
  if (op.kind === 'read' && matches(op.slotId)) return op.ub ? P.error : P.read;
  if (op.kind === 'addr' && matches(op.slotId)) return P.read;
  if (op.kind === 'write' && matches(op.slotId)) return P.write;
  if (op.kind === 'pass_arg' && matches(op.arg.destId)) return P.write;
  if (op.kind === 'pass_arg' && op.arg.targetSlotId && matches(op.arg.targetSlotId)) return P.fg;
  if (op.kind === 'deref' && matches(op.targetSlotId)) return P.fg;
  if (op.kind === 'alias' && matches(op.targetSlotId)) return P.fg;
  if (op.kind === 'return_eval' && op.readSlotId && matches(op.readSlotId)) return P.read;
  return null;
}

// ============================================================================
// Sharp Stack Frame Decoration Renderer (rx = 0, 3 switchable styles)
// ============================================================================

function renderSharpStackFrame(
  fb: PlacedFrameBox,
  prevW: number | null,
  style: FrameDecorationStyle,
  P: Palette,
  animate: boolean,
  op: FnStepOp | null
): string {
  const { frame, x, y, w, h } = fb;
  const active = frame.status === 'active';
  const dead = frame.status === 'dead';
  const stroke = active ? P.read : dead ? P.deadStroke : P.tether;
  const dash = dead ? ' stroke-dasharray="6 4"' : '';
  const tabLabel = frame.fnName; // No () after function name!
  const tabW = Math.max(58, tabLabel.length * 16 * CHAR + 20);
  const tabH = 22;

  const enlarging = animate && op?.kind === 'enter' && op.frameId === frame.id && prevW !== null && prevW !== w;
  const opening = animate && ((op?.kind === 'alloc_params' && op.frameId === frame.id) || (op?.kind === 'enter' && op.frameId === frame.id && prevW === null));
  const tearing = animate && op?.kind === 'teardown' && op.frameId === frame.id;

  const wAnim = (fromW: number, toW: number): string =>
    enlarging ? animateAttr('width', fromW, toW, 0.45, 0.08) : '';
  const xAnim = (fromX: number, toX: number): string =>
    enlarging ? animateAttr('x', fromX, toX, 0.45, 0.08) : '';

  const startW = enlarging && prevW !== null ? prevW : w;
  let box = '';

  if (style === 'brackets') {
    // Style 1: Sharp thin outer border + crisp L-brackets at all 4 sharp corners + flush sharp top-left tab!
    const fill = dead ? P.deadFill : active ? P.panel : 'none';
    const fillOp = dead ? '0.65' : active ? '0.35' : '0';
    box +=
      `<rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${round(h)}" rx="0" ` +
      `fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${active ? 1.8 : 1.3}"${dash}>` +
      wAnim(startW, w) +
      `</rect>`;

    // Left corner L-brackets (top-left & bottom-left)
    const arm = 12;
    const bw = active ? 3.2 : 2.2;
    box +=
      `<path d="M ${round(x)} ${round(y + arm)} V ${round(y)} H ${round(x + arm)}" fill="none" stroke="${stroke}" stroke-width="${bw}"/>` +
      `<path d="M ${round(x)} ${round(y + h - arm)} V ${round(y + h)} H ${round(x + arm)}" fill="none" stroke="${stroke}" stroke-width="${bw}"/>`;
    // Right corner L-brackets (move smoothly right when frame enlarges!)
    const rightBrackets =
      `<path d="M ${round(-arm)} 0 H 0 V ${round(arm)}" fill="none" stroke="${stroke}" stroke-width="${bw}"/>` +
      `<path d="M ${round(-arm)} ${round(h)} H 0 V ${round(h - arm)}" fill="none" stroke="${stroke}" stroke-width="${bw}"/>`;
    if (enlarging && prevW !== null) {
      box +=
        `<g transform="translate(${round(x + startW)} ${round(y)})">` +
        `<animateTransform attributeName="transform" type="translate" from="${round(x + startW)} ${round(y)}" to="${round(x + w)} ${round(y)}" dur="0.45s" begin="0.08s" ${EASE} fill="freeze"/>` +
        rightBrackets +
        `</g>`;
    } else {
      box += `<g transform="translate(${round(x + w)} ${round(y)})">${rightBrackets}</g>`;
    }

    // Sharp top-left flush tab (`rx=0`)
    box +=
      `<rect x="${round(x)}" y="${round(y - tabH)}" width="${round(tabW)}" height="${tabH}" rx="0" ` +
      `fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` +
      text(x + tabW / 2, y - 6, tabLabel, 15, active ? P.bg : dead ? P.grey : P.muted, 'middle');
  } else if (style === 'spine') {
    // Style 2: Sharp frame + bold 5px left vertical spine accent + sharp top-left tab!
    const fill = dead ? P.deadFill : active ? P.panel : 'none';
    const fillOp = dead ? '0.65' : active ? '0.32' : '0';
    box +=
      `<rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${round(h)}" rx="0" ` +
      `fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${active ? 1.8 : 1.4}"${dash}>` +
      wAnim(startW, w) +
      `</rect>` +
      `<rect x="${round(x)}" y="${round(y)}" width="5" height="${round(h)}" rx="0" fill="${stroke}"/>` +
      `<rect x="${round(x)}" y="${round(y - tabH)}" width="${round(tabW)}" height="${tabH}" rx="0" ` +
      `fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` +
      text(x + tabW / 2, y - 6, tabLabel, 15, active ? P.bg : dead ? P.grey : P.muted, 'middle');
  } else {
    // Style 3: Sharp full-width header bar frame!
    const fill = dead ? P.deadFill : active ? P.panel : 'none';
    const fillOp = dead ? '0.65' : active ? '0.28' : '0';
    const barH = 22;
    box +=
      `<rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${round(h)}" rx="0" ` +
      `fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${active ? 2 : 1.4}"${dash}>` +
      wAnim(startW, w) +
      `</rect>` +
      `<rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${barH}" rx="0" ` +
      `fill="${active ? P.readFill : P.panel}" stroke="${stroke}" stroke-width="1.4">` +
      wAnim(startW, w) +
      `</rect>` +
      `<rect x="${round(x)}" y="${round(y)}" width="4" height="${barH}" rx="0" fill="${stroke}"/>` +
      text(x + 12, y + 16, tabLabel, 15, active ? P.read : dead ? P.grey : P.muted) +
      // Small right-side corner tick
      `<rect x="${round(x + startW - 6)}" y="${round(y + 8)}" width="2" height="6" fill="${stroke}" opacity="0.6">${xAnim(x + startW - 6, x + w - 6)}</rect>`;
  }

  if (opening) {
    return `<g opacity="0">${fade(0, 1, 0.35, 0.05)}${box}</g>`;
  }
  if (tearing) {
    return `<g opacity="1">${fade(1, 0.45, 0.45, 0.15)}${box}</g>`;
  }
  if (dead) {
    return `<g opacity="0.48">${box}</g>`;
  }
  return box;
}

// ============================================================================
// Main Unified Renderer
// ============================================================================

export function renderUnified(input: RenderInput): RenderResult {
  const { scenario, stepIndex, P, animate, spacing, stackLayout, frameStyle } = input;
  const step = scenario.steps[stepIndex];
  const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
  const op = animate ? step.op : null;
  const uid = scenario.id;

  const tooltips: Record<string, TooltipData> = {};
  const regularGap = spacing === 'flush' ? 0 : GAP;
  const padX = 14;

  const codeX = MARGIN + 22; // Room on left margin for prominent call-jump arcs!
  const codeW = codePanelWidth(scenario);
  const tetherChannelW = 54;
  const rightX = codeX + codeW + tetherChannelW;

  const hasStruct = Object.keys(scenario.structs).length > 0;
  const hasArc = scenario.slotOrder.some(
    id => scenario.slotDefs[id].kind === 'ptr' || scenario.slotDefs[id].kind === 'ref'
  );
  const headerInside = frameStyle === 'header';

  // Compute max depths and frame dimensions across ALL steps so stage height stays rock-steady!
  const maxDepth = Math.max(...scenario.steps.flatMap(st => st.frames.map(f => f.depth)));
  const maxPausedDepth = Math.max(1, ...scenario.steps.map(st => st.frames.filter(f => f.status === 'paused').length));

  // Frame height depends on whether structs exist and whether header bar sits inside or as a top tab.
  const cellOffsetInFrame = (headerInside ? 26 : 6) + (hasStruct ? 54 : 36);
  const frameH = cellOffsetInFrame + CELL + (hasStruct ? 68 : 38);
  const tabClearance = headerInside ? 8 : 26;

  // Measure every frame's full width & params width across the entire scenario.
  const allFrameIds = Array.from(new Set(scenario.steps.flatMap(st => st.frames.map(f => f.id))));
  const frameMetrics = new Map<
    string,
    {
      params: ReturnType<typeof measureFrameSlots>;
      full: ReturnType<typeof measureFrameSlots>;
    }
  >();
  for (const fid of allFrameIds) {
    const pSlots = frameSlotsFor(scenario, fid, 'params');
    const fSlots = frameSlotsFor(scenario, fid, 'full');
    frameMetrics.set(fid, {
      params: measureFrameSlots(pSlots.length ? pSlots : fSlots, regularGap, padX),
      full: measureFrameSlots(fSlots, regularGap, padX),
    });
  }

  // Compute max width per depth (for horizontal column placement & overall stage width).
  const maxWidthByDepth = new Map<number, number>();
  for (const st of scenario.steps) {
    for (const f of st.frames) {
      const m = frameMetrics.get(f.id)!;
      maxWidthByDepth.set(f.depth, Math.max(maxWidthByDepth.get(f.depth) ?? 0, m.full.width));
    }
  }

  const placedFrames: PlacedFrameBox[] = [];
  const placedCells = new Map<string, PlacedCell>();
  const placedGaps: PlacedGap[] = [];
  const placedStructs = new Map<string, PlacedStruct>();
  const placedSlivers: Array<{ sliver: BookkeepingSliver; x: number; y: number; w: number; h: number; horizontal: boolean }> = [];

  let memBottomY = 0;
  let memRightX = rightX + 460;

  if (stackLayout === 'stacked') {
    // VERTICALLY STACKED FRAMES — tidy directly on top of each other!
    const topY = MARGIN + tabClearance;
    const rowStep = frameH + SLIVER_H + tabClearance;

    for (const f of step.frames) {
      const fy = topY + f.depth * rowStep;
      const metrics = frameMetrics.get(f.id)!;
      const activeMeasure = f.phase === 'params' ? metrics.params : metrics.full;
      const fb: PlacedFrameBox = {
        frame: f,
        x: rightX,
        y: fy,
        w: activeMeasure.width,
        h: frameH,
        paramsW: metrics.params.width,
        fullW: metrics.full.width,
      };
      placedFrames.push(fb);

      // Place cells & struct padding gaps inside this frame!
      const cellY = fy + cellOffsetInFrame;
      const visibleSlots = frameSlotsFor(scenario, f.id, f.phase);
      for (const d of visibleSlots) {
        const rel = activeMeasure.relCells.get(d.id)!;
        placedCells.set(d.id, { slotId: d.id, def: d, x: rightX + rel.rx, y: cellY, w: rel.w, h: CELL });
      }
      for (const g of activeMeasure.relGaps) {
        placedGaps.push({ x: rightX + g.rx, y: cellY, w: g.w, h: CELL, frameId: f.id });
      }

      // Slim horizontal bookkeeping sliver directly between depth-1 and depth!
      if (f.depth > 0) {
        const sliver = scenario.slivers.find(s => s.beforeDepth === f.depth);
        if (sliver) {
          const prevDepthFrame = placedFrames.find(pf => pf.frame.depth === f.depth - 1);
          const sliverW = Math.min(prevDepthFrame?.w ?? fb.w, fb.w);
          const sliverY = fy - tabClearance - SLIVER_H + (tabClearance > 10 ? 2 : 0);
          placedSlivers.push({ sliver, x: rightX, y: sliverY, w: sliverW, h: SLIVER_H, horizontal: true });
          const caller = step.frames.find(cf => cf.depth === f.depth - 1);
          const dynamicLine = caller?.pausedLine !== undefined ? caller.pausedLine + 1 : null;
          tooltips[sliver.id] = {
            id: sliver.id,
            entries: sliver.entries.map(e => ({
              range: e.range,
              label:
                dynamicLine !== null && e.label.startsWith('return address')
                  ? `return address (${caller!.fnName}:${dynamicLine})`
                  : e.label,
            })),
          };
        }
      }
    }

    const widestRow = Math.max(460, ...Array.from(maxWidthByDepth.values())) + (hasArc ? 58 : 0);
    memRightX = rightX + widestRow;
    memBottomY = topY + (maxDepth + 1) * frameH + maxDepth * (SLIVER_H + tabClearance);
  } else {
    // HORIZONTAL FRAMES — each depth owns its own clean horizontal slot (NEVER obstructing other memory!)
    const frameTopY = hasArc ? 114 : MARGIN + tabClearance;
    const colStartX = new Map<number, number>();
    let cx = rightX;
    for (let d = 0; d <= maxDepth; d++) {
      if (d > 0) cx += 6 + SLIVER_W + 6;
      colStartX.set(d, cx);
      cx += maxWidthByDepth.get(d) ?? 120;
    }
    memRightX = Math.max(rightX + 520, cx);
    memBottomY = frameTopY + frameH;

    for (const f of step.frames) {
      const fx = colStartX.get(f.depth)!;
      const metrics = frameMetrics.get(f.id)!;
      const activeMeasure = f.phase === 'params' ? metrics.params : metrics.full;
      const fb: PlacedFrameBox = {
        frame: f,
        x: fx,
        y: frameTopY,
        w: activeMeasure.width,
        h: frameH,
        paramsW: metrics.params.width,
        fullW: metrics.full.width,
      };
      placedFrames.push(fb);

      const cellY = frameTopY + cellOffsetInFrame;
      const visibleSlots = frameSlotsFor(scenario, f.id, f.phase);
      for (const d of visibleSlots) {
        const rel = activeMeasure.relCells.get(d.id)!;
        placedCells.set(d.id, { slotId: d.id, def: d, x: fx + rel.rx, y: cellY, w: rel.w, h: CELL });
      }
      for (const g of activeMeasure.relGaps) {
        placedGaps.push({ x: fx + g.rx, y: cellY, w: g.w, h: CELL, frameId: f.id });
      }

      if (f.depth > 0) {
        const sliver = scenario.slivers.find(s => s.beforeDepth === f.depth);
        if (sliver) {
          const sx = fx - 6 - SLIVER_W;
          placedSlivers.push({ sliver, x: sx, y: cellY, w: SLIVER_W, h: CELL, horizontal: false });
          const caller = step.frames.find(cf => cf.depth === f.depth - 1);
          const dynamicLine = caller?.pausedLine !== undefined ? caller.pausedLine + 1 : null;
          tooltips[sliver.id] = {
            id: sliver.id,
            entries: sliver.entries.map(e => ({
              range: e.range,
              label:
                dynamicLine !== null && e.label.startsWith('return address')
                  ? `return address (${caller!.fnName}:${dynamicLine})`
                  : e.label,
            })),
          };
        }
      }
    }
  }

  // Place struct frames for any struct whose fields are currently placed.
  for (const s of Object.values(scenario.structs)) {
    const fCells = s.fieldIds.map(id => placedCells.get(id)).filter(Boolean) as PlacedCell[];
    if (fCells.length === s.fieldIds.length) {
      const minX = Math.min(...fCells.map(c => c.x));
      const maxX = Math.max(...fCells.map(c => c.x + c.w));
      placedStructs.set(s.id, { def: s, x: minX, y: fCells[0].y, w: maxX - minX, h: CELL });
    }
  }

  const rightW = Math.max(480, memRightX - rightX);

  // Tidy stacked suspended execution panes directly perched on top of the active execution pane!
  const paneStackTopY = memBottomY + 24;
  const activePaneY = paneStackTopY + maxPausedDepth * (SUSP_H + SUSP_GAP);
  const pausedCallers = step.frames.filter(f => f.status === 'paused' && f.pausedPane && f.pausedLine !== undefined);
  const prevPausedCallers = prev
    ? prev.frames.filter(f => f.status === 'paused' && f.pausedPane && f.pausedLine !== undefined)
    : [];

  // Anchor paused callers RIGHT ABOVE the active pane (bottom-aligned to activePaneY!) so they stack
  // tidily directly on top of the active execution pane with zero gap!
  const suspSlotY = (idx: number, total: number): number =>
    activePaneY - (total - idx) * (SUSP_H + SUSP_GAP);
  const suspSlotW = (idx: number, total: number): number =>
    Math.round(rightW * (0.88 - (total - 1 - idx) * 0.06));

  const rightBottom = activePaneY + ACTIVE_PANE_H + 22;
  const codeH = Math.max(scenario.source.length * LINE + 38, rightBottom - MARGIN);
  const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
  const width = rightX + rightW + MARGIN;

  // SVG <defs>: animated 45° diagonal stripe border, subtle uninitialized static wash, sleek sliver tint.
  const stripeId = `cv-stripe-${uid}`;
  const uninitPatId = `cv-uninit-${uid}`;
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
    `<pattern id="${uninitPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">` +
    `<line x1="0" y1="0" x2="0" y2="8" stroke="${P.muted}" stroke-width="1.6" opacity="0.22"/>` +
    `</pattern>` +
    `<pattern id="${sliverPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect width="8" height="8" fill="${P.deadFill}"/>` +
    `<line x1="0" y1="0" x2="0" y2="8" stroke="${P.gapStroke}" stroke-width="1.8" opacity="0.7"/>` +
    `</pattern>` +
    `</defs>`;

  // 1. Code Panel (with prominent call jump arc & header flash!)
  const codeRendered = renderCodePanel(scenario, step, prev, P, animate, codeX, MARGIN, codeW, codeH);
  out += codeRendered.markup;

  // 2. Tethers (dimmed tethers to paused stacked panes + active tether to active pane)
  const activeTetherX = codeX + codeW + tetherChannelW - 14;
  const pausedLaneX = (idx: number): number => codeX + codeW + 14 + idx * 10;
  const makeTetherPath = (line: number, laneX: number, targetY: number): string =>
    `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(laneX)} V ${round(targetY)} H ${round(rightX)}`;
  const activeMidY = activePaneY + ACTIVE_PANE_H / 2;

  pausedCallers.forEach((pf, idx) => {
    const lane = pausedLaneX(idx);
    const targetY = suspSlotY(idx, pausedCallers.length) + SUSP_H / 2;
    const dNow = makeTetherPath(pf.pausedLine!, lane, targetY);
    const justEntered = animate && op?.kind === 'enter' && pf.id === op.callerFrameId;
    if (justEntered) {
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

  const activeD = makeTetherPath(step.line, activeTetherX, activeMidY);
  const returningCallerFrame =
    animate && (op?.kind === 'return_sub' || op?.kind === 'teardown') && prev
      ? prevPausedCallers.find(f => f.id === op.callerFrameId)
      : undefined;

  if (animate && op?.kind === 'enter') {
    out +=
      `<g opacity="0">${fade(0, 1, 0.3, 0.35)}` +
      `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>` +
      `</g>`;
  } else if (returningCallerFrame) {
    const prevIdx = Math.max(0, prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id));
    const fromLane = pausedLaneX(prevIdx);
    const fromY = suspSlotY(prevIdx, prevPausedCallers.length) + SUSP_H / 2;
    const dFrom = makeTetherPath(returningCallerFrame.pausedLine!, fromLane, fromY);
    const beginAt = op?.kind === 'return_sub' ? 0.82 : 0.12;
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

  // 3. Sleek minimalist bookkeeping slivers (clean hoverable seam, zero text clutter!)
  for (const ps of placedSlivers) {
    const cx = ps.x + ps.w / 2;
    const cy = ps.y + ps.h / 2;
    const dots = ps.horizontal
      ? `<circle cx="${round(cx - 7)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/>` +
        `<circle cx="${round(cx)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/>` +
        `<circle cx="${round(cx + 7)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/>`
      : `<circle cx="${round(cx)}" cy="${round(cy - 7)}" r="1.4" fill="${P.muted}"/>` +
        `<circle cx="${round(cx)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/>` +
        `<circle cx="${round(cx)}" cy="${round(cy + 7)}" r="1.4" fill="${P.muted}"/>`;
    out +=
      `<g class="proto-tip-target" data-tip-id="${esc(ps.sliver.id)}" tabindex="0" role="button" aria-label="Call bookkeeping memory" opacity="0.82">` +
      `<rect class="proto-sliver-box" x="${round(ps.x)}" y="${round(ps.y)}" width="${round(ps.w)}" height="${round(ps.h)}" rx="0" ` +
      `fill="url(#${sliverPatId})" stroke="${P.gapStroke}" stroke-width="1"/>` +
      dots +
      `<rect x="${round(ps.x - 4)}" y="${round(ps.y - 4)}" width="${round(ps.w + 8)}" height="${round(ps.h + 8)}" fill="transparent"/>` +
      `</g>`;
  }

  // 4. Sharp Stack Frame Containers (with smooth width enlargement on locals allocation!)
  for (const fb of placedFrames) {
    const prevFrame = prev?.frames.find(pf => pf.id === fb.frame.id);
    const prevW = prevFrame ? (prevFrame.phase === 'params' ? fb.paramsW : fb.fullW) : null;
    out += renderSharpStackFrame(fb, prevW, frameStyle, P, animate, op);
  }

  // 5. Original `scene.ts` alignment padding gaps inside structs (plain empty dashed rect — NO "3B" text!)
  for (const gap of placedGaps) {
    const owner = step.frames.find(f => f.id === gap.frameId);
    const dimGap = owner && owner.status !== 'active';
    const markup =
      `<rect x="${round(gap.x + 3)}" y="${round(gap.y + 3)}" width="${round(gap.w - 6)}" height="${round(gap.h - 6)}" ` +
      `fill="none" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 5"/>`;
    out += dimGap ? `<g opacity="${DIM}">${markup}</g>` : markup;
  }

  // 6. Original `scene.ts` struct frames (rounded rx=6, hugging cells, struct name below frame!)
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
    const isDimmed = f.status === 'paused' && !ps.def.fieldIds.some(id => isSlotTargeted(step, id, scenario));
    const tearing = animate && op?.kind === 'teardown' && op.frameId === ps.def.frameId;
    const writeStruct =
      animate &&
      ((op?.kind === 'write' && op.slotId === ps.def.id) ||
        (op?.kind === 'pass_arg' && op.arg.destId === ps.def.id));
    const writeAt = T.prepare + T.travel;

    let markup =
      rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, 'none', col, 6, FRAME.stroke) +
      (!anyDead
        ? text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, anyLive ? col : P.grey, 'middle')
        : '');

    if (tearing) {
      markup =
        rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, 'none', col, 6, FRAME.stroke) +
        `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` +
        text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, col, 'middle') +
        `</g>`;
    } else if (writeStruct) {
      const hlCol = P.write;
      markup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.25, writeAt + 0.35)}` +
        rect(frameBox.x + 3, frameBox.y + 3, frameBox.w - 6, frameBox.h - 6, 'none', hlCol, 6, 3) +
        `</g>`;
    }
    if ((!anyLive && !anyDead) || isDimmed || anyDead) {
      markup = `<g opacity="${DIM}">${markup}</g>`;
    }
    out += markup;
  }

  // 7. Memory Cells (flush inset borders; dashed 8-byte cell for int& with address; ghosted uninit cells!)
  for (const cell of placedCells.values()) {
    const def = cell.def;
    const snap = step.slots[def.id];
    const prevSnap = prev?.slots[def.id];
    const frame = step.frames.find(f => f.id === def.frameId)!;
    const prevFrame = prev?.frames.find(f => f.id === def.frameId);
    const justAllocatedLocal =
      animate &&
      op?.kind === 'enter' &&
      op.frameId === def.frameId &&
      !def.isParam &&
      (!prevFrame || prevFrame.phase === 'params');
    const justAllocatedParam = animate && op?.kind === 'alloc_params' && op.frameId === def.frameId && def.isParam;

    const isUnused = snap.state === 'unused';
    const isUninit = snap.state === 'uninit';
    const isDead = snap.state === 'dead';
    const isLive = snap.state === 'live';
    const isRef = def.kind === 'ref';
    const col = slotColor(P, def);

    const isWriting =
      animate &&
      ((op?.kind === 'write' && (op.slotId === def.id || (def.structId && op.slotId === def.structId))) ||
        (op?.kind === 'pass_arg' && (op.arg.destId === def.id || (def.structId && op.arg.destId === def.structId))));
    const isTearing = animate && op?.kind === 'teardown' && op.frameId === def.frameId;
    const writeAt = T.prepare + T.travel;

    const framePaused = frame.status === 'paused' && !isSlotTargeted(step, def.id, scenario);
    const strokeCol = isLive || isUninit ? col : P.deadStroke;
    const fillCol = isLive || isUninit ? P.panel : P.deadFill;
    const addrCol = isLive || isUninit ? P.muted : P.grey;
    const nameCol = isLive || isUninit ? col : P.grey;

    let cellMarkup = text(cell.x + 3, cell.y - 10, def.address, 15, addrCol);

    const drawBox = (fill: string, stroke: string, dashed = false): string =>
      rect(cell.x, cell.y, cell.w, cell.h, fill, 'none', 0) +
      `<rect x="${round(cell.x + 1.5)}" y="${round(cell.y + 1.5)}" width="${round(cell.w - 3)}" height="${round(cell.h - 3)}" ` +
      `fill="none" stroke="${stroke}" stroke-width="3"${dashed ? ' stroke-dasharray="6 4"' : ''}/>`;

    if (isWriting && prevSnap?.state === 'unused') {
      cellMarkup += `<g>${hide(writeAt)}${drawBox(P.deadFill, P.deadStroke, isRef)}</g>`;
      cellMarkup += `<g opacity="0">${show(writeAt)}${drawBox(P.panel, col, isRef)}</g>`;
    } else {
      cellMarkup += drawBox(fillCol, strokeCol, isRef);
    }

    // Subtle uninitialized static wash inside uninit cells (reused or fresh `?`)
    if (isUninit) {
      cellMarkup += `<rect x="${round(cell.x + 3)}" y="${round(cell.y + 3)}" width="${round(cell.w - 6)}" height="${round(cell.h - 6)}" fill="url(#${uninitPatId})"/>`;
    }

    // Value rendering (uninit values appear muted/italic so they visually contrast with initialized values!)
    const renderVal = (val: string, mutedGhost = false): string => {
      const size = Math.min(28, (cell.w - 14) / (Math.max(1, val.length) * CHAR));
      const c = mutedGhost || isDead || val === '?' ? P.grey : P.fg;
      const styleAttr = mutedGhost ? ' font-style="italic"' : '';
      return `<text x="0" y="${round(size * 0.34)}" font-size="${round(size)}" fill="${c}" text-anchor="middle"${styleAttr}>${esc(val)}</text>`;
    };

    const valCx = cell.x + cell.w / 2;
    const valCy = cell.y + cell.h / 2;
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
      const ghost = isUninit || isDead;
      const valGroup = `<g transform="translate(${round(valCx)} ${round(valCy)})">${renderVal(curVal, ghost)}</g>`;
      cellMarkup += isDead ? `<g opacity="0.55">${valGroup}</g>` : ghost ? `<g opacity="0.72">${valGroup}</g>` : valGroup;
    }

    // Variable / field name below cell (disappears on teardown)
    const nameY = cell.y + cell.h + (def.structId ? 24 : 28);
    const nameSize = def.structId ? 17 : 20;
    if (isTearing) {
      cellMarkup +=
        `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` +
        text(valCx, nameY, def.label, nameSize, col, 'middle') +
        `</g>`;
    } else if (!isDead) {
      if (isWriting && prevSnap?.state === 'unused') {
        cellMarkup +=
          `<g>${hide(writeAt)}${text(valCx, nameY, def.label, nameSize, P.grey, 'middle')}</g>` +
          `<g opacity="0">${show(writeAt)}${text(valCx, nameY, def.label, nameSize, col, 'middle')}</g>`;
      } else {
        cellMarkup += text(valCx, nameY, def.label, nameSize, nameCol, 'middle');
      }
    }

    // Highlight outline on active read / write / deref / alias / UB read
    const hlCol = slotHighlightColor(op, def.id, scenario, P);
    if (animate && hlCol && !def.structId) {
      const hlBegin = op?.kind === 'deref' || op?.kind === 'alias' ? T.prepare + T.follow - 0.15 : 0.08;
      const hlEnd = isWriting ? writeAt + 0.35 : T.prepare + T.travel;
      cellMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, hlBegin)}${fade(1, 0, 0.25, hlEnd)}` +
        `<rect x="${round(cell.x + 3)}" y="${round(cell.y + 3)}" width="${round(cell.w - 6)}" height="${round(cell.h - 6)}" fill="${hlCol}" opacity="0.22"/>` +
        `<rect x="${round(cell.x + 4.5)}" y="${round(cell.y + 4.5)}" width="${round(cell.w - 9)}" height="${round(cell.h - 9)}" fill="none" stroke="${hlCol}" stroke-width="3"/>` +
        `</g>`;
    }

    // Crisp `⚠ UB` badge right-aligned above the cell (clear of the left-aligned address label!)
    if (step.op?.kind === 'read' && step.op.ub && step.op.slotId === def.id) {
      const bw = 54;
      const bx = cell.x + cell.w - bw / 2 - 2;
      const by = cell.y - 18;
      const badge =
        `<rect x="${round(bx - bw / 2)}" y="${round(by - 10)}" width="${bw}" height="20" rx="4" fill="${P.panel}" stroke="${P.error}" stroke-width="1.6"/>` +
        text(bx, by + 4, '⚠ UB', 12, P.error, 'middle');
      cellMarkup += animate ? `<g opacity="0">${fade(0, 1, 0.18, 0.15)}${badge}</g>` : badge;
    }

    // Apply entry fade when newly allocated, or DIM when unused / paused / dead
    if (justAllocatedLocal) {
      const targetOp = isUnused ? DIM : 1;
      out += `<g opacity="0">${fade(0, targetOp, 0.35, 0.24)}${cellMarkup}</g>`;
    } else if (justAllocatedParam) {
      out += `<g opacity="0">${fade(0, DIM, 0.3, 0.1)}${cellMarkup}</g>`;
    } else if (isUnused && !isWriting) {
      out += `<g opacity="${DIM}">${cellMarkup}</g>`;
    } else if (framePaused) {
      out += `<g opacity="${DIM}">${cellMarkup}</g>`;
    } else if (isDead && !isTearing) {
      out += `<g opacity="0.6">${cellMarkup}</g>`;
    } else {
      out += cellMarkup;
    }
  }

  // 8. Reference (`int&`, dashed arrow) & Pointer (`int*`, solid arrow) with Tangent-Aligned Arrowheads!
  for (const cell of placedCells.values()) {
    const def = cell.def;
    if (def.kind !== 'ref' && def.kind !== 'ptr') continue;
    const snap = step.slots[def.id];
    const prevSnap = prev?.slots[def.id];
    const targetId = snap.targetId ?? prevSnap?.targetId;
    if (!targetId) continue;
    const to = placedCells.get(targetId);
    if (!to) continue;

    const col = slotColor(P, def);
    const isDashed = def.kind === 'ref';
    const isLive = snap.state === 'live' && Boolean(snap.targetId);
    const wasLive = prevSnap?.state === 'live' && Boolean(prevSnap.targetId);

    let sx: number, sy: number, c1x: number, c1y: number, c2x: number, c2y: number, ex: number, ey: number;
    if (stackLayout === 'stacked') {
      // Vertically stacked: sweep gracefully around the right side from lower frame up into caller cell!
      sx = cell.x + cell.w;
      sy = cell.y + cell.h / 2;
      ex = to.x + to.w + 2;
      ey = to.y + to.h / 2;
      const loopX = Math.max(sx, ex) + 52;
      c1x = loopX;
      c1y = sy - 8;
      c2x = loopX;
      c2y = ey + 14;
    } else {
      // Horizontal: sweep overhead clear of the function tab pill!
      const fb = placedFrames.find(f => f.frame.id === def.frameId);
      const tabW = Math.max(58, def.frameId.length * 16 * CHAR + 20);
      const tabClearX = fb ? fb.x + tabW + 10 : cell.x + cell.w - 16;
      sx = Math.min(cell.x + cell.w - 8, Math.max(cell.x + cell.w - 18, tabClearX));
      sy = cell.y;
      ex = to.x + to.w - 18;
      ey = to.y - 2;
      const archY = (fb?.y ?? cell.y - 40) - 54;
      const spanX = sx - ex;
      c1x = sx + 4;
      c1y = archY;
      c2x = ex + spanX * 0.26;
      c2y = archY;
    }

    if (isLive) {
      const growing = animate && op?.kind === 'pass_arg' && op.arg.destId === def.id;
      const following =
        animate &&
        ((op?.kind === 'deref' && op.ptrSlotId === def.id) || (op?.kind === 'alias' && op.refSlotId === def.id));
      out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
        dashed: isDashed,
        strokeWidth: 2.5,
        dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, def.id, scenario),
        growAt: growing ? T.prepare + T.travel : null,
        followAt: following ? T.prepare : null,
      });
    } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasLive) {
      out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
        dashed: isDashed,
        strokeWidth: 2.5,
        fadeOutAt: 0.12,
      });
    }
  }

  // 9. Tidy Stacked Suspended Caller Execution Panes (shrunk, animated 45° striped borders, NO extra text!)
  pausedCallers.forEach((pf, idx) => {
    const sy = suspSlotY(idx, pausedCallers.length);
    const sw = suspSlotW(idx, pausedCallers.length);
    const pText = pf.pausedPane!;
    const pSpan = pf.callSpan;
    const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
    const innerExpr =
      exprBg(0, 0, pSpan, P, baseSize) +
      renderPaneText(0, 0, pText, 0, pText.length, pSpan, P, scenario, pf.id, baseSize);

    const justEntered = animate && op?.kind === 'enter' && pf.id === op.callerFrameId;
    if (justEntered) {
      const dur = 0.5;
      const beg = 0.06;
      out +=
        `<rect x="${round(rightX)}" y="${round(activePaneY)}" width="${round(rightW)}" height="${ACTIVE_PANE_H}" rx="7" fill="url(#${stripeId})" opacity="0">` +
        animateAttr('y', activePaneY, sy, dur, beg) +
        animateAttr('width', rightW, sw, dur, beg) +
        animateAttr('height', ACTIVE_PANE_H, SUSP_H, dur, beg) +
        `<animate attributeName="opacity" from="0" to="0.95" dur="0.45s" begin="${round(beg + 0.08)}s" ${EASE} fill="freeze"/>` +
        `</rect>` +
        `<rect x="${round(rightX + 3.5)}" y="${round(activePaneY + 3.5)}" width="${round(rightW - 7)}" height="${ACTIVE_PANE_H - 7}" rx="4" fill="${P.pane}">` +
        animateAttr('y', activePaneY + 3.5, sy + 3.5, dur, beg) +
        animateAttr('width', rightW - 7, sw - 7, dur, beg) +
        animateAttr('height', ACTIVE_PANE_H - 7, SUSP_H - 7, dur, beg) +
        `</rect>` +
        `<g transform="translate(${round(fullTx)} ${round(fullTy)})">` +
        `<animateTransform attributeName="transform" type="translate" from="${round(fullTx)} ${round(fullTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` +
        `<g transform="scale(1)">` +
        `<animateTransform attributeName="transform" type="scale" from="1" to="${SUSP_SCALE}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` +
        innerExpr +
        `</g></g>`;
    } else {
      out +=
        `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(sw)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95"/>` +
        `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(sw - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}"/>` +
        `<g transform="translate(${round(smallTx)} ${round(smallTy)}) scale(${SUSP_SCALE})">${innerExpr}</g>`;
    }
  });

  // 10. Main Active Execution Pane (with code-to-pane slide on enter, return_sub & void-teardown expand!)
  const maxLen = Math.max(step.pane.length, prev?.pane.length ?? 0, 14);
  const paneSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (maxLen * CHAR)));
  const paneChar = paneSize * CHAR;
  const tx = rightX + 20;
  const ty = activePaneY + ACTIVE_PANE_H / 2 + paneSize * 0.34;

  if (animate && op?.kind === 'return_sub' && prev && returningCallerFrame) {
    const prevIdx = Math.max(0, prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id));
    const sy = suspSlotY(prevIdx, prevPausedCallers.length);
    const sw = suspSlotW(prevIdx, prevPausedCallers.length);
    const before = returningCallerFrame.pausedPane!;
    const [s, e] = op.callSpan;
    const newLen = op.value.length;
    const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(before.length, step.pane.length, 14) * CHAR)));
    const bChar = baseSize * CHAR;
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const landAt = 0.7;
    const expBeg = 0.82;
    const expDur = 0.45;

    const calleeSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(prev.pane.length, 14) * CHAR)));
    const calleeTy = activePaneY + ACTIVE_PANE_H / 2 + calleeSize * 0.34;
    out +=
      `<g opacity="1">${fade(1, 0, 0.25, 0.55)}` +
      rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, 'none', 7) +
      exprBg(tx, calleeTy, prev.expr, P, calleeSize) +
      renderPaneText(tx, calleeTy, prev.pane, 0, prev.pane.length, prev.expr, P, scenario, prev.activeFrameId, calleeSize) +
      `</g>`;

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
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(sw)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` +
      animateAttr('y', sy, activePaneY, expDur, expBeg) +
      animateAttr('width', sw, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H, ACTIVE_PANE_H, expDur, expBeg) +
      `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `</rect>` +
      `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(sw - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` +
      animateAttr('x', rightX + 3.5, rightX, expDur, expBeg) +
      animateAttr('y', sy + 3.5, activePaneY, expDur, expBeg) +
      animateAttr('width', sw - 7, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) +
      `</rect>` +
      `<g transform="translate(${round(smallTx)} ${round(smallTy)})">` +
      `<animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `<g transform="scale(${SUSP_SCALE})">` +
      `<animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      localContent +
      `</g></g>`;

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
      0.6,
      landAt,
      P,
      paneSize
    );
  } else if (animate && op?.kind === 'teardown' && returningCallerFrame && prev) {
    const prevIdx = Math.max(0, prevPausedCallers.findIndex(f => f.id === returningCallerFrame.id));
    const sy = suspSlotY(prevIdx, prevPausedCallers.length);
    const sw = suspSlotW(prevIdx, prevPausedCallers.length);
    const pText = step.pane;
    const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
    const smallTx = rightX + 16;
    const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
    const fullTx = rightX + 20;
    const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
    const expBeg = 0.12;
    const expDur = 0.45;
    const innerExpr = renderPaneText(0, 0, pText, 0, pText.length, step.expr, P, scenario, step.activeFrameId, baseSize);

    out +=
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(sw)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` +
      animateAttr('y', sy, activePaneY, expDur, expBeg) +
      animateAttr('width', sw, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H, ACTIVE_PANE_H, expDur, expBeg) +
      `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `</rect>` +
      `<rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(sw - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` +
      animateAttr('x', rightX + 3.5, rightX, expDur, expBeg) +
      animateAttr('y', sy + 3.5, activePaneY, expDur, expBeg) +
      animateAttr('width', sw - 7, rightW, expDur, expBeg) +
      animateAttr('height', SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) +
      `</rect>` +
      `<g transform="translate(${round(smallTx)} ${round(smallTy)})">` +
      `<animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      `<g transform="scale(${SUSP_SCALE})">` +
      `<animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` +
      innerExpr +
      `</g></g>`;
  } else if (animate && op?.kind === 'enter') {
    // Slide the callee's first statement straight from the code panel into the active pane (like scene.ts)!
    const srcX = codeX + CODE_GUTTER + 18;
    const srcY = codeRendered.lineYs[step.line];
    const scale = CODE_SIZE / paneSize;
    const beg = 0.42;
    const dur = 0.55;
    out +=
      `<g opacity="0">${fade(0, 1, 0.28, 0.3)}${rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, 'none', 7)}</g>` +
      `<g opacity="0">${show(beg)}` +
      `<animateMotion dur="${round(dur)}s" begin="${round(beg)}s" path="M ${round(srcX)} ${round(srcY)} L ${round(tx)} ${round(ty)}" keyPoints="0;1" ${EASE} fill="freeze"/>` +
      `<g transform="scale(${round(scale)})"><animateTransform attributeName="transform" type="scale" from="${round(scale)}" to="1" begin="${round(beg)}s" dur="${round(dur)}s" ${EASE} fill="freeze"/>` +
      exprBg(0, 0, step.expr, P, paneSize) +
      renderPaneText(0, 0, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize) +
      `</g></g>`;
  } else {
    let pMarkup = rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, 'none', 7);
    pMarkup += exprBg(tx, ty, step.expr, P, paneSize);

    if (animate && op && prev && (op.kind === 'read' || op.kind === 'addr' || op.kind === 'eval' || op.kind === 'return_eval')) {
      const before = prev.pane;
      const [s, e] = op.span;
      const newText = op.value;
      const at = op.kind === 'eval' ? 0.52 : T.prepare + T.travel;
      const sx = tx + s * paneChar;
      const dx = (newText.length - (e - s)) * paneChar;
      const markColor = op.kind === 'read' && op.ub ? P.error : op.kind === 'eval' ? P.fg : P.read;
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
    } else if (animate && (op?.kind === 'write' || op?.kind === 'pass_arg')) {
      const [s, e] = op.kind === 'write' ? op.span : op.arg.fromSpan;
      pMarkup +=
        `<g opacity="0">${fade(0, 1, 0.15, 0.08)}${fade(1, 0, 0.25, T.prepare + T.travel)}` +
        `${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
    } else {
      pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
    }

    if (animate && op?.kind === 'copy') {
      out += `<g opacity="0">${fade(0, 1, 0.3, T.copyBegin)}${pMarkup}</g>`;
    } else {
      out += pMarkup;
    }
  }

  // 11. Value Flights (reads, addr, atomic struct writes, and single-motion pane -> param flights!)
  const boxCentreOf = (id: string, isStruct?: boolean): [number, number] | null => {
    if (isStruct) {
      const st = placedStructs.get(id);
      return st ? [st.x + st.w / 2, st.y + st.h / 2] : null;
    }
    const c = placedCells.get(id);
    return c ? [c.x + c.w / 2, c.y + c.h / 2] : null;
  };

  if (animate && op) {
    const flightTy = ty - 10;
    const spanCx = (sp: [number, number]): number => tx + ((sp[0] + sp[1]) / 2) * paneChar;
    const p = (...vals: number[]): string => vals.map(round).join(' ');
    const midY = memBottomY + 10;

    if (op.kind === 'read' || (op.kind === 'return_eval' && op.readSlotId)) {
      const sid = op.kind === 'read' ? op.slotId : op.readSlotId!;
      const pt = boxCentreOf(sid, op.kind === 'read' && op.isStruct);
      if (pt) {
        const [sx, sy] = pt;
        const dx = spanCx(op.span);
        const col = op.kind === 'read' && op.ub ? P.error : P.read;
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
      const c = placedCells.get(op.slotId);
      if (c) {
        const sx = c.x + 16;
        const sy = c.y - 10;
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
      const pt = boxCentreOf(op.slotId, op.isStruct);
      if (pt) {
        const sx = spanCx(op.span);
        const [ex, ey] = pt;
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
    } else if (op.kind === 'pass_arg') {
      const pt = boxCentreOf(op.arg.destId, op.arg.isStruct);
      if (pt) {
        const sx = spanCx(op.arg.fromSpan);
        const [ex, ey] = pt;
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
