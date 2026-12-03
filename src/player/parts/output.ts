// Stdout console panel and print-flight rendering.
import { CHAR } from '../constants.ts';
import { fade, glyphs, round, show, text } from '../svg.ts';
import { valueBox } from './flights.ts';
import type { SceneContext } from './focus.ts';

export function output(c: SceneContext): string {
  const { g, P, S, step, prev, op } = c;
  if (!step.stdout) return '';
  const [ox, oy] = g.out;
  const label = S.output;
  const vx = ox + (label.length + 1) * 26 * CHAR;
  const printing = op && op.kind === 'print';
  const shown = printing && prev ? prev.stdout : step.stdout;
  let out =
    (printing && (!prev || !prev.stdout) ? `<g opacity="0">${fade(0, 1, 0.25)}` : '<g>') +
    text(ox, oy, label, 26, P.muted) +
    '</g>';
  shown.split('\n').forEach((line, i) => {
    out += text(vx, oy + i * 36, line, c.g.paneSize, P.fg);
  });
  if (printing && op.kind === 'print') {
    const lines = shown.split('\n');
    const x = vx + lines[lines.length - 1].length * c.g.paneChar;
    const y = oy + (lines.length - 1) * 36;
    const sx = g.tx + ((op.span[0] + op.span[1]) / 2) * c.g.paneChar;
    const w = op.value.length * c.g.paneChar;
    const p = (...values: number[]): string => values.map(round).join(' ');
    out += valueBox(
      c,
      op.value.trim() ? op.value : glyphs(op.value),
      P.muted,
      `M ${p(sx, g.ty - 11)} C ${p(sx, y - 30)}, ${p(x + w / 2, g.ty + 20)}, ${p(x + w / 2, y - 11)}`,
      0.2,
      0.7,
      0.9
    );
    out += `<g opacity="0">${show(0.9)}${text(x, y, op.value, c.g.paneSize, P.fg)}</g>`;
  }
  return out;
}
