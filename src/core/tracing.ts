// Compiler-backed execution traces of flat integer, pointer and aggregate struct examples (isomorphic core).
//
// Clang supplies syntax, types, numeric values and record layouts via `CompilerFrontend`.
// The AST visitor picks reductions and names memory locations. Clang checks the resulting
// snapshots by replaying the traced statements in a constant expression.

import { type ArrayType, arrayType, cArrayType, codeName, elementLabel, operatorName, resolveArrayAliases } from './arrays.ts';
import {
  DIFFERENCE_TYPE,
  type Position,
  type ScaleStep,
  addressOf,
  differenceSteps,
  distance,
  moved,
  pointedCell,
  positionOf,
  sumSteps,
} from './pointer_arithmetic.ts';
import { type ByteValue, encodeBytes, formatByteSlice } from './bytes.ts';
import { type AstNode, type CompilerFrontend, IllFormed, NeedsFlag, Unsupported } from './errors.ts';
import { ClangNumbers, drawnInteger, numberOperand, numberSpelling, verifyReplay, type ReplayStep } from './constants.ts';
import { isTracedOperator, needsGroup, openCompound } from './compound.ts';
import { type Silenced, SourceFile, arrayHeader, bounds } from './source.ts';
import { INTEGERS, Integer, bareSpelling, integerName, integerSpelled } from './integers.ts';
import type { Flags } from './settings.ts';
import {
  type Record as RecordInfo,
  type RecordFieldInfo,
  canonicalType,
  displayed,
  displayedType,
  layoutsFromFrontend,
  recordName,
  typeSpelling,
} from './records.ts';
import { spellTypes } from './spelling.ts';
import { displayNumber, formatFloat } from './floats.ts';
import {
  type ExecutionTrace,
  FORMAT,
  FormatError,
  type PunningAccess,
  type Span,
  type StoredCellValue,
  type Suspended,
  type TypedPart,
  type TraceField,
  type TraceReference,
  type TraceStep,
  type TraceVariable,
  type ClashOperation,
  type TraceOperation,
  UNKNOWN,
  addresses as storageAddresses,
  sizes as storageSizes,
  field as traceField,
  leaves,
  reference as traceReference,
  scalar,
  struct,
  structField,
  validate,
  whitespaceOutput,
  separated,
  withoutNestedNames,
} from './trace_format.ts';

export { INTEGERS, Integer } from './integers.ts';

export { IllFormed, NeedsFlag, Unsupported };

export const hooks = {
  /** Apply a statement to the rendered state. */
  after: (statement: Statement, state: State): State => storeResult(statement, state),
};

const FIRST_ADDRESS = 64;
const POINTER_SIZE = 8;
const MAX_STATEMENTS = 20;
const MAX_VARIABLES = 8;

class NothingPastEnd extends Unsupported {
  constructor() {
    super('dereferencing a pointer past the end of an array is undefined, and nothing is there');
  }
}
// Values -----------------------------------------------------------------------------------

const FLOATINGS: Readonly<Record<string, { size: number }>> = Object.freeze({
  float: Object.freeze({ size: 4 }),
  double: Object.freeze({ size: 8 }),
});

function floatNamed(spelling: string, records: unknown = {}): { size: number } | null {
  const bare = spelling.replace(/^const /, '').replace(/^std::/, '');
  if (hasRecord(records, bare)) return null;
  return Object.hasOwn(FLOATINGS, bare) ? FLOATINGS[bare] : null;
}

function floatType(node: AstNode | null | undefined, records: unknown = {}): { size: number } | null {
  return floatNamed(canonicalType(node), records);
}

export class Pointer {
  target: string | null;
  /** How many elements past `target` it points: 1 one past the end of an array. */
  ahead: number;

  constructor(target: string | null = null, ahead = 0) {
    if (!Number.isInteger(ahead) || ahead < 0 || (target === null && ahead !== 0)) {
      throw new RangeError(`invalid pointer offset ${ahead} for target ${String(target)}`);
    }
    this.target = target;
    this.ahead = ahead;
    Object.freeze(this);
  }
}

/** An integer value read from memory containing at least one indeterminate (`?`) byte. */
export class PoisonedValue {
  readonly bytes: readonly ByteValue[];
  readonly text: string;

  constructor(bytes: readonly ByteValue[], text: string) {
    this.bytes = Object.freeze([...bytes]);
    this.text = text;
    Object.freeze(this);
  }
}

interface PunningVarSpec {
  name: string;
  address: number;
  size: number;
  pointer: boolean;
  signed: boolean;
}

/** Little-endian byte-level memory used while tracing `punning` snippets. */
class PunningMemory {
  readonly addresses: Record<string, number> = {};
  private readonly specs = new Map<string, PunningVarSpec>();
  private readonly mem = new Map<number, ByteValue>();
  private readonly live = new Set<string>();
  private readonly endianTainted = new Set<string>();

  constructor(specs: readonly PunningVarSpec[]) {
    for (const spec of specs) {
      this.specs.set(spec.name, spec);
      this.addresses[spec.name] = spec.address;
    }
  }

  isEndianTainted(name: string): boolean {
    return this.endianTainted.has(name);
  }

  private byteAt(addr: number): ByteValue {
    return this.mem.has(addr) ? this.mem.get(addr)! : '?';
  }

  writeVar(name: string, value: Value, tainted = false): void {
    const spec = this.specs.get(name);
    if (!spec) return;
    this.live.add(name);
    if (tainted || (value instanceof PoisonedValue && value.bytes.some(b => typeof b === 'number'))) {
      this.endianTainted.add(name);
    } else {
      this.endianTainted.delete(name);
    }
    if (value === null) {
      for (let k = 0; k < spec.size; k++) this.mem.set(spec.address + k, '?');
      return;
    }
    if (value instanceof PoisonedValue) {
      for (let k = 0; k < spec.size; k++) {
        this.mem.set(spec.address + k, value.bytes[k] ?? '?');
      }
      return;
    }
    const raw =
      value instanceof Pointer
        ? (value.target ? this.addresses[value.target] : 0)
        : typeof value === 'number'
          ? value
          : null;
    if (raw === null) return;
    const encoded = encodeBytes(raw, spec.size, true);
    for (let k = 0; k < spec.size; k++) {
      this.mem.set(spec.address + k, encoded[k]);
    }
  }

  readVar(name: string): PoisonedValue | null {
    const spec = this.specs.get(name);
    if (!spec) return null;
    const slice: ByteValue[] = [];
    for (let k = 0; k < spec.size; k++) {
      slice.push(this.byteAt(spec.address + k));
    }
    const decoded = formatByteSlice(slice, spec.signed, true);
    return decoded?.poisoned ? new PoisonedValue(slice, decoded.text) : null;
  }

  readPun(targetName: string, pun: PunningAccess, signed: boolean): Value {
    const target = this.specs.get(targetName);
    if (!target) throw new Unsupported(`unknown target ${targetName}`);
    const slice: ByteValue[] = [];
    for (let k = 0; k < pun.size; k++) {
      slice.push(this.byteAt(target.address + k));
    }
    const decoded = formatByteSlice(slice, signed, true)!;
    if (decoded.poisoned) return new PoisonedValue(slice, decoded.text);
    if (decoded.numeric === null) {
      throw new Unsupported('integer value exceeds the player safe range');
    }
    return drawnInteger(BigInt(decoded.numeric));
  }

  writePun(targetName: string, pun: PunningAccess, value: number, state: State): State {
    const target = this.specs.get(targetName);
    if (!target) throw new Unsupported(`unknown target ${targetName}`);
    const encoded = encodeBytes(value, pun.size, true);
    const start = target.address;
    const end = start + pun.size;
    for (let k = 0; k < pun.size; k++) {
      this.mem.set(start + k, encoded[k]);
    }
    const next: State = { ...state };
    for (const spec of this.specs.values()) {
      if (!this.live.has(spec.name)) continue;
      if (spec.address >= end || spec.address + spec.size <= start) continue;
      if (spec.pointer) {
        throw new Unsupported(`overwriting pointer ${spec.name} through a punned write is outside this category`);
      }
      this.endianTainted.add(spec.name);
      const slice: ByteValue[] = [];
      for (let k = 0; k < spec.size; k++) slice.push(this.byteAt(spec.address + k));
      const decoded = formatByteSlice(slice, spec.signed, true);
      if (!decoded) continue;
      if (decoded.poisoned) {
        next[spec.name] = new PoisonedValue(slice, decoded.text);
      } else if (decoded.numeric === null) {
        throw new Unsupported('integer value exceeds the player safe range');
      } else {
        next[spec.name] = drawnInteger(BigInt(decoded.numeric));
      }
    }
    return next;
  }
}

/** An operation before the pane says where it happens. */
type Unplaced<T> = T extends unknown ? Omit<T, 'span'> : never;

/** A struct's value: its fields' values by name. */
export interface StructValue {
  [field: string]: Value;
}

/** What a variable or field holds: an integer, a pointer, a struct, poisoned bytes, or null until initialized. */
export type Value = number | Pointer | StructValue | PoisonedValue | null;

/** Every variable's value by name, between two statements. */
export type State = Record<string, Value>;

/** The pointer a value must be where the types say it is one. */
function asPointer(value: Value): Pointer {
  if (!(value instanceof Pointer)) throw new Error('expected a pointer value');
  return value;
}

/** A field of a value the types say is a struct. */
function fieldOf(value: Value, field: string): Value {
  if (!isPlainObject(value)) throw new Error(`expected a struct value with the field ${field}`);
  return value[field];
}

function isPlainObject(value: unknown): value is StructValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Pointer) &&
    !(value instanceof PoisonedValue)
  );
}

/** The integer type a spelling names, unless the snippet has a struct of that name. */
function integerNamed(spelling: string, records: unknown = {}): Integer | null {
  if (hasRecord(records, spelling.replace(/^const /, '').replace(/^std::/, ''))) return null;
  return integerSpelled(spelling);
}

/** The integer type of an expression or declaration, behind any alias (`uint8_t`). */
function integerType(node: AstNode | null | undefined, records: unknown = {}): Integer | null {
  return integerNamed(canonicalType(node), records);
}

function hasRecord(records: unknown, name: string): boolean {
  if (!records) return false;
  if (Array.isArray(records) || records instanceof Set) {
    return [...records].includes(name);
  }
  return Object.hasOwn(records as object, name);
}

/**
 * How a value of a type is shown: a float's byte size, `null` for an integer or a pointer, or a
 * record's name (none for an array) and the shape of each of its fields.
 */
export type Shape = number | null | RecordShape;
type RecordShape = { readonly record: string | null; readonly fields: { readonly [field: string]: Shape } };

function recordShape(record: RecordInfo, records: unknown): RecordShape {
  return {
    record: arrayType(record.name) ? null : record.name,
    fields: Object.fromEntries(
      record.fields.map(field => {
        const nested = field.kind === 'struct' && field.type ? getRecord(records, field.type) : undefined;
        return [field.name, nested ? recordShape(nested, records) : field.floating ? field.size : null];
      })
    ),
  };
}

function shapeOf(node: AstNode | null | undefined, records: unknown): Shape {
  // A call of a function that returns nothing.
  if (typeSpelling(node) === 'void') return null;
  const float = floatType(node, records);
  if (float) return float.size;
  const record = pointerDepth(node, records) ? undefined : getRecord(records, recordName(node));
  return record ? recordShape(record, records) : null;
}

function getRecord(records: unknown, name: string): RecordInfo | undefined {
  if (!records || Array.isArray(records) || records instanceof Set) return undefined;
  const map = records as Record<string, RecordInfo>;
  return Object.hasOwn(map, name) ? map[name] : undefined;
}

/** How many pointer levels lie over an integer, float, void or a supported struct. */
export function pointerDepth(node: AstNode | null | undefined, records: unknown = {}): number {
  const qualified = typeSpelling(node);
  const intMatch = /^(const )?([\w: ]+?)(?: (\*+))?$/.exec(canonicalType(node));
  if (
    intMatch &&
    (integerNamed(intMatch[2], records) ||
      floatNamed(intMatch[2], records) ||
      (intMatch[2] === 'void' && Boolean(intMatch[3]))) &&
    !(intMatch[1] && intMatch[3])
  ) {
    return (intMatch[3] || '').length;
  }
  const recordType = recordName(node);
  if (hasRecord(records, recordType)) {
    return 0;
  }
  const pointerType = canonicalType(node).replace(/^struct /, '');
  const recPtrMatch = /^(\w+|(?:std::)?array<.+>) (\*+)$/.exec(pointerType);
  if (recPtrMatch && (hasRecord(records, recPtrMatch[1]) || arrayType(recPtrMatch[1]))) {
    return recPtrMatch[2].length;
  }
  if (qualified.includes('&')) {
    throw new Unsupported('references are not supported');
  }
  if (qualified.includes('[')) {
    throw new Unsupported(`only one-dimensional arrays of numbers, pointers or structs are supported, not ${qualified}`);
  }
  if (qualified.includes('*')) {
    throw new Unsupported(`only pointers to integers are supported, not ${qualified}`);
  }
  throw new Unsupported(`only integer and pointer values are supported, not ${qualified || 'this type'}`);
}

// Source display ---------------------------------------------------------------------------

export { arrayHeader, bounds };

function dedent(text: string): string {
  const lines = text.split('\n');
  let margin: string | null = null;
  for (const line of lines) {
    const stripped = line.replace(/^[ \t]+/, '');
    if (!stripped) continue;
    const indent = line.slice(0, line.length - stripped.length);
    if (margin === null) {
      margin = indent;
    } else if (indent.startsWith(margin)) {
      // margin is prefix
    } else if (margin.startsWith(indent)) {
      margin = indent;
    } else {
      let i = 0;
      while (i < margin.length && i < indent.length && margin[i] === indent[i]) i++;
      margin = margin.slice(0, i);
    }
  }
  if (!margin) return text;
  return lines
    .map(line => (line.startsWith(margin!) ? line.slice(margin!.length) : line.replace(/^[ \t]+$/, '')))
    .join('\n');
}

// Evaluation -------------------------------------------------------------------------------

/**
 * One rewrite of the pane: the part at `span`, which indexes the statement's original pane,
 * becomes a value of `type`; inner reductions come first.
 * - `read`: the value of `name`; a struct value that has a type on its own keeps it in front,
 *   and `record` names it. With `compound`, it is the left operand of `a += b` read as it opens
 *   into `a = 5 + b`: the read replaces the hidden copy of `a`, and the operator shows it.
 * - `addr`: the address of `name`.
 * - `deref`: the name of the variable that the pointer `name` points to (`value`, when known).
 * - `alias`: what the reference `name` is bound to, `spelling`.
 * - `eval`: `value`, with `record` as for `read`.
 * - `convert`: a value of the type `source` becomes the `value` it has in `type`, even when it
 *   reads the same.
 * - `call`: a function runs, `activation`, with `args` passed, and its call becomes `value`;
 *   memory is `after` once it has returned.
 */
export type Reduction = { readonly span: Span; readonly type: string; readonly shape: Shape } & (
  | {
      readonly kind: 'read';
      readonly name: string;
      readonly record: string | null;
      readonly compound?: string;
      readonly grouped?: boolean;
      readonly pun?: PunningAccess;
      readonly readValue?: Value;
      readonly indeterminate?: true;
    }
  | { readonly kind: 'addr'; readonly name: string }
  | {
      readonly kind: 'deref';
      // The pointer variable, or none for a computed address.
      readonly name: string | null;
      readonly value: Pointer | null;
      readonly pun?: PunningAccess;
      readonly outside?: true;
    }
  | { readonly kind: 'alias'; readonly name: string; readonly target: string }
  | { readonly kind: 'select'; readonly name: string }
  | { readonly kind: 'eval'; readonly value: Value; readonly record: string | null }
  | {
      // Pointer arithmetic, scaled a step at a time: `p + n` with the offset at `offset`, or
      // `p - q` without one; the pointer operands of type `pointerType` at `pointers`.
      readonly kind: 'scale';
      readonly value: Pointer | number;
      readonly pointerType: string;
      readonly size: number;
      readonly bytes: number;
      readonly offset: Span | null;
      readonly pointers: readonly Span[];
    }
  | {
      readonly kind: 'convert';
      readonly value: number | Pointer | PoisonedValue;
      readonly source: string;
      // The operator whose operands' conversions this is one of, as `+` promotes in `a + a`.
      readonly operator?: Span;
    }
  | {
      readonly kind: 'call';
      readonly activation: Activation;
      readonly args: readonly Passed[];
      readonly after: State;
      readonly value: Value;
    }
);

/** A reduction's own fields, one shape per kind: the evaluator adds where it is and its type. */
type ReductionDetails = Reduction extends infer R ? (R extends unknown ? Omit<R, 'span' | 'type' | 'shape'> : never) : never;

function load(state: State, name: string, missing = false): Value {
  const [owner, ...path] = name.split('.');
  if (!missing && !Object.hasOwn(state, owner)) {
    throw new Error(`KeyError: ${owner}`);
  }
  let value = state[owner];
  for (const member of path) {
    value = fieldOf(value, member);
  }
  return value;
}

function flatten(state: State): State {
  const cells: State = {};
  for (const [name, value] of Object.entries(state)) {
    if (isPlainObject(value)) {
      const sub: State = {};
      for (const [member, item] of Object.entries(value)) {
        sub[`${name}.${member}`] = item;
      }
      Object.assign(cells, flatten(sub));
    } else {
      cells[name] = value;
    }
  }
  return cells;
}

function filled(item: RecordInfo | RecordFieldInfo, records: Record<string, RecordInfo>, zero = false): Value {
  const record: RecordInfo | null =
    item && 'fields' in item && Array.isArray(item.fields)
      ? item
      : 'kind' in item && item.kind === 'struct' && item.type
        ? records[item.type]
        : null;
  if (record) {
    const res: State = {};
    for (const inner of record.fields) {
      res[inner.name] = filled(inner, records, zero);
    }
    return res;
  }
  return !zero ? null : ('kind' in item && item.kind === 'ptr' ? new Pointer() : 0);
}

function operandIsPointer(node: AstNode | null | undefined): boolean {
  return canonicalType(node).endsWith('*');
}

/** The implicit casts that turn one number into another, as an operator converts its operands. */
const NUMBER_CASTS = ['IntegralCast', 'IntegralToFloating', 'FloatingToIntegral', 'FloatingCast'];

/** An operand as evaluated, `inner`, and the conversions the operator applies to it, innermost first. */
interface Operand {
  inner: AstNode;
  casts: AstNode[];
}

/** The right side of a compound assignment, `pending` its conversions, and the number it read. */
interface CompoundOperand {
  pending: Operand;
  read: number;
}

function operandOf(node: AstNode): Operand {
  const casts: AstNode[] = [];
  let inner = node;
  while (inner.kind === 'ImplicitCastExpr' && NUMBER_CASTS.includes(inner.castKind ?? '') && inner.inner?.length === 1) {
    casts.unshift(inner);
    inner = inner.inner[0];
  }
  if (casts.length) rejectPointerOperator(inner);
  return { inner, casts };
}

