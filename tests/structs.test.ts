// Aggregate tracing against Clang's ABI and constant evaluator, including pointer aliasing.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dumpsSorted } from '../src/core/json_format.ts';
import { SourceFile } from '../src/core/source.ts';
import { type ExecutionTrace, validate, withoutNestedNames } from '../src/core/trace_format.ts';
import * as generate from '../src/node/generate.ts';
import { createClangFrontend } from '../src/node/toolchain.ts';
import * as tracing from '../src/node/tracing.ts';
import { Unsupported } from '../src/node/tracing.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

const STRUCT_POINTERS = `struct S { int x; int *p; S *next; };
int a=1;
S s{2,&a,nullptr};
S t=s;
t=s;
S *p=&s;
p->x=3;
int *q=&s.x;
*t.p=7;
std::cout << p->x;
`;

describe('StructTests', () => {
  test('shallow_copy_preserves_pointer_fields', () => {
    const result = tracing.trace(STRUCT_POINTERS);
    validate(result);
    const last = result.steps[result.steps.length - 1];
    assert.deepEqual(last.targets, { 's.p': 'a', 't.p': 'a', p: 's', q: 's.x' });
    assert.equal(last.values['s.x'], 3);
    assert.equal(last.values['t.x'], 2);
    assert.equal(last.values.a, 7);
    assert.equal(last.stdout, '3');
    const variables = Object.fromEntries(result.variables.map(v => [v.name, v]));
    assert.equal(variables.s.size, 24);
    assert.equal(variables.s.kind, 'struct');
    assert.equal(variables.t.kind, 'struct');
    assert.deepEqual(
      variables.s.fields.map(f => f.offset),
      [0, 8, 16]
    );
    assert.deepEqual(variables.s.fields, variables.t.fields);
    assert.equal(last.values.p, last.values.q);
  });

  test('initialization_copies_and_arrow_chains', () => {
    const source = `struct S {int x; S *next;};
S a{.x=4}; S b{a}; S c{}; c=b; b.next=&a; S *p=&b;
p->next->x=9; c=*p; (*p).x=7; std::cout << a.x;`;
    const result = tracing.trace(source);
    const last = result.steps[result.steps.length - 1];
    assert.equal(last.stdout, '9');
    assert.equal(last.values['c.x'], 4);
    assert.equal(last.values['b.x'], 7);
    assert.deepEqual(last.targets, { 'b.next': 'a', 'c.next': 'a', p: 'b' });
  });

  test('a_list_of_literals_is_stored_as_spelled', () => {
    const result = tracing.trace(
      'struct A { int f1; int f2; };\nA a { 1, 2 };\nA b = A{ 1, 2 };\nA c{ .f2 = 5 };\n' +
        'A d = A{ .f1 = 3 };\nb = c;'
    );
    const steps = result.steps.map(step => [step.line, step.pane, step.op?.kind ?? null]);
    assert.deepEqual(steps, [
      [0, 'A a { 1, 2 }', null],
      [0, 'A a { 1, 2 }', 'write'],
      [1, 'A b = A{ 1, 2 }', null],
      [1, 'A b = A{ 1, 2 }', 'write'],
      [2, 'A c{ .f2 = 5 }', null],
      [2, 'A c{0, 5}', 'eval'],
      [2, 'A c{0, 5}', 'write'],
      [3, 'A d = A{ .f1 = 3 }', null],
      [3, 'A d = A{3, 0}', 'eval'],
      [3, 'A d = A{3, 0}', 'write'],
      [4, 'b = c', null],
      [4, 'b = A{0, 5}', 'read'],
      [4, 'b = A{0, 5}', 'write'],
    ]);
    validate(result);
  });

  test('a_named_struct_value_names_the_structs_nested_in_it', () => {
    const result = tracing.trace('struct N { int f; int g; };\nstruct A { N n; int f; };\nA a{ { 1, 2 }, 3 };\nA b = a;');
    const read = result.steps.find(step => step.op?.kind === 'read')!;
    assert.equal(read.pane, 'A b = A{N{1, 2}, 3}');
    validate(result);
    // A brace list the code spells unnamed is already its value: no step only to name it.
    const spelled = tracing.trace('struct N { int f; int g; };\nstruct A { N n; int f; };\nA c{};\nc = A{{1, 2}, 3};');
    const last = spelled.steps.filter(step => step.line === spelled.steps.at(-1)!.line);
    assert.deepEqual(last.map(step => [step.pane, step.op?.kind ?? null]), [
      ['c = A{{1, 2}, 3}', null],
      ['c = A{{1, 2}, 3}', 'write'],
    ]);
    // A brace list the declaration already types names only what is nested in it.
    const declared = tracing.trace('struct N { int f; int g; };\nstruct A { int* p; N n; };\nint v = 1;\nA d{ .p = &v, .n = { .f = 2 } };');
    assert.match(declared.steps.at(-1)!.pane, /^A d\{\d+, N\{2, 0\}\}$/);
    validate(declared);
    // However it is spaced around the names.
    for (const list of ['A {1, N{2, 3}}', 'A{1, N {2, 3}}']) {
      const spaced = tracing.trace(`struct N { int f; int g; };\nstruct A { int f; N n; };\nA a{1, {2, 3}};\na = ${list};`);
      const line = spaced.steps.filter(step => step.line === spaced.steps.at(-1)!.line);
      assert.deepEqual(line.map(step => [step.pane, step.op?.kind ?? null]), [
        [`a = ${list}`, null],
        [`a = ${list}`, 'write'],
      ]);
      validate(spaced);
    }
  });

  test('only a name that opens a nested brace list is stripped', () => {
    assert.equal(withoutNestedNames('A{1, N{2, 3}}'), 'A{1, {2, 3}}');
    assert.equal(withoutNestedNames('{1, 1N{2, 3}}'), '{1, 1N{2, 3}}');
    assert.equal(withoutNestedNames('A {1, N {2, 3}}'), 'A {1, {2, 3}}');
  });

  test('elided_aggregate_initialization_and_struct_double_pointer', () => {
    const result = tracing.trace(
      'struct S {int x;}; S a=S{1}; S b{}; S *p=&a; S **pp=&p; b=**pp; p->x=9;'
    );
    assert.equal(result.steps[result.steps.length - 1].values['a.x'], 9);
    assert.equal(result.steps[result.steps.length - 1].values['b.x'], 1);
  });

  test('probe_and_trace_reject_materialized_temporaries_before_execution', () => {
    for (const source of [
      'struct S {int x;}; S a{1}; a=S{2}; int b=3;',
      'struct S {int x;}; S a{1}; S *p=&a; *p={2}; int b=3;',
    ]) {
      const temporary = mkdtempSync(join(tmpdir(), 'course-mat-temp-'));
      try {
        const path = join(temporary, 'source.cpp');
        writeFileSync(path, source);
        let probeResult: { supported: boolean; reason: string } | null = null;
        let traceResult = '';
        for (const operation of ['probe', 'trace'] as const) {
          let stdout = '';
          let stderr = '';
          const status = generate.main([operation, '--source', path], {
            stdout: { write: s => (stdout += s) },
            stderr: { write: s => (stderr += s) },
          });
          if (operation === 'probe') {
            assert.equal(status, 0);
            probeResult = JSON.parse(stdout) as { supported: boolean; reason: string };
          } else {
            assert.equal(status, 1);
            traceResult = stderr.trim();
          }
        }
        assert.ok(probeResult !== null);
        assert.equal(probeResult.supported, false);
        assert.match(probeResult.reason, /materialized temporary/);
        assert.equal(traceResult, 'unsupported: ' + probeResult.reason);
      } finally {
        rmSync(temporary, { recursive: true, force: true });
      }
    }
  });

  test('a_temporary_after_the_last_declaration_is_assigned', () => {
    const result = tracing.trace(
      'struct S {int x;}; S a{1}; int b=3; S *p=&a; a=S{2}; *p={4}; std::cout << a.x;'
    );
    validate(result);
    assert.equal(result.steps[result.steps.length - 1].stdout, '4');
    const writes = result.steps
      .filter(step => (step.line === 3 || step.line === 4) && step.op)
      .map(step => step.op!);
    assert.deepEqual(
      writes.map(op => op.kind),
      ['write', 'read', 'deref', 'write']
    );
    generate.checkContiguousStorage(result.variables);
  });

  test('nested_structs_are_stored_by_value', () => {
    const source = `struct N {int f; int g;}; struct A {int* p; N n; int f;};
int v=1; A a{ .p = &v, .n = { .f = 2 } }; A b{a}; N c; N* q=&b.n; q->g=9; int* r=&a.n.f; *r=4;
c=b.n; b.n={5, 6}; std::cout << c.g;`;
    const result = tracing.trace(source);
    validate(result);
    const last = result.steps[result.steps.length - 1];
    assert.equal(last.stdout, '9');
    assert.deepEqual(
      Object.fromEntries(
        ['a.n.f', 'a.n.g', 'a.f', 'b.n.f', 'b.n.g', 'c.f', 'c.g'].map(name => [
          name,
          last.values[name],
        ])
      ),
      { 'a.n.f': 4, 'a.n.g': 0, 'a.f': 0, 'b.n.f': 5, 'b.n.g': 6, 'c.f': 2, 'c.g': 9 }
    );
    assert.deepEqual(last.targets, { 'a.p': 'v', 'b.p': 'v', q: 'b.n', r: 'a.n.f' });
    const a = result.variables.find(v => v.name === 'a')!;
    assert.equal(a.kind, 'struct');
    assert.deepEqual(
      a.fields.map(f => [f.name, f.kind, f.offset, f.size]),
      [
        ['p', 'ptr', 0, 8],
        ['n', 'struct', 8, 8],
        ['f', 'int', 16, 4],
      ]
    );
    const nField = a.fields[1];
    assert.equal(nField.kind, 'struct');
    assert.equal(nField.type, 'N');
    assert.deepEqual(
      nField.fields.map(f => f.name),
      ['f', 'g']
    );
    const first = result.steps.filter(step => step.line === 1).map(step => step.pane);
    assert.deepEqual(first.slice(0, 2), [
      'A a{ .p = &v, .n = { .f = 2 } }',
      `A a{ .p = ${last.values['a.p']}, .n = { .f = 2 } }`,
    ]);
    assert.equal(first[2], `A a{${last.values['a.p']}, N{2, 0}, 0}`);
    const copy = result.steps.filter(step => step.line === 8 && step.op).map(step => step.op!);
    assert.deepEqual(
      copy.map(op => [
        op.kind,
        'name' in op ? op.name : null,
        'value' in op ? op.value : null,
      ]),
      [
        ['read', 'b.n', 'N{2, 9}'],
        ['write', 'c', 'N{2, 9}'],
      ]
    );
  });

  test('uninitialized_fields_are_tracked_independently', () => {
    const result = tracing.trace('struct S {int x; int *p;}; S a; a.x=3; a.p=&a.x; S b=a;');
    assert.equal(result.steps[1].values['a.x'], '?');
    const last = result.steps[result.steps.length - 1];
    assert.equal(last.values['b.x'], 3);
    assert.deepEqual(last.targets, { 'a.p': 'a.x', 'b.p': 'a.x' });
  });

  test('elaborated_local_struct_pointers', () => {
    for (const spelling of ['S', 'struct S']) {
      const source =
        'struct S {int x;}; S s{1}; ' +
        `${spelling} *p=&s; p->x=2; ` +
        `${spelling} **pp=&p; (*pp)->x=3;`;
      const result = tracing.trace(source);
      const last = result.steps[result.steps.length - 1];
      assert.equal(last.values['s.x'], 3);
      assert.deepEqual(last.targets, { p: 's', pp: 'p' });
    }
  });

  test('elaborated_struct_pointer_fields', () => {
    for (const spelling of ['S', 'struct S']) {
      const source =
        `struct S {int x; ${spelling} *next;}; ` +
        'S a{1,nullptr}; S b{2,&a}; b.next->x=9; ' +
        'b.next=&b; b.next->x=7;';
      const result = tracing.trace(source);
      const last = result.steps[result.steps.length - 1];
      assert.equal(last.values['a.x'], 9);
      assert.equal(last.values['b.x'], 7);
      assert.deepEqual(last.targets, { 'b.next': 'b' });
    }
  });

  test('multiple_types_and_forward_declarations', () => {
    const result = tracing.trace(
      'struct B; struct A {B *p;}; struct B {int x;}; B b{8}; A a{&b}; std::cout << a.p->x;'
    );
    assert.equal(result.steps[result.steps.length - 1].stdout, '8');
  });

  test('global_structs_may_share_names_with_the_standard_library', () => {
    // A filter on `a` would match much of the library, and `data` is ambiguous under a
    // using-directive the program does not have.
    for (const name of ['a', 'data', 'pair']) {
      const source = `#include <iostream>\nstruct ${name} { int x; };\nstruct B { ${name} in; };\n` +
        `int main() {\n    B v{{1}};\n    v.in.x = v.in.x + 2;\n    std::cout << v.in.x;\n}`;
      assert.equal(tracing.trace(source).steps.at(-1)!.stdout, '3');
    }
  });

  test('a_using_directive_in_main_is_replayed_in_place', () => {
    for (const directive of ['using namespace std;', 'using namespace ::std;']) {
      const source = `struct pair { int x; };\nint main() {\n    pair a{1};\n    ${directive}\n    a.x += 2;\n}`;
      assert.deepEqual(tracing.trace(source).steps.at(-1)!.values, { 'a.x': 3 });
    }
  });

  test('a_global_struct_may_not_read_its_column', () => {
    const source = '#include <source_location>\n#include <type_traits>\n' +
      'struct S { std::conditional_t<(std::source_location::current().column() < 55), long, int> x; };\n' +
      'int main() {\n    S s{1};\n}';
    assert.throws(() => tracing.trace(source), /may not read its source column/);
  });

  test('a_global_struct_may_not_qualify_another_with_the_global_scope', () => {
    const source = '#include <exception>\n#include <type_traits>\nusing namespace std;\n' +
      'struct exception { int x; };\n' +
      'struct Holder { std::conditional_t<std::is_polymorphic_v<::exception>, int, long> value; };\n' +
      'int main() {\n    Holder h{1};\n}';
    assert.throws(() => tracing.trace(source), /may not qualify another one with ::/);
  });

  test('a_global_using_directive_may_follow_a_struct', () => {
    const source = '#include <iostream>\nstruct S { int x; };\nusing namespace std;\n' +
      'int main() {\n    S a{1};\n    a.x += 2;\n    cout << a.x;\n}';
    assert.equal(tracing.trace(source).steps.at(-1)!.stdout, '3');
  });

  test('main_may_qualify_a_global_struct_beside_the_standard_library', () => {
    const source = '#include <utility>\nusing namespace std;\nstruct pair { int x; };\n' +
      'int main() {\n    int n = sizeof(::pair);\n}';
    // The tracer cannot yet read a qualified type, but the definition before main is found.
    const frontend = createClangFrontend();
    assert.equal(new SourceFile(source, frontend).ast(frontend)[1], 1);
  });

  test('a_global_struct_reads_the_branches_the_program_does', () => {
    const source = '#if 1\nstruct S {\n#if __LINE__ == 7\n    int x;\n#else\n    int y;\n#endif\n};\n' +
      'int main() {\n    S s{1};\n    s.x = s.x + 1;\n}\n#endif\n';
    assert.deepEqual(tracing.trace(source).steps.at(-1)!.values, { 's.x': 2 });
  });

  test('a_mismatch_first_in_main_reports_itself', () => {
    assert.throws(
      () => tracing.trace('struct A { int x; };\nint main() {\n    int* p = 5;\n}', { types: true }),
      (err: unknown) => err instanceof tracing.IllFormed && /cannot initialize a variable of type 'int \*'/.test(err.message)
    );
  });

  test('definitions_are_shown_on_hover_not_stepped', () => {
    const source =
      'struct S\n{\n    int x;\n};\n\nint main()\n{\n    struct T { int y; };\n    S a{ 1 };\n    T b{ 2 };\n}\n';
    const result = tracing.trace(source);
    assert.deepEqual(result.source, ['S a{ 1 };', 'T b{ 2 };']);
    assert.deepEqual(result.types, {
      S: 'struct S\n{\n    int x;\n};',
      T: 'struct T { int y; };',
    });
    assert.equal(
      result.steps.some(step => step.pane.startsWith('struct')),
      false
    );
  });

  test('cold_runs_and_probe_layout', () => {
    const first = tracing.trace(STRUCT_POINTERS);
    assert.deepEqual(first, tracing.trace(STRUCT_POINTERS));
    assert.equal(dumpsSorted(first), dumpsSorted(tracing.trace(STRUCT_POINTERS)));
  });

  test('fields_of_different_types_and_brace_conversions', () => {
    const traced = tracing.trace(
      'struct Mixed { uint8_t tag; float ratio; void* ptr; }; ' +
        'int x = 10; uint8_t t = 7; Mixed m{ t, 2, &x }; std::cout << m.ratio << std::endl;'
    );
    const last = traced.steps[traced.steps.length - 1];
    assert.equal(last.values['m.tag'], 7);
    assert.equal(last.values['m.ratio'], 2);
    assert.equal(last.targets['m.ptr'], 'x');
    assert.equal(last.stdout, '2\n');
  });

  test('unsupported_definitions_and_reads_never_execute', () => {
    const cases: Record<string, RegExp> = {
      'struct S {bool x;}; S s{};': /unsupported field type bool/,
      'struct S {int x[2][2];}; S s{};': /unsupported field type int/,
      'struct S {int x:2;}; S s{};': /bitfields/,
      'struct S {int x=1;}; S s{};': /default initializers/,
      'struct S {int x; S(){x=1;}}; S s;': /methods/,
      'struct A {int x;}; struct B {A a;}; B b; B c=b;': /uninitialized struct/,
      'struct A {int x;}; struct B {A a;}; B b; A c=b.a;': /uninitialized struct/,
      'struct S {}; S s{};': /empty structs/,
      'struct S {int x;}; S a; S b=a;': /uninitialized struct/,
      'struct S {int x;}; S a; int b=a.x;': /uninitialized variable a\.x/,
      'struct S {int x;}; S *p{}; p->x=1;': /null pointer p/,
    };
    for (const [source, reason] of Object.entries(cases)) {
      assert.throws(() => tracing.trace(source), (err: unknown) => err instanceof Unsupported && reason.test(err.message));
    }
  });

  test('generated_browser_fixture_is_current', () => {
    const path = join(HERE, 'fixtures', 'struct-generated.json');
    const fixture = JSON.parse(readFileSync(path, 'utf8')) as ExecutionTrace;
    const source = [...Object.values(fixture.types ?? {}), ...fixture.source].join('\n');
    assert.deepEqual(tracing.trace(source), fixture);
  });

  test('unchanged_field_mismatch_is_fatal', () => {
    const original = tracing.hooks.after;
    tracing.hooks.after = (statement, state) => {
      const next = original(statement, state);
      if (statement.target === 's.y') return { ...next, s: { ...(next.s as tracing.StructValue), x: 999 } };
      return next;
    };
    try {
      assert.throws(
        () => tracing.trace('struct S {int x; int y;}; S s{1,2}; s.y=3;'),
        (err: unknown) => err instanceof Unsupported && /compiler verification failed/.test(err.message)
      );
    } finally {
      tracing.hooks.after = original;
    }
  });
});
