// Which parts of a pane the player letters as addresses.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ExecutionTrace } from '../src/core/trace_format.ts';
import * as fixtures from '../src/node/fixtures.ts';
import { trace } from '../src/node/tracing.ts';
import type { AddressedPane } from '../src/player/addresses.ts';
import { prepare } from '../src/player/model.ts';

/** A pane with its addresses in guillemets. */
const marked = ({ pane, addresses }: AddressedPane): string =>
  addresses.reduceRight((text, [s, e]) => `${text.slice(0, s)}«${text.slice(s, e)}»${text.slice(e)}`, pane);
const panes = (traced: ExecutionTrace): string[] => prepare(traced).steps.map(marked);
const panesOf = (source: string): string[] => panes(trace(source));

function assertShows(shown: string[], ...expected: string[]): void {
  for (const pane of expected) assert.ok(shown.includes(pane), `${pane} in:\n${shown.join('\n')}`);
}

test('an address is told apart from a number that looks the same', () => {
  // `a` stands at 84, and holds 84.
  const shown = panesOf('int a = 84; int* p = &a; int b = 84 + *p; *p += 84; std::cout << a;');
  assertShows(shown, 'int a = 84', 'int* p = «84»', 'int b = 84 + *«84»', 'int b = 84 + 84', '*«84» += 84', 'a = 84 + 84');
});

test('a pointer read is an address until it is dereferenced', () => {
  const shown = panesOf('int a = 5; int* p = &a; int** pp = &p; **pp = 7; int* q = *pp;');
  assertShows(shown, 'int** pp = «80»', '**«80» = 7', '*p = 7', '*«92» = 7', 'a = 7', 'int* q = *«80»', 'int* q = «92»');
});

test('a null pointer is an address however it is spelled', () => {
  const shown = panesOf('int* p = nullptr; int* q = 0; int* r{}; int n = 0; p = nullptr;');
  assertShows(shown, 'int* p = «nullptr»', 'int* p = «0»', 'int* q = «0»', 'int* r = «0»', 'int n = 0', 'p = «nullptr»');
  assert.ok(!shown.includes('int* q = 0'));
});

test('an address moved by an offset is one, and the distance between two is a number', () => {
  const shown = panesOf('std::array<int, 3> a{}; int* p = &a[0]; int* q = p + 2; ptrdiff_t d = q - p;');
  assertShows(
    shown,
    'int* q = «92» + (2 × 4)', 'int* q = «92» + 8', 'int* q = «100»',
    'ptrdiff_t d = («100» - «92») / 4', 'ptrdiff_t d = 8 / 4', 'ptrdiff_t d = 2'
  );
});

test('a struct shows which of its values are addresses', () => {
  const shown = panesOf('struct N { int v; N* next; }; N b{ 72, nullptr }; N a{ 64, &b }; N c = a;');
  assertShows(shown, 'N b{ 72, «0» }', 'N a{ 64, «96» }', 'N c = N{64, «96»}');
});

test('addresses are kept through calls, in the callers that wait as well', () => {
  const traced = trace(`
int* pick(int* x)
{
    return x;
}

int* none()
{
    return 0;
}

int main()
{
    int a = 5;
    int* p = pick(&a);
    p = pick(0);
    p = none();
}`);
  assertShows(panes(traced), 'int* p = pick(«64»)', 'return «64»', 'int* p = «64»', 'p = pick(«0»)', 'return «0»', 'p = «0»');
  const waiting = prepare(traced).steps.flatMap(step => step.stack ?? []).map(marked);
  assert.deepEqual([...new Set(waiting)], ['int* p = pick(«64»)', 'p = pick(«0»)', 'p = none()']);
});

test('the types a trace records agree with what is lettered', () => {
  const sources = [
    'int a = 5; int* p = &a; int** pp = &p; **pp = 64; *pp = nullptr; int b = a + 64;',
    'std::array<int, 3> a{ 64, 68, 72 }; int* p = &a[1]; p = p + 1; *p = 68; int d = a[0] + *p;',
    'int a = 72; void* v = static_cast<void*>(&a); int* p = static_cast<int*>(v); *p = 64;',
  ];
  let compared = 0;
  const traces = [...Object.values(fixtures.TRACES).map(make => make()), ...sources.map(source => trace(source, { types: true }))];
  for (const traced of traces) {
    for (const step of prepare(traced).steps) {
      for (const { span, type } of step.types ?? []) {
        const shown = step.pane.slice(...span);
        if (!/^(?:\d+|nullptr)$/.test(shown)) continue;
        const lettered = step.addresses.some(([s, e]) => s === span[0] && e === span[1]);
        assert.equal(lettered, /\*$|nullptr_t/.test(type), `${shown} of type ${type} in ${marked(step)}`);
        compared++;
      }
    }
  }
  assert.ok(compared > 20, `${compared} typed values compared`);
});
