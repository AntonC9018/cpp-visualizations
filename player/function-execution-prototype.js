var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
(function() {
  "use strict";
  const CHAR = 0.602;
  const CODE_SIZE = 25;
  const CODE_GUTTER = 62;
  const CODE_CHAR = CODE_SIZE * CHAR;
  const LINE = 56;
  const CELL = 64;
  const MARGIN = 28;
  const FRAME = { side: 4, stroke: 2.5 };
  const GAP = 2 * FRAME.side + FRAME.stroke;
  const DIM = 0.5;
  const T = {
    prepare: 0.55,
    travel: 1.1,
    settle: 0.6,
    follow: 0.9,
    writeHold: 0.8,
    copyBegin: 0.15,
    copyTravel: 1,
    // Instant playback: how long each settled state shows before the next.
    instantHold: 0.8
  };
  const KEYWORDS = /* @__PURE__ */ new Set(["int", "std", "cout", "endl", "struct", "auto", "const"]);
  const EASE = 'calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1"';
  const PALETTE = [
    "bg",
    "panel",
    "pane",
    "fg",
    "muted",
    "grey",
    "context",
    "read",
    "read-fill",
    "write",
    "write-fill",
    "deref-fill",
    "highlight",
    "dead-fill",
    "dead-stroke",
    "gap-stroke",
    "tether",
    "error",
    "type-label"
  ];
  const VARIABLE_COLOURS = 5;
  const FIELD_COLOURS = 4;
  const TYPE_COLOURS = 6;
  const STRINGS = {
    en: {
      play: "Play",
      pause: "Pause",
      back: "Back",
      next: "Next",
      replay: "Replay step",
      reset: "Reset",
      speed: "Playback speed",
      instant: "Instant",
      byteOrder: "Memory byte order",
      littleEndian: "Little-endian (least significant byte first)",
      bigEndian: "Big-endian (most significant byte first)",
      littleEndianShort: "Little-endian",
      bigEndianShort: "Big-endian",
      scrub: "Execution step",
      output: "Output:",
      stage: "Code, memory and expression evaluation",
      jump: "Jump to line {line}: {code}",
      copy: "Line {line}: {code}",
      read: "Read {name}: {value}",
      compound: "Read {name}: {value}; {name} {compound}= … becomes {name} = {value} {compound} …",
      addr: "Take the address of {name}: {value}",
      deref: "Follow the address in {via} to {target}",
      eval: "Evaluate: {value}",
      write: "Store {value} in {name}",
      print: "Print {value}",
      bind: "{name} becomes another name for {target}",
      alias: "{name} is another name for {target}",
      blank: { "\n": "Print a newline", "	": "Print a tab", " ": "Print a space" },
      convert: "Convert {from} to {to}: {value}",
      clash: "Does not compile: {value} is {from}, {slot} needs {to}",
      error: "This visualization could not be loaded."
    },
    ru: {
      play: "Пуск",
      pause: "Пауза",
      back: "Назад",
      next: "Далее",
      replay: "Повторить шаг",
      reset: "Сначала",
      speed: "Скорость",
      instant: "Мгновенно",
      byteOrder: "Порядок байтов в памяти",
      littleEndian: "Little-endian (младший байт первым)",
      bigEndian: "Big-endian (старший байт первым)",
      littleEndianShort: "Little-endian",
      bigEndianShort: "Big-endian",
      scrub: "Шаг выполнения",
      output: "Вывод:",
      stage: "Код, память и вычисление выражения",
      jump: "Перейти к строке {line}: {code}",
      copy: "Строка {line}: {code}",
      read: "Чтение {name}: {value}",
      compound: "Чтение {name}: {value}; {name} {compound}= … превращается в {name} = {value} {compound} …",
      addr: "Адрес {name}: {value}",
      deref: "Переход по адресу из {via} к {target}",
      eval: "Вычисление: {value}",
      write: "Запись {value} в {name}",
      print: "Вывод {value}",
      bind: "{name} становится ещё одним именем для {target}",
      alias: "{name} — другое имя для {target}",
      blank: { "\n": "Вывод перевода строки", "	": "Вывод табуляции", " ": "Вывод пробела" },
      convert: "Преобразование {from} в {to}: {value}",
      clash: "Не компилируется: {value} имеет тип {from}, а для {slot} нужен {to}",
      error: "Не удалось загрузить визуализацию."
    }
  };
  const ICONS = {
    play: '<path d="M5 3.5v13l11-6.5z"/>',
    pause: '<path d="M5 3.5h3.5v13H5zM11.5 3.5H15v13h-3.5z"/>',
    back: '<path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2.2"/>',
    next: '<path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2"/>',
    replay: '<path d="M15.5 10a5.5 5.5 0 1 1-1.8-4.1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.8 2.6v4.6h-4.6z"/>',
    reset: '<path d="M4 4h2.2v12H4zM16 4v12l-8.5-6z"/>'
  };
  function themeName() {
    const theme = document.documentElement.dataset.theme;
    if (theme === "light" || theme === "dark") return theme;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function strings() {
    const lang = (document.documentElement.lang || "en").toLowerCase().split("-")[0];
    return STRINGS[lang] || STRINGS.en;
  }
  function icon(name) {
    return `<svg class="cv-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="currentColor">${ICONS[name]}</svg>`;
  }
  const round = (value) => Math.round(value * 100) / 100;
  const ESC_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };
  const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
  function text(x, y, value, size, color, anchor = "start") {
    const str = Object.is(value, -0) ? "-0" : String(value);
    if (!str.trim()) return "";
    const length = str.length > 1 ? ` textLength="${round(str.length * size * CHAR)}" lengthAdjust="spacing"` : "";
    return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" xml:space="preserve"${length}>${esc(str)}</text>`;
  }
  function rect(x, y, w, h, fill, stroke = "none", radius = 8, width = 3) {
    return `<rect x="${round(x)}" y="${round(y)}" width="${round(Math.max(0, w))}" height="${round(h)}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
  }
  const show = (at) => `<set attributeName="opacity" to="1" begin="${round(at)}s" fill="freeze"/>`;
  const hide = (at) => `<set attributeName="opacity" to="0" begin="${round(at)}s" fill="freeze"/>`;
  const fade = (from, to, dur = 0.5, begin = 0) => `<animate attributeName="opacity" from="${from}" to="${to}" dur="${dur}s" begin="${round(begin)}s" ${EASE} fill="freeze"/>`;
  const animateAttr = (name, from, to, dur = 0.45, begin = 0) => `<animate attributeName="${name}" from="${typeof from === "number" ? round(from) : from}" to="${typeof to === "number" ? round(to) : to}" dur="${dur}s" begin="${round(begin)}s" ${EASE} fill="freeze"/>`;
  const animated = (element, animations) => {
    if (!animations) return element;
    const tagMatch = element.match(/^<(\w+)/);
    const tag = tagMatch ? tagMatch[1] : "g";
    return element.replace(/\/>$/, ">" + animations + "</" + tag + ">");
  };
  const pulse = (begin) => `<animateTransform attributeName="transform" type="scale" values="1;1.14;1" keyTimes="0;0.45;1" calcMode="spline" keySplines="0.4 0 0.2 1;0.4 0 0.2 1" begin="${round(begin)}s" dur="0.65s" fill="freeze"/>`;
  const markBox = (x, y, width, stroke, fill) => `<rect x="${round(x - 3)}" y="${round(y - 32)}" width="${round(width + 6)}" height="42" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
  const glide = (markup, dx, begin, dur) => dx ? `<g><animateTransform attributeName="transform" type="translate" from="0 0" to="${round(dx)} 0" begin="${round(begin)}s" dur="${dur}s" ${EASE} fill="freeze"/>${markup}</g>` : markup;
  const scaleAbout = (markup, x, y, from, to, begin, dur) => `<g transform="translate(${round(x)} ${round(y)})"><g transform="scale(${from})"><animateTransform attributeName="transform" type="scale" from="${from}" to="${to}" begin="${round(begin)}s" dur="${dur}s" ${EASE} fill="freeze"/><g transform="translate(${round(-x)} ${round(-y)})">${markup}</g></g></g>`;
  function spanOf(text2, needle, fromIndex = 0) {
    const idx = text2.indexOf(needle, fromIndex);
    if (idx < 0) throw new Error(`Span "${needle}" not found in "${text2}"`);
    return [idx, idx + needle.length];
  }
  function cloneSlots(base, patch = {}) {
    const out = {};
    for (const [k, v] of Object.entries(base)) {
      out[k] = { ...v, ...patch[k] ?? {} };
    }
    return out;
  }
  function cloneFrames(frames, patches = {}) {
    return frames.map((f) => ({ ...f, ...patches[f.id] ?? {} }));
  }
  function initSlots(order) {
    const s = {};
    for (const id of order) s[id] = { state: "unused", value: null };
    return s;
  }
  function stdSliver(id, beforeFrameCol, startAddress, callerName, returnLineNum) {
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
          label: "Saved bp",
          detail: `Previous stack frame base pointer for ${callerName}`
        },
        {
          offset: 8,
          size: 8,
          label: "Return address",
          detail: `Instruction address to resume ${callerName} (line ${returnLineNum})`
        }
      ]
    };
  }
  function buildScenarioAdd() {
    const source = [
      "int add(int a, int b) {",
      "    int sum = a + b;",
      "    return sum;",
      "}",
      "int main() {",
      "    int x = 1;",
      "    int y = 6;",
      "    int s = add(x, y);",
      "}"
    ];
    const slotDefs = {
      "main.x": { id: "main.x", physId: "p0", frameId: "main", name: "x", label: "x", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "main.y": { id: "main.y", physId: "p1", frameId: "main", name: "y", label: "y", type: "int", kind: "val", isParam: false, address: 68, size: 4, colorIdx: 1 },
      "main.s": { id: "main.s", physId: "p2", frameId: "main", name: "s", label: "s", type: "int", kind: "val", isParam: false, address: 72, size: 4, colorIdx: 2 },
      "add.a": { id: "add.a", physId: "p3", frameId: "add", name: "a", label: "a", type: "int", kind: "val", isParam: true, address: 92, size: 4, colorIdx: 3 },
      "add.b": { id: "add.b", physId: "p4", frameId: "add", name: "b", label: "b", type: "int", kind: "val", isParam: true, address: 96, size: 4, colorIdx: 4 },
      "add.sum": { id: "add.sum", physId: "p5", frameId: "add", name: "sum", label: "sum", type: "int", kind: "val", isParam: false, address: 100, size: 4, colorIdx: 0 }
    };
    const slotOrder = ["main.x", "main.y", "main.s", "add.a", "add.b", "add.sum"];
    const addScope = { frameId: "add", names: { a: "add.a", b: "add.b", sum: "add.sum" } };
    const mainScope = { frameId: "main", names: { x: "main.x", y: "main.y", s: "main.s" } };
    const lineScopes = [addScope, addScope, addScope, addScope, mainScope, mainScope, mainScope, mainScope, mainScope];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "add", col: 1, fnName: "add", status: "unused" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.x": { state: "live", value: "1" } });
    const s1 = cloneSlots(s0, { "main.y": { state: "live", value: "6" } });
    const s4 = cloneSlots(s1, { "add.a": { state: "live", value: "1" } });
    const s5 = cloneSlots(s4, { "add.b": { state: "live", value: "6" } });
    const s9 = cloneSlots(s5, { "add.sum": { state: "live", value: "7" } });
    const s12 = cloneSlots(s9, {
      "add.a": { state: "dead", value: "1" },
      "add.b": { state: "dead", value: "6" },
      "add.sum": { state: "dead", value: "7" }
    });
    const s13 = cloneSlots(s12, { "main.s": { state: "live", value: "7" } });
    const callPane = "int s = add(1, 6)";
    const callSpan = spanOf(callPane, "add(1, 6)");
    const framesPassing = cloneFrames(baseFrames, {
      main: { status: "active" },
      add: { status: "active" }
    });
    const framesInAdd = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 7, pausedPane: callPane, callSpan },
      add: { status: "active" }
    });
    const framesReturned = cloneFrames(baseFrames, {
      main: { status: "active" },
      add: { status: "active" }
    });
    const framesDead = cloneFrames(baseFrames, {
      main: { status: "active" },
      add: { status: "dead" }
    });
    const steps = [
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "int x = 1",
        expr: spanOf("int x = 1", "1"),
        op: { kind: "write", slotId: "main.x", value: "1", span: spanOf("int x = 1", "1"), destSpan: spanOf("int x = 1", "x") },
        caption: "main writes 1 into x (unused stack cells start dimmed)."
      },
      {
        line: 6,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s1,
        pane: "int y = 6",
        expr: spanOf("int y = 6", "6"),
        op: { kind: "write", slotId: "main.y", value: "6", span: spanOf("int y = 6", "6"), destSpan: spanOf("int y = 6", "y") },
        caption: "main writes 6 into y (stuck flush against x at address 68)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s1,
        pane: "int s = add(x, y)",
        expr: spanOf("int s = add(x, y)", "add(x, y)"),
        op: { kind: "copy" },
        caption: "Line 8 begins evaluating add(x, y)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s1,
        pane: "int s = add(1, y)",
        expr: spanOf("int s = add(1, y)", "add(1, y)"),
        op: { kind: "read", slotId: "main.x", value: "1", span: spanOf("int s = add(x, y)", "x") },
        caption: "First argument reads x → 1."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s1,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.y", value: "6", span: spanOf("int s = add(1, y)", "y") },
        caption: "Second argument reads y → 6. Both arguments are ready."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s4,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "add",
          arg: { paramId: "add.a", value: "1", fromSpan: spanOf(callPane, "1"), kind: "val" }
        },
        caption: "Argument 1 flies straight from the pane into parameter a (address 92, after the 16 B bookkeeping sliver)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s5,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "add",
          arg: { paramId: "add.b", value: "6", fromSpan: spanOf(callPane, "6"), kind: "val" }
        },
        caption: "Argument 6 flies straight from the pane into parameter b (address 96)."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s5,
        pane: "int sum = a + b",
        expr: spanOf("int sum = a + b", "a + b"),
        op: { kind: "enter", frameId: "add", callerFrameId: "main", callSpan },
        caption: "Execution enters add: main’s pane shrinks with striped borders and stays tethered to line 8."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s5,
        pane: "int sum = 1 + b",
        expr: spanOf("int sum = 1 + b", "1 + b"),
        op: { kind: "read", slotId: "add.a", value: "1", span: spanOf("int sum = a + b", "a") },
        caption: "Read parameter a → 1."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s5,
        pane: "int sum = 1 + 6",
        expr: spanOf("int sum = 1 + 6", "1 + 6"),
        op: { kind: "read", slotId: "add.b", value: "6", span: spanOf("int sum = 1 + b", "b") },
        caption: "Read parameter b → 6."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s5,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "eval", value: "7", span: spanOf("int sum = 1 + 6", "1 + 6") },
        caption: "Evaluate 1 + 6 → 7."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s9,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "write", slotId: "add.sum", value: "7", span: spanOf("int sum = 7", "7"), destSpan: spanOf("int sum = 7", "sum") },
        caption: "Store 7 into add’s local variable sum."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s9,
        pane: "return sum",
        expr: spanOf("return sum", "sum"),
        op: { kind: "copy" },
        caption: "Move to return sum."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: framesInAdd,
        slots: s9,
        pane: "return 7",
        expr: spanOf("return 7", "7"),
        op: { kind: "return_eval", frameId: "add", value: "7", span: spanOf("return sum", "sum"), readSlotId: "add.sum" },
        caption: "Evaluate return expression: sum → 7."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: framesReturned,
        slots: s9,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "return_sub", frameId: "add", callerFrameId: "main", value: "7", callSpan },
        caption: "Return value 7 replaces add(1, 6) in main’s pane as it expands back to full size."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: framesDead,
        slots: s12,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "teardown", frameId: "add", callerFrameId: "main" },
        caption: "add ends: parameter and local names disappear while values 1, 6, 7 linger faintly in memory."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: framesDead,
        slots: s13,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "write", slotId: "main.s", value: "7", span: spanOf("int s = 7", "7"), destSpan: spanOf("int s = 7", "s") },
        caption: "Store 7 into main’s s."
      }
    ];
    return {
      id: "add",
      title: "1. Value parameters & return value",
      note: "Core Video 11 / Lab 06 flow: flush locals, hoverable 16 B call bookkeeping sliver, single-motion pane→param flights, animated shrunk striped caller pane, return substitution, then teardown.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "add", frameIds: ["add"] }
      ],
      slivers: [stdSliver("slv-add", 1, 76, "main", 8)],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioBump() {
    const source = [
      "void bump(int a) {",
      "    a = a + 1;",
      "}",
      "int main() {",
      "    int a = 5;",
      "    bump(a);",
      "}"
    ];
    const slotDefs = {
      "main.a": { id: "main.a", physId: "p0", frameId: "main", name: "a", label: "a", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "bump.a": { id: "bump.a", physId: "p1", frameId: "bump", name: "a", label: "a", type: "int", kind: "val", isParam: true, address: 84, size: 4, colorIdx: 3 }
    };
    const slotOrder = ["main.a", "bump.a"];
    const bumpScope = { frameId: "bump", names: { a: "bump.a" } };
    const mainScope = { frameId: "main", names: { a: "main.a" } };
    const lineScopes = [bumpScope, bumpScope, bumpScope, mainScope, mainScope, mainScope, mainScope];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "bump", col: 1, fnName: "bump", status: "unused" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "5" } });
    const s3 = cloneSlots(s0, { "bump.a": { state: "live", value: "5" } });
    const s7 = cloneSlots(s3, { "bump.a": { state: "live", value: "6" } });
    const s8 = cloneSlots(s7, { "bump.a": { state: "dead", value: "6" } });
    const callPane = "bump(5)";
    const callSpan = [0, callPane.length];
    const framesPassing = cloneFrames(baseFrames, { bump: { status: "active" } });
    const framesInBump = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 5, pausedPane: callPane, callSpan },
      bump: { status: "active" }
    });
    const framesDead = cloneFrames(baseFrames, { bump: { status: "dead" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "int a = 5",
        expr: spanOf("int a = 5", "5"),
        op: { kind: "write", slotId: "main.a", value: "5", span: spanOf("int a = 5", "5"), destSpan: spanOf("int a = 5", "a") },
        caption: "main initializes its own a = 5 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "bump(a)",
        expr: [0, 7],
        op: { kind: "copy" },
        caption: "Prepare call bump(a)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.a", value: "5", span: spanOf("bump(a)", "a") },
        caption: "Evaluate argument: main’s a → 5."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s3,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "bump",
          arg: { paramId: "bump.a", value: "5", fromSpan: spanOf(callPane, "5"), kind: "val" }
        },
        caption: "5 flies into bump’s separate parameter a at address 84."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: framesInBump,
        slots: s3,
        pane: "a = a + 1",
        expr: spanOf("a = a + 1", "a + 1"),
        op: { kind: "enter", frameId: "bump", callerFrameId: "main", callSpan },
        caption: "Enter bump: inside bump, a refers to address 84, not main’s address 64."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: framesInBump,
        slots: s3,
        pane: "a = 5 + 1",
        expr: spanOf("a = 5 + 1", "5 + 1"),
        op: { kind: "read", slotId: "bump.a", value: "5", span: spanOf("a = a + 1", "a", 3) },
        caption: "Read bump’s a → 5."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: framesInBump,
        slots: s3,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "eval", value: "6", span: spanOf("a = 5 + 1", "5 + 1") },
        caption: "Evaluate 5 + 1 → 6."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: framesInBump,
        slots: s7,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "write", slotId: "bump.a", value: "6", span: spanOf("a = 6", "6"), destSpan: [0, 1] },
        caption: "Write 6 into bump’s a (main’s a stays 5!)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesDead,
        slots: s8,
        pane: "bump(5)",
        op: { kind: "teardown", frameId: "bump", callerFrameId: "main" },
        caption: "bump returns void and tears down: 6 lingers in dead memory while main’s a is still 5."
      }
    ];
    return {
      id: "bump",
      title: "2. Void function & shadowed name (pass by value)",
      note: "Same variable name `a` in two frames at distinct addresses (64 vs 84), separated by the 16 B bookkeeping sliver.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "bump", frameIds: ["bump"] }
      ],
      slivers: [stdSliver("slv-bump", 1, 68, "main", 6)],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioRef() {
    const source = [
      "void reset(int& amount) {",
      "    amount = 0;",
      "}",
      "int main() {",
      "    int apples = 5;",
      "    reset(apples);",
      "}"
    ];
    const slotDefs = {
      "main.apples": { id: "main.apples", physId: "p0", frameId: "main", name: "apples", label: "apples", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "reset.amount": { id: "reset.amount", physId: "p1", frameId: "reset", name: "amount", label: "amount", type: "int&", kind: "ref", isParam: true, address: 84, size: 8, colorIdx: 2 }
    };
    const slotOrder = ["main.apples", "reset.amount"];
    const resetScope = { frameId: "reset", names: { amount: "reset.amount" } };
    const mainScope = { frameId: "main", names: { apples: "main.apples" } };
    const lineScopes = [resetScope, resetScope, resetScope, mainScope, mainScope, mainScope, mainScope];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "reset", col: 1, fnName: "reset", status: "unused" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.apples": { state: "live", value: "5" } });
    const s2 = cloneSlots(s0, { "reset.amount": { state: "live", value: null, targetId: "main.apples" } });
    const s5 = cloneSlots(s2, { "main.apples": { state: "live", value: "0" } });
    const s6 = cloneSlots(s5, { "reset.amount": { state: "dead", value: null, targetId: "main.apples" } });
    const callPane = "reset(apples)";
    const callSpan = [0, callPane.length];
    const framesPassing = cloneFrames(baseFrames, { reset: { status: "active" } });
    const framesInReset = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 5, pausedPane: callPane, callSpan },
      reset: { status: "active" }
    });
    const framesDead = cloneFrames(baseFrames, { reset: { status: "dead" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "int apples = 5",
        expr: spanOf("int apples = 5", "5"),
        op: { kind: "write", slotId: "main.apples", value: "5", span: spanOf("int apples = 5", "5"), destSpan: spanOf("int apples = 5", "apples") },
        caption: "main initializes apples = 5 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "copy" },
        caption: "Prepare call reset(apples). Because amount is int&, apples is not copied."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s2,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "reset",
          arg: {
            paramId: "reset.amount",
            value: "apples",
            fromSpan: spanOf(callPane, "apples"),
            kind: "ref",
            targetSlotId: "main.apples"
          }
        },
        caption: "Bind reference parameter amount directly to main’s apples cell (hollow pill + tangent-aligned arrow)."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: framesInReset,
        slots: s2,
        pane: "amount = 0",
        expr: spanOf("amount = 0", "amount"),
        op: { kind: "enter", frameId: "reset", callerFrameId: "main", callSpan },
        caption: "Enter reset: amount = 0."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: framesInReset,
        slots: s2,
        pane: "apples = 0",
        expr: spanOf("apples = 0", "0"),
        op: {
          kind: "alias",
          refSlotId: "reset.amount",
          targetSlotId: "main.apples",
          span: spanOf("amount = 0", "amount"),
          replacement: "apples"
        },
        caption: "Follow reference amount → main’s apples."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: framesInReset,
        slots: s5,
        pane: "apples = 0",
        expr: spanOf("apples = 0", "0"),
        op: {
          kind: "write",
          slotId: "main.apples",
          value: "0",
          span: spanOf("apples = 0", "0"),
          destSpan: spanOf("apples = 0", "apples"),
          viaRefId: "reset.amount"
        },
        caption: "Write 0 directly into main’s apples cell (address 64)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesDead,
        slots: s6,
        pane: callPane,
        op: { kind: "teardown", frameId: "reset", callerFrameId: "main" },
        caption: "reset ends: the binding disappears, and main’s apples keeps 0."
      }
    ];
    return {
      id: "ref",
      title: "3. Reference parameter (int&)",
      note: 'Hollow pill inside `reset` with no extra "alias"/"ref" text — just the name and a curved arrow whose arrowhead aligns to the arrow curve.',
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "reset", frameIds: ["reset"] }
      ],
      slivers: [stdSliver("slv-ref", 1, 68, "main", 6)],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioPtr() {
    const source = [
      "void setOne(int* p) {",
      "    *p = 1;",
      "}",
      "int main() {",
      "    int a = 2;",
      "    setOne(&a);",
      "}"
    ];
    const slotDefs = {
      "main.a": { id: "main.a", physId: "p0", frameId: "main", name: "a", label: "a", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "setOne.p": { id: "setOne.p", physId: "p1", frameId: "setOne", name: "p", label: "p", type: "int*", kind: "ptr", isParam: true, address: 84, size: 8, colorIdx: 1 }
    };
    const slotOrder = ["main.a", "setOne.p"];
    const setScope = { frameId: "setOne", names: { p: "setOne.p" } };
    const mainScope = { frameId: "main", names: { a: "main.a" } };
    const lineScopes = [setScope, setScope, setScope, mainScope, mainScope, mainScope, mainScope];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "setOne", col: 1, fnName: "setOne", status: "unused" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "2" } });
    const s3 = cloneSlots(s0, { "setOne.p": { state: "live", value: "64", targetId: "main.a" } });
    const s6 = cloneSlots(s3, { "main.a": { state: "live", value: "1" } });
    const s7 = cloneSlots(s6, { "setOne.p": { state: "dead", value: "64", targetId: "main.a" } });
    const callPane = "setOne(64)";
    const callSpan = [0, callPane.length];
    const framesPassing = cloneFrames(baseFrames, { setOne: { status: "active" } });
    const framesInSet = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 5, pausedPane: callPane, callSpan },
      setOne: { status: "active" }
    });
    const framesDead = cloneFrames(baseFrames, { setOne: { status: "dead" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "int a = 2",
        expr: spanOf("int a = 2", "2"),
        op: { kind: "write", slotId: "main.a", value: "2", span: spanOf("int a = 2", "2"), destSpan: spanOf("int a = 2", "a") },
        caption: "main initializes a = 2 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "setOne(&a)",
        expr: spanOf("setOne(&a)", "&a"),
        op: { kind: "copy" },
        caption: "Evaluate argument &a."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "addr", slotId: "main.a", value: "64", span: spanOf("setOne(&a)", "&a") },
        caption: "&a yields address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s3,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "setOne",
          arg: { paramId: "setOne.p", value: "64", fromSpan: spanOf(callPane, "64"), kind: "ptr", targetSlotId: "main.a" }
        },
        caption: "64 flies into real 8-byte pointer cell p at address 84; its arrow connects to main’s a."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: framesInSet,
        slots: s3,
        pane: "*p = 1",
        expr: spanOf("*p = 1", "*p"),
        op: { kind: "enter", frameId: "setOne", callerFrameId: "main", callSpan },
        caption: "Enter setOne: *p = 1."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: framesInSet,
        slots: s3,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: {
          kind: "deref",
          ptrSlotId: "setOne.p",
          targetSlotId: "main.a",
          span: spanOf("*p = 1", "*p"),
          replacement: "a"
        },
        caption: "Dereference *p: follow address 64 back to main’s a."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: framesInSet,
        slots: s6,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: {
          kind: "write",
          slotId: "main.a",
          value: "1",
          span: spanOf("a = 1", "1"),
          destSpan: [0, 1],
          viaPtrId: "setOne.p"
        },
        caption: "Write 1 into main’s a."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: framesDead,
        slots: s7,
        pane: callPane,
        op: { kind: "teardown", frameId: "setOne", callerFrameId: "main" },
        caption: "setOne ends: pointer cell p loses its name (64 lingers faintly) and main’s a holds 1."
      }
    ];
    return {
      id: "ptr",
      title: "4. Pointer parameter (int*) — contrast with int&",
      note: "Unlike `int&`, `int* p` is a real 8-byte storage cell holding address `64` with a solid pointer arc.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "setOne", frameIds: ["setOne"] }
      ],
      slivers: [stdSliver("slv-ptr", 1, 68, "main", 6)],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioNested() {
    const source = [
      "int dbl(int k) {",
      "    return k + k;",
      "}",
      "int incDbl(int n) {",
      "    int d = dbl(n + 1);",
      "    return d;",
      "}",
      "int main() {",
      "    int r = incDbl(3);",
      "}"
    ];
    const slotDefs = {
      "main.r": { id: "main.r", physId: "p0", frameId: "main", name: "r", label: "r", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "incDbl.n": { id: "incDbl.n", physId: "p1", frameId: "incDbl", name: "n", label: "n", type: "int", kind: "val", isParam: true, address: 84, size: 4, colorIdx: 1 },
      "incDbl.d": { id: "incDbl.d", physId: "p2", frameId: "incDbl", name: "d", label: "d", type: "int", kind: "val", isParam: false, address: 88, size: 4, colorIdx: 2 },
      "dbl.k": { id: "dbl.k", physId: "p3", frameId: "dbl", name: "k", label: "k", type: "int", kind: "val", isParam: true, address: 108, size: 4, colorIdx: 3 }
    };
    const slotOrder = ["main.r", "incDbl.n", "incDbl.d", "dbl.k"];
    const dblScope = { frameId: "dbl", names: { k: "dbl.k" } };
    const incScope = { frameId: "incDbl", names: { n: "incDbl.n", d: "incDbl.d" } };
    const mainScope = { frameId: "main", names: { r: "main.r" } };
    const lineScopes = [dblScope, dblScope, dblScope, incScope, incScope, incScope, incScope, mainScope, mainScope, mainScope];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "incDbl", col: 1, fnName: "incDbl", status: "unused" },
      { id: "dbl", col: 2, fnName: "dbl", status: "unused" }
    ];
    const mainCall = "int r = incDbl(3)";
    const mainCallSpan = spanOf(mainCall, "incDbl(3)");
    const incCall = "int d = dbl(4)";
    const incCallSpan = spanOf(incCall, "dbl(4)");
    const fPassInc = cloneFrames(baseFrames, { incDbl: { status: "active" } });
    const fInInc = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      incDbl: { status: "active" }
    });
    const fPassDbl = cloneFrames(fInInc, { dbl: { status: "active" } });
    const fInDbl = cloneFrames(fInInc, {
      incDbl: { status: "paused", pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
      dbl: { status: "active" }
    });
    const fDblRet = cloneFrames(fInInc, { dbl: { status: "active" } });
    const fDblDead = cloneFrames(fInInc, { dbl: { status: "dead" } });
    const fIncRet = cloneFrames(baseFrames, { incDbl: { status: "active" }, dbl: { status: "dead" } });
    const fAllDead = cloneFrames(baseFrames, { incDbl: { status: "dead" }, dbl: { status: "dead" } });
    const s0 = initSlots(slotOrder);
    const s1 = cloneSlots(s0, { "incDbl.n": { state: "live", value: "3" } });
    const s5 = cloneSlots(s1, { "dbl.k": { state: "live", value: "4" } });
    const s10 = cloneSlots(s5, { "dbl.k": { state: "dead", value: "4" } });
    const s11 = cloneSlots(s10, { "incDbl.d": { state: "live", value: "8" } });
    const s14 = cloneSlots(s11, {
      "incDbl.n": { state: "dead", value: "3" },
      "incDbl.d": { state: "dead", value: "8" }
    });
    const s15 = cloneSlots(s14, { "main.r": { state: "live", value: "8" } });
    const steps = [
      {
        line: 8,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: mainCall,
        expr: mainCallSpan,
        op: { kind: "copy" },
        caption: "main prepares call incDbl(3)."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fPassInc,
        slots: s1,
        pane: mainCall,
        expr: mainCallSpan,
        op: {
          kind: "pass_arg",
          frameId: "incDbl",
          arg: { paramId: "incDbl.n", value: "3", fromSpan: spanOf(mainCall, "3"), kind: "val" }
        },
        caption: "Argument 3 flies into incDbl’s parameter n."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s1,
        pane: "int d = dbl(n + 1)",
        expr: spanOf("int d = dbl(n + 1)", "n + 1"),
        op: { kind: "enter", frameId: "incDbl", callerFrameId: "main", callSpan: mainCallSpan },
        caption: "Enter incDbl: main’s pane shrinks with striped borders and stays tethered to line 9."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s1,
        pane: "int d = dbl(3 + 1)",
        expr: spanOf("int d = dbl(3 + 1)", "3 + 1"),
        op: { kind: "read", slotId: "incDbl.n", value: "3", span: spanOf("int d = dbl(n + 1)", "n", 8) },
        caption: "Read incDbl’s n → 3."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s1,
        pane: incCall,
        expr: incCallSpan,
        op: { kind: "eval", value: "4", span: spanOf("int d = dbl(3 + 1)", "3 + 1") },
        caption: "Evaluate argument 3 + 1 → 4."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fPassDbl,
        slots: s5,
        pane: incCall,
        expr: incCallSpan,
        op: {
          kind: "pass_arg",
          frameId: "dbl",
          arg: { paramId: "dbl.k", value: "4", fromSpan: spanOf(incCall, "4"), kind: "val" }
        },
        caption: "Argument 4 flies into dbl’s parameter k (address 108)."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s5,
        pane: "return k + k",
        expr: spanOf("return k + k", "k + k"),
        op: { kind: "enter", frameId: "dbl", callerFrameId: "incDbl", callSpan: incCallSpan },
        caption: "Three frames active: both paused caller panes stay stacked and tethered to their code lines."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s5,
        pane: "return 4 + 4",
        expr: spanOf("return 4 + 4", "4 + 4"),
        op: { kind: "read", slotId: "dbl.k", value: "4", span: spanOf("return k + k", "k") },
        caption: "Read dbl’s k → 4."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s5,
        pane: "return 8",
        expr: spanOf("return 8", "8"),
        op: { kind: "return_eval", frameId: "dbl", value: "8", span: spanOf("return 4 + 4", "4 + 4") },
        caption: "Evaluate return expression 4 + 4 → 8."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblRet,
        slots: s5,
        pane: "int d = 8",
        expr: spanOf("int d = 8", "8"),
        op: { kind: "return_sub", frameId: "dbl", callerFrameId: "incDbl", value: "8", callSpan: incCallSpan },
        caption: "8 replaces dbl(4) in incDbl’s pane as it expands back to full size."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s10,
        pane: "int d = 8",
        expr: spanOf("int d = 8", "8"),
        op: { kind: "teardown", frameId: "dbl", callerFrameId: "incDbl" },
        caption: "dbl ends (k’s name fades, 4 lingers); main stays paused above incDbl."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s11,
        pane: "int d = 8",
        expr: spanOf("int d = 8", "8"),
        op: { kind: "write", slotId: "incDbl.d", value: "8", span: spanOf("int d = 8", "8"), destSpan: spanOf("int d = 8", "d") },
        caption: "Store 8 into incDbl’s local d."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s11,
        pane: "return 8",
        expr: spanOf("return 8", "8"),
        op: { kind: "return_eval", frameId: "incDbl", value: "8", span: spanOf("return d", "d"), readSlotId: "incDbl.d" },
        caption: "Evaluate incDbl’s return d → 8."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fIncRet,
        slots: s11,
        pane: "int r = 8",
        expr: spanOf("int r = 8", "8"),
        op: { kind: "return_sub", frameId: "incDbl", callerFrameId: "main", value: "8", callSpan: mainCallSpan },
        caption: "8 replaces incDbl(3) in main’s pane as it expands back to full size."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fAllDead,
        slots: s14,
        pane: "int r = 8",
        expr: spanOf("int r = 8", "8"),
        op: { kind: "teardown", frameId: "incDbl", callerFrameId: "main" },
        caption: "incDbl ends: n and d fade out."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fAllDead,
        slots: s15,
        pane: "int r = 8",
        expr: spanOf("int r = 8", "8"),
        op: { kind: "write", slotId: "main.r", value: "8", span: spanOf("int r = 8", "8"), destSpan: spanOf("int r = 8", "r") },
        caption: "Store 8 into main’s r."
      }
    ];
    return {
      id: "nested",
      title: "5. Nested calls (3 frames deep)",
      note: "Two stacked shrunk caller panes each tethered by a dimmed line to their paused code line, plus two hoverable bookkeeping slivers.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "incDbl", frameIds: ["incDbl"] },
        { col: 2, defaultFrameId: "dbl", frameIds: ["dbl"] }
      ],
      slivers: [
        stdSliver("slv-n1", 1, 68, "main", 9),
        stdSliver("slv-n2", 2, 92, "incDbl", 5)
      ],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioStruct() {
    const source = [
      "struct Box {",
      "    char tag;",
      "    int val;",
      "};",
      "void tweak(Box b) {",
      "    b.val = 99;",
      "}",
      "int main() {",
      "    int n = 2;",
      "    int m = 5;",
      "    Box box = {'A', 7};",
      "    tweak(box);",
      "}"
    ];
    const structs = {
      "main.box": {
        id: "main.box",
        frameId: "main",
        name: "box",
        type: "Box",
        address: 72,
        size: 8,
        colorIdx: 2,
        fieldIds: ["main.box.tag", "main.box.val"]
      },
      "tweak.b": {
        id: "tweak.b",
        frameId: "tweak",
        name: "b",
        type: "Box",
        address: 96,
        size: 8,
        colorIdx: 3,
        fieldIds: ["tweak.b.tag", "tweak.b.val"]
      }
    };
    const slotDefs = {
      "main.n": { id: "main.n", physId: "p0", frameId: "main", name: "n", label: "n", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "main.m": { id: "main.m", physId: "p1", frameId: "main", name: "m", label: "m", type: "int", kind: "val", isParam: false, address: 68, size: 4, colorIdx: 1 },
      "main.box.tag": { id: "main.box.tag", physId: "p2", frameId: "main", name: "box.tag", label: "tag", type: "char", kind: "val", isParam: false, address: 72, size: 1, colorIdx: 2, structId: "main.box", fieldColorIdx: 0 },
      "main.box.val": { id: "main.box.val", physId: "p3", frameId: "main", name: "box.val", label: "val", type: "int", kind: "val", isParam: false, address: 76, size: 4, colorIdx: 2, structId: "main.box", fieldColorIdx: 1 },
      "tweak.b.tag": { id: "tweak.b.tag", physId: "p4", frameId: "tweak", name: "b.tag", label: "tag", type: "char", kind: "val", isParam: true, address: 96, size: 1, colorIdx: 3, structId: "tweak.b", fieldColorIdx: 0 },
      "tweak.b.val": { id: "tweak.b.val", physId: "p5", frameId: "tweak", name: "b.val", label: "val", type: "int", kind: "val", isParam: true, address: 100, size: 4, colorIdx: 3, structId: "tweak.b", fieldColorIdx: 1 }
    };
    const slotOrder = ["main.n", "main.m", "main.box.tag", "main.box.val", "tweak.b.tag", "tweak.b.val"];
    const structScope = { frameId: "main", names: {} };
    const tweakScope = { frameId: "tweak", names: { b: "tweak.b.val" } };
    const mainScope = { frameId: "main", names: { n: "main.n", m: "main.m", box: "main.box.val" } };
    const lineScopes = [
      structScope,
      structScope,
      structScope,
      structScope,
      tweakScope,
      tweakScope,
      tweakScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope
    ];
    const baseFrames = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "tweak", col: 1, fnName: "tweak", status: "unused" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.n": { state: "live", value: "2" } });
    const s1 = cloneSlots(s0, { "main.m": { state: "live", value: "5" } });
    const s2 = cloneSlots(s1, { "main.box.tag": { state: "live", value: "'A'" } });
    const s3 = cloneSlots(s2, { "main.box.val": { state: "live", value: "7" } });
    const s6 = cloneSlots(s3, { "tweak.b.tag": { state: "live", value: "'A'" } });
    const s7 = cloneSlots(s6, { "tweak.b.val": { state: "live", value: "7" } });
    const s9 = cloneSlots(s7, { "tweak.b.val": { state: "live", value: "99" } });
    const s10 = cloneSlots(s9, {
      "tweak.b.tag": { state: "dead", value: "'A'" },
      "tweak.b.val": { state: "dead", value: "99" }
    });
    const callPane = "tweak({'A', 7})";
    const callSpan = [0, callPane.length];
    const framesPassing = cloneFrames(baseFrames, { tweak: { status: "active" } });
    const framesInTweak = cloneFrames(baseFrames, {
      main: { status: "paused", pausedLine: 11, pausedPane: callPane, callSpan },
      tweak: { status: "active" }
    });
    const framesDead = cloneFrames(baseFrames, { tweak: { status: "dead" } });
    const steps = [
      {
        line: 8,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s0,
        pane: "int n = 2",
        expr: spanOf("int n = 2", "2"),
        op: { kind: "write", slotId: "main.n", value: "2", span: spanOf("int n = 2", "2"), destSpan: spanOf("int n = 2", "n") },
        caption: "main initializes n = 2 at address 64."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s1,
        pane: "int m = 5",
        expr: spanOf("int m = 5", "5"),
        op: { kind: "write", slotId: "main.m", value: "5", span: spanOf("int m = 5", "5"), destSpan: spanOf("int m = 5", "m") },
        caption: "m sits flush against n (inset inner borders, zero gap between regular ints)."
      },
      {
        line: 10,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s2,
        pane: "Box box = {'A', 7}",
        expr: spanOf("Box box = {'A', 7}", "'A'"),
        op: { kind: "write", slotId: "main.box.tag", value: "'A'", span: spanOf("Box box = {'A', 7}", "'A'"), destSpan: spanOf("Box box = {'A', 7}", "box") },
        caption: "Struct `box` breaks the flush pairing for its frame; hover the 3 B alignment cut-out (73–75) between `tag` and `val`."
      },
      {
        line: 10,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s3,
        pane: "Box box = {'A', 7}",
        expr: spanOf("Box box = {'A', 7}", "7"),
        op: { kind: "write", slotId: "main.box.val", value: "7", span: spanOf("Box box = {'A', 7}", "7"), destSpan: spanOf("Box box = {'A', 7}", "box") },
        caption: "Initialize field box.val = 7 at aligned address 76."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s3,
        pane: "tweak(box)",
        expr: spanOf("tweak(box)", "box"),
        op: { kind: "copy" },
        caption: "Prepare call tweak(box)."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: baseFrames,
        slots: s3,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.box.val", value: "{'A', 7}", span: spanOf("tweak(box)", "box") },
        caption: "Read struct argument box → {'A', 7}."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s6,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "tweak",
          arg: { paramId: "tweak.b.tag", value: "'A'", fromSpan: spanOf(callPane, "'A'"), kind: "val" }
        },
        caption: "Pass struct by value: field tag ('A') flies into tweak’s b.tag (address 96)."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: framesPassing,
        slots: s7,
        pane: callPane,
        expr: callSpan,
        op: {
          kind: "pass_arg",
          frameId: "tweak",
          arg: { paramId: "tweak.b.val", value: "7", fromSpan: spanOf(callPane, "7"), kind: "val" }
        },
        caption: "Field val (7) flies into tweak’s b.val (address 100, after its own 3 B alignment cut-out)."
      },
      {
        line: 5,
        activeFrameId: "tweak",
        frames: framesInTweak,
        slots: s7,
        pane: "b.val = 99",
        expr: spanOf("b.val = 99", "99"),
        op: { kind: "enter", frameId: "tweak", callerFrameId: "main", callSpan },
        caption: "Enter tweak: b.val = 99 modifies only the copy inside tweak."
      },
      {
        line: 5,
        activeFrameId: "tweak",
        frames: framesInTweak,
        slots: s9,
        pane: "b.val = 99",
        expr: spanOf("b.val = 99", "99"),
        op: { kind: "write", slotId: "tweak.b.val", value: "99", span: spanOf("b.val = 99", "99"), destSpan: spanOf("b.val = 99", "b.val") },
        caption: "Write 99 into tweak’s b.val; main’s box.val stays 7."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: framesDead,
        slots: s10,
        pane: callPane,
        op: { kind: "teardown", frameId: "tweak", callerFrameId: "main" },
        caption: "tweak ends: b disappears while main’s box is untouched ({'A', 7})."
      }
    ];
    return {
      id: "struct",
      title: "6. Struct by value, flush pairing break & alignment cut-out",
      note: "Regular ints `n` and `m` stick together flush; `Box box` breaks the pairing for its struct frame and shows a hoverable 3 B alignment cut-out between `char tag` and `int val`.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "tweak", frameIds: ["tweak"] }
      ],
      slivers: [stdSliver("slv-struct", 1, 80, "main", 12)],
      structs,
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioReuse() {
    const source = [
      "void seed() {",
      "    int secret = 42;",
      "}",
      "void peek() {",
      "    int reused;",
      "    int fresh;",
      "    int sum = reused + fresh;",
      "}",
      "int main() {",
      "    int base = 1;",
      "    seed();",
      "    peek();",
      "}"
    ];
    const slotDefs = {
      "main.base": { id: "main.base", physId: "p0", frameId: "main", name: "base", label: "base", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "seed.secret": { id: "seed.secret", physId: "p1", frameId: "seed", name: "secret", label: "secret", type: "int", kind: "val", isParam: false, address: 84, size: 4, colorIdx: 1 },
      "peek.reused": { id: "peek.reused", physId: "p1", frameId: "peek", name: "reused", label: "reused", type: "int", kind: "val", isParam: false, address: 84, size: 4, colorIdx: 2 },
      "peek.fresh": { id: "peek.fresh", physId: "p2", frameId: "peek", name: "fresh", label: "fresh", type: "int", kind: "val", isParam: false, address: 88, size: 4, colorIdx: 3 },
      "peek.sum": { id: "peek.sum", physId: "p3", frameId: "peek", name: "sum", label: "sum", type: "int", kind: "val", isParam: false, address: 92, size: 4, colorIdx: 4 }
    };
    const slotOrder = ["main.base", "seed.secret", "peek.reused", "peek.fresh", "peek.sum"];
    const seedScope = { frameId: "seed", names: { secret: "seed.secret" } };
    const peekScope = { frameId: "peek", names: { reused: "peek.reused", fresh: "peek.fresh", sum: "peek.sum" } };
    const mainScope = { frameId: "main", names: { base: "main.base" } };
    const lineScopes = [
      seedScope,
      seedScope,
      seedScope,
      peekScope,
      peekScope,
      peekScope,
      peekScope,
      peekScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope
    ];
    const fInit = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "seed", col: 1, fnName: "seed", status: "unused" }
    ];
    const fInSeed = [
      { id: "main", col: 0, fnName: "main", status: "paused", pausedLine: 10, pausedPane: "seed()", callSpan: [0, 6] },
      { id: "seed", col: 1, fnName: "seed", status: "active" }
    ];
    const fSeedDead = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "seed", col: 1, fnName: "seed", status: "dead" }
    ];
    const fInPeek = [
      { id: "main", col: 0, fnName: "main", status: "paused", pausedLine: 11, pausedPane: "peek()", callSpan: [0, 6] },
      { id: "peek", col: 1, fnName: "peek", status: "active" }
    ];
    const fPeekDead = [
      { id: "main", col: 0, fnName: "main", status: "active" },
      { id: "peek", col: 1, fnName: "peek", status: "dead" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.base": { state: "live", value: "1" } });
    const s3 = cloneSlots(s0, { "seed.secret": { state: "live", value: "42" } });
    const s4 = cloneSlots(s3, { "seed.secret": { state: "dead", value: "42" } });
    const s6 = cloneSlots(s4, {
      "peek.reused": { state: "live", value: "42", garbage: true, reusedFrom: "seed::secret" }
    });
    const s7 = cloneSlots(s6, {
      "peek.fresh": { state: "live", value: "?", garbage: true }
    });
    const s12 = cloneSlots(s7, {
      "peek.sum": { state: "live", value: "?", garbage: true }
    });
    const s13 = cloneSlots(s12, {
      "peek.reused": { state: "dead", value: "42", garbage: true },
      "peek.fresh": { state: "dead", value: "?", garbage: true },
      "peek.sum": { state: "dead", value: "?", garbage: true }
    });
    const steps = [
      {
        line: 9,
        activeFrameId: "main",
        frames: fInit,
        slots: s0,
        pane: "int base = 1",
        expr: spanOf("int base = 1", "1"),
        op: { kind: "write", slotId: "main.base", value: "1", span: spanOf("int base = 1", "1"), destSpan: spanOf("int base = 1", "base") },
        caption: "main initializes base = 1 at address 64."
      },
      {
        line: 10,
        activeFrameId: "main",
        frames: fInit,
        slots: s0,
        pane: "seed()",
        expr: [0, 6],
        op: { kind: "copy" },
        caption: "main calls seed()."
      },
      {
        line: 1,
        activeFrameId: "seed",
        frames: fInSeed,
        slots: s0,
        pane: "int secret = 42",
        expr: spanOf("int secret = 42", "42"),
        op: { kind: "enter", frameId: "seed", callerFrameId: "main", callSpan: [0, 6] },
        caption: "Enter seed: its frame starts at address 84 (after the 16 B bookkeeping sliver)."
      },
      {
        line: 1,
        activeFrameId: "seed",
        frames: fInSeed,
        slots: s3,
        pane: "int secret = 42",
        expr: spanOf("int secret = 42", "42"),
        op: { kind: "write", slotId: "seed.secret", value: "42", span: spanOf("int secret = 42", "42"), destSpan: spanOf("int secret = 42", "secret") },
        caption: "seed writes 42 into address 84."
      },
      {
        line: 10,
        activeFrameId: "main",
        frames: fSeedDead,
        slots: s4,
        pane: "seed()",
        op: { kind: "teardown", frameId: "seed", callerFrameId: "main" },
        caption: "seed returns: the name `secret` vanishes, but 42 is NOT erased from address 84."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: fSeedDead,
        slots: s4,
        pane: "peek()",
        expr: [0, 6],
        op: { kind: "copy" },
        caption: "Next, main calls peek() — reusing the exact same stack region starting at address 84!"
      },
      {
        line: 4,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s6,
        pane: "int reused",
        expr: spanOf("int reused", "reused"),
        op: { kind: "enter", frameId: "peek", callerFrameId: "main", callSpan: [0, 6] },
        caption: "peek’s uninitialized `reused` lands on address 84 and inherits seed’s leftover 42!"
      },
      {
        line: 5,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s7,
        pane: "int fresh",
        expr: spanOf("int fresh", "fresh"),
        op: { kind: "claim_uninit", slotId: "peek.fresh", inheritedValue: "?" },
        caption: "Uninitialized `fresh` lands on address 88 — never written, so it holds unknown garbage `?`."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s7,
        pane: "int sum = reused + fresh",
        expr: spanOf("int sum = reused + fresh", "reused + fresh"),
        op: { kind: "copy" },
        caption: "Now peek reads both uninitialized locals (undefined behavior!)."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s7,
        pane: "int sum = 42 + fresh",
        expr: spanOf("int sum = 42 + fresh", "42 + fresh"),
        op: { kind: "read", slotId: "peek.reused", value: "42", span: spanOf("int sum = reused + fresh", "reused"), garbage: true },
        caption: "Reading uninitialized `reused` pulls the leftover 42 out of address 84."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s7,
        pane: "int sum = 42 + ?",
        expr: spanOf("int sum = 42 + ?", "42 + ?"),
        op: { kind: "read", slotId: "peek.fresh", value: "?", span: spanOf("int sum = 42 + fresh", "fresh"), garbage: true },
        caption: "Reading uninitialized `fresh` pulls unknown garbage `?` out of address 88."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s7,
        pane: "int sum = ?",
        expr: spanOf("int sum = ?", "?"),
        op: { kind: "eval", value: "?", span: spanOf("int sum = 42 + ?", "42 + ?") },
        caption: "42 + garbage evaluates to unknown garbage `?`."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s12,
        pane: "int sum = ?",
        expr: spanOf("int sum = ?", "?"),
        op: { kind: "write", slotId: "peek.sum", value: "?", span: spanOf("int sum = ?", "?"), destSpan: spanOf("int sum = ?", "sum") },
        caption: "Store `?` into sum at address 92."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: fPeekDead,
        slots: s13,
        pane: "peek()",
        op: { kind: "teardown", frameId: "peek", callerFrameId: "main" },
        caption: "peek ends: its names disappear, leaving 42, ?, ? sitting in addresses 84–95."
      }
    ];
    return {
      id: "reuse",
      title: "7. Stack reuse & reading uninitialized garbage",
      note: "After `seed` returns, `42` lingers at address `84`. When `peek` is called next, its uninitialized `reused` lands on address `84` (inheriting `42`), while `fresh` at `88` holds raw garbage `?`.",
      source,
      lineScopes,
      frameColumns: [
        { col: 0, defaultFrameId: "main", frameIds: ["main"] },
        { col: 1, defaultFrameId: "seed", frameIds: ["seed", "peek"] }
      ],
      slivers: [stdSliver("slv-reuse", 1, 68, "main", 11)],
      structs: {},
      slotDefs,
      slotOrder,
      steps
    };
  }
  const SCENARIOS = [
    buildScenarioAdd(),
    buildScenarioBump(),
    buildScenarioRef(),
    buildScenarioPtr(),
    buildScenarioNested(),
    buildScenarioStruct(),
    buildScenarioReuse()
  ];
  const FN_KEYWORDS = /* @__PURE__ */ new Set([...KEYWORDS, "void", "return", "char"]);
  const PANE_SIZE = 27;
  const SUSP_SCALE = 0.72;
  const SUSP_H = 50;
  const SUSP_GAP = 10;
  const ACTIVE_PANE_H = 78;
  const SLIVER_W = 24;
  const STRUCT_BREAK = FRAME.side + FRAME.stroke + 4;
  function slotColor(P, def) {
    if (def.fieldColorIdx !== void 0) {
      return P.fields[def.fieldColorIdx % P.fields.length];
    }
    return P.vars[def.colorIdx % P.vars.length];
  }
  function structColor(P, s) {
    return P.vars[s.colorIdx % P.vars.length];
  }
  function stepDuration(step) {
    const op = step.op;
    if (!op) return 0.4;
    switch (op.kind) {
      case "copy":
        return T.copyBegin + T.copyTravel + 0.15;
      case "read":
      case "addr":
        return T.prepare + T.travel + T.settle;
      case "eval":
        return 1.1;
      case "write":
        return T.prepare + T.travel + T.writeHold * 0.7;
      case "pass_arg":
        return T.prepare + T.travel + 0.4;
      case "enter":
        return 0.95;
      case "claim_uninit":
        return 0.85;
      case "alias":
      case "deref":
        return T.prepare + T.follow + 0.5;
      case "return_eval":
        return T.prepare + T.travel + 0.45;
      case "return_sub":
        return 1.5;
      case "teardown":
        return 1.05;
    }
  }
  function colorForToken(token, P, scenario, frameId, extraNames, isMember = false) {
    if (FN_KEYWORDS.has(token)) return P.context;
    if (isMember) {
      const field = Object.values(scenario.slotDefs).find(
        (d) => d.structId && d.label === token
      );
      if (field) return slotColor(P, field);
    }
    if (extraNames && extraNames[token]) {
      const def = scenario.slotDefs[extraNames[token]];
      if (def) {
        if (def.structId && scenario.structs[def.structId]) {
          return structColor(P, scenario.structs[def.structId]);
        }
        return slotColor(P, def);
      }
    }
    const directStruct = Object.values(scenario.structs).find(
      (s) => s.frameId === frameId && s.name === token
    );
    if (directStruct) return structColor(P, directStruct);
    const direct = Object.values(scenario.slotDefs).find(
      (d) => d.frameId === frameId && !d.structId && d.name === token
    );
    if (direct) return slotColor(P, direct);
    const inMain = Object.values(scenario.slotDefs).find(
      (d) => d.frameId === "main" && !d.structId && d.name === token
    );
    if (inMain) return slotColor(P, inMain);
    return P.fg;
  }
  function renderColoredText(x, y, str, size, P, scenario, frameId, extraNames, mutedContext = false) {
    let out = "";
    let cx = x;
    let isMember = false;
    for (const token of str.split(/(\b[A-Za-z_]\w*\b)/)) {
      if (!token) continue;
      const color = mutedContext ? P.context : colorForToken(token, P, scenario, frameId, extraNames, isMember);
      out += text(cx, y, token, size, color);
      isMember = /(\.|->)$/.test(token);
      cx += token.length * size * CHAR;
    }
    return out;
  }
  function renderPaneText(x, y, pane, a, b, expr, P, scenario, frameId, size = PANE_SIZE) {
    const ch = size * CHAR;
    if (!expr) {
      return renderColoredText(x, y, pane.slice(a, b), size, P, scenario, frameId);
    }
    const cuts = [a, Math.min(b, Math.max(a, expr[0])), Math.min(b, Math.max(a, expr[1])), b];
    let out = "";
    for (let i = 0; i < 3; i++) {
      const [from, to] = [cuts[i], cuts[i + 1]];
      if (from >= to) continue;
      const px = x + (from - a) * ch;
      const part = pane.slice(from, to);
      out += renderColoredText(px, y, part, size, P, scenario, frameId, void 0, i !== 1);
    }
    return out;
  }
  function exprBg(x, y, expr, P, size = PANE_SIZE) {
    if (!expr || expr[0] === expr[1]) return "";
    const ch = size * CHAR;
    const bx = x + expr[0] * ch - 4;
    const bw = (expr[1] - expr[0]) * ch + 8;
    return rect(bx, y - size - 5, bw, size + 14, P.highlight, "none", 6);
  }
  function flyingPill(value, color, path, begin, travel, end, P, size = PANE_SIZE) {
    const ch = size * CHAR;
    const half = Math.max(24, value.length * ch / 2 + 11);
    return `<g opacity="0">${fade(0, 0.55, 0.2, begin)}${fade(0.55, 0, 0.2, end - 0.15)}<path d="${path}" fill="none" stroke="${color}" stroke-width="3"/></g><g opacity="0">${fade(0, 1, 0.12, begin)}${hide(end)}` + rect(-half, -22, 2 * half, 44, P.panel, color, 9, 2.5) + text(0, 9, value, size, P.fg, "middle") + `<animateMotion begin="${round(begin)}s" dur="${round(travel)}s" path="${path}" keyPoints="0;1" ${EASE} fill="freeze"/></g>`;
  }
  function drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, color, P, opts = {}) {
    let dx = ex - c2x;
    let dy = ey - c2y;
    if (Math.hypot(dx, dy) < 1e-3) {
      dx = ex - c1x;
      dy = ey - c1y;
    }
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const angle = Math.atan2(dy, dx) * (180 / Math.PI);
    const lx = ex - ux * 5;
    const ly = ey - uy * 5;
    const d = `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(lx)} ${round(ly)}`;
    const dFull = `M ${round(sx)} ${round(sy)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(ex)} ${round(ey)}`;
    const head = `<path d="M -11 -6 L 0 0 L -11 6 Z" fill="${color}" transform="translate(${round(ex)} ${round(ey)}) rotate(${round(angle)})"/>`;
    const grow = opts.growAt !== null && opts.growAt !== void 0 ? ` data-grow="${round(opts.growAt)}"` : "";
    const dash = opts.dashed ? ' stroke-dasharray="7 5"' : "";
    const sw = opts.strokeWidth ?? 2.5;
    let g = "<g>";
    if (opts.fadeOutAt !== null && opts.fadeOutAt !== void 0) {
      g += fade(1, 0, 0.35, opts.fadeOutAt);
    }
    g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="${sw + 5.5}"${grow}/>`;
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash}${grow}/>`;
    if (opts.growAt !== null && opts.growAt !== void 0) {
      g += `<g opacity="0">${fade(0, 1, 0.15, opts.growAt + 0.42)}${head}</g>`;
    } else {
      g += head;
    }
    if (opts.followAt !== null && opts.followAt !== void 0) {
      g += `<path d="${dFull}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" data-follow="${round(opts.followAt)}"/>`;
    }
    g += "</g>";
    return opts.dimmed ? `<g opacity="${DIM}">${g}</g>` : g;
  }
  function codePanelWidth(scenario) {
    const maxChars = Math.max(...scenario.source.map((s) => s.length));
    return Math.max(380, Math.ceil(CODE_GUTTER + 14 + maxChars * CODE_CHAR + 30));
  }
  function renderCodePanel(scenario, step, prev, P, animate, x, y, w, h) {
    var _a, _b, _c, _d;
    const gutterExtra = 12;
    const topPad = 48;
    const lineYs = scenario.source.map((_, i) => y + topPad + i * LINE);
    let out = rect(x, y, w, h, P.panel, "none", 8);
    const pausedFrames = step.frames.filter((f) => f.status === "paused" && f.pausedLine !== void 0);
    for (const pf of pausedFrames) {
      const py = lineYs[pf.pausedLine];
      const lineText = scenario.source[pf.pausedLine];
      const trimmed2 = lineText.trimStart();
      const lead = lineText.length - trimmed2.length;
      const hlX2 = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR - 4;
      const hlW2 = trimmed2.replace(/;\s*$/, "").length * CODE_CHAR + 8;
      out += `<g opacity="0.42">${rect(hlX2, py - 29, hlW2, 38, P.highlight, "none", 6)}</g>`;
      out += rect(x + 8, py - 30, 4, 40, P.tether, "none", 0);
    }
    const curY = lineYs[step.line];
    const srcLine = scenario.source[step.line];
    const trimmed = srcLine.trimStart();
    const leadSpaces = srcLine.length - trimmed.length;
    const hlX = x + CODE_GUTTER + gutterExtra + leadSpaces * CODE_CHAR - 4;
    const hlW = trimmed.replace(/;\s*$/, "").length * CODE_CHAR + 8;
    const stripeColor = ((_a = step.op) == null ? void 0 : _a.kind) === "write" ? P.write : ((_b = step.op) == null ? void 0 : _b.kind) === "return_eval" || ((_c = step.op) == null ? void 0 : _c.kind) === "return_sub" ? P.vars[4] : ((_d = step.op) == null ? void 0 : _d.kind) === "teardown" ? P.muted : P.read;
    const lineChanged = animate && prev !== null && prev.line !== step.line;
    let stripe = rect(x + 8, curY - 30, 4, 42, stripeColor, "none", 0);
    let hl = rect(hlX, curY - 29, hlW, 38, P.highlight, "none", 6);
    if (lineChanged && prev) {
      const oldY = lineYs[prev.line];
      const oldLine = scenario.source[prev.line];
      const oldTrim = oldLine.trimStart();
      const oldLead = oldLine.length - oldTrim.length;
      const oldHlX = x + CODE_GUTTER + gutterExtra + oldLead * CODE_CHAR - 4;
      const oldHlW = oldTrim.replace(/;\s*$/, "").length * CODE_CHAR + 8;
      stripe = animated(stripe, animateAttr("y", oldY - 30, curY - 30, 0.35));
      hl = animated(
        hl,
        animateAttr("x", oldHlX, hlX, 0.35) + animateAttr("y", oldY - 29, curY - 29, 0.35) + animateAttr("width", oldHlW, hlW, 0.35)
      );
    }
    out += stripe + hl;
    scenario.source.forEach((line, i) => {
      const scope = scenario.lineScopes[i];
      out += text(x + 22 + gutterExtra, lineYs[i], i + 1, 18, P.muted);
      out += renderColoredText(
        x + CODE_GUTTER + gutterExtra,
        lineYs[i],
        line,
        CODE_SIZE,
        P,
        scenario,
        scope.frameId,
        scope.names
      );
    });
    return { markup: out, lineYs };
  }
  function cellWidthFor(def) {
    if (def.kind === "ref") return Math.max(102, Math.ceil(def.name.length * 20 * CHAR + 34));
    if (def.size === 1) return Math.max(58, Math.ceil(def.label.length * 20 * CHAR + 20));
    if (def.size === 8) return Math.max(100, Math.ceil(def.label.length * 21 * CHAR + 24));
    return Math.max(82, Math.ceil(def.label.length * 21 * CHAR + 22));
  }
  function isSlotTargeted(step, slotId) {
    const op = step.op;
    if (!op) return false;
    if (op.kind === "read" || op.kind === "write" || op.kind === "addr" || op.kind === "claim_uninit") {
      return op.slotId === slotId;
    }
    if (op.kind === "pass_arg") {
      return op.arg.paramId === slotId || op.arg.targetSlotId === slotId;
    }
    if (op.kind === "alias") return op.refSlotId === slotId || op.targetSlotId === slotId;
    if (op.kind === "deref") return op.ptrSlotId === slotId || op.targetSlotId === slotId;
    if (op.kind === "return_eval") return op.readSlotId === slotId;
    return false;
  }
  function slotHighlightColor(op, slotId, P) {
    if (!op) return null;
    if ((op.kind === "read" || op.kind === "addr") && op.slotId === slotId) {
      return op.kind === "read" && op.garbage ? P.error : P.read;
    }
    if (op.kind === "write" && op.slotId === slotId) return P.write;
    if (op.kind === "pass_arg" && op.arg.paramId === slotId) return P.write;
    if (op.kind === "pass_arg" && op.arg.targetSlotId === slotId) return P.fg;
    if (op.kind === "deref" && op.targetSlotId === slotId) return P.fg;
    if (op.kind === "alias" && op.targetSlotId === slotId) return P.fg;
    if (op.kind === "return_eval" && op.readSlotId === slotId) return P.read;
    if (op.kind === "claim_uninit" && op.slotId === slotId) return P.write;
    return null;
  }
  function renderUnified(input) {
    var _a, _b, _c, _d;
    const { scenario, stepIndex, P, animate, spacing } = input;
    const step = scenario.steps[stepIndex];
    const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
    const op = animate ? step.op : null;
    const uid = scenario.id;
    const tooltips = {};
    const codeX = MARGIN;
    const codeW = codePanelWidth(scenario);
    const tetherChannelW = 58;
    const rightX = codeX + codeW + tetherChannelW;
    const hasArc = scenario.slotOrder.some(
      (id) => scenario.slotDefs[id].kind === "ptr" || scenario.slotDefs[id].kind === "ref"
    );
    const hasStruct = Object.keys(scenario.structs).length > 0;
    const frameTopY = hasArc ? 112 : 58;
    const cellY = frameTopY + (hasStruct ? 68 : 48);
    const frameH = CELL + (hasStruct ? 132 : 84);
    const placedPhys = /* @__PURE__ */ new Map();
    const placedStructs = /* @__PURE__ */ new Map();
    const placedCutouts = [];
    const placedSlivers = [];
    const frameBoundsByFrameId = /* @__PURE__ */ new Map();
    const regularGap = spacing === "flush" ? 0 : GAP;
    let cursorX = rightX;
    for (const colDef of scenario.frameColumns) {
      const sliver = scenario.slivers.find((s) => s.beforeFrameCol === colDef.col);
      if (sliver) {
        cursorX += 8;
        placedSlivers.push({ sliver, x: cursorX, y: cellY, w: SLIVER_W, h: CELL });
        const prevColFrame = step.frames.find((f) => f.col === colDef.col - 1);
        const dynamicLine = (prevColFrame == null ? void 0 : prevColFrame.pausedLine) !== void 0 ? prevColFrame.pausedLine + 1 : null;
        tooltips[sliver.id] = {
          id: sliver.id,
          title: sliver.title,
          entries: sliver.entries.map((e) => ({
            range: `${sliver.startAddress + e.offset}–${sliver.startAddress + e.offset + e.size - 1} (${e.size} B)`,
            label: e.label,
            detail: dynamicLine !== null && e.label === "Return address" ? `Instruction address to resume ${prevColFrame.fnName} (line ${dynamicLine})` : e.detail
          })),
          footnote: "Managed automatically by the call; not directly named in C++."
        };
        cursorX += SLIVER_W + 8;
      }
      const colSlotsAll = scenario.slotOrder.map((id) => scenario.slotDefs[id]).filter((d) => colDef.frameIds.includes(d.frameId));
      const physOrder = [];
      const seenPhys = /* @__PURE__ */ new Set();
      for (const d of colSlotsAll) {
        if (!seenPhys.has(d.physId)) {
          seenPhys.add(d.physId);
          physOrder.push(d);
        }
      }
      const padX = 14;
      const colStartX = cursorX;
      let cx = colStartX + padX;
      let prevStructId;
      let prevEndAddr = null;
      physOrder.forEach((d, idx) => {
        const sameStruct = Boolean(d.structId && d.structId === prevStructId);
        if (idx > 0) {
          if (sameStruct) {
            if (prevEndAddr !== null && d.address > prevEndAddr) {
              const padBytes = d.address - prevEndAddr;
              const cutW = Math.max(28, padBytes * 12);
              const cutId = `cut-${uid}-${d.structId}-${prevEndAddr}`;
              placedCutouts.push({
                id: cutId,
                x: cx,
                y: cellY,
                w: cutW,
                h: CELL,
                startAddress: prevEndAddr,
                size: padBytes,
                frameId: d.frameId,
                reason: `Alignment padding before ${d.type} ${d.label}`
              });
              tooltips[cutId] = {
                id: cutId,
                title: `Alignment padding (${prevEndAddr}–${d.address - 1}, ${padBytes} B)`,
                entries: [
                  {
                    range: `${prevEndAddr}–${d.address - 1} (${padBytes} B)`,
                    label: "Unused padding",
                    detail: `Inserted so ${d.type} ${d.label} starts at ${d.size}-byte aligned address ${d.address}`
                  }
                ]
              };
              cx += cutW;
            }
          } else {
            if (prevStructId || d.structId) {
              cx += STRUCT_BREAK;
            } else {
              cx += regularGap;
            }
          }
        } else if (d.structId) {
          cx += FRAME.side + 2;
        }
        const sharers = colSlotsAll.filter((s) => s.physId === d.physId);
        const w = Math.max(...sharers.map(cellWidthFor));
        placedPhys.set(d.physId, {
          physId: d.physId,
          col: colDef.col,
          address: d.address,
          size: d.size,
          x: cx,
          y: cellY,
          w,
          h: CELL,
          isRef: d.kind === "ref"
        });
        cx += w;
        prevStructId = d.structId;
        prevEndAddr = d.address + d.size;
      });
      if (prevStructId) cx += FRAME.side + 2;
      const colRightX = cx + padX;
      for (const fid of colDef.frameIds) {
        const fSlots = colSlotsAll.filter((d) => d.frameId === fid);
        const boxes = fSlots.map((d) => placedPhys.get(d.physId));
        const minX = Math.min(...boxes.map((b) => b.x)) - padX - (((_a = fSlots[0]) == null ? void 0 : _a.structId) ? FRAME.side + 2 : 0);
        const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + padX + (((_b = fSlots[fSlots.length - 1]) == null ? void 0 : _b.structId) ? FRAME.side + 2 : 0);
        const tabLabel = ((_d = (_c = scenario.steps[0]) == null ? void 0 : _c.frames.find((f) => f.id === fid)) == null ? void 0 : _d.fnName) ?? fid;
        const tabW = Math.max(58, tabLabel.length * 16 * CHAR + 20);
        const hasOutgoingArc = fSlots.some((d) => d.kind === "ptr" || d.kind === "ref");
        const minWForArc = hasOutgoingArc ? tabW + 46 : 108;
        frameBoundsByFrameId.set(fid, {
          x: minX,
          y: frameTopY,
          w: Math.max(minWForArc, maxX - minX),
          h: frameH
        });
      }
      cursorX = colRightX;
    }
    for (const s of Object.values(scenario.structs)) {
      const fCells = s.fieldIds.map((id) => placedPhys.get(scenario.slotDefs[id].physId));
      const minX = Math.min(...fCells.map((c) => c.x));
      const maxX = Math.max(...fCells.map((c) => c.x + c.w));
      placedStructs.set(s.id, {
        def: s,
        x: minX,
        y: cellY,
        w: maxX - minX,
        h: CELL
      });
    }
    const slotCell = (slotId) => {
      const def = scenario.slotDefs[slotId];
      return def ? placedPhys.get(def.physId) : void 0;
    };
    const rightW = Math.max(540, cursorX - rightX);
    const maxPausedDepth = scenario.id === "nested" ? 2 : 1;
    const suspTopY = frameTopY + frameH + 26;
    const suspW = Math.round(rightW * 0.8);
    const slotY = (idx) => suspTopY + idx * (SUSP_H + SUSP_GAP);
    const activePaneY = suspTopY + maxPausedDepth * (SUSP_H + SUSP_GAP) + 12;
    const rightBottom = activePaneY + ACTIVE_PANE_H + 22;
    const codeH = Math.max(scenario.source.length * LINE + 38, rightBottom - MARGIN);
    const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
    const width = rightX + rightW + MARGIN;
    const stripeId = `cv-stripe-${uid}`;
    const hatchId = `cv-hatch-${uid}`;
    const sliverPatId = `cv-sliver-${uid}`;
    const stripeAnim = animate && (op == null ? void 0 : op.kind) === "enter" ? `<animate attributeName="x" from="0" to="16" dur="0.55s" begin="0.05s" ${EASE} fill="freeze"/>` : "";
    let out = `<defs><pattern id="${stripeId}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` + stripeAnim + `<rect width="12" height="12" fill="${P.panel}"/><rect width="5" height="12" fill="${P.tether}" opacity="0.85"/></pattern><pattern id="${hatchId}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="9" stroke="${P.gapStroke}" stroke-width="2.5" opacity="0.65"/></pattern><pattern id="${sliverPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${P.deadFill}"/><line x1="0" y1="0" x2="0" y2="8" stroke="${P.gapStroke}" stroke-width="2.2" opacity="0.85"/></pattern></defs>`;
    const codeRendered = renderCodePanel(scenario, step, prev, P, animate, codeX, MARGIN, codeW, codeH);
    out += codeRendered.markup;
    const pausedCallers = step.frames.filter((f) => f.status === "paused" && f.pausedPane && f.pausedLine !== void 0);
    const prevPausedCallers = prev ? prev.frames.filter((f) => f.status === "paused" && f.pausedPane && f.pausedLine !== void 0) : [];
    const activeTetherX = codeX + codeW + tetherChannelW - 18;
    const pausedLaneX = (idx) => codeX + codeW + 14 + idx * 11;
    const makeTetherPath = (line, laneX, targetY) => `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(laneX)} V ${round(targetY)} H ${round(rightX)}`;
    const activeMidY = activePaneY + ACTIVE_PANE_H / 2;
    pausedCallers.forEach((pf, idx) => {
      const lane = pausedLaneX(idx);
      const targetY = slotY(idx) + SUSP_H / 2;
      const dNow = makeTetherPath(pf.pausedLine, lane, targetY);
      const justEntered = animate && (op == null ? void 0 : op.kind) === "enter" && pf.id === op.callerFrameId;
      if (justEntered) {
        const dFrom = makeTetherPath(pf.pausedLine, activeTetherX, activeMidY);
        out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2" opacity="1">` + animateAttr("d", dFrom, dNow, 0.5, 0.05) + `<animate attributeName="opacity" from="1" to="0.42" dur="0.5s" begin="0.05s" ${EASE} fill="freeze"/></path>`;
      } else {
        out += `<path d="${dNow}" fill="none" stroke="${P.tether}" stroke-width="1.8" opacity="0.42"/>`;
      }
    });
    const activeD = makeTetherPath(step.line, activeTetherX, activeMidY);
    const returningCallerFrame = animate && ((op == null ? void 0 : op.kind) === "return_sub" || (op == null ? void 0 : op.kind) === "teardown") && prev ? prevPausedCallers.find((f) => f.id === op.callerFrameId) : void 0;
    if (animate && (op == null ? void 0 : op.kind) === "enter") {
      out += `<g opacity="0">${fade(0, 1, 0.3, 0.28)}<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/></g>`;
    } else if (returningCallerFrame) {
      const prevIdx = prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id);
      const fromLane = pausedLaneX(Math.max(0, prevIdx));
      const fromY = slotY(Math.max(0, prevIdx)) + SUSP_H / 2;
      const dFrom = makeTetherPath(returningCallerFrame.pausedLine, fromLane, fromY);
      const beginAt = (op == null ? void 0 : op.kind) === "return_sub" ? 0.85 : 0.15;
      out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2.2" opacity="0.42">` + animateAttr("d", dFrom, activeD, 0.45, beginAt) + `<animate attributeName="opacity" from="0.42" to="1" dur="0.45s" begin="${round(beginAt)}s" ${EASE} fill="freeze"/></path>`;
    } else if (animate && prev && prev.line !== step.line) {
      const oldD = makeTetherPath(prev.line, activeTetherX, activeMidY);
      out += animated(
        `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`,
        animateAttr("d", oldD, activeD, 0.35)
      );
    } else {
      out += `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`;
    }
    for (const ps of placedSlivers) {
      const nextFrame = step.frames.find((f) => f.col === ps.sliver.beforeFrameCol);
      const isLit = nextFrame && (nextFrame.status === "active" || nextFrame.status === "paused");
      const sliverOpacity = isLit ? 0.92 : 0.48;
      const cx = ps.x + ps.w / 2;
      const cy = ps.y + ps.h / 2;
      out += `<g class="proto-tip-target" data-tip-id="${esc(ps.sliver.id)}" tabindex="0" role="button" aria-label="${esc(ps.sliver.title)}" opacity="${sliverOpacity}"><line x1="${round(cx)}" y1="${round(frameTopY + 12)}" x2="${round(cx)}" y2="${round(ps.y - 20)}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="3 4"/><line x1="${round(cx)}" y1="${round(ps.y + ps.h + 6)}" x2="${round(cx)}" y2="${round(frameTopY + frameH - 8)}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="3 4"/>` + // Address bump caption above sliver
      text(cx, ps.y - 10, `+${ps.sliver.size}`, 12, P.grey, "middle") + // Narrow striped sliver body
      `<rect class="proto-sliver-box" x="${round(ps.x)}" y="${round(ps.y)}" width="${round(ps.w)}" height="${round(ps.h)}" rx="3" fill="url(#${sliverPatId})" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="4 3"/><circle cx="${round(cx)}" cy="${round(cy - 8)}" r="1.8" fill="${P.muted}"/><circle cx="${round(cx)}" cy="${round(cy)}" r="1.8" fill="${P.muted}"/><circle cx="${round(cx)}" cy="${round(cy + 8)}" r="1.8" fill="${P.muted}"/><rect x="${round(ps.x - 5)}" y="${round(ps.y - 22)}" width="${round(ps.w + 10)}" height="${round(ps.h + 32)}" fill="transparent"/></g>`;
    }
    for (const f of step.frames) {
      const fr = frameBoundsByFrameId.get(f.id);
      if (!fr) continue;
      const prevF = prev == null ? void 0 : prev.frames.find((pf) => pf.col === f.col);
      const prevFr = prevF ? frameBoundsByFrameId.get(prevF.id) : void 0;
      const active = f.status === "active";
      const unused = f.status === "unused";
      const dead = f.status === "dead";
      const stroke = active ? P.read : unused || dead ? P.deadStroke : P.tether;
      const dash = unused || dead ? ' stroke-dasharray="6 5"' : "";
      const tabLabel = f.fnName;
      const tabW = Math.max(58, tabLabel.length * 16 * CHAR + 20);
      const widthChanged = animate && prevFr && prevFr.w !== fr.w;
      let frameRect = `<rect x="${round(fr.x)}" y="${round(fr.y)}" width="${round(fr.w)}" height="${round(fr.h)}" rx="9" fill="${dead || unused ? P.deadFill : "none"}" stroke="${stroke}" stroke-width="${active ? 2.5 : 1.8}"${dash}/>`;
      if (widthChanged && prevFr) {
        frameRect = animated(frameRect, animateAttr("width", prevFr.w, fr.w, 0.4));
      }
      let box = frameRect + `<rect x="${round(fr.x + 10)}" y="${round(fr.y - 13)}" width="${round(tabW)}" height="24" rx="6" fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` + text(
        fr.x + 10 + tabW / 2,
        fr.y + 4,
        tabLabel,
        15,
        active ? P.bg : unused || dead ? P.grey : P.muted,
        "middle"
      );
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
      if (tearing) {
        box = `<g opacity="1">${fade(1, 0.45, 0.45, 0.15)}${box}</g>`;
      } else if (unused || dead) {
        box = `<g opacity="0.45">${box}</g>`;
      }
      out += box;
    }
    for (const cut of placedCutouts) {
      const ownerFrame = step.frames.find((f) => f.id === cut.frameId);
      const frameOn = ownerFrame && (ownerFrame.status === "active" || ownerFrame.status === "paused");
      const opVal = frameOn ? 0.9 : 0.45;
      const cx = cut.x + cut.w / 2;
      const cy = cut.y + cut.h / 2;
      out += `<g class="proto-tip-target" data-tip-id="${esc(cut.id)}" tabindex="0" role="button" aria-label="${esc(cut.reason)}" opacity="${opVal}"><rect class="proto-cutout-box" x="${round(cut.x + 1.5)}" y="${round(cut.y + 1.5)}" width="${round(cut.w - 3)}" height="${round(cut.h - 3)}" fill="url(#${hatchId})" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 4"/>` + text(cx, cy + 5, `${cut.size}B`, 12, P.grey, "middle") + `<rect x="${round(cut.x)}" y="${round(cut.y)}" width="${round(cut.w)}" height="${round(cut.h)}" fill="transparent"/></g>`;
    }
    for (const ps of placedStructs.values()) {
      const f = step.frames.find((fr) => fr.id === ps.def.frameId);
      if (!f) continue;
      const fieldSnaps = ps.def.fieldIds.map((id) => step.slots[id]);
      const anyLive = fieldSnaps.some((sn) => (sn == null ? void 0 : sn.state) === "live");
      const anyDead = !anyLive && fieldSnaps.some((sn) => (sn == null ? void 0 : sn.state) === "dead");
      const col = anyLive ? structColor(P, ps.def) : P.deadStroke;
      const frameBox = {
        x: ps.x - FRAME.side,
        y: ps.y - 30,
        w: ps.w + 2 * FRAME.side,
        h: ps.h + 62
      };
      const isDimmed = f.status === "paused" && !ps.def.fieldIds.some((id) => isSlotTargeted(step, id));
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === ps.def.frameId;
      let markup = rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, "none", col, 6, FRAME.stroke) + (!anyDead ? text(
        ps.x + ps.w / 2,
        frameBox.y + frameBox.h + 24,
        ps.def.name,
        20,
        anyLive ? col : P.grey,
        "middle"
      ) : "");
      if (tearing) {
        markup = rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, "none", col, 6, FRAME.stroke) + `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` + text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, col, "middle") + `</g>`;
      }
      if (!anyLive && !anyDead) {
        markup = `<g opacity="${DIM}">${markup}</g>`;
      } else if (isDimmed || anyDead) {
        markup = `<g opacity="${DIM}">${markup}</g>`;
      }
      out += markup;
    }
    for (const phys of placedPhys.values()) {
      const colFrame = step.frames.find((f) => f.col === phys.col);
      const owningDef = colFrame ? Object.values(scenario.slotDefs).find((d) => d.physId === phys.physId && d.frameId === colFrame.id) : void 0;
      if (!owningDef) {
        out += `<g opacity="${DIM}">` + text(phys.x + 3, phys.y - 10, phys.address, 15, P.grey) + rect(phys.x, phys.y, phys.w, phys.h, P.deadFill, "none", 0) + rect(phys.x + 1.5, phys.y + 1.5, phys.w - 3, phys.h - 3, "none", P.deadStroke, 0, 3) + `</g>`;
        continue;
      }
      const snap = step.slots[owningDef.id];
      const prevSnap = prev == null ? void 0 : prev.slots[owningDef.id];
      const isUnused = snap.state === "unused";
      const isDead = snap.state === "dead";
      const isLive = snap.state === "live";
      const col = slotColor(P, owningDef);
      if (owningDef.kind === "ref") {
        const pillCx = phys.x + phys.w / 2;
        const pillCy = phys.y + phys.h / 2;
        const binding = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === owningDef.id;
        const aliasing = animate && (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === owningDef.id;
        const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === owningDef.frameId;
        const pillStroke = isLive ? col : P.deadStroke;
        const pillTextCol = isLive ? col : P.grey;
        let pill = `<rect x="${round(phys.x + 4)}" y="${round(pillCy - 22)}" width="${round(phys.w - 8)}" height="44" rx="22" fill="${P.bg}" stroke="${pillStroke}" stroke-width="${isLive ? 2.5 : 2}"${isUnused || isDead ? ' stroke-dasharray="5 4"' : ""}/>` + text(pillCx, pillCy + 7, owningDef.name, 20, pillTextCol, "middle");
        if (aliasing) {
          pill += `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.4, 0.85)}<rect x="${round(phys.x + 4)}" y="${round(pillCy - 22)}" width="${round(phys.w - 8)}" height="44" rx="22" fill="${col}"/></g>`;
        }
        if (binding) {
          pill = `<g opacity="${DIM}">${hide(0.25)}${rect(phys.x + 4, pillCy - 22, phys.w - 8, 44, P.bg, P.deadStroke, 22, 2)}` + text(pillCx, pillCy + 7, owningDef.name, 20, P.grey, "middle") + `</g><g opacity="0">${show(0.25)}${pill}</g>`;
        } else if (tearing) {
          pill = `<g opacity="1">${fade(1, 0.4, 0.45, 0.15)}${pill}</g>`;
        } else if (isUnused || isDead) {
          pill = `<g opacity="${DIM}">${pill}</g>`;
        }
        out += pill;
        continue;
      }
      const isWriting = animate && ((op == null ? void 0 : op.kind) === "write" && op.slotId === owningDef.id || (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === owningDef.id);
      const isTearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === owningDef.frameId;
      const isClaimingUninit = animate && (op == null ? void 0 : op.kind) === "claim_uninit" && op.slotId === owningDef.id;
      const isEnteringReuse = animate && (op == null ? void 0 : op.kind) === "enter" && op.frameId === owningDef.frameId && Boolean(snap.reusedFrom);
      const writeAt = T.prepare + T.travel;
      const framePaused = (colFrame == null ? void 0 : colFrame.status) === "paused" && !isSlotTargeted(step, owningDef.id);
      const strokeCol = isLive ? snap.garbage ? P.write : col : P.deadStroke;
      const fillCol = isLive ? P.panel : P.deadFill;
      const addrCol = isLive ? P.muted : P.grey;
      const nameCol = isLive ? col : P.grey;
      let cellMarkup = "";
      cellMarkup += text(phys.x + 3, phys.y - 10, phys.address, 15, addrCol);
      const drawBox = (fill, stroke, dashed = false) => rect(phys.x, phys.y, phys.w, phys.h, fill, "none", 0) + `<rect x="${round(phys.x + 1.5)}" y="${round(phys.y + 1.5)}" width="${round(phys.w - 3)}" height="${round(phys.h - 3)}" fill="none" stroke="${stroke}" stroke-width="3"${dashed ? ' stroke-dasharray="6 4"' : ""}/>`;
      if (isWriting && (prevSnap == null ? void 0 : prevSnap.state) === "unused") {
        cellMarkup += `<g>${hide(writeAt)}${drawBox(P.deadFill, P.deadStroke)}</g>`;
        cellMarkup += `<g opacity="0">${show(writeAt)}${drawBox(P.panel, col)}</g>`;
      } else {
        cellMarkup += drawBox(fillCol, strokeCol, Boolean(isLive && snap.garbage));
      }
      if (isLive && snap.garbage) {
        cellMarkup += `<rect x="${round(phys.x + 3)}" y="${round(phys.y + 3)}" width="${round(phys.w - 6)}" height="${round(phys.h - 6)}" fill="${P.write}" opacity="0.1"/>`;
      }
      const renderVal = (val, colorOverride) => {
        const size = Math.min(28, (phys.w - 14) / (Math.max(1, val.length) * CHAR));
        const c = colorOverride ?? (val === "?" ? P.error : isDead ? P.grey : P.fg);
        return text(0, size * 0.34, val, round(size), c, "middle");
      };
      const valCx = phys.x + phys.w / 2;
      const valCy = phys.y + phys.h / 2;
      const prevVal = (prevSnap == null ? void 0 : prevSnap.value) ?? null;
      const curVal = snap.value;
      if (isWriting && curVal !== null) {
        cellMarkup += `<g transform="translate(${round(valCx)} ${round(valCy)})"><g>${pulse(writeAt - 0.15)}`;
        if (prevVal !== null && prevVal !== curVal) {
          cellMarkup += `<g>${hide(writeAt)}${renderVal(prevVal)}</g>`;
        }
        cellMarkup += `<g opacity="0">${show(writeAt)}${renderVal(curVal)}</g>`;
        cellMarkup += `</g></g>`;
      } else if (curVal !== null) {
        const valGroup = `<g transform="translate(${round(valCx)} ${round(valCy)})">` + (isClaimingUninit || isEnteringReuse ? `<g>${pulse(0.15)}` : "<g>") + renderVal(curVal, isDead ? P.grey : snap.garbage ? curVal === "?" ? P.error : P.write : void 0) + `</g></g>`;
        cellMarkup += isDead ? `<g opacity="0.58">${valGroup}</g>` : valGroup;
      }
      const nameY = phys.y + phys.h + (owningDef.structId ? 24 : 28);
      const nameSize = owningDef.structId ? 17 : 20;
      if (isTearing) {
        cellMarkup += `<g opacity="1">${fade(1, 0, 0.35, 0.1)}` + text(valCx, nameY, owningDef.label, nameSize, col, "middle") + `</g>`;
      } else if (!isDead) {
        if (isWriting && (prevSnap == null ? void 0 : prevSnap.state) === "unused") {
          cellMarkup += `<g>${hide(writeAt)}${text(valCx, nameY, owningDef.label, nameSize, P.grey, "middle")}</g><g opacity="0">${show(writeAt)}${text(valCx, nameY, owningDef.label, nameSize, col, "middle")}</g>`;
        } else {
          cellMarkup += text(valCx, nameY, owningDef.label, nameSize, nameCol, "middle");
        }
      }
      const hlCol = slotHighlightColor(op, owningDef.id, P);
      if (animate && hlCol) {
        const hlBegin = (op == null ? void 0 : op.kind) === "deref" || (op == null ? void 0 : op.kind) === "alias" ? T.prepare + T.follow - 0.15 : 0.08;
        const hlEnd = isWriting ? writeAt + 0.35 : T.prepare + T.travel;
        cellMarkup += `<g opacity="0">${fade(0, 1, 0.15, hlBegin)}${fade(1, 0, 0.25, hlEnd)}<rect x="${round(phys.x + 3)}" y="${round(phys.y + 3)}" width="${round(phys.w - 6)}" height="${round(phys.h - 6)}" fill="${hlCol}" opacity="0.22"/><rect x="${round(phys.x + 4.5)}" y="${round(phys.y + 4.5)}" width="${round(phys.w - 9)}" height="${round(phys.h - 9)}" fill="none" stroke="${hlCol}" stroke-width="3"/></g>`;
      }
      if (isUnused && !isWriting) {
        out += `<g opacity="${DIM}">${cellMarkup}</g>`;
      } else if (framePaused) {
        out += `<g opacity="${DIM}">${cellMarkup}</g>`;
      } else if (isDead && !isTearing) {
        out += `<g opacity="0.6">${cellMarkup}</g>`;
      } else {
        out += cellMarkup;
      }
    }
    for (const id of scenario.slotOrder) {
      const def = scenario.slotDefs[id];
      if (def.kind !== "ref" && def.kind !== "ptr") continue;
      const snap = step.slots[id];
      const prevSnap = prev == null ? void 0 : prev.slots[id];
      const targetId = snap.targetId ?? (prevSnap == null ? void 0 : prevSnap.targetId);
      if (!targetId) continue;
      const from = slotCell(id);
      const to = slotCell(targetId);
      if (!from || !to) continue;
      const col = slotColor(P, def);
      const wasLive = (prevSnap == null ? void 0 : prevSnap.state) === "live" && Boolean(prevSnap.targetId);
      const isLive = snap.state === "live" && Boolean(snap.targetId);
      if (def.kind === "ref") {
        const fromFr = frameBoundsByFrameId.get(def.frameId);
        const fromFrame = step.frames.find((f) => f.id === def.frameId);
        const tabW = Math.max(58, ((fromFrame == null ? void 0 : fromFrame.fnName) ?? def.frameId).length * 16 * CHAR + 20);
        const tabClearX = fromFr ? fromFr.x + 10 + tabW + 10 : from.x + from.w - 22;
        const sx = Math.min(from.x + from.w - 14, Math.max(from.x + from.w * 0.65, tabClearX));
        const sy = from.y + from.h / 2 - 22;
        const ex = to.x + to.w - 14;
        const ey = to.y - 2;
        const archY = frameTopY - 62;
        const spanX = sx - ex;
        const c1x = sx + 4;
        const c1y = archY;
        const c2x = ex + spanX * 0.28;
        const c2y = archY;
        if (isLive) {
          const binding = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
          const aliasing = animate && (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === id;
          out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
            strokeWidth: 2.8,
            dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
            growAt: binding ? 0.35 : null,
            followAt: aliasing ? T.prepare : null
          });
        } else if (snap.state === "dead" && animate && (op == null ? void 0 : op.kind) === "teardown" && wasLive) {
          out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
            strokeWidth: 2.8,
            fadeOutAt: 0.12
          });
        }
      } else {
        const fromFr = frameBoundsByFrameId.get(def.frameId);
        const fromFrame = step.frames.find((f) => f.id === def.frameId);
        const tabW = Math.max(58, ((fromFrame == null ? void 0 : fromFrame.fnName) ?? def.frameId).length * 16 * CHAR + 20);
        const tabClearX = fromFr ? fromFr.x + 10 + tabW + 10 : from.x + from.w - 16;
        const sx = Math.min(from.x + from.w - 8, Math.max(from.x + from.w - 18, tabClearX));
        const sy = from.y;
        const ex = to.x + to.w - 18;
        const ey = to.y - 2;
        const archY = frameTopY - 68;
        const spanX = sx - ex;
        const c1x = sx + 4;
        const c1y = archY;
        const c2x = ex + spanX * 0.26;
        const c2y = archY;
        if (isLive) {
          const growing = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
          const following = animate && (op == null ? void 0 : op.kind) === "deref" && op.ptrSlotId === id;
          out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
            strokeWidth: 2.5,
            dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
            growAt: growing ? T.prepare + T.travel : null,
            followAt: following ? T.prepare : null
          });
        } else if (snap.state === "dead" && animate && (op == null ? void 0 : op.kind) === "teardown" && wasLive) {
          out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
            strokeWidth: 2.5,
            fadeOutAt: 0.12
          });
        }
      }
    }
    const renderSuspendedPane = (pf, idx, animMode) => {
      const sy = slotY(idx);
      const pText = pf.pausedPane;
      const pSpan = pf.callSpan;
      const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const innerExpr = exprBg(0, 0, pSpan, P, baseSize) + renderPaneText(0, 0, pText, 0, pText.length, pSpan, P, scenario, pf.id, baseSize);
      if (animMode === "enter_shrink") {
        const dur = 0.52;
        const beg = 0.05;
        const stripeRect = `<rect x="${round(rightX)}" y="${round(activePaneY)}" width="${round(rightW)}" height="${ACTIVE_PANE_H}" rx="8" fill="url(#${stripeId})" opacity="0">` + animateAttr("y", activePaneY, sy, dur, beg) + animateAttr("width", rightW, suspW, dur, beg) + animateAttr("height", ACTIVE_PANE_H, SUSP_H, dur, beg) + `<animate attributeName="opacity" from="0" to="0.95" dur="0.45s" begin="${round(beg + 0.08)}s" ${EASE} fill="freeze"/></rect>`;
        const innerRect = `<rect x="${round(rightX + 3.5)}" y="${round(activePaneY + 3.5)}" width="${round(rightW - 7)}" height="${ACTIVE_PANE_H - 7}" rx="5" fill="${P.pane}">` + animateAttr("y", activePaneY + 3.5, sy + 3.5, dur, beg) + animateAttr("width", rightW - 7, suspW - 7, dur, beg) + animateAttr("height", ACTIVE_PANE_H - 7, SUSP_H - 7, dur, beg) + `</rect>`;
        const contentG = `<g transform="translate(${round(fullTx)} ${round(fullTy)})"><animateTransform attributeName="transform" type="translate" from="${round(fullTx)} ${round(fullTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/><g transform="scale(1)"><animateTransform attributeName="transform" type="scale" from="1" to="${SUSP_SCALE}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` + innerExpr + `</g></g>`;
        return stripeRect + innerRect + contentG;
      }
      return `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95"/><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}"/><g transform="translate(${round(smallTx)} ${round(smallTy)}) scale(${SUSP_SCALE})">${innerExpr}</g>`;
    };
    pausedCallers.forEach((pf, idx) => {
      const justEntered = animate && (op == null ? void 0 : op.kind) === "enter" && pf.id === op.callerFrameId;
      out += renderSuspendedPane(pf, idx, justEntered ? "enter_shrink" : "steady");
    });
    const maxLen = Math.max(step.pane.length, (prev == null ? void 0 : prev.pane.length) ?? 0, 14);
    const paneSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (maxLen * CHAR)));
    const paneChar = paneSize * CHAR;
    const tx = rightX + 20;
    const ty = activePaneY + ACTIVE_PANE_H / 2 + paneSize * 0.34;
    if (animate && (op == null ? void 0 : op.kind) === "return_sub" && prev && returningCallerFrame) {
      const prevIdx = Math.max(0, prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id));
      const sy = slotY(prevIdx);
      const before = returningCallerFrame.pausedPane;
      const [s, e] = op.callSpan;
      const newLen = op.value.length;
      const baseSize = Math.min(
        PANE_SIZE,
        Math.max(20, (rightW - 40) / (Math.max(before.length, step.pane.length, 14) * CHAR))
      );
      const bChar = baseSize * CHAR;
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const landAt = 0.72;
      const expBeg = 0.85;
      const expDur = 0.45;
      const calleeSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(prev.pane.length, 14) * CHAR)));
      const calleeTy = activePaneY + ACTIVE_PANE_H / 2 + calleeSize * 0.34;
      out += `<g opacity="1">${fade(1, 0, 0.28, 0.55)}` + rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 8) + exprBg(tx, calleeTy, prev.expr, P, calleeSize) + renderPaneText(tx, calleeTy, prev.pane, 0, prev.pane.length, prev.expr, P, scenario, prev.activeFrameId, calleeSize) + `</g>`;
      const sxLocal = s * bChar;
      const dxLocal = (newLen - (e - s)) * bChar;
      const oldCall = scaleAbout(
        renderPaneText(sxLocal, 0, before, s, e, op.callSpan, P, scenario, op.callerFrameId, baseSize),
        sxLocal + (e - s) * bChar / 2,
        -10,
        1,
        0.4,
        landAt - 0.18,
        0.18
      );
      const newVal = scaleAbout(
        renderPaneText(sxLocal, 0, step.pane, s, s + newLen, step.expr, P, scenario, op.callerFrameId, baseSize),
        sxLocal + newLen * bChar / 2,
        -10,
        0.4,
        1,
        landAt,
        0.22
      );
      const localContent = `<g>${hide(landAt)}${exprBg(0, 0, op.callSpan, P, baseSize)}</g><g opacity="0">${show(landAt)}${exprBg(0, 0, step.expr, P, baseSize)}</g>` + renderPaneText(0, 0, before, 0, s, op.callSpan, P, scenario, op.callerFrameId, baseSize) + `<g>${hide(landAt)}${oldCall}</g><g opacity="0">${show(landAt)}${newVal}</g>` + glide(
        renderPaneText(e * bChar, 0, before, e, before.length, op.callSpan, P, scenario, op.callerFrameId, baseSize),
        dxLocal,
        landAt + 0.04,
        0.24
      );
      out += // Striped border fades out as pane expands back down
      `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", sy, activePaneY, expDur, expBeg) + animateAttr("width", suspW, rightW, expDur, expBeg) + animateAttr("height", SUSP_H, ACTIVE_PANE_H, expDur, expBeg) + `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/></rect><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}">` + animateAttr("x", rightX + 3.5, rightX, expDur, expBeg) + animateAttr("y", sy + 3.5, activePaneY, expDur, expBeg) + animateAttr("width", suspW - 7, rightW, expDur, expBeg) + animateAttr("height", SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) + `</rect><g transform="translate(${round(smallTx)} ${round(smallTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})"><animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` + localContent + `</g></g>`;
      const fromX = tx + (prev.expr ? (prev.expr[0] + prev.expr[1]) / 2 : prev.pane.length - 1) * calleeSize * CHAR;
      const fromY = calleeTy - 10;
      const toX = smallTx + (s + e) / 2 * bChar * SUSP_SCALE;
      const toY = smallTy - 8 * SUSP_SCALE;
      const midY = (fromY + toY) / 2;
      out += flyingPill(
        op.value,
        P.vars[4],
        `M ${round(fromX)} ${round(fromY)} C ${round(fromX)} ${round(midY)}, ${round(toX)} ${round(midY)}, ${round(toX)} ${round(toY)}`,
        0.08,
        0.62,
        landAt,
        P,
        paneSize
      );
    } else if (animate && (op == null ? void 0 : op.kind) === "teardown" && returningCallerFrame && prev) {
      const prevIdx = Math.max(0, prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id));
      const sy = slotY(prevIdx);
      const pText = step.pane;
      const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const expBeg = 0.15;
      const expDur = 0.45;
      const innerExpr = renderPaneText(0, 0, pText, 0, pText.length, step.expr, P, scenario, step.activeFrameId, baseSize);
      out += `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(suspW)}" height="${SUSP_H}" rx="8" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", sy, activePaneY, expDur, expBeg) + animateAttr("width", suspW, rightW, expDur, expBeg) + animateAttr("height", SUSP_H, ACTIVE_PANE_H, expDur, expBeg) + `<animate attributeName="opacity" from="0.95" to="0" dur="0.35s" begin="${expBeg}s" ${EASE} fill="freeze"/></rect><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(suspW - 7)}" height="${SUSP_H - 7}" rx="5" fill="${P.pane}">` + animateAttr("x", rightX + 3.5, rightX, expDur, expBeg) + animateAttr("y", sy + 3.5, activePaneY, expDur, expBeg) + animateAttr("width", suspW - 7, rightW, expDur, expBeg) + animateAttr("height", SUSP_H - 7, ACTIVE_PANE_H, expDur, expBeg) + `</rect><g transform="translate(${round(smallTx)} ${round(smallTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})"><animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${expDur}s" begin="${expBeg}s" ${EASE} fill="freeze"/>` + innerExpr + `</g></g>`;
    } else {
      let pMarkup = rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 8);
      pMarkup += exprBg(tx, ty, step.expr, P, paneSize);
      if (animate && op && prev && (op.kind === "read" || op.kind === "addr" || op.kind === "eval" || op.kind === "return_eval")) {
        const before = prev.pane;
        const [s, e] = op.span;
        const newText = op.value;
        const at = op.kind === "eval" ? 0.55 : T.prepare + T.travel;
        const sx = tx + s * paneChar;
        const dx = (newText.length - (e - s)) * paneChar;
        const markColor = op.kind === "read" && op.garbage ? P.error : op.kind === "eval" ? P.fg : P.read;
        const markFill = op.kind === "eval" ? P.derefFill : P.readFill;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}${markBox(sx, ty, (e - s) * paneChar, markColor, markFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
        const oldPart = scaleAbout(
          renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize),
          sx + (e - s) * paneChar / 2,
          ty - 10,
          1,
          0.4,
          at - 0.2,
          0.2
        );
        const newPart = scaleAbout(
          renderPaneText(sx, ty, step.pane, s, s + newText.length, step.expr, P, scenario, step.activeFrameId, paneSize),
          sx + newText.length * paneChar / 2,
          ty - 10,
          0.4,
          1,
          at,
          0.25
        );
        pMarkup += `<g>${hide(at)}${oldPart}</g>`;
        pMarkup += `<g opacity="0">${show(at)}${newPart}</g>`;
        pMarkup += glide(
          renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
          dx,
          at + 0.05,
          0.28
        );
      } else if (animate && op && prev && (op.kind === "alias" || op.kind === "deref")) {
        const before = prev.pane;
        const [s, e] = op.span;
        const at = T.prepare + T.follow;
        const sx = tx + s * paneChar;
        const dx = (op.replacement.length - (e - s)) * paneChar;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}${markBox(sx, ty, (e - s) * paneChar, P.fg, P.derefFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
        pMarkup += `<g>${hide(at)}${renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
        pMarkup += `<g opacity="0">${show(at)}${renderPaneText(sx, ty, step.pane, s, s + op.replacement.length, step.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
        pMarkup += glide(
          renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
          dx,
          at + 0.05,
          0.28
        );
      } else if (animate && (op == null ? void 0 : op.kind) === "write") {
        const [s, e] = op.span;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.15, 0.08)}${fade(1, 0, 0.25, T.prepare + T.travel)}${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
      } else if (animate && (op == null ? void 0 : op.kind) === "pass_arg") {
        const [s, e] = op.arg.fromSpan;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.15, 0.08)}${fade(1, 0, 0.25, T.prepare + T.travel)}${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
      } else {
        pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
      }
      if (animate && (op == null ? void 0 : op.kind) === "enter") {
        out += `<g opacity="0">${fade(0, 1, 0.35, 0.28)}${pMarkup}</g>`;
      } else if (animate && (op == null ? void 0 : op.kind) === "copy") {
        out += `<g opacity="0">${fade(0, 1, 0.3, T.copyBegin)}${pMarkup}</g>`;
      } else {
        out += pMarkup;
      }
    }
    if (animate && op) {
      const flightTy = ty - 10;
      const spanCx = (sp) => tx + (sp[0] + sp[1]) / 2 * paneChar;
      const p = (...vals) => vals.map(round).join(" ");
      const midY = frameTopY + frameH + 14;
      if (op.kind === "read" || op.kind === "return_eval" && op.readSlotId) {
        const sid = op.kind === "read" ? op.slotId : op.readSlotId;
        const cell = slotCell(sid);
        if (cell) {
          const sx = cell.x + cell.w / 2;
          const sy = cell.y + cell.h / 2;
          const dx = spanCx(op.span);
          const col = op.kind === "read" && op.garbage ? P.error : P.read;
          out += flyingPill(
            op.value,
            col,
            `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, flightTy)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneSize
          );
        }
      } else if (op.kind === "addr") {
        const cell = slotCell(op.slotId);
        if (cell) {
          const sx = cell.x + 16;
          const sy = cell.y - 10;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx - 20, midY)}, ${p(dx, midY)}, ${p(dx, flightTy)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneSize
          );
        }
      } else if (op.kind === "write") {
        const cell = slotCell(op.slotId);
        if (cell) {
          const sx = spanCx(op.span);
          const ex = cell.x + cell.w / 2;
          const ey = cell.y + cell.h / 2;
          out += flyingPill(
            op.value,
            P.write,
            `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneSize
          );
        }
      } else if (op.kind === "pass_arg" && op.arg.kind !== "ref") {
        const dest = slotCell(op.arg.paramId);
        if (dest) {
          const sx = spanCx(op.arg.fromSpan);
          const ex = dest.x + dest.w / 2;
          const ey = dest.y + dest.h / 2;
          out += flyingPill(
            op.arg.value,
            P.write,
            `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneSize
          );
        }
      }
    }
    return {
      width,
      height,
      codeX,
      codeW,
      lineYs: codeRendered.lineYs,
      svg: out,
      tooltips
    };
  }
  class ProtoPlayer {
    constructor(host, scenario, spacing, initialIndex = 0) {
      __publicField(this, "host");
      __publicField(this, "scenario");
      __publicField(this, "spacing");
      __publicField(this, "index");
      __publicField(this, "elapsed", 0);
      __publicField(this, "duration", 0);
      __publicField(this, "rate", 1);
      __publicField(this, "instant", false);
      __publicField(this, "running", false);
      __publicField(this, "continuous", false);
      __publicField(this, "animated", false);
      __publicField(this, "frame", 0);
      __publicField(this, "last", 0);
      __publicField(this, "P");
      __publicField(this, "root");
      __publicField(this, "viewEl");
      __publicField(this, "svg");
      __publicField(this, "sceneG");
      __publicField(this, "linesG");
      __publicField(this, "tipEl");
      __publicField(this, "playBtn");
      __publicField(this, "scrub");
      __publicField(this, "countEl");
      __publicField(this, "captionEl");
      __publicField(this, "tooltips", {});
      this.host = host;
      this.scenario = scenario;
      this.spacing = spacing;
      this.index = Math.max(0, Math.min(scenario.steps.length - 1, initialIndex));
      this.build();
      this.readPalette();
      this.settle(this.index);
    }
    build() {
      const S = strings();
      const root = document.createElement("div");
      root.className = "cv-player not-content";
      root.tabIndex = 0;
      root.setAttribute("role", "group");
      root.setAttribute("aria-label", this.scenario.title);
      const button = (action, label, iconName, extra = "") => `<button type="button" class="cv-button${extra}" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(iconName)}<span class="cv-label">${esc(label)}</span></button>`;
      root.innerHTML = '<div class="cv-view"><svg class="cv-stage" role="group" xmlns="http://www.w3.org/2000/svg"><g class="cv-scene"></g><g class="cv-lines"></g></svg><div class="proto-tooltip" hidden role="tooltip"></div></div><div class="proto-caption" aria-live="polite"></div><div class="cv-controls"><div class="cv-transport">' + button("play", S.play, "play", " cv-primary") + button("back", S.back, "back") + button("next", S.next, "next") + button("replay", S.replay, "replay", " cv-icon-only") + `<select class="cv-speed" aria-label="${esc(S.speed)}" title="${esc(S.speed)}">` + [0.5, 1, 1.5, 2].map((v) => `<option value="${v}"${v === 1 ? " selected" : ""}>${v}×</option>`).join("") + `<option value="instant" title="${esc(S.instant)}">⚡</option></select>` + button("reset", S.reset, "reset", " cv-reset") + `</div><div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${this.scenario.steps.length - 1}" value="${this.index}" step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div>`;
      this.host.append(root);
      this.root = root;
      this.viewEl = root.querySelector(".cv-view");
      this.svg = root.querySelector(".cv-stage");
      this.sceneG = root.querySelector(".cv-scene");
      this.linesG = root.querySelector(".cv-lines");
      this.tipEl = root.querySelector(".proto-tooltip");
      this.playBtn = root.querySelector("[data-action=play]");
      this.scrub = root.querySelector(".cv-scrub");
      this.countEl = root.querySelector(".cv-count");
      this.captionEl = root.querySelector(".proto-caption");
      root.querySelector(".cv-transport").addEventListener("click", (ev) => {
        var _a;
        const btn = (_a = ev.target) == null ? void 0 : _a.closest("[data-action]");
        if (!(btn == null ? void 0 : btn.dataset.action)) return;
        switch (btn.dataset.action) {
          case "play":
            this.togglePlay();
            break;
          case "back":
            this.back();
            break;
          case "next":
            this.next();
            break;
          case "replay":
            this.replay();
            break;
          case "reset":
            this.reset();
            break;
        }
      });
      const speedSel = root.querySelector(".cv-speed");
      speedSel.addEventListener("change", () => {
        if (speedSel.value === "instant") {
          this.instant = true;
          if (this.animated) this.settle(this.index);
        } else {
          this.instant = false;
          this.rate = Number(speedSel.value) || 1;
        }
      });
      this.scrub.addEventListener("input", () => {
        const target = Number(this.scrub.value);
        this.stop();
        this.settle(target);
      });
      this.svg.addEventListener("click", (ev) => {
        var _a;
        const el = (_a = ev.target) == null ? void 0 : _a.closest("[data-line]");
        if ((el == null ? void 0 : el.dataset.line) !== void 0) {
          this.jumpToLine(Number(el.dataset.line));
        }
      });
      const showFor = (target) => {
        const hit = target == null ? void 0 : target.closest("[data-tip-id]");
        const tipId = hit == null ? void 0 : hit.getAttribute("data-tip-id");
        if (!hit || !tipId || !this.tooltips[tipId]) {
          this.hideTooltip();
          return;
        }
        this.showTooltip(this.tooltips[tipId], hit);
      };
      this.svg.addEventListener("pointerover", (ev) => showFor(ev.target));
      this.svg.addEventListener("pointerout", (ev) => {
        const related = ev.relatedTarget;
        if (!(related == null ? void 0 : related.closest("[data-tip-id]"))) this.hideTooltip();
      });
      this.svg.addEventListener("focusin", (ev) => showFor(ev.target));
      this.svg.addEventListener("focusout", (ev) => {
        const related = ev.relatedTarget;
        if (!(related == null ? void 0 : related.closest("[data-tip-id]"))) this.hideTooltip();
      });
      root.addEventListener("keydown", (ev) => {
        const target = ev.target;
        if (!target || target.matches("input, select, textarea")) return;
        if (ev.key === "ArrowLeft") {
          ev.preventDefault();
          this.back();
        } else if (ev.key === "ArrowRight") {
          ev.preventDefault();
          this.next();
        } else if (ev.key === " " && !target.matches("button")) {
          ev.preventDefault();
          this.togglePlay();
        } else if (ev.key === "Home") {
          ev.preventDefault();
          this.reset();
        } else if (ev.key === "Escape") {
          this.hideTooltip();
        }
      });
    }
    showTooltip(data, anchor) {
      const rows = data.entries.map(
        (e) => `<div class="proto-tip-row"><span class="proto-tip-range">${esc(e.range)}</span><strong class="proto-tip-lbl">${esc(e.label)}</strong><span class="proto-tip-det">${esc(e.detail)}</span></div>`
      ).join("");
      const foot = data.footnote ? `<div class="proto-tip-foot">${esc(data.footnote)}</div>` : "";
      this.tipEl.innerHTML = `<div class="proto-tip-title">${esc(data.title)}</div>${rows}${foot}`;
      this.tipEl.hidden = false;
      const viewRect = this.viewEl.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const tipW = this.tipEl.offsetWidth;
      const tipH = this.tipEl.offsetHeight;
      let left = anchorRect.left - viewRect.left + anchorRect.width / 2 - tipW / 2;
      left = Math.max(10, Math.min(viewRect.width - tipW - 10, left));
      let top = anchorRect.bottom - viewRect.top + 10;
      if (top + tipH > viewRect.height - 8) {
        top = Math.max(8, anchorRect.top - viewRect.top - tipH - 10);
      }
      this.tipEl.style.left = `${Math.round(left)}px`;
      this.tipEl.style.top = `${Math.round(top)}px`;
    }
    hideTooltip() {
      this.tipEl.hidden = true;
    }
    readPalette() {
      this.root.dataset.cvTheme = themeName();
      const style = getComputedStyle(this.root);
      const read = (name) => style.getPropertyValue("--cv-" + name).trim();
      const P = { outputLabel: strings().output };
      for (const name of PALETTE) {
        const camel = name.replace(/-(\w)/g, (_, ch) => ch.toUpperCase());
        P[camel] = read(name) || "#808080";
      }
      P.vars = Array.from({ length: VARIABLE_COLOURS }, (_, i) => read("var-" + i) || "#808080");
      P.fields = Array.from({ length: FIELD_COLOURS }, (_, i) => read("field-" + i) || "#808080");
      P.types = Array.from({ length: TYPE_COLOURS }, (_, i) => read("type-" + i) || "#808080");
      this.P = P;
    }
    setSpacing(spacing) {
      this.spacing = spacing;
      this.render(this.animated);
      if (this.animated) this.seek(this.elapsed);
    }
    refreshTheme() {
      this.readPalette();
      this.render(this.animated);
      if (this.animated) this.seek(this.elapsed);
    }
    render(animate) {
      this.hideTooltip();
      const res = renderUnified({
        scenario: this.scenario,
        stepIndex: this.index,
        P: this.P,
        animate,
        spacing: this.spacing
      });
      this.animated = animate;
      this.tooltips = res.tooltips;
      this.svg.setAttribute("viewBox", `0 0 ${Math.ceil(res.width)} ${Math.ceil(res.height)}`);
      this.svg.style.maxWidth = `min(100%, ${Math.ceil(res.width * 0.72)}px)`;
      this.sceneG.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + res.svg;
      this.linesG.innerHTML = res.lineYs.map(
        (ly, i) => `<rect class="cv-line" data-line="${i}" x="${res.codeX + 10}" y="${ly - 32}" width="${res.codeW - 20}" height="46" rx="6"/>`
      ).join("");
      this.finishPaths();
      this.seek(0);
      this.syncControls();
    }
    finishPaths() {
      for (const path of this.sceneG.querySelectorAll(
        "[data-grow],[data-follow]"
      )) {
        const length = path.getTotalLength();
        const grow = path.dataset.grow !== void 0;
        const begin = Number(grow ? path.dataset.grow : path.dataset.follow);
        const dur = grow ? 0.52 : T.follow;
        path.setAttribute("stroke-dasharray", `${length} ${length}`);
        path.setAttribute("stroke-dashoffset", String(length));
        const add = (attrs) => {
          const anim = document.createElementNS(this.svg.namespaceURI, "animate");
          for (const [k, v] of Object.entries(attrs)) anim.setAttribute(k, String(v));
          path.append(anim);
        };
        add({
          attributeName: "stroke-dashoffset",
          from: length,
          to: 0,
          begin: `${begin}s`,
          dur: `${dur}s`,
          calcMode: "spline",
          keyTimes: "0;1",
          keySplines: "0.4 0 0.2 1",
          fill: "freeze"
        });
        if (!grow) {
          add({
            attributeName: "opacity",
            from: 1,
            to: 0,
            begin: `${begin + dur + 0.25}s`,
            dur: "0.4s",
            fill: "freeze"
          });
        }
      }
    }
    seek(sec) {
      try {
        this.svg.pauseAnimations();
        this.svg.setCurrentTime(sec);
      } catch {
      }
    }
    syncControls() {
      const last = this.scenario.steps.length - 1;
      const S = strings();
      const iconEl = this.playBtn.querySelector(".cv-icon");
      if (iconEl) iconEl.outerHTML = icon(this.running ? "pause" : "play");
      const lbl = this.playBtn.querySelector(".cv-label");
      if (lbl) lbl.textContent = this.running ? S.pause : S.play;
      this.root.querySelector("[data-action=back]").disabled = this.index === 0;
      this.root.querySelector("[data-action=next]").disabled = this.index === last;
      this.scrub.value = String(this.index);
      this.countEl.textContent = `${this.index + 1} / ${last + 1}`;
      this.captionEl.textContent = this.scenario.steps[this.index].caption;
    }
    settle(idx) {
      this.index = Math.max(0, Math.min(this.scenario.steps.length - 1, idx));
      this.elapsed = 0;
      this.duration = 0;
      this.render(false);
    }
    playStep(idx, continuous) {
      this.stop();
      this.index = Math.max(0, Math.min(this.scenario.steps.length - 1, idx));
      if (this.instant) {
        this.render(false);
        if (continuous && this.index < this.scenario.steps.length - 1) {
          this.running = true;
          this.continuous = true;
          this.duration = T.instantHold;
          this.elapsed = 0;
          this.syncControls();
          this.startLoop();
        }
        return;
      }
      this.render(true);
      this.running = true;
      this.continuous = continuous;
      this.elapsed = 0;
      this.duration = stepDuration(this.scenario.steps[this.index]);
      this.syncControls();
      this.startLoop();
    }
    startLoop() {
      this.last = performance.now();
      const tick = (now) => {
        if (!this.running) return;
        const dt = Math.min(0.1, (now - this.last) / 1e3) * this.rate;
        this.last = now;
        this.elapsed += dt;
        if (this.animated) this.seek(Math.min(this.elapsed, this.duration));
        if (this.elapsed >= this.duration) {
          if (this.continuous && this.index < this.scenario.steps.length - 1) {
            this.playStep(this.index + 1, true);
            return;
          }
          this.stop();
          return;
        }
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }
    stop() {
      this.running = false;
      this.continuous = false;
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.syncControls();
    }
    togglePlay() {
      if (this.running) {
        this.stop();
        return;
      }
      const nextIdx = this.index >= this.scenario.steps.length - 1 ? 0 : this.index + 1;
      this.playStep(nextIdx, true);
    }
    next() {
      if (this.index < this.scenario.steps.length - 1) this.playStep(this.index + 1, false);
    }
    back() {
      if (this.index > 0) {
        this.stop();
        this.settle(this.index - 1);
      }
    }
    replay() {
      this.playStep(this.index, false);
    }
    reset() {
      this.stop();
      this.settle(0);
    }
    jumpToLine(line) {
      const idx = this.scenario.steps.findIndex((s, i) => i > this.index && s.line === line);
      const target = idx >= 0 ? idx : this.scenario.steps.findIndex((s) => s.line === line);
      if (target >= 0) {
        this.stop();
        this.settle(target);
      }
    }
  }
  function parseSpacing() {
    const raw = new URLSearchParams(location.search).get("spacing");
    return raw === "original" ? "original" : "flush";
  }
  const sectionsEl = document.getElementById("sections");
  const spacingBtn = document.getElementById("spacing");
  const themeBtn = document.getElementById("theme");
  let spacingMode = parseSpacing();
  const players = [];
  for (const sc of SCENARIOS) {
    const sec = document.createElement("section");
    sec.className = "scenario";
    const h2 = document.createElement("h2");
    h2.textContent = sc.title;
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = sc.note;
    const box = document.createElement("div");
    box.className = "course-visualization";
    sec.append(h2, note, box);
    sectionsEl.append(sec);
    players.push(new ProtoPlayer(box, sc, spacingMode, 0));
  }
  function syncSpacingBtn() {
    spacingBtn.textContent = spacingMode === "flush" ? "cells: flush (inset)" : "cells: original GAP (10.5)";
  }
  syncSpacingBtn();
  spacingBtn.addEventListener("click", () => {
    spacingMode = spacingMode === "flush" ? "original" : "flush";
    const url = new URL(location.href);
    url.searchParams.set("spacing", spacingMode);
    history.replaceState(null, "", url);
    syncSpacingBtn();
    for (const p of players) p.setSpacing(spacingMode);
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    for (const p of players) p.refreshTheme();
  });
})();
