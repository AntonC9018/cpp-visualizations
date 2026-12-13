// Pointer arithmetic: memory moves the pointer, and the pane scales the count to bytes.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { trace, Unsupported } from '../src/node/tracing.ts';
import { final, ops, panes } from './trace_helpers.ts';

const ARRAY = 'std::array<int, 2> arr{}; int* p = &arr[0];';

test('a sum scales its offset by the size of the pointee, a step at a time', () => {
  const result = trace(`${ARRAY} p = p + 1;`, { types: true });
  assert.deepEqual(panes(result, 2), [
    'p = p + 1',
    'p = 72 + 1',
    'p = 72 + (1 × sizeof(int))',
    'p = 72 + (1 × 4)',
    'p = 72 + 4',
    'p = 76',
    'p = 76',
  ]);
  const scaled = ops(result, 2).filter(op => op.kind === 'eval');
  assert.deepEqual(scaled.map(op => op.kind === 'eval' && op.scaling), [
    { type: 'int*', pointers: [[4, 6]] },
    { type: 'int*', pointers: [[4, 6]] },
    { type: 'int*', pointers: [[4, 6]] },
    { type: 'int*', pointers: [[4, 6]] },
  ]);
  // The parts the scaling explains carry no type of their own.
  const opened = result.steps.find(step => step.pane === 'p = 72 + (1 × sizeof(int))')!;
  assert.deepEqual(opened.types?.map(part => part.type), ['int*', 'int*']);
  assert.deepEqual(final(result, 'targets'), { p: 'arr.[1]' });
});

test('the parentheses of a dereferenced sum drop with the last sum', () => {
  const result = trace(`${ARRAY} *(p + 1) = 6;`);
  assert.deepEqual(panes(result, 2), [
    '*(p + 1) = 6',
    '*(72 + 1) = 6',
    '*(72 + (1 × sizeof(int))) = 6',
    '*(72 + (1 × 4)) = 6',
    '*(72 + 4) = 6',
    '*76 = 6',
    'arr[1] = 6',
    'arr[1] = 6',
  ]);
  // A computed address is dereferenced through no pointer variable.
  assert.deepEqual(ops(result, 2).find(op => op.kind === 'deref'), { kind: 'deref', target: 'arr.[1]', span: [0, 3] });
  assert.deepEqual(final(result, 'targets'), { p: 'arr.[0]' });
});

test('a difference counts elements, either way round', () => {
  const result = trace(`${ARRAY} int* q = p + 1; ptrdiff_t x = q - p; ptrdiff_t y = p - q;`, { types: true });
  assert.deepEqual(panes(result, 3).slice(3), [
    'ptrdiff_t x = (100 - 96) / sizeof(int)',
    'ptrdiff_t x = (100 - 96) / 4',
    'ptrdiff_t x = 4 / 4',
    'ptrdiff_t x = 1',
    'ptrdiff_t x = 1',
  ]);
  assert.deepEqual(panes(result, 4).slice(5, 7), ['ptrdiff_t y = -4 / 4', 'ptrdiff_t y = -1']);
  const bytes = result.steps.find(step => step.pane === 'ptrdiff_t x = 4 / 4')!;
  assert.deepEqual(bytes.types?.at(-1), { span: [14, 15], type: 'ptrdiff_t' });
  assert.deepEqual([final(result).x, final(result).y], [1, -1]);
});

test('byte-sized elements scale by one', () => {
  const result = trace(
    'std::array<uint8_t, 5> arr{}; uint8_t* first{ &arr[0] }; uint8_t* last{ &arr[4] }; ptrdiff_t d{ last - first };'
  );
  assert.ok(panes(result, 3).includes('ptrdiff_t d = (95 - 91) / sizeof(uint8_t)'));
  assert.ok(panes(result, 3).includes('ptrdiff_t d = (95 - 91) / 1'));
  assert.equal(final(result).d, 4);
});

test('a pointer one past an array points at whatever lies there, and writing through it is undefined', () => {
  const result = trace(
    'int neighbor{ 6 }; std::array<int, 2> arr{}; int* past{ arr.data() + arr.size() }; *past = 7;'
  );
  assert.ok(panes(result, 2).includes('int* past = 76 + (2 × sizeof(int))'));
  assert.deepEqual(final(result, 'targets'), { past: 'neighbor' });
  assert.deepEqual(ops(result, 3).find(op => op.kind === 'deref'), {
    kind: 'deref', target: 'neighbor', via: 'past', outside: true, span: [0, 3],
  });
  assert.equal(final(result).neighbor, 7);

  // A neighbor declared after the array also lands past its end when descending order puts nothing there.
  const lab12 = trace(
    'std::array<int, 2> arr{}; int neighbor{ 6 }; int* past{ arr.data() + arr.size() }; *past = 7; std::cout << neighbor << std::endl;'
  );
  assert.ok(panes(lab12, 2).includes('int* past = 64 + (2 × sizeof(int))'));
  assert.deepEqual(final(lab12, 'targets'), { past: 'neighbor' });
  assert.deepEqual(ops(lab12, 3).find(op => op.kind === 'deref'), {
    kind: 'deref', target: 'neighbor', via: 'past', outside: true, span: [0, 3],
  });
  assert.equal(final(lab12).neighbor, 7);
});

