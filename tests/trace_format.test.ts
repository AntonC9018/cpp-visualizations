// The unified trace format: validation, the committed fixtures and the trace command.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dumpsSorted } from '../src/core/json_format.ts';
import {
  type AnyTrace,
  type ExecutionTrace,
  FORMAT,
  FormatError,
  type LayoutTrace,
  Builder,
  type TraceStep,
  type TraceVariable,
  field,
  scalar,
  struct,
  validate,
} from '../src/core/trace_format.ts';
import * as fixtures from '../src/node/fixtures.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function replaceText(steps: TraceStep[], oldText: string, newText: string): void {
  for (const step of steps) {
    const at = step.pane.indexOf(oldText);
    step.pane = step.pane.replace(oldText, newText);
    const op = (step.op ?? {}) as Record<string, any>;
    if (Object.hasOwn(op, 'value') && typeof op.value === 'string') {
      op.value = op.value.replace(oldText, newText);
    }
    if (op.kind === 'write' || op.kind === 'print') {
      for (const key of ['span', 'destination']) {
        if (Object.hasOwn(op, key) && Array.isArray(op[key]) && op[key][1] > at) {
          op[key] = [op[key][0], op[key][1] + newText.length - oldText.length];
        }
      }
    }
  }
}

describe('FixtureTests', () => {
  test('committed_fixtures_are_current_and_valid', () => {
    const rendered = fixtures.render();
    const files = readdirSync(fixtures.FIXTURES)
      .filter(f => f.endsWith('.json'))
      .sort();
    assert.deepEqual(Object.keys(rendered).sort(), files);
    for (const [name, content] of Object.entries(rendered)) {
      assert.equal(
        readFileSync(join(fixtures.FIXTURES, name), 'utf8'),
        content,
        'run node visualizations/player/fixtures.mjs'
      );
      validate(JSON.parse(content) as AnyTrace);
    }
  });

  test('pointer_chain_reduces_in_lesson_notation', () => {
    const trace = fixtures.double_pointer();
    const panes = trace.steps.filter(step => step.line === 4).map(step => step.pane);
    assert.deepEqual(panes, [
      '**pp = 7',
      '**72 = 7',
      '*p = 7',
      '*64 = 7',
      'a = 7',
      'a = 7',
    ]);
    assert.deepEqual(trace.steps[trace.steps.length - 1].targets, { p: 'b', pp: 'p' });
  });

  test('struct_copy_copies_pointer_targets', () => {
    const trace = fixtures.shallow_copy();
    const copied = trace.steps.find(
      step => step.op && 'name' in step.op && step.op.name === 's2'
    )!;
    assert.deepEqual(copied.targets, { 's1.pa': 's1.a', 's2.pa': 's1.a' });
    assert.equal(trace.steps[1].values['s1.pa'], 0);
  });

  test('calls_reuse_steps_through_both_reused_and_fresh_uninitialized_reads', () => {
    const trace = fixtures.calls_reuse();
    const line6 = trace.steps.filter(step => step.line === 6);
    assert.deepEqual(
      line6.map(step => step.op?.kind ?? '-'),
      ['enter', 'read', 'eval', 'write']
    );
    const reusedRead = line6[1];
    assert.ok(reusedRead.op?.kind === 'read');
    assert.equal(reusedRead.op.name, 'reused@peek#1');
    assert.equal(reusedRead.op.value, '42');
    assert.equal(reusedRead.op.indeterminate, true);
    assert.equal(reusedRead.values['reused@peek#1'], '?');
    assert.equal(line6[3].values['a@peek#1'], 43);

    const line7 = trace.steps.filter(step => step.line === 7);
    const freshRead = line7.find(step => step.op?.kind === 'read')!;
    assert.ok(freshRead.op?.kind === 'read');
    assert.equal(freshRead.op.name, 'fresh@peek#1');
    assert.equal(freshRead.op.value, '?');
    assert.equal(freshRead.op.indeterminate, true);
  });
});

