// Unified value-flight primitive: optional faded guide trail + animated token along a path.
import { type CubicBezier, STANDARD, animateMotion, animateValue, setAttr } from './track.ts';

export interface FlightTrailOptions {
  color: string;
  width?: number;
  opacity?: number;
  fadeIn?: number;
  fadeOut?: number;
  fadeOutAt?: number;
  dataMemEnd?: 'start' | 'end';
}

export interface FlightOptions {
  path: string;
  begin: number;
  dur: number;
  end?: number;
  token: string;
  fadeIn?: number;
  hideAt?: number;
  ease?: CubicBezier;
  dataMemEnd?: 'start' | 'end';
  trail?: FlightTrailOptions;
}

export function flight(opts: FlightOptions): string {
  const end = opts.end ?? opts.begin + opts.dur;
  const hideAt = opts.hideAt ?? end;
  const ease = opts.ease ?? STANDARD;
  const memAttr = opts.dataMemEnd ? { 'data-mem-end': opts.dataMemEnd } : undefined;

  let out = '';
  if (opts.trail) {
    const t = opts.trail;
    const peak = t.opacity ?? 0.5;
    const trailIn = t.fadeIn ?? 0.2;
    const trailOut = t.fadeOut ?? 0.25;
    const trailOutAt = t.fadeOutAt ?? end;
    const trailMemAttr = t.dataMemEnd ?? opts.dataMemEnd;
    const memTag = trailMemAttr ? ` data-mem-end="${trailMemAttr}"` : '';
    out +=
      `<g opacity="0">` +
      animateValue({ attributeName: 'opacity', from: 0, to: peak, dur: trailIn, begin: opts.begin }) +
      animateValue({ attributeName: 'opacity', from: peak, to: 0, dur: trailOut, begin: trailOutAt }) +
      `<path${memTag} d="${opts.path}" fill="none" stroke="${t.color}" stroke-width="${t.width ?? 2.4}"/>` +
      '</g>';
  }

  const appear =
    opts.fadeIn !== undefined
      ? animateValue({ attributeName: 'opacity', from: 0, to: 1, dur: opts.fadeIn, begin: opts.begin })
      : setAttr('opacity', 1, opts.begin);

  out +=
    `<g opacity="0">${appear}${setAttr('opacity', 0, hideAt)}` +
    opts.token +
    animateMotion({
      path: opts.path,
      begin: opts.begin,
      dur: opts.dur,
      ease,
      attrs: memAttr,
    }) +
    '</g>';

  return out;
}
