// The bits view (`bits` traces): integers drawn as their bytes and bits.
//
// Memory shows each variable's value above its bytes in hex, in the byte order the player's
// Little-endian / Big-endian switch picks, with an arrow from the least to the most significant
// byte. The pane adds a workbench under the expression: the value's bits above their hex, most
// significant bit left. Narrowing strikes out the dropped bytes; widening a signed value carries
// its sign bit along arcs into the new bytes, and widening an unsigned one fades in zeros.
import { type ByteValue, encodeBytes, hexByte, toBytesMSB } from '../../core/bytes.ts';
import { type ExecutionTrace, convertOperand } from '../../core/trace_format.ts';
import { type Integer, integerLiteral } from '../../core/integers.ts';
import {
  BYTE_CELL_HEIGHT,
  BYTE_CELL_MAX_HEIGHT,
  type ByteCellState,
  type ByteVariableState,
  hatchDefs,
  renderByteMemory,
} from '../parts/byte_memory.ts';
import { flight } from '../anim/flight.ts';
import { animateTransform } from '../anim/track.ts';
import {
  type BitwiseOperation,
  bitwiseOperation,
  columnTurns,
  integerOf,
  isColumnwise,
  isCombining,
  resultType,
} from '../bitwise.ts';
import { CHAR, T } from '../constants.ts';
import { type PreparedModel, arrival, copies, copyBegin, opSeconds, stepSeconds, workSpan } from '../model.ts';
import { code, tether } from '../parts/code_panel.ts';
import { transfers } from '../parts/flights.ts';
import { type SceneContext, previousLine, typeColour, weakMemo } from '../parts/focus.ts';
import { arrows } from '../parts/links.ts';
import { output } from '../parts/output.ts';
import { pane } from '../parts/pane.ts';
import { arrowhead, fade, glide, hide, pulseAbout, rect, round, show, swapAt, text } from '../svg.ts';
import type { TraceView } from './index.ts';

type BitAction =
  | {
      kind: 'narrow' | 'zero-extend' | 'sign-extend' | 'reinterpret';
      signBit?: 0 | 1;
      fromType: string;
      toType: string;
      fromInfo: Integer;
      toInfo: Integer;
      beforeVal: bigint;
      afterVal: bigint;
    }
  | {
      /** `a & b` over its result, bit under bit, or `~a` and `a << n` turning into theirs in place. */
      kind: 'bitwise';
      operation: BitwiseOperation;
      type: string;
      info: Integer;
      afterVal: bigint;
    }
  | {
      kind: 'value';
      type: string;
      info: Integer;
      value: bigint;
    };

type Step = ExecutionTrace['steps'][number];

/** Sign-bit copies a convert makes: one per byte a signed value widens into. */
function signCopies(m: PreparedModel, step: Step): number {
  const { op } = step;
  if (op?.kind !== 'convert') return 0;
  const from = integerOf(m.trace, op.from);
  return from.signed ? Math.max(0, integerOf(m.trace, op.to).size - from.size) : 0;
}

function activeBitAction(c: SceneContext): BitAction | null {
  const { step, prev, m } = c;
  const op = step.op;
  if (op?.kind === 'convert') {
    const beforeVal = prev ? convertOperand(prev, op) : null;
    const afterVal = integerLiteral(op.value);
    if (beforeVal === null || afterVal === null) return null;
    const fromInfo = integerOf(m.trace, op.from);
    const toInfo = integerOf(m.trace, op.to);
    let kind: 'narrow' | 'zero-extend' | 'sign-extend' | 'reinterpret' = 'reinterpret';
    let signBit: 0 | 1 | undefined;
    if (toInfo.size < fromInfo.size) {
      kind = 'narrow';
    } else if (toInfo.size > fromInfo.size) {
      if (fromInfo.signed) {
        kind = 'sign-extend';
        signBit = fromInfo.wrap(beforeVal) < 0n ? 1 : 0;
      } else {
        kind = 'zero-extend';
      }
    }
    return { kind, signBit, fromType: op.from, toType: op.to, fromInfo, toInfo, beforeVal, afterVal };
  }
  if (op?.kind === 'eval' || op?.kind === 'print') {
    const value = integerLiteral(op.value);
    const type = resultType(step);
    if (value === null || !type) return null;
    const operation = bitwiseOperation(m.trace, prev, step);
    if (operation) return { kind: 'bitwise', operation, type, info: operation.info, afterVal: operation.result };
    return { kind: 'value', type, info: integerOf(m.trace, type), value };
  }
  if (op && (op.kind === 'read' || op.kind === 'write')) {
    const value = integerLiteral(op.value);
    if (value === null) return null;
    const type = m.leaves.find(l => l.name === op.name)?.type ?? 'int';
    return { kind: 'value', type, info: integerOf(m.trace, type), value };
  }
  // A statement with a single literal shows it before anything happens to it.
  const literals = op === null ? (step.types ?? []).filter(t => !t.slot) : [];
  if (literals.length === 1) {
    const value = integerLiteral(step.pane.slice(...literals[0].span));
    if (value !== null) {
      const { type } = literals[0];
      return { kind: 'value', type, info: integerOf(m.trace, type), value };
    }
  }
  return null;
}