describe('ValidationTests', () => {
  function rejects(
    baseTrace: ExecutionTrace,
    message: string,
    change: (t: Record<string, any>) => void
  ): void {
    const broken = structuredClone(baseTrace) as Record<string, any>;
    change(broken);
    assert.throws(
      () => validate(broken as ExecutionTrace),
      (err: unknown) => err instanceof FormatError && new RegExp(message).test(err.message)
    );
  }

  test('accepts_a_fixture', () => {
    validate(fixtures.write_through());
  });

  test('rejects_other_versions_and_unknown_keys', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'format', t => {
      t.format = 2;
    });
    rejects(trace, 'unknown', t => {
      t.colour = 'red';
    });
    rejects(trace, 'unknown', t => {
      t.steps[0].extra = 1;
    });
  });

  test('rejects_inconsistent_storage', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'overlap', t => {
      t.variables[1].address = 66;
    });
    rejects(trace, 'expected exactly', t => {
      delete t.steps[2].values.b;
    });
    rejects(trace, 'only a write', t => {
      for (const s of t.steps.slice(3)) {
        s.values.a = 9;
      }
    });
    rejects(trace, 'only pointers', t => {
      t.steps[t.steps.length - 1].targets.a = 'b';
    });
  });

  test('rejects_operations_that_disagree_with_the_pane', () => {
    const trace = fixtures.write_through();
    const read = trace.steps.findIndex(s => s.op?.kind === 'read');
    rejects(trace, 'replacement', t => {
      t.steps[read].op.value = '3';
    });
    rejects(trace, 'replace', t => {
      t.steps[read].op.span = [0, 2];
    });
    const deref = read + 1;
    rejects(trace, 'pointer', t => {
      t.steps[deref].op.via = 'a';
    });
    rejects(trace, 'first step', t => {
      t.steps[0].op = { kind: 'eval' };
    });
  });

  test('rejects_output_without_print', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'only a print', t => {
      t.steps[t.steps.length - 1].op = null;
    });
  });

  function withNewline(baseTrace: ExecutionTrace, spelling: string, printed = '\n'): ExecutionTrace {
    const trace = structuredClone(baseTrace);
    const pane = 'std::cout << ' + spelling;
    const last = trace.steps[trace.steps.length - 1];
    const span: [number, number] = [13, pane.length];
    trace.source.push(pane + ';');
    const shown: TraceStep = {
      ...last,
      line: last.line + 1,
      pane,
      op: null,
      expr: span,
      hold: 1,
    };
    trace.steps.push(shown, {
      ...shown,
      stdout: last.stdout + printed,
      op: { kind: 'print', value: printed, span },
    });
    return trace;
  }

  test('whitespace_output_prints_as_it_is_spelled', () => {
    const base = fixtures.write_through();
    for (const [spelling, printed] of [
      ['std::endl', '\n'],
      ["'\\n'", '\n'],
      ["' '", ' '],
    ] as const) {
      validate(withNewline(base, spelling, printed));
    }
    for (const [spelling, printed] of [
      ['std::endl', ' '],
      ['std::flush', '\n'],
      ['"\\n"', '\n'],
    ] as const) {
      assert.throws(
        () => validate(withNewline(base, spelling, printed)),
        (err: unknown) => err instanceof FormatError && /does not cover/.test(err.message)
      );
    }
    const nlTrace = withNewline(base, 'std::endl');
    rejects(nlTrace, 'stdout must grow', t => {
      t.steps[t.steps.length - 1].stdout = t.steps[t.steps.length - 2].stdout + ' ';
    });
  });
});

