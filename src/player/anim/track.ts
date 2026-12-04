// Validated SMIL animation emitters.
// Every emitter validates numeric inputs, keyTimes monotonicity, segment counts, and cubic-bezier
// control points before serializing SMIL markup so malformed tracks fail immediately at emit time.

export type CubicBezier = readonly [number, number, number, number];

export const STANDARD: CubicBezier = [0.4, 0, 0.2, 1];
export const LINEAR: CubicBezier = [0, 0, 1, 1];

const round = (value: number): number => Math.round(value * 100) / 100;

function assertFinite(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`SMIL ${label} must be a finite number, got ${String(value)}`);
  }
}

function assertNonNegative(value: number, label: string): void {
  assertFinite(value, label);
  if (value < 0) {
    throw new RangeError(`SMIL ${label} must be >= 0, got ${value}`);
  }
}

function assertPositive(value: number, label: string): void {
  assertFinite(value, label);
  if (value <= 0) {
    throw new RangeError(`SMIL ${label} must be > 0, got ${value}`);
  }
}

function assertBezier(ease: CubicBezier, label: string): void {
  if (!Array.isArray(ease) || ease.length !== 4) {
    throw new RangeError(`SMIL ${label} must be a 4-tuple of cubic-bezier control points`);
  }
  for (let i = 0; i < 4; i++) {
    const v = ease[i];
    assertFinite(v, `${label}[${i}]`);
    if (v < 0 || v > 1) {
      throw new RangeError(`SMIL ${label}[${i}] must be in [0, 1], got ${v}`);
    }
  }
}

function assertKeyTimes(times: readonly number[], expectedCount: number): void {
  if (expectedCount < 2) {
    throw new RangeError(`SMIL keyframes require at least 2 entries, got ${expectedCount}`);
  }
  if (times.length !== expectedCount) {
    throw new RangeError(`SMIL keyTimes length (${times.length}) must match values length (${expectedCount})`);
  }
  for (let i = 0; i < times.length; i++) {
    assertFinite(times[i], `keyTimes[${i}]`);
    if (i > 0 && times[i] < times[i - 1]) {
      throw new RangeError(`SMIL keyTimes must be monotonic: ${times[i - 1]} > ${times[i]} at index ${i}`);
    }
  }
  if (times[0] !== 0 || times[times.length - 1] !== 1) {
    throw new RangeError(`SMIL keyTimes must start at 0 and end at 1, got [${times[0]}..${times[times.length - 1]}]`);
  }
}

function assertCleanString(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0) {
    throw new RangeError(`SMIL ${label} must be a non-empty string`);
  }
  if (/\b(?:NaN|undefined|Infinity)\b/.test(value)) {
    throw new RangeError(`SMIL ${label} contains invalid token: ${value}`);
  }
}

function formatVal(value: number | string, label: string): string {
  if (typeof value === 'number') {
    assertFinite(value, label);
    return String(round(value));
  }
  assertCleanString(value, label);
  return value;
}

function formatRawVal(value: number | string, label: string): string {
  if (typeof value === 'number') {
    assertFinite(value, label);
    return String(value);
  }
  assertCleanString(value, label);
  return value;
}

function formatSplines(eases: readonly CubicBezier[], segmentCount: number): string {
  if (eases.length !== segmentCount) {
    throw new RangeError(`SMIL ease count (${eases.length}) must match segment count (${segmentCount})`);
  }
  const parts: string[] = [];
  for (let i = 0; i < segmentCount; i++) {
    const ease = eases[i];
    assertBezier(ease, `ease[${i}]`);
    parts.push(ease.join(' '));
  }
  return parts.join(';');
}

const VALUE_RESERVED = [
  'attributeName',
  'from',
  'to',
  'dur',
  'begin',
  'calcMode',
  'keyTimes',
  'keySplines',
  'fill',
] as const;

const TRANSFORM_RESERVED = [
  'attributeName',
  'type',
  'values',
  'from',
  'to',
  'keyTimes',
  'calcMode',
  'keySplines',
  'begin',
  'dur',
  'fill',
] as const;

const MOTION_RESERVED = [
  'begin',
  'dur',
  'path',
  'keyPoints',
  'keyTimes',
  'calcMode',
  'keySplines',
  'fill',
] as const;

function formatExtraAttrs(
  attrs: Record<string, string | undefined> | undefined,
  reserved: readonly string[]
): string {
  if (!attrs) return '';
  let out = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (reserved.includes(k)) {
      throw new RangeError(`SMIL extra attribute "${k}" is emitted by the animation itself`);
    }
    if (v === undefined) continue;
    assertCleanString(k, 'attr key');
    assertCleanString(v, `attr ${k}`);
    out += ` ${k}="${v}"`;
  }
  return out;
}

export function setAttr(attributeName: string, to: number | string, begin: number): string {
  assertCleanString(attributeName, 'attributeName');
  assertNonNegative(begin, 'begin');
  const toStr = formatRawVal(to, 'to');
  return `<set attributeName="${attributeName}" to="${toStr}" begin="${round(begin)}s" fill="freeze"/>`;
}

export interface AnimateValueOptions {
  attributeName: string;
  from: number | string;
  to: number | string;
  dur: number;
  begin?: number;
  ease?: CubicBezier;
  roundValues?: boolean;
  attrs?: Record<string, string | undefined>;
}

