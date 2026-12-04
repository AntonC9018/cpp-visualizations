// Write the manual pointer, struct and function-call traces into `fixtures/` in the unified format.
//
// They exercise pointer arcs, struct frames, dereference chains and call frames in the player
// until the tracer supports pointers (#75), structs (#76) and calls (#131). Ints and fields take
// 4 bytes, pointers 8, and addresses start at 64; struct layouts were checked against Clang's
// record layouts.
// Run from the course root: node visualizations/player/fixtures.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dumpsSorted } from '../core/json_format.ts';
import {
  Builder,
  type ExecutionTrace,
  type ScalarVariable,
  type TraceField,
  type TraceFrame,
  field,
  scalar,
  struct,
} from '../core/trace_format.ts';

export const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), '../../player/fixtures');
// Colours by name, as in the pointer study: a teal, b amber, p violet, pp pink, q green.
const [A, B, P, PP, Q] = [0, 1, 2, 3, 4];

export function write_through(): ExecutionTrace {
  const t = new Builder(
    ['int a{ 1 };', 'int* b{ &a };', '*b = 2;', 'std::cout << a;'],
    [scalar('a', 64, 4, 'int', A), scalar('b', 72, 8, 'ptr', B)],
    'Write through a pointer'
  );
  t.statement(0).write('a');
  t.statement(1).address('a').write('b');
  t.statement(2).read('b').deref('*64', 'a', 'b').write('a');
  t.statement(3).print('a');
  return t.build();
}

export function reassign(): ExecutionTrace {
  const t = new Builder(
    [
      'int a = 5;',
      'int* p = &a;',
      '*p = 6;',
      'int b = 7;',
      'p = &b;',
      '*p = 8;',
      'std::cout << a << std::endl;',
      'std::cout << b << std::endl;',
    ],
    [scalar('a', 64, 4, 'int', A), scalar('b', 68, 4, 'int', B), scalar('p', 72, 8, 'ptr', P)],
    'Reassigning a pointer'
  );
  t.statement(0).write('a');
  t.statement(1).address('a').write('p');
  t.statement(2).read('p').deref('*64', 'a', 'p').write('a');
  t.statement(3).write('b');
  t.statement(4).address('b').write('p', 1.6);
  t.statement(5).read('p').deref('*68', 'b', 'p').write('b');
  t.statement(6).print('a');
  t.statement(7).print('b');
  return t.build();
}

export function double_pointer(): ExecutionTrace {
  const t = new Builder(
    [
      'int a = 5;',
      'int b = 6;',
      'int* p = &a;',
      'int** pp = &p;',
      '**pp = 7;',
      '*pp = &b;',
      '**pp = 8;',
      'std::cout << a << std::endl;',
      'std::cout << b << std::endl;',
    ],
    [
      scalar('a', 64, 4, 'int', A),
      scalar('b', 68, 4, 'int', B),
      scalar('p', 72, 8, 'ptr', P),
      scalar('pp', 80, 8, 'ptr', PP),
    ],
    'Pointer to a pointer'
  );
  t.statement(0).write('a');
  t.statement(1).write('b');
  t.statement(2).address('a').write('p');
  t.statement(3).address('p').write('pp');
  t.statement(4).read('pp').deref('*72', 'p', 'pp').read('p').deref('*64', 'a', 'p').write('a');
  t.statement(5).address('b').read('pp').deref('*72', 'p', 'pp').write('p', 1.6);
  t.statement(6).read('pp').deref('*72', 'p', 'pp').read('p').deref('*68', 'b', 'p').write('b');
  t.statement(7).print('a');
  t.statement(8).print('b');
  return t.build();
}

export function shared_target(): ExecutionTrace {
  const t = new Builder(
    ['int a = 5;', 'int* p = &a;', 'int* q = p;', '*q = 6;', 'std::cout << *p << std::endl;'],
    [scalar('a', 64, 4, 'int', A), scalar('p', 72, 8, 'ptr', P), scalar('q', 80, 8, 'ptr', Q)],
    'Two pointers to one variable'
  );
  t.statement(0).write('a');
  t.statement(1).address('a').write('p');
  t.statement(2).read('p').write('q');
  t.statement(3).read('q').deref('*64', 'a', 'q').write('a');
  t.statement(4).read('p').deref('*64', 'a', 'p').print('a');
  return t.build();
}

const [F1, F2] = [0, 1];

function twoInts(): TraceField[] {
  return [field('f1', 0, 4, 'int', F1), field('f2', 4, 4, 'int', F2)];
}