/** `p + n`, `n + p`, `p - n` or `p - q`: arithmetic that counts in elements of the pointee. */
function isPointerArithmetic(node: AstNode | null | undefined): boolean {
  return (
    node?.kind === 'BinaryOperator' &&
    (node.opcode === '+' || node.opcode === '-') &&
    (node.inner ?? []).some(operandIsPointer)
  );
}

/** A sum or difference that gives a pointer, not a count: the parentheses around it drop with it. */
function isPointerSum(node: AstNode | null | undefined): boolean {
  return isPointerArithmetic(node) && operandIsPointer(node);
}

/** A pointer difference (`p - q`), which the lessons label `ptrdiff_t` rather than Clang's `long`. */
function isPointerDifference(node: AstNode | null | undefined): boolean {
  let inner = node;
  while (inner?.kind === 'ParenExpr') inner = inner.inner?.[0];
  return isPointerArithmetic(inner) && !operandIsPointer(inner);
}

function exprDisplayedType(node: AstNode | null | undefined): string {
  return isPointerDifference(node) ? DIFFERENCE_TYPE : displayedType(node);
}

function rejectPointerOperator(node: AstNode | null | undefined): void {
  if (
    node?.kind === 'BinaryOperator' &&
    !isPointerArithmetic(node) &&
    (operandIsPointer(node) || (node.inner ?? []).some(operandIsPointer))
  ) {
    throw new Unsupported('pointer comparison is not supported');
  }
}

/** The cell a pointer points at in the memory laid out so far, if any: none past the end. */
type PointedCell = (pointer: Pointer) => string | null;

/** Follows the AST to choose and label reductions. Clang computes their numeric values. */
class Reductions {
  state: State;
  locate: (item: AstNode) => Span;
  reductions: Reduction[];
  records: Record<string, RecordInfo>;
  references: Record<string, string>;
  storageTypes: Record<string, string>;
  temporary: boolean;
  private readonly numbers: ClangNumbers;
  private readonly file: SourceFile;
  private readonly punningMem: PunningMemory | null;
  private readonly scope: Scope | null;
  private readonly pointedCell: PointedCell | null;
  private pendingPun: { access: PunningAccess; signed: boolean } | null = null;
  exprTainted = false;

  constructor(
    state: State,
    locate: (item: AstNode) => Span,
    records: Record<string, RecordInfo>,
    references: Record<string, string>,
    storageTypes: Record<string, string>,
    numbers: ClangNumbers,
    file: SourceFile,
    punningMem: PunningMemory | null = null,
    scope: Scope | null = null,
    pointedCell: PointedCell | null = null
  ) {
    this.scope = scope;
    this.pointedCell = pointedCell;
    this.state = state;
    this.numbers = numbers;
    this.file = file;
    this.punningMem = punningMem;
    this.locate = locate;
    this.reductions = [];
    this.records = records;
    this.references = references;
    this.storageTypes = storageTypes;
    this.temporary = false;
  }

  consumePun(): PunningAccess | null {
    const pun = this.pendingPun?.access ?? null;
    this.pendingPun = null;
    return pun;
  }

  /** A type spelling with its pointee and integer typedefs resolved: `uint8_t *` is `unsigned char *`. */
  private storageType(spelling: string): { base: string; stars: number } {
    const [, base, stars] = /^(.*?)((?:\s*\*)*)$/.exec(spelling.replace(/^struct /, '').trim())!;
    const name = arrayType(base.trim())?.name ?? base.trim();
    const integer = hasRecord(this.records, bareSpelling(name)) ? null : integerName(name);
    return { base: integer ?? name, stars: stars.replace(/\s/g, '').length };
  }

  /**
   * Checks that `pointer`'s pointee matches `target`'s storage type.
   * In `punning` mode, returns pointee metadata when dereferencing an integer pointer of another
   * integer type; otherwise rejects mismatched pointees.
   */
  private checkPointeeType(
    pointer: AstNode,
    target: string,
    via?: string
  ): { access: PunningAccess; signed: boolean } | null {
    if (!Object.hasOwn(this.storageTypes, target)) {
      throw new Unsupported(`the storage type of ${target} is unknown`);
    }
    const through = this.storageType(canonicalType(pointer));
    const held = this.storageType(this.storageTypes[target]);
    if (through.base !== held.base || through.stars !== held.stars + 1) {
      if (this.punningMem && via && through.stars === 1 && held.stars === 0) {
        const pointeeInt = integerNamed(through.base, this.records);
        const targetInt = integerNamed(held.base, this.records);
        if (pointeeInt && targetInt) {
          const displayedPtr = displayedType(pointer);
          const pointeeDisplay = displayedPtr.replace(/\s*\*$/, '').trim() || through.base;
          return {
            access: { type: pointeeDisplay, size: pointeeInt.size, via },
            signed: pointeeInt.signed,
          };
        }
      }
      const spell = ({ base, stars }: { base: string; stars: number }) =>
        stars ? `${base} ${'*'.repeat(stars)}` : base;
      throw new Unsupported(
        `dereferencing a pointer to ${spell({ ...through, stars: through.stars - 1 })} ` +
          `when ${target} holds ${spell(held)}`
      );
    }
    return null;
  }

  private reduce(node: AstNode, details: ReductionDetails): void {
    this.reduceAt(this.locate(node), node, details);
  }

  /** A reduction at `span` to a value of the type of `typed`, a node or just its type. */
  private reduceAt(span: Span, typed: AstNode, details: ReductionDetails): void {
    this.reductions.push({
      ...details,
      span,
      type: displayedType(typed),
      shape: shapeOf(typed, this.records),
    });
  }

  /**
   * `left op= right`, already designated as `target`: the value it holds, read into the pane's
   * hidden copy of `left` at `copy`; the right side, unless `evaluated` already, then its
   * parentheses at `group`, if any; then the operation over `result` in the type Clang computes
   * it in, and back in the type of `left`.
   */
  compound(
    node: AstNode, target: string, copy: Span, result: Span, group: Span | null,
    evaluated: CompoundOperand | null = null
  ): number {
    const [left, right] = node.inner!;
    const operator = node.opcode!.slice(0, -1);
    // A call on the right ran first and may have changed what `target` holds.
    const held = this.load(target);
    if (held instanceof PoisonedValue) {
      throw new Unsupported('arithmetic on an indeterminate byte value is undefined');
    }
    if (this.punningMem?.isEndianTainted(target)) {
      throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
    }
    if (typeof held !== 'number') {
      throw new Unsupported('compound pointer arithmetic is not supported');
    }
    this.reduceAt(copy, left, { kind: 'read', name: target, record: null, compound: operator, grouped: group !== null });
    const computation: AstNode = { type: node.computeLHSType };
    const resultType: AstNode = { type: node.computeResultType };
    // The opened pane reads `a = 5 + b`: the operator stands one space after the copy of `a`.
    const spelled: Span = [copy[1] + 1, copy[1] + 1 + operator.length];
    const { pending, read } = evaluated ?? this.compoundOperand(node);
    const operand = this.convertedAt(copy, held, computation, left, spelled);
    const other = this.promoted(pending, read, spelled);
    if (group) this.reduceAt(group, right, { kind: 'eval', value: other, record: null });
    const value = this.operate(resultType, operator, operand, other, right);
    this.reduceAt(result, resultType, { kind: 'eval', value, record: null });
    return this.convertedAt(result, value, left, resultType);
  }

  /** The right side of `left op= right`, as read before its conversions. */
  compoundOperand(node: AstNode): CompoundOperand {
    const pending = operandOf(node.inner![1]);
    const prevTainted = this.exprTainted;
    this.exprTainted = false;
    const read = this.numericOperand(pending.inner);
    if (this.exprTainted) {
      throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
    }
    this.exprTainted = prevTainted;
    return { pending, read };
  }

  /** `node`, which designates `target`, spelled as `target` is: `(s.x)` becomes `s.x`. */
  respell(node: AstNode, target: string, written: string): void {
    const span = this.locate(node);
    const spelled = this.reductions.some(item => item.span[0] === span[0] && item.span[1] === span[1]);
    if (!spelled && written !== codeName(target)) this.reduce(node, { kind: 'select', name: target });
  }

  /**
   * `value`, of the type of `source`, in the type of `node`; a step at `span` if the type changes,
   * one of `operator`'s conversions when given.
   */
  private convertedAt(span: Span, value: number, node: AstNode, source: AstNode, operator?: Span): number {
    const from = exprDisplayedType(source);
    if (displayedType(node) === from) return value;
    const converted = this.convertNumber(value, node, source);
    this.reduceAt(span, node, {
      kind: 'convert', value: converted, source: from, ...(operator ? { operator } : {}),
    });
    return converted;
  }

  /**
   * The operands of binary `node`, each evaluated before either converts: the conversions are the
   * operator's, so `a + a` reads both `a`s, then promotes each.
   */
  private operands(node: AstNode, nodes: AstNode[]): number[] {
    const operator = this.operatorOf(node);
    const operands = nodes.map(operandOf);
    const values = operands.map(operand => this.numericOperand(operand.inner));
    return operands.map((operand, k) => this.promoted(operand, values[k], operator));
  }

  /** `value`, which `operand` evaluated to, through the conversions `operator` applies to it. */
  private promoted({ inner, casts }: Operand, value: number, operator: Span): number {
    return casts.reduce((held, cast, k) => {
      const converted = this.convertNumber(held, cast, k ? casts[k - 1] : inner);
      this.conversion(cast, k ? casts[k - 1] : inner, converted, operator);
      return converted;
    }, value);
  }

  /** Where the operator of binary `node` stands: the first token after its left operand. */
  private operatorOf(node: AstNode): Span {
    const after = bounds(node.inner![0])[1];
    const token = this.file.tokens.find(token => token.start >= after);
    if (!token) throw new Unsupported('macro-expanded statements are not supported');
    const at = { offset: token.start, tokLen: token.end - token.start };
    return this.locate({ range: { begin: at, end: at } });
  }

  /** A brace list inside another one is part of its value, not an evaluation of its own. */
  private absorb(child: AstNode | undefined, value: Value): void {
    const last = this.reductions[this.reductions.length - 1];
    const list = child?.kind === 'InitListExpr' ||
      (child?.kind === 'CXXFunctionalCastExpr' && arrayType(canonicalType(child)));
    if (list && last?.kind === 'eval' && last.value === value) {
      this.reductions.pop();
    }
  }

  private load(name: string): Value {
    const value = load(this.state, name);
    if (value === null || value === undefined) {
      throw new Unsupported(`reading uninitialized variable ${name}`);
    }
    return value;
  }

  variable(node: AstNode): string {
    const declaration = node?.referencedDecl ?? {};
    if (this.scope) return this.scoped(node, declaration);
    const name = declaration.name ?? '';
    if (
      node?.kind === 'DeclRefExpr' &&
      declaration.kind === 'VarDecl' &&
      Object.hasOwn(this.references, name)
    ) {
      this.reduce(node, { kind: 'alias', name, target: this.references[name] });
      return this.references[name];
    }
    if (
      node?.kind !== 'DeclRefExpr' ||
      declaration.kind !== 'VarDecl' ||
      !Object.hasOwn(this.state, name)
    ) {
      throw new Unsupported('expression references an undeclared or nonlocal variable');
    }
    return name;
  }

  /**
   * In a program with functions, `node` names a variable of the running function: its key.
   * A reference parameter stands for what it is bound to.
   */
  private scoped(node: AstNode, declaration: AstNode): string {
    const scope = this.scope!;
    const name = declaration.name ?? '';
    if (node?.kind !== 'DeclRefExpr' || (declaration.kind !== 'VarDecl' && declaration.kind !== 'ParmVarDecl')) {
      throw new Unsupported('expression references an undeclared or nonlocal variable');
    }
    const key = scope.key(name);
    if (!Object.hasOwn(this.state, key)) {
      throw new Unsupported('expression references an undeclared or nonlocal variable');
    }
    if (scope.refs.has(name)) {
      const target = asPointer(this.state[key]).target!;
      this.reduce(node, { kind: 'alias', name: key, target });
      return target;
    }
    return key;
  }

  /** A call of one of the program's functions: its arguments, then its run. */
  private call(node: AstNode): Value {
    const [callee, ...args] = node.inner ?? [];
    const name = stripCasts(callee)?.referencedDecl?.name ?? '';
    const program = this.scope!.program;
    const fn = program.functions.get(name)!;
    if (args.length !== fn.params.length || args.some(arg => arg.kind === 'CXXDefaultArgExpr')) {
      throw new Unsupported('default arguments are not supported');
    }
    const passed: Passed[] = fn.params.map((param, i) => {
      // A record is passed by its copy constructor.
      const arg = args[i].kind === 'CXXConstructExpr' && args[i].inner?.length === 1 ? args[i].inner![0] : args[i];
      const span = this.locate(arg);
      if (param.ref) {
        let bound = arg;
        while (bound.kind === 'ImplicitCastExpr' && bound.castKind === 'NoOp' && bound.inner?.length === 1) {
          bound = bound.inner[0];
        }
        const target = this.lvalue(bound);
        this.respell(bound, target, this.file.program.slice(...bounds(bound)));
        return { param, span, value: new Pointer(target), target };
      }
      const [value] = this.rvalue(arg);
      if (value === null) throw new Unsupported(`passing an uninitialized value to ${fn.name}`);
      // Passed as stored: `0x10` becomes 16; an argument spelled so already takes no step.
      if (typeof value === 'number') this.reduce(arg, { kind: 'eval', value, record: null });
      return { param, span, value, target: value instanceof Pointer ? value.target : null };
    });
    const { activation, after } = program.invoke(fn, passed, this.state, this.scope!.frame);
    this.state = after;
    const value = activation.value ?? null;
    const details = { kind: 'call' as const, activation, args: passed, after, value };
    this.reduce(node, details);
    return value;
  }

  private arrayAccess(node: AstNode): { object: AstNode; array: ArrayType; member: AstNode | null; args: AstNode[] } | null {
    const [callee, ...operands] = node.inner ?? [];
    if (node.kind === 'ArraySubscriptExpr') {
      const object = decayed(callee);
      const array = object && cArrayType(canonicalType(object));
      if (!array) throw new Unsupported('indexing a pointer is not supported');
      return { object, array, member: null, args: operands };
    }
    if (node.kind === 'CXXOperatorCallExpr' && operatorName(node) === 'operator[]') {
      const [object, ...args] = operands;
      const array = arrayType(canonicalType(object));
      if (array && args.length === 1) return { object, array, member: null, args };
    }
    if (node.kind === 'CXXMemberCallExpr' && callee?.kind === 'MemberExpr') {
      const [object] = callee.inner ?? [];
      const array = arrayType(canonicalType(object).replace(/ \*$/, ''));
      if (array && object) return { object, array, member: callee, args: operands };
    }
    return null;
  }

  private arrayObject(object: AstNode, arrow = false): string {
    const base = object.kind === 'ImplicitCastExpr' && object.castKind === 'NoOp'
      ? object.inner![0] : object;
    if (!arrow) return this.lvalue(base);
    const [value, via] = this.rvalue(base);
    const pointer = asPointer(value);
    if (via === null || pointer.target === null) {
      throw new Unsupported('array member access requires a non-null pointer variable');
    }
    const target = this.pointee(pointer);
    this.checkPointeeType(base, target);
    return target;
  }

  /** The element of the array `owner` that `node` designates. */
  private element(node: AstNode, owner: string, index: number): string {
    const name = `${owner}.${elementLabel(index)}`;
    this.reduce(node, { kind: 'select', name });
    return name;
  }

  /** The pointer to the first element of the array `owner` that `node` evaluates to. */
  private firstAddress(node: AstNode, owner: string): Pointer {
    pointerDepth(node, this.records);
    const name = `${owner}.${elementLabel(0)}`;
    this.reduce(node, { kind: 'addr', name });
    return new Pointer(name);
  }

  lvalue(node: AstNode, outer: AstNode | null = null): string {
    const kind = node?.kind;
    const children = node?.inner ?? [];
    if (kind === 'ParenExpr' && children.length === 1) {
      return this.lvalue(children[0], outer ?? node);
    }
    if (kind === 'DeclRefExpr') {
      return this.variable(node);
    }
    const access = this.arrayAccess(node);
    if (access && !access.member) {
      const owner = this.arrayObject(access.object);
      const indexNode = access.args[0];
      // std::array takes size_t. A negative index is outside the array before conversion.
      const index = this.integerOperand(indexNode.castKind === 'IntegralCast' ? indexNode.inner![0] : indexNode);
      if (index < 0 || index >= access.array.count) {
        throw new Unsupported(`array index ${index} is out of bounds`);
      }
      return this.element(outer ?? node, owner, index);
    }
    if (kind === 'MemberExpr' && children.length === 1) {
      if (node.isArrow) {
        const [value, via] = this.rvalue(children[0]);
        if (via === null) {
          throw new Unsupported('arrow access requires a pointer variable');
        }
        const pointer = asPointer(value);
        if (pointer.target === null) {
          throw new Unsupported(`dereferencing the null pointer ${via} is undefined`);
        }
        const target = this.pointee(pointer);
        const outside = target !== pointer.target;
        this.checkPointeeType(children[0], target);
        const name = `${target}.${node.name}`;
        this.reduce(outer ?? node, {
          kind: 'deref',
          name: via,
          value: new Pointer(name),
          ...(outside ? { outside: true as const } : {}),
        });
        return name;
      }
      return `${this.lvalue(children[0])}.${node.name}`;
    }
    if (kind === 'UnaryOperator' && node.opcode === '*' && children.length === 1) {
      const array = decayed(children[0]);
      if (array) return this.element(outer ?? node, this.lvalue(array), 0);
      const [value, via] = this.rvalue(children[0]);
      const spelled = via ?? 'a computed address';
      if (value instanceof PoisonedValue) {
        throw new Unsupported(`dereferencing uninitialized pointer ${spelled} is undefined`);
      }
      const pointer = asPointer(value);
      if (pointer.target === null) {
        throw new Unsupported(`dereferencing the null pointer ${spelled} is undefined`);
      }
      const target = this.pointee(pointer);
      const outside = target !== pointer.target;
      // Only a pointer variable to its own object is punned.
      const pun = this.checkPointeeType(children[0], target, outside ? undefined : via ?? undefined);
      this.pendingPun = pun;
      this.reduce(outer ?? node, {
        kind: 'deref',
        name: via,
        value: via === null || outside ? new Pointer(target) : null,
        ...(pun ? { pun: pun.access } : {}),
        ...(outside ? { outside: true as const } : {}),
      });
      return target;
    }
    throw new Unsupported(`unsupported assignable expression: ${kind}`);
  }

