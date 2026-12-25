// Tests for WASI shim, Cache API WASM loader, presets, and Clang WASM trace/layout parity.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_CACHE_NAME,
  clearWasmCache,
  hasCachedWasm,
  isValidWasmBytes,
  loadWasmModule,
} from '../src/browser/cache.ts';
import { PRESETS } from '../src/browser/playground.ts';
import { WasiExit, runWasiModule } from '../src/browser/wasi.ts';
import { createWasmClangFrontend, traceWithWasmModule } from '../src/browser/wasm_frontend.ts';
import { Unsupported } from '../src/core/errors.ts';
import { dumpsSorted } from '../src/core/json_format.ts';
import { traceSnippet } from '../src/core/snippet.ts';
import { mainAst } from '../src/core/source.ts';
import { validate } from '../src/core/trace_format.ts';
import { traceWithFrontend } from '../src/core/tracing.ts';
import { createClangFrontend } from '../src/node/toolchain.ts';
import * as nodeTracing from '../src/node/tracing.ts';

const EXECUTION = { template: 'expression-timeline', flags: {} } as const;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WASM_PATH = process.env.CLANG_TRACE_WASM || resolve(ROOT, 'player/clang-trace-frontend.wasm');

// Minimal valid WASM module: magic + version (8 bytes) — compiles to an empty module.
const TINY_VALID_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

class MemoryCache {
  private entries = new Map<string, Response>();

  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const key = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
    const hit = this.entries.get(key);
    return hit ? hit.clone() : undefined;
  }

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    const key = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
    this.entries.set(key, response.clone());
  }

  async delete(request: RequestInfo | URL): Promise<boolean> {
    const key = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
    return this.entries.delete(key);
  }
}

class MemoryCacheStorage {
  private caches = new Map<string, MemoryCache>();

  async open(cacheName: string): Promise<Cache> {
    let cache = this.caches.get(cacheName);
    if (!cache) {
      cache = new MemoryCache();
      this.caches.set(cacheName, cache);
    }
    return cache as unknown as Cache;
  }

  async delete(cacheName: string): Promise<boolean> {
    return this.caches.delete(cacheName);
  }

  async keys(): Promise<string[]> {
    return [...this.caches.keys()];
  }
}

