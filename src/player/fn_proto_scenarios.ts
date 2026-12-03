// PROTOTYPE ONLY (issue #92, iteration 2): unified candidate scenarios for function execution,
// stack frames, structs, alignment cut-outs, bookkeeping slivers, and garbage/memory reuse.
// Do not merge into main as production code.

export type VarKind = 'val' | 'ptr' | 'ref';
export type SlotState = 'unused' | 'live' | 'dead';
export type FrameStatus = 'unused' | 'active' | 'paused' | 'dead';

export interface StructDef {
  id: string;
  frameId: string;
  name: string;
  type: string;
  address: number;
  size: number;
  colorIdx: number;
  fieldIds: string[];
}

export interface SlotDef {
  id: string;
  /** Physical stack cell id (shared when sequential calls reuse the same stack address). */
  physId: string;
  frameId: string;
  name: string;
  /** Display label under the cell (field name for struct fields, var name otherwise). */
  label: string;
  type: string;
  kind: VarKind;
  isParam: boolean;
  /** Synthetic decimal address (bumped across frames for bookkeeping). */
  address: number;
  size: number;
  colorIdx: number;
  structId?: string;
  fieldColorIdx?: number;
}

export interface BookkeepingEntry {
  offset: number;
  size: number;
  label: string;
  detail: string;
}

export interface BookkeepingSliver {
  id: string;
  /** Placed immediately before this frame column index (between frameIdx - 1 and frameIdx). */
  beforeFrameCol: number;
  startAddress: number;
  size: number;
  title: string;
  entries: BookkeepingEntry[];
}

export interface SlotSnapshot {
  state: SlotState;
  value: string | null;
  targetId?: string;
  /** True when the value is uninitialized garbage or leftover bytes from an earlier call. */
  garbage?: boolean;
  /** Optional note on where leftover bytes came from (for hover / subtle styling). */
  reusedFrom?: string;
}

export interface FrameSnapshot {
  id: string;
  /** Which horizontal frame column this frame occupies (0 = main, 1 = first callee slot, etc.). */
  col: number;
  fnName: string;
  status: FrameStatus;
  /** Source line index where this caller is paused waiting for a callee. */
  pausedLine?: number;
  /** Caller's pane text while suspended. */
  pausedPane?: string;
  /** Span of the call expression inside `pausedPane` (stays highlighted!). */
  callSpan?: [number, number];
}

export interface ArgFlight {
  paramId: string;
  value: string;
  fromSpan: [number, number];
  kind: VarKind;
  targetSlotId?: string;
}

export type FnStepOp =
  | { kind: 'copy' }
  | { kind: 'read'; slotId: string; value: string; span: [number, number]; garbage?: boolean }
  | { kind: 'addr'; slotId: string; value: string; span: [number, number] }
  | { kind: 'eval'; value: string; span: [number, number] }
  | {
      kind: 'write';
      slotId: string;
      value: string;
      span: [number, number];
      destSpan: [number, number];
      viaRefId?: string;
      viaPtrId?: string;
    }
  | { kind: 'pass_arg'; frameId: string; arg: ArgFlight }
  | { kind: 'enter'; frameId: string; callerFrameId: string; callSpan: [number, number] }
  | { kind: 'claim_uninit'; slotId: string; inheritedValue: string | null; reusedFrom?: string }
  | { kind: 'alias'; refSlotId: string; targetSlotId: string; span: [number, number]; replacement: string }
  | { kind: 'deref'; ptrSlotId: string; targetSlotId: string; span: [number, number]; replacement: string }
  | { kind: 'return_eval'; frameId: string; value: string; span: [number, number]; readSlotId?: string }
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
  /** Which frame is currently displayed in each horizontal frame column. */
  frames: FrameSnapshot[];
  /** Physical cell snapshots keyed by `SlotDef.id`. */
  slots: Record<string, SlotSnapshot>;
  pane: string;
  expr?: [number, number];
  op: FnStepOp | null;
  caption: string;
}

export interface LineScope {
  frameId: string;
  names: Record<string, string>;
}

export interface FrameColumnDef {
  col: number;
  /** Default frame id shown when no call has claimed this column yet. */
  defaultFrameId: string;
  /** All frame ids that can occupy this column (usually 1; 2 in memory reuse scenario). */
  frameIds: string[];
}

export interface FnScenario {
  id: string;
  title: string;
  note: string;
  source: string[];
  lineScopes: LineScope[];
  frameColumns: FrameColumnDef[];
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

function cloneFrames(
  frames: FrameSnapshot[],
  patches: Record<string, Partial<FrameSnapshot>> = {}
): FrameSnapshot[] {
  return frames.map(f => ({ ...f, ...(patches[f.id] ?? {}) }));
}

function initSlots(order: string[]): Record<string, SlotSnapshot> {
  const s: Record<string, SlotSnapshot> = {};
  for (const id of order) s[id] = { state: 'unused', value: null };
  return s;
}

function stdSliver(
  id: string,
  beforeFrameCol: number,
  startAddress: number,
  callerName: string,
  returnLineNum: number
): BookkeepingSliver {
  return {
    id,
    beforeFrameCol,
    startAddress,
    size: 16,
    title: `Call bookkeeping (${startAddress}–${startAddress + 15}, 16 B)`,
    entries: [
      {
        offset: 0,
        size: 8,
        label: 'Saved bp',
        detail: `Previous stack frame base pointer for ${callerName}`,
      },
      {
        offset: 8,
        size: 8,
        label: 'Return address',
        detail: `Instruction address to resume ${callerName} (line ${returnLineNum})`,
      },
    ],
  };
}

// ============================================================================
// Scenario 1: Value parameters, body local, return value, teardown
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
  // main: 64(x), 68(y), 72(s) -> end 76. Sliver: 76..91 (16 B). add: 92(a), 96(b), 100(sum).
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

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'add', col: 1, fnName: 'add', status: 'unused' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.x': { state: 'live', value: '1' } });
  const s1 = cloneSlots(s0, { 'main.y': { state: 'live', value: '6' } });
  const s4 = cloneSlots(s1, { 'add.a': { state: 'live', value: '1' } });
  const s5 = cloneSlots(s4, { 'add.b': { state: 'live', value: '6' } });
  const s9 = cloneSlots(s5, { 'add.sum': { state: 'live', value: '7' } });
  const s12 = cloneSlots(s9, {
    'add.a': { state: 'dead', value: '1' },
    'add.b': { state: 'dead', value: '6' },
    'add.sum': { state: 'dead', value: '7' },
  });
  const s13 = cloneSlots(s12, { 'main.s': { state: 'live', value: '7' } });