  rvalue(node: AstNode): [Value, string | null] {
    const kind = node?.kind;
    const children = node?.inner ?? [];
    if (kind === 'MaterializeTemporaryExpr' && children.length === 1) {
      this.temporary = true;
      return this.rvalue(children[0]);
    }
    if (kind === 'ExprWithCleanups' && children.length === 1) {
      return this.rvalue(children[0]);
    }
    if (kind === 'CallExpr' && this.scope?.program.functions.has(stripCasts(children[0])?.referencedDecl?.name ?? '')) {
      return [this.call(node), null];
    }
    if (kind === 'ImplicitCastExpr' && children.length === 1) {
      const cast = node.castKind;
      if (cast === 'LValueToRValue') {
        pointerDepth(node, this.records);
        const name = this.lvalue(children[0]);
        const pun = this.pendingPun;
        this.pendingPun = null;
        if (pun && this.punningMem) {
          const value = this.punningMem.readPun(name, pun.access, pun.signed);
          this.exprTainted = true;
          this.reduce(node, { kind: 'read', name, record: null, pun: pun.access, readValue: value });
          return [value, name];
        }
        if (this.punningMem && load(this.state, name) === null) {
          const value = this.punningMem.readVar(name);
          if (value) {
            this.reduce(node, { kind: 'read', name, record: null, readValue: value });
            return [value, name];
          }
        }
        if (this.scope && load(this.state, name) === null && !pointerDepth(children[0], this.records)) {
          // A local no one wrote holds whatever an earlier frame left there, if anything.
          const program = this.scope.program;
          const value = program.leftover(name) ?? new PoisonedValue([], '?');
          program.indeterminate = true;
          this.reduce(node, { kind: 'read', name, record: null, readValue: value, indeterminate: true });
          return [value, name];
        }
        const value = this.load(name);
        if (this.punningMem?.isEndianTainted(name)) {
          this.exprTainted = true;
        }
        this.reduce(node, { kind: 'read', name, record: null });
        return [value, name];
      }
      if (cast === 'NullToPointer' && pointerDepth(node, this.records)) {
        const literal = children[0];
        if (
          literal?.kind === 'CXXNullPtrLiteralExpr' ||
          (literal?.kind === 'IntegerLiteral' && literal?.value === '0')
        ) {
          this.reduce(node, { kind: 'eval', value: new Pointer(), record: null });
          return [new Pointer(), null];
        }
      }
      if (cast === 'NoOp') {
        return this.rvalue(children[0]);
      }
      const array = decayed(node);
      if (array) return [this.firstAddress(node, this.lvalue(array)), null];
      rejectPointerOperator(children[0]);
      if (
        cast === 'IntegralCast' ||
        cast === 'IntegralToFloating' ||
        cast === 'FloatingToIntegral' ||
        cast === 'FloatingCast' ||
        (cast === 'BitCast' && canonicalType(node) === 'void *')
      ) {
        return [this.convert(node, children[0]), null];
      }
      throw new Unsupported(`implicit ${cast} conversions are outside this category`);
    }
    if (kind === 'CXXStaticCastExpr' && children.length === 1) {
      // Clang spells the conversion as implicit casts inside the written one: one step.
      let operand = children[0];
      while (
        operand?.kind === 'ImplicitCastExpr' &&
        (operand.castKind === 'IntegralCast' ||
          operand.castKind === 'IntegralToFloating' ||
          operand.castKind === 'FloatingToIntegral' ||
          operand.castKind === 'FloatingCast' ||
          operand.castKind === 'NoOp' ||
          (operand.castKind === 'BitCast' && canonicalType(operand) === 'void *')) &&
        (operand.inner ?? []).length === 1
      ) {
        operand = operand.inner![0];
      }
      return [this.convert(node, operand), null];
    }
    if (
      this.punningMem &&
      (kind === 'CXXReinterpretCastExpr' || kind === 'CStyleCastExpr') &&
      children.length === 1 &&
      (node.castKind === 'BitCast' || node.castKind === 'NoOp')
    ) {
      const depth = pointerDepth(node, this.records);
      let operand = children[0];
      while (
        operand?.kind === 'ImplicitCastExpr' &&
        operand.castKind === 'NoOp' &&
        (operand.inner ?? []).length === 1
      ) {
        operand = operand.inner![0];
      }
      const operandDepth = pointerDepth(operand, this.records);
      if (depth === 1 && operandDepth === 1) {
        const [ptr] = this.rvalue(operand);
        if (ptr instanceof PoisonedValue) {
          throw new Unsupported('casting an uninitialized pointer is undefined');
        }
        const pointer = asPointer(ptr);
        this.conversion(node, operand, pointer);
        return [pointer, null];
      }
    }
    if (
      kind === 'CallExpr' &&
      children.length === 2 &&
      stripCasts(children[0])?.referencedDecl?.name === 'to_integer' &&
      canonicalType(children[1]) === 'std::byte'
    ) {
      return [this.convert(node, children[1]), null];
    }
    if (kind === 'UnaryExprOrTypeTraitExpr' && node.name === 'sizeof') {
      const target = node.argType ? { type: node.argType } : children[0];
      if (!target) throw new Unsupported('malformed sizeof expression');
      const argument = stripParentheses(target);
      const stringExtent = argument.kind === 'StringLiteral' &&
        /^const (?:char|char8_t)\[(\d+)\]$/.exec(canonicalType(argument));
      const size = stringExtent ? Number(stringExtent[1]) : this.byteSizeOf(target);
      this.reduce(node, { kind: 'eval', value: size, record: null });
      return [size, null];
    }
    const access = this.arrayAccess(node);
    if (access?.member && access.args.length === 0) {
      const { object, array, member } = access;
      if (member.name === 'data' || member.name === 'size') {
        const owner = this.arrayObject(object, member.isArrow);
        if (member.name === 'size') {
          this.reduce(node, { kind: 'eval', value: array.count, record: null });
          return [array.count, null];
        }
        return [this.firstAddress(node, owner), null];
      }
    }
    if (isPointerArithmetic(node)) return [this.pointerArithmetic(node, node), null];
    // `(p + 1)` gives an address, and its parentheses drop with the last sum.
    if (kind === 'ParenExpr' && children.length === 1 && isPointerSum(children[0])) {
      return [this.pointerArithmetic(children[0], node), null];
    }
    const depth = pointerDepth(node, this.records);
    const record = !depth ? getRecord(this.records, recordName(node)) : null;
    if (record) {
      const array = arrayType(record.name);
      const displayRecord = array ? null : record.name;
      if (kind === 'CXXFunctionalCastExpr' && children.length === 1) {
        const [value] = this.rvalue(children[0]);
        this.absorb(children[0], value);
        this.reduce(node, { kind: 'eval', value, record: displayRecord });
        return [value, null];
      }
      if (kind === 'InitListExpr') {
        // Direct-list-initialization from a single expression of the same record type
        // (e.g. `Vector v2 { multiply(v, 2) };` with C++17 copy elision).
        if (
          !array &&
          children.length === 1 &&
          !pointerDepth(children[0], this.records) &&
          recordName(children[0]) === record.name
        ) {
          return this.rvalue(children[0]);
        }
        const value: State = {};
        // The semantic list for std::array contains one backing C array. Clang's
        // JSON puts a filler followed by the explicit items in array_filler when short.
        const storage = cArrayType(record.name) ? node : children[0];
        const elements = array
          ? (storage?.array_filler?.slice(1) ?? storage?.inner ?? [])
          : children;
        for (const [i, item] of record.fields.entries()) {
          const child = elements[i];
          if (!child || child.kind === 'ImplicitValueInitExpr') {
            value[item.name] = filled(item, this.records, true);
          } else {
            const [childVal] = this.rvalue(child);
            value[item.name] = childVal;
            this.absorb(child, childVal);
          }
        }
        this.reduce(node, { kind: 'eval', value, record: null });
        return [value, null];
      }
      if (kind === 'CXXConstructExpr') {
        if (children.length === 0) {
          return [filled(record, this.records), null];
        }
        if (children.length === 1) {
          return this.rvalue(children[0]);
        }
      }
      if (
        kind === 'DeclRefExpr' ||
        kind === 'MemberExpr' ||
        (access && !access.member) ||
        (kind === 'UnaryOperator' && node.opcode === '*')
      ) {
        const name = this.lvalue(node);
        const value = this.load(name);
        if (Object.values(flatten({ [name]: value })).some(item => item === null)) {
          throw new Unsupported(`reading uninitialized struct ${name}`);
        }
        this.reduce(node, { kind: 'read', name, record: displayRecord });
        return [value, name];
      }
    }
    if (kind === 'IntegerLiteral') {
      return [drawnInteger(BigInt(node.value!)), null];
    }
    if (kind === 'FloatingLiteral') {
      const type = this.numericType(node);
      const spelling = this.file.program.slice(...bounds(node));
      return [this.numbers.evaluate(spelling, type, 'non-finite floating-point value'), null];
    }
    if (kind === 'InitListExpr' || kind === 'CXXFunctionalCastExpr') {
      return [this.braces(node, depth), null];
    }
    let value: Value;
    if (kind === 'ParenExpr' && children.length === 1) {
      [value] = this.rvalue(children[0]);
    } else if (kind === 'UnaryOperator' && node.opcode === '&' && children.length === 1) {
      if (children[0]?.kind !== 'DeclRefExpr' && children[0]?.kind !== 'MemberExpr' &&
          !this.arrayAccess(stripParentheses(children[0]))) {
        throw new Unsupported('only the address of a variable is supported');
      }
      const name = this.lvalue(children[0]);
      this.reduce(node, { kind: 'addr', name });
      return [new Pointer(name), null];
    } else if (
      kind === 'UnaryOperator' &&
      ['+', '-', '~'].includes(node.opcode ?? '') &&
      children.length === 1 &&
      !depth
    ) {
      const prevTainted = this.exprTainted;
      this.exprTainted = false;
      const operand = this.numericOperand(children[0]);
      if (this.exprTainted) {
        throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
      }
      this.exprTainted = prevTainted;
      const type = this.numericType(node);
      value = this.numbers.evaluate(
        `${node.opcode}(${numberOperand(operand, type)})`,
        type,
        'signed integer overflow is outside the timeline category'
      );
    } else if (
      kind === 'BinaryOperator' &&
      isTracedOperator(node.opcode) &&
      children.length === 2
    ) {
      rejectPointerOperator(node);
      const prevTainted = this.exprTainted;
      this.exprTainted = false;
      const [left, right] = this.operands(node, children);
      if (this.exprTainted) {
        throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
      }
      this.exprTainted = prevTainted;
      value = this.operate(node, node.opcode, left, right, children[1]);
    } else {
      throw new Unsupported(`unsupported expression: ${kind} ${node?.opcode ?? ''}`.trimEnd());
    }
    this.reduce(node, { kind: 'eval', value, record: null });
    return [value, null];
  }

  /**
   * `p + n`, `n + p`, `p - n` or `p - q`, written as `outer`: the pointer it gives, or the
   * elements between the two. The pane scales the count to bytes and back.
   */
  private pointerArithmetic(node: AstNode, outer: AstNode): Pointer | number {
    const children = node.inner!;
    const values = children.map(child => this.rvalue(child)[0]);
    const k = operandIsPointer(children[0]) ? 0 : 1;
    const pointerNode = children[k];
    const at = this.position(pointerNode, values[k]);
    const pointerType = displayedType(pointerNode);
    const size = this.byteSizeOf({ type: { qualType: canonicalType(pointerNode).replace(/\s*\*$/, '') } });
    const pointers = children.filter(operandIsPointer).map(child => this.locate(child));
    let details: ReductionDetails;
    // A sum has its pointer operand's type, which Clang may spell `pointer` of `value_type *`.
    let typed = pointerNode;
    if (pointers.length === 2) {
      const count = distance(at, this.position(children[1], values[1]));
      details = { kind: 'scale', value: count, pointerType, size, bytes: count * size, offset: null, pointers };
      // Clang names the difference by the integer behind it; the lessons name it `ptrdiff_t`.
      typed = { type: { qualType: DIFFERENCE_TYPE, desugaredQualType: canonicalType(node) } };
    } else {
      const n = values[1 - k];
      if (typeof n !== 'number' || !Number.isInteger(n)) {
        throw new Unsupported('only an integer offset of a pointer is supported');
      }
      const { target, ahead } = moved(at, node.opcode === '-' ? -n : n, codeName(at.owner));
      details = {
        kind: 'scale', value: new Pointer(target, ahead), pointerType, size, bytes: n * size,
        offset: this.locate(children[1 - k]), pointers,
      };
    }
    this.reduceAt(this.locate(outer), typed, details);
    return details.value;
  }

  /** Where the pointer `value`, which `node` evaluated to, stands among its array's elements. */
  private position(node: AstNode, value: Value): Position {
    if (value instanceof PoisonedValue) {
      throw new Unsupported('arithmetic on an uninitialized pointer is undefined');
    }
    const pointer = asPointer(value);
    if (pointer.target === null) {
      throw new Unsupported('arithmetic on the null pointer is undefined');
    }
    this.checkPointeeType(node, pointer.target);
    return positionOf(pointer.target, pointer.ahead, owner => {
      const array = load(this.state, owner);
      return isPlainObject(array) ? Object.keys(array).filter(key => /^\[\d+\]$/.test(key)).length : 1;
    });
  }

  /** What `pointer` designates: past the end of an array, whatever lies there. */
  private pointee(pointer: Pointer): string {
    if (!pointer.ahead) return pointer.target!;
    const cell = this.pointedCell?.(pointer);
    if (!cell) {
      throw new NothingPastEnd();
    }
    return cell;
  }

  private numericType(node: AstNode): string {
    const canonical = canonicalType(node).replace(/^const /, '');
    if (floatNamed(canonical, this.records)) return canonical;
    const integer = integerName(canonical);
    if (integer && !hasRecord(this.records, canonical)) return integer;
    throw new Unsupported(`only numeric arithmetic is supported, not ${typeSpelling(node) || 'this type'}`);
  }

  /**
   * `left operation right`, with Clang's conversions already applied. The left operand has the
   * type of the result; a shift count, `rightNode`, keeps a type of its own.
   */
  private operate(node: AstNode, operation: string, left: number, right: number, rightNode: AstNode): number {
    const type = this.numericType(node);
    const expression =
      `${numberOperand(left, type)} ${operation} ${numberOperand(right, this.numericType(rightNode))}`;
    let diagnostic = 'signed integer overflow is outside the timeline category';
    if (floatType(node, this.records)) {
      diagnostic = operation === '/' ? 'undefined floating-point division' : 'undefined floating-point arithmetic';
    } else if (operation === '/' || operation === '%') {
      diagnostic = 'undefined integer division';
    } else if (operation === '<<' || operation === '>>') {
      diagnostic = 'undefined shift';
    }
    return this.numbers.evaluate(expression, type, diagnostic);
  }

  private byteSizeOf(node: AstNode): number {
    if (pointerDepth(node, this.records) > 0) return this.numbers.evaluate('sizeof(void*)', 'unsigned long');
    const record = getRecord(this.records, recordName(node));
    if (record) return record.size;
    return this.numbers.evaluate(`sizeof(${this.numericType(node)})`, 'unsigned long');
  }

  private numericOperand(node: AstNode): number {
    const [value] = this.rvalue(node);
    if (value instanceof PoisonedValue) {
      throw new Unsupported('arithmetic or conversion on an indeterminate byte value is undefined');
    }
    if (typeof value !== 'number') {
      throw new Unsupported('a pointer is not a number to compute with');
    }
    return value;
  }

  private integerOperand(node: AstNode): number {
    const value = this.numericOperand(node);
    if (!Number.isInteger(value)) {
      throw new Unsupported(`only integer arithmetic is supported, not ${typeSpelling(node) || 'this type'}`);
    }
    return value;
  }

  /** `operand` converted to the integer, float or pointer type of `node`, a cast written or implied. */
  private convert(node: AstNode, operand: AstNode): number | Pointer | PoisonedValue {
    const depth = pointerDepth(node, this.records);
    const operandDepth = pointerDepth(operand, this.records);
    let value: number | Pointer | PoisonedValue;
    if (depth > 0 && operandDepth > 0 && (canonicalType(node) === 'void *' || canonicalType(operand) === 'void *')) {
      const [ptr] = this.rvalue(operand);
      if (ptr instanceof PoisonedValue) {
        throw new Unsupported('casting an uninitialized pointer is undefined');
      }
      value = asPointer(ptr);
    } else {
      const [raw] = this.rvalue(operand);
      if (raw instanceof PoisonedValue) {
        const target = integerNamed(this.numericType(node), this.records);
        const from = integerNamed(this.numericType(operand), this.records);
        if (target && from && raw.bytes.every(b => b === '?')) {
          const bytes: ByteValue[] =
            target.size > from.size && !from.signed
              ? [...Array<ByteValue>(from.size).fill('?'), ...Array<ByteValue>(target.size - from.size).fill(0)]
              : Array<ByteValue>(target.size).fill('?');
          value = new PoisonedValue(bytes, formatByteSlice(bytes, target.signed, true)!.text);
        } else {
          throw new Unsupported('arithmetic or conversion on an indeterminate byte value is undefined');
        }
      } else if (typeof raw !== 'number') {
        throw new Unsupported('pointer arithmetic and comparison are not supported');
      } else {
        value = this.convertNumber(raw, node, operand);
      }
    }
    this.conversion(node, operand, value);
    return value;
  }

  /** The step that turns `operand` into `value` in the type of `node`, one of `operator`'s. */
  private conversion(node: AstNode, operand: AstNode, value: number | Pointer | PoisonedValue, operator?: Span): void {
    const source = exprDisplayedType(operand);
    if (source === displayedType(node)) {
      // `static_cast<int>` of an int changes nothing: the cast just goes away.
      this.reduce(node, { kind: 'eval', value, record: null });
    } else {
      this.reduce(node, { kind: 'convert', value, source, ...(operator ? { operator } : {}) });
    }
  }

  private convertNumber(value: number, node: AstNode, source: AstNode): number {
    const target = this.numericType(node);
    const from = this.numericType(source);
    if (target === from) return value;
    if (this.exprTainted) {
      const targetInt = integerNamed(target, this.records);
      const fromInt = integerNamed(from, this.records);
      const lossless =
        targetInt &&
        fromInt &&
        ((targetInt.size > fromInt.size && (!fromInt.signed || targetInt.signed)) ||
          (targetInt.size === fromInt.size && targetInt.signed === fromInt.signed));
      if (!lossless) {
        throw new Unsupported('narrowing or sign-changing conversion on an endian-dependent punned value is not supported');
      }
    }
    const diagnostic = floatType(node, this.records)
      ? 'non-finite floating-point value'
      : 'floating-point conversion overflows integer type';
    return this.numbers.evaluate(numberOperand(value, from), target, diagnostic);
  }

  private braces(node: AstNode, depth: number): Value {
    const children = node.inner ?? [];
    let value: Value;
    if (node.kind === 'CXXFunctionalCastExpr') {
      if (
        children.length !== 1 ||
        children[0]?.kind !== 'InitListExpr' ||
        (children[0].inner && children[0].inner.length > 1)
      ) {
        throw new Unsupported('only empty or single-element scalar functional initialization is supported');
      }
      const items = children[0].inner ?? [];
      if (items.length === 1) {
        [value] = this.rvalue(items[0]);
      } else {
        value = depth ? new Pointer() : 0;
      }
    } else if (children.length > 1) {
      throw new Unsupported('multiple initializer elements are unsupported');
    } else if (children.length === 1) {
      [value] = this.rvalue(children[0]);
    } else {
      value = depth ? new Pointer() : 0;
    }
    this.reduce(node, { kind: 'eval', value, record: null });
    return value;
  }

}

