// SVG and SMIL animation markup helpers for the browser player.
import { STANDARD, animateTransform, animateValue, setAttr } from './anim/track.ts';
import { CHAR } from './constants.ts';

export const round = (value: number): number => Math.round(value * 100) / 100;

const ESC_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const esc = (value: unknown): string =>
  String(value).replace(/[&<>"']/g, ch => ESC_MAP[ch] ?? ch);

// Printed whitespace (`std::endl`) travels as a visible glyph.
export const glyphs = (value: unknown): string =>
  String(value).replace(/\n/g, '↵').replace(/\t/g, '⇥').replace(/ /g, '␣');

export const format = (template: string, values: Record<string, unknown>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

// textLength pins every glyph run to the advance the layout assumes, whatever the font.
export function text(
  x: number,
  y: number,
  value: unknown,
  size: number,
  color: string,
  anchor = 'start'
): string {
  const str = Object.is(value, -0) ? '-0' : String(value);
  if (!str.trim()) return '';
  const length =
    str.length > 1
      ? ` textLength="${round(str.length * size * CHAR)}" lengthAdjust="spacing"`
      : '';
  return (
    `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${color}" ` +
    `text-anchor="${anchor}" xml:space="preserve"${length}>${esc(str)}</text>`
  );
}

/**
 * How addresses are lettered, in `.cv-address`: the scale that makes its digits as tall as the
 * monospaced ones around them, and the mean advance of its digits, in em.
 */
const ADDRESS = { scale: 1.4, advance: 0.45 } as const;

/**
 * An address, centred on `x` in lettering of its own, so that a pointer never looks like a plain
 * value. It shrinks to fit `room`. An unknown one, `?`, is no address yet and stays as it is.
 */
export function addressText(
  x: number,
  y: number,
  value: unknown,
  size: number,
  color: string,
  room = Infinity,
  extra: { classes?: string; attributes?: string } = {}
): string {
  const str = String(value);
  if (str === '?') return text(x, y, str, size, color, 'middle');
  const scale = Math.min(ADDRESS.scale, room / (str.length * ADDRESS.advance * size));
  return (
    `<text class="${['cv-address', extra.classes].filter(Boolean).join(' ')}" x="${round(x)}" y="${round(y)}" font-size="${round(size * scale)}" ` +
    `fill="${color}" text-anchor="middle" ${extra.attributes ?? ''}>${esc(str)}</text>`
  );
}

export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke = 'none',
  radius = 8,
  width = 3
): string {
  return (
    `<rect x="${round(x)}" y="${round(y)}" width="${round(Math.max(0, w))}" ` +
    `height="${round(h)}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`
  );
}

export const show = (at: number): string => setAttr('opacity', 1, at);

export const hide = (at: number): string => setAttr('opacity', 0, at);

export const fade = (from: number, to: number, dur = 0.5, begin = 0): string =>
  animateValue({ attributeName: 'opacity', from, to, dur, begin });

export const animateAttr = (
  name: string,
  from: number | string,
  to: number | string,
  dur = 0.45,
  begin = 0
): string =>
  animateValue({ attributeName: name, from, to, dur, begin, roundValues: true });

export const animated = (element: string, animations: string): string => {
  if (!animations) return element;
  const tagMatch = element.match(/^<(\w+)/);
  const tag = tagMatch ? tagMatch[1] : 'g';
  return element.replace(/\/>$/, '>' + animations + '</' + tag + '>');
};

export const pulse = (begin: number): string =>
  animateTransform({
    type: 'scale',
    values: [1, 1.14, 1],
    times: [0, 0.45, 1],
    ease: [STANDARD, STANDARD],
    begin,
    dur: 0.65,
  });

export const markBox = (
  x: number,
  y: number,
  width: number,
  stroke: string,
  fill: string
): string =>
  `<rect x="${round(x - 3)}" y="${round(y - 32)}" ` +
  `width="${round(width + 6)}" height="42" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;

// Starts `from` units right of its place and slides home after `begin`.
export const settle = (markup: string, from: number, begin: number): string =>
  from
    ? `<g transform="translate(${round(from)} 0)">` +
      animateTransform({ type: 'translate', from: `${round(from)} 0`, to: '0 0', begin, dur: 0.3 }) +
      `${markup}</g>`
    : markup;

export const glide = (markup: string, dx: number, begin: number, dur: number): string =>
  dx
    ? `<g>` +
      animateTransform({ type: 'translate', from: '0 0', to: `${round(dx)} 0`, begin, dur }) +
      `${markup}</g>`
    : markup;

// Scales markup about a point, from `from` to `to`, during [begin, begin + dur].
export const scaleAbout = (
  markup: string,
  x: number,
  y: number,
  from: number,
  to: number,
  begin: number,
  dur: number
): string =>
  `<g transform="translate(${round(x)} ${round(y)})">` +
  `<g transform="scale(${from})">` +
  animateTransform({ type: 'scale', from, to, begin, dur }) +
  `<g transform="translate(${round(-x)} ${round(-y)})">${markup}</g></g></g>`;

/** `a` mixed with `b` by `t`, both `#rrggbb`; `a` as it is otherwise. */
export function mix(a: string, b: string, t: number): string {
  const hex = /^#[0-9a-f]{6}$/i;
  if (!hex.test(a) || !hex.test(b)) return a;
  const rgb = (h: string): number[] => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, k) => Math.round(v + (y[k] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Letters in `markup` drawn bold, with a halo in `halo` that keeps them clear of what is under. */
export const bold = (markup: string, halo: string, size: number, weight = 700): string =>
  `<g font-weight="${weight}" stroke="${halo}" stroke-width="${round(size * 0.22)}" ` +
  `stroke-linejoin="round" paint-order="stroke">${markup}</g>`;

/** A rect with `attrs` that sweeps left to right from `begin` over `dur`, as a highlighter draws. */
export const swept = (x: number, y: number, w: number, h: number, attrs: string, begin: number, dur: number): string =>
  `<rect x="${round(x)}" y="${round(y)}" height="${round(h)}" width="0" ${attrs}>` +
  animateValue({ attributeName: 'width', from: 0, to: round(w), dur, begin }) +
  '</rect>';

/** Pulses `markup` about `(cx, cy)` starting at `Math.max(0, begin)` seconds. */
export const pulseAbout = (cx: number, cy: number, markup: string, begin: number): string =>
  `<g transform="translate(${round(cx)} ${round(cy)})"><g>${pulse(Math.max(0, begin))}` +
  `<g transform="translate(${round(-cx)} ${round(-cy)})">${markup}</g></g></g>`;

/** Swaps `before` for `after` instantaneously at `at` seconds (or renders `after` when not animating). */
export const swapAt = (at: number, before: string, after: string, animate = true): string => {
  if (!animate) return after;
  return (before ? `<g>${hide(at)}${before}</g>` : '') + `<g opacity="0">${show(at)}${after}</g>`;
};

/** Triangle arrowhead whose tip sits at `(tipX, tipY)`, pointing at `deg` degrees. */
export const arrowhead = (
  tipX: number,
  tipY: number,
  deg: number,
  color: string,
  length = 10,
  halfWidth = 5
): string =>
  `<path d="M ${-length} ${-halfWidth} L 0 0 L ${-length} ${halfWidth} Z" fill="${color}" ` +
  `transform="translate(${round(tipX)} ${round(tipY)})${deg ? ` rotate(${round(deg)})` : ''}"/>`;

export interface HatchPatternOptions {
  fill?: string;
  tint?: string;
  tintOpacity?: number;
  strokeOpacity?: number;
  /** Animations of the pattern itself, such as of the `x` that shifts its stripes. */
  animations?: string;
}

/** 45-degree diagonal hatch `<pattern>` of square `size` with optional background/tint fill. */
export function hatchPattern(
  id: string,
  size: number,
  stroke: string,
  strokeWidth: number,
  opts: HatchPatternOptions = {}
): string {
  const half = size / 2;
  const strokeOp = opts.strokeOpacity !== undefined ? ` stroke-opacity="${opts.strokeOpacity}"` : '';
  return (
    `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    (opts.animations ?? '') +
    (opts.fill ? `<rect width="${size}" height="${size}" fill="${opts.fill}"/>` : '') +
    (opts.tint
      ? `<rect width="${size}" height="${size}" fill="${opts.tint}"${opts.tintOpacity !== undefined ? ` fill-opacity="${opts.tintOpacity}"` : ''}/>`
      : '') +
    `<line x1="${half}" y1="0" x2="${half}" y2="${size}" stroke="${stroke}"${strokeOp} stroke-width="${strokeWidth}"/>` +
    '</pattern>'
  );
}
