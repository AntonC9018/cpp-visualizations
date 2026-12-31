// Function execution view: stack frames, suspended callers, and the call choreography (#92).
import { codeName } from '../../core/arrays.ts';
import { type Span, type TraceOperation, type TraceStep, escapeRegExp } from '../../core/trace_format.ts';
import type { ModelStep, ModelSuspended } from '../addresses.ts';
import { animateMotion, animateTransform } from '../anim/track.ts';
import { CELL, CODE_CHAR, CODE_GUTTER, CODE_SIZE, MAX_SCALE, STACK, STACK_BELOW, STRIPES, SUSPENDED, T } from '../constants.ts';
import { type Geometry, type PlacedFrame, type PlacedRect, type TypeTarget, frameMinWidth, frameOfName } from '../geometry.ts';
import { type PreparedModel, animationSeconds, arrival, copies, fills, departure, returnTiming, scoped, stepSeconds } from '../model.ts';
import { code, lineEdge, spanBoxes, statementSpan, tether } from '../parts/code_panel.ts';
import { transfers, valueToken } from '../parts/flights.ts';
import { type SceneContext, dim, previousLine, weakMemo } from '../parts/focus.ts';
import { arrows } from '../parts/links.ts';
import { gaps, memory, undefinedBadge } from '../parts/memory_cells.ts';
import { output } from '../parts/output.ts';
import { type CopyFlight, exprBackground, pane, paneText, replaceSpan } from '../parts/pane.ts';
import {
  addressText,
  animateAttr,
  animated,
  arrowhead,
  esc,
  fade,
  format,
  hatchPattern,
  hide,
  rect,
  round,
  swapAt,
  text,
} from '../svg.ts';
import { describe as describeStep } from './default.ts';
import type { TraceView } from './index.ts';

/** When entering a call draws its jump to the callee's header; its first line follows. */
const JUMP = { begin: 0.05, end: 0.05 + T.jump } as const;
/** When the callee's frame widens for its locals, which fade in as it finishes. */
const WIDEN = { begin: JUMP.end - 0.7, dur: 0.7 } as const;

// ---------------------------------------------------------------------------------------------
// Activations: which frames show at each step, and what their cells still hold.

type FrameState = 'live' | 'dead';

interface Shown {
  /** The frames drawn, one per depth: the last allocated there, live or torn down. */
  frames: Map<string, FrameState>;
  /** The frames whose locals have been allocated, at entry. */
  entered: Set<string>;
  /** What shows faint in a cell without a value, by name: a torn-down frame's last values, and in
   * a live frame what an earlier one left there, or `?` over untouched memory. */
  ghosts: Map<string, string>;
  /** The live cells whose ghost stands in for the value they do not have. */
  unwritten: Set<string>;
}

const frameOfKey = (name: string): string => frameOfName({ name });

const activations = weakMemo<PreparedModel, Shown[]>(m => {
  const depth = new Map(m.frames.map(frame => [frame.id, frame.depth]));
  const occupant: string[] = ['main'];
  const live = new Set(['main']);
  const entered = new Set(['main']);
  // The last value each cell showed, and by address the values memory still holds.
  const last = new Map<string, string>();
  const held = new Map<number, { size: number; value: string }>();
  const cells = new Map(m.leaves.map(leaf => [leaf.name, leaf]));
  /** A cell's bytes were written: what they held is gone, and `value`, if known, takes its place. */
  const overwrite = ({ address, size }: { address: number; size: number }, value: string | null): void => {
    for (const [at, left] of held) if (at < address + size && address < at + left.size) held.delete(at);
    if (value !== null) held.set(address, { size, value });
  };
  const out: Shown[] = [];
  for (const step of m.steps) {
    const op = step.op ?? null;
    const written = (name: string): boolean => fills(op) && (name === op.name || name.startsWith(`${op.name}.`));
    if (op?.kind === 'alloc') {
      const d = depth.get(op.frame) ?? 0;
      occupant[d] = op.frame;
      live.add(op.frame);
    } else if (op?.kind === 'enter') {
      entered.add(op.frame);
    } else if (op?.kind === 'return') {
      live.delete(op.frame);
    }
    const ghosts = new Map<string, string>();
    const unwritten = new Set<string>();
    for (const [name, value] of Object.entries(step.values)) {
      const leaf = cells.get(name);
      if (!leaf) continue;
      const frame = frameOfKey(name);
      if (value === null && !live.has(frame) && last.has(name)) ghosts.set(name, last.get(name)!);
      const known = value !== null && value !== '?';
      if (known) overwrite(leaf, String(value));
      else if (value === '?' && written(name)) overwrite(leaf, null);
      const left = held.get(leaf.address);
      if (!known && live.has(frame) && left?.size === leaf.size) {
        ghosts.set(name, left.value);
        unwritten.add(name);
      } else if (value === '?' && live.has(frame)) {
        ghosts.set(name, '?');
        unwritten.add(name);
      }
      // A frame torn down keeps what its cells last showed, a value or a ghost.
      if (unwritten.has(name)) last.set(name, ghosts.get(name)!);
      if (known) last.set(name, String(value));
    }
    const frames = new Map<string, FrameState>();
    for (const id of occupant) if (id) frames.set(id, live.has(id) ? 'live' : 'dead');
    out.push({ frames, entered: new Set(entered), ghosts, unwritten });
  }
  return out;
});

/** The keys of every parameter, which show from allocation, before their frame is entered. */
const params = weakMemo<PreparedModel, Set<string>>(
  m => new Set(m.trace.variables.filter(v => v.param).map(v => scoped(v.name, v.frame)))
);

/** Whether a cell or group named `name` shows at `shown`. */
function visible(m: PreparedModel, shown: Shown, name: string): boolean {
  const frame = frameOfKey(name);
  if (!shown.frames.has(frame)) return false;
  return shown.entered.has(frame) || params(m).has(name.split('.')[0]) || shown.unwritten.has(name);
}

/** The whole geometry each scoped one was cut from, which reads names unqualified. */
const unscoped = new WeakMap<Geometry, Geometry>();
const baseOf = (g: Geometry): Geometry => unscoped.get(g) ?? g;

