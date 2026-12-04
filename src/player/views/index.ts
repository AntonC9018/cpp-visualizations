// View registry: shared TraceView/ViewSizing interfaces and trace-to-view dispatch.
import type { GeometryOptions } from '../geometry.ts';
import type { PreparedModel } from '../model.ts';
import type { SceneContext } from '../parts/focus.ts';
import { BITS_VIEW } from './bits.ts';
import { CALLS_VIEW } from './calls.ts';
import { DEFAULT_VIEW, describe } from './default.ts';
import { PUNNING_VIEW } from './punning.ts';

export type { SceneContext };
export { BITS_VIEW, CALLS_VIEW, DEFAULT_VIEW, PUNNING_VIEW, describe };

export interface ViewSizing {
  /** CSS pixels: narrower players always stack code above memory. */
  stackBelow: number;
  /** CSS pixels per unit at most. */
  maxScale: number;
  /** Optional tighter scale cap when stacked on desktop-width containers (keeps text near site size). */
  stackedMaxScale?: number;
  /** Minimum readable CSS pixel width per flush byte before stacking or wrapping onto multiple rows. */
  minBytePx?: number;
  /** How far the view's drawing may squeeze horizontally (1, the default, never squeezes). */
  minSqueeze?: number;
}

export interface TraceView {
  sizing: ViewSizing;
  /** Whether memory has a byte order the player lets the reader switch. */
  byteOrder: boolean;
  /** What the view changes about the geometry, for a drawing squeezed horizontally by `squeeze`. */
  geometry?(m: PreparedModel, squeeze: number): GeometryOptions;
  /** Optional context rewrite applied before rendering and describing a step (e.g. endianness). */
  resolveContext?(c: SceneContext): SceneContext;
  scene(c: SceneContext): string;
  describe?(c: SceneContext): string;
  stepSeconds?(m: PreparedModel, index: number): number;
}

export const viewOf = (m: PreparedModel): TraceView =>
  m.trace.punning ? PUNNING_VIEW : m.trace.bits ? BITS_VIEW : m.trace.frames ? CALLS_VIEW : DEFAULT_VIEW;
