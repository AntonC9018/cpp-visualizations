// The unified trace format (version 1) shared by the tracer and the site player.
//
// A trace lists the source lines, the objects in memory and the visible evaluation states.
// `validate` checks a trace; `Builder` writes traces by hand, the way the lessons explain an
// evaluation. The compiler-backed tracer (`tracing.ts`) emits the format directly.
// `player/README.md` documents every field.

import { arrayType, codeName, elementLabel } from './arrays.ts';
import { type ByteValue, encodeBytes, formatByteSlice } from './bytes.ts';
import { isTracedOperator, openCompound } from './compound.ts';
import { displayFloat } from './floats.ts';
import { INTEGERS, integerLiteral, integerSpelled } from './integers.ts';

export const FORMAT = 1;
export type ScalarKind = 'int' | 'ptr';
export const SCALAR_KINDS: readonly ScalarKind[] = ['int', 'ptr'];
export const STRUCT = 'struct' as const;
export type OperationKind =
  | 'read'
  | 'addr'
  | 'deref'
  | 'eval'
  | 'write'
  | 'print'
  | 'bind'
  | 'alias'
  | 'convert'
  | 'clash'
  | 'alloc'
  | 'pass'
  | 'call'
  | 'enter'
  | 'return';
export const OPERATIONS: readonly OperationKind[] = [
  'read',
  'addr',
  'deref',
  'eval',
  'write',
  'print',
  'bind',
  'alias',
  'convert',
  'clash',
  'alloc',
  'pass',
  'call',
  'enter',
  'return',
];
export const UNKNOWN = '?' as const;
/** Poisoned hexadecimal integer value produced by reading indeterminate padding bytes (`0x??????2A`). */
export const POISONED_HEX = /^0x(?=(?:[0-9A-F]{2}|\?\?)*\?\?)(?:[0-9A-F]{2}|\?\?)+$/;
export type StoredCellValue = number | typeof UNKNOWN | string | null;
export type Span = [number, number];

/** One activation of a function in a frames trace, in allocation order. */
export interface TraceFrame {
  /** `main`, or `fn#n` for the n-th activation of `fn`. */
  id: string;
  fn: string;
  /** The function's header line. */
  line: number;
  /** The function's closing brace line. */
  end: number;
  /** The address of the frame's 16 bookkeeping bytes; absent on `main`. */
  base?: number;
}

/** A caller waiting for a call to return. */
export interface Suspended {
  frame: string;
  line: number;
  pane: string;
  /** The call expression in `pane`. */
  call: Span;
}

/** Metadata for a dereference, read, or write through a pointer whose pointee type differs from storage. */
export interface PunningAccess {
  /** Pointee integer type spelling (`int`, `uint8_t`). */
  type: string;
  /** Pointee byte width (1, 2, 4, or 8). */
  size: number;
  /** Pointer variable name dereferenced (`b`). */
  via: string;
}

export interface ScalarField {
  name: string;
  offset: number;
  size: number;
  kind: ScalarKind;
  color: number;
  type?: string;
  /** A float (size 4) or double (size 8) cell: its value shows as `displayFloat` reads it. */
  floating?: true;
}

export interface StructField {
  name: string;
  type: string;
  offset: number;
  size: number;
  kind: typeof STRUCT;
  color: number;
  fields: TraceField[];
}

export type TraceField = ScalarField | StructField;

export interface ScalarVariable {
  name: string;
  address: number;
  size: number;
  kind: ScalarKind;
  color: number;
  /** The declared type as the lessons write it (`int*`); the player labels with it. */
  type?: string;
  /** A float (size 4) or double (size 8) cell: its value shows as `displayFloat` reads it. */
  floating?: true;
  /** The activation this variable belongs to; absent in `main`. */
  frame?: string;
  /** A parameter of the frame, declared when it is allocated. */
  param?: true;
  /** A reference parameter: a pointer cell holding its target's address. */
  ref?: true;
}

export interface StructVariable {
  name: string;
  type: string;
  address: number;
  size: number;
  kind: typeof STRUCT;
  color: number;
  fields: TraceField[];
  /** The activation this variable belongs to; absent in `main`. */
  frame?: string;
  /** A parameter of the frame, declared when it is allocated. */
  param?: true;
}

export type TraceVariable = ScalarVariable | StructVariable;

export interface TraceReference {
  name: string;
  color: number;
}

export type ReadOperation = {
  kind: 'read';
  name: string;
  value: string;
  span: Span;
  /** The read opens `a += b` into `a = 5 + b`: `span` covers `+=`, here `+`. */
  compound?: string;
  /** Parentheses required by the compound assignment’s right operand. */
  grouped?: boolean;
  /**
   * A local read before anything wrote it, which is undefined behaviour: `value` is what its
   * memory still holds from an earlier frame, or `?`.
   */
  indeterminate?: true;
  /** Present on a punning trace when reading through a mismatched integer pointer. */
  pun?: PunningAccess;
};

export type AddrOperation = {
  kind: 'addr';
  name: string;
  value: string;
  span: Span;
};

export type DerefOperation = {
  kind: 'deref';
  target: string;
  /** The pointer variable dereferenced; absent for a computed address, as `*76` of `*(p + 1)`. */
  via?: string;
  span: Span;
  /** Present on a punning trace when dereferencing a pointer to another integer type. */
  pun?: PunningAccess;
  /** The address lies outside the array it was computed from: the access is undefined. */
  outside?: true;
};

/**
 * A step of pointer arithmetic, which counts in elements of the pointee: `72 + 1` scales the
 * offset, `72 + (1 × sizeof(int))`; `100 - 96` scales the difference, `(100 - 96) / sizeof(int)`.
 */
export interface Scaling {
  /** The pointer operands' type, `int*`; `sizeof` measures its pointee. */
  type: string;
  /** Where the pointer operands stand in the pane before the step. */
  pointers: Span[];
}

export type EvalOperation = {
  kind: 'eval';
  value: string;
  span: Span;
  /** A step of pointer arithmetic's scaling. */
  scaling?: Scaling;
};

export type WriteOperation = {
  kind: 'write';
  name: string;
  value: string;
  span: Span;
  destination: Span;
  /** Present on a punning trace when writing through a mismatched integer pointer. */
  pun?: PunningAccess;
};

export type PrintOperation = {
  kind: 'print';
  value: string;
  span: Span;
};

export type BindOperation = {
  kind: 'bind';
  name: string;
  target: string;
  span: Span;
  destination: Span;
};

export type AliasOperation = {
  kind: 'alias';
  name: string;
  target: string;
  span: Span;
};

export type ConvertOperation = {
  kind: 'convert';
  value: string;
  span: Span;
  from: string;
  to: string;
  /** The operator whose operands this converts, as `+` promotes both `a`s of `a + a`. */
  operator?: Span;
};

export type ClashOperation = {
  kind: 'clash';
  span: Span;
  destination: Span;
  from: string;
  to: string;
};

export type AllocOperation = {
  kind: 'alloc';
  frame: string;
};

export type PassOperation = {
  kind: 'pass';
  name: string;
  value: string;
  span: Span;
  /** The variable a pointer or reference parameter points to. */
  target?: string;
};

export type CallOperation = {
  kind: 'call';
  frame: string;
  span: Span;
};

export type EnterOperation = {
  kind: 'enter';
  frame: string;
};

export type ReturnOperation =
  | {
      kind: 'return';
      frame: string;
      value: string;
    }
  | {
      kind: 'return';
      frame: string;
    };

export type TraceOperation =
  | ReadOperation
  | AddrOperation
  | DerefOperation
  | EvalOperation
  | WriteOperation
  | PrintOperation
  | BindOperation
  | AliasOperation
  | ConvertOperation
  | ClashOperation
  | AllocOperation
  | PassOperation
  | CallOperation
  | EnterOperation
  | ReturnOperation;

/** A typed part of a pane; at most one per step is the statement's `slot`. */
export interface TypedPart {
  span: Span;
  type: string;
  slot?: true;
}

export interface TraceStep {
  line: number;
  pane: string;
  expr?: Span | null;
  values: Record<string, StoredCellValue>;
  targets: Record<string, string>;
  refs?: Record<string, string>;
  stdout: string;
  hold: number;
  op: TraceOperation | null;
  types?: TypedPart[];
  /** The active frame; absent in `main`. */
  frame?: string;
  /** The suspended callers, outermost first; absent when empty. */
  stack?: Suspended[];
}

export interface ExecutionTrace {
  format: number;
  kind?: undefined;
  title?: string;
  source: string[];
  spans?: (Span | null)[];
  types?: Record<string, string>;
  /** Draw integers as bytes and bits; every variable is then a typed integer. */
  bits?: true;
  /** Draw pointer type punning on a byte-accurate memory strip. */
  punning?: true;
  /** In a bits or punning trace, integer aliases the builtin table lacks: `{streamsize: "long"}`. */
  integers?: Record<string, string>;
  /** A trace of a program with functions: one entry per activation, in allocation order. */
  frames?: TraceFrame[];
  variables: TraceVariable[];
  references?: TraceReference[];
  steps: TraceStep[];
}

export interface LayoutField {
  name: string;
  offset: number;
  size: number;
  kind: ScalarKind;
  type: string;
  /** Element alignment when the field is an array (`int a[4]` or `std::array<int, 4>`). */
  alignment?: number;
  /** Element count when the field is an array. */
  count?: number;
}

export interface LayoutRecord {
  name: string;
  size: number;
  alignment: number;
  fields: LayoutField[];
}

export interface LayoutTrace {
  format: number;
  kind: 'layout';
  records: LayoutRecord[];
}

export type DecoyReason = 'ill-formed' | 'unsupported';

export interface DecoyTrace {
  format: number;
  kind: 'decoy';
  reason?: DecoyReason;
  diagnostic: string;
}

export type AnyTrace = ExecutionTrace | LayoutTrace | DecoyTrace;

const IDENTIFIER = /^[A-Za-z_]\w*$/;

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatError';
  }
}

const WHITESPACE_SPELLINGS: Record<string, string> = {
  'std::endl': '\n',
  endl: '\n',
  "'\\n'": '\n',
  "'\\t'": '\t',
  "' '": ' ',
};

export function whitespaceOutput(spelling: string): string | null {
  return Object.hasOwn(WHITESPACE_SPELLINGS, spelling) ? WHITESPACE_SPELLINGS[spelling] : null;
}

// Building blocks ------------------------------------------------------------------------------

export function scalar(
  name: string,
  address: number,
  size = 4,
  kind: ScalarKind = 'int',
  color = 0,
  type: string | null = null,
  floating = false
): ScalarVariable {
  const variable: ScalarVariable = { name, address, size, kind, color };
  if (type) variable.type = type;
  if (floating) variable.floating = true;
  return variable;
}

export function struct(
  name: string,
  type_: string,
  address: number,
  size: number,
  fields: TraceField[],
  color = 0
): StructVariable {
  return { name, type: type_, address, size, kind: 'struct', color, fields };
}

export function reference(name: string, color = 0): TraceReference {
  return { name, color };
}

export function field(
  name: string,
  offset: number,
  size = 4,
  kind: ScalarKind = 'int',
  color = 0,
  floating = false
): ScalarField {
  return { name, offset, size, kind, color, ...(floating ? { floating: true as const } : {}) };
}

export function structField(
  name: string,
  type_: string,
  offset: number,
  size: number,
  fields: TraceField[],
  color = 0
): StructField {
  return { name, type: type_, offset, size, kind: STRUCT, color, fields };
}

type WalkItem = TraceVariable | TraceField;

/** A variable's key: `name` in `main`, `name@frame` in a call frame. */
export function variableKey(variable: TraceVariable): string {
  return variable.frame ? `${variable.name}@${variable.frame}` : variable.name;
}

