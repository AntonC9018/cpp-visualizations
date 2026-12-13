// What each step lights: a struct's cells light only as the statement's operations reach them.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fixtures from '../src/node/fixtures.ts';
import { trace } from '../src/node/tracing.ts';
import { type Palette, T } from '../src/player/constants.ts';
import { geometry } from '../src/player/geometry.ts';
import {
  type PreparedModel,
  type WalkingOperation,
  arrival,
  continuesOperator,
  departure,
  fills,
  landing,
  paneVariables,
  prepare,
  returnTiming,
  stepFocus,
  walkOf,
  walks,
} from '../src/player/model.ts';
import { codeThumb, lineEdge, spanBoxes } from '../src/player/parts/code_panel.ts';
import { scrolledBy } from '../src/player/shell/scroller.ts';
import { memoryWalk, paneLevels } from '../src/player/storage_path.ts';

const model = (source: string): PreparedModel => prepare(trace(source));
const stepOf = (m: PreparedModel, kind: string, name: string): number =>
  m.steps.findIndex(
    step => step.op?.kind === kind && ('name' in step.op ? step.op.name : 'target' in step.op ? step.op.target : '') === name
  );
const cells = (names: Set<string>, prefix = 's.'): string[] =>
  [...names].filter(name => name.startsWith(prefix)).sort();
/** The cells a step dims or lights, each with when it starts to. */
const changes = (m: PreparedModel, i: number, prefix = 's.'): Record<string, number> => {
  const focus = stepFocus(m, i, true);
  const changed = [...new Set([...focus.now, ...focus.before])].filter(
    name => name.startsWith(prefix) && focus.now.has(name) !== focus.before.has(name)
  );
  return Object.fromEntries(changed.sort().map(name => [name, focus.begin.get(name) ?? 0]));
};

const m = model(
  'struct In { int a; int b; }; struct S { int x; In in; }; S s{ 1, { 2, 3 } }; ' +
    'int y = s.in.b; s.in.a = 9; S t = s;'
);

test('a read into a struct lights each level as the walk reaches it', () => {
  const i = stepOf(m, 'read', 's.in.b');
  const op = m.steps[i].op as WalkingOperation;
  const windows = memoryWalk(walkOf(op), arrival(op));
  const focus = stepFocus(m, i, true);
  // The statement starts with the struct's cells dimmed; the walk lights the nested frame as it
  // steps into it, then the cell it reads as it reaches it.
  assert.deepEqual(cells(focus.before), []);
  assert.deepEqual(cells(focus.now), ['s.in', 's.in.b']);
  assert.equal(focus.begin.get('s.in'), windows[1][0]);
  assert.equal(focus.begin.get('s.in.b'), windows[2][0]);
});

test('a variable whose value went into the pane dims as the statement moves on', () => {
  const write = stepOf(m, 'write', 'y');
  assert.deepEqual(cells(stepFocus(m, write, true).now), []);
  assert.deepEqual(changes(m, write), { 's.in': 0, 's.in.b': 0 });
  assert.ok(!stepFocus(m, write, true).now.has('s'));
});

test('a write into a struct lights each level as the walk reaches it', () => {
  const i = stepOf(m, 'write', 's.in.a');
  const op = m.steps[i].op as WalkingOperation;
  const windows = memoryWalk(walkOf(op), arrival(op));
  assert.deepEqual(changes(m, i), { 's.in': windows[1][0], 's.in.a': windows[2][0] });
  // Settled, without animation, the step shows its end.
  const still = stepFocus(m, i, false);
  assert.deepEqual(still.before, still.now);
  // The statement's first step dims what the last one lit.
  assert.deepEqual(cells(stepFocus(m, i - 1, true).now), []);
});

test('a whole struct read lights all of it', () => {
  const focus = stepFocus(m, stepOf(m, 'read', 's'), true);
  assert.deepEqual(cells(focus.now), ['s.in', 's.in.a', 's.in.b', 's.x']);
});

