// The types of a program's expressions as its source spells them.
//
// Clang names an array's element by the type behind the alias: `a[0]` of a
// `std::array<uint8_t, 2>` is an `unsigned char`. The declarations still hold what was written,
// so the spelling is carried from them through the expressions that read their storage.
import { operatorName, stdArrayType } from './arrays.ts';
import type { AstNode } from './errors.ts';
import { INTEGERS, bareSpelling, integerName } from './integers.ts';
import { canonicalType, writtenType } from './records.ts';
import { type SourceFile, bounds } from './source.ts';

const POINTER = /^(.*?)\s*\*\s*(const)?$/;
/** A type a declaration can spell by name, `const std::uint8_t *` but no library expression. */
const NAMED = /^(?:const )?(?:std::)?\w[\w ]*(?: \*+)?$/;

function unqualified(spelling: string): string {
  return POINTER.test(spelling)
    ? spelling.replace(/\s*const$/, '')
    : spelling.replace(/^const /, '').replace(/ const$/, '');
}

/** `spelling`, of an unqualified type, `const` when `like` is. */
function qualifiedLike(spelling: string, like: string): string {
  if (unqualified(like) === like) return spelling;
  return POINTER.test(spelling) ? `${spelling}const` : `const ${spelling}`;
}

function pointerTo(spelling: string): string {
  return POINTER.test(spelling) ? `${spelling}*` : `${spelling} *`;
}

function pointee(spelling: string): string | null {
  return POINTER.exec(spelling)?.[1] ?? null;
}

function cArray(spelling: string): { element: string; count: number } | null {
  const match = /^(.*?) ?\[(\d+)\]$/.exec(spelling);
  return match && { element: match[1], count: Number(match[2]) };
}

/** What an array of type `spelling` holds, `const` in a `const` array. */
function elementOf(spelling: string): string | null {
  const bare = unqualified(spelling);
  const array = stdArrayType(bare) ?? cArray(bare);
  return array && qualifiedLike(array.element, spelling);
}

/** The element a `std::array` was written with: it ends at the first comma outside brackets. */
function writtenElement(written: string): string | null {
  const opening = /^(?:std::)?array</.exec(unqualified(written));
  if (!opening) return null;
  const rest = unqualified(written).slice(opening[0].length);
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === ',' && depth === 0) return rest.slice(0, i);
    depth += rest[i] === '<' ? 1 : rest[i] === '>' ? -1 : 0;
  }
  return null;
}

/** The nodes of `inner` and of a partly filled brace list, whose first is the filler. */
function childrenOf(node: AstNode): AstNode[] {
  return [...(node.inner ?? []), ...(node.array_filler ?? [])].filter(Boolean);
}

class TypeSpeller {
  private readonly file: SourceFile;
  /** The spelling of each declaration's type, by its AST id. */
  private readonly declared = new Map<string, string>();
  /** The integer types behind aliases that arrays are declared with, by bare spelling. */
  private readonly aliases: Record<string, string> = {};

  constructor(file: SourceFile) {
    this.file = file;
  }

  /**
   * Spells the type of `node` and of all it contains, and returns its own. A conversion or a
   * brace list has no spelling itself: it takes that of `target`, the storage it is for. One with
   * a `deduced` type takes its element's from its values.
   */
  spell(node: AstNode, target: string | null = null, deduced = false): string {
    const spelling = this.spelled(node, target, deduced);
    if (node.type) node.type = { ...node.type, spelling };
    return spelling;
  }

