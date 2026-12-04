// Frame containers: struct groups (and future stack frames) behind one primitive.
import { FRAME } from '../constants.ts';
import { type PlacedGroup, frameOf } from '../geometry.ts';
import { rect, text } from '../svg.ts';
import { type SceneContext, dim } from './focus.ts';

export function structFrame(
  c: SceneContext,
  s: PlacedGroup,
  on: boolean,
  arrayGroup: boolean
): string {
  const { g, P } = c;
  const f = frameOf(s);
  const color = on ? (arrayGroup ? s.color : s.fieldColor || s.color) : null;
  return dim(
    c,
    // A nested struct's frame dims on its own, the outermost with its variable.
    s.parent ? s.name : s.top,
    rect(f.x, f.y, f.w, f.h, 'none', color || P.deadStroke, 6, FRAME.stroke) +
      (s.parent
        ? text(
            s.x + s.w / 2,
            f.y + f.h + 24,
            s.label,
            Math.min(g.fieldSize, 22),
            color || P.grey,
            'middle'
          )
        : text(s.x + s.w / 2, f.y + f.h + 32, s.label, g.nameSize, color || P.grey, 'middle'))
  );
}