function* walk(variables: TraceVariable[]): Generator<[string, number, WalkItem]> {
  function* visit(
    prefix: string,
    base: number,
    item: WalkItem,
    key: string | null = null
  ): Generator<[string, number, WalkItem]> {
    const name = key ?? prefix + item.name;
    const itemOffset = 'offset' in item ? item.offset : item.address;
    const address = base + (itemOffset ?? 0);
    yield [name, address, item];
    if (item.kind === STRUCT) {
      for (const inner of item.fields) {
        yield* visit(name + '.', address, inner);
      }
    }
  }
  for (const variable of variables) {
    yield* visit('', 0, variable, variableKey(variable));
  }
}

export function leaves(variables: TraceVariable[]): Record<string, ScalarVariable | ScalarField> {
  const result: Record<string, ScalarVariable | ScalarField> = {};
  for (const [name, , item] of walk(variables)) {
    if (item.kind !== STRUCT) {
      result[name] = item;
    }
  }
  return result;
}

/** The widest alignment of a type the lessons use: a pointer's, a `double`'s or a `long`'s. */
const MAX_ALIGNMENT = 8;

/**
 * Whether storage sits side by side, gaps no wider than alignment padding. A wider gap is
 * storage the drawing does not show.
 */
export function contiguous(cells: Array<{ address: number; size: number }>): boolean {
  const sorted = [...cells].sort((a, b) => a.address - b.address);
  return sorted.every((lower, i) => {
    const higher = sorted[i + 1];
    if (!higher) return true;
    const gap = higher.address - lower.address - lower.size;
    return 0 <= gap && gap < Math.min(Math.max(lower.size, higher.size), MAX_ALIGNMENT);
  });
}

export function addresses(variables: TraceVariable[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [name, address] of walk(variables)) {
    result[name] = address;
  }
  return result;
}

export function sizes(variables: TraceVariable[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [name, , item] of walk(variables)) {
    result[name] = item.size;
  }
  return result;
}

export function cellsOf(variables: TraceVariable[], name: string): string[] {
  return Object.keys(leaves(variables)).filter(leaf => leaf === name || leaf.startsWith(name + '.'));
}

function variablesOfFrame(variables: TraceVariable[], frame: string): TraceVariable[] {
  return variables.filter(variable => (variable.frame ?? 'main') === frame);
}

/** Every cell of a frame, parameters and locals. */
export function frameCells(variables: TraceVariable[], frame: string): string[] {
  return variablesOfFrame(variables, frame).flatMap(variable => Object.keys(leaves([variable])));
}

/** The cells of a frame's parameters. */
export function paramCells(variables: TraceVariable[], frame: string): string[] {
  return variablesOfFrame(variables, frame)
    .filter(variable => variable.param === true)
    .flatMap(variable => Object.keys(leaves([variable])));
}

/** The cells of a frame's locals, which are not parameters. */
export function localCells(variables: TraceVariable[], frame: string): string[] {
  return variablesOfFrame(variables, frame)
    .filter(variable => variable.param !== true)
    .flatMap(variable => Object.keys(leaves([variable])));
}

// Validation -----------------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pyRepr(value: unknown): string {
  if (typeof value === 'string') {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  }
  return JSON.stringify(value);
}

function pyListRepr(items: unknown[]): string {
  return `[${items.map(pyRepr).join(', ')}]`;
}

function check(condition: unknown, where: string, message: string): asserts condition {
  if (!condition) {
    throw new FormatError(`${where}: ${message}`);
  }
}

function checkKeys(
  value: unknown,
  where: string,
  required: string[],
  optional: string[] = []
): asserts value is Record<string, any> {
  check(isPlainObject(value), where, 'expected an object');
  const keys = Object.keys(value);
  const reqSet = new Set(required);
  const optSet = new Set(optional);
  const missing = [...reqSet].filter(k => !Object.hasOwn(value, k)).sort();
  const unknown = keys.filter(k => !reqSet.has(k) && !optSet.has(k)).sort();
  check(missing.length === 0, where, `missing ${pyListRepr(missing)}`);
  check(unknown.length === 0, where, `unknown ${pyListRepr(unknown)}`);
}

function natural(value: unknown, where: string, positive = false): asserts value is number {
  check(
    Number.isInteger(value) && typeof value === 'number' && value >= (positive ? 1 : 0),
    where,
    positive ? 'expected a positive integer' : 'expected a non-negative integer'
  );
}

function checkSpan(value: unknown, text: string, where: string, empty = false): Span {
  check(
    Array.isArray(value) && value.length === 2 && value.every(v => Number.isInteger(v) && typeof v === 'number'),
    where,
    'expected [start, end]'
  );
  const [start, end] = value as [number, number];
  check(
    0 <= start && start <= end && end <= text.length && (empty || start < end),
    where,
    `[${start}, ${end}] is outside ${pyRepr(text)}`
  );
  return [start, end];
}

function checkFields(owner: Record<string, any>, here: string): void {
  check(typeof owner.type === 'string' && owner.type.length > 0, here, 'type must be a name');
  const fields = owner.fields;
  const array = arrayType(owner.type);
  check(Array.isArray(fields) && fields.length > 0, `${here}.fields`, 'expected a nonempty list');
  if (array) check(fields.length === array.count, here, 'array extent must match its fields');
  const seen = new Set<string>();
  let end = 0;
  for (let position = 0; position < fields.length; position++) {
    const item = fields[position];
    const spot = `${here}.fields[${position}]`;
    const nested = isPlainObject(item) && item.kind === STRUCT;
    const req = ['name', 'offset', 'size', 'kind', 'color', ...(nested ? ['type', 'fields'] : [])];
    checkKeys(item, spot, req, nested ? [] : ['floating']);
    checkFloating(item, spot);
    if (array) {
      check(item.name === elementLabel(position), spot, 'invalid array element name');
      check(
        item.size * array.count === owner.size && item.offset === position * item.size,
        spot,
        'array elements must be contiguous and equally sized'
      );
    } else {
      check(IDENTIFIER.test(String(item.name)), spot, 'name is not an identifier');
    }
    check(!seen.has(item.name), spot, `duplicate field ${pyRepr(item.name)}`);
    seen.add(item.name);
    check(
      nested || (SCALAR_KINDS as readonly string[]).includes(item.kind),
      spot,
      "kind must be one of ('int', 'ptr') or struct"
    );
    natural(item.offset, `${spot}.offset`);
    natural(item.size, `${spot}.size`, true);
    natural(item.color, `${spot}.color`);
    check(item.offset >= end, spot, 'fields must be ordered and must not overlap');
    end = item.offset + item.size;
    if (nested) {
      checkFields(item, spot);
    }
  }
  check(end <= owner.size, here, 'fields exceed the struct size');
}

/** A floating cell is a 4-byte float or an 8-byte double, never a pointer. */
function checkFloating(cell: Record<string, any>, where: string): void {
  if (!Object.hasOwn(cell, 'floating')) return;
  check(
    cell.floating === true && cell.kind === 'int' && (cell.size === 4 || cell.size === 8),
    `${where}.floating`,
    'only a 4- or 8-byte value cell is floating, and it says true'
  );
}

function checkVariables(
  variables: unknown,
  where: string,
  frames: Map<string, TraceFrame> | null = null
): Record<string, ScalarVariable | ScalarField> {
  check(Array.isArray(variables) && variables.length > 0, where, 'expected a nonempty list');
  const names = new Set<string>();
  const rangesByFrame = new Map<string, [number, number, string][]>();
  for (let index = 0; index < variables.length; index++) {
    const variable = variables[index];
    const here = `${where}[${index}]`;
    const struct_ = isPlainObject(variable) && variable.kind === 'struct';
    const req = ['name', 'address', 'size', 'kind', 'color', ...(struct_ ? ['type', 'fields'] : [])];
    const optional = frames
      ? struct_
        ? ['type', 'frame', 'param']
        : ['type', 'floating', 'frame', 'param', 'ref']
      : struct_
        ? ['type']
        : ['type', 'floating'];
    checkKeys(variable, here, req, optional);
    checkFloating(variable, here);
    check(typeof (variable.type ?? '') === 'string', `${here}.type`, 'expected text');
    check(IDENTIFIER.test(String(variable.name)), here, 'name is not an identifier');
    const key = frames
      ? variableKey(variable as TraceVariable)
      : String(variable.name);
    check(!names.has(key), here, `duplicate variable ${pyRepr(key)}`);
    names.add(key);
    if (frames) {
      if (Object.hasOwn(variable, 'frame')) {
        check(
          typeof variable.frame === 'string' &&
            variable.frame !== 'main' &&
            frames.has(variable.frame),
          `${here}.frame`,
          'must name a call frame'
        );
      }
      if (Object.hasOwn(variable, 'param')) {
        check(variable.param === true, `${here}.param`, 'expected true when present');
        check(Object.hasOwn(variable, 'frame'), `${here}.param`, 'a parameter belongs to a call frame');
      }
      if (Object.hasOwn(variable, 'ref')) {
        check(variable.ref === true, `${here}.ref`, 'expected true when present');
        check(
          variable.kind === 'ptr' && Object.hasOwn(variable, 'param'),
          `${here}.ref`,
          'a reference is a pointer parameter'
        );
      }
    }
    natural(variable.address, `${here}.address`);
    natural(variable.size, `${here}.size`, true);
    natural(variable.color, `${here}.color`);
    const frame = frames ? String(variable.frame ?? 'main') : '';
    const ranges = rangesByFrame.get(frame) ?? [];
    ranges.push([variable.address, variable.address + variable.size, key]);
    rangesByFrame.set(frame, ranges);
    if (!struct_) {
      check(
        (SCALAR_KINDS as readonly string[]).includes(variable.kind),
        here,
        "kind must be one of ('int', 'ptr') or struct"
      );
      continue;
    }
    checkFields(variable, here);
  }
  for (const [frame, ranges] of rangesByFrame) {
    const bounds = frames?.get(frame);
    if (bounds?.base !== undefined) {
      ranges.push([bounds.base, bounds.base + 16, `bookkeeping of ${frame}`]);
    }
    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
    for (let i = 0; i < ranges.length - 1; i++) {
      const [, end, left] = ranges[i];
      const [start, , right] = ranges[i + 1];
      check(start >= end, where, `${pyRepr(left)} and ${pyRepr(right)} overlap`);
    }
  }
  return leaves(variables as TraceVariable[]);
}

function checkReferences(
  references: unknown,
  variables: TraceVariable[],
  where: string
): Set<string> {
  check(Array.isArray(references) && references.length > 0, where, 'expected a nonempty list');
  const names = new Set<string>();
  const taken = new Set(variables.map(v => v.name));
  for (let index = 0; index < references.length; index++) {
    const item = references[index];
    const here = `${where}[${index}]`;
    checkKeys(item, here, ['name', 'color']);
    check(IDENTIFIER.test(String(item.name)), here, 'name is not an identifier');
    check(!names.has(item.name) && !taken.has(item.name), here, `duplicate name ${pyRepr(item.name)}`);
    names.add(item.name);
    natural(item.color, `${here}.color`);
  }
  return names;
}

