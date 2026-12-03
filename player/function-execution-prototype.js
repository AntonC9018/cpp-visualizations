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
  const settle = (markup, from, begin) => from ? `<g transform="translate(${round(from)} 0)"><animateTransform attributeName="transform" type="translate" from="${round(from)} 0" to="0 0" begin="${round(begin)}s" dur="0.3s" ${EASE} fill="freeze"/>${markup}</g>` : markup;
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
  function cloneFrames(frames, patches = {}, append) {
    const out = frames.map((f) => ({
      ...f,
      paramIds: [...f.paramIds],
      localIds: [...f.localIds],
      ...patches[f.id] ?? {}
    }));
    if (append) out.push(append);
    return out;
  }
  function initSlots(order) {
    const s = {};
    for (const id of order) s[id] = { state: "unborn", value: null };
    return s;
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
      "main.x": { id: "main.x", frameId: "main", name: "x", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "main.y": { id: "main.y", frameId: "main", name: "y", type: "int", kind: "val", isParam: false, address: 68, size: 4, colorIdx: 1 },
      "main.s": { id: "main.s", frameId: "main", name: "s", type: "int", kind: "val", isParam: false, address: 72, size: 4, colorIdx: 2 },
      "add.a": { id: "add.a", frameId: "add", name: "a", type: "int", kind: "val", isParam: true, paramIndex: 0, address: 76, size: 4, colorIdx: 3 },
      "add.b": { id: "add.b", frameId: "add", name: "b", type: "int", kind: "val", isParam: true, paramIndex: 1, address: 80, size: 4, colorIdx: 4 },
      "add.sum": { id: "add.sum", frameId: "add", name: "sum", type: "int", kind: "val", isParam: false, address: 84, size: 4, colorIdx: 0 }
    };
    const slotOrder = ["main.x", "main.y", "main.s", "add.a", "add.b", "add.sum"];
    const addScope = { frameId: "add", names: { a: "add.a", b: "add.b", sum: "add.sum" } };
    const mainScope = { frameId: "main", names: { x: "main.x", y: "main.y", s: "main.s" } };
    const lineScopes = [addScope, addScope, addScope, addScope, mainScope, mainScope, mainScope, mainScope, mainScope];
    const mainFrame = {
      id: "main",
      fnName: "main",
      signature: "int main()",
      returnType: "int",
      status: "active",
      paramIds: [],
      localIds: ["main.x", "main.y", "main.s"]
    };
    const addFrame = {
      id: "add",
      fnName: "add",
      signature: "int add(int a, int b)",
      returnType: "int",
      status: "active",
      paramIds: ["add.a", "add.b"],
      localIds: ["add.sum"]
    };
    const s0 = cloneSlots(initSlots(slotOrder), {
      "main.x": { state: "live", value: "1" }
    });
    const s1 = cloneSlots(s0, { "main.y": { state: "live", value: "6" } });
    const s2 = cloneSlots(s1, { "main.s": { state: "live", value: "?" } });
    const s5 = cloneSlots(s2, {
      "add.a": { state: "live", value: "?" },
      "add.b": { state: "live", value: "?" }
    });
    const s6 = cloneSlots(s5, { "add.a": { state: "live", value: "1" } });
    const s7 = cloneSlots(s6, { "add.b": { state: "live", value: "6" } });
    const s8 = cloneSlots(s7, { "add.sum": { state: "live", value: "?" } });
    const s12 = cloneSlots(s8, { "add.sum": { state: "live", value: "7" } });
    const s16 = cloneSlots(s12, {
      "add.a": { state: "dead", value: "1" },
      "add.b": { state: "dead", value: "6" },
      "add.sum": { state: "dead", value: "7" }
    });
    const s17 = cloneSlots(s16, { "main.s": { state: "live", value: "7" } });
    const callPaneDone = "int s = add(1, 6)";
    const arg0 = {
      paramIndex: 0,
      paramId: "add.a",
      paramName: "a",
      paramType: "int",
      argText: "1",
      fromSpan: spanOf(callPaneDone, "1"),
      kind: "val"
    };
    const arg1 = {
      paramIndex: 1,
      paramId: "add.b",
      paramName: "b",
      paramType: "int",
      argText: "6",
      fromSpan: spanOf(callPaneDone, "6"),
      kind: "val"
    };
    const args = [arg0, arg1];
    const fMainOnly = [mainFrame];
    const fCalling = cloneFrames(
      fMainOnly,
      {
        main: {
          status: "paused",
          pausedLine: 7,
          pausedPane: callPaneDone,
          callSpan: spanOf(callPaneDone, "add(1, 6)")
        }
      },
      addFrame
    );
    const fReturnedAlive = cloneFrames(fCalling, {
      main: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      add: { status: "paused" }
    });
    const fAfterTeardown = cloneFrames(fReturnedAlive, {
      add: { status: "dead" }
    });
    const steps = [
      {
        line: 5,
        activeFrameId: "main",
        frames: fMainOnly,
        slots: s0,
        pane: "int x = 1",
        expr: spanOf("int x = 1", "1"),
        op: null,
        caption: "main starts with x = 1."
      },
      {
        line: 6,
        activeFrameId: "main",
        frames: fMainOnly,
        slots: s1,
        pane: "int y = 6",
        expr: spanOf("int y = 6", "6"),
        op: { kind: "write", slotId: "main.y", value: "6", span: spanOf("int y = 6", "6"), destSpan: spanOf("int y = 6", "y") },
        caption: "Allocate y and store 6."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fMainOnly,
        slots: s2,
        pane: "int s = add(x, y)",
        expr: spanOf("int s = add(x, y)", "add(x, y)"),
        op: { kind: "alloc", slotId: "main.s" },
        caption: "Allocate result cell s (garbage ?) before evaluating add(x, y)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fMainOnly,
        slots: s2,
        pane: "int s = add(1, y)",
        expr: spanOf("int s = add(1, y)", "add(1, y)"),
        op: { kind: "read", slotId: "main.x", value: "1", span: spanOf("int s = add(x, y)", "x") },
        caption: "Evaluate first argument: read x → 1."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fMainOnly,
        slots: s2,
        pane: callPaneDone,
        expr: spanOf(callPaneDone, "add(1, 6)"),
        op: { kind: "read", slotId: "main.y", value: "6", span: spanOf("int s = add(1, y)", "y") },
        caption: "Evaluate second argument: read y → 6."
      },
      {
        line: 7,
        activeFrameId: "add",
        frames: fCalling,
        slots: s5,
        pane: callPaneDone,
        expr: spanOf(callPaneDone, "add(1, 6)"),
        handoff: { callerPane: callPaneDone, calleeFrameId: "add", args, passedCount: 0 },
        op: { kind: "call_alloc", frameId: "add", callerFrameId: "main", args },
        caption: "Call add: allocate empty parameter cells a and b in declaration order."
      },
      {
        line: 0,
        activeFrameId: "add",
        frames: fCalling,
        slots: s6,
        pane: callPaneDone,
        expr: spanOf(callPaneDone, "add(1, 6)"),
        handoff: { callerPane: callPaneDone, calleeFrameId: "add", args, passedCount: 1 },
        op: { kind: "pass_arg", frameId: "add", arg: arg0, args },
        caption: "Copy argument 1 into parameter a (position 1)."
      },
      {
        line: 0,
        activeFrameId: "add",
        frames: fCalling,
        slots: s7,
        pane: callPaneDone,
        expr: spanOf(callPaneDone, "add(1, 6)"),
        handoff: { callerPane: callPaneDone, calleeFrameId: "add", args, passedCount: 2 },
        op: { kind: "pass_arg", frameId: "add", arg: arg1, args },
        caption: "Copy argument 6 into parameter b (position 2)."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: fCalling,
        slots: s8,
        pane: "int sum = a + b",
        expr: spanOf("int sum = a + b", "a + b"),
        op: { kind: "enter", frameId: "add", allocSlotId: "add.sum" },
        caption: "Enter add: allocate local sum (?)."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: fCalling,
        slots: s8,
        pane: "int sum = 1 + b",
        expr: spanOf("int sum = 1 + b", "1 + b"),
        op: { kind: "read", slotId: "add.a", value: "1", span: spanOf("int sum = a + b", "a", 8) },
        caption: "Read parameter a → 1."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: fCalling,
        slots: s8,
        pane: "int sum = 1 + 6",
        expr: spanOf("int sum = 1 + 6", "1 + 6"),
        op: { kind: "read", slotId: "add.b", value: "6", span: spanOf("int sum = 1 + b", "b", 8) },
        caption: "Read parameter b → 6."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: fCalling,
        slots: s8,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "eval", value: "7", span: spanOf("int sum = 1 + 6", "1 + 6") },
        caption: "Evaluate 1 + 6 → 7."
      },
      {
        line: 1,
        activeFrameId: "add",
        frames: fCalling,
        slots: s12,
        pane: "int sum = 7",
        expr: spanOf("int sum = 7", "7"),
        op: { kind: "write", slotId: "add.sum", value: "7", span: spanOf("int sum = 7", "7"), destSpan: spanOf("int sum = 7", "sum") },
        caption: "Store 7 in local sum."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: fCalling,
        slots: s12,
        pane: "return sum",
        expr: spanOf("return sum", "sum"),
        op: { kind: "copy" },
        caption: "Reach return statement."
      },
      {
        line: 2,
        activeFrameId: "add",
        frames: fCalling,
        slots: s12,
        pane: "return 7",
        expr: spanOf("return 7", "7"),
        returnCarry: { fromFrameId: "add", value: "7", phase: "holding" },
        op: { kind: "return_eval", frameId: "add", value: "7", span: spanOf("return sum", "sum"), readSlotId: "add.sum" },
        caption: "Read sum → 7 and save 7 as the call result."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fReturnedAlive,
        slots: s12,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        returnCarry: { fromFrameId: "add", value: "7", phase: "substituting" },
        op: { kind: "return_sub", frameId: "add", callerFrameId: "main", value: "7", callSpan: spanOf(callPaneDone, "add(1, 6)") },
        caption: "Replace add(1, 6) at the call site with 7 (before tearing down add)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fAfterTeardown,
        slots: s16,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "teardown", frameId: "add", callerFrameId: "main" },
        caption: "add ends: names a, b, sum disappear (their values linger in memory)."
      },
      {
        line: 7,
        activeFrameId: "main",
        frames: fAfterTeardown,
        slots: s17,
        pane: "int s = 7",
        expr: spanOf("int s = 7", "7"),
        op: { kind: "write", slotId: "main.s", value: "7", span: spanOf("int s = 7", "7"), destSpan: spanOf("int s = 7", "s") },
        caption: "Write returned value 7 into s."
      }
    ];
    return {
      id: "add",
      title: "1. Value parameters & return value",
      note: "Mirrors Video 11 & Lab 06: result cell allocated first (?), args evaluated and copied by position, body local created, return value replaces call site before locals vanish.",
      source,
      lineScopes,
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
      "main.a": { id: "main.a", frameId: "main", name: "a", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "bump.a": { id: "bump.a", frameId: "bump", name: "a", type: "int", kind: "val", isParam: true, paramIndex: 0, address: 68, size: 4, colorIdx: 1 }
    };
    const slotOrder = ["main.a", "bump.a"];
    const bumpScope = { frameId: "bump", names: { a: "bump.a" } };
    const mainScope = { frameId: "main", names: { a: "main.a" } };
    const lineScopes = [bumpScope, bumpScope, bumpScope, mainScope, mainScope, mainScope, mainScope];
    const mainFrame = {
      id: "main",
      fnName: "main",
      signature: "int main()",
      returnType: "int",
      status: "active",
      paramIds: [],
      localIds: ["main.a"]
    };
    const bumpFrame = {
      id: "bump",
      fnName: "bump",
      signature: "void bump(int a)",
      returnType: "void",
      status: "active",
      paramIds: ["bump.a"],
      localIds: []
    };
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "5" } });
    const s3 = cloneSlots(s0, { "bump.a": { state: "live", value: "?" } });
    const s4 = cloneSlots(s3, { "bump.a": { state: "live", value: "5" } });
    const s8 = cloneSlots(s4, { "bump.a": { state: "live", value: "6" } });
    const s9 = cloneSlots(s8, { "bump.a": { state: "dead", value: "6" } });
    const arg0 = {
      paramIndex: 0,
      paramId: "bump.a",
      paramName: "a",
      paramType: "int",
      argText: "5",
      fromSpan: spanOf("bump(5)", "5"),
      kind: "val"
    };
    const args = [arg0];
    const fMain = [mainFrame];
    const fCalling = cloneFrames(
      fMain,
      { main: { status: "paused", pausedLine: 5, pausedPane: "bump(5)", callSpan: [0, 7] } },
      bumpFrame
    );
    const fDone = cloneFrames(fCalling, {
      main: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      bump: { status: "dead" }
    });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "int a = 5",
        expr: spanOf("int a = 5", "5"),
        op: null,
        caption: "main has local a = 5 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "bump(a)",
        expr: spanOf("bump(a)", "a"),
        op: { kind: "copy" },
        caption: "Call bump(a)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "bump(5)",
        expr: spanOf("bump(5)", "bump(5)"),
        op: { kind: "read", slotId: "main.a", value: "5", span: spanOf("bump(a)", "a") },
        caption: "Evaluate argument a → 5."
      },
      {
        line: 5,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s3,
        pane: "bump(5)",
        expr: spanOf("bump(5)", "bump(5)"),
        handoff: { callerPane: "bump(5)", calleeFrameId: "bump", args, passedCount: 0 },
        op: { kind: "call_alloc", frameId: "bump", callerFrameId: "main", args },
        caption: "Allocate a separate parameter cell a in bump (address 68, ?)."
      },
      {
        line: 0,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s4,
        pane: "bump(5)",
        expr: spanOf("bump(5)", "bump(5)"),
        handoff: { callerPane: "bump(5)", calleeFrameId: "bump", args, passedCount: 1 },
        op: { kind: "pass_arg", frameId: "bump", arg: arg0, args },
        caption: "Copy 5 into bump’s a."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s4,
        pane: "a = a + 1",
        expr: spanOf("a = a + 1", "a + 1"),
        op: { kind: "enter", frameId: "bump" },
        caption: "Enter bump: a refers to bump’s local at 68, not main’s a."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s4,
        pane: "a = 5 + 1",
        expr: spanOf("a = 5 + 1", "5 + 1"),
        op: { kind: "read", slotId: "bump.a", value: "5", span: spanOf("a = a + 1", "a", 3) },
        caption: "Read bump’s a → 5."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s4,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "eval", value: "6", span: spanOf("a = 5 + 1", "5 + 1") },
        caption: "Evaluate 5 + 1 → 6."
      },
      {
        line: 1,
        activeFrameId: "bump",
        frames: fCalling,
        slots: s8,
        pane: "a = 6",
        expr: spanOf("a = 6", "6"),
        op: { kind: "write", slotId: "bump.a", value: "6", span: spanOf("a = 6", "6"), destSpan: [0, 1] },
        caption: "Write 6 into bump’s a (main’s a stays 5!)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fDone,
        slots: s9,
        pane: "bump(5)",
        op: { kind: "teardown", frameId: "bump", callerFrameId: "main" },
        caption: "void bump returns: its a vanishes (6 lingers), main’s a is still 5."
      }
    ];
    return {
      id: "bump",
      title: "2. Void function & shadowed parameter name",
      note: "Same variable name `a` in both caller and callee: separate memory cells, no return value, caller’s `a` stays 5.",
      source,
      lineScopes,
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
      "    int apples = 6;",
      "    reset(apples);",
      "}"
    ];
    const slotDefs = {
      "main.apples": { id: "main.apples", frameId: "main", name: "apples", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "reset.amount": { id: "reset.amount", frameId: "reset", name: "amount", type: "int&", kind: "ref", isParam: true, paramIndex: 0, address: 68, size: 8, colorIdx: 2 }
    };
    const slotOrder = ["main.apples", "reset.amount"];
    const resetScope = { frameId: "reset", names: { amount: "reset.amount" } };
    const mainScope = { frameId: "main", names: { apples: "main.apples" } };
    const lineScopes = [resetScope, resetScope, resetScope, mainScope, mainScope, mainScope, mainScope];
    const mainFrame = {
      id: "main",
      fnName: "main",
      signature: "int main()",
      returnType: "int",
      status: "active",
      paramIds: [],
      localIds: ["main.apples"]
    };
    const resetFrame = {
      id: "reset",
      fnName: "reset",
      signature: "void reset(int& amount)",
      returnType: "void",
      status: "active",
      paramIds: ["reset.amount"],
      localIds: []
    };
    const s0 = cloneSlots(initSlots(slotOrder), { "main.apples": { state: "live", value: "6" } });
    const s2 = cloneSlots(s0, { "reset.amount": { state: "live", value: "?" } });
    const s3 = cloneSlots(s0, { "reset.amount": { state: "live", value: "64", targetId: "main.apples" } });
    const s6 = cloneSlots(s3, { "main.apples": { state: "live", value: "0" } });
    const s7 = cloneSlots(s6, { "reset.amount": { state: "dead", value: "64", targetId: "main.apples" } });
    const arg0 = {
      paramIndex: 0,
      paramId: "reset.amount",
      paramName: "amount",
      paramType: "int&",
      argText: "apples",
      fromSpan: spanOf("reset(apples)", "apples"),
      kind: "ref",
      targetSlotId: "main.apples"
    };
    const args = [arg0];
    const fMain = [mainFrame];
    const fCalling = cloneFrames(
      fMain,
      { main: { status: "paused", pausedLine: 5, pausedPane: "reset(apples)", callSpan: [0, 13] } },
      resetFrame
    );
    const fDone = cloneFrames(fCalling, {
      main: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      reset: { status: "dead" }
    });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "int apples = 6",
        expr: spanOf("int apples = 6", "6"),
        op: null,
        caption: "main starts with apples = 6 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "reset(apples)",
        expr: spanOf("reset(apples)", "apples"),
        op: { kind: "copy" },
        caption: "Call reset(apples): apples is passed by reference (no value copy!)."
      },
      {
        line: 5,
        activeFrameId: "reset",
        frames: fCalling,
        slots: s2,
        pane: "reset(apples)",
        expr: spanOf("reset(apples)", "reset(apples)"),
        handoff: { callerPane: "reset(apples)", calleeFrameId: "reset", args, passedCount: 0 },
        op: { kind: "call_alloc", frameId: "reset", callerFrameId: "main", args },
        caption: "Open reset frame for reference parameter amount."
      },
      {
        line: 0,
        activeFrameId: "reset",
        frames: fCalling,
        slots: s3,
        pane: "reset(apples)",
        expr: spanOf("reset(apples)", "reset(apples)"),
        handoff: { callerPane: "reset(apples)", calleeFrameId: "reset", args, passedCount: 1 },
        op: { kind: "pass_arg", frameId: "reset", arg: arg0, args },
        caption: "Bind reference parameter amount directly to main’s apples."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: fCalling,
        slots: s3,
        pane: "amount = 0",
        expr: spanOf("amount = 0", "amount"),
        op: { kind: "enter", frameId: "reset" },
        caption: "Enter reset: prepare amount = 0."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: fCalling,
        slots: s3,
        pane: "apples = 0",
        expr: spanOf("apples = 0", "0"),
        op: { kind: "alias", refSlotId: "reset.amount", targetSlotId: "main.apples", span: spanOf("amount = 0", "amount"), replacement: "apples" },
        caption: "Resolve reference amount → main’s apples."
      },
      {
        line: 1,
        activeFrameId: "reset",
        frames: fCalling,
        slots: s6,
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
        caption: "Write 0 directly into main’s apples."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fDone,
        slots: s7,
        pane: "reset(apples)",
        op: { kind: "teardown", frameId: "reset", callerFrameId: "main" },
        caption: "reset returns: reference amount disappears, apples stays 0."
      }
    ];
    return {
      id: "ref",
      title: "3. Reference parameter (int&) — open question #4",
      note: "Compare all three models: cross-frame name tag under `apples` (A), dashed hidden-pointer cell in `reset` (B), or hollow scoped alias pill + ribbon (C).",
      source,
      lineScopes,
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
      "main.a": { id: "main.a", frameId: "main", name: "a", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "setOne.p": { id: "setOne.p", frameId: "setOne", name: "p", type: "int*", kind: "ptr", isParam: true, paramIndex: 0, address: 68, size: 8, colorIdx: 3 }
    };
    const slotOrder = ["main.a", "setOne.p"];
    const setOneScope = { frameId: "setOne", names: { p: "setOne.p" } };
    const mainScope = { frameId: "main", names: { a: "main.a" } };
    const lineScopes = [setOneScope, setOneScope, setOneScope, mainScope, mainScope, mainScope, mainScope];
    const mainFrame = {
      id: "main",
      fnName: "main",
      signature: "int main()",
      returnType: "int",
      status: "active",
      paramIds: [],
      localIds: ["main.a"]
    };
    const setOneFrame = {
      id: "setOne",
      fnName: "setOne",
      signature: "void setOne(int* p)",
      returnType: "void",
      status: "active",
      paramIds: ["setOne.p"],
      localIds: []
    };
    const s0 = cloneSlots(initSlots(slotOrder), { "main.a": { state: "live", value: "2" } });
    const s3 = cloneSlots(s0, { "setOne.p": { state: "live", value: "?" } });
    const s4 = cloneSlots(s0, { "setOne.p": { state: "live", value: "64", targetId: "main.a" } });
    const s8 = cloneSlots(s4, { "main.a": { state: "live", value: "1" } });
    const s9 = cloneSlots(s8, { "setOne.p": { state: "dead", value: "64", targetId: "main.a" } });
    const arg0 = {
      paramIndex: 0,
      paramId: "setOne.p",
      paramName: "p",
      paramType: "int*",
      argText: "64",
      fromSpan: spanOf("setOne(64)", "64"),
      kind: "ptr",
      targetSlotId: "main.a"
    };
    const args = [arg0];
    const fMain = [mainFrame];
    const fCalling = cloneFrames(
      fMain,
      { main: { status: "paused", pausedLine: 5, pausedPane: "setOne(64)", callSpan: [0, 10] } },
      setOneFrame
    );
    const fDone = cloneFrames(fCalling, {
      main: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      setOne: { status: "dead" }
    });
    const steps = [
      {
        line: 4,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "int a = 2",
        expr: spanOf("int a = 2", "2"),
        op: null,
        caption: "main starts with a = 2 at address 64."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "setOne(&a)",
        expr: spanOf("setOne(&a)", "&a"),
        op: { kind: "copy" },
        caption: "Call setOne(&a)."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fMain,
        slots: s0,
        pane: "setOne(64)",
        expr: spanOf("setOne(64)", "setOne(64)"),
        op: { kind: "addr", slotId: "main.a", value: "64", span: spanOf("setOne(&a)", "&a") },
        caption: "Take the address of a → 64."
      },
      {
        line: 5,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s3,
        pane: "setOne(64)",
        expr: spanOf("setOne(64)", "setOne(64)"),
        handoff: { callerPane: "setOne(64)", calleeFrameId: "setOne", args, passedCount: 0 },
        op: { kind: "call_alloc", frameId: "setOne", callerFrameId: "main", args },
        caption: "Allocate 8-byte pointer parameter cell p in setOne (?)."
      },
      {
        line: 0,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s4,
        pane: "setOne(64)",
        expr: spanOf("setOne(64)", "setOne(64)"),
        handoff: { callerPane: "setOne(64)", calleeFrameId: "setOne", args, passedCount: 1 },
        op: { kind: "pass_arg", frameId: "setOne", arg: arg0, args },
        caption: "Copy address 64 into p — p now points back into main’s a."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s4,
        pane: "*p = 1",
        expr: spanOf("*p = 1", "*p"),
        op: { kind: "enter", frameId: "setOne" },
        caption: "Enter setOne: prepare *p = 1."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s4,
        pane: "*64 = 1",
        expr: spanOf("*64 = 1", "*64"),
        op: { kind: "read", slotId: "setOne.p", value: "64", span: spanOf("*p = 1", "p") },
        caption: "Read address stored in p → 64."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s4,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: { kind: "deref", ptrSlotId: "setOne.p", targetSlotId: "main.a", span: spanOf("*64 = 1", "*64"), replacement: "a" },
        caption: "Follow address 64 to main’s a."
      },
      {
        line: 1,
        activeFrameId: "setOne",
        frames: fCalling,
        slots: s8,
        pane: "a = 1",
        expr: spanOf("a = 1", "1"),
        op: { kind: "write", slotId: "main.a", value: "1", span: spanOf("a = 1", "1"), destSpan: [0, 1], viaPtrId: "setOne.p" },
        caption: "Write 1 into main’s a through pointer p."
      },
      {
        line: 5,
        activeFrameId: "main",
        frames: fDone,
        slots: s9,
        pane: "setOne(64)",
        op: { kind: "teardown", frameId: "setOne", callerFrameId: "main" },
        caption: "setOne returns: p disappears (64 lingers), main’s a stays 1."
      }
    ];
    return {
      id: "ptr",
      title: "4. Pointer parameter (int*) — contrast with int&",
      note: "A real 8-byte parameter cell holds address 64 with a solid pointer arrow back into `main`. Compare directly against Scenario 3.",
      source,
      lineScopes,
      slotDefs,
      slotOrder,
      steps
    };
  }
  function buildScenarioNested() {
    const source = [
      "int dbl(int n) {",
      "    return n * 2;",
      "}",
      "int incDbl(int k) {",
      "    int t = dbl(k);",
      "    return t + 1;",
      "}",
      "int main() {",
      "    int x = 3;",
      "    int r = incDbl(x);",
      "}"
    ];
    const slotDefs = {
      "main.x": { id: "main.x", frameId: "main", name: "x", type: "int", kind: "val", isParam: false, address: 64, size: 4, colorIdx: 0 },
      "main.r": { id: "main.r", frameId: "main", name: "r", type: "int", kind: "val", isParam: false, address: 68, size: 4, colorIdx: 1 },
      "incDbl.k": { id: "incDbl.k", frameId: "incDbl", name: "k", type: "int", kind: "val", isParam: true, paramIndex: 0, address: 72, size: 4, colorIdx: 2 },
      "incDbl.t": { id: "incDbl.t", frameId: "incDbl", name: "t", type: "int", kind: "val", isParam: false, address: 76, size: 4, colorIdx: 3 },
      "dbl.n": { id: "dbl.n", frameId: "dbl", name: "n", type: "int", kind: "val", isParam: true, paramIndex: 0, address: 80, size: 4, colorIdx: 4 }
    };
    const slotOrder = ["main.x", "main.r", "incDbl.k", "incDbl.t", "dbl.n"];
    const dblScope = { frameId: "dbl", names: { n: "dbl.n" } };
    const incScope = { frameId: "incDbl", names: { k: "incDbl.k", t: "incDbl.t" } };
    const mainScope = { frameId: "main", names: { x: "main.x", r: "main.r" } };
    const lineScopes = [
      dblScope,
      dblScope,
      dblScope,
      incScope,
      incScope,
      incScope,
      incScope,
      mainScope,
      mainScope,
      mainScope,
      mainScope
    ];
    const mainFrame = {
      id: "main",
      fnName: "main",
      signature: "int main()",
      returnType: "int",
      status: "active",
      paramIds: [],
      localIds: ["main.x", "main.r"]
    };
    const incFrame = {
      id: "incDbl",
      fnName: "incDbl",
      signature: "int incDbl(int k)",
      returnType: "int",
      status: "active",
      paramIds: ["incDbl.k"],
      localIds: ["incDbl.t"]
    };
    const dblFrame = {
      id: "dbl",
      fnName: "dbl",
      signature: "int dbl(int n)",
      returnType: "int",
      status: "active",
      paramIds: ["dbl.n"],
      localIds: []
    };
    const s0 = cloneSlots(initSlots(slotOrder), { "main.x": { state: "live", value: "3" } });
    const s1 = cloneSlots(s0, { "main.r": { state: "live", value: "?" } });
    const s3 = cloneSlots(s1, { "incDbl.k": { state: "live", value: "?" } });
    const s4 = cloneSlots(s3, { "incDbl.k": { state: "live", value: "3" } });
    const s5 = cloneSlots(s4, { "incDbl.t": { state: "live", value: "?" } });
    const s7 = cloneSlots(s5, { "dbl.n": { state: "live", value: "?" } });
    const s8 = cloneSlots(s7, { "dbl.n": { state: "live", value: "3" } });
    const s13 = cloneSlots(s8, { "dbl.n": { state: "dead", value: "3" } });
    const s14 = cloneSlots(s13, { "incDbl.t": { state: "live", value: "6" } });
    const s19 = cloneSlots(s14, {
      "incDbl.k": { state: "dead", value: "3" },
      "incDbl.t": { state: "dead", value: "6" }
    });
    const s20 = cloneSlots(s19, { "main.r": { state: "live", value: "7" } });
    const argInc = {
      paramIndex: 0,
      paramId: "incDbl.k",
      paramName: "k",
      paramType: "int",
      argText: "3",
      fromSpan: spanOf("int r = incDbl(3)", "3"),
      kind: "val"
    };
    const argDbl = {
      paramIndex: 0,
      paramId: "dbl.n",
      paramName: "n",
      paramType: "int",
      argText: "3",
      fromSpan: spanOf("int t = dbl(3)", "3"),
      kind: "val"
    };
    const f1 = [mainFrame];
    const f2 = cloneFrames(
      f1,
      {
        main: {
          status: "paused",
          pausedLine: 9,
          pausedPane: "int r = incDbl(3)",
          callSpan: spanOf("int r = incDbl(3)", "incDbl(3)")
        }
      },
      incFrame
    );
    const f3 = cloneFrames(
      f2,
      {
        incDbl: {
          status: "paused",
          pausedLine: 4,
          pausedPane: "int t = dbl(3)",
          callSpan: spanOf("int t = dbl(3)", "dbl(3)")
        }
      },
      dblFrame
    );
    const f3Sub = cloneFrames(f3, {
      incDbl: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      dbl: { status: "paused" }
    });
    const f2AfterDbl = cloneFrames(f3Sub, { dbl: { status: "dead" } });
    const f1Sub = cloneFrames(f2AfterDbl, {
      main: { status: "active", pausedLine: void 0, pausedPane: void 0, callSpan: void 0 },
      incDbl: { status: "paused" }
    });
    const f1AfterInc = cloneFrames(f1Sub, { incDbl: { status: "dead" } });
    const steps = [
      {
        line: 8,
        activeFrameId: "main",
        frames: f1,
        slots: s0,
        pane: "int x = 3",
        expr: spanOf("int x = 3", "3"),
        op: null,
        caption: "main starts with x = 3."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: f1,
        slots: s1,
        pane: "int r = incDbl(x)",
        expr: spanOf("int r = incDbl(x)", "incDbl(x)"),
        op: { kind: "alloc", slotId: "main.r" },
        caption: "Allocate r (?) before calling incDbl."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: f1,
        slots: s1,
        pane: "int r = incDbl(3)",
        expr: spanOf("int r = incDbl(3)", "incDbl(3)"),
        op: { kind: "read", slotId: "main.x", value: "3", span: spanOf("int r = incDbl(x)", "x") },
        caption: "Read argument x → 3."
      },
      {
        line: 9,
        activeFrameId: "incDbl",
        frames: f2,
        slots: s3,
        pane: "int r = incDbl(3)",
        expr: spanOf("int r = incDbl(3)", "incDbl(3)"),
        handoff: { callerPane: "int r = incDbl(3)", calleeFrameId: "incDbl", args: [argInc], passedCount: 0 },
        op: { kind: "call_alloc", frameId: "incDbl", callerFrameId: "main", args: [argInc] },
        caption: "Call incDbl: allocate parameter k (?)."
      },
      {
        line: 3,
        activeFrameId: "incDbl",
        frames: f2,
        slots: s4,
        pane: "int r = incDbl(3)",
        expr: spanOf("int r = incDbl(3)", "incDbl(3)"),
        handoff: { callerPane: "int r = incDbl(3)", calleeFrameId: "incDbl", args: [argInc], passedCount: 1 },
        op: { kind: "pass_arg", frameId: "incDbl", arg: argInc, args: [argInc] },
        caption: "Copy 3 into incDbl’s parameter k."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: f2,
        slots: s5,
        pane: "int t = dbl(k)",
        expr: spanOf("int t = dbl(k)", "dbl(k)"),
        op: { kind: "enter", frameId: "incDbl", allocSlotId: "incDbl.t" },
        caption: "Enter incDbl: allocate local t (?) before calling dbl."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: f2,
        slots: s5,
        pane: "int t = dbl(3)",
        expr: spanOf("int t = dbl(3)", "dbl(3)"),
        op: { kind: "read", slotId: "incDbl.k", value: "3", span: spanOf("int t = dbl(k)", "k") },
        caption: "Read argument k → 3."
      },
      {
        line: 4,
        activeFrameId: "dbl",
        frames: f3,
        slots: s7,
        pane: "int t = dbl(3)",
        expr: spanOf("int t = dbl(3)", "dbl(3)"),
        handoff: { callerPane: "int t = dbl(3)", calleeFrameId: "dbl", args: [argDbl], passedCount: 0 },
        op: { kind: "call_alloc", frameId: "dbl", callerFrameId: "incDbl", args: [argDbl] },
        caption: "Nested call dbl: 3 frames live at once (main → incDbl → dbl)."
      },
      {
        line: 0,
        activeFrameId: "dbl",
        frames: f3,
        slots: s8,
        pane: "int t = dbl(3)",
        expr: spanOf("int t = dbl(3)", "dbl(3)"),
        handoff: { callerPane: "int t = dbl(3)", calleeFrameId: "dbl", args: [argDbl], passedCount: 1 },
        op: { kind: "pass_arg", frameId: "dbl", arg: argDbl, args: [argDbl] },
        caption: "Copy 3 into dbl’s parameter n."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: f3,
        slots: s8,
        pane: "return n * 2",
        expr: spanOf("return n * 2", "n * 2"),
        op: { kind: "enter", frameId: "dbl" },
        caption: "Enter dbl: evaluate return n * 2."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: f3,
        slots: s8,
        pane: "return 3 * 2",
        expr: spanOf("return 3 * 2", "3 * 2"),
        op: { kind: "read", slotId: "dbl.n", value: "3", span: spanOf("return n * 2", "n", 6) },
        caption: "Read n → 3."
      },
      {
        line: 1,
        activeFrameId: "dbl",
        frames: f3,
        slots: s8,
        pane: "return 6",
        expr: spanOf("return 6", "6"),
        returnCarry: { fromFrameId: "dbl", value: "6", phase: "holding" },
        op: { kind: "return_eval", frameId: "dbl", value: "6", span: spanOf("return 3 * 2", "3 * 2") },
        caption: "Evaluate 3 * 2 → 6 and capture return value."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: f3Sub,
        slots: s8,
        pane: "int t = 6",
        expr: spanOf("int t = 6", "6"),
        returnCarry: { fromFrameId: "dbl", value: "6", phase: "substituting" },
        op: { kind: "return_sub", frameId: "dbl", callerFrameId: "incDbl", value: "6", callSpan: spanOf("int t = dbl(3)", "dbl(3)") },
        caption: "Return 6 to incDbl’s call site (replacing dbl(3))."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: f2AfterDbl,
        slots: s13,
        pane: "int t = 6",
        expr: spanOf("int t = 6", "6"),
        op: { kind: "teardown", frameId: "dbl", callerFrameId: "incDbl" },
        caption: "dbl ends: parameter n disappears (3 lingers)."
      },
      {
        line: 4,
        activeFrameId: "incDbl",
        frames: f2AfterDbl,
        slots: s14,
        pane: "int t = 6",
        expr: spanOf("int t = 6", "6"),
        op: { kind: "write", slotId: "incDbl.t", value: "6", span: spanOf("int t = 6", "6"), destSpan: spanOf("int t = 6", "t") },
        caption: "Store 6 into incDbl’s local t."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: f2AfterDbl,
        slots: s14,
        pane: "return t + 1",
        expr: spanOf("return t + 1", "t + 1"),
        op: { kind: "copy" },
        caption: "Continue incDbl at return t + 1."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: f2AfterDbl,
        slots: s14,
        pane: "return 6 + 1",
        expr: spanOf("return 6 + 1", "6 + 1"),
        op: { kind: "read", slotId: "incDbl.t", value: "6", span: spanOf("return t + 1", "t", 6) },
        caption: "Read t → 6."
      },
      {
        line: 5,
        activeFrameId: "incDbl",
        frames: f2AfterDbl,
        slots: s14,
        pane: "return 7",
        expr: spanOf("return 7", "7"),
        returnCarry: { fromFrameId: "incDbl", value: "7", phase: "holding" },
        op: { kind: "return_eval", frameId: "incDbl", value: "7", span: spanOf("return 6 + 1", "6 + 1") },
        caption: "Evaluate 6 + 1 → 7 and capture return value."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: f1Sub,
        slots: s14,
        pane: "int r = 7",
        expr: spanOf("int r = 7", "7"),
        returnCarry: { fromFrameId: "incDbl", value: "7", phase: "substituting" },
        op: { kind: "return_sub", frameId: "incDbl", callerFrameId: "main", value: "7", callSpan: spanOf("int r = incDbl(3)", "incDbl(3)") },
        caption: "Return 7 to main’s call site (replacing incDbl(3))."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: f1AfterInc,
        slots: s19,
        pane: "int r = 7",
        expr: spanOf("int r = 7", "7"),
        op: { kind: "teardown", frameId: "incDbl", callerFrameId: "main" },
        caption: "incDbl ends: k and t disappear (3 and 6 linger)."
      },
      {
        line: 9,
        activeFrameId: "main",
        frames: f1AfterInc,
        slots: s20,
        pane: "int r = 7",
        expr: spanOf("int r = 7", "7"),
        op: { kind: "write", slotId: "main.r", value: "7", span: spanOf("int r = 7", "7"), destSpan: spanOf("int r = 7", "r") },
        caption: "Store 7 into main’s r."
      }
    ];
    return {
      id: "nested",
      title: "5. Nested calls (main → incDbl → dbl)",
      note: "Three active frames at once: tests horizontal vs. stacked scaling, paused caller chains, and returning to an intermediate frame before returning to `main`.",
      source,
      lineScopes,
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
    buildScenarioNested()
  ];
  const VARIANTS = [
    {
      id: "A",
      name: "Flat tape + call-site dock",
      shortLabel: "A · Flat tape + call-site dock",
      summary: "Closest to Video 11: one continuous horizontal memory row grouped by subtle under-brackets, direct curved pane→param flights, a suspended caller chip pinned above the pane, and cross-frame name-tag pills for int& (extending #90).",
      decisions: [
        "Frames: single flat address row with subtle under-brackets and dashed frame dividers; returned cells fade names while values linger.",
        "Arguments: parameter cells appear empty (?) in declaration order; evaluated args fly directly from the call pane into each slot.",
        "Return: suspended caller chip (`main: int s = [ add(1, 6) ]`) sits pinned above the pane and catches the returned value before teardown.",
        "Reference param (int&): no cell in callee; scoped name-tag pill attaches under the caller’s cell and rewrites `amount → apples` in the pane."
      ]
    },
    {
      id: "B",
      name: "Stacked trays + drop rail + hidden ref ptr",
      shortLabel: "B · Stacked trays + hidden ref ptr",
      summary: "Each active call gets its own horizontal frame tray growing downward (so main never shifts), a vertical positional drop-rail bridges arguments into parameters, an explicit return badge survives teardown, and int& is shown as a dashed hidden pointer cell.",
      decisions: [
        "Frames: vertically stacked frame trays (`main` on top, callees below) with contiguous addresses across rows.",
        "Arguments: evaluated argument chips align on a positional rail (`#1`, `#2`) directly above the callee tray and drop straight down into parameters.",
        "Return: dedicated `return` slot badge on the callee tray catches the result and stays bright while the callee tray ghosts out.",
        "Reference param (int&): dashed 8-byte hidden-pointer cell in callee holding the caller’s address with a dashed curved arrow (contrasting with solid int*)."
      ]
    },
    {
      id: "C",
      name: "Framed blocks + signature ribbon + alias pill",
      shortLabel: "C · Framed blocks + alias pill",
      summary: "Horizontal rounded frame boxes with top-left function tabs, a call-stack breadcrumb + paused-line gutter in the code panel, a signature-binding ribbon in the pane for parameter passing, direct return collapse arcs, and a hollow zero-storage alias pill for int&.",
      decisions: [
        "Frames: horizontal rounded frame boxes with header tabs + a call-stack breadcrumb and `↩` paused-line gutter on the code panel.",
        "Arguments: two-tier signature ribbon pairs caller args (`1, 6`) with callee declarations (`int a = 1, int b = 6`) before writing cells.",
        "Return: floating return chip arcs straight onto the restored call expression (`add(1, 6)`), collapsing it into `7` before teardown.",
        "Reference param (int&): hollow rounded alias pill inside the callee’s frame (no cell, no address) linked by a colored ribbon to the caller’s cell."
      ]
    }
  ];
  const FN_KEYWORDS = /* @__PURE__ */ new Set([...KEYWORDS, "void", "return"]);
  const PANE_SIZE = 27;
  function slotColor(P, def) {
    return P.vars[def.colorIdx % P.vars.length];
  }
  function stepDuration(step) {
    const op = step.op;
    if (!op) return 0.4;
    switch (op.kind) {
      case "copy":
        return T.copyBegin + T.copyTravel + 0.15;
      case "alloc":
        return 0.95;
      case "read":
      case "addr":
        return T.prepare + T.travel + T.settle;
      case "eval":
        return 1.15;
      case "write":
        return T.prepare + T.travel + T.writeHold * 0.7;
      case "call_alloc":
        return 1.15;
      case "pass_arg":
        return T.prepare + T.travel + 0.45;
      case "enter":
        return 1.1;
      case "alias":
      case "deref":
        return T.prepare + T.follow + 0.55;
      case "return_eval":
        return T.prepare + T.travel + 0.5;
      case "return_sub":
        return 1.55;
      case "teardown":
        return 1.15;
    }
  }
  function colorForToken(token, P, scenario, frameId, extraNames) {
    if (FN_KEYWORDS.has(token)) return P.context;
    if (extraNames && extraNames[token]) {
      const def = scenario.slotDefs[extraNames[token]];
      if (def) return slotColor(P, def);
    }
    const direct = Object.values(scenario.slotDefs).find(
      (d) => d.frameId === frameId && d.name === token
    );
    if (direct) return slotColor(P, direct);
    const inMain = Object.values(scenario.slotDefs).find(
      (d) => d.frameId === "main" && d.name === token
    );
    if (inMain) return slotColor(P, inMain);
    return P.fg;
  }
  function renderColoredText(x, y, str, size, P, scenario, frameId, extraNames, mutedContext = false) {
    let out = "";
    let cx = x;
    for (const token of str.split(/(\b[A-Za-z_]\w*\b)/)) {
      if (!token) continue;
      const color = mutedContext ? P.context : colorForToken(token, P, scenario, frameId, extraNames);
      out += text(cx, y, token, size, color);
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
    return rect(bx, y - size - 6, bw, size + 16, P.highlight, "none", 6);
  }
  function flyingPill(value, color, path, begin, travel, end, P, size = PANE_SIZE) {
    const ch = size * CHAR;
    const half = Math.max(24, value.length * ch / 2 + 11);
    return `<g opacity="0">${fade(0, 0.55, 0.2, begin)}${fade(0.55, 0, 0.2, end - 0.15)}<path d="${path}" fill="none" stroke="${color}" stroke-width="3"/></g><g opacity="0">${fade(0, 1, 0.12, begin)}${hide(end)}` + rect(-half, -22, 2 * half, 44, P.panel, color, 9, 2.5) + text(0, 9, value, size, P.fg, "middle") + `<animateMotion begin="${round(begin)}s" dur="${round(travel)}s" path="${path}" keyPoints="0;1" ${EASE} fill="freeze"/></g>`;
  }
  function pillBadge(cx, cy, label, fill, stroke, fg, size = 18, padX = 10, dashed = false) {
    const w = Math.max(36, label.length * size * CHAR + padX * 2);
    const h = size + 10;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const dashAttr = dashed ? ' stroke-dasharray="5 3"' : "";
    return `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="${round(h / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="2"${dashAttr}/>` + text(cx, cy + size * 0.34, label, size, fg, "middle");
  }
  function renderCodePanel(scenario, step, prev, P, animate, opts) {
    var _a, _b, _c, _d;
    const { x, y, w, h, topPad, gutterExtra = 0, showCallGutter = false, showBreadcrumb = false } = opts;
    const lineYs = scenario.source.map((_, i) => y + topPad + i * LINE);
    let out = rect(x, y, w, h, P.panel, "none", 8);
    if (showBreadcrumb) {
      const liveFrames = step.frames.filter((f) => f.status !== "dead");
      let bx = x + 16;
      const by = y + 26;
      out += rect(x + 10, y + 8, w - 20, 34, P.bg, P.gapStroke, 6, 1.5);
      liveFrames.forEach((f, idx) => {
        const isActive = f.id === step.activeFrameId;
        const label = `${f.fnName}()`;
        const tw = label.length * 15 * CHAR + 14;
        out += rect(
          bx,
          y + 13,
          tw,
          24,
          isActive ? P.readFill : P.panel,
          isActive ? P.read : P.gapStroke,
          5,
          1.5
        );
        out += text(bx + tw / 2, by + 4, label, 15, isActive ? P.read : P.muted, "middle");
        bx += tw + 6;
        if (idx < liveFrames.length - 1) {
          out += text(bx + 2, by + 4, "▸", 16, P.muted);
          bx += 18;
        }
      });
    }
    const pausedFrames = step.frames.filter((f) => f.status === "paused" && f.pausedLine !== void 0);
    for (const pf of pausedFrames) {
      const py = lineYs[pf.pausedLine];
      const lineText = scenario.source[pf.pausedLine];
      const trimmed2 = lineText.trimStart();
      const lead = lineText.length - trimmed2.length;
      const hlX2 = x + CODE_GUTTER + gutterExtra + lead * CODE_CHAR - 4;
      const hlW2 = trimmed2.replace(/;\s*$/, "").length * CODE_CHAR + 8;
      out += `<g opacity="0.45">${rect(hlX2, py - 29, hlW2, 38, P.highlight, "none", 6)}</g>`;
      out += rect(x + 8, py - 30, 4, 40, P.muted, "none", 0);
      if (showCallGutter) {
        out += text(x + 16, py - 2, "↩", 18, P.read);
      }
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
    if (showCallGutter && pausedFrames.length > 0) {
      const topPaused = pausedFrames[pausedFrames.length - 1];
      const fromY = lineYs[topPaused.pausedLine] - 10;
      const toY = curY - 10;
      const arcX = x + 12;
      const bulgeX = x + 3;
      const d = `M ${round(arcX)} ${round(fromY)} C ${round(bulgeX)} ${round(fromY)}, ${round(bulgeX)} ${round(toY)}, ${round(arcX)} ${round(toY)}`;
      out += `<path d="${d}" fill="none" stroke="${P.read}" stroke-width="2" stroke-dasharray="4 3" opacity="0.75"/>`;
    }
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
  function codePanelWidth(scenario, extraGutter = 0) {
    const maxChars = Math.max(...scenario.source.map((s) => s.length));
    return Math.max(380, Math.ceil(CODE_GUTTER + extraGutter + maxChars * CODE_CHAR + 32));
  }
  function drawStandardCell(cell, step, prev, P, animate, opts) {
    const snap = step.slots[cell.def.id];
    const prevSnap = prev == null ? void 0 : prev.slots[cell.def.id];
    if (!snap || snap.state === "unborn") return "";
    const dead = snap.state === "dead";
    const color = slotColor(P, cell.def);
    const {
      dimmed,
      hiddenRef = false,
      hideNameWhenDead = true,
      highlightColor = null,
      highlightBegin = 0,
      writeArrival = T.prepare + T.travel,
      isWriting = false,
      isAllocating = false,
      isTearingDown = false
    } = opts;
    let m = "";
    const addrColor = dead ? P.grey : dimmed ? P.grey : P.muted;
    m += text(cell.x + 3, cell.y - 11, cell.def.address, 16, addrColor);
    if (hiddenRef && !dead) {
      m += text(cell.x + cell.w - 3, cell.y - 11, "ref", 14, color, "end");
    }
    const fill = dead ? P.deadFill : hiddenRef ? P.bg : P.panel;
    const stroke = dead ? P.deadStroke : color;
    const dashAttr = hiddenRef ? ' stroke-dasharray="6 4"' : "";
    m += rect(cell.x, cell.y, cell.w, cell.h, fill, "none", hiddenRef ? 4 : 0);
    m += `<rect x="${round(cell.x + 1.5)}" y="${round(cell.y + 1.5)}" width="${round(cell.w - 3)}" height="${round(cell.h - 3)}" rx="${hiddenRef ? 4 : 0}" fill="none" stroke="${stroke}" stroke-width="${hiddenRef ? 2.5 : 3}"${dashAttr}/>`;
    const drawVal = (val, opacity = 1) => {
      const size = Math.min(28, (cell.w - 14) / (Math.max(1, val.length) * CHAR));
      const col = val === "?" ? P.grey : dead ? P.muted : P.fg;
      return `<g opacity="${opacity}">${text(0, size * 0.35, val, round(size), col, "middle")}</g>`;
    };
    const cx = cell.x + cell.w / 2;
    const cy = cell.y + cell.h / 2;
    if (snap.value !== null) {
      m += `<g transform="translate(${round(cx)} ${round(cy)})"><g>`;
      if (animate && isWriting) m += pulse(writeArrival - 0.15);
      const beforeVal = (prevSnap == null ? void 0 : prevSnap.state) === "live" ? prevSnap.value : null;
      if (animate && isWriting && beforeVal !== snap.value) {
        if (beforeVal !== null) m += `<g>${hide(writeArrival)}${drawVal(beforeVal, 1)}</g>`;
        m += `<g opacity="0">${show(writeArrival)}${drawVal(snap.value, 1)}</g>`;
      } else if (animate && isTearingDown) {
        m += `<g opacity="1">${fade(1, 0.42, 0.55, 0.2)}${drawVal(snap.value, 1)}</g>`;
      } else {
        m += drawVal(snap.value, dead ? 0.42 : 1);
      }
      m += "</g></g>";
    }
    const nameY = cell.y + cell.h + 28;
    if (!dead) {
      m += text(cx, nameY, cell.def.name, 22, color, "middle");
    } else if (animate && isTearingDown) {
      m += `<g opacity="1">${fade(1, 0, 0.5, 0.15)}${text(cx, nameY, cell.def.name, 22, color, "middle")}</g>`;
    } else if (!hideNameWhenDead) {
      m += text(cx, nameY, "—", 18, P.grey, "middle");
    }
    if (highlightColor) {
      const hMarkup = `<g opacity="0.2">${rect(cell.x + 3, cell.y + 3, cell.w - 6, cell.h - 6, highlightColor, "none", 0)}</g>` + rect(cell.x + 4.5, cell.y + 4.5, cell.w - 9, cell.h - 9, "none", highlightColor, 0, 3);
      if (animate) {
        m += `<g opacity="0">${fade(0, 1, 0.18, highlightBegin)}${fade(1, 0, 0.3, highlightBegin + 0.95)}${hMarkup}</g>`;
      } else {
        m += hMarkup;
      }
    }
    if (animate && isAllocating) {
      return `<g opacity="0">${fade(0, 1, 0.45, 0.1)}${m}</g>`;
    }
    if (dimmed && !dead) {
      return `<g opacity="${DIM}">${m}</g>`;
    }
    return m;
  }
  function standardPaneBody(paneX, paneY, paneW, paneH, step, prev, P, scenario, animate, overrideText) {
    const display = (overrideText == null ? void 0 : overrideText.text) ?? step.pane;
    const displayExpr = overrideText ? overrideText.expr : step.expr;
    const frameId = (overrideText == null ? void 0 : overrideText.frameId) ?? step.activeFrameId;
    const maxLen = Math.max(display.length, (prev == null ? void 0 : prev.pane.length) ?? 0, 14);
    const paneSize = Math.min(PANE_SIZE, Math.max(20, (paneW - 36) / (maxLen * CHAR)));
    const paneChar = paneSize * CHAR;
    const tx = paneX + 20;
    const ty = paneY + paneH / 2 + paneSize * 0.34;
    let out = rect(paneX, paneY, paneW, paneH, P.pane, "none", 8);
    const op = animate ? step.op : null;
    if (!overrideText && op && prev && (op.kind === "read" || op.kind === "addr" || op.kind === "eval" || op.kind === "alias" || op.kind === "deref" || op.kind === "return_eval")) {
      const before = prev.pane;
      const [s, e] = op.span;
      const newLen = step.pane.length - before.length + (e - s);
      const at = op.kind === "eval" ? 0.55 : op.kind === "alias" || op.kind === "deref" ? T.prepare + T.follow : T.prepare + T.travel;
      const dx = (newLen - (e - s)) * paneChar;
      const sx = tx + s * paneChar;
      const [stroke, fill] = op.kind === "read" || op.kind === "addr" ? [P.read, P.readFill] : op.kind === "return_eval" ? [P.vars[4], P.derefFill] : [P.fg, P.derefFill];
      out += exprBg(tx, ty, step.expr, P, paneSize);
      out += `<g opacity="0">${fade(0, 1, 0.15, 0)}${fade(1, 0, 0.2, Math.max(0.2, at - 0.1))}${markBox(sx, ty, (e - s) * paneChar, stroke, fill)}</g>`;
      out += renderPaneText(tx, ty, before, 0, s, prev.expr, P, scenario, step.activeFrameId, paneSize);
      let oldPart = renderPaneText(sx, ty, before, s, e, prev.expr, P, scenario, step.activeFrameId, paneSize);
      let newPart = renderPaneText(sx, ty, step.pane, s, s + newLen, step.expr, P, scenario, step.activeFrameId, paneSize);
      if (op.kind === "eval" || op.kind === "return_eval") {
        const mid = sx + (e - s) * paneChar / 2;
        oldPart = scaleAbout(oldPart, mid, ty - 10, 1, 0.45, 0.15, at - 0.15);
        newPart = scaleAbout(newPart, sx + newLen * paneChar / 2, ty - 10, 0.45, 1, at, 0.25);
      }
      out += `<g>${hide(at)}${oldPart}</g>`;
      out += `<g opacity="0">${show(at)}${settle(newPart, (e - s - newLen) / 2 * paneChar, at + 0.08)}</g>`;
      out += glide(
        renderPaneText(tx + e * paneChar, ty, before, e, before.length, prev.expr, P, scenario, step.activeFrameId, paneSize),
        dx,
        at + 0.08,
        0.28
      );
      return { markup: out, tx, ty, paneSize, paneChar };
    }
    out += exprBg(tx, ty, displayExpr, P, paneSize);
    if (!overrideText && (op == null ? void 0 : op.kind) === "write") {
      const [vs, ve] = op.span;
      const [ns, ne] = op.destSpan;
      const at = T.prepare + T.travel;
      out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}` + rect(tx + vs * paneChar - 3, ty - paneSize - 4, (ve - vs) * paneChar + 6, paneSize + 14, P.writeFill, P.write, 6, 2) + "</g>";
      out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.25, at + 0.35)}` + rect(tx + ns * paneChar - 3, ty - paneSize - 4, (ne - ns) * paneChar + 6, paneSize + 14, "none", P.write, 6, 2) + "</g>";
    }
    out += renderPaneText(tx, ty, display, 0, display.length, displayExpr, P, scenario, frameId, paneSize);
    return { markup: out, tx, ty, paneSize, paneChar };
  }
  function drawPointerArc(from, to, color, P, opts) {
    const sx = from.x + from.w / 2;
    const sy = from.y;
    const ex = to.x + to.w / 2;
    const ey = to.y - 26;
    const d = `M ${round(sx)} ${round(sy)} C ${round(sx)} ${round(opts.archY)}, ${round(ex)} ${round(opts.archY)}, ${round(ex)} ${round(ey)}`;
    const head = `<path d="M -9 -5.5 L 0 0 L -9 5.5 Z" fill="${color}" transform="translate(${round(ex)} ${round(ey)}) rotate(90)"/>`;
    const grow = opts.growAt !== null && opts.growAt !== void 0 ? ` data-grow="${round(opts.growAt)}"` : "";
    const dash = opts.dashed ? ' stroke-dasharray="7 5"' : "";
    let g = "<g>";
    if (opts.fadeOutAt !== null && opts.fadeOutAt !== void 0) {
      g += fade(1, 0, 0.35, opts.fadeOutAt);
    }
    g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/>`;
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5"${dash}${grow}/>`;
    if (opts.growAt !== null && opts.growAt !== void 0) {
      g += `<g opacity="0">${fade(0, 1, 0.15, opts.growAt + 0.45)}${head}</g>`;
    } else {
      g += head;
    }
    if (opts.followAt !== null && opts.followAt !== void 0) {
      g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" data-follow="${round(opts.followAt)}"/>`;
    }
    g += "</g>";
    return opts.dimmed ? `<g opacity="${DIM}">${g}</g>` : g;
  }
  function isSlotTargeted(step, slotId) {
    const op = step.op;
    if (!op) return false;
    if (op.kind === "read" || op.kind === "write" || op.kind === "addr" || op.kind === "alloc") {
      return op.slotId === slotId;
    }
    if (op.kind === "pass_arg") {
      return op.arg.paramId === slotId || op.arg.targetSlotId === slotId;
    }
    if (op.kind === "alias") {
      return op.refSlotId === slotId || op.targetSlotId === slotId;
    }
    if (op.kind === "deref") {
      return op.ptrSlotId === slotId || op.targetSlotId === slotId;
    }
    if (op.kind === "return_eval") {
      return op.readSlotId === slotId;
    }
    return false;
  }
  function slotHighlightColor(op, slotId, P) {
    if (!op) return null;
    if (op.kind === "read" && op.slotId === slotId) return P.read;
    if (op.kind === "addr" && op.slotId === slotId) return P.read;
    if (op.kind === "write" && op.slotId === slotId) return P.write;
    if (op.kind === "pass_arg" && op.arg.paramId === slotId) return P.write;
    if (op.kind === "pass_arg" && op.arg.targetSlotId === slotId) return P.fg;
    if (op.kind === "deref" && op.targetSlotId === slotId) return P.fg;
    if (op.kind === "alias" && op.targetSlotId === slotId) return P.fg;
    if (op.kind === "return_eval" && op.readSlotId === slotId) return P.read;
    return null;
  }
  function renderVariantA(input) {
    const { scenario, stepIndex, P, animate } = input;
    const step = scenario.steps[stepIndex];
    const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
    const op = animate ? step.op : null;
    const codeX = MARGIN;
    const codeW = codePanelWidth(scenario);
    const rightX = codeX + codeW + 46;
    const physicalSlots = scenario.slotOrder.filter((id) => scenario.slotDefs[id].kind !== "ref");
    const hasRefParam = scenario.slotOrder.some((id) => scenario.slotDefs[id].kind === "ref");
    const hasPtrParam = scenario.slotOrder.some((id) => scenario.slotDefs[id].kind === "ptr");
    const cellW = (def) => Math.max(def.size === 8 ? 104 : 84, Math.ceil(def.name.length * 22 * CHAR + 22));
    const memY = hasPtrParam ? 132 : 96;
    const placed = /* @__PURE__ */ new Map();
    const frameSpans = /* @__PURE__ */ new Map();
    let cursorX = rightX + 12;
    let lastFrameId = null;
    const frameDividerXs = [];
    const allFrameIds = Array.from(new Set(scenario.slotOrder.map((id) => scenario.slotDefs[id].frameId)));
    for (const fid of allFrameIds) {
      const fPhysical = physicalSlots.filter((id) => scenario.slotDefs[id].frameId === fid);
      if (lastFrameId !== null) {
        frameDividerXs.push(cursorX + 10);
        cursorX += 22;
      }
      const startX = cursorX;
      if (fPhysical.length === 0) {
        cursorX += 118;
        frameSpans.set(fid, { x1: startX, x2: cursorX, empty: true });
      } else {
        for (const id of fPhysical) {
          const def = scenario.slotDefs[id];
          const w = cellW(def);
          placed.set(id, { def, x: cursorX, y: memY, w, h: CELL, frameId: fid });
          cursorX += w + 4;
        }
        cursorX -= 4;
        frameSpans.set(fid, { x1: startX, x2: cursorX, empty: false });
      }
      lastFrameId = fid;
    }
    const memRight = Math.max(cursorX + 16, rightX + 520);
    const rightW = memRight - rightX;
    const bracketY = memY + CELL + (hasRefParam ? 84 : 48);
    const pausedCallers = step.frames.filter((f) => f.status === "paused" && f.pausedPane);
    const dockSlots = Math.max(
      scenario.id === "nested" ? 2 : 1,
      pausedCallers.length
    );
    const dockY = bracketY + 34;
    const dockRowH = 42;
    const dockH = dockSlots * dockRowH + (dockSlots - 1) * 8;
    const paneY = dockY + dockH + 18;
    const paneH = 80;
    const rightBottom = paneY + paneH + 22;
    const codeH = Math.max(scenario.source.length * LINE + 36, rightBottom - MARGIN);
    const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
    const width = rightX + rightW + MARGIN;
    let out = "";
    const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
      x: codeX,
      y: MARGIN,
      w: codeW,
      h: codeH,
      topPad: 46
    });
    out += codeRendered.markup;
    const tetherMid = paneY + paneH / 2;
    const tetherPath = (line) => `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
    const tD = tetherPath(step.line);
    out += animated(
      `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
      animate && prev && prev.line !== step.line ? animateAttr("d", tetherPath(prev.line), tD, 0.35) : ""
    );
    out += text(rightX + 12, 34, "MEMORY (FLAT TAPE)", 14, P.muted);
    for (const id of physicalSlots) {
      const def = scenario.slotDefs[id];
      const snap = step.slots[id];
      const prevSnap = prev == null ? void 0 : prev.slots[id];
      if (def.kind !== "ptr" || !snap.targetId) continue;
      const fromCell = placed.get(id);
      const toCell = placed.get(snap.targetId);
      if (!fromCell || !toCell) continue;
      const wasAlive = (prevSnap == null ? void 0 : prevSnap.state) === "live" && prevSnap.targetId;
      if (snap.state === "live") {
        const growing = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
        const following = animate && (op == null ? void 0 : op.kind) === "deref" && op.ptrSlotId === id;
        out += drawPointerArc(fromCell, toCell, slotColor(P, def), P, {
          archY: memY - 76,
          dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
          growAt: growing ? T.prepare + T.travel : null,
          followAt: following ? T.prepare : null
        });
      } else if (snap.state === "dead" && animate && (op == null ? void 0 : op.kind) === "teardown" && wasAlive) {
        out += drawPointerArc(fromCell, toCell, slotColor(P, def), P, {
          archY: memY - 76,
          fadeOutAt: 0.15
        });
      }
    }
    const visibleFrames = step.frames;
    if (visibleFrames.length > 1) {
      frameDividerXs.slice(0, visibleFrames.length - 1).forEach((dx) => {
        out += `<line x1="${round(dx)}" y1="${memY - 24}" x2="${round(dx)}" y2="${bracketY + 8}" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 5"/>`;
      });
    }
    for (const id of physicalSlots) {
      const cell = placed.get(id);
      const snap = step.slots[id];
      if (snap.state === "unborn") continue;
      const frame = step.frames.find((f) => f.id === cell.frameId);
      const frameDimmed = (frame == null ? void 0 : frame.status) === "paused" && !isSlotTargeted(step, id);
      const isAllocating = (op == null ? void 0 : op.kind) === "alloc" && op.slotId === id || (op == null ? void 0 : op.kind) === "enter" && op.allocSlotId === id || (op == null ? void 0 : op.kind) === "call_alloc" && cell.frameId === op.frameId;
      const isWriting = (op == null ? void 0 : op.kind) === "write" && op.slotId === id || (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
      const isTearingDown = (op == null ? void 0 : op.kind) === "teardown" && cell.frameId === op.frameId;
      out += drawStandardCell(cell, step, prev, P, animate, {
        dimmed: frameDimmed,
        highlightColor: slotHighlightColor(op, id, P),
        highlightBegin: (op == null ? void 0 : op.kind) === "deref" || (op == null ? void 0 : op.kind) === "alias" ? T.prepare + T.follow - 0.15 : 0.1,
        isWriting,
        isAllocating,
        isTearingDown
      });
    }
    for (const f of step.frames) {
      const span = frameSpans.get(f.id);
      if (!span || !span.empty) continue;
      const cx = (span.x1 + span.x2) / 2;
      const isDead = f.status === "dead";
      const isTearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
      let emptyMarkup = `<rect x="${round(span.x1 + 4)}" y="${memY + 6}" width="${round(span.x2 - span.x1 - 8)}" height="${CELL - 12}" rx="6" fill="none" stroke="${P.gapStroke}" stroke-width="1.5" stroke-dasharray="5 4"/>` + text(cx, memY + CELL / 2 + 5, "no local cells", 14, P.grey, "middle");
      if (isTearing) {
        emptyMarkup = `<g opacity="1">${fade(1, 0.35, 0.45, 0.1)}${emptyMarkup}</g>`;
      } else if (isDead) {
        emptyMarkup = `<g opacity="0.35">${emptyMarkup}</g>`;
      }
      out += emptyMarkup;
    }
    for (const id of scenario.slotOrder) {
      const def = scenario.slotDefs[id];
      if (def.kind !== "ref") continue;
      const snap = step.slots[id];
      const prevSnap = prev == null ? void 0 : prev.slots[id];
      const targetId = snap.targetId ?? (prevSnap == null ? void 0 : prevSnap.targetId);
      if (!targetId) continue;
      const targetCell = placed.get(targetId);
      if (!targetCell) continue;
      const tagCx = targetCell.x + targetCell.w / 2;
      const tagCy = targetCell.y + CELL + 58;
      const col = slotColor(P, def);
      const label = `${def.name}`;
      const scopeHint = `${def.frameId}::`;
      const fullLabel = `${scopeHint}${label}`;
      const binding = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
      const aliasing = animate && (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === id;
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === def.frameId;
      if (snap.state === "live" && snap.targetId) {
        let tag = pillBadge(tagCx, tagCy, fullLabel, P.panel, col, col, 15, 9);
        if (aliasing) {
          tag += `<g opacity="0">${fade(0, 0.55, 0.2, 0.05)}${fade(0.55, 0, 0.4, 0.75)}${pillBadge(tagCx, tagCy, fullLabel, col, col, P.bg, 15, 9)}</g>`;
        }
        if (binding) {
          const at = T.prepare + T.travel;
          tag = `<g opacity="0">${show(at)}<g transform="translate(${round(tagCx)} ${round(tagCy)})"><g>${pulse(at - 0.05)}<g transform="translate(${round(-tagCx)} ${round(-tagCy)})">${tag}</g></g></g></g>`;
        }
        out += tag;
      } else if (snap.state === "dead" && tearing && (prevSnap == null ? void 0 : prevSnap.state) === "live") {
        out += `<g opacity="1">${fade(1, 0, 0.45, 0.15)}${pillBadge(tagCx, tagCy, fullLabel, P.panel, col, col, 15, 9)}</g>`;
      }
    }
    for (const f of step.frames) {
      const span = frameSpans.get(f.id);
      if (!span) continue;
      const x1 = span.x1 + 2;
      const x2 = span.x2 - 2;
      const mid = (x1 + x2) / 2;
      const active = f.status === "active";
      const dead = f.status === "dead";
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
      const color = active ? P.read : dead ? P.deadStroke : P.muted;
      const bPath = `M ${round(x1)} ${bracketY - 8} V ${bracketY} H ${round(x2)} V ${bracketY - 8}`;
      const labelStr = dead ? `${f.fnName}() · ended` : `${f.fnName}()`;
      let bMarkup = `<path d="${bPath}" fill="none" stroke="${color}" stroke-width="${active ? 2.5 : 1.8}"${dead ? ' stroke-dasharray="5 4"' : ""}/>` + text(mid, bracketY + 19, labelStr, 15, active ? P.read : P.muted, "middle");
      if (tearing) {
        bMarkup = `<g opacity="1">${fade(1, 0.45, 0.5, 0.15)}${bMarkup}</g>`;
      } else if (dead) {
        bMarkup = `<g opacity="0.45">${bMarkup}</g>`;
      }
      out += bMarkup;
    }
    const dockChipTop = (idx) => dockY + idx * (dockRowH + 8);
    if (pausedCallers.length > 0) {
      pausedCallers.forEach((pf, idx) => {
        const cy = dockChipTop(idx);
        const isWaitingTarget = idx === pausedCallers.length - 1;
        out += rect(rightX, cy, rightW, dockRowH, P.panel, isWaitingTarget ? P.tether : P.gapStroke, 6, 1.5);
        const badgeW = pf.fnName.length * 14 * CHAR + 18;
        out += rect(rightX + 8, cy + 8, badgeW, 26, P.bg, P.gapStroke, 5, 1);
        out += text(rightX + 8 + badgeW / 2, cy + 25, pf.fnName, 14, P.muted, "middle");
        const exprX = rightX + badgeW + 22;
        const exprY = cy + 27;
        const pPane = pf.pausedPane;
        const cSpan = pf.callSpan;
        if (cSpan) {
          const ch = 19 * CHAR;
          out += `<rect x="${round(exprX + cSpan[0] * ch - 4)}" y="${cy + 7}" width="${round((cSpan[1] - cSpan[0]) * ch + 8)}" height="28" rx="5" fill="${P.highlight}" stroke="${P.tether}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
        }
        out += renderColoredText(exprX, exprY, pPane, 19, P, scenario, pf.id);
        out += text(rightX + rightW - 14, cy + 25, "paused", 13, P.grey, "end");
      });
    } else if (animate && (op == null ? void 0 : op.kind) === "return_sub" && prev) {
      const prevPaused = prev.frames.filter((f) => f.status === "paused" && f.pausedPane);
      const caller = prevPaused[prevPaused.length - 1];
      if (caller == null ? void 0 : caller.pausedPane) {
        const cy = dockChipTop(0);
        out += `<g opacity="1">${fade(1, 0, 0.3, 1.15)}` + rect(rightX, cy, rightW, dockRowH, P.panel, P.vars[4], 6, 2) + text(rightX + 16, cy + 26, `${caller.fnName}:  ${step.pane}`, 19, P.vars[4]) + `</g>`;
      }
    } else {
      out += `<rect x="${round(rightX)}" y="${round(dockY)}" width="${round(rightW)}" height="${dockRowH}" rx="6" fill="none" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="4 6" opacity="0.45"/>` + text(rightX + 14, dockY + 26, "suspended callers appear here during a call", 14, P.grey);
    }
    const paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate);
    out += paneRes.markup;
    if (animate && op) {
      const ty = paneRes.ty - 10;
      const spanCx = (sp) => paneRes.tx + (sp[0] + sp[1]) / 2 * paneRes.paneChar;
      const p = (...vals) => vals.map(round).join(" ");
      const midY = memY + CELL + 28;
      if (op.kind === "read" || op.kind === "return_eval" && op.readSlotId) {
        const sid = op.kind === "read" ? op.slotId : op.readSlotId;
        const cell = placed.get(sid);
        if (cell) {
          const sx = cell.x + cell.w / 2;
          const sy = cell.y + cell.h / 2;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "addr") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = cell.x + 18;
          const sy = cell.y - 14;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx - 24, sy + 60)}, ${p(dx, midY)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "write") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = spanCx(op.span);
          const ex = cell.x + cell.w / 2;
          const ey = cell.y + cell.h / 2;
          out += flyingPill(
            op.value,
            P.write,
            `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "pass_arg") {
        const sx = spanCx(op.arg.fromSpan);
        if (op.arg.kind === "ref" && op.arg.targetSlotId) {
          const target = placed.get(op.arg.targetSlotId);
          if (target) {
            const ex = target.x + target.w / 2;
            const ey = target.y + CELL + 58;
            const col = slotColor(P, scenario.slotDefs[op.arg.paramId]);
            out += flyingPill(
              `${op.frameId}::${op.arg.paramName}`,
              col,
              `M ${p(sx, ty)} C ${p(sx, ey + 60)}, ${p(ex, ey + 60)}, ${p(ex, ey)}`,
              T.prepare,
              T.travel,
              T.prepare + T.travel,
              P,
              18
            );
          }
        } else {
          const dest = placed.get(op.arg.paramId);
          if (dest) {
            const ex = dest.x + dest.w / 2;
            const ey = dest.y + dest.h / 2;
            out += flyingPill(
              op.arg.argText,
              P.write,
              `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
              T.prepare,
              T.travel,
              T.prepare + T.travel,
              P,
              paneRes.paneSize
            );
          }
        }
      } else if (op.kind === "return_sub") {
        const sx = rightX + 110;
        const sy = ty;
        const ex = paneRes.tx + op.callSpan[0] * paneRes.paneChar + 14;
        const ey = dockY + 21;
        out += flyingPill(
          op.value,
          P.vars[4],
          `M ${p(sx, sy)} C ${p(sx + 40, sy - 60)}, ${p(ex, ey + 40)}, ${p(ex, ey)}`,
          0.15,
          0.85,
          1.05,
          P,
          paneRes.paneSize
        );
      }
    }
    return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
  }
  function renderVariantB(input) {
    var _a, _b;
    const { scenario, stepIndex, P, animate } = input;
    const step = scenario.steps[stepIndex];
    const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
    const op = animate ? step.op : null;
    const codeX = MARGIN;
    const codeW = codePanelWidth(scenario);
    const rightX = codeX + codeW + 46;
    const allFrameIds = Array.from(new Set(scenario.slotOrder.map((id) => scenario.slotDefs[id].frameId)));
    const maxCellsInRow = Math.max(
      ...allFrameIds.map((fid) => scenario.slotOrder.filter((id) => scenario.slotDefs[id].frameId === fid).length)
    );
    const trayHeaderW = 112;
    const retSlotW = 104;
    const cellW = (def) => def.size === 8 ? 104 : 84;
    const rightW = Math.max(540, trayHeaderW + maxCellsInRow * 100 + retSlotW + 46);
    const trayH = 128;
    const trayGap = 52;
    const topY = 48;
    const placed = /* @__PURE__ */ new Map();
    const trayBoxes = /* @__PURE__ */ new Map();
    allFrameIds.forEach((fid, rowIdx) => {
      const ty = topY + rowIdx * (trayH + trayGap);
      const cellsXStart = rightX + trayHeaderW + 18;
      let cx = cellsXStart;
      const fSlots = scenario.slotOrder.filter((id) => scenario.slotDefs[id].frameId === fid);
      for (const id of fSlots) {
        const def = scenario.slotDefs[id];
        const w = cellW(def);
        placed.set(id, { def, x: cx, y: ty + 30, w, h: CELL, frameId: fid });
        cx += w + 12;
      }
      trayBoxes.set(fid, {
        x: rightX,
        y: ty,
        w: rightW,
        h: trayH,
        retCx: rightX + rightW - retSlotW / 2 - 12,
        retCy: ty + trayH / 2
      });
    });
    const lastTrayBottom = topY + allFrameIds.length * trayH + (allFrameIds.length - 1) * trayGap;
    const paneY = lastTrayBottom + 24;
    const paneH = 80;
    const rightBottom = paneY + paneH + 18;
    const codeH = Math.max(scenario.source.length * LINE + 36, rightBottom - MARGIN);
    const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
    const width = rightX + rightW + MARGIN;
    let out = "";
    const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
      x: codeX,
      y: MARGIN,
      w: codeW,
      h: codeH,
      topPad: 46
    });
    out += codeRendered.markup;
    const tetherMid = paneY + paneH / 2;
    const tetherPath = (line) => `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
    const tD = tetherPath(step.line);
    out += animated(
      `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
      animate && prev && prev.line !== step.line ? animateAttr("d", tetherPath(prev.line), tD, 0.35) : ""
    );
    out += text(rightX + 4, 34, "STACKED CALL FRAMES (TOP → BOTTOM)", 14, P.muted);
    for (const f of step.frames) {
      const box = trayBoxes.get(f.id);
      if (!box) continue;
      const active = f.status === "active";
      const paused = f.status === "paused";
      const dead = f.status === "dead";
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
      const opening = animate && (op == null ? void 0 : op.kind) === "call_alloc" && op.frameId === f.id;
      const border = active ? P.read : dead ? P.deadStroke : P.gapStroke;
      const bgFill = dead ? P.deadFill : P.panel;
      const dash = dead ? ' stroke-dasharray="6 5"' : "";
      const accent = active ? P.read : paused ? P.muted : P.deadStroke;
      let tray = `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="9" fill="${bgFill}" stroke="${border}" stroke-width="${active ? 2 : 1.5}"${dash}/>` + rect(box.x, box.y + 8, 5, box.h - 16, accent, "none", 2) + text(box.x + 18, box.y + 48, `${f.fnName}()`, 20, active ? P.read : dead ? P.grey : P.muted) + text(
        box.x + 18,
        box.y + 72,
        active ? "active" : paused ? `paused L${(f.pausedLine ?? 0) + 1}` : "ended",
        14,
        active ? P.fg : P.grey
      );
      tray += `<line x1="${round(box.x + trayHeaderW)}" y1="${round(box.y + 14)}" x2="${round(box.x + trayHeaderW)}" y2="${round(box.y + box.h - 14)}" stroke="${P.gapStroke}" stroke-width="1"/>`;
      if (f.id !== "main" && f.returnType !== "void") {
        const carry = ((_a = step.returnCarry) == null ? void 0 : _a.fromFrameId) === f.id ? step.returnCarry : ((_b = prev == null ? void 0 : prev.returnCarry) == null ? void 0 : _b.fromFrameId) === f.id && (op == null ? void 0 : op.kind) === "teardown" ? prev.returnCarry : null;
        const rx = box.retCx - retSlotW / 2;
        const ry = box.retCy - 30;
        const hasVal = Boolean(carry);
        const rColor = hasVal ? P.vars[4] : P.gapStroke;
        const rFill = hasVal ? P.bg : "none";
        const rMarkup = `<rect x="${round(rx)}" y="${round(ry)}" width="${round(retSlotW)}" height="60" rx="8" fill="${rFill}" stroke="${rColor}" stroke-width="${hasVal ? 2.5 : 1.5}" stroke-dasharray="${hasVal ? "" : "5 4"}"/>` + text(box.retCx, ry + 18, "return", 13, hasVal ? P.vars[4] : P.grey, "middle") + text(box.retCx, ry + 46, carry ? carry.value : "—", 24, hasVal ? P.fg : P.grey, "middle");
        tray += rMarkup;
      }
      if (opening) {
        tray = `<g opacity="0">${fade(0, 1, 0.4, 0.05)}${tray}</g>`;
      } else if (tearing) {
        tray = `<g opacity="1">${fade(1, 0.65, 0.45, 0.15)}${tray}</g>`;
      } else if (dead) {
        tray = `<g opacity="0.65">${tray}</g>`;
      }
      out += tray;
      const fSlots = scenario.slotOrder.filter((id) => scenario.slotDefs[id].frameId === f.id);
      for (const id of fSlots) {
        const cell = placed.get(id);
        const snap = step.slots[id];
        if (snap.state === "unborn") continue;
        const dimmed = paused && !isSlotTargeted(step, id);
        const isAllocating = (op == null ? void 0 : op.kind) === "alloc" && op.slotId === id || (op == null ? void 0 : op.kind) === "enter" && op.allocSlotId === id || (op == null ? void 0 : op.kind) === "call_alloc" && cell.frameId === op.frameId;
        const isWriting = (op == null ? void 0 : op.kind) === "write" && op.slotId === id || (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
        const isTearingDown = (op == null ? void 0 : op.kind) === "teardown" && cell.frameId === op.frameId;
        out += drawStandardCell(cell, step, prev, P, animate, {
          dimmed,
          hiddenRef: cell.def.kind === "ref",
          highlightColor: slotHighlightColor(op, id, P),
          highlightBegin: (op == null ? void 0 : op.kind) === "deref" || (op == null ? void 0 : op.kind) === "alias" ? T.prepare + T.follow - 0.15 : 0.1,
          isWriting,
          isAllocating,
          isTearingDown
        });
      }
    }
    for (const id of scenario.slotOrder) {
      const def = scenario.slotDefs[id];
      if (def.kind !== "ptr" && def.kind !== "ref") continue;
      const snap = step.slots[id];
      const prevSnap = prev == null ? void 0 : prev.slots[id];
      if (!snap.targetId) continue;
      const from = placed.get(id);
      const to = placed.get(snap.targetId);
      if (!from || !to) continue;
      const isRef = def.kind === "ref";
      const col = slotColor(P, def);
      const wasAlive = (prevSnap == null ? void 0 : prevSnap.state) === "live" && prevSnap.targetId;
      const sx = from.x + from.w;
      const sy = from.y + from.h / 2;
      const ex = to.x + to.w + 4;
      const ey = to.y + to.h / 2;
      const bulgeX = Math.max(sx, ex) + 58;
      const d = `M ${round(sx)} ${round(sy)} C ${round(bulgeX)} ${round(sy)}, ${round(bulgeX)} ${round(ey)}, ${round(ex)} ${round(ey)}`;
      const head = `<path d="M -9 -5.5 L 0 0 L -9 5.5 Z" fill="${col}" transform="translate(${round(ex)} ${round(ey)}) rotate(180)"/>`;
      const drawCrossArrow = (arrowOpts) => {
        const grow = arrowOpts.growAt !== null && arrowOpts.growAt !== void 0 ? ` data-grow="${round(arrowOpts.growAt)}"` : "";
        const dash = isRef ? ' stroke-dasharray="7 5"' : "";
        let g = "<g>";
        if (arrowOpts.fadeOutAt !== null && arrowOpts.fadeOutAt !== void 0) {
          g += fade(1, 0, 0.35, arrowOpts.fadeOutAt);
        }
        g += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/>`;
        g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.5"${dash}${grow}/>`;
        if (arrowOpts.growAt !== null && arrowOpts.growAt !== void 0) {
          g += `<g opacity="0">${fade(0, 1, 0.15, arrowOpts.growAt + 0.45)}${head}</g>`;
        } else {
          g += head;
        }
        if (arrowOpts.followAt !== null && arrowOpts.followAt !== void 0) {
          g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" data-follow="${round(arrowOpts.followAt)}"/>`;
        }
        if (isRef) {
          g += text(bulgeX - 8, (sy + ey) / 2 + 5, "alias", 13, col, "start");
        }
        g += "</g>";
        return g;
      };
      if (snap.state === "live") {
        const growing = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
        const following = animate && ((op == null ? void 0 : op.kind) === "deref" && op.ptrSlotId === id || (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === id);
        out += drawCrossArrow({
          growAt: growing ? T.prepare + T.travel : null,
          followAt: following ? T.prepare : null
        });
      } else if (snap.state === "dead" && animate && (op == null ? void 0 : op.kind) === "teardown" && wasAlive) {
        out += drawCrossArrow({ fadeOutAt: 0.15 });
      }
    }
    if (step.handoff) {
      const calleeBox = trayBoxes.get(step.handoff.calleeFrameId);
      if (calleeBox) {
        const railY = calleeBox.y - 38;
        const firstCell = placed.get(step.handoff.args[0].paramId);
        const lastCell = placed.get(step.handoff.args[step.handoff.args.length - 1].paramId);
        if (firstCell && lastCell) {
          out += `<rect x="${round(firstCell.x - 10)}" y="${round(railY - 4)}" width="${round(lastCell.x + lastCell.w - firstCell.x + 20)}" height="32" rx="16" fill="${P.pane}" stroke="${P.read}" stroke-width="1.5"/>`;
        }
        step.handoff.args.forEach((arg, idx) => {
          const dest = placed.get(arg.paramId);
          if (!dest) return;
          const cx = dest.x + dest.w / 2;
          const passed = idx < step.handoff.passedCount;
          const passingNow = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramIndex === idx;
          const chipLabel = arg.kind === "ref" ? `#${idx + 1} &${arg.argText} (64)` : `#${idx + 1}: ${arg.argText}`;
          const chipColor = passingNow ? P.write : passed ? P.muted : P.read;
          out += text(cx, railY + 17, chipLabel, 15, chipColor, "middle");
          const arrowTop = railY + 28;
          const arrowBot = dest.y - 26;
          out += `<line x1="${round(cx)}" y1="${round(arrowTop)}" x2="${round(cx)}" y2="${round(arrowBot)}" stroke="${chipColor}" stroke-width="${passingNow ? 2.5 : 1.5}" stroke-dasharray="${passed && !passingNow ? "3 3" : ""}"/><path d="M -5 -4 L 0 2 L 5 -4 Z" fill="${chipColor}" transform="translate(${round(cx)} ${round(arrowBot)})"/>`;
          if (passingNow) {
            const dropVal = arg.kind === "ref" ? "64" : arg.argText;
            out += flyingPill(
              dropVal,
              P.write,
              `M ${round(cx)} ${round(railY + 12)} L ${round(cx)} ${round(dest.y + dest.h / 2)}`,
              T.prepare * 0.7,
              T.travel * 0.85,
              T.prepare * 0.7 + T.travel * 0.85,
              P,
              22
            );
          }
        });
      }
    }
    const paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate);
    out += paneRes.markup;
    if (animate && op) {
      const ty = paneRes.ty - 10;
      const spanCx = (sp) => paneRes.tx + (sp[0] + sp[1]) / 2 * paneRes.paneChar;
      const p = (...vals) => vals.map(round).join(" ");
      if (op.kind === "read") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = cell.x + cell.w / 2;
          const sy = cell.y + cell.h / 2;
          const dx = spanCx(op.span);
          const midY = (sy + ty) / 2;
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "addr") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = cell.x + 16;
          const sy = cell.y - 12;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx - 30, sy + 80)}, ${p(dx, ty - 70)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "write") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = spanCx(op.span);
          const ex = cell.x + cell.w / 2;
          const ey = cell.y + cell.h / 2;
          const midY = (ey + ty) / 2;
          out += flyingPill(
            op.value,
            P.write,
            `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "return_eval") {
        const tray = trayBoxes.get(op.frameId);
        if (tray) {
          const sx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.vars[4],
            `M ${p(sx, ty)} C ${p(sx + 40, ty - 70)}, ${p(tray.retCx, tray.retCy + 70)}, ${p(tray.retCx, tray.retCy)}`,
            0.35,
            0.85,
            1.25,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "return_sub") {
        const tray = trayBoxes.get(op.frameId);
        if (tray) {
          const dx = paneRes.tx + op.callSpan[0] * paneRes.paneChar + 14;
          out += flyingPill(
            op.value,
            P.vars[4],
            `M ${p(tray.retCx, tray.retCy)} C ${p(tray.retCx, ty - 60)}, ${p(dx, ty - 60)}, ${p(dx, ty)}`,
            0.15,
            0.9,
            1.1,
            P,
            paneRes.paneSize
          );
        }
      }
    }
    return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
  }
  function renderVariantC(input) {
    var _a, _b, _c;
    const { scenario, stepIndex, P, animate } = input;
    const step = scenario.steps[stepIndex];
    const prev = stepIndex > 0 ? scenario.steps[stepIndex - 1] : null;
    const op = animate ? step.op : null;
    const codeX = MARGIN;
    const codeW = codePanelWidth(scenario, 16);
    const rightX = codeX + codeW + 46;
    const hasPtrParam = scenario.slotOrder.some((id) => scenario.slotDefs[id].kind === "ptr");
    const frameTopY = hasPtrParam ? 116 : 64;
    const cellY = frameTopY + 46;
    const frameH = CELL + 88;
    const cellW = (def) => def.kind === "ref" ? 136 : Math.max(def.size === 8 ? 104 : 84, Math.ceil(def.name.length * 22 * CHAR + 20));
    const allFrameIds = Array.from(new Set(scenario.slotOrder.map((id) => scenario.slotDefs[id].frameId)));
    const placed = /* @__PURE__ */ new Map();
    const frameRects = /* @__PURE__ */ new Map();
    let cursorX = rightX;
    for (const fid of allFrameIds) {
      const fSlots = scenario.slotOrder.filter((id) => scenario.slotDefs[id].frameId === fid);
      const padX = 14;
      const fx = cursorX;
      let cx = fx + padX;
      for (const id of fSlots) {
        const def = scenario.slotDefs[id];
        const w = cellW(def);
        placed.set(id, { def, x: cx, y: cellY, w, h: CELL, frameId: fid });
        cx += w + 10;
      }
      const fw = Math.max(120, cx - fx - 10 + padX);
      frameRects.set(fid, { x: fx, y: frameTopY, w: fw, h: frameH });
      cursorX += fw + 22;
    }
    const rightW = Math.max(540, cursorX - 22 - rightX);
    const ribbonY = frameTopY + frameH + 30;
    const ribbonH = 44;
    const paneY = ribbonY + ribbonH + 14;
    const paneH = 82;
    const rightBottom = paneY + paneH + 22;
    const codeH = Math.max(scenario.source.length * LINE + 76, rightBottom - MARGIN);
    const height = Math.max(MARGIN + codeH + MARGIN, rightBottom + MARGIN);
    const width = rightX + rightW + MARGIN;
    let out = "";
    const codeRendered = renderCodePanel(scenario, step, prev, P, animate, {
      x: codeX,
      y: MARGIN,
      w: codeW,
      h: codeH,
      topPad: 82,
      gutterExtra: 14,
      showCallGutter: true,
      showBreadcrumb: true
    });
    out += codeRendered.markup;
    const tetherMid = paneY + paneH / 2;
    const tetherPath = (line) => `M ${round(codeX + codeW + 4)} ${round(codeRendered.lineYs[line] - 10)} H ${round(codeX + codeW + 24)} V ${round(tetherMid)} H ${round(rightX)}`;
    const tD = tetherPath(step.line);
    out += animated(
      `<path d="${tD}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
      animate && prev && prev.line !== step.line ? animateAttr("d", tetherPath(prev.line), tD, 0.35) : ""
    );
    for (const f of step.frames) {
      const fr = frameRects.get(f.id);
      if (!fr) continue;
      const active = f.status === "active";
      const paused = f.status === "paused";
      const dead = f.status === "dead";
      const opening = animate && (op == null ? void 0 : op.kind) === "call_alloc" && op.frameId === f.id;
      const tearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
      const stroke = active ? P.read : dead ? P.deadStroke : P.tether;
      const dash = dead ? ' stroke-dasharray="6 5"' : "";
      const tabLabel = `${f.fnName}()`;
      const tabW = Math.max(66, tabLabel.length * 16 * CHAR + 20);
      let box = `<rect x="${round(fr.x)}" y="${round(fr.y)}" width="${round(fr.w)}" height="${round(fr.h)}" rx="9" fill="${dead ? P.deadFill : "none"}" stroke="${stroke}" stroke-width="${active ? 2.5 : 1.8}"${dash}/><rect x="${round(fr.x + 10)}" y="${round(fr.y - 13)}" width="${round(tabW)}" height="24" rx="6" fill="${active ? P.read : P.panel}" stroke="${stroke}" stroke-width="1.5"/>` + text(
        fr.x + 10 + tabW / 2,
        fr.y + 4,
        tabLabel,
        15,
        active ? P.bg : dead ? P.grey : P.muted,
        "middle"
      );
      if (dead) {
        box += text(fr.x + fr.w - 10, fr.y + 4, "ended", 12, P.grey, "end");
      }
      if (opening) {
        box = `<g opacity="0">${fade(0, 1, 0.4, 0.05)}${box}</g>`;
      } else if (tearing) {
        box = `<g opacity="1">${fade(1, 0.5, 0.45, 0.15)}${box}</g>`;
      } else if (dead) {
        box = `<g opacity="0.5">${box}</g>`;
      }
      out += box;
      const fSlots = scenario.slotOrder.filter((id) => scenario.slotDefs[id].frameId === f.id);
      for (const id of fSlots) {
        const cell = placed.get(id);
        const snap = step.slots[id];
        if (snap.state === "unborn") continue;
        if (cell.def.kind === "ref") {
          const col = slotColor(P, cell.def);
          const pillCx = cell.x + cell.w / 2;
          const pillCy = cell.y + cell.h / 2;
          const targetId = snap.targetId ?? ((_a = prev == null ? void 0 : prev.slots[id]) == null ? void 0 : _a.targetId);
          const targetCell = targetId ? placed.get(targetId) : null;
          const binding = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
          const aliasing = animate && (op == null ? void 0 : op.kind) === "alias" && op.refSlotId === id;
          const isTearing = animate && (op == null ? void 0 : op.kind) === "teardown" && op.frameId === f.id;
          if (snap.state === "live") {
            let pill = `<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" fill="${P.bg}" stroke="${col}" stroke-width="2.5"/>` + text(pillCx, pillCy + 7, cell.def.name, 20, col, "middle") + text(pillCx, pillCy + 42, "alias · no cell", 12, P.muted, "middle");
            if (aliasing) {
              pill += `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.4, 0.85)}<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" fill="${col}"/></g>`;
            }
            if (binding) {
              pill = `<g opacity="0">${fade(0, 1, 0.35, 0.25)}${pill}</g>`;
            }
            out += pill;
            if (targetCell && snap.targetId) {
              const sx = cell.x + 4;
              const sy = pillCy;
              const ex = targetCell.x + targetCell.w + 2;
              const ey = targetCell.y + targetCell.h / 2;
              const d = `M ${round(sx)} ${round(sy)} C ${round((sx + ex) / 2)} ${round(sy)}, ${round((sx + ex) / 2)} ${round(ey)}, ${round(ex)} ${round(ey)}`;
              const grow = binding ? ` data-grow="${round(T.prepare + 0.35)}"` : "";
              out += `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="8"${grow}/><path d="${d}" fill="none" stroke="${col}" stroke-width="3"${grow}/><circle cx="${round(ex)}" cy="${round(ey)}" r="5" fill="${col}"/>`;
              if (aliasing) {
                out += `<path d="${d}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`;
              }
            }
          } else if (snap.state === "dead" && isTearing && ((_b = prev == null ? void 0 : prev.slots[id]) == null ? void 0 : _b.state) === "live") {
            out += `<g opacity="1">${fade(1, 0, 0.45, 0.15)}<rect x="${round(cell.x + 4)}" y="${round(pillCy - 22)}" width="${round(cell.w - 8)}" height="44" rx="22" fill="${P.bg}" stroke="${col}" stroke-width="2"/>` + text(pillCx, pillCy + 7, cell.def.name, 20, col, "middle") + `</g>`;
          }
          continue;
        }
        const dimmed = paused && !isSlotTargeted(step, id);
        const isAllocating = (op == null ? void 0 : op.kind) === "alloc" && op.slotId === id || (op == null ? void 0 : op.kind) === "enter" && op.allocSlotId === id || (op == null ? void 0 : op.kind) === "call_alloc" && cell.frameId === op.frameId;
        const isWriting = (op == null ? void 0 : op.kind) === "write" && op.slotId === id || (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
        const isTearingDown = (op == null ? void 0 : op.kind) === "teardown" && cell.frameId === op.frameId;
        out += drawStandardCell(cell, step, prev, P, animate, {
          dimmed,
          highlightColor: slotHighlightColor(op, id, P),
          highlightBegin: (op == null ? void 0 : op.kind) === "deref" || (op == null ? void 0 : op.kind) === "alias" ? T.prepare + T.follow - 0.15 : 0.1,
          isWriting,
          isAllocating,
          isTearingDown
        });
      }
    }
    for (const id of scenario.slotOrder) {
      const def = scenario.slotDefs[id];
      if (def.kind !== "ptr") continue;
      const snap = step.slots[id];
      const prevSnap = prev == null ? void 0 : prev.slots[id];
      if (!snap.targetId) continue;
      const from = placed.get(id);
      const to = placed.get(snap.targetId);
      if (!from || !to) continue;
      const wasAlive = (prevSnap == null ? void 0 : prevSnap.state) === "live" && prevSnap.targetId;
      const fromAnchor = { ...from, x: from.x + from.w - 28, w: 28 };
      const toAnchor = { ...to, x: to.x + to.w - 28, w: 28 };
      if (snap.state === "live") {
        const growing = animate && (op == null ? void 0 : op.kind) === "pass_arg" && op.arg.paramId === id;
        const following = animate && (op == null ? void 0 : op.kind) === "deref" && op.ptrSlotId === id;
        out += drawPointerArc(fromAnchor, toAnchor, slotColor(P, def), P, {
          archY: frameTopY - 74,
          dimmed: def.frameId !== step.activeFrameId && !isSlotTargeted(step, id),
          growAt: growing ? T.prepare + T.travel : null,
          followAt: following ? T.prepare : null
        });
      } else if (snap.state === "dead" && animate && (op == null ? void 0 : op.kind) === "teardown" && wasAlive) {
        out += drawPointerArc(fromAnchor, toAnchor, slotColor(P, def), P, {
          archY: frameTopY - 74,
          fadeOutAt: 0.15
        });
      }
    }
    let overridePane;
    const sigBindingCenters = [];
    if (step.handoff) {
      out += rect(rightX, ribbonY, rightW, ribbonH, P.panel, P.gapStroke, 6, 1.5);
      out += text(rightX + 14, ribbonY + 27, "call:", 15, P.muted);
      out += renderColoredText(
        rightX + 68,
        ribbonY + 28,
        step.handoff.callerPane,
        19,
        P,
        scenario,
        ((_c = step.frames.find((f) => f.status === "paused")) == null ? void 0 : _c.id) ?? "main"
      );
      const bindings = step.handoff.args.map((a, idx) => {
        const rhs = idx < step.handoff.passedCount ? a.argText : "?";
        return `${a.paramType} ${a.paramName} = ${rhs}`;
      }).join(",  ");
      overridePane = {
        text: bindings,
        frameId: step.handoff.calleeFrameId
      };
      const maxLen = Math.max(bindings.length, 14);
      const pSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 36) / (maxLen * CHAR)));
      const pChar = pSize * CHAR;
      let searchAt = 0;
      for (const a of step.handoff.args) {
        const piece = `${a.paramType} ${a.paramName} = `;
        const idx = bindings.indexOf(piece, searchAt);
        const valStart = idx >= 0 ? idx + piece.length : 0;
        sigBindingCenters.push(rightX + 20 + (valStart + a.argText.length / 2) * pChar);
        searchAt = valStart + 1;
      }
    } else if (step.returnCarry) {
      const chipCx = rightX + rightW / 2;
      const chipCy = ribbonY + ribbonH / 2;
      const label = `return value:  ${step.returnCarry.value}`;
      const chip = pillBadge(chipCx, chipCy, label, P.panel, P.vars[4], P.vars[4], 18, 16);
      if (animate && (op == null ? void 0 : op.kind) === "return_eval") {
        out += `<g opacity="0">${fade(0, 1, 0.35, 0.45)}${chip}</g>`;
      } else if (animate && (op == null ? void 0 : op.kind) === "return_sub") {
        out += `<g opacity="1">${fade(1, 0, 0.25, 0.9)}${chip}</g>`;
      } else {
        out += chip;
      }
    } else {
      const topPaused = [...step.frames].reverse().find((f) => f.status === "paused" && f.pausedPane);
      if (topPaused) {
        out += `<rect x="${round(rightX)}" y="${round(ribbonY + 6)}" width="${round(rightW)}" height="32" rx="6" fill="${P.panel}" stroke="${P.gapStroke}" stroke-width="1" stroke-dasharray="4 4"/>` + text(
          rightX + 14,
          ribbonY + 27,
          `↩ waiting in ${topPaused.fnName}():  ${topPaused.pausedPane}`,
          15,
          P.muted
        );
      }
    }
    let paneRes;
    if (animate && (op == null ? void 0 : op.kind) === "return_sub" && prev) {
      const caller = prev.frames.find((f) => f.id === op.callerFrameId);
      const before = (caller == null ? void 0 : caller.pausedPane) ?? step.pane;
      const [s, e] = op.callSpan;
      const newLen = op.value.length;
      const maxLen = Math.max(before.length, step.pane.length, 14);
      const pSize = Math.min(PANE_SIZE, Math.max(20, (rightW - 36) / (maxLen * CHAR)));
      const pChar = pSize * CHAR;
      const tx = rightX + 20;
      const ty = paneY + paneH / 2 + pSize * 0.34;
      const at = 0.95;
      const sx = tx + s * pChar;
      const dx = (newLen - (e - s)) * pChar;
      let pMarkup = rect(rightX, paneY, rightW, paneH, P.pane, "none", 8);
      pMarkup += exprBg(tx, ty, step.expr, P, pSize);
      pMarkup += `<g opacity="0">${fade(0, 1, 0.15, 0.1)}${fade(1, 0, 0.2, at - 0.05)}${markBox(sx, ty, (e - s) * pChar, P.vars[4], P.derefFill)}</g>`;
      pMarkup += renderPaneText(tx, ty, before, 0, s, op.callSpan, P, scenario, op.callerFrameId, pSize);
      const oldCall = scaleAbout(
        renderPaneText(sx, ty, before, s, e, op.callSpan, P, scenario, op.callerFrameId, pSize),
        sx + (e - s) * pChar / 2,
        ty - 10,
        1,
        0.4,
        at - 0.2,
        0.2
      );
      const newVal = scaleAbout(
        renderPaneText(sx, ty, step.pane, s, s + newLen, step.expr, P, scenario, op.callerFrameId, pSize),
        sx + newLen * pChar / 2,
        ty - 10,
        0.4,
        1,
        at,
        0.28
      );
      pMarkup += `<g>${hide(at)}${oldCall}</g>`;
      pMarkup += `<g opacity="0">${show(at)}${newVal}</g>`;
      pMarkup += glide(
        renderPaneText(tx + e * pChar, ty, before, e, before.length, op.callSpan, P, scenario, op.callerFrameId, pSize),
        dx,
        at + 0.05,
        0.28
      );
      paneRes = { markup: pMarkup, tx, ty, paneSize: pSize, paneChar: pChar };
    } else {
      paneRes = standardPaneBody(rightX, paneY, rightW, paneH, step, prev, P, scenario, animate, overridePane);
    }
    out += paneRes.markup;
    if (animate && op) {
      const ty = paneRes.ty - 10;
      const spanCx = (sp) => paneRes.tx + (sp[0] + sp[1]) / 2 * paneRes.paneChar;
      const p = (...vals) => vals.map(round).join(" ");
      const midY = frameTopY + frameH + 14;
      if (op.kind === "read" || op.kind === "return_eval" && op.readSlotId) {
        const sid = op.kind === "read" ? op.slotId : op.readSlotId;
        const cell = placed.get(sid);
        if (cell) {
          const sx = cell.x + cell.w / 2;
          const sy = cell.y + cell.h / 2;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "addr") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = cell.x + 16;
          const sy = cell.y - 12;
          const dx = spanCx(op.span);
          out += flyingPill(
            op.value,
            P.read,
            `M ${p(sx, sy)} C ${p(sx - 20, midY)}, ${p(dx, midY)}, ${p(dx, ty)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "write") {
        const cell = placed.get(op.slotId);
        if (cell) {
          const sx = spanCx(op.span);
          const ex = cell.x + cell.w / 2;
          const ey = cell.y + cell.h / 2;
          out += flyingPill(
            op.value,
            P.write,
            `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "pass_arg" && op.arg.kind !== "ref") {
        const dest = placed.get(op.arg.paramId);
        if (dest) {
          const sx = sigBindingCenters[op.arg.paramIndex] ?? paneRes.tx + 90;
          const ex = dest.x + dest.w / 2;
          const ey = dest.y + dest.h / 2;
          out += flyingPill(
            op.arg.argText,
            P.write,
            `M ${p(sx, ty)} C ${p(sx, midY)}, ${p(ex, midY)}, ${p(ex, ey)}`,
            T.prepare,
            T.travel,
            T.prepare + T.travel,
            P,
            paneRes.paneSize
          );
        }
      } else if (op.kind === "return_sub") {
        const sx = rightX + rightW / 2;
        const sy = ribbonY + ribbonH / 2;
        const ex = paneRes.tx + (op.callSpan[0] + op.callSpan[1]) / 2 * paneRes.paneChar;
        out += flyingPill(
          op.value,
          P.vars[4],
          `M ${p(sx, sy)} C ${p(sx, sy + 28)}, ${p(ex, ty - 34)}, ${p(ex, ty)}`,
          0.1,
          0.8,
          0.95,
          P,
          paneRes.paneSize
        );
      }
    }
    return { width, height, codeX, codeW, lineYs: codeRendered.lineYs, svg: out };
  }
  function renderVariant(id, input) {
    if (id === "B") return renderVariantB(input);
    if (id === "C") return renderVariantC(input);
    return renderVariantA(input);
  }
  class ProtoPlayer {
    constructor(host, scenario, variant, initialIndex = 0, onIndexChange) {
      __publicField(this, "host");
      __publicField(this, "scenario");
      __publicField(this, "variant");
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
      __publicField(this, "svg");
      __publicField(this, "sceneG");
      __publicField(this, "linesG");
      __publicField(this, "playBtn");
      __publicField(this, "scrub");
      __publicField(this, "countEl");
      __publicField(this, "captionEl");
      __publicField(this, "onIndexChange");
      this.host = host;
      this.scenario = scenario;
      this.variant = variant;
      this.index = Math.max(0, Math.min(scenario.steps.length - 1, initialIndex));
      this.onIndexChange = onIndexChange;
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
      root.innerHTML = '<div class="cv-view"><svg class="cv-stage" role="group" xmlns="http://www.w3.org/2000/svg"><g class="cv-scene" aria-hidden="true"></g><g class="cv-lines"></g></svg></div><div class="proto-caption" aria-live="polite"></div><div class="cv-controls"><div class="cv-transport">' + button("play", S.play, "play", " cv-primary") + button("back", S.back, "back") + button("next", S.next, "next") + button("replay", S.replay, "replay", " cv-icon-only") + `<select class="cv-speed" aria-label="${esc(S.speed)}" title="${esc(S.speed)}">` + [0.5, 1, 1.5, 2].map((v) => `<option value="${v}"${v === 1 ? " selected" : ""}>${v}×</option>`).join("") + `<option value="instant" title="${esc(S.instant)}">⚡</option></select>` + button("reset", S.reset, "reset", " cv-reset") + `</div><div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${this.scenario.steps.length - 1}" value="${this.index}" step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div>`;
      this.host.append(root);
      this.root = root;
      this.svg = root.querySelector(".cv-stage");
      this.sceneG = root.querySelector(".cv-scene");
      this.linesG = root.querySelector(".cv-lines");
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
        }
      });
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
    refreshTheme() {
      this.readPalette();
      this.render(this.animated);
      if (this.animated) this.seek(this.elapsed);
    }
    render(animate) {
      const res = renderVariant(this.variant, {
        scenario: this.scenario,
        stepIndex: this.index,
        P: this.P,
        animate
      });
      this.animated = animate;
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
        const dur = grow ? 0.55 : T.follow;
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
      var _a;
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
      (_a = this.onIndexChange) == null ? void 0 : _a.call(this, this.index);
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
      if (this.index < this.scenario.steps.length - 1) {
        this.playStep(this.index + 1, false);
      }
    }
    back() {
      this.stop();
      if (this.index > 0) this.settle(this.index - 1);
    }
    replay() {
      this.playStep(this.index, false);
    }
    reset() {
      this.stop();
      this.settle(0);
    }
    jumpToLine(line) {
      this.stop();
      const steps = this.scenario.steps;
      const after = steps.findIndex((s, i) => i > this.index && s.line === line);
      const target = after >= 0 ? after : steps.findIndex((s) => s.line === line);
      if (target >= 0) this.settle(target);
    }
    destroy() {
      this.stop();
      this.root.remove();
    }
  }
  const savedStepByScenario = /* @__PURE__ */ new Map();
  let activePlayers = [];
  let currentVariant = "A";
  function readVariantFromUrl() {
    const raw = (new URLSearchParams(location.search).get("variant") || "A").toUpperCase();
    if (raw === "B" || raw === "C") return raw;
    return "A";
  }
  function writeVariantToUrl(v) {
    const url = new URL(location.href);
    url.searchParams.set("variant", v);
    history.replaceState(null, "", url.toString());
  }
  function mountVariant(v, updateUrl = true) {
    currentVariant = v;
    if (updateUrl) writeVariantToUrl(v);
    for (const p of activePlayers) p.destroy();
    activePlayers = [];
    const meta = VARIANTS.find((m) => m.id === v) ?? VARIANTS[0];
    const labelEl = document.getElementById("label");
    if (labelEl) labelEl.textContent = meta.shortLabel;
    const aboutEl = document.getElementById("about");
    if (aboutEl) {
      aboutEl.innerHTML = `<p><strong>Variant ${esc(meta.id)} — ${esc(meta.name)}</strong>: ${esc(meta.summary)}</p><ul>` + meta.decisions.map((d) => `<li>${esc(d)}</li>`).join("") + "</ul>";
    }
    const sections = document.getElementById("sections");
    if (!sections) return;
    sections.innerHTML = "";
    for (const sc of SCENARIOS) {
      const sec = document.createElement("section");
      sec.className = "scenario";
      sec.innerHTML = `<h2>${esc(sc.title)}</h2><p class="note">${esc(sc.note)}</p><div class="course-visualization"></div>`;
      sections.append(sec);
      const host = sec.querySelector(".course-visualization");
      const savedIdx = savedStepByScenario.get(sc.id) ?? 0;
      const player = new ProtoPlayer(host, sc, v, savedIdx, (idx) => {
        savedStepByScenario.set(sc.id, idx);
      });
      activePlayers.push(player);
    }
  }
  function cycleVariant(delta) {
    const ids = VARIANTS.map((v) => v.id);
    const idx = ids.indexOf(currentVariant);
    const next = ids[(idx + delta + ids.length) % ids.length];
    mountVariant(next);
  }
  function boot() {
    var _a, _b, _c;
    const initial = readVariantFromUrl();
    mountVariant(initial, false);
    (_a = document.getElementById("prev")) == null ? void 0 : _a.addEventListener("click", () => cycleVariant(-1));
    (_b = document.getElementById("next")) == null ? void 0 : _b.addEventListener("click", () => cycleVariant(1));
    (_c = document.getElementById("theme")) == null ? void 0 : _c.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      for (const p of activePlayers) p.refreshTheme();
    });
    window.addEventListener("keydown", (ev) => {
      const target = ev.target;
      if (target == null ? void 0 : target.matches("input, select, textarea, [contenteditable]")) return;
      if (ev.key === "[") {
        ev.preventDefault();
        cycleVariant(-1);
        return;
      }
      if (ev.key === "]") {
        ev.preventDefault();
        cycleVariant(1);
        return;
      }
      if (target == null ? void 0 : target.closest(".cv-player")) return;
      if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        cycleVariant(-1);
      } else if (ev.key === "ArrowRight") {
        ev.preventDefault();
        cycleVariant(1);
      } else if (!ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        const upper = ev.key.toUpperCase();
        if (upper === "A" || upper === "B" || upper === "C") {
          mountVariant(upper);
        }
      }
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