const STAGGER = 0.2;
const TRAVEL = 0.55;
/** Seconds from the start of the sign copies until their arcs have faded. */
const signSeconds = (copies: number): number => (copies - 1) * STAGGER + TRAVEL + 0.7;

function bitStepSeconds(m: PreparedModel, i: number): number {
  const { steps } = m;
  const step = steps[i];
  const op = step.op;
  if (op?.kind === 'convert') {
    const copies = signCopies(m, step);
    const signDone = copies > 0 ? arrival(op) + signSeconds(copies) : 0;
    return step.hold + Math.max(opSeconds(op), signDone);
  }
  return stepSeconds(steps, i);
}

// ============================================================================================
// MEMORY: shared byte-accurate hex strip, in the chosen byte order
// ============================================================================================

function headerFor(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return String(val);
}

function bytesFor(val: unknown, size: number, littleEndian: boolean): ByteValue[] {
  if (val === null || val === undefined) return Array.from({ length: size }, () => null);
  if (typeof val === 'number') return encodeBytes(BigInt(val), size, littleEndian);
  return Array.from({ length: size }, () => '?');
}

function memory(c: SceneContext, padId: string): string {
  const { g, step, prev, op, littleEndian } = c;
  const writing = new Set(op && op.kind === 'write' ? g.cellsOf(op.name).map(l => l.name) : []);
  return renderByteMemory(c, {
    padId,
    stateOf(leaf): ByteVariableState {
      const before = prev ? prev.values[leaf.name] : null;
      const after = step.values[leaf.name];
      const beforeBytes = bytesFor(before, leaf.size, littleEndian);
      const afterBytes = bytesFor(after, leaf.size, littleEndian);
      const bytes: ByteCellState[] = afterBytes.map((b, k) => ({
        before: beforeBytes[k],
        after: b,
      }));
      return {
        beforeHeader: headerFor(before),
        afterHeader: headerFor(after),
        bytes,
        changing: writing.has(leaf.name),
      };
    },
  });
}

// ============================================================================================
// PANE: the workbench, bits above hex, most significant bit left
// ============================================================================================

const BIT_FONT = 24;
const HEX_FONT = 21;
const RESULT_FONT = 25;
const CARD_PAD_X = 16;
const CARD_PAD_Y = 12;

/**
 * The workbench's horizontal metrics. A wide integer squeezes its bits horizontally (`squeeze`
 * below 1) rather than widen the drawing past what the rest of it needs and shrink everything.
 */
interface Bench {
  squeeze: number;
  /** Distance between neighbouring bits. */
  step: number;
  nibble: number;
  nibbleGap: number;
  byte: number;
  byteGap: number;
}

function bench(squeeze: number): Bench {
  const step = BIT_FONT * CHAR * squeeze;
  // The gaps that group bits into nibbles and bytes give way more slowly than the bits.
  const gap = Math.sqrt(squeeze);
  const nibbleGap = 7 * gap;
  return { squeeze, step, nibble: 4 * step, nibbleGap, byte: 8 * step + nibbleGap, byteGap: 14 * gap };
}

const UNSQUEEZED = bench(1);

const RESULT_GAP = 16;
const labelWidth = (label: string | number): number =>
  (typeof label === 'number' ? label : label.length) * RESULT_FONT * CHAR;

