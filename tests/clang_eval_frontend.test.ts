// Tests for single-parse AST evaluation and layout extraction in wasm/clang-trace-frontend.cpp.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { tool } from '../src/node/toolchain.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function findNixStoreDir(pattern: string): string | null {
  if (!existsSync('/nix/store')) return null;
  const match = readdirSync('/nix/store').find(
    entry => entry.includes(pattern) && !entry.endsWith('.drv')
  );
  return match ? join('/nix/store', match) : null;
}

interface NativeClangLibs {
  clangDev: string;
  llvmDev: string;
  clangLib: string;
  llvmLib: string;
}

function findNativeClangLibs(): NativeClangLibs | null {
  const clangDev = process.env.CLANG_DEV_DIR || findNixStoreDir('clang-21.1.8-dev');
  const llvmDev = process.env.LLVM_DEV_DIR || findNixStoreDir('llvm-21.1.8-dev');
  const clangLibDir = process.env.CLANG_LIB_DIR || findNixStoreDir('clang-21.1.8-lib');
  const llvmLibDir = process.env.LLVM_LIB_DIR || findNixStoreDir('llvm-21.1.8-lib');
  if (!clangDev || !llvmDev || !clangLibDir || !llvmLibDir) return null;
  const clangLib = existsSync(join(clangLibDir, 'lib')) ? join(clangLibDir, 'lib') : clangLibDir;
  const llvmLib = existsSync(join(llvmLibDir, 'lib')) ? join(llvmLibDir, 'lib') : llvmLibDir;
  if (!existsSync(join(clangDev, 'include/clang/Frontend/CompilerInstance.h'))) return null;
  if (!existsSync(join(clangLib, 'libclang-cpp.so'))) return null;
  return { clangDev, llvmDev, clangLib, llvmLib };
}

interface EvalNote {
  message: string;
  file?: string;
  line?: number;
  col?: number;
}

interface EvalResult {
  hasMain: boolean;
  helperFunctions: number;
  layouts: Array<{
    name: string;
    size: number;
    align: number;
    fields: Array<{ name: string; offset: number; size: number; align: number; type: string; canonical: string }>;
  }>;
  localLayouts?: EvalResult['layouts'];
  wholeMainOk?: boolean;
  wholeMainNotes?: EvalNote[];
  statements?: Array<{
    index: number;
    ok: boolean;
    returned?: boolean;
    returnValue?: { kind: string; value?: string };
    vars?: Record<string, any>;
    notes?: EvalNote[];
  }>;
  evalUs?: number;
}

const LIBS = findNativeClangLibs();
const REQUIRE_FRONTEND = Boolean(process.env.REQUIRE_CLANG_FRONTEND);