test('a computed address need not come from arithmetic', () => {
  const result = trace('int a{5}; int b = *(&a);');
  assert.ok(ops(result, 1).some(op => op.kind === 'deref' && op.target === 'a' && !('via' in op)));
  assert.equal(final(result).b, 5);
});

test('arithmetic that leaves its array, or crosses objects, is refused', () => {
  for (const [source, reason] of [
    ['int a{1}; int* p{&a}; int* q = p + 2;', /leaves a is undefined/],
    [`${ARRAY} int* q = p - 1;`, /leaves arr is undefined/],
    ['int a{1}; int* p{&a}; int d = *(p + 1);', /past the end of an array is undefined/],
    ['int a{1}; int b{2}; int* p{&a}; int* q{&b}; long d = p - q;', /different objects/],
    ['int* p{}; int* q = p + 1;', /null pointer/],
  ] as const) {
    assert.throws(() => trace(source), { name: Unsupported.name, message: reason }, source);
  }
});

test('one-past struct pointers use the aggregate stride, including padded records', () => {
  const plain = trace('struct S { int x; }; S a[1]{{1}}; S* p = a + 1;');
  const aAddr = plain.variables.find(v => v.name === 'a')!.address;
  assert.equal(final(plain).p, aAddr + 4);
  assert.deepEqual(final(plain, 'targets'), {});

  const padded = trace('struct S { long x; int8_t c; }; S a[1]{{1, 2}}; S* p = a + 1;');
  const paddedVar = padded.variables.find(v => v.name === 'a')!;
  assert.equal(paddedVar.size, 16);
  assert.equal(final(padded).p, paddedVar.address + 16);
  assert.deepEqual(final(padded, 'targets'), {});
});

test('negative scaled bytes keep parentheses after minus, narrowing differences type as ptrdiff_t, and aggregate init types stay disjoint', () => {
  const neg = trace('int a[2]{}; int* p = &a[1]; int* q = p-(-1);');
  assert.ok(panes(neg, 2).includes('int* q = 84-(-4)'));
  assert.ok(!panes(neg, 2).some(p => p.includes('--')));

  const narrow = trace('int a[2]{}; int* p = a; int* q = a + 1; int d = q - p;', { types: true });
  const conv = ops(narrow, 3).find(op => op.kind === 'convert');
  assert.equal(conv?.kind === 'convert' && conv.from, 'ptrdiff_t');
  assert.equal(final(narrow).d, 1);

  const aggInit = trace('struct S { int* p; }; int a[2]{1,2}; S s{a+1};', { types: true });
  assert.deepEqual(final(aggInit, 'targets'), { 's.p': 'a.[1]' });

  const userType = trace('struct size_type { int x; }; size_type s{1};', { types: true });
  assert.ok(userType.steps[0].types?.every(part => part.type === 'size_type'));
});

test('a one-past pointer does not link to a cell before that cell is declared', () => {
  const result = trace('int* p=nullptr; signed char c=0; int a[1]{1}; p=a+1; int b=2; int x=*p;');
  const beforeDecl = result.steps.filter(s => s.line === 3).at(-1)!;
  assert.equal(beforeDecl.values.b, null);
  assert.deepEqual(beforeDecl.targets, {});
  assert.deepEqual(final(result, 'targets'), { p: 'b' });
  assert.equal(final(result).x, 2);
});

test('one-past struct pointers resolve adjacent structs and arrow accesses, including in function traces', () => {
  const arrow = trace('struct S { int x; }; S a[1]{{1}}; S b{2}; S* p = a + 1; int y = p->x;');
  assert.deepEqual(final(arrow, 'targets'), { p: 'b' });
  assert.equal(final(arrow).y, 2);
  assert.ok(ops(arrow, 3).some(op => op.kind === 'deref' && op.target === 'b.x' && op.outside));

  const fnTrace = trace(
    '#include <array>\nint* advance(int* p) { return p + 1; }\nint main() { std::array<int, 1> a{ 5 }; int neighbor{ 6 }; int* past = advance(a.data()); int y = *past; return 0; }'
  );
  assert.equal(final(fnTrace).y, 6);
  assert.ok(fnTrace.steps.some(s => s.op?.kind === 'deref' && s.op.target === 'neighbor' && s.op.outside));

  const repeated = trace(
    'int f() { int a[1]{1}; int b{2}; int* p = a + 1; int x = *p; return x; }\nint main() { int r1 = f(); int r2 = f(); return 0; }'
  );
  assert.equal(final(repeated).r1, 2);
  assert.equal(final(repeated).r2, 2);

  const parenDeref = trace('int a{5}; int b = (*(&a));');
  assert.equal(final(parenDeref).b, 5);
});
