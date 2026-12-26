// Geometry, timing, palette, and localization constants for the browser player.
import type { Lang } from '../core/settings.ts';

export type { Lang };
export type Theme = 'light' | 'dark';

export const CHAR = 0.602; // monospace advance, in em
export const CODE_SIZE = 25;
export const CODE_GUTTER = 62;
export const PANE_MAX = 30;
export const PANE_MIN = 24;
export const CODE_CHAR = CODE_SIZE * CHAR;
export const LINE = 56;
export const CELL = 64;
export const MARGIN = 28;
export const MEMORY_WIDTH = 600;
export const MAX_BYTE = 28;
// A trace with one- or two-byte cells draws wider bytes, as far as memory has room: their
// values must stay readable.
export const NARROW_BYTE = 48;

// Struct frames hug their cells; neighbouring frames just touch.
export const FRAME = { side: 4, top: 36, bottom: 40, stroke: 2.5 } as const;
export const GAP = 2 * FRAME.side + FRAME.stroke;

// A stack frame: a header bar naming its function over its cells, `side` clear of its edges,
// and `between` frames for the callee's bookkeeping sliver.
export const STACK = { header: 26, side: 14, top: 40, bottom: 14, between: 26, sliver: 10 } as const;
// A suspended caller's pane, stacked above the running one.
export const SUSPENDED = { h: 34, gap: 6, scale: 0.72, border: 3.5 } as const;
// The diagonal stripes of its border: their spacing and width, and their mean speed in units a second.
export const STRIPES = { size: 12, width: 5, speed: 16 } as const;

// A struct holding a struct: the inner frame keeps NEST clear of its neighbours, and the
// outer frame rises by RISE around it, leaving room below for the inner frame's name.
export const NEST = 10;
export const RISE = { top: 10, bottom: 34 } as const;

export interface TagStyle {
  size: number;
  step: number;
}

// A reference is a second name: a tag under the name of what it is bound to. Tags of one
// name stack `step` apart; those of a field sit inside the struct's frame, which grows.
export const TAG: { top: TagStyle; field: TagStyle } = {
  top: { size: 24, step: 40 },
  field: { size: 19, step: 32 },
};

export const STACK_BELOW = 600; // CSS pixels: narrower players stack code above memory
export const MAX_SCALE = 0.6; // CSS pixels per unit: short traces do not blow up
export const DIM = 0.5; // opacity of variables the statement does not involve

export const T = {
  prepare: 0.55,
  travel: 1.1,
  settle: 0.6,
  follow: 0.9,
  writeHold: 0.8,
  copyBegin: 0.15,
  copyTravel: 1.0,
  evaluate: 0.6,
  // Bitwise operators: how long one column's bits meet, how long such columns may take at most,
  // how long the high columns that are all alike take, one sweep over them, and how long a
  // shift takes to move its bits over.
  column: 0.6,
  columns: 5,
  alike: 1.2,
  shift: 1.8,
  // How long an operator shows lit before the first of its operands' conversions starts.
  operator: 0.6,
  clash: 1.6,
  // Calls: a frame's parameters allocate, the caller's pane steps aside, the callee's locals
  // allocate as the code jumps, and a return carries its value back as the frame tears down.
  alloc: 0.9,
  call: 0.85,
  // Entering draws the jump to the callee's header, then copies its first line into the pane.
  jump: 1.0,
  enter: 1.6,
  leave: 1.75,
  // Instant playback: how long each settled state shows before the next.
  instantHold: 0.8,
  // Pointer arithmetic: the pointee is highlighted before its size scales the count, and a
  // pointer written a computed address slides its arc there.
  pointee: 1.2,
  sweep: 0.35,
  slide: 0.8,
} as const;

export const KEYWORDS = new Set(['int', 'std', 'cout', 'endl', 'struct', 'auto', 'const']);
export const EASE = 'calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1"';

export const PALETTE = [
  'bg',
  'panel',
  'pane',
  'fg',
  'muted',
  'grey',
  'context',
  'read',
  'read-fill',
  'write',
  'write-fill',
  'deref-fill',
  'highlight',
  'dead-fill',
  'dead-stroke',
  'gap-stroke',
  'tether',
  'error',
  'type-label',
  'pointee',
  'pointee-halo',
  'pointee-landed',
] as const;

export const VARIABLE_COLOURS = 5;
export const FIELD_COLOURS = 4;
export const TYPE_COLOURS = 6;

// Type labels: text sizes in the pane and under names, the room above the pane's text, the
// step between rows of labels under names.
export const LABEL = { pane: 20, memory: 18, rise: 38, row: 30 } as const;

export interface Palette {
  outputLabel: string;
  bg: string;
  panel: string;
  pane: string;
  fg: string;
  muted: string;
  grey: string;
  context: string;
  read: string;
  readFill: string;
  write: string;
  writeFill: string;
  derefFill: string;
  highlight: string;
  deadFill: string;
  deadStroke: string;
  gapStroke: string;
  tether: string;
  error: string;
  // Type labels are filled on the light palette and outlined on the dark one.
  typeLabel: 'fill' | 'outline';
  /** The pointee in a pointer type's label, highlighted, its halo, and once it lands in the pane. */
  pointee: string;
  pointeeHalo: string;
  pointeeLanded: string;
  vars: string[];
  fields: string[];
  types: string[];
}