test('copying a field lights the source as read and the destination as written', () => {
  const c = model(
    'struct In { int a; int b; }; struct S { int x; In in; }; S s{ 1, { 2, 3 } }; S u{ 4, { 5, 6 } }; ' +
      'u.in = s.in;'
  );
  const read = stepOf(c, 'read', 's.in');
  assert.deepEqual(cells(stepFocus(c, read, true).now, 'u.'), [], 'the destination waits for its value');
  const write = stepOf(c, 'write', 'u.in');
  const at = landing(c.steps[write].op as WalkingOperation);
  assert.deepEqual(cells(stepFocus(c, read, true).now), ['s.in', 's.in.a', 's.in.b']);
  // The source dims as its value leaves the pane for the destination.
  assert.deepEqual(cells(stepFocus(c, write, true).now), []);
  assert.deepEqual(changes(c, write, 'u.'), {
    'u.in': at,
    'u.in.a': at,
    'u.in.b': at,
  });
});

test('a struct of one field dims it until the write walk reaches it', () => {
  const one = model('struct S { int a; }; S s{ 1 }; s.a = 5;');
  const write = stepOf(one, 'write', 's.a');
  assert.deepEqual(cells(stepFocus(one, write - 1, true).now), []);
  assert.deepEqual(changes(one, write), { 's.a': landing(one.steps[write].op as WalkingOperation) });
});

test('a dereference dims the siblings at once and lights its target as the arrow arrives', () => {
  const d = model('struct S { int a; int b; }; S s{ 1, 2 }; S* p = &s; int r = s.b; int q = p->a;');
  const deref = stepOf(d, 'deref', 's.a');
  const at = arrival(d.steps[deref].op!) - 0.15;
  assert.deepEqual(changes(d, deref), { 's.a': at });
  // The read of s.b lit it; the write of its value dims it straight away.
  assert.deepEqual(changes(d, stepOf(d, 'write', 'r')), { 's.b': 0 });
});

test('an address walks to its cell and lights it as the walk lands', () => {
  const a = model('struct S { int a; int b; }; S s{ 1, 2 }; int* p = &s.a;');
  const i = stepOf(a, 'addr', 's.a');
  const op = a.steps[i].op as WalkingOperation;
  assert.deepEqual(walkOf(op), ['s', 's.a']);
  assert.ok(departure(op) > T.prepare);
  assert.deepEqual(changes(a, i), { 's.a': memoryWalk(['s', 's.a'], arrival(op)).at(-1)![0] });
});

test('the address of a struct lights none of its fields', () => {
  const a = model('struct N { int f; int g; }; struct S { int x; N n; }; S s{ 1, { 2, 3 } }; N* p = &s.n;');
  const i = stepOf(a, 'addr', 's.n');
  assert.deepEqual(walkOf(a.steps[i].op as WalkingOperation), ['s', 's.n']);
  // Its frame lights whole, its cells stay dim.
  assert.deepEqual(cells(stepFocus(a, i, true).now), ['s.n']);
  assert.ok(stepFocus(a, i, true).now.has('s'));
  const through = model(
    'struct N { int f; int g; }; struct S { int x; N n; }; S s{ 1, { 2, 3 } }; S* p = &s; N* q = &p->n;'
  );
  for (let k = stepOf(through, 'deref', 's.n'); k <= stepOf(through, 'addr', 's.n'); k++) {
    assert.deepEqual(cells(stepFocus(through, k, true).now).filter(name => name !== 's.n'), [], `step ${k}`);
  }
});

test('what a read reached dims as the statement moves on, what it writes back stays', () => {
  const r = model('struct S { int a; int b; }; S s{ 1, 2 }; int t = 3; s.b = s.a + t;');
  assert.deepEqual(changes(r, stepOf(r, 'read', 't')), { 's.a': 0 });
  const c = model('struct S { int a; int b; }; S s{ 1, 2 }; s.a += 3;');
  const eval_ = c.steps.findIndex(step => step.op?.kind === 'eval');
  assert.deepEqual(cells(stepFocus(c, eval_, true).now), ['s.a']);
  // The write lands where the read already walked.
  assert.deepEqual(walkOf(c.steps[stepOf(c, 'write', 's.a')].op as WalkingOperation), ['s.a']);
});

