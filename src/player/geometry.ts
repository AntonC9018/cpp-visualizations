// Geometry and layout calculation for memory cells, struct frames, pointer arcs, and reference tags.
import type { TraceStep } from '../core/trace_format.ts';
import { budgetForColumns, type CodeRow, codeLayout, columnsForCode, placeCodeRows } from './code_layout.ts';
import {
  CELL,
  CHAR,
  CODE_CHAR,
  CODE_GUTTER,
  CODE_SIZE,
  LINE,
  PANE_MAX,
  PANE_MIN,
  FIELD_COLOURS,
  FRAME,
  GAP,
  LABEL,
  MARGIN,
  MAX_BYTE,
  MEMORY_WIDTH,
  NARROW_BYTE,
  NEST,
  type Palette,
  RISE,
  STACK,
  SUSPENDED,
  TAG,
  type TagStyle,
  VARIABLE_COLOURS,
} from './constants.ts';
import type { ModelFrame, ModelGroup, ModelItem, ModelLeaf, PreparedModel } from './model.ts';
import { round } from './svg.ts';

export interface PlacedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLeaf extends Omit<ModelLeaf, 'color' | 'fieldColor'>, PlacedRect {
  color: string;
  fieldColor: string | null;
}

export interface PlacedGroup extends Omit<ModelGroup, 'color' | 'fieldColor'>, PlacedRect {
  color: string;
  fieldColor: string | null;
  drop?: number;
}

export type PlacedBox = PlacedLeaf | PlacedGroup;

export interface CodeView {
  /** The visible height. */
  h: number;
  /** The code's full height. */
  contentH: number;
  maxScroll: number;
}

export type Gap = [x: number, w: number, y: number, frame?: string];

/** An activation's box: its header bar on top, its cells inside, its bookkeeping to its left. */
export interface PlacedFrame extends PlacedRect {
  id: string;
  fn: string;
  depth: number;
  /** The callee's bookkeeping bytes between it and its caller's frame; absent on `main`. */
  sliver?: PlacedRect;
}

export interface PointerLink {
  from: PlacedBox;
  to: PlacedBox;
  sx: number;
  ex: number;
  level: number;
  d: string;
  head: [number, number];
}

export interface PlacedTag {
  name: string;
  color: string;
  target: string;
  style: TagStyle;
  w: number;
  cx: number;
  level: string;
  row: number;
  y: number;
}

/** A type label under the name of a top-level variable: its centre and top. */
export interface TypeLabel {
  name: string;
  type: string;
  cx: number;
  top: number;
}

export interface TypeTarget extends PlacedRect {
  type: string;
  underline?: boolean;
  /** The struct in memory it covers, when it does not cover the name of a type. */
  group?: string;
  /** Text shown instead of the type's definition, as a frame's bookkeeping explains itself. */
  note?: string;
}

export interface FlushRow {
  startAddress: number;
  endAddress: number;
  y: number;
}

export type LayoutMode = 'auto' | 'side-by-side' | 'stacked';

/**
 * Caller-supplied layout parameters (via `window.CourseVisualizationConfig`, `data-cv-*` host
 * attributes, or `new Player(host, trace, layout)`). Omitted fields adapt automatically to the
 * container width and viewport height.
 */
export interface LayoutConfig {
  /** Force side-by-side, force stacked, or choose automatically based on readability. */
  layout?: LayoutMode;
  /** Maximum CSS height for the whole player (stage + controls). `null` or `0` disables height capping. */
  maxHeight?: number | null;
  /** Fraction of the viewport height (toolbars shown) used as default `maxHeight` (default 0.76). */
  maxViewportHeightFraction?: number;
  /** Maximum SVG scale (CSS px per SVG unit). Overrides the view's default scale cap. */
  maxScale?: number;
  /** Minimum CSS px width per flush byte before stacking or wrapping onto multiple rows. */
  minBytePx?: number;
  /** Minimum CSS px code font size before stacking a wide side-by-side flush trace. */
  minCodePx?: number;
  /** Target CSS px code font size when wrapping long source lines. */
  targetCodePx?: number;
  /** Expand small stacked cells (flush up to 170u×108u, boxed up to 48u/byte×88u). Defaults to true below 580px. */
  expandStackedCells?: boolean;
  /** Wrap stacked flush memory when total bytes exceed this count (defaults to 10 below 580px). */
  wrapFlushAbove?: number;
  /** Minimum SVG stage width in SVG units for stacked layouts. */
  minWidth?: number;
  /** Vertical spacing between source lines in SVG units (defaults to 56). */
  codeLineHeight?: number;
}

/** What a view changes about the default geometry (see `views.ts`). */
export interface GeometryOptions {
  /** Units per byte at least, so a byte has room for its hex. */
  minByteWidth?: number;
  /** Width of the code's neighbouring column at least. */
  minColumnWidth?: number;
  cellHeight?: number;
  /** Maximum cell height when flush bytes expand onto wide cells. */
  maxCellHeight?: number;
  /** Room under the pane's text, for the view's own drawing. */
  extraPaneHeight?: number;
  /** Extra room under memory's names and type labels before the pane (e.g. UB bracket). */
  extraMemBottom?: number;
  /** Per-row extra bottom clearance for flush address rows `[startAddress, endAddress)`. */
  extraRowBottom?: (startAddress: number, endAddress: number) => number;
  /** Lay top-level variables flush on a single byte-accurate row without artificial `GAP`. */
  flush?: boolean;
  /** Reserve trailing alignment padding width up to this exclusive address (requires `flush`). */
  minEndAddress?: number;
  /** Let long code scroll in a window no taller than the stage's height budget leaves it. */
  codeScroll?: boolean;
  /** Keep memory on one row. */
  skipWrap?: boolean;
  /** Extra room under the evaluation pane, before any output. */
  paneFoot?: number;
  /**
   * The least CSS px the code may shrink to so that its lines need not wrap. With it, the
   * arrangement weighs smaller unwrapped code, and a frames trace weighs its frames on rows of
   * their own, against wrapping.
   */
  codeFloorPx?: number;
  /** Effective CSS px per SVG unit cap, so stacked memory can fill the container width. */
  maxScale?: number;
  /** Maximum CSS height for the SVG stage, used to prefer wider/shorter layouts before shrinking. */
  maxStageHeight?: number | null;
  /** Target CSS px code font size when wrapping long lines. */
  targetCodePx?: number;
  /** Expand small stacked flush byte cells (up to 170u wide / 108u tall). */
  expandStackedCells?: boolean;
  /** Minimum readable CSS px per flush byte before wrapping stacked rows. */
  minBytePx?: number;
  /** Explicit byte-count threshold above which stacked flush memory wraps onto balanced rows. */
  wrapFlushAbove?: number;
  /** Minimum SVG stage width in SVG units for stacked layouts. */
  minWidth?: number;
  /** Vertical spacing between source lines in SVG units (defaults to 56). */
  codeLineHeight?: number;
  /**
   * The options for a drawing squeezed horizontally by a factor in `[minSqueeze, 1]`, when the
   * view can squeeze: a drawing too wide for its container then squeezes before it shrinks.
   */
  squeezed?: { min: number; options(squeeze: number): GeometryOptions };
}

interface ArrangeOptions extends GeometryOptions {
  /** Units the code may take, instead of what the container leaves it. */
  codeBudget?: number;
  /** A frames trace's frames each on a row of their own, one depth per row. */
  frameRows?: boolean;
}

