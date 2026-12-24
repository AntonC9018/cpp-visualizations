import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contiguous } from '../src/core/trace_format.ts';
import { applicable } from '../src/node/generate.ts';
import { Unsupported, trace } from '../src/node/tracing.ts';

test('array initialization and assignment zero-fill with the same compact braces', () => {
  const result = trace(`
    std::array<int, 3> a{ 4 };
    a[1] = 7;
    std::array<int, 3> b = a;
    a = { };
    std::cout << b[1] << ' ';
    std::cout << a.size();
  `);
  const last = result.steps.at(-1)!;
  assert.deepEqual(last.values, {
    'a.[0]': 0, 'a.[1]': 0, 'a.[2]': 0,
    'b.[0]': 4, 'b.[1]': 7, 'b.[2]': 0,
  });
  assert.equal(last.stdout, '7 3');
  assert.equal(result.steps[0].pane, 'std::array<int, 3> a = {4}');
  assert.equal(result.steps.find(step => step.line === 3)?.pane, 'a = {}');
});

test('a temporary on the stack does not split the drawn storage', () => {
  const source = `
    std::array<int, 2> arr{ 1, 2 };
    std::array<int, 2>* p{ &arr };
    *p = { 3, 4 };
    std::cout << arr[1];
  `;
  const result = trace(source);
  applicable(result, source);
  assert.deepEqual(
    result.variables.map(v => [v.name, v.address]),
    [['p', 64], ['arr', 72]]
  );
  assert.equal(result.steps.at(-1)!.stdout, '4');
});

test('a whole-array reference and an indexed reference preserve storage identity', () => {
  const result = trace(`
    std::array<int, 3> arr{1, 2, 3};
    auto& row{arr};
    int i{2};
    auto& last{row[i]};
    auto p{&last};
    row[0] = 7;
    last = 9;
    *p = 12;
  `);
  const last = result.steps.at(-1)!;
  assert.deepEqual(last.refs, { row: 'arr', last: 'arr.[2]' });
  assert.equal(last.targets.p, 'arr.[2]');
  assert.deepEqual([last.values['arr.[0]'], last.values['arr.[2]']], [7, 12]);
  assert.ok(result.steps.some(s => s.op?.kind === 'bind' && s.pane.endsWith('arr[2]')));
  assert.ok(result.steps.some(s => s.op?.kind === 'alias' && s.pane === 'arr[2] = 9'));
  assert.ok(result.steps.some(s => s.op?.kind === 'deref' && s.pane === 'arr[2] = 12'));
});

test('deduced arrays can be referenced and addressed', () => {
  const result = trace(`
    std::array a{1, 2};
    auto& ref = a;
    auto p{&ref};
    (*p)[1] = 8;
  `);
  const last = result.steps.at(-1)!;
  assert.equal(last.refs?.ref, 'a');
  assert.equal(last.targets.p, 'a');
  assert.equal(last.values['a.[1]'], 8);
});

test('an array field of pointers has compiler-verified element offsets and targets', () => {
  const result = trace(`
    struct Box { int guard; std::array<int*, 2> ptrs; };
    int n;
    Box b{.guard = 6, .ptrs = {&n}};
    auto p = b.ptrs.data();
    **p = 11;
  `);
  const box = result.variables.find(v => v.name === 'b');
  assert.equal(box?.kind, 'struct');
  if (box.kind !== 'struct') return;
  assert.equal(box.fields[1].offset, 8);
  assert.deepEqual(result.steps.at(-1)?.targets, { 'b.ptrs.[0]': 'n', p: 'b.ptrs.[0]' });
  assert.equal(result.steps.at(-1)?.values.n, 11);
});

test('array fields use canonical types for aliases and computed extents', () => {
  const result = trace(`
    struct Bytes { array<uint8_t, 1 + 1> elements; };
    Bytes bytes{};
    bytes.elements[1] = 7;
  `);
  assert.equal(result.steps.at(-1)?.values['bytes.elements.[1]'], 7);
});

