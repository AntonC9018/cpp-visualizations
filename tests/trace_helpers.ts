// Shared trace inspection helpers for tracer test suites.
import type { ExecutionTrace, TraceOperation, TraceStep } from '../src/core/trace_format.ts';

export const DOUBLE_POINTER = `int a = 5;
int b = 6;
int* p = &a;
int** pp = &p;
**pp = 7;
*pp = &b;
**pp = 8;
std::cout << a << std::endl;
std::cout << *p << std::endl;
`;

export function panes(trace: ExecutionTrace, line: number): string[] {
  return trace.steps.filter(step => step.line === line).map(step => step.pane);
}

export function ops(trace: ExecutionTrace, line: number): TraceOperation[] {
  return trace.steps
    .filter((step): step is TraceStep & { op: TraceOperation } => step.line === line && !!step.op)
    .map(step => step.op);
}

export function final(trace: ExecutionTrace): ExecutionTrace['steps'][number]['values'];
export function final<K extends keyof TraceStep>(trace: ExecutionTrace, key: K): TraceStep[K];
export function final(trace: ExecutionTrace, key: keyof TraceStep = 'values'): unknown {
  return trace.steps[trace.steps.length - 1][key];
}

export function addresses(trace: ExecutionTrace): Record<string, number> {
  return Object.fromEntries(trace.variables.map(v => [v.name, v.address]));
}
