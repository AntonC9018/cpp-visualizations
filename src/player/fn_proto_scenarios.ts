// PROTOTYPE ONLY (issue #92, iteration 5): refined unified scenarios.
// - Two distinct steps on call entry: `push_pane` (caller pane shrinks & pushes onto stack)
//   followed by `enter` (jump to callee, allocate locals enlarging frame, slide first statement).
// - Implicit `return 0;` added to `main` in every scenario (and `return;` for void functions),
//   clickable between the last statement and closing `}`.

export type VarKind = 'val' | 'ptr' | 'ref';
export type SlotState = 'unused' | 'live' | 'uninit' | 'dead';
export type FrameStatus = 'active' | 'paused' | 'dead';
export type FramePhase = 'params' | 'full';

export interface StructDef {
  id: string;
  frameId: string;
  name: string;
  type: string;
  address: number;
  size: number;
  colorIdx: number;
  fieldIds: string[];
  isParam: boolean;
}

export interface SlotDef {
  id: string;
  physId: string;
  frameId: string;
  name: string;
  label: string;
  type: string;
  kind: VarKind;
  isParam: boolean;
  address: number;
  size: number;
  colorIdx: number;
  structId?: string;
  fieldColorIdx?: number;
}

export interface BookkeepingEntry {
  range: string;
  label: string;
}

export interface BookkeepingSliver {
  id: string;
  beforeDepth: number;
  startAddress: number;
  size: number;
  entries: BookkeepingEntry[];
}

export interface ImplicitReturnZone {
  frameId: string;
  afterLine: number;
  closeBraceLine: number;
  /** `'return;'` for void functions, `'return 0;'` for `main`. */
  codeText: string;
}

export interface SlotSnapshot {
  state: SlotState;
  value: string | null;
  targetId?: string;
  reused?: boolean;
}

export interface FrameSnapshot {
  id: string;
  depth: number;
  fnName: string;
  headerLine: number;
  status: FrameStatus;
  phase: FramePhase;
  pausedLine?: number;
  pausedPane?: string;
  callSpan?: [number, number];
}

export interface ArgFlight {
  destId: string;
  value: string;
  fromSpan: [number, number];
  kind: VarKind;
  targetSlotId?: string;
  isStruct?: boolean;
}

export type FnStepOp =
  | { kind: 'copy' }
  | { kind: 'read'; slotId: string; value: string; span: [number, number]; ub?: boolean; isStruct?: boolean }
  | { kind: 'addr'; slotId: string; value: string; span: [number, number] }
  | { kind: 'eval'; value: string; span: [number, number] }
  | {
      kind: 'write';
      slotId: string;
      value: string;
      span: [number, number];
      destSpan: [number, number];
      isStruct?: boolean;
      viaRefId?: string;
      viaPtrId?: string;
    }
  | { kind: 'alloc_params'; frameId: string; callerFrameId: string }
  | { kind: 'pass_arg'; frameId: string; arg: ArgFlight }
  | { kind: 'push_pane'; callerFrameId: string; callSpan: [number, number] }
  | { kind: 'enter'; frameId: string; callerFrameId: string; callSpan: [number, number]; enlarges: boolean }
  | { kind: 'alias'; refSlotId: string; targetSlotId: string; span: [number, number]; replacement: string }
  | { kind: 'deref'; ptrSlotId: string; targetSlotId: string; span: [number, number]; replacement: string }
  | { kind: 'return_eval'; frameId: string; value: string; span: [number, number]; readSlotId?: string }
  | { kind: 'implicit_return'; frameId: string; afterLine: number; closeBraceLine: number; codeText: string }
  | {
      kind: 'return_sub';
      frameId: string;
      callerFrameId: string;
      value: string;
      callSpan: [number, number];
    }
  | { kind: 'teardown'; frameId: string; callerFrameId: string };

export interface FnStep {
  line: number;
  activeFrameId: string;
  frames: FrameSnapshot[];
  slots: Record<string, SlotSnapshot>;
  /** Empty string when caller's pane has just been pushed onto the suspended stack before entering callee. */
  pane: string;
  expr?: [number, number];
  implicitReturn?: ImplicitReturnZone;
  op: FnStepOp | null;
  caption: string;
}

export interface LineScope {
  frameId: string;
  names: Record<string, string>;
}

export interface FnScenario {
  id: string;
  title: string;
  note: string;
  source: string[];
  lineScopes: LineScope[];
  implicitReturnZones: ImplicitReturnZone[];
  slivers: BookkeepingSliver[];
  structs: Record<string, StructDef>;
  slotDefs: Record<string, SlotDef>;
  slotOrder: string[];
  steps: FnStep[];
}

function spanOf(text: string, needle: string, fromIndex = 0): [number, number] {
  const idx = text.indexOf(needle, fromIndex);
  if (idx < 0) throw new Error(`Span "${needle}" not found in "${text}"`);
  return [idx, idx + needle.length];
}

function cloneSlots(
  base: Record<string, SlotSnapshot>,
  patch: Record<string, Partial<SlotSnapshot>> = {}
): Record<string, SlotSnapshot> {
  const out: Record<string, SlotSnapshot> = {};
  for (const [k, v] of Object.entries(base)) {
    out[k] = { ...v, ...(patch[k] ?? {}) };
  }
  return out;
}

function initSlots(order: string[]): Record<string, SlotSnapshot> {
  const s: Record<string, SlotSnapshot> = {};
  for (const id of order) s[id] = { state: 'unused', value: null };
  return s;
}

function stdSliver(
  id: string,
  beforeDepth: number,
  startAddress: number,
  callerName: string,
  returnLineNum: number
): BookkeepingSliver {
  return {
    id,
    beforeDepth,
    startAddress,
    size: 16,
    entries: [
      { range: `${startAddress}–${startAddress + 7}`, label: 'saved bp' },
      { range: `${startAddress + 8}–${startAddress + 15}`, label: `return address (${callerName}:${returnLineNum})` },
    ],
  };
}

function mainReturnStep(
  zone: ImplicitReturnZone,
  frames: FrameSnapshot[],
  slots: Record<string, SlotSnapshot>
): FnStep {
  return {
    line: zone.closeBraceLine,
    activeFrameId: 'main',
    frames,
    slots,
    pane: 'return 0;  /* implicit */',
    expr: [0, 9],
    implicitReturn: zone,
    op: { kind: 'implicit_return', frameId: 'main', afterLine: zone.afterLine, closeBraceLine: zone.closeBraceLine, codeText: 'return 0;' },
    caption: 'End of main: implicit `return 0;` pops into view (also clickable between the last statement and `}`).',
  };
}