describe(
  'ClangTraceFrontendCourseEvalTests',
  { skip: !LIBS && !REQUIRE_FRONTEND && 'Clang dev headers/libs not installed' },
  () => {
  let tempDir: string;
  let binary: string;

  before(() => {
    assert.ok(LIBS, 'REQUIRE_CLANG_FRONTEND is set but Clang/LLVM dev headers/libs were not found');
    tempDir = mkdtempSync(join(tmpdir(), 'clang-trace-frontend-'));
    binary = join(tempDir, 'clang-trace-frontend');
    const clangxx = tool('CLANGXX', 'clang++');
    const build = spawnSync(
      clangxx,
      [
        '-std=c++17',
        '-O2',
        '-DNDEBUG',
        '-fno-exceptions',
        '-fno-rtti',
        `-I${LIBS!.clangDev}/include`,
        `-I${LIBS!.llvmDev}/include`,
        join(ROOT, 'wasm/clang-trace-frontend.cpp'),
        `-L${LIBS!.clangLib}`,
        `-L${LIBS!.llvmLib}`,
        `-Wl,-rpath,${LIBS!.clangLib}`,
        `-Wl,-rpath,${LIBS!.llvmLib}`,
        '-lclang-cpp',
        '-lLLVM',
        '-o',
        binary,
      ],
      { encoding: 'utf8', timeout: 60_000 }
    );
    assert.equal(build.status, 0, `native compile failed:\n${build.stderr}`);
  });

  after(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  function runEval(source: string, perStmt = true): EvalResult {
    const res = spawnSync(
      binary,
      ['-std=c++2c', '-Xclang', perStmt ? '-course-eval-per-stmt' : '-course-eval', '-'],
      { input: source, encoding: 'utf8', timeout: 10_000 }
    );
    assert.equal(res.status, 0, `frontend failed:\n${res.stderr}`);
    return JSON.parse(res.stdout) as EvalResult;
  }

  test('evaluates arithmetic, compound assignment, exact float bits, and std::cout in a single parse', () => {
    const out = runEval(`#include <iostream>
#include <cstdint>
int main() {
  int a = 5;
  a += 3;
  float f = 0.1f + 0.2f;
  std::cout << a << '\\n' << std::endl;
  return 0;
}
`);
    assert.equal(out.wholeMainOk, true);
    assert.equal(out.statements?.length, 5);
    assert.equal(out.statements?.[0].vars?.a.value, '5');
    assert.equal(out.statements?.[1].vars?.a.value, '8');
    assert.equal(out.statements?.[2].vars?.f.bitsHex, '3E99999A');
    assert.equal(out.statements?.[3].ok, true);
    assert.equal(out.statements?.[4].returned, true);
    assert.equal(out.statements?.[4].returnValue?.value, '0');
  });

  test('extracts exact ASTRecordLayout and resolves pointers, references, void* cast-back, and pointer-bearing structs', () => {
    const out = runEval(`#include <cstdint>
struct Point { uint8_t tag; int x; int y; };
struct Holder { int* p; int v; };
int main() {
  Point pt{ 1, 10, 20 };
  int& rx = pt.x;
  rx = 42;
  void* vpObj = &pt;
  void* vpField = &pt.x;
  int* ip = static_cast<int*>(vpField);
  *ip += 5;
  Holder h{ &pt.y, 7 };
  *h.p = 99;
}
`);
    assert.equal(out.wholeMainOk, true);
    assert.equal(out.layouts.length, 2);
    assert.deepEqual(
      out.layouts[0],
      {
        name: 'Point',
        size: 12,
        align: 4,
        fields: [
          { name: 'tag', type: 'uint8_t', canonical: 'unsigned char', offset: 0, size: 1, align: 1 },
          { name: 'x', type: 'int', canonical: 'int', offset: 4, size: 4, align: 4 },
          { name: 'y', type: 'int', canonical: 'int', offset: 8, size: 4, align: 4 },
        ],
      }
    );
    const last = out.statements?.at(-1)?.vars;
    assert.equal(last?.pt.fields.x.value, '47');
    assert.equal(last?.pt.fields.y.value, '99');
    assert.equal(last?.rx.target, 'pt.x');
    assert.equal(last?.vpObj.target, 'pt');
    assert.equal(last?.vpField.target, 'pt.x');
    assert.equal(last?.h.fields.p.target, 'pt.y');
    assert.equal(last?.h.fields.v.value, '7');
  });

  test('evaluates helper functions, std::array, C arrays, and one-past-the-end pointers', () => {
    const out = runEval(`#include <array>
void bump(int& v, int delta) { v += delta; }
int main() {
  std::array<int, 3> a{ 1, 2, 3 };
  bump(a[1], 10);
  int* end = a.data() + 3;
  int c[2]{ 4, 5 };
  int* cp = c;
}
`);
    assert.equal(out.wholeMainOk, true);
    assert.equal(out.helperFunctions, 1);
    const last = out.statements?.at(-1)?.vars;
    assert.equal(last?.a.fields.elements.elements[1].value, '12');
    assert.equal(last?.end.onePastEnd, true);
    assert.equal(last?.end.target, 'a.[3] (one-past-end)');
    assert.equal(last?.cp.target, 'c.[0]');
  });

  test('diagnoses UB and constexpr boundaries precisely', () => {
    const overflow = runEval('int main() { int a = 2147483647; int b = a + 1; }\n');
    assert.equal(overflow.wholeMainOk, false);
    assert.match(overflow.wholeMainNotes?.[0].message ?? '', /outside the range of representable values/);

    const divZero = runEval('int main() { int a = 1; int b = a / 0; }\n');
    assert.equal(divZero.wholeMainOk, false);
    assert.match(divZero.wholeMainNotes?.[0].message ?? '', /division by zero/);

    const pun = runEval('#include <cstdint>\nint main() { int a = 261; uint8_t* p = reinterpret_cast<uint8_t*>(&a); uint8_t x = *p; }\n');
    assert.equal(pun.wholeMainOk, false);
    assert.match(pun.wholeMainNotes?.[0].message ?? '', /reinterpret_cast is not allowed/);

    const uninit = runEval('int main() { int a; int b = a; }\n');
    assert.equal(uninit.wholeMainOk, false);
    assert.match(uninit.wholeMainNotes?.[0].message ?? '', /uninitialized/);
  });

  test('handles early returns, truncated arrays, and self-referential reference members safely', () => {
    const condRet = runEval('int main() { int a = 1; if (a) return 7; a = 99; }\n');
    assert.equal(condRet.wholeMainOk, true);
    assert.equal(condRet.statements?.length, 2);
    assert.equal(condRet.statements?.[0].vars?.a.value, '1');
    assert.equal(condRet.statements?.[1].returned, true);
    assert.equal(condRet.statements?.[1].returnValue?.value, '7');

    const topRet = runEval('int main() { int a = 1; return 0; a = 2; }\n');
    assert.equal(topRet.wholeMainOk, true);
    assert.equal(topRet.statements?.length, 2);
    assert.equal(topRet.statements?.[1].returned, true);
    assert.equal(topRet.statements?.[1].returnValue?.value, '0');

    const bigArr = runEval('#include <array>\nint main() { int c[65]{}; std::array<int, 65> s{}; }\n');
    assert.equal(bigArr.wholeMainOk, true);
    const last = bigArr.statements?.at(-1)?.vars;
    assert.equal(last?.c.length, 65);
    assert.equal(last?.c.truncated, true);
    assert.equal(last?.c.elements.length, 64);
    assert.equal(last?.s.fields.elements.length, 65);
    assert.equal(last?.s.fields.elements.truncated, true);
    assert.equal(last?.s.fields.elements.elements.length, 64);

    const selfRef = runEval('struct Node { Node& self; int x; };\nint main() { Node n{ n, 3 }; }\n');
    assert.equal(selfRef.wholeMainOk, true);
    assert.equal(selfRef.statements?.[0].vars?.n.fields.x.value, '3');
    assert.equal(selfRef.statements?.[0].vars?.n.fields.self.target, 'n');
  });

  test('non-eval syntax mode keeps std::cout non-constexpr for standard C++20 parity', () => {
    const res = spawnSync(
      binary,
      ['-std=c++20', '-Xclang', '-ast-dump=json', '-Xclang', '-ast-dump-filter=f', '-'],
      {
        input: '#include <iostream>\nconstexpr int f() { std::cout << 1; return 0; }\nconstexpr int x = f();\n',
        encoding: 'utf8',
      }
    );
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /non-constexpr/);
  });
});
