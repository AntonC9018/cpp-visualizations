// Launch the pinned native Clang and translate its output into trace data.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync, constants, existsSync, linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import {
  STANDARD_FLAGS, Unsupported, illFormed, type AstNode, type CompilerFrontend, type Macros, type Standard,
} from '../core/errors.ts';
import { extractEnumConstantSizes } from '../core/records.ts';
import {
  HEADERS, type TokenizedSource, definedMacros, includesOnlyStandardHeaders, memo, parseAstDump,
  readTokens, stripTokenDump,
} from '../core/source.ts';

export { Unsupported };

export interface CommandResult {
  returncode: number;
  stdout: string;
  stderr: string;
}

export function run(
  command: string[],
  { timeout = 30_000 }: { timeout?: number } = {}
): CommandResult {
  const [file, ...args] = command;
  const result = spawnSync(file, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw new Unsupported(`tool execution failed: ${result.error.message}`);
  }
  return {
    returncode: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function which(executable: string): string | null {
  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, executable);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue searching PATH
    }
  }
  return null;
}

export function hasTool(env: string, executable: string): boolean {
  return Boolean(process.env[env] || which(executable));
}

export function tool(env: string, executable: string): string {
  const selected = process.env[env] || which(executable);
  if (!selected) {
    throw new Unsupported(`${executable} is required (set ${env})`);
  }
  return selected;
}

