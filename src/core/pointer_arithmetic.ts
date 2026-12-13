// Pointer arithmetic counts in elements of the pointee. Memory only moves the pointer; the pane
// scales the count to bytes, a step at a time:
//   72 + 1 → 72 + (1 × sizeof(int)) → 72 + (1 × 4) → 72 + 4 → 76
//   100 - 96 → (100 - 96) / sizeof(int) → (100 - 96) / 4 → 4 / 4 → 1
import { elementLabel } from './arrays.ts';
import { Unsupported } from './errors.ts';
import type { Span, TypedPart } from './trace_format.ts';

/** The type of a pointer difference, whatever the platform's integer behind it. */
export const DIFFERENCE_TYPE = 'ptrdiff_t';

/**
 * Where a pointer stands among the elements of `owner`: an array of `count` elements, or a
 * single object, which counts as an array of one. `index` may be `count`, one past the end.
 */
export interface Position {
  owner: string;
  index: number;
  count: number;
  element: boolean;
}

const ELEMENT = /^(.*)\.\[(\d+)\]$/;

/** The position of a pointer to `target`, `ahead` elements past it; `count` counts `owner`'s. */
export function positionOf(target: string, ahead: number, count: (owner: string) => number): Position {
  const match = ELEMENT.exec(target);
  if (!match) return { owner: target, index: ahead, count: 1, element: false };
  const owner = match[1];
  return { owner, index: Number(match[2]) + ahead, count: count(owner), element: true };
}

/**
 * The pointer `n` elements from `at`, as a target and how far past it: one past the end is the
 * last element, one ahead. Anywhere further is undefined.
 */
export function moved(at: Position, n: number, spelled: string): { target: string; ahead: number } {
  const index = at.index + n;
  if (index < 0 || index > at.count) {
    throw new Unsupported(`pointer arithmetic that leaves ${spelled} is undefined`);
  }
  const last = Math.min(index, at.count - 1);
  return {
    target: at.element ? `${at.owner}.${elementLabel(last)}` : at.owner,
    ahead: index - last,
  };
}

/** The elements from `b` to `a`, both in the same array. */
export function distance(a: Position, b: Position): number {
  if (a.owner !== b.owner) {
    throw new Unsupported('subtracting pointers into different objects is undefined');
  }
  return a.index - b.index;
}

/** The address of a pointer to `target`, `ahead` elements past it. */
export function addressOf(
  target: string,
  ahead: number,
  addresses: Record<string, number>,
  sizes: Record<string, number>
): number {
  if (!ahead) return addresses[target];
  const size = sizes[target];
  if (size === undefined) {
    throw new Error(`missing storage size for ${target}`);
  }
  return addresses[target] + ahead * size;
}

/** The object or cell a pointer to `target`, `ahead` elements past it, points at: none past the end. */
export function pointedCell(
  target: string,
  ahead: number,
  addresses: Record<string, number>,
  sizes: Record<string, number>,
  cells: Record<string, unknown>
): string | null {
  if (!ahead) return target;
  const address = addressOf(target, ahead, addresses, sizes);
  const stride = sizes[target];
  const live = (name: string): boolean =>
    Object.hasOwn(cells, name) || Object.keys(cells).some(k => k.startsWith(name + '.'));
  // Prefer an object of the pointee's size (so an adjacent struct resolves to itself, not its first field).
  const sized = Object.keys(sizes).find(name => addresses[name] === address && sizes[name] === stride && live(name));
  return sized ?? Object.keys(cells).find(name => addresses[name] === address) ?? null;
}

/**
 * One step of a scaling: the pane's text `text` once `span` of the text before has become
 * `value`. `pointers` are where the pointer operands stand before the step, and `typed` what is
 * typed after it, all relative to the arithmetic.
 */
export interface ScaleStep {
  text: string;
  span: Span;
  value: string;
  pointers: Span[];
  typed: TypedPart[];
}

const shifted = ([s, e]: Span, at: number, by: number): Span => (s >= at ? [s + by, e + by] : [s, e]);

/**
 * `base + n`, written `text`, with `n` at `offset` and the pointer at `pointer`: the offset
 * opens into `(n × sizeof(T))`, the size and the product follow, and the sum gives `result`.
 */
export function sumSteps(
  text: string,
  offset: Span,
  pointer: Span,
  o: { type: string; pointee: string; size: number; bytes: number; result: string }
): ScaleStep[] {
  const n = text.slice(...offset);
  const before = text.slice(0, offset[0]);
  const after = text.slice(offset[1]);
  const opened = `(${n} × sizeof(${o.pointee}))`;
  const scaled = `(${n} × ${o.size})`;
  const bytes = o.bytes < 0 && /[+-]$/.test(before.trimEnd()) ? `(${o.bytes})` : String(o.bytes);
  const at = (written: string): Span => shifted(pointer, offset[1], written.length - n.length);
  const typed = (span: Span): TypedPart[] => [{ span, type: o.type }];
  const sizeAt = offset[0] + `(${n} × `.length;
  return [
    { text: before + opened + after, span: offset, value: opened, pointers: [pointer], typed: typed(at(opened)) },
    {
      text: before + scaled + after,
      span: [sizeAt, sizeAt + `sizeof(${o.pointee})`.length],
      value: String(o.size),
      pointers: [at(opened)],
      typed: typed(at(scaled)),
    },
    {
      text: before + bytes + after,
      span: [offset[0], offset[0] + scaled.length],
      value: bytes,
      pointers: [at(scaled)],
      typed: typed(at(bytes)),
    },
    {
      text: o.result,
      span: [0, (before + bytes + after).length],
      value: o.result,
      pointers: [at(bytes)],
      typed: [],
    },
  ];
}

/**
 * `a - b`, written `text`, with the pointers at `left` and `right`: the difference opens into
 * `(a - b) / sizeof(T)`, the size follows, the bytes, and the count `result`.
 */
export function differenceSteps(
  text: string,
  left: Span,
  right: Span,
  o: { type: string; pointee: string; size: number; bytes: number; result: string }
): ScaleStep[] {
  const opened = `(${text}) / sizeof(${o.pointee})`;
  const sized = `(${text}) / ${o.size}`;
  const bytes = String(o.bytes);
  const divided = `${bytes} / ${o.size}`;
  const inside = [shifted(left, 0, 1), shifted(right, 0, 1)];
  const typed = inside.map(span => ({ span, type: o.type }));
  const sizeAt = `(${text}) / `.length;
  return [
    { text: opened, span: [0, text.length], value: opened, pointers: [left, right], typed },
    {
      text: sized,
      span: [sizeAt, sizeAt + `sizeof(${o.pointee})`.length],
      value: String(o.size),
      pointers: inside,
      typed,
    },
    {
      text: divided,
      span: [0, text.length + 2],
      value: bytes,
      pointers: inside,
      typed: [{ span: [0, bytes.length], type: DIFFERENCE_TYPE }],
    },
    { text: o.result, span: [0, divided.length], value: o.result, pointers: [], typed: [] },
  ];
}
