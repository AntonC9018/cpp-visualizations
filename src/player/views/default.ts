// Expression timeline view: default scene composition and accessibility descriptions.
import { codeName } from '../../core/arrays.ts';
import { MAX_SCALE, STACK_BELOW } from '../constants.ts';
import { copies, stepSeconds } from '../model.ts';
import { code, tether } from '../parts/code_panel.ts';
import { transfers } from '../parts/flights.ts';
import { type SceneContext, previousLine } from '../parts/focus.ts';
import { arrows } from '../parts/links.ts';
import { memory } from '../parts/memory_cells.ts';
import { output } from '../parts/output.ts';
import { pane } from '../parts/pane.ts';
import { format } from '../svg.ts';
import type { TraceView } from './index.ts';

export function scene(c: SceneContext): string {
  const copying = c.animate && copies(c.m.steps, c.index);
  const oldLine = previousLine(c);
  return (
    code(c, oldLine) +
    tether(c, oldLine) +
    arrows(c) +
    memory(c) +
    pane(c, copying) +
    output(c) +
    transfers(c)
  );
}

export function describe(c: SceneContext): string {
  const { m, S, step } = c;
  const op = step.op;
  if (!op) return format(S.copy, { line: step.line + 1, code: m.source[step.line] });
  if (op.kind === 'print' && S.blank[op.value]) return S.blank[op.value];
  if (op.kind === 'clash') {
    return format(S.clash, {
      ...op,
      value: step.pane.slice(...op.span),
      slot: step.pane.slice(...op.destination),
    });
  }
  if (op.kind === 'deref' && !op.via && c.prev) {
    const address = c.prev.pane.slice(...op.span).match(/\d+/)?.[0] ?? '';
    return format(S.derefAddress, { ...op, address });
  }
  if (op.kind === 'read' && op.compound) return format(S.compound, { ...op, name: codeName(op.name) });
  return format(S[op.kind], op as unknown as Record<string, unknown>);
}

export const DEFAULT_VIEW: TraceView = {
  sizing: {
    stackBelow: STACK_BELOW,
    maxScale: MAX_SCALE,
  },
  byteOrder: false,
  scene,
  describe,
  stepSeconds: (m, index) => stepSeconds(m.steps, index),
};