test('a variable the pane names until the step rewrites it dims as the rewrite lands', () => {
  const z = model('struct S { int a; int b; }; S s{ 1, 2 }; int z = sizeof(s);');
  const i = z.steps.findIndex(step => step.op?.kind === 'eval');
  const focus = stepFocus(z, i, true);
  assert.ok(focus.before.has('s') && !focus.now.has('s'));
  assert.equal(focus.begin.get('s'), arrival(z.steps[i].op!));
});

test('an address the pane does not spell with & does not walk', () => {
  const d = model('#include <array>\nstd::array<int, 3> a{ 1, 2, 3 };\nint* r = a.data();');
  const addr = d.steps.find(step => step.op?.kind === 'addr')!.op as WalkingOperation;
  assert.deepEqual(walkOf(addr), [addr.name]);
});

test('a field after -> is not a variable of that name', () => {
  const f = model('struct S { int x; int y; }; S s{ 1, 2 }; int x = 5; S* p = &s; p->x = 3;');
  const read = stepOf(f, 'read', 'p');
  assert.ok(!stepFocus(f, read, true).now.has('x'));
});

test('a pane names no variable in a field, a literal or a struct type, however spaced', () => {
  const panes = (source: string): string[] => {
    const t = model(source);
    return t.steps.flatMap(step => [...paneVariables(t, step)].map(name => `${step.pane}: ${name}`));
  };
  const named = (source: string, name: string): string[] =>
    panes(source).filter(entry => entry.endsWith(`: ${name}`));
  assert.deepEqual(named('struct S { int x; int y; }; S s{ 1, 2 }; int x = 5; S* p = &s; p-> x = 3;', 'x')
    .filter(entry => entry.includes('->')), []);
  assert.deepEqual(named('#include <iostream>\nint main() { int n = 1; std::cout << \'\\n\'; }', 'n'), [
    'int n = 1: n',
    'int n = 1: n',
  ]);
  assert.deepEqual(
    named('struct N { int f; int g; };\nstruct A { N n; int f; };\nint N = 4;\nA a{};\nA b = a;', 'N'),
    ['int N = 4: N', 'int N = 4: N']
  );
});

test('a chain a dereference arrived at walks only from where it arrived', () => {
  const d = model(
    'struct N { int f; int g; }; struct A { N n; int f; }; A b{ { 1, 2 }, 3 }; N* q = &b.n; ' +
      'q->g = 9; int x = (*q).f;'
  );
  const write = d.steps[stepOf(d, 'write', 'b.n.g')].op as WalkingOperation;
  assert.deepEqual(walkOf(write), ['b.n.g']);
  assert.equal(departure(write), T.writeHold);
  const read = d.steps[stepOf(d, 'read', 'b.n.f')].op as WalkingOperation;
  assert.deepEqual(walkOf(read), ['b.n', 'b.n.f']);
  // So does a compound assignment's write, through a pointer or a reference.
  for (const statement of ['N* q = &b.n; q->g += 4;', 'int& t = b.n.g; t += 1;']) {
    const c = model('struct N { int f; int g; }; struct A { N n; int f; }; A b{ { 1, 2 }, 3 }; ' + statement);
    const write = c.steps.findLast(step => step.op?.kind === 'write')!.op as WalkingOperation;
    assert.deepEqual(walkOf(write), ['b.n.g'], statement);
  }
});

function statementOf(mm: PreparedModel, i: number): number {
  let start = i;
  while (start > 0 && mm.steps[start - 1].line === mm.steps[i].line) start--;
  return start;
}

