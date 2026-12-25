import type { TokenizedSource } from './source.ts';

// Isomorphic domain error raised for any C++ snippet or construct outside the supported subset.

export class Unsupported extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Unsupported';
  }
}

/** The snippet does not compile. `offset` is where in the program Clang reports it. */
export class IllFormed extends Unsupported {
  readonly offset: number | null;

  constructor(diagnostic: string, offset: number | null = null) {
    super(diagnostic);
    this.name = 'IllFormed';
    this.offset = offset;
  }
}

/**
 * The snippet does not trace as it is, but traces with `flag` on: with `types`, a last statement
 * whose types do not fit is shown instead of run; with `punning`, pointer type punning and
 * uninitialized reads are traced on the byte memory strip.
 */
export class NeedsFlag extends Unsupported {
  /** Original diagnostic, without the hint. */
  readonly diagnostic: string;
  readonly flag: string;
  readonly offset: number | null;
  readonly causeName: 'IllFormed' | 'Unsupported';

  constructor(
    diagnostic: string,
    flag: string,
    offset: number | null = null,
    causeName: 'IllFormed' | 'Unsupported' = 'IllFormed'
  ) {
    const hint =
      causeName === 'IllFormed'
        ? `; with ${flag} on (--${flag}), the trace shows why`
        : `; trace it with ${flag} on (--${flag})`;
    super(`${diagnostic}${hint}`);
    this.name = 'NeedsFlag';
    this.diagnostic = diagnostic;
    this.flag = flag;
    this.offset = offset;
    this.causeName = causeName;
  }
}

/** Clang reports physical byte columns, while TypeScript slices by UTF-16 code units. */
export function sourceCoordinates(source: string): { lines: number[]; offsets: number[] } {
  const lines = [0, ...Array.from(source.matchAll(/\r\n|\r|\n/g), match => match.index + match[0].length)];
  const offsets = [0];
  let character = 0;
  for (const point of source) {
    const code = point.codePointAt(0)!;
    const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    for (let i = 1; i < bytes; i++) offsets.push(character);
    character += point.length;
    offsets.push(character);
  }
  return { lines: lines.map(character => offsets.indexOf(character)), offsets };
}

/**
 * The first error in Clang's diagnostics for `program`, without the temporary path, which
 * differs between runs. Assigning to a struct fails overload resolution, and only the note
 * that follows says which types did not fit, so it joins the message.
 */
export function illFormed(
  stderr: string,
  program: string,
  { locatedOnly = false }: { locatedOnly?: boolean } = {}
): IllFormed {
  const diagnostics = stderr.split(/\r?\n/);
  const located = /^.*?:\d+:\d+: (?:fatal )?error:/;
  const unlocated = /^(?:fatal )?error:/;
  const found = diagnostics.findIndex(line => located.test(line));
  const index = found >= 0 || locatedOnly ? found : diagnostics.findIndex(line => unlocated.test(line));
  if (index < 0) return new IllFormed('error: ill-formed C++');
  const diagnostic = diagnostics[index];
  const place = /^.*?:(\d+):(\d+): (?:fatal )?error:/.exec(diagnostic);
  let offset: number | null = null;
  if (place) {
    const { lines, offsets } = sourceCoordinates(program);
    const line = lines[Number(place[1]) - 1];
    if (line !== undefined) offset = offsets[line + Number(place[2]) - 1] ?? null;
  }
  let message = diagnostic.slice(diagnostic.indexOf('error:'));
  const note = diagnostics.slice(index + 1).find(line => /^(?:.*?:\d+:\d+: )?note:/.test(line));
  if (note && message === "error: no viable overloaded '='" && note.includes('copy assignment operator')) {
    message += '; ' + note.slice(note.indexOf('note:'));
  } else if (note && message.includes('not a constant expression')) {
    message += ' (' + note.slice(note.indexOf('note:') + 'note: '.length) + ')';
  }
  return new IllFormed(message, offset);
}

export interface AstRangeEndpoint {
  offset?: number;
  tokLen?: number;
}

export interface AstRange {
  begin?: AstRangeEndpoint;
  end?: AstRangeEndpoint;
}

export interface AstType {
  qualType?: string;
  desugaredQualType?: string;
  /** The type as the source spells it, which `spellTypes` finds. */
  spelling?: string;
}

export interface AstReferencedDecl {
  id?: string;
  kind?: string;
  name?: string;
}

export interface AstNode {
  id?: string;
  kind?: string;
  name?: string;
  value?: string;
  opcode?: string;
  castKind?: string;
  tagUsed?: string;
  completeDefinition?: boolean;
  isImplicit?: boolean;
  isBitfield?: boolean;
  isArrow?: boolean;
  storageClass?: string;
  constexpr?: boolean;
  bases?: unknown[];
  type?: AstType;
  argType?: AstType;
  // A compound assignment's operand and result types, `int` for `char c; c += 1`.
  computeLHSType?: AstType;
  computeResultType?: AstType;
  range?: AstRange;
  loc?: AstRangeEndpoint;
  referencedDecl?: AstReferencedDecl;
  nominatedNamespace?: AstReferencedDecl;
  inner?: AstNode[];
  array_filler?: AstNode[];
}

export type Standard = 'c++20' | 'c++2c';

/** The names of the macros a program defines at any point, by kind. */
export interface Macros {
  objects: Set<string>;
  functions: Set<string>;
}

/**
 * The language options both frontends give Clang. The replay asks C++26's constant evaluator
 * while pinning `__cplusplus` to C++20; other feature-test macros keep their C++2c values.
 */
export const STANDARD_FLAGS: Record<Standard, readonly string[]> = {
  'c++20': ['-std=c++20', '-Werror=extra-tokens'],
  'c++2c': ['-std=c++2c', '-Werror=extra-tokens', '-Wno-builtin-macro-redefined', '-D__cplusplus=202002L'],
};

export interface CompilerFrontend {
  tokens(program: string, options?: { ignoreExpansions?: boolean }): TokenizedSource;
  macros(program: string): Macros;
  astDump(program: string, filter: string, standard?: Standard): AstNode[];
  recordLayoutsDump(program: string): string;
  typeSizes(types: string[]): Record<string, number>;
}