describe('OperationValueTests', () => {
  function rejects(
    trace: ExecutionTrace,
    message: string,
    change: (steps: TraceStep[]) => void
  ): void {
    const broken = structuredClone(trace);
    change(broken.steps);
    assert.throws(
      () => validate(broken),
      (err: unknown) => err instanceof FormatError && new RegExp(message).test(err.message)
    );
  }

  test('rejects_a_write_that_memory_contradicts', () => {
    const trace: ExecutionTrace = {
      format: 1,
      source: ['int a = 5;'],
      variables: [scalar('a', 64)],
      steps: [
        {
          line: 0,
          pane: 'int a = 5',
          values: { a: null },
          targets: {},
          stdout: '',
          hold: 1,
          op: null,
        },
        {
          line: 0,
          pane: 'int a = 5',
          values: { a: 999 },
          targets: {},
          stdout: '',
          hold: 1,
          op: { kind: 'write', name: 'a', value: '5', span: [8, 9], destination: [4, 5] },
        },
      ],
    };
    rejects(trace, 'a holds 999 after the write, not .5.', () => {});
    trace.steps[1].values.a = 5;
    validate(trace);
  });

  test('rejects_a_struct_copy_that_memory_contradicts_field_by_field', () => {
    const trace = fixtures.copy_assignment();
    const write = trace.steps.findIndex(s => s.op && 'name' in s.op && s.op.name === 'b');
    rejects(trace, 'b holds \\{5, 9\\} after the write, not .\\{5, 6\\}.', steps => {
      for (const step of steps.slice(write)) {
        step.values['b.f2'] = 9;
      }
    });
    rejects(trace, 'a holds \\{5, 6\\} before the read, not .\\{5\\}.', steps => {
      replaceText(steps.slice(write - 1, write + 1), '{5, 6}', '{5}');
    });
  });

  test('null_pointers_are_stored_as_zero', () => {
    const trace = fixtures.shallow_copy();
    const op = trace.steps[1].op;
    assert.ok(op && 'value' in op);
    assert.equal(op.value, '{nullptr, 1}');
    assert.equal(trace.steps[1].values['s1.pa'], 0);
    rejects(trace, 's1 holds \\{\\?, 1\\} after the write, not .\\{nullptr, 1\\}.', steps => {
      steps[1].values['s1.pa'] = '?';
    });
  });

  test('rejects_text_that_is_not_a_value', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'is not a value', steps => {
      replaceText(steps.slice(0, 2), '1', 'one');
    });
  });

  test('rejects_a_read_that_memory_contradicts', () => {
    const trace = fixtures.write_through();
    const read = 6;
    assert.equal(trace.steps[read].op?.kind, 'read');
    rejects(trace, 'b holds 64 before the read, not .68.', steps => {
      replaceText(steps.slice(read, read + 1), '64', '68');
    });
  });

  test('rejects_a_wrong_address', () => {
    const trace = fixtures.write_through();
    const addr = 3;
    assert.equal(trace.steps[addr].op?.kind, 'addr');
    rejects(trace, 'the address of a is 64, not .68.', steps => {
      replaceText(steps.slice(addr, addr + 1), '64', '68');
    });
  });

  test('rejects_a_dereference_to_somewhere_else', () => {
    const trace = fixtures.reassign();
    const deref = trace.steps.findIndex(s => s.op?.kind === 'deref');
    rejects(trace, 'p does not point to b', steps => {
      const op = steps[deref].op;
      if (op && op.kind === 'deref') {
        op.target = 'b';
      }
      steps[deref].pane = steps[deref].pane.replace('a', 'b');
    });
  });

  test('rejects_targets_that_disagree_with_pointer_values', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'b holds 68, but a is at 64', steps => {
      for (const step of steps.slice(4)) {
        step.values.b = 68;
      }
    });
    rejects(trace, 'b holds the address 64 but points nowhere', steps => {
      for (const step of steps.slice(4)) {
        step.targets = {};
      }
    });
    rejects(trace, 'only pointers', steps => {
      steps[steps.length - 1].targets.a = 'b';
    });
  });
});

