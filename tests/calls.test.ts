// Function calls: a frame per activation, arguments passed into it, and the value it returns.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { type ExecutionTrace, validate } from '../src/core/trace_format.ts';
import * as tracing from '../src/node/tracing.ts';
import { Unsupported } from '../src/node/tracing.ts';

const ADD = `int add(int a, int b) {
    int sum = a + b;
    return sum;
}

int main() {
    int x = 1;
    int y = 6;
    int s = add(x, y);
}`;

const RESET = `#include <iostream>
void reset(int& amount) {
    amount = 0;
}
int main() {
    int money = 5;
    reset(money);
    std::cout << money << '\\n';
    return 0;
}`;

const NESTED = `struct P { int x; int y; };
int sum(P p) {
    return p.x + p.y;
}
int twice(int v) {
    return v * 2;
}
int outer(int k) {
    P q{k, 2};
    int r = sum(q);
    return twice(r);
}
int main() {
    int z = outer(4);
}`;

/** Each step as its line, active frame, pane and operation. */
function walk(trace: ExecutionTrace): string[] {
  return trace.steps.map(step =>
    `${step.line} ${step.frame ?? 'main'} ${JSON.stringify(step.pane)} ${step.op?.kind ?? '-'}`);
}

describe('CallTraceTests', () => {
  test('a_call_allocates_passes_enters_and_returns', () => {
    const trace = tracing.trace(ADD);
    validate(trace);
    assert.deepEqual(trace.source, [
      'int add(int a, int b) {',
      '    int sum = a + b;',
      '    return sum;',
      '}',
      'int main() {',
      '    int x = 1;',
      '    int y = 6;',
      '    int s = add(x, y);',
      '}',
    ]);
    assert.deepEqual(trace.frames, [
      { id: 'main', fn: 'main', line: 4, end: 8 },
      { id: 'add#1', fn: 'add', line: 0, end: 3, base: 80 },
    ]);
    assert.deepEqual(
      trace.variables.map(v => [v.name, v.frame ?? null, v.address, v.color, 'param' in v]),
      [
        ['x', null, 64, 0, false],
        ['y', null, 68, 1, false],
        ['s', null, 72, 2, false],
        ['a', 'add#1', 96, 3, true],
        ['b', 'add#1', 100, 4, true],
        ['sum', 'add#1', 104, 5, false],
      ]
    );
    assert.deepEqual(walk(trace).slice(4), [
      '7 main "int s = add(x, y)" -',
      '7 main "int s = add(1, y)" read',
      '7 main "int s = add(1, 6)" read',
      '7 main "int s = add(1, 6)" alloc',
      '7 main "int s = add(1, 6)" pass',
      '7 main "int s = add(1, 6)" pass',
      '7 add#1 "" call',
      '1 add#1 "int sum = a + b" enter',
      '1 add#1 "int sum = 1 + b" read',
      '1 add#1 "int sum = 1 + 6" read',
      '1 add#1 "int sum = 7" eval',
      '1 add#1 "int sum = 7" write',
      '2 add#1 "return sum" -',
      '2 add#1 "return 7" read',
      '7 main "int s = 7" return',
      '7 main "int s = 7" write',
      '8 main "return 0" -',
    ]);
    const call = trace.steps.find(step => step.op?.kind === 'call')!;
    assert.deepEqual(call.stack, [{ frame: 'main', line: 7, pane: 'int s = add(1, 6)', call: [8, 17] }]);
    const returned = trace.steps.find(step => step.op?.kind === 'return')!;
    assert.deepEqual(returned.op, { kind: 'return', frame: 'add#1', value: '7' });
    assert.equal(returned.values['sum@add#1'], null);
    assert.equal(returned.stack, undefined);
  });

  test('a_reference_parameter_holds_its_target_address', () => {
    const trace = tracing.trace(RESET);
    validate(trace);
    const amount = trace.variables.find(v => v.name === 'amount')!;
    assert.deepEqual(amount, {
      name: 'amount', address: 88, size: 8, kind: 'ptr', color: 1, ref: true, frame: 'reset#1', param: true,
    });
    const pass = trace.steps.find(step => step.op?.kind === 'pass')!;
    assert.deepEqual(pass.op, { kind: 'pass', name: 'amount@reset#1', value: 'money', span: [6, 11], target: 'money' });
    assert.equal(pass.values['amount@reset#1'], 64);
    assert.deepEqual(walk(trace).slice(-9, -1), [
      '1 reset#1 "amount = 0" enter',
      '1 reset#1 "money = 0" alias',
      '1 reset#1 "money = 0" write',
      '2 reset#1 "return" -',
      '5 main "reset(money)" return',
      '6 main "std::cout << money << \'\\\\n\'" -',
      '6 main "std::cout << 0 << \'\\\\n\'" read',
      '6 main "std::cout << 0 << \'\\\\n\'" print',
    ]);
    assert.equal(trace.steps.at(-1)!.pane, 'return 0');
    assert.equal(trace.steps.at(-1)!.line, 7);
    assert.equal(trace.steps.at(-1)!.stdout, '0\n');
  });

  test('frames_nest_and_later_frames_reuse_addresses', () => {
    const trace = tracing.trace(NESTED);
    validate(trace);
    assert.deepEqual(trace.types, { P: 'struct P { int x; int y; };' });
    assert.deepEqual(
      trace.frames!.map(frame => [frame.id, frame.base ?? null]),
      [['main', null], ['outer#1', 72], ['sum#1', 104], ['twice#1', 104]]
    );
    const inner = trace.steps.find(step => step.frame === 'sum#1' && step.op?.kind === 'enter')!;
    assert.deepEqual(inner.stack!.map(item => item.frame), ['main', 'outer#1']);
    const tail = walk(trace).filter(line => line.includes('return'));
    assert.deepEqual(tail, [
      '1 sum#1 "return p.x + p.y" enter',
      '1 sum#1 "return 4 + p.y" read',
      '1 sum#1 "return 4 + 2" read',
      '1 sum#1 "return 6" eval',
      '8 outer#1 "int r = 6" return',
      '9 outer#1 "return twice(r)" -',
      '9 outer#1 "return twice(6)" read',
      '9 outer#1 "return twice(6)" alloc',
      '9 outer#1 "return twice(6)" pass',
      '4 twice#1 "return v * 2" enter',
      '4 twice#1 "return 6 * 2" read',
      '4 twice#1 "return 12" eval',
      '9 outer#1 "return 12" return',
      '12 main "int z = 12" return',
      '13 main "return 0" -',
    ]);
    assert.equal(trace.steps.at(-2)!.values.z, 12);
  });

  test('a_pointer_argument_points_into_the_caller', () => {
    const trace = tracing.trace(`void bump(int* p) {
    *p = *p + 1;
}
int main() {
    int n = 3;
    bump(&n);
}`);
    validate(trace);
    const pass = trace.steps.find(step => step.op?.kind === 'pass')!;
    assert.deepEqual(pass.op, { kind: 'pass', name: 'p@bump#1', value: '64', span: [5, 7], target: 'n' });
    assert.equal(trace.steps.at(-1)!.values.n, 4);
  });

  test('unsupported_programs_with_functions_are_rejected', () => {
    const cases: [string, RegExp][] = [
      ['int f(int n) { return f(n); }\nint main() { int x = f(1); }', /recursion/],
      ['int f(int a = 1) { return a; }\nint main() { int x = f(); }', /default arguments/],
      ['int f(int a) { return a; }\nint f(long a) { return 2; }\nint main() { int x = f(1); }', /overloaded/],
      ['int g = 0;\nint& f() { return g; }\nint main() { int x = f(); }', /precede main/],
      ['int f() { int a = 1; }\nint main() { int x = f(); }', /must end with a return/],
      ['int* f() { int a = 1; return &a; }\nint main() { int* p = f(); }', /outlives its function/],
      ['int f() { return 1; int a = 2; }\nint main() { int x = f(); }', /return before the end/],
      ['void f() { int a = 1; int& r = a; }\nint main() { f(); }', /reference variable/],
    ];
    for (const [source, reason] of cases) {
      assert.throws(
        () => tracing.trace(source),
        (err: unknown) => err instanceof Unsupported && reason.test(err.message),
        source
      );
    }
    assert.throws(() => tracing.trace(ADD, { types: true }), /without types, bits or punning/);
  });
});
