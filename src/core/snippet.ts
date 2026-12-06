// Trace a snippet with the settings it was asked for: the one entry point the command line and
// the browser share across compiler frontends.
import { type CompilerFrontend, IllFormed, NeedsFlag, Unsupported } from './errors.ts';
import { traceLayout } from './layout.ts';
import { type Template, type TraceSettings, checkSettings } from './settings.ts';
import { SourceFile, mainAst, wrapRawSnippet } from './source.ts';
import {
  type DecoyReason,
  type DecoyTrace,
  type ExecutionTrace,
  FORMAT,
  type LayoutTrace,
  validate,
} from './trace_format.ts';
import { traceWithFrontend } from './tracing.ts';

export interface TraceContext {
  frontend: CompilerFrontend;
  /** The caller's own checks, which throw: a flag is suggested only for a trace they accept. */
  accept?: (trace: ExecutionTrace) => void;
}

/** The trace each template makes. */
export interface TraceOf {
  'expression-timeline': ExecutionTrace | DecoyTrace;
  layout: LayoutTrace;
}

const UNSUPPORTED_REQUIRES_VALID_CPP =
  'decoy unsupported is for valid C++ that compiles; drop unsupported for non-compiling examples';

function buildDecoy(reason: DecoyReason, diagnostic: string): DecoyTrace {
  const result: DecoyTrace = { format: FORMAT, kind: 'decoy', reason, diagnostic };
  validate(result);
  return result;
}

/**
 * Compile-check `source`, returning the Clang `IllFormed` error if it fails to compile or `null`
 * if it compiles. Falls back to raw wrapping when `SourceFile` rejects a construct (e.g. a
 * backslash line splice or non-ASCII identifier) before invoking Clang.
 */
function compileCheck(source: string, frontend: CompilerFrontend): IllFormed | null {
  try {
    const file = new SourceFile(source, frontend);
    mainAst(frontend, file.program);
    return null;
  } catch (error) {
    if (error instanceof IllFormed) return error;
    if (!(error instanceof Unsupported)) throw error;
  }
  try {
    frontend.astDump(wrapRawSnippet(source), 'main');
    return null;
  } catch (error) {
    if (error instanceof IllFormed) return error;
    throw error;
  }
}

export function traceDecoy(
  source: string,
  frontend: CompilerFrontend,
  {
    unsupported = false,
    accept,
  }: { unsupported?: boolean; accept?: (trace: ExecutionTrace) => void } = {}
): DecoyTrace {
  const compileError = compileCheck(source, frontend);
  if (unsupported) {
    if (compileError) throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
    try {
      const traced = traceWithFrontend(source, { frontend, accept });
      accept?.(traced);
    } catch (error) {
      if (error instanceof IllFormed || (error instanceof NeedsFlag && error.causeName === 'IllFormed')) {
        throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
      }
      if (error instanceof Unsupported) return buildDecoy('unsupported', error.message);
      throw error;
    }
    throw new Unsupported('decoy unsupported is only for examples the tracer does not support');
  }
  if (compileError) return buildDecoy('ill-formed', compileError.message);
  throw new Unsupported('decoy is only for examples that do not compile');
}

export function traceSnippet<T extends Template>(
  source: string,
  settings: TraceSettings & { template: T },
  context: TraceContext
): TraceOf[T] {
  const { template, flags } = checkSettings(settings);
  const traces: { [K in Template]: () => TraceOf[K] } = {
    layout: () => traceLayout(source, context.frontend),
    'expression-timeline': () =>
      flags.decoy
        ? traceDecoy(source, context.frontend, {
            unsupported: Boolean(flags.unsupported),
            accept: context.accept,
          })
        : traceWithFrontend(source, { ...context, ...flags }),
  };
  return traces[template as T]();
}