/** The C array that `node` turns into a pointer to its first element, if it does. */
function decayed(node: AstNode): AstNode | null {
  const cast = stripParentheses(node);
  return cast?.kind === 'ImplicitCastExpr' && cast.castKind === 'ArrayToPointerDecay' ? cast.inner![0] : null;
}

function stripParentheses(node: AstNode): AstNode {
  let cur = node;
  while (cur?.kind === 'ParenExpr' && (cur.inner ?? []).length === 1) {
    cur = cur.inner![0];
  }
  return cur;
}

// Statements -------------------------------------------------------------------------------

/**
 * The edits that make original pane text first show as written: `a = a + b` reads `a += b`
 * until the compound read opens it.
 */
export type Fold = [number, number, string][];

/** A part of the pane with a type before anything is reduced: its span and its type. */
export type Typed = [Span, string];

/**
 * One analyzed statement. Besides what it evaluates and writes, `typed` lists the pane's
 * typed parts before any reduction, names and literals; `slot` is the span of the declaration
 * (`int* p`), whose type is `type`; `size` is the bytes a declared scalar takes.
 */
export class Statement {
  source: string;
  span: Span | null;
  pane: string;
  expr: Span | null;
  result: Span | null;
  value: Value;
  reductions: Reduction[];
  /** The trailing reductions that walk an assignment's left side to the storage it names. */
  designation: Reduction[];
  target: string | null;
  destination: Span | null;
  declared: string | null;
  pointer: boolean;
  record: string | null;
  outputSuffix: string | null;
  printed: string | null;
  temporary: boolean;
  bound: string | null;
  typed: Typed[];
  slot: Span | null;
  type: string | null;
  size: number | null;
  shape: Shape;
  fold: Fold | null;
  signs: Map<number, string>;
  definition: [string, string] | null;
  typeOnly: boolean;
  pun: PunningAccess | null;
  tainted: boolean;
  global = false;
  /** Whether `using namespace std;` precedes the statement in main. */
  opensStd = false;
  /** A `return`: its value, if any, goes back to the caller. */
  returns = false;
  /** Memory once the functions the statement calls have returned, before it stores anything. */
  settled: State | null = null;
  /** The calls of output or a `return`, which replay runs for their effects alone. */
  effects = '';

  /** Whether it reaches past an array into whatever lies there: Clang cannot replay it. */
  get undefined(): boolean {
    return this.reductions.some(
      reduction =>
        (reduction.kind === 'deref' && reduction.outside) ||
        (reduction.kind === 'call' && reduction.activation.statements.some(run => run.statement.undefined))
    );
  }

  constructor({
    source,
    span,
    pane,
    expr = null,
    result = null,
    value = null,
    reductions = [],
    designation = [],
    target = null,
    destination = null,
    declared = null,
    pointer = false,
    record = null,
    outputSuffix = null,
    printed = null,
    temporary = false,
    bound = null,
    typed = [],
    slot = null,
    type = null,
    size = null,
    shape = null,
    fold = null,
    signs = new Map(),
    definition = null,
    typeOnly = false,
    pun = null,
    tainted = false,
  }: {
    source: string;
    span: Span | null;
    pane: string;
    expr?: Span | null;
    result?: Span | null;
    value?: Value;
    reductions?: Reduction[];
    designation?: Reduction[];
    target?: string | null;
    destination?: Span | null;
    declared?: string | null;
    pointer?: boolean;
    record?: string | null;
    outputSuffix?: string | null;
    printed?: string | null;
    temporary?: boolean;
    bound?: string | null;
    typed?: Typed[];
    slot?: Span | null;
    type?: string | null;
    size?: number | null;
    shape?: Shape;
    fold?: Fold | null;
    signs?: Map<number, string>;
    definition?: [string, string] | null;
    typeOnly?: boolean;
    pun?: PunningAccess | null;
    tainted?: boolean;
  }) {
    this.source = source;
    this.span = span;
    this.pane = pane;
    this.expr = expr;
    this.result = result;
    this.value = value;
    this.reductions = reductions;
    this.designation = designation;
    this.target = target;
    this.destination = destination;
    this.declared = declared;
    this.pointer = pointer;
    this.record = record;
    this.outputSuffix = outputSuffix;
    this.printed = printed;
    this.temporary = temporary;
    this.bound = bound;
    this.typed = typed;
    this.slot = slot;
    this.type = type;
    this.size = size;
    this.shape = shape;
    this.fold = fold;
    this.signs = signs;
    this.definition = definition;
    this.typeOnly = typeOnly;
    this.pun = pun;
    this.tainted = tainted;
  }
}

/**
 * The parts of an expression that have a type before anything is evaluated: local names (a
 * field access by `.` whole), literals and aggregate brace lists. Compound expressions get
 * theirs when reduced.
 */
function typedParts(
  node: AstNode,
  locate: (item: AstNode) => Span,
  names: Set<string>,
  records: Record<string, RecordInfo>,
  conversions: Span[] = []
): Typed[] {
  // An unevaluated operand, and a member the braces leave out, have no part of the pane.
  if (node.kind === 'UnaryExprOrTypeTraitExpr' || node.kind === 'ImplicitValueInitExpr') return [];
  let plain = node;
  while (plain?.kind === 'MemberExpr' && !plain.isArrow && (plain.inner ?? []).length === 1) {
    plain = plain.inner![0];
  }
  const local = plain?.kind === 'DeclRefExpr' && names.has(plain.referencedDecl?.name ?? '');
  const span = locate(node);
  const aggregate =
    (node.kind === 'InitListExpr' || node.kind === 'CXXFunctionalCastExpr') &&
    hasRecord(records, recordName(node)) &&
    !conversions.some(([start, end]) => span[0] <= start && end <= span[1]);
  if (
    local ||
    aggregate ||
    node.kind === 'IntegerLiteral' ||
    node.kind === 'FloatingLiteral' ||
    node.kind === 'CXXNullPtrLiteralExpr'
  ) {
    return [[span, displayedType(node)]];
  }
  // A local's member call, `arr.size()`, is typed whole: the member it calls has no value.
  const [callee, ...args] = node.inner ?? [];
  if (node.kind === 'CXXMemberCallExpr' && !args.length && callee?.kind === 'MemberExpr' &&
      typedParts(callee, locate, names, records, conversions).length) {
    return [[span, displayedType(node)]];
  }
  const children = node.array_filler?.slice(1) ?? node.inner ?? [];
  return children.flatMap(child => typedParts(child, locate, names, records, conversions));
}

function compareTyped([a, at]: Typed, [b, bt]: Typed): number {
  return a[0] - b[0] || a[1] - b[1] || (at < bt ? -1 : at > bt ? 1 : 0);
}

function paneParts(source: string, span: Span, emptyInitializer: boolean): [string, string] {
  const [start, end] = span;
  let prefix = source.slice(0, start);
  let suffix = source
    .slice(end)
    .replace(/\s+$/, '')
    .replace(/;$/, '')
    .replace(/\s+$/, '');
  if (emptyInitializer) {
    prefix = prefix.replace(/\s+$/, '') + ' = ';
  }
  if (prefix.replace(/\s+$/, '').endsWith('{') && suffix.replace(/^\s+/, '').startsWith('}')) {
    prefix = prefix.replace(/\s+$/, '').slice(0, -1).replace(/\s+$/, '');
    prefix += prefix.endsWith('=') ? ' ' : ' = ';
    suffix = suffix.replace(/^\s+/, '').slice(1);
  }
  return [prefix, suffix];
}

function coutOperands(node: AstNode): AstNode[] {
  let cur = node;
  while (
    (cur?.kind === 'ImplicitCastExpr' || cur?.kind === 'ExprWithCleanups') &&
    (cur.inner ?? []).length === 1
  ) {
    cur = cur.inner![0];
  }
  if (cur?.kind === 'DeclRefExpr' && cur.referencedDecl?.name === 'cout') {
    return [];
  }
  if (cur?.kind !== 'CXXOperatorCallExpr' || (cur.inner ?? []).length !== 3) {
    throw new Unsupported('only std::cout insertion calls are supported');
  }
  let [callee, left, right] = cur.inner!;
  while (callee?.kind === 'ImplicitCastExpr' && callee.inner && callee.inner.length > 0) {
    callee = callee.inner[0];
  }
  if (callee?.referencedDecl?.name !== 'operator<<') {
    throw new Unsupported('only stream insertion calls are supported');
  }
  return [...coutOperands(left), right];
}

function stripCasts(operand: AstNode): AstNode {
  let cur = operand;
  while (cur?.kind === 'ImplicitCastExpr' && cur.inner && cur.inner.length > 0) {
    cur = cur.inner[0];
  }
  return cur;
}

function whitespace(operand: AstNode): string | null {
  const stripped = stripCasts(operand);
  if (stripped?.referencedDecl?.name === 'endl') {
    return '\n';
  }
  if (stripped?.kind === 'CharacterLiteral') {
    const code = Number.parseInt(stripped.value ?? '', 10);
    if (code === 9 || code === 10 || code === 32) {
      return String.fromCharCode(code);
    }
  }
  return null;
}

function outputSuffix(operands: AstNode[]): string {
  let suffix = '';
  for (const operand of operands) {
    const printed = whitespace(operand);
    if (printed === null) {
      throw new Unsupported('one integer output followed only by whitespace or endl is supported');
    }
    suffix += printed;
  }
  return suffix;
}

/** The type a reference `node` refers to, as a node of that type. */
function referred(node: AstNode): AstNode {
  const type = Object.fromEntries(
    Object.entries(node.type ?? {}).map(([key, text]) => [key, String(text).slice(0, -1).replace(/\s+$/, '')])
  );
  return { type } as AstNode;
}

/** Records the storage type of the variable `name` declared at `node`, and of its fields. */
function stored(
  storageTypes: Record<string, string>,
  name: string,
  node: AstNode,
  record: string | null,
  records: Record<string, RecordInfo>
): void {
  if (record) {
    storageTypes[name] = record;
    recordPaths(name, records[record], records, storageTypes);
  } else {
    storageTypes[name] = canonicalType(node).replace(/^struct /, '');
  }
}

function recordPaths(
  prefix: string,
  rec: RecordInfo,
  records: Record<string, RecordInfo>,
  storageTypes: Record<string, string>
): void {
  for (const field of rec.fields) {
    const path = `${prefix}.${field.name}`;
    if (field.canonical) storageTypes[path] = field.canonical;
    if (field.kind === 'struct' && field.type && Object.hasOwn(records, field.type)) {
      recordPaths(path, records[field.type], records, storageTypes);
    }
  }
}

/**
 * A statement as the source listing shows it, compactly spaced with its semicolon: `source`,
 * where `mapping` takes each program offset from `start`; the statement node `cur` spans
 * `[start, end)`, and `finish` is past its semicolon.
 */
function listed(file: SourceFile, node: AstNode): {
  cur: AstNode; start: number; end: number; finish: number; source: string; mapping: number[];
} {
  let cur = node;
  while (cur?.kind === 'ExprWithCleanups' && (cur.inner ?? []).length === 1) {
    cur = cur.inner![0];
  }
  const [start, end] = bounds(cur);
  const finish = file.statementEnd(end);
  const [display, mapping] = file.display(start, end);
  return { cur, start, end, finish, source: finish > end ? display + ';' : display, mapping };
}

/**
 * The program's function calls in `node`, each as a statement that runs it for its effects:
 * replay leaves output and main's `return` out, but not what their calls change.
 */
function callEffects(file: SourceFile, node: AstNode): string {
  if (node.kind === 'UnaryExprOrTypeTraitExpr' || node.kind === 'CXXNoexceptExpr') return '';
  if (node.kind === 'CallExpr') return `(void)(${file.program.slice(...bounds(node))});`;
  return (node.inner ?? []).map(child => callEffects(file, child)).filter(Boolean).join(' ');
}

function analyzeStatement(
  node: AstNode,
  file: SourceFile,
  state: State,
  records: Record<string, RecordInfo>,
  references: Record<string, string>,
  storageTypes: Record<string, string>,
  numbers: ClangNumbers,
  punningMem: PunningMemory | null = null,
  scope: Scope | null = null,
  pointed: PointedCell | null = null
): Statement {
  const { cur, start, end, finish, source, mapping } = listed(file, node);
  let left: AstNode | null = null;
  let declared: string | null = null;
  let outSuffix: string | null = null;
  let printed: string | null = null;
  let root: AstNode | null = null;
  let nameOffset: number | null = null;
  let whole = false;
  let pointer = false;
  let emptyInitializer = false;
  let reference = false;
  let record: string | null = null;
  let size: number | null = null;
  let variable: AstNode | null = null;
  let returns = false;
  // The declared variable's name as written, and its key in memory: in a function, `name@frame`.
  let written: string | null = null;

  if (cur.kind === 'DeclStmt') {
    const children = cur.inner ?? [];
    if (children.length === 1 && children[0]?.kind === 'CXXRecordDecl') {
      return new Statement({
        source,
        span: null,
        pane: source.replace(/;$/, ''),
        typeOnly: true,
        definition: children[0].completeDefinition ? [children[0].name!, recordSource(file, start, finish)] : null,
      });
    }
    if (children.length !== 1 || children[0]?.kind !== 'VarDecl') {
      throw new Unsupported('one scalar declaration per statement is required');
    }
    variable = children[0];
    if ((variable.inner ?? []).some(child => (child.kind ?? '').endsWith('Attr'))) {
      throw new Unsupported('declaration attributes need a separate memory-layout visualization');
    }
    const spelling = typeSpelling(variable);
    reference = spelling.endsWith('&');
    if (reference) {
      if (spelling.endsWith('&&')) {
        throw new Unsupported('rvalue references are not supported');
      }
      // A reference to anything a variable may hold.
      pointerDepth(referred(variable), records);
    } else {
      pointer = pointerDepth(variable, records) > 0;
      size = pointer ? POINTER_SIZE : ((integerType(variable, records) ?? floatType(variable, records))?.size ?? null);
    }
    const aggregate = recordName(variable);
    record = !reference && !pointer && Object.hasOwn(records, aggregate) ? aggregate : null;
    written = variable.name ?? null;
    declared = written && scope ? scope.key(written) : written;
    if (
      !declared ||
      declared.startsWith('__course_') ||
      // A function's variables are in memory before their declarations run.
      (!scope && Object.hasOwn(state, declared)) ||
      Object.hasOwn(references, declared)
    ) {
      throw new Unsupported('unique variable names are required');
    }
    if (variable.storageClass || variable.constexpr) {
      throw new Unsupported('static and constexpr storage are outside this category');
    }
    if (!reference && declared) stored(storageTypes, declared, variable, record, records);
    nameOffset = variable.loc?.offset ?? null;
    if (nameOffset === null) {
      throw new Unsupported('macro-expanded declarations are not supported');
    }
    const varChildren = variable.inner ?? [];
    root = varChildren.length > 0 ? varChildren[0] : null;
    if (
      root &&
      root.kind === 'InitListExpr' &&
      (root.inner ?? []).length === 1 &&
      (!record ||
        (!arrayType(record) &&
          !pointerDepth(root.inner![0], records) &&
          recordName(root.inner![0]) === record))
    ) {
      root = root.inner![0];
    }
    while (
      reference &&
      root &&
      root.castKind === 'NoOp' &&
      (root.inner ?? []).length === 1
    ) {
      root = root.inner![0];
    }
    const array = record !== null && arrayType(record) !== null;
    // A C array of scalars has no initializer at all; a struct or std::array is still constructed.
    if (
      record &&
      (!root || (root.kind === 'CXXConstructExpr' && (!root.inner || root.inner.length === 0)))
    ) {
      const pane = source.replace(/;$/, '');
      return new Statement({
        source,
        span: null,
        pane,
        value: filled(records[record], records),
        target: declared,
        declared,
        record,
        slot: [0, pane.length],
        type: displayedType(variable),
      });
    }
    if (record && root && root.kind === 'CXXConstructExpr' && (root.inner ?? []).length === 1) {
      root = root.inner![0];
    }
    emptyInitializer =
      !array && Boolean(root) && root!.kind === 'InitListExpr' && (!root!.inner || root!.inner.length === 0);
  } else if (
    (cur.kind === 'BinaryOperator' && cur.opcode === '=') ||
    (cur.kind === 'CXXOperatorCallExpr' &&
      (cur.inner ?? []).length === 3 &&
      operatorName(cur) === 'operator=' &&
      Object.hasOwn(records, recordName(cur)))
  ) {
    const inner = cur.inner!;
    left = inner[inner.length - 2];
    root = inner[inner.length - 1];
    pointerDepth(left, records);
    if (left.kind === 'ParenExpr' && stripParentheses(left).kind === 'DeclRefExpr') {
      throw new Unsupported('a parenthesized variable as assignment target is not supported');
    }
    const leftName = left.referencedDecl?.name ?? '';
    whole =
      left.kind !== 'DeclRefExpr' ||
      Object.hasOwn(references, leftName) ||
      Boolean(scope?.refs.has(leftName));
  } else if (cur.kind === 'CompoundAssignOperator') {
    return analyzeCompound(cur, source, (offset: number) => mapping[offset - start], file, {
      state,
      records,
      references,
      storageTypes,
    }, numbers, punningMem, scope);
  } else if (cur.kind === 'CXXOperatorCallExpr') {
    const operands = coutOperands(cur);
    if (operands.length === 0) {
      throw new Unsupported('empty output expression');
    }
    root = operands[0];
    outSuffix = outputSuffix(operands.slice(1));
    printed = whitespace(root);
    if (stripCasts(root)?.kind === 'StringLiteral') {
      throw new Unsupported('string literal output is not supported');
    }
    if (
      root.kind === 'ImplicitCastExpr' &&
      (root.castKind === 'BitCast' || root.castKind === 'NoOp') &&
      typeSpelling(root) === 'const void *' &&
      (root.inner ?? []).length === 1
    ) {
      root = root.inner![0];
    }
  } else if (scope && cur.kind === 'ReturnStmt') {
    returns = true;
    root = cur.inner?.[0] ?? null;
    // A record is returned by its copy constructor.
    if (root?.kind === 'CXXConstructExpr' && root.inner?.length === 1) root = root.inner[0];
  } else if (scope && cur.kind === 'CallExpr') {
    root = cur;
  } else {
    throw new Unsupported(`unsupported statement: ${cur.kind}`);
  }

  if (root === null && returns) {
    const statement = new Statement({ source, span: null, pane: 'return' });
    statement.returns = true;
    return statement;
  }
  if (root === null) {
    const pane = source.replace(/;$/, '').replace(/\s+$/, '');
    return new Statement({
      source,
      span: null,
      pane,
      target: declared,
      declared,
      pointer,
      slot: [0, pane.length],
      type: displayedType(variable),
      size,
      shape: shapeOf(variable, records),
    });
  }

  const [first, last] = whole ? [start, bounds(cur)[1]] : bounds(root);
  const span: Span = [mapping[first - start], mapping[last - start]];
  let [prefix, suffix] = paneParts(source, span, emptyInitializer);
  let removed = 0;
  if (record && arrayType(record)) {
    if (/[\w\]]$/.test(prefix.trimEnd())) prefix = prefix.trimEnd() + ' = ';
    // Long template spellings stay in the source, where they do not crowd the pane.
    const name = mapping[nameOffset! - start];
    if (name > 21) {
      removed = name;
      prefix = prefix.slice(removed);
    }
  }
  const text = source.slice(span[0], span[1]);
  const spelled = prefix + text + suffix;
  // Array brace lists use the same compact spacing in initializers and assignments.
  const braceSpaces = arrayType(canonicalType(root))
    ? [...spelled.matchAll(/(?<=\{) +| +(?=\})/g)]
    : [];
  const pane = braceSpaces.length ? spelled.replace(/(?<=\{) +| +(?=\})/g, '') : spelled;

  function paneOffset(at: number): number {
    return at - braceSpaces.reduce((total, space) =>
      total + Math.max(0, Math.min(space[0].length, at - space.index)), 0);
  }

  function toPane(offset: number): number {
    const position = mapping[offset - start];
    return paneOffset(position < span[0] ? position - removed : position - span[0] + prefix.length);
  }

  function locate(item: AstNode): Span {
    const [b0, b1] = bounds(item);
    return [toPane(b0), toPane(b1)];
  }

  if (printed !== null) {
    if (whitespaceOutput(text) !== printed) {
      throw new Unsupported("whitespace output is supported as std::endl, '\\n', '\\t' or ' '");
    }
    return new Statement({
      source,
      span,
      pane,
      expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
      result: locate(root),
      outputSuffix: outSuffix,
      printed,
    });
  }

  const evaluator = new Reductions(
    state, locate, records, references, storageTypes, numbers, file, punningMem, scope, pointed
  );
  const names = new Set([...Object.keys(state), ...Object.keys(references)]);
  const typedFor = (conversions: Span[] = []): Typed[] =>
    [
      ...(left !== null ? typedParts(left, locate, names, records, conversions) : []),
      ...typedParts(root, locate, names, records, conversions),
    ].sort(compareTyped);
  if (reference) {
    const bound = evaluator.lvalue(root);
    evaluator.respell(root, bound, pane.slice(...locate(root)));
    if (evaluator.temporary) {
      throw new Unsupported('a reference bound to a temporary is not supported');
    }
    return new Statement({
      source,
      span,
      pane,
      expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
      result: locate(root),
      reductions: evaluator.reductions,
      declared,
      bound,
      destination: [toPane(nameOffset!), toPane(nameOffset!) + written!.length],
      typed: typedFor(),
      slot: [0, toPane(nameOffset!) + written!.length],
      type: displayedType(variable),
    });
  }

  let target = declared;
  let destination: Span | null = null;
  let designation: Reduction[] = [];
  let writePun: PunningAccess | null = null;
  // The left side's reductions after `from`: the references it renames move to the front, and
  // the walk to the storage it names is returned to follow the right side.
  const designate = (left: AstNode, from: number): Reduction[] => {
    target = evaluator.lvalue(left);
    writePun = evaluator.consumePun();
    destination = locate(left);
    evaluator.respell(left, target, pane.slice(...destination));
    let renamed = from;
    while (
      renamed < evaluator.reductions.length &&
      evaluator.reductions[renamed].kind === 'alias'
    ) {
      renamed++;
    }
    const walk = evaluator.reductions.slice(renamed);
    evaluator.reductions = [...evaluator.reductions.slice(from, renamed), ...evaluator.reductions.slice(0, from)];
    return walk;
  };
  // C++17 evaluates the right side first, and a call there can redirect what the left side
  // names. Without calls the order shows nowhere but in the steps, left side first.
  if (left !== null && !scope) designation = designate(left, 0);
  const [value] = evaluator.rvalue(root);
  const rhsTainted = evaluator.exprTainted;
  if (left !== null && scope) designation = designate(left, evaluator.reductions.length);
  evaluator.reductions.push(...designation);
  const typed = typedFor(
    evaluator.reductions.filter(r => r.kind === 'convert').map(r => r.span)
  );
  let slot: Span | null = null;
  if (declared) {
    destination = [toPane(nameOffset!), toPane(nameOffset!) + written!.length];
    const extent = /^ ?\[[^\]]*\]/.exec(pane.slice(destination[1]))?.[0] ?? '';
    slot = [0, destination[1] + extent.length];
  } else if (
    outSuffix !== null &&
    ((value instanceof PoisonedValue && value.bytes.some(b => typeof b === 'number')) || rhsTainted)
  ) {
    throw new Unsupported('printing an endian-dependent punned value is not supported');
  } else if (outSuffix !== null && isPlainObject(value)) {
    throw new Unsupported('only integer and pointer output is supported');
  } else if (outSuffix !== null && integerType(root)?.size === 1) {
    throw new Unsupported('std::cout prints a one-byte integer as a character');
  }
  const statement = new Statement({
    source,
    span,
    pane,
    expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
    result: locate(root),
    value,
    reductions: evaluator.reductions,
    designation,
    target,
    destination,
    declared,
    pointer,
    record,
    outputSuffix: outSuffix,
    // Copies into arrays and their elements can use a short-lived RHS aggregate.
    temporary: evaluator.temporary && !target?.includes('.[') && !arrayType(canonicalType(left)),
    typed,
    slot,
    type: declared ? displayedType(variable) : null,
    size,
    shape: shapeOf(declared ? variable : root, records),
    signs: file.signs(start, end, toPane),
    pun: writePun,
    tainted: rhsTainted,
  });
  statement.returns = returns;
  if (returns || outSuffix !== null) statement.effects = callEffects(file, cur);
  if (scope) statement.settled = evaluator.state;
  return statement;
}