test('a matrix has indexed rows that can be copied or written through a pointer', () => {
  const result = trace(`
    std::array<std::array<int, 2>, 2> matrix{std::array{1, 2}, {3}};
    auto p = &matrix;
    std::array<int, 2> copy{(*p)[1]};
    (*p)[1][0] = 8;
    matrix[0] = {9, 10};
  `);
  assert.deepEqual(
    Object.fromEntries(Object.entries(result.steps.at(-1)!.values).filter(([name]) => name !== 'p')),
    { 'copy.[0]': 3, 'copy.[1]': 0, 'matrix.[0].[0]': 9, 'matrix.[0].[1]': 10,
      'matrix.[1].[0]': 8, 'matrix.[1].[1]': 0 }
  );
  assert.ok(result.steps.some(s => s.op?.kind === 'write' && s.op.name === 'matrix.[1].[0]' &&
    s.pane === 'matrix[1][0] = 8'));
});

test('a long array type stays in the source and in the optional pane label', () => {
  const source = 'std::array<std::array<int, 2>, 2> matrix{}; matrix[1][0] = 7;';
  const untyped = trace(source);
  const typed = trace(source, { types: true });
  assert.match(untyped.source[0], /^std::array<std::array<int, 2>, 2> matrix/);
  assert.equal(untyped.steps[0].pane, 'matrix = {}');
  assert.equal(typed.steps[0].pane, 'matrix = {}');
  const slot = typed.steps[0].types?.find(part => part.slot);
  assert.equal(slot?.type, 'array<array<int, 2>, 2>');
});

test('an array of structs supports aggregate writes and independent copies', () => {
  const result = trace(`
    struct Item { int a; int b; };
    std::array<Item, 2> items{};
    items[0] = Item{4, 5};
    Item copy = items[0];
    items[0].b = 8;
  `);
  const last = result.steps.at(-1)!;
  assert.equal(last.values['items.[0].b'], 8);
  assert.equal(last.values['items.[1].b'], 0);
  assert.equal(last.values['copy.b'], 5);
});

test('arrays of floats, doubles, narrow integers and void pointers', () => {
  const result = trace(`
    int x = 9;
    std::array<float, 2> f{ 1.5f, 2.25f };
    std::array<uint8_t, 2> u{ 3, 4 };
    std::array<double, 2> d{ f[0], f[1] };
    std::array<void*, 2> vp{ &x, nullptr };
    double sum = d[0] + d[1] + u[0];
    std::cout << sum << std::endl;
  `);
  const last = result.steps.at(-1)!;
  assert.equal(last.values['f.[0]'], 1.5);
  assert.equal(last.values['u.[0]'], 3);
  assert.equal(last.values['d.[0]'], 1.5);
  assert.equal(last.values['d.[1]'], 2.25);
  assert.equal(last.values.sum, 6.75);
  assert.equal(last.targets['vp.[0]'], 'x');
  assert.equal(last.stdout, '6.75\n');
});

test('a struct may hold a pointer to std::array without a separate array variable', () => {
  const result = trace(`
    struct S { std::array<int, 2>* p; };
    S s{ nullptr };
  `);
  assert.equal(result.steps.at(-1)?.values['s.p'], 0);
});

test('unqualified array pointers normalize before dereference checks', () => {
  const result = trace(`
    using namespace std;
    array<int, 2> a{ 1, 2 };
    array<int, 2>* p = &a;
    int x = (*p)[1];
  `);
  assert.equal(result.steps.at(-1)?.values.x, 2);
});

test('std::byte works across variables, pointers, structs, std::array, bits, and conversions', () => {
  const result = trace(`
    #include <cstddef>
    struct Box { std::byte tag; std::array<std::byte, 2> data; };
    std::byte a{ 5 };
    std::byte b = std::byte{ 7 };
    std::byte* p = &a;
    *p = static_cast<std::byte>(260);
    Box box{ a, { b, std::byte{} } };
    int v = std::to_integer<int>(box.data[0]);
    int sz = sizeof(std::byte);
    std::cout << v << ' ';
  `);
  const last = result.steps.at(-1)!;
  assert.equal(last.values.a, 4);
  assert.equal(last.values.b, 7);
  assert.equal(last.values['box.tag'], 4);
  assert.equal(last.values['box.data.[0]'], 7);
  assert.equal(last.values['box.data.[1]'], 0);
  assert.equal(last.values.v, 7);
  assert.equal(last.values.sz, 1);
  assert.equal(last.stdout, '7 ');

  const bitsTrace = trace('std::byte a{ 200 }; int b = std::to_integer<int>(a);', { bits: true });
  assert.equal(bitsTrace.bits, true);
  assert.equal(bitsTrace.variables.find(v => v.name === 'a')?.type, 'std::byte');
  assert.equal(bitsTrace.steps.at(-1)!.values.b, 200);
});

