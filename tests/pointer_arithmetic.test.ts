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