/**
 * `a += b` as `a = a + b`: the pane's original text spells the second form, folded to show the
 * first until the compound read of `a` opens it.
 */
function analyzeCompound(
  node: AstNode,
  source: string,
  toSource: (offset: number) => number,
  file: SourceFile,
  context: {
    state: State;
    records: Record<string, RecordInfo>;
    references: Record<string, string>;
    storageTypes: Record<string, string>;
  },
  numbers: ClangNumbers,
  punningMem: PunningMemory | null = null,
  scope: Scope | null = null
): Statement {
  const { state, records, references, storageTypes } = context;
  const spelling = node.opcode!;
  const operator = spelling.slice(0, -1);
  if (!isTracedOperator(operator)) {
    throw new Unsupported(`unsupported compound assignment ${spelling}`);
  }
  const [left, right] = node.inner ?? [];
  if (!left || !right || pointerDepth(left, records) > 0) {
    throw new Unsupported('pointer arithmetic and comparison are not supported');
  }
  if (left.kind === 'ParenExpr' && stripParentheses(left).kind === 'DeclRefExpr') {
    throw new Unsupported('a parenthesized variable as assignment target is not supported');
  }
  const written = source.replace(/;$/, '').replace(/\s+$/, '');
  const [l0, l1] = bounds(left).map(toSource);
  const [r0] = bounds(right).map(toSource);
  const token = file.tokens.find(token => toSource(token.start) >= l1);
  const t0 = token ? toSource(token.start) : -1;
  const alternative = written.slice(l1, r0).trim();
  if (['and_eq', 'or_eq', 'xor_eq'].includes(alternative)) {
    throw new Unsupported(`${alternative} is not supported; write ${spelling}`);
  }
  if (t0 < 0 || t0 + spelling.length > r0 || written.slice(t0, t0 + spelling.length) !== spelling) {
    throw new Unsupported('macro-expanded statements are not supported');
  }
  const t1 = t0 + spelling.length;
  const copied = written.slice(l0, l1);
  let top = right;
  while (top.kind === 'ImplicitCastExpr' && top.inner?.length === 1) top = top.inner[0];
  const grouped = top.kind === 'BinaryOperator' && needsGroup(operator, top.opcode!);
  const opened = openCompound(written, [t0, t1], copied, operator, grouped);
  const pane = opened.text;
  const toPane = (offset: number): number => {
    const at = toSource(offset);
    return at >= opened.from ? at - opened.from + opened.right : at;
  };
  const locate = (item: AstNode): Span => {
    const [b0, b1] = bounds(item);
    return [toPane(b0), toPane(b1)];
  };
  const copy = opened.left;
  const result: Span = [copy[0], pane.length];
  // Shown as written: the operator stands in for the copy of `a`, the spaces around it for the
  // rest of the hidden text, and the closing parenthesis is not there yet.
  const head = written.slice(0, t0).trimEnd().length;
  const fold: Fold = [
    [head, copy[0], written.slice(head, t0)],
    [copy[0], copy[1], spelling],
    [copy[1], opened.right, written.slice(t1, opened.from)],
    ...(grouped ? [[pane.length - 1, pane.length, ''] as [number, number, string]] : []),
  ];

  const evaluator = new Reductions(state, locate, records, references, storageTypes, numbers, file, punningMem, scope);
  const names = new Set([...Object.keys(state), ...Object.keys(references)]);
  const typed = [
    ...typedParts(left, locate, names, records),
    ...typedParts(right, locate, names, records),
  ].sort(compareTyped);
  // C++17 evaluates the right side first, and a call there can change what the left side names
  // and holds. Without calls the written order shows: the target, its old value, the right side.
  const evaluated = scope ? evaluator.compoundOperand(node) : null;
  const target = evaluator.lvalue(left);
  if (evaluator.consumePun()) {
    throw new Unsupported('compound assignment through a punned pointer is not supported');
  }
  evaluator.respell(left, target, copied);
  const group: Span | null = grouped ? [opened.right - 1, pane.length] : null;
  const value = evaluator.compound(node, target, copy, result, group, evaluated);
  const [first, last] = bounds(node).map(toSource);
  const statement = new Statement({
    source,
    span: [first, last],
    pane,
    fold,
    expr: result,
    result,
    value,
    reductions: evaluator.reductions,
    target,
    destination: locate(left),
    typed,
    shape: shapeOf(left, records),
    signs: file.signs(bounds(node)[0], bounds(node)[1], toPane),
  });
  if (scope) statement.settled = evaluator.state;
  return statement;
}

function storedAt(value: Value, path: string[], newValue: Value): Value {
  if (path.length === 0) {
    return newValue;
  }
  const struct = value as StructValue;
  return { ...struct, [path[0]]: storedAt(fieldOf(struct, path[0]), path.slice(1), newValue) };
}

export function storeResult(
  statement: Statement,
  state: State,
  punningMem: PunningMemory | null = null
): State {
  if (punningMem && statement.target !== null) {
    if (statement.pun) {
      if (typeof statement.value !== 'number') {
        throw new Unsupported('storing a non-numeric value through a punned pointer is not supported');
      }
      return punningMem.writePun(statement.target, statement.pun, statement.value, state);
    }
    punningMem.writeVar(statement.target, statement.value, statement.tainted);
  }
  const after = { ...state };
  if (statement.target !== null) {
    const [owner, ...path] = statement.target.split('.');
    after[owner] = storedAt(after[owner], path, statement.value);
  }
  return after;
}

// Clang's ways of saying that a value of one type cannot be stored where another is needed,
// and whether the slot is an assignment's left side rather than a variable being defined.
// After an alias Clang adds what it stands for, `'size_t *' (aka 'unsigned long *')`.
const AKA = String.raw`(?: \(aka '[^']+'\))?`;
const MISMATCHES: { pattern: RegExp; assigns: boolean }[] = [
  {
    pattern: String.raw`cannot initialize a variable of type '(?<to>[^']+)'${AKA} with an? \w+ of type '(?<from>[^']+)'`,
    assigns: false,
  },
  {
    pattern: String.raw`assigning to '(?<to>[^']+)'${AKA} from (?:incompatible type )?'(?<from>[^']+)'`,
    assigns: true,
  },
  { pattern: String.raw`no viable conversion from '(?<from>[^']+)'${AKA} to '(?<to>[^']+)'`, assigns: false },
  // A struct on the left: overload resolution fails, and the note names the types.
  {
    pattern:
      String.raw`no viable overloaded '='; note: .*?no known conversion from '(?<from>[^']+)'${AKA} ` +
      String.raw`to '(?:const )?(?<to>[^'&]+?)(?: &)?' for 1st argument`,
    assigns: true,
  },
].map(({ pattern, assigns }) => ({ pattern: new RegExp(pattern), assigns }));

/**
 * A last statement that does not compile because its value does not fit its slot.
 *
 * `source` is the statement and `span` its value, for the code highlight; `pane` is the
 * statement in the lessons' notation, `slot` and `value` its two typed parts there.
 */
export interface Mismatch {
  source: string;
  span: Span;
  pane: string;
  slot: Span;
  value: Span;
  needed: string;
  given: string;
  /** How an assignment's left side reaches the storage whose type does not fit. */
  walk: SlotWalk | null;
}

/** The reductions from an assignment's left side to its storage, and the parts typed before them. */
interface SlotWalk {
  reductions: Reduction[];
  typed: Typed[];
  signs: Map<number, string>;
}

/**
 * Split off a final ill-typed statement using Clang's token locations. For an assignment, also
 * the program with the statement assigning its left side to itself, which does compile.
 */
function cutMismatch(
  file: SourceFile,
  error: IllFormed,
  frontend: CompilerFrontend
): [SourceFile, Mismatch, SourceFile | null] {
  const match = MISMATCHES.map(({ pattern, assigns }) => ({ found: pattern.exec(error.message), assigns }))
    .find(({ found }) => found);
  const found = match?.found?.groups;
  const at = error.offset;
  if (!found || at === null) throw error;
  const { tokens, program } = file;
  let point = tokens.findIndex(token => token.start === at);
  if (point < 0) throw error;
  const finish = tokens.findIndex((token, i) => i > point && token.kind === 'semi');
  if (finish < 0) throw error;
  const tail = tokens.slice(finish + 1).map(token => program.slice(token.start, token.end)).join(' ');
  if (tail !== (file.fragment ? '' : '}') && tail !== (file.fragment ? 'return 0 ;' : 'return 0 ; }')) {
    throw error;
  }

  // A first statement leaves nothing to trace before the mismatch.
  let begin = point - 1;
  while (begin >= file.bodyStart && tokens[begin].kind !== 'semi') begin--;
  if (begin < file.bodyStart) throw error;
  const start = tokens[begin + 1].start;
  if (tokens[point].kind === 'equal') {
    point++;
  } else if (tokens[point - 1]?.kind !== 'equal' && tokens[point - 1]?.kind !== 'l_brace') {
    if (tokens[point].kind !== 'identifier' || tokens[point + 1]?.kind !== 'equal') throw error;
    point += 2;
  }
  const braced = tokens[point - 1].kind === 'l_brace' && tokens[finish - 1].kind === 'r_brace';
  const end = tokens[finish].end;
  const [source, mapping] = file.display(start, end);
  const span: Span = [mapping[tokens[point].start - start], mapping[tokens[finish - (braced ? 2 : 1)].end - start]];
  const [prefix, suffix] = paneParts(source, span, false);
  const slot = prefix.trimEnd().replace(/=$/, '').trimEnd();
  if (suffix.trim() || !slot || source.includes('"') || source.includes("'")) throw error;
  const text = source.slice(...span);
  const equal = tokens[point - 1].kind === 'equal' ? point - 1 : point - 2;
  const assigned = match!.assigns && tokens[equal]?.kind === 'equal'
    ? program.slice(start, tokens[equal].start).trimEnd()
    : null;
  const selfAssigned = assigned === null
    ? null
    : file.replaced(tokens[equal + 1].start, tokens[finish - 1].end, assigned, frontend);
  const valueText = program.slice(tokens[point].start, tokens[finish - (braced ? 2 : 1)].end);
  // Clang's error names an array's element by the type behind its alias, or as `value_type`.
  const [given, needed] = expressionTypes(
    file, start, end, assigned === null ? [valueText] : [valueText, assigned], frontend
  );
  return [
    file.without(start, end, frontend),
    {
      source,
      span,
      pane: prefix + text,
      slot: [0, slot.length],
      value: [prefix.length, prefix.length + text.length],
      needed: needed ?? displayed(found.to),
      given: given ?? displayed(found.from),
      walk: null,
    },
    selfAssigned,
  ];
}

/**
 * The displayed types of `expressions` in place of the statement at `[start, end)`; none when
 * one of them has no type on its own, as a brace list.
 */
function expressionTypes(
  file: SourceFile, start: number, end: number, expressions: string[], frontend: CompilerFrontend
): string[] {
  try {
    const probe = file.replaced(start, end, expressions.map(text => `(void)(${text});`).join(' '), frontend);
    const [ast] = probe.ast(frontend);
    resolveArrayAliases(ast);
    spellTypes(ast, probe);
    return (ast.inner ?? [])
      .filter(node => node.kind === 'CStyleCastExpr' && node.castKind === 'ToVoid')
      .slice(-expressions.length)
      .map(node => displayedType(node.inner![0]));
  } catch (error) {
    if (error instanceof Unsupported) return [];
    throw error;
  }
}

/**
 * How the mismatch's slot reaches its storage, from the self-assignment that stands in for the
 * statement: `*p = *p` walks `*p` as `*p = 8` would, had its types fit. None when it cannot
 * be evaluated, such as through a null pointer: the slot is then shown as written.
 */
function walkSlot(selfAssigned: SourceFile, mismatch: Mismatch, frontend: CompilerFrontend): SlotWalk | null {
  let statements: Statement[];
  try {
    [statements] = analyzeSource(selfAssigned, frontend);
  } catch (error) {
    if (error instanceof Unsupported) return null;
    throw error;
  }
  const statement = statements[statements.length - 1];
  const [start, end] = mismatch.slot;
  const slot = mismatch.pane.slice(start, end);
  if (statement.destination?.[0] !== start || statement.pane.slice(start, end) !== slot) return null;
  return {
    reductions: statement.designation,
    typed: statement.typed.filter(([span]) => start <= span[0] && span[1] <= end),
    signs: statement.signs,
  };
}

function recordSource({ program }: SourceFile, start: number, finish: number): string {
  const line = Math.max(program.lastIndexOf('\n', start - 1), program.lastIndexOf('\r', start - 1)) + 1;
  const indent = program.slice(line, start);
  return dedent((/^[ \t]*$/.test(indent) ? indent : '') + program.slice(start, finish).replace(/\r\n?/g, '\n'));
}

/**
 * The integer aliases the program spells that the builtin table does not know (`streamsize`),
 * by bare spelling, with the builtin type Clang resolved each to.
 */
