// PROTOTYPE ONLY (issue #92): throwaway scenarios and step model for function execution & stack frames.
// Do not merge into main as production code.

export type VarKind = 'val' | 'ptr' | 'ref';
export type SlotLifecycle = 'unborn' | 'live' | 'dead';
export type FrameStatus = 'active' | 'paused' | 'dead';

export interface SlotDef {
  id: string;
  frameId: string;
  name: string;
  type: string;
  kind: VarKind;
  isParam: boolean;
  paramIndex?: number;
  /** Synthetic decimal address (4 bytes for int, 8 for ptr/hidden-ref). */
  address: number;
  size: number;
  colorIdx: number;
}

export interface SlotSnapshot {
  state: SlotLifecycle;
  value: string | null;
  targetId?: string;
}

export interface FrameSnapshot {
  id: string;
  fnName: string;
  signature: string;
  returnType: string;
  status: FrameStatus;
  /** Source line index where this caller is paused waiting for a callee. */
  pausedLine?: number;
  /** Caller's pane text while suspended. */
  pausedPane?: string;
  /** Span of the call expression inside `pausedPane`. */
  callSpan?: [number, number];
  /** Evaluated argument pairs shown during call handoff. */
  paramIds: string[];
  localIds: string[];
}

export interface ArgBinding {
  paramIndex: number;
  paramId: string;
  paramName: string;
  paramType: string;
  argText: string;
  fromSpan: [number, number];
  kind: VarKind;
  targetSlotId?: string;
}

export type FnStepOp =
  | { kind: 'copy' }
  | { kind: 'alloc'; slotId: string }
  | { kind: 'read'; slotId: string; value: string; span: [number, number] }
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
  | { kind: 'call_alloc'; frameId: string; callerFrameId: string; args: ArgBinding[] }
  | { kind: 'pass_arg'; frameId: string; arg: ArgBinding; args: ArgBinding[] }
  | { kind: 'enter'; frameId: string; allocSlotId?: string }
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

export interface ReturnCarry {
  fromFrameId: string;
  value: string;
  phase: 'holding' | 'substituting';
}

export interface FnStep {
  line: number;
  activeFrameId: string;
  frames: FrameSnapshot[];
  slots: Record<string, SlotSnapshot>;
  pane: string;
  expr?: [number, number];
  /** Visible while a callee is active (for Variant B's return slot). */
  returnCarry?: ReturnCarry;
  /** Visible during call_alloc / pass_arg handoff. */
  handoff?: {
    callerPane: string;
    calleeFrameId: string;
    args: ArgBinding[];
    passedCount: number;
  };
  op: FnStepOp | null;
  caption: string;
}

export interface LineScope {
  frameId: string;
  /** Maps identifier names on this source line to their SlotDef id for accurate token coloring. */
  names: Record<string, string>;
}

export interface FnScenario {
  id: string;
  title: string;
  note: string;
  source: string[];
  lineScopes: LineScope[];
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
  patches: Record<string, Partial<FrameSnapshot>> = {},
  append?: FrameSnapshot
): FrameSnapshot[] {
  const out = frames.map(f => ({
    ...f,
    paramIds: [...f.paramIds],
    localIds: [...f.localIds],
    ...(patches[f.id] ?? {}),
  }));
  if (append) out.push(append);
  return out;
}