/** The activations of a frames trace, in allocation order. */
function checkFrames(value: unknown, source: string[]): TraceFrame[] {
  check(Array.isArray(value) && value.length > 0, 'trace.frames', 'expected a nonempty list');
  const ids = new Set<string>();
  const lines = new Map<string, { line: number; end: number }>();
  const counts = new Map<string, number>();
  const result: TraceFrame[] = [];
  for (let index = 0; index < value.length; index++) {
    const frame = value[index];
    const here = `trace.frames[${index}]`;
    checkKeys(frame, here, ['id', 'fn', 'line', 'end'], ['base']);
    check(typeof frame.id === 'string' && frame.id.length > 0, `${here}.id`, 'expected text');
    check(typeof frame.fn === 'string' && IDENTIFIER.test(frame.fn), `${here}.fn`, 'name is not an identifier');
    if (index === 0) {
      check(frame.id === 'main' && frame.fn === 'main', here, 'the first frame is main');
      check(!Object.hasOwn(frame, 'base'), `${here}.base`, 'main has no bookkeeping bytes');
    } else {
      const match = /^([A-Za-z_]\w*)#([1-9]\d*)$/.exec(frame.id);
      check(match !== null, `${here}.id`, 'expected an activation id fn#n');
      check(match[1] === frame.fn, `${here}.id`, `does not name ${pyRepr(frame.fn)}`);
      check(frame.fn !== 'main', `${here}.id`, 'only the first frame is main');
      const expected = (counts.get(frame.fn) ?? 0) + 1;
      check(Number(match[2]) === expected, `${here}.id`, `expected ${frame.fn}#${expected}`);
      counts.set(frame.fn, expected);
      check(!ids.has(frame.id), `${here}.id`, `duplicate frame ${pyRepr(frame.id)}`);
      natural(frame.base, `${here}.base`);
    }
    ids.add(frame.id);
    natural(frame.line, `${here}.line`);
    natural(frame.end, `${here}.end`);
    check(frame.line < frame.end, here, 'the header line must come before the closing brace');
    check(frame.end < source.length, `${here}.end`, 'not a source line');
    const previous = lines.get(frame.fn);
    if (previous) {
      check(
        previous.line === frame.line && previous.end === frame.end,
        here,
        'activations of a function share its lines'
      );
    } else {
      lines.set(frame.fn, { line: frame.line, end: frame.end });
    }
    result.push(frame as TraceFrame);
  }
  return result;
}

function checkValue(
  value: unknown,
  cell: ScalarVariable | ScalarField | undefined,
  aliases: Record<string, string>,
  where: string,
  punning = false
): void {
  const integer = cell?.kind === 'int' ? integerSpelled(cell.type ?? '', aliases) : null;
  check(integer === null || integer.size === cell!.size, where, `${cell?.type} is not ${cell?.size} bytes`);
  if (value === null || value === UNKNOWN) return;
  if (punning && cell && !cell.floating && typeof value === 'string' && POISONED_HEX.test(value)) {
    check(
      value.length === 2 + cell.size * 2,
      where,
      `poisoned hex ${pyRepr(value)} does not match ${cell.size} bytes`
    );
    return;
  }
  if (cell?.floating) {
    check(
      typeof value === 'number' && Number.isFinite(value) && (cell.size === 8 || Math.fround(value) === value),
      where,
      `a ${cell.size}-byte floating value is a finite number it can hold, "?" or null`
    );
    return;
  }
  check(
    typeof value === 'number' && Number.isInteger(value),
    where,
    'a value is an integer, "?" (declared, unknown) or null (no storage yet)'
  );
  if (cell?.kind !== 'int') return;
  // Without its type, a cell holds what some integer of its size can, signed or not.
  const bits = BigInt(8 * cell.size);
  const stored = BigInt(value as number);
  const fits = integer ? integer.holds(stored) : -(1n << (bits - 1n)) <= stored && stored < 1n << bits;
  check(fits, where, `${value} does not fit in ${cell.type ?? `${cell.size} bytes`}`);
}

/** Typed spans of the pane are disjoint; at most one of them is the statement's slot. */
function checkTypes(step: Record<string, any>, where: string): void {
  const { types } = step;
  check(Array.isArray(types) && types.length > 0, where, 'expected a nonempty list');
  let end = 0;
  let slots = 0;
  for (let index = 0; index < types.length; index++) {
    const item = types[index];
    const here = `${where}[${index}]`;
    checkKeys(item, here, ['span', 'type'], ['slot']);
    const [start, finish] = checkSpan(item.span, step.pane, `${here}.span`);
    check(start >= end, `${here}.span`, 'typed spans must be ordered and must not overlap');
    end = finish;
    check(typeof item.type === 'string' && item.type.length > 0, `${here}.type`, 'expected text');
    check(!Object.hasOwn(item, 'slot') || item.slot === true, `${here}.slot`, 'expected true when present');
    if (Object.hasOwn(item, 'slot')) slots++;
  }
  check(slots <= 1, where, 'a statement has one slot');
}

/** The type of the pane's part at `span`, if it is a typed part. */
function typedAt(step: Record<string, any>, span: Span): string | undefined {
  return (step.types ?? []).find((part: TypedPart) => part.span[0] === span[0] && part.span[1] === span[1])?.type;
}

/**
 * The type of the value a conversion at `span` takes: the span itself, or the one typed part
 * inside a written cast (`7` in `static_cast<long>(7)`).
 */
function convertedFrom(step: Record<string, any>, span: Span): string | undefined {
  const inside = (step.types ?? []).filter(
    (part: TypedPart) => span[0] <= part.span[0] && part.span[1] <= span[1]
  );
  return inside.length === 1 ? inside[0].type : undefined;
}

/**
 * A statement that does not compile: the value at `span`, of type `from`, does not fit the slot
 * at `destination`, which needs `to`. Nothing is evaluated and nothing changes.
 */
function checkClash(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  where: string
): void {
  check(
    step.pane === previous.pane && previous.op?.kind !== 'write',
    where,
    'a clash follows the statement, its left side walked to its storage, and does not change the pane'
  );
  const [, end] = checkSpan(op.destination, step.pane, `${where}.destination`);
  const [start] = checkSpan(op.span, step.pane, `${where}.span`);
  check(end <= start, where, 'the slot comes before the value');
  check(op.from !== op.to, where, 'the types must differ');
  const slot: TypedPart | undefined = (step.types ?? []).find((part: TypedPart) => part.slot);
  check(
    slot !== undefined && arraysEqual(slot.span, op.destination) && slot.type === op.to,
    `${where}.destination`,
    'must be the typed slot of the statement'
  );
  check(typedAt(step, op.span) === op.from, `${where}.span`, 'must be a typed part of type `from`');
}

function replacement(before: string, after: string, span: Span, where: string): string {
  const [start, end] = span;
  const tail = before.length - end;
  check(
    after.length >= start + tail &&
      after.slice(0, start) === before.slice(0, start) &&
      after.slice(after.length - tail) === before.slice(end),
    where,
    `${pyRepr(after)} is not ${pyRepr(before)} with ${pyRepr(before.slice(start, end))} replaced`
  );
  const replaced = after.slice(start, after.length - tail);
  check(replaced.length > 0, where, 'the replacement is empty');
  return replaced;
}

/**
 * The read that opens `a += b` into `a = 5 + b`: `a` names the one scalar cell read, and the
 * pane opens as `openCompound` spells it, with the right side in parentheses or not.
 */
function checkCompoundRead(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string
): void {
  check(isTracedOperator(op.compound), `${where}.compound`, 'is not a traced operator');
  const span = checkSpan(op.span, previous.pane, `${where}.span`);
  const spelling = `${op.compound}=`;
  check(previous.pane.slice(...span) === spelling, `${where}.span`, `does not cover ${spelling}`);
  check(
    previous.pane.slice(0, span[0]).trim() === codeName(op.name),
    `${where}.name`,
    `${pyRepr(previous.pane.slice(0, span[0]).trim())} does not designate ${op.name}`
  );
  const cell = storage.cells[op.name];
  check(
    cell !== undefined && cell.kind !== 'ptr' && arraysEqual(storage.cellsOf(op.name), [op.name]),
    `${where}.name`,
    'is not one arithmetic cell'
  );
  check(op.value !== UNKNOWN, `${where}.value`, 'reads an uninitialized value');
  check(LITERAL.test(op.value), `${where}.value`, `${pyRepr(op.value)} is not one number`);
  const grouping = Object.hasOwn(op, 'grouped') ? [op.grouped] : [false, true];
  const candidates = grouping.map(grouped =>
    openCompound(previous.pane, span, op.value, op.compound, grouped).text);
  check(candidates.includes(step.pane), where, `${pyRepr(step.pane)} is not ${candidates.map(pyRepr).join(' or ')}`);
}