export interface Geometry {
  stacked: boolean;
  /** How much the view squeezed its drawing horizontally (1: not at all). */
  squeeze: number;
  paneSize: number;
  paneChar: number;
  /** Units per byte on the memory row. */
  byteWidth: number;
  /** Whether top-level variables sit flush on a single contiguous byte row (or wrapped flush rows). */
  flush: boolean;
  /** Byte-address rows when `flush` is true (one entry per wrapped memory row). */
  flushRows: FlushRow[];
  isStruct(c: { fields?: unknown }): c is PlacedGroup;
  rise: number;
  width: number;
  height: number;
  code: PlacedRect;
  memX: number;
  memY: number;
  pane: PlacedRect;
  tx: number;
  ty: number;
  below: number;
  out: [number, number];
  lineY(i: number): number;
  codeRows: CodeRow[][];
  /** Alignment gaps: x, width, y, and the activation whose cells they lie between. */
  gaps: Gap[];
  /** A frames trace's activations, each drawn where its depth's frames go. */
  frames: PlacedFrame[];
  /** The code's visible window when it scrolls, its full height past it; null when it fits. */
  codeView: CodeView | null;
  /** Where each suspended caller's pane goes, outermost first, above the running one's. */
  suspended: PlacedRect[];
  leaves: PlacedLeaf[];
  groups: PlacedGroup[];
  box(name: string): PlacedBox | undefined;
  cellsOf(name: string): PlacedLeaf[];
  tags: PlacedTag[];
  owner(token: string): PlacedGroup | PlacedLeaf | PlacedTag | undefined;
  field(token: string): PlacedLeaf | PlacedGroup | undefined;
  typeTargets: TypeTarget[];
  typeLabels: TypeLabel[];
  nameSize: number;
  fieldSize: number;
}

export const frameOf = (
  s: PlacedRect & { rise: number; drop?: number }
): PlacedRect => ({
  x: s.x - FRAME.side,
  y: s.y - FRAME.top - s.rise * RISE.top,
  w: s.w + 2 * FRAME.side,
  h:
    s.h +
    FRAME.top +
    FRAME.bottom +
    s.rise * (RISE.top + RISE.bottom) +
    (s.drop || 0),
});

export const typeLabelWidth = (type: string, size: number): number => type.length * size * CHAR + 14;

/** A type label over a typed pane, its centre relative to the start of the pane's text. */
export interface PaneLabel {
  type: string;
  cx: number;
  size: number;
  slot: boolean;
  /** The first character of the part it types. */
  start: number;
  /** 0 just above the text, each next row one LABEL.row higher. */
  row: number;
}

/** How far left of the pane's text a label may reach and still sit inside the pane. */
export const PANE_LABEL_LEFT = -16;
const PANE_LABEL_MIN = 14;
const PANE_LABEL_GAP = 6;

const paneLabelWidth = (label: PaneLabel): number => typeLabelWidth(label.type, label.size);

/**
 * One label per typed part of a pane. Neighbours of one type that would collide share a label;
 * neighbours of different types shrink a little if that is enough. A label that would still
 * collide, or that the pane's left edge pushes into its neighbour, keeps its size and takes the
 * first row above where it fits.
 */
export function paneLabels(step: TraceStep, paneChar: number): PaneLabel[] {
  const labels: PaneLabel[] = [];
  const centres: number[] = [];
  for (const part of step.types ?? []) {
    const cx = ((part.span[0] + part.span[1]) / 2) * paneChar;
    const last = labels[labels.length - 1];
    const label: PaneLabel = {
      type: part.type,
      cx,
      size: LABEL.pane,
      slot: Boolean(part.slot),
      start: part.span[0],
      row: 0,
    };
    const gap = (): number =>
      label.cx - last.cx - PANE_LABEL_GAP - (paneLabelWidth(last) + paneLabelWidth(label)) / 2;
    if (last && gap() < 0 && last.type === label.type && !last.slot) {
      last.cx = (centres[centres.length - 1] + cx) / 2;
      continue;
    }
    if (last && gap() < 0) {
      const before = last.size;
      while (gap() < 0 && label.size > PANE_LABEL_MIN) {
        last.size = label.size = Math.min(last.size, label.size) - 1;
      }
      // Too long to sit side by side even small: full size, in a row above.
      if (gap() < 0) [last.size, label.size] = [before, LABEL.pane];
    }
    labels.push(label);
    centres.push(cx);
  }
  const edges: number[] = [];
  for (const label of labels) {
    const half = paneLabelWidth(label) / 2;
    label.cx = Math.max(label.cx, PANE_LABEL_LEFT + half);
    let row = 0;
    while (edges[row] !== undefined && label.cx - half < edges[row] + PANE_LABEL_GAP) row++;
    edges[row] = label.cx + half;
    label.row = row;
  }
  return labels;
}

/** The rows and the right edge the labels of every step need, relative to the pane's text. */
function paneLabelExtent(m: PreparedModel, paneChar: number): { rows: number; right: number } {
  let rows = 0;
  let right = 0;
  for (const step of m.typed ? m.steps : []) {
    for (const label of paneLabels(step, paneChar)) {
      rows = Math.max(rows, label.row + 1);
      right = Math.max(right, label.cx + paneLabelWidth(label) / 2);
    }
  }
  return { rows, right };
}

/**
 * The types under the names of top-level storage. A label takes the first row where it clears
 * the label before it, so a narrow cell's type drops below its neighbour's.
 */
function typeRows(
  m: PreparedModel,
  box: (name: string) => PlacedBox | undefined,
  rowOf?: Map<string, number>
): { labels: Array<Omit<TypeLabel, 'top'> & { row: number }>; height: number; rowHeights: Map<number, number> } {
  const labels: Array<Omit<TypeLabel, 'top'> & { row: number }> = [];
  const edgesByRow = new Map<number, number[]>();
  let maxRows = 0;
  for (const item of m.typed || m.trace.punning ? m.tops : []) {
    if (!item.type) continue;
    const at = box(item.name)!;
    const cx = at.x + at.w / 2;
    const half = typeLabelWidth(item.type, LABEL.memory) / 2;
    const memRow = rowOf?.get(item.name) ?? 0;
    let edge = edgesByRow.get(memRow);
    if (!edge) {
      edge = [];
      edgesByRow.set(memRow, edge);
    }
    let row = 0;
    while (edge[row] !== undefined && cx - half < edge[row] + 6) row++;
    edge[row] = cx + half;
    maxRows = Math.max(maxRows, edge.length);
    labels.push({ name: item.name, type: item.type, cx, row });
  }
  const rowHeights = new Map<number, number>();
  for (const [memRow, edge] of edgesByRow) {
    rowHeights.set(memRow, edge.length ? edge.length * LABEL.row + 6 : 0);
  }
  return { labels, height: maxRows ? maxRows * LABEL.row + 6 : 0, rowHeights };
}

export const labelWidth = (c: { address: number }): number =>
  String(c.address).length * 16 * CHAR;

export const labelCentre = (c: PlacedRect & { address: number }): [number, number] => [
  c.x + 3 + labelWidth(c) / 2,
  c.y - 18,
];

export const valueCentre = (c: PlacedRect): [number, number] => [
  c.x + c.w / 2,
  c.y + c.h / 2,
];

interface LinkProbe {
  memY: number;
  rise: number;
  leaves: PlacedLeaf[];
  isStruct(c: { fields?: unknown }): c is PlacedGroup;
  box(name: string): PlacedBox | undefined;
}

