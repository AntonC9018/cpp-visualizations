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
  const MAX_SCALE = 0.6;
  const DIM = 0.5;
  const T = {
    prepare: 0.55,
    travel: 1.1,
    settle: 0.6,
    follow: 0.9,
    writeHold: 0.8,
    copyTravel: 1,
    evaluate: 0.6,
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
  function initSlots(order) {
    const s = {};
    for (const id of order) s[id] = { state: "unused", value: null };
    return s;
  }
  function stdSliver(id, beforeDepth, startAddress, callerName, returnLineNum) {
    return {
      id,
      beforeDepth,
      startAddress,
      size: 16,
      entries: [
        { range: `${startAddress}–${startAddress + 7}`, label: "saved bp" },
        { range: `${startAddress + 8}–${startAddress + 15}`, label: `return address (${callerName}:${returnLineNum})` }
      ]
    };
  }
  function mainReturnStep(zone, frames, slots) {
    return {
      line: zone.closeBraceLine,
      activeFrameId: "main",
      frames,
      slots,
      pane: "return 0;  /* implicit */",
      expr: [0, 9],
      implicitReturn: zone,
      op: { kind: "implicit_return", frameId: "main", afterLine: zone.afterLine, closeBraceLine: zone.closeBraceLine, codeText: "return 0;" },
      caption: "End of main: implicit `return 0;` pops into view (also clickable between the last statement and `}`)."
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
    const mainZone = { frameId: "main", afterLine: 7, closeBraceLine: 8, codeText: "return 0;" };
    const mainOnly = [{ id: "main", depth: 0, fnName: "main", headerLine: 4, status: "active", phase: "full" }];
    const callPane = "int s = add(1, 6)";
    const callSpan = spanOf(callPane, "add(1, 6)");
    const withAddParams = [
      { id: "main", depth: 0, fnName: "main", headerLine: 4, status: "active", phase: "full" },
      { id: "add", depth: 1, fnName: "add", headerLine: 0, status: "active", phase: "params" }
    ];
    const pushedBeforeAdd = [
      { id: "main", depth: 0, fnName: "main", headerLine: 4, status: "paused", phase: "full", pausedLine: 7, pausedPane: callPane, callSpan },
      { id: "add", depth: 1, fnName: "add", headerLine: 0, status: "active", phase: "params" }
    ];
    const inAdd = [
      { id: "main", depth: 0, fnName: "main", headerLine: 4, status: "paused", phase: "full", pausedLine: 7, pausedPane: callPane, callSpan },
      { id: "add", depth: 1, fnName: "add", headerLine: 0, status: "active", phase: "full" }
    ];
    const addDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 4, status: "active", phase: "full" },
      { id: "add", depth: 1, fnName: "add", headerLine: 0, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.x": { state: "live", value: "1" } });
    const s1 = cloneSlots(s0, { "main.y": { state: "live", value: "6" } });
    const s5 = cloneSlots(s1, { "add.a": { state: "live", value: "1" } });
    const s6 = cloneSlots(s5, { "add.b": { state: "live", value: "6" } });
    const s10 = cloneSlots(s6, { "add.sum": { state: "live", value: "7" } });
    const s13 = cloneSlots(s10, {
      "add.a": { state: "dead", value: "1" },
      "add.b": { state: "dead", value: "6" },
      "add.sum": { state: "dead", value: "7" }
    });
    const s14 = cloneSlots(s13, { "main.s": { state: "live", value: "7" } });
    const steps = [
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "int x = 1",
        expr: spanOf("int x = 1", "1"),
        op: { kind: "write", slotId: "main.x", value: "1", span: spanOf("int x = 1", "1"), destSpan: spanOf("int x = 1", "x") },
        caption: "Only main’s frame exists at startup (all locals x, y, s allocated together, dimmed until written)."
      },
      {
        line: 6,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s1,
        pane: "int y = 6",
        expr: spanOf("int y = 6", "6"),
        op: { kind: "write", slotId: "main.y", value: "6", span: spanOf("int y = 6", "6"), destSpan: spanOf("int y = 6", "y") },
        caption: "main writes 6 into y."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s1,
        pane: "int s = add(x, y)",
        expr: spanOf("int s = add(x, y)", "add(x, y)"),
        op: { kind: "copy" },
        caption: "Evaluate call expression add(x, y)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s1,
        pane: "int s = add(1, y)",
        expr: spanOf("int s = add(1, y)", "add(1, y)"),
        op: { kind: "read", slotId: "main.x", value: "1", span: spanOf("int s = add(x, y)", "x") },
        caption: "Evaluate first argument: x → 1."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s1,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.y", value: "6", span: spanOf("int s = add(1, y)", "y") },
        caption: "Evaluate second argument: y → 6."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: withAddParams,
        slots: s1,
        pane: callPane,
        expr: callSpan,
        op: { kind: "alloc_params", frameId: "add", callerFrameId: "main" },
        caption: "Allocate add’s parameter slots a and b (beam mode links header declarations to memory)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: withAddParams,
        slots: s5,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "add", arg: { destId: "add.a", value: "1", fromSpan: spanOf(callPane, "1"), kind: "val" } },
        caption: "Argument 1 flies from the pane into parameter a."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: withAddParams,
        slots: s6,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "add", arg: { destId: "add.b", value: "6", fromSpan: spanOf(callPane, "6"), kind: "val" } },
        caption: "Argument 6 flies from the pane into parameter b."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: pushedBeforeAdd,
        slots: s6,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan },
        caption: "Push main’s execution pane onto the suspended stack (shrinks with striped borders & dimmed tether)."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: inAdd,
        slots: s6,
        pane: "int sum = a + b",
        expr: spanOf("int sum = a + b", "a + b"),
        op: { kind: "enter", frameId: "add", callerFrameId: "main", callSpan, enlarges: true },
        caption: "Jump to add: local sum allocates (enlarging add’s frame) and line 2 slides into the pane."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: inAdd,
        slots: s6,
        pane: "int sum = 1 + b",
        expr: spanOf("int sum = 1 + b", "1 + b"),
        op: { kind: "read", slotId: "add.a", value: "1", span: spanOf("int sum = a + b", "a") },
        caption: "Read parameter a → 1."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: inAdd,
        slots: s6,
        pane: "int sum = 1 + 6",
        expr: spanOf("int sum = 1 + 6", "1 + 6"),
        op: { kind: "read", slotId: "add.b", value: "6", span: spanOf("int sum = 1 + b", "b") },
        caption: "Read parameter b → 6."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: inAdd,
        slots: s6,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "eval", value: "7", span: spanOf("int sum = 1 + 6", "1 + 6") },
        caption: "Evaluate 1 + 6 → 7."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: inAdd,
        slots: s10,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "write", slotId: "add.sum", value: "7", span: spanOf("int sum = 7", "7"), destSpan: spanOf("int sum = 7", "sum") },
        caption: "Store 7 into add’s local sum."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: inAdd,
        slots: s10,
        pane: "return sum",
        expr: spanOf("return sum", "sum"),
        op: { kind: "copy" },
        caption: "Move to return sum."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: inAdd,
        slots: s10,
        pane: "return 7",
        expr: spanOf("return 7", "7"),
        op: { kind: "return_eval", frameId: "add", value: "7", span: spanOf("return sum", "sum"), readSlotId: "add.sum" },
        caption: "Evaluate return expression: sum → 7."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: addDead,
        slots: s13,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "return_sub", frameId: "add", callerFrameId: "main", value: "7", callSpan },
        caption: "Return 7 replaces add(1, 6) and tears down add’s variables together in one animation."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: addDead,
        slots: s14,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "write", slotId: "main.s", value: "7", span: spanOf("int s = 7", "7"), destSpan: spanOf("int s = 7", "s") },
        caption: "Store 7 into main’s s."
      },
      mainReturnStep(mainZone, addDead, s14)
    ];
    return {
      id: "add",
      title: "1. Value parameters & return value",
      note: "Beam param allocation, separate push-pane and jump-enter steps, combined return + teardown, and implicit `return 0;` in `main`.",
      source,
      lineScopes,
      implicitReturnZones: [mainZone],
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
    const bumpZone = { frameId: "bump", afterLine: 1, closeBraceLine: 2, codeText: "return;" };
    const mainZone = { frameId: "main", afterLine: 5, closeBraceLine: 6, codeText: "return 0;" };
    const mainOnly = [{ id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" }];
    const callPane = "bump(5)";
    const callSpan = [0, callPane.length];
    const withBump = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "bump", depth: 1, fnName: "bump", headerLine: 0, status: "active", phase: "params" }
    ];
    const pushedBeforeBump = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "bump", depth: 1, fnName: "bump", headerLine: 0, status: "active", phase: "params" }
    ];
    const inBump = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "bump", depth: 1, fnName: "bump", headerLine: 0, status: "active", phase: "full" }
    ];
    const bumpDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "bump", depth: 1, fnName: "bump", headerLine: 0, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "5" } });
    const s3 = cloneSlots(s0, { "bump.a": { state: "live", value: "5" } });
    const s7 = cloneSlots(s3, { "bump.a": { state: "live", value: "6" } });
    const s8 = cloneSlots(s7, { "bump.a": { state: "dead", value: "6" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "int a = 5",
        expr: spanOf("int a = 5", "5"),
        op: { kind: "write", slotId: "main.a", value: "5", span: spanOf("int a = 5", "5"), destSpan: spanOf("int a = 5", "a") },
        caption: "main writes 5 into its own a (address 64)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "bump(a)",
        expr: [0, 7],
        op: { kind: "copy" },
        caption: "Prepare call bump(a)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.a", value: "5", span: spanOf("bump(a)", "a") },
        caption: "Read argument: main’s a → 5."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withBump,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "alloc_params", frameId: "bump", callerFrameId: "main" },
        caption: "Allocate bump’s parameter a (address 84)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withBump,
        slots: s3,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "bump", arg: { destId: "bump.a", value: "5", fromSpan: spanOf(callPane, "5"), kind: "val" } },
        caption: "5 flies into bump’s separate parameter a."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: pushedBeforeBump,
        slots: s3,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: inBump,
        slots: s3,
        pane: "a = a + 1",
        expr: spanOf("a = a + 1", "a + 1"),
        op: { kind: "enter", frameId: "bump", callerFrameId: "main", callSpan, enlarges: false },
        caption: "Jump to bump: a = a + 1 operates on address 84, not main’s address 64."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: inBump,
        slots: s3,
        pane: "a = 5 + 1",
        expr: spanOf("a = 5 + 1", "5 + 1"),
        op: { kind: "read", slotId: "bump.a", value: "5", span: spanOf("a = a + 1", "a", 3) },
        caption: "Read bump’s a → 5."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: inBump,
        slots: s3,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "eval", value: "6", span: spanOf("a = 5 + 1", "5 + 1") },
        caption: "Evaluate 5 + 1 → 6."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: inBump,
        slots: s7,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "write", slotId: "bump.a", value: "6", span: spanOf("a = 6", "6"), destSpan: [0, 1] },
        caption: "Write 6 into bump’s a; main’s a stays 5."
      },
      {
        line: 2,
        activeFrameId: "bump",
        frames: inBump,
        slots: s7,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: bumpZone,
        op: { kind: "implicit_return", frameId: "bump", afterLine: 1, closeBraceLine: 2, codeText: "return;" },
        caption: "End of void function: implicit `return;` pops into view (clickable between line 2 and `}`)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: bumpDead,
        slots: s8,
        pane: callPane,
        op: { kind: "teardown", frameId: "bump", callerFrameId: "main" },
        caption: "Return to main and tear down bump’s variables together (main’s a stays 5)."
      },
      mainReturnStep(mainZone, bumpDead, s8)
    ];
    return {
      id: "bump",
      title: "2. Void function & shadowed name (implicit returns)",
      note: "Implicit `return;` at the end of `bump` and implicit `return 0;` at the end of `main` — both clickable before `}`.",
      source,
      lineScopes,
      implicitReturnZones: [bumpZone, mainZone],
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
    const resetZone = { frameId: "reset", afterLine: 1, closeBraceLine: 2, codeText: "return;" };
    const mainZone = { frameId: "main", afterLine: 5, closeBraceLine: 6, codeText: "return 0;" };
    const mainOnly = [{ id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" }];
    const callPane = "reset(apples)";
    const callSpan = [0, callPane.length];
    const withReset = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "reset", depth: 1, fnName: "reset", headerLine: 0, status: "active", phase: "params" }
    ];
    const pushedBeforeReset = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "reset", depth: 1, fnName: "reset", headerLine: 0, status: "active", phase: "params" }
    ];
    const inReset = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "reset", depth: 1, fnName: "reset", headerLine: 0, status: "active", phase: "full" }
    ];
    const resetDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "reset", depth: 1, fnName: "reset", headerLine: 0, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.apples": { state: "live", value: "5" } });
    const s2 = cloneSlots(s0, { "reset.amount": { state: "live", value: "64", targetId: "main.apples" } });
    const s5 = cloneSlots(s2, { "main.apples": { state: "live", value: "0" } });
    const s6 = cloneSlots(s5, { "reset.amount": { state: "dead", value: "64", targetId: "main.apples" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "int apples = 5",
        expr: spanOf("int apples = 5", "5"),
        op: { kind: "write", slotId: "main.apples", value: "5", span: spanOf("int apples = 5", "5"), destSpan: spanOf("int apples = 5", "apples") },
        caption: "main initializes apples = 5 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "copy" },
        caption: "Prepare call reset(apples)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withReset,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "alloc_params", frameId: "reset", callerFrameId: "main" },
        caption: "Allocate reset’s reference parameter amount (address 84)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withReset,
        slots: s2,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "reset", arg: { destId: "reset.amount", value: "64", fromSpan: spanOf(callPane, "apples"), kind: "ref", targetSlotId: "main.apples" } },
        caption: "Bind amount: stores address 64 in a dashed cell with a dashed arrow to main’s apples."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: pushedBeforeReset,
        slots: s2,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: inReset,
        slots: s2,
        pane: "amount = 0",
        expr: spanOf("amount = 0", "amount"),
        op: { kind: "enter", frameId: "reset", callerFrameId: "main", callSpan, enlarges: false },
        caption: "Jump to reset: amount = 0."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: inReset,
        slots: s2,
        pane: "apples = 0",
        expr: spanOf("apples = 0", "0"),
        op: { kind: "alias", refSlotId: "reset.amount", targetSlotId: "main.apples", span: spanOf("amount = 0", "amount"), replacement: "apples" },
        caption: "Follow reference amount (address 64) → main’s apples."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: inReset,
        slots: s5,
        pane: "apples = 0",
        expr: spanOf("apples = 0", "0"),
        op: { kind: "write", slotId: "main.apples", value: "0", span: spanOf("apples = 0", "0"), destSpan: spanOf("apples = 0", "apples"), viaRefId: "reset.amount" },
        caption: "Write 0 directly into main’s apples (address 64)."
      },
      {
        line: 2,
        activeFrameId: "reset",
        frames: inReset,
        slots: s5,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: resetZone,
        op: { kind: "implicit_return", frameId: "reset", afterLine: 1, closeBraceLine: 2, codeText: "return;" },
        caption: "Implicit `return;` at the end of void function reset."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: resetDead,
        slots: s6,
        pane: callPane,
        op: { kind: "teardown", frameId: "reset", callerFrameId: "main" },
        caption: "Return to main and tear down reset together; main’s apples keeps 0."
      },
      mainReturnStep(mainZone, resetDead, s6)
    ];
    return {
      id: "ref",
      title: "3. Reference parameter (int&)",
      note: "Real 8-byte dashed cell holding target address `64` + dashed tangent-aligned arrow.",
      source,
      lineScopes,
      implicitReturnZones: [resetZone, mainZone],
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
    const setZone = { frameId: "setOne", afterLine: 1, closeBraceLine: 2, codeText: "return;" };
    const mainZone = { frameId: "main", afterLine: 5, closeBraceLine: 6, codeText: "return 0;" };
    const mainOnly = [{ id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" }];
    const callPane = "setOne(64)";
    const callSpan = [0, callPane.length];
    const withSet = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "setOne", depth: 1, fnName: "setOne", headerLine: 0, status: "active", phase: "params" }
    ];
    const pushedBeforeSet = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "setOne", depth: 1, fnName: "setOne", headerLine: 0, status: "active", phase: "params" }
    ];
    const inSet = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "paused", phase: "full", pausedLine: 5, pausedPane: callPane, callSpan },
      { id: "setOne", depth: 1, fnName: "setOne", headerLine: 0, status: "active", phase: "full" }
    ];
    const setDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 3, status: "active", phase: "full" },
      { id: "setOne", depth: 1, fnName: "setOne", headerLine: 0, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "2" } });
    const s3 = cloneSlots(s0, { "setOne.p": { state: "live", value: "64", targetId: "main.a" } });
    const s6 = cloneSlots(s3, { "main.a": { state: "live", value: "1" } });
    const s7 = cloneSlots(s6, { "setOne.p": { state: "dead", value: "64", targetId: "main.a" } });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "int a = 2",
        expr: spanOf("int a = 2", "2"),
        op: { kind: "write", slotId: "main.a", value: "2", span: spanOf("int a = 2", "2"), destSpan: spanOf("int a = 2", "a") },
        caption: "main initializes a = 2 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "setOne(&a)",
        expr: spanOf("setOne(&a)", "&a"),
        op: { kind: "copy" },
        caption: "Evaluate argument &a."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "addr", slotId: "main.a", value: "64", span: spanOf("setOne(&a)", "&a") },
        caption: "&a yields address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withSet,
        slots: s0,
        pane: callPane,
        expr: callSpan,
        op: { kind: "alloc_params", frameId: "setOne", callerFrameId: "main" },
        caption: "Allocate setOne’s pointer parameter p (address 84)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: withSet,
        slots: s3,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "setOne", arg: { destId: "setOne.p", value: "64", fromSpan: spanOf(callPane, "64"), kind: "ptr", targetSlotId: "main.a" } },
        caption: "64 flies into solid 8-byte pointer cell p with a solid arrow to main’s a."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: pushedBeforeSet,
        slots: s3,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: inSet,
        slots: s3,
        pane: "*p = 1",
        expr: spanOf("*p = 1", "*p"),
        op: { kind: "enter", frameId: "setOne", callerFrameId: "main", callSpan, enlarges: false },
        caption: "Jump to setOne: *p = 1."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: inSet,
        slots: s3,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: { kind: "deref", ptrSlotId: "setOne.p", targetSlotId: "main.a", span: spanOf("*p = 1", "*p"), replacement: "a" },
        caption: "Dereference *p: follow address 64 to main’s a."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: inSet,
        slots: s6,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: { kind: "write", slotId: "main.a", value: "1", span: spanOf("a = 1", "1"), destSpan: [0, 1], viaPtrId: "setOne.p" },
        caption: "Write 1 into main’s a."
      },
      {
        line: 2,
        activeFrameId: "setOne",
        frames: inSet,
        slots: s6,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: setZone,
        op: { kind: "implicit_return", frameId: "setOne", afterLine: 1, closeBraceLine: 2, codeText: "return;" },
        caption: "Implicit `return;` at the end of void function setOne."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: setDead,
        slots: s7,
        pane: callPane,
        op: { kind: "teardown", frameId: "setOne", callerFrameId: "main" },
        caption: "Return to main and tear down setOne together; main’s a holds 1."
      },
      mainReturnStep(mainZone, setDead, s7)
    ];
    return {
      id: "ptr",
      title: "4. Pointer parameter (int*) — contrast with int&",
      note: "Solid cell + solid arrow for explicit `int* p` vs dashed cell + dashed arrow for `int& amount`.",
      source,
      lineScopes,
      implicitReturnZones: [setZone, mainZone],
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
    const mainZone = { frameId: "main", afterLine: 8, closeBraceLine: 9, codeText: "return 0;" };
    const mainCall = "int r = incDbl(3)";
    const mainCallSpan = spanOf(mainCall, "incDbl(3)");
    const incCall = "int d = dbl(4)";
    const incCallSpan = spanOf(incCall, "dbl(4)");
    const fMain = [{ id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" }];
    const fIncParams = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "active", phase: "params" }
    ];
    const fPushInc = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "active", phase: "params" }
    ];
    const fInInc = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "active", phase: "full" }
    ];
    const fDblParams = [
      ...fInInc,
      { id: "dbl", depth: 2, fnName: "dbl", headerLine: 0, status: "active", phase: "params" }
    ];
    const fPushDbl = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "paused", phase: "full", pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
      { id: "dbl", depth: 2, fnName: "dbl", headerLine: 0, status: "active", phase: "params" }
    ];
    const fInDbl = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "paused", phase: "full", pausedLine: 4, pausedPane: incCall, callSpan: incCallSpan },
      { id: "dbl", depth: 2, fnName: "dbl", headerLine: 0, status: "active", phase: "full" }
    ];
    const fDblDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 8, pausedPane: mainCall, callSpan: mainCallSpan },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "active", phase: "full" },
      { id: "dbl", depth: 2, fnName: "dbl", headerLine: 0, status: "dead", phase: "full" }
    ];
    const fIncDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" },
      { id: "incDbl", depth: 1, fnName: "incDbl", headerLine: 3, status: "dead", phase: "full" }
    ];
    const s0 = initSlots(slotOrder);
    const s2 = cloneSlots(s0, { "incDbl.n": { state: "live", value: "3" } });
    const s7 = cloneSlots(s2, { "dbl.k": { state: "live", value: "4" } });
    const s11 = cloneSlots(s7, { "dbl.k": { state: "dead", value: "4" } });
    const s12 = cloneSlots(s11, { "incDbl.d": { state: "live", value: "8" } });
    const s15 = cloneSlots(s12, {
      "incDbl.n": { state: "dead", value: "3" },
      "incDbl.d": { state: "dead", value: "8" }
    });
    const s16 = cloneSlots(s15, { "main.r": { state: "live", value: "8" } });
    const steps = [
      {
        line: 8,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: mainCall,
        expr: mainCallSpan,
        op: { kind: "copy" },
        caption: "main prepares call incDbl(3)."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fIncParams,
        slots: s0,
        pane: mainCall,
        expr: mainCallSpan,
        op: { kind: "alloc_params", frameId: "incDbl", callerFrameId: "main" },
        caption: "Allocate incDbl’s parameter n."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fIncParams,
        slots: s2,
        pane: mainCall,
        expr: mainCallSpan,
        op: { kind: "pass_arg", frameId: "incDbl", arg: { destId: "incDbl.n", value: "3", fromSpan: spanOf(mainCall, "3"), kind: "val" } },
        caption: "Argument 3 flies into incDbl’s parameter n."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fPushInc,
        slots: s2,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan: mainCallSpan },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s2,
        pane: "int d = dbl(n + 1)",
        expr: spanOf("int d = dbl(n + 1)", "n + 1"),
        op: { kind: "enter", frameId: "incDbl", callerFrameId: "main", callSpan: mainCallSpan, enlarges: true },
        caption: "Jump to incDbl: local d allocates and enlarges incDbl’s frame."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s2,
        pane: "int d = dbl(3 + 1)",
        expr: spanOf("int d = dbl(3 + 1)", "3 + 1"),
        op: { kind: "read", slotId: "incDbl.n", value: "3", span: spanOf("int d = dbl(n + 1)", "n", 8) },
        caption: "Read incDbl’s n → 3."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fInInc,
        slots: s2,
        pane: incCall,
        expr: incCallSpan,
        op: { kind: "eval", value: "4", span: spanOf("int d = dbl(3 + 1)", "3 + 1") },
        caption: "Evaluate 3 + 1 → 4."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblParams,
        slots: s2,
        pane: incCall,
        expr: incCallSpan,
        op: { kind: "alloc_params", frameId: "dbl", callerFrameId: "incDbl" },
        caption: "Allocate dbl’s parameter k (address 108)."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblParams,
        slots: s7,
        pane: incCall,
        expr: incCallSpan,
        op: { kind: "pass_arg", frameId: "dbl", arg: { destId: "dbl.k", value: "4", fromSpan: spanOf(incCall, "4"), kind: "val" } },
        caption: "Argument 4 flies into dbl’s parameter k."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fPushDbl,
        slots: s7,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "incDbl", callSpan: incCallSpan },
        caption: "Push incDbl’s execution pane onto the suspended stack (same width as main’s)."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s7,
        pane: "return k + k",
        expr: spanOf("return k + k", "k + k"),
        op: { kind: "enter", frameId: "dbl", callerFrameId: "incDbl", callSpan: incCallSpan, enlarges: false },
        caption: "Jump to dbl: three frames live; uniform-width suspended panes stack above `return k + k`."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s7,
        pane: "return 4 + 4",
        expr: spanOf("return 4 + 4", "4 + 4"),
        op: { kind: "read", slotId: "dbl.k", value: "4", span: spanOf("return k + k", "k") },
        caption: "Read dbl’s k → 4."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: fInDbl,
        slots: s7,
        pane: "return 8",
        expr: spanOf("return 8", "8"),
        op: { kind: "return_eval", frameId: "dbl", value: "8", span: spanOf("return 4 + 4", "4 + 4") },
        caption: "Evaluate 4 + 4 → 8."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s11,
        pane: "int d = 8",
        expr: spanOf("int d = 8", "8"),
        op: { kind: "return_sub", frameId: "dbl", callerFrameId: "incDbl", value: "8", callSpan: incCallSpan },
        caption: "8 replaces dbl(4), dbl tears down, and main’s pane glides smoothly down in sync."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s12,
        pane: "int d = 8",
        expr: spanOf("int d = 8", "8"),
        op: { kind: "write", slotId: "incDbl.d", value: "8", span: spanOf("int d = 8", "8"), destSpan: spanOf("int d = 8", "d") },
        caption: "Store 8 into incDbl’s local d."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s12,
        pane: "return d",
        expr: spanOf("return d", "d"),
        op: { kind: "copy" },
        caption: "Move to return d."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: fDblDead,
        slots: s12,
        pane: "return 8",
        expr: spanOf("return 8", "8"),
        op: { kind: "return_eval", frameId: "incDbl", value: "8", span: spanOf("return d", "d"), readSlotId: "incDbl.d" },
        caption: "Evaluate incDbl’s return d → 8."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fIncDead,
        slots: s15,
        pane: "int r = 8",
        expr: spanOf("int r = 8", "8"),
        op: { kind: "return_sub", frameId: "incDbl", callerFrameId: "main", value: "8", callSpan: mainCallSpan },
        caption: "8 replaces incDbl(3) and tears down incDbl together in one animation."
      },
      {
        line: 8,
        activeFrameId: "main",
        frames: fIncDead,
        slots: s16,
        pane: "int r = 8",
        expr: spanOf("int r = 8", "8"),
        op: { kind: "write", slotId: "main.r", value: "8", span: spanOf("int r = 8", "8"), destSpan: spanOf("int r = 8", "r") },
        caption: "Store 8 into main’s r."
      },
      mainReturnStep(mainZone, fIncDead, s16)
    ];
    return {
      id: "nested",
      title: "5. Nested calls (3 frames deep)",
      note: "Uniform-width suspended panes, separate push & enter steps, synchronized return drop, and implicit `return 0;` in `main`.",
      source,
      lineScopes,
      implicitReturnZones: [mainZone],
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
      "main.box": { id: "main.box", frameId: "main", name: "box", type: "Box", address: 72, size: 8, colorIdx: 2, fieldIds: ["main.box.tag", "main.box.val"], isParam: false },
      "tweak.b": { id: "tweak.b", frameId: "tweak", name: "b", type: "Box", address: 96, size: 8, colorIdx: 3, fieldIds: ["tweak.b.tag", "tweak.b.val"], isParam: true }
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
    const tweakZone = { frameId: "tweak", afterLine: 5, closeBraceLine: 6, codeText: "return;" };
    const mainZone = { frameId: "main", afterLine: 11, closeBraceLine: 12, codeText: "return 0;" };
    const mainOnly = [{ id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" }];
    const callPane = "tweak({'A', 7})";
    const callSpan = [0, callPane.length];
    const withTweak = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" },
      { id: "tweak", depth: 1, fnName: "tweak", headerLine: 4, status: "active", phase: "params" }
    ];
    const pushedBeforeTweak = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 11, pausedPane: callPane, callSpan },
      { id: "tweak", depth: 1, fnName: "tweak", headerLine: 4, status: "active", phase: "params" }
    ];
    const inTweak = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "paused", phase: "full", pausedLine: 11, pausedPane: callPane, callSpan },
      { id: "tweak", depth: 1, fnName: "tweak", headerLine: 4, status: "active", phase: "full" }
    ];
    const tweakDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 7, status: "active", phase: "full" },
      { id: "tweak", depth: 1, fnName: "tweak", headerLine: 4, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.n": { state: "live", value: "2" } });
    const s1 = cloneSlots(s0, { "main.m": { state: "live", value: "5" } });
    const s2 = cloneSlots(s1, { "main.box.tag": { state: "live", value: "'A'" }, "main.box.val": { state: "live", value: "7" } });
    const s6 = cloneSlots(s2, { "tweak.b.tag": { state: "live", value: "'A'" }, "tweak.b.val": { state: "live", value: "7" } });
    const s8 = cloneSlots(s6, { "tweak.b.val": { state: "live", value: "99" } });
    const s9 = cloneSlots(s8, { "tweak.b.tag": { state: "dead", value: "'A'" }, "tweak.b.val": { state: "dead", value: "99" } });
    const initPane = "Box box = {'A', 7}";
    const steps = [
      {
        line: 8,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s0,
        pane: "int n = 2",
        expr: spanOf("int n = 2", "2"),
        op: { kind: "write", slotId: "main.n", value: "2", span: spanOf("int n = 2", "2"), destSpan: spanOf("int n = 2", "n") },
        caption: "main writes 2 into n."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s1,
        pane: "int m = 5",
        expr: spanOf("int m = 5", "5"),
        op: { kind: "write", slotId: "main.m", value: "5", span: spanOf("int m = 5", "5"), destSpan: spanOf("int m = 5", "m") },
        caption: "m sits flush against n; struct `box` breaks the pairing for its rounded frame."
      },
      {
        line: 10,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s2,
        pane: initPane,
        expr: spanOf(initPane, "{'A', 7}"),
        op: { kind: "write", slotId: "main.box", value: "{'A', 7}", span: spanOf(initPane, "{'A', 7}"), destSpan: spanOf(initPane, "box"), isStruct: true },
        caption: "Initialize box = {'A', 7} as a single value in one step."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s2,
        pane: "tweak(box)",
        expr: spanOf("tweak(box)", "box"),
        op: { kind: "copy" },
        caption: "Prepare call tweak(box)."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: mainOnly,
        slots: s2,
        pane: callPane,
        expr: callSpan,
        op: { kind: "read", slotId: "main.box", value: "{'A', 7}", span: spanOf("tweak(box)", "box"), isStruct: true },
        caption: "Read struct box → {'A', 7}."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: withTweak,
        slots: s2,
        pane: callPane,
        expr: callSpan,
        op: { kind: "alloc_params", frameId: "tweak", callerFrameId: "main" },
        caption: "Allocate tweak’s struct parameter b (wraps cleanly onto row 2)."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: withTweak,
        slots: s6,
        pane: callPane,
        expr: callSpan,
        op: { kind: "pass_arg", frameId: "tweak", arg: { destId: "tweak.b", value: "{'A', 7}", fromSpan: spanOf(callPane, "{'A', 7}"), kind: "val", isStruct: true } },
        caption: "Pass {'A', 7} by value into tweak’s parameter b in one motion."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: pushedBeforeTweak,
        slots: s6,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 5,
        activeFrameId: "tweak",
        frames: inTweak,
        slots: s6,
        pane: "b.val = 99",
        expr: spanOf("b.val = 99", "99"),
        op: { kind: "enter", frameId: "tweak", callerFrameId: "main", callSpan, enlarges: false },
        caption: "Jump to tweak: b.val = 99 modifies only the copy."
      },
      {
        line: 5,
        activeFrameId: "tweak",
        frames: inTweak,
        slots: s8,
        pane: "b.val = 99",
        expr: spanOf("b.val = 99", "99"),
        op: { kind: "write", slotId: "tweak.b.val", value: "99", span: spanOf("b.val = 99", "99"), destSpan: spanOf("b.val = 99", "b.val") },
        caption: "Write 99 into tweak’s b.val; main’s box.val stays 7."
      },
      {
        line: 6,
        activeFrameId: "tweak",
        frames: inTweak,
        slots: s8,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: tweakZone,
        op: { kind: "implicit_return", frameId: "tweak", afterLine: 5, closeBraceLine: 6, codeText: "return;" },
        caption: "Implicit `return;` at the end of void function tweak."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: tweakDead,
        slots: s9,
        pane: callPane,
        op: { kind: "teardown", frameId: "tweak", callerFrameId: "main" },
        caption: "Return to main and tear down tweak together; main’s box remains {'A', 7}."
      },
      mainReturnStep(mainZone, tweakDead, s9)
    ];
    return {
      id: "struct",
      title: "6. Struct by value (horizontal wrap & atomic struct copy)",
      note: "Demonstrates horizontal wrapping, scrollable code when tall, atomic `{'A', 7}` copy, and implicit returns.",
      source,
      lineScopes,
      implicitReturnZones: [tweakZone, mainZone],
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
      "    int a = reused + 1;",
      "    int b = fresh + 1;",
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
      "peek.a": { id: "peek.a", physId: "p3", frameId: "peek", name: "a", label: "a", type: "int", kind: "val", isParam: false, address: 92, size: 4, colorIdx: 4 },
      "peek.b": { id: "peek.b", physId: "p4", frameId: "peek", name: "b", label: "b", type: "int", kind: "val", isParam: false, address: 96, size: 4, colorIdx: 0 }
    };
    const slotOrder = ["main.base", "seed.secret", "peek.reused", "peek.fresh", "peek.a", "peek.b"];
    const seedScope = { frameId: "seed", names: { secret: "seed.secret" } };
    const peekScope = { frameId: "peek", names: { reused: "peek.reused", fresh: "peek.fresh", a: "peek.a", b: "peek.b" } };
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
      peekScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope
    ];
    const seedZone = { frameId: "seed", afterLine: 1, closeBraceLine: 2, codeText: "return;" };
    const peekZone = { frameId: "peek", afterLine: 7, closeBraceLine: 8, codeText: "return;" };
    const mainZone = { frameId: "main", afterLine: 12, closeBraceLine: 13, codeText: "return 0;" };
    const fMain = [{ id: "main", depth: 0, fnName: "main", headerLine: 9, status: "active", phase: "full" }];
    const fPushSeed = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "paused", phase: "full", pausedLine: 11, pausedPane: "seed()", callSpan: [0, 6] }
    ];
    const fInSeed = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "paused", phase: "full", pausedLine: 11, pausedPane: "seed()", callSpan: [0, 6] },
      { id: "seed", depth: 1, fnName: "seed", headerLine: 0, status: "active", phase: "full" }
    ];
    const fSeedDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "active", phase: "full" },
      { id: "seed", depth: 1, fnName: "seed", headerLine: 0, status: "dead", phase: "full" }
    ];
    const fPushPeek = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "paused", phase: "full", pausedLine: 12, pausedPane: "peek()", callSpan: [0, 6] },
      { id: "seed", depth: 1, fnName: "seed", headerLine: 0, status: "dead", phase: "full" }
    ];
    const fInPeek = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "paused", phase: "full", pausedLine: 12, pausedPane: "peek()", callSpan: [0, 6] },
      { id: "peek", depth: 1, fnName: "peek", headerLine: 3, status: "active", phase: "full" }
    ];
    const fPeekDead = [
      { id: "main", depth: 0, fnName: "main", headerLine: 9, status: "active", phase: "full" },
      { id: "peek", depth: 1, fnName: "peek", headerLine: 3, status: "dead", phase: "full" }
    ];
    const s0 = cloneSlots(initSlots(slotOrder), { "main.base": { state: "live", value: "1" } });
    const s3 = cloneSlots(s0, { "seed.secret": { state: "live", value: "42" } });
    const s4 = cloneSlots(s3, { "seed.secret": { state: "dead", value: "42" } });
    const s6 = cloneSlots(s4, {
      "peek.reused": { state: "uninit", value: "42", reused: true },
      "peek.fresh": { state: "uninit", value: "?" }
    });
    const s9 = cloneSlots(s6, { "peek.a": { state: "live", value: "43" } });
    const s13 = cloneSlots(s9, { "peek.b": { state: "uninit", value: "?" } });
    const s14 = cloneSlots(s13, {
      "peek.reused": { state: "dead", value: "42" },
      "peek.fresh": { state: "dead", value: "?" },
      "peek.a": { state: "dead", value: "43" },
      "peek.b": { state: "dead", value: "?" }
    });
    const steps = [
      {
        line: 10,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "int base = 1",
        expr: spanOf("int base = 1", "1"),
        op: { kind: "write", slotId: "main.base", value: "1", span: spanOf("int base = 1", "1"), destSpan: spanOf("int base = 1", "base") },
        caption: "main initializes base = 1 at address 64 (code panel scrolls automatically & via mouse wheel)."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "seed()",
        expr: [0, 6],
        op: { kind: "copy" },
        caption: "main calls seed()."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: fPushSeed,
        slots: s0,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan: [0, 6] },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 1,
        activeFrameId: "seed",
        frames: fInSeed,
        slots: s0,
        pane: "int secret = 42",
        expr: spanOf("int secret = 42", "42"),
        op: { kind: "enter", frameId: "seed", callerFrameId: "main", callSpan: [0, 6], enlarges: false },
        caption: "Jump to seed: allocates its local `secret` at address 84."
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
        line: 2,
        activeFrameId: "seed",
        frames: fInSeed,
        slots: s3,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: seedZone,
        op: { kind: "implicit_return", frameId: "seed", afterLine: 1, closeBraceLine: 2, codeText: "return;" },
        caption: "Implicit `return;` at the end of void function seed."
      },
      {
        line: 11,
        activeFrameId: "main",
        frames: fSeedDead,
        slots: s4,
        pane: "seed()",
        op: { kind: "teardown", frameId: "seed", callerFrameId: "main" },
        caption: "seed returns: `secret` vanishes while 42 stays sitting in memory at address 84."
      },
      {
        line: 12,
        activeFrameId: "main",
        frames: fSeedDead,
        slots: s4,
        pane: "peek()",
        expr: [0, 6],
        op: { kind: "copy" },
        caption: "main calls peek() — reusing address 84."
      },
      {
        line: 12,
        activeFrameId: "main",
        frames: fPushPeek,
        slots: s4,
        pane: "",
        op: { kind: "push_pane", callerFrameId: "main", callSpan: [0, 6] },
        caption: "Push main’s execution pane onto the suspended stack."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s6,
        pane: "int a = reused + 1",
        expr: spanOf("int a = reused + 1", "reused + 1"),
        op: { kind: "enter", frameId: "peek", callerFrameId: "main", callSpan: [0, 6], enlarges: true },
        caption: "Jump to peek: `reused` sits over leftover 42, `fresh` holds untouched `?`."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s6,
        pane: "int a = 42 + 1",
        expr: spanOf("int a = 42 + 1", "42 + 1"),
        op: { kind: "read", slotId: "peek.reused", value: "42", span: spanOf("int a = reused + 1", "reused"), ub: true },
        caption: "⚠ UB: reading uninitialized `reused` pulls stale 42 left behind by seed."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s6,
        pane: "int a = 43",
        expr: spanOf("int a = 43", "43"),
        op: { kind: "eval", value: "43", span: spanOf("int a = 42 + 1", "42 + 1") },
        caption: "Evaluate 42 + 1 → 43."
      },
      {
        line: 6,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s9,
        pane: "int a = 43",
        expr: spanOf("int a = 43", "43"),
        op: { kind: "write", slotId: "peek.a", value: "43", span: spanOf("int a = 43", "43"), destSpan: spanOf("int a = 43", "a") },
        caption: "Store 43 into a."
      },
      {
        line: 7,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s9,
        pane: "int b = fresh + 1",
        expr: spanOf("int b = fresh + 1", "fresh + 1"),
        op: { kind: "copy" },
        caption: "Move to int b = fresh + 1."
      },
      {
        line: 7,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s9,
        pane: "int b = ? + 1",
        expr: spanOf("int b = ? + 1", "? + 1"),
        op: { kind: "read", slotId: "peek.fresh", value: "?", span: spanOf("int b = fresh + 1", "fresh"), ub: true },
        caption: "⚠ UB: reading never-written `fresh` pulls arbitrary garbage `?`."
      },
      {
        line: 7,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s9,
        pane: "int b = ?",
        expr: spanOf("int b = ?", "?"),
        op: { kind: "eval", value: "?", span: spanOf("int b = ? + 1", "? + 1") },
        caption: "Arithmetic on unknown garbage produces `?`."
      },
      {
        line: 7,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s13,
        pane: "int b = ?",
        expr: spanOf("int b = ?", "?"),
        op: { kind: "write", slotId: "peek.b", value: "?", span: spanOf("int b = ?", "?"), destSpan: spanOf("int b = ?", "b") },
        caption: "Store indeterminate `?` into b."
      },
      {
        line: 8,
        activeFrameId: "peek",
        frames: fInPeek,
        slots: s13,
        pane: "return;  /* implicit */",
        expr: [0, 7],
        implicitReturn: peekZone,
        op: { kind: "implicit_return", frameId: "peek", afterLine: 7, closeBraceLine: 8, codeText: "return;" },
        caption: "Implicit `return;` at the end of void function peek."
      },
      {
        line: 12,
        activeFrameId: "main",
        frames: fPeekDead,
        slots: s14,
        pane: "peek()",
        op: { kind: "teardown", frameId: "peek", callerFrameId: "main" },
        caption: "peek ends: names disappear while 42, ?, 43, ? linger in memory."
      },
      mainReturnStep(mainZone, fPeekDead, s14)
    ];
    return {
      id: "reuse",
      title: "7. Stack reuse & uninitialized reads (UB)",
      note: "Compact viewport height (≤ 76%) with scrollable code panel (wheel-scroll or drag scrollbar; auto-scrolls to active line), plus implicit `return 0;` in `main`.",
      source,
      lineScopes,
      implicitReturnZones: [seedZone, peekZone, mainZone],
      slivers: [stdSliver("slv-reuse", 1, 68, "main", 12)],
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
  for (const sc of SCENARIOS) {
    for (let i = 1; i < sc.steps.length; i++) {
      const step = sc.steps[i];
      const prev = sc.steps[i - 1];
      const op = step.op;
      if (op && (op.kind === "read" || op.kind === "addr" || op.kind === "eval" || op.kind === "alias" || op.kind === "deref" || op.kind === "return_eval")) {
        const [s, e] = op.span;
        if (s < 0 || e > prev.pane.length || s >= e) {
          throw new Error(`Invalid span [${s},${e}] in ${sc.id} step ${i} for prev.pane "${prev.pane}"`);
        }
      }
    }
  }
  const FN_KEYWORDS = /* @__PURE__ */ new Set([...KEYWORDS, "void", "return", "char"]);
  const PANE_SIZE = 27;
  const SUSP_SCALE = 0.72;
  const SUSP_H = 44;
  const SUSP_GAP = 2;
  const ACTIVE_PANE_H = 74;
  const SLIVER_H = 12;
  const SLIVER_W = 14;
  const STRUCT_BREAK = FRAME.side + FRAME.stroke + 4;
  const MAX_HORIZONTAL_ROW_W = 600;
  const STEP_HOLD = 0.75;
  const CODE_TOP_PAD = 46;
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
    if (!op) return 0.75;
    switch (op.kind) {
      case "copy":
        return 0.3 + T.copyTravel + 0.25 + STEP_HOLD;
      case "alloc_params":
        return 0.9 + 0.45 + STEP_HOLD;
      case "read":
      case "addr":
      case "return_eval":
        return T.prepare + T.travel + T.settle + STEP_HOLD;
      case "eval":
        return T.evaluate + T.settle + STEP_HOLD;
      case "write":
        return T.writeHold + T.travel + T.settle + 0.45 + STEP_HOLD;
      case "pass_arg":
        return T.writeHold + T.travel + T.settle + STEP_HOLD;
      case "push_pane":
        return 0.85 + STEP_HOLD;
      case "enter":
        return 1.6 + STEP_HOLD;
      case "alias":
      case "deref":
        return T.prepare + T.follow + T.settle + STEP_HOLD;
      case "implicit_return":
        return 0.65 + STEP_HOLD;
      case "return_sub":
        return 1.75 + STEP_HOLD;
      case "teardown":
        return 0.85 + STEP_HOLD;
    }
  }
  function colorForToken(token, P, scenario, frameId, extraNames, isMember = false) {
    if (FN_KEYWORDS.has(token)) return P.context;
    if (isMember) {
      const field = Object.values(scenario.slotDefs).find((d) => d.structId && d.label === token);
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
    const directStruct = Object.values(scenario.structs).find((s) => s.frameId === frameId && s.name === token);
    if (directStruct) return structColor(P, directStruct);
    const direct = Object.values(scenario.slotDefs).find((d) => d.frameId === frameId && !d.structId && d.name === token);
    if (direct) return slotColor(P, direct);
    const inMain = Object.values(scenario.slotDefs).find((d) => d.frameId === "main" && !d.structId && d.name === token);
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
    if (!expr) return renderColoredText(x, y, pane.slice(a, b), size, P, scenario, frameId);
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
    return `<g opacity="0">${fade(0, 0.55, 0.25, begin)}${fade(0.55, 0, 0.2, end - 0.18)}<path d="${path}" fill="none" stroke="${color}" stroke-width="3"/></g><g opacity="0">${fade(0, 1, 0.12, begin)}${hide(end)}` + rect(-half, -22, 2 * half, 44, P.panel, color, 9, 2.5) + text(0, 9, value, size, P.fg, "middle") + `<animateMotion begin="${round(begin)}s" dur="${round(travel)}s" path="${path}" keyPoints="0;1" ${EASE} fill="freeze"/></g>`;
  }
  function drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, color, P, opts2 = {}) {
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
    const growDur = opts2.growDur ?? 0.6;
    const grow = opts2.growAt !== null && opts2.growAt !== void 0 ? ` data-grow="${round(opts2.growAt)}" data-grow-dur="${round(growDur)}"` : "";
    const dash = opts2.dashed ? ' stroke-dasharray="7 5"' : "";
    const sw = opts2.strokeWidth ?? 2.5;
    let g = "<g>";
    if (opts2.fadeOutAt !== null && opts2.fadeOutAt !== void 0) {
      g += fade(1, 0, 0.4, opts2.fadeOutAt);
    }
    g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="${sw + 5}"${grow}/>`;
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash}${grow}/>`;
    if (opts2.growAt !== null && opts2.growAt !== void 0) {
      g += `<g opacity="0">${fade(0, 1, 0.16, opts2.growAt + growDur * 0.88)}${head}</g>`;
    } else {
      g += head;
    }
    if (opts2.followAt !== null && opts2.followAt !== void 0) {
      g += `<path d="${dFull}" fill="none" stroke="${color}" stroke-width="6.5" stroke-linecap="round" data-follow="${round(opts2.followAt)}"/>`;
    }
    g += "</g>";
    return opts2.dimmed ? `<g opacity="${DIM}">${g}</g>` : g;
  }
  function codePanelWidth(scenario) {
    const maxChars = Math.max(...scenario.source.map((s) => s.length));
    return Math.max(390, Math.ceil(CODE_GUTTER + 28 + maxChars * CODE_CHAR + 32));
  }
  function renderCodePanel(scenario, step, prev, P, animate, uid, x, y, w, viewH, requestedScrollY) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
    const gutterExtra = 18;
    const contentH = scenario.source.length * LINE + 38;
    const maxScroll = Math.max(0, contentH - viewH);
    const scrollY = Math.max(0, Math.min(maxScroll, requestedScrollY));
    const rawLineOffsets = scenario.source.map((_, i) => CODE_TOP_PAD + i * LINE);
    const lineYs = rawLineOffsets.map((off) => y + off - scrollY);
    const clampY = (val) => Math.max(y + 16, Math.min(y + viewH - 16, val));
    const op = animate ? step.op : null;
    const clipId = `cv-code-clip-${uid}`;
    let out = `<defs><clipPath id="${clipId}"><rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(viewH)}" rx="8"/></clipPath></defs>` + rect(x, y, w, viewH, P.panel, "none", 8);
    const implicitZones = scenario.implicitReturnZones.map((z) => {
      const bodyLine = scenario.source[z.afterLine] ?? "    ";
      const lead = bodyLine.length - bodyLine.trimStart().length;
      const indentX = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR;
      const midY = (lineYs[z.afterLine] + lineYs[z.closeBraceLine]) / 2 - 6;
      return {
        frameId: z.frameId,
        codeText: z.codeText,
        x: x + 10,
        y: midY - 14,
        w: w - (maxScroll > 0 ? 30 : 20),
        h: 28,
        indentX,
        midY
      };
    });
    let inner = "";
    const pausedFrames = step.frames.filter((f) => f.status === "paused" && f.pausedLine !== void 0);
    for (const pf of pausedFrames) {
      const py = lineYs[pf.pausedLine];
      const lineText = scenario.source[pf.pausedLine];
      const trimmed = lineText.trimStart();
      const lead = lineText.length - trimmed.length;
      const hlX = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR - 4;
      const hlW = trimmed.replace(/;\s*$/, "").length * CODE_CHAR + 8;
      inner += `<g opacity="0.42">${rect(hlX, py - 29, hlW, 38, P.highlight, "none", 6)}</g>`;
      inner += rect(x + 8, py - 30, 4, 40, P.tether, "none", 0);
    }
    const allocParamCodePos = [];
    if (((_a = step.op) == null ? void 0 : _a.kind) === "alloc_params") {
      const targetFrame = step.frames.find((f) => f.id === step.op.frameId);
      if (targetFrame) {
        const hdr = scenario.source[targetFrame.headerLine];
        const lParen = hdr.indexOf("(");
        const rParen = hdr.lastIndexOf(")");
        if (lParen >= 0 && rParen > lParen + 1) {
          const px = x + CODE_GUTTER + gutterExtra + (lParen + 1) * CODE_CHAR - 4;
          const pw = (rParen - lParen - 1) * CODE_CHAR + 8;
          const py = lineYs[targetFrame.headerLine] - 28;
          const box = rect(px, py, pw, 36, P.writeFill, P.write, 5, 2);
          inner += animate ? `<g opacity="0">${fade(0, 1, 0.25, 0.05)}${box}</g>` : box;
          const paramIds = scenario.slotOrder.filter(
            (id) => scenario.slotDefs[id].frameId === targetFrame.id && scenario.slotDefs[id].isParam
          );
          const seenStruct = /* @__PURE__ */ new Set();
          let searchFrom = lParen + 1;
          for (const pid of paramIds) {
            const def = scenario.slotDefs[pid];
            const tokenName = def.structId ? scenario.structs[def.structId].name : def.name;
            const destKey = def.structId ?? def.id;
            if (def.structId && seenStruct.has(def.structId)) continue;
            if (def.structId) seenStruct.add(def.structId);
            const idx = hdr.indexOf(tokenName, searchFrom);
            if (idx >= 0 && idx < rParen) {
              allocParamCodePos.push({
                paramId: destKey,
                x: x + CODE_GUTTER + gutterExtra + (idx + tokenName.length / 2) * CODE_CHAR,
                y: clampY(lineYs[targetFrame.headerLine] - 8),
                w: tokenName.length * CODE_CHAR
              });
              searchFrom = idx + tokenName.length;
            }
          }
        }
      }
    }
    const activeFrame = step.frames.find((f) => f.id === step.activeFrameId);
    const enteringNow = (op == null ? void 0 : op.kind) === "enter";
    const liveChain = step.frames.filter((f) => f.status === "paused" || f.status === "active");
    let jumpArcsMarkup = "";
    const enteredChain = ((_b = step.op) == null ? void 0 : _b.kind) === "push_pane" ? liveChain.filter((f) => f.phase === "full" && f.id === step.activeFrameId) : liveChain;
    for (let i = 0; i < enteredChain.length - 1; i++) {
      const caller = enteredChain[i];
      const callee = enteredChain[i + 1];
      if (caller.pausedLine === void 0) continue;
      if (callee.phase === "params" && ((_c = step.op) == null ? void 0 : _c.kind) !== "enter") continue;
      const isLatestJump = enteringNow && op.frameId === callee.id;
      const fromY = clampY(lineYs[caller.pausedLine] - 10);
      const toHeaderY = clampY(lineYs[callee.headerLine] - 10);
      const anchorX = x + 22;
      const bulgeX = x - 14 - i * 8;
      const hdrLine = scenario.source[callee.headerLine];
      const fnIdx = hdrLine.indexOf(callee.fnName);
      if (fnIdx >= 0) {
        const fnX = x + CODE_GUTTER + gutterExtra + fnIdx * CODE_CHAR - 4;
        const fnW = callee.fnName.length * CODE_CHAR + 8;
        const fnY = lineYs[callee.headerLine] - 28;
        if (isLatestJump) {
          inner += `<g opacity="0">${fade(0, 1, 0.2, 0.15)}${fade(1, 0.38, 0.4, 0.95)}` + rect(fnX, fnY, fnW, 36, P.readFill, P.read, 5, 2) + `</g>`;
        } else {
          inner += `<g opacity="0.35">${rect(fnX, fnY, fnW, 36, P.readFill, P.read, 5, 1.5)}</g>`;
        }
      }
      if (isLatestJump) {
        const callLine = scenario.source[caller.pausedLine];
        const cIdx = callLine.indexOf(callee.fnName);
        if (cIdx >= 0) {
          const cx = x + CODE_GUTTER + gutterExtra + cIdx * CODE_CHAR - 4;
          const cw = callee.fnName.length * CODE_CHAR + 8;
          const cy = lineYs[caller.pausedLine] - 28;
          inner += `<g opacity="0">${fade(0, 1, 0.18, 0)}${fade(1, 0, 0.35, 0.75)}` + rect(cx, cy, cw, 36, P.readFill, P.read, 5, 2) + `</g>`;
        }
      }
      jumpArcsMarkup += drawTangentArrow(anchorX, fromY, bulgeX, fromY, bulgeX, toHeaderY, anchorX + 2, toHeaderY, P.read, P, {
        dashed: !isLatestJump,
        dimmed: !isLatestJump && callee.id !== step.activeFrameId,
        strokeWidth: isLatestJump ? 2.4 : 1.7,
        growAt: isLatestJump ? 0.05 : null,
        growDur: 0.65
      });
    }
    let activeTetherSrcY = clampY(lineYs[step.line] - 10);
    if (step.implicitReturn) {
      const zone = implicitZones.find((z) => z.frameId === step.implicitReturn.frameId);
      if (zone) {
        activeTetherSrcY = clampY(zone.midY);
        const pillW = Math.max(102, Math.ceil(zone.codeText.length * 19 * CHAR + 20));
        const pillH = 26;
        const px = zone.indentX - 6;
        const py = zone.midY - pillH / 2;
        const stripe = rect(x + 8, py, 4, pillH, P.vars[4], "none", 0);
        const pop = `<rect x="${round(px)}" y="${round(py)}" width="${pillW}" height="${pillH}" rx="5" fill="${P.highlight}" stroke="${P.vars[4]}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${round(zone.indentX + 2)}" y="${round(zone.midY + 6)}" font-size="19" fill="${P.vars[4]}" font-style="italic">${esc(zone.codeText)}</text>`;
        if (animate && (op == null ? void 0 : op.kind) === "implicit_return") {
          const oldY = prev ? lineYs[prev.line] - 30 : py;
          inner += animated(stripe, animateAttr("y", oldY, py, 0.4));
          inner += `<g opacity="0">${fade(0, 1, 0.3, 0.2)}${scaleAbout(pop, px + pillW / 2, zone.midY, 0.72, 1, 0.2, 0.42)}</g>`;
        } else {
          inner += stripe + pop;
        }
      }
    } else if (((_d = step.op) == null ? void 0 : _d.kind) !== "push_pane") {
      const curY = lineYs[step.line];
      const srcLine = scenario.source[step.line];
      const trimmed = srcLine.trimStart();
      const leadSpaces = srcLine.length - trimmed.length;
      const hlX = x + CODE_GUTTER + gutterExtra + leadSpaces * CODE_CHAR - 4;
      const hlW = trimmed.replace(/;\s*$/, "").length * CODE_CHAR + 8;
      const stripeColor = ((_e = step.op) == null ? void 0 : _e.kind) === "write" ? P.write : ((_f = step.op) == null ? void 0 : _f.kind) === "read" && step.op.ub ? P.error : ((_g = step.op) == null ? void 0 : _g.kind) === "return_eval" || ((_h = step.op) == null ? void 0 : _h.kind) === "return_sub" ? P.vars[4] : ((_i = step.op) == null ? void 0 : _i.kind) === "teardown" ? P.muted : P.read;
      const lineChanged = animate && prev !== null && prev.line !== step.line;
      let stripe = rect(x + 8, curY - 30, 4, 42, stripeColor, "none", 0);
      let hl = rect(hlX, curY - 29, hlW, 38, P.highlight, "none", 6);
      if (enteringNow && activeFrame) {
        const hdrY = lineYs[activeFrame.headerLine];
        stripe = animated(stripe, animateAttr("y", hdrY - 30, curY - 30, 0.45, 0.55));
        hl = `<g opacity="0">${fade(0, 1, 0.3, 0.62)}${hl}</g>`;
      } else if (lineChanged && prev) {
        const oldY = prev.implicitReturn ? (((_j = implicitZones.find((z) => z.frameId === prev.implicitReturn.frameId)) == null ? void 0 : _j.midY) ?? lineYs[prev.line]) - 13 : lineYs[prev.line] - 30;
        stripe = animated(stripe, animateAttr("y", oldY, curY - 30, 0.4));
        if (!prev.implicitReturn) {
          const oldLine = scenario.source[prev.line];
          const oldTrim = oldLine.trimStart();
          const oldLead = oldLine.length - oldTrim.length;
          const oldHlX = x + CODE_GUTTER + gutterExtra + oldLead * CODE_CHAR - 4;
          const oldHlW = oldTrim.replace(/;\s*$/, "").length * CODE_CHAR + 8;
          hl = animated(
            hl,
            animateAttr("x", oldHlX, hlX, 0.4) + animateAttr("y", lineYs[prev.line] - 29, curY - 29, 0.4) + animateAttr("width", oldHlW, hlW, 0.4)
          );
        } else {
          hl = `<g opacity="0">${fade(0, 1, 0.3, 0.12)}${hl}</g>`;
        }
      }
      inner += stripe + hl;
    }
    if (animate && (op == null ? void 0 : op.kind) === "teardown" && (prev == null ? void 0 : prev.implicitReturn)) {
      const zone = implicitZones.find((z) => z.frameId === prev.implicitReturn.frameId);
      if (zone) {
        const pillW = Math.max(102, Math.ceil(zone.codeText.length * 19 * CHAR + 20));
        const px = zone.indentX - 6;
        const py = zone.midY - 13;
        inner += `<g opacity="1">${fade(1, 0, 0.38, 0.08)}<rect x="${round(px)}" y="${round(py)}" width="${pillW}" height="26" rx="5" fill="${P.highlight}" stroke="${P.vars[4]}" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${round(zone.indentX + 2)}" y="${round(zone.midY + 6)}" font-size="19" fill="${P.vars[4]}" font-style="italic">${esc(zone.codeText)}</text></g>`;
      }
    }
    scenario.source.forEach((line, i) => {
      const scope = scenario.lineScopes[i];
      inner += text(x + 28 + gutterExtra - 6, lineYs[i], i + 1, 18, P.muted);
      inner += renderColoredText(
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
    out += `<g clip-path="url(#${clipId})">${inner}</g>`;
    if (maxScroll > 0) {
      const trackX = x + w - 11;
      const trackY = y + 10;
      const trackH = viewH - 20;
      const thumbH = Math.max(36, Math.round(viewH / contentH * trackH));
      const thumbY = trackY + Math.round(scrollY / maxScroll * (trackH - thumbH));
      out += `<rect x="${round(trackX)}" y="${round(trackY)}" width="6" height="${round(trackH)}" rx="3" fill="${P.bg}" opacity="0.55"/><rect class="proto-scroll-thumb" x="${round(trackX)}" y="${round(thumbY)}" width="6" height="${round(thumbH)}" rx="3" fill="${P.tether}" opacity="0.85"/>`;
    }
    out += jumpArcsMarkup;
    return {
      markup: out,
      lineYs,
      implicitZones,
      activeTetherSrcY,
      allocParamCodePos,
      scrollInfo: { x, y, w, viewH, contentH, scrollY, maxScroll, rawLineOffsets }
    };
  }
  function cellWidthFor(def) {
    if (def.size === 1) return Math.max(58, Math.ceil(def.label.length * 20 * CHAR + 20));
    if (def.size === 8) return Math.max(96, Math.ceil(def.label.length * 21 * CHAR + 24));
    return Math.max(82, Math.ceil(def.label.length * 21 * CHAR + 22));
  }
  function frameSlotsFor(scenario, frameId, phase) {
    return scenario.slotOrder.map((id) => scenario.slotDefs[id]).filter((d) => d.frameId === frameId && (phase === "full" || d.isParam));
  }
  function measureFrameSlots(slots, regularGap, padX) {
    const relCells = /* @__PURE__ */ new Map();
    const relGaps = [];
    let cx = padX;
    let prevStructId;
    let prevEndAddr = null;
    slots.forEach((d, idx) => {
      const sameStruct = Boolean(d.structId && d.structId === prevStructId);
      if (idx > 0) {
        if (sameStruct) {
          if (prevEndAddr !== null && d.address > prevEndAddr) {
            const padBytes = d.address - prevEndAddr;
            const gw = Math.max(24, padBytes * 10);
            relGaps.push({ rx: cx, w: gw });
            cx += gw;
          }
        } else {
          cx += prevStructId || d.structId ? STRUCT_BREAK : regularGap;
        }
      } else if (d.structId) {
        cx += FRAME.side + 2;
      }
      const w = cellWidthFor(d);
      relCells.set(d.id, { rx: cx, w });
      cx += w;
      prevStructId = d.structId;
      prevEndAddr = d.address + d.size;
    });
    if (prevStructId) cx += FRAME.side + 2;
    return { relCells, relGaps, width: Math.max(114, cx + padX) };
  }
  function isSlotTargeted(step, slotId, scenario) {
    const op = step.op;
    if (!op) return false;
    const def = scenario.slotDefs[slotId];
    const matchesId = (target) => target === slotId || Boolean((def == null ? void 0 : def.structId) && target === def.structId);
    if (op.kind === "read" || op.kind === "write" || op.kind === "addr") return matchesId(op.slotId);
    if (op.kind === "pass_arg") return matchesId(op.arg.destId) || (op.arg.targetSlotId ? matchesId(op.arg.targetSlotId) : false);
    if (op.kind === "alias") return matchesId(op.refSlotId) || matchesId(op.targetSlotId);
    if (op.kind === "deref") return matchesId(op.ptrSlotId) || matchesId(op.targetSlotId);
    if (op.kind === "return_eval") return op.readSlotId ? matchesId(op.readSlotId) : false;
    return false;
  }
  function slotHighlightColor(op, slotId, scenario, P) {
    if (!op) return null;
    const def = scenario.slotDefs[slotId];
    const matches = (target) => target === slotId || Boolean((def == null ? void 0 : def.structId) && target === def.structId);
    if (op.kind === "read" && matches(op.slotId)) return op.ub ? P.error : P.read;
    if (op.kind === "addr" && matches(op.slotId)) return P.read;
    if (op.kind === "write" && matches(op.slotId)) return P.write;
    if (op.kind === "pass_arg" && matches(op.arg.destId)) return P.write;
    if (op.kind === "pass_arg" && op.arg.targetSlotId && matches(op.arg.targetSlotId)) return P.fg;
    if (op.kind === "deref" && matches(op.targetSlotId)) return P.fg;
    if (op.kind === "alias" && matches(op.targetSlotId)) return P.fg;
    if (op.kind === "return_eval" && op.readSlotId && matches(op.readSlotId)) return P.read;
    return null;
  }
  function renderHeaderStackFrame(fb, prevW, P, animate, op) {
    const { frame, x, y, w, h } = fb;
    const active = frame.status === "active";
    const dead = frame.status === "dead";
    const stroke = active ? P.read : dead ? P.deadStroke : P.tether;
    const dash = dead ? ' stroke-dasharray="6 4"' : "";
    const enlarging = animate && (op == null ? void 0 : op.kind) === "enter" && op.frameId === frame.id && prevW !== null && prevW !== w;
    const isAllocParams = animate && (op == null ? void 0 : op.kind) === "alloc_params" && op.frameId === frame.id;
    const opening = animate && (isAllocParams || (op == null ? void 0 : op.kind) === "enter" && op.frameId === frame.id && prevW === null);
    const tearing = animate && ((op == null ? void 0 : op.kind) === "teardown" && op.frameId === frame.id || (op == null ? void 0 : op.kind) === "return_sub" && op.frameId === frame.id);
    const tearBeg = (op == null ? void 0 : op.kind) === "return_sub" ? 0.55 : 0.12;
    const wAnim = (fromW, toW) => enlarging ? animateAttr("width", fromW, toW, 0.7, 0.35) : "";
    const xAnim = (fromX, toX) => enlarging ? animateAttr("x", fromX, toX, 0.7, 0.35) : "";
    const startW = enlarging && prevW !== null ? prevW : w;
    const fill = dead ? P.deadFill : active ? P.panel : "none";
    const fillOp = dead ? "0.65" : active ? "0.3" : "0";
    const barH = 24;
    const box = `<rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${round(h)}" rx="0" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${active ? 2 : 1.4}"${dash}>` + wAnim(startW, w) + `</rect><rect x="${round(x)}" y="${round(y)}" width="${round(startW)}" height="${barH}" rx="0" fill="${active ? P.readFill : P.panel}" stroke="${stroke}" stroke-width="1.4">` + wAnim(startW, w) + `</rect><rect x="${round(x)}" y="${round(y)}" width="4" height="${barH}" rx="0" fill="${stroke}"/>` + text(x + 12, y + 17, frame.fnName, 15, active ? P.read : dead ? P.grey : P.muted) + `<rect x="${round(x + startW - 6)}" y="${round(y + 9)}" width="2" height="6" fill="${stroke}" opacity="0.6">${xAnim(x + startW - 6, x + w - 6)}</rect>`;
    if (opening) return `<g opacity="0">${fade(0, 1, 0.35, 0.08)}${box}</g>`;
    if (tearing) return `<g opacity="1">${fade(1, 0.48, 0.55, tearBeg)}${box}</g>`;
    if (dead) return `<g opacity="0.48">${box}</g>`;
    return box;
  }
  function renderUnified(input) {
    var _a, _b, _c, _d, _e;
    const { scenario, stepIndex, P, animate, spacing, stackLayout, codeScrollY } = input;
    const step = scenario.steps[stepIndex];
    const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
    const op = animate ? step.op : null;
    const uid = scenario.id;
    const tooltips = {};
    const regularGap = spacing === "flush" ? 0 : GAP;
    const padX = 14;
    const codeX = MARGIN + 22;
    const codeW = codePanelWidth(scenario);
    const tetherChannelW = 54;
    const rightX = codeX + codeW + tetherChannelW;
    const hasStruct = Object.keys(scenario.structs).length > 0;
    const hasArc = scenario.slotOrder.some(
      (id) => scenario.slotDefs[id].kind === "ptr" || scenario.slotDefs[id].kind === "ref"
    );
    const maxDepth = Math.max(...scenario.steps.flatMap((st) => st.frames.map((f) => f.depth)));
    const maxPausedDepth = Math.max(1, ...scenario.steps.map((st) => st.frames.filter((f) => f.status === "paused").length));
    const cellOffsetInFrame = 28 + (hasStruct ? 54 : 36);
    const frameH = cellOffsetInFrame + CELL + (hasStruct ? 68 : 38);
    const tabClearance = 10;
    const allFrameIds = Array.from(new Set(scenario.steps.flatMap((st) => st.frames.map((f) => f.id))));
    const frameMetrics = /* @__PURE__ */ new Map();
    for (const fid of allFrameIds) {
      const pSlots = frameSlotsFor(scenario, fid, "params");
      const fSlots = frameSlotsFor(scenario, fid, "full");
      frameMetrics.set(fid, {
        params: measureFrameSlots(pSlots.length ? pSlots : fSlots, regularGap, padX),
        full: measureFrameSlots(fSlots, regularGap, padX)
      });
    }
    const maxWidthByDepth = /* @__PURE__ */ new Map();
    for (const st of scenario.steps) {
      for (const f of st.frames) {
        const m = frameMetrics.get(f.id);
        maxWidthByDepth.set(f.depth, Math.max(maxWidthByDepth.get(f.depth) ?? 0, m.full.width));
      }
    }
    const depthPos = /* @__PURE__ */ new Map();
    const topY = hasArc && stackLayout === "horizontal" ? 106 : MARGIN + tabClearance;
    const rowStep = frameH + SLIVER_H + tabClearance + 4;
    let maxRow = 0;
    let maxRightX = rightX + 480;
    if (stackLayout === "horizontal") {
      let row = 0;
      let cx = rightX;
      for (let d = 0; d <= maxDepth; d++) {
        const dw = maxWidthByDepth.get(d) ?? 120;
        let wrapped = false;
        if (d > 0) {
          const needed = 6 + SLIVER_W + 6 + dw;
          if (cx - rightX + needed > MAX_HORIZONTAL_ROW_W) {
            row++;
            cx = rightX;
            wrapped = true;
          } else {
            cx += 6 + SLIVER_W + 6;
          }
        }
        depthPos.set(d, { row, x: cx, y: topY + row * rowStep, wrappedFromPrev: wrapped });
        cx += dw;
        maxRightX = Math.max(maxRightX, cx);
        maxRow = Math.max(maxRow, row);
      }
    } else {
      for (let d = 0; d <= maxDepth; d++) {
        const dw = maxWidthByDepth.get(d) ?? 120;
        depthPos.set(d, { row: d, x: rightX, y: topY + d * rowStep, wrappedFromPrev: d > 0 });
        maxRightX = Math.max(maxRightX, rightX + dw + (hasArc ? 58 : 0));
        maxRow = Math.max(maxRow, d);
      }
    }
    const memBottomY = topY + (maxRow + 1) * frameH + maxRow * (SLIVER_H + tabClearance + 4);
    const placedFrames = [];
    const placedCells = /* @__PURE__ */ new Map();
    const placedGaps = [];
    const placedStructs = /* @__PURE__ */ new Map();
    const placedSlivers = [];
    for (const f of step.frames) {
      const pos = depthPos.get(f.depth);
      const metrics = frameMetrics.get(f.id);
      const activeMeasure = f.phase === "params" ? metrics.params : metrics.full;
      const fb = {
        frame: f,
        x: pos.x,
        y: pos.y,
        w: activeMeasure.width,
        h: frameH,
        paramsW: metrics.params.width,
        fullW: metrics.full.width,
        row: pos.row
      };
      placedFrames.push(fb);
      const cellY = pos.y + cellOffsetInFrame;
      const visibleSlots = frameSlotsFor(scenario, f.id, f.phase);
      for (const d of visibleSlots) {
        const rel = activeMeasure.relCells.get(d.id);
        placedCells.set(d.id, { slotId: d.id, def: d, x: pos.x + rel.rx, y: cellY, w: rel.w, h: CELL, row: pos.row });
      }
      for (const g of activeMeasure.relGaps) {
        placedGaps.push({ x: pos.x + g.rx, y: cellY, w: g.w, h: CELL, frameId: f.id });
      }
      if (f.depth > 0) {
        const sliver = scenario.slivers.find((s) => s.beforeDepth === f.depth);
        if (sliver) {
          const caller = step.frames.find((cf) => cf.depth === f.depth - 1);
          const dynamicLine = (caller == null ? void 0 : caller.pausedLine) !== void 0 ? caller.pausedLine + 1 : null;
          tooltips[sliver.id] = {
            id: sliver.id,
            entries: sliver.entries.map((e) => ({
              range: e.range,
              label: dynamicLine !== null && e.label.startsWith("return address") ? `return address (${caller.fnName}:${dynamicLine})` : e.label
            }))
          };
          if (pos.wrappedFromPrev) {
            const prevDepthFrame = placedFrames.find((pf) => pf.frame.depth === f.depth - 1);
            const sw = Math.min((prevDepthFrame == null ? void 0 : prevDepthFrame.w) ?? fb.w, fb.w);
            const sy = pos.y - tabClearance - SLIVER_H;
            placedSlivers.push({ sliver, x: pos.x, y: sy, w: sw, h: SLIVER_H, horizontal: true });
          } else {
            const sx = pos.x - 6 - SLIVER_W;
            placedSlivers.push({ sliver, x: sx, y: cellY, w: SLIVER_W, h: CELL, horizontal: false });
          }
        }
      }
    }
    for (const s of Object.values(scenario.structs)) {
      const fCells = s.fieldIds.map((id) => placedCells.get(id)).filter(Boolean);
      if (fCells.length === s.fieldIds.length) {
        const minX = Math.min(...fCells.map((c) => c.x));
        const maxX = Math.max(...fCells.map((c) => c.x + c.w));
        placedStructs.set(s.id, { def: s, x: minX, y: fCells[0].y, w: maxX - minX, h: CELL });
      }
    }
    const rightW = Math.max(480, maxRightX - rightX);
    const SUSP_W = Math.round(rightW * 0.86);
    const paneStackTopY = memBottomY + 24;
    const activePaneY = paneStackTopY + maxPausedDepth * (SUSP_H + SUSP_GAP);
    const pausedCallers = step.frames.filter((f) => f.status === "paused" && f.pausedPane && f.pausedLine !== void 0);
    const prevPausedCallers = prev ? prev.frames.filter((f) => f.status === "paused" && f.pausedPane && f.pausedLine !== void 0) : [];
    const suspSlotY = (idx, total) => activePaneY - (total - idx) * (SUSP_H + SUSP_GAP);
    const rightBottom = activePaneY + ACTIVE_PANE_H + 22;
    const fullCodeH = scenario.source.length * LINE + 38;
    const maxCodeViewH = Math.max(rightBottom - MARGIN, 600);
    const codeViewH = fullCodeH > maxCodeViewH + 24 ? maxCodeViewH : fullCodeH;
    const height = Math.max(MARGIN + codeViewH + MARGIN, rightBottom + MARGIN);
    const width = rightX + rightW + MARGIN;
    const stripeId = `cv-stripe-${uid}`;
    const uninitPatId = `cv-uninit-${uid}`;
    const sliverPatId = `cv-sliver-${uid}`;
    const stripeAnim = animate && (op == null ? void 0 : op.kind) === "push_pane" ? `<animate attributeName="x" from="0" to="16" dur="0.75s" begin="0.06s" ${EASE} fill="freeze"/>` : "";
    let out = `<defs><pattern id="${stripeId}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` + stripeAnim + `<rect width="12" height="12" fill="${P.panel}"/><rect width="5" height="12" fill="${P.tether}" opacity="0.85"/></pattern><pattern id="${uninitPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="8" stroke="${P.muted}" stroke-width="1.6" opacity="0.22"/></pattern><pattern id="${sliverPatId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${P.deadFill}"/><line x1="0" y1="0" x2="0" y2="8" stroke="${P.gapStroke}" stroke-width="1.8" opacity="0.7"/></pattern></defs>`;
    const codeRendered = renderCodePanel(
      scenario,
      step,
      prev,
      P,
      animate,
      uid,
      codeX,
      MARGIN,
      codeW,
      codeViewH,
      codeScrollY
    );
    out += codeRendered.markup;
    const clampCodeY = (val) => Math.max(MARGIN + 16, Math.min(MARGIN + codeViewH - 16, val));
    const activeTetherX = codeX + codeW + tetherChannelW - 14;
    const pausedLaneX = (idx) => codeX + codeW + 14 + idx * 10;
    const makeTetherPath = (srcY, laneX, targetY) => `M ${round(codeX + codeW + 4)} ${round(srcY)} H ${round(laneX)} V ${round(targetY)} H ${round(rightX)}`;
    const activeMidY = activePaneY + ACTIVE_PANE_H / 2;
    const returningCallerFrame = animate && ((op == null ? void 0 : op.kind) === "return_sub" || (op == null ? void 0 : op.kind) === "teardown") && prev ? prevPausedCallers.find((f) => f.id === op.callerFrameId) : void 0;
    const returnExpBeg = (op == null ? void 0 : op.kind) === "return_sub" ? 1.05 : 0.14;
    const returnExpDur = 0.62;
    pausedCallers.forEach((pf, idx) => {
      const lane = pausedLaneX(idx);
      const targetY = suspSlotY(idx, pausedCallers.length) + SUSP_H / 2;
      const srcY = clampCodeY(codeRendered.lineYs[pf.pausedLine] - 10);
      const dNow = makeTetherPath(srcY, lane, targetY);
      const justPushed = animate && (op == null ? void 0 : op.kind) === "push_pane" && pf.id === op.callerFrameId;
      const prevIdx = prevPausedCallers.findIndex((p) => p.id === pf.id);
      const shiftingDown = animate && Boolean(returningCallerFrame) && prevIdx >= 0 && prevPausedCallers.length > pausedCallers.length;
      const shiftingUp = animate && (op == null ? void 0 : op.kind) === "push_pane" && prevIdx >= 0 && pausedCallers.length > prevPausedCallers.length && !justPushed;
      if (justPushed) {
        const dFrom = makeTetherPath(srcY, activeTetherX, activeMidY);
        out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2" opacity="1">` + animateAttr("d", dFrom, dNow, 0.72, 0.08) + `<animate attributeName="opacity" from="1" to="0.42" dur="0.72s" begin="0.08s" ${EASE} fill="freeze"/></path>`;
      } else if (shiftingUp) {
        const oldY = suspSlotY(prevIdx, prevPausedCallers.length) + SUSP_H / 2;
        const dFrom = makeTetherPath(srcY, pausedLaneX(prevIdx), oldY);
        out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="1.8" opacity="0.42">` + animateAttr("d", dFrom, dNow, 0.72, 0.08) + `</path>`;
      } else if (shiftingDown) {
        const oldY = suspSlotY(prevIdx, prevPausedCallers.length) + SUSP_H / 2;
        const dFrom = makeTetherPath(srcY, pausedLaneX(prevIdx), oldY);
        out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="1.8" opacity="0.42">` + animateAttr("d", dFrom, dNow, returnExpDur, returnExpBeg) + `</path>`;
      } else {
        out += `<path d="${dNow}" fill="none" stroke="${P.tether}" stroke-width="1.8" opacity="0.42"/>`;
      }
    });
    if (((_a = step.op) == null ? void 0 : _a.kind) !== "push_pane") {
      const activeD = makeTetherPath(codeRendered.activeTetherSrcY, activeTetherX, activeMidY);
      if (animate && (op == null ? void 0 : op.kind) === "enter") {
        out += `<g opacity="0">${fade(0, 1, 0.35, 0.6)}<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/></g>`;
      } else if (returningCallerFrame) {
        const prevIdx = Math.max(0, prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id));
        const fromLane = pausedLaneX(prevIdx);
        const fromY = suspSlotY(prevIdx, prevPausedCallers.length) + SUSP_H / 2;
        const dFrom = makeTetherPath(clampCodeY(codeRendered.lineYs[returningCallerFrame.pausedLine] - 10), fromLane, fromY);
        out += `<path d="${dFrom}" fill="none" stroke="${P.tether}" stroke-width="2.2" opacity="0.42">` + animateAttr("d", dFrom, activeD, returnExpDur, returnExpBeg) + `<animate attributeName="opacity" from="0.42" to="1" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/></path>`;
      } else if (animate && prev && ((_b = prev.op) == null ? void 0 : _b.kind) !== "push_pane" && (prev.line !== step.line || Boolean(prev.implicitReturn) !== Boolean(step.implicitReturn))) {
        const prevSrcY = prev.implicitReturn ? clampCodeY(((_c = codeRendered.implicitZones.find((z) => z.frameId === prev.implicitReturn.frameId)) == null ? void 0 : _c.midY) ?? codeRendered.lineYs[prev.line] - 10) : clampCodeY(codeRendered.lineYs[prev.line] - 10);
        const oldD = makeTetherPath(prevSrcY, activeTetherX, activeMidY);
        out += animated(`<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`, animateAttr("d", oldD, activeD, 0.4));
      } else {
        out += `<path d="${activeD}" fill="none" stroke="${P.tether}" stroke-width="2.2"/>`;
      }
    }
    for (const ps of placedSlivers) {
      const cx = ps.x + ps.w / 2;
      const cy = ps.y + ps.h / 2;
      const dots = ps.horizontal ? `<circle cx="${round(cx - 7)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/><circle cx="${round(cx)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/><circle cx="${round(cx + 7)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/>` : `<circle cx="${round(cx)}" cy="${round(cy - 7)}" r="1.4" fill="${P.muted}"/><circle cx="${round(cx)}" cy="${round(cy)}" r="1.4" fill="${P.muted}"/><circle cx="${round(cx)}" cy="${round(cy + 7)}" r="1.4" fill="${P.muted}"/>`;
      out += `<g class="proto-tip-target" data-tip-id="${esc(ps.sliver.id)}" tabindex="0" role="button" aria-label="Call bookkeeping memory" opacity="0.82"><rect class="proto-sliver-box" x="${round(ps.x)}" y="${round(ps.y)}" width="${round(ps.w)}" height="${round(ps.h)}" rx="0" fill="url(#${sliverPatId})" stroke="${P.gapStroke}" stroke-width="1"/>` + dots + `<rect x="${round(ps.x - 4)}" y="${round(ps.y - 4)}" width="${round(ps.w + 8)}" height="${round(ps.h + 8)}" fill="transparent"/></g>`;
    }
    for (const fb of placedFrames) {
      const prevFrame = prev == null ? void 0 : prev.frames.find((pf) => pf.id === fb.frame.id);
      const prevW = prevFrame ? prevFrame.phase === "params" ? fb.paramsW : fb.fullW : null;
      out += renderHeaderStackFrame(fb, prevW, P, animate, op);
    }
    for (const gap of placedGaps) {
      const owner = step.frames.find((f) => f.id === gap.frameId);
      const dimGap = owner && owner.status !== "active";
      const markup = `<rect x="${round(gap.x + 3)}" y="${round(gap.y + 3)}" width="${round(gap.w - 6)}" height="${round(gap.h - 6)}" fill="none" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 5"/>`;
      out += dimGap ? `<g opacity="${DIM}">${markup}</g>` : markup;
    }
    for (const ps of placedStructs.values()) {
      const f = step.frames.find((fr) => fr.id === ps.def.frameId);
      if (!f) continue;
      const fieldSnaps = ps.def.fieldIds.map((id) => step.slots[id]);
      const anyLive = fieldSnaps.some((sn) => (sn == null ? void 0 : sn.state) === "live");
      const anyDead = !anyLive && fieldSnaps.some((sn) => (sn == null ? void 0 : sn.state) === "dead");
      const col = anyLive ? structColor(P, ps.def) : P.deadStroke;
      const frameBox = { x: ps.x - FRAME.side, y: ps.y - 30, w: ps.w + 2 * FRAME.side, h: ps.h + 62 };
      const isDimmed = f.status === "paused" && !ps.def.fieldIds.some((id) => isSlotTargeted(step, id, scenario));
      const tearing = animate && ((op == null ? void 0 : op.kind) === "teardown" || (op == null ? void 0 : op.kind) === "return_sub") && op.frameId === ps.def.frameId;
      const tearBeg = (op == null ? void 0 : op.kind) === "return_sub" ? 0.55 : 0.12;
      const writeStruct = animate && ((op == null ? void 0 : op.kind) === "write" && op.slotId === ps.def.id || (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.destId === ps.def.id);
      const writeAt = T.writeHold + T.travel;
      let markup = rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, "none", col, 6, FRAME.stroke) + (!anyDead ? text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, anyLive ? col : P.grey, "middle") : "");
      if (tearing) {
        markup = rect(frameBox.x, frameBox.y, frameBox.w, frameBox.h, "none", col, 6, FRAME.stroke) + `<g opacity="1">${fade(1, 0, 0.45, tearBeg)}` + text(ps.x + ps.w / 2, frameBox.y + frameBox.h + 24, ps.def.name, 20, col, "middle") + `</g>`;
      } else if (writeStruct) {
        markup += `<g opacity="0">${fade(0, 1, 0.18, 0.12)}${fade(1, 0, 0.3, writeAt + 0.4)}` + rect(frameBox.x + 3, frameBox.y + 3, frameBox.w - 6, frameBox.h - 6, "none", P.write, 6, 3) + `</g>`;
      }
      if (!anyLive && !anyDead || isDimmed || anyDead) {
        markup = `<g opacity="${DIM}">${markup}</g>`;
      }
      out += markup;
    }
    for (const cell of placedCells.values()) {
      const def = cell.def;
      const snap = step.slots[def.id];
      const prevSnap = prev == null ? void 0 : prev.slots[def.id];
      const frame = step.frames.find((f) => f.id === def.frameId);
      const prevFrame = prev == null ? void 0 : prev.frames.find((f) => f.id === def.frameId);
      const justAllocatedLocal = animate && (op == null ? void 0 : op.kind) === "enter" && op.frameId === def.frameId && !def.isParam && (!prevFrame || prevFrame.phase === "params");
      const justAllocatedParam = animate && (op == null ? void 0 : op.kind) === "alloc_params" && op.frameId === def.frameId && def.isParam;
      const isUnused = snap.state === "unused";
      const isUninit = snap.state === "uninit";
      const isDead = snap.state === "dead";
      const isLive = snap.state === "live";
      const isRef = def.kind === "ref";
      const col = slotColor(P, def);
      const isWriting = animate && ((op == null ? void 0 : op.kind) === "write" && (op.slotId === def.id || def.structId && op.slotId === def.structId) || (op == null ? void 0 : op.kind) === "pass_arg" && (op.arg.destId === def.id || def.structId && op.arg.destId === def.structId));
      const isTearing = animate && ((op == null ? void 0 : op.kind) === "teardown" || (op == null ? void 0 : op.kind) === "return_sub") && op.frameId === def.frameId;
      const tearBeg = (op == null ? void 0 : op.kind) === "return_sub" ? 0.55 : 0.12;
      const writeAt = T.writeHold + T.travel;
      const framePaused = frame.status === "paused" && !isSlotTargeted(step, def.id, scenario);
      const strokeCol = isLive || isUninit ? col : P.deadStroke;
      const fillCol = isLive || isUninit ? P.panel : P.deadFill;
      const addrCol = isLive || isUninit ? P.muted : P.grey;
      const nameCol = isLive || isUninit ? col : P.grey;
      let cellMarkup = text(cell.x + 3, cell.y - 10, def.address, 15, addrCol);
      const drawBox = (fill, stroke, dashed = false) => rect(cell.x, cell.y, cell.w, cell.h, fill, "none", 0) + `<rect x="${round(cell.x + 1.5)}" y="${round(cell.y + 1.5)}" width="${round(cell.w - 3)}" height="${round(cell.h - 3)}" fill="none" stroke="${stroke}" stroke-width="3"${dashed ? ' stroke-dasharray="6 4"' : ""}/>`;
      if (isWriting && (prevSnap == null ? void 0 : prevSnap.state) === "unused") {
        cellMarkup += `<g>${hide(writeAt)}${drawBox(P.deadFill, P.deadStroke, isRef)}</g>`;
        cellMarkup += `<g opacity="0">${show(writeAt)}${drawBox(P.panel, col, isRef)}</g>`;
      } else if (isTearing && (prevSnap == null ? void 0 : prevSnap.state) === "live") {
        cellMarkup += `<g>${hide(tearBeg + 0.18)}${drawBox(P.panel, col, isRef)}</g>`;
        cellMarkup += `<g opacity="0">${show(tearBeg + 0.18)}${drawBox(P.deadFill, P.deadStroke, isRef)}</g>`;
      } else {
        cellMarkup += drawBox(fillCol, strokeCol, isRef);
      }
      if (isUninit) {
        cellMarkup += `<rect x="${round(cell.x + 3)}" y="${round(cell.y + 3)}" width="${round(cell.w - 6)}" height="${round(cell.h - 6)}" fill="url(#${uninitPatId})"/>`;
      }
      const renderVal = (val, mutedGhost = false) => {
        const size = Math.min(28, (cell.w - 14) / (Math.max(1, val.length) * CHAR));
        const c = mutedGhost || isDead || val === "?" ? P.grey : P.fg;
        const styleAttr = mutedGhost ? ' font-style="italic"' : "";
        return `<text x="0" y="${round(size * 0.34)}" font-size="${round(size)}" fill="${c}" text-anchor="middle"${styleAttr}>${esc(val)}</text>`;
      };
      const valCx = cell.x + cell.w / 2;
      const valCy = cell.y + cell.h / 2;
      const prevVal = (prevSnap == null ? void 0 : prevSnap.value) ?? null;
      const curVal = snap.value;
      if (isWriting && curVal !== null) {
        cellMarkup += `<g transform="translate(${round(valCx)} ${round(valCy)})"><g>${pulse(writeAt - 0.15)}`;
        if (prevVal !== null && prevVal !== curVal) {
          cellMarkup += `<g>${hide(writeAt)}${renderVal(prevVal)}</g>`;
        }
        cellMarkup += `<g opacity="0">${show(writeAt)}${renderVal(curVal)}</g>`;
        cellMarkup += `</g></g>`;
      } else if (isTearing && curVal !== null) {
        cellMarkup += `<g transform="translate(${round(valCx)} ${round(valCy)})"><g opacity="1">${fade(1, 0.55, 0.45, tearBeg)}${renderVal(curVal, false)}</g></g>`;
      } else if (curVal !== null) {
        const ghost = isUninit || isDead;
        const valGroup = `<g transform="translate(${round(valCx)} ${round(valCy)})">${renderVal(curVal, ghost)}</g>`;
        cellMarkup += isDead ? `<g opacity="0.55">${valGroup}</g>` : ghost ? `<g opacity="0.72">${valGroup}</g>` : valGroup;
      }
      const nameY = cell.y + cell.h + (def.structId ? 24 : 28);
      const nameSize = def.structId ? 17 : 20;
      if (isTearing) {
        cellMarkup += `<g opacity="1">${fade(1, 0, 0.42, tearBeg)}` + text(valCx, nameY, def.label, nameSize, col, "middle") + `</g>`;
      } else if (!isDead) {
        if (isWriting && (prevSnap == null ? void 0 : prevSnap.state) === "unused") {
          cellMarkup += `<g>${hide(writeAt)}${text(valCx, nameY, def.label, nameSize, P.grey, "middle")}</g><g opacity="0">${show(writeAt)}${text(valCx, nameY, def.label, nameSize, col, "middle")}</g>`;
        } else {
          cellMarkup += text(valCx, nameY, def.label, nameSize, nameCol, "middle");
        }
      }
      if (justAllocatedParam) {
        cellMarkup += `<g opacity="0">${fade(0, 1, 0.2, 0.62)}${fade(1, 0, 0.4, 1.05)}<rect x="${round(cell.x + 2)}" y="${round(cell.y + 2)}" width="${round(cell.w - 4)}" height="${round(cell.h - 4)}" fill="${col}" opacity="0.28"/><rect x="${round(cell.x + 1.5)}" y="${round(cell.y + 1.5)}" width="${round(cell.w - 3)}" height="${round(cell.h - 3)}" fill="none" stroke="${col}" stroke-width="3"/></g>`;
      }
      const hlCol = slotHighlightColor(op, def.id, scenario, P);
      if (animate && hlCol && !def.structId) {
        const hlBegin = (op == null ? void 0 : op.kind) === "deref" || (op == null ? void 0 : op.kind) === "alias" ? T.prepare + T.follow - 0.15 : 0.12;
        const hlEnd = isWriting ? writeAt + 0.4 : T.prepare + T.travel;
        cellMarkup += `<g opacity="0">${fade(0, 1, 0.18, hlBegin)}${fade(1, 0, 0.3, hlEnd)}<rect x="${round(cell.x + 3)}" y="${round(cell.y + 3)}" width="${round(cell.w - 6)}" height="${round(cell.h - 6)}" fill="${hlCol}" opacity="0.22"/><rect x="${round(cell.x + 4.5)}" y="${round(cell.y + 4.5)}" width="${round(cell.w - 9)}" height="${round(cell.h - 9)}" fill="none" stroke="${hlCol}" stroke-width="3"/></g>`;
      }
      if (((_d = step.op) == null ? void 0 : _d.kind) === "read" && step.op.ub && step.op.slotId === def.id) {
        const bw = 54;
        const bx = cell.x + cell.w - bw / 2 - 2;
        const by = cell.y - 18;
        const badge = `<rect x="${round(bx - bw / 2)}" y="${round(by - 10)}" width="${bw}" height="20" rx="4" fill="${P.panel}" stroke="${P.error}" stroke-width="1.6"/>` + text(bx, by + 4, "⚠ UB", 12, P.error, "middle");
        cellMarkup += animate ? `<g opacity="0">${fade(0, 1, 0.2, 0.18)}${badge}</g>` : badge;
      }
      if (justAllocatedLocal) {
        const targetOp = isUnused ? DIM : 1;
        out += `<g opacity="0">${fade(0, targetOp, 0.45, 0.55)}${cellMarkup}</g>`;
      } else if (justAllocatedParam) {
        out += `<g opacity="0">${fade(0, 1, 0.28, 0.12)}<animate attributeName="opacity" from="1" to="${DIM}" dur="0.38s" begin="1.02s" ${EASE} fill="freeze"/>${cellMarkup}</g>`;
      } else if (isUnused && !isWriting) {
        out += `<g opacity="${DIM}">${cellMarkup}</g>`;
      } else if (framePaused) {
        out += `<g opacity="${DIM}">${cellMarkup}</g>`;
      } else if (isDead && !isTearing) {
        out += `<g opacity="0.6">${cellMarkup}</g>`;
      } else {
        out += cellMarkup;
      }
    }
    if (animate && (op == null ? void 0 : op.kind) === "alloc_params") {
      codeRendered.allocParamCodePos.forEach((src, i) => {
        const st = placedStructs.get(src.paramId);
        const c = placedCells.get(src.paramId);
        const ex = st ? st.x + st.w / 2 : c ? c.x + c.w / 2 : null;
        const ey = st ? st.y + st.h / 2 : c ? c.y + c.h / 2 : null;
        if (ex === null || ey === null) return;
        const col = st ? structColor(P, st.def) : c ? slotColor(P, c.def) : P.write;
        const midX = (src.x + ex) / 2;
        const archY = Math.min(src.y, ey) - 36 - i * 12;
        const d = `M ${round(src.x)} ${round(src.y)} C ${round(midX)} ${round(archY)}, ${round(ex - 24)} ${round(archY)}, ${round(ex)} ${round(ey)}`;
        const beg = 0.08 + i * 0.12;
        out += `<g opacity="0">${fade(0, 0.92, 0.18, beg)}${fade(0.92, 0, 0.35, beg + 0.85)}<path d="${d}" fill="none" stroke="${col}" stroke-width="2.6" stroke-dasharray="6 4" data-grow="${round(beg)}" data-grow-dur="0.65"/></g>`;
      });
    }
    for (const cell of placedCells.values()) {
      const def = cell.def;
      if (def.kind !== "ref" && def.kind !== "ptr") continue;
      const snap = step.slots[def.id];
      const prevSnap = prev == null ? void 0 : prev.slots[def.id];
      const targetId = snap.targetId ?? (prevSnap == null ? void 0 : prevSnap.targetId);
      if (!targetId) continue;
      const to = placedCells.get(targetId);
      if (!to) continue;
      const col = slotColor(P, def);
      const isDashed = def.kind === "ref";
      const isLive = snap.state === "live" && Boolean(snap.targetId);
      const wasLive = (prevSnap == null ? void 0 : prevSnap.state) === "live" && Boolean(prevSnap.targetId);
      const sameRow = cell.row === to.row;
      let sx, sy, c1x, c1y, c2x, c2y, ex, ey;
      if (!sameRow) {
        sx = cell.x + cell.w;
        sy = cell.y + cell.h / 2;
        ex = to.x + to.w + 2;
        ey = to.y + to.h / 2;
        const loopX = Math.max(sx, ex) + 52;
        c1x = loopX;
        c1y = sy - 8;
        c2x = loopX;
        c2y = ey + 14;
      } else {
        const fb = placedFrames.find((f) => f.frame.id === def.frameId);
        sx = cell.x + cell.w - 18;
        sy = cell.y;
        ex = to.x + to.w - 18;
        ey = to.y - 2;
        const archY = ((fb == null ? void 0 : fb.y) ?? cell.y - 40) - 52;
        const spanX = sx - ex;
        c1x = sx + 4;
        c1y = archY;
        c2x = ex + spanX * 0.26;
        c2y = archY;
      }
      if (isLive) {
        const growing = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.destId === def.id;
        const following = animate && ((op == null ? void 0 : op.kind) === "deref" && op.ptrSlotId === def.id || (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === def.id);
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          dashed: isDashed,
          strokeWidth: 2.5,
          dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, def.id, scenario),
          growAt: growing ? T.writeHold + T.travel : null,
          growDur: 0.6,
          followAt: following ? T.prepare : null
        });
      } else if (snap.state === "dead" && animate && ((op == null ? void 0 : op.kind) === "teardown" || (op == null ? void 0 : op.kind) === "return_sub") && wasLive) {
        out += drawTangentArrow(sx, sy, c1x, c1y, c2x, c2y, ex, ey, col, P, {
          dashed: isDashed,
          strokeWidth: 2.5,
          fadeOutAt: op.kind === "return_sub" ? 0.55 : 0.12
        });
      }
    }
    pausedCallers.forEach((pf, idx) => {
      const sy = suspSlotY(idx, pausedCallers.length);
      const pText = pf.pausedPane;
      const pSpan = pf.callSpan;
      const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const innerExpr = exprBg(0, 0, pSpan, P, baseSize) + renderPaneText(0, 0, pText, 0, pText.length, pSpan, P, scenario, pf.id, baseSize);
      const justPushed = animate && (op == null ? void 0 : op.kind) === "push_pane" && pf.id === op.callerFrameId;
      const prevIdx = prevPausedCallers.findIndex((p) => p.id === pf.id);
      const shiftingUp = animate && (op == null ? void 0 : op.kind) === "push_pane" && prevIdx >= 0 && pausedCallers.length > prevPausedCallers.length && !justPushed;
      const shiftingDown = animate && Boolean(returningCallerFrame) && prevIdx >= 0 && prevPausedCallers.length > pausedCallers.length;
      if (justPushed) {
        const dur = 0.72;
        const beg = 0.08;
        out += `<rect x="${round(rightX)}" y="${round(activePaneY)}" width="${round(rightW)}" height="${ACTIVE_PANE_H}" rx="7" fill="url(#${stripeId})" opacity="0">` + animateAttr("y", activePaneY, sy, dur, beg) + animateAttr("width", rightW, SUSP_W, dur, beg) + animateAttr("height", ACTIVE_PANE_H, SUSP_H, dur, beg) + `<animate attributeName="opacity" from="0" to="0.95" dur="0.58s" begin="${round(beg + 0.1)}s" ${EASE} fill="freeze"/></rect><rect x="${round(rightX + 3.5)}" y="${round(activePaneY + 3.5)}" width="${round(rightW - 7)}" height="${ACTIVE_PANE_H - 7}" rx="4" fill="${P.pane}">` + animateAttr("y", activePaneY + 3.5, sy + 3.5, dur, beg) + animateAttr("width", rightW - 7, SUSP_W - 7, dur, beg) + animateAttr("height", ACTIVE_PANE_H - 7, SUSP_H - 7, dur, beg) + `</rect><g transform="translate(${round(fullTx)} ${round(fullTy)})"><animateTransform attributeName="transform" type="translate" from="${round(fullTx)} ${round(fullTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/><g transform="scale(1)"><animateTransform attributeName="transform" type="scale" from="1" to="${SUSP_SCALE}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/>` + innerExpr + `</g></g>`;
      } else if (shiftingUp) {
        const oldSy = suspSlotY(prevIdx, prevPausedCallers.length);
        const oldTy = oldSy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
        const dur = 0.72;
        const beg = 0.08;
        out += `<rect x="${round(rightX)}" y="${round(oldSy)}" width="${round(SUSP_W)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", oldSy, sy, dur, beg) + `</rect><rect x="${round(rightX + 3.5)}" y="${round(oldSy + 3.5)}" width="${round(SUSP_W - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` + animateAttr("y", oldSy + 3.5, sy + 3.5, dur, beg) + `</rect><g transform="translate(${round(smallTx)} ${round(oldTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(oldTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${dur}s" begin="${beg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})">${innerExpr}</g></g>`;
      } else if (shiftingDown) {
        const oldSy = suspSlotY(prevIdx, prevPausedCallers.length);
        const oldTy = oldSy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
        out += `<rect x="${round(rightX)}" y="${round(oldSy)}" width="${round(SUSP_W)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", oldSy, sy, returnExpDur, returnExpBeg) + `</rect><rect x="${round(rightX + 3.5)}" y="${round(oldSy + 3.5)}" width="${round(SUSP_W - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` + animateAttr("y", oldSy + 3.5, sy + 3.5, returnExpDur, returnExpBeg) + `</rect><g transform="translate(${round(smallTx)} ${round(oldTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(oldTy)}" to="${round(smallTx)} ${round(smallTy)}" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})">${innerExpr}</g></g>`;
      } else {
        out += `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(SUSP_W)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95"/><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(SUSP_W - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}"/><g transform="translate(${round(smallTx)} ${round(smallTy)}) scale(${SUSP_SCALE})">${innerExpr}</g>`;
      }
    });
    const maxLen = Math.max(step.pane.length, (prev == null ? void 0 : prev.pane.length) ?? 0, 14);
    const paneSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (maxLen * CHAR)));
    const paneChar = paneSize * CHAR;
    const tx = rightX + 20;
    const ty = activePaneY + ACTIVE_PANE_H / 2 + paneSize * 0.34;
    if (((_e = step.op) == null ? void 0 : _e.kind) === "push_pane") {
      const emptyBox = `<g opacity="0.45">${rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 7)}</g>`;
      out += animate ? `<g opacity="0">${fade(0, 1, 0.35, 0.45)}${emptyBox}</g>` : emptyBox;
    } else if (animate && (op == null ? void 0 : op.kind) === "return_sub" && prev && returningCallerFrame) {
      const prevIdx = Math.max(0, prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id));
      const sy = suspSlotY(prevIdx, prevPausedCallers.length);
      const before = returningCallerFrame.pausedPane;
      const [s, e] = op.callSpan;
      const newLen = op.value.length;
      const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(before.length, step.pane.length, 14) * CHAR)));
      const bChar = baseSize * CHAR;
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const landAt = 0.92;
      const calleeSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(prev.pane.length, 14) * CHAR)));
      const calleeTy = activePaneY + ACTIVE_PANE_H / 2 + calleeSize * 0.34;
      out += `<g opacity="1">${fade(1, 0, 0.35, 0.68)}` + rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 7) + exprBg(tx, calleeTy, prev.expr, P, calleeSize) + renderPaneText(tx, calleeTy, prev.pane, 0, prev.pane.length, prev.expr, P, scenario, prev.activeFrameId, calleeSize) + `</g>`;
      const sxLocal = s * bChar;
      const dxLocal = (newLen - (e - s)) * bChar;
      const oldCall = scaleAbout(
        renderPaneText(sxLocal, 0, before, s, e, op.callSpan, P, scenario, op.callerFrameId, baseSize),
        sxLocal + (e - s) * bChar / 2,
        -10,
        1,
        0.4,
        landAt - 0.22,
        0.22
      );
      const newVal = scaleAbout(
        renderPaneText(sxLocal, 0, step.pane, s, s + newLen, step.expr, P, scenario, op.callerFrameId, baseSize),
        sxLocal + newLen * bChar / 2,
        -10,
        0.4,
        1,
        landAt,
        0.28
      );
      const localContent = `<g>${hide(landAt)}${exprBg(0, 0, op.callSpan, P, baseSize)}</g><g opacity="0">${show(landAt)}${exprBg(0, 0, step.expr, P, baseSize)}</g>` + renderPaneText(0, 0, before, 0, s, op.callSpan, P, scenario, op.callerFrameId, baseSize) + `<g>${hide(landAt)}${oldCall}</g><g opacity="0">${show(landAt)}${newVal}</g>` + glide(
        renderPaneText(e * bChar, 0, before, e, before.length, op.callSpan, P, scenario, op.callerFrameId, baseSize),
        dxLocal,
        landAt + 0.05,
        0.3
      );
      out += `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(SUSP_W)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", sy, activePaneY, returnExpDur, returnExpBeg) + animateAttr("width", SUSP_W, rightW, returnExpDur, returnExpBeg) + animateAttr("height", SUSP_H, ACTIVE_PANE_H, returnExpDur, returnExpBeg) + `<animate attributeName="opacity" from="0.95" to="0" dur="0.45s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/></rect><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(SUSP_W - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` + animateAttr("x", rightX + 3.5, rightX, returnExpDur, returnExpBeg) + animateAttr("y", sy + 3.5, activePaneY, returnExpDur, returnExpBeg) + animateAttr("width", SUSP_W - 7, rightW, returnExpDur, returnExpBeg) + animateAttr("height", SUSP_H - 7, ACTIVE_PANE_H, returnExpDur, returnExpBeg) + `</rect><g transform="translate(${round(smallTx)} ${round(smallTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})"><animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/>` + localContent + `</g></g>`;
      const fromX = tx + (prev.expr ? (prev.expr[0] + prev.expr[1]) / 2 : prev.pane.length - 1) * calleeSize * CHAR;
      const fromY = calleeTy - 10;
      const toX = smallTx + (s + e) / 2 * bChar * SUSP_SCALE;
      const toY = smallTy - 8 * SUSP_SCALE;
      const midY = (fromY + toY) / 2;
      out += flyingPill(
        op.value,
        P.vars[4],
        `M ${round(fromX)} ${round(fromY)} C ${round(fromX)} ${round(midY)}, ${round(toX)} ${round(midY)}, ${round(toX)} ${round(toY)}`,
        0.1,
        0.8,
        landAt,
        P,
        paneSize
      );
    } else if (animate && (op == null ? void 0 : op.kind) === "teardown" && returningCallerFrame && prev) {
      const prevIdx = Math.max(0, prevPausedCallers.findIndex((f) => f.id === returningCallerFrame.id));
      const sy = suspSlotY(prevIdx, prevPausedCallers.length);
      const pText = step.pane;
      const baseSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 40) / (Math.max(pText.length, 14) * CHAR)));
      const smallTx = rightX + 16;
      const smallTy = sy + SUSP_H / 2 + baseSize * SUSP_SCALE * 0.34;
      const fullTx = rightX + 20;
      const fullTy = activePaneY + ACTIVE_PANE_H / 2 + baseSize * 0.34;
      const innerExpr = renderPaneText(0, 0, pText, 0, pText.length, step.expr, P, scenario, step.activeFrameId, baseSize);
      out += `<rect x="${round(rightX)}" y="${round(sy)}" width="${round(SUSP_W)}" height="${SUSP_H}" rx="7" fill="url(#${stripeId})" opacity="0.95">` + animateAttr("y", sy, activePaneY, returnExpDur, returnExpBeg) + animateAttr("width", SUSP_W, rightW, returnExpDur, returnExpBeg) + animateAttr("height", SUSP_H, ACTIVE_PANE_H, returnExpDur, returnExpBeg) + `<animate attributeName="opacity" from="0.95" to="0" dur="0.45s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/></rect><rect x="${round(rightX + 3.5)}" y="${round(sy + 3.5)}" width="${round(SUSP_W - 7)}" height="${SUSP_H - 7}" rx="4" fill="${P.pane}">` + animateAttr("x", rightX + 3.5, rightX, returnExpDur, returnExpBeg) + animateAttr("y", sy + 3.5, activePaneY, returnExpDur, returnExpBeg) + animateAttr("width", SUSP_W - 7, rightW, returnExpDur, returnExpBeg) + animateAttr("height", SUSP_H - 7, ACTIVE_PANE_H, returnExpDur, returnExpBeg) + `</rect><g transform="translate(${round(smallTx)} ${round(smallTy)})"><animateTransform attributeName="transform" type="translate" from="${round(smallTx)} ${round(smallTy)}" to="${round(fullTx)} ${round(fullTy)}" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/><g transform="scale(${SUSP_SCALE})"><animateTransform attributeName="transform" type="scale" from="${SUSP_SCALE}" to="1" dur="${returnExpDur}s" begin="${returnExpBeg}s" ${EASE} fill="freeze"/>` + innerExpr + `</g></g>`;
    } else if (animate && (op == null ? void 0 : op.kind) === "enter") {
      const srcLineStr = scenario.source[step.line] ?? "";
      const srcLead = srcLineStr.length - srcLineStr.trimStart().length;
      const srcX = codeX + CODE_GUTTER + 18 + srcLead * CODE_CHAR;
      const srcY = clampCodeY(codeRendered.lineYs[step.line]);
      const scale = CODE_SIZE / paneSize;
      const beg = 0.65;
      const dur = 0.85;
      out += rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 7) + `<g opacity="0">${show(beg)}<animateMotion dur="${round(dur)}s" begin="${round(beg)}s" path="M ${round(srcX)} ${round(srcY)} L ${round(tx)} ${round(ty)}" keyPoints="0;1" ${EASE} fill="freeze"/><g transform="scale(${round(scale)})"><animateTransform attributeName="transform" type="scale" from="${round(scale)}" to="1" begin="${round(beg)}s" dur="${round(dur)}s" ${EASE} fill="freeze"/>` + exprBg(0, 0, step.expr, P, paneSize) + renderPaneText(0, 0, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize) + `</g></g>`;
    } else if (step.implicitReturn) {
      const codeText = step.implicitReturn.codeText;
      const pMarkup = rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 7) + `<text x="${round(tx)}" y="${round(ty)}" font-size="${round(paneSize)}" fill="${P.vars[4]}" font-style="italic">${esc(codeText)}</text><text x="${round(tx + (codeText.length + 2) * paneChar)}" y="${round(ty)}" font-size="${round(paneSize * 0.78)}" fill="${P.muted}" font-style="italic">/* implicit */</text>`;
      out += animate && (op == null ? void 0 : op.kind) === "implicit_return" ? `<g opacity="0">${fade(0, 1, 0.35, 0.25)}${pMarkup}</g>` : pMarkup;
    } else {
      let pMarkup = rect(rightX, activePaneY, rightW, ACTIVE_PANE_H, P.pane, "none", 7);
      pMarkup += exprBg(tx, ty, step.expr, P, paneSize);
      if (animate && op && prev && (op.kind === "read" || op.kind === "addr" || op.kind === "eval" || op.kind === "return_eval")) {
        const before = prev.pane;
        const [s, e] = op.span;
        const newText = op.value;
        const at = op.kind === "eval" ? T.evaluate : T.prepare + T.travel;
        const sx = tx + s * paneChar;
        const dx = (newText.length - (e - s)) * paneChar;
        const markColor = op.kind === "read" && op.ub ? P.error : op.kind === "eval" ? P.fg : P.read;
        const markFill = op.kind === "eval" ? P.derefFill : P.readFill;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.18, 0.1)}${fade(1, 0, 0.25, at - 0.05)}${markBox(sx, ty, (e - s) * paneChar, markColor, markFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
        const oldPart = scaleAbout(
          renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize),
          sx + (e - s) * paneChar / 2,
          ty - 10,
          1,
          0.4,
          at - 0.22,
          0.22
        );
        const newPart = scaleAbout(
          renderPaneText(sx, ty, step.pane, s, s + newText.length, step.expr, P, scenario, step.activeFrameId, paneSize),
          sx + newText.length * paneChar / 2,
          ty - 10,
          0.4,
          1,
          at,
          0.28
        );
        pMarkup += `<g>${hide(at)}${oldPart}</g>`;
        pMarkup += `<g opacity="0">${show(at)}${newPart}</g>`;
        pMarkup += glide(
          renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
          dx,
          at + 0.05,
          0.3
        );
      } else if (animate && op && prev && (op.kind === "alias" || op.kind === "deref")) {
        const before = prev.pane;
        const [s, e] = op.span;
        const at = T.prepare + T.follow;
        const sx = tx + s * paneChar;
        const dx = (op.replacement.length - (e - s)) * paneChar;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.18, 0.1)}${fade(1, 0, 0.25, at - 0.05)}${markBox(sx, ty, (e - s) * paneChar, P.fg, P.derefFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
        pMarkup += `<g>${hide(at)}${renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
        pMarkup += `<g opacity="0">${show(at)}${renderPaneText(sx, ty, step.pane, s, s + op.replacement.length, step.expr, P, scenario, step.activeFrameId, paneSize)}</g>`;
        pMarkup += glide(
          renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
          dx,
          at + 0.05,
          0.3
        );
      } else if (animate && ((op == null ? void 0 : op.kind) === "write" || (op == null ? void 0 : op.kind) === "pass_arg")) {
        const [s, e] = op.kind === "write" ? op.span : op.arg.fromSpan;
        pMarkup += `<g opacity="0">${fade(0, 1, 0.18, 0.1)}${fade(1, 0, 0.3, T.writeHold + T.travel)}${markBox(tx + s * paneChar, ty, (e - s) * paneChar, P.write, P.writeFill)}</g>`;
        pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
      } else {
        pMarkup += renderPaneText(tx, ty, step.pane, 0, step.pane.length, step.expr, P, scenario, step.activeFrameId, paneSize);
      }
      if (animate && (op == null ? void 0 : op.kind) === "copy") {
        out += `<g opacity="0">${fade(0, 1, 0.35, 0.3)}${pMarkup}</g>`;
      } else {
        out += pMarkup;
      }
    }
    const boxCentreOf = (id, isStruct) => {
      if (isStruct) {
        const st = placedStructs.get(id);
        return st ? [st.x + st.w / 2, st.y + st.h / 2] : null;
      }
      const c = placedCells.get(id);
      return c ? [c.x + c.w / 2, c.y + c.h / 2] : null;
    };
    if (animate && op) {
      const flightTy = ty - 10;
      const spanCx = (sp) => tx + (sp[0] + sp[1]) / 2 * paneChar;
      const p = (...vals) => vals.map(round).join(" ");
      const midY = memBottomY + 10;
      if (op.kind === "read" || op.kind === "return_eval" && op.readSlotId) {
        const sid = op.kind === "read" ? op.slotId : op.readSlotId;
        const pt = boxCentreOf(sid, op.kind === "read" && op.isStruct);
        if (pt) {
          const [sx, sy] = pt;
          const dx = spanCx(op.span);
          const col = op.kind === "read" && op.ub ? P.error : P.read;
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
        const c = placedCells.get(op.slotId);
        if (c) {
          const sx = c.x + 16;
          const sy = c.y - 10;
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
        const pt = boxCentreOf(op.slotId, op.isStruct);
        if (pt) {
          const sx = spanCx(op.span);
          const [ex, ey] = pt;
          out += flyingPill(
            op.value,
            P.write,
            `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.writeHold,
            T.travel,
            T.writeHold + T.travel,
            P,
            paneSize
          );
        }
      } else if (op.kind === "pass_arg") {
        const pt = boxCentreOf(op.arg.destId, op.arg.isStruct);
        if (pt) {
          const sx = spanCx(op.arg.fromSpan);
          const [ex, ey] = pt;
          out += flyingPill(
            op.arg.value,
            P.write,
            `M ${p(sx, flightTy)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.writeHold,
            T.travel,
            T.writeHold + T.travel,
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
      codeScroll: codeRendered.scrollInfo,
      lineYs: codeRendered.lineYs,
      implicitZones: codeRendered.implicitZones,
      svg: out,
      tooltips
    };
  }
  const DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION = 0.76;
  class ProtoPlayer {
    constructor(host, scenario, opts2, initialIndex = 0) {
      __publicField(this, "host");
      __publicField(this, "scenario");
      __publicField(this, "opts");
      __publicField(this, "index");
      __publicField(this, "codeScrollY", 0);
      __publicField(this, "lastScrollInfo", null);
      __publicField(this, "lastStageWidth", 1);
      __publicField(this, "lastStageHeight", 1);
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
      __publicField(this, "controlsEl");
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
      this.opts = { ...opts2 };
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
      this.controlsEl = root.querySelector(".cv-controls");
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
        var _a, _b;
        const impEl = (_a = ev.target) == null ? void 0 : _a.closest("[data-implicit-frame]");
        if (impEl == null ? void 0 : impEl.dataset.implicitFrame) {
          this.jumpToImplicitReturn(impEl.dataset.implicitFrame);
          return;
        }
        const el = (_b = ev.target) == null ? void 0 : _b.closest("[data-line]");
        if ((el == null ? void 0 : el.dataset.line) !== void 0) {
          this.jumpToLine(Number(el.dataset.line));
        }
      });
      this.svg.addEventListener(
        "wheel",
        (ev) => {
          const info = this.lastScrollInfo;
          if (!info || info.maxScroll <= 0) return;
          const rect2 = this.svg.getBoundingClientRect();
          if (rect2.width <= 0) return;
          const scale = this.lastStageWidth / rect2.width;
          const svgX = (ev.clientX - rect2.left) * scale;
          const svgY = (ev.clientY - rect2.top) * scale;
          if (svgX < info.x || svgX > info.x + info.w || svgY < info.y || svgY > info.y + info.viewH) return;
          const next = Math.max(0, Math.min(info.maxScroll, this.codeScrollY + ev.deltaY * scale * 0.7));
          if (Math.abs(next - this.codeScrollY) > 0.5) {
            ev.preventDefault();
            this.codeScrollY = next;
            this.render(this.animated, false);
            if (this.animated) this.seek(this.elapsed);
          }
        },
        { passive: false }
      );
      this.svg.addEventListener("pointerdown", (ev) => {
        var _a;
        const thumb = (_a = ev.target) == null ? void 0 : _a.closest(".proto-scroll-thumb");
        const info = this.lastScrollInfo;
        if (!thumb || !info || info.maxScroll <= 0) return;
        ev.preventDefault();
        const startY = ev.clientY;
        const startScroll = this.codeScrollY;
        const rect2 = this.svg.getBoundingClientRect();
        const scale = this.lastStageWidth / Math.max(1, rect2.width);
        const trackH = info.viewH - 20;
        const thumbH = Math.max(36, Math.round(info.viewH / info.contentH * trackH));
        const travelPx = Math.max(1, trackH - thumbH);
        const onMove = (me) => {
          const dySvg = (me.clientY - startY) * scale;
          const next = Math.max(0, Math.min(info.maxScroll, startScroll + dySvg / travelPx * info.maxScroll));
          if (Math.abs(next - this.codeScrollY) > 0.5) {
            this.codeScrollY = next;
            this.render(this.animated, false);
            if (this.animated) this.seek(this.elapsed);
          }
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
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
    applyViewportHeightCap() {
      const controlsH = (this.controlsEl.offsetHeight || 78) + (this.captionEl.offsetHeight || 34) + 2;
      const maxPlayerH = Math.floor(window.innerHeight * DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION);
      const maxStageH = Math.max(220, maxPlayerH - controlsH);
      let maxWidth = Math.ceil(this.lastStageWidth * MAX_SCALE);
      if (this.lastStageHeight > 0) {
        const heightLimitedW = Math.floor(maxStageH * this.lastStageWidth / this.lastStageHeight);
        maxWidth = Math.min(maxWidth, heightLimitedW);
      }
      this.svg.style.maxWidth = `min(100%, ${Math.max(1, maxWidth)}px)`;
    }
    ensureActiveLineVisible(info) {
      if (info.maxScroll <= 0) {
        this.codeScrollY = 0;
        return false;
      }
      const step = this.scenario.steps[this.index];
      const targetLine = step.implicitReturn ? step.implicitReturn.closeBraceLine : step.line;
      const rawY = info.rawLineOffsets[targetLine] ?? 0;
      const padTop = 76;
      const padBottom = 62;
      let next = this.codeScrollY;
      if (rawY - next < padTop) {
        next = Math.max(0, rawY - padTop);
      } else if (rawY - next > info.viewH - padBottom) {
        next = Math.min(info.maxScroll, rawY - (info.viewH - padBottom));
      }
      if (Math.abs(next - this.codeScrollY) > 1) {
        this.codeScrollY = next;
        return true;
      }
      return false;
    }
    showTooltip(data, anchor) {
      this.tipEl.innerHTML = data.entries.map(
        (e) => `<div class="proto-tip-line"><span class="proto-tip-range">${esc(e.range)}</span><span class="proto-tip-lbl">${esc(e.label)}</span></div>`
      ).join("");
      this.tipEl.hidden = false;
      const viewRect = this.viewEl.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const tipW = this.tipEl.offsetWidth;
      const tipH = this.tipEl.offsetHeight;
      let left = anchorRect.left - viewRect.left + anchorRect.width / 2 - tipW / 2;
      left = Math.max(10, Math.min(viewRect.width - tipW - 10, left));
      let top = anchorRect.bottom - viewRect.top + 8;
      if (top + tipH > viewRect.height - 8) {
        top = Math.max(8, anchorRect.top - viewRect.top - tipH - 8);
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
    updateOptions(opts2) {
      this.opts = { ...opts2 };
      this.render(this.animated, false);
      if (this.animated) this.seek(this.elapsed);
    }
    refreshTheme() {
      this.readPalette();
      this.render(this.animated, false);
      if (this.animated) this.seek(this.elapsed);
    }
    render(animate, autoScroll = true) {
      var _a;
      this.hideTooltip();
      let res = renderUnified({
        scenario: this.scenario,
        stepIndex: this.index,
        P: this.P,
        animate,
        spacing: this.opts.spacing,
        stackLayout: this.opts.stackLayout,
        codeScrollY: this.codeScrollY
      });
      if (autoScroll && this.ensureActiveLineVisible(res.codeScroll)) {
        res = renderUnified({
          scenario: this.scenario,
          stepIndex: this.index,
          P: this.P,
          animate,
          spacing: this.opts.spacing,
          stackLayout: this.opts.stackLayout,
          codeScrollY: this.codeScrollY
        });
      }
      this.animated = animate;
      this.tooltips = res.tooltips;
      this.lastScrollInfo = res.codeScroll;
      this.lastStageWidth = Math.ceil(res.width);
      this.lastStageHeight = Math.ceil(res.height);
      this.svg.setAttribute("viewBox", `0 0 ${this.lastStageWidth} ${this.lastStageHeight}`);
      this.applyViewportHeightCap();
      this.sceneG.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + res.svg;
      const clipAttr = ` clip-path="url(#cv-code-clip-${esc(this.scenario.id)})"`;
      const hitW = res.codeW - (res.codeScroll.maxScroll > 0 ? 30 : 20);
      const lineHitRects = res.lineYs.map(
        (ly, i) => `<rect class="cv-line" data-line="${i}" x="${res.codeX + 10}" y="${ly - 28}" width="${hitW}" height="34" rx="6"/>`
      ).join("");
      const activeImplicitId = ((_a = this.scenario.steps[this.index].implicitReturn) == null ? void 0 : _a.frameId) ?? null;
      const implicitHitRects = res.implicitZones.map((z) => {
        const pillW = Math.max(102, Math.ceil(z.codeText.length * 18 * CHAR + 20));
        const hintMarkup = activeImplicitId === z.frameId ? "" : `<rect class="proto-implicit-hint" x="${z.indentX - 6}" y="${z.midY - 12}" width="${pillW}" height="24" rx="5" fill="${this.P.highlight}" stroke="${this.P.vars[4]}" stroke-width="1.2" stroke-dasharray="4 3"/><text class="proto-implicit-hint" x="${z.indentX + 2}" y="${z.midY + 6}" font-size="18" fill="${this.P.vars[4]}" font-style="italic">${esc(z.codeText)}</text>`;
        return `<g class="proto-implicit-zone" data-implicit-frame="${esc(z.frameId)}" tabindex="0" role="button" aria-label="Jump to implicit ${esc(z.codeText)} in ${esc(z.frameId)}"><rect class="proto-implicit-hit" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="5" fill="transparent"/>` + hintMarkup + `</g>`;
      }).join("");
      this.linesG.innerHTML = `<g${clipAttr}>${lineHitRects}${implicitHitRects}</g>`;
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
        const dur = grow ? Number(path.dataset.growDur || 0.6) : T.follow;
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
      this.render(false, true);
    }
    playStep(idx, continuous) {
      this.stop();
      this.index = Math.max(0, Math.min(this.scenario.steps.length - 1, idx));
      if (this.instant) {
        this.render(false, true);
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
      this.render(true, true);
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
      const idx = this.scenario.steps.findIndex((s, i) => i > this.index && s.line === line && !s.implicitReturn);
      const target = idx >= 0 ? idx : this.scenario.steps.findIndex((s) => s.line === line && !s.implicitReturn);
      if (target >= 0) {
        this.stop();
        this.settle(target);
      }
    }
    jumpToImplicitReturn(frameId) {
      const target = this.scenario.steps.findIndex((s) => {
        var _a;
        return ((_a = s.implicitReturn) == null ? void 0 : _a.frameId) === frameId;
      });
      if (target >= 0) {
        this.playStep(target, false);
      }
    }
  }
  const params = new URLSearchParams(location.search);
  const opts = {
    spacing: params.get("spacing") === "original" ? "original" : "flush",
    stackLayout: params.get("frames") === "stacked" ? "stacked" : "horizontal"
  };
  const sectionsEl = document.getElementById("sections");
  const framesBtn = document.getElementById("frames");
  const spacingBtn = document.getElementById("spacing");
  const themeBtn = document.getElementById("theme");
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
    players.push(new ProtoPlayer(box, sc, opts, 0));
  }
  function syncBar() {
    framesBtn.textContent = `frames: ${opts.stackLayout}`;
    spacingBtn.textContent = opts.spacing === "flush" ? "cells: flush" : "cells: GAP";
    const url = new URL(location.href);
    url.searchParams.set("frames", opts.stackLayout);
    url.searchParams.set("spacing", opts.spacing);
    history.replaceState(null, "", url);
  }
  syncBar();
  function applyAll() {
    syncBar();
    for (const p of players) p.updateOptions(opts);
  }
  framesBtn.addEventListener("click", () => {
    opts.stackLayout = opts.stackLayout === "horizontal" ? "stacked" : "horizontal";
    applyAll();
  });
  spacingBtn.addEventListener("click", () => {
    opts.spacing = opts.spacing === "flush" ? "original" : "flush";
    applyAll();
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    for (const p of players) p.refreshTheme();
  });
  window.addEventListener("resize", () => {
    for (const p of players) p.applyViewportHeightCap();
  });
})();