  private spelled(node: AstNode, target: string | null, deduced: boolean): string {
    const children = childrenOf(node);
    const [first, second] = children;
    switch (node.kind) {
      case 'VarDecl':
        return this.declaration(node);
      case 'DeclRefExpr': {
        const declared = this.declared.get(node.referencedDecl?.id ?? '');
        return this.fitting(node, declared?.replace(/\s*&+$/, ''));
      }
      case 'ParenExpr':
      case 'ExprWithCleanups':
      case 'MaterializeTemporaryExpr':
      case 'CXXConstructExpr':
        if (children.length !== 1) break;
        return this.fitting(node, this.spell(first, target, deduced), target);
      case 'ImplicitCastExpr':
        return this.cast(node, first, target, deduced);
      case 'CXXFunctionalCastExpr': {
        if (!first) break;
        const infers = this.deduces(bounds(node)[0], bounds(first)[0]);
        const own = this.own(node);
        const inner = this.spell(first, infers ? null : own, infers);
        return infers ? this.fitting(node, inner) : own;
      }
      case 'InitListExpr':
        return this.list(node, target, deduced);
      case 'UnaryOperator': {
        const operand = this.spell(first);
        if (node.opcode === '&') return this.fitting(node, pointerTo(operand));
        return this.fitting(node, node.opcode === '*' ? pointee(operand) : operand);
      }
      case 'BinaryOperator':
        return node.opcode === '=' ? this.assignment(node, first, second) : this.operation(node, first, second);
      case 'CompoundAssignOperator': {
        const left = this.assignment(node, first, second);
        const operands = [left, second.type!.spelling!];
        for (const type of [node.computeLHSType, node.computeResultType]) {
          if (type) type.spelling = this.fitting({ type }, ...operands);
        }
        return left;
      }
      case 'ArraySubscriptExpr': {
        const [base] = children.map(child => pointee(this.spell(child))).filter(Boolean);
        return this.fitting(node, base);
      }
      case 'CXXOperatorCallExpr': {
        const [callee, object, argument] = children;
        this.spell(callee);
        if (operatorName(node) === 'operator=' && argument) return this.assignment(node, object, argument);
        const operands = children.slice(1).map(child => this.spell(child));
        return this.fitting(node, operatorName(node) === 'operator[]' ? elementOf(operands[0]) : null);
      }
      case 'CXXMemberCallExpr': {
        children.forEach(child => this.spell(child));
        const object = first.name === 'data' ? first.inner?.[0]?.type?.spelling : undefined;
        const array = object && first.isArrow ? pointee(object) : object;
        const element = array ? elementOf(array) : null;
        return this.fitting(node, element && pointerTo(element));
      }
    }
    children.forEach(child => this.spell(child));
    return this.own(node);
  }

  private declaration(node: AstNode): string {
    const name = node.loc?.offset;
    const infers = name !== undefined && this.deduces(bounds(node)[0], name);
    const own = this.own(node);
    const [initializer] = childrenOf(node);
    const value = initializer ? this.spell(initializer, infers ? null : own, infers) : null;
    const spelling = infers ? this.fitting(node, value) : own;
    if (node.id) this.declared.set(node.id, spelling);
    return spelling;
  }

  private cast(node: AstNode, operand: AstNode, target: string | null, deduced: boolean): string {
    switch (node.castKind) {
      case 'LValueToRValue':
      case 'NoOp':
        return this.fitting(node, this.spell(operand, target, deduced));
      case 'ArrayToPointerDecay': {
        const element = elementOf(this.spell(operand));
        return this.fitting(node, element && pointerTo(element));
      }
    }
    this.spell(operand);
    return this.fitting(node, target);
  }

  private list(node: AstNode, target: string | null, deduced: boolean): string {
    let spelling = this.fitting(node, target);
    const items = childrenOf(node);
    const element = elementOf(spelling);
    const array = stdArrayType(canonicalType(node));
    // A std::array's list holds the list of the C array inside it.
    const storage = array && items.length === 1 && items[0].kind === 'InitListExpr' &&
      this.resolved(canonicalType(items[0])) === `${this.resolved(array.element)}[${array.count}]`;
    if (storage) {
      const inner = this.spell(items[0], deduced ? null : `${element}[${array.count}]`, deduced);
      if (deduced) spelling = this.fitting(node, `std::array<${elementOf(inner)}, ${array.count}>`);
      return spelling;
    }
    const spelled = items.map(item => this.spell(item, deduced ? null : element, deduced));
    const values = new Set(spelled.map(unqualified));
    const count = cArray(canonicalType(node))?.count;
    return deduced && count !== undefined && values.size === 1
      ? this.fitting(node, `${[...values][0]}[${count}]`)
      : spelling;
  }

  private assignment(node: AstNode, left: AstNode, right: AstNode): string {
    const spelling = this.spell(left);
    this.spell(right, spelling);
    return this.fitting(node, spelling);
  }