/** Width of `bytes` byte slots side by side. */
const slotsWidth = (b: Bench, bytes: number): number => bytes * b.byte + Math.max(0, bytes - 1) * b.byteGap;

/** Width of a card holding `bytes` and a result `label` beside them. */
const cardWidth = (b: Bench, bytes: number, label: string | number): number =>
  slotsWidth(b, bytes) + RESULT_GAP + labelWidth(label) + 2 * CARD_PAD_X;

/** The least squeezed bench, down to `floor`, whose card fits `room`. */
function fittedBench(bytes: number, label: string | number, room: number, floor: number): Bench {
  for (let squeeze = 1; squeeze > floor; squeeze -= 0.01) {
    const b = bench(squeeze);
    if (cardWidth(b, bytes, label) <= room) return b;
  }
  return bench(floor);
}

/** Each farther sign-bit arc peaks this much higher than the one before. */
const ARC_RISE = 9;
/** Card offset below `g.ty` when there are no sign-extension arcs. */
const BASE_CARD_OFFSET = 24;
/** Card offset below `g.ty` for a single sign-extension arc (keeps flying circle below type underline). */
const ARC_CARD_OFFSET = 35;

/** What the workbench must hold for a trace: its widest integer, longest result, card drop for arcs. */
interface WorkbenchExtent {
  bytes: number;
  labelChars: number;
  /** Vertical offset from `g.ty` to the top of the workbench card. */
  cardOffset: number;
  /** Height of the tallest card. */
  cardHeight: number;
}

/** Characters beside a stack of `values`: the longest of them after an operator or `= `. */
const stackLabelChars = (values: readonly bigint[]): number =>
  Math.max(...values.map(value => String(value).length)) + 2;

const workbenchExtent = weakMemo<PreparedModel, WorkbenchExtent>(m => {
  const sizes = m.leaves.map(l => l.size);
  let labelChars = 0;
  let arcs = 0;
  let combines = false;
  for (const [i, step] of m.steps.entries()) {
    const operation = bitwiseOperation(m.trace, m.steps[i - 1] ?? null, step);
    if (operation && isCombining(operation)) {
      combines = true;
      labelChars = Math.max(labelChars, stackLabelChars(operation.operands));
    }
    arcs = Math.max(arcs, signCopies(m, step));
    for (const part of step.types ?? []) sizes.push(integerOf(m.trace, part.type).size);
    const { op } = step;
    if (op?.kind === 'convert') sizes.push(integerOf(m.trace, op.from).size, integerOf(m.trace, op.to).size);
    if (op && 'value' in op) {
      labelChars = Math.max(labelChars, op.value.length + 2);
    } else if (op === null) {
      const literals = (step.types ?? []).filter(t => !t.slot);
      if (literals.length === 1) {
        const value = integerLiteral(step.pane.slice(...literals[0].span));
        if (value !== null) labelChars = Math.max(labelChars, String(value).length + 2);
      }
    }
  }
  const cardOffset = arcs > 0 ? ARC_CARD_OFFSET + (arcs - 1) * ARC_RISE : BASE_CARD_OFFSET;
  const cardHeight = combines ? STACK_HEIGHT : CARD_HEIGHT;
  return { bytes: Math.max(1, ...sizes), labelChars, cardOffset, cardHeight };
});

interface ByteInk {
  bits: string;
  hex: string;
  /** Colour of the most significant bit when it differs from `bits`. */
  msb?: string;
}

/** Centre of bit `i` (0 = most significant) of the byte drawn at `x`. */
const bitCx = (b: Bench, x: number, i: number): number =>
  x + (i < 4 ? 0 : b.nibble + b.nibbleGap) + ((i % 4) + 0.5) * b.step;

const bitsOf = (byte: number): string => byte.toString(2).padStart(8, '0');

/** Everything drawn for one byte of a value, as one group that says which byte it is. */
const byteGroup = (byte: number, content: string): string =>
  `<g class="cv-bit-byte" data-bits="${bitsOf(byte)}">${content}</g>`;

/** Rewraps one bit's markup, bit `i` of its byte, so that it appears, changes or leaves by itself. */
type BitMotion = (markup: string, i: number) => string;

