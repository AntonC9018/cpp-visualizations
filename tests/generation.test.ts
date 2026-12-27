// Layout eligibility gates that must remain true even for compiler-valid inputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { ExecutionTrace } from '../src/core/trace_format.ts';
import * as fixtures from '../src/node/fixtures.ts';
import * as generate from '../src/node/generate.ts';
import * as tracing from '../src/node/tracing.ts';
import { Unsupported } from '../src/node/tracing.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function applicable(trace: ExecutionTrace, snippet: string | null = null): void {
  generate.applicable(trace, snippet === null ? trace.source.join('\n') : snippet);
}

describe('LayoutEligibilityTests', () => {
  const baseTrace = fixtures.reassign();

  function changed(addresses: Record<string, number>): ExecutionTrace {
    const trace = structuredClone(baseTrace);
    for (const variable of trace.variables) {
      if (Object.hasOwn(addresses, variable.name)) {
        variable.address = addresses[variable.name];
      }
    }
    return trace;
  }

  test('ordinary_examples_fit', () => {
    applicable(baseTrace);
    applicable(fixtures.double_pointer());
  });

  test('alignment_padding_above_a_pointer_fits', () => {
    applicable(changed({ p: 64, b: 80, a: 76 }));
  });

  test('upward_alignment_padding_fits_alone_and_inside_a_call_frame', () => {
    // Smaller variable before a wider one: int (4B at 64) + 4B padding + int* (8B at 72).
    const upward = tracing.trace('int a = 1;\nint* p = &a;\n*p = 2;');
    applicable(upward);

    // Same upward padding inside a callee frame: uint8_t (1B) -> int (4B) -> int* (8B).
    const framed = tracing.trace(`#include <cstdint>
void f(int* p) {
    uint8_t tag = 1;
    int val = 2;
    int* q = p;
    *q = val + tag;
}
int main() {
    int x = 0;
    f(&x);
}`);
    applicable(framed);

    // A gap >= max(lower.size, higher.size) is still rejected as noncontiguous.
    const wideGap = structuredClone(upward);
    const ptr = wideGap.variables.find(v => v.kind === 'ptr')!;
    const scalar = wideGap.variables.find(v => v.kind === 'int')!;
    scalar.address = 64;
    ptr.address = 76; // 8B gap between 4B and 8B >= max(4, 8)
    assert.throws(
      () => applicable(wideGap),
      (err: unknown) => err instanceof Unsupported && /noncontiguous/.test(err.message)
    );
  });

  test('per_frame_variable_limit_and_contiguity_for_call_traces', () => {
    // calls_add has 6 variables total (3 in main, 3 in add#1) separated by a 16B bookkeeping gap.
    const calls = fixtures.calls_add();
    assert.ok(calls.variables.length > generate.MAX_VARIABLES);
    applicable(calls);

    // Exceeding MAX_VARIABLES inside a single frame is still rejected.
    const crowdedFrame = structuredClone(calls);
    const nextAddr = Math.max(...crowdedFrame.variables.filter(v => v.frame === 'add#1').map(v => v.address + v.size));
    crowdedFrame.variables.push(
      { name: 'c', address: nextAddr, size: 4, kind: 'int', color: 0, frame: 'add#1' },
      { name: 'd', address: nextAddr + 4, size: 4, kind: 'int', color: 1, frame: 'add#1' },
      { name: 'e', address: nextAddr + 8, size: 4, kind: 'int', color: 2, frame: 'add#1' }
    );
    assert.throws(
      () => applicable(crowdedFrame),
      (err: unknown) => err instanceof Unsupported && /at most 5 variables/.test(err.message)
    );

    // A non-contiguous gap within a single call frame is still rejected.
    const brokenFrame = structuredClone(calls);
    const sum = brokenFrame.variables.find(v => v.name === 'sum' && v.frame === 'add#1')!;
    sum.address += 16;
    assert.throws(
      () => applicable(brokenFrame),
      (err: unknown) => err instanceof Unsupported && /noncontiguous/.test(err.message)
    );
  });

  test('call_traces_bypass_lone_cell_and_lone_literal_heuristics', () => {
    // A single literal-initialized variable with no reads is rejected without a call...
    const plain = tracing.trace('int x = 1;');
    assert.throws(
      () => applicable(plain),
      (err: unknown) => err instanceof Unsupported && /lone/.test(err.message)
    );
    // ...but passes when a function call is the point of the example.
    const withCall = tracing.trace('void f() {\n}\nint main() {\n    int x = 1;\n    f();\n}');
    applicable(withCall);
  });

  test('address_gaps_cannot_be_drawn_as_adjacent_cells', () => {
    const cases: Array<Record<string, number>> = [{ b: 72, p: 80 }, { p: 80 }];
    for (const addresses of cases) {
      assert.throws(
        () => applicable(changed(addresses)),
        (err: unknown) => err instanceof Unsupported && /noncontiguous/.test(err.message)
      );
    }
  });

  test('long_names_sources_and_panes_are_accepted', () => {
    let trace = structuredClone(baseTrace);
    const renamed: Record<string, string> = { a: 'copiedValue', b: 'copiedPointer' };
    for (const variable of trace.variables) {
      variable.name = renamed[variable.name] ?? variable.name;
    }
    generate.checkContiguousStorage(trace.variables);
    trace = structuredClone(baseTrace);
    trace.source = [...trace.source, ...trace.source, ...trace.source];
    trace.steps[trace.steps.length - 1].pane = 'x'.repeat(60);
    applicable(trace);
  });

  test('assignment_to_a_variable_named_size_t_is_not_a_declaration', () => {
    const assignTrace = tracing.trace('int size_t; size_t = 7;');
    applicable(assignTrace);
    const declTrace = tracing.trace('size_t n = 7;');
    assert.throws(
      () => applicable(declTrace),
      (err: unknown) => err instanceof Unsupported && /lone memory cell/.test(err.message)
    );
    const aliasDecl = tracing.trace('std::streamsize n = 7;');
    assert.throws(
      () => applicable(aliasDecl),
      (err: unknown) => err instanceof Unsupported && /lone memory cell/.test(err.message)
    );
    const structInit = tracing.trace('struct A { int f1; int f2; }; A a{ 1, 2 };');
    applicable(structInit);
    // An unused helper function routes through traceCalls (preallocating main's locals as '?'),
    // so a lone literal declaration must still be rejected while a real assignment passes.
    const unusedFnDecl = tracing.trace('int f() { return 2; }\nint main() { int x = 1; }');
    assert.throws(
      () => applicable(unusedFnDecl),
      (err: unknown) => err instanceof Unsupported && /lone memory cell/.test(err.message)
    );
    const unusedFnAssign = tracing.trace('int f() { return 2; }\nint main() { int x; x = 1; }');
    applicable(unusedFnAssign);
  });
});