function integerAliases(node: AstNode, found: Record<string, string> = {}): Record<string, string> {
  if (node.type) {
    const name = bareSpelling(displayedType(node));
    const canonical = bareSpelling(canonicalType(node));
    if (!integerSpelled(name) && Object.hasOwn(INTEGERS, canonical)) found[name] = canonical;
  }
  for (const child of node.inner ?? []) {
    if (child) integerAliases(child, found);
  }
  return found;
}

/** The program's statements, its records and the integer aliases it spells. */
export function analyzeWithFrontend(
  source: string,
  frontend: CompilerFrontend
): [Statement[], Record<string, RecordInfo>, Record<string, string>] {
  const [statements, records, aliases] = analyzeSource(new SourceFile(source, frontend), frontend);
  return [statements, records, aliases];
}

/** Whether a using-directive's tokens name the standard library's namespace itself. */
/** Whether `node` is `using namespace std;`. */
function opensStdAt(file: SourceFile, node: AstNode): boolean {
  return node.kind === 'DeclStmt' && node.inner?.[0]?.kind === 'UsingDirectiveDecl' &&
    opensStdNamespace(file.tokenText(...bounds(node)));
}

function opensStdNamespace(directive: string): boolean {
  return directive === 'usingnamespacestd;' || directive === 'usingnamespace::std;';
}

function buildPunningMemory(inner: AstNode[], records: Record<string, RecordInfo>): PunningMemory {
  let cursor = FIRST_ADDRESS;
  const specs: PunningVarSpec[] = [];
  for (const node of inner) {
    if (node.kind !== 'DeclStmt') continue;
    const children = node.inner ?? [];
    if (children.length === 1 && children[0]?.kind === 'CXXRecordDecl') {
      throw new Unsupported('punning traces support integer and pointer variables only');
    }
    if (children.length !== 1 || children[0]?.kind !== 'VarDecl') continue;
    const v = children[0];
    const spelling = typeSpelling(v);
    if (spelling.endsWith('&')) {
      throw new Unsupported('punning traces support integer and pointer variables only');
    }
    const depth = pointerDepth(v, records);
    const intInfo = depth === 0 ? integerType(v, records) : null;
    if ((depth === 0 && !intInfo) || depth > 1) {
      throw new Unsupported('punning traces support integer and single-level pointer variables only');
    }
    if (depth === 1) {
      const base = canonicalType(v).replace(/\s*\*$/, '').trim();
      if (base !== 'void' && !integerNamed(base, records)) {
        throw new Unsupported('punning traces support pointers to integers or void* only');
      }
    }
    const size = depth > 0 ? POINTER_SIZE : intInfo!.size;
    cursor = Math.ceil(cursor / size) * size;
    specs.push({
      name: v.name ?? '',
      address: cursor,
      size,
      pointer: depth > 0,
      signed: intInfo ? intInfo.signed : false,
    });
    cursor += size;
  }
  return new PunningMemory(specs);
}

function analyzeSource(
  file: SourceFile,
  frontend: CompilerFrontend,
  punning = false,
  [ast, globalCount] = file.ast(frontend),
  ascending = false
): [Statement[], Record<string, RecordInfo>, Record<string, string>, PunningMemory | null, State[]] {
  resolveArrayAliases(ast);
  spellTypes(ast, file);
  const records = layoutsFromFrontend(ast, file.program, frontend);
  const statements: Statement[] = [];
  const states: State[] = [];
  let state: State = {};
  const references: Record<string, string> = {};
  const storageTypes: Record<string, string> = {};
  const numbers = new ClangNumbers(frontend);
  const inner = ast.inner ?? [];
  const punningMem = punning ? buildPunningMemory(inner, records) : null;
  let opensStd = false;
  for (let i = 0; i < inner.length; i++) {
    const node = inner[i];
    if (node.kind === 'ReturnStmt') {
      const children = node.inner ?? [];
      if (
        children.length === 1 &&
        children[0]?.kind === 'IntegerLiteral' &&
        children[0]?.value === '0' &&
        i === inner.length - 1
      ) {
        continue;
      }
      throw new Unsupported('only a final return 0 is supported');
    }
    if (opensStdAt(file, node)) {
      opensStd = true;
      continue;
    }
    // Past the end of an array lies whatever the variables declared so far put there.
    const pointed = (pointer: Pointer): string | null => {
      const { variables } = laidOut(statements, records, punningMem, false, ascending);
      return pointedCell(
        pointer.target!, pointer.ahead, storageAddresses(variables), storageSizes(variables), leaves(variables)
      );
    };
    const statement = analyzeStatement(
      node, file, state, records, references, storageTypes, numbers, punningMem, null, pointed
    );
    statement.global = i < globalCount;
    statement.opensStd = opensStd;
    opensStd = false;
    if (statement.declared && statements.some(earlier => earlier.temporary)) {
      throw new Unsupported(
        'a declaration after a materialized temporary needs a separate memory-layout visualization'
      );
    }
    statements.push(statement);
    if (statements.length > MAX_STATEMENTS) {
      throw new Unsupported('too many statements');
    }
    state = punningMem ? storeResult(statement, state, punningMem) : hooks.after(statement, state);
    states.push(state);
    if (statement.bound && statement.declared) {
      references[statement.declared] = statement.bound;
    }
    if (Object.keys(state).length > MAX_VARIABLES) {
      throw new Unsupported('too many variables');
    }
  }
  if (Object.keys(state).length === 0) {
    throw new Unsupported('a variable timeline requires at least one variable');
  }
  return [statements, records, integerAliases(ast), punningMem, states];
}

// Functions --------------------------------------------------------------------------------

/** A program with functions runs at most this many statements and keeps this many variables. */
const MAX_CALL_STATEMENTS = 30;
const MAX_LIVE_VARIABLES = 12;
/** The bytes under a called frame's variables: the saved frame pointer and the return address. */
const BOOKKEEPING = 16;
/** How the listing indents a function's statements. */
const INDENT = '    ';

/** What `SourceFile.ast` finds: main's body, its global declarations, the functions and main. */
type Parsed = [AstNode, number, AstNode[], AstNode];

/** Where a statement runs: its frame, and the reference parameters whose names stand for targets. */
class Scope {
  readonly program: Program;
  readonly frame: string;
  readonly refs: ReadonlySet<string>;

  constructor(program: Program, frame: string, refs: ReadonlySet<string> = new Set()) {
    this.program = program;
    this.frame = frame;
    this.refs = refs;
  }

  /** The variable `name` in memory: `name@frame`, or just `name` in main. */
  key(name: string): string {
    return this.frame === 'main' ? name : `${name}@${this.frame}`;
  }
}

/** An argument: the parameter it initializes, where the pane spells it, and its value. */
interface Passed {
  readonly param: Slot;
  readonly span: Span;
  readonly value: Value;
  /** What a pointer or a reference argument points to. */
  readonly target: string | null;
}

/** A statement that ran, at `line` of the listing, with memory around it. */
interface Executed {
  readonly statement: Statement;
  readonly line: number;
  readonly before: State;
  readonly after: State;
}

/** One run of a function, in its own `frame`. */
interface Activation {
  readonly frame: string;
  readonly fn: FunctionInfo;
  readonly scope: Scope;
  /** Memory once the frame is allocated, before the arguments are passed. */
  readonly allocated: State;
  readonly statements: readonly Executed[];
  /** Whether the function ends at its closing brace rather than at a `return`. */
  readonly implicit: boolean;
  /** Memory as the function ends, its frame still there. */
  readonly finished: State;
  /** What the call evaluates to; `undefined` for a function that returns nothing. */
  readonly value: Value | undefined;
}

/** A parameter or a local variable, as its frame lays it out. */
interface Slot {
  readonly name: string;
  readonly node: AstNode;
  readonly size: number;
  readonly alignment: number;
  readonly pointer: boolean;
  /** A reference parameter: a pointer cell holding its target's address. */
  readonly ref: boolean;
  readonly record: string | null;
  readonly param: boolean;
}

/** A function and the lines of the listing that spell it. */
interface FunctionInfo {
  readonly name: string;
  readonly params: readonly Slot[];
  readonly locals: readonly Slot[];
  readonly body: readonly AstNode[];
  readonly returnsValue: boolean;
  /** The header's line, each statement's line, and the closing brace's line. */
  readonly line: number;
  readonly lines: readonly number[];
  readonly end: number;
}

/** A frame as it is allocated: `base` is where its bookkeeping bytes start, none for main. */
interface FrameInfo {
  readonly id: string;
  readonly fn: FunctionInfo;
  readonly base: number | null;
}

function slotOf(node: AstNode, param: boolean, records: Record<string, RecordInfo>): Slot {
  const name = node.name;
  if (!name) throw new Unsupported('unnamed parameters are not supported');
  const spelling = typeSpelling(node);
  if (spelling.endsWith('&&')) throw new Unsupported('rvalue references are not supported');
  const ref = spelling.endsWith('&');
  if (ref && !param) throw new Unsupported('a reference variable in a program with functions is not supported');
  const pointer = pointerDepth(ref ? referred(node) : node, records) > 0 || ref;
  const aggregate = recordName(node);
  const record = !pointer && Object.hasOwn(records, aggregate) ? aggregate : null;
  const size = pointer
    ? POINTER_SIZE
    : record
      ? records[record].size
      : (integerType(node, records) ?? floatType(node, records))?.size;
  if (!size) throw new Unsupported('only integer, floating, pointer and struct variables are supported');
  const alignment = record ? records[record].alignment : size;
  return { name, node, size, alignment, pointer, ref, record, param };
}

function body(fn: AstNode): AstNode {
  return (fn.inner ?? []).find(child => child.kind === 'CompoundStmt')!;
}

/**
 * The functions of a program and their runs: the listing they make, the frames they allocate
 * and where their variables are, laid out upward from main with bookkeeping bytes under each
 * called frame.
 */
class Program {
  readonly functions = new Map<string, FunctionInfo>();
  /** The listing, and the span of each statement's expression in its line. */
  readonly source: string[] = [];
  readonly spans: (Span | null)[] = [];
  readonly frames: FrameInfo[] = [];
  /** Each variable's address, by its key. */
  readonly addresses: Record<string, number> = {};
  /** The output statements of the functions, left out of the replay but for their calls. */
  readonly silenced: Silenced[] = [];
  /** Whether a run read a local no one wrote, which compile-time replay cannot evaluate. */
  indeterminate = false;
  /** Each scalar variable's size, by its key. */
  private readonly sizes: Record<string, number> = {};
  /** Every placed object's size, including aggregates, by its key. */
  private readonly objectSizes: Record<string, number> = {};
  /** What gone frames left in memory: a number at an address, of a size. */
  private readonly left = new Map<number, { size: number; value: number }>();
  private readonly storageTypes: Record<string, string> = {};
  /** Where each frame's variables end. */
  private readonly tops = new Map<string, number>();
  private readonly running: string[] = [];
  private readonly calls = new Map<string, number>();
  private executed = 0;
  private readonly file: SourceFile;
  private readonly records: Record<string, RecordInfo>;
  private readonly numbers: ClangNumbers;

  constructor(file: SourceFile, records: Record<string, RecordInfo>, numbers: ClangNumbers) {
    this.file = file;
    this.records = records;
    this.numbers = numbers;
  }

  /** Lists the function `node` with the statements of its `statements`, by default its body. */
  define(node: AstNode, statements: AstNode[] = body(node).inner ?? []): FunctionInfo {
    const params = (node.inner ?? []).filter(child => child.kind === 'ParmVarDecl');
    if (params.some(param => param.inner?.length)) throw new Unsupported('default arguments are not supported');
    const result = (node.type?.qualType ?? '').replace(/\s*\(.*$/, '');
    if (result.endsWith('&')) throw new Unsupported('returning a reference is not supported');
    const opening = bounds(body(node))[0];
    const header = this.file.display(bounds(node)[0], this.file.tokens.filter(token => token.end <= opening).at(-1)!.end)[0];
    const line = this.list(`${header} {`);
    const lines = statements.map(statement => {
      const { cur, start, finish, source } = listed(this.file, statement);
      if (cur.kind === 'CXXOperatorCallExpr' && operatorName(cur) === 'operator<<') {
        this.silenced.push({ span: [start, finish], effects: callEffects(this.file, cur) });
      }
      return this.list(INDENT + source);
    });
    const info: FunctionInfo = {
      name: node.name ?? '',
      params: params.map(param => slotOf(param, true, this.records)),
      locals: statements.flatMap(statement =>
        statement.kind === 'DeclStmt' && statement.inner?.length === 1 && statement.inner[0].kind === 'VarDecl'
          ? [slotOf(statement.inner[0], false, this.records)]
          : []),
      body: statements,
      returnsValue: result !== 'void',
      line,
      lines,
      end: this.list('}'),
    };
    if (info.name !== 'main') this.functions.set(info.name, info);
    return info;
  }

  /** Runs `main`, the statements after `opensStd` with `using namespace std;` before them. */
  run(main: FunctionInfo, opensStd: ReadonlySet<AstNode>): ReturnType<Program['execute']> {
    const scope = new Scope(this, 'main');
    this.frames.push({ id: 'main', fn: main, base: null });
    this.tops.set('main', this.place(scope, main.locals, FIRST_ADDRESS));
    return this.execute(main, scope, this.declared(scope, main.locals, {}), opensStd);
  }

  /**
   * Runs `fn`, called from `caller` with `passed` in memory `state`: the run, and memory once
   * its frame is gone.
   */
  invoke(fn: FunctionInfo, passed: readonly Passed[], state: State, caller: string): { activation: Activation; after: State } {
    if (this.running.includes(fn.name)) throw new Unsupported('recursion is not supported');
    const count = (this.calls.get(fn.name) ?? 0) + 1;
    this.calls.set(fn.name, count);
    const frame = `${fn.name}#${count}`;
    const scope = new Scope(this, frame, new Set(fn.params.filter(param => param.ref).map(param => param.name)));
    const base = alignUp(this.tops.get(caller)!, POINTER_SIZE);
    this.frames.push({ id: frame, fn, base });
    this.tops.set(frame, this.place(scope, [...fn.params, ...fn.locals], base + BOOKKEEPING));
    const allocated = this.declared(scope, fn.params, state);
    const passing = { ...allocated, ...Object.fromEntries(passed.map(arg => [scope.key(arg.param.name), arg.value])) };
    this.running.push(fn.name);
    const { statements, returned, finished } = this.execute(fn, scope, this.declared(scope, fn.locals, passing));
    this.running.pop();
    if (fn.returnsValue && !returned) throw new Unsupported(`${fn.name} must end with a return`);
    const value = fn.returnsValue ? returned!.value : undefined;
    const own = (name: string): boolean => name.split('.')[0].endsWith(`@${frame}`);
    const after = Object.fromEntries(Object.entries(finished).filter(([name]) => !own(name)));
    const dangles = (item: Value | undefined): boolean =>
      item instanceof Pointer ? item.target !== null && own(item.target) : isPlainObject(item) && Object.values(item).some(dangles);
    if (dangles(value) || Object.values(after).some(dangles)) {
      throw new Unsupported('a pointer to a local variable outlives its function');
    }
    this.leave([...fn.params, ...fn.locals].map(slot => scope.key(slot.name)), finished);
    const activation = { frame, fn, scope, allocated, statements, implicit: !returned, finished, value };
    return { activation, after };
  }

  /**
   * The number a gone frame left where variable `key` now is, of its size, if one did: what
   * reading it before writing it gets on a typical unoptimised build.
   */
  leftover(key: string): number | null {
    const held = this.left.get(this.addresses[key]);
    return held && held.size === this.sizes[key] ? held.value : null;
  }

  /** Memory as a frame with variables `keys` leaves it: each scalar's number stays behind. */
  private leave(keys: readonly string[], finished: State): void {
    for (const key of keys) {
      this.leaveValue(key, finished[key]);
    }
  }

  private leaveValue(key: string, value: Value | undefined): void {
    if (isPlainObject(value)) {
      for (const [member, item] of Object.entries(value)) {
        this.leaveValue(`${key}.${member}`, item);
      }
      return;
    }
    const address = this.addresses[key];
    const size = this.sizes[key];
    if (size === undefined) return;
    // A variable no one wrote leaves what was there before; anything else replaces it.
    if (value === null && this.left.get(address)?.size === size) return;
    for (const [at, held] of this.left) {
      if (at < address + size && address < at + held.size) this.left.delete(at);
    }
    if (typeof value === 'number') this.left.set(address, { size, value });
  }

  /** Runs the statements of `fn` from `state`: each with memory around it, and the `return`. */
  private execute(fn: FunctionInfo, scope: Scope, state: State, opensStd: ReadonlySet<AstNode> = new Set()): {
    statements: Executed[]; returned: Statement | null; finished: State;
  } {
    const statements: Executed[] = [];
    let returned: Statement | null = null;
    const limit = (live: State): void => {
      if (Object.keys(live).length > MAX_LIVE_VARIABLES) throw new Unsupported('too many variables');
    };
    limit(state);
    fn.body.forEach((node, i) => {
      const live = flatten(state);
      const pointed = (pointer: Pointer): string | null =>
        pointedCell(pointer.target!, pointer.ahead, this.addresses, this.objectSizes, live);
      const statement = analyzeStatement(
        node, this.file, state, this.records, {}, this.storageTypes, this.numbers, null, scope, pointed
      );
      statement.opensStd = opensStd.has(node);
      if (statement.typeOnly) throw new Unsupported('a struct definition inside a function is not supported');
      if (statement.returns && i !== fn.body.length - 1) {
        throw new Unsupported('a return before the end of a function is not supported');
      }
      if (statement.returns && fn.name === 'main' && statement.value !== 0) {
        throw new Unsupported('only a final return 0 is supported');
      }
      const after = hooks.after(statement, statement.settled ?? state);
      const line = fn.lines[i];
      statements.push({ statement, line, before: state, after });
      this.spans[line] = statement.span && [statement.span[0] + INDENT.length, statement.span[1] + INDENT.length];
      if (++this.executed > MAX_CALL_STATEMENTS) throw new Unsupported('too many statements');
      limit(after);
      if (statement.returns) returned = statement;
      state = after;
    });
    return { statements, returned, finished: state };
  }

  /** Memory with `slots` of `scope` declared, not yet holding values. */
  private declared(scope: Scope, slots: readonly Slot[], state: State): State {
    const result = { ...state };
    for (const slot of slots) {
      const key = scope.key(slot.name);
      result[key] = slot.record ? filled(this.records[slot.record], this.records) : null;
      if (!slot.ref) stored(this.storageTypes, key, slot.node, slot.record, this.records);
    }
    return result;
  }

  /** Lays out `slots` of `scope` upward from `start`; returns where they end. */
  private place(scope: Scope, slots: readonly Slot[], start: number): number {
    let cursor = start;
    for (const slot of slots) {
      cursor = alignUp(cursor, slot.alignment);
      const key = scope.key(slot.name);
      this.addresses[key] = cursor;
      this.objectSizes[key] = slot.size;
      if (slot.record) {
        this.placeFields(key, cursor, this.records[slot.record]);
      } else {
        this.sizes[key] = slot.size;
      }
      cursor += slot.size;
    }
    return cursor;
  }

  private placeFields(prefix: string, base: number, record: RecordInfo): void {
    for (const field of record.fields) {
      const path = `${prefix}.${field.name}`;
      const address = base + field.offset;
      this.addresses[path] = address;
      this.objectSizes[path] = field.size;
      if (field.kind === 'struct' && field.type && Object.hasOwn(this.records, field.type)) {
        this.placeFields(path, address, this.records[field.type]);
      } else {
        this.sizes[path] = field.size;
      }
    }
  }

  private list(text: string): number {
    this.source.push(text);
    this.spans.push(null);
    return this.source.length - 1;
  }
}

function alignUp(at: number, alignment: number): number {
  return Math.ceil(at / alignment) * alignment;
}

/**
 * The trace of a program with functions: its listing, a frame for each call and its steps
 * through main, into each call and back. Types, bits and punning are not drawn here.
 */
function traceCalls(file: SourceFile, frontend: CompilerFrontend, options: TraceOptions, parsed: Parsed): ExecutionTrace {
  if (options.types || options.bits || options.punning) {
    throw new Unsupported('a program with functions is traced without types, bits or punning');
  }
  const [ast, globalCount, definitions, mainNode] = parsed;
  resolveArrayAliases(ast);
  definitions.forEach(resolveArrayAliases);
  const records = layoutsFromFrontend(ast, file.program, frontend, { functions: definitions });
  const numbers = new ClangNumbers(frontend);
  const inner = ast.inner ?? [];
  const structs = Object.fromEntries(inner.slice(0, globalCount).flatMap(node => {
    const { definition } = analyzeStatement(node, file, {}, records, {}, {}, numbers);
    return definition ? [definition] : [];
  }));
  const program = new Program(file, records, numbers);
  definitions.forEach(definition => program.define(definition));
  const statements: AstNode[] = [];
  const opensStd = new Set<AstNode>();
  let opening = false;
  for (const node of inner.slice(globalCount)) {
    if (opensStdAt(file, node)) {
      opening = true;
      continue;
    }
    if (opening) opensStd.add(node);
    opening = false;
    statements.push(node);
  }
  const main = program.define(mainNode, statements);
  const { statements: executed, returned, finished } = program.run(main, opensStd);
  const defined = executed.findIndex(run => run.statement.undefined);
  const replayed = defined < 0 ? executed : executed.slice(0, defined);
  if (!program.indeterminate) verifyReplay(
    frontend,
    file.replayPreambleWith(definitions, program.silenced),
    replaySteps(replayed.map(run => run.statement), replayed.map(run => run.after))
  );

  const colors = new Map<string, number>();
  const shades: Record<string, number> = {};
  const variables: TraceVariable[] = program.frames.flatMap(({ id, fn }) => [...fn.params, ...fn.locals].map(slot => {
    // Every activation of a function draws a variable in the same color.
    const shared = `${fn.name} ${slot.name}`;
    if (!colors.has(shared)) colors.set(shared, colors.size);
    const color = colors.get(shared)!;
    const address = program.addresses[id === 'main' ? slot.name : `${slot.name}@${id}`];
    const { name } = slot;
    const variable: TraceVariable = slot.record
      ? struct(name, records[slot.record].name, address, slot.size, traceFields(records[slot.record], records, shades), color)
      : {
        ...scalar(name, address, slot.size, slot.pointer ? 'ptr' : 'int', color, null,
          !slot.pointer && floatType(slot.node, records) !== null),
        ...(slot.ref ? { ref: true as const } : {}),
      };
    if (id !== 'main') variable.frame = id;
    if (slot.param) variable.param = true;
    return variable;
  }));
  if (variables.length === 0) throw new Unsupported('a variable timeline requires at least one variable');

  const renderer = new Renderer(storageAddresses(variables), leaves(variables), storageSizes(variables));
  for (const run of executed) renderer.statement(run.line, run.statement, run.before, run.after);
  if (!returned) renderer.add(main.end, new Pane('return 0'), null, finished);
  renderer.steps[renderer.steps.length - 1].hold = 3;
  const result: ExecutionTrace = {
    format: FORMAT,
    source: program.source,
    spans: program.spans,
    frames: program.frames.map(({ id, fn, base }) => ({
      id, fn: fn.name, line: fn.line, end: fn.end, ...(base === null ? {} : { base }),
    })),
    variables,
    steps: renderer.steps,
  };
  if (Object.keys(structs).length > 0) result.types = structs;
  validated(result);
  return result;
}

// Memory -----------------------------------------------------------------------------------

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

function pyMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

export function normalizeAddresses(
  addresses: Record<string, number>,
  sizes: Record<string, number>
): Record<string, number> {
  const alignment = Math.max(...Object.values(sizes));
  const lowest = Math.min(...Object.values(addresses));
  const base = lowest - pyMod(lowest, alignment);
  const result: Record<string, number> = {};
  for (const [name, address] of Object.entries(addresses)) {
    result[name] = FIRST_ADDRESS + address - base;
  }
  return result;
}

/** Compare known leaves and bindings against the objects in Clang's constant expression. */
function replaySteps(statements: Statement[], states: State[]): ReplayStep[] {
  return statements.map((statement, i) => {
    const checks: string[] = [];
    for (const [name, value] of Object.entries(flatten(states[i]))) {
      if (value === null) continue;
      const path = codeName(name);
      if (value instanceof Pointer) {
        const pointee = value.target && `&${codeName(value.target)}${value.ahead ? ` + ${value.ahead}` : ''}`;
        checks.push(pointee ? `__course_points_to(${path}, ${pointee})` : `${path} == nullptr`);
      } else if (typeof value === 'number') {
        const literal = Number.isSafeInteger(value) && !Object.is(value, -0)
          ? numberSpelling(value, 'long long') : numberSpelling(value, 'double');
        checks.push(`__course_equal(${path}, ${literal})`);
      }
    }
    if (statement.bound && statement.declared) {
      checks.push(`__course_points_to(&${statement.declared}, &${codeName(statement.bound)})`);
    }
    // Output does not run in a constant expression, and main's `return 0` would end it.
    const omitted = statement.outputSuffix !== null || statement.returns;
    return {
      source: omitted ? statement.effects : statement.source,
      global: statement.global,
      opensStd: statement.opensStd,
      checks,
    };
  });
}

// Rendering --------------------------------------------------------------------------------

function spaceless(text: string): string {
  return text.replace(/\s+/g, '');
}

/** The pane as reductions replace parts of its original text, innermost first. */
class Pane {
  original: string;
  edits: [number, number, string][];
  // The typed parts, in original coordinates; `slot` is one of them.
  typed: Typed[];
  slot: Span | null;
  fold: Fold;

