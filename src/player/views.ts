// How a trace is drawn: the default view, or the one a trace asks for.
import { BITS_VIEW } from './bits_view.ts';
import { MAX_SCALE, STACK_BELOW } from './constants.ts';
import type { GeometryOptions } from './geometry.ts';
import { type PreparedModel, stepSeconds } from './model.ts';
import { PUNNING_VIEW } from './punning_view.ts';
import { type SceneContext, scene } from './scene.ts';

export interface TraceView {
  /** What the view changes about the geometry, for a drawing squeezed horizontally by `squeeze`. */
  geometry?(m: PreparedModel, squeeze: number): GeometryOptions;
  /** How far the view's drawing may squeeze horizontally (1, the default, never squeezes). */
  minSqueeze?: number;
  /** CSS pixels: narrower players always stack code above memory. */
  stackBelow: number;
  /** CSS pixels per unit at most. */
  maxScale: number;
  /** Optional tighter scale cap when stacked on desktop-width containers (keeps text near site size). */
  stackedMaxScale?: number;
  /** Minimum readable CSS pixel width per flush byte before stacking or wrapping onto multiple rows. */
  minBytePx?: number;
  /** Whether memory has a byte order the player lets the reader switch. */
  byteOrder: boolean;
  /** Optional context rewrite applied before rendering and describing a step (e.g. endianness). */
  resolveContext?(c: SceneContext): SceneContext;
  scene(c: SceneContext): string;
  stepSeconds(m: PreparedModel, index: number): number;
}

export const DEFAULT_VIEW: TraceView = {
  stackBelow: STACK_BELOW,
  maxScale: MAX_SCALE,
  byteOrder: false,
  scene,
  stepSeconds: (m, index) => stepSeconds(m.steps, index),
};

export const viewOf = (m: PreparedModel): TraceView =>
  m.trace.punning ? PUNNING_VIEW : m.trace.bits ? BITS_VIEW : DEFAULT_VIEW;