describe('FrameValidationTests', () => {
  function rejects(
    baseTrace: ExecutionTrace,
    message: string,
    change: (t: Record<string, any>) => void
  ): void {
    const broken = structuredClone(baseTrace) as Record<string, any>;
    change(broken);
    assert.throws(
      () => validate(broken as ExecutionTrace),
      (err: unknown) => err instanceof FormatError && new RegExp(message).test(err.message)
    );
  }

  function extraAddFrame(t: Record<string, any>): void {
    t.frames.push({ id: 'add#2', fn: 'add', line: 0, end: 3, base: 108 });
  }

  test('all_calls_fixtures_validate', () => {
    for (const build of [
      fixtures.calls_add,
      fixtures.calls_bump,
      fixtures.calls_ref,
      fixtures.calls_ptr,
      fixtures.calls_reuse,
    ]) {
      validate(build());
    }
  });

  test('accepts_an_empty_function_entered_at_its_implicit_return', () => {
    const t = new Builder(
      ['void f() {', '}', 'int main() {', '    int x = 1;', '    f();', '}'],
      [scalar('x', 64)],
      null,
      [
        { id: 'main', fn: 'main', line: 2, end: 5 },
        { id: 'f#1', fn: 'f', line: 0, end: 1, base: 68 },
      ]
    );
    t.statement(3).write('x');
    t.statement(4);
    t.alloc('f#1').call('f#1', 'f()').enter('f#1', 1).ret('f#1');
    t.implicitReturn('main');
    validate(t.build());
  });

  test('the_builder_passes_records_derefs_into_frames_and_returns_pointers', () => {
    const inFrame = (variable: TraceVariable, frame: string, param = false): TraceVariable =>
      ({ ...variable, frame, ...(param ? { param: true } : {}) });
    const record = new Builder(
      ['struct S { int x; };', 'void f(S s) {', '}', 'int main() {', '    S a{1};', '    f(a);', '}'],
      [struct('a', 'S', 64, 4, [field('x', 0)]), inFrame(struct('s', 'S', 84, 4, [field('x', 0)], 1), 'f#1', true)],
      null,
      [
        { id: 'main', fn: 'main', line: 3, end: 6 },
        { id: 'f#1', fn: 'f', line: 1, end: 2, base: 68 },
      ]
    );
    record.statement(4, 'S a = {1}').write('a');
    record.statement(5).read('a');
    record.alloc('f#1').pass('s@f#1', '{1}').call('f#1', 'f({1})').enter('f#1', 2).ret('f#1');
    record.implicitReturn('main');
    assert.equal(record.build().steps.find(step => step.op?.kind === 'pass')!.values['s@f#1.x'], 1);

    const local = new Builder(
      ['void f() {', '    int x = 1;', '    int* q = &x;', '    *q = 2;', '}', 'int main() {', '    f();', '}'],
      [inFrame(scalar('x', 84, 4, 'int', 0), 'f#1'), inFrame(scalar('q', 88, 8, 'ptr', 1, 'int*'), 'f#1')],
      null,
      [
        { id: 'main', fn: 'main', line: 5, end: 7 },
        { id: 'f#1', fn: 'f', line: 0, end: 4, base: 64 },
      ]
    );
    local.statement(6).alloc('f#1').call('f#1', 'f()').enter('f#1', 1).write('x@f#1');
    local.statement(2).address('x@f#1').write('q@f#1');
    local.statement(3).deref('*q', 'x@f#1', 'q@f#1').write('x@f#1');
    local.implicitReturn('f#1').ret('f#1').implicitReturn('main');
    assert.ok(local.build().steps.some(step => step.pane === 'x = 2'));

    const pointer = new Builder(
      ['int* get(int* p) {', '    return p;', '}', 'int main() {', '    int a = 1;', '    int* out = get(&a);', '}'],
      [scalar('a', 64), scalar('out', 72, 8, 'ptr', 1, 'int*'), inFrame(scalar('p', 96, 8, 'ptr', 2, 'int*'), 'get#1', true)],
      null,
      [
        { id: 'main', fn: 'main', line: 3, end: 6 },
        { id: 'get#1', fn: 'get', line: 0, end: 2, base: 80 },
      ]
    );
    pointer.statement(4).write('a');
    pointer.statement(5).address('a');
    pointer.alloc('get#1').pass('p@get#1', '64', null, 'a').call('get#1', 'get(64)');
    pointer.enter('get#1', 1).read('p@get#1');
    pointer.ret('get#1', '64', 'a').write('out').implicitReturn('main');
    assert.equal(pointer.build().steps.at(-1)!.targets.out, 'a');

    assert.throws(() => local.evaluate('', 7), /empty token/);
  });

  test('rejects_bad_frame_lists', () => {
    const trace = fixtures.calls_add();
    rejects(trace, 'expected a nonempty list', t => {
      t.frames = [];
    });
    rejects(trace, 'unknown', t => {
      t.frames[1].colour = 0;
    });
    rejects(trace, 'first frame is main', t => {
      t.frames[0].id = 'start';
    });
    rejects(trace, 'main has no bookkeeping bytes', t => {
      t.frames[0].base = 60;
    });
    rejects(trace, 'name is not an identifier', t => {
      t.frames[1].fn = '1add';
    });
    rejects(trace, 'does not name', t => {
      t.frames[1].fn = 'other';
    });
    rejects(trace, 'activation id', t => {
      t.frames[1].id = 'add';
    });
    rejects(trace, 'expected add#1', t => {
      t.frames[1].id = 'add#2';
    });
    rejects(trace, 'expected text', t => {
      t.frames[1].id = '';
    });
    rejects(trace, 'only the first frame is main', t => {
      t.frames[1].id = 'main#1';
      t.frames[1].fn = 'main';
    });
    rejects(trace, 'non-negative integer', t => {
      t.frames[1].line = -1;
    });
    rejects(trace, 'non-negative integer', t => {
      t.frames[1].base = -1;
    });
    rejects(trace, 'non-negative integer', t => {
      delete t.frames[1].base;
    });
    rejects(trace, 'header line must come before', t => {
      t.frames[1].end = 0;
    });
    rejects(trace, 'not a source line', t => {
      t.frames[1].end = t.source.length;
    });
    rejects(trace, 'activations of a function share its lines', t => {
      extraAddFrame(t);
      t.frames[2].line = 1;
    });
  });

  test('rejects_bad_frame_variables', () => {
    const trace = fixtures.calls_add();
    rejects(trace, 'must name a call frame', t => {
      t.variables[3].frame = 'ghost#1';
    });
    rejects(trace, 'must name a call frame', t => {
      t.variables[0].frame = 'main';
    });
    rejects(trace, 'a parameter belongs to a call frame', t => {
      t.variables[0].param = true;
    });
    rejects(trace, 'a reference is a pointer parameter', t => {
      t.variables[3].ref = true;
    });
    rejects(trace, 'expected true when present', t => {
      t.variables[3].param = false;
    });
    rejects(trace, 'expected true when present', t => {
      t.variables[3].ref = false;
    });
    rejects(trace, 'duplicate variable', t => {
      t.variables.push({ ...t.variables[3], address: 200 });
    });
    rejects(trace, 'overlap', t => {
      t.variables[3].address = 80;
    });
    rejects(trace, 'overlap', t => {
      t.frames[1].base = 60;
    });
    rejects(trace, 'references are not allowed with frames', t => {
      t.references = [{ name: 'r', color: 0 }];
    });
    rejects(trace, 'bits are not allowed with frames', t => {
      t.bits = true;
    });
    rejects(trace, 'punning is not allowed with frames', t => {
      t.punning = true;
    });
  });

  test('rejects_bad_allocations', () => {
    let trace = fixtures.calls_add();
    rejects(trace, 'no frame left to allocate', t => {
      t.steps.splice(8, 0, structuredClone(t.steps[7]));
    });
    rejects(trace, 'is not called yet', t => {
      extraAddFrame(t);
      const second = structuredClone(t.steps[7]);
      second.op.frame = 'add#2';
      t.steps.splice(8, 0, second);
    });
    rejects(trace, "expected 'add#1'", t => {
      extraAddFrame(t);
      t.steps[7].op.frame = 'add#2';
    });
    rejects(trace, 'an alloc does not change the pane', t => {
      t.steps[7].pane = 'changed';
    });
    rejects(trace, 'parameters go from null to "?"', t => {
      t.steps[7].values['a@add#1'] = 0;
    });
  });

  test('rejects_bad_arguments', () => {
    let trace = fixtures.calls_add();
    rejects(trace, 'no frame is allocated', t => {
      t.steps.splice(7, 1);
    });
    rejects(trace, 'is not a parameter of the allocated frame', t => {
      t.steps[8].op.name = 's';
    });
    rejects(trace, 'a pass does not change the pane', t => {
      t.steps[8].pane = 'changed';
    });
    rejects(trace, 'does not cover the value', t => {
      t.steps[8].op.span = [13, 14];
    });
    rejects(trace, 'only a pointer parameter has a target', t => {
      t.steps[8].op.target = 'y';
    });
    rejects(trace, 'only a write, or a declaration', t => {
      t.steps[8].values.x = 2;
    });
    rejects(trace, 'not every parameter is passed', t => {
      t.steps.splice(9, 1);
    });
    rejects(trace, 'passed once', t => {
      t.steps.splice(8, 0, structuredClone(t.steps[8]));
    });

    trace = fixtures.calls_ref();
    rejects(trace, 'a reference parameter passes its target', t => {
      delete t.steps[4].op.target;
    });
    rejects(trace, 'unknown variable', t => {
      t.steps[4].op.target = 'ghost';
    });
    rejects(trace, "is not 'apples'", t => {
      t.steps[4].op.value = 'app';
      t.steps[4].op.span = [6, 9];
    });
    rejects(trace, 'but apples is at 64', t => {
      t.steps[4].values['amount@reset#1'] = 0;
    });

    trace = fixtures.calls_ptr();
    rejects(trace, 'but a is at 64', t => {
      t.steps[5].values['p@setOne#1'] = 0;
    });
    rejects(trace, 'which the pass does not name', t => {
      delete t.steps[5].op.target;
    });
  });

  test('rejects_bad_calls_and_entries', () => {
    let trace = fixtures.calls_add();
    rejects(trace, 'call follows the last pass', t => {
      const pause = structuredClone(t.steps[7]);
      pause.op = null;
      t.steps.splice(8, 0, pause);
    });
    rejects(trace, 'does not follow its alloc', t => {
      t.steps.splice(7, 3);
    });
    rejects(trace, 'does not cover add', t => {
      t.steps[10].op.span = [8, 11];
    });
    rejects(trace, 'a call empties the pane', t => {
      t.steps[10].pane = 'changed';
    });
    rejects(trace, 'a call keeps the line', t => {
      t.steps[10].line = 6;
    });
    rejects(trace, 'must push the caller', t => {
      t.steps[10].stack = [{ frame: 'main', line: 5, pane: 'int x = 1', call: [0, 1] }];
    });
    rejects(trace, 'expected add#1', t => {
      delete t.steps[10].frame;
    });
    rejects(trace, 'enter follows its call', t => {
      const enter = structuredClone(t.steps[11]);
      enter.op = null;
      enter.values = structuredClone(t.steps[10].values);
      t.steps.splice(11, 0, enter);
    });
    rejects(trace, 'an enter keeps the frame', t => {
      extraAddFrame(t);
      t.steps[11].frame = 'add#2';
    });
    rejects(trace, 'an enter keeps the stack', t => {
      t.steps[11].stack.push({
        frame: 'main',
        line: 7,
        pane: 'int s = add(1, 6)',
        call: [8, 17],
      });
    });
    rejects(trace, 'after its header', t => {
      t.steps[11].line = 0;
    });
    rejects(trace, 'locals go from null to "?"', t => {
      t.steps[11].values['sum@add#1'] = 0;
    });
  });

  test('rejects_bad_returns', () => {
    let trace = fixtures.calls_add();
    rejects(trace, 'the statement is not a return', t => {
      t.steps[18].op.value = '8';
    });
    rejects(trace, 'return does not end the active frame', t => {
      extraAddFrame(t);
      t.steps[18].op.frame = 'add#2';
    });
    rejects(trace, 'expected main', t => {
      t.steps[18].frame = 'add#1';
      t.steps[18].line = 1;
    });
    rejects(trace, 'expected 7', t => {
      t.steps[18].line = 5;
    });
    rejects(trace, 'must resume the caller', t => {
      t.steps[18].pane = 'int s = 8';
    });
    rejects(trace, 'must pop the caller', t => {
      t.steps[18].stack = [
        { frame: 'main', line: 7, pane: 'int s = add(1, 6)', call: [8, 17] },
      ];
    });
    rejects(trace, 'cells become null', t => {
      t.steps[18].values['sum@add#1'] = 7;
    });
    rejects(trace, 'expected text', t => {
      t.steps[18].op.value = 7;
    });
    rejects(trace, 'only a write, or a declaration', t => {
      t.steps[20].values['sum@add#1'] = '?';
    });
    rejects(trace, 'main does not return', t => {
      t.steps[20].line = 7;
      t.steps[20].op = { kind: 'return', frame: 'main' };
    });
  });

  test('rejects_bad_step_state', () => {
    const trace = fixtures.calls_add();
    rejects(trace, 'must name a call frame', t => {
      t.steps[1].frame = 'ghost#1';
    });
    rejects(trace, 'must name a call frame', t => {
      t.steps[1].frame = 'main';
    });
    rejects(trace, 'expected a nonempty list', t => {
      t.steps[11].stack = [];
    });
    rejects(trace, 'unknown frame', t => {
      t.steps[11].stack[0].frame = 'ghost#1';
    });
    rejects(trace, 'missing', t => {
      delete t.steps[11].stack[0].pane;
    });
    rejects(trace, 'not a source line', t => {
      t.steps[11].stack[0].line = -1;
    });
    rejects(trace, 'expected text', t => {
      t.steps[11].stack[0].pane = 5;
    });
    rejects(trace, 'is outside', t => {
      t.steps[11].stack[0].call = [0, 99];
    });
    rejects(trace, 'not in add#1', t => {
      t.steps[12].line = 4;
    });
    rejects(trace, 'the implicit return is', t => {
      t.steps[20].pane = 'return';
    });
    rejects(trace, 'implicit return', t => {
      t.steps[20].op = { kind: 'eval', value: '0', span: [0, 0] };
    });
    rejects(trace, 'the trace starts in main', t => {
      t.steps[0].frame = 'add#1';
      t.steps[0].line = 1;
    });
    rejects(trace, 'the trace starts with an empty stack', t => {
      t.steps[0].stack = [
        { frame: 'main', line: 7, pane: 'int s = add(1, 6)', call: [8, 17] },
      ];
    });
    rejects(trace, 'does not change the frame', t => {
      extraAddFrame(t);
      t.steps[12].frame = 'add#2';
    });
    rejects(trace, 'does not change the stack', t => {
      const item = {
        frame: 'main',
        line: 7,
        pane: 'int s = add(1, 6)',
        call: [8, 17],
      };
      t.steps[12].stack = [item, structuredClone(item)];
    });
  });

  test('rejects_incomplete_call_traces', () => {
    let trace = fixtures.calls_add();
    rejects(trace, 'not every frame is allocated', t => {
      extraAddFrame(t);
    });
    rejects(trace, 'is not called', t => {
      t.steps = t.steps.slice(0, 10);
    });
    rejects(trace, 'ends with a live call frame', t => {
      t.steps = t.steps.slice(0, 12);
    });
    rejects(trace, 'not entered', t => {
      t.steps = t.steps.slice(0, 11);
    });
  });

  test('rejects_frame_keys_on_a_plain_trace', () => {
    const trace = fixtures.write_through();
    rejects(trace, 'unknown', t => {
      t.steps[1].frame = 'add#1';
    });
    rejects(trace, 'unknown', t => {
      t.steps[1].stack = [];
    });
    rejects(trace, 'unknown', t => {
      t.variables[0].frame = 'add#1';
    });
    rejects(trace, 'unknown', t => {
      t.variables[0].param = true;
    });
    rejects(trace, 'unknown', t => {
      t.variables[0].ref = true;
    });
    rejects(trace, 'a frame operation belongs to a frames trace', t => {
      t.steps[1].op = { kind: 'alloc', frame: 'add#1' };
    });
  });

  test('rejects_cross_frame_overlap_between_live_frames_and_invalid_indeterminate_reads', () => {
    const trace = fixtures.calls_add();
    // Moving a callee variable to overlap a still-live variable in main must be rejected at alloc.
    rejects(trace, 'overlap', t => {
      t.variables.find((v: Record<string, any>) => v.name === 'a' && v.frame === 'add#1').address = 64;
    });

    // Indeterminate read requires the stored cell before the read to be "?".
    const readIndex = trace.steps.findIndex(
      step => step.op?.kind === 'read' && step.op.name === 'x'
    );
    rejects(trace, 'x holds 1 before the read', t => {
      t.steps[readIndex].op.indeterminate = true;
    });

    // A call span with whitespace before '(' validates cleanly; a wrong name prefix does not.
    const spaced = structuredClone(trace);
    const callIdx = spaced.steps.findIndex(step => step.op?.kind === 'call');
    for (let i = 4; i <= callIdx; i++) {
      if (spaced.steps[i].pane.includes('add(')) {
        spaced.steps[i].pane = spaced.steps[i].pane.replace('add(', 'add (');
        if (spaced.steps[i].expr) spaced.steps[i].expr = [spaced.steps[i].expr![0], spaced.steps[i].expr![1] + 1];
        const op = spaced.steps[i].op as Record<string, any> | null;
        if (op && 'span' in op && op.span[0] >= 12) op.span = [op.span[0] + 1, op.span[1] + 1];
      }
    }
    if (spaced.steps[callIdx].op?.kind === 'call') {
      spaced.steps[callIdx].op.span = [8, 18];
    }
    for (let i = callIdx; i < spaced.steps.length; i++) {
      if (spaced.steps[i].stack?.[0]) {
        spaced.steps[i].stack![0].pane = 'int s = add (1, 6)';
        spaced.steps[i].stack![0].call = [8, 18];
      }
    }
    validate(spaced);
  });
});