export function adjacent_copy(): ExecutionTrace {
  const t = new Builder(
    [
      'struct A { int f; };',
      'A a{ 1 };',
      'A b{ a };',
      'a.f = 2;',
      'std::cout << a.f << std::endl;',
      'std::cout << b.f << std::endl;',
    ],
    [struct('a', 'A', 64, 4, [field('f', 0)], 0), struct('b', 'A', 68, 4, [field('f', 0)], 1)],
    'Initializing a structure from another'
  );
  t.statement(1, 'a = {1}').write('a');
  t.statement(2).read('a').write('b', 1.6);
  t.statement(3).write('a.f');
  t.statement(4).print('a.f');
  t.statement(5).print('b.f');
  return t.build();
}

export function copy_assignment(): ExecutionTrace {
  const t = new Builder(
    [
      'struct A { int f1; int f2; };',
      'A a;',
      'a.f1 = 5;',
      'a.f2 = 6;',
      'A b;',
      'b.f1 = 7;',
      'b = a;',
      'std::cout << b.f1 << std::endl;',
      'std::cout << b.f2 << std::endl;',
    ],
    [struct('a', 'A', 64, 8, twoInts(), 0), struct('b', 'A', 72, 8, twoInts(), 1)],
    'Assigning a structure'
  );
  t.statement(1).declare('a');
  t.statement(2).write('a.f1');
  t.statement(3).write('a.f2');
  t.statement(4).declare('b');
  t.statement(5).write('b.f1');
  t.statement(6).read('a').write('b', 1.6);
  t.statement(7).print('b.f1');
  t.statement(8).print('b.f2');
  return t.build();
}

export function arrow_operator(): ExecutionTrace {
  const t = new Builder(
    [
      'struct A { int f1; int f2; };',
      'A a;',
      'a.f1 = 5;',
      'A* pa = &a;',
      '(*pa).f2 = 6;',
      'pa->f1 = 7;',
      'std::cout << a.f1 << std::endl;',
      'std::cout << a.f2 << std::endl;',
    ],
    [struct('a', 'A', 64, 8, twoInts(), 0), scalar('pa', 72, 8, 'ptr', 1)],
    'The -> operator'
  );
  t.statement(1).declare('a');
  t.statement(2).write('a.f1');
  t.statement(3).address('a').write('pa');
  t.statement(4).read('pa').deref('(*64)', 'a', 'pa').write('a.f2');
  t.statement(5).read('pa').deref('64->f1', 'a.f1', 'pa').write('a.f1');
  t.statement(6).print('a.f1');
  t.statement(7).print('a.f2');
  return t.build();
}

export function copy_through_pointer(): ExecutionTrace {
  const t = new Builder(
    [
      'struct A { int f1; int f2; };',
      'A a;',
      'a.f1 = 5;',
      'a.f2 = 6;',
      'A* pa = &a;',
      'a.f1 = 7;',
      'A b = *pa;',
      'std::cout << b.f1 << std::endl;',
    ],
    [
      struct('a', 'A', 64, 8, twoInts(), 0),
      scalar('pa', 72, 8, 'ptr', 1),
      struct('b', 'A', 80, 8, twoInts(), 2),
    ],
    'Copying through a structure address'
  );
  t.statement(1).declare('a');
  t.statement(2).write('a.f1');
  t.statement(3).write('a.f2');
  t.statement(4).address('a').write('pa');
  t.statement(5).write('a.f1');
  t.statement(6).read('pa').deref('*64', 'a', 'pa').read('a').write('b', 1.6);
  t.statement(7).print('b.f1');
  return t.build();
}

export function field_address(): ExecutionTrace {
  const t = new Builder(
    [
      'struct A { int f1; int f2; };',
      'A a{};',
      'int* b = &a.f2;',
      '*b = 5;',
      'std::cout << a.f2 << std::endl;',
    ],
    [struct('a', 'A', 64, 8, twoInts(), 0), scalar('b', 72, 8, 'ptr', 1)],
    'Field addresses'
  );
  t.statement(1, 'a = {0, 0}').write('a');
  t.statement(2).address('a.f2').write('b');
  t.statement(3).read('b').deref('*68', 'a.f2', 'b').write('a.f2');
  t.statement(4).print('a.f2');
  return t.build();
}

