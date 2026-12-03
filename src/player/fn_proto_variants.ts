// PROTOTYPE ONLY (issue #92): three structurally distinct SVG variants for function execution.
// Variant A: Flat memory tape + under-brackets + suspended caller dock + cross-frame ref tags.
// Variant B: Vertically stacked frame trays + positional drop-rail + return slot + hidden ref pointer.
// Variant C: Horizontal framed blocks + call-stack gutter + signature ribbon + scoped alias pill.

import {
  CELL,
  CHAR,
  CODE_CHAR,
  CODE_GUTTER,
  CODE_SIZE,
  DIM,
  EASE,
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
  settle,
  show,
  text,
} from './svg.ts';
import type {
  FnScenario,
  FnStep,
  FnStepOp,
  FrameSnapshot,
  SlotDef,
} from './fn_proto_scenarios.ts';

export type VariantId = 'A' | 'B' | 'C';

export interface VariantMeta {
  id: VariantId;
  name: string;
  shortLabel: string;
  summary: string;
  decisions: string[];
}

export const VARIANTS: VariantMeta[] = [
  {
    id: 'A',
    name: 'Flat tape + call-site dock',
    shortLabel: 'A · Flat tape + call-site dock',
    summary:
      'Closest to Video 11: one continuous horizontal memory row grouped by subtle under-brackets, direct curved pane→param flights, a suspended caller chip pinned above the pane, and cross-frame name-tag pills for int& (extending #90).',
    decisions: [
      'Frames: single flat address row with subtle under-brackets and dashed frame dividers; returned cells fade names while values linger.',
      'Arguments: parameter cells appear empty (?) in declaration order; evaluated args fly directly from the call pane into each slot.',
      'Return: suspended caller chip (`main: int s = [ add(1, 6) ]`) sits pinned above the pane and catches the returned value before teardown.',
      'Reference param (int&): no cell in callee; scoped name-tag pill attaches under the caller’s cell and rewrites `amount → apples` in the pane.',
    ],
  },
  {
    id: 'B',
    name: 'Stacked trays + drop rail + hidden ref ptr',
    shortLabel: 'B · Stacked trays + hidden ref ptr',
    summary:
      'Each active call gets its own horizontal frame tray growing downward (so main never shifts), a vertical positional drop-rail bridges arguments into parameters, an explicit return badge survives teardown, and int& is shown as a dashed hidden pointer cell.',
    decisions: [
      'Frames: vertically stacked frame trays (`main` on top, callees below) with contiguous addresses across rows.',
      'Arguments: evaluated argument chips align on a positional rail (`#1`, `#2`) directly above the callee tray and drop straight down into parameters.',
      'Return: dedicated `return` slot badge on the callee tray catches the result and stays bright while the callee tray ghosts out.',
      'Reference param (int&): dashed 8-byte hidden-pointer cell in callee holding the caller’s address with a dashed curved arrow (contrasting with solid int*).',
    ],
  },
  {
    id: 'C',
    name: 'Framed blocks + signature ribbon + alias pill',
    shortLabel: 'C · Framed blocks + alias pill',
    summary:
      'Horizontal rounded frame boxes with top-left function tabs, a call-stack breadcrumb + paused-line gutter in the code panel, a signature-binding ribbon in the pane for parameter passing, direct return collapse arcs, and a hollow zero-storage alias pill for int&.',
    decisions: [
      'Frames: horizontal rounded frame boxes with header tabs + a call-stack breadcrumb and `↩` paused-line gutter on the code panel.',
      'Arguments: two-tier signature ribbon pairs caller args (`1, 6`) with callee declarations (`int a = 1, int b = 6`) before writing cells.',
      'Return: floating return chip arcs straight onto the restored call expression (`add(1, 6)`), collapsing it into `7` before teardown.',
      'Reference param (int&): hollow rounded alias pill inside the callee’s frame (no cell, no address) linked by a colored ribbon to the caller’s cell.',
    ],
  },
];

export interface RenderResult {
  width: number;
  height: number;
  codeX: number;
  codeW: number;
  lineYs: number[];
  svg: string;
}

export interface RenderInput {
  scenario: FnScenario;
  stepIndex: number;
  P: Palette;
  animate: boolean;
}

const FN_KEYWORDS = new Set([...KEYWORDS, 'void', 'return']);
const PANE_SIZE = 27;
const PANE_CHAR = PANE_SIZE * CHAR;

function slotColor(P: Palette, def: SlotDef): string {
  return P.vars[def.colorIdx % P.vars.length];
}

export function stepDuration(step: FnStep): number {
  const op = step.op;
  if (!op) return 0.4;
  switch (op.kind) {
    case 'copy':
      return T.copyBegin + T.copyTravel + 0.15;
    case 'alloc':
      return 0.95;
    case 'read':
    case 'addr':
      return T.prepare + T.travel + T.settle;
    case 'eval':
      return 1.15;
    case 'write':
      return T.prepare + T.travel + T.writeHold * 0.7;
    case 'call_alloc':
      return 1.15;
    case 'pass_arg':
      return T.prepare + T.travel + 0.45;
    case 'enter':
      return 1.1;
    case 'alias':
    case 'deref':
      return T.prepare + T.follow + 0.55;
    case 'return_eval':
      return T.prepare + T.travel + 0.5;
    case 'return_sub':
      return 1.55;
    case 'teardown':
      return 1.15;
  }
}

// ============================================================================
// Shared low-level helpers (token colors, code panel, value flights, cells)
// ============================================================================

