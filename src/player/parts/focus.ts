// Shared scene context, dimming, and type-label primitives used across player parts and views.
import type { Span, TraceStep } from '../../core/trace_format.ts';
import { animateValue } from '../anim/track.ts';
import { DIM, type Palette, type PlayerStrings } from '../constants.ts';
import { type Geometry, typeLabelWidth } from '../geometry.ts';
import type { Focus, PreparedModel } from '../model.ts';
import { rect, text } from '../svg.ts';

export interface SceneContext {
  m: PreparedModel;
  g: Geometry;
  P: Palette;
  S: PlayerStrings;
  index: number;
  step: TraceStep;
  prev: TraceStep | null;
  animate: boolean;
  op: TraceStep['op'];
  focus: Focus;
  littleEndian: boolean;
  /** The code's scroll, when it scrolls: from where to where this step, and its clip's id. */
  scroll?: { from: number; to: number; clip: string };
  /** The context line `line` of the code is coloured in, when it differs by line (calls). */
  lineContext?(line: number): SceneContext;
}

export function inContext(step: TraceStep, span: Span): boolean {
  return Boolean(step.expr) && (span[1] <= step.expr![0] || span[0] >= step.expr![1]);
}

/** The previous step's line number when this animated step moved to another line, else null. */
export function previousLine(c: SceneContext): number | null {
  return c.animate && c.prev !== null && c.prev.line !== c.step.line ? c.prev.line : null;
}

/** Per-object WeakMap memoizer for derived per-model view data. */
export function weakMemo<K extends object, V>(compute: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>();
  return key => {
    let value = cache.get(key);
    if (value === undefined) {
      value = compute(key);
      cache.set(key, value);
    }
    return value;
  };
}

export function dim(c: SceneContext, name: string, markup: string): string {
  const { focus } = c;
  const on = focus.now.has(name);
  const was = focus.before.has(name);
  const begin = focus.begin.get(name) ?? 0;
  if (on === was) return on ? markup : `<g opacity="${DIM}">${markup}</g>`;
  const from = was ? 1 : DIM;
  return (
    `<g opacity="${from}">` +
    animateValue({ attributeName: 'opacity', from, to: on ? 1 : DIM, dur: 0.35, begin }) +
    `${markup}</g>`
  );
}

export const typeColour = (c: SceneContext, type: string): string =>
  c.P.types[c.m.typeColours.get(type) ?? 0];

/** A filled pill on the light palette, an outlined one on the dark (--cv-type-label). */
export function typeLabel(
  c: SceneContext,
  cx: number,
  top: number,
  type: string,
  size: number,
  color: string
): string {
  const w = typeLabelWidth(type, size);
  const h = size + 7;
  const label = (fill: string): string => text(cx, top + size + 1, type, size, fill, 'middle');
  return c.P.typeLabel === 'fill'
    ? rect(cx - w / 2, top, w, h, color, 'none', h / 2) + label(c.P.bg)
    : rect(cx - w / 2, top, w, h, 'none', color, h / 2, 1.5) + label(color);
}