export function links(g: LinkProbe, step: TraceStep): PointerLink[] {
  const list: PointerLink[] = g.leaves
    .filter(l => l.kind === 'ptr' && step.targets[l.name] && g.box(step.targets[l.name]))
    .map(l => ({
      from: l,
      to: g.box(step.targets[l.name])!,
      sx: 0,
      ex: 0,
      level: 0,
      d: '',
      head: [0, 0] as [number, number],
    }));
  const centre = (c: PlacedRect): number => c.x + c.w / 2;
  const ports = new Map<
    string,
    { cell: PlacedBox; ends: Array<{ l: PointerLink; key: 'sx' | 'ex'; other: number }> }
  >();
  for (const l of list) {
    for (const [cell, other, key] of [
      [l.from, l.to, 'sx'],
      [l.to, l.from, 'ex'],
    ] as const) {
      if (!ports.has(cell.name)) ports.set(cell.name, { cell, ends: [] });
      ports.get(cell.name)!.ends.push({ l, key, other: centre(other) });
    }
  }
  // Ends leading left sit left of ends leading right; on each side the farther-reaching arc
  // sits nearer the centre and rises higher, so chains and shared pointees never cross.
  for (const { cell, ends } of ports.values()) {
    const side = (end: { other: number }): number => (end.other < centre(cell) ? 0 : 1);
    ends.sort((p, q) => side(p) - side(q) || q.other - p.other);
    const margin = Math.min(12, cell.w / 2);
    const left = cell.x + margin;
    const high = cell.x + cell.w - margin;
    const clearance = cell.x + 3 + labelWidth(cell) + 14;
    const intervals = ends.length - 1;
    // Fit every port on the cell, leaving room for its address when possible.
    const low = !g.isStruct(cell) && clearance + 20 * intervals <= high
      ? Math.max(left, clearance)
      : left;
    const spacing = intervals ? Math.min(20, (high - low) / intervals) : 0;
    const spread = spacing * intervals;
    const first = Math.min(Math.max(centre(cell) - spread / 2, low), high - spread);
    ends.forEach((end, i) => {
      end.l[end.key] = first + i * spacing;
    });
  }
  const range = (l: PointerLink): [number, number] => [
    Math.min(l.sx, l.ex),
    Math.max(l.sx, l.ex),
  ];
  for (const l of list) {
    const [a, b] = range(l);
    l.level = list.filter(o => o !== l && range(o)[0] >= a && range(o)[1] <= b).length;
    // An arc to a struct ends on its frame; an arc to a field passes through onto the field.
    const sy = l.from.y - 2;
    const ey = g.isStruct(l.to) ? frameOf(l.to).y - 1 : l.to.y - 3;
    const apex = g.memY - FRAME.top - g.rise * RISE.top - 84 - l.level * 40;
    l.d = `M ${round(l.sx)} ${sy} C ${round(l.sx)} ${apex}, ${round(l.ex)} ${apex}, ${round(l.ex)} ${ey - 9}`;
    l.head = [l.ex, ey];
  }
  return list;
}

interface RawTag {
  name: string;
  color: number;
  target: string;
  style: TagStyle;
  w: number;
  cx: number;
  level: string;
  row: number;
}

function tagRows(
  m: PreparedModel,
  box: (name: string) => PlacedBox | undefined
): { tags: RawTag[]; drop: Map<string, number>; height: number } {
  const bound = m.steps[m.steps.length - 1].refs || {};
  const tags: RawTag[] = [];
  const rows = new Map<string, number>();
  const drop = new Map<string, number>();
  for (const r of m.references) {
    const target = bound[r.name];
    if (!target) continue;
    const item = box(target)!;
    const style = target.includes('.') ? TAG.field : TAG.top;
    const w = Math.max(r.name.length * style.size * CHAR + 20, style.size + 18);
    const cx = item.x + item.w / 2;
    const level = target.includes('.') ? target.slice(0, target.lastIndexOf('.')) : '';
    let row = 0;
    while (
      tags.some(
        t => t.level === level && t.row === row && Math.abs(t.cx - cx) < (t.w + w) / 2 + 6
      )
    ) {
      row++;
    }
    tags.push({ ...r, target, style, w, cx, level, row });
    rows.set(target, Math.max(rows.get(target) || 0, row + 1));
  }
  const below = (name: string): number =>
    (rows.get(name) || 0) * (name.includes('.') ? TAG.field : TAG.top).step;
  const sink = (item: ModelItem): number => {
    const children = item.children || [];
    const inner = Math.max(0, ...children.map(child => below(child.name) + sink(child)));
    drop.set(item.name, inner);
    return inner;
  };
  const height = Math.max(0, ...m.tops.map(item => sink(item) + below(item.name)));
  return { tags, drop, height };
}

const WRAP_HEIGHT_FACTOR = 1.5;

interface Placed {
  spans: Map<string, [number, number]>;
  gaps: Gap[];
  width: number;
  /** Each activation's x, width and row, in a frames trace. */
  frames: Map<string, { x: number; w: number; row: number }>;
}

/** Lays an item's cells from `x`, recording their spans and the alignment gaps between them. */
function placer(byte: number, spans: Map<string, [number, number]>, gaps: Gap[]) {
  let row = 0;
  let frame: string | undefined;
  const unused = (x: number, bytes: number): number => {
    if (bytes > 0) gaps.push(frame === undefined ? [x, bytes * byte, row] : [x, bytes * byte, row, frame]);
    return Math.max(0, bytes) * byte;
  };
  const put = (item: ModelItem, x: number): number => {
    let w = item.size * byte;
    if (item.children) {
      let address = item.address;
      w = 0;
      for (const child of item.children) {
        w += unused(x + w, child.address - address);
        const pad = child.children ? NEST : 0;
        w += pad + put(child, x + w + pad) + pad;
        address = child.address + child.size;
      }
      w += unused(x + w, item.address + item.size - address);
    }
    spans.set(item.name, [x, w]);
    return w;
  };
  const at = (r: number, f?: string): void => {
    row = r;
    frame = f;
  };
  return { unused, put, at };
}

function placement(
  m: PreparedModel,
  byte: number,
  rowOf?: Map<string, number>,
  flush = false,
  minEndAddress?: number
): Placed {
  const spans = new Map<string, [number, number]>();
  const gaps: Gap[] = [];
  const gap = flush ? 0 : GAP;
  const { unused, put, at } = placer(byte, spans, gaps);
  let row = 0;
  let width = 0;
  let x = 0;
  let address: number | null = null;
  for (const item of m.tops) {
    const r = rowOf?.get(item.name) ?? 0;
    if (r !== row) {
      if (flush && address !== null && item.address > address) {
        x += unused(x, item.address - address);
        width = Math.max(width, x);
      }
      row = r;
      at(r);
      x = 0;
      address = null;
    }
    if (address !== null) x += unused(x, item.address - address) + gap;
    x += put(item, x);
    address = item.address + item.size;
    width = Math.max(width, x);
  }
  if (flush && minEndAddress !== undefined && address !== null && minEndAddress > address) {
    x += unused(x, minEndAddress - address);
    width = Math.max(width, x);
  }
  return { spans, gaps, width, frames: new Map() };
}

/** A frames trace's activations by depth: the frames one depth's place holds in turn. */
export const depths = (m: PreparedModel): ModelFrame[][] => {
  const out: ModelFrame[][] = [];
  for (const frame of m.frames) (out[frame.depth] ??= []).push(frame);
  return out;
};

/** The activation a cell's key names: `add#1` for `a@add#1.f`, `main` for no frame. */
export const frameOfName = (item: { name: string }): string => {
  const at = item.name.indexOf('@');
  return at < 0 ? 'main' : item.name.slice(at + 1).split('.')[0];
};

/** The least width of a frame: room for its function's name in the header bar. */
export const frameMinWidth = (fn: string): number => (fn.length + 2) * 15 * CHAR + 2 * STACK.side;