export function shallow_copy(): ExecutionTrace {
  const fields = (): TraceField[] => [field('pa', 0, 8, 'ptr', 0), field('a', 8, 4, 'int', 1)];
  const t = new Builder(
    [
      'struct A { int* pa; int a; };',
      'A s1 { .pa = nullptr, .a = 1 };',
      's1.pa = &s1.a;',
      'A s2 { s1 };',
      '*s2.pa = 2;',
      'std::cout << s1.a << std::endl;',
      'std::cout << s2.a << std::endl;',
    ],
    [struct('s1', 'A', 64, 16, fields(), 0), struct('s2', 'A', 80, 16, fields(), 1)],
    'Copying a structure with a pointer field'
  );
  t.statement(1, 's1 = {nullptr, 1}').write('s1');
  t.statement(2).address('s1.a').write('s1.pa');
  t.statement(3).read('s1').write('s2', 1.6);
  t.statement(4).read('s2.pa').deref('*72', 's1.a', 's2.pa').write('s1.a');
  t.statement(5).print('s1.a');
  t.statement(6).print('s2.a');
  return t.build();
}

// Function calls: a frame per activation, arguments passed into it, and the value it returns.
// Ported from the approved prototype; addresses, colours and step order follow it, except
// where the format adds an `alloc` for a call without parameters.

function local(variable: ScalarVariable, frame: string): ScalarVariable {
  return { ...variable, frame };
}

function parameter(variable: ScalarVariable, frame: string, ref = false): ScalarVariable {
  return { ...variable, frame, param: true, ...(ref ? { ref: true as const } : {}) };
}

export function calls_add(): ExecutionTrace {
  const frames: TraceFrame[] = [
    { id: 'main', fn: 'main', line: 4, end: 8 },
    { id: 'add#1', fn: 'add', line: 0, end: 3, base: 76 },
  ];
  const t = new Builder(
    [
      'int add(int a, int b) {',
      '    int sum = a + b;',
      '    return sum;',
      '}',
      'int main() {',
      '    int x = 1;',
      '    int y = 6;',
      '    int s = add(x, y);',
      '}',
    ],
    [
      scalar('x', 64, 4, 'int', 0),
      scalar('y', 68, 4, 'int', 1),
      scalar('s', 72, 4, 'int', 2),
      parameter(scalar('a', 92, 4, 'int', 3), 'add#1'),
      parameter(scalar('b', 96, 4, 'int', 4), 'add#1'),
      local(scalar('sum', 100, 4, 'int', 0), 'add#1'),
    ],
    'Value parameters and a return value',
    frames
  );
  t.statement(5).write('x');
  t.statement(6).write('y');
  t.statement(7).read('x').read('y');
  t.alloc('add#1').pass('a@add#1', '1').pass('b@add#1', '6');
  t.call('add#1', 'add(1, 6)');
  t.enter('add#1', 1).read('a@add#1').read('b@add#1').evaluate('1 + 6', 7).write('sum@add#1');
  t.statement(2).read('sum@add#1');
  t.ret('add#1', '7').write('s');
  t.implicitReturn('main');
  return t.build();
}

export function calls_bump(): ExecutionTrace {
  const frames: TraceFrame[] = [
    { id: 'main', fn: 'main', line: 3, end: 6 },
    { id: 'bump#1', fn: 'bump', line: 0, end: 2, base: 68 },
  ];
  const t = new Builder(
    [
      'void bump(int a) {',
      '    a = a + 1;',
      '}',
      'int main() {',
      '    int a = 5;',
      '    bump(a);',
      '}',
    ],
    [
      scalar('a', 64, 4, 'int', 0),
      parameter(scalar('a', 84, 4, 'int', 3), 'bump#1'),
    ],
    'A void function and a shadowed name',
    frames
  );
  t.statement(4).write('a');
  t.statement(5).read('a');
  t.alloc('bump#1').pass('a@bump#1', '5');
  t.call('bump#1', 'bump(5)');
  t.enter('bump#1', 1).read('a@bump#1').evaluate('5 + 1', 6).write('a@bump#1');
  t.implicitReturn('bump#1');
  t.ret('bump#1');
  t.implicitReturn('main');
  return t.build();
}

export function calls_ref(): ExecutionTrace {
  const frames: TraceFrame[] = [
    { id: 'main', fn: 'main', line: 3, end: 6 },
    { id: 'reset#1', fn: 'reset', line: 0, end: 2, base: 68 },
  ];
  const t = new Builder(
    [
      'void reset(int& amount) {',
      '    amount = 0;',
      '}',
      'int main() {',
      '    int apples = 5;',
      '    reset(apples);',
      '}',
    ],
    [
      scalar('apples', 64, 4, 'int', 0),
      parameter(scalar('amount', 84, 8, 'ptr', 2, 'int&'), 'reset#1', true),
    ],
    'A reference parameter',
    frames
  );
  t.statement(4).write('apples');
  t.statement(5);
  t.alloc('reset#1').pass('amount@reset#1', 'apples', null, 'apples');
  t.call('reset#1', 'reset(apples)');
  t.enter('reset#1', 1).alias('amount@reset#1', 'apples').write('apples');
  t.implicitReturn('reset#1');
  t.ret('reset#1');
  t.implicitReturn('main');
  return t.build();
}

