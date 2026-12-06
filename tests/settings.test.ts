// Tests that every template and flag of the settings registry reaches each way of asking for a
// trace: the command line, lesson tags, and the playground's presets and URL.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { RESERVED_PARAMS, readState, writeState } from '../src/browser/playground_url.ts';
import { PRESETS } from '../src/browser/presets.ts';
import { Unsupported } from '../src/core/errors.ts';
import {
  DEFAULT_TEMPLATE,
  EXECUTION_TRACE_LABEL,
  FLAG_NAMES,
  PLAYGROUND_FLAG_NAMES,
  TEMPLATE_NAMES,
  TEMPLATES,
  flagsFor,
  flagsOf,
  parseSettings,
} from '../src/core/settings.ts';
import { main, settingsUsage } from '../src/node/generate.ts';
import { traceNatively } from '../src/node/tracing.ts';
import { discover, scanDocument } from '../src/node/discover.ts';

describe('SettingsTests', () => {
  test('parsing_checks_templates_flags_and_which_template_takes_a_flag', () => {
    assert.deepEqual(parseSettings(null, []), { template: DEFAULT_TEMPLATE, flags: {} });
    assert.deepEqual(parseSettings(null, ['types']), {
      template: 'expression-timeline',
      flags: { types: true },
    });
    assert.throws(() => parseSettings('memory', []), /unknown template 'memory'/);
    assert.throws(() => parseSettings(null, ['colours']), /unknown flag 'colours'/);
    assert.throws(() => parseSettings('layout', ['types']), Unsupported);
    assert.deepEqual(parseSettings(null, ['decoy']), {
      template: 'expression-timeline',
      flags: { decoy: true },
    });
    assert.throws(() => parseSettings(null, ['decoy', 'types']), /cannot be combined/);
    assert.throws(() => parseSettings(null, ['unsupported']), /requires decoy/);
    assert.deepEqual(parseSettings(null, ['decoy', 'unsupported']), {
      template: 'expression-timeline',
      flags: { decoy: true, unsupported: true },
    });
    assert.deepEqual(TEMPLATES['expression-timeline'].label, EXECUTION_TRACE_LABEL);
    assert.equal(TEMPLATES['expression-timeline'].label.ru, 'Выполнение по шагам');
  });

  test('a_view_keeps_flags_across_templates_but_traces_with_those_taken', () => {
    assert.deepEqual(flagsFor('layout', { types: true }), {});
    assert.deepEqual(flagsFor('expression-timeline', { types: true }), { types: true });
  });

  test('every_template_and_flag_has_a_preset_so_the_wasm_parity_test_covers_it', () => {
    for (const template of TEMPLATE_NAMES) {
      assert.ok(PRESETS.some(p => p.settings.template === template), template);
    }
    for (const flag of PLAYGROUND_FLAG_NAMES) {
      assert.ok(PRESETS.some(p => p.settings.flags[flag]), flag);
    }
  });
});