/** One binary digit centred at `cx`; a squeezed one is narrower, not smaller, to stay legible. */
const drawBit = (b: Bench, cx: number, y: number, bit: string, colour: string): string => {
  const squeeze = b.squeeze === 1 ? '' : ` scale(${round(b.squeeze)} 1)`;
  return `<g transform="translate(${round(cx)} 0)${squeeze}">${text(0, y, bit, BIT_FONT, colour, 'middle')}</g>`;
};

/** The eight bits of `byte` in a row from `x`, each in the colour `ink` gives it. */
const drawBits = (
  b: Bench, x: number, y: number, byte: number, ink: (bit: string, i: number) => string,
  motion: BitMotion = markup => markup,
): string =>
  [...bitsOf(byte)].map((bit, i) => motion(drawBit(b, bitCx(b, x, i), y, bit, ink(bit, i)), i)).join('');

function drawHex(b: Bench, x: number, y: number, byte: number, colour: string): string {
  const hex = hexByte(byte);
  return text(x + b.nibble / 2, y, hex[0], HEX_FONT, colour, 'middle') +
    text(x + b.nibble + b.nibbleGap + b.nibble / 2, y, hex[1], HEX_FONT, colour, 'middle');
}

const drawByte = (b: Bench, x: number, yBits: number, yHex: number, byte: number, ink: ByteInk): string =>
  byteGroup(byte,
    drawBits(b, x, yBits, byte, (_, i) => i === 0 && ink.msb ? ink.msb : ink.bits) +
    drawHex(b, x, yHex, byte, ink.hex));

/** How much larger a column of bits is drawn while it has its turn. */
const LENS = 1.5;

const BOX_TOP = BIT_FONT * 0.78 + 4;
const CARD_HEIGHT = Math.ceil(CARD_PAD_Y + BOX_TOP + 34 + CARD_PAD_Y + 2);
/** Two operands over their result, with room for the rule between them. */
const STACK_ROW = 31;
const STACK_RULE = 9;
const STACK_HEIGHT = Math.ceil(CARD_PAD_Y + BOX_TOP + 2 * STACK_ROW + STACK_RULE + CARD_PAD_Y);

/** Frame around the sign bit of the byte drawn at `x`. */
function signFrame(b: Bench, x: number, yBits: number, stroke: string, fill = 'none'): string {
  return rect(bitCx(b, x, 0) - b.step / 2 - 3, yBits - BOX_TOP, b.step + 6, BOX_TOP + 6, fill, stroke, 4, 1.8);
}

/** Triangle arrowhead whose tip sits at (tipX, tipY), rotated to match direction (dx, dy). */
function arrowheadAt(tipX: number, tipY: number, dx: number, dy: number, color: string): string {
  return arrowhead(tipX, tipY, (Math.atan2(dy, dx) * 180) / Math.PI, color);
}

function workbench(c: SceneContext): string {
  const inner = workbenchInner(c);
  return inner ? `<g class="cv-bits-workbench">${inner}</g>` : '';
}