function withDirectory<T>(directory: string | undefined, fn: (dir: string) => T): T {
  if (directory !== undefined) {
    return fn(directory);
  }
  const temp = mkdtempSync(join(tmpdir(), 'clang-'));
  try {
    return fn(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const HEADER_SEARCH_ENV = ['CPATH', 'CPLUS_INCLUDE_PATH', 'C_INCLUDE_PATH', 'OBJC_INCLUDE_PATH'] as const;
const HEADER_ENV = [...HEADER_SEARCH_ENV, 'SDKROOT', 'SYSROOT'] as const;

function headerEnv(): string {
  return HEADER_ENV.map(name => process.env[name] ?? '').join('\0');
}

function customHeaderDirs(): string[] {
  const dirs: string[] = [];
  for (const name of HEADER_SEARCH_ENV) {
    for (const entry of (process.env[name] ?? '').split(delimiter)) {
      if (entry) dirs.push(entry);
    }
  }
  return dirs;
}

function pathStamp(paths: string[]): string | null {
  try {
    return paths
      .map(path => {
        const stat = statSync(path, { bigint: true });
        return `${path}\0${stat.ino}:${stat.size}:${stat.mtimeNs}`;
      })
      .join('\n');
  } catch {
    return null;
  }
}

/** The pinned compiler's standard headers define the same macros for every frontend. */
const standardMacros = memo<Macros>(16);

// Standard header prefixes precompiled once per (compiler, standard, env) and shared across runs.
const PCH_PREFIXES = [HEADERS + '#include <array>\n', HEADERS] as const;
const PCH_ENV = [...HEADER_ENV, 'NIX_CFLAGS_COMPILE', 'NIX_CXXSTDLIB_COMPILE'] as const;
const pchCache = new Map<string, string | null>();

function resolvePch(standard: Standard, prefix: string): string | null {
  if (customHeaderDirs().length > 0) return null;
  const clangBin = tool('CLANGXX', 'clang++');
  const stamp = pathStamp([clangBin]) ?? '';
  const envValues = PCH_ENV.map(name => process.env[name] ?? '');
  const key = createHash('sha256')
    .update(JSON.stringify([clangBin, stamp, standard, STANDARD_FLAGS[standard], envValues, prefix]))
    .digest('hex')
    .slice(0, 24);
  const dir = join(tmpdir(), 'course-clang-pch');
  const headerPath = join(dir, `${key}.hpp`);
  const pchPath = join(dir, `${key}.pch`);
  const cached = pchCache.get(key);
  if (cached === null) return null;
  if (cached !== undefined && existsSync(cached) && existsSync(headerPath)) {
    return cached;
  }
  if (existsSync(pchPath) && existsSync(headerPath)) {
    pchCache.set(key, pchPath);
    return pchPath;
  }

  const nonce = `${process.pid}.${Math.random().toString(36).slice(2)}`;
  const tmpHeaderPath = join(dir, `${key}.${nonce}.hpp`);
  const tmpPchPath = join(dir, `${key}.${nonce}.pch`);
  try {
    mkdirSync(dir, { recursive: true });
    if (!existsSync(headerPath)) {
      // Write to a private temp file and publish with hard link so concurrent workers
      // never observe a partial header or bump the shared header's mtime.
      writeFileSync(tmpHeaderPath, prefix);
      try {
        linkSync(tmpHeaderPath, headerPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    const result = run([
      clangBin, ...STANDARD_FLAGS[standard], '-x', 'c++-header', '-fno-color-diagnostics',
      headerPath, '-o', tmpPchPath,
    ]);
    if (result.returncode !== 0) {
      pchCache.set(key, null);
      return null;
    }
    renameSync(tmpPchPath, pchPath);
    pchCache.set(key, pchPath);
    return pchPath;
  } catch {
    const recovered = existsSync(pchPath) && existsSync(headerPath) ? pchPath : null;
    pchCache.set(key, recovered);
    return recovered;
  } finally {
    rmSync(tmpHeaderPath, { force: true });
    rmSync(tmpPchPath, { force: true });
  }
}

function withStandardPch(
  program: string,
  args: string[],
  standard: Standard = 'c++20'
): { program: string; args: string[] } {
  for (const prefix of PCH_PREFIXES) {
    if (!program.startsWith(prefix)) continue;
    const pch = resolvePch(standard, prefix);
    if (!pch) break;
    return {
      program: prefix.replace(/[^\r\n]/g, ' ') + program.slice(prefix.length),
      args: ['-include-pch', pch, ...args],
    };
  }
  return { program, args };
}

export function createClangFrontend(directory?: string): CompilerFrontend {
  /**
   * Run Clang on `program` with the shared language options, checking its syntax unless `args`
   * name another action. The path names the program in diagnostics.
   */
  const clang = (program: string, args: string[], standard: Standard = 'c++20'): CommandResult & { path: string } =>
    withDirectory(directory, dir => {
      const path = join(dir, 'source.cpp');
      writeFileSync(path, program);
      const action = args.includes('-E') ? [] : ['-fsyntax-only'];
      const result = run([
        tool('CLANGXX', 'clang++'), ...STANDARD_FLAGS[standard], ...action, '-fno-color-diagnostics',
        ...args, path,
      ]);
      return { ...result, path };
    });
  // A program's tokens are read again for each check on the same snippet; invalidate if any
  // included header or header search environment changes between calls.
  interface CachedTokens {
    tokens: TokenizedSource;
    env: string;
    paths: string[];
    stamp: string | null;
  }
  const lexed = new Map<string, CachedTokens>();

  return {
    tokens(program, { ignoreExpansions = false } = {}) {
      const key = `${ignoreExpansions}\0${program}`;
      const env = headerEnv();
      const cached = lexed.get(key);
      if (
        cached &&
        cached.env === env &&
        (cached.paths.length === 0 || (cached.stamp !== null && pathStamp(cached.paths) === cached.stamp))
      ) {
        return cached.tokens;
      }
      const result = clang(program, ['-H', '-Xclang', '-dump-tokens']);
      if (result.returncode !== 0) {
        throw illFormed(stripTokenDump(result.stderr), program, { locatedOnly: true });
      }
      const tokens = readTokens(result.stderr, result.path, program, { ignoreExpansions });
      const included = [...result.stderr.matchAll(/^\.+ ([^\r\n]+)$/gm)].map(m => m[1]);
      const paths = [...new Set([...included, ...(included.length ? customHeaderDirs() : [])])];
      const stamp = paths.length ? pathStamp(paths) : '';
      lexed.set(key, { tokens, env, paths, stamp });
      return tokens;
    },

    macros(program) {
      const read = (): Macros => {
        const result = clang(program, ['-E', '-dM']);
        if (result.returncode !== 0) throw illFormed(result.stderr, program);
        return definedMacros(result.stdout);
      };
      // The snippet's own headers or custom search paths may change between traces.
      return includesOnlyStandardHeaders(program) && customHeaderDirs().length === 0
        ? standardMacros(`${tool('CLANGXX', 'clang++')}\0${headerEnv()}\0${program}`, read)
        : read();
    },

    astDump(program, filter, standard = 'c++20') {
      const compiled = withStandardPch(
        program,
        ['-Xclang', '-ast-dump=json', '-Xclang', '-ast-dump-filter=' + filter],
        standard
      );
      const result = clang(compiled.program, compiled.args, standard);
      if (result.returncode !== 0) throw illFormed(result.stderr, program);
      return parseAstDump(result.stdout);
    },

    recordLayoutsDump(program: string): string {
      const compiled = withStandardPch(program, ['-Xclang', '-fdump-record-layouts-complete']);
      const result = clang(compiled.program, compiled.args);
      if (result.returncode !== 0) {
        throw new Unsupported('Clang could not compute record layouts');
      }
      return result.stdout;
    },

    typeSizes(types: string[]): Record<string, number> {
      const probe = types.map((t, i) => `enum { __course_${i} = sizeof(${t}) };\n`).join('');
      const result = clang(probe, ['-Xclang', '-ast-dump=json']);
      if (result.returncode !== 0) {
        throw new Unsupported('Clang could not obtain field sizes');
      }
      return extractEnumConstantSizes(JSON.parse(result.stdout) as AstNode, types);
    },
  };
}