test('a C array zero-fills, and its elements are read and written by index', () => {
  const result = trace(`
    int arr[3]{ 4 };
    size_t index{ 1 };
    arr[index + 1] = 7;
    arr[0] += arr[2];
    int it{ arr[index] };
    std::cout << arr[0];
  `);
  const last = result.steps.at(-1)!;
  assert.deepEqual(last.values, { 'arr.[0]': 11, 'arr.[1]': 0, 'arr.[2]': 7, index: 1, it: 0 });
  assert.equal(last.stdout, '11');
  assert.equal(result.steps[0].pane, 'int arr[3] = {4}');
  assert.ok(result.steps.some(s => s.pane === 'int arr[3] = {4, 0, 0}'));
  const arr = result.variables.find(v => v.name === 'arr');
  assert.equal(arr?.kind === 'struct' && arr.type, 'int[3]');
});

test('a C array declaration reads the same however it is initialized', () => {
  for (const [source, pane] of [
    ['int a[2]{ 1, 2 };', 'int a[2] = {1, 2}'],
    ['int a[2] = { 1, 2 };', 'int a[2] = {1, 2}'],
    ['int a[]{ 1, 2 };', 'int a[] = {1, 2}'],
    ['int a[2]{};', 'int a[2] = {}'],
    ['int a[2] = {};', 'int a[2] = {}'],
    ['int a[2];', 'int a[2]'],
  ]) {
    const [first] = trace(source, { types: true }).steps;
    assert.equal(first.pane, pane);
    const slot = first.types?.find(part => part.slot);
    assert.equal(slot && first.pane.slice(...slot.span), pane.replace(/ = .*/, ''));
    assert.equal(slot?.type, 'int[2]');
  }
});

test('an uninitialized C array holds unknown values until each element is written', () => {
  const result = trace('int arr[2]; arr[1] = 5;');
  assert.deepEqual(result.steps[0].values, { 'arr.[0]': '?', 'arr.[1]': '?' });
  assert.deepEqual(result.steps.at(-1)!.values, { 'arr.[0]': '?', 'arr.[1]': 5 });
});

test('a C array decays to a pointer to its first element', () => {
  const result = trace(`
    int arr[2]{ 3, 7 };
    auto p{ arr };
    *arr = 1;
    *p = *arr + 4;
    auto last{ &arr[1] };
    *last = 9;
    std::cout << arr;
  `, { types: true });
  const last = result.steps.at(-1)!;
  assert.deepEqual(last.targets, { p: 'arr.[0]', last: 'arr.[1]' });
  assert.deepEqual([last.values['arr.[0]'], last.values['arr.[1]']], [5, 9]);
  const address = result.variables.find(v => v.name === 'arr')!.address;
  assert.equal(last.stdout, `0x${address.toString(16).padStart(16, '0')}`);
  const decay = result.steps.find(s => s.op?.kind === 'addr' && s.line === 1)!;
  assert.equal(decay.pane, `auto p = ${address}`);
  assert.equal(decay.types?.at(-1)?.type, 'int*');
  assert.ok(result.steps.some(s => s.op?.kind === 'eval' && s.pane === 'arr[0] = 1'));
});

