// Compound assignment, preprocessor handling, and token-boundary coverage for the tracer.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { Builder, FormatError, scalar, validate } from '../src/core/trace_format.ts';
import { createClangFrontend } from '../src/node/toolchain.ts';
import * as tracing from '../src/node/tracing.ts';
import { Unsupported } from '../src/node/tracing.ts';
import { final, ops, panes } from './trace_helpers.ts';

describe('CompoundAssignmentTests', () => {
  const unsupported = (source: string, reason: RegExp): void => {
    assert.throws(
      () => tracing.trace(source),
      (err: unknown) => err instanceof Unsupported && reason.test(err.message)
    );
  };

  test('the_read_opens_the_operator_into_a_plain_assignment', () => {
    const trace = tracing.trace('int a = 5; int b = 2; a += b;');
    assert.deepEqual(panes(trace, 2), ['a += b', 'a = 5 + b', 'a = 5 + 2', 'a = 7', 'a = 7']);
    assert.deepEqual(ops(trace, 2)[0], {
      kind: 'read',
      name: 'a',
      value: '5',
      compound: '+',
      grouped: false,
      span: [2, 4],
    });
    const expressions = trace.steps.filter(step => step.line === 2).map(step => step.pane.slice(...step.expr!));
    assert.deepEqual(expressions, ['+= b', '5 + b', '5 + 2', '7', '7']);
    assert.deepEqual(final(trace), { a: 7, b: 2 });
  });

  test('the_target_is_designated_once_before_its_value_is_read', () => {
    const trace = tracing.trace(
      'struct P { int x; int y; }; P s{1, 2}; P* p = &s; p->x -= 3; s.y%=2; int& r = s.x; r *= 4;'
    );
    assert.deepEqual(panes(trace, 2), ['p->x -= 3', '72->x -= 3', 's.x -= 3', 's.x = 1 - 3', 's.x = -2', 's.x = -2']);
    assert.deepEqual(panes(trace, 3), ['s.y%=2', 's.y = 2 % 2', 's.y = 0', 's.y = 0']);
    assert.deepEqual(panes(trace, 5), ['r *= 4', 's.x *= 4', 's.x = -2 * 4', 's.x = -8', 's.x = -8']);
    const deref = tracing.trace('int a{5}; int* p{&a}; *p += 1;');
    assert.deepEqual(panes(deref, 2), ['*p += 1', '*76 += 1', 'a += 1', 'a = 5 + 1', 'a = 6', 'a = 6']);
  });

  test('the_operation_runs_in_the_type_clang_computes_and_converts_back', () => {
    const trace = tracing.trace('short c = 1; c += 1; int a = 7; a *= 1.5; float f = 1.5f; f /= 2;', {
      types: true,
    });
    const converts = (line: number): string[] =>
      ops(trace, line).flatMap(op => (op.kind === 'convert' ? [`${op.from}->${op.to}`] : []));
    assert.deepEqual(panes(trace, 1), ['c += 1', 'c = 1 + 1', 'c = 1 + 1', 'c = 2', 'c = 2', 'c = 2']);
    assert.deepEqual(converts(1), ['short->int', 'int->short']);
    assert.deepEqual(panes(trace, 3), ['a *= 1.5', 'a = 7 * 1.5', 'a = 7 * 1.5', 'a = 10.5', 'a = 10', 'a = 10']);
    assert.deepEqual(converts(3), ['int->double', 'double->int']);
    assert.deepEqual(converts(5), ['int->float']);
    assert.deepEqual(final(trace), { c: 2, a: 10, f: 0.75 });
  });

  test('bitwise_and_shift_operators_group_by_precedence', () => {
    const trace = tracing.trace('int a = 5; int b = 9; a ^= b; a <<= b & 3; a |= b + 1; a &= b | 6; a >>= 1;');
    assert.deepEqual(panes(trace, 2).slice(1, 3), ['a = 5 ^ b', 'a = 5 ^ 9']);
    assert.equal(panes(trace, 3)[1], 'a = 12 << (b & 3)');
    assert.equal(panes(trace, 4)[1], 'a = 24 | b + 1');
    assert.equal(panes(trace, 5)[1], 'a = 26 & (b | 6)');
    assert.deepEqual(final(trace), { a: 5, b: 9 });
  });

  test('bitwise_and_shift_results_follow_the_operand_types', () => {
    const cases: [source: string, b: number][] = [
      ['int a = 12; int b = a & 10;', 8],
      ['int a = 12; int b = a | 3;', 15],
      ['int a = 12; int b = a ^ 10;', 6],
      ['int a = 12; int b = a bitand 10;', 8],
      ['uint8_t a = 200; int b = a << 2;', 800],
      ['uint8_t a = 200; uint8_t b = static_cast<uint8_t>(a << 2);', 32],
      ['int8_t a = -6; int b = a & 0xFF;', 250],
      ['uint32_t a = 6; uint32_t b = a & -1;', 6],
      ['uint32_t a = 4294967295u; uint32_t b = a << 4;', 4294967280],
      ['int64_t a = 1; int64_t b = a << 40;', 1099511627776],
      ['int a = 1; int b = a << 31;', -2147483648],
      ['int a = -1; int b = a << 1;', -2],
      ['int a = -5; int b = a >> 1;', -3],
      ['int a = 7; int b = a << 0;', 7],
      ['int a = 1; long s = 3; int b = a << s;', 8],
      ['int a = 1; int b = 3; int* p = &b; *p <<= a;', 6],
    ];
    for (const [source, b] of cases) assert.equal(final(tracing.trace(source)).b, b, source);
  });

  test('a_parenthesized_shift_is_not_stream_output', () => {
    const { steps } = tracing.trace('int a = 3; std::cout << (a << 2);');
    assert.equal(steps.at(-1)!.stdout, '12');
  });

  test('alternative_spellings_of_compound_operators_are_named', () => {
    unsupported('int a = 6; a and_eq 3;', /and_eq is not supported; write &=/);
    unsupported('int a = 6; a or_eq 3;', /or_eq is not supported; write \|=/);
    unsupported('int a = 6; a xor_eq 3;', /xor_eq is not supported; write \^=/);
  });

  test('undefined_shifts_and_pointers_are_rejected', () => {
    unsupported('int a = 5; a <<= 32;', /undefined shift/);
    unsupported('int a = 5; a >>= -1;', /undefined shift/);
    // A count is checked in its own type, however wide or signed it is.
    for (const setup of [
      'int a = 1; long s = 4294967297L;',
      'unsigned int a = 1; long s = -4294967295L;',
      'unsigned int a = 1; int s = -1;',
      'int a = 1; unsigned int s = 4294967295u;',
    ]) {
      for (const use of ['std::cout << (a << s);', 'int b = a << s;', 'a <<= s;', 'a >>= s;']) {
        unsupported(`${setup} ${use}`, /undefined shift/);
        assert.throws(() => tracing.trace(`${setup} ${use}`, { punning: true }), /undefined shift/);
      }
    }
    unsupported('int a = 5; int* p = &a; p += 1;', /pointer arithmetic/);
    unsupported('int a; a += 1;', /uninitialized variable a/);
    unsupported('int a = 5; a /= 0;', /undefined integer division/);
  });

  test('the_validator_checks_the_opened_operator', () => {
    const trace = tracing.trace('int b = 1; int a = 5; a -= 2;');
    const index = trace.steps.findIndex(step => step.op?.kind === 'read');
    const rejects = (message: RegExp, change: (op: Record<string, unknown>) => void): void => {
      const broken = structuredClone(trace);
      change(broken.steps[index].op as unknown as Record<string, unknown>);
      assert.throws(() => validate(broken), (err: unknown) => err instanceof FormatError && message.test(err.message));
    };
    validate(trace);
    rejects(/does not cover \+=/, op => (op.compound = '+'));
    rejects(/not a traced operator/, op => (op.compound = '&&'));
    rejects(/expected a boolean on a compound read/, op => delete op.compound);
    rejects(/'a' does not designate b/, op => (op.name = 'b'));
    rejects(/reads an uninitialized value/, op => (op.value = '?'));
    const merged = structuredClone(trace);
    merged.steps[index].pane = 'a = 5 -2';
    merged.steps[index].expr = [4, 8];
    assert.throws(() => validate(merged), (err: unknown) => err instanceof FormatError && /is not 'a = 5 - 2'/.test(err.message));
    rejects(/'\{5\}' is not one number/, op => (op.value = '{5}'));
  });

  test('the_validator_requires_the_following_reductions_to_match_the_opened_pane', () => {
    const trace = tracing.trace('int a = 5; int b = 2; int c = 3; a *= b + c;');
    const index = trace.steps.findIndex(step => step.op?.kind === 'read');
    const broken = structuredClone(trace);
    broken.steps[index].pane = 'a = 5 * b + c';
    broken.steps[index].expr = [4, 13];
    assert.throws(
      () => validate(broken),
      (err: unknown) => err instanceof FormatError && /is not 'a = 5 \* \(b \+ c\)'/.test(err.message)
    );
  });

  test('groups the AST right operand, including template calls and raw string tokens', () => {
    const trace = tracing.trace([
      'std::array b{2, 3}; int a = 1;',
      'a *= b.size();',
      'a += b<:0:> * b[1];',
      'a *= sizeof(R"(say "two  words")") + 3;',
      'a *= (2 + 3);',
    ].join('\n'));
    assert.equal(panes(trace, 2)[1], 'a = 1 * b.size()');
    assert.equal(panes(trace, 3)[1], 'a = 2 + b<:0:> * b[1]');
    assert.equal(panes(trace, 4)[1], 'a = 8 * (sizeof(R"(say "two  words")") + 3)');
    assert.equal(panes(trace, 5)[1], 'a = 160 * (2 + 3)');
  });

  test('a_negative_value_does_not_join_the_sign_before_it', () => {
    const trace = tracing.trace('int a = 5; int b = 8; int c = -2; a *= b-c; int y = -c;');
    assert.equal(panes(trace, 3)[3], 'a = 5 * (8-(-2))');
    assert.deepEqual(panes(trace, 4).slice(0, 2), ['int y = -c', 'int y = -(-2)']);
    assert.deepEqual(final(trace), { a: 50, b: 8, c: -2, y: 2 });
    const written = tracing.trace('int y = -(-2);', { types: true });
    assert.deepEqual(panes(written, 0), ['int y = -(-2)', 'int y = 2', 'int y = 2']);
    const bits = tracing.trace('short x = -2; int y = -x;', { bits: true });
    assert.deepEqual(final(bits), { x: -2, y: 2 });
  });

  test('signs in the target of a compound assignment stay separate', () => {
    const source = 'std::array a{1,2}; int i=-1; a[0-i] += 3;';
    const trace = tracing.trace(source);
    assert.ok(panes(trace, 2).includes('a[0-(-1)] += 3'));
    assert.deepEqual(final(trace), { 'a.[0]': 1, 'a.[1]': 5, i: -1 });
  });

  test('hand_written_traces_keep_signs_apart_too', () => {
    const t = new Builder(['int x = -2;', 'int y = -x;'], [scalar('x', 64, 4), scalar('y', 68, 4)]);
    t.statement(0).write('x');
    t.statement(1).read('x').evaluate('-(-2)', 2).write('y');
    assert.deepEqual(
      t.build().steps.filter(step => step.line === 1).map(step => step.pane),
      ['int y = -x', 'int y = -(-2)', 'int y = 2', 'int y = 2']
    );
  });

  test('the_validator_reads_only_one_arithmetic_cell', () => {
    const trace = tracing.trace('int a = 5; int* p = &a; a -= 2;');
    const index = trace.steps.findIndex(step => step.op?.kind === 'read');
    const broken = structuredClone(trace);
    const op = broken.steps[index].op as unknown as Record<string, unknown>;
    broken.steps[index - 1].pane = broken.steps[index - 1].pane.replace(/^a/, 'p');
    op.name = 'p';
    assert.throws(() => validate(broken), (err: unknown) => err instanceof FormatError && /not one arithmetic cell/.test(err.message));
  });

  test('a_right_side_that_binds_looser_keeps_its_parentheses', () => {
    const trace = tracing.trace(
      'int a = 5; int b = 2; int c = 3; a *= b + c; a -= b - c; a += b * c; a += +b; double d = 1.5; d *= b + 1;'
    );
    assert.deepEqual(panes(trace, 3), [
      'a *= b + c',
      'a = 5 * (b + c)',
      'a = 5 * (2 + c)',
      'a = 5 * (2 + 3)',
      'a = 5 * (5)',
      'a = 5 * 5',
      'a = 25',
      'a = 25',
    ]);
    assert.equal(panes(trace, 4)[1], 'a = 25 - (b - c)');
    assert.equal(panes(trace, 5)[1], 'a = 26 + b * c');
    assert.equal(panes(trace, 6)[1], 'a = 32 + +b');
    assert.equal(panes(trace, 8)[1], 'd = 1.5 * (b + 1)');
    assert.deepEqual(final(trace), { a: 34, b: 2, c: 3, d: 4.5 });
  });

  test('a_target_written_otherwise_is_spelled_as_its_name_first', () => {
    const trace = tracing.trace('struct S { int x; }; S s{1}; (s.x) += 2; s . x *= 3; (s.x) = 4;', {
    });
    assert.deepEqual(panes(trace, 1), ['(s.x) += 2', 's.x += 2', 's.x = 1 + 2', 's.x = 3', 's.x = 3']);
    assert.deepEqual(panes(trace, 2), ['s . x *= 3', 's.x *= 3', 's.x = 3 * 3', 's.x = 9', 's.x = 9']);
    assert.deepEqual(panes(trace, 3), ['(s.x) = 4', 's.x = 4', 's.x = 4']);
  });

  test('spaces_and_comments_before_the_semicolon_still_run', () => {
    const trace = tracing.trace('int a = 5; a += 2 ; a *= 3 /* thrice */ ;\nint b = 1 // one\n;');
    assert.deepEqual(panes(trace, 1), ['a += 2', 'a = 5 + 2', 'a = 7', 'a = 7']);
    assert.deepEqual(final(trace), { a: 21, b: 1 });
    assert.deepEqual(trace.source.slice(1), ['a += 2;', 'a *= 3;', 'int b = 1 ;']);
  });

  test('line_splices_are_refused', () => {
    unsupported('int a = 5; a += 2 \\\n;', /line splice/);
    unsupported('int a = 1; // note \\ \na *= 3;', /line splice/);
    unsupported('int a = sizeof(+"a\\\n//b"[0]);', /line splice/);
    unsupported('int a = 5; a *= 1\\\r2;', /line splice/);
    unsupported('int a = 1;\n// R"(example \\\na += 3; // )"', /line splice/);
  });

  test('raw_strings_and_other_quotes_are_read_whole', () => {
    const raw = 'int n = sizeof(u8R"x(\n#include <iostream>\n)x");';
    assert.deepEqual(final(tracing.trace(raw)), { n: 22 });
    // A digit separator is no quote, and quotes in a comment or string open nothing.
    const trace = tracing.trace("int a = 1'000; // it's\nint b = 2'0; /* R\"( */ // R\"(\na += b;");
    assert.deepEqual(final(trace), { a: 1020, b: 20 });
    // A line comment ends at a carriage return as well.
    assert.deepEqual(final(tracing.trace('int a = 1; // note\ra += 3;')), { a: 4 });
  });

  test('a_comment_in_a_directive_keeps_it_one_line', () => {
    const include = '#include /* Gives us\nfixed-width integers. */ <cstdint>\nint n = 1;';
    assert.deepEqual(final(tracing.trace(include)), { n: 1 });
    unsupported('int n = 1;\n#include <cstdint> /* already\nincluded */ n += 3;', /extra tokens at end of #include|one variable/);
    // A lone carriage return ends a directive as it ends any line.
    assert.deepEqual(final(tracing.trace('int n = 1;\r#include <cstdint>\rn += 3;')), { n: 4 });
  });

  test('an_include_after_the_first_statement_stays_outside_main', () => {
    assert.deepEqual(final(tracing.trace('int a = 1;\n#include <cmath>\na = a + 1;')), { a: 2 });
    // Moved before main, a header of the program's own could change an earlier overload.
    for (const header of ['math.h', 'streamstyle']) {
      unsupported(`int a = 1;\n#include <${header}>\na = a + 1;`, /must name a standard C\+\+ header/);
    }
    // Only a parenthesis after its name calls the function-like `assert`.
    const assertName = 'int assert = 1;\n#include <cmath>\n#include <cassert>\nassert += 1;';
    assert.deepEqual(final(tracing.trace(assertName)), { assert: 2 });
    // Clang ends a line comment only at a line break.
    assert.deepEqual(final(tracing.trace('int n=1; // note\u2028#include <missing>\nn += 2;')), { n: 3 });
    // Among other directives, an include stays where it is: here Clang skips it.
    assert.deepEqual(final(tracing.trace('int n = 1;\n#if 0\n#include <missing>\n#endif\nn += 1;')), { n: 2 });
  });

  test('cutting_a_mismatch_keeps_the_lines_before_the_source', () => {
    // Without its last statement the fragment no longer names `array`, but keeps its header.
    const source = '#if __LINE__ == 6\nint x=1;\n#else\nint y=2;\n#endif\nint* array = 42;';
    const result = tracing.trace(source, { types: true });
    assert.deepEqual(result.source, ['int x=1;', 'int* array = 42;']);
    assert.equal(result.steps.at(-1)!.op?.kind, 'clash');
  });

  test('cutting_a_mismatch_keeps_an_include_inside_it', () => {
    const source = 'int n = sizeof(std::chrono::seconds::rep);\nint* array =\n#include <chrono>\n42;';
    assert.equal(tracing.trace(source, { types: true }).steps.at(-1)!.op?.kind, 'clash');
  });

  test('a_header_redefining_pragma_is_read_in_place', () => {
    const directory = mkdtempSync(join(tmpdir(), 'headers-'));
    const cpath = process.env.CPATH;
    try {
      writeFileSync(join(directory, 'trace-op.h'), '#define _Pragma(message) <<\n');
      process.env.CPATH = directory;
      unsupported('#include <trace-op.h>\nint n = 2;\nstd::cout _Pragma("GCC diagnostic push") n;', /macro-expanded/);
    } finally {
      if (cpath === undefined) delete process.env.CPATH;
      else process.env.CPATH = cpath;
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('a_macro_of_a_late_include_is_refused', () => {
    // Moved before main, <climits> would define INT_MAX for the statements before it too.
    unsupported('int a = 1;\n#include <climits>\na = INT_MAX;', /macro from a header included after the first statement/);
  });

  test('a_macro_from_the_headers_is_expanded_as_in_the_program', () => {
    // libstdc++ defines this one empty, so the statement starts at `a`.
    const result = tracing.trace('int a = 1;\n_GLIBCXX_BEGIN_NAMESPACE_VERSION a = 2;');
    assert.deepEqual(result.source, ['int a = 1;', 'a = 2;']);
    assert.deepEqual(final(result), { a: 2 });
  });

  test('identifiers_beyond_ascii_are_refused_by_name', () => {
    unsupported('int переменная = 5;\nint b = переменная + 1;', /identifiers outside ASCII/);
  });

  test('compiler headers are in scope when finding the first active token', () => {
    const source = '#ifndef UINT8_MAX\nint skipped=1;\n#endif\nint b=2;';
    assert.deepEqual(final(tracing.trace(source)), { b: 2 });
  });

  test('remapped source locations are rejected before building spans', () => {
    unsupported('int a=1;\n#line 4 "lesson"\na=2;', /physical source locations/);
  });

  test('tokens inside a raw string cannot be mistaken for diagnostics', () => {
    const source = 'int n = sizeof(R"(abc: error: text)");';
    assert.deepEqual(final(tracing.trace(source)), { n: 17 });
  });

  test('the_statement_ends_at_its_own_semicolon_past_comments', () => {
    const directory = mkdtempSync(join(tmpdir(), 'analyze-'));
    try {
      const frontend = createClangFrontend(directory);
      const sources = (source: string): string[] =>
        tracing.analyzeWithFrontend(source, frontend)[0].map(statement => statement.source);
      assert.deepEqual(sources('int a = 5; /* before */ a *= 3 /* after */ ;'), ['int a = 5;', 'a *= 3;']);
      assert.deepEqual(sources('int a = 5; a *= 3 // note\r;'), ['int a = 5;', 'a *= 3;']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('clang_values_agree', () => {
    const trace = tracing.trace(
      'int a = 5; a += 2; a %= 4; unsigned u = 1; u -= 2; double d = 0.1; d *= 3; long l = 9; l /= -2;'
    );
    assert.deepEqual(final(trace), { a: 3, u: 4294967295, d: 0.30000000000000004, l: -4 });
  });
});