describe('WasiAndCacheTests', () => {
  test('isValidWasmBytes checks header magic and minimum length', () => {
    assert.equal(isValidWasmBytes(TINY_VALID_WASM), true);
    assert.equal(isValidWasmBytes(new Uint8Array([0x00, 0x61, 0x73, 0x6d])), false);
    assert.equal(isValidWasmBytes(new Uint8Array([0x3c, 0x21, 0x64, 0x6f, 0x63, 0x74, 0x79, 0x70])), false);
  });

  test('WasiExit carries exit code', () => {
    const err = new WasiExit(42);
    assert.equal(err.code, 42);
    assert.match(err.message, /42/);
  });

  test('runWasiModule handles empty module with _start export', async () => {
    const module = await WebAssembly.compile(TINY_VALID_WASM);
    // Tiny module has no _start or memory; verify Proxy + WasiResult structure via real compile?
    // Build a 1-export module that imports nothing: actually TINY_VALID_WASM has no _start,
    // so runWasiModule cleanly throws TypeError when invoking missing _start, or let's verify Proxy.
    assert.throws(() => runWasiModule(module, { args: ['prog'] }), TypeError);
  });

  test('loadWasmModule caches valid binary, reports streaming progress, and hits cache on reload', async () => {
    const storage = new MemoryCacheStorage() as unknown as CacheStorage;
    const wasmUrl = 'https://example.test/assets/clang.wasm';
    let fetchCount = 0;

    const streamingFetch = (async () => {
      fetchCount++;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(TINY_VALID_WASM.slice(0, 4));
          controller.enqueue(TINY_VALID_WASM.slice(4));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/wasm',
          'Content-Length': String(TINY_VALID_WASM.byteLength),
        },
      });
    }) as unknown as typeof fetch;

    const phases1: string[] = [];
    const first = await loadWasmModule(wasmUrl, {
      cacheName: DEFAULT_CACHE_NAME,
      cachesImpl: storage,
      fetchImpl: streamingFetch,
      onProgress: p => phases1.push(p.phase),
    });

    assert.equal(fetchCount, 1);
    assert.equal(first.fromCache, false);
    assert.equal(first.byteLength, TINY_VALID_WASM.byteLength);
    assert.ok(first.module instanceof WebAssembly.Module);
    assert.ok(phases1.includes('checking-cache'));
    assert.ok(phases1.includes('downloading'));
    assert.ok(phases1.includes('compiling'));
    assert.equal(phases1.at(-1), 'ready');

    assert.equal(await hasCachedWasm(wasmUrl, { cachesImpl: storage }), true);

    const phases2: string[] = [];
    const second = await loadWasmModule(wasmUrl, {
      cachesImpl: storage,
      fetchImpl: streamingFetch,
      onProgress: p => phases2.push(p.phase),
    });
    assert.equal(fetchCount, 1, 'second load must be served from Cache API without fetch');
    assert.equal(second.fromCache, true);
    assert.equal(phases2.includes('downloading'), false);

    assert.equal(await clearWasmCache({ cachesImpl: storage }), true);
    assert.equal(await hasCachedWasm(wasmUrl, { cachesImpl: storage }), false);
  });

  test('loadWasmModule deletes the caches of earlier binaries', async () => {
    const storage = new MemoryCacheStorage() as unknown as CacheStorage;
    await storage.open('clang-trace-frontend-v1');
    await storage.open('clang-trace-frontend-v999');
    await storage.open('another-cache');
    const fetchImpl = (async () => new Response(TINY_VALID_WASM, { status: 200 })) as unknown as typeof fetch;
    await loadWasmModule('https://example.test/clang.wasm', { cachesImpl: storage, fetchImpl });
    assert.deepEqual((await storage.keys()).sort(), ['another-cache', DEFAULT_CACHE_NAME, 'clang-trace-frontend-v999']);
  });

  test('loadWasmModule keeps earlier caches when fetch or compilation fails', async () => {
    const storage = new MemoryCacheStorage() as unknown as CacheStorage;
    await storage.open('clang-trace-frontend-v1');
    const failingFetch = (async () => new Response('missing', { status: 404 })) as unknown as typeof fetch;
    await assert.rejects(
      () => loadWasmModule('https://example.test/fail.wasm', { cachesImpl: storage, fetchImpl: failingFetch }),
      /404/
    );
    assert.ok((await storage.keys()).includes('clang-trace-frontend-v1'));

    const corruptWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0xff]);
    const badCompileFetch = (async () => new Response(corruptWasm, { status: 200 })) as unknown as typeof fetch;
    await assert.rejects(() =>
      loadWasmModule('https://example.test/corrupt.wasm', { cachesImpl: storage, fetchImpl: badCompileFetch })
    );
    assert.ok((await storage.keys()).includes('clang-trace-frontend-v1'));
  });

  test('loadWasmModule deduplicates concurrent loads and evicts corrupt cache entries', async () => {
    const storage = new MemoryCacheStorage() as unknown as CacheStorage;
    const wasmUrl = 'https://example.test/assets/clang-concurrent.wasm';
    const cache = await storage.open(DEFAULT_CACHE_NAME);
    await cache.put(wasmUrl, new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])));

    let fetchCount = 0;
    const fetchImpl = (async () => {
      fetchCount++;
      await new Promise(resolve => setTimeout(resolve, 15));
      return new Response(TINY_VALID_WASM, { status: 200 });
    }) as unknown as typeof fetch;

    const [a, b] = await Promise.all([
      loadWasmModule(wasmUrl, { cachesImpl: storage, fetchImpl }),
      loadWasmModule(wasmUrl, { cachesImpl: storage, fetchImpl }),
    ]);

    assert.equal(fetchCount, 1, 'concurrent callers share one fetch');
    assert.equal(a.fromCache, false, 'corrupt cache entry was evicted and refetched');
    assert.equal(b.module, a.module);
  });

  test('loadWasmModule rejects non-WASM responses cleanly', async () => {
    const storage = new MemoryCacheStorage() as unknown as CacheStorage;
    const htmlFetch = (async () =>
      new Response('<!doctype html><html>404</html>', { status: 200 })) as unknown as typeof fetch;

    await assert.rejects(
      () => loadWasmModule('https://example.test/bad.wasm', { cachesImpl: storage, fetchImpl: htmlFetch }),
      /Invalid WASM binary/
    );
  });

  test('all playground presets validate against native Clang toolchain', () => {
    for (const preset of PRESETS) {
      validate(nodeTracing.traceNatively(preset.source, preset.settings));
    }
  });
});