  const callPane = 'int s = add(1, 6)';
  const callSpan = spanOf(callPane, 'add(1, 6)');

  const framesPassing = cloneFrames(baseFrames, {
    main: { status: 'active' },
    add: { status: 'active' },
  });
  const framesInAdd = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 7, pausedPane: callPane, callSpan },
    add: { status: 'active' },
  });
  const framesReturned = cloneFrames(baseFrames, {
    main: { status: 'active' },
    add: { status: 'active' },
  });
  const framesDead = cloneFrames(baseFrames, {
    main: { status: 'active' },
    add: { status: 'dead' },
  });

  const steps: FnStep[] = [
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'int x = 1',
      expr: spanOf('int x = 1', '1'),
      op: { kind: 'write', slotId: 'main.x', value: '1', span: spanOf('int x = 1', '1'), destSpan: spanOf('int x = 1', 'x') },
      caption: 'main writes 1 into x (unused stack cells start dimmed).',
    },
    {
      line: 6,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s1,
      pane: 'int y = 6',
      expr: spanOf('int y = 6', '6'),
      op: { kind: 'write', slotId: 'main.y', value: '6', span: spanOf('int y = 6', '6'), destSpan: spanOf('int y = 6', 'y') },
      caption: 'main writes 6 into y (stuck flush against x at address 68).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s1,
      pane: 'int s = add(x, y)',
      expr: spanOf('int s = add(x, y)', 'add(x, y)'),
      op: { kind: 'copy' },
      caption: 'Line 8 begins evaluating add(x, y).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s1,
      pane: 'int s = add(1, y)',
      expr: spanOf('int s = add(1, y)', 'add(1, y)'),
      op: { kind: 'read', slotId: 'main.x', value: '1', span: spanOf('int s = add(x, y)', 'x') },
      caption: 'First argument reads x → 1.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s1,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.y', value: '6', span: spanOf('int s = add(1, y)', 'y') },
      caption: 'Second argument reads y → 6. Both arguments are ready.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s4,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'add',
        arg: { paramId: 'add.a', value: '1', fromSpan: spanOf(callPane, '1'), kind: 'val' },
      },
      caption: 'Argument 1 flies straight from the pane into parameter a (address 92, after the 16 B bookkeeping sliver).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s5,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'add',
        arg: { paramId: 'add.b', value: '6', fromSpan: spanOf(callPane, '6'), kind: 'val' },
      },
      caption: 'Argument 6 flies straight from the pane into parameter b (address 96).',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s5,
      pane: 'int sum = a + b',
      expr: spanOf('int sum = a + b', 'a + b'),
      op: { kind: 'enter', frameId: 'add', callerFrameId: 'main', callSpan },
      caption: 'Execution enters add: main’s pane shrinks with striped borders and stays tethered to line 8.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s5,
      pane: 'int sum = 1 + b',
      expr: spanOf('int sum = 1 + b', '1 + b'),
      op: { kind: 'read', slotId: 'add.a', value: '1', span: spanOf('int sum = a + b', 'a') },
      caption: 'Read parameter a → 1.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s5,
      pane: 'int sum = 1 + 6',
      expr: spanOf('int sum = 1 + 6', '1 + 6'),
      op: { kind: 'read', slotId: 'add.b', value: '6', span: spanOf('int sum = 1 + b', 'b') },
      caption: 'Read parameter b → 6.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s5,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'eval', value: '7', span: spanOf('int sum = 1 + 6', '1 + 6') },
      caption: 'Evaluate 1 + 6 → 7.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s9,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'write', slotId: 'add.sum', value: '7', span: spanOf('int sum = 7', '7'), destSpan: spanOf('int sum = 7', 'sum') },
      caption: 'Store 7 into add’s local variable sum.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s9,
      pane: 'return sum',
      expr: spanOf('return sum', 'sum'),
      op: { kind: 'copy' },
      caption: 'Move to return sum.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: framesInAdd,
      slots: s9,
      pane: 'return 7',
      expr: spanOf('return 7', '7'),
      op: { kind: 'return_eval', frameId: 'add', value: '7', span: spanOf('return sum', 'sum'), readSlotId: 'add.sum' },
      caption: 'Evaluate return expression: sum → 7.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: framesReturned,
      slots: s9,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'return_sub', frameId: 'add', callerFrameId: 'main', value: '7', callSpan },
      caption: 'Return value 7 replaces add(1, 6) in main’s pane as it expands back to full size.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s12,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'teardown', frameId: 'add', callerFrameId: 'main' },
      caption: 'add ends: parameter and local names disappear while values 1, 6, 7 linger faintly in memory.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s13,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'write', slotId: 'main.s', value: '7', span: spanOf('int s = 7', '7'), destSpan: spanOf('int s = 7', 's') },
      caption: 'Store 7 into main’s s.',
    },
  ];

  return {
    id: 'add',
    title: '1. Value parameters & return value',
    note: 'Core Video 11 / Lab 06 flow: flush locals, hoverable 16 B call bookkeeping sliver, single-motion pane→param flights, animated shrunk striped caller pane, return substitution, then teardown.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'add', frameIds: ['add'] },
    ],
    slivers: [stdSliver('slv-add', 1, 76, 'main', 8)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 2: Void function & shadowed parameter name (pass by value)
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
  // main: 64(a) -> end 68. Sliver: 68..83 (16 B). bump: 84(a).
  const slotDefs: Record<string, SlotDef> = {
    'main.a': { id: 'main.a', physId: 'p0', frameId: 'main', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'bump.a': { id: 'bump.a', physId: 'p1', frameId: 'bump', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: true, address: 84, size: 4, colorIdx: 3 },
  };
  const slotOrder = ['main.a', 'bump.a'];
  const bumpScope: LineScope = { frameId: 'bump', names: { a: 'bump.a' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [bumpScope, bumpScope, bumpScope, mainScope, mainScope, mainScope, mainScope];

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'bump', col: 1, fnName: 'bump', status: 'unused' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '5' } });
  const s3 = cloneSlots(s0, { 'bump.a': { state: 'live', value: '5' } });
  const s7 = cloneSlots(s3, { 'bump.a': { state: 'live', value: '6' } });
  const s8 = cloneSlots(s7, { 'bump.a': { state: 'dead', value: '6' } });

  const callPane = 'bump(5)';
  const callSpan: [number, number] = [0, callPane.length];
  const framesPassing = cloneFrames(baseFrames, { bump: { status: 'active' } });
  const framesInBump = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 5, pausedPane: callPane, callSpan },
    bump: { status: 'active' },
  });
  const framesDead = cloneFrames(baseFrames, { bump: { status: 'dead' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'int a = 5',
      expr: spanOf('int a = 5', '5'),
      op: { kind: 'write', slotId: 'main.a', value: '5', span: spanOf('int a = 5', '5'), destSpan: spanOf('int a = 5', 'a') },
      caption: 'main initializes its own a = 5 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'bump(a)',
      expr: [0, 7],
      op: { kind: 'copy' },
      caption: 'Prepare call bump(a).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.a', value: '5', span: spanOf('bump(a)', 'a') },
      caption: 'Evaluate argument: main’s a → 5.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s3,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'bump',
        arg: { paramId: 'bump.a', value: '5', fromSpan: spanOf(callPane, '5'), kind: 'val' },
      },
      caption: '5 flies into bump’s separate parameter a at address 84.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: framesInBump,
      slots: s3,
      pane: 'a = a + 1',
      expr: spanOf('a = a + 1', 'a + 1'),
      op: { kind: 'enter', frameId: 'bump', callerFrameId: 'main', callSpan },
      caption: 'Enter bump: inside bump, a refers to address 84, not main’s address 64.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: framesInBump,
      slots: s3,
      pane: 'a = 5 + 1',
      expr: spanOf('a = 5 + 1', '5 + 1'),
      op: { kind: 'read', slotId: 'bump.a', value: '5', span: spanOf('a = a + 1', 'a', 3) },
      caption: 'Read bump’s a → 5.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: framesInBump,
      slots: s3,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'eval', value: '6', span: spanOf('a = 5 + 1', '5 + 1') },
      caption: 'Evaluate 5 + 1 → 6.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: framesInBump,
      slots: s7,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'write', slotId: 'bump.a', value: '6', span: spanOf('a = 6', '6'), destSpan: [0, 1] },
      caption: 'Write 6 into bump’s a (main’s a stays 5!).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s8,
      pane: 'bump(5)',
      op: { kind: 'teardown', frameId: 'bump', callerFrameId: 'main' },
      caption: 'bump returns void and tears down: 6 lingers in dead memory while main’s a is still 5.',
    },
  ];

  return {
    id: 'bump',
    title: '2. Void function & shadowed name (pass by value)',
    note: 'Same variable name `a` in two frames at distinct addresses (64 vs 84), separated by the 16 B bookkeeping sliver.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'bump', frameIds: ['bump'] },
    ],
    slivers: [stdSliver('slv-bump', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 3: Reference parameter (int&) — hollow pill + tangent-aligned arrow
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

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'reset', col: 1, fnName: 'reset', status: 'unused' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.apples': { state: 'live', value: '5' } });
  const s2 = cloneSlots(s0, { 'reset.amount': { state: 'live', value: null, targetId: 'main.apples' } });
  const s5 = cloneSlots(s2, { 'main.apples': { state: 'live', value: '0' } });
  const s6 = cloneSlots(s5, { 'reset.amount': { state: 'dead', value: null, targetId: 'main.apples' } });

  const callPane = 'reset(apples)';
  const callSpan: [number, number] = [0, callPane.length];
  const framesPassing = cloneFrames(baseFrames, { reset: { status: 'active' } });
  const framesInReset = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 5, pausedPane: callPane, callSpan },
    reset: { status: 'active' },
  });
  const framesDead = cloneFrames(baseFrames, { reset: { status: 'dead' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'int apples = 5',
      expr: spanOf('int apples = 5', '5'),
      op: { kind: 'write', slotId: 'main.apples', value: '5', span: spanOf('int apples = 5', '5'), destSpan: spanOf('int apples = 5', 'apples') },
      caption: 'main initializes apples = 5 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'copy' },
      caption: 'Prepare call reset(apples). Because amount is int&, apples is not copied.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s2,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'reset',
        arg: {
          paramId: 'reset.amount',
          value: 'apples',
          fromSpan: spanOf(callPane, 'apples'),
          kind: 'ref',
          targetSlotId: 'main.apples',
        },
      },
      caption: 'Bind reference parameter amount directly to main’s apples cell (hollow pill + tangent-aligned arrow).',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: framesInReset,
      slots: s2,
      pane: 'amount = 0',
      expr: spanOf('amount = 0', 'amount'),
      op: { kind: 'enter', frameId: 'reset', callerFrameId: 'main', callSpan },
      caption: 'Enter reset: amount = 0.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: framesInReset,
      slots: s2,
      pane: 'apples = 0',
      expr: spanOf('apples = 0', '0'),
      op: {
        kind: 'alias',
        refSlotId: 'reset.amount',
        targetSlotId: 'main.apples',
        span: spanOf('amount = 0', 'amount'),
        replacement: 'apples',
      },
      caption: 'Follow reference amount → main’s apples.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: framesInReset,
      slots: s5,
      pane: 'apples = 0',
      expr: spanOf('apples = 0', '0'),
      op: {
        kind: 'write',
        slotId: 'main.apples',
        value: '0',
        span: spanOf('apples = 0', '0'),
        destSpan: spanOf('apples = 0', 'apples'),
        viaRefId: 'reset.amount',
      },
      caption: 'Write 0 directly into main’s apples cell (address 64).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s6,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'reset', callerFrameId: 'main' },
      caption: 'reset ends: the binding disappears, and main’s apples keeps 0.',
    },
  ];

  return {
    id: 'ref',
    title: '3. Reference parameter (int&)',
    note: 'Hollow pill inside `reset` with no extra "alias"/"ref" text — just the name and a curved arrow whose arrowhead aligns to the arrow curve.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'reset', frameIds: ['reset'] },
    ],
    slivers: [stdSliver('slv-ref', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 4: Pointer parameter (int*) — side-by-side contrast with int&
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
  // main: 64(a) -> end 68. Sliver: 68..83 (16 B). setOne: 84(p, 8B).
  const slotDefs: Record<string, SlotDef> = {
    'main.a': { id: 'main.a', physId: 'p0', frameId: 'main', name: 'a', label: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'setOne.p': { id: 'setOne.p', physId: 'p1', frameId: 'setOne', name: 'p', label: 'p', type: 'int*', kind: 'ptr', isParam: true, address: 84, size: 8, colorIdx: 1 },
  };
  const slotOrder = ['main.a', 'setOne.p'];
  const setScope: LineScope = { frameId: 'setOne', names: { p: 'setOne.p' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [setScope, setScope, setScope, mainScope, mainScope, mainScope, mainScope];

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'setOne', col: 1, fnName: 'setOne', status: 'unused' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '2' } });
  const s3 = cloneSlots(s0, { 'setOne.p': { state: 'live', value: '64', targetId: 'main.a' } });
  const s6 = cloneSlots(s3, { 'main.a': { state: 'live', value: '1' } });
  const s7 = cloneSlots(s6, { 'setOne.p': { state: 'dead', value: '64', targetId: 'main.a' } });

  const callPane = 'setOne(64)';
  const callSpan: [number, number] = [0, callPane.length];
  const framesPassing = cloneFrames(baseFrames, { setOne: { status: 'active' } });
  const framesInSet = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 5, pausedPane: callPane, callSpan },
    setOne: { status: 'active' },
  });
  const framesDead = cloneFrames(baseFrames, { setOne: { status: 'dead' } });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'int a = 2',
      expr: spanOf('int a = 2', '2'),
      op: { kind: 'write', slotId: 'main.a', value: '2', span: spanOf('int a = 2', '2'), destSpan: spanOf('int a = 2', 'a') },
      caption: 'main initializes a = 2 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'setOne(&a)',
      expr: spanOf('setOne(&a)', '&a'),
      op: { kind: 'copy' },
      caption: 'Evaluate argument &a.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'addr', slotId: 'main.a', value: '64', span: spanOf('setOne(&a)', '&a') },
      caption: '&a yields address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s3,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'setOne',
        arg: { paramId: 'setOne.p', value: '64', fromSpan: spanOf(callPane, '64'), kind: 'ptr', targetSlotId: 'main.a' },
      },
      caption: '64 flies into real 8-byte pointer cell p at address 84; its arrow connects to main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: framesInSet,
      slots: s3,
      pane: '*p = 1',
      expr: spanOf('*p = 1', '*p'),
      op: { kind: 'enter', frameId: 'setOne', callerFrameId: 'main', callSpan },
      caption: 'Enter setOne: *p = 1.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: framesInSet,
      slots: s3,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: {
        kind: 'deref',
        ptrSlotId: 'setOne.p',
        targetSlotId: 'main.a',
        span: spanOf('*p = 1', '*p'),
        replacement: 'a',
      },
      caption: 'Dereference *p: follow address 64 back to main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: framesInSet,
      slots: s6,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: {
        kind: 'write',
        slotId: 'main.a',
        value: '1',
        span: spanOf('a = 1', '1'),
        destSpan: [0, 1],
        viaPtrId: 'setOne.p',
      },
      caption: 'Write 1 into main’s a.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s7,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'setOne', callerFrameId: 'main' },
      caption: 'setOne ends: pointer cell p loses its name (64 lingers faintly) and main’s a holds 1.',
    },
  ];

  return {
    id: 'ptr',
    title: '4. Pointer parameter (int*) — contrast with int&',
    note: 'Unlike `int&`, `int* p` is a real 8-byte storage cell holding address `64` with a solid pointer arc.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'setOne', frameIds: ['setOne'] },
    ],
    slivers: [stdSliver('slv-ptr', 1, 68, 'main', 6)],
    structs: {},
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 5: Nested calls (main -> incDbl -> dbl, 3 frames live at once)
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
  // main: 64(r) -> end 68. Sliver1: 68..83. incDbl: 84(n), 88(d) -> end 92. Sliver2: 92..107. dbl: 108(k).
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

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'incDbl', col: 1, fnName: 'incDbl', status: 'unused' },
    { id: 'dbl', col: 2, fnName: 'dbl', status: 'unused' },
  ];

  const mainCall = 'int r = incDbl(3)';
  const mainCallSpan = spanOf(mainCall, 'incDbl(3)');
  const incCall = 'int d = dbl(4)';
  const incCallSpan = spanOf(incCall, 'dbl(4)');

  const fPassInc = cloneFrames(baseFrames, { incDbl: { status: 'active' } });
  const fInInc = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
    incDbl: { status: 'active' },
  });
  const fPassDbl = cloneFrames(fInInc, { dbl: { status: 'active' } });
  const fInDbl = cloneFrames(fInInc, {
    incDbl: { status: 'paused', pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
    dbl: { status: 'active' },
  });
  const fDblRet = cloneFrames(fInInc, { dbl: { status: 'active' } });
  const fDblDead = cloneFrames(fInInc, { dbl: { status: 'dead' } });
  const fIncRet = cloneFrames(baseFrames, { incDbl: { status: 'active' }, dbl: { status: 'dead' } });
  const fAllDead = cloneFrames(baseFrames, { incDbl: { status: 'dead' }, dbl: { status: 'dead' } });

  const s0 = initSlots(slotOrder);
  const s1 = cloneSlots(s0, { 'incDbl.n': { state: 'live', value: '3' } });
  const s5 = cloneSlots(s1, { 'dbl.k': { state: 'live', value: '4' } });
  const s10 = cloneSlots(s5, { 'dbl.k': { state: 'dead', value: '4' } });
  const s11 = cloneSlots(s10, { 'incDbl.d': { state: 'live', value: '8' } });
  const s14 = cloneSlots(s11, {
    'incDbl.n': { state: 'dead', value: '3' },
    'incDbl.d': { state: 'dead', value: '8' },
  });
  const s15 = cloneSlots(s14, { 'main.r': { state: 'live', value: '8' } });

  const steps: FnStep[] = [
    {
      line: 8,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: mainCall,
      expr: mainCallSpan,
      op: { kind: 'copy' },
      caption: 'main prepares call incDbl(3).',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fPassInc,
      slots: s1,
      pane: mainCall,
      expr: mainCallSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'incDbl',
        arg: { paramId: 'incDbl.n', value: '3', fromSpan: spanOf(mainCall, '3'), kind: 'val' },
      },
      caption: 'Argument 3 flies into incDbl’s parameter n.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s1,
      pane: 'int d = dbl(n + 1)',
      expr: spanOf('int d = dbl(n + 1)', 'n + 1'),
      op: { kind: 'enter', frameId: 'incDbl', callerFrameId: 'main', callSpan: mainCallSpan },
      caption: 'Enter incDbl: main’s pane shrinks with striped borders and stays tethered to line 9.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s1,
      pane: 'int d = dbl(3 + 1)',
      expr: spanOf('int d = dbl(3 + 1)', '3 + 1'),
      op: { kind: 'read', slotId: 'incDbl.n', value: '3', span: spanOf('int d = dbl(n + 1)', 'n', 8) },
      caption: 'Read incDbl’s n → 3.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fInInc,
      slots: s1,
      pane: incCall,
      expr: incCallSpan,
      op: { kind: 'eval', value: '4', span: spanOf('int d = dbl(3 + 1)', '3 + 1') },
      caption: 'Evaluate argument 3 + 1 → 4.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fPassDbl,
      slots: s5,
      pane: incCall,
      expr: incCallSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'dbl',
        arg: { paramId: 'dbl.k', value: '4', fromSpan: spanOf(incCall, '4'), kind: 'val' },
      },
      caption: 'Argument 4 flies into dbl’s parameter k (address 108).',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s5,
      pane: 'return k + k',
      expr: spanOf('return k + k', 'k + k'),
      op: { kind: 'enter', frameId: 'dbl', callerFrameId: 'incDbl', callSpan: incCallSpan },
      caption: 'Three frames active: both paused caller panes stay stacked and tethered to their code lines.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s5,
      pane: 'return 4 + 4',
      expr: spanOf('return 4 + 4', '4 + 4'),
      op: { kind: 'read', slotId: 'dbl.k', value: '4', span: spanOf('return k + k', 'k') },
      caption: 'Read dbl’s k → 4.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: fInDbl,
      slots: s5,
      pane: 'return 8',
      expr: spanOf('return 8', '8'),
      op: { kind: 'return_eval', frameId: 'dbl', value: '8', span: spanOf('return 4 + 4', '4 + 4') },
      caption: 'Evaluate return expression 4 + 4 → 8.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblRet,
      slots: s5,
      pane: 'int d = 8',
      expr: spanOf('int d = 8', '8'),
      op: { kind: 'return_sub', frameId: 'dbl', callerFrameId: 'incDbl', value: '8', callSpan: incCallSpan },
      caption: '8 replaces dbl(4) in incDbl’s pane as it expands back to full size.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s10,
      pane: 'int d = 8',
      expr: spanOf('int d = 8', '8'),
      op: { kind: 'teardown', frameId: 'dbl', callerFrameId: 'incDbl' },
      caption: 'dbl ends (k’s name fades, 4 lingers); main stays paused above incDbl.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s11,
      pane: 'int d = 8',
      expr: spanOf('int d = 8', '8'),
      op: { kind: 'write', slotId: 'incDbl.d', value: '8', span: spanOf('int d = 8', '8'), destSpan: spanOf('int d = 8', 'd') },
      caption: 'Store 8 into incDbl’s local d.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: fDblDead,
      slots: s11,
      pane: 'return 8',
      expr: spanOf('return 8', '8'),
      op: { kind: 'return_eval', frameId: 'incDbl', value: '8', span: spanOf('return d', 'd'), readSlotId: 'incDbl.d' },
      caption: 'Evaluate incDbl’s return d → 8.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fIncRet,
      slots: s11,
      pane: 'int r = 8',
      expr: spanOf('int r = 8', '8'),
      op: { kind: 'return_sub', frameId: 'incDbl', callerFrameId: 'main', value: '8', callSpan: mainCallSpan },
      caption: '8 replaces incDbl(3) in main’s pane as it expands back to full size.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fAllDead,
      slots: s14,
      pane: 'int r = 8',
      expr: spanOf('int r = 8', '8'),
      op: { kind: 'teardown', frameId: 'incDbl', callerFrameId: 'main' },
      caption: 'incDbl ends: n and d fade out.',
    },
    {
      line: 8,
      activeFrameId: 'main',
      frames: fAllDead,
      slots: s15,
      pane: 'int r = 8',
      expr: spanOf('int r = 8', '8'),
      op: { kind: 'write', slotId: 'main.r', value: '8', span: spanOf('int r = 8', '8'), destSpan: spanOf('int r = 8', 'r') },
      caption: 'Store 8 into main’s r.',
    },
  ];

  return {
    id: 'nested',
    title: '5. Nested calls (3 frames deep)',
    note: 'Two stacked shrunk caller panes each tethered by a dimmed line to their paused code line, plus two hoverable bookkeeping slivers.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'incDbl', frameIds: ['incDbl'] },
      { col: 2, defaultFrameId: 'dbl', frameIds: ['dbl'] },
    ],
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
// Scenario 6: Struct passed by value + alignment padding cut-out + flush vs struct pairing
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
    '    Box box = {\'A\', 7};',
    '    tweak(box);',
    '}',
  ];
  // main:
  //   64..67 (n, 4B) + 68..71 (m, 4B) -> flush stuck together!
  //   72..79 (box, struct Box: tag at 72 (1B), 3B alignment cut-out at 73..75, val at 76 (4B))
  // Sliver: 80..95 (16 B).
  // tweak:
  //   96..103 (b, struct Box: tag at 96 (1B), 3B alignment cut-out at 97..99, val at 100 (4B))
  const structs: Record<string, StructDef> = {
    'main.box': {
      id: 'main.box',
      frameId: 'main',
      name: 'box',
      type: 'Box',
      address: 72,
      size: 8,
      colorIdx: 2,
      fieldIds: ['main.box.tag', 'main.box.val'],
    },
    'tweak.b': {
      id: 'tweak.b',
      frameId: 'tweak',
      name: 'b',
      type: 'Box',
      address: 96,
      size: 8,
      colorIdx: 3,
      fieldIds: ['tweak.b.tag', 'tweak.b.val'],
    },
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

  const baseFrames: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'tweak', col: 1, fnName: 'tweak', status: 'unused' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.n': { state: 'live', value: '2' } });
  const s1 = cloneSlots(s0, { 'main.m': { state: 'live', value: '5' } });
  const s2 = cloneSlots(s1, { 'main.box.tag': { state: 'live', value: "'A'" } });
  const s3 = cloneSlots(s2, { 'main.box.val': { state: 'live', value: '7' } });
  const s6 = cloneSlots(s3, { 'tweak.b.tag': { state: 'live', value: "'A'" } });
  const s7 = cloneSlots(s6, { 'tweak.b.val': { state: 'live', value: '7' } });
  const s9 = cloneSlots(s7, { 'tweak.b.val': { state: 'live', value: '99' } });
  const s10 = cloneSlots(s9, {
    'tweak.b.tag': { state: 'dead', value: "'A'" },
    'tweak.b.val': { state: 'dead', value: '99' },
  });

  const callPane = "tweak({'A', 7})";
  const callSpan: [number, number] = [0, callPane.length];
  const framesPassing = cloneFrames(baseFrames, { tweak: { status: 'active' } });
  const framesInTweak = cloneFrames(baseFrames, {
    main: { status: 'paused', pausedLine: 11, pausedPane: callPane, callSpan },
    tweak: { status: 'active' },
  });
  const framesDead = cloneFrames(baseFrames, { tweak: { status: 'dead' } });

  const steps: FnStep[] = [
    {
      line: 8,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s0,
      pane: 'int n = 2',
      expr: spanOf('int n = 2', '2'),
      op: { kind: 'write', slotId: 'main.n', value: '2', span: spanOf('int n = 2', '2'), destSpan: spanOf('int n = 2', 'n') },
      caption: 'main initializes n = 2 at address 64.',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s1,
      pane: 'int m = 5',
      expr: spanOf('int m = 5', '5'),
      op: { kind: 'write', slotId: 'main.m', value: '5', span: spanOf('int m = 5', '5'), destSpan: spanOf('int m = 5', 'm') },
      caption: 'm sits flush against n (inset inner borders, zero gap between regular ints).',
    },
    {
      line: 10,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s2,
      pane: "Box box = {'A', 7}",
      expr: spanOf("Box box = {'A', 7}", "'A'"),
      op: { kind: 'write', slotId: 'main.box.tag', value: "'A'", span: spanOf("Box box = {'A', 7}", "'A'"), destSpan: spanOf("Box box = {'A', 7}", 'box') },
      caption: 'Struct `box` breaks the flush pairing for its frame; hover the 3 B alignment cut-out (73–75) between `tag` and `val`.',
    },
    {
      line: 10,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s3,
      pane: "Box box = {'A', 7}",
      expr: spanOf("Box box = {'A', 7}", '7'),
      op: { kind: 'write', slotId: 'main.box.val', value: '7', span: spanOf("Box box = {'A', 7}", '7'), destSpan: spanOf("Box box = {'A', 7}", 'box') },
      caption: 'Initialize field box.val = 7 at aligned address 76.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s3,
      pane: 'tweak(box)',
      expr: spanOf('tweak(box)', 'box'),
      op: { kind: 'copy' },
      caption: 'Prepare call tweak(box).',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: baseFrames,
      slots: s3,
      pane: callPane,
      expr: callSpan,
      op: { kind: 'read', slotId: 'main.box.val', value: "{'A', 7}", span: spanOf('tweak(box)', 'box') },
      caption: 'Read struct argument box → {\'A\', 7}.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s6,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'tweak',
        arg: { paramId: 'tweak.b.tag', value: "'A'", fromSpan: spanOf(callPane, "'A'"), kind: 'val' },
      },
      caption: 'Pass struct by value: field tag (\'A\') flies into tweak’s b.tag (address 96).',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: framesPassing,
      slots: s7,
      pane: callPane,
      expr: callSpan,
      op: {
        kind: 'pass_arg',
        frameId: 'tweak',
        arg: { paramId: 'tweak.b.val', value: '7', fromSpan: spanOf(callPane, '7'), kind: 'val' },
      },
      caption: 'Field val (7) flies into tweak’s b.val (address 100, after its own 3 B alignment cut-out).',
    },
    {
      line: 5,
      activeFrameId: 'tweak',
      frames: framesInTweak,
      slots: s7,
      pane: 'b.val = 99',
      expr: spanOf('b.val = 99', '99'),
      op: { kind: 'enter', frameId: 'tweak', callerFrameId: 'main', callSpan },
      caption: 'Enter tweak: b.val = 99 modifies only the copy inside tweak.',
    },
    {
      line: 5,
      activeFrameId: 'tweak',
      frames: framesInTweak,
      slots: s9,
      pane: 'b.val = 99',
      expr: spanOf('b.val = 99', '99'),
      op: { kind: 'write', slotId: 'tweak.b.val', value: '99', span: spanOf('b.val = 99', '99'), destSpan: spanOf('b.val = 99', 'b.val') },
      caption: 'Write 99 into tweak’s b.val; main’s box.val stays 7.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: framesDead,
      slots: s10,
      pane: callPane,
      op: { kind: 'teardown', frameId: 'tweak', callerFrameId: 'main' },
      caption: 'tweak ends: b disappears while main’s box is untouched ({\'A\', 7}).',
    },
  ];

  return {
    id: 'struct',
    title: '6. Struct by value, flush pairing break & alignment cut-out',
    note: 'Regular ints `n` and `m` stick together flush; `Box box` breaks the pairing for its struct frame and shows a hoverable 3 B alignment cut-out between `char tag` and `int val`.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'tweak', frameIds: ['tweak'] },
    ],
    slivers: [stdSliver('slv-struct', 1, 80, 'main', 12)],
    structs,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 7: Memory reuse & reading uninitialized garbage