describe('LayoutValidationTests', () => {
  function layout(
    size: number,
    alignment: number,
    ...fields: Array<[string, number, number]>
  ): LayoutTrace {
    return {
      format: FORMAT,
      kind: 'layout',
      records: [
        {
          name: 'A',
          size,
          alignment,
          fields: fields.map(([name, offset, width]) => ({
            name,
            offset,
            size: width,
            kind: 'int',
            type: width === 4 ? 'int' : 'uint8_t',
          })),
        },
      ],
    };
  }

  test('accepts_exact_padding', () => {
    validate(layout(12, 4, ['a', 0, 1], ['b', 4, 4], ['c', 8, 1]));
  });

  test('rejects_impossible_padding', () => {
    const cases: Record<string, [LayoutTrace, string]> = {
      leading: [layout(8, 4, ['x', 4, 4]), 'must start at offset 0'],
      internal: [layout(12, 4, ['a', 0, 1], ['b', 8, 4]), 'must start at offset 4'],
      trailing: [layout(12, 4, ['x', 0, 4]), 'size must be 4'],
      alignment: [layout(8, 8, ['a', 0, 4], ['b', 4, 4]), 'alignment must be 4'],
    };
    for (const [, [trace, message]] of Object.entries(cases)) {
      assert.throws(
        () => validate(trace),
        (err: unknown) => err instanceof FormatError && new RegExp(message).test(err.message)
      );
    }
  });
});