export interface PlayerStrings {
  play: string;
  pause: string;
  back: string;
  next: string;
  replay: string;
  reset: string;
  speed: string;
  instant: string;
  byteOrder: string;
  littleEndian: string;
  bigEndian: string;
  littleEndianShort: string;
  bigEndianShort: string;
  scrub: string;
  output: string;
  stage: string;
  jump: string;
  copy: string;
  read: string;
  compound: string;
  addr: string;
  deref: string;
  derefAddress: string;
  eval: string;
  write: string;
  print: string;
  bind: string;
  alias: string;
  alloc: string;
  pass: string;
  call: string;
  enter: string;
  return: string;
  blank: Record<string, string>;
  convert: string;
  clash: string;
  padding: string;
  decoy: string;
  decoyUnsupported: string;
  error: string;
}

export const STRINGS: Record<string, PlayerStrings> = {
  en: {
    play: 'Play',
    pause: 'Pause',
    back: 'Back',
    next: 'Next',
    replay: 'Replay step',
    reset: 'Reset',
    speed: 'Playback speed',
    instant: 'Instant',
    byteOrder: 'Memory byte order',
    littleEndian: 'Little-endian (least significant byte first)',
    bigEndian: 'Big-endian (most significant byte first)',
    littleEndianShort: 'Little-endian',
    bigEndianShort: 'Big-endian',
    scrub: 'Execution step',
    output: 'Output:',
    stage: 'Code, memory and expression evaluation',
    jump: 'Jump to line {line}: {code}',
    copy: 'Line {line}: {code}',
    read: 'Read {name}: {value}',
    compound: 'Read {name}: {value}; {name} {compound}= … becomes {name} = {value} {compound} …',
    addr: 'Take the address of {name}: {value}',
    deref: 'Follow the address in {via} to {target}',
    derefAddress: 'Follow the address {address} to {target}',
    eval: 'Evaluate: {value}',
    write: 'Store {value} in {name}',
    print: 'Print {value}',
    bind: '{name} becomes another name for {target}',
    alias: '{name} is another name for {target}',
    alloc: 'Allocate a frame for {frame}',
    pass: 'Pass {value} into {name}',
    call: 'Call {frame}; the caller waits',
    enter: 'Enter {frame}',
    return: 'Return from {frame}',
    blank: { '\n': 'Print a newline', '\t': 'Print a tab', ' ': 'Print a space' },
    convert: 'Convert {from} to {to}: {value}',
    clash: 'Does not compile: {value} is {from}, {slot} needs {to}',
    padding: 'padding',
    decoy: 'This example does not compile, so there is no execution trace.',
    decoyUnsupported: 'This example is not supported by the execution tracer, so there is no execution trace.',
    error: 'This visualization could not be loaded.',
  },
  ru: {
    play: 'Пуск',
    pause: 'Пауза',
    back: 'Назад',
    next: 'Далее',
    replay: 'Повторить шаг',
    reset: 'Сначала',
    speed: 'Скорость',
    instant: 'Мгновенно',
    byteOrder: 'Порядок байтов в памяти',
    littleEndian: 'Little-endian (младший байт первым)',
    bigEndian: 'Big-endian (старший байт первым)',
    littleEndianShort: 'Little-endian',
    bigEndianShort: 'Big-endian',
    scrub: 'Шаг выполнения',
    output: 'Вывод:',
    stage: 'Код, память и вычисление выражения',
    jump: 'Перейти к строке {line}: {code}',
    copy: 'Строка {line}: {code}',
    read: 'Чтение {name}: {value}',
    compound: 'Чтение {name}: {value}; {name} {compound}= … превращается в {name} = {value} {compound} …',
    addr: 'Адрес {name}: {value}',
    deref: 'Переход по адресу из {via} к {target}',
    derefAddress: 'Переход по адресу {address} к {target}',
    eval: 'Вычисление: {value}',
    write: 'Запись {value} в {name}',
    print: 'Вывод {value}',
    bind: '{name} становится ещё одним именем для {target}',
    alias: '{name} — другое имя для {target}',
    alloc: 'Выделение кадра для {frame}',
    pass: 'Передача {value} в {name}',
    call: 'Вызов {frame}; вызывающий ждёт',
    enter: 'Вход в {frame}',
    return: 'Возврат из {frame}',
    blank: { '\n': 'Вывод перевода строки', '\t': 'Вывод табуляции', ' ': 'Вывод пробела' },
    convert: 'Преобразование {from} в {to}: {value}',
    clash: 'Не компилируется: {value} имеет тип {from}, а для {slot} нужен {to}',
    padding: 'выравнивание',
    decoy: 'Этот пример не компилируется, поэтому трассировки выполнения нет.',
    decoyUnsupported: 'Этот пример не поддерживается трассировщиком, поэтому трассировки выполнения нет.',
    error: 'Не удалось загрузить визуализацию.',
  },
};

export type IconName = 'play' | 'pause' | 'back' | 'next' | 'replay' | 'reset';

export const ICONS: Record<IconName, string> = {
  play: '<path d="M5 3.5v13l11-6.5z"/>',
  pause: '<path d="M5 3.5h3.5v13H5zM11.5 3.5H15v13h-3.5z"/>',
  back: '<path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  next: '<path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  replay:
    '<path d="M15.5 10a5.5 5.5 0 1 1-1.8-4.1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.8 2.6v4.6h-4.6z"/>',
  reset: '<path d="M4 4h2.2v12H4zM16 4v12l-8.5-6z"/>',
};

export function langName(): Lang {
  return (document.documentElement.lang || '').toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en';
}

export function themeName(): Theme {
  const theme = document.documentElement.dataset.theme;
  if (theme === 'light' || theme === 'dark') return theme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

export function strings(): PlayerStrings {
  return STRINGS[langName()];
}

export function icon(name: IconName): string {
  return `<svg class="cv-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="currentColor">${ICONS[name]}</svg>`;
}