  /** An operation converts its operands to one type, which Clang names after an alias they share. */
  private operation(node: AstNode, left: AstNode, right: AstNode): string {
    const operands = [left, right].map(operand => this.spell(operand));
    if (canonicalType(node).endsWith('*')) {
      return this.fitting(node, ...operands.filter(spelling => POINTER.test(spelling)));
    }
    if (node.opcode === '<<' || node.opcode === '>>') return this.fitting(node, operands[0]);
    // A promotion to int is not a conversion to the other operand's type.
    const converts = (operand: AstNode): boolean =>
      operand.kind === 'ImplicitCastExpr' && operand.castKind !== 'LValueToRValue' &&
      operand.castKind !== 'NoOp' && canonicalType(operand) !== 'int';
    if (converts(left) !== converts(right)) {
      const [converted, kept] = converts(left) ? [left, operands[1]] : [right, operands[0]];
      converted.type!.spelling = this.fitting(converted, kept);
      return this.fitting(node, kept);
    }
    return this.fitting(node, unqualified(operands[0]) === unqualified(operands[1]) ? operands[0] : null);
  }

  /** Whether a type specifier leaves the type, or a `std::array`'s arguments, to its value. */
  private deduces(start: number, end: number): boolean {
    const tokens = this.file.tokens.filter(token => token.start >= start && token.end <= end);
    const spelled = tokens.map(token => this.file.program.slice(token.start, token.end));
    return spelled.some((text, i) => text === 'auto' || (text === 'array' && spelled[i + 1] !== '<'));
  }

  /** The first of `spellings` for the type of `node`, qualified as it is; else its own. */
  private fitting(node: AstNode, ...spellings: Array<string | null | undefined>): string {
    const canonical = canonicalType(node);
    const [, value, reference] = /^(.*?)\s*(&*)$/.exec(canonical)!;
    const type = this.resolved(unqualified(value));
    for (const spelling of spellings) {
      if (!spelling) continue;
      const bare = unqualified(spelling);
      if (this.resolved(bare) === type) {
        return qualifiedLike(bare, value) + (reference && ` ${reference}`);
      }
    }
    return this.own(node);
  }

  /** The type of `node` as Clang spells it, with an array's extents evaluated. */
  private own(node: AstNode): string {
    const written = node.type?.qualType ?? '';
    const [, canonical, suffix] = /^(.*?)(\s*[*&][*& ]*)?$/.exec(canonicalType(node))!;
    const array = this.arraySpelling(written.replace(/\s*[*&][*& ]*$/, ''), canonical);
    return array ? qualifiedLike(array, canonical) + (suffix ?? '') : writtenType(node);
  }

  /** The `std::array` type `canonical` with its element as `written`, unqualified. */
  private arraySpelling(written: string, canonical: string): string | null {
    const array = stdArrayType(canonical);
    const element = writtenElement(written);
    if (!array || element === null) return null;
    const nested = this.arraySpelling(element, array.element);
    if (!nested && !NAMED.test(element)) return null;
    if (!nested && Object.hasOwn(INTEGERS, array.element)) this.aliases[bareSpelling(element)] = array.element;
    return `std::array<${nested ?? element}, ${array.count}>`;
  }

  /** `spelling` with every alias resolved, to compare types. */
  private resolved(spelling: string): string {
    const pointer = POINTER.exec(spelling);
    if (pointer) return `${this.resolved(pointer[1])}*${pointer[2] ?? ''}`;
    if (unqualified(spelling) !== spelling) return `const ${this.resolved(unqualified(spelling))}`;
    const std = stdArrayType(spelling);
    if (std) return `std::array<${this.resolved(std.element)}, ${std.count}>`;
    const array = cArray(spelling);
    if (array) return `${this.resolved(array.element)}[${array.count}]`;
    return integerName(spelling, this.aliases) ?? spelling.replace(/^struct /, '');
  }
}

/** Notes on every typed node of `ast` how the source of `file` spells its type. */
export function spellTypes(ast: AstNode, file: SourceFile): void {
  new TypeSpeller(file).spell(ast);
}