describe('ClangWasmParityTests', { skip: !existsSync(WASM_PATH) }, () => {
  let wasmModule: WebAssembly.Module;

  test('compiles clang-trace-frontend.wasm and matches native Clang byte-for-byte', async () => {
    const wasmBytes = readFileSync(WASM_PATH);
    wasmModule = await WebAssembly.compile(wasmBytes);
    const wasmFrontend = createWasmClangFrontend(wasmModule);
    const nativeFrontend = createClangFrontend();

    for (const preset of PRESETS) {
      const wasmOut = traceWithWasmModule(preset.source, wasmModule, preset.settings);
      const nativeOut = traceSnippet(preset.source, preset.settings, {
        frontend: nativeFrontend,
      });
      assert.equal(dumpsSorted(wasmOut), dumpsSorted(nativeOut), `parity for ${preset.id}`);
    }

    const moreTraces = [
      'std::array a{1, 2}; auto& ref=a; auto p{&ref}; (*p)[1]=8;',
      'std::array<std::array<int, 2>, 2> a{std::array{1, 2}, {3}}; auto& r=a[1]; r[0]=7;',
      'struct A { int i; }; std::array<A, 2> a{}; a[0]=A{4}; auto p=a.data(); p->i=7;',
      'struct S { std::array<int*, 2> f; }; int n{1}; S s{{&n}}; auto p=s.f.data(); **p=7;',
      'size_t a[3]{1, 2}; auto p=a; *a=7; a[2]=*p + sizeof(a);',
      'struct A { int i; }; A a[2]; a[1]=A{4}; int* p[]{&a[1].i}; *p[0]=7;',
      'struct S { uint8_t n; int a[2]; }; S s{ 1 }; S* p=&s; p->a[1]=7; int* q=p->a; *q=3;',
      'void set(int p[]) { *p = 3; }\nint main() { int a[2]{}; set(a); }',
      'int a{}; std::cout << a;',
      'struct A { int f1; int f2; }; A a{ 1, 2 }; A b = A{ .f2 = 5 }; b = a;',
      'int x{ 0 }; int* px{ &x }; int* py{ px }; *px = 1; std::cout << *py;',
      '%:include /* C header */ <stdint.h>\rint32_t a{2}; int b=sizeof(R"(two  words)") + a;',
      'float f = 0.1f; double d = 0.1 + 0.2; float neg = -0.0f;',
      'int n=3; void* p=&n; int* q=static_cast<int*>(p); *q += 2;',
      'struct P { int x; }; P s{ 5 }; P* p{ &s }; p->x -= 2; short c = 1; c += 1; double d = 1; d *= c;',
      'int a = 5; int b = ~a & 12 | 1 << 4 ^ 3; a <<= b & 3; b = -b >> 1; uint8_t c = 200; c |= 7;',
      'struct data { int x; };\nint main() {\n    data v{1};\n    v.x = v.x + 2;\n}',
      '#include <iostream>\n#include <array>\nint n = 1;\nstd::array a{n, 2};\n#include <cstdint>\nn += a[1];',
      '#if defined(COURSE_VIRTUAL_ARRAY_H)\nint n = 1;\n#else\nint n = 2;\n#endif\nstd::array a{n};',
      'std::byte a{ 5 }; std::byte b = std::byte{ 7 }; int n = std::to_integer<int>(b); int sz = sizeof(std::byte);',
      'struct Box { std::byte tag; std::array<std::byte, 2> buf; }; Box box{ std::byte{ 1 }, { std::byte{ 2 } } };',
      'struct P { int x; int y; }; P a{1, 2}; a = P{3, 4}; P b{}; b = {5, 6}; int c = a.x;',
      'std::array<int, 2> a{}; a = {1, 2}; std::array<int, 8> b{}; b[0] = 1;',
    ];
    for (const source of moreTraces) {
      assert.equal(
        dumpsSorted(traceWithWasmModule(source, wasmModule, EXECUTION)),
        dumpsSorted(traceWithFrontend(source, { frontend: nativeFrontend }))
      );
    }

    const punning = { template: 'expression-timeline', flags: { punning: true } } as const;
    for (const source of [
      'int a;\nint b = a;\nstd::cout << b << std::endl;',
      'int a{ 261 };\nstd::byte* p = reinterpret_cast<std::byte*>(&a);\nstd::byte low = *p;\n*p = std::byte{ 9 };',
    ]) {
      assert.equal(
        dumpsSorted(traceWithWasmModule(source, wasmModule, punning)),
        dumpsSorted(traceSnippet(source, punning, { frontend: nativeFrontend }))
      );
    }

    const typed = { template: 'expression-timeline', flags: { types: true } } as const;
    // Both frontends include <array> in one line, so `__LINE__` picks the same branch.
    const lines = '#if __LINE__ == 6\nint x=1;\n#else\nint y=2;\n#endif\nint* array = 42;';
    const typedTraces = [
      'float f=0.5f; std::cout << f;',
      'short n=7; std::cout << n;',
      lines,
      'std::array<uint8_t, 2> a{ 1, 2 }; auto& r = a[0]; auto p = a.data(); *p = 5; a[1] += r;',
      'std::array<std::array<uint8_t, 2>, 2> m{}; auto& row = m[1]; row[0] = m[0][1] + 1;',
      'uint8_t b = 1; std::array d{ b, b }; auto x = d[0]; int* p = d[1];',
      'std::array<uint32_t, 2> v{ 1, 2 }; auto s = v[0] + v[1]; auto t = v[1] << 1;',
      'struct S { std::array<uint16_t, 2> f; }; S s{ { 2, 3 } }; s.f[1] = 4; s.f = { 5 };',
    ];
    for (const source of typedTraces) {
      assert.deepEqual(
        traceWithWasmModule(source, wasmModule, typed),
        traceSnippet(source, typed, { frontend: nativeFrontend })
      );
    }

    const layout = { template: 'layout', flags: {} } as const;
    for (const source of [
      '#include <cstddef>\nstruct S { int a; int b; }; int main() { return offsetof(S, b); }',
      '#include <array>\nstruct A { std::array<int, 4> f1; int* f2; };',
      'struct B { std::byte tag; std::byte buf[3]; int vals[2]; };',
    ]) {
      assert.deepEqual(
        traceWithWasmModule(source, wasmModule, layout),
        traceSnippet(source, layout, { frontend: nativeFrontend })
      );
    }

    const badSnippets = [
      'int a = ;',
      'struct Empty {};',
      'int x = 1; while (x > 0) { x = 0; }',
      'int* p = new int{ 1 };',
    ];
    for (const bad of badSnippets) {
      assert.throws(() => traceWithWasmModule(bad, wasmModule, EXECUTION), Unsupported);
    }
    assert.throws(() => mainAst(wasmFrontend, 'int main() { unknown_sym; }'), Unsupported);
  });
});
