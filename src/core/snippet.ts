// Trace a snippet with the settings it was asked for: the one entry point the command line and
// the browser share across compiler frontends.
import { type CompilerFrontend, IllFormed, NeedsFlag, Unsupported } from './errors.ts';
import { traceLayout } from './layout.ts';
import { type Template, type TraceSettings, checkSettings } from './settings.ts';
import { HEADERS, SourceFile, arrayHeader, mainAst } from './source.ts';
import { type DecoyTrace, type ExecutionTrace, FORMAT, type LayoutTrace, validate } from './trace_format.ts';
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

function compileRaw(source: string, frontend: CompilerFrontend): void {
  const hasMain = /\b(?:int|auto)\s+main\s*\(/.test(source);
  const headers = HEADERS + arrayHeader(source);
  const raw = hasMain
    ? `${headers}
${source}
`
    : `${headers}
using namespace std;
int main() {
${source}
}
`;
  frontend.astDump(raw, 'main');
}

function assertCompiles(source: string, frontend: CompilerFrontend): void {
  try {
    const file = new SourceFile(source, frontend);
    mainAst(frontend, file.program);
    return;
  } catch (error) {
    if (error instanceof IllFormed) {
      throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
    }
    if (!(error instanceof Unsupported)) throw error;
  }
  // SourceFile rejected a construct (e.g. a backslash line splice or non-ASCII identifier) before
  // invoking Clang; compile-check the raw snippet directly so ill-formed code is never reported as
  // an unsupported decoy.
  try {
    compileRaw(source, frontend);
  } catch (error) {
    if (error instanceof IllFormed) {
      throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
    }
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
  if (unsupported) {
    assertCompiles(source, frontend);
    try {
      const traced = traceWithFrontend(source, { frontend, accept });
      accept?.(traced);
    } catch (error) {
      if (error instanceof IllFormed || (error instanceof NeedsFlag && error.causeName === 'IllFormed')) {
        throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
      }
      if (error instanceof Unsupported) {
        const result: DecoyTrace = {
          format: FORMAT,
          kind: 'decoy',
          reason: 'unsupported',
          diagnostic: error.message,
        };
        validate(result);
        return result;
      }
      throw error;
    }
    throw new Unsupported('decoy unsupported is only for examples the tracer does not support');
  }

  let file: SourceFile | null = null;
  try {
    file = new SourceFile(source, frontend);
  } catch (error) {
    if (error instanceof IllFormed) {
      const result: DecoyTrace = { format: FORMAT, kind: 'decoy', reason: 'ill-formed', diagnostic: error.message };
      validate(result);
      return result;
    }
    if (!(error instanceof Unsupported)) throw error;
  }
  try {
    if (file) {
      mainAst(frontend, file.program);
    } else {
      compileRaw(source, frontend);
    }
  } catch (error) {
    if (error instanceof IllFormed) {
      const result: DecoyTrace = { format: FORMAT, kind: 'decoy', reason: 'ill-formed', diagnostic: error.message };
      validate(result);
      return result;
    }
    throw error;
  }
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