// ============================================================================
function buildScenarioReuse(): FnScenario {
  const source = [
    'void seed() {',
    '    int secret = 42;',
    '}',
    'void peek() {',
    '    int reused;',
    '    int fresh;',
    '    int sum = reused + fresh;',
    '}',
    'int main() {',
    '    int base = 1;',
    '    seed();',
    '    peek();',
    '}',
  ];
  // main: 64(base) -> end 68.
  // Sliver: 68..83 (16 B).
  // Callee column (col 1):
  //   Address 84: shared by `seed.secret` and `peek.reused` (SAME physId `p1`!)
  //   Address 88: `peek.fresh` (physId `p2`, never written -> garbage `?`)
  //   Address 92: `peek.sum` (physId `p3`)
  const slotDefs: Record<string, SlotDef> = {
    'main.base': { id: 'main.base', physId: 'p0', frameId: 'main', name: 'base', label: 'base', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'seed.secret': { id: 'seed.secret', physId: 'p1', frameId: 'seed', name: 'secret', label: 'secret', type: 'int', kind: 'val', isParam: false, address: 84, size: 4, colorIdx: 1 },
    'peek.reused': { id: 'peek.reused', physId: 'p1', frameId: 'peek', name: 'reused', label: 'reused', type: 'int', kind: 'val', isParam: false, address: 84, size: 4, colorIdx: 2 },
    'peek.fresh': { id: 'peek.fresh', physId: 'p2', frameId: 'peek', name: 'fresh', label: 'fresh', type: 'int', kind: 'val', isParam: false, address: 88, size: 4, colorIdx: 3 },
    'peek.sum': { id: 'peek.sum', physId: 'p3', frameId: 'peek', name: 'sum', label: 'sum', type: 'int', kind: 'val', isParam: false, address: 92, size: 4, colorIdx: 4 },
  };
  const slotOrder = ['main.base', 'seed.secret', 'peek.reused', 'peek.fresh', 'peek.sum'];

  const seedScope: LineScope = { frameId: 'seed', names: { secret: 'seed.secret' } };
  const peekScope: LineScope = { frameId: 'peek', names: { reused: 'peek.reused', fresh: 'peek.fresh', sum: 'peek.sum' } };
  const mainScope: LineScope = { frameId: 'main', names: { base: 'main.base' } };
  const lineScopes = [
    seedScope, seedScope, seedScope,
    peekScope, peekScope, peekScope, peekScope, peekScope,
    mainScope, mainScope, mainScope, mainScope, mainScope,
  ];

  const fInit: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'seed', col: 1, fnName: 'seed', status: 'unused' },
  ];
  const fInSeed: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'paused', pausedLine: 10, pausedPane: 'seed()', callSpan: [0, 6] },
    { id: 'seed', col: 1, fnName: 'seed', status: 'active' },
  ];
  const fSeedDead: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'seed', col: 1, fnName: 'seed', status: 'dead' },
  ];
  const fInPeek: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'paused', pausedLine: 11, pausedPane: 'peek()', callSpan: [0, 6] },
    { id: 'peek', col: 1, fnName: 'peek', status: 'active' },
  ];
  const fPeekDead: FrameSnapshot[] = [
    { id: 'main', col: 0, fnName: 'main', status: 'active' },
    { id: 'peek', col: 1, fnName: 'peek', status: 'dead' },
  ];

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.base': { state: 'live', value: '1' } });
  const s3 = cloneSlots(s0, { 'seed.secret': { state: 'live', value: '42' } });
  const s4 = cloneSlots(s3, { 'seed.secret': { state: 'dead', value: '42' } });
  // When peek enters and claims `int reused;` at address 84, 42 is STILL there (reused leftover)!
  const s6 = cloneSlots(s4, {
    'peek.reused': { state: 'live', value: '42', garbage: true, reusedFrom: 'seed::secret' },
  });
  // `int fresh;` at address 88 was never written -> unknown garbage `?`!
  const s7 = cloneSlots(s6, {
    'peek.fresh': { state: 'live', value: '?', garbage: true },
  });
  const s12 = cloneSlots(s7, {
    'peek.sum': { state: 'live', value: '?', garbage: true },
  });
  const s13 = cloneSlots(s12, {
    'peek.reused': { state: 'dead', value: '42', garbage: true },
    'peek.fresh': { state: 'dead', value: '?', garbage: true },
    'peek.sum': { state: 'dead', value: '?', garbage: true },
  });

  const steps: FnStep[] = [
    {
      line: 9,
      activeFrameId: 'main',
      frames: fInit,
      slots: s0,
      pane: 'int base = 1',
      expr: spanOf('int base = 1', '1'),
      op: { kind: 'write', slotId: 'main.base', value: '1', span: spanOf('int base = 1', '1'), destSpan: spanOf('int base = 1', 'base') },
      caption: 'main initializes base = 1 at address 64.',
    },
    {
      line: 10,
      activeFrameId: 'main',
      frames: fInit,
      slots: s0,
      pane: 'seed()',
      expr: [0, 6],
      op: { kind: 'copy' },
      caption: 'main calls seed().',
    },
    {
      line: 1,
      activeFrameId: 'seed',
      frames: fInSeed,
      slots: s0,
      pane: 'int secret = 42',
      expr: spanOf('int secret = 42', '42'),
      op: { kind: 'enter', frameId: 'seed', callerFrameId: 'main', callSpan: [0, 6] },
      caption: 'Enter seed: its frame starts at address 84 (after the 16 B bookkeeping sliver).',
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
      line: 10,
      activeFrameId: 'main',
      frames: fSeedDead,
      slots: s4,
      pane: 'seed()',
      op: { kind: 'teardown', frameId: 'seed', callerFrameId: 'main' },
      caption: 'seed returns: the name `secret` vanishes, but 42 is NOT erased from address 84.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: fSeedDead,
      slots: s4,
      pane: 'peek()',
      expr: [0, 6],
      op: { kind: 'copy' },
      caption: 'Next, main calls peek() — reusing the exact same stack region starting at address 84!',
    },
    {
      line: 4,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s6,
      pane: 'int reused',
      expr: spanOf('int reused', 'reused'),
      op: { kind: 'enter', frameId: 'peek', callerFrameId: 'main', callSpan: [0, 6] },
      caption: 'peek’s uninitialized `reused` lands on address 84 and inherits seed’s leftover 42!',
    },
    {
      line: 5,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s7,
      pane: 'int fresh',
      expr: spanOf('int fresh', 'fresh'),
      op: { kind: 'claim_uninit', slotId: 'peek.fresh', inheritedValue: '?' },
      caption: 'Uninitialized `fresh` lands on address 88 — never written, so it holds unknown garbage `?`.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s7,
      pane: 'int sum = reused + fresh',
      expr: spanOf('int sum = reused + fresh', 'reused + fresh'),
      op: { kind: 'copy' },
      caption: 'Now peek reads both uninitialized locals (undefined behavior!).',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s7,
      pane: 'int sum = 42 + fresh',
      expr: spanOf('int sum = 42 + fresh', '42 + fresh'),
      op: { kind: 'read', slotId: 'peek.reused', value: '42', span: spanOf('int sum = reused + fresh', 'reused'), garbage: true },
      caption: 'Reading uninitialized `reused` pulls the leftover 42 out of address 84.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s7,
      pane: 'int sum = 42 + ?',
      expr: spanOf('int sum = 42 + ?', '42 + ?'),
      op: { kind: 'read', slotId: 'peek.fresh', value: '?', span: spanOf('int sum = 42 + fresh', 'fresh'), garbage: true },
      caption: 'Reading uninitialized `fresh` pulls unknown garbage `?` out of address 88.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s7,
      pane: 'int sum = ?',
      expr: spanOf('int sum = ?', '?'),
      op: { kind: 'eval', value: '?', span: spanOf('int sum = 42 + ?', '42 + ?') },
      caption: '42 + garbage evaluates to unknown garbage `?`.',
    },
    {
      line: 6,
      activeFrameId: 'peek',
      frames: fInPeek,
      slots: s12,
      pane: 'int sum = ?',
      expr: spanOf('int sum = ?', '?'),
      op: { kind: 'write', slotId: 'peek.sum', value: '?', span: spanOf('int sum = ?', '?'), destSpan: spanOf('int sum = ?', 'sum') },
      caption: 'Store `?` into sum at address 92.',
    },
    {
      line: 11,
      activeFrameId: 'main',
      frames: fPeekDead,
      slots: s13,
      pane: 'peek()',
      op: { kind: 'teardown', frameId: 'peek', callerFrameId: 'main' },
      caption: 'peek ends: its names disappear, leaving 42, ?, ? sitting in addresses 84–95.',
    },
  ];

  return {
    id: 'reuse',
    title: '7. Stack reuse & reading uninitialized garbage',
    note: 'After `seed` returns, `42` lingers at address `84`. When `peek` is called next, its uninitialized `reused` lands on address `84` (inheriting `42`), while `fresh` at `88` holds raw garbage `?`.',
    source,
    lineScopes,
    frameColumns: [
      { col: 0, defaultFrameId: 'main', frameIds: ['main'] },
      { col: 1, defaultFrameId: 'seed', frameIds: ['seed', 'peek'] },
    ],
    slivers: [stdSliver('slv-reuse', 1, 68, 'main', 11)],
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