export function calls_ptr(): ExecutionTrace {
  const frames: TraceFrame[] = [
    { id: 'main', fn: 'main', line: 3, end: 6 },
    { id: 'setOne#1', fn: 'setOne', line: 0, end: 2, base: 68 },
  ];
  const t = new Builder(
    [
      'void setOne(int* p) {',
      '    *p = 1;',
      '}',
      'int main() {',
      '    int a = 2;',
      '    setOne(&a);',
      '}',
    ],
    [
      scalar('a', 64, 4, 'int', 0),
      parameter(scalar('p', 84, 8, 'ptr', 1, 'int*'), 'setOne#1'),
    ],
    'A pointer parameter',
    frames
  );
  t.statement(4).write('a');
  t.statement(5).address('a');
  t.alloc('setOne#1').pass('p@setOne#1', '64', null, 'a');
  t.call('setOne#1', 'setOne(64)');
  t.enter('setOne#1', 1).deref('*p', 'a', 'p@setOne#1').write('a');
  t.implicitReturn('setOne#1');
  t.ret('setOne#1');
  t.implicitReturn('main');
  return t.build();
}

export function calls_reuse(): ExecutionTrace {
  const frames: TraceFrame[] = [
    { id: 'main', fn: 'main', line: 9, end: 13 },
    { id: 'seed#1', fn: 'seed', line: 0, end: 2, base: 68 },
    { id: 'peek#1', fn: 'peek', line: 3, end: 8, base: 68 },
  ];
  const t = new Builder(
    [
      'void seed() {',
      '    int secret = 42;',
      '}',
      'void peek() {',
      '    int reused;',
      '    int fresh;',
      '    int a = reused + 1;',
      '    int b = fresh + 1;',
      '}',
      'int main() {',
      '    int base = 1;',
      '    seed();',
      '    peek();',
      '}',
    ],
    [
      scalar('base', 64, 4, 'int', 0),
      local(scalar('secret', 84, 4, 'int', 1), 'seed#1'),
      local(scalar('reused', 84, 4, 'int', 2), 'peek#1'),
      local(scalar('fresh', 88, 4, 'int', 3), 'peek#1'),
      local(scalar('a', 92, 4, 'int', 4), 'peek#1'),
      local(scalar('b', 96, 4, 'int', 0), 'peek#1'),
    ],
    'Stack reuse and an uninitialized read',
    frames
  );
  t.statement(10).write('base');
  t.statement(11);
  t.alloc('seed#1');
  t.call('seed#1', 'seed()');
  t.enter('seed#1', 1).write('secret@seed#1');
  t.implicitReturn('seed#1');
  t.ret('seed#1');
  t.statement(12);
  t.alloc('peek#1');
  t.call('peek#1', 'peek()');
  // Reading either uninitialized local is undefined: reused gets the 42 seed left at its
  // address, and fresh, where nothing was left, gets "?".
  t.enter('peek#1', 6).readIndeterminate('reused@peek#1', '42').evaluate('42 + 1', '43').write('a@peek#1');
  t.statement(7).readIndeterminate('fresh@peek#1', '?').evaluate('? + 1', '?').write('b@peek#1');
  t.implicitReturn('peek#1');
  t.ret('peek#1');
  t.implicitReturn('main');
  return t.build();
}

export const TRACES: Record<string, () => ExecutionTrace> = {
  'pointer-write-through': write_through,
  'pointer-reassign': reassign,
  'pointer-double': double_pointer,
  'pointer-shared-target': shared_target,
  'struct-adjacent-copy': adjacent_copy,
  'struct-copy-assignment': copy_assignment,
  'struct-arrow': arrow_operator,
  'struct-copy-through-pointer': copy_through_pointer,
  'struct-field-address': field_address,
  'struct-shallow-copy': shallow_copy,
  'calls-add': calls_add,
  'calls-bump': calls_bump,
  'calls-ref': calls_ref,
  'calls-ptr': calls_ptr,
  'calls-reuse': calls_reuse,
};

export function render(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, build] of Object.entries(TRACES)) {
    result[`${name}.json`] = dumpsSorted(build(), 1) + '\n';
  }
  return result;
}

export function writeFixtures(): void {
  mkdirSync(FIXTURES, { recursive: true });
  for (const [name, content] of Object.entries(render())) {
    const target = join(FIXTURES, name);
    writeFileSync(target, content);
    console.log(target);
  }
}