const LITERAL = /^≈?-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** A brace list without the names of the records nested in it: `{1, N{2, 3}}` → `{1, {2, 3}}`. */
export const withoutNestedNames = (text: string): string =>
  text.replace(/(?<=[{,]\s*)[A-Za-z_][\w:]*\s*(?=\{)/g, '');

/** The items a value text spells: one, or each of a brace list. */
function storedItems(text: string, where: string, punning = false): string[] {
  const braced = /^(?:[A-Za-z_][\w:]*\s*)?\{[\s\S]*\}$/.test(text);
  const inner = braced ? text.slice(text.indexOf('{')) : text;
  const items = braced
    ? withoutNestedNames(inner).replace(/[{}]/g, '').split(',').map(s => s.trim())
    : [inner];
  for (const item of items) {
    check(
      item === 'nullptr' || item === UNKNOWN || LITERAL.test(item) || (punning && POISONED_HEX.test(item)),
      where,
      `${pyRepr(inner)} is not a value: expected an integer, nullptr, "?" or {…} of them`
    );
  }
  return items;
}

/** Whether `item` is how a cell shows `value`: a float as `displayFloat` does, the rest exactly. */
function showsCell(item: string, value: unknown, cell: ScalarVariable | ScalarField | undefined): boolean {
  if (item === UNKNOWN || value === UNKNOWN) return item === value;
  if (POISONED_HEX.test(item) || (typeof value === 'string' && POISONED_HEX.test(value))) {
    return item === value;
  }
  if (item === 'nullptr') return cell?.kind === 'ptr' && value === 0;
  if (cell?.floating && typeof value === 'number') {
    // Traces from before the short display spell a whole float with all its digits.
    return item === displayFloat(value, cell.size) || (Number.isSafeInteger(value) && !Object.is(value, -0) && item === String(value));
  }
  return !item.startsWith('≈') && Object.is(Number(item), value);
}

function stored(text: string, where: string): (number | string)[] {
  return storedItems(text, where).map(item => (item === 'nullptr' ? 0 : item === UNKNOWN ? item : Number(item)));
}

/** Element-wise `Object.is`, so a -0 cell never passes for 0. */
function arraysEqual(a: unknown[], b: unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

interface StorageContext {
  variables: TraceVariable[];
  cells: Record<string, ScalarVariable | ScalarField>;
  addresses: Record<string, number>;
  sizes: Record<string, number>;
  references: Set<string>;
  /** The reference cells of a frames trace, keyed by `name@frame`. */
  refCells: Set<string>;
  frames: Map<string, TraceFrame> | null;
  punning: boolean;
  aliases: Record<string, string>;
  punMem: Map<number, ByteValue> | null;
  cellsOf(name: string): string[];
  frameCells(frame: string): string[];
  paramCells(frame: string): string[];
  localCells(frame: string): string[];
}

function bytesFromCellValue(value: unknown, size: number): ByteValue[] | null {
  if (value === null) return null;
  if (value === UNKNOWN) return Array.from({ length: size }, () => '?');
  if (typeof value === 'number') return encodeBytes(BigInt(value), size, true);
  if (typeof value === 'string' && POISONED_HEX.test(value) && value.length === 2 + size * 2) {
    const out: ByteValue[] = [];
    // POISONED_HEX is MSB-first; reverse pairs into little-endian address order.
    for (let k = 0; k < size; k++) {
      const pair = value.slice(2 + (size - 1 - k) * 2, 2 + (size - k) * 2);
      out.push(pair === '??' ? '?' : Number.parseInt(pair, 16));
    }
    return out;
  }
  return null;
}

function updatePunningMem(
  step: Record<string, any>,
  previous: Record<string, any> | null,
  storage: StorageContext
): void {
  const mem = storage.punMem;
  if (!mem) return;
  const op = step.op;
  if (op?.kind === 'write' && Object.hasOwn(op, 'pun')) {
    const literal = integerLiteral(op.value);
    if (literal !== null) {
      const start = storage.addresses[op.name];
      const written = encodeBytes(literal, op.pun.size, true);
      for (let k = 0; k < op.pun.size; k++) mem.set(start + k, written[k]);
    }
    return;
  }
  for (const v of storage.variables) {
    if (v.kind === 'struct') continue;
    const val = step.values[v.name];
    const old = previous ? previous.values[v.name] : null;
    if (Object.is(val, old)) continue;
    const bytes = bytesFromCellValue(val, v.size);
    if (bytes) {
      for (let k = 0; k < v.size; k++) mem.set(v.address + k, bytes[k]);
    }
  }
}

function checkMemory(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string
): void {
  const { kind, name } = op;
  if (kind === 'addr') {
    const address = storage.addresses[name];
    check(
      arraysEqual(stored(op.value, where), [address]),
      `${where}.value`,
      `the address of ${name} is ${address}, not ${pyRepr(op.value)}`
    );
    return;
  }
  if (Object.hasOwn(op, 'pun')) {
    // Punning reads/writes access `op.pun.size` raw bytes at `name`'s address via `op.pun.via`.
    check(
      previous.targets[op.pun.via] === name,
      `${where}.pun.via`,
      `${op.pun.via} does not point to ${name}`
    );
    const items = storedItems(op.value, where, true);
    check(items.length === 1, `${where}.value`, 'expected a single scalar value for a punning access');
    const punInfo = integerSpelled(op.pun.type, storage.aliases);
    if (POISONED_HEX.test(items[0])) {
      check(
        items[0].length === 2 + op.pun.size * 2,
        `${where}.value`,
        `poisoned hex ${pyRepr(items[0])} does not match ${op.pun.size} bytes`
      );
    }
    if (kind === 'read') {
      const start = storage.addresses[name];
      if (storage.punMem && punInfo) {
        const slice: ByteValue[] = [];
        for (let k = 0; k < op.pun.size; k++) {
          slice.push(storage.punMem.has(start + k) ? storage.punMem.get(start + k)! : '?');
        }
        const expected = formatByteSlice(slice, punInfo.signed, true)!;
        check(
          items[0] === expected.text,
          `${where}.value`,
          `punning read of ${op.pun.size} bytes at ${start} yields ${pyRepr(expected.text)}, not ${pyRepr(items[0])}`
        );
      }
      return;
    }
    if (kind === 'write') {
      const literal = integerLiteral(items[0]);
      check(literal !== null, `${where}.value`, 'a punning write requires an integer value');
      check(
        punInfo !== null && punInfo.holds(literal!),
        `${where}.value`,
        `${items[0]} does not fit in ${op.pun.type}`
      );
      const start = storage.addresses[name];
      const end = start + op.pun.size;
      const written = encodeBytes(literal!, op.pun.size, true);
      for (const v of storage.variables) {
        if (v.address >= end || v.address + v.size <= start) continue;
        if (previous.values[v.name] === null) continue;
        check(
          v.kind === 'int',
          `${where}.values.${v.name}`,
          `punning write cannot overwrite non-integer variable ${v.name}`
        );
        const beforeBytes = bytesFromCellValue(previous.values[v.name], v.size);
        const info = v.kind === 'int' ? integerSpelled(v.type ?? '', storage.aliases) : null;
        if (beforeBytes && info) {
          const afterBytes = [...beforeBytes];
          for (let k = 0; k < v.size; k++) {
            const addr = v.address + k;
            if (addr >= start && addr < end) afterBytes[k] = written[addr - start];
          }
          const decoded = formatByteSlice(afterBytes, info.signed, true);
          if (decoded) {
            const expected = decoded.poisoned ? decoded.text : decoded.numeric;
            check(
              Object.is(step.values[v.name], expected),
              `${where}.values.${v.name}`,
              `expected ${pyRepr(expected)} after punning write, got ${pyRepr(step.values[v.name])}`
            );
          }
        }
      }
    }
    return;
  }
  const cells = storage.cellsOf(name);
  const values = (kind === 'write' ? step : previous).values;
  const expected = cells.map(cell => values[cell]);
  const shown =
    cells.length === 1 && cells[0] === name ? String(expected[0]) : `{${expected.map(String).join(', ')}}`;
  const when = kind === 'write' ? 'after the write' : 'before the read';
  if (op.indeterminate) {
    // Read before any write, it shows what an earlier frame left there, if it knows.
    check(expected.every(value => value === UNKNOWN), `${where}.indeterminate`, `${name} holds ${shown} ${when}`);
    return;
  }
  const items = storedItems(op.value, where, storage.punning);
  check(
    items.length === cells.length &&
      items.every((item, i) => {
        const cell = storage.cells[cells[i]];
        if (
          kind === 'read' &&
          storage.punning &&
          expected[i] === UNKNOWN &&
          cell &&
          !cell.floating &&
          item === `0x${'??'.repeat(cell.size)}`
        ) {
          return true;
        }
        return showsCell(item, expected[i], cell);
      }),
    `${where}.value`,
    `${name} holds ${shown} ${when}, not ${pyRepr(op.value)}`
  );
}

/** Whether `address` is just past an object, with no live cell there: one past the end of an array. */
function pastTheEnd(
  address: number,
  storage: StorageContext,
  values: Record<string, StoredCellValue>
): boolean {
  return (
    Object.entries(storage.sizes).some(([name, size]) => storage.addresses[name] + size === address) &&
    !Object.keys(storage.cells).some(name => storage.addresses[name] === address && values[name] !== null)
  );
}

function checkPointers(step: Record<string, any>, storage: StorageContext, where: string): void {
  for (const [name, target] of Object.entries(step.targets)) {
    check(storage.cells[name]?.kind === 'ptr', `${where}.targets.${name}`, 'only pointers have targets');
    check(
      Object.hasOwn(storage.addresses, target as string),
      `${where}.targets.${name}`,
      `unknown variable ${pyRepr(target)}`
    );
  }
  for (const [name, cell] of Object.entries(storage.cells)) {
    if (cell.kind !== 'ptr') continue;
    const value = step.values[name];
    const target = Object.hasOwn(step.targets, name) ? step.targets[name] : undefined;
    if (target !== undefined && target !== null) {
      const address = storage.addresses[target];
      check(
        value === address,
        `${where}.targets.${name}`,
        `${name} holds ${pyRepr(value)}, but ${target} is at ${address}`
      );
    } else {
      check(
        typeof value !== 'number' || value === 0 || pastTheEnd(value, storage, step.values),
        `${where}.targets.${name}`,
        `${name} holds the address ${value} but points nowhere`
      );
    }
  }
}

function refs(step: Record<string, any>): Record<string, string> {
  return step.refs ?? {};
}

function checkReferenceOp(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string
): void {
  const { kind, name, target } = op;
  if (storage.refCells.has(name)) {
    check(kind === 'alias', where, 'a reference cell is only aliased');
    check(previous.targets[name] === target, where, `${name} does not point to ${target}`);
    const span = checkSpan(op.span, previous.pane, `${where}.span`);
    check(previous.pane.slice(span[0], span[1]) === codeName(name), `${where}.span`, 'does not cover the name');
    const replaced = replacement(previous.pane, step.pane, span, where);
    check(replaced === codeName(target), where, `the replacement ${pyRepr(replaced)} is not ${pyRepr(codeName(target))}`);
    return;
  }
  check(storage.references.has(name), `${where}.name`, `unknown reference ${pyRepr(name)}`);
  check(Object.hasOwn(storage.addresses, target), `${where}.target`, `unknown variable ${pyRepr(target)}`);
  if (kind === 'alias') {
    check(refs(previous)[name] === target, where, `${name} is not bound to ${target}`);
    const span = checkSpan(op.span, previous.pane, `${where}.span`);
    const [start, end] = span;
    check(previous.pane.slice(start, end) === name, `${where}.span`, 'does not cover the name');
    const replaced = replacement(previous.pane, step.pane, span, where);
    check(replaced === codeName(target), where, `the replacement ${pyRepr(replaced)} is not ${pyRepr(target)}`);
    return;
  }
  check(step.pane === previous.pane, where, 'a bind does not change the pane');
  check(
    !Object.hasOwn(refs(previous), name) && refs(step)[name] === target,
    where,
    `${name} must become bound to ${target}`
  );
  for (const [key, text] of [
    ['span', codeName(target)],
    ['destination', name],
  ] as const) {
    const [start, end] = checkSpan(op[key], step.pane, `${where}.${key}`);
    check(step.pane.slice(start, end) === text, `${where}.${key}`, `does not cover ${pyRepr(text)}`);
  }
}

const DEREF_ADDR = /^\*\s*(?:\(\s*)?(\d+)(?:\s*\))?$/;

/** `text` without the parentheses around all of it. */
export function unwrapBalancedParens(text: string): string {
  let out = text.trim();
  while (out.startsWith('(') && out.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') depth--;
      if (depth === 0) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    out = out.slice(1, -1).trim();
  }
  return out;
}

function matchesDereferencedAddress(pane: string, span: Span, addr: string): boolean {
  const [start, end] = span;
  const covered = unwrapBalancedParens(pane.slice(start, end));
  const match = DEREF_ADDR.exec(covered);
  if (!match || match[1] !== addr) return false;
  return !/^\d/.test(pane[end] ?? '');
}

/** A step of pointer arithmetic's scaling: a pointer type, and its operands, addresses in `pane`. */
function checkScaling(scaling: unknown, pane: string, span: Span, where: string): void {
  checkKeys(scaling, where, ['type', 'pointers']);
  check(typeof scaling.type === 'string' && /\*$/.test(scaling.type), `${where}.type`, 'expected a pointer type');
  check(Array.isArray(scaling.pointers), `${where}.pointers`, 'expected a list');
  scaling.pointers.forEach((pointer: unknown, k: number) => {
    const [start, end] = checkSpan(pointer, pane, `${where}.pointers[${k}]`);
    check(/^\d+$/.test(pane.slice(start, end)), `${where}.pointers[${k}]`, 'does not cover an address');
    check(end <= span[0] || start >= span[1] || (start >= span[0] && end <= span[1]), `${where}.pointers[${k}]`,
      'crosses the rewritten part');
  });
}

function checkPunningAccess(
  pun: unknown,
  storage: StorageContext,
  where: string
): void {
  check(storage.punning, where, 'pun is only allowed in a punning trace');
  checkKeys(pun, where, ['type', 'size', 'via']);
  check(typeof pun.type === 'string' && pun.type.length > 0, `${where}.type`, 'expected type spelling');
  natural(pun.size, `${where}.size`, true);
  const info = integerSpelled(pun.type, storage.aliases);
  check(info !== null && info.size === pun.size, where, `${pun.type} is not a ${pun.size}-byte integer type`);
  const ptrCell = typeof pun.via === 'string' ? storage.cells[pun.via] : undefined;
  check(ptrCell?.kind === 'ptr', `${where}.via`, 'expected a pointer variable name');
  const ptrMatch = /^(?:const\s+)?(.+?)\s*\*$/.exec((ptrCell?.type ?? '').trim());
  const ptrPointee = ptrMatch && !ptrMatch[1].includes('*') ? integerSpelled(ptrMatch[1].trim(), storage.aliases) : null;
  check(
    ptrPointee !== null && info !== null && ptrPointee.size === info.size && ptrPointee.signed === info.signed,
    where,
    `${pun.via} (${ptrCell?.type}) does not match punning access type ${pun.type}`
  );
}

function unchangedPane(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string
): void {
  const { kind } = op;
  check(step.pane === previous.pane, where, `a ${kind} does not change the pane`);
  const [start, end] = checkSpan(op.span, step.pane, `${where}.span`);
  const covered = step.pane.slice(start, end);
  check(
    covered === op.value || (kind === 'print' && whitespaceOutput(covered) === op.value),
    `${where}.span`,
    'does not cover the value'
  );
  if (kind === 'write') {
    const destSpan = checkSpan(op.destination, step.pane, `${where}.destination`);
    const destText = step.pane.slice(destSpan[0], destSpan[1]);
    if (Object.hasOwn(op, 'pun')) {
      const addr = String(storage.addresses[op.name]);
      check(
        matchesDereferencedAddress(step.pane, destSpan, addr),
        `${where}.destination`,
        `does not cover dereferenced address ${addr}`
      );
    } else {
      check(destText === codeName(op.name), `${where}.destination`, 'does not cover the name');
    }
  } else {
    const printed = step.stdout.slice(previous.stdout.length);
    check(
      step.stdout.startsWith(previous.stdout) &&
        printed.startsWith(op.value) &&
        printed.slice(op.value.length).trim() === '',
      where,
      'stdout must grow by the printed value and optional whitespace'
    );
  }
}

/** The frames and the call state of a frames trace while its steps are validated. */
interface FrameState {
  frames: TraceFrame[];
  byId: Map<string, TraceFrame>;
  live: Set<string>;
  /** The allocated frame whose arguments are being passed, if any. */
  pending: string | null;
  /** The called frame whose first step has not run yet, if any. */
  pendingEnter: string | null;
  /** The cells of the pending frame's parameters passed so far. */
  passed: Set<string>;
  next: number;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => deepEqual(item, b[index]))
    );
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every(key => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

function checkPassTarget(
  op: Record<string, any>,
  step: Record<string, any>,
  storage: StorageContext,
  where: string,
  addressError: string
): void {
  check(
    typeof op.target === 'string' && Object.hasOwn(storage.addresses, op.target),
    `${where}.target`,
    `unknown variable ${pyRepr(op.target)}`
  );
  check(step.targets[op.name] === op.target, `${where}.target`, `does not point to ${op.target}`);
  check(
    step.values[op.name] === storage.addresses[op.target],
    `${where}.value`,
    addressError
  );
}

/** The address ranges of a frame's cells and its 16 bookkeeping bytes. */
function frameRanges(variables: TraceVariable[], frame: TraceFrame): [number, number, string][] {
  const ranges: [number, number, string][] = [];
  for (const variable of variables) {
    if ((variable.frame ?? 'main') !== frame.id) continue;
    ranges.push([variable.address, variable.address + variable.size, variableKey(variable)]);
  }
  if (frame.base !== undefined) {
    ranges.push([frame.base, frame.base + 16, `bookkeeping of ${frame.id}`]);
  }
  return ranges;
}

/** A newly allocated frame may not overlap a frame that is still live. */
function checkFrameOverlap(
  storage: StorageContext,
  state: FrameState,
  frame: TraceFrame,
  where: string
): void {
  for (const liveId of state.live) {
    const live = state.byId.get(liveId);
    if (!live) continue;
    for (const [start, end, name] of frameRanges(storage.variables, frame)) {
      for (const [otherStart, otherEnd, otherName] of frameRanges(storage.variables, live)) {
        check(start >= otherEnd || otherStart >= end, where, `${name} and ${otherName} overlap`);
      }
    }
  }
}

function checkFrameOperation(
  op: Record<string, any>,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  state: FrameState,
  where: string
): void {
  const { kind } = op;
  const frameId = op.frame;
  if (kind !== 'pass') {
    check(
      typeof frameId === 'string' && state.byId.has(frameId),
      `${where}.frame`,
      `unknown frame ${pyRepr(frameId)}`
    );
  }
  const frame = kind === 'pass' ? undefined : state.byId.get(frameId);
  if (kind === 'alloc') {
    check(state.next < state.frames.length, where, 'no frame left to allocate');
    const next = state.frames[state.next];
    check(frameId === next.id, `${where}.frame`, `expected ${pyRepr(next.id)}`);
    check(state.pending === null, where, 'the previous frame is not called yet');
    check(step.pane === previous.pane, where, 'an alloc does not change the pane');
    checkFrameOverlap(storage, state, frame!, where);
    state.live.add(frameId);
    state.pending = frameId;
    state.passed.clear();
    state.next++;
    return;
  }
  if (kind === 'pass') {
    check(state.pending !== null, where, 'no frame is allocated');
    const pending = state.byId.get(state.pending!)!;
    const variable = storage.variables.find(item => variableKey(item) === op.name);
    check(
      variable !== undefined && variable.frame === pending.id && variable.param === true,
      `${where}.name`,
      'is not a parameter of the allocated frame'
    );
    const cells = storage.cellsOf(op.name);
    check(
      cells.every(cell => !state.passed.has(cell)),
      `${where}.name`,
      `the parameter ${pyRepr(op.name)} is passed once`
    );
    for (const cell of cells) state.passed.add(cell);
    check(step.pane === previous.pane, where, 'a pass does not change the pane');
    const span = checkSpan(op.span, step.pane, `${where}.span`);
    check(step.pane.slice(span[0], span[1]) === op.value, `${where}.span`, 'does not cover the value');
    if ((variable as ScalarVariable).ref === true) {
      check(Object.hasOwn(op, 'target'), `${where}.target`, 'a reference parameter passes its target');
      checkPassTarget(op, step, storage, where, `does not hold the address of ${op.target}`);
      check(op.value === codeName(op.target), `${where}.value`, `is not ${pyRepr(codeName(op.target))}`);
      return;
    }
    if (Object.hasOwn(op, 'target')) {
      check(variable!.kind === 'ptr', `${where}.target`, 'only a pointer parameter has a target');
      checkPassTarget(op, step, storage, where, `is not the address of ${op.target}`);
    } else {
      check(
        !Object.hasOwn(step.targets, op.name),
        `${where}.target`,
        `${op.name} points to ${step.targets[op.name]}, which the pass does not name`
      );
    }
    checkMemory({ ...op, kind: 'write' }, step, previous, storage, where);
    return;
  }
  if (kind === 'call') {
    check(state.pending === frameId, where, 'does not follow its alloc');
    check(
      storage.paramCells(frameId).every(cell => state.passed.has(cell)),
      where,
      'not every parameter is passed'
    );
    const span = checkSpan(op.span, previous.pane, `${where}.span`);
    const covered = previous.pane.slice(span[0], span[1]);
    check(
      new RegExp(`^${escapeRegExp(frame!.fn)}\\s*\\(`).test(covered) && covered.endsWith(')'),
      `${where}.span`,
      `does not cover ${frame!.fn}(…)`
    );
    check(step.pane === '', `${where}.pane`, 'a call empties the pane');
    check(step.line === previous.line, `${where}.line`, 'a call keeps the line');
    check(step.frame === frameId, `${where}.frame`, `expected ${frameId}`);
    const expected = [
      ...(previous.stack ?? []),
      { frame: previous.frame ?? 'main', line: previous.line, pane: previous.pane, call: span },
    ];
    check(deepEqual(step.stack ?? [], expected), `${where}.stack`, 'must push the caller');
    state.pending = null;
    state.pendingEnter = frameId;
    return;
  }
  if (kind === 'enter') {
    check(state.pendingEnter === frameId, where, 'enter follows its call');
    check(previous.op?.kind === 'call' && previous.op.frame === frameId, where, 'enter follows its call');
    check(
      (step.frame ?? 'main') === (previous.frame ?? 'main'),
      `${where}.frame`,
      'an enter keeps the frame'
    );
    check(deepEqual(step.stack ?? [], previous.stack ?? []), `${where}.stack`, 'an enter keeps the stack');
    check(
      frame!.line < step.line && step.line <= frame!.end,
      `${where}.line`,
      `not in ${frameId} after its header`
    );
    state.pendingEnter = null;
    return;
  }
  // return
  const previousActive = previous.frame ?? 'main';
  check(previousActive === frameId, `${where}.frame`, 'return does not end the active frame');
  check(frameId !== 'main', `${where}.frame`, 'main does not return');
  const stack = previous.stack ?? [];
  check(stack.length > 0, `${where}.stack`, 'no caller to return to');
  const top = stack[stack.length - 1];
  const hasValue = Object.hasOwn(op, 'value');
  if (hasValue) {
    check(typeof op.value === 'string' && op.value.length > 0, `${where}.value`, 'expected text');
  }
  check(
    previous.pane === (hasValue ? `return ${op.value}` : 'return'),
    `${where}.value`,
    'the statement is not a return'
  );
  check((step.frame ?? 'main') === top.frame, `${where}.frame`, `expected ${top.frame}`);
  check(step.line === top.line, `${where}.line`, `expected ${top.line}`);
  const before = top.pane.slice(0, top.call[0]);
  const expectedPane = hasValue
    ? before + separated(before, op.value) + top.pane.slice(top.call[1])
    : top.pane;
  check(step.pane === expectedPane, `${where}.pane`, 'must resume the caller with the call replaced');
  check(deepEqual(step.stack ?? [], stack.slice(0, -1)), `${where}.stack`, 'must pop the caller');
  check(state.live.has(frameId), where, 'the returning frame is not live');
  state.live.delete(frameId);
}

function checkOperation(
  op: unknown,
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string,
  state: FrameState | null = null
): void {
  check(
    isPlainObject(op) && (OPERATIONS as readonly string[]).includes(op.kind),
    where,
    `kind must be one of (${OPERATIONS.map(pyRepr).join(', ')})`
  );
  const kind = op.kind as OperationKind;
  const fieldMap: Record<OperationKind, string[]> = {
    read: ['name', 'value', 'span'],
    addr: ['name', 'value', 'span'],
    deref: ['target', 'span'],
    eval: ['value', 'span'],
    write: ['name', 'value', 'span', 'destination'],
    print: ['value', 'span'],
    bind: ['name', 'target', 'span', 'destination'],
    alias: ['name', 'target', 'span'],
    convert: ['value', 'span', 'from', 'to'],
    clash: ['span', 'destination', 'from', 'to'],
    alloc: ['frame'],
    pass: ['name', 'value', 'span'],
    call: ['frame', 'span'],
    enter: ['frame'],
    return: ['frame'],
  };
  const fields = fieldMap[kind];
  const optional: Partial<Record<OperationKind, string[]>> = {
    read: ['compound', 'grouped', 'pun', 'indeterminate'],
    deref: ['via', 'pun', 'outside'],
    eval: ['scaling'],
    write: ['pun'],
    convert: ['operator'],
    pass: ['target'],
    return: ['value'],
  };
  checkKeys(op, where, [...fields, 'kind'], optional[kind] ?? []);
  if (['alloc', 'pass', 'call', 'enter', 'return'].includes(kind)) {
    check(state !== null, where, 'a frame operation belongs to a frames trace');
    checkFrameOperation(op, step, previous, storage, state, where);
    return;
  }
  if (Object.hasOwn(op, 'pun')) {
    checkPunningAccess(op.pun, storage, `${where}.pun`);
  }
  if (Object.hasOwn(op, 'operator')) checkSpan(op.operator, previous.pane, `${where}.operator`);
  if (Object.hasOwn(op, 'indeterminate')) check(op.indeterminate === true, `${where}.indeterminate`, 'expected true');
  if (Object.hasOwn(op, 'grouped')) {
    check(Object.hasOwn(op, 'compound') && typeof op.grouped === 'boolean', `${where}.grouped`,
      'expected a boolean on a compound read');
  }
  for (const key of fields.filter(k => ['name', 'target', 'via', 'value', 'from', 'to'].includes(k))) {
    check(typeof op[key] === 'string' && op[key].length > 0, `${where}.${key}`, 'expected text');
  }
  if (kind === 'bind' || kind === 'alias') {
    checkReferenceOp(op, step, previous, storage, where);
    return;
  }
  if (kind === 'clash') {
    checkClash(op, step, previous, where);
    return;
  }
  for (const key of ['name', 'via']) {
    if (Object.hasOwn(op, key)) {
      check(
        Object.hasOwn(storage.addresses, op[key]),
        `${where}.${key}`,
        `unknown variable ${pyRepr(op[key])}`
      );
    }
  }
  if (kind === 'deref') {
    check(
      Object.hasOwn(storage.addresses, op.target),
      `${where}.target`,
      `unknown variable ${pyRepr(op.target)}`
    );
    if (Object.hasOwn(op, 'outside')) check(op.outside === true, `${where}.outside`, 'expected true');
    if (!Object.hasOwn(op, 'via')) {
      // A computed address stands in the pane as `*76`, and becomes what is there.
      check(!Object.hasOwn(op, 'pun'), `${where}.pun`, 'a computed address is not punned');
      const span = checkSpan(op.span, previous.pane, `${where}.span`);
      const addr = String(storage.addresses[op.target]);
      check(matchesDereferencedAddress(previous.pane, span, addr), `${where}.span`, `does not cover *${addr}`);
    } else {
      check(typeof op.via === 'string' && op.via.length > 0, `${where}.via`, 'expected text');
      check(storage.cells[op.via]?.kind === 'ptr', `${where}.via`, 'must be a pointer');
      const pointee = previous.targets[op.via];
      check(
        pointee !== undefined && (op.target === pointee || op.target.startsWith(pointee + '.')),
        where,
        `${op.via} does not point to ${op.target}`
      );
    }
    if (Object.hasOwn(op, 'pun')) {
      check(op.pun.via === op.via, `${where}.pun.via`, `expected ${op.via}`);
      check(step.pane === previous.pane, where, 'a punning deref keeps the dereferenced address in the pane');
      const derefSpan = checkSpan(op.span, previous.pane, `${where}.span`);
      const addr = String(storage.addresses[op.target]);
      check(matchesDereferencedAddress(previous.pane, derefSpan, addr), `${where}.span`, `does not cover *${addr}`);
      return;
    }
  }
  if (Object.hasOwn(op, 'compound')) {
    checkCompoundRead(op, step, previous, storage, where);
  } else if (['read', 'addr', 'deref', 'eval', 'convert'].includes(kind)) {
    const span = checkSpan(op.span, previous.pane, `${where}.span`);
    const replaced = replacement(previous.pane, step.pane, span, where);
    // Whether a sign needs parentheses is the tracer's reading of Clang's tokens.
    const expected = kind === 'deref' ? [codeName(op.target)] : [op.value, `(${op.value})`];
    check(
      expected.includes(replaced),
      where,
      `the replacement ${pyRepr(replaced)} is not ${expected.map(pyRepr).join(' or ')}`
    );
    if (Object.hasOwn(op, 'scaling')) checkScaling(op.scaling, previous.pane, span, `${where}.scaling`);
    if (kind === 'convert') {
      check(convertedFrom(previous, span) === op.from, `${where}.from`, 'is not the type of the converted value');
      check(
        typedAt(step, [span[0], span[0] + replaced.length]) === op.to,
        `${where}.to`,
        'is not the type of the result'
      );
    }
  } else {
    unchangedPane(op, step, previous, storage, where);
  }
  if (['read', 'addr', 'write'].includes(kind)) {
    checkMemory(op, step, previous, storage, where);
  }
}

function shallowEqualObj(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && a[k] === b[k]);
}

function checkChanges(
  step: Record<string, any>,
  previous: Record<string, any>,
  storage: StorageContext,
  where: string
): void {
  const op = step.op || {};
  let written = new Set<string>(op.kind === 'write' ? storage.cellsOf(op.name) : []);
  if (op.kind === 'write' && Object.hasOwn(op, 'pun')) {
    const start = storage.addresses[op.name];
    const end = start + op.pun.size;
    for (const v of storage.variables) {
      if (v.kind === 'int' && previous.values[v.name] !== null && v.address < end && v.address + v.size > start) {
        for (const cell of storage.cellsOf(v.name)) written.add(cell);
      }
    }
  }
  if (op.kind === 'alloc' || op.kind === 'enter') {
    const cells = op.kind === 'alloc' ? storage.paramCells(op.frame) : storage.localCells(op.frame);
    const reason =
      op.kind === 'alloc'
        ? 'an allocated frame’s parameters go from null to "?"'
        : 'a called frame’s locals go from null to "?"';
    for (const cell of cells) {
      check(previous.values[cell] === null && step.values[cell] === UNKNOWN, `${where}.values.${cell}`, reason);
    }
    written = new Set(cells);
  } else if (op.kind === 'pass') {
    written = new Set(storage.cellsOf(op.name));
  } else if (op.kind === 'return') {
    const cells = storage.frameCells(op.frame);
    written = new Set(cells);
    for (const cell of cells) {
      check(
        step.values[cell] === null,
        `${where}.values.${cell}`,
        'a returning frame’s cells become null'
      );
      check(
        !Object.hasOwn(step.targets, cell),
        `${where}.targets.${cell}`,
        'a returning frame’s targets are removed'
      );
    }
  }
  // A plain step declares only the running frame's variables: a returned frame stays null
  // until an alloc or enter brings it back.
  let declarable: Set<string> | null = null;
  const declares = (name: string): boolean => {
    declarable ??= new Set(storage.frameCells(step.frame ?? 'main'));
    return declarable.has(name);
  };
  for (const [name, value] of Object.entries(step.values)) {
    const old = previous.values[name];
    check(
      Object.is(value, old) || written.has(name) ||
        (!step.op && old === null && value === UNKNOWN && declares(name)),
      `${where}.values.${name}`,
      'only a write, or a declaration ("?"), changes a value'
    );
  }
  const targetNames = new Set([...Object.keys(step.targets), ...Object.keys(previous.targets)]);
  for (const name of targetNames) {
    const target = step.targets[name];
    // A one-past pointer already holding an address links once a variable is declared there.
    const materialized =
      previous.targets[name] === undefined &&
      target !== undefined &&
      step.values[name] === previous.values[name] &&
      storage.cellsOf(target).every(cell => previous.values[cell] === null && step.values[cell] !== null);
    check(
      target === previous.targets[name] || written.has(name) || materialized,
      `${where}.targets.${name}`,
      'only a write changes where a pointer points'
    );
  }
  check(
    step.stdout === previous.stdout || op.kind === 'print',
    `${where}.stdout`,
    'only a print changes the output'
  );
  const bound = op.kind === 'bind' ? { [op.name]: op.target } : {};
  check(
    shallowEqualObj(refs(step), { ...refs(previous), ...bound }),
    `${where}.refs`,
    'only a bind changes what a reference is bound to, and only once'
  );
}

function roundUp(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

function checkLayout(trace: unknown): asserts trace is LayoutTrace {
  checkKeys(trace, 'layout', ['format', 'kind', 'records']);
  check(trace.format === FORMAT, 'layout.format', `expected ${FORMAT}`);
  const records = trace.records;
  check(Array.isArray(records) && records.length > 0, 'layout.records', 'expected nonempty list');
  const names = new Set<string>();
  for (const record of records) {
    checkKeys(record, 'record', ['name', 'size', 'alignment', 'fields']);
    const { name } = record;
    check(typeof name === 'string' && IDENTIFIER.test(name), 'record', 'invalid name');
    check(!names.has(name), 'record', 'duplicate name');
    names.add(name);
    natural(record.size, `${name}.size`, true);
    natural(record.alignment, `${name}.alignment`, true);
    const align = record.alignment;
    check([1, 4, 8].includes(align), name, 'invalid alignment');
    const fields = record.fields;
    check(Array.isArray(fields) && fields.length > 0, name, 'expected nonempty fields');
    const seen = new Set<string>();
    let end = 0;
    for (const item of fields) {
      checkKeys(item, name, ['name', 'offset', 'size', 'kind', 'type'], ['alignment', 'count']);
      check(typeof item.name === 'string' && IDENTIFIER.test(item.name), name, 'invalid field name');
      check(!seen.has(item.name), name, 'duplicate field');
      seen.add(item.name);
      check(typeof item.type === 'string' && item.type.length > 0, name, 'invalid field type');
      check((SCALAR_KINDS as readonly string[]).includes(item.kind), name, 'invalid field kind');
      natural(item.offset, `${name}.offset`);
      natural(item.size, `${name}.size`, true);
      const { size } = item;
      const hasAlign = Object.hasOwn(item, 'alignment');
      const hasCount = Object.hasOwn(item, 'count');
      check(hasAlign === hasCount, name, 'array layout fields must specify both alignment and count');
      let fieldAlign = size;
      if (hasCount) {
        natural(item.count, `${name}.count`, true);
        check(item.count <= 64, name, 'unsupported array field length');
        natural(item.alignment, `${name}.alignment`, true);
        check(
          [1, 4, 8].includes(item.alignment) && (item.kind !== 'ptr' || item.alignment === 8),
          name,
          'unsupported field alignment'
        );
        check(size === item.alignment * item.count, name, 'array field size must equal alignment * count');
        fieldAlign = item.alignment;
      } else {
        check([1, 4, 8].includes(size) && (item.kind !== 'ptr' || size === 8), name, 'unsupported field size');
      }
      const expectedOffset = roundUp(end, fieldAlign);
      check(
        item.offset === expectedOffset,
        name,
        `field ${item.name} must start at offset ${expectedOffset}`
      );
      end = item.offset + size;
    }
    const widest = Math.max(...fields.map((item: LayoutField) => item.alignment ?? item.size));
    check(align === widest, name, `alignment must be ${widest}, the widest field`);
    const expectedSize = roundUp(end, align);
    check(
      record.size === expectedSize,
      name,
      `size must be ${expectedSize}, the last field end rounded to alignment`
    );
  }
}

function checkDecoy(trace: unknown): asserts trace is DecoyTrace {
  checkKeys(trace, 'decoy', ['format', 'kind', 'diagnostic'], ['reason']);
  check(trace.format === FORMAT, 'decoy.format', `expected ${FORMAT}`);
  if (trace.reason !== undefined) {
    check(
      trace.reason === 'ill-formed' || trace.reason === 'unsupported',
      'decoy.reason',
      "expected 'ill-formed' or 'unsupported'"
    );
  }
  check(
    typeof trace.diagnostic === 'string' && trace.diagnostic.trim().length > 0,
    'decoy.diagnostic',
    'expected nonempty string'
  );
}

export function validate(trace: unknown): asserts trace is AnyTrace {
  if (isPlainObject(trace) && trace.kind === 'layout') {
    checkLayout(trace);
    return;
  }
  if (isPlainObject(trace) && trace.kind === 'decoy') {
    checkDecoy(trace);
    return;
  }
  checkKeys(
    trace,
    'trace',
    ['format', 'source', 'variables', 'steps'],
    ['title', 'spans', 'types', 'bits', 'punning', 'integers', 'references', 'frames']
  );
  check(trace.format === FORMAT, 'trace.format', `expected ${FORMAT}`);
  const { source } = trace;
  check(
    Array.isArray(source) && source.length > 0 && source.every(line => typeof line === 'string'),
    'trace.source',
    'expected nonempty list of lines'
  );
  if (Object.hasOwn(trace, 'title')) {
    check(typeof trace.title === 'string', 'trace.title', 'expected text');
  }
  if (Object.hasOwn(trace, 'spans')) {
    check(
      Array.isArray(trace.spans) && trace.spans.length === source.length,
      'trace.spans',
      'expected one entry per source line'
    );
    for (let index = 0; index < trace.spans.length; index++) {
      const span = trace.spans[index];
      if (span !== null) {
        checkSpan(span, source[index], `trace.spans[${index}]`);
      }
    }
  }
  if (Object.hasOwn(trace, 'types')) {
    check(
      isPlainObject(trace.types) &&
        Object.keys(trace.types).length > 0 &&
        Object.entries(trace.types).every(
          ([k, v]) => typeof k === 'string' && typeof v === 'string' && v.length > 0
        ),
      'trace.types',
      'expected struct names mapped to their definitions'
    );
  }
  const frames = Object.hasOwn(trace, 'frames') ? checkFrames(trace.frames, source) : null;
  const framesById = frames ? new Map(frames.map(frame => [frame.id, frame])) : null;
  if (frames) {
    check(
      !Object.hasOwn(trace, 'references'),
      'trace.references',
      'references are not allowed with frames'
    );
    check(trace.bits !== true, 'trace.bits', 'bits are not allowed with frames');
    check(trace.punning !== true, 'trace.punning', 'punning is not allowed with frames');
  }
  const variables = trace.variables as TraceVariable[];
  const cells = checkVariables(variables, 'trace.variables', framesById);
  const aliases: Record<string, string> = trace.integers ?? {};
  const isPunning = trace.punning === true;
  if (Object.hasOwn(trace, 'integers')) {
    check(
      (trace.bits === true || isPunning) &&
        isPlainObject(aliases) &&
        Object.values(aliases).every(name => typeof name === 'string' && Object.hasOwn(INTEGERS, name)),
      'trace.integers',
      'expected builtin integer types by alias, in a bits or punning trace'
    );
  }
  if (Object.hasOwn(trace, 'bits')) {
    check(trace.bits === true, 'trace.bits', 'expected true');
    check(
      !Object.hasOwn(trace, 'references') &&
        variables.every(v => v.kind === 'int' && !v.floating && integerSpelled(v.type ?? '', aliases)?.size === v.size),
      'trace.bits',
      'expected only integer variables, each with its type'
    );
  }
  if (Object.hasOwn(trace, 'punning')) {
    check(trace.punning === true, 'trace.punning', 'expected true');
    check(!Object.hasOwn(trace, 'bits'), 'trace.punning', 'bits and punning cannot be combined');
    check(
      !Object.hasOwn(trace, 'references') &&
        variables.every(
          v =>
            (v.kind === 'int' && !v.floating && integerSpelled(v.type ?? '', aliases)?.size === v.size) ||
            (v.kind === 'ptr' && typeof v.type === 'string' && v.type.length > 0)
        ),
      'trace.punning',
      'expected only typed integer and pointer variables'
    );
  }
  const references = Object.hasOwn(trace, 'references')
    ? checkReferences(trace.references, variables, 'trace.references')
    : new Set<string>();
  const refCells = new Set<string>(
    frames
      ? variables.filter(v => (v as ScalarVariable).ref === true).map(v => variableKey(v))
      : []
  );
  const storage: StorageContext = {
    variables,
    cells,
    addresses: addresses(variables),
    sizes: sizes(variables),
    references,
    refCells,
    frames: framesById,
    punning: isPunning,
    aliases,
    punMem: isPunning ? new Map<number, ByteValue>() : null,
    cellsOf(name: string) {
      return cellsOf(variables, name);
    },
    frameCells(frame: string) {
      return frameCells(variables, frame);
    },
    paramCells(frame: string) {
      return paramCells(variables, frame);
    },
    localCells(frame: string) {
      return localCells(variables, frame);
    },
  };
  const state: FrameState | null = frames
    ? {
        frames,
        byId: framesById!,
        live: new Set(['main']),
        pending: null,
        pendingEnter: null,
        passed: new Set(),
        next: 1,
      }
    : null;
  const { steps } = trace;
  check(Array.isArray(steps) && steps.length > 0, 'trace.steps', 'expected a nonempty list');
  const sortedCellNames = Object.keys(cells).sort();
  let previous: Record<string, any> | null = null;
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    const where = `trace.steps[${index}]`;
    const optional = ['expr', 'refs', 'types'];
    if (frames) optional.push('frame', 'stack');
    checkKeys(
      step,
      where,
      ['line', 'pane', 'values', 'targets', 'stdout', 'hold', 'op'],
      optional
    );
    check(
      Number.isInteger(step.line) && typeof step.line === 'number' && 0 <= step.line && step.line < source.length,
      `${where}.line`,
      'not a source line'
    );
    check(typeof step.pane === 'string', `${where}.pane`, 'expected text');
    let activeId = 'main';
    if (frames) {
      if (Object.hasOwn(step, 'frame')) {
        check(
          typeof step.frame === 'string' && step.frame !== 'main' && state!.byId.has(step.frame),
          `${where}.frame`,
          'must name a call frame'
        );
        activeId = step.frame;
      }
      if (Object.hasOwn(step, 'stack')) {
        check(
          Array.isArray(step.stack) && step.stack.length > 0,
          `${where}.stack`,
          'expected a nonempty list'
        );
        for (let depth = 0; depth < step.stack.length; depth++) {
          const item = step.stack[depth];
          const at = `${where}.stack[${depth}]`;
          checkKeys(item, at, ['frame', 'line', 'pane', 'call']);
          check(
            typeof item.frame === 'string' && state!.byId.has(item.frame),
            `${at}.frame`,
            `unknown frame ${pyRepr(item.frame)}`
          );
          check(
            Number.isInteger(item.line) &&
              typeof item.line === 'number' &&
              0 <= item.line &&
              item.line < source.length,
            `${at}.line`,
            'not a source line'
          );
          check(typeof item.pane === 'string', `${at}.pane`, 'expected text');
          checkSpan(item.call, item.pane, `${at}.call`);
        }
      }
    }
    const activeFrame = frames ? state!.byId.get(activeId)! : null;
    const lineFrame = frames
      ? step.op?.kind === 'call' && previous !== null
        ? state!.byId.get(previous.frame ?? 'main')!
        : activeFrame!
      : null;
    if (frames) {
      check(
        lineFrame!.line <= step.line && step.line <= lineFrame!.end,
        `${where}.line`,
        `not in ${lineFrame!.id} between its header and closing brace`
      );
      if (step.line === lineFrame!.end) {
        const implicit = lineFrame!.id === 'main' ? 'return 0' : 'return';
        check(step.pane === implicit, `${where}.pane`, `the implicit return is ${pyRepr(implicit)}`);
        check(
          step.op === null || step.op.kind === 'enter',
          `${where}.op`,
          'only an enter may step onto the implicit return'
        );
      }
    }
    if (step.expr !== undefined && step.expr !== null) {
      checkSpan(step.expr, step.pane, `${where}.expr`, true);
    }
    if (Object.hasOwn(step, 'types')) {
      checkTypes(step, `${where}.types`);
    }
    check(
      isPlainObject(step.values) &&
        arraysEqual(Object.keys(step.values).sort(), sortedCellNames),
      `${where}.values`,
      `expected exactly ${pyListRepr(sortedCellNames)}`
    );
    for (const [name, value] of Object.entries(step.values)) {
      checkValue(value, storage.cells[name], aliases, `${where}.values.${name}`, isPunning);
    }
    check(isPlainObject(step.targets), `${where}.targets`, 'expected an object');
    checkPointers(step, storage, where);
    check(typeof step.stdout === 'string', `${where}.stdout`, 'expected text');
    check(
      typeof step.hold === 'number' && !Number.isNaN(step.hold) && step.hold >= 0,
      `${where}.hold`,
      'expected seconds'
    );
    const stepRefs = refs(step);
    check(
      isPlainObject(stepRefs) &&
        Object.entries(stepRefs).every(
          ([name, target]) => references.has(name) && Object.hasOwn(storage.addresses, target)
        ),
      `${where}.refs`,
      'expected references mapped to variables'
    );
    if (previous === null) {
      if (frames) {
        check(!Object.hasOwn(step, 'frame'), `${where}.frame`, 'the trace starts in main');
        check(!Object.hasOwn(step, 'stack'), `${where}.stack`, 'the trace starts with an empty stack');
      }
      check(
        step.op === null && Object.keys(stepRefs).length === 0,
        `${where}.op`,
        'the first step has no operation and no bound reference'
      );
    } else {
      const wasPending = frames ? state!.pending !== null : false;
      const wasEntering = frames ? state!.pendingEnter !== null : false;
      if (step.op !== null) {
        checkOperation(step.op, step, previous, storage, `${where}.op`, state);
      }
      if (frames) {
        const kind = step.op?.kind;
        if (wasEntering) {
          check(kind === 'enter', `${where}.op`, 'enter follows its call');
        } else if (wasPending) {
          check(
            kind === 'pass' || kind === 'call',
            `${where}.op`,
            'call follows the last pass'
          );
        }
        if (kind !== 'call' && kind !== 'return') {
          check(
            (step.frame ?? 'main') === (previous.frame ?? 'main'),
            `${where}.frame`,
            `a ${kind ?? 'statement'} does not change the frame`
          );
          check(
            deepEqual(step.stack ?? [], previous.stack ?? []),
            `${where}.stack`,
            `a ${kind ?? 'statement'} does not change the stack`
          );
        }
      }
      checkChanges(step, previous, storage, where);
    }
    if (trace.bits) {
      checkBitsStep(step as TraceStep, previous as TraceStep | null, aliases, where);
    }
    updatePunningMem(step, previous, storage);
    check(
      index === steps.length - 1 || step.op?.kind !== 'clash',
      `${where}.op`,
      'nothing runs after a statement that does not compile'
    );
    previous = step;
  }
  if (frames) {
    check(state!.next === frames.length, 'trace.frames', 'not every frame is allocated');
    check(state!.pending === null, 'trace.frames', 'the last allocated frame is not called');
    check(state!.pendingEnter === null, 'trace.steps', 'the last called frame is not entered');
    check(
      state!.live.size === 1 && state!.live.has('main'),
      'trace.steps',
      'the trace ends with a live call frame'
    );
    check(
      (previous!.frame ?? 'main') === 'main' && (previous!.stack ?? []).length === 0,
      'trace.steps',
      'the trace ends in main with an empty stack'
    );
  }
}

/**
 * The retained bits in the source and destination must agree for the player to draw them:
 * it draws the operand's bits and labels them with the result.
 */
function checkBitsStep(
  step: TraceStep,
  previous: TraceStep | null,
  aliases: Record<string, string>,
  where: string
): void {
  check(
    (step.types ?? []).every(part => integerSpelled(part.type, aliases) !== null),
    `${where}.types`,
    'expected integer types in a bits trace'
  );
  const { op } = step;
  if (op?.kind !== 'convert') return;
  const from = integerSpelled(op.from, aliases);
  const to = integerSpelled(op.to, aliases);
  const value = integerLiteral(op.value);
  check(
    from !== null && to !== null && value !== null,
    `${where}.op`,
    'expected an integer value converted between integer types in a bits trace'
  );
  const operand = previous && convertOperand(previous, op);
  check(
    operand !== null && from!.holds(operand) && to!.wrap(operand) === value,
    `${where}.op.value`,
    'the conversion must preserve the retained bits'
  );
}

/** The value a conversion converts: its typed part of type `from` in the previous pane. */
export function convertOperand(previous: TraceStep, op: ConvertOperation): bigint | null {
  const part = previous.types?.find(
    t => !t.slot && t.type === op.from && t.span[0] >= op.span[0] && t.span[1] <= op.span[1]
  );
  // A value apart from the sign before it stands in parentheses: `-(-2)`.
  return integerLiteral(previous.pane.slice(...(part?.span ?? op.span)).replace(/^\((.*)\)$/, '$1'));
}

// Hand-written traces --------------------------------------------------------------------------

export function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

/**
 * `text` as it stands after `before`: in parentheses where its sign would join the operator
 * before it into another token, as `8-(-2)` rather than `8--2`.
 */
export function separated(before: string, text: string): string {
  const sign = before.at(-1);
  return (sign === '-' || sign === '+') && text.startsWith(sign) ? `(${text})` : text;
}

export class Builder {
  source: string[];
  variables: TraceVariable[];
  title: string | null;
  frames: TraceFrame[] | null;
  cells: Record<string, ScalarVariable | ScalarField>;
  values: Record<string, StoredCellValue>;
  targets: Record<string, string>;
  steps: TraceStep[];
  pane: string;
  line: number;
  stdout: string;
  carry: string | ['address', string] | null;
  frame: string | null;
  stack: Suspended[];
  pending: string | null;

  constructor(
    source: string[],
    variables: TraceVariable[],
    title: string | null = null,
    frames: TraceFrame[] | null = null
  ) {
    this.source = source;
    this.variables = variables;
    this.title = title;
    this.frames = frames;
    this.cells = leaves(variables);
    this.values = Object.fromEntries(Object.keys(this.cells).map(name => [name, null]));
    this.targets = {};
    this.steps = [];
    this.pane = '';
    this.line = 0;
    this.stdout = '';
    this.carry = null;
    this.frame = null;
    this.stack = [];
    this.pending = null;
  }

  _add(op: TraceOperation | null = null, hold = 1.0): void {
    this.steps.push({
      line: this.line,
      pane: this.pane,
      values: { ...this.values },
      targets: { ...this.targets },
      op,
      stdout: this.stdout,
      hold,
      ...(this.frame ? { frame: this.frame } : {}),
      ...(this.stack.length
        ? { stack: this.stack.map(item => ({ ...item, call: [...item.call] as Span })) }
        : {}),
    });
  }

  _value(name: string): string {
    if (Object.hasOwn(this.values, name)) {
      return String(this.values[name]);
    }
    return `{${cellsOf(this.variables, name).map(cell => String(this.values[cell])).join(', ')}}`;
  }

  _frame(frameId: string): TraceFrame {
    const frame = this.frames?.find(item => item.id === frameId);
    if (!frame) {
      throw new Error(`unknown frame ${pyRepr(frameId)}`);
    }
    return frame;
  }

  _find(token: string): number {
    if (token === '') {
      throw new Error(`an empty token is not in ${pyRepr(this.pane)}`);
    }
    let pattern = escapeRegExp(token);
    if (isWordChar(token[0])) {
      pattern = '(?<![\\w.>])' + pattern;
    }
    if (isWordChar(token[token.length - 1])) {
      pattern += '(?![\\w.])';
    }
    const regex = new RegExp(pattern, 'g');
    const matches: number[] = [];
    for (let match = regex.exec(this.pane); match !== null; match = regex.exec(this.pane)) {
      matches.push(match.index);
    }
    if (matches.length === 0) {
      throw new Error(`${pyRepr(token)} is not in ${pyRepr(this.pane)}`);
    }
    const equals = this.pane.lastIndexOf('= ');
    const threshold = equals === -1 ? 0 : equals + 2;
    return matches.find(index => index >= threshold) ?? matches[0];
  }

  _span(token: string): Span {
    const start = this._find(token);
    return [start, start + token.length];
  }

  _replace(token: string, newText: string): Span {
    const start = this._find(token);
    const text = separated(this.pane.slice(0, start), newText);
    this.pane = this.pane.slice(0, start) + text + this.pane.slice(start + token.length);
    return [start, start + token.length];
  }

  _pane(line: number, pane: string | null = null): string {
    const stripped = this.source[line].trim().replace(/;+$/, '');
    return pane ?? stripped.replace(/(\w)\s*\{\s*(.*?)\s*\}$/, '$1 = $2');
  }

  statement(line: number, pane: string | null = null): this {
    this.line = line;
    this.pane = this._pane(line, pane);
    this._add();
    return this;
  }

  declare(name: string): this {
    for (const cell of cellsOf(this.variables, name)) {
      this.values[cell] = UNKNOWN;
    }
    this.steps[this.steps.length - 1].values = { ...this.values };
    return this;
  }

  read(name: string, token: string | null = null): this {
    return this._read(name, this._value(name), token, {});
  }

  /** A read of `name` before anything wrote it, getting `value`: what memory still held, or `?`. */
  readIndeterminate(name: string, value: string, token: string | null = null): this {
    return this._read(name, value, token, { indeterminate: true });
  }

  _read(name: string, value: string, token: string | null, extra: { indeterminate?: true }): this {
    const span = this._replace(token ?? codeName(name), value);
    this._carry(span, name);
    this._add({ kind: 'read', name, value, span, ...extra });
    return this;
  }

  _carry(span: Span, source: string | ['address', string] | null): void {
    const idx = this.pane.lastIndexOf('= ');
    const threshold = idx + (idx !== -1 ? 2 : 0);
    if (span[0] >= threshold) {
      this.carry = source;
    }
  }

  address(name: string): this {
    const value = String(this._address(name));
    const span = this._replace('&' + codeName(name), value);
    this._carry(span, ['address', name]);
    this._add({ kind: 'addr', name, value, span });
    return this;
  }

  _address(name: string): number {
    return addresses(this.variables)[name];
  }

  /** `token` becomes `target`, through the pointer `via`, or a computed address without it. */
  deref(token: string, target: string, via: string | null, outside = false): this {
    const span = this._replace(token, codeName(target));
    this._carry(span, null);
    this._add({
      kind: 'deref', target, ...(via !== null ? { via } : {}), span, ...(outside ? { outside: true as const } : {}),
    });
    return this;
  }

  evaluate(token: string, value: number | string, scaling?: Scaling, target?: string | null): this {
    const str = String(value);
    const span = this._replace(token, str);
    if (target !== undefined) {
      this._carry(span, target === null ? null : ['address', target]);
    } else if (scaling && scaling.pointers.every(([ps, pe]) => span[0] <= ps && pe <= span[1])) {
      // The final step consumes the pointer operand(s) and produces a new address or a count.
      const prev = Array.isArray(this.carry)
        ? this.carry[1]
        : typeof this.carry === 'string'
          ? this.targets[this.carry]
          : undefined;
      const allAddresses = addresses(this.variables);
      const allSizes = sizes(this.variables);
      const stride = prev !== undefined ? allSizes[prev] : undefined;
      const resolved =
        scaling.pointers.length === 1 && /^-?\d+$/.test(str)
          ? (stride !== undefined
              ? Object.keys(allSizes).find(name => allAddresses[name] === Number(str) && allSizes[name] === stride)
              : undefined) ??
            Object.keys(leaves(this.variables)).find(name => allAddresses[name] === Number(str)) ??
            null
          : null;
      this._carry(span, resolved === null ? null : ['address', resolved]);
    }
    this._add({ kind: 'eval', value: str, span, ...(scaling ? { scaling } : {}) });
    return this;
  }

  alias(name: string, target: string, token: string | null = null): this {
    const span = this._replace(token ?? codeName(name), codeName(target));
    this.carry = null;
    this._add({ kind: 'alias', name, target, span });
    return this;
  }

  alloc(frameId: string): this {
    this._frame(frameId);
    if (this.pending !== null) {
      throw new Error(`${pyRepr(this.pending)} is not called yet`);
    }
    this.pending = frameId;
    for (const cell of paramCells(this.variables, frameId)) {
      this.values[cell] = UNKNOWN;
      delete this.targets[cell];
    }
    this.carry = null;
    this._add({ kind: 'alloc', frame: frameId });
    return this;
  }

  pass(name: string, value: string, token: string | null = null, target: string | null = null): this {
    if (this.pending === null) {
      throw new Error('no allocated frame to pass an argument to');
    }
    const parameter = this.variables.find(variable => variableKey(variable) === name);
    if (!parameter) {
      throw new Error(`unknown variable ${pyRepr(name)}`);
    }
    const span = this._replace(token ?? value, value);
    if ('ref' in parameter && parameter.ref) {
      if (target === null) {
        throw new Error(`the reference ${name} needs its target`);
      }
      this.values[name] = this._address(target);
      this.targets[name] = target;
    } else if (target !== null) {
      if (parameter.kind !== 'ptr') {
        throw new Error(`${name} is not a pointer`);
      }
      this.values[name] = this._address(target);
      this.targets[name] = target;
    } else {
      this._assign(name, value);
    }
    this.carry = null;
    this._add({ kind: 'pass', name, value, span, ...(target !== null ? { target } : {}) });
    return this;
  }

  call(frameId: string, token: string): this {
    const frame = this._frame(frameId);
    const span = this._span(token);
    this.stack.push({
      frame: this.frame ?? 'main',
      line: this.line,
      pane: this.pane,
      call: span,
    });
    this.frame = frameId === 'main' ? null : frame.id;
    this.pane = '';
    this.carry = null;
    this._add({ kind: 'call', frame: frameId, span });
    this.pending = null;
    return this;
  }

  enter(frameId: string, line: number, pane: string | null = null): this {
    const frame = this._frame(frameId);
    this.line = line;
    this.pane = pane ?? (line === frame.end ? 'return' : this._pane(line));
    for (const cell of localCells(this.variables, frameId)) {
      this.values[cell] = UNKNOWN;
      delete this.targets[cell];
    }
    this.carry = null;
    this._add({ kind: 'enter', frame: frameId });
    return this;
  }

  /** `frameId` returns `value`; a returned pointer names its pointee as `target`. */
  ret(frameId: string, value: string | null = null, target: string | null = null): this {
    if (this.stack.length === 0) {
      throw new Error('no caller to return to');
    }
    const top = this.stack.pop()!;
    for (const cell of frameCells(this.variables, frameId)) {
      this.values[cell] = null;
      delete this.targets[cell];
    }
    this.frame = top.frame === 'main' ? null : top.frame;
    this.line = top.line;
    const before = top.pane.slice(0, top.call[0]);
    this.pane =
      value === null
        ? top.pane
        : before + separated(before, value) + top.pane.slice(top.call[1]);
    this.carry = target === null ? null : ['address', target];
    this._add({ kind: 'return', frame: frameId, ...(value !== null ? { value } : {}) });
    return this;
  }

  implicitReturn(frameId: string): this {
    const frame = this._frame(frameId);
    this.line = frame.end;
    this.pane = frameId === 'main' ? 'return 0' : 'return';
    this.carry = null;
    this._add();
    return this;
  }

  _assign(name: string, text: string): void {
    const values = text.startsWith('{')
      ? text.replace(/^[{}]+|[{}]+$/g, '').split(', ')
      : [text];
    const cells = cellsOf(this.variables, name);
    for (let i = 0; i < cells.length; i++) {
      const value = values[i];
      this.values[cells[i]] =
        value === 'nullptr'
          ? 0
          : /^-?\d+$/.test(value)
            ? Number.parseInt(value, 10)
            : (value as typeof UNKNOWN);
      delete this.targets[cells[i]];
    }
  }

  write(name: string, hold = 1.2): this {
    const start = this.pane.lastIndexOf('= ') + 2;
    const text = this.pane.slice(start);
    const cells = cellsOf(this.variables, name);
    const sources: (string | null)[] =
      typeof this.carry === 'string'
        ? cellsOf(this.variables, this.carry)
        : Array(cells.length).fill(null);
    const sourceTargets: (string | null)[] = sources.map(source =>
      source !== null && Object.hasOwn(this.targets, source) ? this.targets[source] : null
    );
    this._assign(name, text);
    for (let i = 0; i < cells.length; i++) {
      const sourceTarget = sourceTargets[i];
      if (Array.isArray(this.carry)) {
        this.targets[cells[i]] = this.carry[1];
      } else if (sourceTarget !== null) {
        this.targets[cells[i]] = sourceTarget;
      }
    }
    this.carry = null;
    const destination = codeName(name);
    const targetMatch = new RegExp(
      `(?<![\\w.])${escapeRegExp(destination)}(?=\\s*=)`
    ).exec(this.pane)!;
    const target = targetMatch.index;
    this._add(
      {
        kind: 'write',
        name,
        value: text,
        span: [start, this.pane.length],
        destination: [target, target + destination.length],
      },
      hold
    );
    return this;
  }

  print(name: string, hold = 1.2): this {
    this.read(name);
    const value = this._value(name);
    const start = this.pane.indexOf('<< ') + 3;
    const rest = this.pane.slice(start + value.length);
    const trailing = rest.indexOf('<<');
    const suffix = trailing === -1 ? null : whitespaceOutput(rest.slice(trailing + 2).trim());
    this.stdout += value + (suffix ?? '');
    this._add({ kind: 'print', value, span: [start, start + value.length] }, hold);
    return this;
  }

  build(): ExecutionTrace {
    this.steps[this.steps.length - 1].hold = 3;
    const trace: ExecutionTrace = {
      format: FORMAT,
      source: this.source,
      variables: this.variables,
      steps: this.steps,
    };
    if (this.title) {
      trace.title = this.title;
    }
    if (this.frames) {
      trace.frames = this.frames;
    }
    validate(trace);
    return trace;
  }
}