/** `g` with its names read in the frame `frame`, as `a` in `add#1` reads `a@add#1`. */
function readIn(g: Geometry, frame: string | undefined): Geometry {
  const base = baseOf(g);
  const read: Geometry = { ...g, owner: token => base.owner(scoped(token, frame)) };
  unscoped.set(read, base);
  return read;
}

/** The width of `f` at `shown`: before it is entered, only its parameters have room. */
function frameWidth(m: PreparedModel, g: Geometry, shown: Shown, f: PlacedFrame): number {
  if (shown.entered.has(f.id)) return f.w;
  const boxes = [...g.leaves, ...g.groups].filter(box => frameOfKey(box.name) === f.id);
  const allocated = boxes.filter(box => visible(m, shown, box.name));
  if (allocated.length === boxes.length) return f.w;
  const right = Math.max(f.x, ...allocated.map(box => box.x + box.w));
  return Math.min(f.w, Math.max(frameMinWidth(f.fn), right + STACK.side - f.x));
}

/** The geometry with only what shows at `shown`, its names read in the frame `frame`. */
function scopedGeometry(m: PreparedModel, whole: Geometry, shown: Shown, frame: string | undefined): Geometry {
  const g = baseOf(whole);
  const show = (name: string): boolean => visible(m, shown, name);
  const frames = g.frames
    .filter(placed => shown.frames.has(placed.id))
    .map(placed => ({ ...placed, w: frameWidth(m, g, shown, placed) }));
  const hasRoom = ([x, w, , owner]: Geometry['gaps'][number]): boolean => {
    if (owner === undefined) return true;
    const frame = frames.find(f => f.id === owner);
    return frame !== undefined && x + w <= frame.x + frame.w;
  };
  const cut: Geometry = {
    ...g,
    leaves: g.leaves.filter(leaf => show(leaf.name)),
    groups: g.groups.filter(group => show(group.name)),
    gaps: g.gaps.filter(hasRoom),
    typeLabels: g.typeLabels.filter(label => show(label.name)),
    tags: g.tags.filter(tag => show(tag.target)),
    frames,
    typeTargets: [...g.typeTargets.filter(t => t.group === undefined || show(t.group)), ...sliverTargets(m, g, shown)],
  };
  unscoped.set(cut, g);
  return readIn(cut, frame);
}

// ---------------------------------------------------------------------------------------------
// Context

/**
 * The frame a source line names its variables in: the running activation of its function,
 * else the innermost waiting one, else the function's first, as recursion shares a range.
 */
function frameOfLine(m: PreparedModel, step: TraceStep, line: number): string {
  const covers = (f: PreparedModel['frames'][number] | undefined): boolean =>
    f !== undefined && f.fn !== 'main' && f.line <= line && line <= f.end;
  const active = [step.frame, ...(step.stack ?? []).map(s => s.frame).reverse()];
  const frame =
    active.map(id => m.frames.find(f => f.id === id)).find(covers) ?? m.frames.find(f => covers(f));
  return frame?.id ?? 'main';
}

export function resolveContext(c: SceneContext): SceneContext {
  const shown = activations(c.m)[c.index];
  const g = scopedGeometry(c.m, c.g, shown, c.step.frame);
  const lines = new Map<string, Geometry>();
  const lineContext = (line: number): SceneContext => {
    const frame = frameOfLine(c.m, c.step, line);
    let lg = lines.get(frame);
    if (!lg) lines.set(frame, (lg = readIn(g, frame)));
    return { ...c, g: lg };
  };
  return { ...c, g, lineContext };
}

/** The context a pane of the frame `frame` is read in, as a waiting caller's. */
const frameContext = (c: SceneContext, frame: string): SceneContext => ({ ...c, g: readIn(c.g, frame) });