function colorForToken(
  token: string,
  P: Palette,
  scenario: FnScenario,
  frameId: string,
  extraNames?: Record<string, string>
): string {
  if (FN_KEYWORDS.has(token)) return P.context;
  if (extraNames && extraNames[token]) {
    const def = scenario.slotDefs[extraNames[token]];
    if (def) return slotColor(P, def);
  }
  const direct = Object.values(scenario.slotDefs).find(
    d => d.frameId === frameId && d.name === token
  );
  if (direct) return slotColor(P, direct);
  // Fall back to main scope (e.g. after `amount` rewrites to `apples` in `reset`).
  const inMain = Object.values(scenario.slotDefs).find(
    d => d.frameId === 'main' && d.name === token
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
  for (const token of str.split(/(\b[A-Za-z_]\w*\b)/)) {
    if (!token) continue;
    const color = mutedContext
      ? P.context
      : colorForToken(token, P, scenario, frameId, extraNames);
    out += text(cx, y, token, size, color);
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
  return rect(bx, y - size - 6, bw, size + 16, P.highlight, 'none', 6);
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

function pillBadge(
  cx: number,
  cy: number,
  label: string,
  fill: string,
  stroke: string,
  fg: string,
  size = 18,
  padX = 10,
  dashed = false
): string {
  const w = Math.max(36, label.length * size * CHAR + padX * 2);
  const h = size + 10;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const dashAttr = dashed ? ' stroke-dasharray="5 3"' : '';
  return (
    `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="${round(h / 2)}" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="2"${dashAttr}/>` +
    text(cx, cy + size * 0.34, label, size, fg, 'middle')
  );
}

function renderCodePanel(
  scenario: FnScenario,
  step: FnStep,
  prev: FnStep | null,
  P: Palette,
  animate: boolean,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    topPad: number;
    gutterExtra?: number;
    showCallGutter?: boolean;
    showBreadcrumb?: boolean;
  }
): { markup: string; lineYs: number[] } {
  const { x, y, w, h, topPad, gutterExtra = 0, showCallGutter = false, showBreadcrumb = false } = opts;
  const lineYs = scenario.source.map((_, i) => y + topPad + i * LINE);
  let out = rect(x, y, w, h, P.panel, 'none', 8);

  // Optional breadcrumb strip at top of code panel (Variant C).
  if (showBreadcrumb) {
    const liveFrames = step.frames.filter(f => f.status !== 'dead');
    let bx = x + 16;
    const by = y + 26;
    out += rect(x + 10, y + 8, w - 20, 34, P.bg, P.gapStroke, 6, 1.5);
    liveFrames.forEach((f, idx) => {
      const isActive = f.id === step.activeFrameId;
      const label = `${f.fnName}()`;
      const tw = label.length * 15 * CHAR + 14;
      out += rect(
        bx,
        y + 13,
        tw,
        24,
        isActive ? P.readFill : P.panel,
        isActive ? P.read : P.gapStroke,
        5,
        1.5
      );
      out += text(bx + tw / 2, by + 4, label, 15, isActive ? P.read : P.muted, 'middle');
      bx += tw + 6;
      if (idx < liveFrames.length - 1) {
        out += text(bx + 2, by + 4, '▸', 16, P.muted);
        bx += 18;
      }
    });
  }

  // Paused caller lines.
  const pausedFrames = step.frames.filter(f => f.status === 'paused' && f.pausedLine !== undefined);
  for (const pf of pausedFrames) {
    const py = lineYs[pf.pausedLine!];
    const lineText = scenario.source[pf.pausedLine!];
    const trimmed = lineText.trimStart();
    const lead = lineText.length - trimmed.length;
    const hlX = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR - 4;
    const hlW = trimmed.replace(/;\s*$/, '').length * CODE_CHAR + 8;
    out += `<g opacity="0.45">${rect(hlX, py - 29, hlW, 38, P.highlight, 'none', 6)}</g>`;
    out += rect(x + 8, py - 30, 4, 40, P.muted, 'none', 0);
    if (showCallGutter) {
      out += text(x + 16, py - 2, '↩', 18, P.read);
    }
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

  // Optional call-stack gutter arc connecting paused caller to active callee (Variant C).
  if (showCallGutter && pausedFrames.length > 0) {
    const topPaused = pausedFrames[pausedFrames.length - 1];
    const fromY = lineYs[topPaused.pausedLine!] - 10;
    const toY = curY - 10;
    const arcX = x + 12;
    const bulgeX = x + 3;
    const d = `M ${round(arcX)} ${round(fromY)} C ${round(bulgeX)} ${round(fromY)}, ${round(bulgeX)} ${round(toY)}, ${round(arcX)} ${round(toY)}`;
    out += `<path d="${d}" fill="none" stroke="${P.read}" stroke-width="2" stroke-dasharray="4 3" opacity="0.75"/>`;
  }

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

function codePanelWidth(scenario: FnScenario, extraGutter = 0): number {
  const maxChars = Math.max(...scenario.source.map(s => s.length));
  return Math.max(380, Math.ceil(CODE_GUTTER + extraGutter + maxChars * CODE_CHAR + 32));
}

interface PlacedCell {
  def: SlotDef;
  x: number;
  y: number;
  w: number;
  h: number;
  frameId: string;
}

function drawStandardCell(
  cell: PlacedCell,
  step: FnStep,
  prev: FnStep | null,
  P: Palette,
  animate: boolean,
  opts: {
    dimmed: boolean;
    hiddenRef?: boolean;
    hideNameWhenDead?: boolean;
    highlightColor?: string | null;
    highlightBegin?: number;
    writeArrival?: number;
    isWriting?: boolean;
    isAllocating?: boolean;
    isTearingDown?: boolean;
  }
): string {
  const snap = step.slots[cell.def.id];
  const prevSnap = prev?.slots[cell.def.id];
  if (!snap || snap.state === 'unborn') return '';

  const dead = snap.state === 'dead';
  const color = slotColor(P, cell.def);
  const {
    dimmed,
    hiddenRef = false,
    hideNameWhenDead = true,
    highlightColor = null,
    highlightBegin = 0,
    writeArrival = T.prepare + T.travel,
    isWriting = false,
    isAllocating = false,
    isTearingDown = false,
  } = opts;

  let m = '';

  // Address above cell.
  const addrColor = dead ? P.grey : dimmed ? P.grey : P.muted;
  m += text(cell.x + 3, cell.y - 11, cell.def.address, 16, addrColor);

  // Subtle `ref` badge on hidden pointer cell (Variant B).
  if (hiddenRef && !dead) {
    m += text(cell.x + cell.w - 3, cell.y - 11, 'ref', 14, color, 'end');
  }

  // Cell fill + border.
  const fill = dead ? P.deadFill : hiddenRef ? P.bg : P.panel;
  const stroke = dead ? P.deadStroke : color;
  const dashAttr = hiddenRef ? ' stroke-dasharray="6 4"' : '';
  m += rect(cell.x, cell.y, cell.w, cell.h, fill, 'none', hiddenRef ? 4 : 0);
  m +=
    `<rect x="${round(cell.x + 1.5)}" y="${round(cell.y + 1.5)}" ` +
    `width="${round(cell.w - 3)}" height="${round(cell.h - 3)}" rx="${hiddenRef ? 4 : 0}" ` +
    `fill="none" stroke="${stroke}" stroke-width="${hiddenRef ? 2.5 : 3}"${dashAttr}/>`;

  // Cell value (lingers faintly when dead!).
  const drawVal = (val: string, opacity = 1): string => {
    const size = Math.min(28, (cell.w - 14) / (Math.max(1, val.length) * CHAR));
    const col = val === '?' ? P.grey : dead ? P.muted : P.fg;
    return `<g opacity="${opacity}">${text(0, size * 0.35, val, round(size), col, 'middle')}</g>`;
  };

  const cx = cell.x + cell.w / 2;
  const cy = cell.y + cell.h / 2;
  if (snap.value !== null) {
    m += `<g transform="translate(${round(cx)} ${round(cy)})"><g>`;
    if (animate && isWriting) m += pulse(writeArrival - 0.15);
    const beforeVal = prevSnap?.state === 'live' ? prevSnap.value : null;
    if (animate && isWriting && beforeVal !== snap.value) {
      if (beforeVal !== null) m += `<g>${hide(writeArrival)}${drawVal(beforeVal, 1)}</g>`;
      m += `<g opacity="0">${show(writeArrival)}${drawVal(snap.value, 1)}</g>`;
    } else if (animate && isTearingDown) {
      m += `<g opacity="1">${fade(1, 0.42, 0.55, 0.2)}${drawVal(snap.value, 1)}</g>`;
    } else {
      m += drawVal(snap.value, dead ? 0.42 : 1);
    }
    m += '</g></g>';
  }

  // Variable name below cell (erased on teardown per Video 11!).
  const nameY = cell.y + cell.h + 28;
  if (!dead) {
    m += text(cx, nameY, cell.def.name, 22, color, 'middle');
  } else if (animate && isTearingDown) {
    m += `<g opacity="1">${fade(1, 0, 0.5, 0.15)}${text(cx, nameY, cell.def.name, 22, color, 'middle')}</g>`;
  } else if (!hideNameWhenDead) {
    m += text(cx, nameY, '—', 18, P.grey, 'middle');
  }

  // Highlight outline on active read/write/addr/deref.
  if (highlightColor) {
    const hMarkup =
      `<g opacity="0.2">${rect(cell.x + 3, cell.y + 3, cell.w - 6, cell.h - 6, highlightColor, 'none', 0)}</g>` +
      rect(cell.x + 4.5, cell.y + 4.5, cell.w - 9, cell.h - 9, 'none', highlightColor, 0, 3);
    if (animate) {
      m += `<g opacity="0">${fade(0, 1, 0.18, highlightBegin)}${fade(1, 0, 0.3, highlightBegin + 0.95)}${hMarkup}</g>`;
    } else {
      m += hMarkup;
    }
  }

  // Wrap in allocation entrance or dimming.
  if (animate && isAllocating) {
    return `<g opacity="0">${fade(0, 1, 0.45, 0.1)}${m}</g>`;
  }
  if (dimmed && !dead) {
    return `<g opacity="${DIM}">${m}</g>`;
  }
  return m;
}

function standardPaneBody(
  paneX: number,
  paneY: number,
  paneW: number,
  paneH: number,
  step: FnStep,
  prev: FnStep | null,
  P: Palette,
  scenario: FnScenario,
  animate: boolean,
  overrideText?: { text: string; expr?: [number, number]; frameId?: string }
): { markup: string; tx: number; ty: number; paneSize: number; paneChar: number } {
  const display = overrideText?.text ?? step.pane;
  const displayExpr = overrideText ? overrideText.expr : step.expr;
  const frameId = overrideText?.frameId ?? step.activeFrameId;
  const maxLen = Math.max(display.length, prev?.pane.length ?? 0, 14);
  const paneSize = Math.min(PANE_SIZE, Math.max(20, (paneW - 36) / (maxLen * CHAR)));
  const paneChar = paneSize * CHAR;
  const tx = paneX + 20;
  const ty = paneY + paneH / 2 + paneSize * 0.34;

  let out = rect(paneX, paneY, paneW, paneH, P.pane, 'none', 8);
  const op = animate ? step.op : null;

  // Animated in-place span substitution for read / addr / eval / alias / deref / return_eval.
  if (
    !overrideText &&
    op &&
    prev &&
    (op.kind === 'read' ||
      op.kind === 'addr' ||
      op.kind === 'eval' ||
      op.kind === 'alias' ||
      op.kind === 'deref' ||
      op.kind === 'return_eval')
  ) {
    const before = prev.pane;
    const [s, e] = op.span;
    const newLen = step.pane.length - before.length + (e - s);
    const at =
      op.kind === 'eval'
        ? 0.55
        : op.kind === 'alias' || op.kind === 'deref'
          ? T.prepare + T.follow
          : T.prepare + T.travel;
    const dx = (newLen - (e - s)) * paneChar;
    const sx = tx + s * paneChar;
    const [stroke, fill] =
      op.kind === 'read' || op.kind === 'addr'
        ? [P.read, P.readFill]
        : op.kind === 'return_eval'
          ? [P.vars[4], P.derefFill]
          : [P.fg, P.derefFill];

    out += exprBg(tx, ty, step.expr, P, paneSize);
    out +=
      `<g opacity="0">${fade(0, 1, 0.15, 0)}${fade(1, 0, 0.2, Math.max(0.2, at - 0.1))}` +
      `${markBox(sx, ty, (e - s) * paneChar, stroke, fill)}</g>`;
    out += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
    let oldPart = renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize);
    let newPart = renderPaneText(sx, ty, step.pane, s, s + newLen, step.expr, P, scenario, step.activeFrameId, paneSize);
    if (op.kind === 'eval' || op.kind === 'return_eval') {
      const mid = sx + ((e - s) * paneChar) / 2;
      oldPart = scaleAbout(oldPart, mid, ty - 10, 1, 0.45, 0.15, at - 0.15);
      newPart = scaleAbout(newPart, sx + (newLen * paneChar) / 2, ty - 10, 0.45, 1, at, 0.25);
    }
    out += `<g>${hide(at)}${oldPart}</g>`;
    out += `<g opacity="0">${show(at)}${settle(newPart, ((e - s - newLen) / 2) * paneChar, at + 0.08)}</g>`;
    out += glide(
      renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
      dx,
      at + 0.08,
      0.28
    );
    return { markup: out, tx, ty, paneSize, paneChar };
  }

  out += exprBg(tx, ty, displayExpr, P, paneSize);
  if (!overrideText && op?.kind === 'write') {
    const [vs, ve] = op.span;
    const [ns, ne] = op.destSpan;
    const at = T.prepare + T.travel;
    out +=
      `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}` +
      rect(tx + vs * paneChar - 3, ty - paneSize - 4, (ve - vs) * paneChar + 6, paneSize + 14, P.writeFill, P.write, 6, 2) +
      '</g>';
    out +=
      `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.25, at + 0.35)}` +
      rect(tx + ns * paneChar - 3, ty - paneSize - 4, (ne - ns) * paneChar + 6, paneSize + 14, 'none', P.write, 6, 2) +
      '</g>';
  }
  out += renderPaneText(tx, ty, display, 0, display.length, displayExpr, P, scenario, frameId, paneSize);
  return { markup: out, tx, ty, paneSize, paneChar };
}

function drawPointerArc(
  from: PlacedCell,
  to: PlacedCell,
  color: string,
  P: Palette,
  opts: {
    archY: number;
    dashed?: boolean;
    dimmed?: boolean;
    growAt?: number | null;
    followAt?: number | null;
    fadeOutAt?: number | null;
  }
): string {
  const sx = from.x + from.w / 2;
  const sy = from.y;
  const ex = to.x + to.w / 2;
  const ey = to.y - 26;
  const d = `M ${round(sx)} ${round(sy)} C ${round(sx)} ${round(opts.archY)}, ${round(ex)} ${round(opts.archY)}, ${round(ex)} ${round(ey)}`;
  const head = `<path d="M -9 -5.5 L 0 0 L -9 5.5 Z" fill="${color}" transform="translate(${round(ex)} ${round(ey)}) rotate(90)"/>`;
  const grow = opts.growAt !== null && opts.growAt !== undefined ? ` data-grow="${round(opts.growAt)}"` : '';
  const dash = opts.dashed ? ' stroke-dasharray="7 5"' : '';
  let g = '<g>';
  if (opts.fadeOutAt !== null && opts.fadeOutAt !== undefined) {
    g += fade(1, 0, 0.35, opts.fadeOutAt);
  }
  g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/>`;
  g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5"${dash}${grow}/>`;
  if (opts.growAt !== null && opts.growAt !== undefined) {
    g += `<g opacity="0">${fade(0, 1, 0.15, opts.growAt + 0.45)}${head}</g>`;
  } else {
    g += head;
  }
  if (opts.followAt !== null && opts.followAt !== undefined) {
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" data-follow="${round(opts.followAt)}"/>`;
  }
  g += '</g>';
  return opts.dimmed ? `<g opacity="${DIM}">${g}</g>` : g;
}

function isSlotTargeted(step: FnStep, slotId: string): boolean {
  const op = step.op;
  if (!op) return false;
  if (op.kind === 'read' || op.kind === 'write' || op.kind === 'addr' || op.kind === 'alloc') {
    return op.slotId === slotId;
  }
  if (op.kind === 'pass_arg') {
    return op.arg.paramId === slotId || op.arg.targetSlotId === slotId;
  }
  if (op.kind === 'alias') {
    return op.refSlotId === slotId || op.targetSlotId === slotId;
  }
  if (op.kind === 'deref') {
    return op.ptrSlotId === slotId || op.targetSlotId === slotId;
  }
  if (op.kind === 'return_eval') {
    return op.readSlotId === slotId;
  }
  return false;
}

function slotHighlightColor(op: FnStepOp | null, slotId: string, P: Palette): string | null {
  if (!op) return null;
  if (op.kind === 'read' && op.slotId === slotId) return P.read;
  if (op.kind === 'addr' && op.slotId === slotId) return P.read;
  if (op.kind === 'write' && op.slotId === slotId) return P.write;
  if (op.kind === 'pass_arg' && op.arg.paramId === slotId) return P.write;
  if (op.kind === 'pass_arg' && op.arg.targetSlotId === slotId) return P.fg;
  if (op.kind === 'deref' && op.targetSlotId === slotId) return P.fg;
  if (op.kind === 'alias' && op.targetSlotId === slotId) return P.fg;
  if (op.kind === 'return_eval' && op.readSlotId === slotId) return P.read;
  return null;
}

// ============================================================================
// VARIANT A: Flat Memory Tape + Under-Brackets + Suspended Call-Site Dock
//            + Cross-Frame Name-Tag Pills for int&
// ============================================================================
export function renderVariantA(input: RenderInput): RenderResult {
  const { scenario, stepIndex, P, animate } = input;
  const step = scenario.steps[stepIndex];
  const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
  const op = animate ? step.op : null;

  const codeX = MARGIN;
  const codeW = codePanelWidth(scenario);
  const rightX = codeX + codeW + 46;

  // In Variant A, `ref` parameters do NOT occupy memory cells; they attach as tags under target!
  const physicalSlots = scenario.slotOrder.filter(id => scenario.slotDefs[id].kind !== 'ref');
  const hasRefParam = scenario.slotOrder.some(id => scenario.slotDefs[id].kind === 'ref');
  const hasPtrParam = scenario.slotOrder.some(id => scenario.slotDefs[id].kind === 'ptr');

  // Lay out one flat horizontal tape with small 24px frame dividers between frames.
  const cellW = (def: SlotDef): number =>
    Math.max(def.size === 8 ? 104 : 84, Math.ceil(def.name.length * 22 * CHAR + 22));
  const memY = hasPtrParam ? 132 : 96;
  const placed = new Map<string, PlacedCell>();
  const frameSpans = new Map<string, { x1: number; x2: number; empty: boolean }>();

  let cursorX = rightX + 12;
  let lastFrameId: string | null = null;
  const frameDividerXs: number[] = [];

  // Group physical slots in order, plus leave a compact "(no locals)" marker slot if a frame has ONLY ref params.
  const allFrameIds = Array.from(new Set(scenario.slotOrder.map(id => scenario.slotDefs[id].frameId)));
  for (const fid of allFrameIds) {
    const fPhysical = physicalSlots.filter(id => scenario.slotDefs[id].frameId === fid);
    if (lastFrameId !== null) {
      frameDividerXs.push(cursorX + 10);
      cursorX += 22;
    }
    const startX = cursorX;
    if (fPhysical.length === 0) {
      // Frame with only reference parameters (Scenario 3 `reset`).
      cursorX += 118;
      frameSpans.set(fid, { x1: startX, x2: cursorX, empty: true });
    } else {
      for (const id of fPhysical) {
        const def = scenario.slotDefs[id];
        const w = cellW(def);
        placed.set(id, { def, x: cursorX, y: memY, w, h: CELL, frameId: fid });
        cursorX += w + 4;
      }
      cursorX -= 4;
      frameSpans.set(fid, { x1: startX, x2: cursorX, empty: false });
    }
    lastFrameId = fid;
  }

  const memRight = Math.max(cursorX + 16, rightX + 520);
  const rightW = memRight - rightX;

  // Under-bracket sits below variable names (and below ref tag if any).
  const bracketY = memY + CELL + (hasRefParam ? 84 : 48);

  // Suspended caller dock (pinned chips above the main evaluation pane).
  const pausedCallers = step.frames.filter(f => f.status === 'paused' && f.pausedPane);
  const dockSlots = Math.max(
    scenario.id === 'nested' ? 2 : 1,
    pausedCallers.length
  );
  const dockY = bracketY + 34;
  const dockRowH = 42;
  const dockH = dockSlots * dockRowH + (dockSlots - 1) * 8;

  const paneY = dockY + dockH + 18;
  const paneH = 80;
  const rightBottom = paneY + paneH + 22;

  const codeH = Math.max(scenario.source.length * LINE + 36, rightBottom - MARGIN);
  const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
  const width = rightX + rightW + MARGIN;

  let out = '';

  // 1. Code panel
  const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
    x: codeX,
    y: MARGIN,
    w: codeW,
    h: codeH,
    topPad: 46,
  });
  out += codeRendered.markup;

  // 2. Tether from active line to pane
  const tetherMid = paneY + paneH / 2;
  const tetherPath = (line: number): string =>
    `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
  const tD = tetherPath(step.line);
  out += animated(
    `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
    animate && prev && prev.line !== step.line ? animateAttr('d', tetherPath(prev.line), tD, 0.35) : ''
  );

  // 3. Subtle "TEMPORARY MEMORY" tape header
  out += text(rightX + 12, 34, 'MEMORY (FLAT TAPE)', 14, P.muted);

  // 4. Pointer arcs above tape
  for (const id of physicalSlots) {
    const def = scenario.slotDefs[id];
    const snap = step.slots[id];
    const prevSnap = prev?.slots[id];
    if (def.kind !== 'ptr' || !snap.targetId) continue;
    const fromCell = placed.get(id);
    const toCell = placed.get(snap.targetId);
    if (!fromCell || !toCell) continue;
    const wasAlive = prevSnap?.state === 'live' && prevSnap.targetId;
    if (snap.state === 'live') {
      const growing = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
      const following = animate && op?.kind === 'deref' && op.ptrSlotId === id;
      out += drawPointerArc(fromCell, toCell, slotColor(P, def), P, {
        archY: memY - 76,
        dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
        growAt: growing ? T.prepare + T.travel : null,
        followAt: following ? T.prepare : null,
      });
    } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasAlive) {
      out += drawPointerArc(fromCell, toCell, slotColor(P, def), P, {
        archY: memY - 76,
        fadeOutAt: 0.15,
      });
    }
  }

  // 5. Frame divider hairlines (only when >1 frame has ever appeared)
  const visibleFrames = step.frames;
  if (visibleFrames.length > 1) {
    frameDividerXs.slice(0, visibleFrames.length - 1).forEach(dx => {
      out += `<line x1="${round(dx)}" y1="${memY - 24}" x2="${round(dx)}" y2="${bracketY + 8}" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 5"/>`;
    });
  }

  // 6. Memory cells
  for (const id of physicalSlots) {
    const cell = placed.get(id)!;
    const snap = step.slots[id];
    if (snap.state === 'unborn') continue;
    const frame = step.frames.find(f => f.id === cell.frameId);
    const frameDimmed = frame?.status === 'paused' && !isSlotTargeted(step, id);
    const isAllocating =
      (op?.kind === 'alloc' && op.slotId === id) ||
      (op?.kind === 'enter' && op.allocSlotId === id) ||
      (op?.kind === 'call_alloc' && cell.frameId === op.frameId);
    const isWriting =
      (op?.kind === 'write' && op.slotId === id) ||
      (op?.kind === 'pass_arg' && op.arg.paramId === id);
    const isTearingDown = op?.kind === 'teardown' && cell.frameId === op.frameId;

    out += drawStandardCell(cell, step, prev, P, animate, {
      dimmed: frameDimmed,
      highlightColor: slotHighlightColor(op, id, P),
      highlightBegin: op?.kind === 'deref' || op?.kind === 'alias' ? T.prepare + T.follow - 0.15 : 0.1,
      isWriting,
      isAllocating,
      isTearingDown,
    });
  }

  // 7. Empty-frame placeholder (e.g. Scenario 3 `reset` has no storage cells!)
  for (const f of step.frames) {
    const span = frameSpans.get(f.id);
    if (!span || !span.empty) continue;
    const cx = (span.x1 + span.x2) / 2;
    const isDead = f.status === 'dead';
    const isTearing = animate && op?.kind === 'teardown' && op.frameId === f.id;
    let emptyMarkup =
      `<rect x="${round(span.x1 + 4)}" y="${memY + 6}" width="${round(span.x2 - span.x1 - 8)}" height="${CELL - 12}" ` +
      `rx="6" fill="none" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 4"/>` +
      text(cx, memY + CELL / 2 + 5, 'no local cells', 14, P.grey, 'middle');
    if (isTearing) {
      emptyMarkup = `<g opacity="1">${fade(1, 0.35, 0.45, 0.1)}${emptyMarkup}</g>`;
    } else if (isDead) {
      emptyMarkup = `<g opacity="0.35">${emptyMarkup}</g>`;
    }
    out += emptyMarkup;
  }

  // 8. Reference parameter tags under target cells (Variant A extends #90!)
  for (const id of scenario.slotOrder) {
    const def = scenario.slotDefs[id];
    if (def.kind !== 'ref') continue;
    const snap = step.slots[id];
    const prevSnap = prev?.slots[id];
    const targetId = snap.targetId ?? prevSnap?.targetId;
    if (!targetId) continue;
    const targetCell = placed.get(targetId);
    if (!targetCell) continue;
    const tagCx = targetCell.x + targetCell.w / 2;
    const tagCy = targetCell.y + CELL + 58;
    const col = slotColor(P, def);
    const label = `${def.name}`;
    const scopeHint = `${def.frameId}::`;
    const fullLabel = `${scopeHint}${label}`;
    const binding = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
    const aliasing = animate && op?.kind === 'alias' && op.refSlotId === id;
    const tearing = animate && op?.kind === 'teardown' && op.frameId === def.frameId;

    if (snap.state === 'live' && snap.targetId) {
      let tag = pillBadge(tagCx, tagCy, fullLabel, P.panel, col, col, 15, 9);
      if (aliasing) {
        tag += `<g opacity="0">${fade(0, 0.55, 0.2, 0.05)}${fade(0.55, 0, 0.4, 0.75)}${pillBadge(tagCx, tagCy, fullLabel, col, col, P.bg, 15, 9)}</g>`;
      }
      if (binding) {
        const at = T.prepare + T.travel;
        tag =
          `<g opacity="0">${show(at)}` +
          `<g transform="translate(${round(tagCx)} ${round(tagCy)})"><g>${pulse(at - 0.05)}` +
          `<g transform="translate(${round(-tagCx)} ${round(-tagCy)})">${tag}</g></g></g></g>`;
      }
      out += tag;
    } else if (snap.state === 'dead' && tearing && prevSnap?.state === 'live') {
      out += `<g opacity="1">${fade(1, 0, 0.45, 0.15)}${pillBadge(tagCx, tagCy, fullLabel, P.panel, col, col, 15, 9)}</g>`;
    }
  }

  // 9. Frame under-brackets along the flat tape
  for (const f of step.frames) {
    const span = frameSpans.get(f.id);
    if (!span) continue;
    const x1 = span.x1 + 2;
    const x2 = span.x2 - 2;
    const mid = (x1 + x2) / 2;
    const active = f.status === 'active';
    const dead = f.status === 'dead';
    const tearing = animate && op?.kind === 'teardown' && op.frameId === f.id;
    const color = active ? P.read : dead ? P.deadStroke : P.muted;
    const bPath = `M ${round(x1)} ${bracketY - 8} V ${bracketY} H ${round(x2)} V ${bracketY - 8}`;
    const labelStr = dead ? `${f.fnName}() · ended` : `${f.fnName}()`;
    let bMarkup =
      `<path d="${bPath}" fill="none" stroke="${color}" stroke-width="${active ? 2.5 : 1.8}"${dead ? ' stroke-dasharray="5 4"' : ''}/>` +
      text(mid, bracketY + 19, labelStr, 15, active ? P.read : P.muted, 'middle');
    if (tearing) {
      bMarkup = `<g opacity="1">${fade(1, 0.45, 0.5, 0.15)}${bMarkup}</g>`;
    } else if (dead) {
      bMarkup = `<g opacity="0.45">${bMarkup}</g>`;
    }
    out += bMarkup;
  }

  // 10. Suspended Caller Dock (above evaluation pane)
  const dockChipTop = (idx: number): number => dockY + idx * (dockRowH + 8);
  if (pausedCallers.length > 0) {
    pausedCallers.forEach((pf, idx) => {
      const cy = dockChipTop(idx);
      const isWaitingTarget = idx === pausedCallers.length - 1;
      out += rect(rightX, cy, rightW, dockRowH, P.panel, isWaitingTarget ? P.tether : P.gapStroke, 6, 1.5);
      const badgeW = pf.fnName.length * 14 * CHAR + 18;
      out += rect(rightX + 8, cy + 8, badgeW, 26, P.bg, P.gapStroke, 5, 1);
      out += text(rightX + 8 + badgeW / 2, cy + 25, pf.fnName, 14, P.muted, 'middle');
      const exprX = rightX + badgeW + 22;
      const exprY = cy + 27;
      const pPane = pf.pausedPane!;
      const cSpan = pf.callSpan;
      if (cSpan) {
        const ch = 19 * CHAR;
        out +=
          `<rect x="${round(exprX + cSpan[0] * ch - 4)}" y="${cy + 7}" ` +
          `width="${round((cSpan[1] - cSpan[0]) * ch + 8)}" height="28" rx="5" ` +
          `fill="${P.highlight}" stroke="${P.tether}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
      }
      out += renderColoredText(exprX, exprY, pPane, 19, P, scenario, pf.id);
      out += text(rightX + rightW - 14, cy + 25, 'paused', 13, P.grey, 'end');
    });
  } else if (animate && op?.kind === 'return_sub' && prev) {
    // Show the returning substitution happening inside the top dock slot before settling in pane!
    const prevPaused = prev.frames.filter(f => f.status === 'paused' && f.pausedPane);
    const caller = prevPaused[prevPaused.length - 1];
    if (caller?.pausedPane) {
      const cy = dockChipTop(0);
      out +=
        `<g opacity="1">${fade(1, 0, 0.3, 1.15)}` +
        rect(rightX, cy, rightW, dockRowH, P.panel, P.vars[4], 6, 2) +
        text(rightX + 16, cy + 26, `${caller.fnName}:  ${step.pane}`, 19, P.vars[4]) +
        `</g>`;
    }
  } else {
    // Subtle empty dock placeholder so stage height stays rock-steady.
    out +=
      `<rect x="${round(rightX)}" y="${round(dockY)}" width="${round(rightW)}" height="${dockRowH}" rx="6" ` +
      `fill="none" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="4 6" opacity="0.45"/>` +
      text(rightX + 14, dockY + 26, 'suspended callers appear here during a call', 14, P.grey);
  }

  // 11. Main Evaluation Pane
  const paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate);
  out += paneRes.markup;

  // 12. Value flights (read, addr, write, pass_arg, return_sub)
  if (animate && op) {
    const ty = paneRes.ty - 10;
    const spanCx = (sp: [number, number]): number => paneRes.tx + ((sp[0] + sp[1]) / 2) * paneRes.paneChar;
    const p = (...vals: number[]): string => vals.map(round).join(' ');
    const midY = memY + CELL + 28;

    if (op.kind === 'read' || (op.kind === 'return_eval' && op.readSlotId)) {
      const sid = op.kind === 'read' ? op.slotId : op.readSlotId!;
      const cell = placed.get(sid);
      if (cell) {
        const sx = cell.x + cell.w / 2;
        const sy = cell.y + cell.h / 2;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'addr') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = cell.x + 18;
        const sy = cell.y - 14;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx - 24, sy + 60)}, ${p(dx, midY)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'write') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = spanCx(op.span);
        const ex = cell.x + cell.w / 2;
        const ey = cell.y + cell.h / 2;
        out += flyingPill(
          op.value,
          P.write,
          `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'pass_arg') {
      const sx = spanCx(op.arg.fromSpan);
      if (op.arg.kind === 'ref' && op.arg.targetSlotId) {
        // Fly name-tag pill `amount` under target cell!
        const target = placed.get(op.arg.targetSlotId);
        if (target) {
          const ex = target.x + target.w / 2;
          const ey = target.y + CELL + 58;
          const col = slotColor(P, scenario.slotDefs[op.arg.paramId]);
          out += flyingPill(
            `${op.frameId}::${op.arg.paramName}`,
            col,
            `M ${p(sx, ty)} C ${p(sx, ey + 60)}, ${p(ex, ey + 60)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            18
          );
        }
      } else {
        const dest = placed.get(op.arg.paramId);
        if (dest) {
          const ex = dest.x + dest.w / 2;
          const ey = dest.y + dest.h / 2;
          out += flyingPill(
            op.arg.argText,
            P.write,
            `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      }
    } else if (op.kind === 'return_sub') {
      const sx = rightX + 110;
      const sy = ty;
      const ex = paneRes.tx + op.callSpan[0] * paneRes.paneChar + 14;
      const ey = dockY + 21;
      out += flyingPill(
        op.value,
        P.vars[4],
        `M ${p(sx, sy)} C ${p(sx + 40, sy - 60)}, ${p(ex, ey + 40)}, ${p(ex, ey)}`,
        0.15,
        0.85,
        1.05,
        P,
        paneRes.paneSize
      );
    }
  }

  return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
}

// ============================================================================
// VARIANT B: Vertically Stacked Frame Trays + Positional Drop-Rail
//            + Explicit Return Value Slot + Dashed Hidden-Pointer for int&
// ============================================================================
export function renderVariantB(input: RenderInput): RenderResult {
  const { scenario, stepIndex, P, animate } = input;
  const step = scenario.steps[stepIndex];
  const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
  const op = animate ? step.op : null;

  const codeX = MARGIN;
  const codeW = codePanelWidth(scenario);
  const rightX = codeX + codeW + 46;

  // All unique frames in call-stack order (main on row 0, callees below).
  const allFrameIds = Array.from(new Set(scenario.slotOrder.map(id => scenario.slotDefs[id].frameId)));
  const maxCellsInRow = Math.max(
    ...allFrameIds.map(fid => scenario.slotOrder.filter(id => scenario.slotDefs[id].frameId === fid).length)
  );
  const trayHeaderW = 112;
  const retSlotW = 104;
  const cellW = (def: SlotDef): number => (def.size === 8 ? 104 : 84);
  const rightW = Math.max(540, trayHeaderW + maxCellsInRow * 100 + retSlotW + 46);

  const trayH = 128;
  const trayGap = 52; // Room for positional drop-rail / inter-row arrows!
  const topY = 48;

  const placed = new Map<string, PlacedCell>();
  const trayBoxes = new Map<string, { x: number; y: number; w: number; h: number; retCx: number; retCy: number }>();

  allFrameIds.forEach((fid, rowIdx) => {
    const ty = topY + rowIdx * (trayH + trayGap);
    const cellsXStart = rightX + trayHeaderW + 18;
    let cx = cellsXStart;
    const fSlots = scenario.slotOrder.filter(id => scenario.slotDefs[id].frameId === fid);
    for (const id of fSlots) {
      const def = scenario.slotDefs[id];
      const w = cellW(def);
      placed.set(id, { def, x: cx, y: ty + 30, w, h: CELL, frameId: fid });
      cx += w + 12;
    }
    trayBoxes.set(fid, {
      x: rightX,
      y: ty,
      w: rightW,
      h: trayH,
      retCx: rightX + rightW - retSlotW / 2 - 12,
      retCy: ty + trayH / 2,
    });
  });

  const lastTrayBottom = topY + allFrameIds.length * trayH + (allFrameIds.length - 1) * trayGap;
  const paneY = lastTrayBottom + 24;
  const paneH = 80;
  const rightBottom = paneY + paneH + 18;

  const codeH = Math.max(scenario.source.length * LINE + 36, rightBottom - MARGIN);
  const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
  const width = rightX + rightW + MARGIN;

  let out = '';

  // 1. Code panel
  const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
    x: codeX,
    y: MARGIN,
    w: codeW,
    h: codeH,
    topPad: 46,
  });
  out += codeRendered.markup;

  // 2. Tether
  const tetherMid = paneY + paneH / 2;
  const tetherPath = (line: number): string =>
    `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
  const tD = tetherPath(step.line);
  out += animated(
    `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
    animate && prev && prev.line !== step.line ? animateAttr('d', tetherPath(prev.line), tD, 0.35) : ''
  );

  out += text(rightX + 4, 34, 'STACKED CALL FRAMES (TOP → BOTTOM)', 14, P.muted);

  // 3. Draw each visible frame tray
  for (const f of step.frames) {
    const box = trayBoxes.get(f.id);
    if (!box) continue;
    const active = f.status === 'active';
    const paused = f.status === 'paused';
    const dead = f.status === 'dead';
    const tearing = animate && op?.kind === 'teardown' && op.frameId === f.id;
    const opening = animate && op?.kind === 'call_alloc' && op.frameId === f.id;

    const border = active ? P.read : dead ? P.deadStroke : P.gapStroke;
    const bgFill = dead ? P.deadFill : P.panel;
    const dash = dead ? ' stroke-dasharray="6 5"' : '';
    const accent = active ? P.read : paused ? P.muted : P.deadStroke;

    let tray =
      `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="9" ` +
      `fill="${bgFill}" stroke="${border}" stroke-width="${active ? 2 : 1.5}"${dash}/>` +
      rect(box.x, box.y + 8, 5, box.h - 16, accent, 'none', 2) +
      text(box.x + 18, box.y + 48, `${f.fnName}()`, 20, active ? P.read : dead ? P.grey : P.muted) +
      text(
        box.x + 18,
        box.y + 72,
        active ? 'active' : paused ? `paused L${(f.pausedLine ?? 0) + 1}` : 'ended',
        14,
        active ? P.fg : P.grey
      );

    // Subtle divider between tray header and cells
    tray += `<line x1="${round(box.x + trayHeaderW)}" y1="${round(box.y + 14)}" x2="${round(box.x + trayHeaderW)}" y2="${round(box.y + box.h - 14)}" stroke="${P.gapStroke}" stroke-width="1"/>`;

    // Explicit `return` output slot on non-void callee trays (NOT main)
    if (f.id !== 'main' && f.returnType !== 'void') {
      const carry =
        step.returnCarry?.fromFrameId === f.id
          ? step.returnCarry
          : prev?.returnCarry?.fromFrameId === f.id && op?.kind === 'teardown'
            ? prev.returnCarry
            : null;
      const rx = box.retCx - retSlotW / 2;
      const ry = box.retCy - 30;
      const hasVal = Boolean(carry);
      const rColor = hasVal ? P.vars[4] : P.gapStroke;
      const rFill = hasVal ? P.bg : 'none';
      const rMarkup =
        `<rect x="${round(rx)}" y="${round(ry)}" width="${round(retSlotW)}" height="60" rx="8" ` +
        `fill="${rFill}" stroke="${rColor}" stroke-width="${hasVal ? 2.5 : 1.5}" stroke-dasharray="${hasVal ? '' : '5 4'}"/>` +
        text(box.retCx, ry + 18, 'return', 13, hasVal ? P.vars[4] : P.grey, 'middle') +
        text(box.retCx, ry + 46, carry ? carry.value : '—', 24, hasVal ? P.fg : P.grey, 'middle');
      tray += rMarkup;
    }

    if (opening) {
      tray = `<g opacity="0">${fade(0, 1, 0.4, 0.05)}${tray}</g>`;
    } else if (tearing) {
      tray = `<g opacity="1">${fade(1, 0.65, 0.45, 0.15)}${tray}</g>`;
    } else if (dead) {
      tray = `<g opacity="0.65">${tray}</g>`;
    }
    out += tray;

    // Cells inside this tray
    const fSlots = scenario.slotOrder.filter(id => scenario.slotDefs[id].frameId === f.id);
    for (const id of fSlots) {
      const cell = placed.get(id)!;
      const snap = step.slots[id];
      if (snap.state === 'unborn') continue;
      const dimmed = paused && !isSlotTargeted(step, id);
      const isAllocating =
        (op?.kind === 'alloc' && op.slotId === id) ||
        (op?.kind === 'enter' && op.allocSlotId === id) ||
        (op?.kind === 'call_alloc' && cell.frameId === op.frameId);
      const isWriting =
        (op?.kind === 'write' && op.slotId === id) ||
        (op?.kind === 'pass_arg' && op.arg.paramId === id);
      const isTearingDown = op?.kind === 'teardown' && cell.frameId === op.frameId;

      out += drawStandardCell(cell, step, prev, P, animate, {
        dimmed,
        hiddenRef: cell.def.kind === 'ref',
        highlightColor: slotHighlightColor(op, id, P),
        highlightBegin: op?.kind === 'deref' || op?.kind === 'alias' ? T.prepare + T.follow - 0.15 : 0.1,
        isWriting,
        isAllocating,
        isTearingDown,
      });
    }
  }

  // 4. Cross-tray pointer arrows (solid for int*, dashed for hidden-pointer int&!)
  for (const id of scenario.slotOrder) {
    const def = scenario.slotDefs[id];
    if (def.kind !== 'ptr' && def.kind !== 'ref') continue;
    const snap = step.slots[id];
    const prevSnap = prev?.slots[id];
    if (!snap.targetId) continue;
    const from = placed.get(id);
    const to = placed.get(snap.targetId);
    if (!from || !to) continue;
    const isRef = def.kind === 'ref';
    const col = slotColor(P, def);
    const wasAlive = prevSnap?.state === 'live' && prevSnap.targetId;

    // Clean right-side sweeping loop from callee cell up into caller cell (never crosses text!).
    const sx = from.x + from.w;
    const sy = from.y + from.h / 2;
    const ex = to.x + to.w + 4;
    const ey = to.y + to.h / 2;
    const bulgeX = Math.max(sx, ex) + 58;
    const d = `M ${round(sx)} ${round(sy)} C ${round(bulgeX)} ${round(sy)}, ${round(bulgeX)} ${round(ey)}, ${round(ex)} ${round(ey)}`;
    const head = `<path d="M -9 -5.5 L 0 0 L -9 5.5 Z" fill="${col}" transform="translate(${round(ex)} ${round(ey)}) rotate(180)"/>`;

    const drawCrossArrow = (arrowOpts: {
      growAt?: number | null;
      followAt?: number | null;
      fadeOutAt?: number | null;
    }): string => {
      const grow = arrowOpts.growAt !== null && arrowOpts.growAt !== undefined ? ` data-grow="${round(arrowOpts.growAt)}"` : '';
      const dash = isRef ? ' stroke-dasharray="7 5"' : '';
      let g = '<g>';
      if (arrowOpts.fadeOutAt !== null && arrowOpts.fadeOutAt !== undefined) {
        g += fade(1, 0, 0.35, arrowOpts.fadeOutAt);
      }
      g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/>`;
      g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.5"${dash}${grow}/>`;
      if (arrowOpts.growAt !== null && arrowOpts.growAt !== undefined) {
        g += `<g opacity="0">${fade(0, 1, 0.15, arrowOpts.growAt + 0.45)}${head}</g>`;
      } else {
        g += head;
      }
      if (arrowOpts.followAt !== null && arrowOpts.followAt !== undefined) {
        g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" data-follow="${round(arrowOpts.followAt)}"/>`;
      }
      if (isRef) {
        g += text(bulgeX - 8, (sy + ey) / 2 + 5, 'alias', 13, col, 'start');
      }
      g += '</g>';
      return g;
    };

    if (snap.state === 'live') {
      const growing = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
      const following =
        animate &&
        ((op?.kind === 'deref' && op.ptrSlotId === id) ||
          (op?.kind === 'alias' && op.refSlotId === id));
      out += drawCrossArrow({
        growAt: growing ? T.prepare + T.travel : null,
        followAt: following ? T.prepare : null,
      });
    } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasAlive) {
      out += drawCrossArrow({ fadeOutAt: 0.15 });
    }
  }

  // 5. Positional Parameter Alignment Drop-Rail (between caller and callee trays during handoff!)
  if (step.handoff) {
    const calleeBox = trayBoxes.get(step.handoff.calleeFrameId);
    if (calleeBox) {
      const railY = calleeBox.y - 38;
      // Rail track spanning the parameter columns
      const firstCell = placed.get(step.handoff.args[0].paramId);
      const lastCell = placed.get(step.handoff.args[step.handoff.args.length - 1].paramId);
      if (firstCell && lastCell) {
        out +=
          `<rect x="${round(firstCell.x - 10)}" y="${round(railY - 4)}" ` +
          `width="${round(lastCell.x + lastCell.w - firstCell.x + 20)}" height="32" rx="16" ` +
          `fill="${P.pane}" stroke="${P.read}" stroke-width="1.5"/>`;
      }
      step.handoff.args.forEach((arg, idx) => {
        const dest = placed.get(arg.paramId);
        if (!dest) return;
        const cx = dest.x + dest.w / 2;
        const passed = idx < step.handoff!.passedCount;
        const passingNow = animate && op?.kind === 'pass_arg' && op.arg.paramIndex === idx;
        const chipLabel =
          arg.kind === 'ref'
            ? `#${idx + 1} &${arg.argText} (64)`
            : `#${idx + 1}: ${arg.argText}`;
        const chipColor = passingNow ? P.write : passed ? P.muted : P.read;
        out += text(cx, railY + 17, chipLabel, 15, chipColor, 'middle');
        // Downward alignment arrow stopping cleanly above the address label
        const arrowTop = railY + 28;
        const arrowBot = dest.y - 26;
        out +=
          `<line x1="${round(cx)}" y1="${round(arrowTop)}" x2="${round(cx)}" y2="${round(arrowBot)}" ` +
          `stroke="${chipColor}" stroke-width="${passingNow ? 2.5 : 1.5}" stroke-dasharray="${passed && !passingNow ? '3 3' : ''}"/>` +
          `<path d="M -5 -4 L 0 2 L 5 -4 Z" fill="${chipColor}" transform="translate(${round(cx)} ${round(arrowBot)})"/>`;
        if (passingNow) {
          const dropVal = arg.kind === 'ref' ? '64' : arg.argText;
          out += flyingPill(
            dropVal,
            P.write,
            `M ${round(cx)} ${round(railY + 12)} L ${round(cx)} ${round(dest.y + dest.h / 2)}`,
            T.prepare * 0.7,
            T.travel * 0.85,
            T.prepare * 0.7 + T.travel * 0.85,
            P,
            22
          );
        }
      });
    }
  }

  // 6. Main Evaluation Pane
  const paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate);
  out += paneRes.markup;

  // 7. Flights for read / addr / write / return_eval / return_sub
  if (animate && op) {
    const ty = paneRes.ty - 10;
    const spanCx = (sp: [number, number]): number => paneRes.tx + ((sp[0] + sp[1]) / 2) * paneRes.paneChar;
    const p = (...vals: number[]): string => vals.map(round).join(' ');

    if (op.kind === 'read') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = cell.x + cell.w / 2;
        const sy = cell.y + cell.h / 2;
        const dx = spanCx(op.span);
        const midY = (sy + ty) / 2;
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'addr') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = cell.x + 16;
        const sy = cell.y - 12;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx - 30, sy + 80)}, ${p(dx, ty - 70)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'write') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = spanCx(op.span);
        const ex = cell.x + cell.w / 2;
        const ey = cell.y + cell.h / 2;
        const midY = (ey + ty) / 2;
        out += flyingPill(
          op.value,
          P.write,
          `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'return_eval') {
      // Send evaluated return value into the callee tray's explicit `return` slot!
      const tray = trayBoxes.get(op.frameId);
      if (tray) {
        const sx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.vars[4],
          `M ${p(sx, ty)} C ${p(sx + 40, ty - 70)}, ${p(tray.retCx, tray.retCy + 70)}, ${p(tray.retCx, tray.retCy)}`,
          0.35,
          0.85,
          1.25,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'return_sub') {
      // Fly value from callee's `return` slot down into caller's restored pane!
      const tray = trayBoxes.get(op.frameId);
      if (tray) {
        const dx = paneRes.tx + op.callSpan[0] * paneRes.paneChar + 14;
        out += flyingPill(
          op.value,
          P.vars[4],
          `M ${p(tray.retCx, tray.retCy)} C ${p(tray.retCx, ty - 60)}, ${p(dx, ty - 60)}, ${p(dx, ty)}`,
          0.15,
          0.9,
          1.1,
          P,
          paneRes.paneSize
        );
      }
    }
  }

  return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
}

// ============================================================================
// VARIANT C: Horizontal Framed Blocks + Call-Stack Gutter & Breadcrumb
//            + Signature Binding Ribbon + Hollow Scoped Alias Pill for int&
// ============================================================================
export function renderVariantC(input: RenderInput): RenderResult {
  const { scenario, stepIndex, P, animate } = input;
  const step = scenario.steps[stepIndex];
  const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
  const op = animate ? step.op : null;

  const codeX = MARGIN;
  const codeW = codePanelWidth(scenario, 16);
  const rightX = codeX + codeW + 46;

  const hasPtrParam = scenario.slotOrder.some(id => scenario.slotDefs[id].kind === 'ptr');
  const frameTopY = hasPtrParam ? 116 : 64;
  const cellY = frameTopY + 46;
  const frameH = CELL + 88;
  const cellW = (def: SlotDef): number =>
    def.kind === 'ref'
      ? 136
      : Math.max(def.size === 8 ? 104 : 84, Math.ceil(def.name.length * 22 * CHAR + 20));

  const allFrameIds = Array.from(new Set(scenario.slotOrder.map(id => scenario.slotDefs[id].frameId)));
  const placed = new Map<string, PlacedCell>();
  const frameRects = new Map<string, { x: number; y: number; w: number; h: number }>();

  let cursorX = rightX;
  for (const fid of allFrameIds) {
    const fSlots = scenario.slotOrder.filter(id => scenario.slotDefs[id].frameId === fid);
    const padX = 14;
    const fx = cursorX;
    let cx = fx + padX;
    for (const id of fSlots) {
      const def = scenario.slotDefs[id];
      const w = cellW(def);
      placed.set(id, { def, x: cx, y: cellY, w, h: CELL, frameId: fid });
      cx += w + 10;
    }
    const fw = Math.max(120, cx - fx - 10 + padX);
    frameRects.set(fid, { x: fx, y: frameTopY, w: fw, h: frameH });
    cursorX += fw + 22;
  }

  const rightW = Math.max(540, cursorX - 22 - rightX);

  // Two-tier pane area: reserves a clean strip above pane for Signature Ribbon / Floating Return Chip!
  const ribbonY = frameTopY + frameH + 30;
  const ribbonH = 44;
  const paneY = ribbonY + ribbonH + 14;
  const paneH = 82;
  const rightBottom = paneY + paneH + 22;

  const codeH = Math.max(scenario.source.length * LINE + 76, rightBottom - MARGIN);
  const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
  const width = rightX + rightW + MARGIN;

  let out = '';

  // 1. Code panel with Call-Stack Breadcrumb & Paused-Line Gutter
  const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
    x: codeX,
    y: MARGIN,
    w: codeW,
    h: codeH,
    topPad: 82,
    gutterExtra: 14,
    showCallGutter: true,
    showBreadcrumb: true,
  });
  out += codeRendered.markup;

  // 2. Tether
  const tetherMid = paneY + paneH / 2;
  const tetherPath = (line: number): string =>
    `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
  const tD = tetherPath(step.line);
  out += animated(
    `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
    animate && prev && prev.line !== step.line ? animateAttr('d', tetherPath(prev.line), tD, 0.35) : ''
  );

  // 3. Horizontal Rounded Frame Containers (with top-left function tabs!)
  for (const f of step.frames) {
    const fr = frameRects.get(f.id);
    if (!fr) continue;
    const active = f.status === 'active';
    const paused = f.status === 'paused';
    const dead = f.status === 'dead';
    const opening = animate && op?.kind === 'call_alloc' && op.frameId === f.id;
    const tearing = animate && op?.kind === 'teardown' && op.frameId === f.id;

    const stroke = active ? P.read : dead ? P.deadStroke : P.tether;
    const dash = dead ? ' stroke-dasharray="6 5"' : '';
    const tabLabel = `${f.fnName}()`;
    const tabW = Math.max(66, tabLabel.length * 16 * CHAR + 20);

    let box =
      `<rect x="${round(fr.x)}" y="${round(fr.y)}" width="${round(fr.w)}" height="${round(fr.h)}" rx="9" ` +
      `fill="${dead ? P.deadFill : 'none'}" stroke="${stroke}" stroke-width="${active ? 2.5 : 1.8}"${dash}/>` +
      // Top-left header tab pill straddling the frame border
      `<rect x="${round(fr.x + 10)}" y="${round(fr.y - 13)}" width="${round(tabW)}" height="24" rx="6" ` +
      `fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` +
      text(
        fr.x + 10 + tabW / 2,
        fr.y + 4,
        tabLabel,
        15,
        active ? P.bg : dead ? P.grey : P.muted,
        'middle'
      );

    if (dead) {
      box += text(fr.x + fr.w - 10, fr.y + 4, 'ended', 12, P.grey, 'end');
    }

    if (opening) {
      box = `<g opacity="0">${fade(0, 1, 0.4, 0.05)}${box}</g>`;
    } else if (tearing) {
      box = `<g opacity="1">${fade(1, 0.5, 0.45, 0.15)}${box}</g>`;
    } else if (dead) {
      box = `<g opacity="0.5">${box}</g>`;
    }
    out += box;

    // Draw slots inside this frame
    const fSlots = scenario.slotOrder.filter(id => scenario.slotDefs[id].frameId === f.id);
    for (const id of fSlots) {
      const cell = placed.get(id)!;
      const snap = step.slots[id];
      if (snap.state === 'unborn') continue;

      if (cell.def.kind === 'ref') {
        // VARIANT C: Hollow Scoped Alias Pill (NO storage cell, NO address!) + Curved Alias Ribbon!
        const col = slotColor(P, cell.def);
        const pillCx = cell.x + cell.w / 2;
        const pillCy = cell.y + cell.h / 2;
        const targetId = snap.targetId ?? prev?.slots[id]?.targetId;
        const targetCell = targetId ? placed.get(targetId) : null;
        const binding = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
        const aliasing = animate && op?.kind === 'alias' && op.refSlotId === id;
        const isTearing = animate && op?.kind === 'teardown' && op.frameId === f.id;

        if (snap.state === 'live') {
          let pill =
            `<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" ` +
            `fill="${P.bg}" stroke="${col}" stroke-width="2.5"/>` +
            text(pillCx, pillCy + 7, cell.def.name, 20, col, 'middle') +
            text(pillCx, pillCy + 42, 'alias · no cell', 12, P.muted, 'middle');

          if (aliasing) {
            pill +=
              `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.4, 0.85)}` +
              `<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" fill="${col}"/>` +
              `</g>`;
          }
          if (binding) {
            pill = `<g opacity="0">${fade(0, 1, 0.35, 0.25)}${pill}</g>`;
          }
          out += pill;

          // Curved alias ribbon linking hollow pill left edge → target cell right edge!
          if (targetCell && snap.targetId) {
            const sx = cell.x + 4;
            const sy = pillCy;
            const ex = targetCell.x + targetCell.w + 2;
            const ey = targetCell.y + targetCell.h / 2;
            const d = `M ${round(sx)} ${round(sy)} C ${round((sx + ex) / 2)} ${round(sy)}, ${round((sx + ex) / 2)} ${round(ey)}, ${round(ex)} ${round(ey)}`;
            const grow = binding ? ` data-grow="${round(T.prepare + 0.35)}"` : '';
            out +=
              `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/>` +
              `<path d="${d}" fill="none" stroke="${col}" stroke-width="3"${grow}/>` +
              `<circle cx="${round(ex)}" cy="${round(ey)}" r="5" fill="${col}"/>`;
            if (aliasing) {
              out += `<path d="${d}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`;
            }
          }
        } else if (snap.state === 'dead' && isTearing && prev?.slots[id]?.state === 'live') {
          out +=
            `<g opacity="1">${fade(1, 0, 0.45, 0.15)}` +
            `<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" fill="${P.bg}" stroke="${col}" stroke-width="2"/>` +
            text(pillCx, pillCy + 7, cell.def.name, 20, col, 'middle') +
            `</g>`;
        }
        continue;
      }

      const dimmed = paused && !isSlotTargeted(step, id);
      const isAllocating =
        (op?.kind === 'alloc' && op.slotId === id) ||
        (op?.kind === 'enter' && op.allocSlotId === id) ||
        (op?.kind === 'call_alloc' && cell.frameId === op.frameId);
      const isWriting =
        (op?.kind === 'write' && op.slotId === id) ||
        (op?.kind === 'pass_arg' && op.arg.paramId === id);
      const isTearingDown = op?.kind === 'teardown' && cell.frameId === op.frameId;

      out += drawStandardCell(cell, step, prev, P, animate, {
        dimmed,
        highlightColor: slotHighlightColor(op, id, P),
        highlightBegin: op?.kind === 'deref' || op?.kind === 'alias' ? T.prepare + T.follow - 0.15 : 0.1,
        isWriting,
        isAllocating,
        isTearingDown,
      });
    }
  }

  // 4. Pointer arcs (int* only) drawn over frame borders, anchored clear of top-left tabs
  for (const id of scenario.slotOrder) {
    const def = scenario.slotDefs[id];
    if (def.kind !== 'ptr') continue;
    const snap = step.slots[id];
    const prevSnap = prev?.slots[id];
    if (!snap.targetId) continue;
    const from = placed.get(id);
    const to = placed.get(snap.targetId);
    if (!from || !to) continue;
    const wasAlive = prevSnap?.state === 'live' && prevSnap.targetId;
    const fromAnchor: PlacedCell = { ...from, x: from.x + from.w - 28, w: 28 };
    const toAnchor: PlacedCell = { ...to, x: to.x + to.w - 28, w: 28 };
    if (snap.state === 'live') {
      const growing = animate && op?.kind === 'pass_arg' && op.arg.paramId === id;
      const following = animate && op?.kind === 'deref' && op.ptrSlotId === id;
      out += drawPointerArc(fromAnchor, toAnchor, slotColor(P, def), P, {
        archY: frameTopY - 74,
        dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
        growAt: growing ? T.prepare + T.travel : null,
        followAt: following ? T.prepare : null,
      });
    } else if (snap.state === 'dead' && animate && op?.kind === 'teardown' && wasAlive) {
      out += drawPointerArc(fromAnchor, toAnchor, slotColor(P, def), P, {
        archY: frameTopY - 74,
        fadeOutAt: 0.15,
      });
    }
  }

  // 5. Ribbon Strip above Pane:
  //    - During call_alloc / pass_arg: Signature Initialization Ribbon (`int a = 1, int b = 6`)!
  //    - During return_eval / return_sub: Floating Return Chip (`return → 7`)!
  let overridePane: { text: string; expr?: [number, number]; frameId?: string } | undefined;
  const sigBindingCenters: number[] = [];

  if (step.handoff) {
    // Top strip shows muted caller call site; main pane shows callee parameter initialization!
    out += rect(rightX, ribbonY, rightW, ribbonH, P.panel, P.gapStroke, 6, 1.5);
    out += text(rightX + 14, ribbonY + 27, 'call:', 15, P.muted);
    out += renderColoredText(
      rightX + 68,
      ribbonY + 28,
      step.handoff.callerPane,
      19,
      P,
      scenario,
      step.frames.find(f => f.status === 'paused')?.id ?? 'main'
    );

    const bindings = step.handoff.args
      .map((a, idx) => {
        const rhs = idx < step.handoff!.passedCount ? a.argText : '?';
        return `${a.paramType} ${a.paramName} = ${rhs}`;
      })
      .join(',  ');
    overridePane = {
      text: bindings,
      frameId: step.handoff.calleeFrameId,
    };
    // Precompute centers of each binding's RHS for write flights.
    const maxLen = Math.max(bindings.length, 14);
    const pSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 36) / (maxLen * CHAR)));
    const pChar = pSize * CHAR;
    let searchAt = 0;
    for (const a of step.handoff.args) {
      const piece = `${a.paramType} ${a.paramName} = `;
      const idx = bindings.indexOf(piece, searchAt);
      const valStart = idx >= 0 ? idx + piece.length : 0;
      sigBindingCenters.push(rightX + 20 + (valStart + a.argText.length / 2) * pChar);
      searchAt = valStart + 1;
    }
  } else if (step.returnCarry) {
    // Glowing floating return chip right above the pane!
    const chipCx = rightX + rightW / 2;
    const chipCy = ribbonY + ribbonH / 2;
    const label = `return value:  ${step.returnCarry.value}`;
    const chip = pillBadge(chipCx, chipCy, label, P.panel, P.vars[4], P.vars[4], 18, 16);
    if (animate && op?.kind === 'return_eval') {
      out += `<g opacity="0">${fade(0, 1, 0.35, 0.45)}${chip}</g>`;
    } else if (animate && op?.kind === 'return_sub') {
      out += `<g opacity="1">${fade(1, 0, 0.25, 0.9)}${chip}</g>`;
    } else {
      out += chip;
    }
  } else {
    // Show compact paused-caller note if inside a callee
    const topPaused = [...step.frames].reverse().find(f => f.status === 'paused' && f.pausedPane);
    if (topPaused) {
      out +=
        `<rect x="${round(rightX)}" y="${round(ribbonY + 6)}" width="${round(rightW)}" height="32" rx="6" ` +
        `fill="${P.panel}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="4 4"/>` +
        text(
          rightX + 14,
          ribbonY + 27,
          `↩ waiting in ${topPaused.fnName}():  ${topPaused.pausedPane}`,
          15,
          P.muted
        );
    }
  }

  // 6. Main Evaluation Pane (with direct call-span collapse on return_sub!)
  let paneRes: { markup: string; tx: number; ty: number; paneSize: number; paneChar: number };
  if (animate && op?.kind === 'return_sub' && prev) {
    const caller = prev.frames.find(f => f.id === op.callerFrameId);
    const before = caller?.pausedPane ?? step.pane;
    const [s, e] = op.callSpan;
    const newLen = op.value.length;
    const maxLen = Math.max(before.length, step.pane.length, 14);
    const pSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 36) / (maxLen * CHAR)));
    const pChar = pSize * CHAR;
    const tx = rightX + 20;
    const ty = paneY + paneH / 2 + pSize * 0.34;
    const at = 0.95;
    const sx = tx + s * pChar;
    const dx = (newLen - (e - s)) * pChar;

    let pMarkup = rect(rightX, paneY, rightW, paneH, P.pane, 'none', 8);
    pMarkup += exprBg(tx, ty, step.expr, P, pSize);
    pMarkup +=
      `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}` +
      `${markBox(sx, ty, (e - s) * pChar, P.vars[4], P.derefFill)}</g>`;
    pMarkup += renderPaneText(tx, ty, before, 0, s, op.callSpan, P, scenario, op.callerFrameId, pSize);
    const oldCall = scaleAbout(
      renderPaneText(sx, ty, before, s, e, op.callSpan, P, scenario, op.callerFrameId, pSize),
      sx + ((e - s) * pChar) / 2,
      ty - 10,
      1,
      0.4,
      at - 0.2,
      0.2
    );
    const newVal = scaleAbout(
      renderPaneText(sx, ty, step.pane, s, s + newLen, step.expr, P, scenario, op.callerFrameId, pSize),
      sx + (newLen * pChar) / 2,
      ty - 10,
      0.4,
      1,
      at,
      0.28
    );
    pMarkup += `<g>${hide(at)}${oldCall}</g>`;
    pMarkup += `<g opacity="0">${show(at)}${newVal}</g>`;
    pMarkup += glide(
      renderPaneText(tx + e * pChar, ty, before, e, before.length, op.callSpan, P, scenario, op.callerFrameId, pSize),
      dx,
      at + 0.05,
      0.28
    );
    paneRes = { markup: pMarkup, tx, ty, paneSize: pSize, paneChar: pChar };
  } else {
    paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate, overridePane);
  }
  out += paneRes.markup;

  // 7. Value flights
  if (animate && op) {
    const ty = paneRes.ty - 10;
    const spanCx = (sp: [number, number]): number => paneRes.tx + ((sp[0] + sp[1]) / 2) * paneRes.paneChar;
    const p = (...vals: number[]): string => vals.map(round).join(' ');
    const midY = frameTopY + frameH + 14;

    if (op.kind === 'read' || (op.kind === 'return_eval' && op.readSlotId)) {
      const sid = op.kind === 'read' ? op.slotId : op.readSlotId!;
      const cell = placed.get(sid);
      if (cell) {
        const sx = cell.x + cell.w / 2;
        const sy = cell.y + cell.h / 2;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'addr') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = cell.x + 16;
        const sy = cell.y - 12;
        const dx = spanCx(op.span);
        out += flyingPill(
          op.value,
          P.read,
          `M ${p(sx, sy)} C ${p(sx - 20, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'write') {
      const cell = placed.get(op.slotId);
      if (cell) {
        const sx = spanCx(op.span);
        const ex = cell.x + cell.w / 2;
        const ey = cell.y + cell.h / 2;
        out += flyingPill(
          op.value,
          P.write,
          `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'pass_arg' && op.arg.kind !== 'ref') {
      const dest = placed.get(op.arg.paramId);
      if (dest) {
        const sx = sigBindingCenters[op.arg.paramIndex] ?? paneRes.tx + 90;
        const ex = dest.x + dest.w / 2;
        const ey = dest.y + dest.h / 2;
        out += flyingPill(
          op.arg.argText,
          P.write,
          `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
          T.prepare,
          T.travel,
          T.prepare + T.travel,
          P,
          paneRes.paneSize
        );
      }
    } else if (op.kind === 'return_sub') {
      // Arc directly from floating return chip down onto the call span in pane!
      const sx = rightX + rightW / 2;
      const sy = ribbonY + ribbonH / 2;
      const ex = paneRes.tx + ((op.callSpan[0] + op.callSpan[1]) / 2) * paneRes.paneChar;
      out += flyingPill(
        op.value,
        P.vars[4],
        `M ${p(sx, sy)} C ${p(sx, sy + 28)}, ${p(ex, ty - 34)}, ${p(ex, ty)}`,
        0.1,
        0.8,
        0.95,
        P,
        paneRes.paneSize
      );
    }
  }

  return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
}

export function renderVariant(id: VariantId, input: RenderInput): RenderResult {
  if (id === 'B') return renderVariantB(input);
  if (id === 'C') return renderVariantC(input);
  return renderVariantA(input);
}
