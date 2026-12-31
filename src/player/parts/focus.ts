// Shared scene context, dimming, and type-label primitives used across player parts and views.
import type { Span, TraceStep } from '../../core/trace_format.ts';
import type { ModelStep } from '../addresses.ts';
import { animateValue } from '../anim/track.ts';
import { CHAR, DIM, type Palette, type PlayerStrings, T } from '../constants.ts';
import { type Geometry, typeLabelWidth } from '../geometry.ts';
import type { Focus, PreparedModel } from '../model.ts';
import { bold, fade, mix, pulseAbout, rect, round, swept, text } from '../svg.ts';

export interface SceneContext {
  m: PreparedModel;
  g: Geometry;
  P: Palette;
  S: PlayerStrings;
  index: number;
  step: ModelStep;
  prev: ModelStep | null;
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

/** What a label's letters are drawn in, and what they stand on: its pill, or the pane. */
const labelInk = (c: SceneContext, color: string): { ink: string; under: string } =>
  c.P.typeLabel === 'fill' ? { ink: c.P.bg, under: color } : { ink: color, under: c.P.pane };

/** The pointee of a pointer type: `int*` → `int`. */
export const pointeeOf = (type: string): string => type.replace(/\s*\*$/, '');

let clips = 0;

/**
 * The pointee in the label `typeLabel` draws, the `int` of `int*`, highlighted from `begin`: its
 * letters turn bold, in the pointee's colour, left to right, and pop; the rest of the label dims.
 * It is drawn over the label, which keeps its size.
 */
export function pointeeHighlight(
  c: SceneContext,
  cx: number,
  top: number,
  type: string,
  size: number,
  color: string,
  begin: number
): string {
  const { P } = c;
  const { ink, under } = labelInk(c, color);
  const left = cx - (type.length * size * CHAR) / 2;
  const w = pointeeOf(type).length * size * CHAR;
  const pad = size * 0.2;
  const [y, h] = [top - pad, size + 7 + 2 * pad];
  const id = `cv-pointee-${clips++}`;
  const letters = (fill: string, halo: string, weight?: number): string =>
    bold(text(cx, top + size + 1, type, size, fill, 'middle'), halo, size, weight);
  const box = (x: number, width: number): string =>
    `x="${round(x)}" y="${round(y)}" height="${round(h)}" width="${round(width)}"`;
  const rest = type.length * size * CHAR - w + pad;
  return (
    `<clipPath id="${id}-rest"><rect ${box(left + w, rest)}/></clipPath>` +
    `<g opacity="0" clip-path="url(#${id}-rest)">${fade(0, 1, 0.2, begin + T.sweep)}` +
    `${letters(mix(ink, under, 0.5), under, 400)}</g>` +
    `<clipPath id="${id}">${swept(left - pad, y, w + pad, h, '', begin, T.sweep)}</clipPath>` +
    pulseAbout(
      left + w / 2,
      top + (size + 7) / 2,
      `<g clip-path="url(#${id})">${letters(P.pointee, P.pointeeHalo)}</g>`,
      begin + T.sweep - 0.1
    )
  );
}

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