  constructor(text: string, typed: Typed[] = [], slot: Span | null = null, fold: Fold | null = null) {
    this.fold = fold ?? [];
    this.edits = this.fold.map(edit => [...edit]); // [start, end, text] in original coordinates
    this.original = text;
    this.typed = [...typed];
    this.slot = slot;
  }

  /**
   * Show the original text the fold hid, with `[start, end)` replaced; returns the span that
   * `[start, end)` covered in the folded text.
   */
  unfold(start: number, end: number, newText: string, type: string): Span {
    const span = this.locate(start, end);
    this.edits = this.edits.filter(edit => !this.fold.some(([s, e]) => s === edit[0] && e === edit[1]));
    this.fold = [];
    this.replace(start, end, newText, type);
    return span;
  }

  /** The typed parts of the current text, in order. */
  get types(): TypedPart[] {
    return [...this.typed].sort(compareTyped).map(([[start, end], type]) => {
      const part: TypedPart = { span: this.locate(start, end), type };
      if (this.slot && this.slot[0] === start && this.slot[1] === end) part.slot = true;
      return part;
    });
  }

  /** Whether `[start, end)` lies strictly inside one of the pane's typed parts. */
  insideTyped(start: number, end: number): boolean {
    const same = ([begin, finish]: Span): boolean => begin === start && finish === end;
    return this.typed.some(([span]) => span[0] <= start && end <= span[1] && !same(span));
  }

  /**
   * The original `[start, end)` is now one value of `type`: its parts are no longer. Inside a
   * typed part (the `rs` of `rs.f`) nothing changes: the part keeps its type.
   */
  retype(start: number, end: number, type: string | null): void {
    const same = ([begin, finish]: Span): boolean => begin === start && finish === end;
    if (this.insideTyped(start, end)) return;
    const kept = type || this.typed.find(([span]) => same(span))?.[1];
    this.typed = this.typed.filter(([span]) => !(start <= span[0] && span[1] <= end));
    if (kept) this.typed.push([[start, end], kept]);
  }

  get text(): string {
    const parts: string[] = [];
    let cursor = 0;
    for (const [start, end, newText] of this.edits) {
      parts.push(this.original.slice(cursor, start), newText);
      cursor = end;
    }
    return parts.join('') + this.original.slice(cursor);
  }

  locate(start: number, end: number): Span {
    const shift = (at: number): number => {
      let delta = 0;
      for (const [begin, finish, newText] of this.edits) {
        if (finish <= at) {
          delta += newText.length - (finish - begin);
        }
      }
      return at + delta;
    };
    return [shift(start), shift(end)];
  }

  read(start: number, end: number): string {
    const [first, last] = this.locate(start, end);
    return this.text.slice(first, last);
  }

  /**
   * Replace the original `[start, end)`; returns the span it covered in the old text. The new
   * text has `type`, or keeps the type the span had as a whole.
   */
  replace(start: number, end: number, newText: string, type: string | null = null): Span {
    const span = this.locate(start, end);
    this.retype(start, end, type);
    const filtered = this.edits.filter(edit => !(start <= edit[0] && edit[1] <= end));
    filtered.push([start, end, newText]);
    filtered.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    this.edits = filtered;
    return span;
  }
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Pointer && b instanceof Pointer) {
    return a.target === b.target && a.ahead === b.ahead;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => valuesEqual(a[k], b[k]));
  }
  return false;
}

/** A pane as a step shows it: its text, where the expression stands, and its typed parts. */
interface PaneView {
  text: string;
  expr: Span | null;
  types: TypedPart[];
}

/** Turns analyzed statements and their (observed) states into unified trace steps. */
class Renderer {
  addresses: Record<string, number>;
  cells: Record<string, { size: number }>;
  sizes: Record<string, number>;
  // Types are drawn only where an example asks for them: elsewhere they are noise.
  types: boolean;
  refs: Record<string, string> | null;
  order: string[];
  steps: TraceStep[];
  stdout: string;
  /** The running function's frame, and the callers waiting for it, outermost first. */
  frame = 'main';
  stack: Suspended[] = [];

  constructor(
    addresses: Record<string, number>,
    cells: Record<string, { size: number }>,
    sizes: Record<string, number>,
    hasReferences = false,
    types = false
  ) {
    this.addresses = addresses;
    this.cells = cells;
    this.sizes = sizes;
    this.types = types;
    this.refs = hasReferences ? {} : null;
    const keys = Object.keys(cells);
    this.order = keys.sort((a, b) => addresses[a] - addresses[b]);
    this.steps = [];
    this.stdout = '';
  }

  printed(pointer: Pointer): string {
    const address = this.stored(pointer) as number;
    return address ? `0x${address.toString(16).padStart(16, '0')}` : '0';
  }

  /** The cell `pointer` points at: past the end of an array, whatever lies there, if anything. */
  pointedCell(pointer: Pointer, cells: Record<string, unknown> = this.cells): string | null {
    return pointer.target && pointedCell(pointer.target, pointer.ahead, this.addresses, this.sizes, cells);
  }

  /**
   * A value as the pane spells it. The records nested in it carry their names, as `{1, N{2, 3}}`,
   * and so does the record itself when `named`, where nothing else in the pane names its type.
   */
  show(value: Value, shape: Shape, named = false): string {
    if (value instanceof PoisonedValue) return value.text;
    if (isPlainObject(value)) {
      const record = shape !== null && typeof shape === 'object' ? shape : null;
      const fields = record?.fields ?? {};
      return `${(named && record?.record) || ''}{${Object.entries(value)
        .map(([field, item]) => this.show(item, fields[field] ?? null, true))
        .join(', ')}}`;
    }
    const val = this.stored(value);
    if (typeof val !== 'number') return String(val);
    return displayNumber(val, typeof shape === 'number' ? shape : null);
  }

  stored(value: Value): StoredCellValue {
    if (value instanceof Pointer) {
      return value.target ? addressOf(value.target, value.ahead, this.addresses, this.sizes) : 0;
    }
    if (value instanceof PoisonedValue) {
      return value.text;
    }
    if (typeof value !== 'number') throw new Error('only an integer or a pointer is stored in a cell');
    return value;
  }

  add(
    line: number,
    pane: Pane,
    expr: Span | null,
    state: State,
    op: TraceOperation | null = null,
    hold = 1.0
  ): void {
    const view = { text: pane.text, expr: expr && pane.locate(expr[0], expr[1]), types: pane.types };
    this.push(line, view, state, op, hold);
  }

  /** A step that shows `view`, a pane the `Pane` holds no edits for. */
  private push(line: number, view: PaneView, state: State, op: TraceOperation | null, hold = 1.0): void {
    const flat = flatten(state);
    const values: Record<string, StoredCellValue> = {};
    for (const name of this.order) {
      values[name] = !Object.hasOwn(flat, name)
        ? null
        : flat[name] === null
          ? UNKNOWN
          : this.stored(flat[name]);
    }
    const targets: Record<string, string> = {};
    for (const [name, value] of Object.entries(flat)) {
      const cell = value instanceof Pointer && this.pointedCell(value, flat);
      if (cell) targets[name] = cell;
    }
    const step: TraceStep = {
      line,
      pane: view.text,
      op,
      stdout: this.stdout,
      hold,
      values,
      targets,
    };
    if (view.expr) step.expr = view.expr;
    if (this.frame !== 'main') step.frame = this.frame;
    if (this.stack.length) step.stack = this.stack.map(suspended => ({ ...suspended }));
    this.typedAs(step, view.types);
    if (this.refs !== null) {
      step.refs = { ...this.refs };
    }
    this.steps.push(step);
  }

  /** Give a step the pane's types, in a trace that shows them. */
  retyped(step: TraceStep, pane: Pane): void {
    this.typedAs(step, pane.types);
  }

  private typedAs(step: TraceStep, types: TypedPart[]): void {
    if (this.types && types.length) step.types = types;
    else delete step.types;
  }

  /**
   * A step for each reduction that changes the pane, from the state `before` the statement;
   * returns the state the calls among them leave.
   */
  reduce(
    line: number,
    pane: Pane,
    expr: Span | null,
    before: State,
    reductions: Reduction[],
    signs: Map<number, string>
  ): State {
    for (const reduction of reductions) {
      let text: string;
      let op: Unplaced<TraceOperation>;
      if (reduction.kind === 'call') {
        before = this.call(line, pane, expr, before, reduction);
        continue;
      }
      if (reduction.kind === 'scale') {
        this.scale(line, pane, expr, before, reduction, signs);
        continue;
      }
      if (reduction.kind === 'read' && reduction.compound) {
        text = this.show(load(before, reduction.name), reduction.shape);
        const [start, end] = reduction.span;
        const span = pane.unfold(start, end, text, reduction.type);
        const op = {
          kind: 'read' as const, name: reduction.name, value: text,
          compound: reduction.compound, grouped: reduction.grouped,
        };
        this.add(line, pane, expr, before, { ...op, span });
        continue;
      }
      if (reduction.kind === 'read') {
        if (reduction.pun) {
          text = this.show(reduction.readValue!, reduction.shape);
          op = { kind: 'read', name: reduction.name, value: text, pun: reduction.pun };
        } else {
          const shown = reduction.readValue !== undefined ? reduction.readValue : load(before, reduction.name);
          text = this.show(shown, reduction.shape, reduction.record !== null);
          op = { kind: 'read', name: reduction.name, value: text, ...(reduction.indeterminate ? { indeterminate: true } : {}) };
        }
      } else if (reduction.kind === 'addr') {
        text = String(this.addresses[reduction.name]);
        op = { kind: 'addr', name: reduction.name, value: text };
      } else if (reduction.kind === 'alias') {
        text = codeName(reduction.target);
        op = { kind: 'alias', name: reduction.name, target: reduction.target };
      } else if (reduction.kind === 'select') {
        text = codeName(reduction.name);
        op = { kind: 'eval', value: text };
      } else if (reduction.kind === 'deref') {
        // Only a pointer that is not null is ever dereferenced.
        const target = (reduction.value ?? asPointer(load(before, reduction.name!))).target!;
        const via = reduction.name !== null ? { via: reduction.name } : {};
        if (reduction.pun) {
          const span = pane.locate(reduction.span[0], reduction.span[1]);
          pane.retype(reduction.span[0], reduction.span[1], reduction.type);
          this.add(line, pane, expr, before, { kind: 'deref', target, ...via, pun: reduction.pun, span });
          continue;
        }
        text = codeName(target);
        op = { kind: 'deref', target, ...via, ...(reduction.outside ? { outside: true } : {}) };
      } else if (
        reduction.kind === 'convert' &&
        this.types &&
        !pane.insideTyped(reduction.span[0], reduction.span[1])
      ) {
        text = this.show(reduction.value, reduction.shape);
        op = {
          kind: 'convert', value: text, from: reduction.source, to: reduction.type,
          ...(reduction.operator ? { operator: pane.locate(...reduction.operator) } : {}),
        };
      } else {
        text = this.show(reduction.value, reduction.shape, reduction.kind === 'eval' && reduction.record !== null);
        op = { kind: 'eval', value: text };
        // A brace list of plain values is already its value, however it is spaced and whether
        // or not it names the records nested in it.
        const unnamed = (spelled: string): string => spaceless(withoutNestedNames(spelled));
        if (
          isPlainObject(reduction.value) &&
          unnamed(pane.read(reduction.span[0], reduction.span[1])) === unnamed(text)
        ) {
          text = pane.read(reduction.span[0], reduction.span[1]);
        }
      }
      // A typed conversion is a step even when the digits stay: the type is what changes.
      // Untyped, it is an evaluation like any other, seen only when the text changes.
      const sign = signs.get(reduction.span[0]);
      if (sign && text.startsWith(sign)) text = '(' + text + ')';
      if (pane.read(reduction.span[0], reduction.span[1]) !== text || op.kind === 'convert') {
        const span = pane.replace(reduction.span[0], reduction.span[1], text, reduction.type);
        this.add(line, pane, expr, before, { ...op, span });
      } else {
        // No step of its own, but the text now reads as one value of its type.
        // Keep a conversion step's result label visible; the next step gets the enclosing label.
        pane.retype(reduction.span[0], reduction.span[1], reduction.type);
        const last = this.steps[this.steps.length - 1];
        if (last.op?.kind !== 'convert') this.retyped(last, pane);
      }
    }
    return before;
  }