test('a C array decays just as data() gives the address of a std::array', () => {
  const steps = (source: string, first: string) =>
    trace(source.replaceAll('FIRST', first)).steps.map(({ op, values, targets, stdout }) =>
      ({ kind: op?.kind, name: op && 'name' in op ? op.name : undefined, values, targets, stdout }));
  for (const use of [
    'int* p = FIRST; *p = 5;',
    'auto p{ FIRST }; *p += 2;',
    'int* p{}; p = FIRST; int x = *p;',
    'void* p = FIRST; int* q = static_cast<int*>(p); *q = 5;',
    'int* ps[2]{ FIRST }; *ps[0] = 5;',
    'std::cout << FIRST;',
  ]) {
    assert.deepEqual(
      steps(`int a[2]{ 1, 2 }; ${use}`, 'a'),
      steps(`std::array<int, 2> a{ 1, 2 }; ${use}`, 'a.data()'),
      use
    );
    assert.deepEqual(
      steps(`struct S { int n; int a[2]; }; S s{ 1, { 2, 3 } }; S* to = &s; ${use}`, 'to->a'),
      steps(`struct S { int n; std::array<int, 2> a; }; S s{ 1, { 2, 3 } }; S* to = &s; ${use}`, 'to->a.data()'),
      use
    );
  }
});

test('a C array is passed to a function as a pointer, however the parameter spells it', () => {
  const traced = ['int* p', 'int p[]', 'int p[2]'].map(param => trace(`
    void set(${param}) { *p = 3; }
    int main() { int arr[2]{ 1, 2 }; set(arr); set(&arr[1]); }
  `));
  for (const { steps, variables, source } of traced) {
    const { values } = steps.at(-1)!;
    assert.deepEqual([values['arr.[0]'], values['arr.[1]']], [3, 3]);
    assert.deepEqual([steps, variables, source.slice(1)], [traced[0].steps, traced[0].variables, traced[0].source.slice(1)]);
  }
  assert.deepEqual(traced.map(({ source }) => source[0]),
    ['void set(int* p) {', 'void set(int p[]) {', 'void set(int p[2]) {']);
});

test('a C array field is copied with its struct and indexed through a pointer', () => {
  const result = trace(`
    struct Box { uint8_t tag; int items[3]; };
    Box a{ 1, { 4, 5 } };
    Box b = a;
    Box* p = &b;
    p->items[2] = p->items[0] + a.items[1];
    *a.items = 7;
    std::cout << sizeof(a.items) / sizeof(a.items[0]);
  `);
  const last = result.steps.at(-1)!;
  assert.deepEqual(last.values, {
    'a.tag': 1, 'a.items.[0]': 7, 'a.items.[1]': 5, 'a.items.[2]': 0,
    'b.tag': 1, 'b.items.[0]': 4, 'b.items.[1]': 5, 'b.items.[2]': 9,
    p: last.values.p,
  });
  assert.equal(last.stdout, '3');
  const box = result.variables.find(v => v.name === 'a');
  assert.equal(box?.kind === 'struct' && box.fields[1].offset, 4);
});

test('C array fields of structs and pointers, zeroed, uninitialized and passed to functions', () => {
  const zeroed = trace(`
    struct P { int x; int y; };
    struct Box { uint8_t tag; P ps[2]; int* ptrs[2]; };
    int n = 1;
    Box box{ .tag = 3, .ptrs = { &n } };
    box.ps[1] = P{ 5, 6 };
    box.ps[0] = box.ps[1];
    *box.ptrs[0] = 9;
  `).steps.at(-1)!;
  assert.deepEqual([zeroed.values['box.ps.[0].y'], zeroed.values['box.ptrs.[1]'], zeroed.values.n], [6, 0, 9]);

  assert.deepEqual(trace('struct S { int a[2]; }; S s; s.a[1] = 4;').steps.at(-1)!.values, { 's.a.[0]': '?', 's.a.[1]': 4 });

  const passed = trace(`
    struct S { int a[3]; };
    void byValue(S s) { s.a[2] = 8; }
    void byPointer(S* s) { s->a[1] = 9; }
    void first(int a[]) { *a = 3; }
    int main() { S s{}; byValue(s); byPointer(&s); first(s.a); }
  `).steps.at(-1)!.values;
  assert.deepEqual([passed['s.a.[0]'], passed['s.a.[1]'], passed['s.a.[2]']], [3, 9, 0]);
});

