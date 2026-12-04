// Trace a snippet with the settings it was asked for: the one entry point the command line and
// the browser share across compiler frontends.
import { type CompilerFrontend, IllFormed, Unsupported } from './errors.ts';
import { traceLayout } from './layout.ts';
import { type Template, type TraceSettings, checkSettings } from './settings.ts';
import { SourceFile, mainAst } from './source.ts';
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

export function traceDecoy(source: string, frontend: CompilerFrontend): DecoyTrace {
  let file: SourceFile;
  try {
    file = new SourceFile(source, frontend);
  } catch (error) {
    if (error instanceof IllFormed) {
      const result: DecoyTrace = { format: FORMAT, kind: 'decoy', diagnostic: error.message };
      validate(result);
      return result;
    }
    throw error;
  }
  try {
    mainAst(frontend, file.program);
  } catch (error) {
    if (error instanceof IllFormed) {
      const result: DecoyTrace = { format: FORMAT, kind: 'decoy', diagnostic: error.message };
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
        ? traceDecoy(source, context.frontend)
        : traceWithFrontend(source, { ...context, ...flags }),
  };
  return traces[template as T]();
}