function workbenchInner(c: SceneContext): string {
  const act = activeBitAction(c);
  if (!act) return '';
  const { g, P, animate, op } = c;
  // Center the workbench card inside the pane; space above it clears any sign-extension arcs.
  const cardTop = g.ty + workbenchExtent(c.m).cardOffset;
  const yBits = cardTop + CARD_PAD_Y + BOX_TOP;
  const yHex = yBits + 34;
  const cardBottom = cardTop + CARD_HEIGHT;
  const yRes = cardTop + CARD_HEIGHT / 2 + RESULT_FONT * 0.34;
  const paneInnerW = g.pane.w - 48;

  const byteCount = 'info' in act ? act.info.size : Math.max(act.fromInfo.size, act.toInfo.size);
  const label =
    act.kind === 'value' ? `= ${act.value}` : `→ ${act.afterVal}`;
  // The layout squeezed enough for the widest card; a narrower one squeezes only as it must.
  const stacked = act.kind === 'bitwise' && isCombining(act.operation);
  const beside = stacked ? stackLabelChars([...act.operation.operands, act.afterVal]) : label;
  const wb = fittedBench(byteCount, beside, paneInnerW, g.squeeze);
  const slotsW = slotsWidth(wb, byteCount);
  const contentW = slotsW + RESULT_GAP + labelWidth(beside);
  const cardW = Math.min(paneInnerW, contentW + 2 * CARD_PAD_X);
  const cardX = g.tx + (paneInnerW - cardW) / 2;
  const startX = cardX + (cardW - contentW) / 2;
  const rightAnchor = startX + slotsW;
  const slotX = (bytesFromLSB: number): number =>
    rightAnchor - (bytesFromLSB + 1) * wb.byte - bytesFromLSB * wb.byteGap;
  const card = (height = CARD_HEIGHT): string =>
    rect(cardX, cardTop, cardW, height, P.panel, P.gapStroke, 8, 1.5);

  const reveal = (at: number, markup: string): string =>
    animate && at > 0 ? `<g opacity="0">${fade(0, 1, 0.22, at)}${markup}</g>` : markup;
  const swap = (at: number, before: string, after: string): string => swapAt(at, before, after, animate);
  const result = (at: number, textLabel: string, color: string): string =>
    reveal(at, text(rightAnchor + RESULT_GAP, yRes, textLabel, RESULT_FONT, color));
  /** Bytes of `value` (MSB first) laid out right-aligned. */
  const plainValue = (value: bigint, info: Integer, hexInk: string): string => {
    const bytes = toBytesMSB(value, info.size);
    let out = '';
    bytes.forEach((b, idx) => {
      out += drawByte(wb, slotX(bytes.length - 1 - idx), yBits, yHex, b, { bits: P.fg, hex: hexInk });
    });
    return out;
  };

  if (act.kind === 'value') {
    const col = typeColour(c, act.type);
    // Do not show the value in the execution pane before it has traveled there.
    let appearAt = 0;
    if (animate && copies(c.m.steps, c.index)) {
      appearAt = copyBegin(c.m.steps, c.index) + T.copyTravel;
    } else if (animate && op?.kind === 'read') {
      appearAt = arrival(op);
    }
    return reveal(
      appearAt,
      card() +
        plainValue(act.value, act.info, col) +
        text(rightAnchor + RESULT_GAP, yRes, label, RESULT_FONT, col)
    );
  }

  if (act.kind === 'bitwise') {
    const { operation, info } = act;
    const { operator, operands } = operation;
    const work = animate ? workSpan(op) : null;
    const at = op ? arrival(op) : T.evaluate;
    /** Centre of the bit worth 2^k. */
    const cxOf = (k: number): number => bitCx(wb, slotX(Math.floor(k / 8)), 7 - (k % 8));
    /** `value` byte by byte on the line `y`, with what `under` adds to each byte. */
    const row = (
      value: bigint, y: number, ink: (bit: string) => string,
      motion: (markup: string, k: number, bit: string) => string = markup => markup,
      under: (byte: number, x: number) => string = () => '',
    ): string =>
      toBytesMSB(value, info.size).map((byte, idx, { length }) => {
        const fromLSB = length - 1 - idx;
        const x = slotX(fromLSB);
        const moved: BitMotion = (markup, i) => motion(markup, fromLSB * 8 + 7 - i, bitsOf(byte)[i]);
        return byteGroup(byte, drawBits(wb, x, y, byte, ink, moved) + under(byte, x));
      }).join('');
    const hexIn = (colour: string) => (byte: number, x: number): string => drawHex(wb, x, yHex, byte, colour);

    if (!isColumnwise(operation)) {
      const after = row(act.afterVal, yBits, () => P.write, undefined, hexIn(P.write));
      if (!work) return card() + after + result(0, label, P.write);
      // The bits with no place to go drop out, the rest slide over, and new ones fill the gap.
      const width = info.size * 8;
      const by = Number(operands[1]) * (operator === '<<' ? 1 : -1);
      const inside = (k: number): boolean => k >= 0 && k < width;
      const seconds = work.end - work.begin;
      const slide = { begin: work.begin + 0.3 * seconds, dur: 0.45 * seconds };
      const before = row(operands[0], yBits, () => P.fg, (markup, k, bit) => {
        if (inside(k + by)) return glide(markup, cxOf(k + by) - cxOf(k), slide.begin, slide.dur);
        const dropped = drawBit(wb, cxOf(k), yBits, bit, P.error);
        return `<g>${hide(work.begin)}${markup}</g>` +
          `<g opacity="0">${show(work.begin)}<g>${fade(1, 0, 0.2 * seconds, work.begin + 0.1 * seconds)}${dropped}</g></g>`;
      }, hexIn(P.fg));
      const filled = row(act.afterVal, yBits, () => P.write, (markup, k) =>
        inside(k - by) ? '' : reveal(slide.begin + slide.dur, markup));
      return card() + swap(at, before + filled, after) + result(at + 0.18, label, P.write);
    }

    // Column by column the operands' bits light up together and leave the result's bit.
    const { single, turn, land } = columnTurns(operation);
    const start = work?.begin ?? 0;
    const landOf = (k: number): number => start + land(k);
    const yRow = (index: number): number => yBits + index * STACK_ROW + (index === 2 ? STACK_RULE : 0);
    /** Shows `markup` only while column `k` has its turn, or only while it has not. */
    const during = (k: number, markup: string): string =>
      `<g opacity="0">${show(start + turn(k).begin)}${hide(start + turn(k).end)}${markup}</g>`;
    const outside = (k: number, markup: string): string =>
      `<g>${hide(start + turn(k).begin)}${show(start + turn(k).end)}${markup}</g>`;
    const landing = (y: number) => (markup: string, k: number): string =>
      work ? `<g opacity="0">${show(landOf(k))}${pulseAbout(cxOf(k), y - BIT_FONT / 3, markup, landOf(k))}</g>` : markup;
    const lastRow = stacked ? 2 : 0;
    const top = yBits - BOX_TOP + 1;
    const bottom = yRow(lastRow) + 7;
    const bitOf = (value: bigint, k: number): string => String((value >> BigInt(k)) & 1n);
    /** Behind the columns that are all alike, while they have the last turn together. */
    const left = cxOf(info.size * 8 - 1) - wb.step / 2 - 2;
    const alike = work
      ? during(single, rect(left, top, cxOf(single) + wb.step / 2 + 2 - left, bottom - top, P.readFill, P.read, 5, 1.8))
      : '';
    /** Over a column that has a turn of its own: its bits enlarged, and what they make of it. */
    const lens = (k: number): string => {
      const landed = land(k) + start;
      const middle = (top + bottom) / 2;
      const operandBits = operands.map((value, i) => text(0, yRow(i), bitOf(value, k), BIT_FONT, P.fg, 'middle'));
      const resultBit = text(0, yRow(lastRow), bitOf(act.afterVal, k), BIT_FONT, P.write, 'middle');
      const content = stacked
        ? `${operandBits.join('')}<g opacity="0">${show(landed)}${pulseAbout(0, yRow(lastRow) - BIT_FONT / 3, resultBit, landed)}</g>`
        : swapAt(landed, operandBits[0], pulseAbout(0, yBits - BIT_FONT / 3, resultBit, landed));
      const width = BIT_FONT * CHAR + 6;
      return during(k,
        `<g transform="translate(${round(cxOf(k))} ${round(middle)}) scale(${LENS}) translate(0 ${round(-middle)})">` +
        `${rect(-width / 2, top, width, bottom - top, P.panel, 'none', 4, 0)}` +
        `${rect(-width / 2, top, width, bottom - top, P.readFill, P.read, 4, 1.6)}${content}</g>`);
    };
    const lenses = work ? Array.from({ length: single }, (_, k) => lens(k)).join('') : '';

    if (!stacked) {
      const after = row(act.afterVal, yBits, () => P.write, landing(yBits), (byte, x) =>
        reveal(at, drawHex(wb, x, yHex, byte, P.write)));
      const before = !work ? '' : row(operands[0], yBits, () => P.fg,
        (markup, k) => `<g>${hide(landOf(k))}${markup}</g>`,
        (byte, x) => `<g>${hide(at)}${drawHex(wb, x, yHex, byte, P.fg)}</g>`);
      return card() + alike + before + after + lenses + result(at + 0.18, label, P.write);
    }

    // The ones carry the lesson, so the zeros around them stand back until their turn.
    const ink = (lit: string) => (bit: string): string => (bit === '1' ? lit : P.muted);
    const operandRow = (value: bigint, y: number): string => row(value, y, ink(P.fg), (markup, k, bit) =>
      work && k >= single
        ? outside(k, markup) + during(k, drawBit(wb, cxOf(k), y, bit, P.read))
        : markup);
    const labelX = rightAnchor + RESULT_GAP;
    const ruleY = yRow(1) + STACK_RULE + 2;
    return (
      card(STACK_HEIGHT) +
      alike +
      operands.map((value, i) =>
        operandRow(value, yRow(i)) + text(labelX + labelWidth('= '), yRow(i), value, RESULT_FONT, P.muted)).join('') +
      text(labelX, yRow(1), operator, RESULT_FONT, P.read) +
      `<line x1="${round(slotX(byteCount - 1))}" y1="${ruleY}" x2="${round(rightAnchor)}" y2="${ruleY}" stroke="${P.gapStroke}" stroke-width="2"/>` +
      row(act.afterVal, yRow(2), ink(P.write), landing(yRow(2))) +
      reveal(at, text(labelX, yRow(2), `= ${act.afterVal}`, RESULT_FONT, P.write)) +
      lenses
    );
  }

  const fromBytes = toBytesMSB(act.beforeVal, act.fromInfo.size);
  const toBytes = toBytesMSB(act.afterVal, act.toInfo.size);
  const fromCol = typeColour(c, act.fromType);
  const toCol = typeColour(c, act.toType);
  const at = op ? arrival(op) : T.evaluate;
  let out = card();

  if (act.kind === 'narrow') {
    // The high bytes are struck out and dropped; what stays is reread as the new type.
    const keep = toBytes.length;
    fromBytes.forEach((b, idx) => {
      const lsbPos = fromBytes.length - 1 - idx;
      const bx = slotX(lsbPos);
      if (lsbPos < keep) {
        out += drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
        return;
      }
      const dropped =
        `<g opacity="0.48">` +
        drawByte(wb, bx, yBits, yHex, b, { bits: P.error, hex: P.error }) +
        `<line x1="${round(bx + 4)}" y1="${round(yBits - BIT_FONT * 0.85)}" x2="${round(bx + wb.byte - 4)}" y2="${round(yHex + 4)}" stroke="${P.error}" stroke-width="2"/>` +
        '</g>';
      out += animate
        ? `<g>${hide(at)}${drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: fromCol })}</g>` +
          `<g opacity="0">${show(at)}${animateTransform({ type: 'translate', from: '0 -6', to: '0 0', begin: at, dur: 0.32, ease: null })}${dropped}</g>`
        : dropped;
    });
    const cutX = slotX(keep - 1) - wb.byteGap / 2;
    out += reveal(
      at - 0.15,
      `<line x1="${round(cutX)}" y1="${cardTop + 6}" x2="${round(cutX)}" y2="${cardBottom - 6}" stroke="${P.error}" stroke-width="2.2" stroke-dasharray="5 4"/>`
    );
    return out + result(at + 0.34, label, toCol);
  }

  if (act.kind === 'zero-extend') {
    // Unsigned source: no sign bit to copy, so the new bytes are quiet zeros.
    toBytes.forEach((b, idx) => {
      const lsbPos = toBytes.length - 1 - idx;
      const isExt = lsbPos >= fromBytes.length;
      const block = drawByte(wb, slotX(lsbPos), yBits, yHex, b, {
        bits: isExt ? P.muted : P.fg,
        hex: isExt ? P.muted : toCol,
      });
      if (!isExt) out += block;
      else if (animate) out += `<g opacity="0">${fade(0, 1, 0.35, at)}${block}</g>`;
      else out += block;
    });
    return out + result(at + 0.35, label, toCol);
  }

  if (act.kind === 'sign-extend') {
    // Signed source: the sign bit lights up and rides nested arcs into every new byte.
    // The arcs fade once the copies land; the colour stays.
    const ext = act.signBit === 1 ? { stroke: P.write, fill: P.writeFill } : { stroke: P.read, fill: P.readFill };
    const srcX = slotX(fromBytes.length - 1);
    const msbX = bitCx(wb, srcX, 0);
    const litAt = Math.max(0.2, at - 0.25);

    fromBytes.forEach((b, idx) => {
      const lsbPos = fromBytes.length - 1 - idx;
      const bx = slotX(lsbPos);
      if (lsbPos !== fromBytes.length - 1) {
        out += drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
        return;
      }
      const lit =
        signFrame(wb, bx, yBits, ext.stroke, ext.fill) + drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol, msb: ext.stroke });
      const plain = drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
      out += animate ? swap(litAt, plain, pulseAbout(msbX, yBits - 8, lit, litAt)) : lit;
    });

    const extCount = toBytes.length - fromBytes.length;
    const doneAt = at + (extCount - 1) * STAGGER + TRAVEL;
    const startY = yBits - BOX_TOP - 2;
    let arcs = '';
    for (let k = 0; k < extCount; k++) {
      const lsbPos = fromBytes.length + k;
      const bx = slotX(lsbPos);
      const copy = drawByte(wb, bx, yBits, yHex, toBytes[toBytes.length - 1 - lsbPos], { bits: ext.stroke, hex: ext.stroke });
      if (!animate) {
        out += copy;
        continue;
      }
      const begin = at + k * STAGGER;
      const land = begin + TRAVEL;
      const tipX = bx + wb.byte / 2;
      const tipY = yBits - BIT_FONT - 2;
      // Flat nested parabolas: the farther the byte, the higher the arc, so they never cross.
      const peakY = startY - 16 - k * ARC_RISE;
      const ctrlX = (msbX + tipX) / 2;
      const ctrlY = 2 * peakY - (startY + tipY) / 2;
      const dx = tipX - ctrlX;
      const dy = tipY - ctrlY;
      const len = Math.hypot(dx, dy) || 1;
      const ex = tipX - (7 * dx) / len;
      const ey = tipY - (7 * dy) / len;
      const path = (x: number, y: number): string =>
        `M ${round(msbX)} ${round(startY)} Q ${round(ctrlX)} ${round(ctrlY)}, ${round(x)} ${round(y)}`;
      arcs += `<path d="${path(ex, ey)}" fill="none" stroke="${ext.stroke}" stroke-width="2.2" stroke-linecap="round" data-grow="${round(begin)}"/>`;
      arcs += `<g opacity="0">${show(land - 0.06)}${arrowheadAt(tipX, tipY, dx, dy, ext.stroke)}</g>`;
      arcs += flight({
        path: path(tipX, tipY),
        begin,
        dur: TRAVEL,
        hideAt: land + 0.04,
        token:
          `<circle r="10" fill="${ext.fill}" stroke="${ext.stroke}" stroke-width="1.6"/>` +
          text(0, 5, String(act.signBit), 15, ext.stroke, 'middle'),
      });
      out += `<g opacity="0">${show(land)}${pulseAbout(tipX, yBits, copy, land)}</g>`;
    }
    if (arcs) out += `<g>${fade(1, 0, 0.32, doneAt + 0.35)}${arcs}</g>`;
    return out + result(doneAt, label, toCol);
  }

  // Reinterpret (same width): the bits stay, only the type reading them changes.
  out += swap(at, plainValue(act.beforeVal, act.fromInfo, fromCol), plainValue(act.afterVal, act.toInfo, toCol));
  return out + result(at + 0.12, label, toCol);
}