test('C arrays of pointers, structs, floats and aliased integers', () => {
  const result = trace(`
    struct Item { int a; int b; };
    int x = 1;
    int* ptrs[]{ &x, nullptr };
    *ptrs[0] = 3;
    Item items[2]{ { 4, 5 } };
    Item copy = items[0];
    items[0].b = 8;
    double d[2]{ 1.5 };
    size_t sizes[2]{ sizeof(items), sizeof(d) / sizeof(d[0]) };
  `);
  const last = result.steps.at(-1)!;
  assert.equal(last.values.x, 3);
  assert.equal(last.targets['ptrs.[0]'], 'x');
  assert.deepEqual([last.values['items.[0].b'], last.values['items.[1].b'], last.values['copy.b']], [8, 0, 5]);
  assert.deepEqual([last.values['d.[0]'], last.values['d.[1]']], [1.5, 0]);
  assert.deepEqual([last.values['sizes.[0]'], last.values['sizes.[1]']], [16, 2]);
});

test('an array local to a function needs no array in main', () => {
  for (const type of ['int a[2]{}', 'std::array<int, 2> a{}']) {
    const result = trace(`
      int f() { ${type}; a[1] = 3; return a[1]; }
      int main() { int x = f(); }
    `);
    assert.equal(result.steps.at(-1)!.values.x, 3);
  }
});

test('a C array of structs named like an integer alias holds the structs', () => {
  const last = trace('struct uint8_t { int x; int y; }; uint8_t a[2]{}; a[1].x = 3;').steps.at(-1)!;
  assert.deepEqual(last.values, { 'a.[0].x': 0, 'a.[0].y': 0, 'a.[1].x': 3, 'a.[1].y': 0 });
});

test('a C array of pointers to std::array', () => {
  const last = trace(`
    std::array<int, 2> a{ 1, 2 };
    std::array<int, 2>* ps[2]{ &a };
    (*ps[0])[1] = 5;
  `).steps.at(-1)!;
  assert.equal(last.values['a.[1]'], 5);
});

test('memory shows no gap for the temporary of an assigned brace list', () => {
  const { variables } = trace(
    'std::array<int, 2> a{}; a = {1, 2}; std::array<int, 8> b{}; b[0] = 1;'
  );
  const [first, second] = [...variables].sort((x, y) => x.address - y.address);
  assert.deepEqual([first.name, second.name], ['b', 'a']);
  assert.equal(second.address, first.address + first.size);
  // Room for the two ints of the temporary is no padding, however large the arrays are.
  assert.ok(contiguous(variables));
  assert.ok(!contiguous([first, { ...second, address: second.address + 8 }]));
});

test('the tracer rejects invalid array operations before execution', () => {
  for (const [source, reason] of [
    ['std::array<int, 2> a{}; a[2] = 1;', /index 2 is out of bounds/],
    ['std::array<int, 2> a{}; a[-1] = 1;', /index -1 is out of bounds/],
    ['std::array<int, 2> a; int b = a[1];', /reading uninitialized/],
    ['std::array<int, 0> a{};', /requires 1–32 elements/],
    ['std::array<std::array<int, 9>, 9> a{};', /at most 64 scalar cells/],
    ['std::array<char, 2> a{};', /unsupported array element type/],
    ['int a[2]{}; a[2] = 1;', /index 2 is out of bounds/],
    ['int a[2]; int b = a[1];', /reading uninitialized/],
    ['int a[33]{};', /requires 1–32 elements/],
    ['char a[2]{};', /unsupported array element type char/],
    ['int a[2][2]{};', /only one-dimensional arrays/],
    ['std::array<int, 2> a[2]{};', /only one-dimensional arrays/],
    ['struct S { int a[2][2]; }; S s{};', /unsupported field type int\[2\]\[2\]/],
    ['struct S { int a[33]; }; S s{};', /requires 1–32 elements/],
    ['int a[2]{}; auto p = &a;', /only one-dimensional arrays/],
    ['int a[2]{}; int* p = a; p[1] = 1;', /indexing a pointer/],
  ] as const) {
    assert.throws(() => trace(source), { name: Unsupported.name, message: reason });
  }
});