describe('SpacingTests', () => {
  test('spacing_inside_a_statement_is_rejected', () => {
    const trace = fixtures.reassign();
    for (const snippet of ['int     *     d{ &value };', '     *     d = 6;', 'int a  = 5;']) {
      assert.throws(
        () => applicable(trace, snippet),
        (err: unknown) => err instanceof Unsupported && /spacing/.test(err.message)
      );
    }
  });

  test('indentation_literals_and_comments_keep_their_spacing', () => {
    applicable(
      fixtures.reassign(),
      '    int a{ 5 };\nstd::cout << "a  b";  // two  spaces\nchar c{ \'  \' };'
    );
    applicable(fixtures.reassign(), 'int n = sizeof(R"(say "two  words")");');
  });
});

describe('RevisionTests', () => {
  test('every_imported_tracer_module_is_hashed', () => {
    const hashed = new Set(generate.TRACER_SOURCES.map(p => resolve(p)));
    const pending = [join(ROOT, 'generate.mjs')];
    const seen = new Set<string>();
    while (pending.length > 0) {
      const filePath = pending.pop()!;
      if (seen.has(filePath)) continue;
      seen.add(filePath);
      const rel = relative(ROOT, filePath);
      assert.ok(
        hashed.has(filePath),
        `${rel} is imported by the tracer but not hashed`
      );
      const text = readFileSync(filePath, 'utf8');
      for (const match of text.matchAll(
        /^\s*(?:import|export)\s+[\s\S]*?from\s+['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/gm
      )) {
        const target = resolve(dirname(filePath), match[1] ?? match[2]);
        if (existsSync(target) && target.startsWith(ROOT)) {
          pending.push(target);
        }
      }
    }
  });

  test('the_cli_prints_the_revision', () => {
    // Course maintenance keys every cached trace by this line.
    const printed = execFileSync(process.execPath, [join(ROOT, 'generate.mjs'), 'revision'], {
      encoding: 'utf8',
    });
    assert.match(printed, /^[0-9a-f]{64}\n$/);
    assert.equal(printed.trim(), generate.revision());
  });
});