test('a dereferenced struct the statement goes into lights only the field, as the walk reaches it', () => {
  const d = model('struct S { int a; int b; }; S s{ 1, 2 }; S* p = &s; (*p).a = 3;');
  const deref = stepOf(d, 'deref', 's');
  assert.deepEqual(cells(stepFocus(d, deref, true).now), []);
  const write = stepOf(d, 'write', 's.a');
  assert.deepEqual(changes(d, write), { 's.a': landing(d.steps[write].op as WalkingOperation) });
  assert.deepEqual(cells(stepFocus(d, write, true).now), ['s.a']);
});

test('a field read elsewhere in the statement leaves a whole dereferenced struct lit', () => {
  const t = model('struct S { int a; int b; }; struct T { S v; int i; }; S s{ 1, 2 }; S* p = &s; T t{ *p, s.a };');
  const deref = stepOf(t, 'deref', 's');
  assert.deepEqual(cells(stepFocus(t, deref, true).now), ['s.a', 's.b']);
  const w = model('struct S { int a; int b; }; S s{ 1, 2 }; S* p = &s; *p = S{ s.a, 4 };');
  const target = stepOf(w, 'deref', 's');
  assert.deepEqual(cells(stepFocus(w, target, true).now), ['s.a', 's.b']);
});

test('a field reached through parentheses, spaces or a reference chain lights alone', () => {
  const setup = 'struct S { int a; int b; }; S s{ 1, 2 }; S* p = &s; ';
  for (const [statement, kind] of [
    ['(*p) . a += 3;', 'read'],
    ['(*p) . a = 3;', 'write'],
    ['int x = ((*p).a);', 'read'],
    ['S& r = s; S& q = r; int x = (q).a;', 'read'],
    ['((*p).a) = 3;', 'write'],
    ['((*p).a) += 3;', 'read'],
    ['S& r = s; (r).a = 3;', 'write'],
    ['int& r = ((*p).a);', 'bind'],
    ['int& r = (*p) . a;', 'bind'],
  ] as const) {
    const t = model(setup + statement);
    const last = t.steps.length - 1;
    const first = statementOf(t, last);
    for (let i = first; i <= last; i++) {
      const lit = cells(stepFocus(t, i, true).now);
      assert.ok(!lit.includes('s.b'), `${statement}: s.b lit at step ${i}`);
    }
    const reach = t.steps.findIndex(
      (step, i) =>
        i >= first &&
        step.op?.kind === kind &&
        (step.op.kind === 'bind' ? step.op.target : 'name' in step.op ? step.op.name : '') === 's.a'
    );
    assert.deepEqual(cells(stepFocus(t, reach, true).now), ['s.a'], statement);
  }
});

test('the pane box of a walk ends where each level ends, however the chain is spaced', () => {
  const walk = ['a', 'a.n', 'a.n.g'];
  assert.deepEqual(paneLevels(walk, 'p = &a.n.g;', 4), [2, 4, 6]);
  assert.deepEqual(paneLevels(walk, 'p = & a.n.g;', 4), [3, 5, 7]);
  assert.deepEqual(paneLevels(walk, 'p = &(a).n.g;', 4), [3, 6, 8]);
  assert.deepEqual(paneLevels(walk, 'a.n. g += 1', 0), [1, 3, 6]);
  assert.deepEqual(paneLevels(['a', 'a.f', 'a.f.[0]'], 'a.f[ 0 ]', 0), [1, 3, 8]);
  assert.equal(paneLevels(walk, 'a.n.gx', 0), null);
  assert.equal(paneLevels(['a'], 'a', 0), null);
});

test('two statements on one line are still two', () => {
  const t = trace('struct S { int x; int y; }; S s{ 1, 2 }; s.x = 5; int b = s.y;');
  const last = t.steps.at(-1)!.line;
  for (const step of t.steps) if (step.line === last - 1) step.line = last;
  const m = prepare(t);
  const opening = m.steps.findIndex((step, i) => i > 0 && !step.op && step.line === last && m.steps[i - 1].line === last);
  // The write of `s.x` stays with its own statement, not lit into the next.
  assert.deepEqual(cells(stepFocus(m, opening, true).now), []);
});