/** The context of the step before, for what fades out as this one starts. */
function previousContext(c: SceneContext): SceneContext | null {
  if (!c.prev) return null;
  const shown = activations(c.m)[c.index - 1];
  return {
    ...c, index: c.index - 1, step: c.prev, g: scopedGeometry(c.m, c.g, shown, c.prev.frame), op: null, animate: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Stack frames

const BOOKKEEPING = 16;

function sliverTargets(m: PreparedModel, g: Geometry, shown: Shown): TypeTarget[] {
  return g.frames
    .filter(placed => placed.sliver && shown.frames.has(placed.id))
    .map(placed => {
      const frame = m.frames.find(f => f.id === placed.id)!;
      const call = m.steps.find(step => step.op?.kind === 'call' && step.op.frame === frame.id);
      const caller = call?.stack?.at(-1);
      const base = frame.base ?? 0;
      const callerFn = caller ? (m.frames.find(f => f.id === caller.frame)?.fn ?? 'main') : 'main';
      return {
        ...placed.sliver!,
        type: '',
        note: [
          `${base}–${base + 7}  saved bp`,
          `${base + 8}–${base + BOOKKEEPING - 1}  return address (${callerFn}:${(caller?.line ?? 0) + 1})`,
        ].join('\n'),
      };
    });
}

/**
 * A frame's box: a sharp-cornered outline under a header bar naming its function. Entering the
 * function widens it from `oldWidth`, making room for the locals before they appear.
 */
function stackFrame(c: SceneContext, f: PlacedFrame, state: FrameState, active: boolean, oldWidth = f.w): string {
  const { P } = c;
  const dead = state === 'dead';
  const stroke = active ? P.read : dead ? P.deadStroke : P.muted;
  const dash = dead ? ' stroke-dasharray="6 5"' : '';
  const header = active ? P.read : dead ? 'none' : P.deadStroke;
  const widening = oldWidth === f.w ? '' : animateAttr('width', oldWidth, f.w, WIDEN.dur, WIDEN.begin);
  const box = (height: number, fill: string, opacity: number, name = ''): string =>
    animated(
      `<rect${name && ` class="${name}"`} x="${round(f.x)}" y="${round(f.y)}" width="${round(oldWidth)}" height="${round(height)}" ` +
        `fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="2"${dash}/>`,
      widening
    );
  let out = box(f.h, dead ? 'none' : P.panel, 0.35, 'cv-frame') + box(STACK.header, header, active ? 0.3 : 0.45);
  out += text(f.x + 10, f.y + STACK.header - 7, f.fn, 17, active ? P.fg : P.muted);
  if (f.sliver) out += sliver(c, f.sliver, dead);
  return dead ? `<g opacity="0.55">${out}</g>` : out;
}

/** The callee's bookkeeping bytes, between it and its caller: hatched, with a hover note. */
function sliver(c: SceneContext, s: PlacedRect, dead: boolean): string {
  const { P } = c;
  const lines = [0.3, 0.5, 0.7]
    .map(k => `<circle cx="${round(s.x + s.w / 2)}" cy="${round(s.y + s.h * k)}" r="1.8" fill="${P.muted}"/>`)
    .join('');
  return (
    `<rect x="${round(s.x)}" y="${round(s.y)}" width="${round(s.w)}" height="${round(s.h)}" ` +
    `fill="${P.deadFill}" stroke="${P.deadStroke}" stroke-width="1.5"${dead ? ' stroke-dasharray="4 4"' : ''}/>` +
    lines
  );
}

function frames(c: SceneContext): string {
  const shown = activations(c.m)[c.index];
  const before = c.animate && c.index > 0 ? activations(c.m)[c.index - 1] : shown;
  const oldFrames = previousContext(c)?.g.frames;
  const active = c.step.frame ?? 'main';
  const op = c.op;
  let out = '';
  for (const f of c.g.frames) {
    const state = shown.frames.get(f.id)!;
    const oldWidth = c.animate ? oldFrames?.find(old => old.id === f.id)?.w : undefined;
    const drawn = stackFrame(c, f, state, f.id === active, oldWidth);
    if (!before.frames.has(f.id) || (op?.kind === 'alloc' && op.frame === f.id)) {
      // A frame allocated in place of an old one fades in after the function name highlights.
      out += `<g opacity="0">${fade(0, 1, 0.4, 0.28)}${drawn}</g>`;
    } else if (before.frames.get(f.id) !== state && op?.kind === 'return') {
      const was = stackFrame(c, f, before.frames.get(f.id)!, true);
      const at = arrival(op);
      out += `<g>${fade(1, 0, 0.5, at)}${was}</g><g opacity="0">${fade(0, 1, 0.5, at)}${drawn}</g>`;
    } else {
      out += drawn;
    }
  }
  return out;
}

/**
 * What cells still hold, faint, where nothing live does: torn-down and stale values. Drawn over
 * the cells, whose fill would hide them; a cell holding a ghost shows no live value.
 */
function ghosts(c: SceneContext): string {
  const { g, P, op } = c;
  const shown = activations(c.m)[c.index];
  const before = c.animate && c.index > 0 ? activations(c.m)[c.index - 1] : null;
  const ghost = (leaf: Geometry['leaves'][number], value: string, fresh: boolean): string => {
    let markup = '';
    // Under a fresh '?', the value it does not hold yet sits hatched behind it.
    if (fresh) {
      markup += `<rect x="${round(leaf.x + 6)}" y="${round(leaf.y + 6)}" width="${round(leaf.w - 12)}" height="${round(leaf.h - 12)}" fill="url(#${hatchId(c)})" opacity="0.6"/>`;
    }
    const maxSize = Math.max(26, Math.round(leaf.h * 0.38));
    const size = Math.min(maxSize, (leaf.w - 14) / (value.length * 0.6));
    if (leaf.kind === 'ptr' && value !== '?') {
      return markup + addressText(leaf.x + leaf.w / 2, leaf.y + leaf.h / 2 + size / 3, value, size, P.grey, leaf.w - 14,
        { classes: 'cv-ghost', attributes: `font-style="italic" opacity="${fresh ? 0.75 : 0.6}"` });
    }
    return markup +
      `<text class="cv-ghost" x="${round(leaf.x + leaf.w / 2)}" y="${round(leaf.y + leaf.h / 2 + size / 3)}" font-size="${round(size)}" ` +
      `fill="${P.grey}" font-style="italic" text-anchor="middle" opacity="${fresh ? 0.75 : 0.6}">${esc(value)}</text>`;
  };
  let out = '';
  for (const leaf of g.leaves) {
    const now = shown.ghosts.get(leaf.name);
    const was = before?.ghosts.get(leaf.name);
    if (now !== undefined) {
      const drawn = ghost(leaf, now, shown.unwritten.has(leaf.name));
      // An indeterminate value written here takes the place of the value or ghost when it lands.
      const old = was === undefined ? '' : ghost(leaf, was, true);
      out += dim(c, leaf.name, before && was !== now && fills(op) ? swapAt(arrival(op), old, drawn) : drawn);
      continue;
    }
    // A cell written over a ghost keeps showing it until the value lands.
    if (was !== undefined && before!.unwritten.has(leaf.name) && fills(op)) {
      out += dim(c, leaf.name, `<g>${hide(arrival(op))}${ghost(leaf, was, true)}</g>`);
    }
  }
  return out;
}

let idSeq = 0;
const modelId = weakMemo<PreparedModel, string>(() => `cv-calls-${++idSeq}`);
/** A document-unique id for this player's `kind` of definition. */
const sceneId = (c: SceneContext, kind: string): string => `${modelId(c.m)}-${kind}`;
const hatchId = (c: SceneContext): string => sceneId(c, 'stale');

const hatch = (c: SceneContext): string =>
  `<defs>${hatchPattern(hatchId(c), 9, c.P.deadStroke, 2)}</defs>`;

/** A step whose cells without a value of their own show their ghost, not `?` or nothing. */
function unghosted(c: SceneContext): SceneContext {
  const shown = activations(c.m)[c.index];
  const values = { ...c.step.values };
  for (const name of shown.unwritten) values[name] = ' ';
  // What a write starts from: the cells that had only a ghost the step before.
  const prev = c.prev && c.index > 0 ? { ...c.prev, values: { ...c.prev.values } } : c.prev;
  if (prev) for (const name of activations(c.m)[c.index - 1].unwritten) prev.values[name] = ' ';
  return { ...c, step: { ...c.step, values }, prev };
}

/** Reading a cell no one wrote is undefined behaviour: a badge says so over it. */
function undefinedRead(c: SceneContext): string {
  const op = c.step.op;
  if (op?.kind !== 'read' || !op.indeterminate) return '';
  const cell = c.g.box(op.name);
  return cell ? undefinedBadge(c, cell, c.animate ? arrival(op) - 0.3 : null) : '';
}

/** `g` with only the cells, structs and type labels whose names `keep` keeps. */
const only = (g: Geometry, keep: (name: string) => boolean): Geometry => ({
  ...g,
  leaves: g.leaves.filter(leaf => keep(leaf.name)),
  groups: g.groups.filter(group => keep(group.name)),
  typeLabels: g.typeLabels.filter(label => keep(label.name)),
  gaps: [],
});

/**
 * A frame allocated in place of a torn-down one: the old frame, cells and all, fades out as the
 * new one fades in over it, so memory that stays is never left blank.
 */
function replaced(c: SceneContext): string {
  const prev = previousContext(c);
  if (!c.animate || c.op?.kind !== 'alloc' || !prev) return '';
  const shown = activations(c.m)[c.index];
  const before = activations(c.m)[prev.index];
  const gone = prev.g.frames.filter(f => !shown.frames.has(f.id));
  if (!gone.length) return '';
  const ids = new Set(gone.map(f => f.id));
  const held = unghosted({ ...prev, g: only(prev.g, name => ids.has(frameOfKey(name))) });
  return (
    `<g>${fade(1, 0, 0.4, 0.28)}` +
    gone.map(f => stackFrame(prev, f, before.frames.get(f.id)!, false)).join('') +
    memory(held) + ghosts(held) +
    '</g>'
  );
}

/** Cells that appear this step, allocated or entered, fade in over the rest. */
function cells(raw: SceneContext): string {
  const c = unghosted(raw);
  const prev = previousContext(c);
  const drawn = (part: SceneContext): string => memory(part) + ghosts(part);
  if (!c.animate || !prev) return drawn(c) + undefinedRead(c);
  // A cell or struct shown the step before stays; the rest fade in. Names are full keys, so a
  // struct's outline is its group's own, never a field's.
  const before = new Set([...prev.g.leaves, ...prev.g.groups].map(box => box.name));
  const fresh = (name: string): boolean => !before.has(name);
  const old = { ...c, g: only(c.g, name => !fresh(name)) };
  const appearing = { ...c, g: only(c.g, fresh), op: null };
  const height = c.g.leaves[0]?.h ?? CELL;
  const gapsIn = (part: Geometry['gaps']): string => gaps({ ...c, g: { ...c.g, gaps: part } }, height);
  const begin = c.op?.kind === 'enter' ? JUMP.end - 0.2 : 0.3;
  return (
    gapsIn(c.g.gaps.filter(gap => prev.g.gaps.includes(gap))) +
    drawn(old) +
    `<g opacity="0">${fade(0, 1, 0.4, begin)}${gapsIn(c.g.gaps.filter(gap => !prev.g.gaps.includes(gap)))}${drawn(appearing)}</g>` +
    paramHighlights(c) +
    undefinedRead(c)
  );
}

/** Top-level scalar and struct parameter boxes belonging to `frame`. */
function frameParamBoxes(
  m: PreparedModel,
  g: Geometry,
  frame: string
): { leaves: Geometry['leaves']; groups: Geometry['groups'] } {
  const frameParams = params(m);
  return {
    leaves: g.leaves.filter(leaf => frameOfKey(leaf.name) === frame && !leaf.group && frameParams.has(leaf.name)),
    groups: g.groups.filter(group => frameOfKey(group.name) === frame && !group.parent && frameParams.has(group.name)),
  };
}

/** Highlight newly created parameter cells and struct parameters for their frame during `alloc`. */
function paramHighlights(c: SceneContext): string {
  const { m, g, op } = c;
  if (op?.kind !== 'alloc') return '';
  const { leaves, groups } = frameParamBoxes(m, g, op.frame);
  let out = '';
  for (const leaf of leaves) {
    out +=
      `<rect x="${round(leaf.x + 2)}" y="${round(leaf.y + 2)}" width="${round(leaf.w - 4)}" height="${round(leaf.h - 4)}" fill="${leaf.color}" opacity="0.22"/>` +
      `<rect x="${round(leaf.x + 1.5)}" y="${round(leaf.y + 1.5)}" width="${round(leaf.w - 3)}" height="${round(leaf.h - 3)}" fill="none" stroke="${leaf.color}" stroke-width="3"/>`;
  }
  for (const group of groups) {
    out +=
      `<rect x="${round(group.x - 4)}" y="${round(group.y - 4)}" width="${round(group.w + 8)}" height="${round(group.h + 8)}" rx="6" fill="${group.color}" opacity="0.16"/>` +
      `<rect x="${round(group.x - 4)}" y="${round(group.y - 4)}" width="${round(group.w + 8)}" height="${round(group.h + 8)}" rx="6" fill="none" stroke="${group.color}" stroke-width="3"/>`;
  }
  if (!out) return '';
  return c.animate ? `<g opacity="0">${fade(0, 1, 0.25, 0.32)}${out}</g>` : out;
}

// ---------------------------------------------------------------------------------------------
// The code: parameter beams, jump arcs and implicit returns

/** The span of a function header's parameter list, inside its parentheses. */
function paramSpan(source: string): Span | null {
  const open = source.indexOf('(');
  const close = source.lastIndexOf(')');
  return open < 0 || close <= open + 1 ? null : [open + 1, close];
}

const codeX = (g: Geometry, line: number, col: number): number => {
  const row = g.codeRows[line].find(r => r.start <= col && col <= r.end) ?? g.codeRows[line][0];
  return g.code.x + CODE_GUTTER + (row.indent + col - row.start) * CODE_CHAR;
};

/** The span of a function name before `(` in a source or pane line. */
function fnNameSpan(source: string, fn: string): Span | null {
  const match = new RegExp(`\\b(${escapeRegExp(fn)})(?=\\s*\\()`).exec(source);
  return match && match.index !== undefined ? [match.index, match.index + fn.length] : null;
}

/** Function-name highlights on definition headers: on call resolution (`alloc`) and while entered. */
function fnHighlights(c: SceneContext): string {
  const { m, g, P, step, op } = c;
  let out = '';
  const highlighted = new Set<string>();
  const boxFor = (line: number, fn: string, strokeWidth: number): string => {
    const span = fnNameSpan(m.source[line] ?? '', fn);
    if (!span) return '';
    return spanBoxes(g, line, span)
      .map(
        ([x, y, w, h]) =>
          `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="5" ` +
          `fill="${P.read}" fill-opacity="0.18" stroke="${P.read}" stroke-width="${strokeWidth}"/>`
      )
      .join('');
  };

  // Before parameters are created (`alloc`), highlight the callee's definition name immediately.
  if (op?.kind === 'alloc') {
    const target = m.frames.find(f => f.id === op.frame);
    if (target) {
      const box = boxFor(target.line, target.fn, 2);
      if (box) {
        highlighted.add(target.id);
        out += c.animate ? `<g opacity="0">${fade(0, 1, 0.18, 0)}${box}</g>` : box;
      }
    }
  }

  // Highlight each entered callee's function name on its header (bright on enter, subtle while active).
  const stack = step.stack ?? [];
  const running = [...stack.slice(1).map(s => s.frame), step.frame].filter(Boolean) as string[];
  for (const id of running) {
    if (id === 'main' || highlighted.has(id)) continue;
    const callee = m.frames.find(f => f.id === id);
    if (!callee) continue;
    const fresh = c.animate && op?.kind === 'enter' && op.frame === callee.id;
    const box = boxFor(callee.line, callee.fn, fresh ? 2 : 1.5);
    if (!box) continue;
    highlighted.add(id);
    if (fresh) {
      out += `<g opacity="0">${fade(0, 1, 0.2, JUMP.end - 0.15)}${fade(1, 0.38, 0.35, JUMP.end + 0.5)}${box}</g>`;
    } else {
      out += `<g opacity="0.38">${box}</g>`;
    }
  }
  return out;
}

/** Before parameters are created (`alloc`), highlight the function name in the expression pane. */
function callNameHighlight(c: SceneContext): string {
  const { m, g, P, step, op } = c;
  if (op?.kind !== 'alloc') return '';
  const target = m.frames.find(f => f.id === op.frame);
  if (!target) return '';
  let span: Span | null = null;
  const callStep = m.steps.find(s => s.op?.kind === 'call' && s.op.frame === op.frame);
  if (callStep?.op?.kind === 'call') {
    const start = callStep.op.span[0];
    if (step.pane.slice(start, start + target.fn.length) === target.fn) {
      span = [start, start + target.fn.length];
    }
  }
  if (!span) span = fnNameSpan(step.pane, target.fn);
  if (!span) return '';
  const bx = g.tx + span[0] * g.paneChar - 3;
  const bw = (span[1] - span[0]) * g.paneChar + 6;
  const box = `<rect x="${round(bx)}" y="${round(g.ty - 32)}" width="${round(bw)}" height="42" rx="6" fill="${P.read}" fill-opacity="0.18" stroke="${P.read}" stroke-width="2"/>`;
  return c.animate ? `<g opacity="0">${fade(0, 1, 0.18, 0)}${box}</g>` : box;
}

/** At allocation, the header's parameters light, and beams join them to their new cells. */
function beams(c: SceneContext): string {
  const { m, g, P, op } = c;
  if (op?.kind !== 'alloc') return '';
  const frame = m.frames.find(f => f.id === op.frame)!;
  const span = paramSpan(m.source[frame.line]);
  if (!span) return '';
  // A box on each row the parameters wrap onto; the beams leave the last one's end.
  const boxes = spanBoxes(g, frame.line, span);
  if (!boxes.length) return '';
  const paramBoxes = boxes
    .map(([x, y, w, h]) => `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="6" fill="${P.write}" fill-opacity="0.12" stroke="${P.write}" stroke-width="2"/>`)
    .join('');
  let out = c.scroll ? `<g clip-path="url(#${c.scroll.clip})">${paramBoxes}</g>` : paramBoxes;
  const [bx, by, bw, bh] = boxes.at(-1)!;
  const offWindow = c.scroll !== undefined && (by + bh < g.code.y || by > g.code.y + g.code.h);
  const startX = offWindow ? g.code.x + g.code.w : bx + bw + 1;
  const startY = c.scroll !== undefined
    ? Math.max(g.code.y + 8, Math.min(g.code.y + g.code.h - 8, by + bh / 2))
    : by + bh / 2;
  const { leaves, groups } = frameParamBoxes(m, g, op.frame);
  for (const box of [...leaves, ...groups]) {
    out += `<path d="M ${round(startX)} ${round(startY)} L ${round(box.x + box.w / 2)} ${round(box.y)}" stroke="${P.write}" stroke-width="1.6" opacity="0.6" fill="none"/>`;
  }
  return `<g opacity="0">${fade(0, 1, 0.25, 0.28)}${fade(1, 0, 0.35, T.alloc - 0.1)}${out}</g>`;
}

/**
 * Dashed arcs left of the code, from each waiting call's line to the header it jumped to. The arc
 * of the call being entered draws itself in, already dashed, and its head lands with it.
 */
function jumps(c: SceneContext): string {
  const { m, g, P, step, op } = c;
  const stack = step.stack ?? [];
  const running = [...stack.slice(1).map(s => s.frame), step.frame].filter(Boolean) as string[];
  let out = '';
  stack.forEach((s, k) => {
    const callee = m.frames.find(f => f.id === running[k]);
    // The call has not jumped yet while its caller's pane steps aside.
    if (!callee || (op?.kind === 'call' && k === stack.length - 1)) return;
    const from = lineEdge(g, s.line);
    const to = lineEdge(g, callee.line);
    const x = g.code.x + 8;
    const bend = x - 14 - 6 * k;
    const tip = x + 4;
    const HEAD = 8;
    // The curve levels out before the header, so its last stretch runs straight into the head.
    const level = bend + 6;
    const d =
      `M ${round(x)} ${round(from)} C ${round(bend)} ${round(from)}, ${round(bend)} ${round(to)}, ` +
      `${round(level)} ${round(to)} H ${round(tip - HEAD + 1)}`;
    const arc = `<path d="${d}" fill="none" stroke="${P.read}" stroke-width="1.8" stroke-dasharray="5 5" opacity="0.75"/>`;
    const head = arrowhead(tip, to, 0, P.read, HEAD, 4.5);
    const fresh = c.animate && op?.kind === 'enter' && op.frame === callee.id;
    if (!fresh) {
      out += arc + head;
      return;
    }
    const mask = sceneId(c, `jump-${k}`);
    out +=
      `<defs><mask id="${mask}" maskUnits="userSpaceOnUse">` +
      `<path d="${d}" fill="none" stroke="#fff" stroke-width="6" data-grow="${JUMP.begin}" data-dur="${T.jump}"/>` +
      `</mask></defs>` +
      `<g mask="url(#${mask})">${arc}</g>` +
      `<g opacity="0">${fade(0, 1, 0.15, JUMP.end - 0.1)}${head}</g>`;
  });
  return out;
}

interface ImplicitReturnPill {
  x: number;
  y: number;
  w: number;
  size: number;
  label: string;
}

function implicitReturnGeom(c: SceneContext): ImplicitReturnPill | null {
  const { m, g, step } = c;
  const frame = m.frames.find(f => f.id === (step.frame ?? 'main'));
  if (!frame || step.line !== frame.end || step.op || !/^return\b/.test(step.pane)) return null;
  const label = step.pane + ';';
  const size = CODE_SIZE * 0.7;
  const w = label.length * size * 0.6 + 16;
  const x = codeX(g, frame.end, 0) + 4 * CODE_CHAR;
  const y = g.lineY(frame.end) - size - 5;
  return { x, y, w, size, label };
}

/** The `return;` or `return 0;` the code leaves implicit, as a pill above the closing brace. */
function implicitReturn(c: SceneContext): string {
  const pillGeom = implicitReturnGeom(c);
  if (!pillGeom) return '';
  const { m, P } = c;
  const { x, y, w, size, label } = pillGeom;
  const pill =
    `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(size + 8)}" rx="4" ` +
    `fill="${P.writeFill}" stroke="${P.write}" stroke-width="1.4" stroke-dasharray="3 3"/>` +
    `<text x="${round(x + 8)}" y="${round(y + size + 1)}" font-size="${round(size)}" fill="${P.write}" font-style="italic">${esc(label)}</text>`;
  return c.animate && copies(m.steps, c.index) ? `<g opacity="0">${fade(0, 1, 0.25, 0.05)}${pill}</g>` : pill;
}

// ---------------------------------------------------------------------------------------------
// The suspended callers' panes

const stripesId = (c: SceneContext): string => sceneId(c, 'waiting');

/**
 * The stripes of the waiting panes' borders. They move while a step animates, by a whole number
 * of stripes, so the settled step and the next one continue where they stop.
 */
function stripes(c: SceneContext): string {
  const { m, P, step, prev } = c;
  if (!step.stack?.length && !prev?.stack?.length) return '';
  const dur = c.animate ? animationSeconds(m.steps, c.index) : 0;
  const travel = STRIPES.size * Math.max(1, Math.round((dur * STRIPES.speed) / STRIPES.size));
  return `<defs>${hatchPattern(stripesId(c), STRIPES.size, P.tether, STRIPES.width, {
    fill: P.panel,
    animations: dur > 0 ? animateAttr('x', 0, travel, dur) : '',
  })}</defs>`;
}

/** A waiting pane's box, its striped border inside `at`. */
function stripedBox(c: SceneContext, at: PlacedRect): string {
  const inset = SUSPENDED.border / 2;
  return rect(
    at.x + inset,
    at.y + inset,
    at.w - SUSPENDED.border,
    at.h - SUSPENDED.border,
    c.P.pane,
    `url(#${stripesId(c)})`,
    5,
    SUSPENDED.border
  );
}

/** A caller's pane, waiting: smaller, its border striped, its call lit. */
function suspendedPane(c: SceneContext, s: ModelSuspended, at: PlacedRect): string {
  const { P } = c;
  const size = round(c.g.paneSize * SUSPENDED.scale);
  const char = c.g.paneChar * SUSPENDED.scale;
  const x = at.x + 12;
  const y = at.y + at.h / 2 + size * 0.36;
  return (
    `<g class="cv-suspended">` +
    stripedBox(c, at) +
    rect(x + s.call[0] * char - 3, at.y + 5, (s.call[1] - s.call[0]) * char + 6, at.h - 10, P.highlight, 'none', 4) +
    paneText(frameContext(c, s.frame), x, y, s, 0, s.pane.length, size) +
    `</g>`
  );
}

/**
 * A suspended pane growing back into the pane: its striped frame becomes the pane over the
 * callee's, and its text lands where the pane's goes.
 */
function descendingPane(c: SceneContext, s: ModelSuspended, from: PlacedRect, op: TraceOperation): string {
  const { g } = c;
  const { begin, landed } = returnTiming(op);
  const dur = landed - begin;
  const k = SUSPENDED.scale;
  const size = round(g.paneSize * k);
  const x = from.x + 12;
  const y = from.y + from.h / 2 + size * 0.36;
  const to = g.pane;
  const inset = SUSPENDED.border / 2;
  const morph = (name: string, a: number, b: number): string => animateAttr(name, a, b, dur, begin);
  const frame = animated(
    stripedBox(c, from),
    morph('x', from.x + inset, to.x) +
      morph('y', from.y + inset, to.y) +
      morph('width', from.w - SUSPENDED.border, to.w) +
      morph('height', from.h - SUSPENDED.border, to.h) +
      morph('rx', 5, 8) +
      morph('stroke-opacity', 1, 0)
  );
  // Drawn at the origin, then placed: scaled from the suspended size up to the pane's.
  const caller = frameContext(c, s.frame);
  const content = exprBackground(caller, 0, 0, s.call) + paneText(caller, 0, 0, s);
  return (
    `<g>${hide(landed)}${frame}<g transform="translate(${round(x)} ${round(y)})">` +
    animateTransform({ type: 'translate', from: `${round(x)} ${round(y)}`, to: `${round(g.tx)} ${round(g.ty)}`, begin, dur }) +
    `<g transform="scale(${k})">${animateTransform({ type: 'scale', from: k, to: 1, begin, dur })}` +
    content +
    '</g></g></g>'
  );
}

/** Where a suspended pane goes, for `stack` callers waiting: the bottom slots of the stack. */
const slot = (g: Geometry, depth: number, k: number): PlacedRect => g.suspended[g.suspended.length - depth + k];

interface Glide {
  from: PlacedRect;
  begin: number;
  dur: number;
}

/**
 * How the `k`th waiting pane moves to its slot as the stack grows or shrinks: up as a call's pane
 * joins below it, or down in lockstep with the one a return brings back. Null when it stays.
 */
function glide(c: SceneContext, k: number): Glide | null {
  const { g, step, prev, op } = c;
  const depth = step.stack?.length ?? 0;
  const oldDepth = prev?.stack?.length ?? 0;
  if (!c.animate || !op || depth === oldDepth || k >= oldDepth) return null;
  const from = slot(g, oldDepth, k);
  if (op.kind !== 'return') return { from, begin: 0, dur: T.call - 0.1 };
  const { begin, landed } = returnTiming(op);
  return { from, begin, dur: landed - begin };
}

function paneStack(c: SceneContext): string {
  const { g, step, op } = c;
  const stack = step.stack ?? [];
  let out = '';
  stack.forEach((s, k) => {
    const at = slot(g, stack.length, k);
    const drawn = suspendedPane(c, s, at);
    if (c.animate && op?.kind === 'call' && k === stack.length - 1) {
      out += `<g opacity="0">${fade(0, 1, 0.3, T.call - 0.3)}${drawn}</g>`;
      return;
    }
    const moving = glide(c, k);
    if (!moving) {
      out += drawn;
      return;
    }
    const { from, begin, dur } = moving;
    const start = `0 ${round(from.y - at.y)}`;
    out += `<g transform="translate(${start})">${animateTransform({ type: 'translate', from: start, to: '0 0', begin, dur })}${drawn}</g>`;
  });
  return out;
}

/** The panes moving between the pane and the stack, drawn over the pane. */
function paneMotions(c: SceneContext): string {
  const { g, step, prev, op } = c;
  const stack = step.stack ?? [];
  let out = '';
  if (c.animate && op?.kind === 'call' && prev) {
    // The caller's pane shrinks up into the stack.
    const to = slot(g, stack.length, stack.length - 1);
    const k = SUSPENDED.scale;
    const dx = to.x + 12 - g.tx * k;
    const dy = to.y + to.h / 2 + 4 - g.ty * k;
    out +=
      `<g>${fade(1, 0, 0.25, T.call - 0.25)}<g>` +
      animateTransform({ type: 'translate', from: '0 0', to: `${round(dx)} ${round(dy)}`, dur: T.call - 0.1 }) +
      `<g>${animateTransform({ type: 'scale', from: 1, to: k, dur: T.call - 0.1 })}` +
      paneText(frameContext(c, prev.frame ?? 'main'), g.tx, g.ty, { ...prev, expr: null }) +
      '</g></g></g>';
  }
  if (c.animate && op?.kind === 'return' && prev) {
    // The caller's pane comes back down and grows into the pane, replacing the callee's.
    const callers = prev.stack ?? [];
    const s = callers.at(-1);
    if (s) out += descendingPane(c, s, slot(g, callers.length, callers.length - 1), op);
  }
  return out;
}

/** Thin tethers from each waiting call's line to its pane in the stack. */
function stackTethers(c: SceneContext): string {
  const { g, P, step } = c;
  const stack = step.stack ?? [];
  const right = g.code.x + g.code.w;
  return stack
    .map((s, k) => {
      const x = round(right + (g.stacked ? 12 + 3 * k : 14 + 4 * k));
      const path = (at: PlacedRect): string =>
        `M ${round(right + 5)} ${round(lineEdge(g, s.line))} H ${x} V ${round(at.y + at.h / 2)} H ${round(g.stacked ? at.x + at.w : at.x)}`;
      const d = path(slot(g, stack.length, k));
      const moving = glide(c, k);
      const from = moving ? path(moving.from) : d;
      return animated(
        `<path class="cv-stack-tether" d="${from}" fill="none" stroke="${P.tether}" stroke-width="1.4" opacity="0.7"/>`,
        moving ? animateAttr('d', from, d, moving.dur, moving.begin) : ''
      );
    })
    .join('');
}

// ---------------------------------------------------------------------------------------------
// Flights: arguments into parameters, return values back into the call

function callFlights(c: SceneContext): string {
  const { g, op, prev } = c;
  if (!op || !prev) return '';
  const centre = (span: Span): number => g.tx + ((span[0] + span[1]) / 2) * g.paneChar;
  const ty = g.ty - 11;
  if (op.kind === 'return' && 'value' in op) {
    const s = prev.stack?.at(-1);
    if (!s) return '';
    const end = { x: centre(s.call), y: ty };
    // Out of the evaluated return expression, or the callee's frame when the pane has none.
    const retPrefix = /^return\s+/.exec(prev.pane);
    const from = retPrefix?.[0].length ?? 0;
    const frame = c.g.frames.find(f => f.id === op.frame);
    let start: { x: number; y: number };
    if (retPrefix) start = { x: centre([from, from + op.value.length]), y: ty };
    else if (frame) start = { x: frame.x + frame.w / 2, y: frame.y + frame.h - 20 };
    else return '';
    const addresses = prev.addresses.map(([s, e]): Span => [s - from, e - from]);
    return returnFlight(c, op, op.value, addresses, start, { x: retPrefix ? start.x : end.x, y: ty + RETURN_DROP }, end);
  }
  return '';
}

/** How far below the pane's text a returned value waits for its caller's pane. */
const RETURN_DROP = 66;
/** The least CSS px code shrinks to rather than wrap. */
const CODE_FLOOR_PX = 12;
/** The room under the pane that the dropped value takes. */
const RETURN_FOOT = 44;

type Point = { x: number; y: number };

/**
 * A returned value's flight: it drops out of the callee's pane, waits while the caller's pane
 * comes down, then rises into the call. Each leg leaves a trail drawn in behind the value.
 */
function returnFlight(c: SceneContext, op: TraceOperation, value: string, addresses: Span[], start: Point, drop: Point, end: Point): string {
  const { P } = c;
  const { drop: leave, begin, rise } = returnTiming(op);
  const at = arrival(op);
  const p = (...values: number[]): string => values.map(round).join(' ');
  const down = `M ${p(start.x, start.y)} L ${p(drop.x, drop.y)}`;
  const up = `M ${p(drop.x, drop.y)} Q ${p(end.x, drop.y)}, ${p(end.x, end.y)}`;
  const upRelative = `M 0 0 Q ${p(end.x - drop.x, 0)}, ${p(end.x - drop.x, end.y - drop.y)}`;
  const trail = (d: string, from: number, dur: number): string =>
    `<g opacity="0.7">${fade(0.7, 0, 0.25, at - 0.1)}` +
    `<path d="${d}" fill="none" stroke="${P.read}" stroke-width="4" stroke-linecap="round" data-grow="${round(from)}" data-dur="${round(dur)}"/></g>`;
  return (
    trail(down, leave, begin - 0.05 - leave) +
    trail(up, rise, at - rise) +
    `<g opacity="0">${fade(0, 1, 0.12, leave)}${hide(at)}<g>` +
    animateMotion({ path: down, begin: leave, dur: begin - 0.05 - leave }) +
    `<g>${animateMotion({ path: upRelative, begin: rise, dur: at - rise })}` +
    valueToken(c, value, P.read, addresses) +
    '</g></g></g>'
  );
}

/** The pane: as the default view draws it, but entering a call copies its first line in. */
function callPane(c: SceneContext): string {
  const { op } = c;
  const copying = c.animate && (copies(c.m.steps, c.index) || op?.kind === 'enter');
  if (op?.kind === 'call') return pane({ ...c, op: null, prev: null }, false);
  const waiting = c.prev?.stack?.at(-1);
  if (op?.kind === 'return' && c.animate && waiting) {
    // The callee's pane gives way to the caller's, its call lit until the value lands in it.
    const at = arrival(op);
    const { landed } = returnTiming(op);
    const caller: ModelStep = { ...c.step, pane: waiting.pane, addresses: waiting.addresses, expr: waiting.call, op: null };
    const calling = frameContext({ ...c, op: null, prev: caller }, waiting.frame);
    const { g } = c;
    // A value takes the call's place as an evaluation's result takes its operands'; without
    // one, the caller's pane is already what it shows next.
    const arrived = 'value' in op
      ? exprBackground(calling, g.tx, g.ty, c.step.expr, caller.expr, at + 0.1) +
        replaceSpan(calling, caller, waiting.call, at, at - 0.35)
      : pane({ ...c, op: null, prev: null }, false);
    return (
      `<g class="cv-pane">${rect(g.pane.x, g.pane.y, g.pane.w, g.pane.h, c.P.pane)}</g>` +
      swapAt(landed, previousPane(c), arrived)
    );
  }
  const pill = copying ? implicitReturnGeom(c) : null;
  const flight: CopyFlight = pill
    ? { x: pill.x + 8, y: pill.y + pill.size + 1, scale: pill.size / c.g.paneSize }
    : op?.kind === 'enter'
      ? { begin: JUMP.end - 0.1 }
      : {};
  return pane(c, copying, flight) + callNameHighlight(c);
}

function previousPane(c: SceneContext): string {
  const prev = previousContext(c);
  return prev ? pane({ ...prev, prev: null }, false) : '';
}

// ---------------------------------------------------------------------------------------------
// The view

/** Entering a call lights the callee's whole first line, the line its pane copies. */
function highlightSpans(c: SceneContext): { span?: Span; oldSpan?: Span } {
  const { m, step, prev } = c;
  const whole = (s: TraceStep): Span | undefined =>
    s.op?.kind === 'enter' ? statementSpan(m.source[s.line]) : undefined;
  return { span: whole(step), oldSpan: c.animate && prev ? whole(prev) : undefined };
}

export function scene(c: SceneContext): string {
  const oldLine = previousLine(c);
  return (
    hatch(c) +
    stripes(c) +
    code(c, oldLine, { ...highlightSpans(c), underlay: fnHighlights(c), overlay: implicitReturn(c) }) +
    jumps(c) +
    beams(c) +
    stackTethers(c) +
    tether(c, oldLine) +
    replaced(c) +
    frames(c) +
    arrows(c) +
    cells(c) +
    paneStack(c) +
    callPane(c) +
    paneMotions(c) +
    output(c) +
    transfers(c) +
    callFlights(c)
  );
}

/** A frame's function, as its activation's key reads: `add` for `add#1`. */
const fnOf = (c: SceneContext, frame: string): string => c.m.frames.find(f => f.id === frame)?.fn ?? frame;

export function describe(c: SceneContext): string {
  const { S } = c;
  // `c.op` is null on a settled step; the description is of the step all the same.
  const op = c.step.op;
  if (op?.kind === 'alloc' || op?.kind === 'call' || op?.kind === 'enter' || op?.kind === 'return') {
    return format(S[op.kind], { ...op, frame: fnOf(c, op.frame) });
  }
  if (op?.kind === 'pass') return format(S.pass, { ...op, name: codeName(op.name.split('@')[0]) });
  if (op && 'name' in op && typeof op.name === 'string') {
    return describeStep({ ...c, step: { ...c.step, op: { ...op, name: op.name.replace(/@[^.]+/, '') } as TraceStep['op'] } });
  }
  return describeStep(c);
}

export const CALLS_VIEW: TraceView = {
  sizing: { stackBelow: STACK_BELOW, maxScale: MAX_SCALE },
  byteOrder: false,
  // A returned value drops under the pane while its caller's pane comes down.
  geometry: m => ({
    codeScroll: true,
    // Function headers run long: code shrinks a little, or frames stack, before lines wrap.
    codeFloorPx: CODE_FLOOR_PX,
    paneFoot: m.steps.some(s => s.op?.kind === 'return' && 'value' in s.op) ? RETURN_FOOT : 0,
  }),
  resolveContext,
  scene,
  describe,
  stepSeconds: (m, index) => stepSeconds(m.steps, index),
};