function initSlots(order: string[]): Record<string, SlotSnapshot> {
  const s: Record<string, SlotSnapshot> = {};
  for (const id of order) s[id] = { state: 'unborn', value: null };
  return s;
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
  const slotDefs: Record<string, SlotDef> = {
    'main.x': { id: 'main.x', frameId: 'main', name: 'x', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'main.y': { id: 'main.y', frameId: 'main', name: 'y', type: 'int', kind: 'val', isParam: false, address: 68, size: 4, colorIdx: 1 },
    'main.s': { id: 'main.s', frameId: 'main', name: 's', type: 'int', kind: 'val', isParam: false, address: 72, size: 4, colorIdx: 2 },
    'add.a': { id: 'add.a', frameId: 'add', name: 'a', type: 'int', kind: 'val', isParam: true, paramIndex: 0, address: 76, size: 4, colorIdx: 3 },
    'add.b': { id: 'add.b', frameId: 'add', name: 'b', type: 'int', kind: 'val', isParam: true, paramIndex: 1, address: 80, size: 4, colorIdx: 4 },
    'add.sum': { id: 'add.sum', frameId: 'add', name: 'sum', type: 'int', kind: 'val', isParam: false, address: 84, size: 4, colorIdx: 0 },
  };
  const slotOrder = ['main.x', 'main.y', 'main.s', 'add.a', 'add.b', 'add.sum'];
  const addScope: LineScope = { frameId: 'add', names: { a: 'add.a', b: 'add.b', sum: 'add.sum' } };
  const mainScope: LineScope = { frameId: 'main', names: { x: 'main.x', y: 'main.y', s: 'main.s' } };
  const lineScopes = [addScope, addScope, addScope, addScope, mainScope, mainScope, mainScope, mainScope, mainScope];

  const mainFrame: FrameSnapshot = {
    id: 'main',
    fnName: 'main',
    signature: 'int main()',
    returnType: 'int',
    status: 'active',
    paramIds: [],
    localIds: ['main.x', 'main.y', 'main.s'],
  };
  const addFrame: FrameSnapshot = {
    id: 'add',
    fnName: 'add',
    signature: 'int add(int a, int b)',
    returnType: 'int',
    status: 'active',
    paramIds: ['add.a', 'add.b'],
    localIds: ['add.sum'],
  };

  const s0 = cloneSlots(initSlots(slotOrder), {
    'main.x': { state: 'live', value: '1' },
  });
  const s1 = cloneSlots(s0, { 'main.y': { state: 'live', value: '6' } });
  const s2 = cloneSlots(s1, { 'main.s': { state: 'live', value: '?' } });
  const s5 = cloneSlots(s2, {
    'add.a': { state: 'live', value: '?' },
    'add.b': { state: 'live', value: '?' },
  });
  const s6 = cloneSlots(s5, { 'add.a': { state: 'live', value: '1' } });
  const s7 = cloneSlots(s6, { 'add.b': { state: 'live', value: '6' } });
  const s8 = cloneSlots(s7, { 'add.sum': { state: 'live', value: '?' } });
  const s12 = cloneSlots(s8, { 'add.sum': { state: 'live', value: '7' } });
  const s16 = cloneSlots(s12, {
    'add.a': { state: 'dead', value: '1' },
    'add.b': { state: 'dead', value: '6' },
    'add.sum': { state: 'dead', value: '7' },
  });
  const s17 = cloneSlots(s16, { 'main.s': { state: 'live', value: '7' } });

  const callPaneDone = 'int s = add(1, 6)';
  const arg0: ArgBinding = {
    paramIndex: 0,
    paramId: 'add.a',
    paramName: 'a',
    paramType: 'int',
    argText: '1',
    fromSpan: spanOf(callPaneDone, '1'),
    kind: 'val',
  };
  const arg1: ArgBinding = {
    paramIndex: 1,
    paramId: 'add.b',
    paramName: 'b',
    paramType: 'int',
    argText: '6',
    fromSpan: spanOf(callPaneDone, '6'),
    kind: 'val',
  };
  const args = [arg0, arg1];

  const fMainOnly = [mainFrame];
  const fCalling = cloneFrames(
    fMainOnly,
    {
      main: {
        status: 'paused',
        pausedLine: 7,
        pausedPane: callPaneDone,
        callSpan: spanOf(callPaneDone, 'add(1, 6)'),
      },
    },
    addFrame
  );
  const fReturnedAlive = cloneFrames(fCalling, {
    main: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    add: { status: 'paused' },
  });
  const fAfterTeardown = cloneFrames(fReturnedAlive, {
    add: { status: 'dead' },
  });

  const steps: FnStep[] = [
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMainOnly,
      slots: s0,
      pane: 'int x = 1',
      expr: spanOf('int x = 1', '1'),
      op: null,
      caption: 'main starts with x = 1.',
    },
    {
      line: 6,
      activeFrameId: 'main',
      frames: fMainOnly,
      slots: s1,
      pane: 'int y = 6',
      expr: spanOf('int y = 6', '6'),
      op: { kind: 'write', slotId: 'main.y', value: '6', span: spanOf('int y = 6', '6'), destSpan: spanOf('int y = 6', 'y') },
      caption: 'Allocate y and store 6.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fMainOnly,
      slots: s2,
      pane: 'int s = add(x, y)',
      expr: spanOf('int s = add(x, y)', 'add(x, y)'),
      op: { kind: 'alloc', slotId: 'main.s' },
      caption: 'Allocate result cell s (garbage ?) before evaluating add(x, y).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fMainOnly,
      slots: s2,
      pane: 'int s = add(1, y)',
      expr: spanOf('int s = add(1, y)', 'add(1, y)'),
      op: { kind: 'read', slotId: 'main.x', value: '1', span: spanOf('int s = add(x, y)', 'x') },
      caption: 'Evaluate first argument: read x → 1.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fMainOnly,
      slots: s2,
      pane: callPaneDone,
      expr: spanOf(callPaneDone, 'add(1, 6)'),
      op: { kind: 'read', slotId: 'main.y', value: '6', span: spanOf('int s = add(1, y)', 'y') },
      caption: 'Evaluate second argument: read y → 6.',
    },
    {
      line: 7,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s5,
      pane: callPaneDone,
      expr: spanOf(callPaneDone, 'add(1, 6)'),
      handoff: { callerPane: callPaneDone, calleeFrameId: 'add', args, passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'add', callerFrameId: 'main', args },
      caption: 'Call add: allocate empty parameter cells a and b in declaration order.',
    },
    {
      line: 0,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s6,
      pane: callPaneDone,
      expr: spanOf(callPaneDone, 'add(1, 6)'),
      handoff: { callerPane: callPaneDone, calleeFrameId: 'add', args, passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'add', arg: arg0, args },
      caption: 'Copy argument 1 into parameter a (position 1).',
    },
    {
      line: 0,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s7,
      pane: callPaneDone,
      expr: spanOf(callPaneDone, 'add(1, 6)'),
      handoff: { callerPane: callPaneDone, calleeFrameId: 'add', args, passedCount: 2 },
      op: { kind: 'pass_arg', frameId: 'add', arg: arg1, args },
      caption: 'Copy argument 6 into parameter b (position 2).',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s8,
      pane: 'int sum = a + b',
      expr: spanOf('int sum = a + b', 'a + b'),
      op: { kind: 'enter', frameId: 'add', allocSlotId: 'add.sum' },
      caption: 'Enter add: allocate local sum (?).',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s8,
      pane: 'int sum = 1 + b',
      expr: spanOf('int sum = 1 + b', '1 + b'),
      op: { kind: 'read', slotId: 'add.a', value: '1', span: spanOf('int sum = a + b', 'a', 8) },
      caption: 'Read parameter a → 1.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s8,
      pane: 'int sum = 1 + 6',
      expr: spanOf('int sum = 1 + 6', '1 + 6'),
      op: { kind: 'read', slotId: 'add.b', value: '6', span: spanOf('int sum = 1 + b', 'b', 8) },
      caption: 'Read parameter b → 6.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s8,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'eval', value: '7', span: spanOf('int sum = 1 + 6', '1 + 6') },
      caption: 'Evaluate 1 + 6 → 7.',
    },
    {
      line: 1,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s12,
      pane: 'int sum = 7',
      expr: spanOf('int sum = 7', '7'),
      op: { kind: 'write', slotId: 'add.sum', value: '7', span: spanOf('int sum = 7', '7'), destSpan: spanOf('int sum = 7', 'sum') },
      caption: 'Store 7 in local sum.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s12,
      pane: 'return sum',
      expr: spanOf('return sum', 'sum'),
      op: { kind: 'copy' },
      caption: 'Reach return statement.',
    },
    {
      line: 2,
      activeFrameId: 'add',
      frames: fCalling,
      slots: s12,
      pane: 'return 7',
      expr: spanOf('return 7', '7'),
      returnCarry: { fromFrameId: 'add', value: '7', phase: 'holding' },
      op: { kind: 'return_eval', frameId: 'add', value: '7', span: spanOf('return sum', 'sum'), readSlotId: 'add.sum' },
      caption: 'Read sum → 7 and save 7 as the call result.',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fReturnedAlive,
      slots: s12,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      returnCarry: { fromFrameId: 'add', value: '7', phase: 'substituting' },
      op: { kind: 'return_sub', frameId: 'add', callerFrameId: 'main', value: '7', callSpan: spanOf(callPaneDone, 'add(1, 6)') },
      caption: 'Replace add(1, 6) at the call site with 7 (before tearing down add).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fAfterTeardown,
      slots: s16,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'teardown', frameId: 'add', callerFrameId: 'main' },
      caption: 'add ends: names a, b, sum disappear (their values linger in memory).',
    },
    {
      line: 7,
      activeFrameId: 'main',
      frames: fAfterTeardown,
      slots: s17,
      pane: 'int s = 7',
      expr: spanOf('int s = 7', '7'),
      op: { kind: 'write', slotId: 'main.s', value: '7', span: spanOf('int s = 7', '7'), destSpan: spanOf('int s = 7', 's') },
      caption: 'Write returned value 7 into s.',
    },
  ];

  return {
    id: 'add',
    title: '1. Value parameters & return value',
    note: 'Mirrors Video 11 & Lab 06: result cell allocated first (?), args evaluated and copied by position, body local created, return value replaces call site before locals vanish.',
    source,
    lineScopes,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 2: Modifying a value parameter (void + shadowed name `a`)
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
    'main.a': { id: 'main.a', frameId: 'main', name: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'bump.a': { id: 'bump.a', frameId: 'bump', name: 'a', type: 'int', kind: 'val', isParam: true, paramIndex: 0, address: 68, size: 4, colorIdx: 1 },
  };
  const slotOrder = ['main.a', 'bump.a'];
  const bumpScope: LineScope = { frameId: 'bump', names: { a: 'bump.a' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [bumpScope, bumpScope, bumpScope, mainScope, mainScope, mainScope, mainScope];

  const mainFrame: FrameSnapshot = {
    id: 'main',
    fnName: 'main',
    signature: 'int main()',
    returnType: 'int',
    status: 'active',
    paramIds: [],
    localIds: ['main.a'],
  };
  const bumpFrame: FrameSnapshot = {
    id: 'bump',
    fnName: 'bump',
    signature: 'void bump(int a)',
    returnType: 'void',
    status: 'active',
    paramIds: ['bump.a'],
    localIds: [],
  };

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '5' } });
  const s3 = cloneSlots(s0, { 'bump.a': { state: 'live', value: '?' } });
  const s4 = cloneSlots(s3, { 'bump.a': { state: 'live', value: '5' } });
  const s8 = cloneSlots(s4, { 'bump.a': { state: 'live', value: '6' } });
  const s9 = cloneSlots(s8, { 'bump.a': { state: 'dead', value: '6' } });

  const arg0: ArgBinding = {
    paramIndex: 0,
    paramId: 'bump.a',
    paramName: 'a',
    paramType: 'int',
    argText: '5',
    fromSpan: spanOf('bump(5)', '5'),
    kind: 'val',
  };
  const args = [arg0];

  const fMain = [mainFrame];
  const fCalling = cloneFrames(
    fMain,
    { main: { status: 'paused', pausedLine: 5, pausedPane: 'bump(5)', callSpan: [0, 7] } },
    bumpFrame
  );
  const fDone = cloneFrames(fCalling, {
    main: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    bump: { status: 'dead' },
  });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'int a = 5',
      expr: spanOf('int a = 5', '5'),
      op: null,
      caption: 'main has local a = 5 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'bump(a)',
      expr: spanOf('bump(a)', 'a'),
      op: { kind: 'copy' },
      caption: 'Call bump(a).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'bump(5)',
      expr: spanOf('bump(5)', 'bump(5)'),
      op: { kind: 'read', slotId: 'main.a', value: '5', span: spanOf('bump(a)', 'a') },
      caption: 'Evaluate argument a → 5.',
    },
    {
      line: 5,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s3,
      pane: 'bump(5)',
      expr: spanOf('bump(5)', 'bump(5)'),
      handoff: { callerPane: 'bump(5)', calleeFrameId: 'bump', args, passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'bump', callerFrameId: 'main', args },
      caption: 'Allocate a separate parameter cell a in bump (address 68, ?).',
    },
    {
      line: 0,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s4,
      pane: 'bump(5)',
      expr: spanOf('bump(5)', 'bump(5)'),
      handoff: { callerPane: 'bump(5)', calleeFrameId: 'bump', args, passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'bump', arg: arg0, args },
      caption: 'Copy 5 into bump’s a.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s4,
      pane: 'a = a + 1',
      expr: spanOf('a = a + 1', 'a + 1'),
      op: { kind: 'enter', frameId: 'bump' },
      caption: 'Enter bump: a refers to bump’s local at 68, not main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s4,
      pane: 'a = 5 + 1',
      expr: spanOf('a = 5 + 1', '5 + 1'),
      op: { kind: 'read', slotId: 'bump.a', value: '5', span: spanOf('a = a + 1', 'a', 3) },
      caption: 'Read bump’s a → 5.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s4,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'eval', value: '6', span: spanOf('a = 5 + 1', '5 + 1') },
      caption: 'Evaluate 5 + 1 → 6.',
    },
    {
      line: 1,
      activeFrameId: 'bump',
      frames: fCalling,
      slots: s8,
      pane: 'a = 6',
      expr: spanOf('a = 6', '6'),
      op: { kind: 'write', slotId: 'bump.a', value: '6', span: spanOf('a = 6', '6'), destSpan: [0, 1] },
      caption: 'Write 6 into bump’s a (main’s a stays 5!).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fDone,
      slots: s9,
      pane: 'bump(5)',
      op: { kind: 'teardown', frameId: 'bump', callerFrameId: 'main' },
      caption: 'void bump returns: its a vanishes (6 lingers), main’s a is still 5.',
    },
  ];

  return {
    id: 'bump',
    title: '2. Void function & shadowed parameter name',
    note: 'Same variable name `a` in both caller and callee: separate memory cells, no return value, caller’s `a` stays 5.',
    source,
    lineScopes,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 3: Reference parameter (int&) — Tests Open Question #4 directly!
// ============================================================================
function buildScenarioRef(): FnScenario {
  const source = [
    'void reset(int& amount) {',
    '    amount = 0;',
    '}',
    'int main() {',
    '    int apples = 6;',
    '    reset(apples);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.apples': { id: 'main.apples', frameId: 'main', name: 'apples', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'reset.amount': { id: 'reset.amount', frameId: 'reset', name: 'amount', type: 'int&', kind: 'ref', isParam: true, paramIndex: 0, address: 68, size: 8, colorIdx: 2 },
  };
  const slotOrder = ['main.apples', 'reset.amount'];
  const resetScope: LineScope = { frameId: 'reset', names: { amount: 'reset.amount' } };
  const mainScope: LineScope = { frameId: 'main', names: { apples: 'main.apples' } };
  const lineScopes = [resetScope, resetScope, resetScope, mainScope, mainScope, mainScope, mainScope];

  const mainFrame: FrameSnapshot = {
    id: 'main',
    fnName: 'main',
    signature: 'int main()',
    returnType: 'int',
    status: 'active',
    paramIds: [],
    localIds: ['main.apples'],
  };
  const resetFrame: FrameSnapshot = {
    id: 'reset',
    fnName: 'reset',
    signature: 'void reset(int& amount)',
    returnType: 'void',
    status: 'active',
    paramIds: ['reset.amount'],
    localIds: [],
  };

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.apples': { state: 'live', value: '6' } });
  const s2 = cloneSlots(s0, { 'reset.amount': { state: 'live', value: '?' } });
  const s3 = cloneSlots(s0, { 'reset.amount': { state: 'live', value: '64', targetId: 'main.apples' } });
  const s6 = cloneSlots(s3, { 'main.apples': { state: 'live', value: '0' } });
  const s7 = cloneSlots(s6, { 'reset.amount': { state: 'dead', value: '64', targetId: 'main.apples' } });

  const arg0: ArgBinding = {
    paramIndex: 0,
    paramId: 'reset.amount',
    paramName: 'amount',
    paramType: 'int&',
    argText: 'apples',
    fromSpan: spanOf('reset(apples)', 'apples'),
    kind: 'ref',
    targetSlotId: 'main.apples',
  };
  const args = [arg0];

  const fMain = [mainFrame];
  const fCalling = cloneFrames(
    fMain,
    { main: { status: 'paused', pausedLine: 5, pausedPane: 'reset(apples)', callSpan: [0, 13] } },
    resetFrame
  );
  const fDone = cloneFrames(fCalling, {
    main: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    reset: { status: 'dead' },
  });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'int apples = 6',
      expr: spanOf('int apples = 6', '6'),
      op: null,
      caption: 'main starts with apples = 6 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'reset(apples)',
      expr: spanOf('reset(apples)', 'apples'),
      op: { kind: 'copy' },
      caption: 'Call reset(apples): apples is passed by reference (no value copy!).',
    },
    {
      line: 5,
      activeFrameId: 'reset',
      frames: fCalling,
      slots: s2,
      pane: 'reset(apples)',
      expr: spanOf('reset(apples)', 'reset(apples)'),
      handoff: { callerPane: 'reset(apples)', calleeFrameId: 'reset', args, passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'reset', callerFrameId: 'main', args },
      caption: 'Open reset frame for reference parameter amount.',
    },
    {
      line: 0,
      activeFrameId: 'reset',
      frames: fCalling,
      slots: s3,
      pane: 'reset(apples)',
      expr: spanOf('reset(apples)', 'reset(apples)'),
      handoff: { callerPane: 'reset(apples)', calleeFrameId: 'reset', args, passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'reset', arg: arg0, args },
      caption: 'Bind reference parameter amount directly to main’s apples.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: fCalling,
      slots: s3,
      pane: 'amount = 0',
      expr: spanOf('amount = 0', 'amount'),
      op: { kind: 'enter', frameId: 'reset' },
      caption: 'Enter reset: prepare amount = 0.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: fCalling,
      slots: s3,
      pane: 'apples = 0',
      expr: spanOf('apples = 0', '0'),
      op: { kind: 'alias', refSlotId: 'reset.amount', targetSlotId: 'main.apples', span: spanOf('amount = 0', 'amount'), replacement: 'apples' },
      caption: 'Resolve reference amount → main’s apples.',
    },
    {
      line: 1,
      activeFrameId: 'reset',
      frames: fCalling,
      slots: s6,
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
      caption: 'Write 0 directly into main’s apples.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fDone,
      slots: s7,
      pane: 'reset(apples)',
      op: { kind: 'teardown', frameId: 'reset', callerFrameId: 'main' },
      caption: 'reset returns: reference amount disappears, apples stays 0.',
    },
  ];

  return {
    id: 'ref',
    title: '3. Reference parameter (int&) — open question #4',
    note: 'Compare all three models: cross-frame name tag under `apples` (A), dashed hidden-pointer cell in `reset` (B), or hollow scoped alias pill + ribbon (C).',
    source,
    lineScopes,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 4: Pointer parameter (int*) — Direct contrast with Scenario 3!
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
    'main.a': { id: 'main.a', frameId: 'main', name: 'a', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'setOne.p': { id: 'setOne.p', frameId: 'setOne', name: 'p', type: 'int*', kind: 'ptr', isParam: true, paramIndex: 0, address: 68, size: 8, colorIdx: 3 },
  };
  const slotOrder = ['main.a', 'setOne.p'];
  const setOneScope: LineScope = { frameId: 'setOne', names: { p: 'setOne.p' } };
  const mainScope: LineScope = { frameId: 'main', names: { a: 'main.a' } };
  const lineScopes = [setOneScope, setOneScope, setOneScope, mainScope, mainScope, mainScope, mainScope];

  const mainFrame: FrameSnapshot = {
    id: 'main',
    fnName: 'main',
    signature: 'int main()',
    returnType: 'int',
    status: 'active',
    paramIds: [],
    localIds: ['main.a'],
  };
  const setOneFrame: FrameSnapshot = {
    id: 'setOne',
    fnName: 'setOne',
    signature: 'void setOne(int* p)',
    returnType: 'void',
    status: 'active',
    paramIds: ['setOne.p'],
    localIds: [],
  };

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.a': { state: 'live', value: '2' } });
  const s3 = cloneSlots(s0, { 'setOne.p': { state: 'live', value: '?' } });
  const s4 = cloneSlots(s0, { 'setOne.p': { state: 'live', value: '64', targetId: 'main.a' } });
  const s8 = cloneSlots(s4, { 'main.a': { state: 'live', value: '1' } });
  const s9 = cloneSlots(s8, { 'setOne.p': { state: 'dead', value: '64', targetId: 'main.a' } });

  const arg0: ArgBinding = {
    paramIndex: 0,
    paramId: 'setOne.p',
    paramName: 'p',
    paramType: 'int*',
    argText: '64',
    fromSpan: spanOf('setOne(64)', '64'),
    kind: 'ptr',
    targetSlotId: 'main.a',
  };
  const args = [arg0];

  const fMain = [mainFrame];
  const fCalling = cloneFrames(
    fMain,
    { main: { status: 'paused', pausedLine: 5, pausedPane: 'setOne(64)', callSpan: [0, 10] } },
    setOneFrame
  );
  const fDone = cloneFrames(fCalling, {
    main: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    setOne: { status: 'dead' },
  });

  const steps: FnStep[] = [
    {
      line: 4,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'int a = 2',
      expr: spanOf('int a = 2', '2'),
      op: null,
      caption: 'main starts with a = 2 at address 64.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'setOne(&a)',
      expr: spanOf('setOne(&a)', '&a'),
      op: { kind: 'copy' },
      caption: 'Call setOne(&a).',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fMain,
      slots: s0,
      pane: 'setOne(64)',
      expr: spanOf('setOne(64)', 'setOne(64)'),
      op: { kind: 'addr', slotId: 'main.a', value: '64', span: spanOf('setOne(&a)', '&a') },
      caption: 'Take the address of a → 64.',
    },
    {
      line: 5,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s3,
      pane: 'setOne(64)',
      expr: spanOf('setOne(64)', 'setOne(64)'),
      handoff: { callerPane: 'setOne(64)', calleeFrameId: 'setOne', args, passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'setOne', callerFrameId: 'main', args },
      caption: 'Allocate 8-byte pointer parameter cell p in setOne (?).',
    },
    {
      line: 0,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s4,
      pane: 'setOne(64)',
      expr: spanOf('setOne(64)', 'setOne(64)'),
      handoff: { callerPane: 'setOne(64)', calleeFrameId: 'setOne', args, passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'setOne', arg: arg0, args },
      caption: 'Copy address 64 into p — p now points back into main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s4,
      pane: '*p = 1',
      expr: spanOf('*p = 1', '*p'),
      op: { kind: 'enter', frameId: 'setOne' },
      caption: 'Enter setOne: prepare *p = 1.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s4,
      pane: '*64 = 1',
      expr: spanOf('*64 = 1', '*64'),
      op: { kind: 'read', slotId: 'setOne.p', value: '64', span: spanOf('*p = 1', 'p') },
      caption: 'Read address stored in p → 64.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s4,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: { kind: 'deref', ptrSlotId: 'setOne.p', targetSlotId: 'main.a', span: spanOf('*64 = 1', '*64'), replacement: 'a' },
      caption: 'Follow address 64 to main’s a.',
    },
    {
      line: 1,
      activeFrameId: 'setOne',
      frames: fCalling,
      slots: s8,
      pane: 'a = 1',
      expr: spanOf('a = 1', '1'),
      op: { kind: 'write', slotId: 'main.a', value: '1', span: spanOf('a = 1', '1'), destSpan: [0, 1], viaPtrId: 'setOne.p' },
      caption: 'Write 1 into main’s a through pointer p.',
    },
    {
      line: 5,
      activeFrameId: 'main',
      frames: fDone,
      slots: s9,
      pane: 'setOne(64)',
      op: { kind: 'teardown', frameId: 'setOne', callerFrameId: 'main' },
      caption: 'setOne returns: p disappears (64 lingers), main’s a stays 1.',
    },
  ];

  return {
    id: 'ptr',
    title: '4. Pointer parameter (int*) — contrast with int&',
    note: 'A real 8-byte parameter cell holds address 64 with a solid pointer arrow back into `main`. Compare directly against Scenario 3.',
    source,
    lineScopes,
    slotDefs,
    slotOrder,
    steps,
  };
}

// ============================================================================
// Scenario 5: Nested calls (main → incDbl → dbl) — 3 frames live at once!
// ============================================================================
function buildScenarioNested(): FnScenario {
  const source = [
    'int dbl(int n) {',
    '    return n * 2;',
    '}',
    'int incDbl(int k) {',
    '    int t = dbl(k);',
    '    return t + 1;',
    '}',
    'int main() {',
    '    int x = 3;',
    '    int r = incDbl(x);',
    '}',
  ];
  const slotDefs: Record<string, SlotDef> = {
    'main.x': { id: 'main.x', frameId: 'main', name: 'x', type: 'int', kind: 'val', isParam: false, address: 64, size: 4, colorIdx: 0 },
    'main.r': { id: 'main.r', frameId: 'main', name: 'r', type: 'int', kind: 'val', isParam: false, address: 68, size: 4, colorIdx: 1 },
    'incDbl.k': { id: 'incDbl.k', frameId: 'incDbl', name: 'k', type: 'int', kind: 'val', isParam: true, paramIndex: 0, address: 72, size: 4, colorIdx: 2 },
    'incDbl.t': { id: 'incDbl.t', frameId: 'incDbl', name: 't', type: 'int', kind: 'val', isParam: false, address: 76, size: 4, colorIdx: 3 },
    'dbl.n': { id: 'dbl.n', frameId: 'dbl', name: 'n', type: 'int', kind: 'val', isParam: true, paramIndex: 0, address: 80, size: 4, colorIdx: 4 },
  };
  const slotOrder = ['main.x', 'main.r', 'incDbl.k', 'incDbl.t', 'dbl.n'];
  const dblScope: LineScope = { frameId: 'dbl', names: { n: 'dbl.n' } };
  const incScope: LineScope = { frameId: 'incDbl', names: { k: 'incDbl.k', t: 'incDbl.t' } };
  const mainScope: LineScope = { frameId: 'main', names: { x: 'main.x', r: 'main.r' } };
  const lineScopes = [
    dblScope, dblScope, dblScope,
    incScope, incScope, incScope, incScope,
    mainScope, mainScope, mainScope, mainScope,
  ];

  const mainFrame: FrameSnapshot = {
    id: 'main',
    fnName: 'main',
    signature: 'int main()',
    returnType: 'int',
    status: 'active',
    paramIds: [],
    localIds: ['main.x', 'main.r'],
  };
  const incFrame: FrameSnapshot = {
    id: 'incDbl',
    fnName: 'incDbl',
    signature: 'int incDbl(int k)',
    returnType: 'int',
    status: 'active',
    paramIds: ['incDbl.k'],
    localIds: ['incDbl.t'],
  };
  const dblFrame: FrameSnapshot = {
    id: 'dbl',
    fnName: 'dbl',
    signature: 'int dbl(int n)',
    returnType: 'int',
    status: 'active',
    paramIds: ['dbl.n'],
    localIds: [],
  };

  const s0 = cloneSlots(initSlots(slotOrder), { 'main.x': { state: 'live', value: '3' } });
  const s1 = cloneSlots(s0, { 'main.r': { state: 'live', value: '?' } });
  const s3 = cloneSlots(s1, { 'incDbl.k': { state: 'live', value: '?' } });
  const s4 = cloneSlots(s3, { 'incDbl.k': { state: 'live', value: '3' } });
  const s5 = cloneSlots(s4, { 'incDbl.t': { state: 'live', value: '?' } });
  const s7 = cloneSlots(s5, { 'dbl.n': { state: 'live', value: '?' } });
  const s8 = cloneSlots(s7, { 'dbl.n': { state: 'live', value: '3' } });
  const s13 = cloneSlots(s8, { 'dbl.n': { state: 'dead', value: '3' } });
  const s14 = cloneSlots(s13, { 'incDbl.t': { state: 'live', value: '6' } });
  const s19 = cloneSlots(s14, {
    'incDbl.k': { state: 'dead', value: '3' },
    'incDbl.t': { state: 'dead', value: '6' },
  });
  const s20 = cloneSlots(s19, { 'main.r': { state: 'live', value: '7' } });

  const argInc: ArgBinding = {
    paramIndex: 0,
    paramId: 'incDbl.k',
    paramName: 'k',
    paramType: 'int',
    argText: '3',
    fromSpan: spanOf('int r = incDbl(3)', '3'),
    kind: 'val',
  };
  const argDbl: ArgBinding = {
    paramIndex: 0,
    paramId: 'dbl.n',
    paramName: 'n',
    paramType: 'int',
    argText: '3',
    fromSpan: spanOf('int t = dbl(3)', '3'),
    kind: 'val',
  };

  const f1 = [mainFrame];
  const f2 = cloneFrames(
    f1,
    {
      main: {
        status: 'paused',
        pausedLine: 9,
        pausedPane: 'int r = incDbl(3)',
        callSpan: spanOf('int r = incDbl(3)', 'incDbl(3)'),
      },
    },
    incFrame
  );
  const f3 = cloneFrames(
    f2,
    {
      incDbl: {
        status: 'paused',
        pausedLine: 4,
        pausedPane: 'int t = dbl(3)',
        callSpan: spanOf('int t = dbl(3)', 'dbl(3)'),
      },
    },
    dblFrame
  );
  const f3Sub = cloneFrames(f3, {
    incDbl: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    dbl: { status: 'paused' },
  });
  const f2AfterDbl = cloneFrames(f3Sub, { dbl: { status: 'dead' } });
  const f1Sub = cloneFrames(f2AfterDbl, {
    main: { status: 'active', pausedLine: undefined, pausedPane: undefined, callSpan: undefined },
    incDbl: { status: 'paused' },
  });
  const f1AfterInc = cloneFrames(f1Sub, { incDbl: { status: 'dead' } });

  const steps: FnStep[] = [
    {
      line: 8,
      activeFrameId: 'main',
      frames: f1,
      slots: s0,
      pane: 'int x = 3',
      expr: spanOf('int x = 3', '3'),
      op: null,
      caption: 'main starts with x = 3.',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: f1,
      slots: s1,
      pane: 'int r = incDbl(x)',
      expr: spanOf('int r = incDbl(x)', 'incDbl(x)'),
      op: { kind: 'alloc', slotId: 'main.r' },
      caption: 'Allocate r (?) before calling incDbl.',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: f1,
      slots: s1,
      pane: 'int r = incDbl(3)',
      expr: spanOf('int r = incDbl(3)', 'incDbl(3)'),
      op: { kind: 'read', slotId: 'main.x', value: '3', span: spanOf('int r = incDbl(x)', 'x') },
      caption: 'Read argument x → 3.',
    },
    {
      line: 9,
      activeFrameId: 'incDbl',
      frames: f2,
      slots: s3,
      pane: 'int r = incDbl(3)',
      expr: spanOf('int r = incDbl(3)', 'incDbl(3)'),
      handoff: { callerPane: 'int r = incDbl(3)', calleeFrameId: 'incDbl', args: [argInc], passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'incDbl', callerFrameId: 'main', args: [argInc] },
      caption: 'Call incDbl: allocate parameter k (?).',
    },
    {
      line: 3,
      activeFrameId: 'incDbl',
      frames: f2,
      slots: s4,
      pane: 'int r = incDbl(3)',
      expr: spanOf('int r = incDbl(3)', 'incDbl(3)'),
      handoff: { callerPane: 'int r = incDbl(3)', calleeFrameId: 'incDbl', args: [argInc], passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'incDbl', arg: argInc, args: [argInc] },
      caption: 'Copy 3 into incDbl’s parameter k.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: f2,
      slots: s5,
      pane: 'int t = dbl(k)',
      expr: spanOf('int t = dbl(k)', 'dbl(k)'),
      op: { kind: 'enter', frameId: 'incDbl', allocSlotId: 'incDbl.t' },
      caption: 'Enter incDbl: allocate local t (?) before calling dbl.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: f2,
      slots: s5,
      pane: 'int t = dbl(3)',
      expr: spanOf('int t = dbl(3)', 'dbl(3)'),
      op: { kind: 'read', slotId: 'incDbl.k', value: '3', span: spanOf('int t = dbl(k)', 'k') },
      caption: 'Read argument k → 3.',
    },
    {
      line: 4,
      activeFrameId: 'dbl',
      frames: f3,
      slots: s7,
      pane: 'int t = dbl(3)',
      expr: spanOf('int t = dbl(3)', 'dbl(3)'),
      handoff: { callerPane: 'int t = dbl(3)', calleeFrameId: 'dbl', args: [argDbl], passedCount: 0 },
      op: { kind: 'call_alloc', frameId: 'dbl', callerFrameId: 'incDbl', args: [argDbl] },
      caption: 'Nested call dbl: 3 frames live at once (main → incDbl → dbl).',
    },
    {
      line: 0,
      activeFrameId: 'dbl',
      frames: f3,
      slots: s8,
      pane: 'int t = dbl(3)',
      expr: spanOf('int t = dbl(3)', 'dbl(3)'),
      handoff: { callerPane: 'int t = dbl(3)', calleeFrameId: 'dbl', args: [argDbl], passedCount: 1 },
      op: { kind: 'pass_arg', frameId: 'dbl', arg: argDbl, args: [argDbl] },
      caption: 'Copy 3 into dbl’s parameter n.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: f3,
      slots: s8,
      pane: 'return n * 2',
      expr: spanOf('return n * 2', 'n * 2'),
      op: { kind: 'enter', frameId: 'dbl' },
      caption: 'Enter dbl: evaluate return n * 2.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: f3,
      slots: s8,
      pane: 'return 3 * 2',
      expr: spanOf('return 3 * 2', '3 * 2'),
      op: { kind: 'read', slotId: 'dbl.n', value: '3', span: spanOf('return n * 2', 'n', 6) },
      caption: 'Read n → 3.',
    },
    {
      line: 1,
      activeFrameId: 'dbl',
      frames: f3,
      slots: s8,
      pane: 'return 6',
      expr: spanOf('return 6', '6'),
      returnCarry: { fromFrameId: 'dbl', value: '6', phase: 'holding' },
      op: { kind: 'return_eval', frameId: 'dbl', value: '6', span: spanOf('return 3 * 2', '3 * 2') },
      caption: 'Evaluate 3 * 2 → 6 and capture return value.',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: f3Sub,
      slots: s8,
      pane: 'int t = 6',
      expr: spanOf('int t = 6', '6'),
      returnCarry: { fromFrameId: 'dbl', value: '6', phase: 'substituting' },
      op: { kind: 'return_sub', frameId: 'dbl', callerFrameId: 'incDbl', value: '6', callSpan: spanOf('int t = dbl(3)', 'dbl(3)') },
      caption: 'Return 6 to incDbl’s call site (replacing dbl(3)).',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: f2AfterDbl,
      slots: s13,
      pane: 'int t = 6',
      expr: spanOf('int t = 6', '6'),
      op: { kind: 'teardown', frameId: 'dbl', callerFrameId: 'incDbl' },
      caption: 'dbl ends: parameter n disappears (3 lingers).',
    },
    {
      line: 4,
      activeFrameId: 'incDbl',
      frames: f2AfterDbl,
      slots: s14,
      pane: 'int t = 6',
      expr: spanOf('int t = 6', '6'),
      op: { kind: 'write', slotId: 'incDbl.t', value: '6', span: spanOf('int t = 6', '6'), destSpan: spanOf('int t = 6', 't') },
      caption: 'Store 6 into incDbl’s local t.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: f2AfterDbl,
      slots: s14,
      pane: 'return t + 1',
      expr: spanOf('return t + 1', 't + 1'),
      op: { kind: 'copy' },
      caption: 'Continue incDbl at return t + 1.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: f2AfterDbl,
      slots: s14,
      pane: 'return 6 + 1',
      expr: spanOf('return 6 + 1', '6 + 1'),
      op: { kind: 'read', slotId: 'incDbl.t', value: '6', span: spanOf('return t + 1', 't', 6) },
      caption: 'Read t → 6.',
    },
    {
      line: 5,
      activeFrameId: 'incDbl',
      frames: f2AfterDbl,
      slots: s14,
      pane: 'return 7',
      expr: spanOf('return 7', '7'),
      returnCarry: { fromFrameId: 'incDbl', value: '7', phase: 'holding' },
      op: { kind: 'return_eval', frameId: 'incDbl', value: '7', span: spanOf('return 6 + 1', '6 + 1') },
      caption: 'Evaluate 6 + 1 → 7 and capture return value.',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: f1Sub,
      slots: s14,
      pane: 'int r = 7',
      expr: spanOf('int r = 7', '7'),
      returnCarry: { fromFrameId: 'incDbl', value: '7', phase: 'substituting' },
      op: { kind: 'return_sub', frameId: 'incDbl', callerFrameId: 'main', value: '7', callSpan: spanOf('int r = incDbl(3)', 'incDbl(3)') },
      caption: 'Return 7 to main’s call site (replacing incDbl(3)).',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: f1AfterInc,
      slots: s19,
      pane: 'int r = 7',
      expr: spanOf('int r = 7', '7'),
      op: { kind: 'teardown', frameId: 'incDbl', callerFrameId: 'main' },
      caption: 'incDbl ends: k and t disappear (3 and 6 linger).',
    },
    {
      line: 9,
      activeFrameId: 'main',
      frames: f1AfterInc,
      slots: s20,
      pane: 'int r = 7',
      expr: spanOf('int r = 7', '7'),
      op: { kind: 'write', slotId: 'main.r', value: '7', span: spanOf('int r = 7', '7'), destSpan: spanOf('int r = 7', 'r') },
      caption: 'Store 7 into main’s r.',
    },
  ];

  return {
    id: 'nested',
    title: '5. Nested calls (main → incDbl → dbl)',
    note: 'Three active frames at once: tests horizontal vs. stacked scaling, paused caller chains, and returning to an intermediate frame before returning to `main`.',
    source,
    lineScopes,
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
];
