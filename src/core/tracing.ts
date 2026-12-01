// Compiler-backed execution traces of flat integer, pointer and aggregate struct examples (isomorphic core).
//
// Clang supplies syntax, types, numeric values and record layouts via `CompilerFrontend`.
// The AST visitor picks reductions and names memory locations. Clang checks the resulting
// snapshots by replaying the traced statements in a constant expression.

import { arrayType, codeName, elementLabel, operatorName, resolveArrayAliases } from './arrays.ts';
import { type ByteValue, encodeBytes, formatByteSlice } from './bytes.ts';
import { type AstNode, type CompilerFrontend, IllFormed, NeedsFlag, Unsupported } from './errors.ts';
import { ClangNumbers, drawnInteger, numberOperand, numberSpelling, verifyReplay, type ReplayStep } from './constants.ts';
import { COMPOUND_OPERATORS, openCompound } from './compound.ts';
import { SourceFile, arrayHeader, bounds } from './source.ts';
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
import { displayNumber, formatFloat } from './floats.ts';
import {
  type ExecutionTrace,
  FORMAT,
  FormatError,
  type PunningAccess,
  type Span,
  type StoredCellValue,
  type TypedPart,
  type TraceField,
  type TraceReference,
  type TraceStep,
  type TraceVariable,
  type ClashOperation,
  type TraceOperation,
  UNKNOWN,
  addresses as storageAddresses,
  field as traceField,
  leaves,
  reference as traceReference,
  scalar,
  struct,
  structField,
  validate,
  whitespaceOutput,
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

  constructor(target: string | null = null) {
    this.target = target;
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
    throw new Unsupported('arrays are not supported');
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
    }
  | { readonly kind: 'addr'; readonly name: string }
  | { readonly kind: 'deref'; readonly name: string; readonly value: Pointer | null; readonly pun?: PunningAccess }
  | { readonly kind: 'alias'; readonly name: string; readonly target: string }
  | { readonly kind: 'select'; readonly name: string }
  | { readonly kind: 'eval'; readonly value: Value; readonly record: string | null }
  | {
      readonly kind: 'convert';
      readonly value: number | Pointer | PoisonedValue;
      readonly source: string;
      // The operator whose operands' conversions this is one of, as `+` promotes in `a + a`.
      readonly operator?: Span;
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

function rejectPointerOperator(node: AstNode | null | undefined): void {
  if (
    node?.kind === 'BinaryOperator' &&
    (operandIsPointer(node) || (node.inner ?? []).some(operandIsPointer))
  ) {
    throw new Unsupported('pointer arithmetic and comparison are not supported');
  }
}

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
    punningMem: PunningMemory | null = null
  ) {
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
   * hidden copy of `left` at `copy`; the right side, then its parentheses at `group`, if any;
   * then the operation over `result` in the type Clang computes it in, and back in the type of
   * `left`.
   */
  compound(node: AstNode, target: string, copy: Span, result: Span, group: Span | null): number {
    const [left, right] = node.inner!;
    const operator = node.opcode!.slice(0, -1);
    const held = this.load(target);
    if (held instanceof PoisonedValue) {
      throw new Unsupported('arithmetic on an indeterminate byte value is undefined');
    }
    if (this.punningMem?.isEndianTainted(target)) {
      throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
    }
    if (typeof held !== 'number') {
      throw new Unsupported('pointer arithmetic and comparison are not supported');
    }
    this.reduceAt(copy, left, { kind: 'read', name: target, record: null, compound: operator, grouped: group !== null });
    const computation: AstNode = { type: node.computeLHSType };
    const resultType: AstNode = { type: node.computeResultType };
    // The opened pane reads `a = 5 + b`: the operator stands one space after the copy of `a`.
    const spelled: Span = [copy[1] + 1, copy[1] + 1 + operator.length];
    const pending = operandOf(right);
    const prevTainted = this.exprTainted;
    this.exprTainted = false;
    const read = this.numericOperand(pending.inner);
    if (this.exprTainted) {
      throw new Unsupported('arithmetic on an endian-dependent punned value is not supported');
    }
    this.exprTainted = prevTainted;
    const operand = this.convertedAt(copy, held, computation, left, spelled);
    const other = this.promoted(pending, read, spelled);
    if (group) this.reduceAt(group, right, { kind: 'eval', value: other, record: null });
    const value = this.operate(resultType, operator, operand, other);
    this.reduceAt(result, resultType, { kind: 'eval', value, record: null });
    return this.convertedAt(result, value, left, resultType);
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
    if (displayedType(node) === displayedType(source)) return value;
    const converted = this.convertNumber(value, node, source);
    this.reduceAt(span, node, {
      kind: 'convert', value: converted, source: displayedType(source), ...(operator ? { operator } : {}),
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

  private arrayAccess(node: AstNode): { object: AstNode; array: NonNullable<ReturnType<typeof arrayType>>; member: AstNode | null; args: AstNode[] } | null {
    const [callee, ...operands] = node.inner ?? [];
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
    this.checkPointeeType(base, pointer.target);
    return pointer.target;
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
      // The library takes size_t. A negative index is outside the array before conversion.
      const index = this.integerOperand(indexNode.castKind === 'IntegralCast' ? indexNode.inner![0] : indexNode);
      if (index < 0 || index >= access.array.count) {
        throw new Unsupported(`std::array index ${index} is out of bounds`);
      }
      const name = `${owner}.${elementLabel(index)}`;
      this.reduce(outer ?? node, { kind: 'select', name });
      return name;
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
        this.checkPointeeType(children[0], pointer.target);
        const name = `${pointer.target}.${node.name}`;
        this.reduce(outer ?? node, { kind: 'deref', name: via, value: new Pointer(name) });
        return name;
      }
      return `${this.lvalue(children[0])}.${node.name}`;
    }
    if (kind === 'UnaryOperator' && node.opcode === '*' && children.length === 1) {
      const [value, via] = this.rvalue(children[0]);
      if (via === null) {
        throw new Unsupported('only dereferencing a pointer variable is supported, not a computed address');
      }
      if (value instanceof PoisonedValue) {
        throw new Unsupported(`dereferencing uninitialized pointer ${via} is undefined`);
      }
      const pointer = asPointer(value);
      if (pointer.target === null) {
        throw new Unsupported(`dereferencing the null pointer ${via} is undefined`);
      }
      const pun = this.checkPointeeType(children[0], pointer.target, via);
      this.pendingPun = pun;
      this.reduce(outer ?? node, {
        kind: 'deref',
        name: via,
        value: null,
        ...(pun ? { pun: pun.access } : {}),
      });
      return pointer.target;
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
        const name = `${owner}.${elementLabel(0)}`;
        pointerDepth(node, this.records);
        this.reduce(node, { kind: 'addr', name });
        return [new Pointer(name), null];
      }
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
        const value: State = {};
        // The semantic list for std::array contains one backing C array. Clang's
        // JSON puts a filler followed by the explicit items in array_filler when short.
        const storage = array ? children[0] : null;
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
      ['+', '-', '*', '/', '%'].includes(node.opcode ?? '') &&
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
      value = this.operate(node, node.opcode!, left, right);
    } else {
      throw new Unsupported(`unsupported expression: ${kind} ${node?.opcode ?? ''}`.trimEnd());
    }
    this.reduce(node, { kind: 'eval', value, record: null });
    return [value, null];
  }

  private numericType(node: AstNode): string {
    const canonical = canonicalType(node).replace(/^const /, '');
    if (floatNamed(canonical, this.records)) return canonical;
    const integer = integerName(canonical);
    if (integer && !hasRecord(this.records, canonical)) return integer;
    throw new Unsupported(`only numeric arithmetic is supported, not ${typeSpelling(node) || 'this type'}`);
  }

  /** `left operation right`, with Clang's usual arithmetic conversions already applied. */
  private operate(node: AstNode, operation: string, left: number, right: number): number {
    const type = this.numericType(node);
    const expression = `${numberOperand(left, type)} ${operation} ${numberOperand(right, type)}`;
    let diagnostic = 'signed integer overflow is outside the timeline category';
    if (floatType(node, this.records)) {
      diagnostic = operation === '/' ? 'undefined floating-point division' : 'undefined floating-point arithmetic';
    } else if (operation === '/' || operation === '%') {
      diagnostic = 'undefined integer division';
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
      throw new Unsupported('pointer arithmetic and comparison are not supported');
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
    const source = displayedType(operand);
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
  if (node.kind === 'UnaryExprOrTypeTraitExpr') return [];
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

function analyzeStatement(
  node: AstNode,
  file: SourceFile,
  state: State,
  records: Record<string, RecordInfo>,
  references: Record<string, string>,
  storageTypes: Record<string, string>,
  numbers: ClangNumbers,
  punningMem: PunningMemory | null = null
): Statement {
  let cur = node;
  while (cur?.kind === 'ExprWithCleanups' && (cur.inner ?? []).length === 1) {
    cur = cur.inner![0];
  }
  const [start, end] = bounds(cur);
  const finish = file.statementEnd(end);
  const [display, mapping] = file.display(start, end);
  const source = finish > end ? display + ';' : display;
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
      const referred = Object.fromEntries(
        Object.entries(variable.type ?? {}).map(([key, text]) => [key, text.slice(0, -1).replace(/\s+$/, '')])
      );
      pointerDepth({ type: referred }, records);
    } else {
      pointer = pointerDepth(variable, records) > 0;
      size = pointer ? POINTER_SIZE : ((integerType(variable, records) ?? floatType(variable, records))?.size ?? null);
    }
    const aggregate = recordName(variable);
    record = !reference && !pointer && Object.hasOwn(records, aggregate) ? aggregate : null;
    declared = variable.name ?? null;
    if (
      !declared ||
      declared.startsWith('__course_') ||
      Object.hasOwn(state, declared) ||
      Object.hasOwn(references, declared)
    ) {
      throw new Unsupported('unique variable names are required');
    }
    if (variable.storageClass || variable.constexpr) {
      throw new Unsupported('static and constexpr storage are outside this category');
    }
    if (!reference && declared) {
      if (record) {
        storageTypes[declared] = record;
        recordPaths(declared, records[record], records, storageTypes);
      } else {
        storageTypes[declared] = canonicalType(variable).replace(/^struct /, "");
      }
    }
    nameOffset = variable.loc?.offset ?? null;
    if (nameOffset === null) {
      throw new Unsupported('macro-expanded declarations are not supported');
    }
    const varChildren = variable.inner ?? [];
    root = varChildren.length > 0 ? varChildren[0] : null;
    if (!record && root && root.kind === 'InitListExpr' && (root.inner ?? []).length === 1) {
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
    if (
      record &&
      root &&
      root.kind === 'CXXConstructExpr' &&
      (!root.inner || root.inner.length === 0)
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
      Boolean(root) && root!.kind === 'InitListExpr' && (!root!.inner || root!.inner.length === 0);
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
    whole =
      left.kind !== 'DeclRefExpr' ||
      Object.hasOwn(references, left.referencedDecl?.name ?? '');
  } else if (cur.kind === 'CompoundAssignOperator') {
    return analyzeCompound(cur, source, (offset: number) => mapping[offset - start], file, {
      state,
      records,
      references,
      storageTypes,
    }, numbers, punningMem);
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
  } else {
    throw new Unsupported(`unsupported statement: ${cur.kind}`);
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
    if (prefix.trimEnd().endsWith(declared!)) prefix = prefix.trimEnd() + ' = ';
    // Long template spellings stay in the source, where they do not crowd the pane.
    const name = mapping[nameOffset! - start];
    if (name > 21) {
      removed = name;
      prefix = prefix.slice(removed);
    }
  }
  const text = source.slice(span[0], span[1]);
  const written = prefix + text + suffix;
  // Array brace lists use the same compact spacing in initializers and assignments.
  const braceSpaces = arrayType(canonicalType(root))
    ? [...written.matchAll(/(?<=\{) +| +(?=\})/g)]
    : [];
  const pane = braceSpaces.length ? written.replace(/(?<=\{) +| +(?=\})/g, '') : written;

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

  const evaluator = new Reductions(state, locate, records, references, storageTypes, numbers, file, punningMem);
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
      destination: [toPane(nameOffset!), toPane(nameOffset!) + declared!.length],
      typed: typedFor(),
      slot: [0, toPane(nameOffset!) + declared!.length],
      type: displayedType(variable),
    });
  }

  let target = declared;
  let destination: Span | null = null;
  let designation: Reduction[] = [];
  let writePun: PunningAccess | null = null;
  if (left !== null) {
    target = evaluator.lvalue(left);
    writePun = evaluator.consumePun();
    destination = locate(left);
    evaluator.respell(left, target, pane.slice(...destination));
    let renamed = 0;
    while (
      renamed < evaluator.reductions.length &&
      evaluator.reductions[renamed].kind === 'alias'
    ) {
      renamed++;
    }
    designation = evaluator.reductions.slice(renamed);
    evaluator.reductions = evaluator.reductions.slice(0, renamed);
  }
  const [value] = evaluator.rvalue(root);
  const rhsTainted = evaluator.exprTainted;
  evaluator.reductions.push(...designation);
  const typed = typedFor(
    evaluator.reductions.filter(r => r.kind === 'convert').map(r => r.span)
  );
  let slot: Span | null = null;
  if (declared) {
    destination = [toPane(nameOffset!), toPane(nameOffset!) + declared.length];
    slot = [0, destination[1]];
  } else if (
    left === null &&
    ((value instanceof PoisonedValue && value.bytes.some(b => typeof b === 'number')) || rhsTainted)
  ) {
    throw new Unsupported('printing an endian-dependent punned value is not supported');
  } else if (left === null && isPlainObject(value)) {
    throw new Unsupported('only integer and pointer output is supported');
  } else if (left === null && integerType(root)?.size === 1) {
    throw new Unsupported('std::cout prints a one-byte integer as a character');
  }
  return new Statement({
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
  punningMem: PunningMemory | null = null
): Statement {
  const { state, records, references, storageTypes } = context;
  const spelling = node.opcode!;
  const operator = spelling.slice(0, -1);
  if (!COMPOUND_OPERATORS.includes(operator)) {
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
  if (t0 < 0 || t0 + spelling.length > r0 || written.slice(t0, t0 + spelling.length) !== spelling) {
    throw new Unsupported('macro-expanded statements are not supported');
  }
  const t1 = t0 + spelling.length;
  const copied = written.slice(l0, l1);
  let top = right;
  while (top.kind === 'ImplicitCastExpr' && top.inner?.length === 1) top = top.inner[0];
  const grouped = top.kind === 'BinaryOperator' &&
    !((operator === '+' || operator === '-') && ['*', '/', '%'].includes(top.opcode!));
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

  const evaluator = new Reductions(state, locate, records, references, storageTypes, numbers, file, punningMem);
  const names = new Set([...Object.keys(state), ...Object.keys(references)]);
  const typed = [
    ...typedParts(left, locate, names, records),
    ...typedParts(right, locate, names, records),
  ].sort(compareTyped);
  // The written order: the target, its old value, then the right side.
  const target = evaluator.lvalue(left);
  if (evaluator.consumePun()) {
    throw new Unsupported('compound assignment through a punned pointer is not supported');
  }
  evaluator.respell(left, target, copied);
  const group: Span | null = grouped ? [opened.right - 1, pane.length] : null;
  const value = evaluator.compound(node, target, copy, result, group);
  const [first, last] = bounds(node).map(toSource);
  return new Statement({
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
  const selfAssigned = match!.assigns && tokens[equal]?.kind === 'equal'
    ? file.replaced(
        tokens[equal + 1].start,
        tokens[finish - 1].end,
        program.slice(start, tokens[equal].start).trimEnd(),
        frontend
      )
    : null;
  return [
    file.without(start, end, frontend),
    {
      source,
      span,
      pane: prefix + text,
      slot: [0, slot.length],
      value: [prefix.length, prefix.length + text.length],
      needed: displayed(found.to),
      given: displayed(found.from),
      walk: null,
    },
    selfAssigned,
  ];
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
  punning = false
): [Statement[], Record<string, RecordInfo>, Record<string, string>, PunningMemory | null, State[]] {
  const [ast, globalCount] = file.ast(frontend);
  resolveArrayAliases(ast);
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
    if (node.kind === 'DeclStmt' && node.inner?.[0]?.kind === 'UsingDirectiveDecl' &&
        opensStdNamespace(file.tokenText(...bounds(node)))) {
      opensStd = true;
      continue;
    }
    const statement = analyzeStatement(node, file, state, records, references, storageTypes, numbers, punningMem);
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
        checks.push(value.target ? `__course_points_to(${path}, &${codeName(value.target)})` : `${path} == nullptr`);
      } else if (typeof value === 'number') {
        const literal = Number.isSafeInteger(value) && !Object.is(value, -0)
          ? numberSpelling(value, 'long long') : numberSpelling(value, 'double');
        checks.push(`__course_equal(${path}, ${literal})`);
      }
    }
    if (statement.bound && statement.declared) {
      checks.push(`__course_points_to(&${statement.declared}, &${codeName(statement.bound)})`);
    }
    return {
      source: statement.source,
      global: statement.global,
      opensStd: statement.opensStd,
      output: statement.outputSuffix !== null,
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
    return a.target === b.target;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => valuesEqual(a[k], b[k]));
  }
  return false;
}

/** Turns analyzed statements and their (observed) states into unified trace steps. */
class Renderer {
  addresses: Record<string, number>;
  // Types are drawn only where an example asks for them: elsewhere they are noise.
  types: boolean;
  refs: Record<string, string> | null;
  order: string[];
  steps: TraceStep[];
  stdout: string;

  constructor(
    addresses: Record<string, number>,
    cells: Record<string, unknown> | null = null,
    hasReferences = false,
    types = false
  ) {
    this.addresses = addresses;
    this.types = types;
    this.refs = hasReferences ? {} : null;
    const keys = Object.keys(cells ?? addresses);
    this.order = keys.sort((a, b) => addresses[a] - addresses[b]);
    this.steps = [];
    this.stdout = '';
  }

  printed(pointer: Pointer): string {
    if (pointer.target === null) {
      return '0';
    }
    const address = this.addresses[pointer.target];
    return `0x${address.toString(16).padStart(16, '0')}`;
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
      return value.target ? this.addresses[value.target] : 0;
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
      if (value instanceof Pointer && value.target) {
        targets[name] = value.target;
      }
    }
    const step: TraceStep = {
      line,
      pane: pane.text,
      op,
      stdout: this.stdout,
      hold,
      values,
      targets,
    };
    if (expr) {
      step.expr = pane.locate(expr[0], expr[1]);
    }
    this.retyped(step, pane);
    if (this.refs !== null) {
      step.refs = { ...this.refs };
    }
    this.steps.push(step);
  }

  /** Give a step the pane's types, in a trace that shows them. */
  retyped(step: TraceStep, pane: Pane): void {
    const types = this.types ? pane.types : [];
    if (types.length) step.types = types;
    else delete step.types;
  }

  /** A step for each reduction that changes the pane, in the state `before` the statement. */
  reduce(
    line: number,
    pane: Pane,
    expr: Span | null,
    before: State,
    reductions: Reduction[],
    signs: Map<number, string>
  ): void {
    for (const reduction of reductions) {
      let text: string;
      let op: Unplaced<TraceOperation>;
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
          op = { kind: 'read', name: reduction.name, value: text };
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
        const target = (reduction.value ?? asPointer(load(before, reduction.name))).target!;
        if (reduction.pun) {
          const span = pane.locate(reduction.span[0], reduction.span[1]);
          pane.retype(reduction.span[0], reduction.span[1], reduction.type);
          this.add(line, pane, expr, before, {
            kind: 'deref',
            target,
            via: reduction.name,
            pun: reduction.pun,
            span,
          });
          continue;
        }
        text = codeName(target);
        op = { kind: 'deref', target, via: reduction.name };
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
  }

  statement(
    line: number,
    statement: Statement,
    before: State,
    after: State
  ): void {
    const typed: Typed[] = statement.slot ? [...statement.typed, [statement.slot, statement.type!]] : statement.typed;
    const pane = new Pane(statement.pane, typed, statement.slot, statement.fold);
    const expr = statement.expr;
    const writes = statement.target !== null && statement.result !== null;
    this.add(line, pane, expr, writes ? before : after);
    this.reduce(line, pane, expr, before, statement.reductions, statement.signs);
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

/**
 * Whether a snippet that does not compile, with `error`, traces once types show its last
 * statement's mismatch. Nothing runs: the probe only predicts.
 */
function tracesWithTypes(source: string, options: TraceOptions, error: IllFormed): boolean {
  if (!MISMATCHES.some(({ pattern }) => pattern.test(error.message))) return false;
  try {
    const traced = traceWithFrontend(source, { ...options, types: true });
    options.accept?.(traced);
    return true;
  } catch {
    return false;
  }
}

const PUNNING_RECOVERABLE = [
  /^unsupported expression: CXXReinterpretCastExpr\b/,
  /^unsupported expression: CStyleCastExpr\b/,
  /^dereferencing a pointer to /,
  /^reading uninitialized variable /,
  /^Clang could not evaluate the trace:/,
];

/**
 * Whether a valid snippet rejected in regular mode traces with `punning` on.
 */
function tracesWithPunning(source: string, options: TraceOptions, error: Unsupported): boolean {
  if (!PUNNING_RECOVERABLE.some(pattern => pattern.test(error.message))) return false;
  try {
    const traced = traceWithFrontend(source, { ...options, punning: true });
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
export function traceWithFrontend(source: string, options: TraceOptions): ExecutionTrace {
  const { bits = false, punning = false, frontend } = options;
  if (bits && punning) {
    throw new Unsupported('bits and punning cannot be combined');
  }
  const types = bits || (options.types ?? false);
  let file = new SourceFile(source, frontend);
  let mismatch: Mismatch | null = null;
  let statements: Statement[];
  let records: Record<string, RecordInfo>;
  let aliases: Record<string, string>;
  let punningMem: PunningMemory | null;
  let analyzedStates: State[];
  let predicted: State[];
  try {
    try {
      [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(file, frontend, punning);
    } catch (error) {
      if (!(error instanceof IllFormed)) throw error;
      if (!types) {
        throw tracesWithTypes(source, options, error) ? new NeedsFlag(error.message, 'types', error.offset) : error;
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
      verifyReplay(frontend, file.replayPreamble, replaySteps(statements, predicted));
    }
  } catch (error) {
    if (
      !punning &&
      !bits &&
      error instanceof Unsupported &&
      !(error instanceof IllFormed) &&
      !(error instanceof NeedsFlag) &&
      tracesWithPunning(source, options, error)
    ) {
      throw new NeedsFlag(error.message, 'punning', null, 'Unsupported');
    }
    throw error;
  }
  const declarations = statements.filter(s => s.declared);
  const variables: TraceVariable[] = [];
  const references: Record<string, TraceReference> = {};
  let top = -8;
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
    const addr = punningMem ? punningMem.addresses[name] : (top = floorDiv(top - size, alignment) * alignment);
    if (record) {
      const fieldsOf = (rec: RecordInfo, prefix: string): TraceField[] => {
        const flds: TraceField[] = [];
        for (const item of rec.fields) {
          const path = `${prefix}.${item.name}`;
          if (!Object.hasOwn(fieldColors, item.name)) {
            fieldColors[item.name] = Object.keys(fieldColors).length;
          }
          const shade = fieldColors[item.name];
          if (item.kind === 'struct') {
            flds.push(
              structField(
                item.name,
                item.type!,
                item.offset,
                item.size,
                fieldsOf(records[item.type!], path),
                shade
              )
            );
          } else {
            flds.push(traceField(item.name, item.offset, item.size, item.kind, shade, Boolean(item.floating)));
          }
        }
        return flds;
      };
      variables.push(struct(name, record.name, addr, size, fieldsOf(record, name), color));
    } else {
      variables.push(
        scalar(
          name,
          addr,
          size,
          declaration.pointer ? 'ptr' : 'int',
          color,
          types || punning ? declaration.type : null,
          typeof declaration.shape === 'number'
        )
      );
    }
  }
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
  const renderer = new Renderer(addresses, leaves(variables), hasRefs, types);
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
  try {
    validate(result);
  } catch (exc) {
    if (exc instanceof FormatError) {
      throw new Unsupported(`the tracer produced an invalid trace: ${exc.message}`);
    }
    throw exc;
  }
  return result;
}