test('a walk recorded for one step does not shorten another that shares its operation', () => {
  const t = trace(
    'struct In { int a; int b; }; struct S { int x; In in; }; S s{ 1, { 2, 3 } }; In* q = &s.in; ' +
      'int y = (*q).b; int z = s.in.b;'
  );
  const reads = t.steps.flatMap((step, i) => (step.op?.kind === 'read' && step.op.name === 's.in.b' ? [i] : []));
  assert.deepEqual(t.steps[reads[0]].op, t.steps[reads[1]].op);
  t.steps[reads[1]].op = t.steps[reads[0]].op;
  const m = prepare(t);
  const walk = (i: number): string[] => walkOf(m.steps[i].op as WalkingOperation);
  assert.deepEqual(walk(reads[0]), ['s.in', 's.in.b']);
  assert.deepEqual(walk(reads[1]), ['s', 's.in', 's.in.b']);
});

test('an operator lights before the first of its operands converts, and stays through the rest', () => {
  const t = prepare(trace('#include <cstdint>\nuint8_t a = 200;\nint b = a + a;', { types: true }));
  const converts = t.steps.flatMap((step, i) =>
    step.line === 1 && step.op?.kind === 'convert' ? [i] : []
  );
  assert.equal(converts.length, 2);
  assert.deepEqual(converts.map(i => continuesOperator(t.steps, i)), [false, true]);
  assert.deepEqual(converts.map(i => arrival(t.steps[i].op!)), [T.operator + T.evaluate, T.evaluate]);
});

test('a pointer field stays lit while dereferenced', () => {
  const mm = model('struct S { int* p; }; int n = 1; S s{ &n }; *s.p = 2;');
  const deref = stepOf(mm, 'deref', 'n');
  const focus = stepFocus(mm, deref, true);
  assert.equal(focus.before.has('s.p'), true);
  assert.equal(focus.now.has('s.p'), true);
  assert.equal(focus.now.has('n'), true);
  assert.equal(focus.begin.get('n'), arrival(mm.steps[deref].op!) - 0.15);
});

const TEST_PALETTE: Palette = {
  outputLabel: 'Output',
  bg: '#000',
  panel: '#111',
  pane: '#222',
  fg: '#fff',
  muted: '#888',
  grey: '#777',
  context: '#999',
  read: '#09f',
  readFill: '#012',
  write: '#fa0',
  writeFill: '#210',
  derefFill: '#333',
  highlight: '#444',
  deadFill: '#222',
  deadStroke: '#555',
  gapStroke: '#666',
  tether: '#888',
  error: '#f44',
  pointee: '#f96',
  pointeeHalo: '#222',
  pointeeLanded: '#f96',
  typeLabel: 'fill',
  vars: ['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f'],
  fields: ['#f80', '#08f', '#8f0', '#f08'],
  types: ['#88f', '#8f8', '#f88', '#ff8'],
};

test('passing a struct argument walks memory and lights all parameter fields', () => {
  const mm = model(
    'struct Vector { int x; int y; };\n' +
      'int use(Vector p) { return p.x + p.y; }\n' +
      'int main() { Vector v{ 2, 3 }; int r = use(v); }'
  );
  const passIndex = mm.steps.findIndex(step => step.op?.kind === 'pass');
  assert.ok(passIndex >= 0);
  const op = mm.steps[passIndex].op!;
  assert.equal(fills(op), true);
  assert.equal(walks(op), true);
  const focus = stepFocus(mm, passIndex, true);
  assert.ok(focus.now.has('p@use#1'));
  assert.ok(focus.now.has('p@use#1.x'));
  assert.ok(focus.now.has('p@use#1.y'));
});

