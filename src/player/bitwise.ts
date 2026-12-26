// Bitwise operators in a `bits` trace: which one a step evaluates, and how long its work shows.
import { type Integer, integerLiteral, integerSpelled } from '../core/integers.ts';
import { type ExecutionTrace, unwrapBalancedParens } from '../core/trace_format.ts';
import { T } from './constants.ts';

type Step = ExecutionTrace['steps'][number];

/** The integers `operator` works on in a step that evaluates it, and nothing else, to a value. */
export interface BitwiseOperation {
  operator: string;
  operands: bigint[];
  result: bigint;
  /** The result's type, which the operands were converted to. */
  type: string;
  info: Integer;
}

const BITWISE =
  /^(?:(?<unary>~|compl\b)|(?<left>[^\s&|^<>]+)\s*(?<binary><<|>>|[&|^]|\b(?:bitand|bitor|xor)\b))\s*(?<right>[^\s&|^<>]+)$/;
/** The operators' alternative spellings. */
const SYMBOL: Readonly<Record<string, string>> = { bitand: '&', bitor: '|', xor: '^', compl: '~' };

/** An operand's value; a negative one after a sign stands in parentheses. */
const unwrappedLiteral = (text: string): bigint | null => integerLiteral(unwrapBalancedParens(text));

/** The integer type of a spelling; a valid bits trace types every part with an integer. */
export const integerOf = (trace: ExecutionTrace, spelling: string | undefined): Integer =>
  integerSpelled(spelling ?? 'int', trace.integers) ?? integerSpelled('int')!;

/** The type of the value a step's operation leaves in the expression. */
export function resultType({ op, types }: Step): string | undefined {
  if (op?.kind !== 'eval' && op?.kind !== 'print') return undefined;
  return types?.find(t => !t.slot && t.span[0] === op.span[0])?.type;
}

/** The bitwise operator the step evaluates, if it is one. */
export function bitwiseOperation(trace: ExecutionTrace, prev: Step | null, step: Step): BitwiseOperation | null {
  if (step.op?.kind !== 'eval' || !prev) return null;
  const match = unwrapBalancedParens(prev.pane.slice(...step.op.span)).match(BITWISE)?.groups;
  const result = integerLiteral(step.op.value);
  const type = resultType(step);
  if (!match || result === null || !type) return null;
  const operands = [match.left, match.right].filter(text => text !== undefined).map(unwrappedLiteral);
  if (operands.includes(null)) return null;
  const spelled = match.unary ?? match.binary;
  const operator = SYMBOL[spelled] ?? spelled;
  return { operator, operands: operands as bigint[], result, type, info: integerOf(trace, type) };
}

/** Whether the operands' bits meet in columns, as they do for every operator but the shifts. */
export const isColumnwise = (operation: BitwiseOperation): boolean => !['<<', '>>'].includes(operation.operator);

/** Whether two operands stand over one result, bit under bit. */
export const isCombining = (operation: BitwiseOperation): boolean =>
  isColumnwise(operation) && operation.operands.length === 2;

/** How the columns of a columnwise operator take their turns, from the least significant bit. */
export interface ColumnTurns {
  /** Columns that take a turn of their own; the ones above them, all alike, share the last. */
  single: number;
  /** The turn of column `k`, in seconds from the first one's start. */
  turn(k: number): { begin: number; end: number };
  /** When column `k` leaves its bit in the result: the last turn sweeps over its columns. */
  land(k: number): number;
}

export function columnTurns({ operands, info }: BitwiseOperation): ColumnTurns {
  const width = info.size * 8;
  const column = (k: number): string => operands.map(value => (value >> BigInt(k)) & 1n).join();
  let single = width - 1;
  while (single > 0 && column(single - 1) === column(width - 1)) single--;
  const seconds = Math.min(T.column, T.columns / Math.max(1, single));
  const alike = width - single;
  const turn = (k: number) =>
    k < single
      ? { begin: k * seconds, end: (k + 1) * seconds }
      : { begin: single * seconds, end: single * seconds + (alike > 1 ? T.alike : seconds) };
  const land = (k: number): number => {
    const { begin, end } = turn(k);
    const share = k < single || alike === 1 ? 0.45 : 0.15 + (0.6 * (k - single)) / (alike - 1);
    return begin + share * (end - begin);
  };
  return { single, turn, land };
}

/** What an operator's bits do on their way to its result, in order, and for how many seconds. */
export type BitwiseWork = { name: 'columns' | 'sweep' | 'shift'; seconds: number }[];

/**
 * The bits meet one column at a time, then one sweep over the high columns that are all alike;
 * a shift moves them all at once.
 */
export function bitwiseWork(operation: BitwiseOperation): BitwiseWork {
  if (!isColumnwise(operation)) return [{ name: 'shift', seconds: T.shift }];
  const { single, turn } = columnTurns(operation);
  const { begin, end } = turn(single);
  // A top column unlike the one below it takes a turn like any other.
  if (single === operation.info.size * 8 - 1) return [{ name: 'columns', seconds: end }];
  const sweep = { name: 'sweep' as const, seconds: end - begin };
  return single ? [{ name: 'columns', seconds: begin }, sweep] : [sweep];
}
