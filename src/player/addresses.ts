// Which parts of each step's pane are addresses: what a pointer holds, as opposed to a plain value.
import { openCompound } from '../core/compound.ts';
import type { Span, Suspended, TraceStep } from '../core/trace_format.ts';

/** A pane and the parts of it that are addresses, in order. */
export interface AddressedPane {
  pane: string;
  addresses: Span[];
}

export interface ModelSuspended extends Suspended, AddressedPane {}

/** A trace's step, with the addresses in its pane and in those of the callers waiting. */
export interface ModelStep extends TraceStep, AddressedPane {
  stack?: ModelSuspended[];
}

interface Cell {
  name: string;
  kind: 'int' | 'ptr' | 'struct';
}

const ADDRESS = /^(?:\d+|nullptr)$/;
const NULL_POINTER = /\bnullptr\b/g;
/** The items a value spells, one or those of a brace list, without the names of nested structs. */
const ITEMS = /[^\s{},]+(?=\s*(?:[,}]|$))/g;

const moved = (spans: Span[], by: number): Span[] => spans.map(([s, e]): Span => [s + by, e + by]);
const inside = (spans: Span[], [s, e]: Span): Span[] => spans.filter(span => span[0] >= s && span[1] <= e);

/** The addresses in `value`, as it is read from `cells` or stored into them. */
export function addressesIn(value: string, cells: Cell[]): Span[] {
  const items = [...value.matchAll(ITEMS)];
  // A struct read before anything wrote it is one `?`, and a reference's argument is a name.
  if (items.length !== cells.length) return [];
  return items
    .filter((item, k) => cells[k].kind === 'ptr' && ADDRESS.test(item[0]))
    .map((item): Span => [item.index, item.index + item[0].length]);
}

/** How a step's pane came from an earlier one: `span` of that step's turned into `[span[0], end)`. */
interface Rewrite {
  from: number;
  span: Span;
  end: number;
}

/** Each step's rewrite; null for a pane of its own, as a statement's starts. */
function rewrites(steps: TraceStep[]): (Rewrite | null)[] {
  // The steps whose panes wait for a call to return.
  const waiting: number[] = [];
  return steps.map((step, i) => {
    const { op } = step;
    const prev = steps[i - 1];
    if (!op || !prev || op.kind === 'enter') return null;
    if (op.kind === 'call') {
      waiting.push(i - 1);
      return null;
    }
    const replaced = (from: number, span: Span): Rewrite =>
      ({ from, span, end: step.pane.length - (steps[from].pane.length - span[1]) });
    if (op.kind === 'return') {
      const from = waiting.pop()!;
      return replaced(from, 'value' in op ? prev.stack!.at(-1)!.call : [0, 0]);
    }
    if (op.kind === 'read' && op.compound) {
      const { compound, value, span } = op;
      const opened = (op.grouped === undefined ? [false, true] : [op.grouped])
        .map(grouped => openCompound(prev.pane, span, value, compound, grouped))
        .find(({ text }) => text === step.pane)!;
      return { from: i - 1, span: [span[0], opened.from], end: opened.right };
    }
    const rewriting = step.pane !== prev.pane || op.kind === 'convert';
    return replaced(i - 1, rewriting && 'span' in op ? op.span : [0, 0]);
  });
}

/** The addresses in what `step` put in its pane at `at`, from those its pane's rewrite had. */
function produced(step: TraceStep, prev: AddressedPane, at: Span, span: Span, cellsOf: (name: string) => Cell[]): Span[] {
  const op = step.op!;
  const text = step.pane.slice(...at);
  switch (op.kind) {
    case 'addr':
      return [at];
    case 'read':
      return moved(addressesIn(op.value, cellsOf(op.name)), at[0] + text.indexOf(op.value));
    case 'return':
      // The callee's pane ends in the value, and so does what takes the call's place.
      return moved(prev.addresses, at[1] - prev.pane.length);
    case 'convert':
      return ADDRESS.test(text) && op.to.endsWith('*') ? [at] : [];
    case 'eval': {
      const operands = inside(prev.addresses, span);
      // An address moved by an offset is one; what is between two is a number.
      if (ADDRESS.test(text)) return operands.length === 1 ? [at] : [];
      return kept(prev.pane.slice(...span), moved(operands, -span[0]), text).map(([s, e]) => [s + at[0], e + at[0]]);
    }
    default:
      return [];
  }
}

/** Where the addresses of `before` stand in `after`, which spells the same operands around them. */
function kept(before: string, addresses: Span[], after: string): Span[] {
  const words = (text: string): RegExpExecArray[] => [...text.matchAll(/\w+/g)];
  return addresses.flatMap(([s, e]) => {
    const word = before.slice(s, e);
    const nth = words(before).filter(w => w[0] === word && w.index < s).length;
    const same = words(after).filter(w => w[0] === word)[nth];
    return same ? [[same.index, same.index + word.length] as Span] : [];
  });
}

/** `steps` with the addresses in their panes; `leaves` are the trace's cells. */
export function withAddresses(steps: TraceStep[], leaves: Cell[]): ModelStep[] {
  const cellsOf = (name: string): Cell[] =>
    leaves.filter(leaf => leaf.name === name || leaf.name.startsWith(`${name}.`));
  const origins = rewrites(steps);
  const found: Span[][] = [];
  /** The addresses around the part a step rewrote, where they stand after it. */
  const carried = ({ from, span: [s, e], end }: Rewrite): Span[] =>
    [...inside(found[from], [0, s]), ...moved(inside(found[from], [e, Infinity]), end - e)];
  const add = (at: number, spans: Span[]): void => {
    const fresh = spans.filter(([s]) => !found[at].some(span => span[0] === s));
    found[at] = [...found[at], ...fresh].sort((a, b) => a[0] - b[0]);
  };

  steps.forEach((step, i) => {
    const origin = origins[i];
    if (!origin) {
      found.push([...step.pane.matchAll(NULL_POINTER)].map((r): Span => [r.index, r.index + r[0].length]));
      return;
    }
    const { span, end } = origin;
    found.push([]);
    add(i, carried(origin));
    if (span[1] > span[0]) {
      add(i, produced(step, { pane: steps[i - 1].pane, addresses: found[i - 1] }, [span[0], end], span, cellsOf));
    }
  });

  // A null pointer spelled `0` or `{}` is known only by where it is stored. It is an address back to
  // where it came from, and in every pane that kept it.
  steps.forEach(({ op }, i) => {
    if (op?.kind !== 'write' && op?.kind !== 'pass') return;
    for (const address of moved(addressesIn(op.value, cellsOf(op.name)), op.span[0])) {
      let at = i;
      let [s, e] = address;
      while (!found[at].some(span => span[0] === s)) {
        add(at, [[s, e]]);
        const origin = origins[at];
        if (!origin) break;
        const { from, span, end } = origin;
        let by = 0;
        if (s < end && e > span[0]) {
          if (steps[at].op!.kind !== 'return') break;
          // The callee's pane ends in the value it returned.
          at -= 1;
          by = steps[at].pane.length - end;
        } else {
          at = from;
          if (s >= end) by = span[1] - end;
        }
        [s, e] = [s + by, e + by];
      }
    }
  });
  origins.forEach((origin, i) => origin && add(i, carried(origin)));

  const waiting: number[] = [];
  return steps.map((step, i) => {
    if (step.op?.kind === 'call') waiting.push(i - 1);
    else if (step.op?.kind === 'return') waiting.pop();
    return {
      ...step,
      addresses: found[i],
      stack: step.stack?.map((caller, k) => ({ ...caller, addresses: found[waiting[k]] })),
    };
  });
}
