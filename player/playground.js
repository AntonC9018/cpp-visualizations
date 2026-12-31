var CoursePlaygroundBundle = (function(exports) {
  "use strict";var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  var _documentCurrentScript = typeof document !== "undefined" ? document.currentScript : null;
  class Unsupported extends Error {
    constructor(message) {
      super(message);
      this.name = "Unsupported";
    }
  }
  class IllFormed extends Unsupported {
    constructor(diagnostic, offset = null) {
      super(diagnostic);
      __publicField(this, "offset");
      this.name = "IllFormed";
      this.offset = offset;
    }
  }
  class NeedsFlag extends Unsupported {
    constructor(diagnostic, flag, offset = null, causeName = "IllFormed") {
      const hint = causeName === "IllFormed" ? `; with ${flag} on (--${flag}), the trace shows why` : `; trace it with ${flag} on (--${flag})`;
      super(`${diagnostic}${hint}`);
      /** Original diagnostic, without the hint. */
      __publicField(this, "diagnostic");
      __publicField(this, "flag");
      __publicField(this, "offset");
      __publicField(this, "causeName");
      this.name = "NeedsFlag";
      this.diagnostic = diagnostic;
      this.flag = flag;
      this.offset = offset;
      this.causeName = causeName;
    }
  }
  const EXECUTION_TRACE_LABEL = {
    en: "Execution trace",
    ru: "Выполнение по шагам"
  };
  const TEMPLATES = {
    "expression-timeline": {
      label: EXECUTION_TRACE_LABEL
    },
    layout: {
      label: { en: "Struct layout", ru: "Раскладка структур" }
    }
  };
  const DEFAULT_TEMPLATE = "expression-timeline";
  const FLAGS = {
    types: {
      templates: ["expression-timeline"],
      label: { en: "Types", ru: "Типы" },
      description: {
        en: "Show the type of every value, and a last statement whose types do not fit",
        ru: "Показывать тип каждого значения и последнюю инструкцию с несовместимыми типами"
      }
    },
    bits: {
      templates: ["expression-timeline"],
      label: { en: "Bits", ru: "Биты" },
      description: {
        en: "Show the bytes of every integer in memory and its bits as it is converted; implies types",
        ru: "Показывать байты каждого целого в памяти и его биты при преобразовании; включает типы"
      }
    },
    punning: {
      templates: ["expression-timeline"],
      label: { en: "Pointer punning", ru: "Реинтерпретация указателей" },
      description: {
        en: "Trace reading or writing through a pointer to another integer type on a byte-accurate memory strip",
        ru: "Показывать чтение и запись через указатель на другой целочисленный тип на побайтовой карте памяти"
      }
    },
    decoy: {
      templates: ["expression-timeline"],
      label: { en: "Decoy", ru: "Обманка" },
      description: {
        en: "Place a trace panel and playground button on a non-compiling example so missing UI does not give the answer away",
        ru: "Показать панель трассировки и кнопку песочницы для некомпилируемого примера, чтобы их отсутствие не подсказывало ответ"
      },
      playground: false
    },
    unsupported: {
      templates: ["expression-timeline"],
      label: { en: "Unsupported", ru: "Не поддерживается" },
      description: {
        en: "With decoy: mark valid C++ that the tracer does not support so it shows an unsupported notice instead of a compile error",
        ru: "Вместе с decoy: пометить корректный C++, не поддерживаемый трассировщиком, чтобы показывать сообщение об отсутствии поддержки"
      },
      playground: false
    }
  };
  const TEMPLATE_NAMES = Object.keys(TEMPLATES);
  const FLAG_NAMES = Object.keys(FLAGS);
  const PLAYGROUND_FLAG_NAMES = FLAG_NAMES.filter(
    (flag) => FLAGS[flag].playground !== false
  );
  function isTemplate(name) {
    return Object.hasOwn(TEMPLATES, name);
  }
  function isFlag(name) {
    return Object.hasOwn(FLAGS, name);
  }
  function takesFlag(template, flag) {
    return FLAGS[flag].templates.includes(template);
  }
  function flagsOf(template) {
    return FLAG_NAMES.filter((flag) => takesFlag(template, flag));
  }
  function flagsFor(template, flags) {
    return Object.fromEntries(flagsOf(template).filter((flag) => flags[flag]).map((flag) => [flag, true]));
  }
  const CHAR = 0.602;
  const CODE_SIZE = 25;
  const CODE_GUTTER = 62;
  const PANE_MAX = 30;
  const PANE_MIN = 24;
  const CODE_CHAR = CODE_SIZE * CHAR;
  const LINE = 56;
  const CELL = 64;
  const MARGIN = 28;
  const MEMORY_WIDTH = 600;
  const MAX_BYTE = 28;
  const NARROW_BYTE = 48;
  const FRAME = { side: 4, top: 36, bottom: 40, stroke: 2.5 };
  const GAP = 2 * FRAME.side + FRAME.stroke;
  const STACK = { header: 26, side: 14, bottom: 14, between: 26, sliver: 10 };
  const SUSPENDED = { h: 34, gap: 6, scale: 0.72, border: 3.5 };
  const STRIPES = { size: 12, width: 5, speed: 16 };
  const NEST = 10;
  const RISE = { top: 10, bottom: 34 };
  const TAG = {
    top: { size: 24, step: 40 },
    field: { size: 19, step: 32 }
  };
  const STACK_BELOW = 600;
  const MAX_SCALE = 0.6;
  const DIM = 0.5;
  const T = {
    prepare: 0.55,
    travel: 1.1,
    settle: 0.6,
    follow: 0.9,
    writeHold: 0.8,
    copyBegin: 0.15,
    copyTravel: 1,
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
    jump: 1,
    enter: 1.6,
    leave: 1.75,
    // Instant playback: how long each settled state shows before the next.
    instantHold: 0.8,
    // Pointer arithmetic: the pointee is highlighted before its size scales the count, and a
    // pointer written a computed address slides its arc there.
    pointee: 1.2,
    sweep: 0.35,
    slide: 0.8
  };
  const KEYWORDS = /* @__PURE__ */ new Set(["int", "std", "cout", "endl", "struct", "auto", "const"]);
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
    "type-label",
    "pointee",
    "pointee-halo",
    "pointee-landed"
  ];
  const VARIABLE_COLOURS = 5;
  const FIELD_COLOURS = 4;
  const TYPE_COLOURS = 6;
  const LABEL = { pane: 20, memory: 18, rise: 38, row: 30 };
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
      derefAddress: "Follow the address {address} to {target}",
      eval: "Evaluate: {value}",
      write: "Store {value} in {name}",
      print: "Print {value}",
      bind: "{name} becomes another name for {target}",
      alias: "{name} is another name for {target}",
      alloc: "Allocate a frame for {frame}",
      pass: "Pass {value} into {name}",
      call: "Call {frame}; the caller waits",
      enter: "Enter {frame}",
      return: "Return from {frame}",
      blank: { "\n": "Print a newline", "	": "Print a tab", " ": "Print a space" },
      convert: "Convert {from} to {to}: {value}",
      clash: "Does not compile: {value} is {from}, {slot} needs {to}",
      padding: "padding",
      decoy: "This example does not compile, so there is no execution trace.",
      decoyUnsupported: "This example is not supported by the execution tracer, so there is no execution trace.",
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
      derefAddress: "Переход по адресу {address} к {target}",
      eval: "Вычисление: {value}",
      write: "Запись {value} в {name}",
      print: "Вывод {value}",
      bind: "{name} становится ещё одним именем для {target}",
      alias: "{name} — другое имя для {target}",
      alloc: "Выделение кадра для {frame}",
      pass: "Передача {value} в {name}",
      call: "Вызов {frame}; вызывающий ждёт",
      enter: "Вход в {frame}",
      return: "Возврат из {frame}",
      blank: { "\n": "Вывод перевода строки", "	": "Вывод табуляции", " ": "Вывод пробела" },
      convert: "Преобразование {from} в {to}: {value}",
      clash: "Не компилируется: {value} имеет тип {from}, а для {slot} нужен {to}",
      padding: "выравнивание",
      decoy: "Этот пример не компилируется, поэтому трассировки выполнения нет.",
      decoyUnsupported: "Этот пример не поддерживается трассировщиком, поэтому трассировки выполнения нет.",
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
  function langName() {
    return (document.documentElement.lang || "").toLowerCase().split("-")[0] === "ru" ? "ru" : "en";
  }
  function themeName() {
    const theme = document.documentElement.dataset.theme;
    if (theme === "light" || theme === "dark") return theme;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function strings() {
    return STRINGS[langName()];
  }
  function icon(name) {
    return `<svg class="cv-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="currentColor">${ICONS[name]}</svg>`;
  }
  class Host {
    constructor(host, opts) {
      __publicField(this, "host");
      __publicField(this, "root");
      __publicField(this, "observer", null);
      __publicField(this, "onWindowResize", null);
      __publicField(this, "lastWidth", 0);
      this.host = host;
      const root = document.createElement("div");
      root.className = opts.className;
      if (opts.tabIndex !== void 0) root.tabIndex = opts.tabIndex;
      if (opts.role !== void 0) root.setAttribute("role", opts.role);
      if (opts.ariaLabel !== void 0) root.setAttribute("aria-label", opts.ariaLabel);
      this.root = root;
      host.append(root);
    }
    applyTheme() {
      const t = themeName();
      this.root.dataset.cvTheme = t;
      return t;
    }
    observe(opts) {
      const onResize = opts.onResize;
      if (!onResize) return;
      this.lastWidth = this.root.clientWidth;
      const handleResize = () => {
        const width = this.root.clientWidth;
        if (width === 0) return;
        const widthChanged = width !== this.lastWidth;
        const extraChanged = opts.shouldResize ? opts.shouldResize(width) : false;
        if (widthChanged || extraChanged) {
          this.lastWidth = width;
          onResize();
        }
      };
      if (typeof ResizeObserver !== "undefined") {
        this.observer = new ResizeObserver(handleResize);
        this.observer.observe(this.root);
      }
      if (opts.listenWindowResize && typeof window !== "undefined") {
        this.onWindowResize = handleResize;
        window.addEventListener("resize", this.onWindowResize);
      }
    }
    syncWidth() {
      this.lastWidth = this.root.clientWidth;
    }
    disconnect() {
      var _a;
      (_a = this.observer) == null ? void 0 : _a.disconnect();
      this.observer = null;
      if (this.onWindowResize) {
        window.removeEventListener("resize", this.onWindowResize);
        this.onWindowResize = null;
      }
      this.root.remove();
    }
  }
  class Decoy {
    constructor(host, trace) {
      __publicField(this, "host");
      __publicField(this, "trace");
      __publicField(this, "stale", false);
      __publicField(this, "hostShell");
      __publicField(this, "root");
      this.host = host;
      this.trace = trace;
      this.hostShell = new Host(host, {
        className: "cv-player cv-decoy not-content"
      });
      this.root = this.hostShell.root;
      this.root.dataset.reason = trace.reason ?? "ill-formed";
      this.refresh();
    }
    pause() {
    }
    disconnect() {
      this.hostShell.disconnect();
    }
    refresh() {
      this.hostShell.applyTheme();
      const s = strings();
      const message = document.createElement("p");
      message.className = "cv-decoy-message";
      message.textContent = this.trace.reason === "unsupported" ? s.decoyUnsupported : s.decoy;
      if (this.trace.diagnostic) {
        const diagnostic = document.createElement("pre");
        diagnostic.className = "cv-decoy-diagnostic";
        diagnostic.textContent = this.trace.diagnostic;
        this.root.replaceChildren(message, diagnostic);
      } else {
        this.root.replaceChildren(message);
      }
    }
  }
  const STANDARD = [0.4, 0, 0.2, 1];
  const LINEAR = [0, 0, 1, 1];
  const round$1 = (value) => Math.round(value * 100) / 100;
  function assertFinite(value, label) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new RangeError(`SMIL ${label} must be a finite number, got ${String(value)}`);
    }
  }
  function assertNonNegative(value, label) {
    assertFinite(value, label);
    if (value < 0) {
      throw new RangeError(`SMIL ${label} must be >= 0, got ${value}`);
    }
  }
  function assertPositive(value, label) {
    assertFinite(value, label);
    if (value <= 0) {
      throw new RangeError(`SMIL ${label} must be > 0, got ${value}`);
    }
  }
  function assertBezier(ease, label) {
    if (!Array.isArray(ease) || ease.length !== 4) {
      throw new RangeError(`SMIL ${label} must be a 4-tuple of cubic-bezier control points`);
    }
    for (let i = 0; i < 4; i++) {
      const v = ease[i];
      assertFinite(v, `${label}[${i}]`);
      if (v < 0 || v > 1) {
        throw new RangeError(`SMIL ${label}[${i}] must be in [0, 1], got ${v}`);
      }
    }
  }
  function assertKeyTimes(times, expectedCount) {
    if (expectedCount < 2) {
      throw new RangeError(`SMIL keyframes require at least 2 entries, got ${expectedCount}`);
    }
    if (times.length !== expectedCount) {
      throw new RangeError(`SMIL keyTimes length (${times.length}) must match values length (${expectedCount})`);
    }
    for (let i = 0; i < times.length; i++) {
      assertFinite(times[i], `keyTimes[${i}]`);
      if (i > 0 && times[i] < times[i - 1]) {
        throw new RangeError(`SMIL keyTimes must be monotonic: ${times[i - 1]} > ${times[i]} at index ${i}`);
      }
    }
    if (times[0] !== 0 || times[times.length - 1] !== 1) {
      throw new RangeError(`SMIL keyTimes must start at 0 and end at 1, got [${times[0]}..${times[times.length - 1]}]`);
    }
  }
  function assertCleanString(value, label) {
    if (typeof value !== "string" || value.length === 0) {
      throw new RangeError(`SMIL ${label} must be a non-empty string`);
    }
    if (/\b(?:NaN|undefined|Infinity)\b/.test(value)) {
      throw new RangeError(`SMIL ${label} contains invalid token: ${value}`);
    }
  }
  function formatVal(value, label) {
    if (typeof value === "number") {
      assertFinite(value, label);
      return String(round$1(value));
    }
    assertCleanString(value, label);
    return value;
  }
  function formatRawVal(value, label) {
    if (typeof value === "number") {
      assertFinite(value, label);
      return String(value);
    }
    assertCleanString(value, label);
    return value;
  }
  function formatSplines(eases, segmentCount) {
    if (eases.length !== segmentCount) {
      throw new RangeError(`SMIL ease count (${eases.length}) must match segment count (${segmentCount})`);
    }
    const parts = [];
    for (let i = 0; i < segmentCount; i++) {
      const ease = eases[i];
      assertBezier(ease, `ease[${i}]`);
      parts.push(ease.join(" "));
    }
    return parts.join(";");
  }
  const VALUE_RESERVED = [
    "attributeName",
    "from",
    "to",
    "dur",
    "begin",
    "calcMode",
    "keyTimes",
    "keySplines",
    "fill"
  ];
  const TRANSFORM_RESERVED = [
    "attributeName",
    "type",
    "values",
    "from",
    "to",
    "keyTimes",
    "calcMode",
    "keySplines",
    "begin",
    "dur",
    "fill"
  ];
  const MOTION_RESERVED = [
    "begin",
    "dur",
    "path",
    "keyPoints",
    "keyTimes",
    "calcMode",
    "keySplines",
    "fill"
  ];
  function formatExtraAttrs(attrs, reserved) {
    if (!attrs) return "";
    let out = "";
    for (const [k, v] of Object.entries(attrs)) {
      if (reserved.includes(k)) {
        throw new RangeError(`SMIL extra attribute "${k}" is emitted by the animation itself`);
      }
      if (v === void 0) continue;
      assertCleanString(k, "attr key");
      assertCleanString(v, `attr ${k}`);
      out += ` ${k}="${v}"`;
    }
    return out;
  }
  function setAttr(attributeName, to, begin) {
    assertCleanString(attributeName, "attributeName");
    assertNonNegative(begin, "begin");
    const toStr = formatRawVal(to, "to");
    return `<set attributeName="${attributeName}" to="${toStr}" begin="${round$1(begin)}s" fill="freeze"/>`;
  }
  function animateValue(opts) {
    assertCleanString(opts.attributeName, "attributeName");
    assertPositive(opts.dur, "dur");
    const begin = opts.begin ?? 0;
    assertNonNegative(begin, "begin");
    const ease = opts.ease ?? STANDARD;
    assertBezier(ease, "ease");
    const fmt = opts.roundValues ? formatVal : formatRawVal;
    const fromStr = fmt(opts.from, "from");
    const toStr = fmt(opts.to, "to");
    return `<animate attributeName="${opts.attributeName}" from="${fromStr}" to="${toStr}" dur="${opts.dur}s" begin="${round$1(begin)}s" calcMode="spline" keyTimes="0;1" keySplines="${ease.join(" ")}"${formatExtraAttrs(opts.attrs, VALUE_RESERVED)} fill="freeze"/>`;
  }
  function animateTransform(opts) {
    assertPositive(opts.dur, "dur");
    const begin = opts.begin ?? 0;
    assertNonNegative(begin, "begin");
    if ("values" in opts) {
      assertKeyTimes(opts.times, opts.values.length);
      const values = [];
      for (let i = 0; i < opts.values.length; i++) {
        values.push(formatRawVal(opts.values[i], `values[${i}]`));
      }
      const valuesStr = values.join(";");
      const splinesStr = formatSplines(opts.ease, opts.values.length - 1);
      return `<animateTransform attributeName="transform" type="${opts.type}" values="${valuesStr}" keyTimes="${opts.times.join(";")}" calcMode="spline" keySplines="${splinesStr}" begin="${round$1(begin)}s" dur="${opts.dur}s"${formatExtraAttrs(opts.attrs, TRANSFORM_RESERVED)} fill="freeze"/>`;
    }
    const fromStr = formatRawVal(opts.from, "from");
    const toStr = formatRawVal(opts.to, "to");
    let timing = "";
    if (opts.ease !== null) {
      const ease = opts.ease ?? STANDARD;
      assertBezier(ease, "ease");
      timing = ` calcMode="spline" keyTimes="0;1" keySplines="${ease.join(" ")}"`;
    }
    return `<animateTransform attributeName="transform" type="${opts.type}" from="${fromStr}" to="${toStr}" begin="${round$1(begin)}s" dur="${opts.dur}s"${timing}${formatExtraAttrs(opts.attrs, TRANSFORM_RESERVED)} fill="freeze"/>`;
  }
  function animateMotion(opts) {
    assertCleanString(opts.path, "path");
    assertPositive(opts.dur, "dur");
    const hasBegin = opts.begin !== void 0;
    if (hasBegin) assertNonNegative(opts.begin, "begin");
    const keyPoints = opts.keyPoints ?? [0, 1];
    for (let i = 0; i < keyPoints.length; i++) {
      assertFinite(keyPoints[i], `keyPoints[${i}]`);
      if (keyPoints[i] < 0 || keyPoints[i] > 1) {
        throw new RangeError(`SMIL keyPoints[${i}] must be in [0, 1], got ${keyPoints[i]}`);
      }
    }
    const times = opts.times ?? [0, 1];
    assertKeyTimes(times, keyPoints.length);
    const calcMode = opts.calcMode ?? (opts.ease === null ? "linear" : "spline");
    let modeAttrs = "";
    if (calcMode === "linear") {
      modeAttrs = ` keyTimes="${times.join(";")}" calcMode="linear"`;
    } else {
      const easeList = opts.ease === void 0 || opts.ease === null ? Array.from({ length: keyPoints.length - 1 }, () => STANDARD) : typeof opts.ease[0] === "number" ? [opts.ease] : opts.ease;
      const splinesStr = formatSplines(easeList, keyPoints.length - 1);
      modeAttrs = ` calcMode="spline" keyTimes="${times.join(";")}" keySplines="${splinesStr}"`;
    }
    const beginAttr = hasBegin ? ` begin="${round$1(opts.begin)}s"` : "";
    return `<animateMotion${formatExtraAttrs(opts.attrs, MOTION_RESERVED)}${beginAttr} dur="${opts.dur}s" path="${opts.path}" keyPoints="${keyPoints.join(";")}"${modeAttrs} fill="freeze"/>`;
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
  const glyphs = (value) => String(value).replace(/\n/g, "↵").replace(/\t/g, "⇥").replace(/ /g, "␣");
  const format = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
  function text(x, y, value, size, color, anchor = "start") {
    const str = Object.is(value, -0) ? "-0" : String(value);
    if (!str.trim()) return "";
    const length = str.length > 1 ? ` textLength="${round(str.length * size * CHAR)}" lengthAdjust="spacing"` : "";
    return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" xml:space="preserve"${length}>${esc(str)}</text>`;
  }
  const ADDRESS$1 = { scale: 1.4, advance: 0.45 };
  function addressText(x, y, value, size, color, room = Infinity, extra = {}) {
    const str = String(value);
    if (str === "?") return text(x, y, str, size, color, "middle");
    const scale = Math.min(ADDRESS$1.scale, room / (str.length * ADDRESS$1.advance * size));
    return `<text class="${["cv-address", extra.classes].filter(Boolean).join(" ")}" x="${round(x)}" y="${round(y)}" font-size="${round(size * scale)}" fill="${color}" text-anchor="middle" ${extra.attributes ?? ""}>${esc(str)}</text>`;
  }
  function rect(x, y, w, h, fill, stroke = "none", radius = 8, width = 3) {
    return `<rect x="${round(x)}" y="${round(y)}" width="${round(Math.max(0, w))}" height="${round(h)}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
  }
  const show = (at) => setAttr("opacity", 1, at);
  const hide = (at) => setAttr("opacity", 0, at);
  const fade = (from, to, dur = 0.5, begin = 0) => animateValue({ attributeName: "opacity", from, to, dur, begin });
  const animateAttr = (name, from, to, dur = 0.45, begin = 0) => animateValue({ attributeName: name, from, to, dur, begin, roundValues: true });
  const animated = (element, animations) => {
    if (!animations) return element;
    const tagMatch = element.match(/^<(\w+)/);
    const tag = tagMatch ? tagMatch[1] : "g";
    return element.replace(/\/>$/, ">" + animations + "</" + tag + ">");
  };
  const pulse = (begin) => animateTransform({
    type: "scale",
    values: [1, 1.14, 1],
    times: [0, 0.45, 1],
    ease: [STANDARD, STANDARD],
    begin,
    dur: 0.65
  });
  const markBox = (x, y, width, stroke, fill) => `<rect x="${round(x - 3)}" y="${round(y - 32)}" width="${round(width + 6)}" height="42" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
  const settle = (markup, from, begin) => from ? `<g transform="translate(${round(from)} 0)">` + animateTransform({ type: "translate", from: `${round(from)} 0`, to: "0 0", begin, dur: 0.3 }) + `${markup}</g>` : markup;
  const glide$1 = (markup, dx, begin, dur) => dx ? `<g>` + animateTransform({ type: "translate", from: "0 0", to: `${round(dx)} 0`, begin, dur }) + `${markup}</g>` : markup;
  const scaleAbout = (markup, x, y, from, to, begin, dur) => `<g transform="translate(${round(x)} ${round(y)})"><g transform="scale(${from})">` + animateTransform({ type: "scale", from, to, begin, dur }) + `<g transform="translate(${round(-x)} ${round(-y)})">${markup}</g></g></g>`;
  function mix(a, b, t) {
    const hex = /^#[0-9a-f]{6}$/i;
    if (!hex.test(a) || !hex.test(b)) return a;
    const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
    const [x, y] = [rgb(a), rgb(b)];
    return `#${x.map((v, k) => Math.round(v + (y[k] - v) * t).toString(16).padStart(2, "0")).join("")}`;
  }
  const bold = (markup, halo, size, weight = 700) => `<g font-weight="${weight}" stroke="${halo}" stroke-width="${round(size * 0.22)}" stroke-linejoin="round" paint-order="stroke">${markup}</g>`;
  const swept = (x, y, w, h, attrs, begin, dur) => `<rect x="${round(x)}" y="${round(y)}" height="${round(h)}" width="0" ${attrs}>` + animateValue({ attributeName: "width", from: 0, to: round(w), dur, begin }) + "</rect>";
  const pulseAbout = (cx, cy, markup, begin) => `<g transform="translate(${round(cx)} ${round(cy)})"><g>${pulse(Math.max(0, begin))}<g transform="translate(${round(-cx)} ${round(-cy)})">${markup}</g></g></g>`;
  const swapAt = (at, before, after, animate = true) => {
    if (!animate) return after;
    return (before ? `<g>${hide(at)}${before}</g>` : "") + `<g opacity="0">${show(at)}${after}</g>`;
  };
  const arrowhead = (tipX, tipY, deg, color, length = 10, halfWidth = 5) => `<path d="M ${-length} ${-halfWidth} L 0 0 L ${-length} ${halfWidth} Z" fill="${color}" transform="translate(${round(tipX)} ${round(tipY)})${deg ? ` rotate(${round(deg)})` : ""}"/>`;
  function hatchPattern(id, size, stroke, strokeWidth, opts = {}) {
    const half = size / 2;
    const strokeOp = opts.strokeOpacity !== void 0 ? ` stroke-opacity="${opts.strokeOpacity}"` : "";
    return `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` + (opts.animations ?? "") + (opts.fill ? `<rect width="${size}" height="${size}" fill="${opts.fill}"/>` : "") + (opts.tint ? `<rect width="${size}" height="${size}" fill="${opts.tint}"${opts.tintOpacity !== void 0 ? ` fill-opacity="${opts.tintOpacity}"` : ""}/>` : "") + `<line x1="${half}" y1="0" x2="${half}" y2="${size}" stroke="${stroke}"${strokeOp} stroke-width="${strokeWidth}"/></pattern>`;
  }
  const PADDING = "pad";
  const WIDEST = "widest";
  const WHOLE = "all";
  const LABEL_ROWS = 3;
  const LABEL_GAP = 6;
  function spansOf(record) {
    const spans = [];
    let end = 0;
    record.fields.forEach((field, index) => {
      if (field.offset > end) spans.push({ offset: end, size: field.offset - end });
      spans.push({ offset: field.offset, size: field.size, field: index });
      end = field.offset + field.size;
    });
    if (record.size > end) spans.push({ offset: end, size: record.size - end });
    return spans;
  }
  const paddingBytes = (record) => record.size - record.fields.reduce((sum, field) => sum + field.size, 0);
  const colour = (index) => `cv-field-${index % FIELD_COLOURS}`;
  const fieldAlign = (field) => field.alignment ?? field.size;
  function formatFieldDecl(type, name) {
    const arr = /^(.+?)\s*((?:\[\d+\])+)$/.exec(type.trim());
    if (arr) return `${esc(arr[1])} <b>${esc(name)}</b>${esc(arr[2])};`;
    return `${esc(type)} <b>${esc(name)}</b>;`;
  }
  class RecordView {
    constructor(record, index, words) {
      __publicField(this, "record");
      __publicField(this, "index");
      __publicField(this, "words");
      __publicField(this, "spans");
      __publicField(this, "padded");
      __publicField(this, "widest");
      this.record = record;
      this.index = index;
      this.words = words;
      this.spans = spansOf(record);
      this.padded = paddingBytes(record) > 0;
      this.widest = Math.max(...record.fields.map(fieldAlign));
    }
    key(span) {
      return span.field === void 0 ? `pad:${span.offset}` : String(span.field);
    }
    groups(span) {
      if (span.field === void 0) return PADDING;
      return this.isWidest(this.record.fields[span.field]) ? WIDEST : "";
    }
    isWidest(field) {
      return this.padded && fieldAlign(field) === this.widest;
    }
    /** Attributes that link an element: its key and the groups it belongs to. */
    link(key, groups = "") {
      return ` data-layout-key="${this.index}:${key}"` + (groups ? ` data-layout-groups="${groups}"` : "");
    }
    button(key, cls, body, groups = "", label = "") {
      const aria = label ? ` aria-label="${esc(label)}"` : "";
      return `<button type="button" class="cv-layout-target ${cls}" aria-pressed="false"${this.link(key, groups)}${aria}>${body}</button>`;
    }
    fieldList() {
      const name = esc(this.record.name);
      const rows = this.spans.map((span) => {
        if (span.field === void 0) {
          const text2 = `${esc(this.words.padding)} ×${span.size}`;
          return this.button(
            this.key(span),
            "cv-layout-row cv-layout-padding",
            `<i class="cv-layout-swatch cv-hatch"></i><span>${text2}</span>`,
            this.groups(span),
            `${this.words.padding}: ${span.size} B, +${span.offset}`
          );
        }
        const field = this.record.fields[span.field];
        return this.button(
          this.key(span),
          `cv-layout-row ${colour(span.field)}`,
          `<i class="cv-layout-swatch"></i><span>${formatFieldDecl(field.type, field.name)}</span>`,
          this.groups(span),
          `${field.type} ${field.name}: ${field.size} B, +${field.offset}`
        );
      });
      return `<div class="cv-layout-fields">` + this.button(WHOLE, "cv-layout-row cv-layout-struct", `struct <b>${name}</b> {`) + rows.join("") + `<span class="cv-layout-close">};</span></div>`;
    }
    facts() {
      const { record } = this;
      const size = this.button(WHOLE, "cv-layout-fact cv-layout-strong", `sizeof ${record.size}`);
      if (!this.padded) return `<div class="cv-layout-facts">${size}</div>`;
      const sizes = record.fields.map((field, index) => {
        const widest = this.isWidest(field) ? " cv-layout-widest" : "";
        return `<b class="${colour(index)}${widest}">${fieldAlign(field)}</b>`;
      }).join(", ");
      const alignment = this.button(
        WIDEST,
        "cv-layout-fact",
        `alignof = max(${sizes}) = <b>${record.alignment}</b>`,
        "",
        `alignof ${record.alignment}`
      );
      const padding = this.button(
        PADDING,
        "cv-layout-fact",
        `<i class="cv-layout-swatch cv-hatch"></i> ${esc(this.words.padding)} ${paddingBytes(record)} B`
      );
      return `<div class="cv-layout-facts">${size}${alignment}${padding}</div>`;
    }
    tape() {
      const { record } = this;
      const columns = (span) => `grid-column:${span.offset + 1} / span ${span.size}`;
      const labels = this.spans.filter((span) => span.field !== void 0).map((span) => {
        const field = record.fields[span.field];
        return `<span class="cv-layout-label ${colour(span.field)}"${this.link(this.key(span), this.groups(span))} style="${columns(span)}"><b>${esc(field.name)}</b></span>`;
      });
      const padding = this.spans.filter((span) => span.field === void 0).map(
        (span) => `<span class="cv-layout-gap cv-hatch"${this.link(this.key(span), PADDING)} style="${columns(span)}"></span>`
      );
      const bytes = this.spans.flatMap((span) => {
        const field = span.field !== void 0 ? record.fields[span.field] : null;
        const elemSize = (field == null ? void 0 : field.count) && field.count > 1 && field.alignment ? field.alignment : 0;
        return Array.from({ length: span.size }, (_, i) => {
          const offset = span.offset + i;
          const classes = [
            "cv-byte",
            span.field === void 0 ? "cv-byte-padding" : colour(span.field),
            i === 0 ? "cv-byte-start" : "",
            elemSize > 0 && i > 0 && i % elemSize === 0 ? "cv-byte-elem" : "",
            this.padded && offset % record.alignment === 0 ? "cv-byte-slot" : "",
            offset === record.size - 1 ? "cv-byte-last" : ""
          ].filter(Boolean);
          return `<span class="${classes.join(" ")}"${this.link(this.key(span), this.groups(span))} style="grid-column:${offset + 1}"></span>`;
        });
      });
      const marks = this.padded ? Array.from({ length: record.size / record.alignment }, (_, i) => i * record.alignment) : record.fields.map((field) => field.offset);
      const ticks = marks.map(
        (offset) => `<span class="cv-layout-tick" style="grid-column:${offset + 1}">${offset}</span>`
      );
      ticks.push(
        `<span class="cv-layout-tick cv-layout-tick-end" style="grid-column:${record.size}">${record.size}</span>`
      );
      return `<div class="cv-layout-tape" aria-hidden="true" style="--cv-bytes:${record.size}">${labels.join("")}${padding.join("")}${bytes.join("")}${ticks.join("")}</div>`;
    }
    html() {
      return `<section class="cv-layout-record" data-layout-record="${this.index}">${this.fieldList()}${this.facts()}${this.tape()}</section>`;
    }
  }
  class Layout {
    constructor(host, trace) {
      __publicField(this, "host");
      __publicField(this, "root");
      __publicField(this, "locked", null);
      __publicField(this, "stale", false);
      __publicField(this, "hostShell");
      __publicField(this, "escape", (event) => {
        if (event.key !== "Escape") return;
        if (this.locked === null && !this.root.contains(document.activeElement)) return;
        this.lock(null);
        this.highlight(null);
      });
      var _a;
      if (trace.format !== 1 || !((_a = trace.records) == null ? void 0 : _a.length)) throw new Error("Invalid layout");
      this.host = host;
      this.hostShell = new Host(host, {
        className: "cv-player cv-layout not-content"
      });
      this.root = this.hostShell.root;
      const words = { padding: strings().padding };
      this.root.innerHTML = trace.records.map((record, index) => new RecordView(record, index, words).html()).join("");
      this.listen();
      this.refresh();
      this.hostShell.observe({
        onResize: () => this.arrangeLabels(),
        shouldResize: () => true
      });
    }
    listen() {
      const keyOf = (event) => {
        var _a, _b;
        return ((_b = (_a = event.target) == null ? void 0 : _a.closest("[data-layout-key]")) == null ? void 0 : _b.dataset.layoutKey) ?? null;
      };
      this.root.addEventListener("pointerover", (event) => this.highlight(keyOf(event) ?? this.locked));
      this.root.addEventListener("pointerleave", () => this.restore());
      this.root.addEventListener("focusin", (event) => this.highlight(keyOf(event)));
      this.root.addEventListener("focusout", () => queueMicrotask(() => this.restore()));
      this.root.addEventListener("click", (event) => {
        const key = keyOf(event);
        if (key === null) return;
        this.lock(this.locked === key ? null : key);
        this.restore();
      });
      document.addEventListener("keydown", this.escape);
    }
    lock(key) {
      this.locked = key;
      for (const element of this.root.querySelectorAll("button[data-layout-key]")) {
        element.setAttribute("aria-pressed", String(element.dataset.layoutKey === key));
      }
    }
    restore() {
      const active = document.activeElement;
      const focused = this.root.contains(active) ? (active == null ? void 0 : active.dataset.layoutKey) ?? null : null;
      this.highlight(this.locked ?? focused);
    }
    /** Links everything sharing `key`, or belonging to the group it names, and dims the rest. */
    highlight(key) {
      const [record, ...rest] = (key ?? "").split(":");
      const target = rest.join(":");
      for (const section of this.root.querySelectorAll("[data-layout-record]")) {
        section.classList.toggle("cv-layout-active", key !== null && section.dataset.layoutRecord === record);
      }
      for (const element of this.root.querySelectorAll("[data-layout-key]")) {
        const [r, ...own] = (element.dataset.layoutKey ?? "").split(":");
        const groups = (element.dataset.layoutGroups ?? "").split(" ");
        const linked = key !== null && r === record && (target === WHOLE || own.join(":") === target || groups.includes(target));
        element.classList.toggle("cv-linked", linked);
      }
    }
    /**
     * Stacks field names above the tape in as few rows as keep them apart: a name wider than its
     * field would otherwise run into the next one. A name that would leave the tape is right-aligned.
     */
    arrangeLabels() {
      for (const tape of this.root.querySelectorAll(".cv-layout-tape")) {
        const labels = [...tape.querySelectorAll(".cv-layout-label")];
        for (const label of labels) {
          label.style.gridRow = "1";
          label.classList.remove("cv-layout-label-end");
        }
        const right = tape.getBoundingClientRect().right;
        const rowEnds = [];
        for (const label of labels) {
          const text2 = label.firstElementChild.getBoundingClientRect();
          let left = label.getBoundingClientRect().left;
          if (left + text2.width > right) {
            label.classList.add("cv-layout-label-end");
            left = right - text2.width;
          }
          let row = rowEnds.findIndex((end) => end <= left);
          if (row < 0) row = Math.min(rowEnds.length, LABEL_ROWS - 1);
          rowEnds[row] = left + text2.width + LABEL_GAP;
          label.style.gridRow = String(row + 1);
        }
      }
    }
    refresh() {
      this.hostShell.applyTheme();
      this.hostShell.syncWidth();
      this.arrangeLabels();
    }
    pause() {
    }
    disconnect() {
      this.hostShell.disconnect();
      document.removeEventListener("keydown", this.escape);
    }
  }
  function withoutKeywords(spelling) {
    return spelling.replace(/\b(?:struct|class|enum) /g, "");
  }
  function arrayType(spelling) {
    return stdArrayType(spelling) ?? cArrayType(spelling);
  }
  function cArrayType(spelling) {
    const match = /^(const )?(\w[\w: ]*?|(?:std::)?array<.+>)( \*+)? ?\[(\d+)\]$/.exec(withoutKeywords(spelling));
    if (!match) return null;
    const [, qualifier, base, stars = "", extent] = match;
    if (qualifier && stars) return null;
    const nested = stdArrayType(base);
    if (nested && !stars) return null;
    const element = ((nested == null ? void 0 : nested.name) ?? base) + stars;
    return { name: `${element}[${extent}]`, element, count: Number(extent) };
  }
  function stdArrayType(spelling) {
    var _a;
    const type = withoutKeywords(spelling).replace(/^const /, "");
    const match = /^(?:std::)?array<(.+), (\d+)>$/.exec(type);
    if (!match) return null;
    const element = ((_a = stdArrayType(match[1])) == null ? void 0 : _a.name) ?? match[1];
    const count = Number(match[2]);
    return { name: `std::array<${element}, ${count}>`, element, count };
  }
  function codeName(path) {
    return path.replace(/@[A-Za-z_]\w*#\d+/g, "").replaceAll(".[", "[");
  }
  const hexByte = (byte) => (byte & 255).toString(16).toUpperCase().padStart(2, "0");
  function toBytesMSB(value, size) {
    const big = typeof value === "bigint" ? value : BigInt(Math.trunc(value));
    const unsigned = BigInt.asUintN(size * 8, big);
    const out = [];
    for (let i = size - 1; i >= 0; i--) {
      out.push(Number(unsigned >> BigInt(i * 8) & 0xffn));
    }
    return out;
  }
  function encodeBytes(value, size, littleEndian) {
    const msb = toBytesMSB(value, size);
    return littleEndian ? msb.reverse() : msb;
  }
  function decodeBytes(bytes, signed, littleEndian) {
    const ordered = littleEndian ? [...bytes].reverse() : bytes;
    let acc = 0n;
    for (const b of ordered) {
      acc = acc << 8n | BigInt(b & 255);
    }
    if (signed && bytes.length > 0) {
      const bits = BigInt(bytes.length * 8);
      const signBit = 1n << bits - 1n;
      if (acc >= signBit) acc -= 1n << bits;
    }
    return acc;
  }
  function formatByteSlice(slice, signed, littleEndian) {
    if (slice.length === 0 || slice.every((b) => b === null)) return null;
    if (slice.some((b) => typeof b !== "number")) {
      const ordered = littleEndian ? [...slice].reverse() : [...slice];
      const hex = ordered.map((b) => typeof b === "number" ? hexByte(b) : "??").join("");
      return { text: `0x${hex}`, poisoned: true, exact: null, numeric: null };
    }
    const value = decodeBytes(slice, signed, littleEndian);
    const n = Number(value);
    const numeric = Number.isSafeInteger(n) && BigInt(n) === value ? n : null;
    return { text: value.toString(10), poisoned: false, exact: value, numeric };
  }
  function paddingRuns(items, minEnd) {
    if (items.length === 0) return [];
    const sorted = [...items].sort((a, b) => a.address - b.address);
    const runs = [];
    let cursor = sorted[0].address;
    for (const item of sorted) {
      if (item.address > cursor) {
        runs.push({ start: cursor, size: item.address - cursor });
      }
      cursor = Math.max(cursor, item.address + item.size);
    }
    if (minEnd !== void 0 && minEnd > cursor) {
      runs.push({ start: cursor, size: minEnd - cursor });
    }
    return runs;
  }
  function openCompound(pane2, span, left, operator, grouped) {
    const [start, end] = span;
    const head = pane2.slice(0, start).trimEnd() + " = ";
    const rest = pane2.slice(end);
    const from = end + rest.length - rest.trimStart().length;
    const middle = `${head}${left} ${operator} ${grouped ? "(" : ""}`;
    return {
      text: middle + pane2.slice(from) + (grouped ? ")" : ""),
      left: [head.length, head.length + left.length],
      right: middle.length,
      from
    };
  }
  const SHOWN_DIGITS = 8;
  const FLOAT_DIGITS = 9;
  function shortestDecimal(value, size) {
    if (size === 8 || Math.fround(value) !== value) return String(value);
    for (let digits = 1; digits <= FLOAT_DIGITS; digits++) {
      const [mantissa, exponent] = value.toExponential(digits - 1).split("e");
      const scaled = Number(mantissa.replace(".", ""));
      const scale = Number(exponent) - (digits - 1);
      const fits = [scaled, scaled - 1, scaled + 1].map((candidate) => Number(`${candidate}e${scale}`)).filter((candidate) => Math.fround(candidate) === value).sort((a, b) => Math.abs(a - value) - Math.abs(b - value));
      if (fits.length) return String(fits[0]);
    }
    return String(value);
  }
  function compact(text2) {
    const scientific = Number(text2).toExponential();
    return scientific.length < text2.length ? scientific : text2;
  }
  const significantDigits = (text2) => Number(text2).toExponential().split("e")[0].replace(/[-.]/g, "").length;
  function displayFloat(value, size) {
    if (Object.is(value, -0)) return "-0";
    if (Number.isSafeInteger(value)) return compact(shortestDecimal(value, size));
    const shortest = shortestDecimal(value, size);
    if (significantDigits(shortest) <= SHOWN_DIGITS) return compact(shortest);
    return "≈" + compact(String(Number(value.toPrecision(SHOWN_DIGITS))));
  }
  function displayNumber(value, floatSize = null) {
    if (floatSize) return displayFloat(value, floatSize);
    return Object.is(value, -0) ? "-0" : String(value);
  }
  class Integer {
    constructor(size, signed) {
      __publicField(this, "size");
      __publicField(this, "signed");
      this.size = size;
      this.signed = signed;
      Object.freeze(this);
    }
    /** `value` converted to this type: its low bits, as every conversion keeps them. */
    wrap(value) {
      return this.signed ? BigInt.asIntN(8 * this.size, value) : BigInt.asUintN(8 * this.size, value);
    }
    holds(value) {
      return this.wrap(value) === value;
    }
  }
  const INTEGERS = Object.freeze({
    "signed char": new Integer(1, true),
    "unsigned char": new Integer(1, false),
    short: new Integer(2, true),
    "unsigned short": new Integer(2, false),
    int: new Integer(4, true),
    "unsigned int": new Integer(4, false),
    long: new Integer(8, true),
    "unsigned long": new Integer(8, false),
    "long long": new Integer(8, true),
    "unsigned long long": new Integer(8, false)
  });
  const ALIASES = Object.freeze({
    byte: "unsigned char",
    size_t: "unsigned long",
    ptrdiff_t: "long",
    intptr_t: "long",
    uintptr_t: "unsigned long",
    int8_t: "signed char",
    uint8_t: "unsigned char",
    int16_t: "short",
    uint16_t: "unsigned short",
    int32_t: "int",
    uint32_t: "unsigned int",
    int64_t: "long",
    uint64_t: "unsigned long",
    int_least8_t: "signed char",
    uint_least8_t: "unsigned char",
    int_least16_t: "short",
    uint_least16_t: "unsigned short",
    int_least32_t: "int",
    uint_least32_t: "unsigned int",
    int_least64_t: "long",
    uint_least64_t: "unsigned long",
    int_fast8_t: "signed char",
    uint_fast8_t: "unsigned char",
    int_fast16_t: "long",
    uint_fast16_t: "unsigned long",
    int_fast32_t: "long",
    uint_fast32_t: "unsigned long",
    int_fast64_t: "long",
    uint_fast64_t: "unsigned long",
    intmax_t: "long",
    uintmax_t: "unsigned long",
    signed: "int",
    unsigned: "unsigned int",
    "signed int": "int",
    "short int": "short",
    "signed short": "short",
    "unsigned short int": "unsigned short",
    "long int": "long",
    "signed long": "long",
    "unsigned long int": "unsigned long",
    "long long int": "long long",
    "signed long long": "long long",
    "unsigned long long int": "unsigned long long"
  });
  const bareSpelling = (spelling) => spelling.replace(/^const /, "").replace(/^std::/, "");
  function integerSpelled(spelling, aliases = {}) {
    const name = integerName(spelling, aliases);
    return name === null ? null : INTEGERS[name];
  }
  function integerName(spelling, aliases = {}) {
    const name = bareSpelling(spelling);
    const known = Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;
    const canonical = Object.hasOwn(INTEGERS, known) || !Object.hasOwn(aliases, name) ? known : aliases[name];
    return Object.hasOwn(INTEGERS, canonical) ? canonical : null;
  }
  function integerLiteral(spelling) {
    const match = spelling.trim().match(/^([-+]?)\s*(0[xX][0-9a-fA-F']+|0[bB][01']+|0[0-7']*|[1-9][0-9']*)(?:[uU](?:ll|LL|[lLzZ])?|(?:ll|LL|[lLzZ])[uU]?)?$/);
    if (!match || /^0[xXbB]'|''|'$/.test(match[2])) return null;
    const digits = match[2].replaceAll("'", "");
    const octal = /^0[0-7]+$/.test(digits) ? `0o${digits.slice(1)}` : digits;
    const value = BigInt(octal);
    return match[1] === "-" ? -value : value;
  }
  const POISONED_HEX = /^0x(?=(?:[0-9A-F]{2}|\?\?)*\?\?)(?:[0-9A-F]{2}|\?\?)+$/;
  function variableKey(variable) {
    return variable.frame ? `${variable.name}@${variable.frame}` : variable.name;
  }
  function unwrapBalancedParens(text2) {
    let out = text2.trim();
    while (out.startsWith("(") && out.endsWith(")")) {
      let depth = 0;
      let wrapsWhole = true;
      for (let i = 0; i < out.length - 1; i++) {
        if (out[i] === "(") depth++;
        else if (out[i] === ")") depth--;
        if (depth === 0) {
          wrapsWhole = false;
          break;
        }
      }
      if (!wrapsWhole) break;
      out = out.slice(1, -1).trim();
    }
    return out;
  }
  function convertOperand(previous, op) {
    var _a;
    const part = (_a = previous.types) == null ? void 0 : _a.find(
      (t) => !t.slot && t.type === op.from && t.span[0] >= op.span[0] && t.span[1] <= op.span[1]
    );
    return integerLiteral(previous.pane.slice(...(part == null ? void 0 : part.span) ?? op.span).replace(/^\((.*)\)$/, "$1"));
  }
  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  const ADDRESS = /^(?:\d+|nullptr)$/;
  const NULL_POINTER = /\bnullptr\b/g;
  const ITEMS = /[^\s{},]+(?=\s*(?:[,}]|$))/g;
  const moved = (spans, by) => spans.map(([s, e]) => [s + by, e + by]);
  const inside = (spans, [s, e]) => spans.filter((span) => span[0] >= s && span[1] <= e);
  function addressesIn(value, cells2) {
    const items = [...value.matchAll(ITEMS)];
    if (items.length !== cells2.length) return [];
    return items.filter((item, k) => cells2[k].kind === "ptr" && ADDRESS.test(item[0])).map((item) => [item.index, item.index + item[0].length]);
  }
  function rewrites(steps) {
    const waiting = [];
    return steps.map((step, i) => {
      const { op } = step;
      const prev = steps[i - 1];
      if (!op || !prev || op.kind === "enter") return null;
      if (op.kind === "call") {
        waiting.push(i - 1);
        return null;
      }
      const replaced2 = (from, span) => ({ from, span, end: step.pane.length - (steps[from].pane.length - span[1]) });
      if (op.kind === "return") {
        const from = waiting.pop();
        return replaced2(from, "value" in op ? prev.stack.at(-1).call : [0, 0]);
      }
      if (op.kind === "read" && op.compound) {
        const { compound, value, span } = op;
        const opened = (op.grouped === void 0 ? [false, true] : [op.grouped]).map((grouped) => openCompound(prev.pane, span, value, compound, grouped)).find(({ text: text2 }) => text2 === step.pane);
        return { from: i - 1, span: [span[0], opened.from], end: opened.right };
      }
      const rewriting = step.pane !== prev.pane || op.kind === "convert";
      return replaced2(i - 1, rewriting && "span" in op ? op.span : [0, 0]);
    });
  }
  function produced(step, prev, at, span, cellsOf) {
    const op = step.op;
    const text2 = step.pane.slice(...at);
    switch (op.kind) {
      case "addr":
        return [at];
      case "read":
        return moved(addressesIn(op.value, cellsOf(op.name)), at[0] + text2.indexOf(op.value));
      case "return":
        return moved(prev.addresses, at[1] - prev.pane.length);
      case "convert":
        return ADDRESS.test(text2) && op.to.endsWith("*") ? [at] : [];
      case "eval": {
        const operands = inside(prev.addresses, span);
        if (ADDRESS.test(text2)) return operands.length === 1 ? [at] : [];
        return kept(prev.pane.slice(...span), moved(operands, -span[0]), text2).map(([s, e]) => [s + at[0], e + at[0]]);
      }
      default:
        return [];
    }
  }
  function kept(before, addresses, after) {
    const words = (text2) => [...text2.matchAll(/\w+/g)];
    return addresses.flatMap(([s, e]) => {
      const word = before.slice(s, e);
      const nth = words(before).filter((w) => w[0] === word && w.index < s).length;
      const same = words(after).filter((w) => w[0] === word)[nth];
      return same ? [[same.index, same.index + word.length]] : [];
    });
  }
  function withAddresses(steps, leaves) {
    const cellsOf = (name) => leaves.filter((leaf) => leaf.name === name || leaf.name.startsWith(`${name}.`));
    const origins = rewrites(steps);
    const found = [];
    const carried = ({ from, span: [s, e], end }) => [...inside(found[from], [0, s]), ...moved(inside(found[from], [e, Infinity]), end - e)];
    const add = (at, spans) => {
      const fresh = spans.filter(([s]) => !found[at].some((span) => span[0] === s));
      found[at] = [...found[at], ...fresh].sort((a, b) => a[0] - b[0]);
    };
    steps.forEach((step, i) => {
      const origin = origins[i];
      if (!origin) {
        found.push([...step.pane.matchAll(NULL_POINTER)].map((r) => [r.index, r.index + r[0].length]));
        return;
      }
      const { span, end } = origin;
      found.push([]);
      add(i, carried(origin));
      if (span[1] > span[0]) {
        add(i, produced(step, { pane: steps[i - 1].pane, addresses: found[i - 1] }, [span[0], end], span, cellsOf));
      }
    });
    steps.forEach(({ op }, i) => {
      if ((op == null ? void 0 : op.kind) !== "write" && (op == null ? void 0 : op.kind) !== "pass") return;
      for (const address of moved(addressesIn(op.value, cellsOf(op.name)), op.span[0])) {
        let at = i;
        let [s, e] = address;
        while (!found[at].some((span) => span[0] === s)) {
          add(at, [[s, e]]);
          const origin = origins[at];
          if (!origin) break;
          const { from, span, end } = origin;
          let by = 0;
          if (s < end && e > span[0]) {
            if (steps[at].op.kind !== "return") break;
            at -= 1;
            by = steps[at].pane.length - end;
          } else {
            at = from;
            if (s >= end) by = span[1] - end;
          }
          [s, e] = [s + by, e + by];
        }
      }
    });
    origins.forEach((origin, i) => origin && add(i, carried(origin)));
    const waiting = [];
    return steps.map((step, i) => {
      var _a, _b, _c;
      if (((_a = step.op) == null ? void 0 : _a.kind) === "call") waiting.push(i - 1);
      else if (((_b = step.op) == null ? void 0 : _b.kind) === "return") waiting.pop();
      return {
        ...step,
        addresses: found[i],
        stack: (_c = step.stack) == null ? void 0 : _c.map((caller, k) => ({ ...caller, addresses: found[waiting[k]] }))
      };
    });
  }
  const CHAIN_STEP = 0.7;
  const CHAIN_LEAD = 0.35;
  function chainOf(name) {
    const parts = name.split(".");
    return parts.map((_, i) => parts.slice(0, i + 1).join("."));
  }
  function chainDelay(levels) {
    return levels.length > 1 ? (levels.length - 1) * CHAIN_STEP + CHAIN_LEAD : 0;
  }
  function paneLevels(walk, pane2, from) {
    if (walk.length < 2) return null;
    const tokens = (level) => codeName(level).match(/\w+|\S/g) ?? [];
    const spelled = tokens(walk.at(-1));
    const ends = [];
    let at = pane2[from] === "&" ? from + 1 : from;
    let k = 0;
    for (const level of walk) {
      for (const count = tokens(level).length; k < count; k++) {
        while (/[\s()]/.test(pane2[at] ?? "")) at++;
        if (!pane2.startsWith(spelled[k], at)) return null;
        at += spelled[k].length;
      }
      ends.push(at - from);
    }
    return /\w/.test(pane2[at] ?? "") ? null : ends;
  }
  const memoryWalk = (levels, at) => walkWindows(levels.length, at + 0.15, CHAIN_LEAD);
  function walkWindows(count, end, offset = 0) {
    const start = count > 1 ? offset : 0;
    return Array.from({ length: count }, (_, k) => [
      start + k * CHAIN_STEP,
      k === count - 1 ? end : start + (k + 1) * CHAIN_STEP
    ]);
  }
  const BITWISE = /^(?:(?<unary>~|compl\b)|(?<left>[^\s&|^<>]+)\s*(?<binary><<|>>|[&|^]|\b(?:bitand|bitor|xor)\b))\s*(?<right>[^\s&|^<>]+)$/;
  const SYMBOL = { bitand: "&", bitor: "|", xor: "^", compl: "~" };
  const unwrappedLiteral = (text2) => integerLiteral(unwrapBalancedParens(text2));
  const integerOf = (trace, spelling) => integerSpelled(spelling ?? "int", trace.integers) ?? integerSpelled("int");
  function resultType({ op, types }) {
    var _a;
    if ((op == null ? void 0 : op.kind) !== "eval" && (op == null ? void 0 : op.kind) !== "print") return void 0;
    return (_a = types == null ? void 0 : types.find((t) => !t.slot && t.span[0] === op.span[0])) == null ? void 0 : _a.type;
  }
  function bitwiseOperation(trace, prev, step) {
    var _a, _b;
    if (((_a = step.op) == null ? void 0 : _a.kind) !== "eval" || !prev) return null;
    const match = (_b = unwrapBalancedParens(prev.pane.slice(...step.op.span)).match(BITWISE)) == null ? void 0 : _b.groups;
    const result = integerLiteral(step.op.value);
    const type = resultType(step);
    if (!match || result === null || !type) return null;
    const operands = [match.left, match.right].filter((text2) => text2 !== void 0).map(unwrappedLiteral);
    if (operands.includes(null)) return null;
    const spelled = match.unary ?? match.binary;
    const operator = SYMBOL[spelled] ?? spelled;
    return { operator, operands, result, type, info: integerOf(trace, type) };
  }
  const isColumnwise = (operation) => !["<<", ">>"].includes(operation.operator);
  const isCombining = (operation) => isColumnwise(operation) && operation.operands.length === 2;
  function columnTurns({ operands, info }) {
    const width = info.size * 8;
    const column = (k) => operands.map((value) => value >> BigInt(k) & 1n).join();
    let single = width - 1;
    while (single > 0 && column(single - 1) === column(width - 1)) single--;
    const seconds = Math.min(T.column, T.columns / Math.max(1, single));
    const alike = width - single;
    const turn = (k) => k < single ? { begin: k * seconds, end: (k + 1) * seconds } : { begin: single * seconds, end: single * seconds + (alike > 1 ? T.alike : seconds) };
    const land = (k) => {
      const { begin, end } = turn(k);
      const share = k < single || alike === 1 ? 0.45 : 0.15 + 0.6 * (k - single) / (alike - 1);
      return begin + share * (end - begin);
    };
    return { single, turn, land };
  }
  function bitwiseWork(operation) {
    if (!isColumnwise(operation)) return [{ name: "shift", seconds: T.shift }];
    const { single, turn } = columnTurns(operation);
    const { begin, end } = turn(single);
    if (single === operation.info.size * 8 - 1) return [{ name: "columns", seconds: end }];
    const sweep = { name: "sweep", seconds: end - begin };
    return single ? [{ name: "columns", seconds: begin }, sweep] : [sweep];
  }
  const stores = (op) => op.kind === "write" || op.kind === "bind" || op.kind === "pass";
  const fills = (op) => (op == null ? void 0 : op.kind) === "write" || (op == null ? void 0 : op.kind) === "pass";
  const walks = (op) => (op == null ? void 0 : op.kind) === "read" || (op == null ? void 0 : op.kind) === "write" || (op == null ? void 0 : op.kind) === "pass" || (op == null ? void 0 : op.kind) === "addr";
  const shortWalks = /* @__PURE__ */ new WeakMap();
  const walkOf = (op) => shortWalks.get(op) ?? chainOf(op.name);
  const landing = (op) => memoryWalk(walkOf(op), arrival(op)).at(-1)[0];
  const opening$1 = /* @__PURE__ */ new WeakSet();
  const scalingOf = (op) => (op == null ? void 0 : op.kind) === "eval" ? op.scaling ?? null : null;
  const opensScaling = (op) => Boolean(scalingOf(op)) && op.kind === "eval" && op.value.includes("sizeof(");
  const lead = (op) => opening$1.has(op) ? T.operator : opensScaling(op) ? T.pointee : 0;
  const works = /* @__PURE__ */ new WeakMap();
  const workOf = (op) => works.get(op) ?? [];
  const workSeconds = (op) => workOf(op).reduce((sum, part) => sum + part.seconds, 0);
  function workSpan(op) {
    const seconds = op && workSeconds(op);
    return seconds ? { begin: arrival(op) - seconds, end: arrival(op) } : null;
  }
  const slides = /* @__PURE__ */ new WeakMap();
  const slideOf = (op) => (op && slides.get(op)) ?? null;
  function continuesOperator(steps, i) {
    var _a, _b;
    const op = (_a = steps[i]) == null ? void 0 : _a.op;
    const last = (_b = steps[i - 1]) == null ? void 0 : _b.op;
    if ((op == null ? void 0 : op.kind) !== "convert" || !op.operator || (last == null ? void 0 : last.kind) !== "convert" || !last.operator || i < 2) return false;
    const shift = last.operator[0] >= last.span[1] ? steps[i - 1].pane.length - steps[i - 2].pane.length : 0;
    return op.operator[0] === last.operator[0] + shift;
  }
  const departure = (op) => (stores(op) ? T.writeHold : op.kind === "print" ? 0.2 : op.kind === "return" ? 0.15 : T.prepare) + (walks(op) ? chainDelay(walkOf(op)) : 0);
  function stepWalkSeconds(steps, i) {
    var _a;
    const op = (_a = steps[i]) == null ? void 0 : _a.op;
    return op && walks(op) ? chainDelay(walkOf(op)) : 0;
  }
  function returnTiming(op) {
    const valued = op.kind === "return" && "value" in op;
    const drop = departure(op);
    const begin = valued ? drop + 0.5 : 0.1;
    const landed = begin + 0.5;
    return { drop, begin, landed, rise: begin + 0.55, at: valued ? drop + T.leave : landed };
  }
  function arrival(op) {
    if (op.kind === "deref") return T.prepare + T.follow;
    if (op.kind === "eval" || op.kind === "alias" || op.kind === "convert")
      return lead(op) + T.evaluate + workSeconds(op);
    if (op.kind === "clash") return T.clash;
    if (op.kind === "print") return 0.9;
    if (op.kind === "alloc") return T.alloc;
    if (op.kind === "call") return T.call;
    if (op.kind === "enter") return T.enter;
    if (op.kind === "return") return returnTiming(op).at;
    return departure(op) + T.travel;
  }
  function opSeconds(op) {
    if (op.kind === "deref") return arrival(op) + Math.max(T.settle, 0.25 + 0.4);
    if (op.kind === "convert") return arrival(op) + Math.max(T.settle, 0.2 + 0.65);
    if (opensScaling(op)) return arrival(op) + 1;
    if (op.kind === "alloc" || op.kind === "call") return arrival(op) + 0.45;
    if (op.kind === "return") return arrival(op) + T.alloc;
    return arrival(op) + T.settle + (stores(op) ? 0.5 : 0) + (slides.has(op) ? T.slide : 0);
  }
  const opensStatement = (steps, i) => i === 0 || !steps[i].op || steps[i - 1].line !== steps[i].line;
  function statementSteps(steps, i) {
    let start = i;
    while (!opensStatement(steps, start)) start--;
    let end = i;
    while (end + 1 < steps.length && !opensStatement(steps, end + 1)) end++;
    return Array.from({ length: end - start + 1 }, (_, k) => start + k);
  }
  const copies = (steps, i) => !steps[i].op;
  const copyBegin = (_steps, i) => i > 0 ? 0.3 : T.copyBegin;
  function animationSeconds(steps, i) {
    const step = steps[i];
    if (step.op) return opSeconds(step.op);
    return copies(steps, i) ? copyBegin(steps, i) + T.copyTravel + 0.25 : 0;
  }
  const stepSeconds = (steps, i) => steps[i].hold + animationSeconds(steps, i);
  function preparedAt(op) {
    switch (op.kind) {
      case "eval":
      case "alias":
      case "convert":
        return lead(op);
      case "clash":
      case "alloc":
      case "call":
      case "enter":
        return 0;
      default:
        return departure(op) - (walks(op) ? chainDelay(walkOf(op)) : 0);
    }
  }
  function phases(steps, i, seconds) {
    const { op } = steps[i];
    if (!op) return seconds > 0 ? [{ name: "copy", begin: 0, end: seconds }] : [];
    const prepared = preparedAt(op);
    const moving = prepared + stepWalkSeconds(steps, i);
    const landed = arrival(op);
    const ends = [
      ["prepare", prepared],
      ["walk", moving],
      ["move", landed - workSeconds(op)]
    ];
    for (const { name, seconds: seconds2 } of workOf(op)) ends.push([name, ends.at(-1)[1] + seconds2]);
    ends.push(["settle", seconds]);
    return ends.map(([name, end], k) => ({ name, begin: k ? ends[k - 1][1] : 0, end })).filter(({ begin, end }) => end - begin > 1e-9);
  }
  const scoped = (name, frame) => frame && frame !== "main" ? `${name}@${frame}` : name;
  function prepare(trace) {
    if (!trace || trace.format !== 1) {
      throw new Error("unsupported trace format " + (trace && trace.format));
    }
    const variables = [...trace.variables].sort((a, b) => a.address - b.address);
    const leaves = [];
    const groups = [];
    const tops = [];
    const struct = (item, name, address, variable, parent) => {
      const key = variableKey(variable);
      const group = {
        name,
        label: item.name,
        type: "type" in item && item.type ? item.type : "",
        address,
        size: item.size,
        color: variable.color,
        fieldColor: parent ? item.color ?? null : null,
        top: key,
        parent,
        children: [],
        fields: [],
        rise: 0
      };
      groups.push(group);
      const itemFields = "fields" in item && item.fields ? item.fields : [];
      for (const field of itemFields) {
        const at = address + field.offset;
        const path = name + "." + field.name;
        if (field.kind === "struct") {
          const inner = struct(field, path, at, variable, name);
          group.rise = Math.max(group.rise, inner.rise + 1);
          group.children.push(inner);
        } else {
          const leaf = {
            name: path,
            label: field.name,
            group: key,
            address: at,
            size: field.size,
            kind: field.kind,
            color: variable.color,
            fieldColor: field.color,
            ...field.floating ? { floating: true } : {}
          };
          leaves.push(leaf);
          group.children.push(leaf);
        }
      }
      group.fields = group.children.map((child) => child.name);
      return group;
    };
    for (const variable of variables) {
      if (variable.kind === "struct") {
        tops.push(struct(variable, variableKey(variable), variable.address, variable, null));
      } else {
        const leaf = {
          ...variable,
          name: variableKey(variable),
          label: variable.name,
          group: null,
          children: void 0,
          fields: void 0
        };
        leaves.push(leaf);
        tops.push(leaf);
      }
    }
    const top = variables.map(variableKey);
    const model = {
      trace,
      typeColours: typeColours(trace),
      typed: trace.steps.some((step) => step.types),
      // Each step's own operation, which its walk is recorded by.
      steps: withAddresses(trace.steps.map((step) => step.op ? { ...step, op: { ...step.op } } : step), leaves),
      source: trace.source,
      spans: trace.spans || [],
      types: trace.types || {},
      references: trace.references || [],
      leaves,
      groups,
      tops,
      top,
      rise: Math.max(0, ...groups.map((group) => group.rise)),
      reach: [],
      frames: prepareFrames(trace, tops)
    };
    const continuations = model.steps.map((_, j) => continuation(model, j));
    recordShortWalks(model, continuations);
    recordSlides(model);
    model.steps.forEach((step, i) => {
      var _a;
      if (((_a = step.op) == null ? void 0 : _a.kind) === "convert" && step.op.operator && !continuesOperator(model.steps, i)) opening$1.add(step.op);
    });
    if (trace.bits) {
      model.steps.forEach((step, i) => {
        const operation = bitwiseOperation(trace, model.steps[i - 1] ?? null, step);
        if (operation) works.set(step.op, bitwiseWork(operation));
      });
    }
    model.reach = model.steps.map((_, j) => reachedIn(model, j, continuations[j]));
    return model;
  }
  function prepareFrames(trace, tops) {
    var _a, _b;
    const depths2 = /* @__PURE__ */ new Map([["main", 0]]);
    for (const step of trace.steps) {
      if (((_a = step.op) == null ? void 0 : _a.kind) === "call") depths2.set(step.op.frame, ((_b = step.stack) == null ? void 0 : _b.length) ?? 1);
    }
    const frameOf2 = (name) => name.includes("@") ? name.slice(name.indexOf("@") + 1) : "main";
    return (trace.frames ?? []).map((frame) => ({
      ...frame,
      depth: depths2.get(frame.id) ?? 0,
      names: tops.map((item) => item.name).filter((name) => frameOf2(name) === frame.id)
    }));
  }
  function recordShortWalks(m, continuations) {
    m.steps.forEach((step, j) => {
      var _a, _b;
      const op = step.op;
      if (!op) return;
      const next = (_a = m.steps[continuations[j]]) == null ? void 0 : _a.op;
      if ((op.kind === "deref" || op.kind === "alias") && next && walks(next)) {
        shortWalks.set(next, chainOf(next.name).slice(chainOf(op.target).length - 1));
      }
      if (op.kind === "read" && op.compound) {
        const write = statementSteps(m.steps, j).find((k) => {
          var _a2;
          return k > j && ((_a2 = m.steps[k].op) == null ? void 0 : _a2.kind) === "write";
        });
        const written = write === void 0 ? null : m.steps[write].op;
        if ((written == null ? void 0 : written.kind) === "write" && written.name === op.name) shortWalks.set(written, [op.name]);
      }
      if (op.kind === "addr" && ((_b = m.steps[j - 1]) == null ? void 0 : _b.pane[op.span[0]]) !== "&") shortWalks.set(op, [op.name]);
    });
  }
  function recordSlides(m) {
    m.steps.forEach((step, j) => {
      var _a;
      const op = step.op;
      if ((op == null ? void 0 : op.kind) !== "write" || !m.leaves.some((leaf) => leaf.name === op.name && leaf.kind === "ptr")) return;
      const same = statementSteps(m.steps, j);
      const sum = same.filter((k) => k < j && opensScaling(m.steps[k].op) && scalingOf(m.steps[k].op).pointers.length === 1).at(-1);
      if (sum === void 0) return;
      if (same.some((k) => {
        var _a2, _b;
        return k > sum && k < j && (((_a2 = m.steps[k].op) == null ? void 0 : _a2.kind) === "deref" || ((_b = m.steps[k].op) == null ? void 0 : _b.kind) === "read");
      })) return;
      const address = Number(m.steps[sum - 1].pane.slice(...scalingOf(m.steps[sum].op).pointers[0]));
      const from = (_a = m.leaves.find((leaf) => leaf.address === address && leaf.kind !== "struct")) == null ? void 0 : _a.name;
      if (from && from !== step.targets[op.name]) slides.set(op, from);
    });
  }
  function typeColours(trace) {
    const types = new Set(
      [
        "int",
        ...trace.variables.map((variable) => variable.type),
        ...trace.steps.flatMap((step) => (step.types ?? []).map((part) => part.type)),
        // Labelled over the pane through a scaling, even without types.
        ...trace.steps.map((step) => {
          var _a;
          return (_a = scalingOf(step.op)) == null ? void 0 : _a.type;
        })
      ].filter((type) => Boolean(type))
    );
    const colours = /* @__PURE__ */ new Map();
    const taken = /* @__PURE__ */ new Set();
    for (const type of types) {
      let index = type === "int" ? 0 : [...type].reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) % 9973, 7) % TYPE_COLOURS;
      while (taken.has(index) && taken.size < TYPE_COLOURS) index = (index + 1) % TYPE_COLOURS;
      taken.add(index);
      colours.set(type, index);
    }
    return colours;
  }
  function activeVariables(m, i) {
    var _a;
    const step = m.steps[i];
    const active = paneVariables(m, step);
    const op = step.op;
    for (const name of [op == null ? void 0 : op.name, op == null ? void 0 : op.target, op == null ? void 0 : op.via]) {
      if (name) active.add(name.split(".")[0]);
    }
    if (((_a = step.op) == null ? void 0 : _a.kind) === "alloc") {
      const frame = step.op.frame;
      for (const v of m.trace.variables) {
        if (v.param && (v.frame ?? "main") === frame) active.add(scoped(v.name, v.frame));
      }
    }
    return active;
  }
  const PANE_NAME = new RegExp(`"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|(?<!\\w)(?<!(?:\\.|->|::)\\s*)[A-Za-z_]\\w*(\\s*\\{)?`, "g");
  function paneVariables(m, step) {
    const named = /* @__PURE__ */ new Set();
    const refs = step.refs || {};
    const records = new Set(m.groups.map((group) => group.type));
    for (const [token, brace] of step.pane.matchAll(PANE_NAME)) {
      const name = brace ? token.slice(0, -brace.length) : token;
      if (/^["']/.test(name) || brace && records.has(name)) continue;
      const key = scoped(name, step.frame);
      if (m.top.includes(key)) named.add(key);
      if (Object.hasOwn(refs, name) && refs[name]) {
        named.add(name);
        named.add(refs[name].split(".")[0]);
      }
    }
    return named;
  }
  function reached(op) {
    if (!op) return null;
    switch (op.kind) {
      // A read, write, pass or address lights its target as the walk lands on the last level.
      case "read":
      case "write":
      case "pass":
      case "addr":
        return { name: op.name, at: landing(op) };
      // A binding highlights its storage from the start.
      case "bind":
        return { name: op.target, at: 0 };
      case "deref":
      case "alias":
        return { name: op.target, at: arrival(op) - 0.15 };
      default:
        return null;
    }
  }
  const topOf = (leaf) => leaf.group ?? leaf.name;
  const covers = (name, cell) => cell === name || cell.startsWith(name + ".");
  const addressOfStruct = (m, op) => (op == null ? void 0 : op.kind) === "addr" && m.groups.some((group) => group.name === op.name);
  function reachedIn(m, j, next) {
    var _a;
    const op = m.steps[j].op;
    if (addressOfStruct(m, op)) return null;
    const target = reached(op);
    if (!target || (op == null ? void 0 : op.kind) !== "deref" && (op == null ? void 0 : op.kind) !== "alias") return target;
    const after = ((_a = m.steps[next]) == null ? void 0 : _a.op) ?? null;
    if (addressOfStruct(m, after)) return null;
    const later = reached(after);
    return later && later.name !== target.name ? null : target;
  }
  function continuation(m, j) {
    var _a;
    const op = m.steps[j].op;
    if ((op == null ? void 0 : op.kind) !== "deref" && (op == null ? void 0 : op.kind) !== "alias") return -1;
    const name = op.target;
    let at = op.span[0];
    for (let k = j + 1; k < m.steps.length && !opensStatement(m.steps, k); k++) {
      const op2 = m.steps[k].op;
      if (!op2 || !("span" in op2)) continue;
      const later = (_a = reached(op2)) == null ? void 0 : _a.name;
      const [from, to] = op2.kind === "write" ? op2.destination : op2.kind === "read" && op2.compound ? [0, op2.span[0]] : op2.span;
      if (later && covers(name, later) && from <= at && at < to) return k;
      if (m.steps[k].pane === m.steps[k - 1].pane) continue;
      const [s, e] = op2.span;
      if (at >= e) {
        at += m.steps[k].pane.length - m.steps[k - 1].pane.length;
      } else if (at >= s) {
        const spelled = codeName(name);
        const pane2 = m.steps[k].pane;
        if (!pane2.startsWith(spelled, s) || /\w/.test(pane2[s + spelled.length] ?? "")) return -1;
        at = s;
      }
    }
    return -1;
  }
  function litAt(m, i) {
    var _a;
    const tops = activeVariables(m, i);
    const names = [];
    for (const j of statementSteps(m.steps, i)) {
      const op2 = m.steps[j].op;
      const name = (_a = m.reach[j]) == null ? void 0 : _a.name;
      if (j > i || !name) continue;
      const handsOn = (op2 == null ? void 0 : op2.kind) === "addr" || (op2 == null ? void 0 : op2.kind) === "read" && !op2.compound;
      if (j === i || !handsOn) names.push(name);
    }
    const op = m.steps[i].op;
    if ((op == null ? void 0 : op.kind) === "deref" && op.via) names.push(op.via);
    const shown = new Set(tops);
    for (const leaf of m.leaves) {
      if (!tops.has(topOf(leaf))) continue;
      if (!leaf.group || names.some((name) => covers(name, leaf.name))) shown.add(leaf.name);
    }
    for (const group of m.groups) {
      const taken = addressOfStruct(m, op) && op.name === group.name;
      const inner = m.leaves.some((leaf) => shown.has(leaf.name) && covers(group.name, leaf.name));
      if (group.parent && (taken || inner)) shown.add(group.name);
    }
    return shown;
  }
  function stepFocus(m, i, animate) {
    const now = litAt(m, i);
    const begin = /* @__PURE__ */ new Map();
    if (!animate || i === 0) return { now, before: now, begin };
    const before = litAt(m, i - 1);
    const op = m.steps[i].op;
    const target = m.reach[i] ?? reached(op);
    if (target) {
      let visited = null;
      if (op && walks(op)) {
        const levels = walkOf(op);
        const windows = memoryWalk(levels, arrival(op));
        visited = new Map(levels.map((level, k) => [level, windows[k][0]]));
      }
      for (const name of now) {
        if (!before.has(name) && (covers(name, target.name) || covers(target.name, name))) {
          begin.set(name, (visited == null ? void 0 : visited.get(name)) ?? target.at);
        }
      }
    }
    if (op && !opensStatement(m.steps, i)) {
      const named = paneVariables(m, m.steps[i - 1]);
      const still = paneVariables(m, m.steps[i]);
      for (const name of before) {
        const top = name.split(".")[0];
        if (!now.has(name) && named.has(top) && !still.has(top)) begin.set(name, arrival(op));
      }
    }
    return { now, before, begin };
  }
  class Clock {
    constructor(hooks) {
      __publicField(this, "index", 0);
      __publicField(this, "elapsed", 0);
      __publicField(this, "duration", 0);
      __publicField(this, "rate", 1);
      __publicField(this, "instant", false);
      __publicField(this, "running", false);
      __publicField(this, "continuous", false);
      __publicField(this, "pristine", true);
      __publicField(this, "animated", false);
      __publicField(this, "frame", 0);
      __publicField(this, "last", 0);
      __publicField(this, "hooks");
      this.hooks = hooks;
    }
    get finished() {
      return this.elapsed >= this.duration;
    }
    settle(index) {
      this.stop();
      this.continuous = false;
      this.index = Math.max(0, Math.min(this.hooks.stepCount() - 1, index));
      this.elapsed = this.duration = 0;
      this.animated = false;
      this.hooks.onRender(this.index, false);
    }
    start(index, autoplay = false) {
      this.stop();
      this.pristine = false;
      this.continuous = autoplay;
      this.index = index;
      this.elapsed = 0;
      this.duration = this.instant ? autoplay ? T.instantHold : 0 : this.hooks.stepDuration(index);
      this.animated = !this.instant;
      this.hooks.onRender(this.index, this.animated);
      if (this.duration > 0 || autoplay) this.resume();
    }
    speed(choice) {
      var _a, _b;
      this.instant = choice === "instant";
      if (!this.instant) this.rate = Number(choice);
      (_b = (_a = this.hooks).onSpeedChange) == null ? void 0 : _b.call(_a, this.instant, this.rate);
      if (!this.instant || !this.animated) return;
      if (this.running) {
        this.start(this.index, this.continuous);
      } else if (!this.finished) {
        this.animated = false;
        this.hooks.onRender(this.index, false);
        this.elapsed = this.duration = 0;
      }
    }
    resume() {
      this.running = true;
      this.last = performance.now();
      this.hooks.onUpdate();
      if (!this.frame) this.frame = requestAnimationFrame((now) => this.tick(now));
    }
    stop() {
      this.running = false;
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    pause() {
      this.stop();
      this.hooks.onUpdate();
    }
    tick(now) {
      this.frame = 0;
      if (!this.running) return;
      const rate = this.animated ? this.rate : 1;
      const dt = Math.max(0, now - this.last);
      this.elapsed = Math.min(this.duration, this.elapsed + dt / 1e3 * rate);
      this.last = now;
      if (this.animated) this.hooks.onSeek(this.elapsed);
      if (this.elapsed < this.duration) {
        this.frame = requestAnimationFrame((time) => this.tick(time));
        return;
      }
      this.running = false;
      if (this.continuous && this.index < this.hooks.stepCount() - 1) {
        this.start(this.index + 1, true);
      } else {
        this.continuous = false;
        this.animated = false;
        this.hooks.onRender(this.index, false);
        this.elapsed = this.duration;
        this.hooks.onUpdate();
      }
    }
    play() {
      if (this.running) return this.pause();
      const last = this.hooks.stepCount() - 1;
      if (this.pristine || this.index === last && this.finished) {
        this.start(0, true);
      } else if (this.finished) {
        this.start(this.index + 1, true);
      } else {
        this.continuous = true;
        this.resume();
      }
    }
    next() {
      if (this.index < this.hooks.stepCount() - 1) this.start(this.index + 1);
    }
    back() {
      this.pristine = false;
      this.settle(this.index - 1);
    }
    replay() {
      this.start(this.index);
    }
    reset() {
      this.pristine = true;
      this.settle(0);
    }
    end() {
      this.pristine = false;
      this.settle(this.hooks.stepCount() - 1);
    }
    jumpToStep(index) {
      if (index >= 0) {
        this.pristine = false;
        this.settle(index);
      }
    }
    inspect(index, seconds = null) {
      if (seconds === null) return this.settle(index);
      this.start(index);
      this.stop();
      this.continuous = false;
      if (this.animated) this.hooks.onSeek(seconds);
      this.elapsed = seconds;
      this.hooks.onUpdate();
    }
  }
  class Hover {
    constructor(svg, typeBox, m, getGeometry) {
      __publicField(this, "svg");
      __publicField(this, "typeBox");
      __publicField(this, "shownType", null);
      __publicField(this, "m");
      __publicField(this, "getGeometry");
      /** Where the pointer last was over the stage, while it is. */
      __publicField(this, "pointer", null);
      __publicField(this, "suppressNextTouchClick", false);
      __publicField(this, "listening", new AbortController());
      this.svg = svg;
      this.typeBox = typeBox;
      this.m = m;
      this.getGeometry = getGeometry;
      const { signal } = this.listening;
      const track = (event) => {
        if ((event == null ? void 0 : event.type) === "pointerdown") this.suppressNextTouchClick = false;
        if (event && event.pointerType === "touch") {
          this.pointer = null;
          if (event.type === "pointerdown") {
            this.handle({ clientX: event.clientX, clientY: event.clientY });
            if (this.shownType) this.suppressNextTouchClick = true;
          }
          return;
        }
        this.pointer = event && { clientX: event.clientX, clientY: event.clientY };
        this.handle(this.pointer);
      };
      svg.addEventListener(
        "click",
        (event) => {
          if (this.suppressNextTouchClick) {
            this.suppressNextTouchClick = false;
            event.stopPropagation();
            event.preventDefault();
          }
        },
        { capture: true, signal }
      );
      svg.addEventListener("pointermove", track, { signal });
      svg.addEventListener("pointerdown", track, { signal });
      svg.addEventListener(
        "pointerleave",
        (event) => {
          if (event.pointerType !== "touch") track(null);
        },
        { signal }
      );
      document.addEventListener(
        "pointerdown",
        (event) => {
          if (this.shownType && !this.svg.contains(event.target)) {
            this.clear();
          }
        },
        { passive: true, signal }
      );
    }
    dispose() {
      this.listening.abort();
      this.suppressNextTouchClick = false;
      this.clear();
    }
    /** Reads what is under a still pointer again, after a redraw changed what the stage shows. */
    refresh() {
      this.handle(this.pointer);
    }
    clear() {
      this.shownType = null;
      this.typeBox.hidden = true;
    }
    handle(event) {
      const g = this.getGeometry();
      const targets = g ? g.typeTargets : [];
      let hit = null;
      if (event && targets.length) {
        const matrix = this.svg.getScreenCTM();
        if (matrix) {
          const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
          hit = targets.find(
            (t) => point.x >= t.x && point.x <= t.x + t.w && point.y >= t.y && point.y <= t.y + t.h
          ) ?? null;
        }
      }
      this.svg.style.cursor = hit ? "help" : "";
      if (!hit || !g) {
        this.typeBox.hidden = true;
        this.shownType = null;
        return;
      }
      if (this.shownType !== hit) {
        this.shownType = hit;
        this.typeBox.innerHTML = "<pre>" + (hit.note !== void 0 ? esc(hit.note) : this.m.types[hit.type].split(/(\b[A-Za-z_]\w*\b)/).map((token) => {
          const field = g.field(token);
          return field ? `<span style="color:${field.fieldColor}">${esc(token)}</span>` : KEYWORDS.has(token) ? `<span class="cv-type-keyword">${esc(token)}</span>` : esc(token);
        }).join("")) + "</pre>";
        const box = this.typeBox;
        box.style.left = "0px";
        box.style.top = "0px";
        box.hidden = false;
        const view = this.typeBox.parentElement.getBoundingClientRect();
        const stage = this.svg.getBoundingClientRect();
        const scale = stage.width / g.width;
        const left = stage.left - view.left + (hit.x + hit.w / 2) * scale - box.offsetWidth / 2;
        const top = stage.top - view.top + hit.y * scale - box.offsetHeight - 6;
        box.style.left = `${Math.max(4, Math.min(view.width - box.offsetWidth - 4, left))}px`;
        box.style.top = `${top >= 4 ? top : stage.top - view.top + (hit.y + hit.h) * scale + 6}px`;
      }
    }
  }
  function wrapLine(source, columns) {
    var _a;
    if (source.length <= columns) return [{ start: 0, end: source.length, indent: 0 }];
    const breaks = [];
    let braces = 0;
    let templates = 0;
    const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|<<|>>|->|::|\w+|[ \t]+|./g;
    for (const { 0: token, index } of source.matchAll(tokens)) {
      const at = index + token.length;
      if (token === "<") templates++;
      if (token === ">" || token === ">>") templates = Math.max(0, templates - token.length);
      if (token === "{") braces++;
      if (token === "}") braces = Math.max(0, braces - 1);
      if (!/^[ \t]+$|^[,<{]$/.test(token)) continue;
      if (/^\s*[;,)\]}]/.test(source.slice(at))) continue;
      const penalty = templates * 8 + Math.max(0, braces - 1) * 6 - (token === "{" && braces === 1 ? 6 : 0);
      breaks.push({ at, penalty });
    }
    const rows = [];
    let start = 0;
    while (start < source.length) {
      const indent = rows.length ? 2 : 0;
      const limit = start + columns - indent;
      let end = source.length;
      if (limit < source.length) {
        let best = -Infinity;
        end = ((_a = breaks.find((point) => point.at > limit)) == null ? void 0 : _a.at) ?? source.length;
        for (const point of breaks) {
          if (point.at <= start) continue;
          if (point.at > limit) break;
          const score = point.at - point.penalty;
          if (score >= best) {
            best = score;
            end = point.at;
          }
        }
      }
      const stop = start + source.slice(start, end).trimEnd().length;
      if (stop > start) rows.push({ start, end: stop, indent });
      start = end;
      while (source[start] === " " || source[start] === "	") start++;
    }
    return rows.length ? rows : [{ start: 0, end: 0, indent: 0 }];
  }
  const CONTINUATION = 33;
  const CODE_INSET = CODE_GUTTER + 30;
  function codeLayout(source, columns = Infinity, lineHeight = LINE) {
    const rows = source.map((line) => wrapLine(line, columns));
    const longest = Math.max(...rows.flatMap((line) => line.map((row) => row.end - row.start + row.indent)));
    const continuations = rows.reduce((count, line) => count + line.length - 1, 0);
    const pad = lineHeight < LINE ? Math.round(44 - (LINE - lineHeight) * 0.6) : 44;
    return {
      rows,
      width: Math.max(300, CODE_INSET + longest * CODE_CHAR),
      height: pad + source.length * lineHeight + continuations * CONTINUATION
    };
  }
  function columnsForCode(width) {
    return Math.max(12, Math.floor((width - CODE_INSET) / CODE_CHAR + 1e-9));
  }
  function budgetForColumns(columns) {
    return CODE_INSET + columns * CODE_CHAR;
  }
  function placeCodeRows(rows, firstY, lineHeight = LINE) {
    let y = firstY;
    return rows.map((line) => line.map((row, i) => {
      const placed = { ...row, y };
      y += i + 1 < line.length ? CONTINUATION : lineHeight;
      return placed;
    }));
  }
  const frameOf = (s) => ({
    x: s.x - FRAME.side,
    y: s.y - FRAME.top - s.rise * RISE.top,
    w: s.w + 2 * FRAME.side,
    h: s.h + FRAME.top + FRAME.bottom + s.rise * (RISE.top + RISE.bottom) + (s.drop || 0)
  });
  const typeLabelWidth = (type, size) => type.length * size * CHAR + 14;
  const PANE_LABEL_LEFT = -16;
  const PANE_LABEL_MIN = 14;
  const PANE_LABEL_GAP = 6;
  const paneLabelWidth = (label) => typeLabelWidth(label.type, label.size);
  function paneLabels(step, paneChar) {
    const labels = [];
    const centres = [];
    for (const part of step.types ?? []) {
      const cx = (part.span[0] + part.span[1]) / 2 * paneChar;
      const last = labels[labels.length - 1];
      const label = {
        type: part.type,
        cx,
        size: LABEL.pane,
        slot: Boolean(part.slot),
        start: part.span[0],
        row: 0
      };
      const gap = () => label.cx - last.cx - PANE_LABEL_GAP - (paneLabelWidth(last) + paneLabelWidth(label)) / 2;
      if (last && gap() < 0 && last.type === label.type && !last.slot) {
        last.cx = (centres[centres.length - 1] + cx) / 2;
        continue;
      }
      if (last && gap() < 0) {
        const before = last.size;
        while (gap() < 0 && label.size > PANE_LABEL_MIN) {
          last.size = label.size = Math.min(last.size, label.size) - 1;
        }
        if (gap() < 0) [last.size, label.size] = [before, LABEL.pane];
      }
      labels.push(label);
      centres.push(cx);
    }
    const edges = [];
    for (const label of labels) {
      const half = paneLabelWidth(label) / 2;
      label.cx = Math.max(label.cx, PANE_LABEL_LEFT + half);
      let row = 0;
      while (edges[row] !== void 0 && label.cx - half < edges[row] + PANE_LABEL_GAP) row++;
      edges[row] = label.cx + half;
      label.row = row;
    }
    return labels;
  }
  function paneLabelExtent(m, paneChar) {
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
  function typeRows(m, box, rowOf) {
    const labels = [];
    const edgesByRow = /* @__PURE__ */ new Map();
    let maxRows = 0;
    for (const item of m.typed || m.trace.punning ? m.tops : []) {
      if (!item.type) continue;
      const at = box(item.name);
      const cx = at.x + at.w / 2;
      const half = typeLabelWidth(item.type, LABEL.memory) / 2;
      const memRow = (rowOf == null ? void 0 : rowOf.get(item.name)) ?? 0;
      let edge = edgesByRow.get(memRow);
      if (!edge) {
        edge = [];
        edgesByRow.set(memRow, edge);
      }
      let row = 0;
      while (edge[row] !== void 0 && cx - half < edge[row] + 6) row++;
      edge[row] = cx + half;
      maxRows = Math.max(maxRows, edge.length);
      labels.push({ name: item.name, type: item.type, cx, row });
    }
    const rowHeights = /* @__PURE__ */ new Map();
    for (const [memRow, edge] of edgesByRow) {
      rowHeights.set(memRow, edge.length ? edge.length * LABEL.row + 6 : 0);
    }
    return { labels, height: maxRows ? maxRows * LABEL.row + 6 : 0, rowHeights };
  }
  const labelWidth$1 = (c) => String(c.address).length * 16 * CHAR;
  const labelCentre = (c) => [
    c.x + 3 + labelWidth$1(c) / 2,
    c.y - 18
  ];
  const valueCentre = (c) => [
    c.x + c.w / 2,
    c.y + c.h / 2
  ];
  function links(g, step) {
    const list = g.leaves.filter((l) => l.kind === "ptr" && step.targets[l.name] && g.box(step.targets[l.name])).map((l) => ({
      from: l,
      to: g.box(step.targets[l.name]),
      sx: 0,
      ex: 0,
      level: 0,
      d: "",
      head: [0, 0]
    }));
    const centre = (c) => c.x + c.w / 2;
    const ports = /* @__PURE__ */ new Map();
    for (const l of list) {
      for (const [cell, other, key] of [
        [l.from, l.to, "sx"],
        [l.to, l.from, "ex"]
      ]) {
        if (!ports.has(cell.name)) ports.set(cell.name, { cell, ends: [] });
        ports.get(cell.name).ends.push({ l, key, other: centre(other) });
      }
    }
    for (const { cell, ends } of ports.values()) {
      const side = (end) => end.other < centre(cell) ? 0 : 1;
      ends.sort((p, q) => side(p) - side(q) || q.other - p.other);
      const margin = Math.min(12, cell.w / 2);
      const left = cell.x + margin;
      const high = cell.x + cell.w - margin;
      const clearance = cell.x + 3 + labelWidth$1(cell) + 14;
      const intervals = ends.length - 1;
      const low = !g.isStruct(cell) && clearance + 20 * intervals <= high ? Math.max(left, clearance) : left;
      const spacing = intervals ? Math.min(20, (high - low) / intervals) : 0;
      const spread = spacing * intervals;
      const first = Math.min(Math.max(centre(cell) - spread / 2, low), high - spread);
      ends.forEach((end, i) => {
        end.l[end.key] = first + i * spacing;
      });
    }
    const range = (l) => [
      Math.min(l.sx, l.ex),
      Math.max(l.sx, l.ex)
    ];
    for (const l of list) {
      const [a, b] = range(l);
      l.level = list.filter((o) => o !== l && range(o)[0] >= a && range(o)[1] <= b).length;
      const sy = l.from.y - 2;
      const ey = g.isStruct(l.to) ? frameOf(l.to).y - 1 : l.to.y - 3;
      const apex = g.memY - FRAME.top - g.rise * RISE.top - 84 - l.level * 40;
      l.d = `M ${round(l.sx)} ${sy} C ${round(l.sx)} ${apex}, ${round(l.ex)} ${apex}, ${round(l.ex)} ${ey - 9}`;
      l.head = [l.ex, ey];
    }
    return list;
  }
  function tagRows(m, box) {
    const bound = m.steps[m.steps.length - 1].refs || {};
    const tags2 = [];
    const rows = /* @__PURE__ */ new Map();
    const drop = /* @__PURE__ */ new Map();
    for (const r of m.references) {
      const target = bound[r.name];
      if (!target) continue;
      const item = box(target);
      const style = target.includes(".") ? TAG.field : TAG.top;
      const w = Math.max(r.name.length * style.size * CHAR + 20, style.size + 18);
      const cx = item.x + item.w / 2;
      const level = target.includes(".") ? target.slice(0, target.lastIndexOf(".")) : "";
      let row = 0;
      while (tags2.some(
        (t) => t.level === level && t.row === row && Math.abs(t.cx - cx) < (t.w + w) / 2 + 6
      )) {
        row++;
      }
      tags2.push({ ...r, target, style, w, cx, level, row });
      rows.set(target, Math.max(rows.get(target) || 0, row + 1));
    }
    const below = (name) => (rows.get(name) || 0) * (name.includes(".") ? TAG.field : TAG.top).step;
    const sink = (item) => {
      const children = item.children || [];
      const inner = Math.max(0, ...children.map((child) => below(child.name) + sink(child)));
      drop.set(item.name, inner);
      return inner;
    };
    const height = Math.max(0, ...m.tops.map((item) => sink(item) + below(item.name)));
    return { tags: tags2, drop, height };
  }
  const WRAP_HEIGHT_FACTOR = 1.5;
  function placer(byte, spans, gaps2) {
    let row = 0;
    let frame;
    const unused = (x, bytes) => {
      if (bytes > 0) gaps2.push(frame === void 0 ? [x, bytes * byte, row] : [x, bytes * byte, row, frame]);
      return Math.max(0, bytes) * byte;
    };
    const put = (item, x) => {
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
    const at = (r, f) => {
      row = r;
      frame = f;
    };
    return { unused, put, at };
  }
  function placement(m, byte, rowOf, flush = false, minEndAddress) {
    const spans = /* @__PURE__ */ new Map();
    const gaps2 = [];
    const gap = flush ? 0 : GAP;
    const { unused, put, at } = placer(byte, spans, gaps2);
    let row = 0;
    let width = 0;
    let x = 0;
    let address = null;
    for (const item of m.tops) {
      const r = (rowOf == null ? void 0 : rowOf.get(item.name)) ?? 0;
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
    if (flush && minEndAddress !== void 0 && address !== null && minEndAddress > address) {
      x += unused(x, minEndAddress - address);
      width = Math.max(width, x);
    }
    return { spans, gaps: gaps2, width, frames: /* @__PURE__ */ new Map() };
  }
  const depths = (m) => {
    var _a;
    const out = [];
    for (const frame of m.frames) (out[_a = frame.depth] ?? (out[_a] = [])).push(frame);
    return out;
  };
  const frameOfName = (item) => {
    const at = item.name.indexOf("@");
    return at < 0 ? "main" : item.name.slice(at + 1).split(".")[0];
  };
  const frameMinWidth = (fn) => (fn.length + 2) * 15 * CHAR + 2 * STACK.side;
  function framePlacement(m, byte, rowOfDepth) {
    const spans = /* @__PURE__ */ new Map();
    const gaps2 = [];
    const frames2 = /* @__PURE__ */ new Map();
    const { unused, put, at } = placer(byte, spans, gaps2);
    const item = new Map(m.tops.map((top) => [top.name, top]));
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
        let address = null;
        for (const name of frame.names) {
          const top = item.get(name);
          if (address !== null) fx += unused(fx, top.address - address) + GAP;
          fx += put(top, fx);
          address = top.address + top.size;
        }
        w = Math.max(w, frameMinWidth(frame.fn), fx + STACK.side - x);
      }
      for (const frame of level) frames2.set(frame.id, { x, w, row: r });
      x += w;
      width = Math.max(width, x);
    });
    return { spans, gaps: gaps2, width, frames: frames2 };
  }
  function typeTargets(m, g) {
    const names = Object.keys(m.types);
    if (!names.length) return [];
    const word = new RegExp(`\\b(${names.join("|")})\\b`, "g");
    const targets = [];
    m.source.forEach((source, i) => {
      for (const match of source.matchAll(word)) {
        const idx = match.index ?? 0;
        const row = g.codeRows[i].find((row2) => row2.start <= idx && idx < row2.end);
        if (!row) continue;
        targets.push({
          type: match[1],
          underline: true,
          x: g.code.x + CODE_GUTTER + (row.indent + idx - row.start) * CODE_CHAR,
          y: row.y - CODE_SIZE * 0.85,
          w: match[1].length * CODE_CHAR,
          h: CODE_SIZE * 1.2
        });
      }
    });
    for (const s of [...g.groups].reverse()) {
      if (m.types[s.type]) targets.push({ type: s.type, group: s.name, ...frameOf(s) });
    }
    return targets;
  }
  function labelSize(boxes, label, size, apart = () => "") {
    const sorted = [...boxes].sort((a, b) => apart(a).localeCompare(apart(b)) || a.y - b.y || a.x - b.x);
    let current = size;
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      if (a.y !== b.y || apart(a) !== apart(b)) continue;
      const room = b.x + b.w / 2 - (a.x + a.w / 2) - 8;
      const half = (label(a).length + label(b).length) * CHAR / 2;
      if (half * current > room) current = room / half;
    }
    return current;
  }
  const COLUMN_GAP = 56;
  const LEAST_CODE_LINES = 6;
  function shownCodeHeight(stacked, viewport, options, codeH, lines, columnH, codeW, columnW) {
    if (!options.codeScroll || !options.maxStageHeight || viewport <= 0) return codeH;
    const width = stacked ? MARGIN + Math.max(codeW, columnW) + STACK_TETHER_WIDTH + MARGIN : MARGIN + codeW + COLUMN_GAP + columnW + MARGIN;
    const budget = options.maxStageHeight / Math.min(options.maxScale ?? 1, viewport / width);
    const room = stacked ? budget - columnH - 16 - 2 * MARGIN : Math.max(columnH, budget - 2 * MARGIN);
    const least = Math.min(codeH, codeH / Math.max(1, lines) * LEAST_CODE_LINES);
    return codeH > room + 1 ? Math.max(least, room) : codeH;
  }
  const STACK_TETHER_WIDTH = 30;
  const FLUSH_BASE_BYTE = 84;
  const FLUSH_MAX_BYTE = 170;
  const NARROW_STACK_BELOW = 580;
  function drawnScale(g, viewport, options) {
    const byHeight = options.maxStageHeight ? options.maxStageHeight / g.height : Infinity;
    return Math.min(options.maxScale ?? 1, viewport / g.width, byHeight);
  }
  const SQUEEZE_STEP = 0.05;
  const SQUEEZE_GAIN = 1.05;
  function targetCodePx(stacked, viewport, options) {
    const narrowStacked = stacked && (options.expandStackedCells ?? (viewport > 0 && viewport < NARROW_STACK_BELOW));
    return options.targetCodePx ?? (narrowStacked ? 15 : stacked ? 14 : 13);
  }
  function geometry(m, P, stacked, viewport, options = {}) {
    const { squeezed, ...rest } = options;
    const at = (squeeze) => ({
      ...wrapped(m, P, stacked, viewport, squeezed ? { ...rest, ...squeezed.options(squeeze) } : rest),
      squeeze
    });
    const plain = at(1);
    if (!squeezed || viewport <= 0) return plain;
    const plainScale = drawnScale(plain, viewport, rest);
    if (plainScale >= targetCodePx(stacked, viewport, rest) / CODE_SIZE) return plain;
    let best = { g: plain, scale: plainScale, score: plainScale * plainScale };
    for (let squeeze = 1 - SQUEEZE_STEP; squeeze >= squeezed.min - 1e-9; squeeze -= SQUEEZE_STEP) {
      const g = at(Math.round(squeeze * 100) / 100);
      const scale = drawnScale(g, viewport, rest);
      const score = scale * scale * g.squeeze;
      if (score > best.score) best = { g, scale, score };
    }
    return best.scale >= plainScale * SQUEEZE_GAIN ? best.g : plain;
  }
  function wrapped(m, P, stacked, viewport, options) {
    if (options.codeFloorPx !== void 0 && options.maxStageHeight && viewport > 0) {
      return leastWrapped(m, P, stacked, viewport, options, options.codeFloorPx);
    }
    let best = arrange(m, P, stacked, viewport, options);
    if (!options.maxStageHeight || viewport <= 0) return best;
    let bestScale = drawnScale(best, viewport, options);
    const longest = (g) => Math.max(...g.codeRows.map((rows) => rows.length));
    const lengths = [...new Set(m.source.map((line) => line.length))].sort((a, b) => a - b);
    for (const length of lengths) {
      if (longest(best) === 1) break;
      const candidate = arrange(m, P, stacked, viewport, { ...options, codeBudget: budgetForColumns(length) });
      const scale = drawnScale(candidate, viewport, options);
      if (scale >= bestScale * 0.99 && candidate.codeRows.flat().length < best.codeRows.flat().length) {
        best = candidate;
        bestScale = Math.max(bestScale, scale);
      }
    }
    return best;
  }
  function leastWrapped(m, P, stacked, viewport, options, floorPx) {
    const lengths = [...new Set(m.source.map((line) => line.length))].sort((a, b) => b - a);
    const frameRows = m.frames.length > 0 && !stacked ? [false, true] : [false];
    const candidates = [];
    for (const rows of frameRows) {
      candidates.push(arrange(m, P, stacked, viewport, { ...options, frameRows: rows }));
      for (const length of lengths) {
        candidates.push(arrange(m, P, stacked, viewport, { ...options, frameRows: rows, codeBudget: budgetForColumns(length) }));
      }
    }
    const scored = candidates.map((g) => ({
      g,
      scale: drawnScale(g, viewport, options),
      wraps: g.codeRows.flat().length - g.codeRows.length
    }));
    const readable = scored.filter((c) => c.scale * CODE_SIZE >= floorPx);
    const pool = readable.length ? readable : scored;
    pool.sort((a, b) => a.wraps - b.wraps || b.scale - a.scale);
    return pool[0].g;
  }
  function arrange(m, P, stacked, viewport, options) {
    const baseCellH = options.cellHeight ?? CELL;
    const extraPaneHeight = options.extraPaneHeight ?? 0;
    const extraMemBottom = options.extraMemBottom ?? 0;
    const flush = Boolean(options.flush);
    const minEndAddress = flush ? options.minEndAddress : void 0;
    if (flush && m.groups.length > 0) {
      throw new Error("flush byte layout does not support struct or array groups");
    }
    const gap = flush ? 0 : GAP;
    const minByteWidth = options.minByteWidth ?? 0;
    const isStruct = (c) => Boolean(c.fields);
    const lineHeight = options.codeLineHeight !== void 0 ? Math.max(36, Math.min(LINE, options.codeLineHeight)) : LINE;
    const unwrapped = codeLayout(m.source, Infinity, lineHeight);
    const narrowStacked = stacked && (options.expandStackedCells ?? (viewport > 0 && viewport < NARROW_STACK_BELOW));
    const targetCodeSize = targetCodePx(stacked, viewport, options);
    const canvasBudget = viewport > 0 ? viewport * CODE_SIZE / targetCodeSize : Infinity;
    const effectiveMaxScale = options.maxScale;
    const stackedColumnCap = stacked && viewport > 0 && effectiveMaxScale ? Math.max(0, viewport / effectiveMaxScale - 2 * MARGIN - STACK_TETHER_WIDTH) : 0;
    const minStackedColumnW = stacked && options.minWidth !== void 0 && options.minWidth > 0 ? Math.max(0, options.minWidth - 2 * MARGIN - STACK_TETHER_WIDTH) : 0;
    const codeByColumns = /* @__PURE__ */ new Map();
    const fitCode = (budget) => {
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
    const besideCode = stacked || !Number.isFinite(canvasBudget) ? 0 : canvasBudget - unwrapped.width - COLUMN_GAP - 2 * MARGIN;
    const widest = flush ? Math.max(minByteWidth, narrowStacked ? FLUSH_MAX_BYTE : FLUSH_BASE_BYTE) : Math.max(
      minByteWidth,
      narrowStacked || m.leaves.some((leaf) => leaf.size < 4) ? NARROW_BYTE : MAX_BYTE
    );
    const rise = m.rise;
    const structs = m.groups.length > 0;
    const paneChars = Math.max(...m.steps.map((step) => step.pane.length));
    const finalStdout = m.steps[m.steps.length - 1].stdout;
    const framed = m.frames.length > 0;
    const levels = framed ? depths(m) : [];
    const indexOf = new Map(m.tops.map((top, i) => [top.name, i]));
    const units = framed ? levels.map((level2) => level2.flatMap((frame) => frame.names.map((name) => indexOf.get(name)))) : m.tops.map((_, i) => [i]);
    const frameTop = framed ? STACK.header + 6 : 0;
    const frameBottom = framed ? STACK.bottom : 0;
    const deepest = Math.max(0, ...m.steps.map((step) => {
      var _a;
      return ((_a = step.stack) == null ? void 0 : _a.length) ?? 0;
    }));
    const stackH = deepest * (SUSPENDED.h + SUSPENDED.gap);
    const outputLines = finalStdout ? finalStdout.replace(/\n$/, "").split("\n") : [];
    const outputChars = Math.max(0, ...outputLines.map((line) => line.length));
    const canWrap = !stacked && !options.skipWrap && !flush && units.length > 1 && !m.typed && m.references.length === 0 && m.steps.every((step) => Object.keys(step.targets).length === 0);
    const pitch = (structs ? baseCellH + FRAME.bottom + 32 : baseCellH + 34) + rise * RISE.bottom + (structs ? FRAME.top : 0) + 30 + rise * RISE.top + // Frames on separate rows keep apart.
    (framed ? frameTop + frameBottom + 18 : 0);
    const flushRowBounds = (rows2) => rows2.map((row, r) => {
      const items = row.map((i) => m.tops[i]);
      const start = items[0].address;
      const lastEnd = items[items.length - 1].address + items[items.length - 1].size;
      const nextStart = r + 1 < rows2.length ? m.tops[rows2[r + 1][0]].address : void 0;
      const end = nextStart !== void 0 ? Math.max(lastEnd, nextStart) : minEndAddress !== void 0 ? Math.max(lastEnd, minEndAddress) : lastEnd;
      return { start, end };
    });
    const plan = (unitRows) => {
      const rows2 = unitRows.map((row) => row.flatMap((u) => units[u]));
      const rowOf2 = /* @__PURE__ */ new Map();
      rows2.forEach((row, r) => row.forEach((i) => rowOf2.set(m.tops[i].name, r)));
      const rowOfDepth = [];
      unitRows.forEach((row, r) => row.forEach((u) => rowOfDepth[u] = r));
      const place = (byte2) => framed ? framePlacement(m, byte2, rowOfDepth) : placement(m, byte2, rowOf2, flush, minEndAddress);
      const bounds = flush ? flushRowBounds(rows2) : null;
      const framedByteFor = (budget) => {
        const fits = (byte2) => framePlacement(m, byte2, rowOfDepth).width <= budget;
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
      const byteFor = (budget) => framed ? framedByteFor(budget) : Math.max(
        minByteWidth,
        Math.min(
          widest,
          ...rows2.map((row, r) => {
            const items = row.map((i) => m.tops[i]);
            const bytes = bounds ? bounds[r].end - bounds[r].start : (() => {
              const lastEnd = items[items.length - 1].address + items[items.length - 1].size;
              const spanEnd = minEndAddress !== void 0 ? Math.max(lastEnd, minEndAddress) : lastEnd;
              return spanEnd - items[0].address;
            })();
            const nested = m.groups.filter((s) => s.parent && rowOf2.get(s.top) === rowOf2.get(items[0].name));
            return Math.max(1, (budget - gap * (items.length - 1) - 2 * NEST * nested.length) / bytes);
          })
        )
      );
      const natural = place(byteFor(MEMORY_WIDTH)).width;
      const paneRoom = Math.max(360, natural + 48, minStackedColumnW);
      const paneSize = Math.max(
        PANE_MIN,
        Math.min(PANE_MAX, Math.floor((paneRoom - 48) / (paneChars * CHAR)))
      );
      const paneChar = paneSize * CHAR;
      const labelExtent2 = paneLabelExtent(m, paneChar);
      const others = Math.max(
        360,
        options.minColumnWidth ?? 0,
        minStackedColumnW,
        paneChars * paneChar + 48,
        labelExtent2.right + 24 - PANE_LABEL_LEFT,
        (P.outputLabel.length + 1) * 26 * CHAR + outputChars * paneChar + 48,
        stacked ? initialCode.width : 0
      );
      const memBudget = stacked ? Math.max(MEMORY_WIDTH, others - 48, stackedColumnCap - 48) : Math.max(MEMORY_WIDTH, others - 48, besideCode - 48);
      const byte = byteFor(memBudget);
      const placed2 = place(byte);
      const columnW2 = Math.max(others, placed2.width + 48);
      const codeBudget = options.codeBudget !== void 0 ? options.codeBudget : stacked ? Math.max(columnW2, stackedCodeBudget) : canvasBudget - (columnW2 + COLUMN_GAP + 2 * MARGIN);
      const code22 = fitCode(codeBudget);
      const width2 = code22.width + COLUMN_GAP + columnW2;
      return { rows: rows2, rowOf: rowOf2, rowOfDepth, code: code22, paneSize, paneChar, byte, labelExtent: labelExtent2, placed: placed2, columnW: columnW2, width: width2, cell: byte / width2 };
    };
    const partitions = (n, count) => {
      if (count === 1) return [[Array.from({ length: n }, (_, i) => i)]];
      const out2 = [];
      const cut = (from, left, acc) => {
        if (left === 1) {
          out2.push([...acc, Array.from({ length: n - from }, (_, i) => from + i)]);
          return;
        }
        for (let to = from + 1; to <= n - left + 1; to++) {
          cut(to, left - 1, [...acc, Array.from({ length: to - from }, (_, i) => from + i)]);
        }
      };
      cut(0, count, []);
      return out2;
    };
    const single = plan(partitions(units.length, 1)[0]);
    const baseH = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + pitch + 132;
    const limit = Math.max(single.code.height, baseH) * WRAP_HEIGHT_FACTOR;
    let chosen = single;
    const horizontalFits = framed && !options.frameRows && single.byte >= widest * 0.8 && (!Number.isFinite(canvasBudget) || single.width + 2 * MARGIN <= canvasBudget + 1);
    for (let count = 2; canWrap && !horizontalFits && count <= Math.min(3, units.length); count++) {
      if (baseH + (count - 1) * pitch > limit) break;
      for (const rows2 of partitions(units.length, count)) {
        const candidate = plan(rows2);
        if (candidate.width <= single.width + 1 && candidate.cell > chosen.cell * 1.1) chosen = candidate;
      }
    }
    if (framed && options.frameRows && units.length > 1) chosen = plan(units.map((_, u) => [u]));
    if (flush && stacked && !options.skipWrap && m.tops.length > 1) {
      const singleSpan = flushRowBounds(single.rows)[0];
      const totalBytes = singleSpan.end - singleSpan.start;
      const wrapAbove = options.wrapFlushAbove ?? (narrowStacked ? 10 : Infinity);
      const singleStackedW = MARGIN + Math.max(single.code.width, single.columnW) + STACK_TETHER_WIDTH + MARGIN;
      const singleScale = viewport > 0 ? Math.min(effectiveMaxScale ?? 1, viewport / singleStackedW) : effectiveMaxScale ?? 0.6;
      const singleBytePx = single.byte * singleScale;
      const minBytePx = options.minBytePx ?? 26;
      if (totalBytes > wrapAbove || viewport > 0 && singleBytePx < minBytePx) {
        const counts = totalBytes > 24 && m.tops.length >= 3 ? [3, 2] : [2];
        let bestCandidate = null;
        let bestScore = Infinity;
        for (const rowCount of counts) {
          let bestRows = null;
          let bestMax = Infinity;
          let bestSpread = Infinity;
          for (const rows2 of partitions(m.tops.length, rowCount)) {
            const lens = flushRowBounds(rows2).map((b) => b.end - b.start);
            const maxRowBytes = Math.max(...lens);
            const spread = maxRowBytes - Math.min(...lens);
            if (maxRowBytes < bestMax || maxRowBytes === bestMax && spread < bestSpread) {
              bestMax = maxRowBytes;
              bestSpread = spread;
              bestRows = rows2;
            }
          }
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
    const cellH = narrowStacked && flush && options.maxCellHeight && options.maxCellHeight > baseCellH ? Math.min(
      options.maxCellHeight,
      Math.max(baseCellH, Math.round(baseCellH + (chosen.byte - FLUSH_BASE_BYTE) * 0.25))
    ) : narrowStacked && !flush ? Math.min(88, Math.max(76, Math.round(baseCellH + Math.max(0, chosen.byte - 20) * 0.85))) : baseCellH;
    const placeBox = (memX2, memY2, c, rowOffset) => {
      const span = placed.spans.get(c.name);
      return {
        ...c,
        x: memX2 + span[0],
        y: memY2 + rowOffset(c.name),
        w: span[1],
        h: cellH,
        color: "",
        fieldColor: null
      };
    };
    const probeRowY = (name) => (rowOf.get(name.split(".")[0]) ?? 0) * pitch;
    const probeLeaves = m.leaves.map((l) => placeBox(0, 0, l, probeRowY));
    const probeGroups = m.groups.map((s) => placeBox(0, 0, s, probeRowY));
    const probe = {
      memY: 0,
      rise,
      leaves: probeLeaves,
      isStruct,
      box: (name) => probeGroups.find((s) => s.name === name) || probeLeaves.find((l) => l.name === name)
    };
    let level = -1;
    const sameRowMaxLevel = /* @__PURE__ */ new Map();
    let maxCrossLinks = 0;
    const maxCrossToRow = /* @__PURE__ */ new Map();
    const maxCrossUpFromRow = /* @__PURE__ */ new Map();
    for (const step of m.steps) {
      let stepCross = 0;
      const stepTo = /* @__PURE__ */ new Map();
      const stepUpFrom = /* @__PURE__ */ new Map();
      for (const l of links(probe, step)) {
        level = Math.max(level, l.level);
        const fromRow = rowOf.get(l.from.name.split(".")[0]) ?? 0;
        const toRow = rowOf.get(l.to.name.split(".")[0]) ?? 0;
        if (fromRow === toRow) {
          sameRowMaxLevel.set(fromRow, Math.max(sameRowMaxLevel.get(fromRow) ?? -1, l.level));
        } else {
          stepCross++;
          stepTo.set(toRow, (stepTo.get(toRow) ?? 0) + 1);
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
    const flushRowOverhead = (r, sameBase) => {
      const same = sameRowMaxLevel.get(r) ?? -1;
      const sameRoom = same >= 0 ? sameBase + same * 30 : 0;
      const toRoom = (maxCrossToRow.get(r) ?? 0) > 0 ? 58 + Math.max(0, maxCrossLinks - 1) * 18 : 0;
      const upFromRoom = (maxCrossUpFromRow.get(r) ?? 0) > 0 ? 44 + Math.max(0, maxCrossLinks - 1) * 14 : 0;
      return Math.max(sameRoom, toRoom, upFromRoom);
    };
    const baseRoom = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + frameTop;
    let room;
    if (flush && extraRows > 0) {
      room = Math.max(baseRoom, flushRowOverhead(0, 88));
    } else if (flush && level >= 0) {
      room = Math.max(baseRoom, 88 + level * 30);
    } else {
      room = level >= 0 ? FRAME.top + 84 + level * 40 + 10 + rise * RISE.top : baseRoom;
    }
    const tagged = tagRows(m, probe.box);
    const typeRow = typeRows(m, probe.box, rowOf);
    const labelHeight = m.typed ? LABEL.rise + Math.max(0, labelExtent.rows - 1) * LABEL.row : 0;
    const labelRise = m.typed ? labelHeight + 6 : 0;
    const named = (structs ? cellH + FRAME.bottom + 32 : cellH + 34) + rise * RISE.bottom + tagged.height;
    const rowExtraBottom = (r) => {
      if (flush && options.extraRowBottom && flushBounds && flushBounds[r]) {
        return options.extraRowBottom(flushBounds[r].start, flushBounds[r].end);
      }
      return extraMemBottom;
    };
    const rowFoot = (r) => named + (typeRow.rowHeights.get(r) ?? 0) + rowExtraBottom(r) + frameBottom;
    const rowOffsets = [0];
    for (let r = 1; r <= extraRows; r++) {
      if (flush) {
        const baseGap = rowExtraBottom(r - 1) > 0 ? 32 : 34;
        rowOffsets.push(rowOffsets[r - 1] + rowFoot(r - 1) + Math.max(baseGap, flushRowOverhead(r, 86)));
      } else {
        rowOffsets.push(r * pitch);
      }
    }
    const rowY = (name) => rowOffsets[rowOf.get(name.split(".")[0]) ?? 0] ?? 0;
    const lastExtraBottom = rowExtraBottom(extraRows);
    const paneGap = stacked ? lastExtraBottom > 0 ? 16 : flush ? 22 : stackH > 0 ? 22 : 28 : 56;
    const paneTop = room + rowOffsets[extraRows] + rowFoot(extraRows) + paneGap + stackH;
    const paneH = 76 + labelRise + extraPaneHeight;
    const paneFoot = options.paneFoot ?? 0;
    const outputTop = paneTop + paneH + paneFoot + (stacked ? 46 : 60);
    const columnH = outputLines.length ? outputTop + (outputLines.length - 1) * 36 + 14 : paneTop + paneH + paneFoot;
    const codeH = shownCodeHeight(stacked, viewport, options, fullCodeH, rows.length, columnH, codeW, columnW);
    const codeX2 = MARGIN;
    let codeY;
    let columnX;
    let columnY;
    let width;
    let height;
    const minMemLeft = stacked && flush && extraRows > 0 && maxCrossLinks > 0 ? 36 + Math.max(0, maxCrossLinks - 1) * 14 : 0;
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
      columnX = codeX2 + codeW + COLUMN_GAP;
      columnY = MARGIN + (content - columnH) / 2;
      width = columnX + columnW + MARGIN;
      height = MARGIN + content + MARGIN;
    }
    const memX = stacked ? round(Math.max(minMemLeft, columnX + 24 + Math.max(0, (columnW - 48 - placed.width) / 2))) : columnX + 24;
    const memY = columnY + room;
    const pane2 = { x: columnX, y: columnY + paneTop, w: columnW, h: paneH };
    const tx = columnX + 24;
    const ty = pane2.y + 38 + 11 + labelHeight;
    const below = pane2.y - paneGap;
    const out = [columnX + 24, columnY + outputTop];
    const code2 = { x: codeX2, y: codeY, w: codeW, h: codeH };
    const firstCodeY = code2.y + (lineHeight < LINE ? Math.round(50 - (LINE - lineHeight) * 0.4) : 50);
    const codeRows = placeCodeRows(rows, firstCodeY, lineHeight);
    const lineY = (i) => codeRows[i][0].y;
    const gaps2 = placed.gaps.map(
      ([x, w, row, frame]) => frame === void 0 ? [memX + x, w, memY + (rowOffsets[row] ?? row * pitch)] : [memX + x, w, memY + (rowOffsets[row] ?? row * pitch), frame]
    );
    const frameAbove = (structs ? FRAME.top : 0) + 30 + rise * RISE.top + frameTop;
    const frames2 = m.frames.map((frame) => {
      const at = placed.frames.get(frame.id);
      const y = memY + (rowOffsets[at.row] ?? 0) - frameAbove;
      const h = frameAbove + named + frameBottom;
      const placedFrame = { id: frame.id, fn: frame.fn, depth: frame.depth, x: memX + at.x, y, w: at.w, h };
      if (frame.depth > 0) {
        const sx = memX + at.x - (STACK.between + STACK.sliver) / 2;
        placedFrame.sliver = { x: sx, y: y + STACK.header, w: STACK.sliver, h: h - STACK.header };
      }
      return placedFrame;
    });
    const suspended = Array.from({ length: deepest }, (_, k) => ({
      x: columnX,
      y: columnY + paneTop - stackH + k * (SUSPENDED.h + SUSPENDED.gap),
      w: columnW * 0.86,
      h: SUSPENDED.h
    }));
    const colour2 = (list, i, count) => list[i % count];
    const leaves = m.leaves.map((l) => ({
      ...placeBox(memX, memY, l, rowY),
      color: colour2(P.vars, l.color, VARIABLE_COLOURS),
      fieldColor: l.group ? colour2(P.fields, l.fieldColor ?? 0, FIELD_COLOURS) : null
    }));
    const groups = m.groups.map((s) => ({
      ...placeBox(memX, memY, s, rowY),
      color: colour2(P.vars, s.color, VARIABLE_COLOURS),
      fieldColor: s.parent ? colour2(P.fields, s.fieldColor ?? 0, FIELD_COLOURS) : null,
      drop: tagged.drop.get(s.name)
    }));
    const flushRows = flushBounds ? flushBounds.map((b, r) => ({
      startAddress: b.start,
      endAddress: b.end,
      y: memY + (rowOffsets[r] ?? 0)
    })) : [];
    const box = (name) => groups.find((s) => s.name === name) || leaves.find((l) => l.name === name);
    const cellsOf = (name) => leaves.filter((l) => l.name === name || l.name.startsWith(name + "."));
    const tags2 = tagged.tags.map((t) => {
      const item = box(t.target);
      let nameY;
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
        color: colour2(P.vars, t.color, VARIABLE_COLOURS)
      };
    });
    const owner = (token) => groups.find((s) => s.name === token) || leaves.find((l) => !l.group && l.name === token) || tags2.find((t) => t.name === token);
    const field = (token) => leaves.find((l) => l.group && l.label === token) || groups.find((s) => s.parent && s.label === token);
    const g = {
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
      code: code2,
      memX,
      memY,
      pane: pane2,
      tx,
      ty,
      below,
      out,
      lineY,
      codeRows,
      gaps: gaps2,
      frames: frames2,
      suspended,
      leaves,
      groups,
      box,
      cellsOf,
      tags: tags2,
      owner,
      field,
      typeTargets: [],
      codeView: codeH < fullCodeH ? { h: codeH, contentH: fullCodeH, maxScroll: fullCodeH - codeH } : null,
      typeLabels: typeRow.labels.map(({ row, ...label }) => ({
        ...label,
        cx: label.cx + memX,
        top: memY + rowY(label.name) + named + 8 + row * LABEL.row
      })),
      nameSize: labelSize(
        [...groups.filter((s) => !s.parent), ...leaves.filter((l) => !l.group)],
        (c) => c.label,
        26,
        frameOfName
      ),
      fieldSize: labelSize(
        leaves.filter((l) => l.group),
        (c) => c.label,
        20,
        frameOfName
      )
    };
    g.typeTargets = typeTargets(m, g);
    return g;
  }
  function inContext(step, span) {
    return Boolean(step.expr) && (span[1] <= step.expr[0] || span[0] >= step.expr[1]);
  }
  function previousLine(c) {
    return c.animate && c.prev !== null && c.prev.line !== c.step.line ? c.prev.line : null;
  }
  function weakMemo(compute) {
    const cache = /* @__PURE__ */ new WeakMap();
    return (key) => {
      let value = cache.get(key);
      if (value === void 0) {
        value = compute(key);
        cache.set(key, value);
      }
      return value;
    };
  }
  function dim(c, name, markup) {
    const { focus } = c;
    const on = focus.now.has(name);
    const was = focus.before.has(name);
    const begin = focus.begin.get(name) ?? 0;
    if (on === was) return on ? markup : `<g opacity="${DIM}">${markup}</g>`;
    const from = was ? 1 : DIM;
    return `<g opacity="${from}">` + animateValue({ attributeName: "opacity", from, to: on ? 1 : DIM, dur: 0.35, begin }) + `${markup}</g>`;
  }
  const typeColour = (c, type) => c.P.types[c.m.typeColours.get(type) ?? 0];
  const labelInk = (c, color) => c.P.typeLabel === "fill" ? { ink: c.P.bg, under: color } : { ink: color, under: c.P.pane };
  const pointeeOf = (type) => type.replace(/\s*\*$/, "");
  let clips = 0;
  function pointeeHighlight(c, cx, top, type, size, color, begin) {
    const { P } = c;
    const { ink, under } = labelInk(c, color);
    const left = cx - type.length * size * CHAR / 2;
    const w = pointeeOf(type).length * size * CHAR;
    const pad = size * 0.2;
    const [y, h] = [top - pad, size + 7 + 2 * pad];
    const id = `cv-pointee-${clips++}`;
    const letters = (fill, halo, weight) => bold(text(cx, top + size + 1, type, size, fill, "middle"), halo, size, weight);
    const box = (x, width) => `x="${round(x)}" y="${round(y)}" height="${round(h)}" width="${round(width)}"`;
    const rest = type.length * size * CHAR - w + pad;
    return `<clipPath id="${id}-rest"><rect ${box(left + w, rest)}/></clipPath><g opacity="0" clip-path="url(#${id}-rest)">${fade(0, 1, 0.2, begin + T.sweep)}${letters(mix(ink, under, 0.5), under, 400)}</g><clipPath id="${id}">${swept(left - pad, y, w + pad, h, "", begin, T.sweep)}</clipPath>` + pulseAbout(
      left + w / 2,
      top + (size + 7) / 2,
      `<g clip-path="url(#${id})">${letters(P.pointee, P.pointeeHalo)}</g>`,
      begin + T.sweep - 0.1
    );
  }
  function typeLabel(c, cx, top, type, size, color) {
    const w = typeLabelWidth(type, size);
    const h = size + 7;
    const label = (fill) => text(cx, top + size + 1, type, size, fill, "middle");
    return c.P.typeLabel === "fill" ? rect(cx - w / 2, top, w, h, color, "none", h / 2) + label(c.P.bg) : rect(cx - w / 2, top, w, h, "none", color, h / 2, 1.5) + label(color);
  }
  function structFrame(c, s, on, arrayGroup) {
    const { g, P } = c;
    const f = frameOf(s);
    const color = on ? arrayGroup ? s.color : s.fieldColor || s.color : null;
    return dim(
      c,
      // A nested struct's frame dims on its own, the outermost with its variable.
      s.parent ? s.name : s.top,
      rect(f.x, f.y, f.w, f.h, "none", color || P.deadStroke, 6, FRAME.stroke) + (s.parent ? text(
        s.x + s.w / 2,
        f.y + f.h + 24,
        s.label,
        Math.min(g.fieldSize, 22),
        color || P.grey,
        "middle"
      ) : text(s.x + s.w / 2, f.y + f.h + 32, s.label, g.nameSize, color || P.grey, "middle"))
    );
  }
  const ADDRESS_LABEL = 17;
  function outline(c, box, color) {
    if (c.g.isStruct(box)) {
      const f = frameOf(box);
      return rect(f.x + 3, f.y + 3, f.w - 6, f.h - 6, "none", color, 8, 3);
    }
    return rect(box.x + 4.5, box.y + 4.5, box.w - 9, box.h - 9, "none", color, 0, 3);
  }
  function tags(c, at) {
    const { g, P, step, op } = c;
    const bound = step.refs || {};
    let out = "";
    for (const t of g.tags) {
      if (!bound[t.name]) continue;
      const h = t.style.size + 10;
      const x = t.cx - t.w / 2;
      const y = t.y - t.style.size + 1;
      const middle = y + h / 2;
      let markup = rect(x, y, t.w, h, P.panel, t.color, h / 2, 2);
      if (op && op.kind === "alias" && op.name === t.name) {
        markup += `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.5, at)}${rect(x, y, t.w, h, t.color, "none", h / 2)}</g>`;
      }
      markup += text(t.cx, t.y, t.name, t.style.size, t.color, "middle");
      if (op && op.kind === "bind" && op.name === t.name) {
        markup = `<g opacity="0">${show(at)}${pulseAbout(t.cx, middle, markup, at - 0.05)}</g>`;
      }
      out += dim(c, t.name, markup);
    }
    return out;
  }
  function gaps(c, height) {
    return c.g.gaps.map(
      ([x, w, y]) => `<rect x="${round(x + 3)}" y="${y + 3}" width="${round(w - 6)}" height="${height - 6}" fill="none" stroke="${c.P.gapStroke}" stroke-dasharray="5 5"/>`
    ).join("");
  }
  function memory$1(c) {
    var _a;
    const { g, P, step, prev, op } = c;
    const values = fills(op) && prev ? prev.values : step.values;
    const at = op ? arrival(op) : 0;
    const writing = new Set(fills(op) ? g.cellsOf(op.name).map((l) => l.name) : []);
    const live = (l) => values[l.name] != null || writing.has(l.name);
    let out = "";
    out += gaps(c, ((_a = g.leaves[0]) == null ? void 0 : _a.h) ?? CELL);
    const arrays = new Set(g.groups.filter((s) => arrayType(s.type ?? "")).map((s) => s.name));
    const inArray = (name) => [...arrays].some((a) => name.startsWith(a + "."));
    const startsAt = (target, cell) => {
      var _a2;
      return target === cell.name || cell.name.startsWith(target + ".") && ((_a2 = g.box(target)) == null ? void 0 : _a2.address) === cell.address;
    };
    const pointed = (shown, cell) => Boolean(shown && Object.values(shown.targets).some((t) => startsAt(t, cell)));
    const taking = (i, cell) => {
      if (i < 0) return false;
      return statementSteps(c.m.steps, i).some((j) => {
        const o = c.m.steps[j].op;
        return j <= i && (o == null ? void 0 : o.kind) === "addr" && startsAt(o.name, cell);
      });
    };
    const startsVariable = (cell) => {
      var _a2;
      return ((_a2 = g.box(cell.name.split(".")[0])) == null ? void 0 : _a2.address) === cell.address;
    };
    const addressLabel = (cell, on) => addressText(labelCentre(cell)[0], cell.y - 12, cell.address, ADDRESS_LABEL, on ? P.muted : P.grey);
    const addressOf = (cell, on) => {
      const label = addressLabel(cell, on);
      if (startsVariable(cell)) return label;
      const now = pointed(step, cell) || taking(c.index, cell);
      const before = c.animate ? pointed(prev, cell) || taking(c.index - 1, cell) : now;
      if (now && before) return label;
      const appear = (op == null ? void 0 : op.kind) === "addr" ? landing(op) : at;
      if (now) return `<g opacity="0">${fade(0, 1, 0.3, appear)}${label}</g>`;
      if (before) return `<g>${fade(1, 0, 0.3, at)}${label}</g>`;
      return "";
    };
    for (const s of g.groups) {
      const on = g.cellsOf(s.name).some(live);
      const arrayGroup = arrays.has(s.name) || s.label.startsWith("[");
      out += structFrame(c, s, on, arrayGroup);
    }
    if (op && op.kind === "addr") {
      const cell = g.cellsOf(op.name)[0];
      const [lx, ly] = labelCentre(cell);
      out += `<g opacity="0">${fade(0, 1, 0.15, landing(op))}${fade(1, 0, 0.2, at + 0.1)}` + rect(lx - labelWidth$1(cell) / 2 - 5, ly - 13, labelWidth$1(cell) + 10, 24, P.readFill, P.read, 5, 2) + "</g>";
    }
    for (const cell of g.leaves) {
      const on = live(cell);
      const changing = writing.has(cell.name);
      const element = cell.label.startsWith("[") && inArray(cell.name);
      const color = element ? cell.color : cell.fieldColor || cell.color;
      let markup = inArray(cell.name) ? addressOf(cell, on) : addressLabel(cell, on);
      markup += text(
        cell.x + cell.w / 2,
        cell.y + cell.h + (cell.group ? 28 : 34),
        cell.label,
        cell.group ? g.fieldSize : g.nameSize,
        on ? color : P.grey,
        "middle"
      );
      markup += rect(cell.x, cell.y, cell.w, cell.h, on ? P.panel : P.deadFill, "none", 0);
      const border = rect(cell.x + 1.5, cell.y + 1.5, cell.w - 3, cell.h - 3, "none", on ? color : P.deadStroke, 0, 3);
      markup += cell.ref ? border.replace("/>", ' stroke-dasharray="7 5"/>') : border;
      if (on) {
        const shown = (value) => {
          const display = typeof value === "number" ? displayNumber(value, cell.floating ? cell.size : null) : String(value);
          const length = display.length;
          const maxSize = Math.max(30, Math.round(cell.h * 0.44));
          const size = Math.min(maxSize, (cell.w - Math.min(12, cell.w / 5)) / (length * CHAR));
          const ink = value === "?" ? P.grey : P.fg;
          return cell.kind === "ptr" ? addressText(0, size / 3 + 1, display, round(size), ink, cell.w - 10) : text(0, size / 3 + 1, display, round(size), ink, "middle");
        };
        markup += `<g transform="translate(${round(cell.x + cell.w / 2)} ${cell.y + cell.h / 2})"><g>` + (changing ? pulse(at - 0.2) : "");
        const before = prev ? prev.values[cell.name] : null;
        const after = step.values[cell.name];
        if (changing && !Object.is(before, after)) {
          markup += swapAt(at, before != null ? shown(before) : "", shown(after));
        } else {
          markup += shown(changing ? after : values[cell.name]);
        }
        markup += "</g></g>";
      }
      out += dim(c, cell.name, markup);
    }
    if (walks(op)) out += chainHighlight(c, fills(op) ? P.write : P.read, walkOf(op), at);
    if (op && op.kind === "deref") {
      const lit = op.via ? at - 0.15 : 0.15;
      out += `<g opacity="0">${fade(0, 1, 0.2, lit)}${outline(c, g.box(op.target), P.fg)}</g>`;
    }
    out += addressBadge(c) + pastTheEnd(c);
    if (op && op.kind === "alias") {
      out += `<g opacity="0">${fade(0, 1, 0.2, at - 0.15)}${outline(c, g.box(op.target), P.fg)}</g>`;
    }
    if (op && op.kind === "bind") {
      out += `<g opacity="0">${fade(0, 1, 0.2)}${fade(1, 0, 0.35, at + 0.5)}${outline(c, g.box(op.target), P.fg)}</g>`;
    }
    for (const label of g.typeLabels) {
      const on = g.cellsOf(label.name).some(live);
      const color = on ? typeColour(c, label.type) : P.deadStroke;
      out += dim(c, label.name, typeLabel(c, label.cx, label.top, label.type, LABEL.memory, color));
    }
    return out + tags(c, at);
  }
  function badge(box, label, size, style, begin, lettering = (cx, cy, said, em, ink) => text(cx, cy, said, em, ink, "middle")) {
    const { x, y, w, h } = box;
    return `<g opacity="${begin === null ? 1 : 0}">${begin === null ? "" : fade(0, 1, 0.3, begin)}<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="${round(h / 4.5)}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${style.width}"/>` + lettering(x + w / 2, y + h / 2 + size * 0.375, label, size, style.ink) + "</g>";
  }
  function undefinedBadge(c, cell, begin) {
    const { P } = c;
    const box = { x: cell.x + cell.w - 48, y: cell.y - 26, w: 46, h: 18 };
    return badge(box, "⚠ UB", 12, { fill: P.bg, stroke: P.error, ink: P.error, width: 1.5 }, begin);
  }
  function addressBadge(c) {
    const { m, index, g, P } = c;
    const derefs = statementSteps(m.steps, index).filter((j) => {
      var _a;
      return j <= index && ((_a = m.steps[j].op) == null ? void 0 : _a.kind) === "deref";
    });
    return derefs.map((j) => {
      const op = m.steps[j].op;
      const cell = g.box(op.target);
      if (op.via || !cell || j === 0) return "";
      const address = String(cell.address);
      const box = { x: cell.x - 1, y: cell.y - 30, w: address.length * 16 * CHAR + 8, h: 24 };
      const style = { fill: P.derefFill, stroke: P.fg, ink: P.fg, width: 2 };
      return badge(box, address, 16, style, c.animate && j === index ? 0.15 : null, addressText);
    }).join("");
  }
  function pastTheEnd(c) {
    const { m, index, g } = c;
    const first = /* @__PURE__ */ new Map();
    for (let j = 0; j <= index; j++) {
      const op = m.steps[j].op;
      if ((op == null ? void 0 : op.kind) === "deref" && op.outside && !first.has(op.target)) first.set(op.target, j);
    }
    return [...first.entries()].map(([target, j]) => {
      const cell = g.box(target);
      const op = m.steps[j].op;
      return cell ? undefinedBadge(c, cell, c.animate && j === index ? arrival(op) - 0.3 : null) : "";
    }).join("");
  }
  function chainHighlight(c, color, levels, at) {
    const { g } = c;
    const windows = memoryWalk(levels, at);
    return levels.map((level, k) => {
      const box = g.box(level);
      if (!box) return "";
      const [begin, leave] = windows[k];
      const hidden = begin > 0;
      const appear = hidden ? fade(0, 1, 0.15, begin) : "";
      const r = g.isStruct(box) ? frameOf(box) : box;
      const wash = `<g opacity="${g.isStruct(box) ? 0.1 : 0.22}">${rect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, color, "none", g.isStruct(box) ? 8 : 0)}</g>`;
      return `<g opacity="${hidden ? 0 : 1}">${appear}${fade(1, 0, 0.25, leave)}${wash}${outline(c, box, color)}</g>`;
    }).join("");
  }
  function walkBoxes(ends, end, box, whole) {
    if (!ends) return whole;
    const windows = walkWindows(ends.length, end);
    return ends.map((chars, k) => {
      const [begin, leave] = windows[k];
      return `<g opacity="0">${fade(0, 1, 0.15, begin)}${fade(1, 0, 0.2, leave)}${box(chars)}</g>`;
    }).join("");
  }
  function operatorMark(c, dx) {
    const { op, P, g } = c;
    if ((op == null ? void 0 : op.kind) !== "convert" || !op.operator) return "";
    const [s, e] = op.operator;
    const at = arrival(op);
    const opens = !c.animate || !continuesOperator(c.m.steps, c.index);
    const lasts = continuesOperator(c.m.steps, c.index + 1);
    const box = markBox(g.tx + s * g.paneChar, g.ty, (e - s) * g.paneChar, P.fg, P.derefFill);
    const moved2 = s >= op.span[1] && dx !== 0 ? glide$1(box, dx, at + 0.1, 0.3) : box;
    return `<g opacity="${opens ? 0 : 1}">${opens ? fade(0, 1, 0.25) : ""}${lasts ? "" : fade(1, 0, 0.3, at + 0.3)}${moved2}</g>`;
  }
  function colored(c, x, y, value, size = c.g.paneSize, mute = true, member = false) {
    let out = "";
    let cx = x;
    let isMember = member;
    for (const token of value.split(/(\b[A-Za-z_]\w*\b)/)) {
      if (!token) continue;
      const owner = !isMember ? c.g.owner(token) : void 0;
      const field = !owner ? c.g.field(token) : void 0;
      const color = owner ? owner.color : field ? field.fieldColor ?? c.P.fg : mute && KEYWORDS.has(token) ? c.P.context : c.P.fg;
      out += text(cx, y, token, size, color);
      isMember = /(\.|->)$/.test(token);
      cx += token.length * size * CHAR;
    }
    return out;
  }
  const ADDRESS_ROOM = 1.12;
  function lettered(x, y, { pane: value, addresses }, [a, b], size, ink, plain) {
    const at = (k) => x + (k - a) * size * CHAR;
    let out = "";
    let from = a;
    for (const [s, e] of addresses) {
      if (s < a || e > b) continue;
      if (s > from) out += plain(at(from), [from, s]);
      out += addressText((at(s) + at(e)) / 2, y, value.slice(s, e), size, ink([s, e]), (at(e) - at(s)) * ADDRESS_ROOM);
      from = e;
    }
    return from < b ? out + plain(at(from), [from, b]) : out;
  }
  function paneText(c, x, y, shown, a = 0, b = shown.pane.length, size = c.g.paneSize) {
    const { pane: value, expr } = shown;
    const [lit, unlit] = expr ?? [a, b];
    const evaluated = ([s, e]) => s >= lit && e <= unlit;
    const clamp = (k) => Math.min(b, Math.max(a, k));
    const cuts = [a, clamp(lit), clamp(unlit), b];
    let out = "";
    for (let i = 0; i < 3; i++) {
      const part = [cuts[i], cuts[i + 1]];
      if (part[0] >= part[1]) continue;
      out += lettered(
        x + (part[0] - a) * size * CHAR,
        y,
        shown,
        part,
        size,
        (span) => evaluated(span) ? c.P.fg : c.P.context,
        (px, [s, e]) => i === 1 ? colored(c, px, y, value.slice(s, e), size, true, /(\.|->)$/.test(value.slice(0, s))) : text(px, y, value.slice(s, e), size, c.P.context)
      );
    }
    return out;
  }
  function exprBackground(c, x, y, expr, from = null, begin = 0) {
    if (!expr || expr[0] === expr[1]) return "";
    const box = (e) => [
      x + e[0] * c.g.paneChar - 4,
      (e[1] - e[0]) * c.g.paneChar + 8
    ];
    const [bx, bw] = box(expr);
    if (from && from[1] > from[0] && (from[0] !== expr[0] || from[1] !== expr[1])) {
      const [fx, fw] = box(from);
      const anims = animateAttr("x", fx, bx, 0.3, begin) + animateAttr("width", fw, bw, 0.3, begin);
      return animated(rect(fx, y - 33, fw, 44, c.P.highlight, "none", 6), anims);
    }
    return rect(bx, y - 33, bw, 44, c.P.highlight, "none", 6);
  }
  const settledPane = (c, step, x, y) => exprBackground(c, x, y, step.expr) + paneText(c, x, y, step);
  const labelTop = (y, label) => y - 70 - label.row * LABEL.row + (LABEL.pane - label.size) / 2;
  const underline = (c, x, y, [s, e], type) => `<path d="M ${round(x + s * c.g.paneChar)} ${y + 14} H ${round(x + e * c.g.paneChar)}" stroke="${typeColour(c, type)}" stroke-width="3" stroke-linecap="round"/>`;
  const paneTypes = (c, step, x, y) => paneTypePieces(c, step, x, y).join("");
  function paneTypePieces(c, step, x, y) {
    const { P } = c;
    const op = step.op;
    const clash = (op == null ? void 0 : op.kind) === "clash";
    const labels = paneLabels(step, c.g.paneChar).map((label) => ({ ...label, cx: x + label.cx }));
    const opStart = op && "span" in op ? op.span[0] : void 0;
    const value = labels.find((label) => !label.slot && label.start === opStart);
    const slot2 = labels.find((label) => label.slot);
    const out = (step.types ?? []).map((part) => underline(c, x, y, part.span, part.type));
    for (const label of labels) {
      const top = labelTop(y, label);
      const middle = top + (label.size + 7) / 2;
      let mark = typeLabel(c, label.cx, top, label.type, label.size, typeColour(c, label.type));
      const current = c.animate && step === c.step && label === value;
      if (current && (op == null ? void 0 : op.kind) === "convert") {
        mark = pulseAbout(label.cx, middle, mark, arrival(op) + 0.2);
      }
      if (current && clash && slot2) {
        mark = `<g>` + animateMotion({
          path: `M 0 0 H ${round(slot2.cx - label.cx)}`,
          keyPoints: [0, 0.75, 0],
          times: [0, 0.55, 1],
          calcMode: "linear",
          begin: 0.35,
          dur: T.clash - 0.4
        }) + `${mark}</g>`;
      }
      out.push(`<g class="cv-pane-type">${mark}</g>`);
      if (clash && (label === value || label === slot2)) {
        const w = typeLabelWidth(label.type, label.size);
        const h = label.size + 7;
        out.push(rect(label.cx - w / 2 - 4, top - 4, w + 8, h + 8, "none", P.error, h / 2 + 4, 2.5));
      }
    }
    if (clash && value && slot2) out.push(text((slot2.cx + value.cx) / 2, y - 48, "≠", 26, P.error, "middle"));
    return out;
  }
  function pane(c, copying, flight2 = {}) {
    return paneBody(c, copying, flight2) + paneTypeLayer(c, copying) + scalingLabels(c);
  }
  function paneTypeLayer(c, copying) {
    const { g, step, prev, op, animate } = c;
    if (!c.m.typed) return "";
    const types = (shown) => paneTypes(c, shown, g.tx, g.ty);
    const pieces = (shown) => paneTypePieces(c, shown, g.tx, g.ty);
    if (!animate) return types(step);
    const appear = (at, shown) => `<g opacity="0">${fade(0, 1, 0.25, at)}${types(shown)}</g>`;
    if (copying) return appear(copyBegin(c.m.steps, c.index) + T.copyTravel, step);
    if ((op == null ? void 0 : op.kind) === "clash") return appear(0.15, step);
    if (!op || !prev || stores(op) || op.kind === "print") return types(step);
    const [before, after] = [pieces(prev), pieces(step)];
    const kept2 = after.filter((piece) => before.includes(piece));
    const gone = before.filter((piece) => !kept2.includes(piece));
    const fresh = after.filter((piece) => !kept2.includes(piece));
    const leaves = opensScaling(op) ? arrival(op) - 0.1 : Math.max(0, arrival(op) - 0.35);
    return kept2.join("") + `<g>${fade(1, 0, 0.2, leaves)}${gone.join("")}</g><g opacity="0">${fade(0, 1, 0.25, arrival(op) + 0.2)}${fresh.join("")}</g>`;
  }
  function operandLabels(c, shown, pointers, type) {
    var _a;
    const { g } = c;
    const out = [];
    if (c.m.typed) {
      const labels = paneLabels(shown, g.paneChar);
      for (const [start] of pointers) {
        const label = labels.filter((l) => l.type === type && l.start <= start).at(-1);
        if (!label || out.some((l) => l.cx === g.tx + label.cx)) continue;
        out.push({ cx: g.tx + label.cx, top: labelTop(g.ty, label), size: label.size, type, under: [] });
      }
      return out;
    }
    const size = LABEL.memory;
    const width = typeLabelWidth(type, size) + 12;
    const top = ((_a = shown.stack) == null ? void 0 : _a.length) ? g.pane.y + g.pane.h + 8 : g.pane.y - (size + 7) - 12;
    for (const span of pointers) {
      const cx = g.tx + (span[0] + span[1]) / 2 * g.paneChar;
      const last = out.at(-1);
      if (last && cx - last.cx < width) {
        last.cx = (last.cx * last.under.length + cx) / (last.under.length + 1);
        last.under.push(span);
      } else {
        out.push({ cx, top, size, type, under: [span] });
      }
    }
    return out;
  }
  const operandLabel = (c, l) => l.under.map((span) => underline(c, c.g.tx, c.g.ty, span, l.type)).join("") + typeLabel(c, l.cx, l.top, l.type, l.size, typeColour(c, l.type));
  function scalingLabels(c) {
    const { m, step, prev, op, index } = c;
    const next = index + 1 < m.steps.length && !opensStatement(m.steps, index + 1) ? scalingOf(m.steps[index + 1].op) : null;
    const settled = scalingOf(step.op) && next ? operandLabels(c, step, next.pointers, next.type) : [];
    const own = (labels) => m.typed ? "" : labels.map((l) => operandLabel(c, l)).join("");
    const scaling = scalingOf(op);
    if (!prev || !scaling) return own(settled);
    const at = arrival(op);
    const before = operandLabels(c, prev, scaling.pointers, scaling.type);
    const taken = !settled.length;
    const opens = opensScaling(op);
    let out = "";
    if (taken) out += `<g>${fade(1, 0, 0.15, at - 0.2)}${own(before)}</g>`;
    else {
      const moved2 = settled.length === before.length && before.length ? [settled[0].cx - before[0].cx, settled[0].top - before[0].top] : [0, 0];
      const shown = opens ? `<g opacity="0">${fade(0, 1, 0.25, 0.1)}${own(before)}</g>` : own(before);
      out += moved2[0] || moved2[1] ? `<g>${animateTransform({ type: "translate", from: "0 0", to: `${round(moved2[0])} ${round(moved2[1])}`, begin: at, dur: 0.3 })}${shown}</g>` : shown;
    }
    if (!opens || !before.length) return out;
    const leaves = at - 0.1;
    const highlighted = before.map((l) => pointeeHighlight(c, l.cx, l.top, l.type, l.size, typeColour(c, l.type), 0.4)).join("");
    return out + `<g>${fade(1, 0, 0.01, leaves)}${highlighted}</g>` + pointeeFlight(c, before[0], leaves, at + 0.45);
  }
  function pointeeFlight(c, from, begin, land) {
    const { g, P, step } = c;
    const pointee = pointeeOf(from.type);
    const at = step.pane.indexOf(`sizeof(${pointee})`);
    if (at < 0) return "";
    const [x, y] = [g.tx + (at + "sizeof(".length) * g.paneChar, g.ty];
    const [fx, fy] = [from.cx - from.type.length * from.size * CHAR / 2, from.top + from.size + 1];
    const scale = round(from.size / g.paneSize);
    const dur = land - begin;
    const recolour = (attributeName, from2, to) => animateValue({ attributeName, from: from2, to, dur, begin });
    const word = `<g fill="${P.pointee}" stroke="${P.pointeeHalo}">` + recolour("fill", P.pointee, P.pointeeLanded) + recolour("stroke", P.pointeeHalo, P.pane) + bold(text(0, 0, pointee, g.paneSize, "inherit"), "inherit", g.paneSize) + "</g>";
    return `<g opacity="0">${fade(0, 1, 0.01, begin)}${fade(1, 0, 0.01, land)}<g transform="translate(${round(fx)} ${round(fy)})">` + animateTransform({ type: "translate", from: `${round(fx)} ${round(fy)}`, to: `${round(x)} ${round(y)}`, begin, dur }) + `<g transform="scale(${scale})">${animateTransform({ type: "scale", from: scale, to: 1, begin, dur })}${word}</g></g></g><g opacity="0">${fade(0, 1, 0.01, land)}${fade(1, 0, 0.15, land + 0.4)}<g transform="translate(${round(x)} ${round(y)})">${word}</g></g>`;
  }
  function replaceSpan(c, prev, [s, e], at, gather) {
    const { g, step } = c;
    const { tx, ty } = g;
    const before = prev.pane;
    const length = step.pane.length - before.length + (e - s);
    const dx = (length - (e - s)) * g.paneChar;
    const sx = tx + s * g.paneChar;
    let old = paneText(c, sx, ty, prev, s, e);
    let fresh = paneText(c, sx, ty, step, s, s + length);
    if (gather !== null) {
      old = scaleAbout(old, sx + (e - s) * g.paneChar / 2, ty - 11, 1, 0.45, gather, at - gather);
      fresh = scaleAbout(fresh, sx + length * g.paneChar / 2, ty - 11, 0.45, 1, at, 0.25);
    }
    return paneText(c, tx, ty, prev, 0, s) + `<g>${hide(at)}${old}</g><g opacity="0">${show(at)}${settle(fresh, (e - s - length) / 2 * g.paneChar, at + 0.1)}</g>` + glide$1(paneText(c, tx + e * g.paneChar, ty, prev, e), dx, at + 0.1, 0.3);
  }
  function opening(c, prev, op) {
    const { g, P, step } = c;
    const { tx, ty, paneChar } = g;
    const before = prev.pane;
    const [s, e] = op.span;
    const length = step.pane.length - before.length + (e - s);
    const k = step.pane.slice(s, s + length).indexOf(before.slice(s, e));
    const at = arrival(op);
    const sx = tx + s * paneChar;
    const lit = swept(
      sx - 2,
      ty - g.paneSize * 0.95,
      (e - s) * paneChar + 4,
      g.paneSize * 1.25,
      `rx="2" fill="${P.fg}" fill-opacity="0.2"`,
      lead(op),
      T.sweep
    );
    return exprBackground(c, tx, ty, step.expr, prev.expr, at + 0.1) + `<g>${fade(1, 0, 0.2, at - 0.1)}${lit}</g>` + paneText(c, tx, ty, prev, 0, s) + glide$1(paneText(c, sx, ty, prev, s, e), k * paneChar, at, 0.3) + `<g opacity="0">${fade(0, 1, 0.3, at + 0.15)}` + paneText(c, sx, ty, step, s, s + k) + paneText(c, sx + (k + e - s) * paneChar, ty, step, s + k + (e - s), s + length) + "</g>" + glide$1(paneText(c, tx + e * paneChar, ty, prev, e), (length - (e - s)) * paneChar, at, 0.3);
  }
  function writeDestination(c, op, tight) {
    const { g, P, step } = c;
    const at = arrival(op);
    const [ns, ne] = op.destination;
    const destination = (chars) => rect(g.tx + ns * g.paneChar - 3, g.ty - 32, chars * g.paneChar + 6 - tight, 42, "none", P.write, 6, 2);
    return walkBoxes(
      paneLevels(walkOf(op), step.pane, ns),
      at + 0.4,
      destination,
      `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.3, at + 0.4)}${destination(ne - ns)}</g>`
    );
  }
  function paneBody(c, copying, flight2 = {}) {
    const { g, P, step, prev, op } = c;
    const tx = g.tx;
    const ty = g.ty;
    let out = `<g class="cv-pane">${rect(g.pane.x, g.pane.y, g.pane.w, g.pane.h, P.pane)}</g>`;
    if (copying) {
      const srcLine = c.m.source[step.line] ?? "";
      const leadIndent = srcLine.length - srcLine.trimStart().length;
      const sx = flight2.x ?? g.code.x + CODE_GUTTER + leadIndent * CODE_CHAR;
      const sy = flight2.y ?? g.lineY(step.line);
      const begin = flight2.begin ?? copyBegin(c.m.steps, c.index);
      const total = begin + T.copyTravel;
      if (prev) {
        out += `<g>${fade(1, 0, 0.3, begin + 0.2)}${settledPane(c, prev, tx, ty)}</g>`;
      }
      const scale = flight2.scale ?? CODE_SIZE / c.g.paneSize;
      out += `<g opacity="0">${show(begin)}` + animateMotion({
        dur: total,
        path: `M ${round(sx)} ${round(sy)} L ${tx} ${ty}`,
        keyPoints: [0, 0, 1],
        times: [0, Number((begin / total).toFixed(4)), 1],
        ease: [LINEAR, STANDARD]
      }) + `<g transform="scale(${scale})">` + animateTransform({
        type: "scale",
        from: scale,
        to: 1,
        begin,
        dur: T.copyTravel
      }) + `<g opacity="0">${fade(0, 1, 0.12, begin)}${fade(1, 0, 0.12, total)}` + rect(-8, -36, step.pane.length * c.g.paneChar + 16, 48, P.highlight, P.read, 7, 2) + "</g>" + settledPane(c, step, 0, 0) + "</g></g>";
      return out;
    }
    if ((op == null ? void 0 : op.kind) === "read" && op.compound && prev) {
      const [s, e] = op.span;
      const at = arrival(op);
      const left = prev.pane.slice(0, s).trimEnd().length + " = ".length;
      out += exprBackground(c, tx, ty, step.expr, prev.expr, at);
      const operand = prev.pane.length - prev.pane.trimStart().length;
      out += walkBoxes(
        paneLevels(walkOf(op), prev.pane, operand),
        at - 0.1,
        (chars) => markBox(tx + operand * c.g.paneChar, ty, chars * c.g.paneChar, P.read, P.readFill),
        ""
      );
      out += `<g opacity="0">${fade(0, 1, 0.15)}${hide(at)}${markBox(tx + s * c.g.paneChar, ty, (e - s) * c.g.paneChar, P.read, P.readFill)}</g><g opacity="0">${show(at)}${fade(1, 0, 0.3, at + 0.3)}${markBox(tx + left * c.g.paneChar, ty, op.value.length * c.g.paneChar, P.read, P.readFill)}</g>`;
      out += swapAt(
        at,
        paneText(c, tx, ty, prev),
        paneText(c, tx, ty, step)
      );
      return out;
    }
    if (op && prev && opensScaling(op)) return out + opening(c, prev, op);
    if (op && prev && (op.kind === "read" || op.kind === "addr" || op.kind === "deref" || op.kind === "eval" || op.kind === "alias" || op.kind === "convert")) {
      const before = prev.pane;
      const [s, e] = op.span;
      const length = step.pane.length - before.length + (e - s);
      const at = arrival(op);
      const dx = (length - (e - s)) * c.g.paneChar;
      const sx = tx + s * c.g.paneChar;
      const [stroke, fill] = op.kind === "read" || op.kind === "addr" ? [P.read, P.readFill] : op.kind === "convert" ? [P.write, P.writeFill] : [P.fg, P.derefFill];
      out += exprBackground(c, tx, ty, step.expr, prev.expr, at + 0.1);
      out += walkBoxes(
        op.kind === "read" || op.kind === "addr" ? paneLevels(walkOf(op), before, s) : null,
        at - 0.1,
        (chars) => markBox(sx, ty, chars * c.g.paneChar, stroke, fill),
        `<g opacity="0">${fade(0, 1, 0.15, lead(op))}${fade(1, 0, 0.2, at - 0.1)}${markBox(sx, ty, (e - s) * c.g.paneChar, stroke, fill)}</g>`
      );
      out += operatorMark(c, dx);
      return out + replaceSpan(c, prev, op.span, at, op.kind === "eval" || op.kind === "convert" ? 0.15 + workSeconds(op) : null);
    }
    out += exprBackground(c, tx, ty, step.expr);
    if (fills(op)) {
      const at = arrival(op);
      const [vs, ve] = op.span;
      const tight = op.kind === "write" && op.destination[1] === vs ? 4 : 0;
      out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}` + rect(tx + vs * c.g.paneChar - 3 + tight, ty - 32, (ve - vs) * c.g.paneChar + 6 - tight, 42, P.writeFill, P.write, 6, 2) + "</g>";
      if (op.kind === "write") out += writeDestination(c, op, tight);
      out += paneText(c, tx, ty, step);
      if (op.kind === "write" && inContext(step, op.destination)) {
        const [ns, ne] = op.destination;
        out += `<g opacity="0">${fade(0, 1, 0.2)}${fade(1, 0, 0.35, at + 0.15)}` + paneText(c, tx + ns * c.g.paneChar, ty, { ...step, expr: null }, ns, ne) + "</g>";
      }
      return out;
    }
    if (op && op.kind === "bind") {
      const at = arrival(op);
      const [vs, ve] = op.span;
      const [ns, ne] = op.destination;
      out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}${markBox(tx + ns * c.g.paneChar, ty, (ne - ns) * c.g.paneChar, P.fg, P.derefFill)}</g>`;
      out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.3, at + 0.4)}` + rect(tx + vs * c.g.paneChar - 3, ty - 32, (ve - vs) * c.g.paneChar + 6, 42, "none", P.fg, 6, 2) + "</g>";
    }
    return out + paneText(c, tx, ty, step);
  }
  function spanBoxes(g, line, span) {
    const rows = g.codeRows[line];
    const wrapped2 = rows.length > 1;
    return rows.flatMap((row) => {
      const start = Math.max(span[0], row.start);
      const end = Math.min(span[1], row.end);
      if (start >= end) return [];
      return [[
        g.code.x + CODE_GUTTER + (row.indent + start - row.start) * CODE_CHAR - 3,
        row.y - (wrapped2 ? 24 : 30),
        (end - start) * CODE_CHAR + 6,
        wrapped2 ? 31 : 40
      ]];
    });
  }
  const statementSpan = (source) => [
    source.length - source.trimStart().length,
    source.replace(/;\s*$/, "").trimEnd().length
  ];
  function code(c, oldLine, options = {}) {
    const { m, g, P, step, op } = c;
    const { underlay = "", overlay = "" } = options;
    const x = g.code.x;
    const panel = rect(x, g.code.y, g.code.w, g.code.h, P.panel);
    let out = "";
    const boxes = (line, span) => spanBoxes(g, line, span ?? m.spans[line] ?? statementSpan(m.source[line]));
    const y = g.lineY(step.line);
    const spans = boxes(step.line, options.span);
    const stripeColour = (op == null ? void 0 : op.kind) === "clash" ? P.error : fills(op) ? P.write : P.read;
    const continuationHeight = g.codeRows[step.line].at(-1).y - y;
    let stripe = rect(x + 8, y - 32, 4, 44 + continuationHeight, stripeColour, "none", 0);
    let highlight = spans.map(([bx, by, bw, bh]) => rect(bx, by, bw, bh, P.highlight, "none", 6)).join("");
    if (oldLine !== null) {
      stripe = animated(stripe, animateAttr("y", g.lineY(oldLine) - 32, y - 32));
    }
    const prev = oldLine !== null ? boxes(oldLine, options.oldSpan) : options.oldSpan ? boxes(step.line, options.oldSpan) : null;
    if (prev && prev.length === 1 && spans.length === 1) {
      const [ox, oy, ow, oh] = prev[0];
      const [nx, ny, nw, nh] = spans[0];
      highlight = animated(
        highlight,
        animateAttr("x", ox, nx) + animateAttr("y", oy, ny) + animateAttr("width", ow, nw) + animateAttr("height", oh, nh)
      );
    }
    out += stripe + highlight + underlay;
    m.source.forEach((source, i) => {
      var _a;
      out += text(x + 22, g.lineY(i), i + 1, 18, P.muted);
      const definition = /^\s*struct\b/.test(source);
      const scope = ((_a = c.lineContext) == null ? void 0 : _a.call(c, i)) ?? c;
      for (const row of g.codeRows[i]) {
        out += colored(
          scope,
          x + CODE_GUTTER + row.indent * CODE_CHAR,
          row.y,
          source.slice(row.start, row.end),
          CODE_SIZE,
          definition,
          /(?:\.|->)\s*$/.test(source.slice(0, row.start))
        );
      }
    });
    for (const t of g.typeTargets) {
      if (t.underline) {
        out += `<path d="M ${round(t.x + 1)} ${round(t.y + t.h - 1)} h ${round(t.w - 2)}" stroke="${P.muted}" stroke-width="1.6" stroke-dasharray="1.5 3.5" stroke-linecap="round" opacity="0.6"/>`;
      }
    }
    return panel + (c.scroll ? scrolling(c, out + overlay, c.scroll) : out + overlay);
  }
  function scrolling(c, content, scroll) {
    const { g, P } = c;
    const view = g.codeView;
    if (!view) return content;
    const { x, y, w, h } = g.code;
    const shift = scroll.to - scroll.from;
    const moving = shift ? `<g transform="translate(0 ${round(shift)})">${scrollGlide(shift)}${content}</g>` : content;
    const thumb = codeThumb(g, scroll.to);
    return `<defs><clipPath id="${scroll.clip}"><rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="8"/></clipPath></defs><g class="cv-code-scroll" clip-path="url(#${scroll.clip})">${moving}</g><g class="cv-code-thumb"><rect class="cv-code-thumb-hit" x="${round(x + w - 26)}" y="${round(Math.max(y, thumb.y - 8))}" width="26" height="${round(Math.min(h, thumb.h + 16))}" fill="transparent"/><rect class="cv-code-thumb-bar" x="${round(x + w - 9)}" y="${round(thumb.y)}" width="6" height="${round(thumb.h)}" rx="3" fill="${P.muted}" opacity="0.55"/></g>`;
  }
  const scrollGlide = (shift) => animateTransform({ type: "translate", from: `0 ${round(shift)}`, to: "0 0", dur: 0.45 });
  const TRACK_INSET = 4;
  function codeThumb(g, offset) {
    const view = g.codeView;
    if (!view) return null;
    const track = Math.max(1, g.code.h - 2 * TRACK_INSET);
    const h = Math.min(track, Math.max(28, track * view.h / view.contentH));
    const travel = Math.max(1, track - h);
    return { y: g.code.y + TRACK_INSET + travel * offset / view.maxScroll, h, scrollPerUnit: view.maxScroll / travel };
  }
  const lineEdge = (g, line) => Math.max(g.code.y + 8, Math.min(g.code.y + g.code.h - 8, g.lineY(line) - 10));
  function tether(c, oldLine) {
    const { g, P, step } = c;
    const right = g.code.x + g.code.w;
    const mid = g.pane.y + g.pane.h / 2;
    const path = (line) => g.stacked ? `M ${round(right + 5)} ${round(lineEdge(g, line))} H ${round(right + 18)} V ${mid} H ${round(g.pane.x + g.pane.w)}` : `M ${round(right + 5)} ${round(lineEdge(g, line))} H ${round(right + 28)} V ${mid} H ${round(g.pane.x)}`;
    const d = path(step.line);
    return animated(
      `<path d="${d}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
      oldLine !== null ? animateAttr("d", path(oldLine), d) : ""
    );
  }
  function lineTargets(m, S) {
    return m.source.map(
      (source, i) => `<rect class="cv-line" data-line="${i}" tabindex="0" role="button" aria-label="${esc(format(S.jump, { line: i + 1, code: source }))}" rx="6" height="48"/>`
    ).join("");
  }
  function placeLineTargets(g, targets) {
    const rightInset = g.codeView ? 26 : 12;
    const targetWidth = Math.max(0, round(g.code.w - 12 - rightInset));
    const step = g.codeRows.length > 1 ? g.lineY(1) - g.codeRows[0].at(-1).y : 56;
    const baseH = Math.min(48, Math.max(32, Math.round(step - 4)));
    const topOffset = Math.min(34, Math.round(baseH * 0.7));
    targets.forEach((target, i) => {
      target.setAttribute("x", String(g.code.x + 12));
      target.setAttribute("y", String(g.lineY(i) - topOffset));
      target.setAttribute("width", String(targetWidth));
      target.setAttribute("height", String(baseH + g.codeRows[i].at(-1).y - g.lineY(i)));
    });
  }
  const BYTE_CELL_HEIGHT = 88;
  const BYTE_CELL_MAX_HEIGHT = 108;
  const BYTE_SPLIT_OFFSET = 48;
  const MAX_DETAIL_GAP = 16;
  function byteCellMetrics(cellH, byteW) {
    const t = Math.max(0, Math.min(1, (cellH - BYTE_CELL_HEIGHT) / (BYTE_CELL_MAX_HEIGHT - BYTE_CELL_HEIGHT)));
    const lerp = (a, b) => round(a + (b - a) * t);
    const baseHex = byteW >= 54 ? 17 : 15.5;
    const basePtrHex = byteW >= 54 ? 14.5 : 13;
    return {
      splitOffset: lerp(BYTE_SPLIT_OFFSET, 58),
      headerY: lerp(33, 40),
      headerCenterY: lerp(26, 30),
      headerMaxFont: lerp(25, 34),
      headerBadgeTop: lerp(12, 14),
      headerBadgeH: lerp(26, 34),
      hexY: lerp(74, 92),
      hexCenterY: lerp(68, 84),
      hexSize: lerp(baseHex, 22),
      ptrHexSize: lerp(basePtrHex, 19),
      unknownHexSize: lerp(13.5, 17.5),
      hexBadgeW: lerp(30, 38),
      hexBadgeH: lerp(20, 26),
      hexBadgeTopOff: lerp(15, 19),
      addrStartSize: byteW >= 54 ? 16 : 15,
      addrSize: byteW >= 54 ? 14.5 : 13
    };
  }
  let patternSeq = 0;
  function hatchDefs(P) {
    const uid = ++patternSeq;
    const padId = `cv-pad-hatch-${uid}`;
    const ubId = `cv-ub-hatch-${uid}`;
    const defs = "<defs>" + hatchPattern(padId, 10, P.gapStroke, 2.2, { fill: P.deadFill }) + hatchPattern(ubId, 10, P.error, 2.6, {
      fill: P.panel,
      tint: P.error,
      tintOpacity: 0.13,
      strokeOpacity: 0.34
    }) + "</defs>";
    return { defs, padId, ubId };
  }
  function poisonText(x, y, str, size, color, errorColor, anchor = "start") {
    if (!str.includes("?")) return text(x, y, str, size, color, anchor);
    const length = str.length > 1 ? ` textLength="${round(str.length * size * CHAR)}" lengthAdjust="spacing"` : "";
    const inner = str.split(/(\?+)/).filter(Boolean).map((part) => part[0] === "?" ? `<tspan fill="${errorColor}">${esc(part)}</tspan>` : esc(part)).join("");
    return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" xml:space="preserve"${length}>${inner}</text>`;
  }
  function colorPoisonHexInSvg(markup, errorColor) {
    return markup.replace(
      /(<text\b[^>]*>)([^<]*0x[0-9A-F?]*\?[0-9A-F?]*[^<]*)(<\/text>)/g,
      (_, open, body, close) => {
        const colored2 = String(body).replace(
          /0x[0-9A-F?]+/g,
          (hex) => hex.includes("?") ? hex.replace(/\?+/g, (q) => `<tspan fill="${errorColor}">${q}</tspan>`) : hex
        );
        return open + colored2 + close;
      }
    );
  }
  function transientHighlight(x, y, w, h, color, fadeInAt, fadeOutDur, fadeOutAt, washOpacity) {
    return `<g opacity="0">${fade(0, 1, 0.15, fadeInAt)}${fade(1, 0, fadeOutDur, fadeOutAt)}<g opacity="${washOpacity}">${rect(x + 2, y + 2, w - 4, h - 4, color, "none", 0)}</g>` + rect(x + 2, y + 2, w - 4, h - 4, "none", color, 0, 2.8) + "</g>";
  }
  function transientWriteHighlight(x, y, w, h, color, at) {
    return transientHighlight(x, y, w, h, color, Math.max(0, at - 0.25), 0.3, at + 0.35, 0.2);
  }
  function transientReadHighlight(x, y, w, h, color, at) {
    return transientHighlight(x, y, w, h, color, 0, 0.25, at, 0.18);
  }
  function byteOrderArrow(vx, vw, byteW, gridY, cellH, littleEndian, on, P) {
    const ay = gridY + cellH + 10;
    const dir = littleEndian ? 1 : -1;
    const xLow = vx + (littleEndian ? byteW / 2 : vw - byteW / 2);
    const xHigh = vx + (littleEndian ? vw - byteW / 2 : byteW / 2);
    const arrowCol = on ? P.grey : P.deadStroke;
    return `<g opacity="${on ? "0.75" : "0.45"}"><line x1="${round(xLow)}" y1="${ay}" x2="${round(xHigh - 6 * dir)}" y2="${ay}" stroke="${arrowCol}" stroke-width="1.5" stroke-linecap="round"/>` + arrowhead(xHigh, ay, littleEndian ? 0 : 180, arrowCol, 8, 4) + "</g>";
  }
  function normalizeHeader(h) {
    if (h === null) return null;
    if (typeof h === "string") return { text: h, poisoned: false };
    return { text: h.text, poisoned: Boolean(h.poisoned) };
  }
  function flushAddrPos(g, addr) {
    var _a;
    const rows = g.flushRows;
    if (rows.length > 0) {
      const row = rows.find((r) => addr >= r.startAddress && addr < r.endAddress) ?? (addr < rows[0].startAddress ? rows[0] : rows[rows.length - 1]);
      return { x: g.memX + (addr - row.startAddress) * g.byteWidth, y: row.y, row };
    }
    const baseAddress = g.leaves.length ? Math.min(...g.leaves.map((l) => l.address)) : 0;
    const y = ((_a = g.leaves[0]) == null ? void 0 : _a.y) ?? g.memY;
    return {
      x: g.memX + (addr - baseAddress) * g.byteWidth,
      y,
      row: { startAddress: baseAddress, endAddress: baseAddress, y }
    };
  }
  function flushAddressSegments(g, start, size) {
    if (size <= 0) return [];
    const end = start + size;
    const rows = g.flushRows;
    if (rows.length <= 1) {
      const pos = flushAddrPos(g, start);
      return [{ start, size, x: pos.x, y: pos.y, w: size * g.byteWidth, isFirst: true, isLast: true }];
    }
    const raw = [];
    let cur = start;
    if (cur < rows[0].startAddress) {
      const segEnd = Math.min(end, rows[0].startAddress);
      const pos = flushAddrPos(g, cur);
      raw.push({ start: cur, size: segEnd - cur, x: pos.x, y: pos.y, w: (segEnd - cur) * g.byteWidth });
      cur = segEnd;
    }
    for (const row of rows) {
      if (cur >= end) break;
      if (row.endAddress <= cur) continue;
      if (row.startAddress >= end) break;
      const segStart = Math.max(cur, row.startAddress);
      const segEnd = Math.min(end, row.endAddress);
      if (segEnd > segStart) {
        raw.push({
          start: segStart,
          size: segEnd - segStart,
          x: g.memX + (segStart - row.startAddress) * g.byteWidth,
          y: row.y,
          w: (segEnd - segStart) * g.byteWidth
        });
      }
      cur = segEnd;
    }
    if (cur < end) {
      const pos = flushAddrPos(g, cur);
      raw.push({ start: cur, size: end - cur, x: pos.x, y: pos.y, w: (end - cur) * g.byteWidth });
    }
    return raw.map((seg, i) => ({
      ...seg,
      isFirst: i === 0,
      isLast: i === raw.length - 1
    }));
  }
  function renderByteMemory(c, opts) {
    var _a;
    const { g, P, animate, op } = c;
    if (!g.flush) {
      throw new Error("renderByteMemory requires flush geometry");
    }
    if (g.leaves.length === 0) return "";
    const byteW = g.byteWidth;
    const cellH = g.leaves[0].h;
    const at = op ? arrival(op) : 0;
    const metrics = byteCellMetrics(cellH, byteW);
    const { addrStartSize, addrSize, hexSize, ptrHexSize, unknownHexSize } = metrics;
    const readCells = new Set((op == null ? void 0 : op.kind) === "read" ? g.cellsOf(op.name).map((l) => l.name) : []);
    const writeCells = new Set((op == null ? void 0 : op.kind) === "write" ? g.cellsOf(op.name).map((l) => l.name) : []);
    let out = "";
    for (const leaf of g.leaves) {
      for (let k = 0; k < leaf.size; k++) {
        const bx = leaf.x + k * byteW;
        out += addressText(
          bx + byteW / 2,
          leaf.y - 12,
          leaf.address + k,
          k === 0 ? addrStartSize : addrSize,
          k === 0 ? P.muted : P.grey,
          byteW - 4
        );
      }
    }
    const hexBadgeBg = (bx, hexY) => rect(
      bx + byteW / 2 - metrics.hexBadgeW / 2,
      hexY - metrics.hexBadgeTopOff,
      metrics.hexBadgeW,
      metrics.hexBadgeH,
      P.panel,
      "none",
      3
    );
    const splitPaddingRuns = paddingRuns(g.leaves, opts.minEndAddress).flatMap(
      (run) => flushAddressSegments(g, run.start, run.size)
    );
    for (const run of splitPaddingRuns) {
      const rx = run.x;
      const ry = run.y;
      const rw = run.w;
      out += `<g class="cv-byte-padding" data-address="${run.start}" data-size="${run.size}">` + rect(rx + 1, ry + 1, rw - 2, cellH - 2, `url(#${opts.padId})`, P.gapStroke, 0, 1.5);
      if (run.size <= MAX_DETAIL_GAP) {
        const hexY = ry + metrics.hexY;
        for (let k = 0; k < run.size; k++) {
          const addr = run.start + k;
          const bx = rx + k * byteW;
          out += addressText(bx + byteW / 2, ry - 12, addr, addrSize, P.grey, byteW - 4);
          if (k > 0) {
            out += `<line x1="${round(bx)}" y1="${ry + 2}" x2="${round(bx)}" y2="${ry + cellH - 2}" stroke="${P.gapStroke}" stroke-dasharray="3 3" stroke-width="1"/>`;
          }
          const padState = (_a = opts.paddingByte) == null ? void 0 : _a.call(opts, addr);
          if ((padState == null ? void 0 : padState.corrupted) && opts.ubId) {
            const makeHazard = (val) => {
              const hexText = typeof val === "number" ? hexByte(val) : "??";
              return rect(bx + 1.5, ry + 1.5, byteW - 3, cellH - 3, `url(#${opts.ubId})`, P.error, 0, 1.6) + hexBadgeBg(bx, hexY) + text(bx + byteW / 2, hexY, hexText, hexSize, P.error, "middle");
            };
            const hazard = makeHazard(padState.value);
            if (animate && padState.corruptedNow) {
              const rev = padState.revealAt ?? at;
              const beforeMarkup = padState.corruptedBefore ? makeHazard(padState.beforeValue ?? "?") : text(bx + byteW / 2, hexY, "??", unknownHexSize, P.grey, "middle");
              const changed = !padState.corruptedBefore || padState.beforeValue !== padState.value;
              out += swapAt(
                rev,
                beforeMarkup,
                changed ? pulseAbout(bx + byteW / 2, ry + metrics.hexCenterY, hazard, rev - 0.1) : hazard
              );
            } else {
              out += hazard;
            }
          } else {
            out += text(bx + byteW / 2, hexY, "??", unknownHexSize, P.grey, "middle");
          }
        }
      } else {
        out += addressText(rx + rw / 2, ry - 12, `${run.start}..${run.start + run.size - 1}`, addrSize, P.grey, rw - 4);
        out += text(rx + rw / 2, ry + metrics.hexY, "…", unknownHexSize + 1.5, P.grey, "middle");
      }
      out += "</g>";
    }
    const liveByName = /* @__PURE__ */ new Map();
    const keepBrightByName = /* @__PURE__ */ new Map();
    for (const leaf of g.leaves) {
      const st = opts.stateOf(leaf);
      const beforeH = normalizeHeader(st.beforeHeader);
      const afterH = normalizeHeader(st.afterHeader);
      const vx = leaf.x;
      const vy = leaf.y;
      const vw = leaf.w;
      const vh = leaf.h;
      const splitY = vy + metrics.splitOffset;
      const col = leaf.fieldColor || leaf.color;
      const on = afterH !== null;
      const isCorrupted = Boolean(st.corrupted);
      liveByName.set(leaf.name, on);
      keepBrightByName.set(leaf.name, Boolean(st.keepBright));
      let markup = "";
      markup += rect(vx + 1, vy + 1, vw - 2, vh - 2, on ? P.panel : P.deadFill, "none", 0);
      if (opts.ubId) {
        for (let k = 0; k < leaf.size; k++) {
          const bs = st.bytes[k];
          if (!bs) continue;
          const bx = vx + k * byteW;
          const rev = bs.revealAt ?? at;
          if (bs.corrupted) {
            const bg = rect(bx + 1.5, vy + 1.5, byteW - 3, vh - 3, `url(#${opts.ubId})`, "none", 0);
            markup += animate && bs.corruptedNow ? `<g opacity="0">${show(rev)}${bg}</g>` : bg;
          } else if (bs.poisoned && bs.after === "?") {
            const bg = rect(bx + 1.5, splitY + 0.8, byteW - 3, vy + vh - splitY - 2.3, `url(#${opts.ubId})`, "none", 0);
            markup += animate && st.changing ? `<g opacity="0">${show(rev)}${bg}</g>` : bg;
          }
        }
      }
      const divCol = on ? P.gapStroke : P.deadStroke;
      markup += `<line x1="${round(vx + 2)}" y1="${splitY}" x2="${round(vx + vw - 2)}" y2="${splitY}" stroke="${divCol}" stroke-width="1.2"/>`;
      for (let k = 1; k < leaf.size; k++) {
        const lx = vx + k * byteW;
        markup += `<line x1="${round(lx)}" y1="${splitY}" x2="${round(lx)}" y2="${vy + vh - 2}" stroke="${divCol}" stroke-width="1.2"/>`;
      }
      if (animate && st.corruptedNow) {
        markup += swapAt(
          at,
          rect(vx + 1.5, vy + 1.5, vw - 3, vh - 3, "none", col, 0, 2.8),
          rect(vx + 1.5, vy + 1.5, vw - 3, vh - 3, "none", P.error, 0, 3.2)
        );
      } else {
        const borderCol = isCorrupted ? P.error : on ? col : P.deadStroke;
        markup += rect(vx + 1.5, vy + 1.5, vw - 3, vh - 3, "none", borderCol, 0, isCorrupted ? 3.2 : 2.8);
      }
      const headCx = vx + vw / 2;
      const renderHeader = (h, useBefore) => {
        if (h === null) return "";
        const inset = Math.min(12, vw / 5);
        const decSize = Math.min(metrics.headerMaxFont, (vw - inset) / (Math.max(1, h.text.length) * CHAR));
        const errNow = isCorrupted && !useBefore;
        const decCol = errNow ? P.error : !h.poisoned && h.text === "?" ? P.grey : P.fg;
        const badgeW = Math.min(vw - 8, Math.max(28, h.text.length * decSize * CHAR + 8));
        const bg = errNow ? rect(headCx - badgeW / 2, vy + metrics.headerBadgeTop, badgeW, metrics.headerBadgeH, P.panel, "none", 4) : "";
        return bg + (h.poisoned ? poisonText(headCx, vy + metrics.headerY, h.text, round(decSize), decCol, P.error, "middle") : leaf.kind === "ptr" ? addressText(headCx, vy + metrics.headerY, h.text, round(decSize), decCol, vw - 10) : text(headCx, vy + metrics.headerY, h.text, round(decSize), decCol, "middle"));
      };
      const headerChanged = animate && st.changing && (beforeH == null ? void 0 : beforeH.text) !== (afterH == null ? void 0 : afterH.text);
      if (headerChanged || animate && st.corruptedNow) {
        const swapped = swapAt(at, renderHeader(beforeH, true), renderHeader(afterH, false));
        markup += headerChanged ? pulseAbout(headCx, vy + metrics.headerCenterY, swapped, at - 0.15) : swapped;
      } else {
        markup += renderHeader(afterH, false);
      }
      const hexY = vy + metrics.hexY;
      let hexGroup = `<g class="cv-byte-hex" data-name="${esc(leaf.name)}">`;
      for (let k = 0; k < leaf.size; k++) {
        const bs = st.bytes[k];
        if (!bs) continue;
        const bx = vx + k * byteW;
        const rev = bs.revealAt ?? at;
        const renderByte = (bval, useBefore) => {
          if (bval === null) return "";
          if (bval === "?") {
            if (bs.poisoned && !useBefore) {
              return hexBadgeBg(bx, hexY) + text(bx + byteW / 2, hexY, "??", hexSize, P.error, "middle");
            }
            return text(bx + byteW / 2, hexY, "??", unknownHexSize, P.grey, "middle");
          }
          const errNow = Boolean(bs.corrupted && !useBefore);
          const bg = errNow ? hexBadgeBg(bx, hexY) : "";
          const byteInk = errNow ? P.error : leaf.kind === "ptr" ? P.muted : P.fg;
          const size = !errNow && leaf.kind === "ptr" ? ptrHexSize : hexSize;
          const glyph = text(bx + byteW / 2, hexY, hexByte(bval), size, byteInk, "middle");
          return bg + (!errNow && leaf.kind === "ptr" ? `<g opacity="0.65">${glyph}</g>` : glyph);
        };
        const byteChanged = animate && st.changing && bs.before !== bs.after;
        if (byteChanged || animate && bs.corruptedNow) {
          const swapped = swapAt(rev, renderByte(bs.before, true), renderByte(bs.after, false));
          hexGroup += byteChanged ? pulseAbout(bx + byteW / 2, vy + metrics.hexCenterY, swapped, rev - 0.15) : swapped;
        } else {
          hexGroup += renderByte(bs.after, false);
        }
      }
      markup += hexGroup + "</g>";
      if (animate && op && !st.suppressDefaultHighlight) {
        if (readCells.has(leaf.name)) {
          markup += transientReadHighlight(vx, vy, vw, vh, P.read, at);
        } else if (writeCells.has(leaf.name)) {
          markup += transientWriteHighlight(vx, vy, vw, vh, P.write, at);
        }
      }
      if (leaf.kind === "int" && leaf.size > 1) {
        markup += byteOrderArrow(vx, vw, byteW, vy, vh, c.littleEndian, on, P);
      }
      const nameY = vy + vh + 34;
      if (animate && st.corruptedNow) {
        markup += swapAt(
          at,
          text(vx + vw / 2, nameY, leaf.label, g.nameSize, col, "middle"),
          text(vx + vw / 2, nameY, leaf.label, g.nameSize, P.error, "middle")
        );
      } else {
        const nameCol = isCorrupted ? P.error : on ? col : P.grey;
        markup += text(vx + vw / 2, nameY, leaf.label, g.nameSize, nameCol, "middle");
      }
      out += st.keepBright ? markup : dim(c, leaf.group || leaf.name, markup);
    }
    for (const label of g.typeLabels) {
      const on = liveByName.get(label.name) ?? false;
      const color = on ? typeColour(c, label.type) : P.deadStroke;
      const pill2 = typeLabel(c, label.cx, label.top, label.type, LABEL.memory, color);
      out += keepBrightByName.get(label.name) ? pill2 : dim(c, label.name, pill2);
    }
    return out;
  }
  function flight(opts) {
    const end = opts.end ?? opts.begin + opts.dur;
    const hideAt = opts.hideAt ?? end;
    const ease = opts.ease ?? STANDARD;
    const memAttr = opts.dataMemEnd ? { "data-mem-end": opts.dataMemEnd } : void 0;
    let out = "";
    if (opts.trail) {
      const t = opts.trail;
      const peak = t.opacity ?? 0.5;
      const trailIn = t.fadeIn ?? 0.2;
      const trailOut = t.fadeOut ?? 0.25;
      const trailOutAt = t.fadeOutAt ?? end;
      const trailMemAttr = t.dataMemEnd ?? opts.dataMemEnd;
      const memTag = trailMemAttr ? ` data-mem-end="${trailMemAttr}"` : "";
      out += `<g opacity="0">` + animateValue({ attributeName: "opacity", from: 0, to: peak, dur: trailIn, begin: opts.begin }) + animateValue({ attributeName: "opacity", from: peak, to: 0, dur: trailOut, begin: trailOutAt }) + `<path${memTag} d="${opts.path}" fill="none" stroke="${t.color}" stroke-width="${t.width ?? 2.4}"/></g>`;
    }
    const appear = opts.fadeIn !== void 0 ? animateValue({ attributeName: "opacity", from: 0, to: 1, dur: opts.fadeIn, begin: opts.begin }) : setAttr("opacity", 1, opts.begin);
    out += `<g opacity="0">${appear}${setAttr("opacity", 0, hideAt)}` + opts.token + animateMotion({
      path: opts.path,
      begin: opts.begin,
      dur: opts.dur,
      ease,
      attrs: memAttr
    }) + "</g>";
    return out;
  }
  function valueToken(c, value, color, addresses = []) {
    const half = Math.max(28, String(value).length * c.g.paneChar / 2 + 12);
    const size = c.g.paneSize;
    const box = rect(-half, -25, 2 * half, 50, c.P.panel, color, 9);
    if (!addresses.length) return box + text(0, 11, value, size, c.P.fg, "middle");
    return box + lettered(
      -value.length * c.g.paneChar / 2,
      11,
      { pane: value, addresses },
      [0, value.length],
      size,
      () => c.P.fg,
      (x, [s, e]) => text(x, 11, value.slice(s, e), size, c.P.fg)
    );
  }
  function valueBox(c, value, color, path, begin, travel, end, addresses = []) {
    return flight({
      path,
      begin,
      dur: travel,
      end,
      fadeIn: 0.12,
      hideAt: end,
      token: valueToken(c, value, color, addresses),
      trail: {
        color,
        width: 3,
        opacity: 0.55,
        fadeIn: 0.25,
        fadeOut: 0.2,
        fadeOutAt: end - 0.2
      }
    });
  }
  function transfers(c) {
    const { g, P, op } = c;
    if (!op) return "";
    const at = arrival(op);
    const begin = departure(op);
    const ty = g.ty - 11;
    const below = g.below;
    const spanCentre = (span) => g.tx + (span[0] + span[1]) / 2 * c.g.paneChar;
    const p = (...values) => values.map(round).join(" ");
    if (op.kind === "read") {
      const [sx, sy] = valueCentre(g.box(op.name));
      const dx = spanCentre(op.span);
      return valueBox(
        c,
        op.value,
        P.read,
        `M ${p(sx, sy)} C ${p(sx, below)}, ${p(dx, below)}, ${p(dx, ty)}`,
        begin,
        T.travel,
        at,
        addressesIn(op.value, g.cellsOf(op.name))
      );
    }
    if (op.kind === "addr") {
      const cell = g.cellsOf(op.name)[0];
      const [sx, sy] = labelCentre(cell);
      const dx = spanCentre(op.span);
      const side = cell.x - 20;
      return valueBox(
        c,
        op.value,
        P.read,
        `M ${p(sx, sy)} C ${p(side, sy)}, ${p(side, cell.y + cell.h)}, ${p(side, below)} C ${p(side, ty)}, ${p(dx, ty - 60)}, ${p(dx, ty)}`,
        begin,
        T.travel,
        at,
        [[0, op.value.length]]
      );
    }
    if (op.kind === "write" || op.kind === "pass") {
      const sx = spanCentre(op.span);
      const [ex, ey] = valueCentre(g.box(op.name));
      return valueBox(
        c,
        op.value,
        P.write,
        `M ${p(sx, ty)} C ${p(sx, below)}, ${p(ex, below)}, ${p(ex, ey)}`,
        begin,
        T.travel,
        at,
        addressesIn(op.value, g.cellsOf(op.name))
      );
    }
    if (op.kind === "bind") {
      const tag = g.tags.find((t) => t.name === op.name);
      const sx = spanCentre(op.destination);
      const ey = tag.y - tag.style.size / 2 + 4;
      return valueBox(
        c,
        op.name,
        tag.color,
        `M ${p(sx, ty)} C ${p(sx, ty - 70)}, ${p(tag.cx, ey + 70)}, ${p(tag.cx, ey)}`,
        begin,
        T.travel,
        at
      );
    }
    return "";
  }
  function linkMarkup(c, l, { grow = null, fadeOut = null } = {}) {
    const [x, y] = l.head;
    const color = l.from.color;
    const head = arrowhead(x, y, 90, color, 11, 6.5);
    const growing = grow !== null ? ` data-grow="${round(grow)}"` : "";
    const dash = "ref" in l.from && l.from.ref && grow === null ? ' stroke-dasharray="9 6"' : "";
    return dim(
      c,
      l.from.name,
      `<g>` + (fadeOut !== null ? fade(1, 0, 0.3, fadeOut) : "") + `<path d="${l.d}" fill="none" stroke="${c.P.bg}" stroke-width="9"${growing}/><path d="${l.d}" fill="none" stroke="${color}" stroke-width="2.5"${growing}${dash}/>` + (grow !== null ? `<g opacity="0">${fade(0, 1, 0.15, grow + 0.5)}${head}</g>` : head) + "</g>"
    );
  }
  function slide(c, moving, from) {
    const { g, step, prev } = c;
    const name = moving.from.name;
    const old = links(g, { ...step, targets: { ...step.targets, [name]: from } }).find((l) => l.from.name === name);
    const shape = (l) => l.d.replace(/-?[\d.]+/g, "#");
    if (!old || shape(old) !== shape(moving)) return null;
    const stays = (prev == null ? void 0 : prev.targets[name]) === from;
    const at = arrival(c.op);
    const begin = at + (stays ? 0 : 0.35);
    const morph = animateValue({ attributeName: "d", from: old.d, to: moving.d, dur: 0.7, begin });
    const [hx, hy] = moving.head;
    const offset = `${round(old.head[0] - hx)} ${round(old.head[1] - hy)}`;
    return dim(
      c,
      name,
      `<g${stays ? "" : ' opacity="0"'}>${stays ? "" : fade(0, 1, 0.25, at)}<path d="${old.d}" fill="none" stroke="${c.P.bg}" stroke-width="9">${morph}</path><path d="${old.d}" fill="none" stroke="${moving.from.color}" stroke-width="2.5">${morph}</path><g transform="translate(${offset})">` + animateTransform({ type: "translate", from: offset, to: "0 0", begin, dur: 0.7 }) + `${arrowhead(hx, hy, 90, moving.from.color, 11, 6.5)}</g></g>`
    );
  }
  function arrows(c) {
    const { g, step, prev, op } = c;
    const now = links(g, step);
    const writesPointer = fills(op) && g.cellsOf(op.name).some((l) => l.kind === "ptr");
    if (writesPointer && prev) {
      const at = arrival(op);
      const changed = new Set(g.cellsOf(op.name).map((l) => l.name));
      const from = slideOf(op);
      const slid = new Map(
        now.flatMap((l) => from && changed.has(l.from.name) ? [[l.from.name, slide(c, l, from)]] : [])
      );
      let out2 = "";
      for (const l of links(g, prev)) {
        if (slid.get(l.from.name) && prev.targets[l.from.name] === from) continue;
        out2 += linkMarkup(c, l, changed.has(l.from.name) ? { fadeOut: at } : {});
      }
      for (const l of now) {
        if (changed.has(l.from.name)) out2 += slid.get(l.from.name) ?? linkMarkup(c, l, { grow: at + 0.1 });
      }
      return out2;
    }
    let out = now.map((l) => linkMarkup(c, l)).join("");
    if (op && op.kind === "deref") {
      const l = now.find((link) => link.from.name === op.via);
      if (l) {
        out += dim(
          c,
          l.from.name,
          `<path d="${l.d}" fill="none" stroke="${l.from.color}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`
        );
      }
    }
    return out;
  }
  function routedArrows(c, opts) {
    const { g, P, step, prev, op, animate } = c;
    const { posOf, byteW, punNames, activeArcPtrs } = opts;
    const at = op ? arrival(op) : 0;
    const assignCrossTracks = (list) => {
      const cross = list.filter((l) => Math.abs(l.from.y - posOf(l.to.address).y) >= 1).sort((a, b) => a.from.address - b.from.address || a.to.address - b.to.address);
      const tracks = /* @__PURE__ */ new Map();
      cross.forEach((l, i) => tracks.set(l, i));
      return tracks;
    };
    const arcGeom = (l, isPun, crossTrack) => {
      const toPos = posOf(l.to.address);
      const ex = isPun ? toPos.x + byteW * 0.5 : l.head[0];
      const ey = toPos.y - 26;
      if (Math.abs(l.from.y - toPos.y) < 1) {
        const sx2 = l.from.x + l.from.w / 2;
        const sy2 = l.from.y - 2;
        const apex = toPos.y - 92 - l.level * 36;
        return {
          d: `M ${round(sx2)} ${round(sy2)} C ${round(sx2)} ${round(apex)}, ${round(ex)} ${round(apex)}, ${round(ex)} ${round(ey - 8)}`,
          hx: ex,
          hy: ey
        };
      }
      const gx = Math.max(10, g.memX - 24 - crossTrack * 14);
      const topY = toPos.y - 54 - crossTrack * 18;
      const hasLeftSibling = l.from.x > g.memX + 1;
      if (!hasLeftSibling && l.from.y > toPos.y) {
        const sx2 = l.from.x;
        const sy2 = l.from.y + l.from.h * 0.5;
        const r2 = Math.min(18, Math.max(6, sx2 - gx), Math.max(6, (sy2 - topY) / 2));
        const er2 = Math.min(16, Math.max(6, (ex - gx) / 2));
        return {
          d: `M ${round(sx2)} ${round(sy2)} Q ${round(gx)} ${round(sy2)}, ${round(gx)} ${round(sy2 - r2)} L ${round(gx)} ${round(topY + r2)} Q ${round(gx)} ${round(topY)}, ${round(gx + r2)} ${round(topY)} L ${round(ex - er2)} ${round(topY)} Q ${round(ex)} ${round(topY)}, ${round(ex)} ${round(ey - 8)}`,
          hx: ex,
          hy: ey
        };
      }
      const sx = l.from.x + l.from.w / 2;
      const sy = l.from.y - 2;
      const laneY = l.from.y - 34 - crossTrack * 14;
      const dir = topY < laneY ? -1 : 1;
      const r = Math.min(12, Math.abs(topY - laneY) / 2, Math.max(4, (sx - gx) / 2));
      const er = Math.min(16, Math.max(6, (ex - gx) / 2));
      return {
        d: `M ${round(sx)} ${round(sy)} L ${round(sx)} ${round(laneY + 8)} Q ${round(sx)} ${round(laneY)}, ${round(sx - 8)} ${round(laneY)} L ${round(gx + r)} ${round(laneY)} Q ${round(gx)} ${round(laneY)}, ${round(gx)} ${round(laneY + dir * r)} L ${round(gx)} ${round(topY - dir * r)} Q ${round(gx)} ${round(topY)}, ${round(gx + r)} ${round(topY)} L ${round(ex - er)} ${round(topY)} Q ${round(ex)} ${round(topY)}, ${round(ex)} ${round(ey - 8)}`,
        hx: ex,
        hy: ey
      };
    };
    const arcFor = (l, isPun, crossTrack, arcOpts = {}) => {
      const col = l.from.color;
      const { d, hx, hy } = arcGeom(l, isPun, crossTrack);
      const grow = arcOpts.grow != null ? ` data-grow="${round(arcOpts.grow)}"` : "";
      const head = arrowhead(hx, hy, 90, col, 10, 6);
      const body = "<g>" + (arcOpts.fadeOut != null ? fade(1, 0, 0.3, arcOpts.fadeOut) : "") + `<path d="${d}" fill="none" stroke="${P.bg}" stroke-width="9"${grow}/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.6"${grow}/>` + (arcOpts.grow != null ? `<g opacity="0">${fade(0, 1, 0.15, arcOpts.grow + 0.47)}${head}</g>` : head) + "</g>";
      return arcOpts.keepBright ? body : dim(c, l.from.name, body);
    };
    const now = links(g, step);
    const nowTracks = assignCrossTracks(now);
    const writesPtr = animate && (op == null ? void 0 : op.kind) === "write" && g.cellsOf(op.name).some((l) => l.kind === "ptr");
    if (writesPtr && prev) {
      const prevPuns = opts.prevPunNames ? opts.prevPunNames() : punNames;
      const changed = new Set(g.cellsOf(op.name).map((l) => l.name));
      const prevLinks = links(g, prev);
      const prevTracks = assignCrossTracks(prevLinks);
      let out2 = "";
      for (const l of prevLinks) {
        const isOutgoing = changed.has(l.from.name);
        const isPun = isOutgoing ? prevPuns.has(l.from.name) : punNames.has(l.from.name);
        out2 += arcFor(l, isPun, prevTracks.get(l) ?? 0, {
          ...isOutgoing ? { fadeOut: at } : {},
          keepBright: activeArcPtrs.has(l.from.name)
        });
      }
      for (const l of now) {
        if (changed.has(l.from.name)) {
          out2 += arcFor(l, punNames.has(l.from.name), nowTracks.get(l) ?? 0, {
            grow: at + 0.08,
            keepBright: activeArcPtrs.has(l.from.name)
          });
        }
      }
      return out2;
    }
    let out = now.map(
      (l) => arcFor(l, punNames.has(l.from.name), nowTracks.get(l) ?? 0, {
        keepBright: activeArcPtrs.has(l.from.name)
      })
    ).join("");
    if (animate && (op == null ? void 0 : op.kind) === "deref") {
      const l = now.find((link) => link.from.name === op.via);
      if (l) {
        const isPun = punNames.has(l.from.name);
        const { d } = arcGeom(l, isPun, nowTracks.get(l) ?? 0);
        const pulsePath = `<path d="${d}" fill="none" stroke="${l.from.color}" stroke-width="7" stroke-linecap="round" data-follow="${T.prepare}"/>`;
        out += isPun ? pulsePath : dim(c, l.from.name, pulsePath);
      }
    }
    return out;
  }
  function output(c) {
    const { g, P, S, step, prev, op } = c;
    if (!step.stdout) return "";
    const [ox, oy] = g.out;
    const label = S.output;
    const vx = ox + (label.length + 1) * 26 * CHAR;
    const printing = op && op.kind === "print";
    const shown = printing && prev ? prev.stdout : step.stdout;
    let out = (printing && (!prev || !prev.stdout) ? `<g opacity="0">${fade(0, 1, 0.25)}` : "<g>") + text(ox, oy, label, 26, P.muted) + "</g>";
    shown.split("\n").forEach((line, i) => {
      out += text(vx, oy + i * 36, line, c.g.paneSize, P.fg);
    });
    if (printing && op.kind === "print") {
      const lines = shown.split("\n");
      const x = vx + lines[lines.length - 1].length * c.g.paneChar;
      const y = oy + (lines.length - 1) * 36;
      const sx = g.tx + (op.span[0] + op.span[1]) / 2 * c.g.paneChar;
      const w = op.value.length * c.g.paneChar;
      const p = (...values) => values.map(round).join(" ");
      out += valueBox(
        c,
        op.value.trim() ? op.value : glyphs(op.value),
        P.muted,
        `M ${p(sx, g.ty - 11)} C ${p(sx, y - 30)}, ${p(x + w / 2, g.ty + 20)}, ${p(x + w / 2, y - 11)}`,
        0.2,
        0.7,
        0.9
      );
      out += `<g opacity="0">${show(0.9)}${text(x, y, op.value, c.g.paneSize, P.fg)}</g>`;
    }
    return out;
  }
  function signCopies(m, step) {
    const { op } = step;
    if ((op == null ? void 0 : op.kind) !== "convert") return 0;
    const from = integerOf(m.trace, op.from);
    return from.signed ? Math.max(0, integerOf(m.trace, op.to).size - from.size) : 0;
  }
  function activeBitAction(c) {
    var _a;
    const { step, prev, m } = c;
    const op = step.op;
    if ((op == null ? void 0 : op.kind) === "convert") {
      const beforeVal = prev ? convertOperand(prev, op) : null;
      const afterVal = integerLiteral(op.value);
      if (beforeVal === null || afterVal === null) return null;
      const fromInfo = integerOf(m.trace, op.from);
      const toInfo = integerOf(m.trace, op.to);
      let kind = "reinterpret";
      let signBit;
      if (toInfo.size < fromInfo.size) {
        kind = "narrow";
      } else if (toInfo.size > fromInfo.size) {
        if (fromInfo.signed) {
          kind = "sign-extend";
          signBit = fromInfo.wrap(beforeVal) < 0n ? 1 : 0;
        } else {
          kind = "zero-extend";
        }
      }
      return { kind, signBit, fromType: op.from, toType: op.to, fromInfo, toInfo, beforeVal, afterVal };
    }
    if ((op == null ? void 0 : op.kind) === "eval" || (op == null ? void 0 : op.kind) === "print") {
      const value = integerLiteral(op.value);
      const type = resultType(step);
      if (value === null || !type) return null;
      const operation = bitwiseOperation(m.trace, prev, step);
      if (operation) return { kind: "bitwise", operation, type, info: operation.info, afterVal: operation.result };
      return { kind: "value", type, info: integerOf(m.trace, type), value };
    }
    if (op && (op.kind === "read" || op.kind === "write")) {
      const value = integerLiteral(op.value);
      if (value === null) return null;
      const type = ((_a = m.leaves.find((l) => l.name === op.name)) == null ? void 0 : _a.type) ?? "int";
      return { kind: "value", type, info: integerOf(m.trace, type), value };
    }
    const literals = op === null ? (step.types ?? []).filter((t) => !t.slot) : [];
    if (literals.length === 1) {
      const value = integerLiteral(step.pane.slice(...literals[0].span));
      if (value !== null) {
        const { type } = literals[0];
        return { kind: "value", type, info: integerOf(m.trace, type), value };
      }
    }
    return null;
  }
  const STAGGER = 0.2;
  const TRAVEL = 0.55;
  const signSeconds = (copies2) => (copies2 - 1) * STAGGER + TRAVEL + 0.7;
  function bitStepSeconds(m, i) {
    const { steps } = m;
    const step = steps[i];
    const op = step.op;
    if ((op == null ? void 0 : op.kind) === "convert") {
      const copies2 = signCopies(m, step);
      const signDone = copies2 > 0 ? arrival(op) + signSeconds(copies2) : 0;
      return step.hold + Math.max(opSeconds(op), signDone);
    }
    return stepSeconds(steps, i);
  }
  function headerFor(val) {
    if (val === null || val === void 0) return null;
    return String(val);
  }
  function bytesFor(val, size, littleEndian) {
    if (val === null || val === void 0) return Array.from({ length: size }, () => null);
    if (typeof val === "number") return encodeBytes(BigInt(val), size, littleEndian);
    return Array.from({ length: size }, () => "?");
  }
  function memory(c, padId) {
    const { g, step, prev, op, littleEndian } = c;
    const writing = new Set(op && op.kind === "write" ? g.cellsOf(op.name).map((l) => l.name) : []);
    return renderByteMemory(c, {
      padId,
      stateOf(leaf) {
        const before = prev ? prev.values[leaf.name] : null;
        const after = step.values[leaf.name];
        const beforeBytes = bytesFor(before, leaf.size, littleEndian);
        const afterBytes = bytesFor(after, leaf.size, littleEndian);
        const bytes = afterBytes.map((b, k) => ({
          before: beforeBytes[k],
          after: b
        }));
        return {
          beforeHeader: headerFor(before),
          afterHeader: headerFor(after),
          bytes,
          changing: writing.has(leaf.name)
        };
      }
    });
  }
  const BIT_FONT = 24;
  const HEX_FONT = 21;
  const RESULT_FONT = 25;
  const CARD_PAD_X = 16;
  const CARD_PAD_Y = 12;
  function bench(squeeze) {
    const step = BIT_FONT * CHAR * squeeze;
    const gap = Math.sqrt(squeeze);
    const nibbleGap = 7 * gap;
    return { squeeze, step, nibble: 4 * step, nibbleGap, byte: 8 * step + nibbleGap, byteGap: 14 * gap };
  }
  const RESULT_GAP = 16;
  const labelWidth = (label) => (typeof label === "number" ? label : label.length) * RESULT_FONT * CHAR;
  const slotsWidth = (b, bytes) => bytes * b.byte + Math.max(0, bytes - 1) * b.byteGap;
  const cardWidth = (b, bytes, label) => slotsWidth(b, bytes) + RESULT_GAP + labelWidth(label) + 2 * CARD_PAD_X;
  function fittedBench(bytes, label, room, floor) {
    for (let squeeze = 1; squeeze > floor; squeeze -= 0.01) {
      const b = bench(squeeze);
      if (cardWidth(b, bytes, label) <= room) return b;
    }
    return bench(floor);
  }
  const ARC_RISE = 9;
  const BASE_CARD_OFFSET = 24;
  const ARC_CARD_OFFSET = 35;
  const stackLabelChars = (values) => Math.max(...values.map((value) => String(value).length)) + 2;
  const workbenchExtent = weakMemo((m) => {
    const sizes = m.leaves.map((l) => l.size);
    let labelChars = 0;
    let arcs = 0;
    let combines = false;
    for (const [i, step] of m.steps.entries()) {
      const operation = bitwiseOperation(m.trace, m.steps[i - 1] ?? null, step);
      if (operation && isCombining(operation)) {
        combines = true;
        labelChars = Math.max(labelChars, stackLabelChars(operation.operands));
      }
      arcs = Math.max(arcs, signCopies(m, step));
      for (const part of step.types ?? []) sizes.push(integerOf(m.trace, part.type).size);
      const { op } = step;
      if ((op == null ? void 0 : op.kind) === "convert") sizes.push(integerOf(m.trace, op.from).size, integerOf(m.trace, op.to).size);
      if (op && "value" in op) {
        labelChars = Math.max(labelChars, op.value.length + 2);
      } else if (op === null) {
        const literals = (step.types ?? []).filter((t) => !t.slot);
        if (literals.length === 1) {
          const value = integerLiteral(step.pane.slice(...literals[0].span));
          if (value !== null) labelChars = Math.max(labelChars, String(value).length + 2);
        }
      }
    }
    const cardOffset = arcs > 0 ? ARC_CARD_OFFSET + (arcs - 1) * ARC_RISE : BASE_CARD_OFFSET;
    const cardHeight = combines ? STACK_HEIGHT : CARD_HEIGHT;
    return { bytes: Math.max(1, ...sizes), labelChars, cardOffset, cardHeight };
  });
  const bitCx = (b, x, i) => x + (i < 4 ? 0 : b.nibble + b.nibbleGap) + (i % 4 + 0.5) * b.step;
  const bitsOf = (byte) => byte.toString(2).padStart(8, "0");
  const byteGroup = (byte, content) => `<g class="cv-bit-byte" data-bits="${bitsOf(byte)}">${content}</g>`;
  const drawBit = (b, cx, y, bit, colour2) => {
    const squeeze = b.squeeze === 1 ? "" : ` scale(${round(b.squeeze)} 1)`;
    return `<g transform="translate(${round(cx)} 0)${squeeze}">${text(0, y, bit, BIT_FONT, colour2, "middle")}</g>`;
  };
  const drawBits = (b, x, y, byte, ink, motion = (markup) => markup) => [...bitsOf(byte)].map((bit, i) => motion(drawBit(b, bitCx(b, x, i), y, bit, ink(bit, i)), i)).join("");
  function drawHex(b, x, y, byte, colour2) {
    const hex = hexByte(byte);
    return text(x + b.nibble / 2, y, hex[0], HEX_FONT, colour2, "middle") + text(x + b.nibble + b.nibbleGap + b.nibble / 2, y, hex[1], HEX_FONT, colour2, "middle");
  }
  const drawByte = (b, x, yBits, yHex, byte, ink) => byteGroup(
    byte,
    drawBits(b, x, yBits, byte, (_, i) => i === 0 && ink.msb ? ink.msb : ink.bits) + drawHex(b, x, yHex, byte, ink.hex)
  );
  const LENS = 1.5;
  const BOX_TOP = BIT_FONT * 0.78 + 4;
  const CARD_HEIGHT = Math.ceil(CARD_PAD_Y + BOX_TOP + 34 + CARD_PAD_Y + 2);
  const STACK_ROW = 31;
  const STACK_RULE = 9;
  const STACK_HEIGHT = Math.ceil(CARD_PAD_Y + BOX_TOP + 2 * STACK_ROW + STACK_RULE + CARD_PAD_Y);
  function signFrame(b, x, yBits, stroke, fill = "none") {
    return rect(bitCx(b, x, 0) - b.step / 2 - 3, yBits - BOX_TOP, b.step + 6, BOX_TOP + 6, fill, stroke, 4, 1.8);
  }
  function arrowheadAt(tipX, tipY, dx, dy, color) {
    return arrowhead(tipX, tipY, Math.atan2(dy, dx) * 180 / Math.PI, color);
  }
  function workbench(c) {
    const inner = workbenchInner(c);
    return inner ? `<g class="cv-bits-workbench">${inner}</g>` : "";
  }
  function workbenchInner(c) {
    const act = activeBitAction(c);
    if (!act) return "";
    const { g, P, animate, op } = c;
    const cardTop = g.ty + workbenchExtent(c.m).cardOffset;
    const yBits = cardTop + CARD_PAD_Y + BOX_TOP;
    const yHex = yBits + 34;
    const cardBottom = cardTop + CARD_HEIGHT;
    const yRes = cardTop + CARD_HEIGHT / 2 + RESULT_FONT * 0.34;
    const paneInnerW = g.pane.w - 48;
    const byteCount = "info" in act ? act.info.size : Math.max(act.fromInfo.size, act.toInfo.size);
    const label = act.kind === "value" ? `= ${act.value}` : `→ ${act.afterVal}`;
    const stacked = act.kind === "bitwise" && isCombining(act.operation);
    const beside = stacked ? stackLabelChars([...act.operation.operands, act.afterVal]) : label;
    const wb = fittedBench(byteCount, beside, paneInnerW, g.squeeze);
    const slotsW = slotsWidth(wb, byteCount);
    const contentW = slotsW + RESULT_GAP + labelWidth(beside);
    const cardW = Math.min(paneInnerW, contentW + 2 * CARD_PAD_X);
    const cardX = g.tx + (paneInnerW - cardW) / 2;
    const startX = cardX + (cardW - contentW) / 2;
    const rightAnchor = startX + slotsW;
    const slotX = (bytesFromLSB) => rightAnchor - (bytesFromLSB + 1) * wb.byte - bytesFromLSB * wb.byteGap;
    const card = (height = CARD_HEIGHT) => rect(cardX, cardTop, cardW, height, P.panel, P.gapStroke, 8, 1.5);
    const reveal = (at2, markup) => animate && at2 > 0 ? `<g opacity="0">${fade(0, 1, 0.22, at2)}${markup}</g>` : markup;
    const swap = (at2, before, after) => swapAt(at2, before, after, animate);
    const result = (at2, textLabel, color) => reveal(at2, text(rightAnchor + RESULT_GAP, yRes, textLabel, RESULT_FONT, color));
    const plainValue = (value, info, hexInk) => {
      const bytes = toBytesMSB(value, info.size);
      let out2 = "";
      bytes.forEach((b, idx) => {
        out2 += drawByte(wb, slotX(bytes.length - 1 - idx), yBits, yHex, b, { bits: P.fg, hex: hexInk });
      });
      return out2;
    };
    if (act.kind === "value") {
      const col = typeColour(c, act.type);
      let appearAt = 0;
      if (animate && copies(c.m.steps, c.index)) {
        appearAt = copyBegin(c.m.steps, c.index) + T.copyTravel;
      } else if (animate && (op == null ? void 0 : op.kind) === "read") {
        appearAt = arrival(op);
      }
      return reveal(
        appearAt,
        card() + plainValue(act.value, act.info, col) + text(rightAnchor + RESULT_GAP, yRes, label, RESULT_FONT, col)
      );
    }
    if (act.kind === "bitwise") {
      const { operation, info } = act;
      const { operator, operands } = operation;
      const work = animate ? workSpan(op) : null;
      const at2 = op ? arrival(op) : T.evaluate;
      const cxOf = (k) => bitCx(wb, slotX(Math.floor(k / 8)), 7 - k % 8);
      const row = (value, y, ink2, motion = (markup) => markup, under = () => "") => toBytesMSB(value, info.size).map((byte, idx, { length }) => {
        const fromLSB = length - 1 - idx;
        const x = slotX(fromLSB);
        const moved2 = (markup, i) => motion(markup, fromLSB * 8 + 7 - i, bitsOf(byte)[i]);
        return byteGroup(byte, drawBits(wb, x, y, byte, ink2, moved2) + under(byte, x));
      }).join("");
      const hexIn = (colour2) => (byte, x) => drawHex(wb, x, yHex, byte, colour2);
      if (!isColumnwise(operation)) {
        const after = row(act.afterVal, yBits, () => P.write, void 0, hexIn(P.write));
        if (!work) return card() + after + result(0, label, P.write);
        const width = info.size * 8;
        const by = Number(operands[1]) * (operator === "<<" ? 1 : -1);
        const inside2 = (k) => k >= 0 && k < width;
        const seconds = work.end - work.begin;
        const slide2 = { begin: work.begin + 0.3 * seconds, dur: 0.45 * seconds };
        const before = row(operands[0], yBits, () => P.fg, (markup, k, bit) => {
          if (inside2(k + by)) return glide$1(markup, cxOf(k + by) - cxOf(k), slide2.begin, slide2.dur);
          const dropped = drawBit(wb, cxOf(k), yBits, bit, P.error);
          return `<g>${hide(work.begin)}${markup}</g><g opacity="0">${show(work.begin)}<g>${fade(1, 0, 0.2 * seconds, work.begin + 0.1 * seconds)}${dropped}</g></g>`;
        }, hexIn(P.fg));
        const filled = row(act.afterVal, yBits, () => P.write, (markup, k) => inside2(k - by) ? "" : reveal(slide2.begin + slide2.dur, markup));
        return card() + swap(at2, before + filled, after) + result(at2 + 0.18, label, P.write);
      }
      const { single, turn, land } = columnTurns(operation);
      const start = (work == null ? void 0 : work.begin) ?? 0;
      const landOf = (k) => start + land(k);
      const yRow = (index) => yBits + index * STACK_ROW + (index === 2 ? STACK_RULE : 0);
      const during = (k, markup) => `<g opacity="0">${show(start + turn(k).begin)}${hide(start + turn(k).end)}${markup}</g>`;
      const outside = (k, markup) => `<g>${hide(start + turn(k).begin)}${show(start + turn(k).end)}${markup}</g>`;
      const landing2 = (y) => (markup, k) => work ? `<g opacity="0">${show(landOf(k))}${pulseAbout(cxOf(k), y - BIT_FONT / 3, markup, landOf(k))}</g>` : markup;
      const lastRow = stacked ? 2 : 0;
      const top = yBits - BOX_TOP + 1;
      const bottom = yRow(lastRow) + 7;
      const bitOf = (value, k) => String(value >> BigInt(k) & 1n);
      const left = cxOf(info.size * 8 - 1) - wb.step / 2 - 2;
      const alike = work ? during(single, rect(left, top, cxOf(single) + wb.step / 2 + 2 - left, bottom - top, P.readFill, P.read, 5, 1.8)) : "";
      const lens = (k) => {
        const landed = land(k) + start;
        const middle = (top + bottom) / 2;
        const operandBits = operands.map((value, i) => text(0, yRow(i), bitOf(value, k), BIT_FONT, P.fg, "middle"));
        const resultBit = text(0, yRow(lastRow), bitOf(act.afterVal, k), BIT_FONT, P.write, "middle");
        const content = stacked ? `${operandBits.join("")}<g opacity="0">${show(landed)}${pulseAbout(0, yRow(lastRow) - BIT_FONT / 3, resultBit, landed)}</g>` : swapAt(landed, operandBits[0], pulseAbout(0, yBits - BIT_FONT / 3, resultBit, landed));
        const width = BIT_FONT * CHAR + 6;
        return during(
          k,
          `<g transform="translate(${round(cxOf(k))} ${round(middle)}) scale(${LENS}) translate(0 ${round(-middle)})">${rect(-width / 2, top, width, bottom - top, P.panel, "none", 4, 0)}${rect(-width / 2, top, width, bottom - top, P.readFill, P.read, 4, 1.6)}${content}</g>`
        );
      };
      const lenses = work ? Array.from({ length: single }, (_, k) => lens(k)).join("") : "";
      if (!stacked) {
        const after = row(act.afterVal, yBits, () => P.write, landing2(yBits), (byte, x) => reveal(at2, drawHex(wb, x, yHex, byte, P.write)));
        const before = !work ? "" : row(
          operands[0],
          yBits,
          () => P.fg,
          (markup, k) => `<g>${hide(landOf(k))}${markup}</g>`,
          (byte, x) => `<g>${hide(at2)}${drawHex(wb, x, yHex, byte, P.fg)}</g>`
        );
        return card() + alike + before + after + lenses + result(at2 + 0.18, label, P.write);
      }
      const ink = (lit) => (bit) => bit === "1" ? lit : P.muted;
      const operandRow = (value, y) => row(value, y, ink(P.fg), (markup, k, bit) => work && k >= single ? outside(k, markup) + during(k, drawBit(wb, cxOf(k), y, bit, P.read)) : markup);
      const labelX = rightAnchor + RESULT_GAP;
      const ruleY = yRow(1) + STACK_RULE + 2;
      return card(STACK_HEIGHT) + alike + operands.map((value, i) => operandRow(value, yRow(i)) + text(labelX + labelWidth("= "), yRow(i), value, RESULT_FONT, P.muted)).join("") + text(labelX, yRow(1), operator, RESULT_FONT, P.read) + `<line x1="${round(slotX(byteCount - 1))}" y1="${ruleY}" x2="${round(rightAnchor)}" y2="${ruleY}" stroke="${P.gapStroke}" stroke-width="2"/>` + row(act.afterVal, yRow(2), ink(P.write), landing2(yRow(2))) + reveal(at2, text(labelX, yRow(2), `= ${act.afterVal}`, RESULT_FONT, P.write)) + lenses;
    }
    const fromBytes = toBytesMSB(act.beforeVal, act.fromInfo.size);
    const toBytes = toBytesMSB(act.afterVal, act.toInfo.size);
    const fromCol = typeColour(c, act.fromType);
    const toCol = typeColour(c, act.toType);
    const at = op ? arrival(op) : T.evaluate;
    let out = card();
    if (act.kind === "narrow") {
      const keep = toBytes.length;
      fromBytes.forEach((b, idx) => {
        const lsbPos = fromBytes.length - 1 - idx;
        const bx = slotX(lsbPos);
        if (lsbPos < keep) {
          out += drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
          return;
        }
        const dropped = `<g opacity="0.48">` + drawByte(wb, bx, yBits, yHex, b, { bits: P.error, hex: P.error }) + `<line x1="${round(bx + 4)}" y1="${round(yBits - BIT_FONT * 0.85)}" x2="${round(bx + wb.byte - 4)}" y2="${round(yHex + 4)}" stroke="${P.error}" stroke-width="2"/></g>`;
        out += animate ? `<g>${hide(at)}${drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: fromCol })}</g><g opacity="0">${show(at)}${animateTransform({ type: "translate", from: "0 -6", to: "0 0", begin: at, dur: 0.32, ease: null })}${dropped}</g>` : dropped;
      });
      const cutX = slotX(keep - 1) - wb.byteGap / 2;
      out += reveal(
        at - 0.15,
        `<line x1="${round(cutX)}" y1="${cardTop + 6}" x2="${round(cutX)}" y2="${cardBottom - 6}" stroke="${P.error}" stroke-width="2.2" stroke-dasharray="5 4"/>`
      );
      return out + result(at + 0.34, label, toCol);
    }
    if (act.kind === "zero-extend") {
      toBytes.forEach((b, idx) => {
        const lsbPos = toBytes.length - 1 - idx;
        const isExt = lsbPos >= fromBytes.length;
        const block = drawByte(wb, slotX(lsbPos), yBits, yHex, b, {
          bits: isExt ? P.muted : P.fg,
          hex: isExt ? P.muted : toCol
        });
        if (!isExt) out += block;
        else if (animate) out += `<g opacity="0">${fade(0, 1, 0.35, at)}${block}</g>`;
        else out += block;
      });
      return out + result(at + 0.35, label, toCol);
    }
    if (act.kind === "sign-extend") {
      const ext = act.signBit === 1 ? { stroke: P.write, fill: P.writeFill } : { stroke: P.read, fill: P.readFill };
      const srcX = slotX(fromBytes.length - 1);
      const msbX = bitCx(wb, srcX, 0);
      const litAt2 = Math.max(0.2, at - 0.25);
      fromBytes.forEach((b, idx) => {
        const lsbPos = fromBytes.length - 1 - idx;
        const bx = slotX(lsbPos);
        if (lsbPos !== fromBytes.length - 1) {
          out += drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
          return;
        }
        const lit = signFrame(wb, bx, yBits, ext.stroke, ext.fill) + drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol, msb: ext.stroke });
        const plain = drawByte(wb, bx, yBits, yHex, b, { bits: P.fg, hex: toCol });
        out += animate ? swap(litAt2, plain, pulseAbout(msbX, yBits - 8, lit, litAt2)) : lit;
      });
      const extCount = toBytes.length - fromBytes.length;
      const doneAt = at + (extCount - 1) * STAGGER + TRAVEL;
      const startY = yBits - BOX_TOP - 2;
      let arcs = "";
      for (let k = 0; k < extCount; k++) {
        const lsbPos = fromBytes.length + k;
        const bx = slotX(lsbPos);
        const copy = drawByte(wb, bx, yBits, yHex, toBytes[toBytes.length - 1 - lsbPos], { bits: ext.stroke, hex: ext.stroke });
        if (!animate) {
          out += copy;
          continue;
        }
        const begin = at + k * STAGGER;
        const land = begin + TRAVEL;
        const tipX = bx + wb.byte / 2;
        const tipY = yBits - BIT_FONT - 2;
        const peakY = startY - 16 - k * ARC_RISE;
        const ctrlX = (msbX + tipX) / 2;
        const ctrlY = 2 * peakY - (startY + tipY) / 2;
        const dx = tipX - ctrlX;
        const dy = tipY - ctrlY;
        const len = Math.hypot(dx, dy) || 1;
        const ex = tipX - 7 * dx / len;
        const ey = tipY - 7 * dy / len;
        const path = (x, y) => `M ${round(msbX)} ${round(startY)} Q ${round(ctrlX)} ${round(ctrlY)}, ${round(x)} ${round(y)}`;
        arcs += `<path d="${path(ex, ey)}" fill="none" stroke="${ext.stroke}" stroke-width="2.2" stroke-linecap="round" data-grow="${round(begin)}"/>`;
        arcs += `<g opacity="0">${show(land - 0.06)}${arrowheadAt(tipX, tipY, dx, dy, ext.stroke)}</g>`;
        arcs += flight({
          path: path(tipX, tipY),
          begin,
          dur: TRAVEL,
          hideAt: land + 0.04,
          token: `<circle r="10" fill="${ext.fill}" stroke="${ext.stroke}" stroke-width="1.6"/>` + text(0, 5, String(act.signBit), 15, ext.stroke, "middle")
        });
        out += `<g opacity="0">${show(land)}${pulseAbout(tipX, yBits, copy, land)}</g>`;
      }
      if (arcs) out += `<g>${fade(1, 0, 0.32, doneAt + 0.35)}${arcs}</g>`;
      return out + result(doneAt, label, toCol);
    }
    out += swap(at, plainValue(act.beforeVal, act.fromInfo, fromCol), plainValue(act.afterVal, act.toInfo, toCol));
    return out + result(at + 0.12, label, toCol);
  }
  function bitsScene(c) {
    const { animate, P } = c;
    const { defs, padId } = hatchDefs(P);
    const oldLine = previousLine(c);
    return defs + code(c, oldLine) + tether(c, oldLine) + arrows(c) + memory(c, padId) + pane(c, animate && copies(c.m.steps, c.index)) + workbench(c) + output(c) + transfers(c);
  }
  const BITS_VIEW = {
    geometry(m, squeeze) {
      const { bytes, labelChars, cardOffset, cardHeight } = workbenchExtent(m);
      const cardW = cardWidth(bench(squeeze), bytes, labelChars);
      return {
        minByteWidth: Math.round(66 * squeeze),
        minColumnWidth: Math.max(480, Math.ceil(48 + cardW)),
        cellHeight: BYTE_CELL_HEIGHT,
        maxCellHeight: BYTE_CELL_MAX_HEIGHT,
        extraPaneHeight: cardOffset + cardHeight + 16 - 33,
        flush: true
      };
    },
    sizing: {
      minSqueeze: 0.5,
      stackBelow: 600,
      maxScale: 0.78,
      stackedMaxScale: 0.62,
      minBytePx: 30
    },
    byteOrder: true,
    scene: bitsScene,
    stepSeconds: bitStepSeconds
  };
  function scene$1(c) {
    const copying = c.animate && copies(c.m.steps, c.index);
    const oldLine = previousLine(c);
    return code(c, oldLine) + tether(c, oldLine) + arrows(c) + memory$1(c) + pane(c, copying) + output(c) + transfers(c);
  }
  function describe$1(c) {
    var _a;
    const { m, S, step } = c;
    const op = step.op;
    if (!op) return format(S.copy, { line: step.line + 1, code: m.source[step.line] });
    if (op.kind === "print" && S.blank[op.value]) return S.blank[op.value];
    if (op.kind === "clash") {
      return format(S.clash, {
        ...op,
        value: step.pane.slice(...op.span),
        slot: step.pane.slice(...op.destination)
      });
    }
    if (op.kind === "deref" && !op.via && c.prev) {
      const address = ((_a = c.prev.pane.slice(...op.span).match(/\d+/)) == null ? void 0 : _a[0]) ?? "";
      return format(S.derefAddress, { ...op, address });
    }
    if (op.kind === "read" && op.compound) return format(S.compound, { ...op, name: codeName(op.name) });
    return format(S[op.kind], op);
  }
  const DEFAULT_VIEW = {
    sizing: {
      stackBelow: STACK_BELOW,
      maxScale: MAX_SCALE
    },
    byteOrder: false,
    scene: scene$1,
    describe: describe$1,
    stepSeconds: (m, index) => stepSeconds(m.steps, index)
  };
  const JUMP = { begin: 0.05, end: 0.05 + T.jump };
  const WIDEN = { begin: JUMP.end - 0.7, dur: 0.7 };
  const frameOfKey = (name) => frameOfName({ name });
  const activations = weakMemo((m) => {
    const depth = new Map(m.frames.map((frame) => [frame.id, frame.depth]));
    const occupant = ["main"];
    const live = /* @__PURE__ */ new Set(["main"]);
    const entered = /* @__PURE__ */ new Set(["main"]);
    const last = /* @__PURE__ */ new Map();
    const held = /* @__PURE__ */ new Map();
    const cells2 = new Map(m.leaves.map((leaf) => [leaf.name, leaf]));
    const overwrite = ({ address, size }, value) => {
      for (const [at, left] of held) if (at < address + size && address < at + left.size) held.delete(at);
      if (value !== null) held.set(address, { size, value });
    };
    const out = [];
    for (const step of m.steps) {
      const op = step.op ?? null;
      const written = (name) => fills(op) && (name === op.name || name.startsWith(`${op.name}.`));
      if ((op == null ? void 0 : op.kind) === "alloc") {
        const d = depth.get(op.frame) ?? 0;
        occupant[d] = op.frame;
        live.add(op.frame);
      } else if ((op == null ? void 0 : op.kind) === "enter") {
        entered.add(op.frame);
      } else if ((op == null ? void 0 : op.kind) === "return") {
        live.delete(op.frame);
      }
      const ghosts2 = /* @__PURE__ */ new Map();
      const unwritten = /* @__PURE__ */ new Set();
      for (const [name, value] of Object.entries(step.values)) {
        const leaf = cells2.get(name);
        if (!leaf) continue;
        const frame = frameOfKey(name);
        if (value === null && !live.has(frame) && last.has(name)) ghosts2.set(name, last.get(name));
        const known = value !== null && value !== "?";
        if (known) overwrite(leaf, String(value));
        else if (value === "?" && written(name)) overwrite(leaf, null);
        const left = held.get(leaf.address);
        if (!known && live.has(frame) && (left == null ? void 0 : left.size) === leaf.size) {
          ghosts2.set(name, left.value);
          unwritten.add(name);
        } else if (value === "?" && live.has(frame)) {
          ghosts2.set(name, "?");
          unwritten.add(name);
        }
        if (unwritten.has(name)) last.set(name, ghosts2.get(name));
        if (known) last.set(name, String(value));
      }
      const frames2 = /* @__PURE__ */ new Map();
      for (const id of occupant) if (id) frames2.set(id, live.has(id) ? "live" : "dead");
      out.push({ frames: frames2, entered: new Set(entered), ghosts: ghosts2, unwritten });
    }
    return out;
  });
  const params = weakMemo(
    (m) => new Set(m.trace.variables.filter((v) => v.param).map((v) => scoped(v.name, v.frame)))
  );
  function visible(m, shown, name) {
    const frame = frameOfKey(name);
    if (!shown.frames.has(frame)) return false;
    return shown.entered.has(frame) || params(m).has(name.split(".")[0]) || shown.unwritten.has(name);
  }
  const unscoped = /* @__PURE__ */ new WeakMap();
  const baseOf = (g) => unscoped.get(g) ?? g;
  function readIn(g, frame) {
    const base = baseOf(g);
    const read = { ...g, owner: (token) => base.owner(scoped(token, frame)) };
    unscoped.set(read, base);
    return read;
  }
  function frameWidth(m, g, shown, f) {
    if (shown.entered.has(f.id)) return f.w;
    const boxes = [...g.leaves, ...g.groups].filter((box) => frameOfKey(box.name) === f.id);
    const allocated = boxes.filter((box) => visible(m, shown, box.name));
    if (allocated.length === boxes.length) return f.w;
    const right = Math.max(f.x, ...allocated.map((box) => box.x + box.w));
    return Math.min(f.w, Math.max(frameMinWidth(f.fn), right + STACK.side - f.x));
  }
  function scopedGeometry(m, whole, shown, frame) {
    const g = baseOf(whole);
    const show2 = (name) => visible(m, shown, name);
    const frames2 = g.frames.filter((placed) => shown.frames.has(placed.id)).map((placed) => ({ ...placed, w: frameWidth(m, g, shown, placed) }));
    const hasRoom = ([x, w, , owner]) => {
      if (owner === void 0) return true;
      const frame2 = frames2.find((f) => f.id === owner);
      return frame2 !== void 0 && x + w <= frame2.x + frame2.w;
    };
    const cut = {
      ...g,
      leaves: g.leaves.filter((leaf) => show2(leaf.name)),
      groups: g.groups.filter((group) => show2(group.name)),
      gaps: g.gaps.filter(hasRoom),
      typeLabels: g.typeLabels.filter((label) => show2(label.name)),
      tags: g.tags.filter((tag) => show2(tag.target)),
      frames: frames2,
      typeTargets: [...g.typeTargets.filter((t) => t.group === void 0 || show2(t.group)), ...sliverTargets(m, g, shown)]
    };
    unscoped.set(cut, g);
    return readIn(cut, frame);
  }
  function frameOfLine(m, step, line) {
    const covers2 = (f) => f !== void 0 && f.fn !== "main" && f.line <= line && line <= f.end;
    const active = [step.frame, ...(step.stack ?? []).map((s) => s.frame).reverse()];
    const frame = active.map((id) => m.frames.find((f) => f.id === id)).find(covers2) ?? m.frames.find((f) => covers2(f));
    return (frame == null ? void 0 : frame.id) ?? "main";
  }
  function resolveContext(c) {
    const shown = activations(c.m)[c.index];
    const g = scopedGeometry(c.m, c.g, shown, c.step.frame);
    const lines = /* @__PURE__ */ new Map();
    const lineContext = (line) => {
      const frame = frameOfLine(c.m, c.step, line);
      let lg = lines.get(frame);
      if (!lg) lines.set(frame, lg = readIn(g, frame));
      return { ...c, g: lg };
    };
    return { ...c, g, lineContext };
  }
  const frameContext = (c, frame) => ({ ...c, g: readIn(c.g, frame) });
  function previousContext(c) {
    if (!c.prev) return null;
    const shown = activations(c.m)[c.index - 1];
    return {
      ...c,
      index: c.index - 1,
      step: c.prev,
      g: scopedGeometry(c.m, c.g, shown, c.prev.frame),
      op: null,
      animate: false
    };
  }
  const BOOKKEEPING = 16;
  function sliverTargets(m, g, shown) {
    return g.frames.filter((placed) => placed.sliver && shown.frames.has(placed.id)).map((placed) => {
      var _a, _b;
      const frame = m.frames.find((f) => f.id === placed.id);
      const call = m.steps.find((step) => {
        var _a2;
        return ((_a2 = step.op) == null ? void 0 : _a2.kind) === "call" && step.op.frame === frame.id;
      });
      const caller = (_a = call == null ? void 0 : call.stack) == null ? void 0 : _a.at(-1);
      const base = frame.base ?? 0;
      const callerFn = caller ? ((_b = m.frames.find((f) => f.id === caller.frame)) == null ? void 0 : _b.fn) ?? "main" : "main";
      return {
        ...placed.sliver,
        type: "",
        note: [
          `${base}–${base + 7}  saved bp`,
          `${base + 8}–${base + BOOKKEEPING - 1}  return address (${callerFn}:${((caller == null ? void 0 : caller.line) ?? 0) + 1})`
        ].join("\n")
      };
    });
  }
  function stackFrame(c, f, state, active, oldWidth = f.w) {
    const { P } = c;
    const dead = state === "dead";
    const stroke = active ? P.read : dead ? P.deadStroke : P.muted;
    const dash = dead ? ' stroke-dasharray="6 5"' : "";
    const header = active ? P.read : dead ? "none" : P.deadStroke;
    const widening = oldWidth === f.w ? "" : animateAttr("width", oldWidth, f.w, WIDEN.dur, WIDEN.begin);
    const box = (height, fill, opacity, name = "") => animated(
      `<rect${name && ` class="${name}"`} x="${round(f.x)}" y="${round(f.y)}" width="${round(oldWidth)}" height="${round(height)}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="2"${dash}/>`,
      widening
    );
    let out = box(f.h, dead ? "none" : P.panel, 0.35, "cv-frame") + box(STACK.header, header, active ? 0.3 : 0.45);
    out += text(f.x + 10, f.y + STACK.header - 7, f.fn, 17, active ? P.fg : P.muted);
    if (f.sliver) out += sliver(c, f.sliver, dead);
    return dead ? `<g opacity="0.55">${out}</g>` : out;
  }
  function sliver(c, s, dead) {
    const { P } = c;
    const lines = [0.3, 0.5, 0.7].map((k) => `<circle cx="${round(s.x + s.w / 2)}" cy="${round(s.y + s.h * k)}" r="1.8" fill="${P.muted}"/>`).join("");
    return `<rect x="${round(s.x)}" y="${round(s.y)}" width="${round(s.w)}" height="${round(s.h)}" fill="${P.deadFill}" stroke="${P.deadStroke}" stroke-width="1.5"${dead ? ' stroke-dasharray="4 4"' : ""}/>` + lines;
  }
  function frames(c) {
    var _a, _b;
    const shown = activations(c.m)[c.index];
    const before = c.animate && c.index > 0 ? activations(c.m)[c.index - 1] : shown;
    const oldFrames = (_a = previousContext(c)) == null ? void 0 : _a.g.frames;
    const active = c.step.frame ?? "main";
    const op = c.op;
    let out = "";
    for (const f of c.g.frames) {
      const state = shown.frames.get(f.id);
      const oldWidth = c.animate ? (_b = oldFrames == null ? void 0 : oldFrames.find((old) => old.id === f.id)) == null ? void 0 : _b.w : void 0;
      const drawn = stackFrame(c, f, state, f.id === active, oldWidth);
      if (!before.frames.has(f.id) || (op == null ? void 0 : op.kind) === "alloc" && op.frame === f.id) {
        out += `<g opacity="0">${fade(0, 1, 0.4, 0.28)}${drawn}</g>`;
      } else if (before.frames.get(f.id) !== state && (op == null ? void 0 : op.kind) === "return") {
        const was = stackFrame(c, f, before.frames.get(f.id), true);
        const at = arrival(op);
        out += `<g>${fade(1, 0, 0.5, at)}${was}</g><g opacity="0">${fade(0, 1, 0.5, at)}${drawn}</g>`;
      } else {
        out += drawn;
      }
    }
    return out;
  }
  function ghosts(c) {
    const { g, P, op } = c;
    const shown = activations(c.m)[c.index];
    const before = c.animate && c.index > 0 ? activations(c.m)[c.index - 1] : null;
    const ghost = (leaf, value, fresh) => {
      let markup = "";
      if (fresh) {
        markup += `<rect x="${round(leaf.x + 6)}" y="${round(leaf.y + 6)}" width="${round(leaf.w - 12)}" height="${round(leaf.h - 12)}" fill="url(#${hatchId(c)})" opacity="0.6"/>`;
      }
      const maxSize = Math.max(26, Math.round(leaf.h * 0.38));
      const size = Math.min(maxSize, (leaf.w - 14) / (value.length * 0.6));
      if (leaf.kind === "ptr" && value !== "?") {
        return markup + addressText(
          leaf.x + leaf.w / 2,
          leaf.y + leaf.h / 2 + size / 3,
          value,
          size,
          P.grey,
          leaf.w - 14,
          { classes: "cv-ghost", attributes: `font-style="italic" opacity="${fresh ? 0.75 : 0.6}"` }
        );
      }
      return markup + `<text class="cv-ghost" x="${round(leaf.x + leaf.w / 2)}" y="${round(leaf.y + leaf.h / 2 + size / 3)}" font-size="${round(size)}" fill="${P.grey}" font-style="italic" text-anchor="middle" opacity="${fresh ? 0.75 : 0.6}">${esc(value)}</text>`;
    };
    let out = "";
    for (const leaf of g.leaves) {
      const now = shown.ghosts.get(leaf.name);
      const was = before == null ? void 0 : before.ghosts.get(leaf.name);
      if (now !== void 0) {
        const drawn = ghost(leaf, now, shown.unwritten.has(leaf.name));
        const old = was === void 0 ? "" : ghost(leaf, was, true);
        out += dim(c, leaf.name, before && was !== now && fills(op) ? swapAt(arrival(op), old, drawn) : drawn);
        continue;
      }
      if (was !== void 0 && before.unwritten.has(leaf.name) && fills(op)) {
        out += dim(c, leaf.name, `<g>${hide(arrival(op))}${ghost(leaf, was, true)}</g>`);
      }
    }
    return out;
  }
  let idSeq = 0;
  const modelId = weakMemo(() => `cv-calls-${++idSeq}`);
  const sceneId = (c, kind) => `${modelId(c.m)}-${kind}`;
  const hatchId = (c) => sceneId(c, "stale");
  const hatch = (c) => `<defs>${hatchPattern(hatchId(c), 9, c.P.deadStroke, 2)}</defs>`;
  function unghosted(c) {
    const shown = activations(c.m)[c.index];
    const values = { ...c.step.values };
    for (const name of shown.unwritten) values[name] = " ";
    const prev = c.prev && c.index > 0 ? { ...c.prev, values: { ...c.prev.values } } : c.prev;
    if (prev) for (const name of activations(c.m)[c.index - 1].unwritten) prev.values[name] = " ";
    return { ...c, step: { ...c.step, values }, prev };
  }
  function undefinedRead(c) {
    const op = c.step.op;
    if ((op == null ? void 0 : op.kind) !== "read" || !op.indeterminate) return "";
    const cell = c.g.box(op.name);
    return cell ? undefinedBadge(c, cell, c.animate ? arrival(op) - 0.3 : null) : "";
  }
  const only = (g, keep) => ({
    ...g,
    leaves: g.leaves.filter((leaf) => keep(leaf.name)),
    groups: g.groups.filter((group) => keep(group.name)),
    typeLabels: g.typeLabels.filter((label) => keep(label.name)),
    gaps: []
  });
  function replaced(c) {
    var _a;
    const prev = previousContext(c);
    if (!c.animate || ((_a = c.op) == null ? void 0 : _a.kind) !== "alloc" || !prev) return "";
    const shown = activations(c.m)[c.index];
    const before = activations(c.m)[prev.index];
    const gone = prev.g.frames.filter((f) => !shown.frames.has(f.id));
    if (!gone.length) return "";
    const ids = new Set(gone.map((f) => f.id));
    const held = unghosted({ ...prev, g: only(prev.g, (name) => ids.has(frameOfKey(name))) });
    return `<g>${fade(1, 0, 0.4, 0.28)}` + gone.map((f) => stackFrame(prev, f, before.frames.get(f.id), false)).join("") + memory$1(held) + ghosts(held) + "</g>";
  }
  function cells(raw) {
    var _a, _b;
    const c = unghosted(raw);
    const prev = previousContext(c);
    const drawn = (part) => memory$1(part) + ghosts(part);
    if (!c.animate || !prev) return drawn(c) + undefinedRead(c);
    const before = new Set([...prev.g.leaves, ...prev.g.groups].map((box) => box.name));
    const fresh = (name) => !before.has(name);
    const old = { ...c, g: only(c.g, (name) => !fresh(name)) };
    const appearing = { ...c, g: only(c.g, fresh), op: null };
    const height = ((_a = c.g.leaves[0]) == null ? void 0 : _a.h) ?? CELL;
    const gapsIn = (part) => gaps({ ...c, g: { ...c.g, gaps: part } }, height);
    const begin = ((_b = c.op) == null ? void 0 : _b.kind) === "enter" ? JUMP.end - 0.2 : 0.3;
    return gapsIn(c.g.gaps.filter((gap) => prev.g.gaps.includes(gap))) + drawn(old) + `<g opacity="0">${fade(0, 1, 0.4, begin)}${gapsIn(c.g.gaps.filter((gap) => !prev.g.gaps.includes(gap)))}${drawn(appearing)}</g>` + paramHighlights(c) + undefinedRead(c);
  }
  function frameParamBoxes(m, g, frame) {
    const frameParams = params(m);
    return {
      leaves: g.leaves.filter((leaf) => frameOfKey(leaf.name) === frame && !leaf.group && frameParams.has(leaf.name)),
      groups: g.groups.filter((group) => frameOfKey(group.name) === frame && !group.parent && frameParams.has(group.name))
    };
  }
  function paramHighlights(c) {
    const { m, g, op } = c;
    if ((op == null ? void 0 : op.kind) !== "alloc") return "";
    const { leaves, groups } = frameParamBoxes(m, g, op.frame);
    let out = "";
    for (const leaf of leaves) {
      out += `<rect x="${round(leaf.x + 2)}" y="${round(leaf.y + 2)}" width="${round(leaf.w - 4)}" height="${round(leaf.h - 4)}" fill="${leaf.color}" opacity="0.22"/><rect x="${round(leaf.x + 1.5)}" y="${round(leaf.y + 1.5)}" width="${round(leaf.w - 3)}" height="${round(leaf.h - 3)}" fill="none" stroke="${leaf.color}" stroke-width="3"/>`;
    }
    for (const group of groups) {
      out += `<rect x="${round(group.x - 4)}" y="${round(group.y - 4)}" width="${round(group.w + 8)}" height="${round(group.h + 8)}" rx="6" fill="${group.color}" opacity="0.16"/><rect x="${round(group.x - 4)}" y="${round(group.y - 4)}" width="${round(group.w + 8)}" height="${round(group.h + 8)}" rx="6" fill="none" stroke="${group.color}" stroke-width="3"/>`;
    }
    if (!out) return "";
    return c.animate ? `<g opacity="0">${fade(0, 1, 0.25, 0.32)}${out}</g>` : out;
  }
  function paramSpan(source) {
    const open = source.indexOf("(");
    const close = source.lastIndexOf(")");
    return open < 0 || close <= open + 1 ? null : [open + 1, close];
  }
  const codeX = (g, line, col) => {
    const row = g.codeRows[line].find((r) => r.start <= col && col <= r.end) ?? g.codeRows[line][0];
    return g.code.x + CODE_GUTTER + (row.indent + col - row.start) * CODE_CHAR;
  };
  function fnNameSpan(source, fn) {
    const match = new RegExp(`\\b(${escapeRegExp(fn)})(?=\\s*\\()`).exec(source);
    return match && match.index !== void 0 ? [match.index, match.index + fn.length] : null;
  }
  function fnHighlights(c) {
    const { m, g, P, step, op } = c;
    let out = "";
    const highlighted = /* @__PURE__ */ new Set();
    const boxFor = (line, fn, strokeWidth) => {
      const span = fnNameSpan(m.source[line] ?? "", fn);
      if (!span) return "";
      return spanBoxes(g, line, span).map(
        ([x, y, w, h]) => `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="5" fill="${P.read}" fill-opacity="0.18" stroke="${P.read}" stroke-width="${strokeWidth}"/>`
      ).join("");
    };
    if ((op == null ? void 0 : op.kind) === "alloc") {
      const target = m.frames.find((f) => f.id === op.frame);
      if (target) {
        const box = boxFor(target.line, target.fn, 2);
        if (box) {
          highlighted.add(target.id);
          out += c.animate ? `<g opacity="0">${fade(0, 1, 0.18, 0)}${box}</g>` : box;
        }
      }
    }
    const stack = step.stack ?? [];
    const running = [...stack.slice(1).map((s) => s.frame), step.frame].filter(Boolean);
    for (const id of running) {
      if (id === "main" || highlighted.has(id)) continue;
      const callee = m.frames.find((f) => f.id === id);
      if (!callee) continue;
      const fresh = c.animate && (op == null ? void 0 : op.kind) === "enter" && op.frame === callee.id;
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
  function callNameHighlight(c) {
    var _a;
    const { m, g, P, step, op } = c;
    if ((op == null ? void 0 : op.kind) !== "alloc") return "";
    const target = m.frames.find((f) => f.id === op.frame);
    if (!target) return "";
    let span = null;
    const callStep = m.steps.find((s) => {
      var _a2;
      return ((_a2 = s.op) == null ? void 0 : _a2.kind) === "call" && s.op.frame === op.frame;
    });
    if (((_a = callStep == null ? void 0 : callStep.op) == null ? void 0 : _a.kind) === "call") {
      const start = callStep.op.span[0];
      if (step.pane.slice(start, start + target.fn.length) === target.fn) {
        span = [start, start + target.fn.length];
      }
    }
    if (!span) span = fnNameSpan(step.pane, target.fn);
    if (!span) return "";
    const bx = g.tx + span[0] * g.paneChar - 3;
    const bw = (span[1] - span[0]) * g.paneChar + 6;
    const box = `<rect x="${round(bx)}" y="${round(g.ty - 32)}" width="${round(bw)}" height="42" rx="6" fill="${P.read}" fill-opacity="0.18" stroke="${P.read}" stroke-width="2"/>`;
    return c.animate ? `<g opacity="0">${fade(0, 1, 0.18, 0)}${box}</g>` : box;
  }
  function beams(c) {
    const { m, g, P, op } = c;
    if ((op == null ? void 0 : op.kind) !== "alloc") return "";
    const frame = m.frames.find((f) => f.id === op.frame);
    const span = paramSpan(m.source[frame.line]);
    if (!span) return "";
    const boxes = spanBoxes(g, frame.line, span);
    if (!boxes.length) return "";
    const paramBoxes = boxes.map(([x, y, w, h]) => `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="6" fill="${P.write}" fill-opacity="0.12" stroke="${P.write}" stroke-width="2"/>`).join("");
    let out = c.scroll ? `<g clip-path="url(#${c.scroll.clip})">${paramBoxes}</g>` : paramBoxes;
    const [bx, by, bw, bh] = boxes.at(-1);
    const offWindow = c.scroll !== void 0 && (by + bh < g.code.y || by > g.code.y + g.code.h);
    const startX = offWindow ? g.code.x + g.code.w : bx + bw + 1;
    const startY = c.scroll !== void 0 ? Math.max(g.code.y + 8, Math.min(g.code.y + g.code.h - 8, by + bh / 2)) : by + bh / 2;
    const { leaves, groups } = frameParamBoxes(m, g, op.frame);
    for (const box of [...leaves, ...groups]) {
      out += `<path d="M ${round(startX)} ${round(startY)} L ${round(box.x + box.w / 2)} ${round(box.y)}" stroke="${P.write}" stroke-width="1.6" opacity="0.6" fill="none"/>`;
    }
    return `<g opacity="0">${fade(0, 1, 0.25, 0.28)}${fade(1, 0, 0.35, T.alloc - 0.1)}${out}</g>`;
  }
  function jumps(c) {
    const { m, g, P, step, op } = c;
    const stack = step.stack ?? [];
    const running = [...stack.slice(1).map((s) => s.frame), step.frame].filter(Boolean);
    let out = "";
    stack.forEach((s, k) => {
      const callee = m.frames.find((f) => f.id === running[k]);
      if (!callee || (op == null ? void 0 : op.kind) === "call" && k === stack.length - 1) return;
      const from = lineEdge(g, s.line);
      const to = lineEdge(g, callee.line);
      const x = g.code.x + 8;
      const bend = x - 14 - 6 * k;
      const tip = x + 4;
      const HEAD = 8;
      const level = bend + 6;
      const d = `M ${round(x)} ${round(from)} C ${round(bend)} ${round(from)}, ${round(bend)} ${round(to)}, ${round(level)} ${round(to)} H ${round(tip - HEAD + 1)}`;
      const arc = `<path d="${d}" fill="none" stroke="${P.read}" stroke-width="1.8" stroke-dasharray="5 5" opacity="0.75"/>`;
      const head = arrowhead(tip, to, 0, P.read, HEAD, 4.5);
      const fresh = c.animate && (op == null ? void 0 : op.kind) === "enter" && op.frame === callee.id;
      if (!fresh) {
        out += arc + head;
        return;
      }
      const mask = sceneId(c, `jump-${k}`);
      out += `<defs><mask id="${mask}" maskUnits="userSpaceOnUse"><path d="${d}" fill="none" stroke="#fff" stroke-width="6" data-grow="${JUMP.begin}" data-dur="${T.jump}"/></mask></defs><g mask="url(#${mask})">${arc}</g><g opacity="0">${fade(0, 1, 0.15, JUMP.end - 0.1)}${head}</g>`;
    });
    return out;
  }
  function implicitReturnGeom(c) {
    const { m, g, step } = c;
    const frame = m.frames.find((f) => f.id === (step.frame ?? "main"));
    if (!frame || step.line !== frame.end || step.op || !/^return\b/.test(step.pane)) return null;
    const label = step.pane + ";";
    const size = CODE_SIZE * 0.7;
    const w = label.length * size * 0.6 + 16;
    const x = codeX(g, frame.end, 0) + 4 * CODE_CHAR;
    const y = g.lineY(frame.end) - size - 5;
    return { x, y, w, size, label };
  }
  function implicitReturn(c) {
    const pillGeom = implicitReturnGeom(c);
    if (!pillGeom) return "";
    const { m, P } = c;
    const { x, y, w, size, label } = pillGeom;
    const pill2 = `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(size + 8)}" rx="4" fill="${P.writeFill}" stroke="${P.write}" stroke-width="1.4" stroke-dasharray="3 3"/><text x="${round(x + 8)}" y="${round(y + size + 1)}" font-size="${round(size)}" fill="${P.write}" font-style="italic">${esc(label)}</text>`;
    return c.animate && copies(m.steps, c.index) ? `<g opacity="0">${fade(0, 1, 0.25, 0.05)}${pill2}</g>` : pill2;
  }
  const stripesId = (c) => sceneId(c, "waiting");
  function stripes(c) {
    var _a, _b;
    const { m, P, step, prev } = c;
    if (!((_a = step.stack) == null ? void 0 : _a.length) && !((_b = prev == null ? void 0 : prev.stack) == null ? void 0 : _b.length)) return "";
    const dur = c.animate ? animationSeconds(m.steps, c.index) : 0;
    const travel = STRIPES.size * Math.max(1, Math.round(dur * STRIPES.speed / STRIPES.size));
    return `<defs>${hatchPattern(stripesId(c), STRIPES.size, P.tether, STRIPES.width, {
      fill: P.panel,
      animations: dur > 0 ? animateAttr("x", 0, travel, dur) : ""
    })}</defs>`;
  }
  function stripedBox(c, at) {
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
  function suspendedPane(c, s, at) {
    const { P } = c;
    const size = round(c.g.paneSize * SUSPENDED.scale);
    const char = c.g.paneChar * SUSPENDED.scale;
    const x = at.x + 12;
    const y = at.y + at.h / 2 + size * 0.36;
    return `<g class="cv-suspended">` + stripedBox(c, at) + rect(x + s.call[0] * char - 3, at.y + 5, (s.call[1] - s.call[0]) * char + 6, at.h - 10, P.highlight, "none", 4) + paneText(frameContext(c, s.frame), x, y, s, 0, s.pane.length, size) + `</g>`;
  }
  function descendingPane(c, s, from, op) {
    const { g } = c;
    const { begin, landed } = returnTiming(op);
    const dur = landed - begin;
    const k = SUSPENDED.scale;
    const size = round(g.paneSize * k);
    const x = from.x + 12;
    const y = from.y + from.h / 2 + size * 0.36;
    const to = g.pane;
    const inset = SUSPENDED.border / 2;
    const morph = (name, a, b) => animateAttr(name, a, b, dur, begin);
    const frame = animated(
      stripedBox(c, from),
      morph("x", from.x + inset, to.x) + morph("y", from.y + inset, to.y) + morph("width", from.w - SUSPENDED.border, to.w) + morph("height", from.h - SUSPENDED.border, to.h) + morph("rx", 5, 8) + morph("stroke-opacity", 1, 0)
    );
    const caller = frameContext(c, s.frame);
    const content = exprBackground(caller, 0, 0, s.call) + paneText(caller, 0, 0, s);
    return `<g>${hide(landed)}${frame}<g transform="translate(${round(x)} ${round(y)})">` + animateTransform({ type: "translate", from: `${round(x)} ${round(y)}`, to: `${round(g.tx)} ${round(g.ty)}`, begin, dur }) + `<g transform="scale(${k})">${animateTransform({ type: "scale", from: k, to: 1, begin, dur })}` + content + "</g></g></g>";
  }
  const slot = (g, depth, k) => g.suspended[g.suspended.length - depth + k];
  function glide(c, k) {
    var _a, _b;
    const { g, step, prev, op } = c;
    const depth = ((_a = step.stack) == null ? void 0 : _a.length) ?? 0;
    const oldDepth = ((_b = prev == null ? void 0 : prev.stack) == null ? void 0 : _b.length) ?? 0;
    if (!c.animate || !op || depth === oldDepth || k >= oldDepth) return null;
    const from = slot(g, oldDepth, k);
    if (op.kind !== "return") return { from, begin: 0, dur: T.call - 0.1 };
    const { begin, landed } = returnTiming(op);
    return { from, begin, dur: landed - begin };
  }
  function paneStack(c) {
    const { g, step, op } = c;
    const stack = step.stack ?? [];
    let out = "";
    stack.forEach((s, k) => {
      const at = slot(g, stack.length, k);
      const drawn = suspendedPane(c, s, at);
      if (c.animate && (op == null ? void 0 : op.kind) === "call" && k === stack.length - 1) {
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
      out += `<g transform="translate(${start})">${animateTransform({ type: "translate", from: start, to: "0 0", begin, dur })}${drawn}</g>`;
    });
    return out;
  }
  function paneMotions(c) {
    const { g, step, prev, op } = c;
    const stack = step.stack ?? [];
    let out = "";
    if (c.animate && (op == null ? void 0 : op.kind) === "call" && prev) {
      const to = slot(g, stack.length, stack.length - 1);
      const k = SUSPENDED.scale;
      const dx = to.x + 12 - g.tx * k;
      const dy = to.y + to.h / 2 + 4 - g.ty * k;
      out += `<g>${fade(1, 0, 0.25, T.call - 0.25)}<g>` + animateTransform({ type: "translate", from: "0 0", to: `${round(dx)} ${round(dy)}`, dur: T.call - 0.1 }) + `<g>${animateTransform({ type: "scale", from: 1, to: k, dur: T.call - 0.1 })}` + paneText(frameContext(c, prev.frame ?? "main"), g.tx, g.ty, { ...prev, expr: null }) + "</g></g></g>";
    }
    if (c.animate && (op == null ? void 0 : op.kind) === "return" && prev) {
      const callers = prev.stack ?? [];
      const s = callers.at(-1);
      if (s) out += descendingPane(c, s, slot(g, callers.length, callers.length - 1), op);
    }
    return out;
  }
  function stackTethers(c) {
    const { g, P, step } = c;
    const stack = step.stack ?? [];
    const right = g.code.x + g.code.w;
    return stack.map((s, k) => {
      const x = round(right + (g.stacked ? 12 + 3 * k : 14 + 4 * k));
      const path = (at) => `M ${round(right + 5)} ${round(lineEdge(g, s.line))} H ${x} V ${round(at.y + at.h / 2)} H ${round(g.stacked ? at.x + at.w : at.x)}`;
      const d = path(slot(g, stack.length, k));
      const moving = glide(c, k);
      const from = moving ? path(moving.from) : d;
      return animated(
        `<path class="cv-stack-tether" d="${from}" fill="none" stroke="${P.tether}" stroke-width="1.4" opacity="0.7"/>`,
        moving ? animateAttr("d", from, d, moving.dur, moving.begin) : ""
      );
    }).join("");
  }
  function callFlights(c) {
    var _a;
    const { g, op, prev } = c;
    if (!op || !prev) return "";
    const centre = (span) => g.tx + (span[0] + span[1]) / 2 * g.paneChar;
    const ty = g.ty - 11;
    if (op.kind === "return" && "value" in op) {
      const s = (_a = prev.stack) == null ? void 0 : _a.at(-1);
      if (!s) return "";
      const end = { x: centre(s.call), y: ty };
      const retPrefix = /^return\s+/.exec(prev.pane);
      const from = (retPrefix == null ? void 0 : retPrefix[0].length) ?? 0;
      const frame = c.g.frames.find((f) => f.id === op.frame);
      let start;
      if (retPrefix) start = { x: centre([from, from + op.value.length]), y: ty };
      else if (frame) start = { x: frame.x + frame.w / 2, y: frame.y + frame.h - 20 };
      else return "";
      const addresses = prev.addresses.map(([s2, e]) => [s2 - from, e - from]);
      return returnFlight(c, op, op.value, addresses, start, { x: retPrefix ? start.x : end.x, y: ty + RETURN_DROP }, end);
    }
    return "";
  }
  const RETURN_DROP = 66;
  const CODE_FLOOR_PX = 12;
  const RETURN_FOOT = 44;
  function returnFlight(c, op, value, addresses, start, drop, end) {
    const { P } = c;
    const { drop: leave, begin, rise } = returnTiming(op);
    const at = arrival(op);
    const p = (...values) => values.map(round).join(" ");
    const down = `M ${p(start.x, start.y)} L ${p(drop.x, drop.y)}`;
    const up = `M ${p(drop.x, drop.y)} Q ${p(end.x, drop.y)}, ${p(end.x, end.y)}`;
    const upRelative = `M 0 0 Q ${p(end.x - drop.x, 0)}, ${p(end.x - drop.x, end.y - drop.y)}`;
    const trail = (d, from, dur) => `<g opacity="0.7">${fade(0.7, 0, 0.25, at - 0.1)}<path d="${d}" fill="none" stroke="${P.read}" stroke-width="4" stroke-linecap="round" data-grow="${round(from)}" data-dur="${round(dur)}"/></g>`;
    return trail(down, leave, begin - 0.05 - leave) + trail(up, rise, at - rise) + `<g opacity="0">${fade(0, 1, 0.12, leave)}${hide(at)}<g>` + animateMotion({ path: down, begin: leave, dur: begin - 0.05 - leave }) + `<g>${animateMotion({ path: upRelative, begin: rise, dur: at - rise })}` + valueToken(c, value, P.read, addresses) + "</g></g></g>";
  }
  function callPane(c) {
    var _a, _b;
    const { op } = c;
    const copying = c.animate && (copies(c.m.steps, c.index) || (op == null ? void 0 : op.kind) === "enter");
    if ((op == null ? void 0 : op.kind) === "call") return pane({ ...c, op: null, prev: null }, false);
    const waiting = (_b = (_a = c.prev) == null ? void 0 : _a.stack) == null ? void 0 : _b.at(-1);
    if ((op == null ? void 0 : op.kind) === "return" && c.animate && waiting) {
      const at = arrival(op);
      const { landed } = returnTiming(op);
      const caller = { ...c.step, pane: waiting.pane, addresses: waiting.addresses, expr: waiting.call, op: null };
      const calling = frameContext({ ...c, op: null, prev: caller }, waiting.frame);
      const { g } = c;
      const arrived = "value" in op ? exprBackground(calling, g.tx, g.ty, c.step.expr, caller.expr, at + 0.1) + replaceSpan(calling, caller, waiting.call, at, at - 0.35) : pane({ ...c, op: null, prev: null }, false);
      return `<g class="cv-pane">${rect(g.pane.x, g.pane.y, g.pane.w, g.pane.h, c.P.pane)}</g>` + swapAt(landed, previousPane(c), arrived);
    }
    const pill2 = copying ? implicitReturnGeom(c) : null;
    const flight2 = pill2 ? { x: pill2.x + 8, y: pill2.y + pill2.size + 1, scale: pill2.size / c.g.paneSize } : (op == null ? void 0 : op.kind) === "enter" ? { begin: JUMP.end - 0.1 } : {};
    return pane(c, copying, flight2) + callNameHighlight(c);
  }
  function previousPane(c) {
    const prev = previousContext(c);
    return prev ? pane({ ...prev, prev: null }, false) : "";
  }
  function highlightSpans(c) {
    const { m, step, prev } = c;
    const whole = (s) => {
      var _a;
      return ((_a = s.op) == null ? void 0 : _a.kind) === "enter" ? statementSpan(m.source[s.line]) : void 0;
    };
    return { span: whole(step), oldSpan: c.animate && prev ? whole(prev) : void 0 };
  }
  function scene(c) {
    const oldLine = previousLine(c);
    return hatch(c) + stripes(c) + code(c, oldLine, { ...highlightSpans(c), underlay: fnHighlights(c), overlay: implicitReturn(c) }) + jumps(c) + beams(c) + stackTethers(c) + tether(c, oldLine) + replaced(c) + frames(c) + arrows(c) + cells(c) + paneStack(c) + callPane(c) + paneMotions(c) + output(c) + transfers(c) + callFlights(c);
  }
  const fnOf = (c, frame) => {
    var _a;
    return ((_a = c.m.frames.find((f) => f.id === frame)) == null ? void 0 : _a.fn) ?? frame;
  };
  function describe(c) {
    const { S } = c;
    const op = c.step.op;
    if ((op == null ? void 0 : op.kind) === "alloc" || (op == null ? void 0 : op.kind) === "call" || (op == null ? void 0 : op.kind) === "enter" || (op == null ? void 0 : op.kind) === "return") {
      return format(S[op.kind], { ...op, frame: fnOf(c, op.frame) });
    }
    if ((op == null ? void 0 : op.kind) === "pass") return format(S.pass, { ...op, name: codeName(op.name.split("@")[0]) });
    if (op && "name" in op && typeof op.name === "string") {
      return describe$1({ ...c, step: { ...c.step, op: { ...op, name: op.name.replace(/@[^.]+/, "") } } });
    }
    return describe$1(c);
  }
  const CALLS_VIEW = {
    sizing: { stackBelow: STACK_BELOW, maxScale: MAX_SCALE },
    byteOrder: false,
    // A returned value drops under the pane while its caller's pane comes down.
    geometry: (m) => ({
      codeScroll: true,
      // Function headers run long: code shrinks a little, or frames stack, before lines wrap.
      codeFloorPx: CODE_FLOOR_PX,
      paneFoot: m.steps.some((s) => {
        var _a;
        return ((_a = s.op) == null ? void 0 : _a.kind) === "return" && "value" in s.op;
      }) ? RETURN_FOOT : 0
    }),
    resolveContext,
    scene,
    describe,
    stepSeconds: (m, index) => stepSeconds(m.steps, index)
  };
  function canonicalIntName(spelling, aliases) {
    if (!spelling) return null;
    const bare = bareSpelling(spelling);
    if (Object.hasOwn(aliases, bare)) return integerName(aliases[bare]);
    return integerName(bare);
  }
  function punningPointee(spelling, aliases = {}) {
    if (!spelling) return null;
    const match = /^(?:const\s+)?(.+?)\s*\*$/.exec(spelling.trim());
    if (!match) return null;
    const base = match[1].trim();
    if (base.includes("*")) return null;
    const info = integerSpelled(base, aliases);
    if (!info) return null;
    return { type: base, size: info.size, signed: info.signed };
  }
  function scalarVars(trace) {
    return trace.variables.filter((v) => v.kind !== "struct");
  }
  function integerOfVar(v, aliases) {
    return v.kind === "int" ? integerSpelled(v.type ?? "", aliases) : null;
  }
  function punningMinEndAddress(trace) {
    const vars = scalarVars(trace);
    if (vars.length === 0) return 0;
    const byName = new Map(vars.map((v) => [v.name, v]));
    const aliases = trace.integers ?? {};
    let end = Math.max(...vars.map((v) => v.address + v.size));
    for (const step of trace.steps) {
      for (const [ptrName, targetName] of Object.entries(step.targets)) {
        const ptr = byName.get(ptrName);
        const target = byName.get(targetName);
        const pointee = punningPointee(ptr == null ? void 0 : ptr.type, aliases);
        if (target && pointee) {
          end = Math.max(end, target.address + pointee.size);
        }
      }
      const op = step.op;
      if (op && "pun" in op && op.pun) {
        const targetName = op.kind === "deref" ? op.target : op.name;
        const target = byName.get(targetName);
        if (target) end = Math.max(end, target.address + op.pun.size);
      }
    }
    return end;
  }
  function punningUbRanges(trace) {
    const vars = scalarVars(trace);
    const byName = new Map(vars.map((v) => [v.name, v]));
    const aliases = trace.integers ?? {};
    const ranges = [];
    for (const step of trace.steps) {
      for (const [ptrName, targetName] of Object.entries(step.targets)) {
        const ptr = byName.get(ptrName);
        const target = byName.get(targetName);
        const pointee = punningPointee(ptr == null ? void 0 : ptr.type, aliases);
        if (target && pointee && pointee.size > target.size) {
          ranges.push({ start: target.address, end: target.address + pointee.size });
        }
      }
      const op = step.op;
      if (op && "pun" in op && op.pun) {
        const targetName = op.kind === "deref" ? op.target : op.name;
        const target = byName.get(targetName);
        if (target && op.pun.size > target.size) {
          ranges.push({ start: target.address, end: target.address + op.pun.size });
        }
      } else if ((op == null ? void 0 : op.kind) === "read" && !op.pun && POISONED_HEX.test(op.value)) {
        const target = byName.get(op.name);
        if (target) {
          ranges.push({ start: target.address, end: target.address + target.size });
        }
      }
    }
    return ranges;
  }
  function parsePoisonedBytes(hex, littleEndian) {
    const count = (hex.length - 2) / 2;
    const msb = [];
    for (let k = 0; k < count; k++) {
      const pair = hex.slice(2 + k * 2, 4 + k * 2);
      msb.push(pair === "??" ? "?" : Number.parseInt(pair, 16));
    }
    return littleEndian ? msb.reverse() : msb;
  }
  function directionOf(pointeeSize, targetSize) {
    return pointeeSize > targetSize ? "larger" : pointeeSize < targetSize ? "smaller" : "same";
  }
  function valueSpanInPane(pane2, opStart, value) {
    if (pane2.startsWith(`(${value})`, opStart)) {
      return [opStart + 1, opStart + 1 + value.length];
    }
    return [opStart, opStart + value.length];
  }
  function simulatePunningTrace(trace, stepIndex, littleEndian) {
    const vars = scalarVars(trace);
    const byName = new Map(vars.map((v) => [v.name, v]));
    const aliases = trace.integers ?? {};
    const baseAddress = vars.length ? Math.min(...vars.map((v) => v.address)) : 0;
    const endAddress = punningMinEndAddress(trace);
    const totalBytes = Math.max(0, endAddress - baseAddress);
    const ownerAt = (addr) => {
      for (const v of vars) {
        if (addr >= v.address && addr < v.address + v.size) return v;
      }
      return null;
    };
    const mem = Array.from(
      { length: totalBytes },
      (_, i) => ownerAt(baseAddress + i) ? null : "?"
    );
    const liveVars = /* @__PURE__ */ new Set();
    const poisonedVars = /* @__PURE__ */ new Set();
    const corruptedAddrs = /* @__PURE__ */ new Set();
    const corruptedVars = /* @__PURE__ */ new Set();
    const uninitUbVars = /* @__PURE__ */ new Set();
    let uninitUbTriggeredNow = /* @__PURE__ */ new Set();
    let readForeignVars = /* @__PURE__ */ new Set();
    const ptrUbKind = /* @__PURE__ */ new Map();
    let ubTriggeredNowPtrs = /* @__PURE__ */ new Set();
    let beforeMem = [...mem];
    let corruptedBeforeSet = /* @__PURE__ */ new Set();
    let corruptedNow = /* @__PURE__ */ new Set();
    let directRead = null;
    let activePun = null;
    let activePoisonRead = null;
    let storeAfterPunRead = null;
    let storeAfterPoisonRead = null;
    let paneReadReplacement = null;
    let prevPaneReadReplacement = null;
    const decodeAll = (buf) => {
      const out = /* @__PURE__ */ new Map();
      for (const v of vars) {
        if (!liveVars.has(v.name)) {
          out.set(v.name, null);
          continue;
        }
        const slice = buf.slice(v.address - baseAddress, v.address - baseAddress + v.size);
        if (slice.every((b) => b === null)) {
          out.set(v.name, null);
        } else if (slice.every((b) => b === "?") && !poisonedVars.has(v.name)) {
          out.set(v.name, { text: "?", poisoned: false, exact: null, numeric: null });
        } else {
          const info = integerOfVar(v, aliases);
          const signed = info ? info.signed : false;
          out.set(v.name, formatByteSlice(slice, signed, littleEndian));
        }
      }
      return out;
    };
    const shiftDirectSpan = (opEnd, paneDelta) => {
      if (paneDelta === 0) return;
      if (directRead && opEnd <= directRead.paneSpan[0]) {
        directRead.paneSpan = [directRead.paneSpan[0] + paneDelta, directRead.paneSpan[1] + paneDelta];
      }
      if (paneReadReplacement && opEnd <= paneReadReplacement.span[0]) {
        paneReadReplacement = {
          ...paneReadReplacement,
          span: [paneReadReplacement.span[0] + paneDelta, paneReadReplacement.span[1] + paneDelta]
        };
      }
    };
    let varBefore = decodeAll(mem);
    const clampedIndex = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
    for (let i = 0; i <= clampedIndex; i++) {
      const step2 = trace.steps[i];
      const prev = i > 0 ? trace.steps[i - 1] : null;
      if (i === clampedIndex) {
        beforeMem = [...mem];
        varBefore = decodeAll(beforeMem);
        corruptedBeforeSet = new Set(corruptedAddrs);
        corruptedNow = /* @__PURE__ */ new Set();
        ubTriggeredNowPtrs = /* @__PURE__ */ new Set();
        uninitUbTriggeredNow = /* @__PURE__ */ new Set();
        prevPaneReadReplacement = paneReadReplacement;
      }
      const op = step2.op;
      activePun = null;
      activePoisonRead = null;
      storeAfterPunRead = null;
      storeAfterPoisonRead = null;
      readForeignVars = /* @__PURE__ */ new Set();
      if (!op) {
        directRead = null;
        paneReadReplacement = null;
        for (const v of vars) {
          if (step2.values[v.name] === "?" && (!prev || prev.values[v.name] === null)) {
            liveVars.add(v.name);
            poisonedVars.delete(v.name);
            corruptedVars.delete(v.name);
            uninitUbVars.delete(v.name);
            for (let k = 0; k < v.size; k++) {
              const addr = v.address + k;
              mem[addr - baseAddress] = "?";
              corruptedAddrs.delete(addr);
            }
          }
        }
        continue;
      }
      const paneDelta = prev ? step2.pane.length - prev.pane.length : 0;
      if (op.kind === "deref") {
        shiftDirectSpan(op.span[1], paneDelta);
        if (op.pun) {
          const target = byName.get(op.target);
          if (target) {
            const dir = directionOf(op.pun.size, target.size);
            const start = target.address - baseAddress;
            activePun = {
              kind: "deref",
              pun: op.pun,
              targetName: target.name,
              targetAddress: target.address,
              targetSize: target.size,
              direction: dir,
              bytes: mem.slice(start, start + op.pun.size),
              readResult: null
            };
          }
        }
        continue;
      }
      if (op.kind === "addr") {
        shiftDirectSpan(op.span[1], paneDelta);
        continue;
      }
      if (op.kind === "convert") {
        const cur = directRead;
        if (cur && !cur.readResult.poisoned && cur.readResult.exact !== null && op.span[0] <= cur.paneSpan[0] && op.span[1] >= cur.paneSpan[1]) {
          const to = integerSpelled(op.to, aliases);
          if (to) {
            const wrapped2 = to.wrap(cur.readResult.exact);
            const encoded = encodeBytes(wrapped2, to.size, littleEndian);
            const readResult = formatByteSlice(encoded, to.signed, littleEndian);
            const span = valueSpanInPane(step2.pane, op.span[0], op.value);
            const widthChanged = to.size !== cur.bytes.length;
            directRead = {
              ...cur,
              ...widthChanged ? { kind: "normal", pun: void 0, direction: void 0 } : {},
              bytes: encoded,
              readResult,
              originalValue: op.value,
              paneSpan: span
            };
            paneReadReplacement = readResult.text !== op.value ? { stepIndex: i, span, originalValue: op.value, resolvedValue: readResult.text } : null;
            continue;
          }
        } else if (cur && cur.readResult.poisoned && cur.bytes.every((b) => b === "?") && op.span[0] <= cur.paneSpan[0] && op.span[1] >= cur.paneSpan[1]) {
          const from = integerSpelled(op.from, aliases);
          const to = integerSpelled(op.to, aliases);
          if (from && to) {
            const encoded = to.size > from.size && !from.signed ? littleEndian ? [...Array(from.size).fill("?"), ...Array(to.size - from.size).fill(0)] : [...Array(to.size - from.size).fill(0), ...Array(from.size).fill("?")] : Array(to.size).fill("?");
            const readResult = formatByteSlice(encoded, to.signed, littleEndian);
            const span = valueSpanInPane(step2.pane, op.span[0], op.value);
            directRead = {
              ...cur,
              kind: "normal",
              pun: void 0,
              direction: void 0,
              bytes: encoded,
              readResult,
              originalValue: op.value,
              paneSpan: span
            };
            paneReadReplacement = readResult.text !== op.value ? { stepIndex: i, span, originalValue: op.value, resolvedValue: readResult.text } : null;
            continue;
          }
        }
        directRead = null;
        paneReadReplacement = null;
        continue;
      }
      if (op.kind === "eval") {
        const cur = directRead;
        if (cur && op.value === cur.originalValue && op.span[0] <= cur.paneSpan[0] && op.span[1] >= cur.paneSpan[1]) {
          const span = valueSpanInPane(step2.pane, op.span[0], op.value);
          directRead = { ...cur, paneSpan: span };
          paneReadReplacement = cur.readResult.text !== op.value ? {
            stepIndex: i,
            span,
            originalValue: op.value,
            resolvedValue: cur.readResult.text
          } : null;
        } else if (cur && cur.readResult.poisoned && POISONED_HEX.test(op.value) && op.span[0] <= cur.paneSpan[0] && op.span[1] >= cur.paneSpan[1]) {
          const encoded = parsePoisonedBytes(op.value, littleEndian);
          const readResult = formatByteSlice(encoded, false, littleEndian);
          const span = valueSpanInPane(step2.pane, op.span[0], op.value);
          directRead = {
            ...cur,
            kind: "normal",
            pun: void 0,
            direction: void 0,
            bytes: encoded,
            readResult,
            originalValue: op.value,
            paneSpan: span
          };
          paneReadReplacement = readResult.text !== op.value ? { stepIndex: i, span, originalValue: op.value, resolvedValue: readResult.text } : null;
        } else {
          directRead = null;
          paneReadReplacement = null;
        }
        continue;
      }
      if (op.kind === "read") {
        if (op.pun) {
          const target = byName.get(op.name);
          if (target) {
            const start = target.address - baseAddress;
            const slice = mem.slice(start, start + op.pun.size).map((b) => b === null ? "?" : b);
            const info = integerSpelled(op.pun.type, aliases);
            const readResult = formatByteSlice(slice, (info == null ? void 0 : info.signed) ?? true, littleEndian);
            const dir = directionOf(op.pun.size, target.size);
            let hasOob = false;
            for (let k = 0; k < op.pun.size; k++) {
              const addr = target.address + k;
              const owner = ownerAt(addr);
              if (!owner || !liveVars.has(owner.name)) {
                hasOob = true;
              } else if (owner.name !== target.name) {
                hasOob = true;
                readForeignVars.add(owner.name);
              }
            }
            if (hasOob) {
              const prevUb = ptrUbKind.get(op.pun.via) ?? "none";
              if (prevUb === "none" && i === clampedIndex) ubTriggeredNowPtrs.add(op.pun.via);
              if (prevUb !== "write") ptrUbKind.set(op.pun.via, "read");
            }
            const span = valueSpanInPane(step2.pane, op.span[0], op.value);
            directRead = {
              kind: "pun",
              bytes: slice,
              readResult,
              originalValue: op.value,
              paneSpan: span,
              pun: op.pun,
              targetName: target.name,
              targetAddress: target.address,
              targetSize: target.size,
              direction: dir
            };
            paneReadReplacement = readResult.text !== op.value ? { stepIndex: i, span, originalValue: op.value, resolvedValue: readResult.text } : null;
            activePun = {
              kind: "read",
              pun: op.pun,
              targetName: target.name,
              targetAddress: target.address,
              targetSize: target.size,
              direction: dir,
              bytes: slice,
              readResult
            };
          }
        } else {
          const src = byName.get(op.name);
          if (src) {
            const start = src.address - baseAddress;
            const slice = mem.slice(start, start + src.size);
            const hasUnknown = slice.some((b) => b === "?");
            if (src.kind === "ptr" && !hasUnknown) {
              shiftDirectSpan(op.span[1], paneDelta);
            } else {
              const info = integerOfVar(src, aliases);
              const decoded = hasUnknown ? formatByteSlice(slice, (info == null ? void 0 : info.signed) ?? false, littleEndian) : decodeAll(mem).get(src.name);
              if (decoded) {
                if (hasUnknown) {
                  if (!uninitUbVars.has(src.name) && i === clampedIndex) {
                    uninitUbTriggeredNow.add(src.name);
                  }
                  uninitUbVars.add(src.name);
                  activePoisonRead = {
                    varName: src.name,
                    address: src.address,
                    size: src.size,
                    bytes: slice,
                    readResult: decoded
                  };
                }
                const span = valueSpanInPane(step2.pane, op.span[0], op.value);
                directRead = {
                  kind: "normal",
                  bytes: slice,
                  readResult: decoded,
                  originalValue: op.value,
                  paneSpan: span,
                  targetName: src.name,
                  targetAddress: src.address,
                  targetSize: src.size
                };
                paneReadReplacement = decoded.text !== op.value ? { stepIndex: i, span, originalValue: op.value, resolvedValue: decoded.text } : null;
              }
            }
          }
        }
        continue;
      }
      if (op.kind === "write") {
        if (op.pun) {
          const target = byName.get(op.name);
          const cur = directRead;
          let encoded = null;
          if (cur && cur.bytes.length === op.pun.size && cur.bytes.every((b) => typeof b === "number")) {
            encoded = [...cur.bytes];
          } else {
            const val = cur && !cur.readResult.poisoned && cur.readResult.exact !== null ? cur.readResult.exact : integerLiteral(op.value);
            if (val !== null) encoded = encodeBytes(val, op.pun.size, littleEndian);
          }
          if (target && encoded) {
            const dir = directionOf(op.pun.size, target.size);
            let hasOob = false;
            for (let k = 0; k < op.pun.size; k++) {
              const addr = target.address + k;
              const idx = addr - baseAddress;
              if (idx >= 0 && idx < mem.length) mem[idx] = encoded[k];
              const owner = ownerAt(addr);
              if (!owner) {
                hasOob = true;
                corruptedAddrs.add(addr);
                if (i === clampedIndex) corruptedNow.add(addr);
              } else if (owner.name !== target.name) {
                hasOob = true;
                if (liveVars.has(owner.name)) {
                  corruptedAddrs.add(addr);
                  corruptedVars.add(owner.name);
                  if (i === clampedIndex) corruptedNow.add(addr);
                }
              }
            }
            for (const v of vars) {
              if (!liveVars.has(v.name) || v.kind !== "int") continue;
              if (v.address >= target.address + op.pun.size || v.address + v.size <= target.address) continue;
              const slice = mem.slice(v.address - baseAddress, v.address - baseAddress + v.size);
              if (slice.some((b) => b === "?")) poisonedVars.add(v.name);
              else poisonedVars.delete(v.name);
            }
            if (hasOob) {
              const prevUb = ptrUbKind.get(op.pun.via) ?? "none";
              if (prevUb === "none" && i === clampedIndex) ubTriggeredNowPtrs.add(op.pun.via);
              ptrUbKind.set(op.pun.via, "write");
            }
            activePun = {
              kind: "write",
              pun: op.pun,
              targetName: target.name,
              targetAddress: target.address,
              targetSize: target.size,
              direction: dir,
              bytes: encoded,
              readResult: null
            };
          }
        } else {
          const dest = byName.get(op.name);
          if (dest) {
            liveVars.add(dest.name);
            corruptedVars.delete(dest.name);
            const dstStart = dest.address - baseAddress;
            for (let k = 0; k < dest.size; k++) {
              corruptedAddrs.delete(dest.address + k);
            }
            const cur = directRead;
            if (cur && cur.bytes.length === dest.size) {
              for (let k = 0; k < dest.size; k++) {
                mem[dstStart + k] = cur.bytes[k];
              }
              if (cur.readResult.poisoned) {
                poisonedVars.add(dest.name);
              } else {
                poisonedVars.delete(dest.name);
                uninitUbVars.delete(dest.name);
              }
              if (cur.kind === "pun" && cur.pun && cur.direction) {
                storeAfterPunRead = {
                  destVar: dest,
                  bytes: cur.bytes,
                  readResult: cur.readResult,
                  targetSize: cur.targetSize,
                  direction: cur.direction,
                  pun: cur.pun,
                  targetAddress: cur.targetAddress
                };
              } else if (cur.readResult.poisoned) {
                storeAfterPoisonRead = {
                  destVar: dest,
                  bytes: cur.bytes,
                  readResult: cur.readResult,
                  sourceAddress: cur.targetAddress,
                  sourceSize: cur.targetSize
                };
              }
            } else if (cur && !cur.readResult.poisoned && cur.readResult.exact !== null) {
              poisonedVars.delete(dest.name);
              uninitUbVars.delete(dest.name);
              const encoded = encodeBytes(cur.readResult.exact, dest.size, littleEndian);
              for (let k = 0; k < dest.size; k++) {
                mem[dstStart + k] = encoded[k];
              }
            } else if (POISONED_HEX.test(op.value) && op.value.length === 2 + dest.size * 2) {
              poisonedVars.add(dest.name);
              const encoded = parsePoisonedBytes(op.value, littleEndian);
              for (let k = 0; k < dest.size; k++) {
                mem[dstStart + k] = encoded[k];
              }
            } else {
              poisonedVars.delete(dest.name);
              uninitUbVars.delete(dest.name);
              const numeric = op.value === "nullptr" ? 0n : integerLiteral(op.value);
              if (numeric !== null) {
                const encoded = encodeBytes(numeric, dest.size, littleEndian);
                for (let k = 0; k < dest.size; k++) {
                  mem[dstStart + k] = encoded[k];
                }
              }
            }
            if (dest.kind === "ptr" && prev && prev.targets[dest.name] !== step2.targets[dest.name]) {
              ptrUbKind.delete(dest.name);
            }
          }
        }
      }
    }
    const step = trace.steps[clampedIndex];
    const punPointers = [];
    for (const [ptrName, targetName] of Object.entries(step.targets)) {
      const ptr = byName.get(ptrName);
      const target = byName.get(targetName);
      const pointee = punningPointee(ptr == null ? void 0 : ptr.type, aliases);
      if (!ptr || !target || !pointee) continue;
      if (target.kind !== "int") continue;
      const pointeeCanon = canonicalIntName(pointee.type, aliases);
      const targetCanon = canonicalIntName(target.type, aliases);
      if (pointeeCanon && targetCanon && pointeeCanon === targetCanon) {
        continue;
      }
      const isWindowActive = activePun !== null && activePun.pun.via === ptrName || storeAfterPunRead !== null && storeAfterPunRead.pun.via === ptrName;
      punPointers.push({
        ptrName,
        targetName,
        targetAddress: target.address,
        targetSize: target.size,
        pointeeType: pointee.type,
        pointeeSize: pointee.size,
        pointeeSigned: pointee.signed,
        direction: directionOf(pointee.size, target.size),
        windowActive: isWindowActive,
        ubKind: ptrUbKind.get(ptrName) ?? "none",
        ubTriggeredNow: ubTriggeredNowPtrs.has(ptrName)
      });
    }
    const primary = punPointers.find((p) => p.windowActive) ?? punPointers.find((p) => p.ubKind !== "none") ?? punPointers[0] ?? null;
    const bytes = [];
    for (let i = 0; i < totalBytes; i++) {
      const address = baseAddress + i;
      const owner = ownerAt(address);
      const ownerLive = owner !== null && liveVars.has(owner.name);
      let status = "none";
      if (primary) {
        const wStart = primary.targetAddress;
        const wEnd = wStart + primary.pointeeSize;
        const tStart = primary.targetAddress;
        const tEnd = tStart + primary.targetSize;
        if (address >= wStart && address < wEnd) {
          status = !owner || !ownerLive ? "padding" : owner.name === primary.targetName ? "owned" : "foreign";
        } else if (address >= tStart && address < tEnd) {
          status = "untouched";
        }
      }
      bytes.push({
        address,
        owner,
        before: beforeMem[i],
        after: mem[i],
        changed: clampedIndex > 0 && beforeMem[i] !== mem[i],
        status,
        corrupted: corruptedAddrs.has(address),
        corruptedBefore: corruptedBeforeSet.has(address),
        corruptedNow: corruptedNow.has(address)
      });
    }
    return {
      baseAddress,
      endAddress,
      bytes,
      varBefore,
      varAfter: decodeAll(mem),
      corruptedVars,
      uninitUbVars,
      uninitUbTriggeredNow,
      readForeignVars,
      punPointers,
      activePun,
      activePoisonRead,
      storeAfterPunRead,
      storeAfterPoisonRead,
      paneReadReplacement,
      prevPaneReadReplacement
    };
  }
  function pill(cx, cy, label, size, fill, stroke, ink) {
    const w = label.length * size * CHAR + 16;
    const h = size + 10;
    return rect(cx - w / 2, cy - h / 2, w, h, fill, stroke, h / 2, 1.8) + text(cx, cy + size * 0.35, label, size, ink, "middle");
  }
  function shiftSpan(span, at, oldLen, delta) {
    if (delta === 0) return span;
    const oldEnd = at + oldLen;
    const s = span[0] >= oldEnd ? span[0] + delta : span[0];
    const e = span[1] >= oldEnd ? span[1] + delta : span[1];
    return [s, e];
  }
  function patchTypedParts(parts, at, oldLen, delta) {
    if (!parts || delta === 0) return parts;
    return parts.map((part) => ({ ...part, span: shiftSpan(part.span, at, oldLen, delta) }));
  }
  function resolveEndianContext(c, sim) {
    const prevRep = sim.prevPaneReadReplacement;
    const prevDelta = prevRep && prevRep.resolvedValue !== prevRep.originalValue ? prevRep.resolvedValue.length - prevRep.originalValue.length : 0;
    const shiftAgainstPrev = (span) => {
      if (!prevRep || prevDelta === 0) return span;
      return shiftSpan(span, prevRep.span[0], prevRep.originalValue.length, prevDelta);
    };
    const patchStep = (st, idx, rep, isCurrent) => {
      if (!st) return null;
      const hasRep = Boolean(rep && rep.resolvedValue !== rep.originalValue);
      let patchedPane = st.pane;
      let patchedAddresses = st.addresses;
      let patchedExpr = st.expr;
      let patchedTypes = st.types;
      let patchedOp = st.op;
      if (hasRep && rep) {
        const { originalValue, resolvedValue, span } = rep;
        const [at, end] = span;
        if (st.pane.slice(at, end) === originalValue) {
          const delta = resolvedValue.length - originalValue.length;
          patchedPane = st.pane.slice(0, at) + resolvedValue + st.pane.slice(end);
          patchedAddresses = st.addresses.map((span2) => shiftSpan(span2, at, originalValue.length, delta));
          patchedExpr = st.expr ? shiftSpan(st.expr, at, originalValue.length, delta) : st.expr;
          patchedTypes = patchTypedParts(st.types, at, originalValue.length, delta);
          if (idx === rep.stepIndex && ((patchedOp == null ? void 0 : patchedOp.kind) === "read" || (patchedOp == null ? void 0 : patchedOp.kind) === "convert" || (patchedOp == null ? void 0 : patchedOp.kind) === "eval")) {
            patchedOp = { ...patchedOp, value: resolvedValue };
          } else if ((patchedOp == null ? void 0 : patchedOp.kind) === "write" && patchedOp.span[0] === at && patchedOp.span[1] === end) {
            patchedOp = {
              ...patchedOp,
              value: resolvedValue,
              span: [at, at + resolvedValue.length],
              destination: shiftSpan(patchedOp.destination, at, originalValue.length, delta)
            };
          }
        }
      }
      if (isCurrent && prevDelta !== 0 && patchedOp && (patchedOp.kind === "convert" || patchedOp.kind === "eval" || patchedOp.kind === "read" || patchedOp.kind === "deref" || patchedOp.kind === "addr")) {
        const nextSpan = shiftAgainstPrev(patchedOp.span);
        const nextOperator = patchedOp.kind === "convert" && patchedOp.operator ? shiftAgainstPrev(patchedOp.operator) : void 0;
        if (nextSpan[0] !== patchedOp.span[0] || nextSpan[1] !== patchedOp.span[1] || nextOperator && patchedOp.kind === "convert" && patchedOp.operator && (nextOperator[0] !== patchedOp.operator[0] || nextOperator[1] !== patchedOp.operator[1])) {
          patchedOp = patchedOp.kind === "convert" && nextOperator ? { ...patchedOp, span: nextSpan, operator: nextOperator } : { ...patchedOp, span: nextSpan };
        }
      }
      if (patchedPane === st.pane && patchedExpr === st.expr && patchedTypes === st.types && patchedOp === st.op) {
        return st;
      }
      return {
        ...st,
        pane: patchedPane,
        addresses: patchedAddresses,
        expr: patchedExpr,
        op: patchedOp,
        ...patchedTypes ? { types: patchedTypes } : {}
      };
    };
    const step = patchStep(c.step, c.index, sim.paneReadReplacement, true);
    const prev = patchStep(c.prev, c.index - 1, sim.prevPaneReadReplacement, false);
    if (step === c.step && prev === c.prev) return c;
    return { ...c, step, prev, op: c.op ? step.op : null };
  }
  function usesByteTileStore(sim) {
    const st = sim.storeAfterPunRead;
    if (st && (st.readResult.poisoned || st.bytes.length > 1)) return true;
    return Boolean(sim.storeAfterPoisonRead);
  }
  const PUN_BYTE_STAGGER = 0.08;
  const PUN_PULSE_DUR = 0.65;
  const PUN_TRAIL_FADE = 0.25;
  function punningStepSeconds(m, index) {
    var _a, _b, _c, _d, _e;
    const step = m.steps[index];
    const op = step.op;
    if (!op) return stepSeconds(m.steps, index);
    const at = arrival(op);
    if (op.kind === "write" && op.pun) {
      const sim = simulatePunningTrace(m.trace, index, true);
      const n = sim.activePun ? sim.activePun.bytes.length : 1;
      const last = at + Math.max(0, n - 1) * PUN_BYTE_STAGGER;
      const spillFlashEnd = at + PUN_BYTE_STAGGER + 0.35 + 0.3;
      return step.hold + Math.max(opSeconds(op), last + PUN_PULSE_DUR, last + PUN_TRAIL_FADE, spillFlashEnd);
    }
    if (op.kind === "read") {
      const sim = simulatePunningTrace(m.trace, index, true);
      const bytes = op.pun ? (_a = sim.activePun) == null ? void 0 : _a.bytes : (_b = sim.activePoisonRead) == null ? void 0 : _b.bytes;
      if (bytes) {
        const dep = departure(op);
        const n = bytes.length;
        const readStagger = n > 1 ? Math.min(PUN_BYTE_STAGGER, 0.3 / (n - 1)) : 0;
        const readDur = Math.max(0.45, Math.min(0.85, at - dep - readStagger * Math.max(0, n - 1)));
        const last = dep + Math.max(0, n - 1) * readStagger + readDur;
        return step.hold + Math.max(opSeconds(op), last + PUN_TRAIL_FADE, dep + 0.65 + 0.2);
      }
    }
    if (op.kind === "write") {
      const sim = simulatePunningTrace(m.trace, index, true);
      if (usesByteTileStore(sim)) {
        const n = ((_e = ((_c = sim.storeAfterPunRead) == null ? void 0 : _c.bytes) ?? ((_d = sim.storeAfterPoisonRead) == null ? void 0 : _d.bytes)) == null ? void 0 : _e.length) ?? 1;
        const last = at + Math.max(0, n - 1) * PUN_BYTE_STAGGER;
        return step.hold + Math.max(opSeconds(op), last + PUN_PULSE_DUR, last + PUN_TRAIL_FADE);
      }
    }
    return stepSeconds(m.steps, index);
  }
  function drawHudReticle(bx, by, bw, bh, leftCol, rightCol, splitX, openLeft = false, openRight = false) {
    const arm = Math.min(14, bw * 0.28);
    const tick = 5;
    const rx = bx + bw;
    const ry = by + bh;
    const mx = bx + bw / 2;
    const my = by + bh / 2;
    const rightTopCol = splitX !== null ? rightCol : leftCol;
    const topTickCol = splitX !== null && mx >= splitX ? rightCol : leftCol;
    let out = "";
    if (splitX !== null) {
      out += `<path d="M ${round(splitX)} ${round(by)} H ${round(bx)} V ${round(ry)} H ${round(splitX)}" fill="none" stroke="${leftCol}" stroke-opacity="0.32" stroke-dasharray="3 3" stroke-width="1.3"/><path d="M ${round(splitX)} ${round(by)} H ${round(rx)} V ${round(ry)} H ${round(splitX)}" fill="none" stroke="${rightCol}" stroke-opacity="0.4" stroke-dasharray="3 3" stroke-width="1.3"/>`;
    } else {
      out += `<rect x="${round(bx)}" y="${round(by)}" width="${round(bw)}" height="${round(bh)}" fill="none" stroke="${leftCol}" stroke-opacity="0.32" stroke-dasharray="3 3" stroke-width="1.3"/>`;
    }
    if (!openLeft) {
      out += `<path d="M ${round(bx)} ${round(by + arm)} V ${round(by)} H ${round(bx + arm)}" fill="none" stroke="${leftCol}" stroke-width="3.2" stroke-linecap="square"/><path d="M ${round(bx)} ${round(ry - arm)} V ${round(ry)} H ${round(bx + arm)}" fill="none" stroke="${leftCol}" stroke-width="3.2" stroke-linecap="square"/><line x1="${round(bx)}" y1="${round(my)}" x2="${round(bx + tick)}" y2="${round(my)}" stroke="${leftCol}" stroke-width="2.2"/>`;
    }
    if (!openRight) {
      out += `<path d="M ${round(rx - arm)} ${round(by)} H ${round(rx)} V ${round(by + arm)}" fill="none" stroke="${rightTopCol}" stroke-width="3.2" stroke-linecap="square"/><path d="M ${round(rx - arm)} ${round(ry)} H ${round(rx)} V ${round(ry - arm)}" fill="none" stroke="${rightTopCol}" stroke-width="3.2" stroke-linecap="square"/><line x1="${round(rx)}" y1="${round(my)}" x2="${round(rx - tick)}" y2="${round(my)}" stroke="${rightTopCol}" stroke-width="2.2"/>`;
    }
    out += `<line x1="${round(mx)}" y1="${round(by)}" x2="${round(mx)}" y2="${round(by + tick)}" stroke="${topTickCol}" stroke-width="2.2"/><line x1="${round(mx)}" y1="${round(ry)}" x2="${round(mx)}" y2="${round(ry - tick)}" stroke="${topTickCol}" stroke-width="2.2"/>`;
    return out;
  }
  function punReticle(c, sim, ptr, byteW, cellH, pCol) {
    var _a, _b, _c;
    const { g, P, animate, op } = c;
    const at = op ? arrival(op) : 0;
    const dep = op ? departure(op) : 0;
    const pad = 3.5;
    const ownEndAddr = ptr.targetAddress + ptr.targetSize;
    const isWritingPtr = animate && (op == null ? void 0 : op.kind) === "write" && op.name === ptr.ptrName;
    const isDeref = animate && (op == null ? void 0 : op.kind) === "deref" && op.via === ptr.ptrName;
    const isPunRead = ((_a = sim.activePun) == null ? void 0 : _a.kind) === "read" && sim.activePun.pun.via === ptr.ptrName;
    const isPunWrite = ((_b = sim.activePun) == null ? void 0 : _b.kind) === "write" && sim.activePun.pun.via === ptr.ptrName;
    const opCol = ptr.ubKind === "read" || isPunRead || ((_c = sim.storeAfterPunRead) == null ? void 0 : _c.pun.via) === ptr.ptrName ? P.read : P.write;
    const segs = flushAddressSegments(g, ptr.targetAddress, ptr.pointeeSize);
    let out = "";
    for (const seg of segs) {
      const bx = seg.x - pad;
      const by = seg.y - pad;
      const bw = seg.w + 2 * pad;
      const bh = cellH + 2 * pad;
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      const openLeft = !seg.isFirst;
      const openRight = !seg.isLast;
      const segEnd = seg.start + seg.size;
      let inner = "";
      if (ptr.direction === "larger" && ptr.ubKind !== "none") {
        const calm = drawHudReticle(bx, by, bw, bh, pCol, pCol, null, openLeft, openRight);
        let breached;
        if (seg.start >= ownEndAddr) {
          breached = drawHudReticle(bx, by, bw, bh, P.error, P.error, null, openLeft, openRight);
        } else if (segEnd <= ownEndAddr) {
          breached = drawHudReticle(bx, by, bw, bh, opCol, opCol, null, openLeft, openRight);
        } else {
          const splitX = seg.x + (ownEndAddr - seg.start) * byteW;
          breached = drawHudReticle(bx, by, bw, bh, opCol, P.error, splitX, openLeft, openRight);
        }
        const triggerAt = isPunRead ? dep : at;
        inner = swapAt(triggerAt, calm, breached, Boolean(animate && ptr.ubTriggeredNow && (isPunWrite || isPunRead)));
      } else {
        const col = ptr.windowActive ? opCol : pCol;
        inner = drawHudReticle(bx, by, bw, bh, col, col, null, openLeft, openRight);
      }
      let wrapped2 = inner;
      if (isWritingPtr) {
        const lockBegin = at + 0.52;
        wrapped2 = `<g opacity="0">${fade(0, 1, 0.14, lockBegin)}<g transform="translate(${round(cx)} ${round(cy)})"><g>` + animateTransform({
          type: "scale",
          values: [1.28, 0.96, 1],
          times: [0, 0.74, 1],
          ease: [[0.2, 0, 0.2, 1], STANDARD],
          begin: lockBegin,
          dur: 0.46
        }) + `<g transform="translate(${round(-cx)} ${round(-cy)})">${inner}</g></g></g></g>`;
      } else if (isDeref) {
        wrapped2 = pulseAbout(cx, cy, inner, at - 0.18);
      }
      out += wrapped2;
    }
    return `<g class="cv-pun-reticle" data-ptr="${ptr.ptrName}">${out}</g>`;
  }
  function punningArrows(c, sim, posOf, byteW) {
    const { op } = c;
    const punNames = new Set(sim.punPointers.map((p) => p.ptrName));
    const activeArcPtrs = /* @__PURE__ */ new Set();
    if (sim.activePun) activeArcPtrs.add(sim.activePun.pun.via);
    if (sim.storeAfterPunRead) activeArcPtrs.add(sim.storeAfterPunRead.pun.via);
    if ((op == null ? void 0 : op.kind) === "write" && punNames.has(op.name)) activeArcPtrs.add(op.name);
    if ((op == null ? void 0 : op.kind) === "deref" && op.via && punNames.has(op.via)) activeArcPtrs.add(op.via);
    return routedArrows(c, {
      posOf,
      byteW,
      punNames,
      prevPunNames: () => new Set(
        simulatePunningTrace(c.m.trace, Math.max(0, c.index - 1), c.littleEndian).punPointers.map((p) => p.ptrName)
      ),
      activeArcPtrs
    });
  }
  function punningScene(c) {
    var _a, _b, _c, _d, _e, _f, _g;
    const sim = simulatePunningTrace(c.m.trace, c.index, c.littleEndian);
    const { g, P, animate, op, step } = c;
    const { defs, padId, ubId } = hatchDefs(P);
    const oldLine = previousLine(c);
    const byteW = g.byteWidth;
    const cellH = ((_a = g.leaves[0]) == null ? void 0 : _a.h) ?? BYTE_CELL_HEIGHT;
    const byteRowOffset = byteCellMetrics(cellH, byteW).hexCenterY + 2;
    const posOf = (addr) => flushAddrPos(g, addr);
    const at = op ? arrival(op) : 0;
    const dep = op ? departure(op) : 0;
    const isPunWrite = ((_b = sim.activePun) == null ? void 0 : _b.kind) === "write";
    const isPunRead = ((_c = sim.activePun) == null ? void 0 : _c.kind) === "read";
    const isPoisonRead = sim.activePoisonRead !== null;
    const byteTileStore = usesByteTileStore(sim);
    const involvedNames = /* @__PURE__ */ new Set();
    if (sim.activePun) {
      involvedNames.add(sim.activePun.pun.via);
      involvedNames.add(sim.activePun.targetName);
    }
    if (sim.activePoisonRead) {
      involvedNames.add(sim.activePoisonRead.varName);
    }
    if (sim.storeAfterPunRead) {
      involvedNames.add(sim.storeAfterPunRead.destVar.name);
      involvedNames.add(sim.storeAfterPunRead.pun.via);
      involvedNames.add(((_d = sim.punPointers.find((p) => p.ptrName === sim.storeAfterPunRead.pun.via)) == null ? void 0 : _d.targetName) ?? "");
    }
    if (sim.storeAfterPoisonRead) {
      involvedNames.add(sim.storeAfterPoisonRead.destVar.name);
    }
    if ((op == null ? void 0 : op.kind) === "write") {
      const ptr = sim.punPointers.find((p) => p.ptrName === op.name);
      if (ptr) {
        involvedNames.add(ptr.ptrName);
        involvedNames.add(ptr.targetName);
      }
    }
    const mem = renderByteMemory(c, {
      padId,
      ubId,
      minEndAddress: sim.endAddress,
      paddingByte(addr) {
        const slot2 = sim.bytes[addr - sim.baseAddress];
        if (!slot2 || !slot2.corrupted) return null;
        const revealAt = isPunWrite && sim.activePun ? at + 0.08 * Math.max(0, addr - sim.activePun.targetAddress) : at;
        return {
          value: slot2.after,
          beforeValue: slot2.before,
          corrupted: true,
          corruptedBefore: slot2.corruptedBefore,
          corruptedNow: slot2.corruptedNow,
          revealAt
        };
      },
      stateOf(leaf) {
        var _a2, _b2;
        const beforeDec = sim.varBefore.get(leaf.name) ?? null;
        const afterDec = sim.varAfter.get(leaf.name) ?? null;
        if (afterDec === null) {
          return {
            beforeHeader: null,
            afterHeader: null,
            bytes: [],
            changing: false,
            corrupted: false,
            corruptedNow: false,
            keepBright: false,
            suppressDefaultHighlight: Boolean(isPunWrite || isPunRead)
          };
        }
        const isCorrupted = sim.corruptedVars.has(leaf.name);
        const isDestTileStore = Boolean(
          byteTileStore && (((_a2 = sim.storeAfterPunRead) == null ? void 0 : _a2.destVar.name) === leaf.name || ((_b2 = sim.storeAfterPoisonRead) == null ? void 0 : _b2.destVar.name) === leaf.name)
        );
        const isNormalWrite = Boolean((op == null ? void 0 : op.kind) === "write" && op.name === leaf.name && !isPunWrite && !isDestTileStore);
        const changing = Boolean(
          isNormalWrite || isDestTileStore || isPunWrite && sim.activePun && leaf.address < sim.activePun.targetAddress + sim.activePun.pun.size && leaf.address + leaf.size > sim.activePun.targetAddress
        );
        const allUnknown = afterDec.text === "?" && !afterDec.poisoned;
        let corruptedNow = false;
        const bytes = [];
        for (let k = 0; k < leaf.size; k++) {
          const addr = leaf.address + k;
          const slot2 = sim.bytes[addr - sim.baseAddress];
          if (!slot2) continue;
          if (slot2.corruptedNow) corruptedNow = true;
          const revealAt = isPunWrite && sim.activePun ? at + 0.08 * Math.max(0, addr - sim.activePun.targetAddress) : isDestTileStore ? at + 0.08 * k : at;
          bytes.push({
            before: slot2.before,
            after: slot2.after,
            corrupted: slot2.corrupted,
            corruptedNow: slot2.corruptedNow,
            poisoned: !allUnknown && slot2.after === "?",
            revealAt
          });
        }
        const keepBright = isCorrupted || Boolean(isPunRead) && sim.readForeignVars.has(leaf.name) || involvedNames.has(leaf.name);
        return {
          beforeHeader: beforeDec ? { text: beforeDec.text, poisoned: beforeDec.poisoned } : null,
          afterHeader: { text: afterDec.text, poisoned: afterDec.poisoned },
          bytes,
          changing,
          corrupted: isCorrupted,
          corruptedNow,
          keepBright,
          suppressDefaultHighlight: Boolean(isPunWrite || isPunRead || isPoisonRead)
        };
      }
    });
    let accessFlash = "";
    if (animate && sim.activePun && (isPunWrite || isPunRead)) {
      const { targetAddress, targetSize, pun, direction } = sim.activePun;
      const highlight = isPunWrite ? transientWriteHighlight : transientReadHighlight;
      const okCol = isPunWrite ? P.write : P.read;
      if (direction === "larger") {
        const ownBytes = Math.min(targetSize, pun.size);
        for (const seg of flushAddressSegments(g, targetAddress, ownBytes)) {
          accessFlash += highlight(seg.x, seg.y, seg.w, cellH, okCol, at);
        }
        const spillBytes = pun.size - ownBytes;
        if (spillBytes > 0) {
          for (const seg of flushAddressSegments(g, targetAddress + ownBytes, spillBytes)) {
            accessFlash += highlight(seg.x, seg.y, seg.w, cellH, P.error, isPunWrite ? at + 0.08 : at);
          }
        }
      } else {
        for (const seg of flushAddressSegments(g, targetAddress, pun.size)) {
          accessFlash += highlight(seg.x, seg.y, seg.w, cellH, okCol, at);
        }
      }
    } else if (animate && sim.activePoisonRead) {
      const { address, size, bytes } = sim.activePoisonRead;
      if (bytes.every((b) => b === "?")) {
        for (const seg of flushAddressSegments(g, address, size)) {
          accessFlash += transientReadHighlight(seg.x, seg.y, seg.w, cellH, P.error, at);
        }
      } else {
        for (let k = 0; k < size; k++) {
          const col = bytes[k] === "?" ? P.error : P.read;
          const p = posOf(address + k);
          accessFlash += transientReadHighlight(p.x, p.y, byteW, cellH, col, at);
        }
      }
    }
    const arcMarkup = punningArrows(c, sim, posOf, byteW);
    let scopeReticles = "";
    for (const ptr of sim.punPointers) {
      const ptrLeaf = g.leaves.find((l) => l.name === ptr.ptrName);
      if (!ptrLeaf) continue;
      scopeReticles += punReticle(c, sim, ptr, byteW, cellH, ptrLeaf.color);
    }
    let belowOverlay = "";
    const rowTypeBottom = (rowY) => {
      const rowNames = new Set(g.leaves.filter((l) => Math.abs(l.y - rowY) < 1).map((l) => l.name));
      const rowLabels = g.typeLabels.filter((l) => rowNames.has(l.name));
      return rowLabels.length ? Math.max(...rowLabels.map((l) => l.top + LABEL.memory + 7)) : rowY + cellH + 40;
    };
    const punUbCovered = /* @__PURE__ */ new Set();
    for (const ptr of sim.punPointers) {
      if (ptr.direction !== "larger" || ptr.ubKind === "none") continue;
      punUbCovered.add(ptr.targetName);
      const ownEndAddr = ptr.targetAddress + ptr.targetSize;
      const ownCol = ptr.ubKind === "read" ? P.read : P.write;
      const segs = flushAddressSegments(g, ptr.targetAddress, ptr.pointeeSize);
      let badgePlaced = false;
      let calInner = "";
      for (const seg of segs) {
        const segLeft = seg.x;
        const segRight = seg.x + seg.w;
        const segEnd = seg.start + seg.size;
        const brY = rowTypeBottom(seg.y) + 16;
        const tickTop = brY - 10;
        const leftTick = seg.isFirst ? `M ${round(segLeft + 2)} ${tickTop} V ${brY}` : `M ${round(segLeft)} ${brY}`;
        const rightTick = seg.isLast ? `H ${round(segRight - 2)} V ${tickTop}` : `H ${round(segRight)}`;
        if (segEnd <= ownEndAddr) {
          calInner += `<path d="${leftTick} ${rightTick}" fill="none" stroke="${ownCol}" stroke-width="2.2"/>`;
        } else if (seg.start >= ownEndAddr) {
          calInner += `<path d="${leftTick} ${rightTick}" fill="none" stroke="${P.error}" stroke-width="2.8"/>`;
          if (!badgePlaced) {
            calInner += pill((segLeft + segRight) / 2, brY + 18, "⚠ UB", 13.5, P.error, P.error, P.bg);
            badgePlaced = true;
          }
        } else {
          const ownEndX = seg.x + (ownEndAddr - seg.start) * byteW;
          calInner += `<path d="${leftTick} H ${round(ownEndX)}" fill="none" stroke="${ownCol}" stroke-width="2.2"/><path d="M ${round(ownEndX)} ${brY} ${rightTick}" fill="none" stroke="${P.error}" stroke-width="2.8"/>`;
          if (!badgePlaced) {
            calInner += pill((ownEndX + segRight) / 2, brY + 18, "⚠ UB", 13.5, P.error, P.error, P.bg);
            badgePlaced = true;
          }
        }
      }
      const cal = `<g class="cv-ub-badge" data-ptr="${ptr.ptrName}">${calInner}</g>`;
      const triggersNow = animate && ptr.ubTriggeredNow && (isPunRead && ((_e = sim.activePun) == null ? void 0 : _e.pun.via) === ptr.ptrName || isPunWrite && ((_f = sim.activePun) == null ? void 0 : _f.pun.via) === ptr.ptrName);
      const showAt = isPunRead ? dep : at;
      belowOverlay += triggersNow ? `<g opacity="0">${fade(0, 1, 0.25, showAt)}${cal}</g>` : cal;
    }
    for (const varName of sim.uninitUbVars) {
      if (punUbCovered.has(varName)) continue;
      const leaf = g.leaves.find((l) => l.name === varName);
      if (!leaf) continue;
      const startPos = posOf(leaf.address);
      const wLeft = startPos.x;
      const wRight = wLeft + leaf.size * byteW;
      const brY = rowTypeBottom(startPos.y) + 16;
      const tickTop = brY - 10;
      const cal = `<g class="cv-ub-badge" data-var="${leaf.name}"><path d="M ${round(wLeft + 2)} ${tickTop} V ${brY} H ${round(wRight - 2)} V ${tickTop}" fill="none" stroke="${P.error}" stroke-width="2.8"/>` + pill((wLeft + wRight) / 2, brY + 18, "⚠ UB", 13.5, P.error, P.error, P.bg) + "</g>";
      const triggersNow = animate && sim.uninitUbTriggeredNow.has(varName) && ((_g = sim.activePoisonRead) == null ? void 0 : _g.varName) === varName;
      belowOverlay += triggersNow ? `<g opacity="0">${fade(0, 1, 0.25, dep)}${cal}</g>` : cal;
    }
    let wb = "";
    let flight$1 = "";
    const stripSource = isPunWrite || isPunRead ? {
      bytes: sim.activePun.bytes,
      targetAddress: sim.activePun.targetAddress,
      targetSize: sim.activePun.targetSize,
      direction: sim.activePun.direction,
      destVar: null,
      mode: isPunRead ? "read" : "write"
    } : isPoisonRead && sim.activePoisonRead ? {
      bytes: sim.activePoisonRead.bytes,
      targetAddress: sim.activePoisonRead.address,
      targetSize: sim.activePoisonRead.size,
      direction: "same",
      destVar: null,
      mode: "read"
    } : byteTileStore && sim.storeAfterPunRead ? {
      bytes: sim.storeAfterPunRead.bytes,
      targetAddress: sim.storeAfterPunRead.targetAddress,
      targetSize: sim.storeAfterPunRead.targetSize,
      direction: sim.storeAfterPunRead.direction,
      destVar: sim.storeAfterPunRead.destVar,
      mode: "store"
    } : byteTileStore && sim.storeAfterPoisonRead ? {
      bytes: sim.storeAfterPoisonRead.bytes,
      targetAddress: sim.storeAfterPoisonRead.sourceAddress,
      targetSize: sim.storeAfterPoisonRead.sourceSize,
      direction: "same",
      destVar: sim.storeAfterPoisonRead.destVar,
      mode: "store"
    } : null;
    if (stripSource) {
      const stripY = g.ty + 28;
      const tileW = 44;
      const tileH = 30;
      const tileGap = 6;
      const slotCount = stripSource.direction === "smaller" ? Math.max(stripSource.bytes.length, stripSource.targetSize) : stripSource.bytes.length;
      const stripW = slotCount * tileW + Math.max(0, slotCount - 1) * tileGap;
      const stepOp = step.op;
      const rhsStart = stepOp && "span" in stepOp ? stepOp.span[0] : Math.max(0, step.pane.indexOf("= ") + 2);
      const tilesX = Math.max(
        g.pane.x + 12,
        Math.min(g.tx + rhsStart * g.paneChar, g.pane.x + g.pane.w - 12 - stripW)
      );
      const count = stripSource.bytes.length;
      const readStagger = count > 1 ? Math.min(0.08, 0.3 / (count - 1)) : 0;
      const readDur = Math.max(0.45, Math.min(0.85, at - dep - readStagger * Math.max(0, count - 1)));
      for (let k = 0; k < count; k++) {
        const addr = stripSource.targetAddress + k;
        const slot2 = sim.bytes[addr - sim.baseAddress];
        const bval = stripSource.bytes[k];
        const label = typeof bval === "number" ? hexByte(bval) : "??";
        const isOobSlot = slot2 && (slot2.status === "padding" || slot2.status === "foreign");
        const isBad = stripSource.mode === "store" ? bval === "?" || stripSource.direction === "larger" && Boolean(isOobSlot) : Boolean(isOobSlot) || bval === "?";
        const tx = tilesX + k * (tileW + tileGap);
        const isReadPhase = stripSource.mode === "read";
        const baseStroke = isReadPhase ? P.read : P.write;
        const baseFill = isReadPhase ? P.readFill : P.writeFill;
        const stroke = isBad ? P.error : baseStroke;
        const fill = isBad ? P.panel : baseFill;
        const tileMarkup = rect(tx, stripY, tileW, tileH, fill, stroke, 5, 2) + text(tx + tileW / 2, stripY + 20, label, 15.5, stroke, "middle");
        const tileFlight = (sx, sy, ex, ey, begin, dur, end, col, dataMemEnd) => {
          const midY = (sy + ey) / 2;
          const path = `M ${round(sx)} ${round(sy)} C ${round(sx)} ${round(midY)}, ${round(ex)} ${round(midY)}, ${round(ex)} ${round(ey)}`;
          return flight({
            path,
            begin,
            dur,
            end,
            fadeIn: 0.1,
            hideAt: end + 0.05,
            dataMemEnd,
            token: rect(-20, -14, 40, 28, P.panel, col, 6, 2) + text(0, 6, label, 15, col, "middle"),
            trail: { color: col, width: 2.4, opacity: 0.5, fadeIn: 0.2, fadeOut: 0.25, fadeOutAt: end }
          });
        };
        if (animate && stripSource.mode === "read") {
          const sp = posOf(addr);
          const begin = dep + k * readStagger;
          const end = begin + readDur;
          const flyCol = isOobSlot || bval === "?" ? P.error : P.read;
          wb += `<g opacity="0">${show(end)}${tileMarkup}</g>`;
          flight$1 += tileFlight(
            sp.x + byteW / 2,
            sp.y + byteRowOffset,
            tx + tileW / 2,
            stripY + tileH / 2,
            begin,
            readDur,
            end,
            flyCol,
            "start"
          );
        } else {
          wb += tileMarkup;
          if (animate && stripSource.mode === "write") {
            const ep = posOf(addr);
            const dur = 0.85;
            const end = at + k * 0.08;
            const begin = Math.max(0.2, end - dur);
            const flyCol = isOobSlot ? P.error : P.write;
            flight$1 += tileFlight(
              tx + tileW / 2,
              stripY,
              ep.x + byteW / 2,
              ep.y + byteRowOffset,
              begin,
              dur,
              end,
              flyCol,
              "end"
            );
          } else if (animate && stripSource.mode === "store" && stripSource.destVar) {
            const ep = posOf(stripSource.destVar.address + k);
            const dur = 0.85;
            const end = at + k * 0.08;
            const begin = Math.max(0.2, end - dur);
            flight$1 += tileFlight(
              tx + tileW / 2,
              stripY,
              ep.x + byteW / 2,
              ep.y + byteRowOffset,
              begin,
              dur,
              end,
              stroke,
              "end"
            );
          }
        }
      }
      if (stripSource.direction === "smaller") {
        let slots = "";
        for (let k = stripSource.bytes.length; k < stripSource.targetSize; k++) {
          const tx = tilesX + k * (tileW + tileGap);
          slots += `<rect x="${round(tx)}" y="${stripY}" width="${tileW}" height="${tileH}" rx="5" fill="none" stroke="${P.grey}" stroke-opacity="0.75" stroke-dasharray="4 3" stroke-width="1.6"/>`;
        }
        wb += animate && stripSource.mode === "read" ? `<g opacity="0">${fade(0, 1, 0.2, dep + 0.65)}${slots}</g>` : slots;
      }
    }
    const paneMarkup = colorPoisonHexInSvg(pane(c, animate && copies(c.m.steps, c.index)), P.error);
    const outputMarkup = colorPoisonHexInSvg(output(c), P.error);
    const transferMarkup = !animate || isPunWrite || isPunRead || isPoisonRead || byteTileStore ? "" : colorPoisonHexInSvg(transfers(c), P.error);
    return defs + code(c, oldLine) + tether(c, oldLine) + arcMarkup + mem + accessFlash + scopeReticles + belowOverlay + paneMarkup + wb + outputMarkup + transferMarkup + flight$1;
  }
  const PUNNING_VIEW = {
    geometry(m) {
      const ubRanges = punningUbRanges(m.trace);
      return {
        minByteWidth: 46,
        minColumnWidth: 540,
        cellHeight: BYTE_CELL_HEIGHT,
        maxCellHeight: BYTE_CELL_MAX_HEIGHT,
        extraRowBottom(startAddress, endAddress) {
          return ubRanges.some((r) => r.start < endAddress && r.end > startAddress) ? 50 : 0;
        },
        extraPaneHeight: 46,
        flush: true,
        minEndAddress: punningMinEndAddress(m.trace)
      };
    },
    sizing: {
      stackBelow: 600,
      maxScale: 0.72,
      stackedMaxScale: 0.62,
      minBytePx: 26
    },
    byteOrder: true,
    resolveContext(c) {
      const sim = simulatePunningTrace(c.m.trace, c.index, c.littleEndian);
      return resolveEndianContext(c, sim);
    },
    scene: punningScene,
    stepSeconds: punningStepSeconds
  };
  const viewOf = (m) => m.trace.punning ? PUNNING_VIEW : m.trace.bits ? BITS_VIEW : m.trace.frames ? CALLS_VIEW : DEFAULT_VIEW;
  function follow(g, line, offset) {
    const view = g.codeView;
    if (!view) return 0;
    const pad = 40;
    const top = g.lineY(line) - 44 - g.code.y;
    const bottom = g.codeRows[line].at(-1).y + 22 - g.code.y;
    let next = offset;
    if (top - pad < next) next = top - pad;
    if (bottom + pad > next + view.h) next = bottom + pad - view.h;
    return Math.max(0, Math.min(view.maxScroll, next));
  }
  function scrolledBy(g, offset) {
    const top = g.code.y;
    const bottom = g.code.y + g.code.h;
    return {
      ...g,
      lineY: (i) => g.lineY(i) - offset,
      codeRows: g.codeRows.map((rows) => rows.map((row) => ({ ...row, y: row.y - offset }))),
      typeTargets: g.typeTargets.flatMap((t) => {
        if (!t.underline) return [t];
        const end = t.y - offset + t.h;
        const y = Math.max(top, t.y - offset);
        const h = Math.min(bottom, end) - y;
        return h > 0 ? [{ ...t, y, h, underline: end <= bottom }] : [];
      })
    };
  }
  let clipSeq = 0;
  class CodeScroller {
    constructor(opts) {
      __publicField(this, "svg");
      __publicField(this, "lineScroll");
      __publicField(this, "getGeometry");
      __publicField(this, "onScroll");
      __publicField(this, "clipId", `cv-code-clip-${++clipSeq}`);
      /** Removes the scroller's own listeners on dispose, and a drag/touch gesture's as it ends. */
      __publicField(this, "listening", new AbortController());
      __publicField(this, "drag", null);
      __publicField(this, "touchListening", null);
      __publicField(this, "touchGesture", null);
      __publicField(this, "handledTouchEvents", /* @__PURE__ */ new WeakSet());
      /** Where the code is scrolled, whether the reader put it there, and for which step. */
      __publicField(this, "state", { offset: 0, manual: false, index: -1 });
      __publicField(this, "touchScroll", null);
      __publicField(this, "suppressClickUntil", 0);
      __publicField(this, "frame", 0);
      __publicField(this, "endTouch", (event) => {
        var _a, _b;
        if (event) {
          if (this.handledTouchEvents.has(event)) return;
          this.handledTouchEvents.add(event);
        }
        if ((_a = this.touchScroll) == null ? void 0 : _a.moved) {
          this.suppressClickUntil = performance.now() + 400;
        }
        (_b = this.touchGesture) == null ? void 0 : _b.abort();
        this.touchGesture = null;
        this.touchScroll = null;
      });
      __publicField(this, "onTouchMove", (event) => {
        var _a;
        if (this.handledTouchEvents.has(event)) return;
        this.handledTouchEvents.add(event);
        const state = this.touchScroll;
        const view = (_a = this.getGeometry()) == null ? void 0 : _a.codeView;
        if (!state || !view || event.touches.length !== 1) {
          this.endTouch();
          return;
        }
        const touch = Array.from(event.touches).find((t) => t.identifier === state.id);
        if (!touch) return;
        const stepDy = touch.clientY - state.lastY;
        state.lastY = touch.clientY;
        if (state.locked === "page") return;
        if (state.locked === "thumb") {
          const dy = touch.clientY - state.startY;
          if (Math.abs(dy) >= 2) state.moved = true;
          this.scrollTo(state.startOffset + dy * state.thumbScale);
          if (event.cancelable) event.preventDefault();
          return;
        }
        if (state.locked === null) {
          const dx = touch.clientX - state.startX;
          const dy = touch.clientY - state.startY;
          const dist = Math.hypot(dx, dy);
          if (dist < 2) return;
          if (Math.abs(dx) > Math.abs(dy)) {
            state.locked = "page";
            return;
          }
          const atTop = dy > 0 && this.state.offset <= 0.5;
          const atBottom = dy < 0 && this.state.offset >= view.maxScroll - 0.5;
          if (atTop || atBottom) {
            state.locked = "page";
            return;
          }
          state.locked = "code";
          if (dist >= 5) state.moved = true;
          this.scrollTo(this.state.offset - dy * this.unitsPerPixel());
          if (event.cancelable) event.preventDefault();
          return;
        }
        if (Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY) >= 5) {
          state.moved = true;
        }
        this.scrollTo(this.state.offset - stepDy * this.unitsPerPixel());
        if (event.cancelable) event.preventDefault();
      });
      this.svg = opts.svg;
      this.lineScroll = opts.lineScroll;
      this.getGeometry = opts.getGeometry;
      this.onScroll = opts.onScroll;
      this.attachListeners();
    }
    get scroll() {
      return this.state;
    }
    /** The step's code scroll: following its line unless the reader scrolled during it. */
    scrollFor(index, line, animate) {
      const g = this.getGeometry();
      const lines = this.svg.querySelector(".cv-lines");
      this.syncTouchListeners(Boolean(g == null ? void 0 : g.codeView));
      if (!(g == null ? void 0 : g.codeView)) {
        this.state = { offset: 0, manual: false, index };
        lines == null ? void 0 : lines.removeAttribute("clip-path");
        return void 0;
      }
      lines == null ? void 0 : lines.setAttribute("clip-path", `url(#${this.clipId})`);
      const from = this.state.offset;
      if (index !== this.state.index) this.state.manual = false;
      if (!this.state.manual) this.state.offset = follow(g, line, from);
      this.state.offset = Math.max(0, Math.min(this.state.offset, g.codeView.maxScroll));
      this.state.index = index;
      const to = this.state.offset;
      return { from: animate && !this.state.manual ? from : to, to, clip: this.clipId };
    }
    /** Line targets glide with the code as it follows the step, so each stays over its line. */
    glideLines(scroll) {
      var _a;
      (_a = this.lineScroll.querySelector(":scope > animateTransform")) == null ? void 0 : _a.remove();
      const shift = scroll ? scroll.to - scroll.from : 0;
      if (shift) this.lineScroll.insertAdjacentHTML("beforeend", scrollGlide(shift));
    }
    dispose() {
      var _a, _b, _c;
      this.listening.abort();
      (_a = this.drag) == null ? void 0 : _a.abort();
      (_b = this.touchListening) == null ? void 0 : _b.abort();
      this.touchListening = null;
      (_c = this.touchGesture) == null ? void 0 : _c.abort();
      this.touchGesture = null;
      this.touchScroll = null;
      this.suppressClickUntil = 0;
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    /** The point under a pointer or touch event, in the stage's units. */
    point(event) {
      const matrix = this.svg.getScreenCTM();
      return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
    }
    /** Stage units per CSS pixel. */
    unitsPerPixel() {
      const g = this.getGeometry();
      const width = this.svg.getBoundingClientRect().width;
      return width > 0 && g ? g.width / width : 1;
    }
    inCodePanel(p) {
      const g = this.getGeometry();
      if (!(g == null ? void 0 : g.codeView) || !p) return false;
      const { x, y, w, h } = g.code;
      return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
    }
    /** Scrolls the code to `offset`, as far as it goes. */
    scrollTo(offset) {
      var _a;
      const view = (_a = this.getGeometry()) == null ? void 0 : _a.codeView;
      if (!view) return;
      const next = Math.max(0, Math.min(view.maxScroll, offset));
      if (next === this.state.offset) return;
      this.state.offset = next;
      this.state.manual = true;
      if (!this.frame) {
        this.frame = requestAnimationFrame(() => {
          this.frame = 0;
          this.onScroll();
        });
      }
    }
    /**
     * Attach non-passive touch listeners only while a scrollable code window exists, so non-scrolling
     * visualizations never block page swipes, while iOS WebKit sees a permanent non-passive touchmove
     * region before touchstart arrives.
     */
    syncTouchListeners(enabled) {
      var _a, _b;
      if (!enabled) {
        (_a = this.touchListening) == null ? void 0 : _a.abort();
        this.touchListening = null;
        (_b = this.touchGesture) == null ? void 0 : _b.abort();
        this.touchGesture = null;
        this.touchScroll = null;
        return;
      }
      if (this.touchListening || this.listening.signal.aborted) return;
      const ctrl = this.touchListening = new AbortController();
      const { signal } = ctrl;
      this.svg.addEventListener(
        "touchstart",
        (event) => {
          var _a2, _b2, _c, _d;
          this.suppressClickUntil = 0;
          (_a2 = this.drag) == null ? void 0 : _a2.abort();
          this.drag = null;
          (_b2 = this.touchGesture) == null ? void 0 : _b2.abort();
          this.touchGesture = null;
          const g = this.getGeometry();
          if (event.touches.length !== 1 || !(g == null ? void 0 : g.codeView)) {
            this.touchScroll = null;
            return;
          }
          const touch = event.touches[0];
          const onThumb = Boolean((_d = (_c = event.target) == null ? void 0 : _c.closest) == null ? void 0 : _d.call(_c, ".cv-code-thumb"));
          if (onThumb) {
            const thumb = codeThumb(g, this.state.offset);
            if (!thumb) {
              this.touchScroll = null;
              return;
            }
            if (event.cancelable) event.preventDefault();
            this.touchScroll = {
              id: touch.identifier,
              startX: touch.clientX,
              startY: touch.clientY,
              lastY: touch.clientY,
              locked: "thumb",
              moved: false,
              startOffset: this.state.offset,
              thumbScale: thumb.scrollPerUnit * this.unitsPerPixel()
            };
          } else {
            if (!this.inCodePanel(this.point(touch))) {
              this.touchScroll = null;
              return;
            }
            this.touchScroll = {
              id: touch.identifier,
              startX: touch.clientX,
              startY: touch.clientY,
              lastY: touch.clientY,
              locked: null,
              moved: false,
              startOffset: this.state.offset,
              thumbScale: 0
            };
          }
          const target = event.target instanceof EventTarget ? event.target : this.svg;
          if (target !== this.svg) {
            const gesture = this.touchGesture = new AbortController();
            target.addEventListener("touchmove", this.onTouchMove, {
              passive: false,
              signal: gesture.signal
            });
            target.addEventListener("touchend", this.endTouch, { passive: true, signal: gesture.signal });
            target.addEventListener("touchcancel", this.endTouch, { passive: true, signal: gesture.signal });
          }
        },
        { passive: false, signal }
      );
      this.svg.addEventListener("touchmove", this.onTouchMove, { passive: false, signal });
      this.svg.addEventListener("touchend", this.endTouch, { passive: true, signal });
      this.svg.addEventListener("touchcancel", this.endTouch, { passive: true, signal });
    }
    /** Wheel or touch drag over the code, a dragged thumb, and focus on a hidden line scroll the code. */
    attachListeners() {
      var _a;
      const { signal } = this.listening;
      this.svg.addEventListener(
        "click",
        (event) => {
          if (performance.now() < this.suppressClickUntil) {
            this.suppressClickUntil = 0;
            event.stopPropagation();
            event.preventDefault();
          }
        },
        { capture: true, signal }
      );
      this.svg.addEventListener(
        "wheel",
        (event) => {
          const g = this.getGeometry();
          if (!(g == null ? void 0 : g.codeView) || !this.inCodePanel(this.point(event))) return;
          if (event.ctrlKey || !event.cancelable) return;
          event.preventDefault();
          const lines = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? g.code.h : 1;
          this.scrollTo(this.state.offset + event.deltaY * lines * (event.deltaMode ? 1 : this.unitsPerPixel()));
        },
        { passive: false, signal }
      );
      this.svg.addEventListener(
        "pointerdown",
        (event) => {
          var _a2, _b, _c;
          this.suppressClickUntil = 0;
          if (event.pointerType === "touch") return;
          const g = this.getGeometry();
          if (!(g == null ? void 0 : g.codeView) || !((_b = (_a2 = event.target).closest) == null ? void 0 : _b.call(_a2, ".cv-code-thumb"))) return;
          event.preventDefault();
          event.stopPropagation();
          const start = { y: event.clientY, offset: this.state.offset };
          const scale = codeThumb(g, start.offset).scrollPerUnit * this.unitsPerPixel();
          let moved2 = false;
          (_c = this.drag) == null ? void 0 : _c.abort();
          const drag = this.drag = new AbortController();
          const own = (e) => e.pointerId === event.pointerId;
          try {
            this.svg.setPointerCapture(event.pointerId);
          } catch {
          }
          this.svg.addEventListener(
            "pointermove",
            (e) => {
              if (!own(e)) return;
              if (Math.abs(e.clientY - start.y) >= 3) moved2 = true;
              this.scrollTo(start.offset + (e.clientY - start.y) * scale);
            },
            { signal: drag.signal }
          );
          for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
            this.svg.addEventListener(
              end,
              (e) => {
                if (!own(e)) return;
                if (moved2) this.suppressClickUntil = performance.now() + 400;
                drag.abort();
              },
              { signal: drag.signal }
            );
          }
        },
        { signal }
      );
      (_a = this.svg.querySelector(".cv-lines")) == null ? void 0 : _a.addEventListener(
        "focusin",
        (event) => {
          var _a2;
          const g = this.getGeometry();
          const line = Number((_a2 = event.target.dataset) == null ? void 0 : _a2.line);
          if (!(g == null ? void 0 : g.codeView) || Number.isNaN(line)) return;
          this.scrollTo(follow(g, line, this.state.offset));
        },
        { signal }
      );
    }
  }
  const DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION = 0.76;
  const DEFAULT_MIN_CODE_PX = 12;
  const FALLBACK_CONTROLS_HEIGHT = 78;
  function parsePositiveNumber(raw) {
    if (raw === void 0 || raw.trim() === "") return void 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : void 0;
  }
  function parseBool(raw) {
    if (raw === void 0) return void 0;
    const v = raw.trim().toLowerCase();
    if (v === "true" || v === "1" || v === "") return true;
    if (v === "false" || v === "0") return false;
    return void 0;
  }
  function readHostLayoutConfig(host) {
    var _a, _b;
    const ds = host.dataset;
    const cfg = {};
    const layout = (_a = ds.cvLayout) == null ? void 0 : _a.trim().toLowerCase();
    if (layout === "auto" || layout === "side-by-side" || layout === "stacked") {
      cfg.layout = layout;
    }
    const rawMaxH = (_b = ds.cvMaxHeight) == null ? void 0 : _b.trim().toLowerCase();
    if (rawMaxH === "none" || rawMaxH === "0" || rawMaxH === "off") {
      cfg.maxHeight = null;
    } else {
      const n = parsePositiveNumber(rawMaxH);
      if (n !== void 0) cfg.maxHeight = n;
    }
    const frac = parsePositiveNumber(ds.cvMaxHeightFraction);
    if (frac !== void 0 && frac <= 1) cfg.maxViewportHeightFraction = frac;
    const maxScale = parsePositiveNumber(ds.cvMaxScale);
    if (maxScale !== void 0) cfg.maxScale = maxScale;
    const minBytePx = parsePositiveNumber(ds.cvMinBytePx);
    if (minBytePx !== void 0) cfg.minBytePx = minBytePx;
    const minCodePx = parsePositiveNumber(ds.cvMinCodePx);
    if (minCodePx !== void 0) cfg.minCodePx = minCodePx;
    const targetCodePx2 = parsePositiveNumber(ds.cvTargetCodePx);
    if (targetCodePx2 !== void 0) cfg.targetCodePx = targetCodePx2;
    const expand = parseBool(ds.cvExpandCells);
    if (expand !== void 0) cfg.expandStackedCells = expand;
    const wrapAbove = parsePositiveNumber(ds.cvWrapFlushAbove);
    if (wrapAbove !== void 0) cfg.wrapFlushAbove = Math.floor(wrapAbove);
    const minWidth = parsePositiveNumber(ds.cvMinWidth);
    if (minWidth !== void 0) cfg.minWidth = minWidth;
    const codeLineHeight = parsePositiveNumber(ds.cvLineHeight);
    if (codeLineHeight !== void 0) cfg.codeLineHeight = codeLineHeight;
    return cfg;
  }
  function globalLayoutConfig() {
    if (typeof window === "undefined") return {};
    return window.CourseVisualizationConfig ?? {};
  }
  function stageMarkup(m, S) {
    return `<div class="cv-view"><svg class="cv-stage" role="group" aria-label="${esc(S.stage)}" xmlns="http://www.w3.org/2000/svg"><g class="cv-scene" aria-hidden="true"></g><g class="cv-lines"><g class="cv-lines-scroll">${lineTargets(m, S)}</g></g></svg><div class="cv-type" aria-hidden="true" hidden></div></div>`;
  }
  class Stage {
    constructor(host, root, m, S, view, layoutConfig = {}) {
      __publicField(this, "host");
      __publicField(this, "root");
      __publicField(this, "m");
      __publicField(this, "S");
      __publicField(this, "view");
      __publicField(this, "svg");
      __publicField(this, "scene");
      __publicField(this, "lines");
      __publicField(this, "typeBox");
      __publicField(this, "P");
      __publicField(this, "g");
      /** The geometry the last step drew, as its view scoped it. */
      __publicField(this, "shown", null);
      __publicField(this, "stacked", null);
      __publicField(this, "layoutConfig");
      /** Redraws the current moment after the reader scrolls the code. */
      __publicField(this, "onScroll", null);
      __publicField(this, "scroller");
      __publicField(this, "layoutWidth");
      __publicField(this, "layoutStageHeight");
      __publicField(this, "effectiveMaxScale");
      this.host = host;
      this.root = root;
      this.m = m;
      this.S = S;
      this.view = view;
      this.layoutConfig = { ...layoutConfig };
      this.effectiveMaxScale = view.sizing.maxScale;
      this.svg = root.querySelector(".cv-stage");
      this.scene = root.querySelector(".cv-scene");
      this.lines = [...root.querySelectorAll(".cv-line")];
      const lineScroll = root.querySelector(".cv-lines-scroll");
      this.typeBox = root.querySelector(".cv-type");
      this.scroller = new CodeScroller({
        svg: this.svg,
        lineScroll,
        getGeometry: () => this.g,
        onScroll: () => {
          var _a;
          return (_a = this.onScroll) == null ? void 0 : _a.call(this);
        }
      });
    }
    get scroll() {
      return this.scroller.scroll;
    }
    dispose() {
      this.scroller.dispose();
      this.onScroll = null;
    }
    readPalette() {
      const style = getComputedStyle(this.root);
      const read = (name) => style.getPropertyValue("--cv-" + name).trim();
      const P = { outputLabel: this.S.output };
      for (const name of PALETTE) {
        const camel = name.replace(/-(\w)/g, (_, ch) => ch.toUpperCase());
        P[camel] = read(name) || "#808080";
      }
      P.vars = Array.from({ length: VARIABLE_COLOURS }, (_, i) => read("var-" + i) || "#808080");
      P.fields = Array.from({ length: FIELD_COLOURS }, (_, i) => read("field-" + i) || "#808080");
      P.types = Array.from({ length: TYPE_COLOURS }, (_, i) => read("type-" + i) || "#808080");
      this.P = P;
      this.invalidateLayout();
      return this.P;
    }
    invalidateLayout() {
      this.layoutWidth = void 0;
      this.layoutStageHeight = void 0;
    }
    setLayout(config) {
      this.layoutConfig = { ...this.layoutConfig, ...config };
      this.invalidateLayout();
    }
    resolvedLayoutConfig() {
      return {
        ...globalLayoutConfig(),
        ...readHostLayoutConfig(this.host),
        ...this.layoutConfig
      };
    }
    stageHeightBudget(width, controls) {
      const cfg = this.resolvedLayoutConfig();
      if (cfg.maxHeight === null || cfg.maxHeight === 0) return null;
      let maxPlayerHeight = null;
      if (typeof cfg.maxHeight === "number" && cfg.maxHeight > 0) {
        maxPlayerHeight = cfg.maxHeight;
      } else if (typeof window !== "undefined" && window.innerHeight > 0) {
        const vh = stableViewportHeight();
        const vw = window.innerWidth || width;
        const isNarrowPortrait = width > 0 && width < NARROW_STACK_BELOW && vh > vw * 1.15;
        const defaultFraction = isNarrowPortrait ? 0.8 : DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION;
        const fraction = cfg.maxViewportHeightFraction ?? defaultFraction;
        maxPlayerHeight = Math.floor(vh * fraction);
      }
      if (maxPlayerHeight === null) return null;
      const hidden = !controls || getComputedStyle(controls).display === "none";
      const controlsH = hidden ? 0 : controls.offsetHeight || FALLBACK_CONTROLS_HEIGHT;
      return Math.max(200, maxPlayerHeight - controlsH);
    }
    needsResize(width, controls) {
      return width !== this.layoutWidth || this.stageHeightBudget(width, controls) !== this.layoutStageHeight;
    }
    computeLayout(width, maxStageHeight) {
      var _a;
      const cfg = this.resolvedLayoutConfig();
      const { view, m } = this;
      const baseOpts = ((_a = view.geometry) == null ? void 0 : _a.call(view, m, 1)) ?? {};
      const squeezable = view.geometry && view.sizing.minSqueeze !== void 0 && view.sizing.minSqueeze < 1 ? { squeezed: { min: view.sizing.minSqueeze, options: (squeeze) => view.geometry(m, squeeze) } } : {};
      const commonOpts = {
        ...baseOpts,
        ...squeezable,
        maxStageHeight,
        ...cfg.targetCodePx !== void 0 ? { targetCodePx: cfg.targetCodePx } : {},
        ...cfg.expandStackedCells !== void 0 ? { expandStackedCells: cfg.expandStackedCells } : {},
        ...cfg.minBytePx !== void 0 ? { minBytePx: cfg.minBytePx } : {},
        ...cfg.wrapFlushAbove !== void 0 ? { wrapFlushAbove: cfg.wrapFlushAbove } : {},
        ...cfg.minWidth !== void 0 ? { minWidth: cfg.minWidth } : {},
        ...cfg.codeLineHeight !== void 0 ? { codeLineHeight: cfg.codeLineHeight } : {}
      };
      const narrowContainer = width > 0 && width < NARROW_STACK_BELOW;
      const sideMaxScale = cfg.maxScale ?? view.sizing.maxScale;
      const stackedMaxScale = cfg.maxScale ?? (narrowContainer ? view.sizing.maxScale : view.sizing.stackedMaxScale ?? view.sizing.maxScale);
      const buildSide = (squeeze = true) => {
        const opts = { ...commonOpts, maxScale: sideMaxScale };
        if (!squeeze) delete opts.squeezed;
        const g = geometry(this.m, this.P, false, width, opts);
        return { g, stacked: false, maxScale: sideMaxScale };
      };
      const buildStacked = () => {
        const g = geometry(this.m, this.P, true, width, {
          ...commonOpts,
          maxScale: stackedMaxScale,
          ...commonOpts.minBytePx === void 0 && view.sizing.minBytePx !== void 0 ? { minBytePx: view.sizing.minBytePx } : {}
        });
        return { g, stacked: true, maxScale: stackedMaxScale };
      };
      const mode = cfg.layout ?? "auto";
      if (mode === "stacked") return buildStacked();
      if (mode === "side-by-side") return buildSide();
      if (width > 0 && width < view.sizing.stackBelow) return buildStacked();
      if (!baseOpts.flush || width <= 0) return buildSide();
      const side = buildSide(false);
      const sideScale = Math.min(sideMaxScale, width / side.g.width);
      const sideCodePx = CODE_SIZE * sideScale;
      const sideBytePx = side.g.byteWidth * sideScale;
      const minCodePx = cfg.minCodePx ?? DEFAULT_MIN_CODE_PX;
      const minBytePx = cfg.minBytePx ?? view.sizing.minBytePx ?? 26;
      if (sideCodePx >= minCodePx && sideBytePx >= minBytePx) {
        return squeezable.squeezed ? buildSide() : side;
      }
      return buildStacked();
    }
    render(opts) {
      var _a;
      const width = this.root.clientWidth;
      const maxStageHeight = this.stageHeightBudget(width, opts.controls);
      if (width !== this.layoutWidth || maxStageHeight !== this.layoutStageHeight) {
        const layout = this.computeLayout(width, maxStageHeight);
        this.stacked = layout.stacked;
        this.g = layout.g;
        this.effectiveMaxScale = layout.maxScale;
        this.layoutWidth = width;
        this.layoutStageHeight = maxStageHeight;
        (_a = opts.onLayoutChange) == null ? void 0 : _a.call(opts);
      }
      const steps = this.m.steps;
      const step = steps[opts.index];
      const prev = opts.index ? steps[opts.index - 1] : null;
      const scroll = this.scroller.scrollFor(opts.index, step.line, opts.animate);
      const g = scroll ? scrolledBy(this.g, scroll.to) : this.g;
      const c = {
        m: this.m,
        g,
        scroll,
        P: this.P,
        S: this.S,
        index: opts.index,
        step,
        prev,
        animate: opts.animate,
        op: opts.animate ? step.op : null,
        focus: stepFocus(this.m, opts.index, opts.animate),
        littleEndian: opts.littleEndian
      };
      const ctx = this.view.resolveContext ? this.view.resolveContext(c) : c;
      this.shown = ctx.g;
      this.svg.setAttribute("viewBox", `0 0 ${Math.ceil(g.width)} ${Math.ceil(g.height)}`);
      let maxWidth = Math.ceil(g.width * this.effectiveMaxScale);
      if (maxStageHeight !== null && g.height > 0) {
        const heightLimitedWidth = Math.floor(maxStageHeight * g.width / g.height);
        maxWidth = Math.min(maxWidth, heightLimitedWidth);
      }
      this.svg.style.maxWidth = `min(100%, ${Math.max(1, maxWidth)}px)`;
      this.scene.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + this.view.scene(ctx);
      placeLineTargets(g, this.lines);
      this.scroller.glideLines(scroll);
      this.finishPaths();
      this.seek(0);
      return { description: (this.view.describe ?? describe$1)(ctx) };
    }
    finishPaths() {
      for (const path of this.scene.querySelectorAll(
        "[data-grow],[data-follow]"
      )) {
        const length = path.getTotalLength();
        const grow = path.dataset.grow !== void 0;
        const begin = Number(grow ? path.dataset.grow : path.dataset.follow);
        const dur = Number(path.dataset.dur ?? (grow ? 0.6 : T.follow));
        path.setAttribute("stroke-dasharray", `${length} ${length}`);
        path.setAttribute("stroke-dashoffset", String(length));
        const add = (attributes) => {
          const animation = document.createElementNS(this.svg.namespaceURI, "animate");
          for (const [key, value] of Object.entries(attributes)) {
            animation.setAttribute(key, String(value));
          }
          path.append(animation);
        };
        add({
          attributeName: "stroke-dashoffset",
          from: length,
          to: 0,
          begin: begin + "s",
          dur: dur + "s",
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
            begin: begin + dur + 0.25 + "s",
            dur: "0.4s",
            fill: "freeze"
          });
        }
      }
    }
    seek(seconds) {
      this.svg.pauseAnimations();
      this.svg.setCurrentTime(seconds);
    }
  }
  function stableViewportHeight() {
    const rootHeight = document.documentElement.clientHeight;
    return rootHeight > 0 ? Math.min(window.innerHeight, rootHeight) : window.innerHeight;
  }
  function transportMarkup(S, stepCount, byteOrder, littleEndian) {
    const button = (action, label, iconName, extra = "") => `<button type="button" class="cv-button${extra}" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(iconName)}<span class="cv-label">${esc(label)}</span></button>`;
    const order = (side, label, title) => `<button type="button" class="cv-endian-seg" data-endian-side="${side}" aria-pressed="${side === "le" === littleEndian}" title="${esc(title)}">${esc(label)}</button>`;
    const endianToggle = byteOrder ? `<div class="cv-endian" role="group" aria-label="${esc(S.byteOrder)}">` + order("le", S.littleEndianShort, S.littleEndian) + order("be", S.bigEndianShort, S.bigEndian) + "</div>" : "";
    return '<div class="cv-controls"><div class="cv-transport">' + button("play", S.play, "play", " cv-primary") + button("back", S.back, "back") + button("next", S.next, "next") + button("replay", S.replay, "replay", " cv-icon-only") + `<select class="cv-speed" aria-label="${esc(S.speed)}" title="${esc(S.speed)}">` + [0.5, 1, 1.5, 2].map((v) => `<option value="${v}"${v === 1 ? " selected" : ""}>${v}×</option>`).join("") + `<option value="instant" title="${esc(S.instant)}" aria-label="${esc(S.instant)}">⚡</option></select>` + endianToggle + button("reset", S.reset, "reset", " cv-reset") + `</div><div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${stepCount - 1}" value="0" step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div><div class="cv-status" aria-live="polite"></div>`;
  }
  class Transport {
    constructor(opts) {
      __publicField(this, "root");
      __publicField(this, "S");
      __publicField(this, "controls");
      __publicField(this, "playButton");
      __publicField(this, "scrub");
      __publicField(this, "count");
      __publicField(this, "status");
      __publicField(this, "menu");
      __publicField(this, "instantOption");
      __publicField(this, "handlers");
      this.root = opts.root;
      this.S = opts.S;
      this.handlers = opts.handlers;
      this.controls = opts.root.querySelector(".cv-controls");
      this.playButton = opts.root.querySelector("[data-action=play]");
      this.scrub = opts.root.querySelector(".cv-scrub");
      this.count = opts.root.querySelector(".cv-count");
      this.status = opts.root.querySelector(".cv-status");
      this.menu = opts.root.querySelector(".cv-speed");
      this.instantOption = this.menu.querySelector("option[value=instant]");
      opts.root.querySelector(".cv-transport").addEventListener("click", (event) => {
        var _a, _b;
        const target = (_a = event.target) == null ? void 0 : _a.closest("[data-action]");
        if (target && target.dataset.action) {
          this.handlers.onAction(target.dataset.action);
        }
        const side = (_b = event.target) == null ? void 0 : _b.closest("[data-endian-side]");
        if (side) this.handlers.onByteOrder(side.dataset.endianSide === "le");
      });
      this.menu.addEventListener("focus", () => this.spell());
      this.menu.addEventListener("blur", () => this.spell());
      this.menu.addEventListener("change", () => {
        this.handlers.onSpeed(this.menu.value);
      });
      this.scrub.addEventListener("input", () => {
        this.handlers.onScrub(Number(this.scrub.value));
      });
      opts.svg.addEventListener("click", (event) => {
        var _a;
        const line = (_a = event.target) == null ? void 0 : _a.closest("[data-line]");
        if (line && line.dataset.line !== void 0) {
          this.handlers.onLine(Number(line.dataset.line));
        }
      });
      opts.root.addEventListener("keydown", (event) => this.key(event));
    }
    // The menu keeps the width of `1.5×`: a word would push the controls onto two rows. So
    // Instant is a glyph once chosen, and a word to find (and type) while the menu has focus.
    spell() {
      const focused = document.activeElement === this.menu;
      this.instantOption.textContent = focused && this.menu.value !== "instant" ? `${this.S.instant} ⚡` : "⚡";
    }
    syncSpeed(instant, rate) {
      const choice = instant ? "instant" : String(rate);
      if (this.menu.value !== choice) this.menu.value = choice;
      const label = choice === "instant" ? `${this.S.speed}: ${this.S.instant}` : this.S.speed;
      this.menu.title = label;
      this.menu.setAttribute("aria-label", label);
      this.spell();
    }
    syncByteOrder(littleEndian) {
      for (const side of this.root.querySelectorAll("[data-endian-side]")) {
        side.setAttribute("aria-pressed", String(side.dataset.endianSide === "le" === littleEndian));
      }
    }
    key(event) {
      const target = event.target;
      if (!target) return;
      const lineEl = target.closest("[data-line]");
      if (lineEl && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        this.handlers.onLine(Number(lineEl.dataset.line));
        return;
      }
      if (target.matches("input, select, textarea")) return;
      const actions = {
        ArrowLeft: "back",
        ArrowRight: "next",
        Home: "reset",
        End: "end"
      };
      if (actions[event.key]) {
        event.preventDefault();
        this.handlers.onAction(actions[event.key]);
      } else if (event.key === " " && !target.matches("button")) {
        event.preventDefault();
        this.handlers.onAction("play");
      }
    }
    update(state) {
      this.playButton.querySelector(".cv-icon").outerHTML = icon(state.running ? "pause" : "play");
      const label = state.running ? this.S.pause : this.S.play;
      this.playButton.querySelector(".cv-label").textContent = label;
      this.playButton.setAttribute("aria-label", label);
      this.playButton.title = label;
      for (const [action, disabled] of [
        ["back", state.index === 0],
        ["next", state.index === state.last]
      ]) {
        const button = this.root.querySelector(`[data-action=${action}]`);
        if (disabled && document.activeElement === button) {
          this.root.focus({ preventScroll: true });
        }
        button.disabled = disabled;
      }
      this.scrub.value = String(state.index);
      this.count.textContent = `${state.index + 1} / ${state.last + 1}`;
      if (state.description !== void 0 && this.status.textContent !== state.description) {
        this.status.textContent = state.description;
      }
    }
  }
  class Player {
    constructor(host, trace, layoutConfig = {}) {
      __publicField(this, "host");
      __publicField(this, "m");
      __publicField(this, "S");
      __publicField(this, "view");
      /** Memory's byte order, for a view that draws bytes. */
      __publicField(this, "littleEndian", true);
      __publicField(this, "stale", false);
      __publicField(this, "hostShell");
      __publicField(this, "stage");
      __publicField(this, "transport");
      __publicField(this, "clock");
      __publicField(this, "hover");
      this.host = host;
      this.m = prepare(trace);
      this.S = strings();
      this.view = viewOf(this.m);
      this.hostShell = new Host(host, {
        className: "cv-player not-content",
        tabIndex: 0,
        role: "group",
        ariaLabel: this.m.trace.title || this.S.stage
      });
      this.hostShell.root.innerHTML = stageMarkup(this.m, this.S) + transportMarkup(this.S, this.m.steps.length, this.view.byteOrder, this.littleEndian);
      this.stage = new Stage(
        this.host,
        this.hostShell.root,
        this.m,
        this.S,
        this.view,
        layoutConfig
      );
      this.stage.onScroll = () => {
        this.render(this.clock.animated);
        if (this.clock.animated) this.seek(this.clock.elapsed);
      };
      this.hover = new Hover(this.stage.svg, this.stage.typeBox, this.m, () => this.stage.shown ?? this.stage.g);
      this.transport = new Transport({
        root: this.hostShell.root,
        svg: this.stage.svg,
        S: this.S,
        stepCount: this.m.steps.length,
        byteOrder: this.view.byteOrder,
        littleEndian: this.littleEndian,
        handlers: {
          onAction: (action) => this.invokeAction(action),
          onSpeed: (choice) => this.speed(choice),
          onScrub: (idx) => {
            this.clock.pristine = false;
            this.settle(idx);
          },
          onByteOrder: (le) => this.byteOrder(le),
          onLine: (line) => this.line(line)
        }
      });
      this.clock = new Clock({
        stepCount: () => this.m.steps.length,
        stepDuration: (index) => this.stepSeconds(index),
        onRender: (_idx, animate) => this.render(animate),
        onSeek: (seconds) => this.seek(seconds),
        onUpdate: () => this.update(),
        onSpeedChange: (instant, rate) => this.transport.syncSpeed(instant, rate)
      });
      this.theme();
      this.settle(0);
      this.hostShell.observe({
        onResize: () => this.refresh(),
        shouldResize: (width) => this.stage.needsResize(width, this.transport.controls),
        listenWindowResize: true
      });
    }
    get root() {
      return this.hostShell.root;
    }
    get controls() {
      return this.transport.controls;
    }
    get svg() {
      return this.stage.svg;
    }
    get scene() {
      return this.stage.scene;
    }
    get lines() {
      return this.stage.lines;
    }
    get playButton() {
      return this.transport.playButton;
    }
    get scrub() {
      return this.transport.scrub;
    }
    get count() {
      return this.transport.count;
    }
    get status() {
      return this.transport.status;
    }
    get typeBox() {
      return this.stage.typeBox;
    }
    get P() {
      return this.stage.P;
    }
    get g() {
      return this.stage.g;
    }
    get stacked() {
      return this.stage.stacked;
    }
    get layoutConfig() {
      return this.stage.layoutConfig;
    }
    get shownType() {
      return this.hover.shownType;
    }
    get index() {
      return this.clock.index;
    }
    get elapsed() {
      return this.clock.elapsed;
    }
    get duration() {
      return this.clock.duration;
    }
    get rate() {
      return this.clock.rate;
    }
    get instant() {
      return this.clock.instant;
    }
    get running() {
      return this.clock.running;
    }
    get animated() {
      return this.clock.animated;
    }
    get finished() {
      return this.clock.finished;
    }
    invokeAction(action) {
      switch (action) {
        case "play":
          this.play();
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
        case "end":
          this.end();
          break;
      }
    }
    /** Update layout parameters at runtime and re-render. */
    setLayout(config) {
      this.stage.setLayout(config);
      this.refresh();
    }
    /** Draw memory in the given byte order. */
    byteOrder(littleEndian) {
      if (littleEndian === this.littleEndian) return;
      this.littleEndian = littleEndian;
      this.transport.syncByteOrder(littleEndian);
      this.refresh();
    }
    theme() {
      this.hostShell.applyTheme();
      this.stage.readPalette();
    }
    refresh() {
      this.theme();
      this.hostShell.syncWidth();
      this.render(this.clock.animated);
      if (this.clock.animated) this.seek(this.clock.elapsed);
    }
    render(animate) {
      this.clock.animated = animate;
      const { description } = this.stage.render({
        index: this.clock.index,
        animate,
        littleEndian: this.littleEndian,
        controls: this.transport.controls,
        onLayoutChange: () => this.hover.clear()
      });
      this.hover.refresh();
      this.update(description);
    }
    seek(seconds) {
      this.stage.seek(seconds);
    }
    update(description) {
      this.transport.update({
        running: this.clock.running,
        index: this.clock.index,
        last: this.m.steps.length - 1,
        description
      });
    }
    settle(index) {
      this.clock.settle(index);
    }
    start(index, autoplay = false) {
      this.clock.start(index, autoplay);
    }
    /**
     * A speed menu choice: a playback rate, or `instant`. A step under way at Instant settles: a
     * running one holds there before the next, a paused one stays paused.
     */
    speed(choice) {
      this.clock.speed(choice);
    }
    resume() {
      this.clock.resume();
    }
    stop() {
      this.clock.stop();
    }
    pause() {
      this.clock.pause();
    }
    disconnect() {
      this.hover.dispose();
      this.stage.dispose();
      this.pause();
      this.hostShell.disconnect();
    }
    play() {
      this.clock.play();
    }
    next() {
      this.clock.next();
    }
    back() {
      this.clock.back();
    }
    replay() {
      this.clock.replay();
    }
    reset() {
      this.clock.reset();
    }
    end() {
      this.clock.end();
    }
    line(line) {
      const index = this.m.steps.findIndex((step) => step.line === line);
      this.clock.jumpToStep(index);
    }
    inspect(index, seconds = null) {
      this.clock.inspect(index, seconds);
    }
    /** The parts of step `index`'s animation, in 1× seconds; its hold comes after the last. */
    phases(index) {
      return phases(this.m.steps, index, this.stepSeconds(index) - this.m.steps[index].hold);
    }
    stepSeconds(index) {
      var _a, _b;
      return ((_b = (_a = this.view).stepSeconds) == null ? void 0 : _b.call(_a, this.m, index)) ?? stepSeconds(this.m.steps, index);
    }
  }
  const WASM_VERSION = 6;
  const CACHE_PREFIX = "clang-trace-frontend-v";
  const DEFAULT_CACHE_NAME = `${CACHE_PREFIX}${WASM_VERSION}`;
  const DEFAULT_WASM_URL = `./clang-trace-frontend.wasm?v=${WASM_VERSION}`;
  class ClangWasmClient {
    constructor(options = {}) {
      __publicField(this, "wasmUrl");
      __publicField(this, "workerUrl");
      __publicField(this, "workerType");
      __publicField(this, "cacheName");
      __publicField(this, "onProgress");
      __publicField(this, "worker", null);
      __publicField(this, "nextId", 1);
      __publicField(this, "pending", /* @__PURE__ */ new Map());
      this.wasmUrl = options.wasmUrl ?? DEFAULT_WASM_URL;
      this.workerUrl = options.workerUrl ?? new URL("./clang-worker.js", _documentCurrentScript && _documentCurrentScript.tagName.toUpperCase() === "SCRIPT" && _documentCurrentScript.src || new URL("playground.js", document.baseURI).href);
      this.workerType = options.workerType ?? "classic";
      this.cacheName = options.cacheName ?? DEFAULT_CACHE_NAME;
      this.onProgress = options.onProgress;
    }
    ensureWorker() {
      if (this.worker) return this.worker;
      const worker = new Worker(this.workerUrl, { type: this.workerType });
      worker.addEventListener("message", (event) => {
        var _a, _b;
        const response = event.data;
        const call = this.pending.get(response.id);
        if (!call) return;
        if (response.type === "progress") {
          (_a = call.onProgress) == null ? void 0 : _a.call(call, response.progress);
          (_b = this.onProgress) == null ? void 0 : _b.call(this, response.progress);
          return;
        }
        this.pending.delete(response.id);
        if (response.type === "error") {
          const { name, message, flag, diagnostic, causeName } = response.error;
          const err = name === "NeedsFlag" && flag ? new NeedsFlag(diagnostic ?? message, flag, null, causeName) : name === "IllFormed" ? new IllFormed(message) : name === "Unsupported" ? new Unsupported(message) : new Error(message);
          err.name = name;
          call.reject(err);
          return;
        }
        call.resolve(response);
      });
      worker.addEventListener("error", (event) => {
        const err = new Error(event.message || "Clang Web Worker failed");
        this.rejectAll(err);
        this.worker = null;
      });
      this.worker = worker;
      return worker;
    }
    rejectAll(error) {
      for (const call of this.pending.values()) {
        call.reject(error);
      }
      this.pending.clear();
    }
    call(request, onProgress) {
      const worker = this.ensureWorker();
      const id = this.nextId++;
      const fullRequest = { ...request, id };
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject, onProgress });
        worker.postMessage(fullRequest);
      });
    }
    async init(onProgress) {
      const response = await this.call(
        {
          type: "init",
          wasmUrl: this.wasmUrl,
          cacheName: this.cacheName
        },
        onProgress
      );
      if (response.type !== "init-ok") {
        throw new Error(`Unexpected worker response: ${response.type}`);
      }
      return response.load;
    }
    async trace(source, settings, options = {}) {
      const response = await this.call(
        {
          type: "trace",
          source,
          settings,
          wasmUrl: this.wasmUrl,
          cacheName: this.cacheName
        },
        options.onProgress
      );
      if (response.type !== "trace-ok") {
        throw new Error(`Unexpected worker response: ${response.type}`);
      }
      return {
        trace: response.trace,
        durationMs: response.durationMs,
        load: response.load
      };
    }
    async clearCache() {
      const response = await this.call({
        type: "clear-cache",
        wasmUrl: this.wasmUrl,
        cacheName: this.cacheName
      });
      if (response.type !== "clear-ok") {
        throw new Error(`Unexpected worker response: ${response.type}`);
      }
      return response.cleared;
    }
    terminate() {
      if (this.worker) {
        this.worker.terminate();
        this.worker = null;
      }
      this.rejectAll(new Error("ClangWasmClient terminated"));
    }
  }
  const PRESETS = [
    {
      id: "double-pointer",
      settings: { template: "expression-timeline", flags: {} },
      label: { en: "Double pointer (**pp)", ru: "Указатель на указатель (**pp)" },
      source: [
        "int a = 5;",
        "int b = 6;",
        "int* p = &a;",
        "int** pp = &p;",
        "**pp = 7;",
        "std::cout << a << std::endl;"
      ].join("\n")
    },
    {
      id: "struct-shallow-copy",
      settings: { template: "expression-timeline", flags: {} },
      label: { en: "Struct & shallow pointer copy", ru: "Структура и поверхностное копирование" },
      source: [
        "struct S {",
        "  int x;",
        "  int* p;",
        "};",
        "int a = 1;",
        "S s{2, &a};",
        "S t = s;",
        "S* ptr = &s;",
        "ptr->x = 3;",
        "*t.p = 7;",
        "std::cout << s.x << std::endl;"
      ].join("\n")
    },
    {
      id: "references",
      settings: { template: "expression-timeline", flags: {} },
      label: { en: "References as aliases", ru: "Ссылки как псевдонимы" },
      source: [
        "int a = 10;",
        "int& ref = a;",
        "ref = 25;",
        "int* p = &ref;",
        "*p = 42;",
        "std::cout << a << std::endl;"
      ].join("\n")
    },
    {
      id: "nested-struct",
      settings: { template: "expression-timeline", flags: {} },
      label: { en: "Nested struct & designated init", ru: "Вложенная структура и поля" },
      source: [
        "struct N { int f; int g; };",
        "struct A { int* p; N n; int f; };",
        "int v = 1;",
        "A a{ .p = &v, .n = { .f = 2 } };",
        "A b{a};",
        "N* q = &b.n;",
        "q->g = 9;",
        "int* r = &a.n.f;",
        "*r = 4;",
        "std::cout << b.n.g << std::endl;"
      ].join("\n")
    },
    {
      id: "type-mismatch",
      settings: { template: "expression-timeline", flags: { types: true } },
      label: { en: "Conversions & mismatched types", ru: "Преобразования и несовместимые типы" },
      source: ["uint8_t a = 200;", "int b = a + a;", "int* p = b;"].join("\n")
    },
    {
      id: "bits-widening",
      settings: { template: "expression-timeline", flags: { bits: true } },
      label: { en: "Bits: narrowing & sign extension", ru: "Биты: сужение и расширение знака" },
      source: ["int c = -200;", "int8_t d = static_cast<int8_t>(c);", "int e = d;", "uint8_t f = 200;", "int g = f;"].join("\n")
    },
    {
      id: "punning-write-ub",
      settings: { template: "expression-timeline", flags: { punning: true } },
      label: { en: "Pointer punning: out-of-bounds write", ru: "Реинтерпретация указателя: запись за границы" },
      source: [
        "uint8_t a{ 5 };",
        "uint8_t c{ 10 };",
        "int* b = reinterpret_cast<int*>(&a);",
        "*b = 300;"
      ].join("\n")
    },
    {
      id: "punning-read-padding",
      settings: { template: "expression-timeline", flags: { punning: true } },
      label: { en: "Pointer punning: reading padding bytes", ru: "Реинтерпретация указателя: чтение байтов выравнивания" },
      source: [
        "uint8_t a{ 42 };",
        "int c{ 10 };",
        "int* b = reinterpret_cast<int*>(&a);",
        "int x = *b;"
      ].join("\n")
    },
    {
      id: "layout-padding",
      settings: { template: "layout", flags: {} },
      label: { en: "Struct padding & alignment", ru: "Выравнивание и заполнение полей" },
      source: [
        "struct Packet {",
        "  uint8_t tag;",
        "  int value;",
        "  uint8_t flags;",
        "};"
      ].join("\n")
    },
    {
      id: "layout-pointers",
      settings: { template: "layout", flags: {} },
      label: { en: "64-bit pointer fields layout", ru: "Раскладка полей с указателями" },
      source: [
        "struct Node {",
        "  int8_t kind;",
        "  int* next;",
        "  size_t count;",
        "  uint64_t id;",
        "};"
      ].join("\n")
    }
  ];
  const LEGACY_TEMPLATES = { trace: "expression-timeline", layout: "layout" };
  function templateNamed(name) {
    if (name === null) return null;
    return isTemplate(name) ? name : LEGACY_TEMPLATES[name] ?? null;
  }
  function matchingPreset(state) {
    return PRESETS.find((p) => p.source === state.source && p.settings.template === state.template);
  }
  function firstPreset(template) {
    return PRESETS.find((p) => p.settings.template === template) ?? PRESETS[0];
  }
  function readState(params2) {
    const preset = PRESETS.find((p) => p.id === params2.get("preset"));
    const template = templateNamed(params2.get("template")) ?? templateNamed(params2.get("mode")) ?? (preset == null ? void 0 : preset.settings.template) ?? DEFAULT_TEMPLATE;
    const fallback = preset ?? firstPreset(template);
    const flags = {};
    for (const flag of PLAYGROUND_FLAG_NAMES) {
      if (params2.has(flag) ? params2.get(flag) === "1" : fallback.settings.flags[flag]) {
        flags[flag] = true;
      }
    }
    if (flags.bits && flags.punning) {
      if (params2.get("punning") === "1" && params2.get("bits") !== "1") delete flags.bits;
      else delete flags.punning;
    }
    const source = params2.has("code") ? params2.get("code") ?? "" : fallback.source;
    return { source, template, flags };
  }
  function writeState(params2, state) {
    const preset = matchingPreset(state);
    if (!preset) {
      params2.set("code", state.source);
      params2.delete("preset");
    } else {
      params2.delete("code");
      if (preset === PRESETS[0]) params2.delete("preset");
      else params2.set("preset", preset.id);
    }
    params2.delete("mode");
    params2.set("template", state.template);
    for (const flag of PLAYGROUND_FLAG_NAMES) {
      if (state.flags[flag]) params2.set(flag, "1");
      else params2.delete(flag);
    }
  }
  const CUSTOM_PRESET_ID = "__custom__";
  const UI_COPY = {
    en: {
      title: "C++ Memory & Layout Playground",
      subtitle: "Compiled in-browser with Clang 21 WebAssembly — no backend required.",
      presetLabel: "Example",
      customPreset: "Custom code",
      themeDark: "Dark",
      themeLight: "Light",
      langLabel: "RU",
      editorLabel: "C++ body (runs inside int main())",
      run: "Visualize",
      running: "Compiling…",
      shortcut: "Ctrl+Enter / Cmd+Enter to run",
      clearCache: "Clear WASM cache",
      cacheCleared: "WASM cache cleared — next run will re-download",
      checkingCache: "Checking browser WASM cache…",
      downloading: (loadedMb, totalMb) => totalMb ? `Downloading Clang WASM (${loadedMb} / ${totalMb} MB)…` : `Downloading Clang WASM (${loadedMb} MB)…`,
      compiling: "Compiling WebAssembly module…",
      readyCached: (sizeMb, ms) => ms !== null ? `Clang WASM ready · cached (${sizeMb} MB, ${ms} ms)` : `Clang WASM ready · cached (${sizeMb} MB)`,
      readyDownloaded: (sizeMb, ms) => ms !== null ? `Clang WASM ready · downloaded & cached (${sizeMb} MB, ${ms} ms)` : `Clang WASM ready · downloaded & cached (${sizeMb} MB)`,
      traceTime: (ms) => `Traced in ${ms} ms`,
      emptyPlaceholder: "Write a C++ snippet on the left and press Visualize.",
      turnOn: (flag) => `Turn on ${flag}`,
      needsFlag: (flag, causeName) => causeName === "IllFormed" ? `; with ${flag} on, the trace shows why` : `; switch to ${flag} to trace this snippet`,
      errorPrefix: (kind) => kind === "IllFormed" ? "This example does not compile: " : "This example is not supported by the tracer: "
    },
    ru: {
      title: "Песочница памяти и раскладки C++",
      subtitle: "Компиляция прямо в браузере через Clang 21 WebAssembly — без сервера.",
      presetLabel: "Пример",
      customPreset: "Свой код",
      themeDark: "Тёмная",
      themeLight: "Светлая",
      langLabel: "EN",
      editorLabel: "Код C++ (выполняется внутри int main())",
      run: "Визуализировать",
      running: "Компиляция…",
      shortcut: "Ctrl+Enter / Cmd+Enter для запуска",
      clearCache: "Очистить кэш WASM",
      cacheCleared: "Кэш WASM очищен — следующий запуск загрузит модуль заново",
      checkingCache: "Проверка кэша WASM в браузере…",
      downloading: (loadedMb, totalMb) => totalMb ? `Загрузка Clang WASM (${loadedMb} / ${totalMb} МБ)…` : `Загрузка Clang WASM (${loadedMb} МБ)…`,
      compiling: "Компиляция WebAssembly модуля…",
      readyCached: (sizeMb, ms) => ms !== null ? `Clang WASM готов · из кэша (${sizeMb} МБ, ${ms} мс)` : `Clang WASM готов · из кэша (${sizeMb} МБ)`,
      readyDownloaded: (sizeMb, ms) => ms !== null ? `Clang WASM готов · загружен и кэширован (${sizeMb} МБ, ${ms} мс)` : `Clang WASM готов · загружен и кэширован (${sizeMb} МБ)`,
      traceTime: (ms) => `Готово за ${ms} мс`,
      emptyPlaceholder: "Введите фрагмент C++ слева и нажмите «Визуализировать».",
      turnOn: (flag) => `Включить «${flag}»`,
      needsFlag: (flag, causeName) => causeName === "IllFormed" ? `; если включить «${flag}», трасса покажет причину` : `; переключитесь на «${flag}», чтобы трассировать этот фрагмент`,
      errorPrefix: (kind) => kind === "IllFormed" ? "Этот пример не компилируется: " : "Этот пример не поддерживается трассировщиком: "
    }
  };
  function formatMb(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1);
  }
  function resolveConfig(root) {
    const params2 = new URLSearchParams(window.location.search);
    const globalCfg = window.CoursePlaygroundConfig ?? {};
    const wasmUrl = params2.get("wasm") || root.dataset.wasmUrl || document.documentElement.dataset.wasmUrl || globalCfg.wasmUrl || DEFAULT_WASM_URL;
    const workerUrl = params2.get("worker") || root.dataset.workerUrl || globalCfg.workerUrl || new URL("./clang-worker.js", _documentCurrentScript && _documentCurrentScript.tagName.toUpperCase() === "SCRIPT" && _documentCurrentScript.src || new URL("playground.js", document.baseURI).href).href;
    const workerType = root.dataset.workerType || globalCfg.workerType || "classic";
    const cacheName = root.dataset.cacheName || globalCfg.cacheName || DEFAULT_CACHE_NAME;
    return { wasmUrl, workerUrl, workerType, cacheName };
  }
  function initPlayground(root) {
    const params2 = new URLSearchParams(window.location.search);
    const queryTheme = params2.get("theme");
    if (queryTheme === "light" || queryTheme === "dark") {
      document.documentElement.dataset.theme = queryTheme;
    } else if (!document.documentElement.dataset.theme) {
      document.documentElement.dataset.theme = themeName();
    }
    const queryLang = params2.get("lang");
    if (queryLang === "en" || queryLang === "ru") {
      document.documentElement.lang = queryLang;
    } else if (!document.documentElement.lang) {
      document.documentElement.lang = "en";
    }
    const state = readState(params2);
    const cfg = resolveConfig(root);
    root.innerHTML = `
    <header class="pg-header">
      <div class="pg-brand">
        <h1 class="pg-title"></h1>
        <p class="pg-subtitle"></p>
      </div>
      <div class="pg-header-actions">
        <div class="pg-segmented" role="group" aria-label="Visualization template">
          ${TEMPLATE_NAMES.map((t) => `<button type="button" class="pg-mode-btn" data-template="${t}"></button>`).join("")}
        </div>
        <div class="pg-flags" role="group" aria-label="Trace flags">
          ${PLAYGROUND_FLAG_NAMES.map((f) => `<button type="button" class="pg-btn pg-flag-btn" data-flag="${f}"></button>`).join("")}
        </div>
        <label class="pg-preset-wrap">
          <span class="pg-preset-label"></span>
          <select class="pg-preset-select"></select>
        </label>
        <button type="button" class="pg-btn pg-lang-btn"></button>
        <button type="button" class="pg-btn pg-theme-btn"></button>
      </div>
    </header>
    <div class="pg-status-bar">
      <div class="pg-wasm-status" data-state="idle">
        <span class="pg-status-dot" aria-hidden="true"></span>
        <span class="pg-status-text"></span>
      </div>
      <div class="pg-status-meta">
        <span class="pg-trace-time"></span>
        <button type="button" class="pg-btn pg-btn-subtle pg-clear-cache-btn"></button>
      </div>
    </div>
    <main class="pg-workspace">
      <section class="pg-editor-pane">
        <div class="pg-pane-head">
          <label class="pg-editor-label" for="pg-source"></label>
          <span class="pg-shortcut"></span>
        </div>
        <textarea id="pg-source" class="pg-editor" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea>
        <div class="pg-editor-foot">
          <button type="button" class="pg-btn pg-btn-primary pg-run-btn"></button>
        </div>
      </section>
      <section class="pg-output-pane">
        <div class="pg-error-box" hidden></div>
        <div class="pg-empty-box"></div>
        <div class="course-visualization pg-vis-host"></div>
      </section>
    </main>
  `;
    const titleEl = root.querySelector(".pg-title");
    const subtitleEl = root.querySelector(".pg-subtitle");
    const templateBtns = new Map(
      TEMPLATE_NAMES.map((t) => [t, root.querySelector(`[data-template="${t}"]`)])
    );
    const flagBtns = new Map(
      PLAYGROUND_FLAG_NAMES.map((f) => [f, root.querySelector(`[data-flag="${f}"]`)])
    );
    const presetLabelEl = root.querySelector(".pg-preset-label");
    const presetSelect = root.querySelector(".pg-preset-select");
    const langBtn = root.querySelector(".pg-lang-btn");
    const themeBtn = root.querySelector(".pg-theme-btn");
    const wasmStatusBox = root.querySelector(".pg-wasm-status");
    const wasmStatusText = root.querySelector(".pg-status-text");
    const traceTimeEl = root.querySelector(".pg-trace-time");
    const clearCacheBtn = root.querySelector(".pg-clear-cache-btn");
    const editorLabelEl = root.querySelector(".pg-editor-label");
    const shortcutEl = root.querySelector(".pg-shortcut");
    const editor = root.querySelector("#pg-source");
    const runBtn = root.querySelector(".pg-run-btn");
    const errorBox = root.querySelector(".pg-error-box");
    const emptyBox = root.querySelector(".pg-empty-box");
    const visHost = root.querySelector(".pg-vis-host");
    editor.value = state.source;
    let currentView = null;
    let lastTrace = null;
    let lastError = null;
    let errorSource = null;
    let lastDurationMs = null;
    let lastLoadMeta = null;
    let isRunning = false;
    let activeRunSeq = 0;
    const client = new ClangWasmClient({
      wasmUrl: cfg.wasmUrl,
      workerUrl: cfg.workerUrl,
      workerType: cfg.workerType,
      cacheName: cfg.cacheName,
      onProgress: handleProgress
    });
    function settings() {
      return { template: state.template, flags: flagsFor(state.template, state.flags) };
    }
    function syncUrl() {
      const url = new URL(window.location.href);
      state.source = editor.value;
      writeState(url.searchParams, state);
      url.searchParams.set("theme", themeName());
      url.searchParams.set("lang", langName());
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    function handleProgress(progress) {
      const copy = UI_COPY[langName()];
      wasmStatusBox.dataset.state = progress.phase;
      if (progress.phase === "checking-cache") {
        wasmStatusText.textContent = copy.checkingCache;
      } else if (progress.phase === "downloading") {
        const loaded = formatMb(progress.loadedBytes ?? 0);
        const total = progress.totalBytes ? formatMb(progress.totalBytes) : null;
        wasmStatusText.textContent = copy.downloading(loaded, total);
      } else if (progress.phase === "compiling") {
        wasmStatusText.textContent = copy.compiling;
      } else if (progress.phase === "ready") {
        const size = formatMb(progress.totalBytes ?? progress.loadedBytes ?? 0);
        wasmStatusText.textContent = progress.fromCache ? copy.readyCached(size, null) : copy.readyDownloaded(size, null);
      }
    }
    function populatePresets() {
      const lang = langName();
      const copy = UI_COPY[lang];
      const matched = matchingPreset({ source: editor.value, template: state.template });
      presetSelect.innerHTML = "";
      if (!matched) {
        const customOpt = document.createElement("option");
        customOpt.value = CUSTOM_PRESET_ID;
        customOpt.textContent = copy.customPreset;
        presetSelect.append(customOpt);
      }
      for (const template of TEMPLATE_NAMES) {
        const group = document.createElement("optgroup");
        group.label = TEMPLATES[template].label[lang];
        for (const preset of PRESETS.filter((p) => p.settings.template === template)) {
          const opt = document.createElement("option");
          opt.value = preset.id;
          opt.textContent = preset.label[lang];
          group.append(opt);
        }
        if (group.children.length) presetSelect.append(group);
      }
      presetSelect.value = matched ? matched.id : CUSTOM_PRESET_ID;
    }
    function renderStrings() {
      const lang = langName();
      const theme = themeName();
      const copy = UI_COPY[lang];
      titleEl.textContent = copy.title;
      subtitleEl.textContent = copy.subtitle;
      for (const [template, btn] of templateBtns) {
        const active = template === state.template;
        btn.textContent = TEMPLATES[template].label[lang];
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      }
      for (const [flag, btn] of flagBtns) {
        const on = Boolean(state.flags[flag]);
        btn.textContent = FLAGS[flag].label[lang];
        btn.title = FLAGS[flag].description[lang];
        btn.hidden = !takesFlag(state.template, flag);
        btn.setAttribute("aria-pressed", String(on));
      }
      presetLabelEl.textContent = copy.presetLabel;
      populatePresets();
      langBtn.textContent = copy.langLabel;
      themeBtn.textContent = theme === "dark" ? copy.themeLight : copy.themeDark;
      editorLabelEl.textContent = copy.editorLabel;
      shortcutEl.textContent = copy.shortcut;
      runBtn.textContent = isRunning ? copy.running : copy.run;
      runBtn.disabled = isRunning;
      clearCacheBtn.textContent = copy.clearCache;
      emptyBox.textContent = copy.emptyPlaceholder;
      if (!errorBox.hidden) renderError();
      if (lastLoadMeta) {
        const size = formatMb(lastLoadMeta.byteLength);
        wasmStatusBox.dataset.state = "ready";
        wasmStatusText.textContent = lastLoadMeta.fromCache ? copy.readyCached(size, lastLoadMeta.elapsedMs) : copy.readyDownloaded(size, lastLoadMeta.elapsedMs);
      } else if (wasmStatusBox.dataset.state === "idle") {
        wasmStatusText.textContent = copy.checkingCache;
      }
      traceTimeEl.textContent = lastDurationMs !== null ? copy.traceTime(lastDurationMs) : "";
    }
    function renderError() {
      const err = lastError;
      const lang = langName();
      const copy = UI_COPY[lang];
      if (err instanceof NeedsFlag && isFlag(err.flag) && takesFlag(state.template, err.flag)) {
        const flag = err.flag;
        const label = FLAGS[flag].label[lang];
        errorBox.replaceChildren(`${copy.errorPrefix(err.causeName)}${err.diagnostic}`);
        if (errorSource !== editor.value) return;
        errorBox.append(copy.needsFlag(label, err.causeName));
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pg-btn pg-error-action";
        button.textContent = copy.turnOn(label);
        button.addEventListener("click", () => {
          var _a;
          (_a = flagBtns.get(flag)) == null ? void 0 : _a.focus();
          setFlag(flag, true);
        });
        errorBox.append(button);
        return;
      }
      const message = err instanceof NeedsFlag ? err.diagnostic : err instanceof Error ? err.message : String(err);
      const kind = err instanceof NeedsFlag ? err.causeName : err instanceof IllFormed ? "IllFormed" : err instanceof Unsupported ? "Unsupported" : null;
      const prefix = kind ? copy.errorPrefix(kind) : "";
      errorBox.replaceChildren(`${prefix}${message}`);
    }
    function clearVisualization() {
      if (currentView) {
        currentView.disconnect();
        currentView = null;
      }
      delete visHost.cvPlayer;
      visHost.innerHTML = "";
    }
    function mountTrace(trace) {
      clearVisualization();
      emptyBox.hidden = true;
      errorBox.hidden = true;
      if (trace.kind === "layout") {
        currentView = new Layout(visHost, trace);
      } else if (trace.kind === "decoy") {
        currentView = new Decoy(visHost, trace);
      } else {
        currentView = new Player(visHost, trace);
      }
      visHost.cvPlayer = currentView ?? void 0;
      lastTrace = trace;
    }
    async function run() {
      const seq = ++activeRunSeq;
      const source = editor.value;
      isRunning = true;
      renderStrings();
      errorBox.hidden = true;
      try {
        const result = await client.trace(source, settings());
        if (seq !== activeRunSeq) return;
        lastLoadMeta = result.load;
        lastDurationMs = result.durationMs;
        mountTrace(result.trace);
      } catch (err) {
        if (seq !== activeRunSeq) return;
        clearVisualization();
        emptyBox.hidden = true;
        errorBox.hidden = false;
        lastError = err;
        errorSource = source;
        renderError();
        lastTrace = null;
      } finally {
        if (seq === activeRunSeq) {
          isRunning = false;
          renderStrings();
        }
      }
    }
    function setTemplate(template) {
      if (state.template === template) return;
      const selected = PRESETS.find((p) => p.id === presetSelect.value);
      state.template = template;
      if (selected) {
        const preset = firstPreset(template);
        editor.value = preset.source;
        state.flags = { ...preset.settings.flags };
      }
      renderStrings();
      syncUrl();
      void run();
    }
    function setFlag(flag, on) {
      if (Boolean(state.flags[flag]) === on) return;
      const next = { ...state.flags, [flag]: on };
      if (on && flag === "punning") next.bits = false;
      if (on && flag === "bits") next.punning = false;
      state.flags = next;
      renderStrings();
      syncUrl();
      void run();
    }
    for (const [template, btn] of templateBtns) {
      btn.addEventListener("click", () => setTemplate(template));
    }
    for (const [flag, btn] of flagBtns) {
      btn.addEventListener("click", () => setFlag(flag, !state.flags[flag]));
    }
    presetSelect.addEventListener("change", () => {
      const preset = PRESETS.find((p) => p.id === presetSelect.value);
      if (!preset) return;
      state.template = preset.settings.template;
      state.flags = { ...preset.settings.flags };
      editor.value = preset.source;
      renderStrings();
      syncUrl();
      void run();
    });
    let activeTheme = themeName();
    let activeLang = langName();
    function applyThemeChange() {
      const next = themeName();
      if (next === activeTheme) return;
      activeTheme = next;
      currentView == null ? void 0 : currentView.refresh();
      renderStrings();
      syncUrl();
    }
    function applyLangChange() {
      const next = langName();
      if (next === activeLang) return;
      activeLang = next;
      renderStrings();
      syncUrl();
      if (lastTrace) {
        const prior = currentView instanceof Player ? {
          index: currentView.index,
          speed: currentView.instant ? "instant" : String(currentView.rate),
          littleEndian: currentView.littleEndian
        } : null;
        mountTrace(lastTrace);
        if (currentView instanceof Player && prior) {
          currentView.speed(prior.speed);
          currentView.byteOrder(prior.littleEndian);
          currentView.settle(prior.index);
        }
      }
    }
    themeBtn.addEventListener("click", () => {
      const next = themeName() === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      applyThemeChange();
    });
    langBtn.addEventListener("click", () => {
      const next = langName() === "en" ? "ru" : "en";
      document.documentElement.lang = next;
      applyLangChange();
    });
    if (typeof MutationObserver !== "undefined") {
      const rootObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.attributeName === "data-theme") applyThemeChange();
          if (m.attributeName === "lang") applyLangChange();
        }
      });
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "lang"]
      });
    }
    runBtn.addEventListener("click", () => {
      syncUrl();
      void run();
    });
    editor.addEventListener("input", () => {
      populatePresets();
      syncUrl();
      if (!errorBox.hidden) renderError();
    });
    editor.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        syncUrl();
        void run();
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        const start = editor.selectionStart;
        const end = editor.selectionEnd;
        editor.setRangeText("  ", start, end, "end");
        populatePresets();
        syncUrl();
        if (!errorBox.hidden) renderError();
      }
    });
    async function clearCache() {
      const cleared = await client.clearCache();
      lastLoadMeta = null;
      wasmStatusBox.dataset.state = "idle";
      wasmStatusText.textContent = UI_COPY[langName()].cacheCleared;
      return cleared;
    }
    clearCacheBtn.addEventListener("click", () => {
      void clearCache();
    });
    renderStrings();
    const controller = {
      client,
      run,
      setTemplate,
      setFlag,
      clearCache
    };
    window.CoursePlayground = controller;
    void run();
    return controller;
  }
  if (typeof document !== "undefined") {
    const mount = () => {
      const root = document.getElementById("playground-root");
      if (root && !root.dataset.pgMounted) {
        root.dataset.pgMounted = "true";
        initPlayground(root);
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mount);
    } else {
      mount();
    }
  }
  exports.PRESETS = PRESETS;
  exports.initPlayground = initPlayground;
  Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
  return exports;
})({});