export function animateValue(opts: AnimateValueOptions): string {
  assertCleanString(opts.attributeName, 'attributeName');
  assertPositive(opts.dur, 'dur');
  const begin = opts.begin ?? 0;
  assertNonNegative(begin, 'begin');
  const ease = opts.ease ?? STANDARD;
  assertBezier(ease, 'ease');
  const fmt = opts.roundValues ? formatVal : formatRawVal;
  const fromStr = fmt(opts.from, 'from');
  const toStr = fmt(opts.to, 'to');
  return (
    `<animate attributeName="${opts.attributeName}" from="${fromStr}" to="${toStr}" ` +
    `dur="${opts.dur}s" begin="${round(begin)}s" ` +
    `calcMode="spline" keyTimes="0;1" keySplines="${ease.join(' ')}"${formatExtraAttrs(opts.attrs, VALUE_RESERVED)} fill="freeze"/>`
  );
}

export interface AnimateTransformFromToOptions {
  type: 'translate' | 'scale' | 'rotate';
  from: number | string;
  to: number | string;
  dur: number;
  begin?: number;
  ease?: CubicBezier | null;
  attrs?: Record<string, string | undefined>;
}

export interface AnimateTransformKeyframesOptions {
  type: 'translate' | 'scale' | 'rotate';
  values: readonly (number | string)[];
  times: readonly number[];
  ease: readonly CubicBezier[];
  dur: number;
  begin?: number;
  attrs?: Record<string, string | undefined>;
}

export type AnimateTransformOptions =
  | AnimateTransformFromToOptions
  | AnimateTransformKeyframesOptions;

export function animateTransform(opts: AnimateTransformOptions): string {
  assertPositive(opts.dur, 'dur');
  const begin = opts.begin ?? 0;
  assertNonNegative(begin, 'begin');

  if ('values' in opts) {
    assertKeyTimes(opts.times, opts.values.length);
    const values: string[] = [];
    for (let i = 0; i < opts.values.length; i++) {
      values.push(formatRawVal(opts.values[i], `values[${i}]`));
    }
    const valuesStr = values.join(';');
    const splinesStr = formatSplines(opts.ease, opts.values.length - 1);
    return (
      `<animateTransform attributeName="transform" type="${opts.type}" values="${valuesStr}" ` +
      `keyTimes="${opts.times.join(';')}" calcMode="spline" keySplines="${splinesStr}" ` +
      `begin="${round(begin)}s" dur="${opts.dur}s"${formatExtraAttrs(opts.attrs, TRANSFORM_RESERVED)} fill="freeze"/>`
    );
  }

  const fromStr = formatRawVal(opts.from, 'from');
  const toStr = formatRawVal(opts.to, 'to');
  let timing = '';
  if (opts.ease !== null) {
    const ease = opts.ease ?? STANDARD;
    assertBezier(ease, 'ease');
    timing = ` calcMode="spline" keyTimes="0;1" keySplines="${ease.join(' ')}"`;
  }
  return (
    `<animateTransform attributeName="transform" type="${opts.type}" from="${fromStr}" to="${toStr}" ` +
    `begin="${round(begin)}s" dur="${opts.dur}s"${timing}${formatExtraAttrs(opts.attrs, TRANSFORM_RESERVED)} fill="freeze"/>`
  );
}

export interface AnimateMotionOptions {
  path: string;
  dur: number;
  begin?: number;
  keyPoints?: readonly number[];
  times?: readonly number[];
  ease?: CubicBezier | readonly CubicBezier[] | null;
  calcMode?: 'spline' | 'linear';
  attrs?: Record<string, string | undefined>;
}

export function animateMotion(opts: AnimateMotionOptions): string {
  assertCleanString(opts.path, 'path');
  assertPositive(opts.dur, 'dur');
  const hasBegin = opts.begin !== undefined;
  if (hasBegin) assertNonNegative(opts.begin!, 'begin');

  const keyPoints = opts.keyPoints ?? [0, 1];
  for (let i = 0; i < keyPoints.length; i++) {
    assertFinite(keyPoints[i], `keyPoints[${i}]`);
    if (keyPoints[i] < 0 || keyPoints[i] > 1) {
      throw new RangeError(`SMIL keyPoints[${i}] must be in [0, 1], got ${keyPoints[i]}`);
    }
  }

  const times = opts.times ?? [0, 1];
  assertKeyTimes(times, keyPoints.length);

  const calcMode = opts.calcMode ?? (opts.ease === null ? 'linear' : 'spline');
  let modeAttrs = '';
  if (calcMode === 'linear') {
    modeAttrs = ` keyTimes="${times.join(';')}" calcMode="linear"`;
  } else {
    const easeList: readonly CubicBezier[] =
      opts.ease === undefined || opts.ease === null
        ? Array.from({ length: keyPoints.length - 1 }, () => STANDARD)
        : typeof opts.ease[0] === 'number'
          ? [opts.ease as CubicBezier]
          : (opts.ease as readonly CubicBezier[]);
    const splinesStr = formatSplines(easeList, keyPoints.length - 1);
    modeAttrs = ` calcMode="spline" keyTimes="${times.join(';')}" keySplines="${splinesStr}"`;
  }

  const beginAttr = hasBegin ? ` begin="${round(opts.begin!)}s"` : '';
  return (
    `<animateMotion${formatExtraAttrs(opts.attrs, MOTION_RESERVED)}${beginAttr} dur="${opts.dur}s" ` +
    `path="${opts.path}" keyPoints="${keyPoints.join(';')}"${modeAttrs} fill="freeze"/>`
  );
}