test('void return timing skips the value flight while valued return runs all three legs', () => {
  const voidRet = { kind: 'return' as const, frame: 'bump#1' };
  const valRet = { kind: 'return' as const, frame: 'add#1', value: '7' };
  const vt = returnTiming(voidRet);
  const rt = returnTiming(valRet);
  assert.equal(vt.begin, 0.1);
  assert.equal(vt.landed, 0.6);
  assert.equal(vt.at, vt.landed);
  assert.equal(arrival(voidRet), vt.landed);
  assert.ok(rt.begin > rt.drop);
  assert.ok(rt.rise > rt.landed);
  assert.ok(rt.at > rt.rise);
  assert.equal(arrival(valRet), rt.at);
});

test('codeThumb sizes against the inset track and maps drag travel exactly to maxScroll', () => {
  const base = geometry(prepare(fixtures.calls_reuse()), TEST_PALETTE, false, 900, {
    codeScroll: true,
    maxStageHeight: 300,
    maxScale: 0.6,
  });
  // Barely overflowing code: 400-unit window over 404 units of content must still fit the inset track (392).
  const barely = {
    ...base,
    code: { ...base.code, y: 20, h: 400 },
    codeView: { h: 400, contentH: 404, maxScroll: 4 },
  };
  const top = codeThumb(barely, 0)!;
  const bottom = codeThumb(barely, 4)!;
  assert.ok(top.h <= 392, `thumb height ${top.h} must fit inset track 392`);
  assert.ok(bottom.y >= top.y, 'increasing scroll offset must never move thumb upward');
  assert.ok(bottom.y + bottom.h <= barely.code.y + barely.code.h - 4 + 1e-6);

  // 200-unit window over 400 units: dragging across the full thumb travel maps to exact maxScroll (200).
  const half = {
    ...base,
    code: { ...base.code, y: 10, h: 200 },
    codeView: { h: 200, contentH: 400, maxScroll: 200 },
  };
  const t0 = codeThumb(half, 0)!;
  const tEnd = codeThumb(half, 200)!;
  const travel = tEnd.y - t0.y;
  assert.ok(travel > 0);
  assert.ok(Math.abs(travel * t0.scrollPerUnit - 200) < 1e-6);
});

test('scrolledBy clips code hover targets to the window even at offset zero', () => {
  const base = geometry(prepare(fixtures.calls_reuse()), TEST_PALETTE, false, 900);
  const top = base.code.y;
  const bottom = base.code.y + base.code.h;
  const g = {
    ...base,
    typeTargets: [
      { type: 'S', underline: true, x: 50, y: bottom - 10, w: 30, h: 24 }, // straddles bottom
      { type: 'S', underline: true, x: 50, y: bottom + 20, w: 30, h: 24 }, // fully below window
      { type: 'S', underline: true, x: 50, y: top + 20, w: 30, h: 24 }, // fully inside
      { type: '', note: 'sliver', x: 500, y: bottom + 50, w: 12, h: 80 }, // non-code target kept
    ],
  };
  const clipped = scrolledBy(g, 0);
  assert.equal(clipped.typeTargets.length, 3, 'target below window is dropped at offset 0');
  const partial = clipped.typeTargets[0];
  assert.equal(partial.h, 10, 'straddling target is clipped to the bottom edge');
  assert.equal(partial.underline, false, 'straddling target drops its hidden bottom underline');
  assert.equal(clipped.typeTargets[1].underline, true);
  assert.equal(clipped.typeTargets[2].note, 'sliver');
});

