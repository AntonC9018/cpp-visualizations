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

const STALE = `#include <iostream>
void f() {
    int a;
    std::cout << a << std::endl;
    a = 2;
}
void g() {
    int b{ 1 };
}
int main() {
    g();
    f();
    f();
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

  test('a_local_read_before_any_write_gets_what_an_earlier_frame_left', () => {
    const trace = tracing.trace(STALE);
    validate(trace);
    // Each read gets what the frame before left at that address, as an unoptimised build does.
    const reads = trace.steps.flatMap(step =>
      step.op?.kind === 'read' ? [[step.op.name, step.op.value, step.op.indeterminate, step.values[step.op.name]]] : []);
    assert.deepEqual(reads, [['a@f#1', '1', true, '?'], ['a@f#2', '2', true, '?']]);
    assert.equal(trace.steps.at(-1)!.stdout, '1\n2\n');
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

  test('the_right_side_and_its_calls_run_before_the_left_side', () => {
    const redirected = tracing.trace(`int redirect(int*& p, int* q) {
    p = q;
    return 3;
}
int main() {
    int a = 1;
    int b = 2;
    int* p = &a;
    *p = redirect(p, &b);
}`);
    validate(redirected);
    assert.deepEqual(walk(redirected).slice(-5, -1), [
      '8 main "*p = 3" return',
      '8 main "*68 = 3" read',
      '8 main "b = 3" deref',
      '8 main "b = 3" write',
    ]);
    assert.equal(redirected.steps.at(-1)!.values.a, 1);

    const compound = tracing.trace(`int change(int& x) {
    x = 10;
    return 2;
}
int main() {
    int x = 1;
    x += change(x);
}`);
    validate(compound);
    assert.deepEqual(walk(compound).slice(-5, -1), [
      '6 main "x += 2" return',
      '6 main "x = 10 + 2" read',
      '6 main "x = 12" eval',
      '6 main "x = 12" write',
    ]);
  });

  test('output_and_the_final_return_keep_their_calls_in_replay', () => {
    const programs = [
      `#include <iostream>
int bump(int& x) {
    x = x + 1;
    return x;
}
int main() {
    int x = 1;
    std::cout << bump(x) << '\\n';
    int y = x;
}`,
      `#include <iostream>
int bump(int& x) {
    x = x + 1;
    return x;
}
void show(int& x) {
    std::cout << bump(x) << '\\n';
}
int main() {
    int x = 1;
    show(x);
    int y = x;
}`,
    ];
    for (const source of programs) {
      const trace = tracing.trace(source);
      validate(trace);
      assert.equal(trace.steps.at(-1)!.values.y, 2);
      assert.equal(trace.steps.at(-1)!.stdout, '2\n');
    }
    const cleared = tracing.trace(`int clear(int& x) {
    x = 0;
    return 0;
}
int main() {
    int x = 1;
    return clear(x);
}`);
    validate(cleared);
    assert.equal(cleared.steps.at(-1)!.values.x, 0);
  });

  test('arguments_and_results_are_spelled_as_values', () => {
    const hex = tracing.trace(`int id(int v) {
    return v;
}
int main() {
    int x = id(0x10);
}`);
    validate(hex);
    assert.deepEqual(walk(hex).slice(1, 4), [
      '4 main "int x = id(16)" eval',
      '4 main "int x = id(16)" alloc',
      '4 main "int x = id(16)" pass',
    ]);
    const pass = hex.steps.find(step => step.op?.kind === 'pass')!.op!;
    assert.ok(pass.kind === 'pass' && pass.value === '16');

    const negated = tracing.trace(`int neg() {
    return -2;
}
int main() {
    int x = -neg();
}`);
    validate(negated);
    const returned = negated.steps.find(step => step.op?.kind === 'return')!;
    assert.equal(returned.pane, 'int x = -(-2)');
    assert.deepEqual(returned.op, { kind: 'return', frame: 'neg#1', value: '-2' });

    for (const source of [
      'int id(int x) {\n    return x;\n}\nint main() {\n    int y = id (1);\n}',
      'constexpr int id(int x) {\n    return x;\n}\nint main() {\n    int y = id(1);\n}',
    ]) {
      const trace = tracing.trace(source);
      validate(trace);
      assert.equal(trace.steps.at(-1)!.values.y, 1);
    }
  });

  test('a_void_function_returns_a_void_call_with_a_bare_return', () => {
    const trace = tracing.trace(`void g() {
}
void f() {
    return g();
}
int main() {
    int x = 1;
    f();
}`);
    validate(trace);
    assert.deepEqual(walk(trace).slice(-4), [
      '3 f#1 "return g()" return',
      '3 f#1 "return" -',
      '7 main "f()" return',
      '8 main "return 0" -',
    ]);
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
      [
        'void f(int a, int b, int c, int d, int e, int g, int h, int i, int j, int k, int l, int m) {}\n' +
          'int main() { int x = 1; f(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12); }',
        /too many variables/,
      ],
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

  test('a_struct_overwrites_leftover_memory_for_later_uninitialized_reads', () => {
    const trace = tracing.trace(`struct S {
    int a;
};
void seed() {
    int x = 1;
}
void overwrite() {
    S s{2};
}
int peek() {
    int y;
    return y;
}
int main() {
    seed();
    overwrite();
    int z = peek();
}`);
    validate(trace);
    assert.equal(trace.steps.at(-1)!.values.z, 2);

    const nested = tracing.trace(`struct Inner {
    int a;
};
struct Outer {
    Inner in;
};
void seed() {
    int x = 1;
}
void overwrite() {
    Outer o{{7}};
}
int peek() {
    Outer t;
    return t.in.a;
}
int main() {
    seed();
    overwrite();
    int z = peek();
}`);
    validate(nested);
    assert.equal(nested.steps.at(-1)!.values.z, 7);
  });

  test('unevaluated_sizeof_calls_in_output_and_final_return_do_not_run_in_replay', () => {
    const programs = [
      `#include <iostream>