describe('SettingsReachEveryEntryPoint', () => {
  test('the_command_line_takes_every_flag', () => {
    const directory = mkdtempSync(join(tmpdir(), 'settings-'));
    try {
      const path = join(directory, 'snippet.cpp');
      writeFileSync(path, 'int a{ 1 };\nint b = a;\n');
      for (const template of TEMPLATE_NAMES) {
        for (const flag of flagsOf(template)) {
          if (flag === 'unsupported') continue;
          let stderr = '';
          const status = main(['probe', '--source', path, '--template', template, `--${flag}`], {
            stdout: { write: () => true },
            stderr: { write: chunk => (stderr += chunk) },
          });
          assert.equal(status, 0, `${template} --${flag}: ${stderr}`);
        }
      }
      for (const flag of FLAG_NAMES) {
        assert.match(settingsUsage(), new RegExp(`--${flag}\\b`));
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('a_tag_names_every_flag_as_a_bare_attribute', () => {
    for (const flag of FLAG_NAMES) {
      const text =
        '```cpp\nint a{ 5 };\n```\n<details>\n<summary>Trace</summary>\n\n' +
        `<!-- <visualization ${flag}> -->\n<!-- </visualization> -->\n\n</details>\n`;
      const result = scanDocument(text);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.tags[0].flags, [flag]);
    }
  });

  test('the_playground_url_keeps_every_flag_and_no_flag_takes_a_reserved_name', () => {
    for (const flag of PLAYGROUND_FLAG_NAMES) {
      assert.ok(!RESERVED_PARAMS.includes(flag), flag);
      const template = TEMPLATE_NAMES.find(t => flagsOf(t).includes(flag))!;
      const params = new URLSearchParams();
      writeState(params, { source: 'int a{ 1 };', template, flags: { [flag]: true } });
      assert.equal(params.get(flag), '1');
      assert.deepEqual(readState(params), { source: 'int a{ 1 };', template, flags: { [flag]: true } });
    }
  });

  test('the_playground_reads_links_from_before_the_shared_template_names', () => {
    const params = new URLSearchParams({ mode: 'trace', code: 'int a{ 1 };' });
    assert.equal(readState(params).template, 'expression-timeline');
    assert.equal(readState(new URLSearchParams({ mode: 'layout' })).template, 'layout');
  });

  test('discover_tags_non_compiling_examples_with_decoy_and_skips_compiling_ones', () => {
    const repo = mkdtempSync(join(tmpdir(), 'discover-decoy-'));
    try {
      writeFileSync(
        join(repo, 'course-publishing.json'),
        JSON.stringify({ visualizations: { roots: ['labs'] } })
      );
      mkdirSync(join(repo, 'labs'));
      const lesson = join(repo, 'labs', 'a.md');
      writeFileSync(
        lesson,
        '### 1. Bad\n\n```cpp\nconst int a = 1;\na = 2;\n```\n\n' +
          '### 2. Good\n\n```cpp\nint a = 1;\nint b = a;\n```\n'
      );
      assert.throws(
        () => discover(repo, { tag: ['labs/a.md:10'], flags: { decoy: true } }),
        /do not compile/
      );
      const report = discover(repo, { tag: ['labs/a.md:3'], flags: { decoy: true } });
      assert.deepEqual(
        report.selected.map(c => `${c.path}:${c.line}`),
        ['labs/a.md:3']
      );
      assert.deepEqual(
        report.skipped.map(c => `${c.path}:${c.line}`),
        ['labs/a.md:10']
      );
      assert.match(readFileSync(lesson, 'utf8'), /<!-- <visualization decoy> -->/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test('decoy_unsupported_rejects_ill_formed_snippets_even_when_needs_flag_or_preprocessor_fails', () => {
    // NeedsFlag with causeName 'IllFormed' (type mismatch that --types would display)
    assert.throws(
      () => traceNatively('int x = 1;\nint* p = x;', { template: 'expression-timeline', flags: { decoy: true, unsupported: true } }),
      /drop unsupported/
    );
    // SourceFile rejects backslash line-splice before tracing, and the snippet is also ill-formed
    assert.throws(
      () => traceNatively('int x = \\\n;', { template: 'expression-timeline', flags: { decoy: true, unsupported: true } }),
      /drop unsupported/
    );
    // Valid C++ outside the tracer subset succeeds as an unsupported decoy
    const ok = traceNatively('int s = 0;\nfor (int i = 0; i < 3; i++) s += i;', { template: 'expression-timeline', flags: { decoy: true, unsupported: true } });
    assert.equal(ok.kind, 'decoy');
    assert.equal(ok.reason, 'unsupported');
    // Valid C++ using std::array + backslash splice (hits assertCompiles raw fallback) succeeds
    const withArray = traceNatively('std::array<int, 2> a = {1, \\\n2};', {
      template: 'expression-timeline',
      flags: { decoy: true, unsupported: true },
    });
    assert.equal(withArray.kind, 'decoy');
    assert.equal(withArray.reason, 'unsupported');
    // Plain decoy also falls back to raw compile check when SourceFile rejects a construct
    const badSplice = traceNatively('int x = \\\n;', {
      template: 'expression-timeline',
      flags: { decoy: true },
    });
    assert.equal(badSplice.kind, 'decoy');
    assert.equal(badSplice.reason, 'ill-formed');
    // Caller accept() rejections (e.g. too many variables) are accepted as decoy unsupported
    const rejectedByAccept = traceNatively(
      'int a = 1;\nint b = a;\nint c = b;\nint d = c;\nint e = d;\nint f = e;',
      { template: 'expression-timeline', flags: { decoy: true, unsupported: true } },
      {
        accept: traced => {
          if (traced.variables.length > 5) throw new Unsupported('too many variables');
        },
      }
    );
    assert.equal(rejectedByAccept.kind, 'decoy');
    assert.equal(rejectedByAccept.reason, 'unsupported');
    assert.match(rejectedByAccept.diagnostic, /too many variables/);
  });

  test('a_preset_link_brings_its_flags_unless_the_link_says_otherwise', () => {
    const preset = PRESETS.find(p => Object.keys(p.settings.flags).length > 0)!;
    const [flag] = Object.keys(preset.settings.flags);
    assert.deepEqual(readState(new URLSearchParams({ preset: preset.id })).flags, preset.settings.flags);
    assert.deepEqual(readState(new URLSearchParams({ preset: preset.id, [flag]: '0' })).flags, {});
  });

  test('russian_discovery_uses_shared_execution_trace_summary_for_real_and_decoy_tags', () => {
    const repo = mkdtempSync(join(tmpdir(), 'discover-ru-'));
    try {
      writeFileSync(
        join(repo, 'course-publishing.json'),
        JSON.stringify({
          languages: [{ code: 'ru', root: 'ru' }],
          visualizations: { roots: ['ru/labs'] },
        })
      );
      mkdirSync(join(repo, 'ru/labs'), { recursive: true });
      const lesson = join(repo, 'ru/labs', 'a.md');
      writeFileSync(
        lesson,
        '### 1. Bad\n\n```cpp\nconst int a = 1;\na = 2;\n```\n\n' +
          '### 2. Good\n\n```cpp\nint a = 1;\nint b = a;\n```\n'
      );
      // Tag bottom-up so the earlier line number stays unchanged.
      discover(repo, { tag: ['ru/labs/a.md:10'] });
      discover(repo, { tag: ['ru/labs/a.md:3'], flags: { decoy: true } });
      const updated = readFileSync(lesson, 'utf8');
      assert.equal(updated.match(/<summary>Выполнение по шагам<\/summary>/g)?.length, 2);
      assert.match(updated, /<!-- <visualization decoy> -->/);
      assert.match(updated, /<!-- <visualization> -->/);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test('generate_cli_enforces_decoy_and_decoy_unsupported_semantics', () => {
    const directory = mkdtempSync(join(tmpdir(), 'decoy-cli-'));
    try {
      const badPath = join(directory, 'bad.cpp');
      writeFileSync(badPath, 'int x = 1;\nint* p = x;\n');
      const run = (args: string[]) => {
        let stdout = '';
        let stderr = '';
        const status = main(args, {
          stdout: { write: chunk => (stdout += chunk) },
          stderr: { write: chunk => (stderr += chunk) },
        });
        return { status, stdout, stderr };
      };
      // Non-compiling snippet with --decoy --unsupported must fail cleanly.
      const rejected = run(['trace', '--source', badPath, '--decoy', '--unsupported']);
      assert.equal(rejected.status, 1);
      assert.match(rejected.stderr, /drop unsupported/);

      // Plain --decoy on the same snippet succeeds with reason 'ill-formed'.
      const illFormed = run(['trace', '--source', badPath, '--decoy']);
      assert.equal(illFormed.status, 0, illFormed.stderr);
      const illData = JSON.parse(illFormed.stdout) as { kind: string; reason?: string };
      assert.equal(illData.kind, 'decoy');
      assert.equal(illData.reason, 'ill-formed');

      // Valid C++ rejected by applicable() (>5 variables) succeeds under --decoy --unsupported.
      const crowdedPath = join(directory, 'crowded.cpp');
      writeFileSync(
        crowdedPath,
        'int a = 1;\nint b = a;\nint c = b;\nint d = c;\nint e = d;\nint f = e;\n'
      );
      const unsupported = run(['trace', '--source', crowdedPath, '--decoy', '--unsupported']);
      assert.equal(unsupported.status, 0, unsupported.stderr);
      const unsupData = JSON.parse(unsupported.stdout) as { kind: string; reason?: string; diagnostic: string };
      assert.equal(unsupData.kind, 'decoy');
      assert.equal(unsupData.reason, 'unsupported');
      assert.match(unsupData.diagnostic, /at most 5 variables/);

      // C++14 digit separators in a program with `main()` must not hide `main` in raw compile fallback.
      const digitSepPath = join(directory, 'digit-sep.cpp');
      writeFileSync(digitSepPath, "int n = 1'000;\nint main() {\n    int caf\u00e9 = 2'000;\n    return n + caf\u00e9;\n}\n");
      const digitSep = run(['trace', '--source', digitSepPath, '--decoy', '--unsupported']);
      assert.equal(digitSep.status, 0, digitSep.stderr);
      const digitSepData = JSON.parse(digitSep.stdout) as { kind: string; reason?: string };
      assert.equal(digitSepData.kind, 'decoy');
      assert.equal(digitSepData.reason, 'unsupported');

      // `auto main(` inside a comment must not prevent wrapping a valid fragment.
      const commentMainPath = join(directory, 'comment-main.cpp');
      writeFileSync(commentMainPath, '// auto main(\nint x = 1;\\\nx = 2;\n');
      const commentMain = run(['trace', '--source', commentMainPath, '--decoy', '--unsupported']);
      assert.equal(commentMain.status, 0, commentMain.stderr);
      const commentMainData = JSON.parse(commentMain.stdout) as { kind: string; reason?: string };
      assert.equal(commentMainData.kind, 'decoy');
      assert.equal(commentMainData.reason, 'unsupported');

      // `#include` directives in a fragment rejected by SourceFile must be hoisted out of `main()`.
      const includeMacroPath = join(directory, 'include-macro.cpp');
      writeFileSync(includeMacroPath, '#include <vector>\n#define N 3\nstd::vector<int> v(N);\n');
      const includeMacro = run(['trace', '--source', includeMacroPath, '--decoy', '--unsupported']);
      assert.equal(includeMacro.status, 0, includeMacro.stderr);
      const includeMacroData = JSON.parse(includeMacro.stdout) as { kind: string; reason?: string };
      assert.equal(includeMacroData.kind, 'decoy');
      assert.equal(includeMacroData.reason, 'unsupported');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