// ============================================================================
// Scenario 1: Value parameters, beam alloc, 2-step push+enter, combined return+teardown
// ============================================================================
function buildScenarioAdd(): FnScenario {
  const source = [
    'int add(int a, int b) {',
    '    int sum = a + b;',
    '    return sum;',
    '}',
    'int main() {',
    '    int x = 1;',
    '    int y = 6;',
    '    int s = add(x, y);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.x': { id: 'main.x', physId: 'p0', frameId: 'main', name: 'x', label: 'x', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'main.y': { id: 'main.y', physId: 'p1', frameId: 'main', name: 'y', label: 'y', type: 'int', kind: 'val', isParam: false, address: 68, size: 4, colorIdx: 1 },
    'main.s': { id: 'main.s', physId: 'p2', frameId: 'main', name: 's', label: 's', type: 'int', kind: 'val', isParam: false, address: 72, size: 4, colorIdx: 2 },
    'add.a': { id: 'add.a', physId: 'p3', frameId: 'add', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: true, address: 92, size: 4, colorIdx: 3 },
    'add.b': { id: 'add.b', physId: 'p4', frameId: 'add', name: 'b', label: 'b', type: 'int', kind: 'val', isParam: true, address: 96, size: 4, colorIdx: 4 },
    'add.sum': { id: 'add.sum', physId: 'p5', frameId: 'add', name: 'sum', label: 'sum', type: 'int', kind: 'val', isParam: false, address: 100, size: 4, colorIdx: 0 },
  };
  const slotOrder = ['main.x', 'main.y', 'main.s', 'add.a', 'add.b', 'add.sum'];
  const addScope: LineScope = { frameId: 'add', names: { a: 'add.a', b: 'add.b', sum: 'add.sum' } };
  const mainScope: LineScope = { frameId: 'main', names: { x: 'main.x', y: 'main.y', s: 'main.s' } };
  const lineScopes = [addScope, addScope, addScope, addScope, mainScope, mainScope, mainScope, mainScope, mainScope];
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 7, closeBraceLine: 8, codeText: 'return 0;' };

  const mainOnly: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 4, status: 'active', phase: 'full' }];
  const callPane = 'int s = add(1, 6)';
  const callSpan = spanOf(callPane, 'add(1, 6)');

  const withAddParams: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 4, status: 'active', phase: 'full' },
    { id: 'add', depth: 1, fnName: 'add', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const pushedBeforeAdd: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 4, status: 'paused', phase: 'full', pausedLine: 7, pausedPane: callPane, callSpan },
    { id: 'add', depth: 1, fnName: 'add', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const inAdd: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 4, status: 'paused', phase: 'full', pausedLine: 7, pausedPane: callPane, callSpan },
    { id: 'add', depth: 1, fnName: 'add', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const addDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 4, status: 'active', phase: 'full' },
    { id: 'add', depth: 1, fnName: 'add', headerLine: 0, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.x': { state: 'live', value: '1' } });
  const s1 = cloneSlots(s0, { 'main.y': { state: 'live', value: '6' } });
  const s5 = cloneSlots(s1, { 'add.a': { state: 'live', value: '1' } });
  const s6 = cloneSlots(s5, { 'add.b': { state: 'live', value: '6' } });
  const s10 = cloneSlots(s6, { 'add.sum': { state: 'live', value: '7' } });
  const s13 = cloneSlots(s10, {
    'add.a': { state: 'dead', value: '1' },
    'add.b': { state: 'dead', value: '6' },
    'add.sum': { state: 'dead', value: '7' },
  });
  const s14 = cloneSlots(s13, { 'main.s': { state: 'live', value: '7' } });

  const steps: FnStep[] = [
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'int x = 1',
      expr: spanOf('int x = 1', '1'),
      op: { kind: 'write', slotId: 'main.x', value: '1', span: spanOf('int x = 1', '1'), destSpan: spanOf('int x = 1', 'x') },
      caption: 'Only main’s frame exists at startup (all locals x, y, s allocated together, dimmed until written).',
    },
    {
      line: 6,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s1,
      pane: 'int y = 6',
      expr: spanOf('int y = 6', '6'),
      op: { kind: 'write', slotId: 'main.y', value: '6', span: spanOf('int y = 6', '6'), destSpan: spanOf('int y = 6', 'y') },
      caption: 'main writes 6 into y.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s1,
      pane: 'int s = add(x, y)',
      expr: spanOf('int s = add(x, y)', 'add(x, y)'),
      op: { kind: 'copy' },
      caption: 'Evaluate call expression add(x, y).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s1,
      pane: 'int s = add(1, y)',
      expr: spanOf('int s = add(1, y)', 'add(1, y)'),
      op: { kind: 'read', slotId: 'main.x', value: '1', span: spanOf('int s = add(x, y)', 'x') },
      caption: 'Evaluate first argument: x → 1.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s1,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.y', value: '6', span: spanOf('int s = add(1, y)', 'y') },
      caption: 'Evaluate second argument: y → 6.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: withAddParams,
      slots: s1,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'alloc_params', frameId: 'add', callerFrameId: 'main' },
      caption: 'Allocate add’s parameter slots a and b (beam mode links header declarations to memory).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: withAddParams,
      slots: s5,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'add', arg: { destId: 'add.a', value: '1', fromSpan: spanOf(callPane, '1'), kind: 'val' } },
      caption: 'Argument 1 flies from the pane into parameter a.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: withAddParams,
      slots: s6,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'add', arg: { destId: 'add.b', value: '6', fromSpan: spanOf(callPane, '6'), kind: 'val' } },
      caption: 'Argument 6 flies from the pane into parameter b.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: pushedBeforeAdd,
      slots: s6,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan },
      caption: 'Push main’s execution pane onto the suspended stack (shrinks with striped borders & dimmed tether).',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s6,
      pane: 'int sum = a + b',
      expr: spanOf('int sum = a + b', 'a + b'),
      op: { kind: 'enter', frameId: 'add', callerFrameId: 'main', callSpan, enlarges: true },
      caption: 'Jump to add: local sum allocates (enlarging add’s frame) and line 2 slides into the pane.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s6,
      pane: 'int sum = 1 + b',
      expr: spanOf('int sum = 1 + b', '1 + b'),
      op: { kind: 'read', slotId: 'add.a', value: '1', span: spanOf('int sum = a + b', 'a') },
      caption: 'Read parameter a → 1.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s6,
      pane: 'int sum = 1 + 6',
      expr: spanOf('int sum = 1 + 6', '1 + 6'),
      op: { kind: 'read', slotId: 'add.b', value: '6', span: spanOf('int sum = 1 + b', 'b') },
      caption: 'Read parameter b → 6.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s6,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'eval', value: '7', span: spanOf('int sum = 1 + 6', '1 + 6') },
      caption: 'Evaluate 1 + 6 → 7.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s10,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'write', slotId: 'add.sum', value: '7', span: spanOf('int sum = 7', '7'), destSpan: spanOf('int sum = 7', 'sum') },
      caption: 'Store 7 into add’s local sum.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s10,
      pane: 'return sum',
      expr: spanOf('return sum', 'sum'),
      op: { kind: 'copy' },
      caption: 'Move to return sum.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: inAdd,
      slots: s10,
      pane: 'return 7',
      expr: spanOf('return 7', '7'),
      op: { kind: 'return_eval', frameId: 'add', value: '7', span: spanOf('return sum', 'sum'), readSlotId: 'add.sum' },
      caption: 'Evaluate return expression: sum → 7.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: addDead,
      slots: s13,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'return_sub', frameId: 'add', callerFrameId: 'main', value: '7', callSpan },
      caption: 'Return 7 replaces add(1, 6) and tears down add’s variables together in one animation.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: addDead,
      slots: s14,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'write', slotId: 'main.s', value: '7', span: spanOf('int s = 7', '7'), destSpan: spanOf('int s = 7', 's') },
      caption: 'Store 7 into main’s s.',
    },
    mainReturnStep(mainZone, addDead, s14),
  ];

  return {
    id: 'add',
    title: '1. Value parameters & return value',
    note: 'Beam param allocation, separate push-pane and jump-enter steps, combined return + teardown, and implicit `return 0;` in `main`.',
    source,
    lineScopes,
    implicitReturnZones: [mainZone],
    slivers: [stdSliver('slv-add', 1, 76, 'main', 8)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 2: Void function & shadowed name + implicit `return;` & `return 0;`
// ============================================================================
function buildScenarioBump(): FnScenario {
  const source = [
    'void bump(int a) {',
    '    a = a + 1;',
    '}',
    'int main() {',
    '    int a = 5;',
    '    bump(a);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.a': { id: 'main.a', physId: 'p0', frameId: 'main', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'bump.a': { id: 'bump.a', physId: 'p1', frameId: 'bump', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: true, address: 84, size: 4, colorIdx: 3 },
  };
  const slotOrder = ['main.a', 'bump.a'];
  const bumpScope: LineScope = { frameId: 'bump', names: { a: 'bump.a' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [bumpScope, bumpScope, bumpScope, mainScope, mainScope, mainScope, mainScope];
  const bumpZone: ImplicitReturnZone = { frameId: 'bump', afterLine: 1, closeBraceLine: 2, codeText: 'return;' };
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 5, closeBraceLine: 6, codeText: 'return 0;' };

  const mainOnly: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' }];
  const callPane = 'bump(5)';
  const callSpan: [number, number] = [0, callPane.length];
  const withBump: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'bump', depth: 1, fnName: 'bump', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const pushedBeforeBump: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'bump', depth: 1, fnName: 'bump', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const inBump: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'bump', depth: 1, fnName: 'bump', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const bumpDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'bump', depth: 1, fnName: 'bump', headerLine: 0, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '5' } });
  const s3 = cloneSlots(s0, { 'bump.a': { state: 'live', value: '5' } });
  const s7 = cloneSlots(s3, { 'bump.a': { state: 'live', value: '6' } });
  const s8 = cloneSlots(s7, { 'bump.a': { state: 'dead', value: '6' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'int a = 5',
      expr: spanOf('int a = 5', '5'),
      op: { kind: 'write', slotId: 'main.a', value: '5', span: spanOf('int a = 5', '5'), destSpan: spanOf('int a = 5', 'a') },
      caption: 'main writes 5 into its own a (address 64).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'bump(a)',
      expr: [0, 7],
      op: { kind: 'copy' },
      caption: 'Prepare call bump(a).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.a', value: '5', span: spanOf('bump(a)', 'a') },
      caption: 'Read argument: main’s a → 5.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withBump,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'alloc_params', frameId: 'bump', callerFrameId: 'main' },
      caption: 'Allocate bump’s parameter a (address 84).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withBump,
      slots: s3,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'bump', arg: { destId: 'bump.a', value: '5', fromSpan: spanOf(callPane, '5'), kind: 'val' } },
      caption: '5 flies into bump’s separate parameter a.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: pushedBeforeBump,
      slots: s3,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: inBump,
      slots: s3,
      pane: 'a = a + 1',
      expr: spanOf('a = a + 1', 'a + 1'),
      op: { kind: 'enter', frameId: 'bump', callerFrameId: 'main', callSpan, enlarges: false },
      caption: 'Jump to bump: a = a + 1 operates on address 84, not main’s address 64.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: inBump,
      slots: s3,
      pane: 'a = 5 + 1',
      expr: spanOf('a = 5 + 1', '5 + 1'),
      op: { kind: 'read', slotId: 'bump.a', value: '5', span: spanOf('a = a + 1', 'a', 3) },
      caption: 'Read bump’s a → 5.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: inBump,
      slots: s3,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'eval', value: '6', span: spanOf('a = 5 + 1', '5 + 1') },
      caption: 'Evaluate 5 + 1 → 6.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: inBump,
      slots: s7,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'write', slotId: 'bump.a', value: '6', span: spanOf('a = 6', '6'), destSpan: [0, 1] },
      caption: 'Write 6 into bump’s a; main’s a stays 5.',
    },
    {
      line: 2,
      activeFrameId: 'bump',
      frames: inBump,
      slots: s7,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: bumpZone,
      op: { kind: 'implicit_return', frameId: 'bump', afterLine: 1, closeBraceLine: 2, codeText: 'return;' },
      caption: 'End of void function: implicit `return;` pops into view (clickable between line 2 and `}`).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: bumpDead,
      slots: s8,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'bump', callerFrameId: 'main' },
      caption: 'Return to main and tear down bump’s variables together (main’s a stays 5).',
    },
    mainReturnStep(mainZone, bumpDead, s8),
  ];

  return {
    id: 'bump',
    title: '2. Void function & shadowed name (implicit returns)',
    note: 'Implicit `return;` at the end of `bump` and implicit `return 0;` at the end of `main` — both clickable before `}`.',
    source,
    lineScopes,
    implicitReturnZones: [bumpZone, mainZone],
    slivers: [stdSliver('slv-bump', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 3: Reference parameter (int&)
// ============================================================================
function buildScenarioRef(): FnScenario {
  const source = [
    'void reset(int& amount) {',
    '    amount = 0;',
    '}',
    'int main() {',
    '    int apples = 5;',
    '    reset(apples);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.apples': { id: 'main.apples', physId: 'p0', frameId: 'main', name: 'apples', label: 'apples', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'reset.amount': { id: 'reset.amount', physId: 'p1', frameId: 'reset', name: 'amount', label: 'amount', type: 'int&', kind: 'ref', isParam: true, address: 84, size: 8, colorIdx: 2 },
  };
  const slotOrder = ['main.apples', 'reset.amount'];
  const resetScope: LineScope = { frameId: 'reset', names: { amount: 'reset.amount' } };
  const mainScope: LineScope = { frameId: 'main', names: { apples: 'main.apples' } };
  const lineScopes = [resetScope, resetScope, resetScope, mainScope, mainScope, mainScope, mainScope];
  const resetZone: ImplicitReturnZone = { frameId: 'reset', afterLine: 1, closeBraceLine: 2, codeText: 'return;' };
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 5, closeBraceLine: 6, codeText: 'return 0;' };

  const mainOnly: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' }];
  const callPane = 'reset(apples)';
  const callSpan: [number, number] = [0, callPane.length];
  const withReset: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'reset', depth: 1, fnName: 'reset', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const pushedBeforeReset: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'reset', depth: 1, fnName: 'reset', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const inReset: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'reset', depth: 1, fnName: 'reset', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const resetDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'reset', depth: 1, fnName: 'reset', headerLine: 0, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.apples': { state: 'live', value: '5' } });
  const s2 = cloneSlots(s0, { 'reset.amount': { state: 'live', value: '64', targetId: 'main.apples' } });
  const s5 = cloneSlots(s2, { 'main.apples': { state: 'live', value: '0' } });
  const s6 = cloneSlots(s5, { 'reset.amount': { state: 'dead', value: '64', targetId: 'main.apples' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'int apples = 5',
      expr: spanOf('int apples = 5', '5'),
      op: { kind: 'write', slotId: 'main.apples', value: '5', span: spanOf('int apples = 5', '5'), destSpan: spanOf('int apples = 5', 'apples') },
      caption: 'main initializes apples = 5 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'copy' },
      caption: 'Prepare call reset(apples).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withReset,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'alloc_params', frameId: 'reset', callerFrameId: 'main' },
      caption: 'Allocate reset’s reference parameter amount (address 84).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withReset,
      slots: s2,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'reset', arg: { destId: 'reset.amount', value: '64', fromSpan: spanOf(callPane, 'apples'), kind: 'ref', targetSlotId: 'main.apples' } },
      caption: 'Bind amount: stores address 64 in a dashed cell with a dashed arrow to main’s apples.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: pushedBeforeReset,
      slots: s2,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: inReset,
      slots: s2,
      pane: 'amount = 0',
      expr: spanOf('amount = 0', 'amount'),
      op: { kind: 'enter', frameId: 'reset', callerFrameId: 'main', callSpan, enlarges: false },
      caption: 'Jump to reset: amount = 0.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: inReset,
      slots: s2,
      pane: 'apples = 0',
      expr: spanOf('apples = 0', '0'),
      op: { kind: 'alias', refSlotId: 'reset.amount', targetSlotId: 'main.apples', span: spanOf('amount = 0', 'amount'), replacement: 'apples' },
      caption: 'Follow reference amount (address 64) → main’s apples.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: inReset,
      slots: s5,
      pane: 'apples = 0',
      expr: spanOf('apples = 0', '0'),
      op: { kind: 'write', slotId: 'main.apples', value: '0', span: spanOf('apples = 0', '0'), destSpan: spanOf('apples = 0', 'apples'), viaRefId: 'reset.amount' },
      caption: 'Write 0 directly into main’s apples (address 64).',
    },
    {
      line: 2,
      activeFrameId: 'reset',
      frames: inReset,
      slots: s5,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: resetZone,
      op: { kind: 'implicit_return', frameId: 'reset', afterLine: 1, closeBraceLine: 2, codeText: 'return;' },
      caption: 'Implicit `return;` at the end of void function reset.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: resetDead,
      slots: s6,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'reset', callerFrameId: 'main' },
      caption: 'Return to main and tear down reset together; main’s apples keeps 0.',
    },
    mainReturnStep(mainZone, resetDead, s6),
  ];

  return {
    id: 'ref',
    title: '3. Reference parameter (int&)',
    note: 'Real 8-byte dashed cell holding target address `64` + dashed tangent-aligned arrow.',
    source,
    lineScopes,
    implicitReturnZones: [resetZone, mainZone],
    slivers: [stdSliver('slv-ref', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 4: Pointer parameter (int*)
// ============================================================================
function buildScenarioPtr(): FnScenario {
  const source = [
    'void setOne(int* p) {',
    '    *p = 1;',
    '}',
    'int main() {',
    '    int a = 2;',
    '    setOne(&a);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.a': { id: 'main.a', physId: 'p0', frameId: 'main', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'setOne.p': { id: 'setOne.p', physId: 'p1', frameId: 'setOne', name: 'p', label: 'p', type: 'int*', kind: 'ptr', isParam: true, address: 84, size: 8, colorIdx: 1 },
  };
  const slotOrder = ['main.a', 'setOne.p'];
  const setScope: LineScope = { frameId: 'setOne', names: { p: 'setOne.p' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [setScope, setScope, setScope, mainScope, mainScope, mainScope, mainScope];
  const setZone: ImplicitReturnZone = { frameId: 'setOne', afterLine: 1, closeBraceLine: 2, codeText: 'return;' };
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 5, closeBraceLine: 6, codeText: 'return 0;' };

  const mainOnly: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' }];
  const callPane = 'setOne(64)';
  const callSpan: [number, number] = [0, callPane.length];
  const withSet: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'setOne', depth: 1, fnName: 'setOne', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const pushedBeforeSet: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'setOne', depth: 1, fnName: 'setOne', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const inSet: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 5, pausedPane: callPane, callSpan },
    { id: 'setOne', depth: 1, fnName: 'setOne', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const setDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'setOne', depth: 1, fnName: 'setOne', headerLine: 0, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '2' } });
  const s3 = cloneSlots(s0, { 'setOne.p': { state: 'live', value: '64', targetId: 'main.a' } });
  const s6 = cloneSlots(s3, { 'main.a': { state: 'live', value: '1' } });
  const s7 = cloneSlots(s6, { 'setOne.p': { state: 'dead', value: '64', targetId: 'main.a' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'int a = 2',
      expr: spanOf('int a = 2', '2'),
      op: { kind: 'write', slotId: 'main.a', value: '2', span: spanOf('int a = 2', '2'), destSpan: spanOf('int a = 2', 'a') },
      caption: 'main initializes a = 2 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'setOne(&a)',
      expr: spanOf('setOne(&a)', '&a'),
      op: { kind: 'copy' },
      caption: 'Evaluate argument &a.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'addr', slotId: 'main.a', value: '64', span: spanOf('setOne(&a)', '&a') },
      caption: '&a yields address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withSet,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'alloc_params', frameId: 'setOne', callerFrameId: 'main' },
      caption: 'Allocate setOne’s pointer parameter p (address 84).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: withSet,
      slots: s3,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'setOne', arg: { destId: 'setOne.p', value: '64', fromSpan: spanOf(callPane, '64'), kind: 'ptr', targetSlotId: 'main.a' } },
      caption: '64 flies into solid 8-byte pointer cell p with a solid arrow to main’s a.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: pushedBeforeSet,
      slots: s3,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: inSet,
      slots: s3,
      pane: '*p = 1',
      expr: spanOf('*p = 1', '*p'),
      op: { kind: 'enter', frameId: 'setOne', callerFrameId: 'main', callSpan, enlarges: false },
      caption: 'Jump to setOne: *p = 1.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: inSet,
      slots: s3,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: { kind: 'deref', ptrSlotId: 'setOne.p', targetSlotId: 'main.a', span: spanOf('*p = 1', '*p'), replacement: 'a' },
      caption: 'Dereference *p: follow address 64 to main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: inSet,
      slots: s6,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: { kind: 'write', slotId: 'main.a', value: '1', span: spanOf('a = 1', '1'), destSpan: [0, 1], viaPtrId: 'setOne.p' },
      caption: 'Write 1 into main’s a.',
    },
    {
      line: 2,
      activeFrameId: 'setOne',
      frames: inSet,
      slots: s6,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: setZone,
      op: { kind: 'implicit_return', frameId: 'setOne', afterLine: 1, closeBraceLine: 2, codeText: 'return;' },
      caption: 'Implicit `return;` at the end of void function setOne.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: setDead,
      slots: s7,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'setOne', callerFrameId: 'main' },
      caption: 'Return to main and tear down setOne together; main’s a holds 1.',
    },
    mainReturnStep(mainZone, setDead, s7),
  ];

  return {
    id: 'ptr',
    title: '4. Pointer parameter (int*) — contrast with int&',
    note: 'Solid cell + solid arrow for explicit `int* p` vs dashed cell + dashed arrow for `int& amount`.',
    source,
    lineScopes,
    implicitReturnZones: [setZone, mainZone],
    slivers: [stdSliver('slv-ptr', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 5: Nested calls (main -> incDbl -> dbl, equal-width suspended panes)
// ============================================================================
function buildScenarioNested(): FnScenario {
  const source = [
    'int dbl(int k) {',
    '    return k + k;',
    '}',
    'int incDbl(int n) {',
    '    int d = dbl(n + 1);',
    '    return d;',
    '}',
    'int main() {',
    '    int r = incDbl(3);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.r': { id: 'main.r', physId: 'p0', frameId: 'main', name: 'r', label: 'r', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'incDbl.n': { id: 'incDbl.n', physId: 'p1', frameId: 'incDbl', name: 'n', label: 'n', type: 'int', kind: 'val', isParam: true, address: 84, size: 4, colorIdx: 1 },
    'incDbl.d': { id: 'incDbl.d', physId: 'p2', frameId: 'incDbl', name: 'd', label: 'd', type: 'int', kind: 'val', isParam: false, address: 88, size: 4, colorIdx: 2 },
    'dbl.k': { id: 'dbl.k', physId: 'p3', frameId: 'dbl', name: 'k', label: 'k', type: 'int', kind: 'val', isParam: true, address: 108, size: 4, colorIdx: 3 },
  };
  const slotOrder = ['main.r', 'incDbl.n', 'incDbl.d', 'dbl.k'];
  const dblScope: LineScope = { frameId: 'dbl', names: { k: 'dbl.k' } };
  const incScope: LineScope = { frameId: 'incDbl', names: { n: 'incDbl.n', d: 'incDbl.d' } };
  const mainScope: LineScope = { frameId: 'main', names: { r: 'main.r' } };
  const lineScopes = [dblScope, dblScope, dblScope, incScope, incScope, incScope, incScope, mainScope, mainScope, mainScope];
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 8, closeBraceLine: 9, codeText: 'return 0;' };

  const mainCall = 'int r = incDbl(3)';
  const mainCallSpan = spanOf(mainCall, 'incDbl(3)');
  const incCall = 'int d = dbl(4)';
  const incCallSpan = spanOf(incCall, 'dbl(4)');

  const fMain: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' }];
  const fIncParams: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'active', phase: 'params' },
  ];
  const fPushInc: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'active', phase: 'params' },
  ];
  const fInInc: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'active', phase: 'full' },
  ];
  const fDblParams: FrameSnapshot[] = [
    ...fInInc,
    { id: 'dbl', depth: 2, fnName: 'dbl', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const fPushDbl: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
    { id: 'dbl', depth: 2, fnName: 'dbl', headerLine: 0, status: 'active', phase: 'params' },
  ];
  const fInDbl: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'paused', phase: 'full', pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
    { id: 'dbl', depth: 2, fnName: 'dbl', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const fDblDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'active', phase: 'full' },
    { id: 'dbl', depth: 2, fnName: 'dbl', headerLine: 0, status: 'dead', phase: 'full' },
  ];
  const fIncDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' },
    { id: 'incDbl', depth: 1, fnName: 'incDbl', headerLine: 3, status: 'dead', phase: 'full' },
  ];

  const s0 = initSlots(slotOrder);
  const s2 = cloneSlots(s0, { 'incDbl.n': { state: 'live', value: '3' } });
  const s7 = cloneSlots(s2, { 'dbl.k': { state: 'live', value: '4' } });
  const s11 = cloneSlots(s7, { 'dbl.k': { state: 'dead', value: '4' } });
  const s12 = cloneSlots(s11, { 'incDbl.d': { state: 'live', value: '8' } });
  const s15 = cloneSlots(s12, {
    'incDbl.n': { state: 'dead', value: '3' },
    'incDbl.d': { state: 'dead', value: '8' },
  });
  const s16 = cloneSlots(s15, { 'main.r': { state: 'live', value: '8' } });

  const steps: FnStep[] = [
    {
      line: 8,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: mainCall,
      expr: mainCallSpan,
      op: { kind: 'copy' },
      caption: 'main prepares call incDbl(3).',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fIncParams,
      slots: s0,
      pane: mainCall,
      expr: mainCallSpan,
      op: { kind: 'alloc_params', frameId: 'incDbl', callerFrameId: 'main' },
      caption: 'Allocate incDbl’s parameter n.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fIncParams,
      slots: s2,
      pane: mainCall,
      expr: mainCallSpan,
      op: { kind: 'pass_arg', frameId: 'incDbl', arg: { destId: 'incDbl.n', value: '3', fromSpan: spanOf(mainCall, '3'), kind: 'val' } },
      caption: 'Argument 3 flies into incDbl’s parameter n.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fPushInc,
      slots: s2,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan: mainCallSpan },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s2,
      pane: 'int d = dbl(n + 1)',
      expr: spanOf('int d = dbl(n + 1)', 'n + 1'),
      op: { kind: 'enter', frameId: 'incDbl', callerFrameId: 'main', callSpan: mainCallSpan, enlarges: true },
      caption: 'Jump to incDbl: local d allocates and enlarges incDbl’s frame.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s2,
      pane: 'int d = dbl(3 + 1)',
      expr: spanOf('int d = dbl(3 + 1)', '3 + 1'),
      op: { kind: 'read', slotId: 'incDbl.n', value: '3', span: spanOf('int d = dbl(n + 1)', 'n', 8) },
      caption: 'Read incDbl’s n → 3.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s2,
      pane: incCall,
      expr: incCallSpan,
      op: { kind: 'eval', value: '4', span: spanOf('int d = dbl(3 + 1)', '3 + 1') },
      caption: 'Evaluate 3 + 1 → 4.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblParams,
      slots: s2,
      pane: incCall,
      expr: incCallSpan,
      op: { kind: 'alloc_params', frameId: 'dbl', callerFrameId: 'incDbl' },
      caption: 'Allocate dbl’s parameter k (address 108).',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblParams,
      slots: s7,
      pane: incCall,
      expr: incCallSpan,
      op: { kind: 'pass_arg', frameId: 'dbl', arg: { destId: 'dbl.k', value: '4', fromSpan: spanOf(incCall, '4'), kind: 'val' } },
      caption: 'Argument 4 flies into dbl’s parameter k.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fPushDbl,
      slots: s7,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'incDbl', callSpan: incCallSpan },
      caption: 'Push incDbl’s execution pane onto the suspended stack (same width as main’s).',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s7,
      pane: 'return k + k',
      expr: spanOf('return k + k', 'k + k'),
      op: { kind: 'enter', frameId: 'dbl', callerFrameId: 'incDbl', callSpan: incCallSpan, enlarges: false },
      caption: 'Jump to dbl: three frames live; uniform-width suspended panes stack above `return k + k`.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s7,
      pane: 'return 4 + 4',
      expr: spanOf('return 4 + 4', '4 + 4'),
      op: { kind: 'read', slotId: 'dbl.k', value: '4', span: spanOf('return k + k', 'k') },
      caption: 'Read dbl’s k → 4.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s7,
      pane: 'return 8',
      expr: spanOf('return 8', '8'),
      op: { kind: 'return_eval', frameId: 'dbl', value: '8', span: spanOf('return 4 + 4', '4 + 4') },
      caption: 'Evaluate 4 + 4 → 8.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s11,
      pane: 'int d = 8',
      expr: spanOf('int d = 8', '8'),
      op: { kind: 'return_sub', frameId: 'dbl', callerFrameId: 'incDbl', value: '8', callSpan: incCallSpan },
      caption: '8 replaces dbl(4), dbl tears down, and main’s pane glides smoothly down in sync.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s12,
      pane: 'int d = 8',
      expr: spanOf('int d = 8', '8'),
      op: { kind: 'write', slotId: 'incDbl.d', value: '8', span: spanOf('int d = 8', '8'), destSpan: spanOf('int d = 8', 'd') },
      caption: 'Store 8 into incDbl’s local d.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s12,
      pane: 'return d',
      expr: spanOf('return d', 'd'),
      op: { kind: 'copy' },
      caption: 'Move to return d.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s12,
      pane: 'return 8',
      expr: spanOf('return 8', '8'),
      op: { kind: 'return_eval', frameId: 'incDbl', value: '8', span: spanOf('return d', 'd'), readSlotId: 'incDbl.d' },
      caption: 'Evaluate incDbl’s return d → 8.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fIncDead,
      slots: s15,
      pane: 'int r = 8',
      expr: spanOf('int r = 8', '8'),
      op: { kind: 'return_sub', frameId: 'incDbl', callerFrameId: 'main', value: '8', callSpan: mainCallSpan },
      caption: '8 replaces incDbl(3) and tears down incDbl together in one animation.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fIncDead,
      slots: s16,
      pane: 'int r = 8',
      expr: spanOf('int r = 8', '8'),
      op: { kind: 'write', slotId: 'main.r', value: '8', span: spanOf('int r = 8', '8'), destSpan: spanOf('int r = 8', 'r') },
      caption: 'Store 8 into main’s r.',
    },
    mainReturnStep(mainZone, fIncDead, s16),
  ];

  return {
    id: 'nested',
    title: '5. Nested calls (3 frames deep)',
    note: 'Uniform-width suspended panes, separate push & enter steps, synchronized return drop, and implicit `return 0;` in `main`.',
    source,
    lineScopes,
    implicitReturnZones: [mainZone],
    slivers: [
      stdSliver('slv-n1', 1, 68, 'main', 9),
      stdSliver('slv-n2', 2, 92, 'incDbl', 5),
    ],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 6: Struct by value
// ============================================================================
function buildScenarioStruct(): FnScenario {
  const source = [
    'struct Box {',
    '    char tag;',
    '    int val;',
    '};',
    'void tweak(Box b) {',
    '    b.val = 99;',
    '}',
    'int main() {',
    '    int n = 2;',
    '    int m = 5;',
    "    Box box = {'A', 7};",
    '    tweak(box);',
    '}',
  ];
  const structs: Record<string, StructDef> = {
    'main.box': { id: 'main.box', frameId: 'main', name: 'box', type: 'Box', address: 72, size: 8, colorIdx: 2, fieldIds: ['main.box.tag', 'main.box.val'], isParam: false },
    'tweak.b': { id: 'tweak.b', frameId: 'tweak', name: 'b', type: 'Box', address: 96, size: 8, colorIdx: 3, fieldIds: ['tweak.b.tag', 'tweak.b.val'], isParam: true },
  };
  const slotDefs: Record<string, SlotDef> = {
    'main.n': { id: 'main.n', physId: 'p0', frameId: 'main', name: 'n', label: 'n', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'main.m': { id: 'main.m', physId: 'p1', frameId: 'main', name: 'm', label: 'm', type: 'int', kind: 'val', isParam: false, address: 68, size: 4, colorIdx: 1 },
    'main.box.tag': { id: 'main.box.tag', physId: 'p2', frameId: 'main', name: 'box.tag', label: 'tag', type: 'char', kind: 'val', isParam: false, address: 72, size: 1, colorIdx: 2, structId: 'main.box', fieldColorIdx: 0 },
    'main.box.val': { id: 'main.box.val', physId: 'p3', frameId: 'main', name: 'box.val', label: 'val', type: 'int', kind: 'val', isParam: false, address: 76, size: 4, colorIdx: 2, structId: 'main.box', fieldColorIdx: 1 },
    'tweak.b.tag': { id: 'tweak.b.tag', physId: 'p4', frameId: 'tweak', name: 'b.tag', label: 'tag', type: 'char', kind: 'val', isParam: true, address: 96, size: 1, colorIdx: 3, structId: 'tweak.b', fieldColorIdx: 0 },
    'tweak.b.val': { id: 'tweak.b.val', physId: 'p5', frameId: 'tweak', name: 'b.val', label: 'val', type: 'int', kind: 'val', isParam: true, address: 100, size: 4, colorIdx: 3, structId: 'tweak.b', fieldColorIdx: 1 },
  };
  const slotOrder = ['main.n', 'main.m', 'main.box.tag', 'main.box.val', 'tweak.b.tag', 'tweak.b.val'];

  const structScope: LineScope = { frameId: 'main', names: {} };
  const tweakScope: LineScope = { frameId: 'tweak', names: { b: 'tweak.b.val' } };
  const mainScope: LineScope = { frameId: 'main', names: { n: 'main.n', m: 'main.m', box: 'main.box.val' } };
  const lineScopes = [
    structScope, structScope, structScope, structScope,
    tweakScope, tweakScope, tweakScope,
    mainScope, mainScope, mainScope, mainScope, mainScope, mainScope,
  ];
  const tweakZone: ImplicitReturnZone = { frameId: 'tweak', afterLine: 5, closeBraceLine: 6, codeText: 'return;' };
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 11, closeBraceLine: 12, codeText: 'return 0;' };

  const mainOnly: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' }];
  const callPane = "tweak({'A', 7})";
  const callSpan: [number, number] = [0, callPane.length];
  const withTweak: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' },
    { id: 'tweak', depth: 1, fnName: 'tweak', headerLine: 4, status: 'active', phase: 'params' },
  ];
  const pushedBeforeTweak: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 11, pausedPane: callPane, callSpan },
    { id: 'tweak', depth: 1, fnName: 'tweak', headerLine: 4, status: 'active', phase: 'params' },
  ];
  const inTweak: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'paused', phase: 'full', pausedLine: 11, pausedPane: callPane, callSpan },
    { id: 'tweak', depth: 1, fnName: 'tweak', headerLine: 4, status: 'active', phase: 'full' },
  ];
  const tweakDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 7, status: 'active', phase: 'full' },
    { id: 'tweak', depth: 1, fnName: 'tweak', headerLine: 4, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.n': { state: 'live', value: '2' } });
  const s1 = cloneSlots(s0, { 'main.m': { state: 'live', value: '5' } });
  const s2 = cloneSlots(s1, { 'main.box.tag': { state: 'live', value: "'A'" }, 'main.box.val': { state: 'live', value: '7' } });
  const s6 = cloneSlots(s2, { 'tweak.b.tag': { state: 'live', value: "'A'" }, 'tweak.b.val': { state: 'live', value: '7' } });
  const s8 = cloneSlots(s6, { 'tweak.b.val': { state: 'live', value: '99' } });
  const s9 = cloneSlots(s8, { 'tweak.b.tag': { state: 'dead', value: "'A'" }, 'tweak.b.val': { state: 'dead', value: '99' } });

  const initPane = "Box box = {'A', 7}";
  const steps: FnStep[] = [
    {
      line: 8,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s0,
      pane: 'int n = 2',
      expr: spanOf('int n = 2', '2'),
      op: { kind: 'write', slotId: 'main.n', value: '2', span: spanOf('int n = 2', '2'), destSpan: spanOf('int n = 2', 'n') },
      caption: 'main writes 2 into n.',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s1,
      pane: 'int m = 5',
      expr: spanOf('int m = 5', '5'),
      op: { kind: 'write', slotId: 'main.m', value: '5', span: spanOf('int m = 5', '5'), destSpan: spanOf('int m = 5', 'm') },
      caption: 'm sits flush against n; struct `box` breaks the pairing for its rounded frame.',
    },
    {
      line: 10,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s2,
      pane: initPane,
      expr: spanOf(initPane, "{'A', 7}"),
      op: { kind: 'write', slotId: 'main.box', value: "{'A', 7}", span: spanOf(initPane, "{'A', 7}"), destSpan: spanOf(initPane, 'box'), isStruct: true },
      caption: 'Initialize box = {\'A\', 7} as a single value in one step.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s2,
      pane: 'tweak(box)',
      expr: spanOf('tweak(box)', 'box'),
      op: { kind: 'copy' },
      caption: 'Prepare call tweak(box).',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: mainOnly,
      slots: s2,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.box', value: "{'A', 7}", span: spanOf('tweak(box)', 'box'), isStruct: true },
      caption: 'Read struct box → {\'A\', 7}.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: withTweak,
      slots: s2,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'alloc_params', frameId: 'tweak', callerFrameId: 'main' },
      caption: 'Allocate tweak’s struct parameter b (wraps cleanly onto row 2).',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: withTweak,
      slots: s6,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'pass_arg', frameId: 'tweak', arg: { destId: 'tweak.b', value: "{'A', 7}", fromSpan: spanOf(callPane, "{'A', 7}"), kind: 'val', isStruct: true } },
      caption: 'Pass {\'A\', 7} by value into tweak’s parameter b in one motion.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: pushedBeforeTweak,
      slots: s6,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 5,
      activeFrameId: 'tweak',
      frames: inTweak,
      slots: s6,
      pane: 'b.val = 99',
      expr: spanOf('b.val = 99', '99'),
      op: { kind: 'enter', frameId: 'tweak', callerFrameId: 'main', callSpan, enlarges: false },
      caption: 'Jump to tweak: b.val = 99 modifies only the copy.',
    },
    {
      line: 5,
      activeFrameId: 'tweak',
      frames: inTweak,
      slots: s8,
      pane: 'b.val = 99',
      expr: spanOf('b.val = 99', '99'),
      op: { kind: 'write', slotId: 'tweak.b.val', value: '99', span: spanOf('b.val = 99', '99'), destSpan: spanOf('b.val = 99', 'b.val') },
      caption: 'Write 99 into tweak’s b.val; main’s box.val stays 7.',
    },
    {
      line: 6,
      activeFrameId: 'tweak',
      frames: inTweak,
      slots: s8,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: tweakZone,
      op: { kind: 'implicit_return', frameId: 'tweak', afterLine: 5, closeBraceLine: 6, codeText: 'return;' },
      caption: 'Implicit `return;` at the end of void function tweak.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: tweakDead,
      slots: s9,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'tweak', callerFrameId: 'main' },
      caption: 'Return to main and tear down tweak together; main’s box remains {\'A\', 7}.',
    },
    mainReturnStep(mainZone, tweakDead, s9),
  ];

  return {
    id: 'struct',
    title: '6. Struct by value (horizontal wrap & atomic struct copy)',
    note: 'Demonstrates horizontal wrapping, scrollable code when tall, atomic `{\'A\', 7}` copy, and implicit returns.',
    source,
    lineScopes,
    implicitReturnZones: [tweakZone, mainZone],
    slivers: [stdSliver('slv-struct', 1, 80, 'main', 12)],
    structs,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 7: Stack reuse & reading uninitialized memory (UB) — scrollable code!
// ============================================================================
function buildScenarioReuse(): FnScenario {
  const source = [
    'void seed() {',
    '    int secret = 42;',
    '}',
    'void peek() {',
    '    int reused;',
    '    int fresh;',
    '    int a = reused + 1;',
    '    int b = fresh + 1;',
    '}',
    'int main() {',
    '    int base = 1;',
    '    seed();',
    '    peek();',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.base': { id: 'main.base', physId: 'p0', frameId: 'main', name: 'base', label: 'base', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'seed.secret': { id: 'seed.secret', physId: 'p1', frameId: 'seed', name: 'secret', label: 'secret', type: 'int', kind: 'val', isParam: false, address: 84, size: 4, colorIdx: 1 },
    'peek.reused': { id: 'peek.reused', physId: 'p1', frameId: 'peek', name: 'reused', label: 'reused', type: 'int', kind: 'val', isParam: false, address: 84, size: 4, colorIdx: 2 },
    'peek.fresh': { id: 'peek.fresh', physId: 'p2', frameId: 'peek', name: 'fresh', label: 'fresh', type: 'int', kind: 'val', isParam: false, address: 88, size: 4, colorIdx: 3 },
    'peek.a': { id: 'peek.a', physId: 'p3', frameId: 'peek', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: false, address: 92, size: 4, colorIdx: 4 },
    'peek.b': { id: 'peek.b', physId: 'p4', frameId: 'peek', name: 'b', label: 'b', type: 'int', kind: 'val', isParam: false, address: 96, size: 4, colorIdx: 0 },
  };
  const slotOrder = ['main.base', 'seed.secret', 'peek.reused', 'peek.fresh', 'peek.a', 'peek.b'];

  const seedScope: LineScope = { frameId: 'seed', names: { secret: 'seed.secret' } };
  const peekScope: LineScope = { frameId: 'peek', names: { reused: 'peek.reused', fresh: 'peek.fresh', a: 'peek.a', b: 'peek.b' } };
  const mainScope: LineScope = { frameId: 'main', names: { base: 'main.base' } };
  const lineScopes = [
    seedScope, seedScope, seedScope,
    peekScope, peekScope, peekScope, peekScope, peekScope, peekScope,
    mainScope, mainScope, mainScope, mainScope, mainScope,
  ];
  const seedZone: ImplicitReturnZone = { frameId: 'seed', afterLine: 1, closeBraceLine: 2, codeText: 'return;' };
  const peekZone: ImplicitReturnZone = { frameId: 'peek', afterLine: 7, closeBraceLine: 8, codeText: 'return;' };
  const mainZone: ImplicitReturnZone = { frameId: 'main', afterLine: 12, closeBraceLine: 13, codeText: 'return 0;' };

  const fMain: FrameSnapshot[] = [{ id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'active', phase: 'full' }];
  const fPushSeed: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'paused', phase: 'full', pausedLine: 11, pausedPane: 'seed()', callSpan: [0, 6] },
  ];
  const fInSeed: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'paused', phase: 'full', pausedLine: 11, pausedPane: 'seed()', callSpan: [0, 6] },
    { id: 'seed', depth: 1, fnName: 'seed', headerLine: 0, status: 'active', phase: 'full' },
  ];
  const fSeedDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'active', phase: 'full' },
    { id: 'seed', depth: 1, fnName: 'seed', headerLine: 0, status: 'dead', phase: 'full' },
  ];
  const fPushPeek: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'paused', phase: 'full', pausedLine: 12, pausedPane: 'peek()', callSpan: [0, 6] },
    { id: 'seed', depth: 1, fnName: 'seed', headerLine: 0, status: 'dead', phase: 'full' },
  ];
  const fInPeek: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'paused', phase: 'full', pausedLine: 12, pausedPane: 'peek()', callSpan: [0, 6] },
    { id: 'peek', depth: 1, fnName: 'peek', headerLine: 3, status: 'active', phase: 'full' },
  ];
  const fPeekDead: FrameSnapshot[] = [
    { id: 'main', depth: 0, fnName: 'main', headerLine: 9, status: 'active', phase: 'full' },
    { id: 'peek', depth: 1, fnName: 'peek', headerLine: 3, status: 'dead', phase: 'full' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.base': { state: 'live', value: '1' } });
  const s3 = cloneSlots(s0, { 'seed.secret': { state: 'live', value: '42' } });
  const s4 = cloneSlots(s3, { 'seed.secret': { state: 'dead', value: '42' } });
  const s6 = cloneSlots(s4, {
    'peek.reused': { state: 'uninit', value: '42', reused: true },
    'peek.fresh': { state: 'uninit', value: '?' },
  });
  const s9 = cloneSlots(s6, { 'peek.a': { state: 'live', value: '43' } });
  const s13 = cloneSlots(s9, { 'peek.b': { state: 'uninit', value: '?' } });
  const s14 = cloneSlots(s13, {
    'peek.reused': { state: 'dead', value: '42' },
    'peek.fresh': { state: 'dead', value: '?' },
    'peek.a': { state: 'dead', value: '43' },
    'peek.b': { state: 'dead', value: '?' },
  });

  const steps: FnStep[] = [
    {
      line: 10,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'int base = 1',
      expr: spanOf('int base = 1', '1'),
      op: { kind: 'write', slotId: 'main.base', value: '1', span: spanOf('int base = 1', '1'), destSpan: spanOf('int base = 1', 'base') },
      caption: 'main initializes base = 1 at address 64 (code panel scrolls automatically & via mouse wheel).',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'seed()',
      expr: [0, 6],
      op: { kind: 'copy' },
      caption: 'main calls seed().',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: fPushSeed,
      slots: s0,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan: [0, 6] },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 1,
      activeFrameId: 'seed',
      frames: fInSeed,
      slots: s0,
      pane: 'int secret = 42',
      expr: spanOf('int secret = 42', '42'),
      op: { kind: 'enter', frameId: 'seed', callerFrameId: 'main', callSpan: [0, 6], enlarges: false },
      caption: 'Jump to seed: allocates its local `secret` at address 84.',
    },
    {
      line: 1,
      activeFrameId: 'seed',
      frames: fInSeed,
      slots: s3,
      pane: 'int secret = 42',
      expr: spanOf('int secret = 42', '42'),
      op: { kind: 'write', slotId: 'seed.secret', value: '42', span: spanOf('int secret = 42', '42'), destSpan: spanOf('int secret = 42', 'secret') },
      caption: 'seed writes 42 into address 84.',
    },
    {
      line: 2,
      activeFrameId: 'seed',
      frames: fInSeed,
      slots: s3,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: seedZone,
      op: { kind: 'implicit_return', frameId: 'seed', afterLine: 1, closeBraceLine: 2, codeText: 'return;' },
      caption: 'Implicit `return;` at the end of void function seed.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: fSeedDead,
      slots: s4,
      pane: 'seed()',
      op: { kind: 'teardown', frameId: 'seed', callerFrameId: 'main' },
      caption: 'seed returns: `secret` vanishes while 42 stays sitting in memory at address 84.',
    },
    {
      line: 12,
      activeFrameId: 'main',
      frames: fSeedDead,
      slots: s4,
      pane: 'peek()',
      expr: [0, 6],
      op: { kind: 'copy' },
      caption: 'main calls peek() — reusing address 84.',
    },
    {
      line: 12,
      activeFrameId: 'main',
      frames: fPushPeek,
      slots: s4,
      pane: '',
      op: { kind: 'push_pane', callerFrameId: 'main', callSpan: [0, 6] },
      caption: 'Push main’s execution pane onto the suspended stack.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s6,
      pane: 'int a = reused + 1',
      expr: spanOf('int a = reused + 1', 'reused + 1'),
      op: { kind: 'enter', frameId: 'peek', callerFrameId: 'main', callSpan: [0, 6], enlarges: true },
      caption: 'Jump to peek: `reused` sits over leftover 42, `fresh` holds untouched `?`.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s6,
      pane: 'int a = 42 + 1',
      expr: spanOf('int a = 42 + 1', '42 + 1'),
      op: { kind: 'read', slotId: 'peek.reused', value: '42', span: spanOf('int a = reused + 1', 'reused'), ub: true },
      caption: '⚠ UB: reading uninitialized `reused` pulls stale 42 left behind by seed.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s6,
      pane: 'int a = 43',
      expr: spanOf('int a = 43', '43'),
      op: { kind: 'eval', value: '43', span: spanOf('int a = 42 + 1', '42 + 1') },
      caption: 'Evaluate 42 + 1 → 43.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s9,
      pane: 'int a = 43',
      expr: spanOf('int a = 43', '43'),
      op: { kind: 'write', slotId: 'peek.a', value: '43', span: spanOf('int a = 43', '43'), destSpan: spanOf('int a = 43', 'a') },
      caption: 'Store 43 into a.',
    },
    {
      line: 7,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s9,
      pane: 'int b = fresh + 1',
      expr: spanOf('int b = fresh + 1', 'fresh + 1'),
      op: { kind: 'copy' },
      caption: 'Move to int b = fresh + 1.',
    },
    {
      line: 7,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s9,
      pane: 'int b = ? + 1',
      expr: spanOf('int b = ? + 1', '? + 1'),
      op: { kind: 'read', slotId: 'peek.fresh', value: '?', span: spanOf('int b = fresh + 1', 'fresh'), ub: true },
      caption: '⚠ UB: reading never-written `fresh` pulls arbitrary garbage `?`.',
    },
    {
      line: 7,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s9,
      pane: 'int b = ?',
      expr: spanOf('int b = ?', '?'),
      op: { kind: 'eval', value: '?', span: spanOf('int b = ? + 1', '? + 1') },
      caption: 'Arithmetic on unknown garbage produces `?`.',
    },
    {
      line: 7,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s13,
      pane: 'int b = ?',
      expr: spanOf('int b = ?', '?'),
      op: { kind: 'write', slotId: 'peek.b', value: '?', span: spanOf('int b = ?', '?'), destSpan: spanOf('int b = ?', 'b') },
      caption: 'Store indeterminate `?` into b.',
    },
    {
      line: 8,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s13,
      pane: 'return;  /* implicit */',
      expr: [0, 7],
      implicitReturn: peekZone,
      op: { kind: 'implicit_return', frameId: 'peek', afterLine: 7, closeBraceLine: 8, codeText: 'return;' },
      caption: 'Implicit `return;` at the end of void function peek.',
    },
    {
      line: 12,
      activeFrameId: 'main',
      frames: fPeekDead,
      slots: s14,
      pane: 'peek()',
      op: { kind: 'teardown', frameId: 'peek', callerFrameId: 'main' },
      caption: 'peek ends: names disappear while 42, ?, 43, ? linger in memory.',
    },
    mainReturnStep(mainZone, fPeekDead, s14),
  ];

  return {
    id: 'reuse',
    title: '7. Stack reuse & uninitialized reads (UB)',
    note: 'Compact viewport height (≤ 76%) with scrollable code panel (wheel-scroll or drag scrollbar; auto-scrolls to active line), plus implicit `return 0;` in `main`.',
    source,
    lineScopes,
    implicitReturnZones: [seedZone, peekZone, mainZone],
    slivers: [stdSliver('slv-reuse', 1, 68, 'main', 12)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

export const SCENARIOS: FnScenario[] = [
  buildScenarioAdd(),
  buildScenarioBump(),
  buildScenarioRef(),
  buildScenarioPtr(),
  buildScenarioNested(),
  buildScenarioStruct(),
  buildScenarioReuse(),
];

// Dev sanity check: verify every span-replacing op matches prev.pane bounds!
for (const sc of SCENARIOS) {
  for (let i = 1; i < sc.steps.length; i++) {
    const step = sc.steps[i];
    const prev = sc.steps[i - 1];
    const op = step.op;
    if (op && (op.kind === 'read' || op.kind === 'addr' || op.kind === 'eval' || op.kind === 'alias' || op.kind === 'deref' || op.kind === 'return_eval')) {
      const [s, e] = op.span;
      if (s < 0 || e > prev.pane.length || s >= e) {
        throw new Error(`Invalid span [${s},${e}] in ${sc.id} step ${i} for prev.pane "${prev.pane}"`);
      }
    }
  }
}
