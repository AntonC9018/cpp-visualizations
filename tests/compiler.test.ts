// Compiler-backed replay verification, caching, and diagnostic coverage.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dumpsSorted } from '../src/core/json_format.ts';
import type { ExecutionTrace } from '../src/core/trace_format.ts';
import { createClangFrontend } from '../src/node/toolchain.ts';
import * as tracing from '../src/node/tracing.ts';
import { IllFormed, Pointer, Unsupported } from '../src/node/tracing.ts';
import { DOUBLE_POINTER, addresses, final, ops, panes } from './trace_helpers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

describe('CompilerTraceTests', () => {
  test('values_and_illustrative_addresses', () => {
    const trace = tracing.trace('int a{5}; int b{a + 6}; a = 7; std::cout << b << std::endl;');
    assert.deepEqual(final(trace), { a: 7, b: 11 });
    assert.equal(final(trace, 'stdout'), '11\n');
    assert.deepEqual(
      Object.values(addresses(trace)).sort((a, b) => a - b),
      [64, 68]
    );
    assert.ok(!JSON.stringify(trace).includes('/tmp/'));
  });

  test('failed_swap_does_not_preserve_lost_old_value', () => {
    const trace = tracing.trace('int a{1}; int b{2}; a=b; b=a;');
    assert.deepEqual(final(trace), { a: 2, b: 2 });
    const writes = trace.steps
      .filter(step => step.op && step.op.kind === 'write')
      .map(step => (step.op as { value: string }).value);
    assert.deepEqual(writes, ['1', '2', '2', '2']);
  });

  test('const_auto_empty_initialization_and_multiline_output', () => {
    for (const [source, output] of [
      [
        'const int a=5; auto b=a; b=6; std::cout << a << std::endl; std::cout << b << std::endl;',
        '5\n6\n',
      ],
      [
        'int a{}; a=int{}; int b=int{}; std::cout << a << std::endl; std::cout << b << std::endl;',
        '0\n0\n',
      ],
      ['int a; a=5; std::cout << a;', '5'],
    ] as const) {
      assert.equal(final(tracing.trace(source), 'stdout'), output);
    }
  });

  test('whitespace_output_is_rendered', () => {
    const source =
      "int a{5}; std::cout << std::endl; std::cout << a; std::cout << '\\n' << ' ' << std::endl;";
    assert.equal(final(tracing.trace(source), 'stdout'), '\n5\n \n');
  });

  test('generated_endl_browser_fixture_is_current', () => {
    const path = join(HERE, 'fixtures', 'endl-generated.json');
    const fixture = JSON.parse(readFileSync(path, 'utf8')) as ExecutionTrace;
    assert.deepEqual(tracing.trace(fixture.source.join('\n')), fixture);
  });

  test('a_printed_pointer_shows_its_normalized_address_in_hex', () => {
    const result = tracing.trace(
      'int a{5}; int* b{&a}; int* n{};\nstd::cout << b << std::endl; std::cout << n;'
    );
    const address = addresses(result).a;
    const shown = `0x${address.toString(16).padStart(16, '0')}`;
    const line3Panes = panes(result, 3);
    assert.deepEqual(line3Panes.slice(-3, -1), [
      `std::cout << ${address} << std::endl`,
      `std::cout << ${shown} << std::endl`,
    ]);
    const line3Ops = ops(result, 3);
    assert.deepEqual(line3Ops[line3Ops.length - 1], {
      kind: 'print',
      value: shown,
      span: [13, 31],
    });
    assert.equal(final(result, 'stdout'), shown + '\n0');
  });

  test('double_pointer_runs_as_predicted', () => {
    const traced = tracing.trace(DOUBLE_POINTER);
    assert.equal(final(traced).a, 7);
    assert.equal(final(traced).b, 8);
    assert.equal(final(traced, 'stdout'), '7\n8\n');
    assert.deepEqual(final(traced, 'targets'), { p: 'b', pp: 'p' });
    assert.ok(Object.values(addresses(traced)).every(address => 64 <= address && address < 128));
  });

  test('null_copy_and_reassignment_are_verified', () => {
    const traced = tracing.trace(
      'int a{5}; int* p = nullptr; int* q = p; p = &a; q = p; *q = 9; p = nullptr; std::cout << *q;'
    );
    assert.equal(final(traced, 'stdout'), '9');
    assert.deepEqual(final(traced, 'targets'), { q: 'a' });
    assert.equal(final(traced).p, 0);
    const writes = traced.steps.filter(step => step.op && step.op.kind === 'write');
    assert.equal((writes[1].op as { value: string }).value, '0');
    assert.equal((writes[writes.length - 1].op as { value: string }).value, '0');
  });

  test('three_pointer_levels_read_and_write', () => {
    const traced = tracing.trace(
      'int a{5}; int* p{&a}; int** pp{&p}; int*** ppp{&pp}; ***ppp = 9; int b = ***ppp; std::cout << b;'
    );
    assert.equal(final(traced, 'stdout'), '9');
    assert.deepEqual(final(traced, 'targets'), { p: 'a', pp: 'p', ppp: 'pp' });
    assert.deepEqual(
      ops(traced, 4).map(op => op.kind),
      ['read', 'deref', 'read', 'deref', 'read', 'deref', 'write']
    );
  });

  test('illustrative_addresses_keep_each_object_aligned', () => {
    const traced = tracing.trace('int a{1}; int* p{&a}; int b{2}; int** pp{&p}; int c{3};');
    assert.deepEqual(addresses(traced), { a: 100, p: 88, b: 84, pp: 72, c: 68 });
  });

  test('removing output preserves preprocessor directives in the replay', () => {
    const source = 'int a=5; std::cout << a\n#if 1\n;\n#endif\na=7;';
    const traced = tracing.trace(source);
    assert.deepEqual(final(traced), { a: 7 });
    assert.equal(final(traced, 'stdout'), '5');
  });

  test('replay checks the active C++20 branch of feature tests', () => {
    const source = 'int n=1;\n#if __cpp_constexpr < 202211L\nn=2;\n#else\nn=3;\n#endif';
    const original = tracing.hooks.after;
    tracing.hooks.after = (statement, state) => {
      const next = original(statement, state);
      return next.n === 2 ? { ...next, n: 4 } : next;
    };
    try {
      assert.throws(
        () => tracing.trace(source),
        (error: unknown) => error instanceof Unsupported && /verification failed after statement 2/.test(error.message)
      );
    } finally {
      tracing.hooks.after = original;
    }
    assert.deepEqual(final(tracing.trace(source)), { n: 2 });
  });

  test('replay retains global record scope', () => {
    const source = 'struct S { int x; }; int main() { std::array<int, sizeof(::S)> a{}; a[0] = 1; }';
    assert.equal(final(tracing.trace(source))['a.[0]'], 1);
  });

  test('replay retains headers selected by preprocessing', () => {
    const source = '#if __cpp_constexpr < 202211L\n#include <csignal>\n#endif\nstd::sig_atomic_t n = 7;';
    assert.deepEqual(final(tracing.trace(source)), { n: 7 });
  });

  test('fragment wrapping preserves the line used in a preprocessor condition', () => {
    const source = 'int n=1;\n#if __LINE__ == 6\nn=2;\n#else\nn=3;\n#endif';
    assert.deepEqual(final(tracing.trace(source)), { n: 2 });
  });

  test('compiler verification distinguishes objects at the same address', () => {
    const original = tracing.hooks.after;
    tracing.hooks.after = (statement, state) => {
      const next = original(statement, state);
      return statement.target === 'p' ? { ...next, p: new Pointer('s.x') } : next;
    };
    try {
      assert.throws(
        () => tracing.trace('struct S { int x; }; S s{1}; void* p=&s;'),
        (error: unknown) => error instanceof Unsupported && /constant expression/.test(error.message)
      );
    } finally {
      tracing.hooks.after = original;
    }
  });

  test('traces_are_byte_identical', () => {
    const first = dumpsSorted(tracing.trace(DOUBLE_POINTER));
    const second = dumpsSorted(tracing.trace(DOUBLE_POINTER));
    assert.equal(first, second);
  });

  test('static_prediction_mismatch_is_fatal', () => {
    const original = tracing.hooks.after;
    for (const [source, kind] of [
      ['int a{5};', 'int'],
      ['int a{5}; int* p{&a};', 'ptr'],
    ] as const) {
      tracing.hooks.after = (statement, state) => {
        const result = original(statement, state);
        if (statement.target === null) return result;
        const value = result[statement.target];
        if (kind === 'int' && typeof value === 'number') {
          result[statement.target] = value + 1;
        } else if (kind === 'ptr' && value instanceof Pointer) {
          result[statement.target] = new Pointer();
        }
        return result;
      };
      try {
        assert.throws(
          () => tracing.trace(source),
          (err: unknown) =>
            err instanceof Unsupported && /compiler verification failed/.test(err.message)
        );
      } finally {
        tracing.hooks.after = original;
      }
    }
  });

  test('leading_using_namespace_global_std_and_trailing_return_main', () => {
    const withGlobalStd = tracing.trace('using namespace ::std; int main() { int n = 1; cout << n; }');
    assert.deepEqual(final(withGlobalStd), { n: 1 });
    assert.equal(final(withGlobalStd, 'stdout'), '1');

    const withTrailing = tracing.trace('auto main() -> int { int n = 4; }');
    assert.deepEqual(final(withTrailing), { n: 4 });
  });

  test('reused_frontend_invalidates_token_cache_when_included_header_changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-hdr-'));
    const saved = process.env.CPATH;
    try {
      const header = join(dir, 'custom_val.h');
      writeFileSync(header, '#define CUSTOM_VAL 1\n');
      process.env.CPATH = saved ? `${dir}:${saved}` : dir;
      const frontend = createClangFrontend(dir);
      const source = '#include <custom_val.h>\n#if CUSTOM_VAL == 1\nint a = 1;\n#else\nint a = 42;\n#endif';
      const first = tracing.trace(source, { frontend });
      assert.equal(final(first).a, 1);

      writeFileSync(header, '#define CUSTOM_VAL 2\n');
      const second = tracing.trace(source, { frontend });
      assert.equal(final(second).a, 42);
    } finally {
      if (saved === undefined) delete process.env.CPATH;
      else process.env.CPATH = saved;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('cpath_header_override_does_not_poison_standard_macro_cache_and_undef_is_respected', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-macro-'));
    const saved = process.env.CPATH;
    try {
      writeFileSync(join(dir, 'cmath'), '#define trace_counter 1\n');
      process.env.CPATH = saved ? `${dir}:${saved}` : dir;
      assert.throws(
        () => tracing.trace('int trace_counter = 5;\n#include <cmath>\nint a = trace_counter;'),
        (err: unknown) => err instanceof Unsupported && /macro from a header/.test(err.message)
      );

      // Restoring CPATH must not reuse the shadowed <cmath> macro table.
      if (saved === undefined) delete process.env.CPATH;
      else process.env.CPATH = saved;
      const clean = tracing.trace('int trace_counter = 5;\n#include <cmath>\nint a = trace_counter;');
      assert.equal(final(clean).a, 5);

      // A macro defined and then #undef'd in a header is not active at the end of preprocessing.
      writeFileSync(join(dir, 'cmath'), '#define trace_counter 1\n#undef trace_counter\n');
      process.env.CPATH = saved ? `${dir}:${saved}` : dir;
      const undefd = tracing.trace('int trace_counter = 9;\n#include <cmath>\nint a = trace_counter;');
      assert.equal(final(undefd).a, 9);
    } finally {
      if (saved === undefined) delete process.env.CPATH;
      else process.env.CPATH = saved;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ill_formed_diagnostics_ignore_error_text_inside_raw_string_token_dumps', () => {
    const source = 'int n = sizeof(R"(\nerror: lesson text\n)");\n#error boom\n';
    assert.throws(
      () => tracing.trace(source),
      (err: unknown) =>
        err instanceof IllFormed &&
        /error: boom|#error boom/.test(err.message) &&
        !/lesson text/.test(err.message) &&
        err.offset !== null
    );
  });
});