function bitsScene(c: SceneContext): string {
  const { animate, P } = c;
  const { defs, padId } = hatchDefs(P);
  const oldLine = previousLine(c);
  return (
    defs +
    code(c, oldLine) +
    tether(c, oldLine) +
    arrows(c) +
    memory(c, padId) +
    pane(c, animate && copies(c.m.steps, c.index)) +
    workbench(c) +
    output(c) +
    transfers(c)
  );
}

export const BITS_VIEW: TraceView = {
  geometry(m, squeeze) {
    // The memory column also holds the centered workbench card and result.
    const { bytes, labelChars, cardOffset, cardHeight } = workbenchExtent(m);
    const cardW = cardWidth(bench(squeeze), bytes, labelChars);
    return {
      minByteWidth: Math.round(66 * squeeze),
      minColumnWidth: Math.max(480, Math.ceil(48 + cardW)),
      cellHeight: BYTE_CELL_HEIGHT,
      maxCellHeight: BYTE_CELL_MAX_HEIGHT,
      extraPaneHeight: cardOffset + cardHeight + 16 - 33,
      flush: true,
    };
  },
  sizing: {
    minSqueeze: 0.5,
    stackBelow: 600,
    maxScale: 0.78,
    stackedMaxScale: 0.62,
    minBytePx: 30,
  },
  byteOrder: true,
  scene: bitsScene,
  stepSeconds: bitStepSeconds,
};