  /**
   * Pointer arithmetic, a step for each part of its scaling: `72 + 1` becomes
   * `72 + (1 × sizeof(int))`, `72 + (1 × 4)`, `72 + 4`, then `76`, the last in the pane.
   */
  private scale(
    line: number, pane: Pane, expr: Span | null, before: State, reduction: Reduction & { kind: 'scale' },
    signs: Map<number, string>
  ): void {
    const [start, end] = pane.locate(...reduction.span);
    const text = pane.text;
    const written = text.slice(start, end);
    const local = ([s, e]: Span): Span => {
      const [first, last] = pane.locate(s, e);
      return [first - start, last - start];
    };
    let result = this.show(reduction.value, reduction.shape);
    const sign = signs.get(reduction.span[0]);
    if (sign && result.startsWith(sign)) result = `(${result})`;
    const type = reduction.pointerType;
    const scaling = {
      type, pointee: type.replace(/\*$/, ''), size: reduction.size, bytes: reduction.bytes, result,
    };
    const [pointer, other] = reduction.pointers.map(local);
    const frames = reduction.offset
      ? sumSteps(written, local(reduction.offset), pointer, scaling)
      : differenceSteps(written, pointer, other, scaling);
    const at = ([s, e]: Span): Span => [s + start, e + start];
    const opOf = (frame: ScaleStep): TraceOperation => ({
      kind: 'eval', value: frame.value, span: at(frame.span), scaling: { type, pointers: frame.pointers.map(at) },
    });
    const whole = expr && pane.locate(...expr);
    const outside = pane.types.filter(({ span: [s, e] }) => !(start <= s && e <= end));
    const enclosed = outside.some(({ span: [s, e] }) => s <= start && end <= e);
    for (const frame of frames.slice(0, -1)) {
      const shift = (at: number): number => (at >= end ? at + frame.text.length - written.length : at);
      const moved = ([s, e]: Span): Span => [shift(s), shift(e)];
      const types = [
        ...outside.map(part => ({ ...part, span: moved(part.span) })),
        ...(enclosed ? [] : frame.typed.map(part => ({ ...part, span: at(part.span) }))),
      ].sort((a, b) => compareTyped([a.span, a.type], [b.span, b.type]));
      const view = { text: text.slice(0, start) + frame.text + text.slice(end), expr: whole && moved(whole), types };
      this.push(line, view, before, opOf(frame));
    }
    pane.replace(...reduction.span, result, reduction.type);
    this.add(line, pane, expr, before, opOf(frames[frames.length - 1]));
  }

  /**
   * A call in the caller's `pane`: the callee's frame is allocated and its arguments passed,
   * the pane waits on the stack while the callee runs, and the call becomes its value.
   */
  private call(line: number, pane: Pane, expr: Span | null, before: State, reduction: Reduction & { kind: 'call' }): State {
    const { activation, args } = reduction;
    const { frame } = activation;
    let state = activation.allocated;
    this.add(line, pane, expr, state, { kind: 'alloc', frame });
    for (const arg of args) {
      const name = activation.scope.key(arg.param.name);
      state = { ...state, [name]: arg.value };
      const op = {
        kind: 'pass' as const,
        name,
        value: pane.read(...arg.span),
        span: pane.locate(...arg.span),
        ...(arg.target ? { target: arg.target } : {}),
      };
      this.add(line, pane, expr, state, op, 1.2);
    }
    const call = pane.locate(...reduction.span);
    this.stack.push({ frame: this.frame, line, pane: pane.text, call });
    this.frame = frame;
    this.add(line, new Pane(''), null, state, { kind: 'call', frame, span: call });
    let entering: TraceOperation | null = { kind: 'enter', frame };
    for (const executed of activation.statements) {
      this.statement(executed.line, executed.statement, executed.before, executed.after, entering);
      entering = null;
    }
    if (activation.implicit) this.add(activation.fn.end, new Pane('return'), null, activation.finished, entering);
    const returned = this.steps[this.steps.length - 1].pane.replace(/^return\b ?/, '');
    this.frame = this.stack.pop()!.frame;
    if (activation.value !== undefined) {
      pane.replace(...reduction.span, separated(pane.text.slice(0, call[0]), returned), reduction.type);
    }
    const op = { kind: 'return' as const, frame, ...(activation.value !== undefined ? { value: returned } : {}) };
    this.add(line, pane, expr, reduction.after, op, 1.2);
    return reduction.after;
  }

  /** The steps of `statement` at `line`, the first with the `opening` operation, if any. */
  statement(
    line: number,
    statement: Statement,
    before: State,
    after: State,
    opening: TraceOperation | null = null
  ): void {
    const typed: Typed[] = statement.slot ? [...statement.typed, [statement.slot, statement.type!]] : statement.typed;
    const pane = new Pane(statement.pane, typed, statement.slot, statement.fold);
    const expr = statement.expr;
    // Memory as the statement starts, but with a declared variable that takes no value.
    this.add(line, pane, expr, statement.result !== null ? before : after, opening);
    // The functions the statement calls may change memory before it stores anything.
    before = this.reduce(line, pane, expr, before, statement.reductions, statement.signs);
    if (statement.result === null) {
      return;
    }
    if (statement.bound && statement.declared && statement.destination) {
      this.refs![statement.declared] = statement.bound;
      const op = {
        kind: 'bind' as const,
        name: statement.declared,
        target: statement.bound,
        span: pane.locate(statement.result[0], statement.result[1]),
        destination: pane.locate(statement.destination[0], statement.destination[1]),
      };
      this.add(line, pane, expr, after, op, 1.2);
      return;
    }
    if (typeof statement.value === 'number') {
      const shown =
        statement.outputSuffix !== null && typeof statement.shape === 'number'
          ? formatFloat(statement.value)
          : this.show(statement.value, statement.shape);
      if (pane.read(statement.result[0], statement.result[1]) !== shown) {
        const op = {
          kind: 'eval' as const,
          value: shown,
          span: pane.replace(statement.result[0], statement.result[1], shown),
        };
        this.add(line, pane, expr, before, op);
      }
    }
    // `return g()` in a void function: once g is done, nothing is left to return.
    if (statement.returns && statement.value === null && pane.text !== 'return') {
      this.add(line, new Pane('return'), null, before);
      return;
    }
    // A return, or a call for its effects: nothing is stored or printed.
    if (statement.target === null && statement.outputSuffix === null) return;
    let span = pane.locate(statement.result[0], statement.result[1]);
    let text = pane.read(statement.result[0], statement.result[1]);
    if (statement.printed !== null) {
      text = statement.printed;
    } else if (statement.outputSuffix !== null && statement.value instanceof Pointer) {
      text = this.printed(statement.value);
      if (pane.read(statement.result[0], statement.result[1]) !== text) {
        const op = {
          kind: 'eval' as const,
          value: text,
          span: pane.replace(statement.result[0], statement.result[1], text),
        };
        this.add(line, pane, expr, before, op);
        span = pane.locate(statement.result[0], statement.result[1]);
      }
    }
    if (statement.outputSuffix !== null) {
      this.stdout += text + statement.outputSuffix;
      this.add(line, pane, expr, after, { kind: 'print', value: text, span }, 1.2);
      return;
    }
    const name = statement.target!;
    const old = load(before, name, true);
    const op = {
      kind: 'write' as const,
      name,
      value: text,
      span,
      destination: pane.locate(statement.destination![0], statement.destination![1]),
      ...(statement.pun ? { pun: statement.pun } : {}),
    };
    const redirected =
      old instanceof Pointer && Boolean(old.target) && !valuesEqual(old, load(after, name));
    this.add(line, pane, expr, after, op, redirected ? 1.6 : 1.2);
  }

  /**
   * The statement as written, then the walk from its left side to the storage it names, as a
   * write would make it, and then its value's type against the type that storage needs.
   */
  mismatch(line: number, mismatch: Mismatch, state: State): void {
    const { walk } = mismatch;
    const typed: Typed[] = [
      ...(walk ? walk.typed : [[mismatch.slot, mismatch.needed] as Typed]),
      [mismatch.value, mismatch.given],
    ];
    const pane = new Pane(mismatch.pane, typed, mismatch.slot);
    const walks = walk !== null && walk.reductions.length > 0;
    const expr: Span = walks ? [0, mismatch.pane.length] : mismatch.value;
    this.add(line, pane, expr, state);
    if (walks) this.reduce(line, pane, expr, state, walk.reductions, walk.signs);
    // The slot is one value of the type it needs, whatever the walk left typed in it.
    pane.retype(...mismatch.slot, mismatch.needed);
    this.retyped(this.steps[this.steps.length - 1], pane);
    const op: ClashOperation = {
      kind: 'clash',
      span: pane.locate(...mismatch.value),
      destination: pane.locate(...mismatch.slot),
      from: mismatch.given,
      to: mismatch.needed,
    };
    this.add(line, pane, mismatch.value, state, op);
  }
}

/**
 * How to trace, with the flags of `settings.ts`. `types`: the pane and memory carry types, a
 * conversion is a step of its own, and a last statement whose types do not fit is shown as a
 * final step that does not run. `bits`: the player draws integers as bytes and bits; it implies
 * `types` and takes integer variables only.
 */
export interface TraceOptions extends Flags {
  frontend: CompilerFrontend;
  /** The caller's own checks, which throw: a flag is suggested only for a trace they accept. */
  accept?: (trace: ExecutionTrace) => void;
}

const PUNNING_RECOVERABLE = [
  /^unsupported expression: CXXReinterpretCastExpr\b/,
  /^unsupported expression: CStyleCastExpr\b/,
  /^dereferencing a pointer to /,
  /^reading uninitialized variable /,
  /^Clang could not evaluate the trace:/,
];

/**
 * Whether a snippet that failed with `message` traces cleanly (and satisfies `options.accept`)
 * once `flag` is enabled. Nothing runs: the probe only predicts.
 */
function tracesWithFlag(
  source: string,
  options: TraceOptions,
  flag: 'types' | 'punning',
  patterns: readonly RegExp[],
  message: string
): boolean {
  if (!patterns.some(pattern => pattern.test(message))) return false;
  try {
    const traced = traceWithFrontend(source, { ...options, [flag]: true });
    options.accept?.(traced);
    return true;
  } catch {
    return false;
  }
}

/**
 * Trace a snippet into a validated unified-format trace, rejecting unsupported constructs.
 *
 * Both CLI and browser use the same compiler-backed evaluation and illustrative memory layout.
 */
/** A record's fields as the trace draws them; each field name keeps one of the `shades`. */
function traceFields(
  record: RecordInfo,
  records: Record<string, RecordInfo>,
  shades: Record<string, number>
): TraceField[] {
  return record.fields.map(item => {
    if (!Object.hasOwn(shades, item.name)) shades[item.name] = Object.keys(shades).length;
    const shade = shades[item.name];
    return item.kind === 'struct'
      ? structField(item.name, item.type!, item.offset, item.size, traceFields(records[item.type!], records, shades), shade)
      : traceField(item.name, item.offset, item.size, item.kind, shade, Boolean(item.floating));
  });
}

/**
 * The variables `statements` declare, each below the one before: the first declared lies highest,
 * as in a stack frame. A punning trace has them where its memory put them. Their types are
 * shown when `typed`.
 */
function laidOut(
  statements: readonly Statement[],
  records: Record<string, RecordInfo>,
  punningMem: PunningMemory | null,
  typed = false,
  ascending = false
): { variables: TraceVariable[]; references: Record<string, TraceReference> } {
  const declarations = statements.filter(s => s.declared);
  const variables: TraceVariable[] = [];
  const references: Record<string, TraceReference> = {};
  let top = ascending ? 0 : -8;
  const place = (size: number, alignment: number): number => {
    if (!ascending) return (top = floorDiv(top - size, alignment) * alignment);
    const at = alignUp(top, alignment);
    top = at + size;
    return at;
  };
  const fieldColors: Record<string, number> = {};
  for (let color = 0; color < declarations.length; color++) {
    const declaration = declarations[color];
    const name = declaration.declared!;
    if (declaration.bound) {
      references[name] = traceReference(name, color);
      continue;
    }
    const record = declaration.record ? records[declaration.record] : undefined;
    const size = record ? record.size : declaration.size!;
    const alignment = record ? record.alignment : size;
    const addr = punningMem ? punningMem.addresses[name] : place(size, alignment);
    if (record) {
      // A struct's name also finds its definition; an array's label reads as it was declared.
      const type = typed && arrayType(record.name) ? declaration.type! : record.name;
      variables.push(struct(name, type, addr, size, traceFields(record, records, fieldColors), color));
    } else {
      variables.push(
        scalar(
          name,
          addr,
          size,
          declaration.pointer ? 'ptr' : 'int',
          color,
          typed ? declaration.type : null,
          typeof declaration.shape === 'number'
        )
      );
    }
  }
  return { variables, references };
}

export function traceWithFrontend(source: string, options: TraceOptions): ExecutionTrace {
  const { bits = false, punning = false, frontend } = options;
  if (bits && punning) {
    throw new Unsupported('bits and punning cannot be combined');
  }
  const types = bits || (options.types ?? false);
  let file = new SourceFile(source, frontend);
  let parsed: Parsed | undefined;
  try {
    parsed = file.ast(frontend);
  } catch (error) {
    // An ill-formed program is analyzed below, for a statement that may be cut.
    if (!(error instanceof IllFormed)) throw error;
  }
  if (parsed && parsed[2].length > 0) return traceCalls(file, frontend, options, parsed);
  let mismatch: Mismatch | null = null;
  let statements: Statement[];
  let records: Record<string, RecordInfo>;
  let aliases: Record<string, string>;
  let punningMem: PunningMemory | null;
  let analyzedStates: State[];
  let predicted: State[];
  let ascending = false;
  try {
    try {
      try {
        [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(file, frontend, punning, parsed);
      } catch (error) {
        // When a past-the-end dereference hits nothing under descending stack order, try ascending
        // so a neighbor declared after the array sits right past its end.
        if (punning || !(error instanceof NothingPastEnd)) throw error;
        ascending = true;
        [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(
          file, frontend, punning, parsed, true
        );
      }
    } catch (error) {
      if (!(error instanceof IllFormed)) throw error;
      if (!types) {
        const mismatchPatterns = MISMATCHES.map(({ pattern }) => pattern);
        throw tracesWithFlag(source, options, 'types', mismatchPatterns, error.message)
          ? new NeedsFlag(error.message, 'types', error.offset)
          : error;
      }
      // A last statement whose types do not fit is shown, not run: the rest is traced.
      let selfAssigned: SourceFile | null;
      [file, mismatch, selfAssigned] = cutMismatch(file, error, frontend);
      [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(file, frontend, punning);
      if (selfAssigned && !punning) mismatch.walk = walkSlot(selfAssigned, mismatch, frontend);
    }
    if (punning) {
      predicted = analyzedStates;
    } else {
      predicted = [];
      let state: State = {};
      for (const statement of statements) {
        state = hooks.after(statement, state);
        predicted.push(state);
      }
      // Clang replays the statements up to the first that reaches past an array.
      const defined = statements.findIndex(statement => statement.undefined);
      const replayed = defined < 0 ? statements : statements.slice(0, defined);
      verifyReplay(frontend, file.replayPreamble, replaySteps(replayed, predicted));
    }
  } catch (error) {
    if (
      !punning &&
      !bits &&
      error instanceof Unsupported &&
      !(error instanceof IllFormed) &&
      !(error instanceof NeedsFlag) &&
      tracesWithFlag(source, options, 'punning', PUNNING_RECOVERABLE, error.message)
    ) {
      throw new NeedsFlag(error.message, 'punning', null, 'Unsupported');
    }
    throw error;
  }
  const declarations = statements.filter(s => s.declared);
  const { variables, references } = laidOut(statements, records, punningMem, types || punning, ascending);
  if (
    bits &&
    (Object.keys(references).length > 0 ||
      variables.some(v => v.kind !== 'int' || !integerSpelled(v.type ?? '', aliases)))
  ) {
    throw new Unsupported('bits draw integer variables only');
  }
  let addresses: Record<string, number>;
  if (punningMem) {
    addresses = storageAddresses(variables);
  } else {
    const alignment = Math.max(
      ...Object.values(records).map(r => r.alignment),
      ...declarations.filter(d => !d.record && !d.bound).map(d => d.size!),
      4
    );
    addresses = normalizeAddresses(storageAddresses(variables), { ABI: alignment });
    for (const variable of variables) {
      variable.address = addresses[variable.name];
    }
  }
  variables.sort((a, b) => a.address - b.address);

  const shown: [Statement, State][] = [];
  for (let i = 0; i < statements.length; i++) {
    if (!statements[i].typeOnly) {
      shown.push([statements[i], predicted[i]]);
    }
  }
  if (shown.length === 0) {
    throw new Unsupported('a snippet of only struct definitions has nothing to step through');
  }
  const hasRefs = Object.keys(references).length > 0;
  const renderer = new Renderer(addresses, leaves(variables), storageSizes(variables), hasRefs, types);
  let previous: State = {};
  for (let line = 0; line < shown.length; line++) {
    const [statement, after] = shown[line];
    renderer.statement(line, statement, previous, after);
    previous = after;
  }
  const shownStatements: { source: string; span: Span | null }[] = shown.map(([s]) => s);
  if (mismatch) {
    renderer.mismatch(shownStatements.length, mismatch, previous);
    shownStatements.push(mismatch);
  }
  renderer.steps[renderer.steps.length - 1].hold = 3;
  const result: ExecutionTrace = {
    format: FORMAT,
    source: shownStatements.map(s => s.source),
    spans: shownStatements.map(s => (s.span ? ([...s.span] as Span) : null)),
    variables,
    steps: renderer.steps,
  };
  const structs = Object.fromEntries(statements.flatMap(s => s.definition ? [s.definition] : []));
  if (Object.keys(structs).length > 0) {
    result.types = structs;
  }
  if (hasRefs) {
    result.references = Object.values(references);
  }
  if (bits || punning) {
    if (bits) result.bits = true;
    if (punning) result.punning = true;
    // Only the aliases the trace spells, so it stays independent of the preamble.
    const spelled = new Set(
      [
        ...variables.map(v => (v.kind !== 'struct' ? v.type : undefined)),
        ...renderer.steps.flatMap(step => [
          ...(step.types ?? []).map(part => part.type),
          ...(step.op?.kind === 'convert' ? [step.op.from, step.op.to] : []),
          ...(step.op && 'pun' in step.op && step.op.pun ? [step.op.pun.type] : []),
        ]),
      ]
        .filter((type): type is string => Boolean(type))
        .map(type => bareSpelling(type.replace(/\s*\*+$/, '')))
    );
    const used = Object.entries(aliases).filter(([name]) => spelled.has(name));
    if (used.length > 0) result.integers = Object.fromEntries(used);
  }
  validated(result);
  return result;
}

/** Checks the tracer's own output against the trace format. */
function validated(trace: ExecutionTrace): void {
  try {
    validate(trace);
  } catch (exc) {
    if (exc instanceof FormatError) {
      throw new Unsupported(`the tracer produced an invalid trace: ${exc.message}`);
    }
    throw exc;
  }
}