/**
 * Frames side by side, a depth's place as wide as its widest frame, rows breaking between
 * depths as `rowOfDepth` says. A depth's frames share its place: one call's frame after another's
 * reuses the same memory.
 */
function framePlacement(m: PreparedModel, byte: number, rowOfDepth: number[]): Placed {
  const spans = new Map<string, [number, number]>();
  const gaps: Gap[] = [];
  const frames = new Map<string, { x: number; w: number; row: number }>();
  const { unused, put, at } = placer(byte, spans, gaps);
  const item = new Map(m.tops.map(top => [top.name, top]));
  let x = 0;
  let row = 0;
  let width = 0;
  depths(m).forEach((level, d) => {
    const r = rowOfDepth[d] ?? 0;
    if (r !== row) {
      row = r;
      x = 0;
    } else if (d > 0) {
      x += STACK.between;
    }
    let w = 0;
    for (const frame of level) {
      at(r, frame.id);
      let fx = x + STACK.side;
      let address: number | null = null;
      for (const name of frame.names) {
        const top = item.get(name)!;
        if (address !== null) fx += unused(fx, top.address - address) + GAP;
        fx += put(top, fx);
        address = top.address + top.size;
      }
      w = Math.max(w, frameMinWidth(frame.fn), fx + STACK.side - x);
    }
    for (const frame of level) frames.set(frame.id, { x, w, row: r });
    x += w;
    width = Math.max(width, x);
  });
  return { spans, gaps, width, frames };
}

function typeTargets(
  m: PreparedModel,
  g: { code: PlacedRect; codeRows: CodeRow[][]; groups: PlacedGroup[] }
): TypeTarget[] {
  const names = Object.keys(m.types);
  if (!names.length) return [];
  const word = new RegExp(`\\b(${names.join('|')})\\b`, 'g');
  const targets: TypeTarget[] = [];
  m.source.forEach((source, i) => {
    for (const match of source.matchAll(word)) {
      const idx = match.index ?? 0;
      const row = g.codeRows[i].find(row => row.start <= idx && idx < row.end);
      if (!row) continue;
      targets.push({
        type: match[1],
        underline: true,
        x: g.code.x + CODE_GUTTER + (row.indent + idx - row.start) * CODE_CHAR,
        y: row.y - CODE_SIZE * 0.85,
        w: match[1].length * CODE_CHAR,
        h: CODE_SIZE * 1.2,
      });
    }
  });
  for (const s of [...g.groups].reverse()) {
    if (m.types[s.type]) targets.push({ type: s.type, group: s.name, ...frameOf(s) });
  }
  return targets;
}

function labelSize<T extends PlacedRect>(
  boxes: T[],
  label: (b: T) => string,
  size: number,
  apart: (b: T) => string = () => ''
): number {
  // Only neighbours on one row of memory, shown together, can collide: one frame's cells are
  // never shown with another's in its place.
  const sorted = [...boxes].sort((a, b) => apart(a).localeCompare(apart(b)) || a.y - b.y || a.x - b.x);
  let current = size;
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (a.y !== b.y || apart(a) !== apart(b)) continue;
    const room = b.x + b.w / 2 - (a.x + a.w / 2) - 8;
    const half = ((label(a).length + label(b).length) * CHAR) / 2;
    if (half * current > room) current = room / half;
  }
  return current;
}

const COLUMN_GAP = 56;
/** The fewest lines a scrolling code window shows. */
const LEAST_CODE_LINES = 6;

/**
 * The code's drawn height: all of it, or for a view that lets code scroll, what the stage's
 * height budget leaves at the scale the width allows, beside a column it never cuts short.
 */
function shownCodeHeight(
  stacked: boolean,
  viewport: number,
  options: GeometryOptions,
  codeH: number,
  lines: number,
  columnH: number,
  codeW: number,
  columnW: number
): number {
  if (!options.codeScroll || !options.maxStageHeight || viewport <= 0) return codeH;
  const width = stacked
    ? MARGIN + Math.max(codeW, columnW) + STACK_TETHER_WIDTH + MARGIN
    : MARGIN + codeW + COLUMN_GAP + columnW + MARGIN;
  const budget = options.maxStageHeight / Math.min(options.maxScale ?? 1, viewport / width);
  const room = stacked ? budget - columnH - 16 - 2 * MARGIN : Math.max(columnH, budget - 2 * MARGIN);
  const least = Math.min(codeH, (codeH / Math.max(1, lines)) * LEAST_CODE_LINES);
  return codeH > room + 1 ? Math.max(least, room) : codeH;
}
const STACK_TETHER_WIDTH = 30;
const FLUSH_BASE_BYTE = 84;
const FLUSH_MAX_BYTE = 170;
export const NARROW_STACK_BELOW = 580;

// The CSS px per unit the player draws `g` at: the container's width, the scale cap and the
// stage's height budget each bound it.
function drawnScale(g: Pick<Geometry, 'width' | 'height'>, viewport: number, options: GeometryOptions): number {
  const byHeight = options.maxStageHeight ? options.maxStageHeight / g.height : Infinity;
  return Math.min(options.maxScale ?? 1, viewport / g.width, byHeight);
}

/** A geometry before the squeeze that produced it is known. */
type Arranged = Omit<Geometry, 'squeeze'>;

/** Squeezes tried between 1 and a view's minimum. */
const SQUEEZE_STEP = 0.05;
/** The least gain in drawn scale a squeeze must buy. */
const SQUEEZE_GAIN = 1.05;

// The CSS px the code is meant to be drawn at: long lines wrap to keep it there.
function targetCodePx(stacked: boolean, viewport: number, options: GeometryOptions): number {
  const narrowStacked = stacked && (options.expandStackedCells ?? (viewport > 0 && viewport < NARROW_STACK_BELOW));
  return options.targetCodePx ?? (narrowStacked ? 15 : stacked ? 14 : 13);
}

// The arrangement drawn largest. A view that can squeeze its drawing horizontally does so only
// while the drawing is smaller than its code's target size, and only as far as the squeeze pays:
// it draws everything else larger but its squeezed parts narrower, so it is scored by both, and
// once the height budget or the scale cap binds, more squeeze only loses.
export function geometry(
  m: PreparedModel,
  P: Palette,
  stacked: boolean,
  viewport: number,
  options: GeometryOptions = {}
): Geometry {
  const { squeezed, ...rest } = options;
  const at = (squeeze: number): Geometry => ({
    ...wrapped(m, P, stacked, viewport, squeezed ? { ...rest, ...squeezed.options(squeeze) } : rest),
    squeeze,
  });
  const plain = at(1);
  if (!squeezed || viewport <= 0) return plain;
  const plainScale = drawnScale(plain, viewport, rest);
  if (plainScale >= targetCodePx(stacked, viewport, rest) / CODE_SIZE) return plain;
  let best = { g: plain, scale: plainScale, score: plainScale * plainScale };
  for (let squeeze = 1 - SQUEEZE_STEP; squeeze >= squeezed.min - 1e-9; squeeze -= SQUEEZE_STEP) {
    const g = at(Math.round(squeeze * 100) / 100);
    const scale = drawnScale(g, viewport, rest);
    // The drawing's scale, and the squeezed parts' width: the scale times the squeeze.
    const score = scale * scale * g.squeeze;
    if (score > best.score) best = { g, scale, score };
  }
  return best.scale >= plainScale * SQUEEZE_GAIN ? best.g : plain;
}