int bump(int& x) {
    x = x + 1;
    return x;
}
int main() {
    int x = 1;
    std::cout << sizeof(bump(x));
}`,
      `#include <iostream>
int bump(int& x) {
    x = x + 1;
    return x;
}
void show(int& x) {
    std::cout << sizeof(bump(x));
}
int main() {
    int x = 1;
    show(x);
    int y = x;
}`,
      `int bump(int& x) {
    x = x + 1;
    return x;
}
int main() {
    int x = 1;
    return sizeof(bump(x)) - sizeof(int);
}`,
    ];
    for (const source of programs) {
      const trace = tracing.trace(source);
      validate(trace);
      assert.equal(trace.steps.at(-1)!.values.x, 1);
    }
  });

  test('struct_direct_list_init_from_function_call_traces_cleanly', () => {
    const code = `
      struct Vector { int x; int y; };
      Vector multiply(Vector pos, int scalar) {
        Vector result;
        result.x = pos.x * scalar;
        result.y = pos.y * scalar;
        return result;
      }
      int main() {
        Vector v { 2, 3 };
        Vector v2 { multiply(v, 2) };
        std::cout << v2.x << std::endl;
      }
    `;
    const trace = tracing.trace(code);
    validate(trace);
    const last = trace.steps.at(-1)!;
    assert.equal(last.values['v2.x'], 4);
    assert.equal(last.values['v2.y'], 6);
    assert.equal(last.stdout, '4\n');
    const ret = trace.steps.find(step => step.op?.kind === 'return')!;
    assert.deepEqual(ret.op, { kind: 'return', frame: 'multiply#1', value: 'Vector{4, 6}' });
    const writeV2 = trace.steps.find(step => step.op?.kind === 'write' && step.op.name === 'v2')!;
    assert.ok(writeV2.op?.kind === 'write' && writeV2.op.value === 'Vector{4, 6}');
  });

  test('twelve_live_variables_across_frames_passes_while_uninitialized_edge_cases_behave_safely', () => {
    // Exactly 12 live variables across main + empty callee passes (13 is rejected above).
    const twelve = tracing.trace(
      'void f(int a, int b, int c, int d, int e, int g, int h, int i, int j, int k, int l) {}\n' +
        'int main() { int x = 1; f(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11); }'
    );
    validate(twelve);
    assert.equal(twelve.variables.length, 12);

    // An uninitialized local read with no prior frame leaving a value yields "?" with indeterminate: true.
    const fresh = tracing.trace(`#include <iostream>
void f() {
    int a;
    std::cout << a << std::endl;
}
int main() {
    f();
}`);
    validate(fresh);
    const read = fresh.steps.find(step => step.op?.kind === 'read' && step.op.name === 'a@f#1')!;
    assert.ok(read.op?.kind === 'read');
    assert.equal(read.op.value, '?');
    assert.equal(read.op.indeterminate, true);
    assert.equal(read.values['a@f#1'], '?');

    // Reading an uninitialized pointer local in a function is still rejected.
    assert.throws(
      () => tracing.trace('void f() {\n    int* p;\n    int* q = p;\n}\nint main() {\n    f();\n}'),
      (err: unknown) => err instanceof Unsupported
    );
  });
});