test('spanBoxes splits wrapped parameters into positive-width rects and lineEdge clamps scrolled lines', () => {
  const mm = model(
    'int sum(int veryLongFirstParameterName, int veryLongSecondParameterName) {\n' +
      '    return veryLongFirstParameterName + veryLongSecondParameterName;\n' +
      '}\n' +
      'int main() { int r = sum(1, 2); }'
  );
  // Narrow viewport forces the function header to wrap across multiple code rows.
  const g = geometry(mm, TEST_PALETTE, true, 360, { codeScroll: true, maxStageHeight: 260, maxScale: 0.6 });
  assert.ok(g.codeRows[0].length > 1, 'header wraps on narrow viewport');
  const open = mm.source[0].indexOf('(');
  const close = mm.source[0].lastIndexOf(')');
  const boxes = spanBoxes(g, 0, [open + 1, close]);
  assert.ok(boxes.length >= 2, 'wrapped parameter list yields one box per spanned row');
  for (const [, , w, h] of boxes) {
    assert.ok(w > 0 && h > 0, `expected positive box dimensions, got ${w}x${h}`);
  }

  // Scrolling far down clamps line 0 to the top edge of the code window, and far up clamps last line to bottom.
  const scrolled = scrolledBy(g, 1000);
  assert.equal(lineEdge(scrolled, 0), scrolled.code.y + 8);
  const scrolledUp = scrolledBy(g, -1000);
  assert.equal(lineEdge(scrolledUp, mm.source.length - 1), scrolledUp.code.y + scrolledUp.code.h - 8);
});

test('framed geometry fits byte width within budget, draws slivers on wrapped rows, and reduces code wraps', () => {
  // 1. framedByteFor in calls-reuse must keep all placed frames inside the memory column.
  const reuse = prepare(fixtures.calls_reuse());
  const gReuse = geometry(reuse, TEST_PALETTE, false, 780, { codeScroll: true, codeFloorPx: 12, maxStageHeight: 500, maxScale: 0.6 });
  const rightEdge = Math.max(...gReuse.frames.map(f => f.x + f.w));
  assert.ok(rightEdge <= gReuse.width, `frames overflow stage width: ${rightEdge} > ${gReuse.width}`);

  // 2. When frames wrap onto separate rows (e.g. long code header beside multi-frame stack),
  // a callee frame on row > 0 still receives a bookkeeping sliver.
  const longHeader = model(
    'int computeLongNamedTotal(int firstValue, int secondValue) {\n' +
      '    int total = firstValue + secondValue;\n' +
      '    return total;\n' +
      '}\n' +
      'int main() {\n' +
      '    int alpha = 1;\n' +
      '    int beta = 2;\n' +
      '    int gamma = computeLongNamedTotal(alpha, beta);\n' +
      '}'
  );
  const gStackedFrames = geometry(longHeader, TEST_PALETTE, false, 820, {
    codeScroll: true,
    codeFloorPx: 12,
    maxStageHeight: 620,
    maxScale: 0.6,
  });
  const gNoFloor = geometry(longHeader, TEST_PALETTE, false, 820, {
    codeScroll: true,
    maxStageHeight: 620,
    maxScale: 0.6,
  });
  const wraps = (g: ReturnType<typeof geometry>) => g.codeRows.flat().length - g.codeRows.length;
  assert.ok(
    wraps(gStackedFrames) < wraps(gNoFloor),
    `codeFloorPx should pick fewer wraps (${wraps(gStackedFrames)} vs ${wraps(gNoFloor)})`
  );
  const callee = gStackedFrames.frames.find(f => f.depth > 0)!;
  assert.ok(callee.sliver && callee.sliver.w > 0 && callee.sliver.h > 0, 'callee keeps its bookkeeping sliver');

  // Explicitly force multi-row frame stacking and verify callee on row 1 still gets its sliver.
  const deep = model(
    'int b(int y) { return y + 1; }\n' +
      'int a(int x) { int r = b(x); return r; }\n' +
      'int main() { int v = a(3); }'
  );
  const gWrapped = geometry(deep, TEST_PALETTE, false, 640, {
    codeScroll: true,
    codeFloorPx: 12,
    maxStageHeight: 700,
    maxScale: 0.6,
  });
  for (const frame of gWrapped.frames.filter(f => f.depth > 0)) {
    assert.ok(frame.sliver && frame.sliver.w > 0 && frame.sliver.h > 0, `${frame.id} has sliver`);
  }
});