// The arrangement whose wrapped code, unwrapped line by line, is drawn largest.
// Wrapping keeps code legible across a narrow container, but each wrapped row makes the stage
// taller; once the stage's height budget binds, a wrap shrinks everything instead.
function wrapped(
  m: PreparedModel,
  P: Palette,
  stacked: boolean,
  viewport: number,
  options: GeometryOptions
): Arranged {
  if (options.codeFloorPx !== undefined && options.maxStageHeight && viewport > 0) {
    return leastWrapped(m, P, stacked, viewport, options, options.codeFloorPx);
  }
  let best = arrange(m, P, stacked, viewport, options);
  if (!options.maxStageHeight || viewport <= 0) return best;
  let bestScale = drawnScale(best, viewport, options);
  const longest = (g: Arranged) => Math.max(...g.codeRows.map(rows => rows.length));
  const lengths = [...new Set(m.source.map(line => line.length))].sort((a, b) => a - b);
  for (const length of lengths) {
    if (longest(best) === 1) break;
    const candidate = arrange(m, P, stacked, viewport, { ...options, codeBudget: budgetForColumns(length) });
    const scale = drawnScale(candidate, viewport, options);
    // Fewer wrapped rows are worth a hair of scale.
    if (scale >= bestScale * 0.99 && candidate.codeRows.flat().length < best.codeRows.flat().length) {
      best = candidate;
      bestScale = Math.max(bestScale, scale);
    }
  }
  return best;
}

/**
 * The arrangement whose code wraps least while drawn no smaller than `floorPx`: of those, the one
 * drawn largest. Code shrinks before it wraps, and frames move onto rows of their own, using the
 * height beside tall code, when that gives the code the width to stay unwrapped.
 */
function leastWrapped(
  m: PreparedModel,
  P: Palette,
  stacked: boolean,
  viewport: number,
  options: GeometryOptions,
  floorPx: number
): Arranged {
  const lengths = [...new Set(m.source.map(line => line.length))].sort((a, b) => b - a);
  const frameRows = m.frames.length > 0 && !stacked ? [false, true] : [false];
  const candidates: Arranged[] = [];
  for (const rows of frameRows) {
    candidates.push(arrange(m, P, stacked, viewport, { ...options, frameRows: rows }));
    for (const length of lengths) {
      candidates.push(arrange(m, P, stacked, viewport, { ...options, frameRows: rows, codeBudget: budgetForColumns(length) }));
    }
  }
  const scored = candidates.map(g => ({
    g,
    scale: drawnScale(g, viewport, options),
    wraps: g.codeRows.flat().length - g.codeRows.length,
  }));
  const readable = scored.filter(c => c.scale * CODE_SIZE >= floorPx);
  const pool = readable.length ? readable : scored;
  pool.sort((a, b) => a.wraps - b.wraps || b.scale - a.scale);
  return pool[0].g;
}