describe('GenerateCommandTests', () => {
  function runGenerate(operation: string, source: string): string {
    const tmp = mkdtempSync(join(tmpdir(), 'course-gen-cmd-'));
    try {
      const path = join(tmp, 'test.cpp');
      writeFileSync(path, source);
      return execFileSync(
        process.execPath,
        [join(ROOT, 'generate.mjs'), operation, '--source', path],
        {
          encoding: 'utf8',
        }
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  test('trace_prints_the_unified_format_deterministically', () => {
    const output = runGenerate(
      'trace',
      'int a = 5;\nint b = a + 6;\na = 7;\nstd::cout << b << std::endl;\n'
    );
    const trace = JSON.parse(output) as ExecutionTrace;
    validate(trace);
    assert.equal(output.trim(), dumpsSorted(trace));
    assert.equal(trace.steps[trace.steps.length - 1].stdout, '11\n');
  });

  test('pointer_traces_are_byte_identical', () => {
    const source = 'int a = 5;\nint* p = &a;\nint* q = p;\n*q = 6;\nstd::cout << *p << std::endl;\n';
    const first = runGenerate('trace', source);
    const second = runGenerate('trace', source);
    assert.equal(first, second);
    const parsed = JSON.parse(first) as ExecutionTrace;
    assert.deepEqual(parsed.steps[parsed.steps.length - 1].targets, { p: 'a', q: 'a' });
  });

  test('probe_names_the_reason', () => {
    const supported = JSON.parse(
      runGenerate('probe', 'int a{1};\nint* p{&a};\n*p = 2;\n')
    ) as unknown;
    assert.deepEqual(supported, { supported: true, template: 'expression-timeline' });
    const rejected = JSON.parse(
      runGenerate('probe', 'int a{1};\nint* p{&a};\nint* q = p + 2;\n')
    ) as unknown;
    assert.deepEqual(rejected, {
      supported: false,
      reason: 'pointer arithmetic that leaves a is undefined',
    });
  });

  test('dumpsSorted normalizes numeric indentation and serializes sparse array holes as null', () => {
    assert.equal(dumpsSorted({ b: 1, a: 2 }, -1), '{"a": 2, "b": 1}');
    assert.equal(dumpsSorted({ b: 1, a: 2 }, 0), '{"a": 2, "b": 1}');
    assert.equal(dumpsSorted({ b: 1, a: 2 }, Number.NaN), '{"a": 2, "b": 1}');
    assert.equal(dumpsSorted({ a: 1 }, 2.9), JSON.stringify({ a: 1 }, null, 2));
    assert.equal(dumpsSorted({ a: 1 }, 20), JSON.stringify({ a: 1 }, null, 10));
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [1, , -0];
    const encoded = dumpsSorted(sparse);
    assert.equal(encoded, '[1, null, -0]');
    const decoded = JSON.parse(encoded) as unknown[];
    assert.equal(decoded[0], 1);
    assert.equal(decoded[1], null);
    assert.equal(Object.is(decoded[2], -0), true);
  });

  test('Builder.evaluate updates carried target across pointer scaling', () => {
    const b = new Builder(
      ['int a[2]{};', 'int* p = &a[0] + 1;'],
      [
        scalar('p', 64, 8, 'ptr', 0),
        struct('a', 'int[2]', 72, 8, [field('[0]', 0, 4, 'int', 0), field('[1]', 4, 4, 'int', 0)], 1),
      ],
      'builder scaling'
    );
    b.statement(0, 'int a = {0, 0}').write('a');
    b.statement(1)
      .address('a.[0]')
      .evaluate('1', '(1 × sizeof(int))', { type: 'int*', pointers: [[9, 11]] })
      .evaluate('sizeof(int)', 4, { type: 'int*', pointers: [[9, 11]] })
      .evaluate('(1 × 4)', 4, { type: 'int*', pointers: [[9, 11]] })
      .evaluate('72 + 4', 76, { type: 'int*', pointers: [[9, 11]] })
      .write('p');
    const built = b.build();
    assert.deepEqual(built.steps.at(-1)!.targets, { p: 'a.[1]' });
  });
});