function arrange(
  m: PreparedModel,
  P: Palette,
  stacked: boolean,
  viewport: number,
  options: ArrangeOptions
): Arranged {
  const baseCellH = options.cellHeight ?? CELL;
  const extraPaneHeight = options.extraPaneHeight ?? 0;
  const extraMemBottom = options.extraMemBottom ?? 0;
  const flush = Boolean(options.flush);
  const minEndAddress = flush ? options.minEndAddress : undefined;
  if (flush && m.groups.length > 0) {
    throw new Error('flush byte layout does not support struct or array groups');
  }
  const gap = flush ? 0 : GAP;
  const minByteWidth = options.minByteWidth ?? 0;
  const isStruct = (c: { fields?: unknown }): c is PlacedGroup => Boolean(c.fields);
  const lineHeight = options.codeLineHeight !== undefined
    ? Math.max(36, Math.min(LINE, options.codeLineHeight))
    : LINE;
  const unwrapped = codeLayout(m.source, Infinity, lineHeight);
  const narrowStacked = stacked && (options.expandStackedCells ?? (viewport > 0 && viewport < NARROW_STACK_BELOW));
  // Preserve the natural line when it fits near the target size in CSS pixels.
  const targetCodeSize = targetCodePx(stacked, viewport, options);
  const canvasBudget = viewport > 0 ? viewport * CODE_SIZE / targetCodeSize : Infinity;
  const effectiveMaxScale = options.maxScale;
  const stackedColumnCap =
    stacked && viewport > 0 && effectiveMaxScale
      ? Math.max(0, viewport / effectiveMaxScale - 2 * MARGIN - STACK_TETHER_WIDTH)
      : 0;
  const minStackedColumnW =
    stacked && options.minWidth !== undefined && options.minWidth > 0
      ? Math.max(0, options.minWidth - 2 * MARGIN - STACK_TETHER_WIDTH)
      : 0;
  const codeByColumns = new Map<number, ReturnType<typeof codeLayout>>();
  const fitCode = (budget: number) => {
    if (unwrapped.width <= budget + CODE_CHAR) return unwrapped;
    const columns = columnsForCode(budget);
    let layout = codeByColumns.get(columns);
    if (!layout) {
      layout = codeLayout(m.source, columns, lineHeight);
      codeByColumns.set(columns, layout);
    }
    return layout;
  };
  const stackedCodeBudget = Math.max(minStackedColumnW, canvasBudget - 2 * MARGIN - STACK_TETHER_WIDTH);
  const initialCode = stacked ? fitCode(options.codeBudget ?? stackedCodeBudget) : unwrapped;
  const besideCode =
    stacked || !Number.isFinite(canvasBudget) ? 0 : canvasBudget - unwrapped.width - COLUMN_GAP - 2 * MARGIN;

  const widest = flush
    ? Math.max(minByteWidth, narrowStacked ? FLUSH_MAX_BYTE : FLUSH_BASE_BYTE)
    : Math.max(
        minByteWidth,
        narrowStacked || m.leaves.some(leaf => leaf.size < 4) ? NARROW_BYTE : MAX_BYTE
      );
  const rise = m.rise;
  const structs = m.groups.length > 0;
  const paneChars = Math.max(...m.steps.map(step => step.pane.length));
  const finalStdout = m.steps[m.steps.length - 1].stdout;
  // A frames trace wraps between depths; any other between top-level variables.
  const framed = m.frames.length > 0;
  const levels = framed ? depths(m) : [];
  const indexOf = new Map(m.tops.map((top, i) => [top.name, i]));
  const units: number[][] = framed
    ? levels.map(level => level.flatMap(frame => frame.names.map(name => indexOf.get(name)!)))
    : m.tops.map((_, i) => [i]);
  // Above a frame's cells, its header bar; below them, its bottom edge.
  const frameTop = framed ? STACK.header + 6 : 0;
  const frameBottom = framed ? STACK.bottom : 0;
  const deepest = Math.max(0, ...m.steps.map(step => step.stack?.length ?? 0));
  const stackH = deepest * (SUSPENDED.h + SUSPENDED.gap);
  const outputLines = finalStdout ? finalStdout.replace(/\n$/, '').split('\n') : [];
  const outputChars = Math.max(0, ...outputLines.map(line => line.length));

  // Memory may wrap onto more rows, between top-level variables, to use the height
  // the code beside it leaves empty. Only where nothing would cross rows: no pointers or
  // references, and no type labels.
  const canWrap =
    !stacked &&
    !options.skipWrap &&
    !flush &&
    units.length > 1 &&
    !m.typed &&
    m.references.length === 0 &&
    m.steps.every(step => Object.keys(step.targets).length === 0);
  const pitch =
    (structs ? baseCellH + FRAME.bottom + 32 : baseCellH + 34) +
    rise * RISE.bottom +
    (structs ? FRAME.top : 0) +
    30 +
    rise * RISE.top +
    // Frames on separate rows keep apart.
    (framed ? frameTop + frameBottom + 18 : 0);
  const flushRowBounds = (rows: number[][]): Array<{ start: number; end: number }> =>
    rows.map((row, r) => {
      const items = row.map(i => m.tops[i]);
      const start = items[0].address;
      const lastEnd = items[items.length - 1].address + items[items.length - 1].size;
      const nextStart = r + 1 < rows.length ? m.tops[rows[r + 1][0]].address : undefined;
      const end =
        nextStart !== undefined
          ? Math.max(lastEnd, nextStart)
          : minEndAddress !== undefined
            ? Math.max(lastEnd, minEndAddress)
            : lastEnd;
      return { start, end };
    });
  const plan = (unitRows: number[][]) => {
    const rows = unitRows.map(row => row.flatMap(u => units[u]));
    const rowOf = new Map<string, number>();
    rows.forEach((row, r) => row.forEach(i => rowOf.set(m.tops[i].name, r)));
    const rowOfDepth: number[] = [];
    unitRows.forEach((row, r) => row.forEach(u => (rowOfDepth[u] = r)));
    const place = (byte: number): Placed =>
      framed ? framePlacement(m, byte, rowOfDepth) : placement(m, byte, rowOf, flush, minEndAddress);
    const bounds = flush ? flushRowBounds(rows) : null;
    // The widest byte whose frames fit the budget. Their width grows with the byte, but not at
    // one rate: a header wider than its frame's bytes holds it until the bytes outgrow it.
    const framedByteFor = (budget: number): number => {
      const fits = (byte: number): boolean => framePlacement(m, byte, rowOfDepth).width <= budget;
      if (fits(widest)) return widest;
      if (!fits(minByteWidth)) return minByteWidth;
      let [lo, hi] = [minByteWidth, widest];
      while (hi - lo > 0.01) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const byteFor = (budget: number): number =>
      framed ? framedByteFor(budget) : Math.max(
        minByteWidth,
        Math.min(
          widest,
          ...rows.map((row, r) => {
            const items = row.map(i => m.tops[i]);
            const bytes = bounds
              ? bounds[r].end - bounds[r].start
              : (() => {
                  const lastEnd = items[items.length - 1].address + items[items.length - 1].size;
                  const spanEnd = minEndAddress !== undefined ? Math.max(lastEnd, minEndAddress) : lastEnd;
                  return spanEnd - items[0].address;
                })();
            const nested = m.groups.filter(s => s.parent && rowOf.get(s.top) === rowOf.get(items[0].name));
            return Math.max(1, (budget - gap * (items.length - 1) - 2 * NEST * nested.length) / bytes);
          })
        )
      );
    // The pane's text shrinks (down to PANE_MIN) rather than widen the drawing past what
    // memory and the other parts need: a long pane line otherwise shrinks code and memory too.
    const natural = place(byteFor(MEMORY_WIDTH)).width;
    const paneRoom = Math.max(360, natural + 48, minStackedColumnW);
    const paneSize = Math.max(
      PANE_MIN,
      Math.min(PANE_MAX, Math.floor((paneRoom - 48) / (paneChars * CHAR)))
    );
    const paneChar = paneSize * CHAR;
    const labelExtent = paneLabelExtent(m, paneChar);
    // Everything but memory: the column is at least this wide whatever memory does.
    const others = Math.max(
      360,
      options.minColumnWidth ?? 0,
      minStackedColumnW,
      paneChars * paneChar + 48,
      labelExtent.right + 24 - PANE_LABEL_LEFT,
      (P.outputLabel.length + 1) * 26 * CHAR + outputChars * paneChar + 48,
      stacked ? initialCode.width : 0
    );
    // Memory takes the width the rest of the column already has, or what the container leaves
    // available (beside code, or across the stacked column), never less than its base budget.
    const memBudget = stacked
      ? Math.max(MEMORY_WIDTH, others - 48, stackedColumnCap - 48)
      : Math.max(MEMORY_WIDTH, others - 48, besideCode - 48);
    const byte = byteFor(memBudget);
    const placed = place(byte);
    const columnW = Math.max(others, placed.width + 48);
    // Fit the source after reserving space for memory and the expression pane.
    const codeBudget =
      options.codeBudget !== undefined
        ? options.codeBudget
        : stacked
          ? Math.max(columnW, stackedCodeBudget)
          : canvasBudget - (columnW + COLUMN_GAP + 2 * MARGIN);
    const code = fitCode(codeBudget);
    const width = code.width + COLUMN_GAP + columnW;
    return { rows, rowOf, rowOfDepth, code, paneSize, paneChar, byte, labelExtent, placed, columnW, width, cell: byte / width };
  };
  const partitions = (n: number, count: number): number[][][] => {
    if (count === 1) return [[Array.from({ length: n }, (_, i) => i)]];
    const out: number[][][] = [];
    const cut = (from: number, left: number, acc: number[][]): void => {
      if (left === 1) {
        out.push([...acc, Array.from({ length: n - from }, (_, i) => from + i)]);
        return;
      }
      for (let to = from + 1; to <= n - left + 1; to++) {
        cut(to, left - 1, [...acc, Array.from({ length: to - from }, (_, i) => from + i)]);
      }
    };
    cut(0, count, []);
    return out;
  };
  const single = plan(partitions(units.length, 1)[0]);
  // A row more is worth it while the column stays within WRAP_HEIGHT_FACTOR (half again) of the taller of the code
  // and the unwrapped column, and the drawing gets no wider (so code does not shrink); the
  // layout with the largest drawn cells wins.
  const baseH = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + pitch + 132;
  const limit = Math.max(single.code.height, baseH) * WRAP_HEIGHT_FACTOR;
  let chosen = single;
  // Frames sit horizontally whenever space allows; vertical stacking is only the fallback when
  // horizontal placement squeezes bytes too small or overflows the viewport width budget.
  const horizontalFits =
    framed &&
    !options.frameRows &&
    single.byte >= widest * 0.8 &&
    (!Number.isFinite(canvasBudget) || single.width + 2 * MARGIN <= canvasBudget + 1);
  for (let count = 2; canWrap && !horizontalFits && count <= Math.min(3, units.length); count++) {
    if (baseH + (count - 1) * pitch > limit) break;
    for (const rows of partitions(units.length, count)) {
      const candidate = plan(rows);
      if (candidate.width <= single.width + 1 && candidate.cell > chosen.cell * 1.1) chosen = candidate;
    }
  }
  if (framed && options.frameRows && units.length > 1) chosen = plan(units.map((_, u) => [u]));
  // Stacked flush byte views wrap wide byte strips onto balanced rows when a single row would
  // squeeze bytes below the readability threshold (or exceed the narrow-screen byte limit).
  if (flush && stacked && !options.skipWrap && m.tops.length > 1) {
    const singleSpan = flushRowBounds(single.rows)[0];
    const totalBytes = singleSpan.end - singleSpan.start;
    const wrapAbove = options.wrapFlushAbove ?? (narrowStacked ? 10 : Infinity);
    const singleStackedW = MARGIN + Math.max(single.code.width, single.columnW) + STACK_TETHER_WIDTH + MARGIN;
    const singleScale =
      viewport > 0 ? Math.min(effectiveMaxScale ?? 1, viewport / singleStackedW) : (effectiveMaxScale ?? 0.6);
    const singleBytePx = single.byte * singleScale;
    const minBytePx = options.minBytePx ?? 26;
    if (totalBytes > wrapAbove || (viewport > 0 && singleBytePx < minBytePx)) {
      const counts = totalBytes > 24 && m.tops.length >= 3 ? [3, 2] : [2];
      let bestCandidate: typeof single | null = null;
      let bestScore = Infinity;
      for (const rowCount of counts) {
        let bestRows: number[][] | null = null;
        let bestMax = Infinity;
        let bestSpread = Infinity;
        for (const rows of partitions(m.tops.length, rowCount)) {
          const lens = flushRowBounds(rows).map(b => b.end - b.start);
          const maxRowBytes = Math.max(...lens);
          const spread = maxRowBytes - Math.min(...lens);
          if (maxRowBytes < bestMax || (maxRowBytes === bestMax && spread < bestSpread)) {
            bestMax = maxRowBytes;
            bestSpread = spread;
            bestRows = rows;
          }
        }
        // Only wrap when the widest row shrinks meaningfully (avoid lopsided 15+1 splits).
        if (bestRows && bestMax <= totalBytes * 0.75) {
          const candidate = plan(bestRows);
          const singleScaleRatio = single.byte / single.columnW;
          const candidateScaleRatio = candidate.byte / candidate.columnW;
          if (candidateScaleRatio >= singleScaleRatio * 1.15 && bestMax < bestScore) {
            bestScore = bestMax;
            bestCandidate = candidate;
          }
        }
      }
      if (bestCandidate) chosen = bestCandidate;
    }
  }
  const { labelExtent } = chosen;
  const placed = chosen.placed;
  const rowOf = chosen.rowOf;
  const extraRows = chosen.rows.length - 1;
  const flushBounds = flush && m.tops.length > 0 ? flushRowBounds(chosen.rows) : null;
  const { rows, height: fullCodeH } = chosen.code;
  let codeW = chosen.code.width;
  let columnW = chosen.columnW;
  if (stacked) codeW = columnW = Math.max(codeW, columnW);
  const cellH =
    narrowStacked && flush && options.maxCellHeight && options.maxCellHeight > baseCellH
      ? Math.min(
          options.maxCellHeight,
          Math.max(baseCellH, Math.round(baseCellH + (chosen.byte - FLUSH_BASE_BYTE) * 0.25))
        )
      : narrowStacked && !flush
        ? Math.min(88, Math.max(76, Math.round(baseCellH + Math.max(0, chosen.byte - 20) * 0.85)))
        : baseCellH;

  const placeBox = <T extends ModelLeaf | ModelGroup>(
    memX: number,
    memY: number,
    c: T,
    rowOffset: (name: string) => number
  ): Omit<T, 'color' | 'fieldColor'> & PlacedRect & { color: string; fieldColor: string | null } => {
    const span = placed.spans.get(c.name)!;
    return {
      ...(c as Omit<T, 'color' | 'fieldColor'>),
      x: memX + span[0],
      y: memY + rowOffset(c.name),
      w: span[1],
      h: cellH,
      color: '',
      fieldColor: null,
    };
  };

  const probeRowY = (name: string): number => (rowOf.get(name.split('.')[0]) ?? 0) * pitch;
  const probeLeaves: PlacedLeaf[] = m.leaves.map(l => placeBox(0, 0, l, probeRowY));
  const probeGroups: PlacedGroup[] = m.groups.map(s => placeBox(0, 0, s, probeRowY));
  const probe: LinkProbe = {
    memY: 0,
    rise,
    leaves: probeLeaves,
    isStruct,
    box: name => probeGroups.find(s => s.name === name) || probeLeaves.find(l => l.name === name),
  };
  let level = -1;
  const sameRowMaxLevel = new Map<number, number>();
  let maxCrossLinks = 0;
  const maxCrossToRow = new Map<number, number>();
  const maxCrossUpFromRow = new Map<number, number>();
  for (const step of m.steps) {
    let stepCross = 0;
    const stepTo = new Map<number, number>();
    const stepUpFrom = new Map<number, number>();
    for (const l of links(probe, step)) {
      level = Math.max(level, l.level);
      const fromRow = rowOf.get(l.from.name.split('.')[0]) ?? 0;
      const toRow = rowOf.get(l.to.name.split('.')[0]) ?? 0;
      if (fromRow === toRow) {
        sameRowMaxLevel.set(fromRow, Math.max(sameRowMaxLevel.get(fromRow) ?? -1, l.level));
      } else {
        stepCross++;
        stepTo.set(toRow, (stepTo.get(toRow) ?? 0) + 1);
        // Match punningArrows: a leftmost cell pointing up exits from its left edge, not upward.
        const hasLeftSibling = l.from.x > 1;
        if (hasLeftSibling || fromRow < toRow) {
          stepUpFrom.set(fromRow, (stepUpFrom.get(fromRow) ?? 0) + 1);
        }
      }
    }
    maxCrossLinks = Math.max(maxCrossLinks, stepCross);
    for (const [r, count] of stepTo) maxCrossToRow.set(r, Math.max(maxCrossToRow.get(r) ?? 0, count));
    for (const [r, count] of stepUpFrom) {
      maxCrossUpFromRow.set(r, Math.max(maxCrossUpFromRow.get(r) ?? 0, count));
    }
  }
  const flushRowOverhead = (r: number, sameBase: number): number => {
    const same = sameRowMaxLevel.get(r) ?? -1;
    const sameRoom = same >= 0 ? sameBase + same * 30 : 0;
    const toRoom = (maxCrossToRow.get(r) ?? 0) > 0 ? 58 + Math.max(0, maxCrossLinks - 1) * 18 : 0;
    const upFromRoom = (maxCrossUpFromRow.get(r) ?? 0) > 0 ? 44 + Math.max(0, maxCrossLinks - 1) * 14 : 0;
    return Math.max(sameRoom, toRoom, upFromRoom);
  };
  const baseRoom = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + frameTop;
  let room: number;
  if (flush && extraRows > 0) {
    room = Math.max(baseRoom, flushRowOverhead(0, 88));
  } else if (flush && level >= 0) {
    room = Math.max(baseRoom, 88 + level * 30);
  } else {
    room = level >= 0 ? FRAME.top + 84 + level * 40 + 10 + rise * RISE.top : baseRoom;
  }
  const tagged = tagRows(m, probe.box);
  const typeRow = typeRows(m, probe.box, rowOf);
  // A typed pane has room above its text for every row of labels.
  const labelHeight = m.typed ? LABEL.rise + Math.max(0, labelExtent.rows - 1) * LABEL.row : 0;
  const labelRise = m.typed ? labelHeight + 6 : 0;
  const named =
    (structs ? cellH + FRAME.bottom + 32 : cellH + 34) + rise * RISE.bottom + tagged.height;
  const rowExtraBottom = (r: number): number => {
    if (flush && options.extraRowBottom && flushBounds && flushBounds[r]) {
      return options.extraRowBottom(flushBounds[r].start, flushBounds[r].end);
    }
    return extraMemBottom;
  };
  const rowFoot = (r: number): number =>
    named + (typeRow.rowHeights.get(r) ?? 0) + rowExtraBottom(r) + frameBottom;
  const rowOffsets: number[] = [0];
  for (let r = 1; r <= extraRows; r++) {
    if (flush) {
      const baseGap = rowExtraBottom(r - 1) > 0 ? 32 : 34;
      rowOffsets.push(rowOffsets[r - 1] + rowFoot(r - 1) + Math.max(baseGap, flushRowOverhead(r, 86)));
    } else {
      rowOffsets.push(r * pitch);
    }
  }
  const rowY = (name: string): number => rowOffsets[rowOf.get(name.split('.')[0]) ?? 0] ?? 0;
  const lastExtraBottom = rowExtraBottom(extraRows);
  const paneGap = stacked ? (lastExtraBottom > 0 ? 16 : flush ? 22 : stackH > 0 ? 22 : 28) : 56;
  const paneTop = room + rowOffsets[extraRows] + rowFoot(extraRows) + paneGap + stackH;
  const paneH = 76 + labelRise + extraPaneHeight;
  const paneFoot = options.paneFoot ?? 0;
  const outputTop = paneTop + paneH + paneFoot + (stacked ? 46 : 60);
  const columnH = outputLines.length
    ? outputTop + (outputLines.length - 1) * 36 + 14
    : paneTop + paneH + paneFoot;
  const codeH = shownCodeHeight(stacked, viewport, options, fullCodeH, rows.length, columnH, codeW, columnW);

  const codeX = MARGIN;
  let codeY: number;
  let columnX: number;
  let columnY: number;
  let width: number;
  let height: number;
  const minMemLeft =
    stacked && flush && extraRows > 0 && maxCrossLinks > 0
      ? 36 + Math.max(0, maxCrossLinks - 1) * 14
      : 0;
  if (stacked) {
    codeY = MARGIN;
    columnX = MARGIN;
    columnY = codeY + codeH + 16;
    if (minMemLeft > 0) {
      const minLeftPad = Math.max(24, minMemLeft - columnX);
      if (minLeftPad + placed.width + 24 > columnW) {
        codeW = columnW = minLeftPad + placed.width + 24;
      }
    }
    width = MARGIN + columnW + STACK_TETHER_WIDTH + MARGIN;
    height = columnY + columnH + MARGIN;
  } else {
    const content = Math.max(codeH, columnH);
    codeY = MARGIN + (content - codeH) / 2;
    columnX = codeX + codeW + COLUMN_GAP;
    columnY = MARGIN + (content - columnH) / 2;
    width = columnX + columnW + MARGIN;
    height = MARGIN + content + MARGIN;
  }

  const memX = stacked
    ? round(Math.max(minMemLeft, columnX + 24 + Math.max(0, (columnW - 48 - placed.width) / 2)))
    : columnX + 24;
  const memY = columnY + room;
  const pane: PlacedRect = { x: columnX, y: columnY + paneTop, w: columnW, h: paneH };
  const tx = columnX + 24;
  const ty = pane.y + 38 + 11 + labelHeight;
  const below = pane.y - paneGap;
  const out: [number, number] = [columnX + 24, columnY + outputTop];
  const code: PlacedRect = { x: codeX, y: codeY, w: codeW, h: codeH };
  const firstCodeY = code.y + (lineHeight < LINE ? Math.round(50 - (LINE - lineHeight) * 0.4) : 50);
  const codeRows = placeCodeRows(rows, firstCodeY, lineHeight);
  const lineY = (i: number): number => codeRows[i][0].y;
  const gaps: Gap[] = placed.gaps.map(([x, w, row, frame]) =>
    frame === undefined
      ? [memX + x, w, memY + (rowOffsets[row] ?? row * pitch)]
      : [memX + x, w, memY + (rowOffsets[row] ?? row * pitch), frame]
  );
  // A frame reaches from its header bar, above its cells' addresses, to below their names.
  const frameAbove = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + frameTop;
  const frames: PlacedFrame[] = m.frames.map(frame => {
    const at = placed.frames.get(frame.id)!;
    const y = memY + (rowOffsets[at.row] ?? 0) - frameAbove;
    const h = frameAbove + named + frameBottom;
    const placedFrame: PlacedFrame = { id: frame.id, fn: frame.fn, depth: frame.depth, x: memX + at.x, y, w: at.w, h };
    if (frame.depth > 0) {
      const sx = memX + at.x - (STACK.between + STACK.sliver) / 2;
      placedFrame.sliver = { x: sx, y: y + STACK.header, w: STACK.sliver, h: h - STACK.header };
    }
    return placedFrame;
  });
  const suspended: PlacedRect[] = Array.from({ length: deepest }, (_, k) => ({
    x: columnX,
    y: columnY + paneTop - stackH + k * (SUSPENDED.h + SUSPENDED.gap),
    w: columnW * 0.86,
    h: SUSPENDED.h,
  }));
  const colour = (list: string[], i: number, count: number): string => list[i % count];

  const leaves: PlacedLeaf[] = m.leaves.map(l => ({
    ...placeBox(memX, memY, l, rowY),
    color: colour(P.vars, l.color, VARIABLE_COLOURS),
    fieldColor: l.group ? colour(P.fields, l.fieldColor ?? 0, FIELD_COLOURS) : null,
  }));
  const groups: PlacedGroup[] = m.groups.map(s => ({
    ...placeBox(memX, memY, s, rowY),
    color: colour(P.vars, s.color, VARIABLE_COLOURS),
    fieldColor: s.parent ? colour(P.fields, s.fieldColor ?? 0, FIELD_COLOURS) : null,
    drop: tagged.drop.get(s.name),
  }));
  const flushRows: FlushRow[] =
    flushBounds
      ? flushBounds.map((b, r) => ({
          startAddress: b.start,
          endAddress: b.end,
          y: memY + (rowOffsets[r] ?? 0),
        }))
      : [];
  const box = (name: string): PlacedBox | undefined =>
    groups.find(s => s.name === name) || leaves.find(l => l.name === name);
  const cellsOf = (name: string): PlacedLeaf[] =>
    leaves.filter(l => l.name === name || l.name.startsWith(name + '.'));

  const tags: PlacedTag[] = tagged.tags.map(t => {
    const item = box(t.target)!;
    let nameY: number;
    if (isStruct(item)) {
      const f = frameOf(item);
      nameY = f.y + f.h + (item.parent ? 24 : 32);
    } else {
      nameY = item.y + item.h + (item.group ? 28 : 34);
    }
    return {
      ...t,
      cx: t.cx + memX,
      y: nameY + (t.row + 1) * t.style.step,
      color: colour(P.vars, t.color, VARIABLE_COLOURS),
    };
  });

  const owner = (token: string): PlacedGroup | PlacedLeaf | PlacedTag | undefined =>
    groups.find(s => s.name === token) ||
    leaves.find(l => !l.group && l.name === token) ||
    tags.find(t => t.name === token);
  const field = (token: string): PlacedLeaf | PlacedGroup | undefined =>
    leaves.find(l => l.group && l.label === token) ||
    groups.find(s => s.parent && s.label === token);

  const g: Arranged = {
    paneSize: chosen.paneSize,
    paneChar: chosen.paneChar,
    byteWidth: chosen.byte,
    flush,
    flushRows,
    stacked,
    isStruct,
    rise,
    width,
    height,
    code,
    memX,
    memY,
    pane,
    tx,
    ty,
    below,
    out,
    lineY,
    codeRows,
    gaps,
    frames,
    suspended,
    leaves,
    groups,
    box,
    cellsOf,
    tags,
    owner,
    field,
    typeTargets: [],
    codeView: codeH < fullCodeH ? { h: codeH, contentH: fullCodeH, maxScroll: fullCodeH - codeH } : null,
    typeLabels: typeRow.labels.map(({ row, ...label }) => ({
      ...label,
      cx: label.cx + memX,
      top: memY + rowY(label.name) + named + 8 + row * LABEL.row,
    })),
    nameSize: labelSize(
      [...groups.filter(s => !s.parent), ...leaves.filter(l => !l.group)],
      c => c.label,
      26,
      frameOfName
    ),
    fieldSize: labelSize(
      leaves.filter(l => l.group),
      c => c.label,
      20,
      frameOfName
    ),
  };
  g.typeTargets = typeTargets(m, g);
  return g;
}
