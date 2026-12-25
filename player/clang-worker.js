var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
(function() {
  "use strict";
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
  function sourceCoordinates(source) {
    const lines = [0, ...Array.from(source.matchAll(/\r\n|\r|\n/g), (match) => match.index + match[0].length)];
    const offsets = [0];
    let character = 0;
    for (const point of source) {
      const code = point.codePointAt(0);
      const bytes = code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
      for (let i = 1; i < bytes; i++) offsets.push(character);
      character += point.length;
      offsets.push(character);
    }
    return { lines: lines.map((character2) => offsets.indexOf(character2)), offsets };
  }
  function illFormed(stderr, program, { locatedOnly = false } = {}) {
    const diagnostics = stderr.split(/\r?\n/);
    const located = /^.*?:\d+:\d+: (?:fatal )?error:/;
    const unlocated = /^(?:fatal )?error:/;
    const found = diagnostics.findIndex((line) => located.test(line));
    const index = found >= 0 || locatedOnly ? found : diagnostics.findIndex((line) => unlocated.test(line));
    if (index < 0) return new IllFormed("error: ill-formed C++");
    const diagnostic = diagnostics[index];
    const place = /^.*?:(\d+):(\d+): (?:fatal )?error:/.exec(diagnostic);
    let offset = null;
    if (place) {
      const { lines, offsets } = sourceCoordinates(program);
      const line = lines[Number(place[1]) - 1];
      if (line !== void 0) offset = offsets[line + Number(place[2]) - 1] ?? null;
    }
    let message = diagnostic.slice(diagnostic.indexOf("error:"));
    const note = diagnostics.slice(index + 1).find((line) => /^(?:.*?:\d+:\d+: )?note:/.test(line));
    if (note && message === "error: no viable overloaded '='" && note.includes("copy assignment operator")) {
      message += "; " + note.slice(note.indexOf("note:"));
    } else if (note && message.includes("not a constant expression")) {
      message += " (" + note.slice(note.indexOf("note:") + "note: ".length) + ")";
    }
    return new IllFormed(message, offset);
  }
  const STANDARD_FLAGS = {
    "c++20": ["-std=c++20", "-Werror=extra-tokens"],
    "c++2c": ["-std=c++2c", "-Werror=extra-tokens", "-Wno-builtin-macro-redefined", "-D__cplusplus=202002L"]
  };
  const WASM_VERSION = 6;
  const CACHE_PREFIX = "clang-trace-frontend-v";
  const DEFAULT_CACHE_NAME = `${CACHE_PREFIX}${WASM_VERSION}`;
  const DEFAULT_WASM_URL = `./clang-trace-frontend.wasm?v=${WASM_VERSION}`;
  const inFlight = /* @__PURE__ */ new Map();
  function resolveWasmUrl(wasmUrl) {
    var _a;
    try {
      const base = typeof ((_a = globalThis.location) == null ? void 0 : _a.href) === "string" ? globalThis.location.href : "http://localhost/";
      return new URL(wasmUrl, base).href;
    } catch {
      return wasmUrl;
    }
  }
  function isValidWasmBytes(bytes) {
    return bytes.byteLength >= 8 && bytes[0] === 0 && bytes[1] === 97 && bytes[2] === 115 && bytes[3] === 109;
  }
  function getCacheStorage(explicit) {
    if (explicit !== void 0) return explicit;
    return typeof globalThis.caches !== "undefined" ? globalThis.caches : null;
  }
  async function openCacheSafe(storage, cacheName) {
    if (!storage) return null;
    try {
      return await storage.open(cacheName);
    } catch {
      return null;
    }
  }
  function cacheVersion(name) {
    const version = /^\d+$/.test(name.slice(CACHE_PREFIX.length)) ? Number(name.slice(CACHE_PREFIX.length)) : NaN;
    return name.startsWith(CACHE_PREFIX) && Number.isSafeInteger(version) ? version : null;
  }
  async function deleteStaleCaches(storage, cacheName) {
    const current = cacheVersion(cacheName);
    if (!storage || current === null) return;
    try {
      for (const name of await storage.keys()) {
        const version = cacheVersion(name);
        if (version !== null && version < current) await storage.delete(name);
      }
    } catch {
    }
  }
  async function readResponseWithProgress(response, onProgress) {
    const contentLengthHeader = response.headers.get("Content-Length");
    const totalBytes = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : void 0;
    const total = totalBytes && Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : void 0;
    if (!response.body || typeof response.body.getReader !== "function") {
      const buffer = await response.arrayBuffer();
      const bytes2 = new Uint8Array(buffer);
      onProgress == null ? void 0 : onProgress({
        phase: "downloading",
        loadedBytes: bytes2.byteLength,
        totalBytes: total ?? bytes2.byteLength,
        fromCache: false
      });
      return bytes2;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let loadedBytes = 0;
    onProgress == null ? void 0 : onProgress({
      phase: "downloading",
      loadedBytes: 0,
      totalBytes: total,
      fromCache: false
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        onProgress == null ? void 0 : onProgress({
          phase: "downloading",
          loadedBytes,
          totalBytes: total,
          fromCache: false
        });
      }
    }
    const bytes = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
  async function clearWasmCache(options = {}) {
    const cacheName = options.cacheName ?? DEFAULT_CACHE_NAME;
    const storage = getCacheStorage(options.cachesImpl);
    if (!storage) return false;
    if (options.wasmUrl !== void 0) {
      const cache = await openCacheSafe(storage, cacheName);
      if (!cache) return false;
      try {
        return await cache.delete(resolveWasmUrl(options.wasmUrl));
      } catch {
        return false;
      }
    }
    try {
      return await storage.delete(cacheName);
    } catch {
      return false;
    }
  }
  function loadWasmModule(wasmUrl = DEFAULT_WASM_URL, options = {}) {
    const cacheName = options.cacheName ?? DEFAULT_CACHE_NAME;
    const resolvedUrl = resolveWasmUrl(wasmUrl);
    const key = `${cacheName}::${resolvedUrl}`;
    const existing = inFlight.get(key);
    if (existing) {
      return existing;
    }
    const promise = (async () => {
      const start = performance.now();
      const { onProgress } = options;
      const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
      const storage = getCacheStorage(options.cachesImpl);
      onProgress == null ? void 0 : onProgress({ phase: "checking-cache" });
      const cache = await openCacheSafe(storage, cacheName);
      let bytes = null;
      let fromCache = false;
      if (cache) {
        try {
          const cached = await cache.match(resolvedUrl);
          if (cached) {
            const cachedBytes = new Uint8Array(await cached.arrayBuffer());
            if (isValidWasmBytes(cachedBytes)) {
              bytes = cachedBytes;
              fromCache = true;
            } else {
              await cache.delete(resolvedUrl);
            }
          }
        } catch {
        }
      }
      if (!bytes) {
        const response = await fetchFn(resolvedUrl);
        if (!response.ok) {
          throw new Error(
            `Failed to fetch Clang WASM from ${resolvedUrl} (${response.status} ${response.statusText})`
          );
        }
        const downloaded = await readResponseWithProgress(response, onProgress);
        if (!isValidWasmBytes(downloaded)) {
          throw new Error(`Invalid WASM binary received from ${resolvedUrl}`);
        }
        bytes = downloaded;
      }
      onProgress == null ? void 0 : onProgress({
        phase: "compiling",
        loadedBytes: bytes.byteLength,
        totalBytes: bytes.byteLength,
        fromCache
      });
      const wasmBuffer = new Uint8Array(bytes.byteLength);
      wasmBuffer.set(bytes);
      const module = await WebAssembly.compile(wasmBuffer);
      if (!fromCache && cache) {
        try {
          const cacheBody = new Uint8Array(bytes.byteLength);
          cacheBody.set(bytes);
          await cache.put(
            resolvedUrl,
            new Response(cacheBody, {
              status: 200,
              headers: {
                "Content-Type": "application/wasm",
                "Content-Length": String(cacheBody.byteLength)
              }
            })
          );
        } catch {
        }
      }
      await deleteStaleCaches(storage, cacheName);
      const elapsedMs = Math.round(performance.now() - start);
      onProgress == null ? void 0 : onProgress({
        phase: "ready",
        loadedBytes: bytes.byteLength,
        totalBytes: bytes.byteLength,
        fromCache
      });
      return {
        module,
        wasmUrl: resolvedUrl,
        cacheName,
        fromCache,
        byteLength: bytes.byteLength,
        elapsedMs
      };
    })().finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, promise);
    return promise;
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
  function elementLabel(index) {
    return `[${index}]`;
  }
  function codeName(path) {
    return path.replace(/@[A-Za-z_]\w*#\d+/g, "").replaceAll(".[", "[");
  }
  function operatorName(node) {
    var _a, _b, _c, _d, _e;
    return (_e = (_d = (_c = (_b = (_a = node.inner) == null ? void 0 : _a[0]) == null ? void 0 : _b.inner) == null ? void 0 : _c[0]) == null ? void 0 : _d.referencedDecl) == null ? void 0 : _e.name;
  }
  const libraryAlias = /\b(?:value_type|const_pointer|pointer)\b/;
  function needsConcreteType(spelling) {
    return libraryAlias.test(spelling) || /^(?:const )?(?:std::)?array</.test(spelling) && !stdArrayType(spelling.replace(/ [*&]+$/, ""));
  }
  function resolveArrayAliases(ast) {
    const locals = /* @__PURE__ */ new Map();
    function visit(node) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i;
      for (const child of node.inner ?? []) visit(child);
      for (const child of node.array_filler ?? []) visit(child);
      const type = node.type;
      if (!type) return;
      const spelling = type.desugaredQualType ?? type.qualType ?? "";
      if (needsConcreteType(spelling)) {
        const child = (_a = node.inner) == null ? void 0 : _a[0];
        let resolved;
        if (node.kind === "CXXMemberCallExpr" && (child == null ? void 0 : child.kind) === "MemberExpr" && child.name === "data") {
          const receiver = (_c = (_b = child.inner) == null ? void 0 : _b[0]) == null ? void 0 : _c.type;
          const receiverType = (receiver == null ? void 0 : receiver.desugaredQualType) ?? (receiver == null ? void 0 : receiver.qualType) ?? "";
          const array = stdArrayType(receiverType.replace(/ \*$/, ""));
          if (array) {
            const qualified = receiverType.startsWith("const ");
            const element = array.element;
            resolved = element.endsWith("*") ? element + (qualified ? "const *" : "*") : (qualified ? "const " : "") + element + " *";
          }
        } else if (node.kind === "DeclRefExpr") {
          const id = (_d = node.referencedDecl) == null ? void 0 : _d.id;
          resolved = id ? (_e = locals.get(id)) == null ? void 0 : _e.replace(/ &$| &&$/, "") : void 0;
        } else if (node.kind === "BinaryOperator" && (node.opcode === "+" || node.opcode === "-") && spelling.endsWith("*")) {
          const ptr = (node.inner ?? []).map((c) => {
            var _a2, _b2;
            return ((_a2 = c.type) == null ? void 0 : _a2.desugaredQualType) ?? ((_b2 = c.type) == null ? void 0 : _b2.qualType) ?? "";
          }).find((t) => t.endsWith("*") && !needsConcreteType(t));
          if (ptr) resolved = ptr;
        } else {
          const childType = ((_f = child == null ? void 0 : child.type) == null ? void 0 : _f.desugaredQualType) ?? ((_g = child == null ? void 0 : child.type) == null ? void 0 : _g.qualType);
          if (childType && !needsConcreteType(childType)) {
            if (node.kind === "UnaryOperator" && node.opcode === "&") {
              const pointee2 = childType.replace(/^([\w: ]+) const$/, "const $1");
              resolved = pointee2.endsWith("*") ? pointee2 + "*" : pointee2 + " *";
            } else if (node.kind === "UnaryOperator" && node.opcode === "*" && childType.endsWith("*")) {
              resolved = childType.replace(/\s*\*$/, "").trim();
            } else if (node.kind === "VarDecl") {
              resolved = childType + (spelling.endsWith("&") ? " &" : "");
            } else if (node.kind === "ImplicitCastExpr" && (node.castKind === "NoOp" || node.castKind === "LValueToRValue") || node.kind === "ParenExpr" || node.kind === "InitListExpr" && ((_h = node.inner) == null ? void 0 : _h.length) === 1) {
              resolved = childType;
            }
          }
        }
        if (resolved) node.type = { ...type, desugaredQualType: resolved };
      }
      if (node.kind === "VarDecl" && node.id) {
        locals.set(node.id, ((_i = node.type) == null ? void 0 : _i.desugaredQualType) ?? spelling);
      }
    }
    visit(ast);
  }
  const MAX_ARRAY_ELEMENTS = 32;
  const MAX_ARRAY_CELLS = 64;
  function checkArrayExtent(count, cells) {
    if (count < 1 || count > MAX_ARRAY_ELEMENTS || cells > MAX_ARRAY_CELLS) {
      throw new Unsupported(
        `an array requires 1–${MAX_ARRAY_ELEMENTS} elements and at most ${MAX_ARRAY_CELLS} scalar cells`
      );
    }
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
  class RecordLayout {
    constructor(name, size, alignment, fields) {
      __publicField(this, "name");
      __publicField(this, "size");
      __publicField(this, "alignment");
      __publicField(this, "fields");
      this.name = name;
      this.size = size;
      this.alignment = alignment;
      this.fields = fields;
      Object.freeze(this);
    }
  }
  function typeSpelling(node) {
    var _a;
    const qualified = ((_a = node == null ? void 0 : node.type) == null ? void 0 : _a.qualType) ?? "";
    return qualified.replace(/^(const )?struct /, "$1");
  }
  function displayed(spelling) {
    return spelling.replace(/^(const )?struct /, "$1").replace(/\s+(?=[*&])/g, "").replace(/\bstd::(?!byte\b)/g, "");
  }
  function displayedType(node) {
    var _a;
    return displayed(((_a = node == null ? void 0 : node.type) == null ? void 0 : _a.spelling) ?? writtenType(node));
  }
  function writtenType(node) {
    const spelling = typeSpelling(node);
    const canonical = canonicalType(node);
    if (/^(?:std::array<.+>::)?size_type$/.test(spelling) && /^unsigned /.test(canonical)) return "size_t";
    return /^(?:const )?std::array</.test(canonical) || /\b(?:value_type|size_type|const_pointer|pointer)\b/.test(spelling) ? canonical : spelling;
  }
  function typeName(node) {
    return typeSpelling(node).replace(/^const /, "");
  }
  function canonicalType(node) {
    const qualified = (node == null ? void 0 : node.type) ?? {};
    const spelling = qualified.desugaredQualType ?? qualified.qualType ?? "";
    return spelling.replace(/^([\w: ]+) const$/, "const $1");
  }
  function recordName(node) {
    var _a;
    const canonical = canonicalType(node);
    return ((_a = arrayType(canonical)) == null ? void 0 : _a.name) ?? (/^value_type$/.test(typeName(node)) ? canonical.replace(/^const /, "") : typeName(node));
  }
  const LAYOUT_SPELLINGS = [
    "uint8_t",
    "int8_t",
    "int",
    "size_t",
    "uint64_t",
    "byte",
    "std::uint8_t",
    "std::int8_t",
    "std::size_t",
    "std::uint64_t",
    "std::byte"
  ];
  const BUILTIN_INTEGERS = [
    "signed char",
    "unsigned char",
    "int",
    "unsigned long",
    "unsigned long long",
    "std::byte"
  ];
  const MAX_LAYOUT_ARRAY_ELEMENTS = 64;
  function isAllowedLayoutScalar(qualified, canonical) {
    return LAYOUT_SPELLINGS.includes(qualified) && BUILTIN_INTEGERS.includes(canonical) || /^(?:const )?[\w:]+ \*+$/.test(qualified);
  }
  function parseLayoutArray(qualified, canonical) {
    const cArr = /^(.+?)\s*((?:\[\d+\])+)$/.exec(canonical);
    if (cArr) {
      const dims = [...cArr[2].matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
      let count2 = 1;
      for (const d of dims) {
        if (d < 1) throw new Unsupported("array fields in structs must have positive length");
        count2 *= d;
        if (count2 > MAX_LAYOUT_ARRAY_ELEMENTS) {
          throw new Unsupported(`array fields in struct layouts support at most ${MAX_LAYOUT_ARRAY_ELEMENTS} elements`);
        }
      }
      const elemCanonical2 = cArr[1].trim();
      const qArr = /^(.+?)\s*((?:\[\d+\])+)$/.exec(qualified);
      const elemAllowed = qArr ? isAllowedLayoutScalar(qArr[1].trim(), elemCanonical2) : BUILTIN_INTEGERS.includes(elemCanonical2) || elemCanonical2.endsWith("*");
      if (!elemAllowed) return null;
      return { kind: "c", count: count2, isPtr: elemCanonical2.endsWith("*"), elemCanonical: elemCanonical2 };
    }
    const top = stdArrayType(canonical);
    if (!top) return null;
    let cur = top;
    let count = 1;
    while (true) {
      if (cur.count < 1) throw new Unsupported("array fields in structs must have positive length");
      count *= cur.count;
      if (count > MAX_LAYOUT_ARRAY_ELEMENTS) {
        throw new Unsupported(`array fields in struct layouts support at most ${MAX_LAYOUT_ARRAY_ELEMENTS} elements`);
      }
      const inner = stdArrayType(cur.element);
      if (!inner) break;
      cur = inner;
    }
    const elemCanonical = cur.element;
    const isPtr = elemCanonical.endsWith("*");
    if (!BUILTIN_INTEGERS.includes(elemCanonical) && !(isPtr && /^(?:const )?[\w: ]+\*+$/.test(elemCanonical))) {
      return null;
    }
    return { kind: "std", arrayName: top.name, count, isPtr, elemCanonical };
  }
  function sizeProbeType(canonical) {
    return canonical === "std::byte" ? "unsigned char" : canonical;
  }
  function isPointer(node) {
    return canonicalType(node).endsWith("*");
  }
  function extractEnumConstantSizes(tree, types) {
    const enumValues = {};
    function constant2(item) {
      if (item.kind === "ConstantExpr") {
        return Number.parseInt(item.value ?? "0", 10);
      }
      return constant2(item.inner[0]);
    }
    function walkTree(node) {
      if (node.kind === "EnumConstantDecl" && node.name) {
        enumValues[node.name] = constant2(node);
      }
      for (const child of node.inner ?? []) {
        walkTree(child);
      }
    }
    walkTree(tree);
    const result = {};
    for (let i = 0; i < types.length; i++) {
      result[types[i]] = enumValues[`__course_${i}`];
    }
    return result;
  }
  function layoutsFromFrontend(ast, program, frontend, { layoutOnly = false, functions = [] } = {}) {
    const definitions = {};
    for (const statement of (ast == null ? void 0 : ast.inner) ?? []) {
      const inner = (statement == null ? void 0 : statement.kind) === "DeclStmt" ? statement.inner ?? [] : [];
      for (const node of inner) {
        if ((node == null ? void 0 : node.kind) === "CXXRecordDecl" && node.completeDefinition) {
          const name = node.name;
          if (!name || Object.hasOwn(definitions, name)) {
            throw new Unsupported("structs require unique names");
          }
          definitions[name] = node;
        }
      }
    }
    const arrayTypes = /* @__PURE__ */ new Set();
    const cArrays = /* @__PURE__ */ new Map();
    const layoutArrays = /* @__PURE__ */ new Map();
    if (!layoutOnly) {
      let collectType = function(spelling) {
        const array = stdArrayType(spelling);
        if (!array || arrayTypes.has(array.name)) return;
        checkArrayExtent(array.count, array.count);
        arrayTypes.add(array.name);
        collectType(array.element);
      }, collect = function(node) {
        collectType(canonicalType(node));
        const array = node.kind === "VarDecl" || node.kind === "FieldDecl" ? cArrayType(canonicalType(node)) : null;
        if (array) {
          checkArrayExtent(array.count, array.count);
          cArrays.set(array.name, array);
        }
        if (node.argType) collectType(canonicalType({ type: node.argType }));
        for (const child of node.inner ?? []) collect(child);
        for (const child of node.array_filler ?? []) collect(child);
      };
      for (const node of [ast, ...functions]) collect(node);
    }
    if (Object.keys(definitions).length === 0 && arrayTypes.size === 0 && cArrays.size === 0) {
      return {};
    }
    const floatSpelled = (spelling) => spelling === "float" || spelling === "double";
    for (const [name, node] of Object.entries(definitions)) {
      if (node.tagUsed !== "struct" || node.bases && node.bases.length > 0) {
        throw new Unsupported("only plain aggregate structs without inheritance are supported");
      }
      const fields = [];
      for (const child of node.inner ?? []) {
        if (child.isImplicit) continue;
        if (child.kind !== "FieldDecl") {
          throw new Unsupported(`struct ${name}: methods, attributes and nested types are unsupported`);
        }
        const qualified = typeSpelling(child);
        const canonical = canonicalType(child);
        const base = canonical.replace(/^struct /, "").replace(/ \*+$/, "");
        const isPtr = canonical.endsWith("*") && !qualified.startsWith("const ");
        const shadowed = Object.hasOwn(definitions, qualified.replace(/^const /, "").replace(/^std::/, "").replace(/ \*+$/, ""));
        let allowed = !shadowed && (Boolean(integerSpelled(canonical)) || floatSpelled(canonical)) && !qualified.startsWith("const ") || isPtr && (!shadowed && (Boolean(integerSpelled(base)) || floatSpelled(base)) || base === "void" || Object.hasOwn(definitions, base) || Boolean(stdArrayType(base)));
        allowed || (allowed = Object.hasOwn(definitions, qualified) && qualified !== name);
        allowed || (allowed = arrayTypes.has(recordName(child)) || cArrays.has(recordName(child)));
        if (layoutOnly) {
          const arr = parseLayoutArray(qualified, canonical);
          allowed = isAllowedLayoutScalar(qualified, canonical) || arr !== null;
          if (arr) {
            layoutArrays.set(child, arr);
            if (arr.arrayName) arrayTypes.add(arr.arrayName);
          }
        }
        if (!allowed) {
          throw new Unsupported(`struct ${name}.${child.name}: unsupported field type ${qualified}`);
        }
        if (child.isBitfield || child.inner && child.inner.length > 0 || !child.name) {
          throw new Unsupported(`struct ${name}: bitfields, attributes and default initializers are unsupported`);
        }
        fields.push(child);
      }
      if (fields.length === 0) {
        throw new Unsupported("empty structs are unsupported");
      }
    }
    const dumpOutput = frontend.recordLayoutsDump(program);
    const records = {};
    const arrayLayouts = /* @__PURE__ */ new Map();
    const canonicals = {};
    const layoutArrayRefs = {};
    for (const block of dumpOutput.split("*** Dumping AST Record Layout")) {
      const header = /^\s*0 \| struct (\S[^\n]*)$/m.exec(block);
      if (!header) continue;
      const name = header[1].trimEnd();
      const sizes2 = /\[sizeof=(\d+), dsize=\d+, align=(\d+),/.exec(block);
      const array = stdArrayType(name);
      if (array && arrayTypes.has(array.name) && sizes2) {
        arrayLayouts.set(array.name, { size: Number(sizes2[1]), alignment: Number(sizes2[2]) });
      }
      if (!Object.hasOwn(definitions, name)) continue;
      const rows = [...block.matchAll(/^\s*(\d+) \|   (\S.*?) (\w+)\s*$/gm)];
      const nodes = (definitions[name].inner ?? []).filter((c) => c.kind === "FieldDecl");
      if (!sizes2 || rows.length !== nodes.length || rows.some((row, i) => row[3] !== nodes[i].name)) {
        throw new Unsupported(`Clang returned an incomplete layout for ${name}`);
      }
      const fields = [];
      const recordCanonicals = [];
      const recordArrays = [];
      for (let i = 0; i < rows.length; i++) {
        const offset = Number.parseInt(rows[i][1], 10);
        const member = rows[i][3];
        const node = nodes[i];
        const spelling = typeSpelling(node);
        const arr = layoutOnly ? layoutArrays.get(node) ?? null : null;
        const nestedName = recordName(node);
        const nested = !layoutOnly && (Object.hasOwn(definitions, nestedName) || arrayTypes.has(nestedName) || cArrays.has(nestedName)) ? nestedName : null;
        const item = {
          name: member,
          offset,
          kind: arr ? arr.isPtr ? "ptr" : "int" : nested ? "struct" : isPointer(node) ? "ptr" : "int",
          size: 0,
          ...arr ? { count: arr.count } : {},
          ...!layoutOnly ? { canonical: canonicalType(node).replace(/^struct /, "") } : {},
          ...floatSpelled(canonicalType(node)) ? { floating: true } : {}
        };
        if (layoutOnly || nested) {
          item.type = nested ?? spelling;
        }
        fields.push(item);
        recordArrays.push(arr);
        if (arr) {
          recordCanonicals.push(
            arr.kind === "std" ? null : arr.isPtr ? "void *" : sizeProbeType(arr.elemCanonical)
          );
        } else {
          recordCanonicals.push(
            item.kind === "struct" ? null : isPointer(node) ? "void *" : sizeProbeType(canonicalType(node))
          );
        }
      }
      records[name] = new RecordLayout(
        name,
        Number.parseInt(sizes2[1], 10),
        Number.parseInt(sizes2[2], 10),
        fields
      );
      canonicals[name] = recordCanonicals;
      layoutArrayRefs[name] = recordArrays;
    }
    const defKeys = Object.keys(definitions);
    const recKeys = Object.keys(records);
    if (defKeys.length !== recKeys.length || !defKeys.every((k) => Object.hasOwn(records, k))) {
      throw new Unsupported("Clang omitted a struct layout");
    }
    function elementType({ element }) {
      const [, base, stars] = /^(.*?)( \*+)?$/.exec(element);
      if (base === "std::byte" || Object.hasOwn(definitions, base)) return element;
      return (integerName(base) ?? base) + (stars ?? "");
    }
    function elementKind(element) {
      var _a;
      if (stdArrayType(element) || Object.hasOwn(records, element)) return "struct";
      const scalar2 = /^(?:(?:signed|unsigned) char|(?:unsigned )?(?:short|int|long(?: long)?)|float|double|std::byte)$/;
      const pointee2 = (_a = /^(.*) \*+$/.exec(element)) == null ? void 0 : _a[1];
      if (pointee2 !== void 0 && (scalar2.test(pointee2) || pointee2 === "void" || Object.hasOwn(records, pointee2) || stdArrayType(pointee2))) {
        return "ptr";
      }
      if (!scalar2.test(element)) throw new Unsupported(`unsupported array element type ${element}`);
      return "int";
    }
    function elementProbe(array) {
      const element = elementType(array);
      const kind = elementKind(element);
      return kind === "struct" ? null : kind === "ptr" ? "void *" : sizeProbeType(element);
    }
    const types = [
      ...new Set(
        [...Object.values(canonicals).flat(), ...[...cArrays.values()].map(elementProbe)].filter((v) => Boolean(v))
      )
    ].sort();
    const sizesMap = types.length ? frontend.typeSizes(types) : {};
    for (const array of cArrays.values()) {
      const probe = elementProbe(array);
      const { size, alignment } = probe ? { size: sizesMap[probe], alignment: sizesMap[probe] } : records[array.element];
      arrayLayouts.set(array.name, { size: size * array.count, alignment });
    }
    const leafCounts = /* @__PURE__ */ new Map();
    function countCells(name) {
      const known = leafCounts.get(name);
      if (known !== void 0) return known;
      const array = arrayType(name);
      if (array) {
        const layout = arrayLayouts.get(name);
        if (!layout || layout.size % array.count !== 0) {
          throw new Unsupported(`Clang omitted a contiguous layout for ${name}`);
        }
        const element = elementType(array);
        const kind = elementKind(element);
        const nested = kind === "struct";
        const count2 = array.count * (nested ? countCells(element) : 1);
        checkArrayExtent(array.count, count2);
        const size = layout.size / array.count;
        const isFloatElem = floatSpelled(element);
        const fields = Array.from({ length: array.count }, (_, index) => ({
          name: elementLabel(index),
          offset: index * size,
          kind,
          ...nested ? { type: element } : {},
          ...!layoutOnly ? { canonical: element } : {},
          ...isFloatElem ? { floating: true } : {},
          size
        }));
        records[name] = new RecordLayout(name, layout.size, layout.alignment, fields);
        leafCounts.set(name, count2);
        return count2;
      }
      const count = records[name].fields.reduce(
        (total, field2) => total + (field2.kind === "struct" ? countCells(field2.type) : 1),
        0
      );
      leafCounts.set(name, count);
      return count;
    }
    if (!layoutOnly) {
      for (const name of [...arrayTypes, ...cArrays.keys()]) countCells(name);
    }
    for (const [name, record] of Object.entries(records)) {
      const recCanonicals = canonicals[name];
      const recArrays = layoutArrayRefs[name];
      if (!recCanonicals) continue;
      for (let i = 0; i < record.fields.length; i++) {
        const item = record.fields[i];
        const canonical = recCanonicals[i];
        const arr = (recArrays == null ? void 0 : recArrays[i]) ?? null;
        if (arr) {
          if (arr.kind === "std") {
            const layout = arrayLayouts.get(arr.arrayName);
            if (!layout || layout.size !== arr.count * layout.alignment) {
              throw new Unsupported(`Clang omitted a contiguous layout for ${arr.arrayName}`);
            }
            item.size = layout.size;
            item.alignment = layout.alignment;
          } else {
            const elemSize = sizesMap[canonical];
            item.size = elemSize * arr.count;
            item.alignment = elemSize;
          }
        } else {
          item.size = canonical === null ? records[item.type].size : sizesMap[canonical];
        }
      }
    }
    return records;
  }
  const TOKEN_DUMP_ENTRY = /^(\w+) '([\s\S]*?)'\t[^\n]*?\tLoc=<([^\n]*)>\r?$/gm;
  function stripTokenDump(stderr) {
    return stderr.replace(TOKEN_DUMP_ENTRY, "");
  }
  function readTokens(dump, file, source, { ignoreExpansions = false } = {}) {
    var _a, _b;
    const { lines, offsets } = sourceCoordinates(source);
    const tokens = [];
    let physicalEof = false;
    let cursor = 0;
    const includes = [];
    for (const match of dump.matchAll(TOKEN_DUMP_ENTRY)) {
      const [record, kind, spelling, location] = match;
      if (match.index > cursor + 2) {
        for (const [, path] of dump.slice(cursor, match.index).matchAll(/^\. ([^\r\n]+)$/gm)) {
          includes.push(path);
        }
      }
      cursor = match.index + record.length;
      if (!location.startsWith(file + ":")) continue;
      const coordinates = /^(\d+):(\d+)(.*)$/.exec(location.slice(file.length + 1));
      if (!coordinates) continue;
      const [, line, column, expansion] = coordinates;
      const start = offsets[lines[Number(line) - 1] + Number(column) - 1];
      if (expansion) {
        if (!ignoreExpansions) throw new Unsupported("macro-expanded statements are not supported");
        if (start !== void 0 && ((_a = tokens.at(-1)) == null ? void 0 : _a.start) !== start) {
          tokens.push({ kind: "macro", start, end: start });
        }
        continue;
      }
      if (kind === "eof") {
        physicalEof = start === source.length || start !== void 0 && /^(?:\r\n|\r|\n)$/.test(source.slice(start));
        continue;
      }
      if (start === void 0 || !spelling || start < (((_b = tokens.at(-1)) == null ? void 0 : _b.end) ?? 0) || source.slice(start, start + spelling.length) !== spelling) {
        throw new Unsupported("Clang did not report a source spelling for a token");
      }
      tokens.push({ kind, start, end: start + spelling.length });
    }
    if (!physicalEof) throw new Unsupported("Clang did not report physical source locations");
    return { tokens, includes };
  }
  function definedMacros(preprocessed) {
    const objects = [];
    const functions = [];
    for (const [, name, parameters] of preprocessed.matchAll(/^#define (\w+)(\(?)/gm)) {
      (parameters ? functions : objects).push(name);
    }
    const copy = (names) => new Set(JSON.parse(JSON.stringify(names)));
    return { objects: copy(objects), functions: copy(functions) };
  }
  function memo(limit) {
    const entries = /* @__PURE__ */ new Map();
    return (key, compute) => {
      let value = entries.get(key);
      if (value === void 0) {
        value = compute();
        if (entries.size >= limit) entries.delete(entries.keys().next().value);
        entries.set(key, value);
      }
      return value;
    };
  }
  const STANDARD_HEADERS = /* @__PURE__ */ new Set([
    "algorithm",
    "any",
    "array",
    "atomic",
    "barrier",
    "bit",
    "bitset",
    "cassert",
    "cctype",
    "cerrno",
    "cfenv",
    "cfloat",
    "charconv",
    "chrono",
    "cinttypes",
    "climits",
    "clocale",
    "cmath",
    "codecvt",
    "compare",
    "complex",
    "concepts",
    "condition_variable",
    "coroutine",
    "csetjmp",
    "csignal",
    "cstdarg",
    "cstddef",
    "cstdint",
    "cstdio",
    "cstdlib",
    "cstring",
    "ctime",
    "cuchar",
    "cwchar",
    "cwctype",
    "deque",
    "exception",
    "execution",
    "expected",
    "filesystem",
    "flat_map",
    "flat_set",
    "format",
    "forward_list",
    "fstream",
    "functional",
    "future",
    "generator",
    "initializer_list",
    "iomanip",
    "ios",
    "iosfwd",
    "iostream",
    "istream",
    "iterator",
    "latch",
    "limits",
    "list",
    "locale",
    "map",
    "mdspan",
    "memory",
    "memory_resource",
    "mutex",
    "new",
    "numbers",
    "numeric",
    "optional",
    "ostream",
    "print",
    "queue",
    "random",
    "ranges",
    "ratio",
    "regex",
    "scoped_allocator",
    "semaphore",
    "set",
    "shared_mutex",
    "source_location",
    "span",
    "spanstream",
    "sstream",
    "stack",
    "stacktrace",
    "stdexcept",
    "stdfloat",
    "stop_token",
    "streambuf",
    "string",
    "string_view",
    "syncstream",
    "system_error",
    "thread",
    "tuple",
    "type_traits",
    "typeindex",
    "typeinfo",
    "unordered_map",
    "unordered_set",
    "utility",
    "valarray",
    "variant",
    "vector",
    "version"
  ]);
  const HEADERS = "#include <iostream>\n#include <cstdint>\n#include <cstddef>\n";
  function arrayHeader(source) {
    return /\barray\b/.test(source) ? "#include <array>\n" : "";
  }
  function stripCommentsAndStrings(source) {
    return source.replace(
      /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|R"([^()\s\\]{0,16})\([\s\S]*?\)\1"|"(?:\\[\s\S]|[^"\\])*"|(?:0[xXbB][0-9a-fA-F']+|\d[\d']*)|(?:u8|[uUL])?'(?:\\[\s\S]|[^'\\])*'/g,
      (match) => " " + match.replace(/[^\r\n]/g, "")
    );
  }
  const RAW_INCLUDE_DIRECTIVE = /^[ \t]*(?:#|%:)[ \t]*include\b/;
  const RAW_INCLUDE_LINE = /^[ \t]*(?:#|%:)[ \t]*include[ \t]*(?:<[^<>\r\n]+>|"[^"\r\n]+")[ \t]*(?:\/\/[^\r\n]*)?$/;
  function wrapRawSnippet(source) {
    const code = stripCommentsAndStrings(source);
    const hasMain = /\b(?:int|auto|signed)\s+main\s*\(/.test(code);
    const headers = HEADERS + arrayHeader(source);
    if (hasMain) return `${headers}
${source}
`;
    const codeLines = code.split("\n");
    const hoisted = [];
    const body2 = [];
    source.split("\n").forEach((line, index) => {
      const directive = RAW_INCLUDE_DIRECTIVE.test(codeLines[index]) && RAW_INCLUDE_LINE.test(line.replace(/\r$/, ""));
      (directive ? hoisted : body2).push(line);
    });
    const extraHeaders = hoisted.length ? `${hoisted.join("\n")}
` : "";
    return `${headers}${extraHeaders}
${USING_STD}int main() {
${body2.join("\n")}
}
`;
  }
  const USING_STD = "using namespace std;\n";
  const INCLUDE_LINE = new RegExp("(?<![^\\r\\n])[ \\t]*(?:#|%:)[ \\t]*include[ \\t]*<([^<>\\r\\n]+)>[ \\t]*(?:\\/\\/[^\\r\\n]*)?(?![^\\r\\n])", "g");
  function blank(text, spans) {
    let result = "";
    let at = 0;
    for (const [start, end] of spans) {
      result += text.slice(at, start) + text.slice(start, end).replace(/[^\r\n]/g, " ");
      at = end;
    }
    return result + text.slice(at);
  }
  function lex(source, frontend, array, ignoreExpansions) {
    var _a, _b;
    const lines = [...source.matchAll(INCLUDE_LINE)];
    const includeLines = lines.map((line) => [line.index, line.index + line[0].length]);
    const directives = ((_a = source.match(/#|%:/g)) == null ? void 0 : _a.length) ?? 0;
    if (directives === 0 || directives === lines.length && !/\/\*|R"|_Pragma/.test(source)) {
      const text = blank(source, includeLines);
      const includes2 = HEADERS + array + lines.map((line) => `#include <${line[1]}>
`).join("");
      const { tokens: tokens2 } = frontend.tokens(text, { ignoreExpansions });
      const first = ((_b = tokens2[0]) == null ? void 0 : _b.start) ?? source.length;
      const hoisted = mainDefinition(tokens2, text) ? [] : lines.filter((line) => line.index > first);
      if (hoisted.some((line) => !STANDARD_HEADERS.has(line[1]))) {
        throw new Unsupported("an #include after the first statement must name a standard C++ header");
      }
      const macros = definedBy(frontend, includes2);
      if (macros && !spellsMacro(tokens2, text, macros)) return { tokens: tokens2, includes: includes2, includeLines };
      if (macros && hoisted.length) {
        throw new Unsupported("a macro from a header included after the first statement is not supported");
      }
    }
    const context = HEADERS + array + USING_STD;
    const lexed = frontend.tokens(context + source, { ignoreExpansions });
    const includes = lexed.includes.map((path) => {
      if (path.includes(">")) throw new Unsupported("Clang reported an unsupported include path");
      return `#include <${path}>
`;
    }).join("");
    const tokens = lexed.tokens.filter((token) => token.start >= context.length).map((token) => ({ ...token, start: token.start - context.length, end: token.end - context.length }));
    return {
      tokens,
      includes,
      includeLines: []
    };
  }
  function definedBy(frontend, includes) {
    try {
      return frontend.macros(includes);
    } catch (error) {
      if (error instanceof IllFormed) return null;
      throw error;
    }
  }
  function spellsMacro(tokens, text, { objects, functions }) {
    return tokens.some((token, i) => {
      var _a;
      const spelling = text.slice(token.start, token.end);
      return objects.has(spelling) || functions.has(spelling) && ((_a = tokens[i + 1]) == null ? void 0 : _a.kind) === "l_paren";
    });
  }
  function mainDefinition(tokens, source) {
    var _a, _b, _c;
    for (let i = 0; i < tokens.length; i++) {
      if (source.slice(tokens[i].start, tokens[i].end) !== "main" || ((_a = tokens[i + 1]) == null ? void 0 : _a.kind) !== "l_paren") continue;
      const close = tokens.findIndex((next, j) => j > i + 1 && next.kind === "r_paren");
      if (close === -1) continue;
      let body2 = close + 1;
      if (((_b = tokens[body2]) == null ? void 0 : _b.kind) === "arrow") {
        body2 = tokens.findIndex(
          (next, j) => j > close + 1 && ["l_brace", "r_brace", "semi", "equal"].includes(next.kind)
        );
        if (body2 === -1) continue;
      }
      if (((_c = tokens[body2]) == null ? void 0 : _c.kind) === "l_brace") return { name: i, body: body2 };
    }
    return null;
  }
  const GLOBALS_NAMESPACE = "__course_globals";
  class SourceFile {
    constructor(source, frontend, { ignoreExpansions = false, kept } = {}) {
      __publicField(this, "program");
      __publicField(this, "replayPreamble");
      __publicField(this, "tokens");
      /** How many of `tokens` precede main: the declarations the replay preamble repeats. */
      __publicField(this, "globalTokens");
      __publicField(this, "fragment");
      /** The index of the first token of `main`'s body. */
      __publicField(this, "bodyStart");
      __publicField(this, "source");
      __publicField(this, "lexed");
      /** The array header before the source, kept by `without` so lines keep their numbers. */
      __publicField(this, "array");
      __publicField(this, "shift");
      var _a;
      if (!source.trim() || source.length > 1e4) throw new Unsupported("empty or oversized snippet");
      if (/\\[ \t\f\v]*(?:\r\n?|\n)/.test(source)) {
        throw new Unsupported("a backslash at the end of a line (a line splice) is not supported");
      }
      this.array = (kept == null ? void 0 : kept.array) ?? arrayHeader(source);
      this.lexed = (kept == null ? void 0 : kept.lexed) ?? lex(source, frontend, this.array, ignoreExpansions);
      const { tokens } = this.lexed;
      const spell = (token) => source.slice(token.start, token.end);
      if (tokens.some((token) => token.kind === "identifier" && !/^[A-Za-z_]\w*$/.test(spell(token)))) {
        throw new Unsupported("identifiers outside ASCII letters, digits and underscores are not supported");
      }
      const main = mainDefinition(tokens, source);
      this.fragment = main === null;
      this.bodyStart = main ? main.body + 1 : 0;
      const headers = HEADERS + this.array;
      const first = ((_a = tokens[0]) == null ? void 0 : _a.start) ?? source.length;
      let prefix = headers + "\n";
      let body2 = source;
      if (this.fragment) {
        const late = this.lexed.includeLines.filter(([start]) => start >= first);
        body2 = blank(source, late).slice(first);
        prefix = headers + USING_STD + source.slice(0, first) + late.map(([start, end]) => source.slice(start, end) + "\n").join("") + "int main() { ";
      }
      this.program = prefix + body2 + (this.fragment ? "\n}\n" : "\n");
      this.source = source;
      this.shift = prefix.length - (this.fragment ? first : 0);
      this.tokens = tokens.map((token) => ({ ...token, start: token.start + this.shift, end: token.end + this.shift }));
      if (main) {
        let depth = 0;
        let globals = 0;
        for (let i = 0; i < main.name; i++) {
          depth += tokens[i].kind === "l_brace" ? 1 : tokens[i].kind === "r_brace" ? -1 : 0;
          if (depth === 0 && (tokens[i].kind === "semi" || tokens[i].kind === "r_brace")) globals = i + 1;
        }
        this.globalTokens = globals;
        this.replayPreamble = this.lexed.includes + tokens.slice(0, globals).map(spell).join(" ") + "\n";
      } else {
        this.globalTokens = 0;
        this.replayPreamble = this.lexed.includes + USING_STD;
      }
    }
    /**
     * The replay preamble with the program's functions callable in a constant expression:
     * each is `constexpr`, and the statements at `silenced` (output) are left out but for their calls.
     */
    replayPreambleWith(functions, silenced) {
      const starts = new Set(functions.filter((node) => !node.constexpr).map((node) => bounds(node)[0]));
      const spelled = this.tokens.slice(0, this.globalTokens).map((token) => {
        const muted = silenced.find(({ span: [start, end] }) => start <= token.start && token.end <= end);
        if (muted) return token.start === muted.span[0] ? muted.effects : "";
        return (starts.has(token.start) ? "constexpr " : "") + this.program.slice(token.start, token.end);
      });
      return this.lexed.includes + spelled.filter(Boolean).join(" ") + "\n";
    }
    /** Blank a statement while keeping source coordinates and line endings intact. */
    without(start, end, frontend) {
      const first = start - this.shift;
      const last = end - this.shift;
      const cut = (token) => token.start >= first && token.end <= last;
      const source = blank(this.source, this.lexed.tokens.filter(cut).map((token) => [token.start, token.end]));
      const lexed = { ...this.lexed, tokens: this.lexed.tokens.filter((token) => !cut(token)) };
      return new SourceFile(source, frontend, { kept: { lexed, array: this.array } });
    }
    /** Respell the program's `[start, end)` as `text`, lexing the result again. */
    replaced(start, end, text, frontend) {
      const source = this.source.slice(0, start - this.shift) + text + this.source.slice(end - this.shift);
      return new SourceFile(source, frontend);
    }
    /** The spellings of the tokens within the range, without the spacing between them. */
    tokenText(start, end) {
      return this.tokens.filter((token) => token.start >= start && token.end <= end).map((token) => this.program.slice(token.start, token.end)).join("");
    }
    /** End at the next preprocessed semicolon when the AST's range leaves it out. */
    statementEnd(end) {
      const next = this.tokens.find((token) => token.start >= end);
      return (next == null ? void 0 : next.kind) === "semi" ? next.end : end;
    }
    /** Compact gaps for the pane. Keep the spelling and interior spacing of each token. */
    display(start, end) {
      const mapping = [];
      let text = "";
      let last = start;
      for (const token of this.tokens) {
        if (token.start < start || token.end > end) continue;
        if (last < token.start && text) {
          mapping.fill(text.length, last - start, token.start - start);
          text += " ";
        }
        for (let offset = token.start; offset <= token.end; offset++) {
          mapping[offset - start] = text.length + offset - token.start;
        }
        text += this.program.slice(token.start, token.end);
        last = token.end;
      }
      if (mapping[0] === void 0 || mapping[end - start] === void 0) {
        throw new Unsupported("Clang did not report physical source locations for the statement");
      }
      return [text, mapping];
    }
    /** Whether pane formatting would collapse deliberate horizontal spacing between tokens. */
    preservesSpacing() {
      return !this.tokens.some((token, i) => i > 0 && /^[ \t]{2,}$/.test(this.program.slice(this.tokens[i - 1].end, token.start)));
    }
    /** Single signs Clang found directly before another token. */
    signs(start, end, locate) {
      const signs = /* @__PURE__ */ new Map();
      for (let i = 1; i < this.tokens.length; i++) {
        const { kind, start: before, end: after } = this.tokens[i - 1];
        const token = this.tokens[i];
        if (before >= start && token.start < end && after === token.start && (kind === "plus" || kind === "minus")) {
          signs.set(locate(token.start), kind === "plus" ? "+" : "-");
        }
      }
      return signs;
    }
    /**
     * Main's body, after the struct definitions before main as declaration statements; how many
     * of those there are; the functions defined before main, in order; and main itself.
     */
    ast(frontend) {
      var _a;
      const { offsets } = sourceCoordinates(this.program);
      const main = mainAst(frontend, this.program);
      useCharacterOffsets(main, offsets);
      const body2 = (main.inner ?? []).find((node) => node.kind === "CompoundStmt");
      if (!body2) throw new Unsupported("main has no supported body");
      if ((_a = main.inner) == null ? void 0 : _a.some((node) => node.kind === "ParmVarDecl")) {
        throw new Unsupported("only a parameterless main is supported");
      }
      if (this.fragment) {
        if (bounds(body2)[1] !== this.program.length - 1) {
          throw new Unsupported("declarations outside main are unsupported");
        }
        return [body2, 0, [], main];
      }
      const [start, end] = bounds(main);
      if (this.tokens.some((token) => token.start >= end)) {
        throw new Unsupported("declarations after main are unsupported");
      }
      const globals = [];
      const functions = [];
      const leading = this.tokens.filter((token) => token.end <= start);
      const spell = (token) => this.program.slice(token.start, token.end);
      let declarations = null;
      for (let i = 0; i < leading.length; ) {
        const token = leading[i];
        const next = leading[i + 1];
        const stdDirective = usesNamespaceStd(leading, i, spell);
        if (stdDirective) {
          i += stdDirective;
          continue;
        }
        if (token.kind === "macro") throw new Unsupported("macro-expanded declarations outside main are unsupported");
        declarations ?? (declarations = this.globalDeclarations(frontend, token.start, start));
        const definition = declarations.find((node) => {
          var _a2, _b, _c;
          return node.kind === "FunctionDecl" && ((_b = (_a2 = node.range) == null ? void 0 : _a2.begin) == null ? void 0 : _b.offset) === token.start && ((_c = node.inner) == null ? void 0 : _c.some((child) => child.kind === "CompoundStmt"));
        });
        if (definition) {
          if (functions.some((other) => other.name === definition.name)) {
            throw new Unsupported("overloaded functions are not supported");
          }
          functions.push(definition);
          const [, finish2] = bounds(definition);
          i = leading.findIndex((item) => item.start >= finish2);
          if (i < 0) i = leading.length;
          continue;
        }
        if (token.kind !== "struct" || (next == null ? void 0 : next.kind) !== "identifier") {
          throw new Unsupported("only struct and function definitions may precede main");
        }
        const record = declarations.find((node) => {
          var _a2, _b;
          return node.kind === "CXXRecordDecl" && node.completeDefinition && ((_b = (_a2 = node.range) == null ? void 0 : _a2.begin) == null ? void 0 : _b.offset) === token.start;
        });
        if (!record) throw new Unsupported("only struct and function definitions may precede main");
        const [, finish] = bounds(record);
        const semi = leading.findIndex((item) => item.start >= finish);
        if (semi < 0 || leading[semi].kind !== "semi") {
          throw new Unsupported("only struct and function definitions may precede main");
        }
        globals.push({ kind: "DeclStmt", inner: [record], range: record.range });
        i = semi + 1;
      }
      return [{ ...body2, inner: [...globals, ...body2.inner ?? []] }, globals.length, functions, main];
    }
    /**
     * The declarations from `from` up to `main` at `to`. Clang's AST filter matches every name
     * containing its text, the standard library's too, so they are dumped from a namespace
     * that no other name contains. Using-declarations bring the records back for main, which
     * finds them there as the program's own, even qualified, and a using-directive among them
     * is repeated for main. The namespace opens and closes within lines, so `__LINE__` and
     * conditionals spanning the program read as in the program.
     */
    globalDeclarations(frontend, from, to) {
      const spell = (token) => this.program.slice(token.start, token.end);
      const names = /* @__PURE__ */ new Set();
      let opensStd = false;
      let depth = 0;
      const leading = this.tokens.filter((token) => token.start >= from && token.end <= to);
      leading.forEach((token, i) => {
        var _a, _b;
        if (/^(?:source_location|__builtin_COLUMN|__builtin_source_location)$/.test(spell(token))) {
          throw new Unsupported("a declaration before main may not read its source column");
        }
        depth += token.kind === "l_brace" ? 1 : token.kind === "r_brace" ? -1 : 0;
        if (depth !== 0) return;
        if (token.kind === "struct" && ((_a = leading[i + 1]) == null ? void 0 : _a.kind) === "identifier") names.add(spell(leading[i + 1]));
        if (token.kind === "identifier" && ((_b = leading[i + 1]) == null ? void 0 : _b.kind) === "l_paren") names.add(spell(token));
        opensStd || (opensStd = usesNamespaceStd(leading, i, spell) > 0);
      });
      if (leading.some((token, i) => token.kind === "coloncolon" && leading[i + 1] && names.has(spell(leading[i + 1])))) {
        throw new Unsupported("a declaration before main may not qualify another one with ::");
      }
      const open = `namespace ${GLOBALS_NAMESPACE} { `;
      const declarations = [...names].map((name) => `using ${GLOBALS_NAMESPACE}::${name}; `).join("") + (opensStd ? "using namespace std; " : "");
      const probe = this.program.slice(0, from) + open + this.program.slice(from, to) + "} " + declarations + this.program.slice(to);
      let nodes;
      try {
        nodes = frontend.astDump(probe, GLOBALS_NAMESPACE);
      } catch (error) {
        if (error instanceof IllFormed) throw new Unsupported("only struct and function definitions may precede main");
        throw error;
      }
      const namespace = nodes.find((node) => node.kind === "NamespaceDecl" && node.name === GLOBALS_NAMESPACE);
      if (!namespace) return [];
      const unqualified2 = JSON.parse(JSON.stringify(namespace).replaceAll(`${GLOBALS_NAMESPACE}::`, ""));
      useCharacterOffsets(unqualified2, sourceCoordinates(probe).offsets.map((offset) => offset - open.length));
      return unqualified2.inner ?? [];
    }
  }
  function usesNamespaceStd(tokens, i, spell) {
    var _a, _b, _c, _d;
    if (((_a = tokens[i]) == null ? void 0 : _a.kind) !== "using" || ((_b = tokens[i + 1]) == null ? void 0 : _b.kind) !== "namespace") return 0;
    const name = i + 2 + (((_c = tokens[i + 2]) == null ? void 0 : _c.kind) === "coloncolon" ? 1 : 0);
    if (tokens[name] === void 0 || spell(tokens[name]) !== "std" || ((_d = tokens[name + 1]) == null ? void 0 : _d.kind) !== "semi") {
      return 0;
    }
    return name + 2 - i;
  }
  function useCharacterOffsets(node, offsets) {
    var _a, _b;
    const convert = (place) => {
      if ((place == null ? void 0 : place.offset) === void 0) return;
      const start = offsets[place.offset];
      if (place.tokLen !== void 0) place.tokLen = offsets[place.offset + place.tokLen] - start;
      place.offset = start;
    };
    convert(node.loc);
    convert((_a = node.range) == null ? void 0 : _a.begin);
    convert((_b = node.range) == null ? void 0 : _b.end);
    for (const child of [...node.inner ?? [], ...node.array_filler ?? []]) useCharacterOffsets(child, offsets);
  }
  function bounds(node) {
    var _a, _b;
    const first = (_a = node == null ? void 0 : node.range) == null ? void 0 : _a.begin;
    const last = (_b = node == null ? void 0 : node.range) == null ? void 0 : _b.end;
    if (typeof (first == null ? void 0 : first.offset) !== "number" || typeof (last == null ? void 0 : last.offset) !== "number" || typeof last.tokLen !== "number") {
      throw new Unsupported("macro-expanded or implicit source ranges are not supported");
    }
    return [first.offset, last.offset + last.tokLen];
  }
  function parseAstDump(stdout) {
    try {
      return stdout.trim() ? stdout.trim().split(/\n(?=\{)/).map((json) => JSON.parse(json)) : [];
    } catch {
      throw new Unsupported("Clang returned invalid AST JSON");
    }
  }
  function mainAst(frontend, program) {
    return requireMain(frontend.astDump(program, "main"));
  }
  function requireMain(nodes) {
    const matches = nodes.filter((node) => {
      var _a;
      return node.kind === "FunctionDecl" && node.name === "main" && ((_a = node.inner) == null ? void 0 : _a.some((child) => child.kind === "CompoundStmt"));
    });
    if (matches.length !== 1) throw new Unsupported("expected one main function");
    return matches[0];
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
    return msb.reverse();
  }
  function decodeBytes(bytes, signed, littleEndian) {
    const ordered = [...bytes].reverse();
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
      const ordered = [...slice].reverse();
      const hex = ordered.map((b) => typeof b === "number" ? hexByte(b) : "??").join("");
      return { text: `0x${hex}`, poisoned: true, exact: null, numeric: null };
    }
    const value = decodeBytes(slice, signed);
    const n = Number(value);
    const numeric = Number.isSafeInteger(n) && BigInt(n) === value ? n : null;
    return { text: value.toString(10), poisoned: false, exact: value, numeric };
  }
  const PRECEDENCE = Object.freeze({
    "*": 6,
    "/": 6,
    "%": 6,
    "+": 5,
    "-": 5,
    "<<": 4,
    ">>": 4,
    "&": 3,
    "^": 2,
    "|": 1
  });
  const isTracedOperator = (operator) => operator !== void 0 && Object.hasOwn(PRECEDENCE, operator);
  const needsGroup = (operator, inner) => !isTracedOperator(inner) || PRECEDENCE[inner] <= PRECEDENCE[operator];
  function openCompound(pane, span, left, operator, grouped) {
    const [start, end] = span;
    const head = pane.slice(0, start).trimEnd() + " = ";
    const rest = pane.slice(end);
    const from = end + rest.length - rest.trimStart().length;
    const middle = `${head}${left} ${operator} ${grouped ? "(" : ""}`;
    return {
      text: middle + pane.slice(from) + (grouped ? ")" : ""),
      left: [head.length, head.length + left.length],
      right: middle.length,
      from
    };
  }
  const PRINTED_DIGITS = 6;
  function binaryParts(value) {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0);
    const biased = Number(bits >> 52n);
    const fraction = bits & (1n << 52n) - 1n;
    return biased === 0 ? { mantissa: fraction, exponent: -1074 } : { mantissa: fraction | 1n << 52n, exponent: biased - 1075 };
  }
  function isTie(value, digits, scale) {
    const { mantissa, exponent } = binaryParts(value);
    let left = 2n * mantissa;
    let right = 2n * BigInt(digits) - 1n;
    if (exponent >= 0) left <<= BigInt(exponent);
    else right <<= BigInt(-exponent);
    if (scale >= 0) right *= 10n ** BigInt(scale);
    else left *= 10n ** BigInt(-scale);
    return left === right;
  }
  function formatFloat(value) {
    if (Object.is(value, -0)) return "-0";
    if (value === 0) return "0";
    const sign = value < 0 ? "-" : "";
    const magnitude = Math.abs(value);
    const [mantissa, e] = magnitude.toExponential(PRINTED_DIGITS - 1).split("e");
    const exp = Number(e);
    let rounded = Number(mantissa.replace(".", ""));
    if (rounded % 2 === 1 && isTie(magnitude, rounded, exp - (PRINTED_DIGITS - 1))) rounded -= 1;
    const digits = String(rounded);
    if (exp < -4 || exp >= PRINTED_DIGITS) {
      const trimmed = (digits[0] + "." + digits.slice(1)).replace(/\.?0+$/, "");
      const expSign = exp < 0 ? "-" : "+";
      return `${sign}${trimmed}e${expSign}${String(Math.abs(exp)).padStart(2, "0")}`;
    }
    const point = exp + 1;
    const fixed = point <= 0 ? "0." + "0".repeat(-point) + digits : point >= digits.length ? digits + "0".repeat(point - digits.length) : digits.slice(0, point) + "." + digits.slice(point);
    return sign + (fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed);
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
  function compact(text) {
    const scientific = Number(text).toExponential();
    return scientific.length < text.length ? scientific : text;
  }
  const significantDigits = (text) => Number(text).toExponential().split("e")[0].replace(/[-.]/g, "").length;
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
  const FORMAT = 1;
  const SCALAR_KINDS = ["int", "ptr"];
  const STRUCT = "struct";
  const OPERATIONS = [
    "read",
    "addr",
    "deref",
    "eval",
    "write",
    "print",
    "bind",
    "alias",
    "convert",
    "clash",
    "alloc",
    "pass",
    "call",
    "enter",
    "return"
  ];
  const UNKNOWN = "?";
  const POISONED_HEX = /^0x(?=(?:[0-9A-F]{2}|\?\?)*\?\?)(?:[0-9A-F]{2}|\?\?)+$/;
  const IDENTIFIER = /^[A-Za-z_]\w*$/;
  class FormatError extends Error {
    constructor(message) {
      super(message);
      this.name = "FormatError";
    }
  }
  const WHITESPACE_SPELLINGS = {
    "std::endl": "\n",
    endl: "\n",
    "'\\n'": "\n",
    "'\\t'": "	",
    "' '": " "
  };
  function whitespaceOutput(spelling) {
    return Object.hasOwn(WHITESPACE_SPELLINGS, spelling) ? WHITESPACE_SPELLINGS[spelling] : null;
  }
  function scalar(name, address, size = 4, kind = "int", color = 0, type = null, floating = false) {
    const variable = { name, address, size, kind, color };
    if (type) variable.type = type;
    if (floating) variable.floating = true;
    return variable;
  }
  function struct(name, type_, address, size, fields, color = 0) {
    return { name, type: type_, address, size, kind: "struct", color, fields };
  }
  function reference(name, color = 0) {
    return { name, color };
  }
  function field(name, offset, size = 4, kind = "int", color = 0, floating = false) {
    return { name, offset, size, kind, color, ...floating ? { floating: true } : {} };
  }
  function structField(name, type_, offset, size, fields, color = 0) {
    return { name, type: type_, offset, size, kind: STRUCT, color, fields };
  }
  function variableKey(variable) {
    return variable.frame ? `${variable.name}@${variable.frame}` : variable.name;
  }
  function* walk(variables) {
    function* visit(prefix, base, item, key = null) {
      const name = key ?? prefix + item.name;
      const itemOffset = "offset" in item ? item.offset : item.address;
      const address = base + (itemOffset ?? 0);
      yield [name, address, item];
      if (item.kind === STRUCT) {
        for (const inner of item.fields) {
          yield* visit(name + ".", address, inner);
        }
      }
    }
    for (const variable of variables) {
      yield* visit("", 0, variable, variableKey(variable));
    }
  }
  function leaves(variables) {
    const result = {};
    for (const [name, , item] of walk(variables)) {
      if (item.kind !== STRUCT) {
        result[name] = item;
      }
    }
    return result;
  }
  function addresses(variables) {
    const result = {};
    for (const [name, address] of walk(variables)) {
      result[name] = address;
    }
    return result;
  }
  function sizes(variables) {
    const result = {};
    for (const [name, , item] of walk(variables)) {
      result[name] = item.size;
    }
    return result;
  }
  function cellsOf(variables, name) {
    return Object.keys(leaves(variables)).filter((leaf) => leaf === name || leaf.startsWith(name + "."));
  }
  function variablesOfFrame(variables, frame) {
    return variables.filter((variable) => (variable.frame ?? "main") === frame);
  }
  function frameCells(variables, frame) {
    return variablesOfFrame(variables, frame).flatMap((variable) => Object.keys(leaves([variable])));
  }
  function paramCells(variables, frame) {
    return variablesOfFrame(variables, frame).filter((variable) => variable.param === true).flatMap((variable) => Object.keys(leaves([variable])));
  }
  function localCells(variables, frame) {
    return variablesOfFrame(variables, frame).filter((variable) => variable.param !== true).flatMap((variable) => Object.keys(leaves([variable])));
  }
  function isPlainObject$1(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function pyRepr(value) {
    if (typeof value === "string") {
      return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
    }
    return JSON.stringify(value);
  }
  function pyListRepr(items) {
    return `[${items.map(pyRepr).join(", ")}]`;
  }
  function check(condition, where, message) {
    if (!condition) {
      throw new FormatError(`${where}: ${message}`);
    }
  }
  function checkKeys(value, where, required, optional = []) {
    check(isPlainObject$1(value), where, "expected an object");
    const keys = Object.keys(value);
    const reqSet = new Set(required);
    const optSet = new Set(optional);
    const missing = [...reqSet].filter((k) => !Object.hasOwn(value, k)).sort();
    const unknown = keys.filter((k) => !reqSet.has(k) && !optSet.has(k)).sort();
    check(missing.length === 0, where, `missing ${pyListRepr(missing)}`);
    check(unknown.length === 0, where, `unknown ${pyListRepr(unknown)}`);
  }
  function natural(value, where, positive = false) {
    check(
      Number.isInteger(value) && typeof value === "number" && value >= (positive ? 1 : 0),
      where,
      positive ? "expected a positive integer" : "expected a non-negative integer"
    );
  }
  function checkSpan(value, text, where, empty = false) {
    check(
      Array.isArray(value) && value.length === 2 && value.every((v) => Number.isInteger(v) && typeof v === "number"),
      where,
      "expected [start, end]"
    );
    const [start, end] = value;
    check(
      0 <= start && start <= end && end <= text.length && (empty || start < end),
      where,
      `[${start}, ${end}] is outside ${pyRepr(text)}`
    );
    return [start, end];
  }
  function checkFields(owner, here) {
    check(typeof owner.type === "string" && owner.type.length > 0, here, "type must be a name");
    const fields = owner.fields;
    const array = arrayType(owner.type);
    check(Array.isArray(fields) && fields.length > 0, `${here}.fields`, "expected a nonempty list");
    if (array) check(fields.length === array.count, here, "array extent must match its fields");
    const seen = /* @__PURE__ */ new Set();
    let end = 0;
    for (let position = 0; position < fields.length; position++) {
      const item = fields[position];
      const spot = `${here}.fields[${position}]`;
      const nested = isPlainObject$1(item) && item.kind === STRUCT;
      const req = ["name", "offset", "size", "kind", "color", ...nested ? ["type", "fields"] : []];
      checkKeys(item, spot, req, nested ? [] : ["floating"]);
      checkFloating(item, spot);
      if (array) {
        check(item.name === elementLabel(position), spot, "invalid array element name");
        check(
          item.size * array.count === owner.size && item.offset === position * item.size,
          spot,
          "array elements must be contiguous and equally sized"
        );
      } else {
        check(IDENTIFIER.test(String(item.name)), spot, "name is not an identifier");
      }
      check(!seen.has(item.name), spot, `duplicate field ${pyRepr(item.name)}`);
      seen.add(item.name);
      check(
        nested || SCALAR_KINDS.includes(item.kind),
        spot,
        "kind must be one of ('int', 'ptr') or struct"
      );
      natural(item.offset, `${spot}.offset`);
      natural(item.size, `${spot}.size`, true);
      natural(item.color, `${spot}.color`);
      check(item.offset >= end, spot, "fields must be ordered and must not overlap");
      end = item.offset + item.size;
      if (nested) {
        checkFields(item, spot);
      }
    }
    check(end <= owner.size, here, "fields exceed the struct size");
  }
  function checkFloating(cell, where) {
    if (!Object.hasOwn(cell, "floating")) return;
    check(
      cell.floating === true && cell.kind === "int" && (cell.size === 4 || cell.size === 8),
      `${where}.floating`,
      "only a 4- or 8-byte value cell is floating, and it says true"
    );
  }
  function checkVariables(variables, where, frames = null) {
    check(Array.isArray(variables) && variables.length > 0, where, "expected a nonempty list");
    const names = /* @__PURE__ */ new Set();
    const rangesByFrame = /* @__PURE__ */ new Map();
    for (let index = 0; index < variables.length; index++) {
      const variable = variables[index];
      const here = `${where}[${index}]`;
      const struct_ = isPlainObject$1(variable) && variable.kind === "struct";
      const req = ["name", "address", "size", "kind", "color", ...struct_ ? ["type", "fields"] : []];
      const optional = frames ? struct_ ? ["type", "frame", "param"] : ["type", "floating", "frame", "param", "ref"] : struct_ ? ["type"] : ["type", "floating"];
      checkKeys(variable, here, req, optional);
      checkFloating(variable, here);
      check(typeof (variable.type ?? "") === "string", `${here}.type`, "expected text");
      check(IDENTIFIER.test(String(variable.name)), here, "name is not an identifier");
      const key = frames ? variableKey(variable) : String(variable.name);
      check(!names.has(key), here, `duplicate variable ${pyRepr(key)}`);
      names.add(key);
      if (frames) {
        if (Object.hasOwn(variable, "frame")) {
          check(
            typeof variable.frame === "string" && variable.frame !== "main" && frames.has(variable.frame),
            `${here}.frame`,
            "must name a call frame"
          );
        }
        if (Object.hasOwn(variable, "param")) {
          check(variable.param === true, `${here}.param`, "expected true when present");
          check(Object.hasOwn(variable, "frame"), `${here}.param`, "a parameter belongs to a call frame");
        }
        if (Object.hasOwn(variable, "ref")) {
          check(variable.ref === true, `${here}.ref`, "expected true when present");
          check(
            variable.kind === "ptr" && Object.hasOwn(variable, "param"),
            `${here}.ref`,
            "a reference is a pointer parameter"
          );
        }
      }
      natural(variable.address, `${here}.address`);
      natural(variable.size, `${here}.size`, true);
      natural(variable.color, `${here}.color`);
      const frame = frames ? String(variable.frame ?? "main") : "";
      const ranges = rangesByFrame.get(frame) ?? [];
      ranges.push([variable.address, variable.address + variable.size, key]);
      rangesByFrame.set(frame, ranges);
      if (!struct_) {
        check(
          SCALAR_KINDS.includes(variable.kind),
          here,
          "kind must be one of ('int', 'ptr') or struct"
        );
        continue;
      }
      checkFields(variable, here);
    }
    for (const [frame, ranges] of rangesByFrame) {
      const bounds2 = frames == null ? void 0 : frames.get(frame);
      if ((bounds2 == null ? void 0 : bounds2.base) !== void 0) {
        ranges.push([bounds2.base, bounds2.base + 16, `bookkeeping of ${frame}`]);
      }
      ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
      for (let i = 0; i < ranges.length - 1; i++) {
        const [, end, left] = ranges[i];
        const [start, , right] = ranges[i + 1];
        check(start >= end, where, `${pyRepr(left)} and ${pyRepr(right)} overlap`);
      }
    }
    return leaves(variables);
  }
  function checkReferences(references, variables, where) {
    check(Array.isArray(references) && references.length > 0, where, "expected a nonempty list");
    const names = /* @__PURE__ */ new Set();
    const taken = new Set(variables.map((v) => v.name));
    for (let index = 0; index < references.length; index++) {
      const item = references[index];
      const here = `${where}[${index}]`;
      checkKeys(item, here, ["name", "color"]);
      check(IDENTIFIER.test(String(item.name)), here, "name is not an identifier");
      check(!names.has(item.name) && !taken.has(item.name), here, `duplicate name ${pyRepr(item.name)}`);
      names.add(item.name);
      natural(item.color, `${here}.color`);
    }
    return names;
  }
  function checkFrames(value, source) {
    check(Array.isArray(value) && value.length > 0, "trace.frames", "expected a nonempty list");
    const ids = /* @__PURE__ */ new Set();
    const lines = /* @__PURE__ */ new Map();
    const counts = /* @__PURE__ */ new Map();
    const result = [];
    for (let index = 0; index < value.length; index++) {
      const frame = value[index];
      const here = `trace.frames[${index}]`;
      checkKeys(frame, here, ["id", "fn", "line", "end"], ["base"]);
      check(typeof frame.id === "string" && frame.id.length > 0, `${here}.id`, "expected text");
      check(typeof frame.fn === "string" && IDENTIFIER.test(frame.fn), `${here}.fn`, "name is not an identifier");
      if (index === 0) {
        check(frame.id === "main" && frame.fn === "main", here, "the first frame is main");
        check(!Object.hasOwn(frame, "base"), `${here}.base`, "main has no bookkeeping bytes");
      } else {
        const match = /^([A-Za-z_]\w*)#([1-9]\d*)$/.exec(frame.id);
        check(match !== null, `${here}.id`, "expected an activation id fn#n");
        check(match[1] === frame.fn, `${here}.id`, `does not name ${pyRepr(frame.fn)}`);
        check(frame.fn !== "main", `${here}.id`, "only the first frame is main");
        const expected = (counts.get(frame.fn) ?? 0) + 1;
        check(Number(match[2]) === expected, `${here}.id`, `expected ${frame.fn}#${expected}`);
        counts.set(frame.fn, expected);
        check(!ids.has(frame.id), `${here}.id`, `duplicate frame ${pyRepr(frame.id)}`);
        natural(frame.base, `${here}.base`);
      }
      ids.add(frame.id);
      natural(frame.line, `${here}.line`);
      natural(frame.end, `${here}.end`);
      check(frame.line < frame.end, here, "the header line must come before the closing brace");
      check(frame.end < source.length, `${here}.end`, "not a source line");
      const previous = lines.get(frame.fn);
      if (previous) {
        check(
          previous.line === frame.line && previous.end === frame.end,
          here,
          "activations of a function share its lines"
        );
      } else {
        lines.set(frame.fn, { line: frame.line, end: frame.end });
      }
      result.push(frame);
    }
    return result;
  }
  function checkValue(value, cell, aliases, where, punning = false) {
    const integer = (cell == null ? void 0 : cell.kind) === "int" ? integerSpelled(cell.type ?? "", aliases) : null;
    check(integer === null || integer.size === cell.size, where, `${cell == null ? void 0 : cell.type} is not ${cell == null ? void 0 : cell.size} bytes`);
    if (value === null || value === UNKNOWN) return;
    if (punning && cell && !cell.floating && typeof value === "string" && POISONED_HEX.test(value)) {
      check(
        value.length === 2 + cell.size * 2,
        where,
        `poisoned hex ${pyRepr(value)} does not match ${cell.size} bytes`
      );
      return;
    }
    if (cell == null ? void 0 : cell.floating) {
      check(
        typeof value === "number" && Number.isFinite(value) && (cell.size === 8 || Math.fround(value) === value),
        where,
        `a ${cell.size}-byte floating value is a finite number it can hold, "?" or null`
      );
      return;
    }
    check(
      typeof value === "number" && Number.isInteger(value),
      where,
      'a value is an integer, "?" (declared, unknown) or null (no storage yet)'
    );
    if ((cell == null ? void 0 : cell.kind) !== "int") return;
    const bits = BigInt(8 * cell.size);
    const stored2 = BigInt(value);
    const fits = integer ? integer.holds(stored2) : -(1n << bits - 1n) <= stored2 && stored2 < 1n << bits;
    check(fits, where, `${value} does not fit in ${cell.type ?? `${cell.size} bytes`}`);
  }
  function checkTypes(step, where) {
    const { types } = step;
    check(Array.isArray(types) && types.length > 0, where, "expected a nonempty list");
    let end = 0;
    let slots = 0;
    for (let index = 0; index < types.length; index++) {
      const item = types[index];
      const here = `${where}[${index}]`;
      checkKeys(item, here, ["span", "type"], ["slot"]);
      const [start, finish] = checkSpan(item.span, step.pane, `${here}.span`);
      check(start >= end, `${here}.span`, "typed spans must be ordered and must not overlap");
      end = finish;
      check(typeof item.type === "string" && item.type.length > 0, `${here}.type`, "expected text");
      check(!Object.hasOwn(item, "slot") || item.slot === true, `${here}.slot`, "expected true when present");
      if (Object.hasOwn(item, "slot")) slots++;
    }
    check(slots <= 1, where, "a statement has one slot");
  }
  function typedAt(step, span) {
    var _a;
    return (_a = (step.types ?? []).find((part) => part.span[0] === span[0] && part.span[1] === span[1])) == null ? void 0 : _a.type;
  }
  function convertedFrom(step, span) {
    const inside = (step.types ?? []).filter(
      (part) => span[0] <= part.span[0] && part.span[1] <= span[1]
    );
    return inside.length === 1 ? inside[0].type : void 0;
  }
  function checkClash(op, step, previous, where) {
    var _a;
    check(
      step.pane === previous.pane && ((_a = previous.op) == null ? void 0 : _a.kind) !== "write",
      where,
      "a clash follows the statement, its left side walked to its storage, and does not change the pane"
    );
    const [, end] = checkSpan(op.destination, step.pane, `${where}.destination`);
    const [start] = checkSpan(op.span, step.pane, `${where}.span`);
    check(end <= start, where, "the slot comes before the value");
    check(op.from !== op.to, where, "the types must differ");
    const slot = (step.types ?? []).find((part) => part.slot);
    check(
      slot !== void 0 && arraysEqual(slot.span, op.destination) && slot.type === op.to,
      `${where}.destination`,
      "must be the typed slot of the statement"
    );
    check(typedAt(step, op.span) === op.from, `${where}.span`, "must be a typed part of type `from`");
  }
  function replacement(before, after, span, where) {
    const [start, end] = span;
    const tail = before.length - end;
    check(
      after.length >= start + tail && after.slice(0, start) === before.slice(0, start) && after.slice(after.length - tail) === before.slice(end),
      where,
      `${pyRepr(after)} is not ${pyRepr(before)} with ${pyRepr(before.slice(start, end))} replaced`
    );
    const replaced = after.slice(start, after.length - tail);
    check(replaced.length > 0, where, "the replacement is empty");
    return replaced;
  }
  function checkCompoundRead(op, step, previous, storage, where) {
    check(isTracedOperator(op.compound), `${where}.compound`, "is not a traced operator");
    const span = checkSpan(op.span, previous.pane, `${where}.span`);
    const spelling = `${op.compound}=`;
    check(previous.pane.slice(...span) === spelling, `${where}.span`, `does not cover ${spelling}`);
    check(
      previous.pane.slice(0, span[0]).trim() === codeName(op.name),
      `${where}.name`,
      `${pyRepr(previous.pane.slice(0, span[0]).trim())} does not designate ${op.name}`
    );
    const cell = storage.cells[op.name];
    check(
      cell !== void 0 && cell.kind !== "ptr" && arraysEqual(storage.cellsOf(op.name), [op.name]),
      `${where}.name`,
      "is not one arithmetic cell"
    );
    check(op.value !== UNKNOWN, `${where}.value`, "reads an uninitialized value");
    check(LITERAL.test(op.value), `${where}.value`, `${pyRepr(op.value)} is not one number`);
    const grouping = Object.hasOwn(op, "grouped") ? [op.grouped] : [false, true];
    const candidates = grouping.map((grouped) => openCompound(previous.pane, span, op.value, op.compound, grouped).text);
    check(candidates.includes(step.pane), where, `${pyRepr(step.pane)} is not ${candidates.map(pyRepr).join(" or ")}`);
  }
  const LITERAL = /^≈?-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  const withoutNestedNames = (text) => text.replace(new RegExp("(?<=[{,]\\s*)[A-Za-z_][\\w:]*\\s*(?=\\{)", "g"), "");
  function storedItems(text, where, punning = false) {
    const braced = /^(?:[A-Za-z_][\w:]*\s*)?\{[\s\S]*\}$/.test(text);
    const inner = braced ? text.slice(text.indexOf("{")) : text;
    const items = braced ? withoutNestedNames(inner).replace(/[{}]/g, "").split(",").map((s) => s.trim()) : [inner];
    for (const item of items) {
      check(
        item === "nullptr" || item === UNKNOWN || LITERAL.test(item) || punning && POISONED_HEX.test(item),
        where,
        `${pyRepr(inner)} is not a value: expected an integer, nullptr, "?" or {…} of them`
      );
    }
    return items;
  }
  function showsCell(item, value, cell) {
    if (item === UNKNOWN || value === UNKNOWN) return item === value;
    if (POISONED_HEX.test(item) || typeof value === "string" && POISONED_HEX.test(value)) {
      return item === value;
    }
    if (item === "nullptr") return (cell == null ? void 0 : cell.kind) === "ptr" && value === 0;
    if ((cell == null ? void 0 : cell.floating) && typeof value === "number") {
      return item === displayFloat(value, cell.size) || Number.isSafeInteger(value) && !Object.is(value, -0) && item === String(value);
    }
    return !item.startsWith("≈") && Object.is(Number(item), value);
  }
  function stored$1(text, where) {
    return storedItems(text, where).map((item) => item === "nullptr" ? 0 : item === UNKNOWN ? item : Number(item));
  }
  function arraysEqual(a, b) {
    return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  }
  function bytesFromCellValue(value, size) {
    if (value === null) return null;
    if (value === UNKNOWN) return Array.from({ length: size }, () => "?");
    if (typeof value === "number") return encodeBytes(BigInt(value), size);
    if (typeof value === "string" && POISONED_HEX.test(value) && value.length === 2 + size * 2) {
      const out = [];
      for (let k = 0; k < size; k++) {
        const pair = value.slice(2 + (size - 1 - k) * 2, 2 + (size - k) * 2);
        out.push(pair === "??" ? "?" : Number.parseInt(pair, 16));
      }
      return out;
    }
    return null;
  }
  function updatePunningMem(step, previous, storage) {
    const mem = storage.punMem;
    if (!mem) return;
    const op = step.op;
    if ((op == null ? void 0 : op.kind) === "write" && Object.hasOwn(op, "pun")) {
      const literal = integerLiteral(op.value);
      if (literal !== null) {
        const start = storage.addresses[op.name];
        const written = encodeBytes(literal, op.pun.size);
        for (let k = 0; k < op.pun.size; k++) mem.set(start + k, written[k]);
      }
      return;
    }
    for (const v of storage.variables) {
      if (v.kind === "struct") continue;
      const val = step.values[v.name];
      const old = previous ? previous.values[v.name] : null;
      if (Object.is(val, old)) continue;
      const bytes = bytesFromCellValue(val, v.size);
      if (bytes) {
        for (let k = 0; k < v.size; k++) mem.set(v.address + k, bytes[k]);
      }
    }
  }
  function checkMemory(op, step, previous, storage, where) {
    const { kind, name } = op;
    if (kind === "addr") {
      const address = storage.addresses[name];
      check(
        arraysEqual(stored$1(op.value, where), [address]),
        `${where}.value`,
        `the address of ${name} is ${address}, not ${pyRepr(op.value)}`
      );
      return;
    }
    if (Object.hasOwn(op, "pun")) {
      check(
        previous.targets[op.pun.via] === name,
        `${where}.pun.via`,
        `${op.pun.via} does not point to ${name}`
      );
      const items2 = storedItems(op.value, where, true);
      check(items2.length === 1, `${where}.value`, "expected a single scalar value for a punning access");
      const punInfo = integerSpelled(op.pun.type, storage.aliases);
      if (POISONED_HEX.test(items2[0])) {
        check(
          items2[0].length === 2 + op.pun.size * 2,
          `${where}.value`,
          `poisoned hex ${pyRepr(items2[0])} does not match ${op.pun.size} bytes`
        );
      }
      if (kind === "read") {
        const start = storage.addresses[name];
        if (storage.punMem && punInfo) {
          const slice = [];
          for (let k = 0; k < op.pun.size; k++) {
            slice.push(storage.punMem.has(start + k) ? storage.punMem.get(start + k) : "?");
          }
          const expected2 = formatByteSlice(slice, punInfo.signed);
          check(
            items2[0] === expected2.text,
            `${where}.value`,
            `punning read of ${op.pun.size} bytes at ${start} yields ${pyRepr(expected2.text)}, not ${pyRepr(items2[0])}`
          );
        }
        return;
      }
      if (kind === "write") {
        const literal = integerLiteral(items2[0]);
        check(literal !== null, `${where}.value`, "a punning write requires an integer value");
        check(
          punInfo !== null && punInfo.holds(literal),
          `${where}.value`,
          `${items2[0]} does not fit in ${op.pun.type}`
        );
        const start = storage.addresses[name];
        const end = start + op.pun.size;
        const written = encodeBytes(literal, op.pun.size);
        for (const v of storage.variables) {
          if (v.address >= end || v.address + v.size <= start) continue;
          if (previous.values[v.name] === null) continue;
          check(
            v.kind === "int",
            `${where}.values.${v.name}`,
            `punning write cannot overwrite non-integer variable ${v.name}`
          );
          const beforeBytes = bytesFromCellValue(previous.values[v.name], v.size);
          const info = v.kind === "int" ? integerSpelled(v.type ?? "", storage.aliases) : null;
          if (beforeBytes && info) {
            const afterBytes = [...beforeBytes];
            for (let k = 0; k < v.size; k++) {
              const addr = v.address + k;
              if (addr >= start && addr < end) afterBytes[k] = written[addr - start];
            }
            const decoded = formatByteSlice(afterBytes, info.signed);
            if (decoded) {
              const expected2 = decoded.poisoned ? decoded.text : decoded.numeric;
              check(
                Object.is(step.values[v.name], expected2),
                `${where}.values.${v.name}`,
                `expected ${pyRepr(expected2)} after punning write, got ${pyRepr(step.values[v.name])}`
              );
            }
          }
        }
      }
      return;
    }
    const cells = storage.cellsOf(name);
    const values = (kind === "write" ? step : previous).values;
    const expected = cells.map((cell) => values[cell]);
    const shown = cells.length === 1 && cells[0] === name ? String(expected[0]) : `{${expected.map(String).join(", ")}}`;
    const when = kind === "write" ? "after the write" : "before the read";
    if (op.indeterminate) {
      check(expected.every((value) => value === UNKNOWN), `${where}.indeterminate`, `${name} holds ${shown} ${when}`);
      return;
    }
    const items = storedItems(op.value, where, storage.punning);
    check(
      items.length === cells.length && items.every((item, i) => {
        const cell = storage.cells[cells[i]];
        if (kind === "read" && storage.punning && expected[i] === UNKNOWN && cell && !cell.floating && item === `0x${"??".repeat(cell.size)}`) {
          return true;
        }
        return showsCell(item, expected[i], cell);
      }),
      `${where}.value`,
      `${name} holds ${shown} ${when}, not ${pyRepr(op.value)}`
    );
  }
  function pastTheEnd(address, storage, values) {
    return Object.entries(storage.sizes).some(([name, size]) => storage.addresses[name] + size === address) && !Object.keys(storage.cells).some((name) => storage.addresses[name] === address && values[name] !== null);
  }
  function checkPointers(step, storage, where) {
    var _a;
    for (const [name, target] of Object.entries(step.targets)) {
      check(((_a = storage.cells[name]) == null ? void 0 : _a.kind) === "ptr", `${where}.targets.${name}`, "only pointers have targets");
      check(
        Object.hasOwn(storage.addresses, target),
        `${where}.targets.${name}`,
        `unknown variable ${pyRepr(target)}`
      );
    }
    for (const [name, cell] of Object.entries(storage.cells)) {
      if (cell.kind !== "ptr") continue;
      const value = step.values[name];
      const target = Object.hasOwn(step.targets, name) ? step.targets[name] : void 0;
      if (target !== void 0 && target !== null) {
        const address = storage.addresses[target];
        check(
          value === address,
          `${where}.targets.${name}`,
          `${name} holds ${pyRepr(value)}, but ${target} is at ${address}`
        );
      } else {
        check(
          typeof value !== "number" || value === 0 || pastTheEnd(value, storage, step.values),
          `${where}.targets.${name}`,
          `${name} holds the address ${value} but points nowhere`
        );
      }
    }
  }
  function refs(step) {
    return step.refs ?? {};
  }
  function checkReferenceOp(op, step, previous, storage, where) {
    const { kind, name, target } = op;
    if (storage.refCells.has(name)) {
      check(kind === "alias", where, "a reference cell is only aliased");
      check(previous.targets[name] === target, where, `${name} does not point to ${target}`);
      const span = checkSpan(op.span, previous.pane, `${where}.span`);
      check(previous.pane.slice(span[0], span[1]) === codeName(name), `${where}.span`, "does not cover the name");
      const replaced = replacement(previous.pane, step.pane, span, where);
      check(replaced === codeName(target), where, `the replacement ${pyRepr(replaced)} is not ${pyRepr(codeName(target))}`);
      return;
    }
    check(storage.references.has(name), `${where}.name`, `unknown reference ${pyRepr(name)}`);
    check(Object.hasOwn(storage.addresses, target), `${where}.target`, `unknown variable ${pyRepr(target)}`);
    if (kind === "alias") {
      check(refs(previous)[name] === target, where, `${name} is not bound to ${target}`);
      const span = checkSpan(op.span, previous.pane, `${where}.span`);
      const [start, end] = span;
      check(previous.pane.slice(start, end) === name, `${where}.span`, "does not cover the name");
      const replaced = replacement(previous.pane, step.pane, span, where);
      check(replaced === codeName(target), where, `the replacement ${pyRepr(replaced)} is not ${pyRepr(target)}`);
      return;
    }
    check(step.pane === previous.pane, where, "a bind does not change the pane");
    check(
      !Object.hasOwn(refs(previous), name) && refs(step)[name] === target,
      where,
      `${name} must become bound to ${target}`
    );
    for (const [key, text] of [
      ["span", codeName(target)],
      ["destination", name]
    ]) {
      const [start, end] = checkSpan(op[key], step.pane, `${where}.${key}`);
      check(step.pane.slice(start, end) === text, `${where}.${key}`, `does not cover ${pyRepr(text)}`);
    }
  }
  const DEREF_ADDR = /^\*\s*(?:\(\s*)?(\d+)(?:\s*\))?$/;
  function unwrapBalancedParens(text) {
    let out = text.trim();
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
  function matchesDereferencedAddress(pane, span, addr) {
    const [start, end] = span;
    const covered = unwrapBalancedParens(pane.slice(start, end));
    const match = DEREF_ADDR.exec(covered);
    if (!match || match[1] !== addr) return false;
    return !/^\d/.test(pane[end] ?? "");
  }
  function checkScaling(scaling, pane, span, where) {
    checkKeys(scaling, where, ["type", "pointers"]);
    check(typeof scaling.type === "string" && /\*$/.test(scaling.type), `${where}.type`, "expected a pointer type");
    check(Array.isArray(scaling.pointers), `${where}.pointers`, "expected a list");
    scaling.pointers.forEach((pointer, k) => {
      const [start, end] = checkSpan(pointer, pane, `${where}.pointers[${k}]`);
      check(/^\d+$/.test(pane.slice(start, end)), `${where}.pointers[${k}]`, "does not cover an address");
      check(
        end <= span[0] || start >= span[1] || start >= span[0] && end <= span[1],
        `${where}.pointers[${k}]`,
        "crosses the rewritten part"
      );
    });
  }
  function checkPunningAccess(pun, storage, where) {
    check(storage.punning, where, "pun is only allowed in a punning trace");
    checkKeys(pun, where, ["type", "size", "via"]);
    check(typeof pun.type === "string" && pun.type.length > 0, `${where}.type`, "expected type spelling");
    natural(pun.size, `${where}.size`, true);
    const info = integerSpelled(pun.type, storage.aliases);
    check(info !== null && info.size === pun.size, where, `${pun.type} is not a ${pun.size}-byte integer type`);
    const ptrCell = typeof pun.via === "string" ? storage.cells[pun.via] : void 0;
    check((ptrCell == null ? void 0 : ptrCell.kind) === "ptr", `${where}.via`, "expected a pointer variable name");
    const ptrMatch = /^(?:const\s+)?(.+?)\s*\*$/.exec(((ptrCell == null ? void 0 : ptrCell.type) ?? "").trim());
    const ptrPointee = ptrMatch && !ptrMatch[1].includes("*") ? integerSpelled(ptrMatch[1].trim(), storage.aliases) : null;
    check(
      ptrPointee !== null && info !== null && ptrPointee.size === info.size && ptrPointee.signed === info.signed,
      where,
      `${pun.via} (${ptrCell == null ? void 0 : ptrCell.type}) does not match punning access type ${pun.type}`
    );
  }
  function unchangedPane(op, step, previous, storage, where) {
    const { kind } = op;
    check(step.pane === previous.pane, where, `a ${kind} does not change the pane`);
    const [start, end] = checkSpan(op.span, step.pane, `${where}.span`);
    const covered = step.pane.slice(start, end);
    check(
      covered === op.value || kind === "print" && whitespaceOutput(covered) === op.value,
      `${where}.span`,
      "does not cover the value"
    );
    if (kind === "write") {
      const destSpan = checkSpan(op.destination, step.pane, `${where}.destination`);
      const destText = step.pane.slice(destSpan[0], destSpan[1]);
      if (Object.hasOwn(op, "pun")) {
        const addr = String(storage.addresses[op.name]);
        check(
          matchesDereferencedAddress(step.pane, destSpan, addr),
          `${where}.destination`,
          `does not cover dereferenced address ${addr}`
        );
      } else {
        check(destText === codeName(op.name), `${where}.destination`, "does not cover the name");
      }
    } else {
      const printed = step.stdout.slice(previous.stdout.length);
      check(
        step.stdout.startsWith(previous.stdout) && printed.startsWith(op.value) && printed.slice(op.value.length).trim() === "",
        where,
        "stdout must grow by the printed value and optional whitespace"
      );
    }
  }
  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => deepEqual(item, b[index]));
    }
    if (isPlainObject$1(a) && isPlainObject$1(b)) {
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
    }
    return false;
  }
  function checkPassTarget(op, step, storage, where, addressError) {
    check(
      typeof op.target === "string" && Object.hasOwn(storage.addresses, op.target),
      `${where}.target`,
      `unknown variable ${pyRepr(op.target)}`
    );
    check(step.targets[op.name] === op.target, `${where}.target`, `does not point to ${op.target}`);
    check(
      step.values[op.name] === storage.addresses[op.target],
      `${where}.value`,
      addressError
    );
  }
  function frameRanges(variables, frame) {
    const ranges = [];
    for (const variable of variables) {
      if ((variable.frame ?? "main") !== frame.id) continue;
      ranges.push([variable.address, variable.address + variable.size, variableKey(variable)]);
    }
    if (frame.base !== void 0) {
      ranges.push([frame.base, frame.base + 16, `bookkeeping of ${frame.id}`]);
    }
    return ranges;
  }
  function checkFrameOverlap(storage, state, frame, where) {
    for (const liveId of state.live) {
      const live = state.byId.get(liveId);
      if (!live) continue;
      for (const [start, end, name] of frameRanges(storage.variables, frame)) {
        for (const [otherStart, otherEnd, otherName] of frameRanges(storage.variables, live)) {
          check(start >= otherEnd || otherStart >= end, where, `${name} and ${otherName} overlap`);
        }
      }
    }
  }
  function checkFrameOperation(op, step, previous, storage, state, where) {
    var _a;
    const { kind } = op;
    const frameId = op.frame;
    if (kind !== "pass") {
      check(
        typeof frameId === "string" && state.byId.has(frameId),
        `${where}.frame`,
        `unknown frame ${pyRepr(frameId)}`
      );
    }
    const frame = kind === "pass" ? void 0 : state.byId.get(frameId);
    if (kind === "alloc") {
      check(state.next < state.frames.length, where, "no frame left to allocate");
      const next = state.frames[state.next];
      check(frameId === next.id, `${where}.frame`, `expected ${pyRepr(next.id)}`);
      check(state.pending === null, where, "the previous frame is not called yet");
      check(step.pane === previous.pane, where, "an alloc does not change the pane");
      checkFrameOverlap(storage, state, frame, where);
      state.live.add(frameId);
      state.pending = frameId;
      state.passed.clear();
      state.next++;
      return;
    }
    if (kind === "pass") {
      check(state.pending !== null, where, "no frame is allocated");
      const pending = state.byId.get(state.pending);
      const variable = storage.variables.find((item) => variableKey(item) === op.name);
      check(
        variable !== void 0 && variable.frame === pending.id && variable.param === true,
        `${where}.name`,
        "is not a parameter of the allocated frame"
      );
      const cells = storage.cellsOf(op.name);
      check(
        cells.every((cell) => !state.passed.has(cell)),
        `${where}.name`,
        `the parameter ${pyRepr(op.name)} is passed once`
      );
      for (const cell of cells) state.passed.add(cell);
      check(step.pane === previous.pane, where, "a pass does not change the pane");
      const span = checkSpan(op.span, step.pane, `${where}.span`);
      check(step.pane.slice(span[0], span[1]) === op.value, `${where}.span`, "does not cover the value");
      if (variable.ref === true) {
        check(Object.hasOwn(op, "target"), `${where}.target`, "a reference parameter passes its target");
        checkPassTarget(op, step, storage, where, `does not hold the address of ${op.target}`);
        check(op.value === codeName(op.target), `${where}.value`, `is not ${pyRepr(codeName(op.target))}`);
        return;
      }
      if (Object.hasOwn(op, "target")) {
        check(variable.kind === "ptr", `${where}.target`, "only a pointer parameter has a target");
        checkPassTarget(op, step, storage, where, `is not the address of ${op.target}`);
      } else {
        check(
          !Object.hasOwn(step.targets, op.name),
          `${where}.target`,
          `${op.name} points to ${step.targets[op.name]}, which the pass does not name`
        );
      }
      checkMemory({ ...op, kind: "write" }, step, previous, storage, where);
      return;
    }
    if (kind === "call") {
      check(state.pending === frameId, where, "does not follow its alloc");
      check(
        storage.paramCells(frameId).every((cell) => state.passed.has(cell)),
        where,
        "not every parameter is passed"
      );
      const span = checkSpan(op.span, previous.pane, `${where}.span`);
      const covered = previous.pane.slice(span[0], span[1]);
      check(
        new RegExp(`^${escapeRegExp(frame.fn)}\\s*\\(`).test(covered) && covered.endsWith(")"),
        `${where}.span`,
        `does not cover ${frame.fn}(…)`
      );
      check(step.pane === "", `${where}.pane`, "a call empties the pane");
      check(step.line === previous.line, `${where}.line`, "a call keeps the line");
      check(step.frame === frameId, `${where}.frame`, `expected ${frameId}`);
      const expected = [
        ...previous.stack ?? [],
        { frame: previous.frame ?? "main", line: previous.line, pane: previous.pane, call: span }
      ];
      check(deepEqual(step.stack ?? [], expected), `${where}.stack`, "must push the caller");
      state.pending = null;
      state.pendingEnter = frameId;
      return;
    }
    if (kind === "enter") {
      check(state.pendingEnter === frameId, where, "enter follows its call");
      check(((_a = previous.op) == null ? void 0 : _a.kind) === "call" && previous.op.frame === frameId, where, "enter follows its call");
      check(
        (step.frame ?? "main") === (previous.frame ?? "main"),
        `${where}.frame`,
        "an enter keeps the frame"
      );
      check(deepEqual(step.stack ?? [], previous.stack ?? []), `${where}.stack`, "an enter keeps the stack");
      check(
        frame.line < step.line && step.line <= frame.end,
        `${where}.line`,
        `not in ${frameId} after its header`
      );
      state.pendingEnter = null;
      return;
    }
    const previousActive = previous.frame ?? "main";
    check(previousActive === frameId, `${where}.frame`, "return does not end the active frame");
    check(frameId !== "main", `${where}.frame`, "main does not return");
    const stack = previous.stack ?? [];
    check(stack.length > 0, `${where}.stack`, "no caller to return to");
    const top = stack[stack.length - 1];
    const hasValue = Object.hasOwn(op, "value");
    if (hasValue) {
      check(typeof op.value === "string" && op.value.length > 0, `${where}.value`, "expected text");
    }
    check(
      previous.pane === (hasValue ? `return ${op.value}` : "return"),
      `${where}.value`,
      "the statement is not a return"
    );
    check((step.frame ?? "main") === top.frame, `${where}.frame`, `expected ${top.frame}`);
    check(step.line === top.line, `${where}.line`, `expected ${top.line}`);
    const before = top.pane.slice(0, top.call[0]);
    const expectedPane = hasValue ? before + separated(before, op.value) + top.pane.slice(top.call[1]) : top.pane;
    check(step.pane === expectedPane, `${where}.pane`, "must resume the caller with the call replaced");
    check(deepEqual(step.stack ?? [], stack.slice(0, -1)), `${where}.stack`, "must pop the caller");
    check(state.live.has(frameId), where, "the returning frame is not live");
    state.live.delete(frameId);
  }
  function checkOperation(op, step, previous, storage, where, state = null) {
    var _a;
    check(
      isPlainObject$1(op) && OPERATIONS.includes(op.kind),
      where,
      `kind must be one of (${OPERATIONS.map(pyRepr).join(", ")})`
    );
    const kind = op.kind;
    const fieldMap = {
      read: ["name", "value", "span"],
      addr: ["name", "value", "span"],
      deref: ["target", "span"],
      eval: ["value", "span"],
      write: ["name", "value", "span", "destination"],
      print: ["value", "span"],
      bind: ["name", "target", "span", "destination"],
      alias: ["name", "target", "span"],
      convert: ["value", "span", "from", "to"],
      clash: ["span", "destination", "from", "to"],
      alloc: ["frame"],
      pass: ["name", "value", "span"],
      call: ["frame", "span"],
      enter: ["frame"],
      return: ["frame"]
    };
    const fields = fieldMap[kind];
    const optional = {
      read: ["compound", "grouped", "pun", "indeterminate"],
      deref: ["via", "pun", "outside"],
      eval: ["scaling"],
      write: ["pun"],
      convert: ["operator"],
      pass: ["target"],
      return: ["value"]
    };
    checkKeys(op, where, [...fields, "kind"], optional[kind] ?? []);
    if (["alloc", "pass", "call", "enter", "return"].includes(kind)) {
      check(state !== null, where, "a frame operation belongs to a frames trace");
      checkFrameOperation(op, step, previous, storage, state, where);
      return;
    }
    if (Object.hasOwn(op, "pun")) {
      checkPunningAccess(op.pun, storage, `${where}.pun`);
    }
    if (Object.hasOwn(op, "operator")) checkSpan(op.operator, previous.pane, `${where}.operator`);
    if (Object.hasOwn(op, "indeterminate")) check(op.indeterminate === true, `${where}.indeterminate`, "expected true");
    if (Object.hasOwn(op, "grouped")) {
      check(
        Object.hasOwn(op, "compound") && typeof op.grouped === "boolean",
        `${where}.grouped`,
        "expected a boolean on a compound read"
      );
    }
    for (const key of fields.filter((k) => ["name", "target", "via", "value", "from", "to"].includes(k))) {
      check(typeof op[key] === "string" && op[key].length > 0, `${where}.${key}`, "expected text");
    }
    if (kind === "bind" || kind === "alias") {
      checkReferenceOp(op, step, previous, storage, where);
      return;
    }
    if (kind === "clash") {
      checkClash(op, step, previous, where);
      return;
    }
    for (const key of ["name", "via"]) {
      if (Object.hasOwn(op, key)) {
        check(
          Object.hasOwn(storage.addresses, op[key]),
          `${where}.${key}`,
          `unknown variable ${pyRepr(op[key])}`
        );
      }
    }
    if (kind === "deref") {
      check(
        Object.hasOwn(storage.addresses, op.target),
        `${where}.target`,
        `unknown variable ${pyRepr(op.target)}`
      );
      if (Object.hasOwn(op, "outside")) check(op.outside === true, `${where}.outside`, "expected true");
      if (!Object.hasOwn(op, "via")) {
        check(!Object.hasOwn(op, "pun"), `${where}.pun`, "a computed address is not punned");
        const span = checkSpan(op.span, previous.pane, `${where}.span`);
        const addr = String(storage.addresses[op.target]);
        check(matchesDereferencedAddress(previous.pane, span, addr), `${where}.span`, `does not cover *${addr}`);
      } else {
        check(typeof op.via === "string" && op.via.length > 0, `${where}.via`, "expected text");
        check(((_a = storage.cells[op.via]) == null ? void 0 : _a.kind) === "ptr", `${where}.via`, "must be a pointer");
        const pointee2 = previous.targets[op.via];
        check(
          pointee2 !== void 0 && (op.target === pointee2 || op.target.startsWith(pointee2 + ".")),
          where,
          `${op.via} does not point to ${op.target}`
        );
      }
      if (Object.hasOwn(op, "pun")) {
        check(op.pun.via === op.via, `${where}.pun.via`, `expected ${op.via}`);
        check(step.pane === previous.pane, where, "a punning deref keeps the dereferenced address in the pane");
        const derefSpan = checkSpan(op.span, previous.pane, `${where}.span`);
        const addr = String(storage.addresses[op.target]);
        check(matchesDereferencedAddress(previous.pane, derefSpan, addr), `${where}.span`, `does not cover *${addr}`);
        return;
      }
    }
    if (Object.hasOwn(op, "compound")) {
      checkCompoundRead(op, step, previous, storage, where);
    } else if (["read", "addr", "deref", "eval", "convert"].includes(kind)) {
      const span = checkSpan(op.span, previous.pane, `${where}.span`);
      const replaced = replacement(previous.pane, step.pane, span, where);
      const expected = kind === "deref" ? [codeName(op.target)] : [op.value, `(${op.value})`];
      check(
        expected.includes(replaced),
        where,
        `the replacement ${pyRepr(replaced)} is not ${expected.map(pyRepr).join(" or ")}`
      );
      if (Object.hasOwn(op, "scaling")) checkScaling(op.scaling, previous.pane, span, `${where}.scaling`);
      if (kind === "convert") {
        check(convertedFrom(previous, span) === op.from, `${where}.from`, "is not the type of the converted value");
        check(
          typedAt(step, [span[0], span[0] + replaced.length]) === op.to,
          `${where}.to`,
          "is not the type of the result"
        );
      }
    } else {
      unchangedPane(op, step, previous, storage, where);
    }
    if (["read", "addr", "write"].includes(kind)) {
      checkMemory(op, step, previous, storage, where);
    }
  }
  function shallowEqualObj(a, b) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
  }
  function checkChanges(step, previous, storage, where) {
    const op = step.op || {};
    let written = new Set(op.kind === "write" ? storage.cellsOf(op.name) : []);
    if (op.kind === "write" && Object.hasOwn(op, "pun")) {
      const start = storage.addresses[op.name];
      const end = start + op.pun.size;
      for (const v of storage.variables) {
        if (v.kind === "int" && previous.values[v.name] !== null && v.address < end && v.address + v.size > start) {
          for (const cell of storage.cellsOf(v.name)) written.add(cell);
        }
      }
    }
    if (op.kind === "alloc" || op.kind === "enter") {
      const cells = op.kind === "alloc" ? storage.paramCells(op.frame) : storage.localCells(op.frame);
      const reason = op.kind === "alloc" ? 'an allocated frame’s parameters go from null to "?"' : 'a called frame’s locals go from null to "?"';
      for (const cell of cells) {
        check(previous.values[cell] === null && step.values[cell] === UNKNOWN, `${where}.values.${cell}`, reason);
      }
      written = new Set(cells);
    } else if (op.kind === "pass") {
      written = new Set(storage.cellsOf(op.name));
    } else if (op.kind === "return") {
      const cells = storage.frameCells(op.frame);
      written = new Set(cells);
      for (const cell of cells) {
        check(
          step.values[cell] === null,
          `${where}.values.${cell}`,
          "a returning frame’s cells become null"
        );
        check(
          !Object.hasOwn(step.targets, cell),
          `${where}.targets.${cell}`,
          "a returning frame’s targets are removed"
        );
      }
    }
    let declarable = null;
    const declares = (name) => {
      declarable ?? (declarable = new Set(storage.frameCells(step.frame ?? "main")));
      return declarable.has(name);
    };
    for (const [name, value] of Object.entries(step.values)) {
      const old = previous.values[name];
      check(
        Object.is(value, old) || written.has(name) || !step.op && old === null && value === UNKNOWN && declares(name),
        `${where}.values.${name}`,
        'only a write, or a declaration ("?"), changes a value'
      );
    }
    const targetNames = /* @__PURE__ */ new Set([...Object.keys(step.targets), ...Object.keys(previous.targets)]);
    for (const name of targetNames) {
      const target = step.targets[name];
      const materialized = previous.targets[name] === void 0 && target !== void 0 && step.values[name] === previous.values[name] && storage.cellsOf(target).every((cell) => previous.values[cell] === null && step.values[cell] !== null);
      check(
        target === previous.targets[name] || written.has(name) || materialized,
        `${where}.targets.${name}`,
        "only a write changes where a pointer points"
      );
    }
    check(
      step.stdout === previous.stdout || op.kind === "print",
      `${where}.stdout`,
      "only a print changes the output"
    );
    const bound = op.kind === "bind" ? { [op.name]: op.target } : {};
    check(
      shallowEqualObj(refs(step), { ...refs(previous), ...bound }),
      `${where}.refs`,
      "only a bind changes what a reference is bound to, and only once"
    );
  }
  function roundUp(value, alignment) {
    return Math.ceil(value / alignment) * alignment;
  }
  function checkLayout(trace) {
    checkKeys(trace, "layout", ["format", "kind", "records"]);
    check(trace.format === FORMAT, "layout.format", `expected ${FORMAT}`);
    const records = trace.records;
    check(Array.isArray(records) && records.length > 0, "layout.records", "expected nonempty list");
    const names = /* @__PURE__ */ new Set();
    for (const record of records) {
      checkKeys(record, "record", ["name", "size", "alignment", "fields"]);
      const { name } = record;
      check(typeof name === "string" && IDENTIFIER.test(name), "record", "invalid name");
      check(!names.has(name), "record", "duplicate name");
      names.add(name);
      natural(record.size, `${name}.size`, true);
      natural(record.alignment, `${name}.alignment`, true);
      const align = record.alignment;
      check([1, 4, 8].includes(align), name, "invalid alignment");
      const fields = record.fields;
      check(Array.isArray(fields) && fields.length > 0, name, "expected nonempty fields");
      const seen = /* @__PURE__ */ new Set();
      let end = 0;
      for (const item of fields) {
        checkKeys(item, name, ["name", "offset", "size", "kind", "type"], ["alignment", "count"]);
        check(typeof item.name === "string" && IDENTIFIER.test(item.name), name, "invalid field name");
        check(!seen.has(item.name), name, "duplicate field");
        seen.add(item.name);
        check(typeof item.type === "string" && item.type.length > 0, name, "invalid field type");
        check(SCALAR_KINDS.includes(item.kind), name, "invalid field kind");
        natural(item.offset, `${name}.offset`);
        natural(item.size, `${name}.size`, true);
        const { size } = item;
        const hasAlign = Object.hasOwn(item, "alignment");
        const hasCount = Object.hasOwn(item, "count");
        check(hasAlign === hasCount, name, "array layout fields must specify both alignment and count");
        let fieldAlign = size;
        if (hasCount) {
          natural(item.count, `${name}.count`, true);
          check(item.count <= 64, name, "unsupported array field length");
          natural(item.alignment, `${name}.alignment`, true);
          check(
            [1, 4, 8].includes(item.alignment) && (item.kind !== "ptr" || item.alignment === 8),
            name,
            "unsupported field alignment"
          );
          check(size === item.alignment * item.count, name, "array field size must equal alignment * count");
          fieldAlign = item.alignment;
        } else {
          check([1, 4, 8].includes(size) && (item.kind !== "ptr" || size === 8), name, "unsupported field size");
        }
        const expectedOffset = roundUp(end, fieldAlign);
        check(
          item.offset === expectedOffset,
          name,
          `field ${item.name} must start at offset ${expectedOffset}`
        );
        end = item.offset + size;
      }
      const widest = Math.max(...fields.map((item) => item.alignment ?? item.size));
      check(align === widest, name, `alignment must be ${widest}, the widest field`);
      const expectedSize = roundUp(end, align);
      check(
        record.size === expectedSize,
        name,
        `size must be ${expectedSize}, the last field end rounded to alignment`
      );
    }
  }
  function checkDecoy(trace) {
    checkKeys(trace, "decoy", ["format", "kind", "diagnostic"], ["reason"]);
    check(trace.format === FORMAT, "decoy.format", `expected ${FORMAT}`);
    if (trace.reason !== void 0) {
      check(
        trace.reason === "ill-formed" || trace.reason === "unsupported",
        "decoy.reason",
        "expected 'ill-formed' or 'unsupported'"
      );
    }
    check(
      typeof trace.diagnostic === "string" && trace.diagnostic.trim().length > 0,
      "decoy.diagnostic",
      "expected nonempty string"
    );
  }
  function validate(trace) {
    var _a, _b, _c;
    if (isPlainObject$1(trace) && trace.kind === "layout") {
      checkLayout(trace);
      return;
    }
    if (isPlainObject$1(trace) && trace.kind === "decoy") {
      checkDecoy(trace);
      return;
    }
    checkKeys(
      trace,
      "trace",
      ["format", "source", "variables", "steps"],
      ["title", "spans", "types", "bits", "punning", "integers", "references", "frames"]
    );
    check(trace.format === FORMAT, "trace.format", `expected ${FORMAT}`);
    const { source } = trace;
    check(
      Array.isArray(source) && source.length > 0 && source.every((line) => typeof line === "string"),
      "trace.source",
      "expected nonempty list of lines"
    );
    if (Object.hasOwn(trace, "title")) {
      check(typeof trace.title === "string", "trace.title", "expected text");
    }
    if (Object.hasOwn(trace, "spans")) {
      check(
        Array.isArray(trace.spans) && trace.spans.length === source.length,
        "trace.spans",
        "expected one entry per source line"
      );
      for (let index = 0; index < trace.spans.length; index++) {
        const span = trace.spans[index];
        if (span !== null) {
          checkSpan(span, source[index], `trace.spans[${index}]`);
        }
      }
    }
    if (Object.hasOwn(trace, "types")) {
      check(
        isPlainObject$1(trace.types) && Object.keys(trace.types).length > 0 && Object.entries(trace.types).every(
          ([k, v]) => typeof k === "string" && typeof v === "string" && v.length > 0
        ),
        "trace.types",
        "expected struct names mapped to their definitions"
      );
    }
    const frames = Object.hasOwn(trace, "frames") ? checkFrames(trace.frames, source) : null;
    const framesById = frames ? new Map(frames.map((frame) => [frame.id, frame])) : null;
    if (frames) {
      check(
        !Object.hasOwn(trace, "references"),
        "trace.references",
        "references are not allowed with frames"
      );
      check(trace.bits !== true, "trace.bits", "bits are not allowed with frames");
      check(trace.punning !== true, "trace.punning", "punning is not allowed with frames");
    }
    const variables = trace.variables;
    const cells = checkVariables(variables, "trace.variables", framesById);
    const aliases = trace.integers ?? {};
    const isPunning = trace.punning === true;
    if (Object.hasOwn(trace, "integers")) {
      check(
        (trace.bits === true || isPunning) && isPlainObject$1(aliases) && Object.values(aliases).every((name) => typeof name === "string" && Object.hasOwn(INTEGERS, name)),
        "trace.integers",
        "expected builtin integer types by alias, in a bits or punning trace"
      );
    }
    if (Object.hasOwn(trace, "bits")) {
      check(trace.bits === true, "trace.bits", "expected true");
      check(
        !Object.hasOwn(trace, "references") && variables.every((v) => {
          var _a2;
          return v.kind === "int" && !v.floating && ((_a2 = integerSpelled(v.type ?? "", aliases)) == null ? void 0 : _a2.size) === v.size;
        }),
        "trace.bits",
        "expected only integer variables, each with its type"
      );
    }
    if (Object.hasOwn(trace, "punning")) {
      check(trace.punning === true, "trace.punning", "expected true");
      check(!Object.hasOwn(trace, "bits"), "trace.punning", "bits and punning cannot be combined");
      check(
        !Object.hasOwn(trace, "references") && variables.every(
          (v) => {
            var _a2;
            return v.kind === "int" && !v.floating && ((_a2 = integerSpelled(v.type ?? "", aliases)) == null ? void 0 : _a2.size) === v.size || v.kind === "ptr" && typeof v.type === "string" && v.type.length > 0;
          }
        ),
        "trace.punning",
        "expected only typed integer and pointer variables"
      );
    }
    const references = Object.hasOwn(trace, "references") ? checkReferences(trace.references, variables, "trace.references") : /* @__PURE__ */ new Set();
    const refCells = new Set(
      frames ? variables.filter((v) => v.ref === true).map((v) => variableKey(v)) : []
    );
    const storage = {
      variables,
      cells,
      addresses: addresses(variables),
      sizes: sizes(variables),
      references,
      refCells,
      frames: framesById,
      punning: isPunning,
      aliases,
      punMem: isPunning ? /* @__PURE__ */ new Map() : null,
      cellsOf(name) {
        return cellsOf(variables, name);
      },
      frameCells(frame) {
        return frameCells(variables, frame);
      },
      paramCells(frame) {
        return paramCells(variables, frame);
      },
      localCells(frame) {
        return localCells(variables, frame);
      }
    };
    const state = frames ? {
      frames,
      byId: framesById,
      live: /* @__PURE__ */ new Set(["main"]),
      pending: null,
      pendingEnter: null,
      passed: /* @__PURE__ */ new Set(),
      next: 1
    } : null;
    const { steps } = trace;
    check(Array.isArray(steps) && steps.length > 0, "trace.steps", "expected a nonempty list");
    const sortedCellNames = Object.keys(cells).sort();
    let previous = null;
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      const where = `trace.steps[${index}]`;
      const optional = ["expr", "refs", "types"];
      if (frames) optional.push("frame", "stack");
      checkKeys(
        step,
        where,
        ["line", "pane", "values", "targets", "stdout", "hold", "op"],
        optional
      );
      check(
        Number.isInteger(step.line) && typeof step.line === "number" && 0 <= step.line && step.line < source.length,
        `${where}.line`,
        "not a source line"
      );
      check(typeof step.pane === "string", `${where}.pane`, "expected text");
      let activeId = "main";
      if (frames) {
        if (Object.hasOwn(step, "frame")) {
          check(
            typeof step.frame === "string" && step.frame !== "main" && state.byId.has(step.frame),
            `${where}.frame`,
            "must name a call frame"
          );
          activeId = step.frame;
        }
        if (Object.hasOwn(step, "stack")) {
          check(
            Array.isArray(step.stack) && step.stack.length > 0,
            `${where}.stack`,
            "expected a nonempty list"
          );
          for (let depth = 0; depth < step.stack.length; depth++) {
            const item = step.stack[depth];
            const at = `${where}.stack[${depth}]`;
            checkKeys(item, at, ["frame", "line", "pane", "call"]);
            check(
              typeof item.frame === "string" && state.byId.has(item.frame),
              `${at}.frame`,
              `unknown frame ${pyRepr(item.frame)}`
            );
            check(
              Number.isInteger(item.line) && typeof item.line === "number" && 0 <= item.line && item.line < source.length,
              `${at}.line`,
              "not a source line"
            );
            check(typeof item.pane === "string", `${at}.pane`, "expected text");
            checkSpan(item.call, item.pane, `${at}.call`);
          }
        }
      }
      const activeFrame = frames ? state.byId.get(activeId) : null;
      const lineFrame = frames ? ((_a = step.op) == null ? void 0 : _a.kind) === "call" && previous !== null ? state.byId.get(previous.frame ?? "main") : activeFrame : null;
      if (frames) {
        check(
          lineFrame.line <= step.line && step.line <= lineFrame.end,
          `${where}.line`,
          `not in ${lineFrame.id} between its header and closing brace`
        );
        if (step.line === lineFrame.end) {
          const implicit = lineFrame.id === "main" ? "return 0" : "return";
          check(step.pane === implicit, `${where}.pane`, `the implicit return is ${pyRepr(implicit)}`);
          check(
            step.op === null || step.op.kind === "enter",
            `${where}.op`,
            "only an enter may step onto the implicit return"
          );
        }
      }
      if (step.expr !== void 0 && step.expr !== null) {
        checkSpan(step.expr, step.pane, `${where}.expr`, true);
      }
      if (Object.hasOwn(step, "types")) {
        checkTypes(step, `${where}.types`);
      }
      check(
        isPlainObject$1(step.values) && arraysEqual(Object.keys(step.values).sort(), sortedCellNames),
        `${where}.values`,
        `expected exactly ${pyListRepr(sortedCellNames)}`
      );
      for (const [name, value] of Object.entries(step.values)) {
        checkValue(value, storage.cells[name], aliases, `${where}.values.${name}`, isPunning);
      }
      check(isPlainObject$1(step.targets), `${where}.targets`, "expected an object");
      checkPointers(step, storage, where);
      check(typeof step.stdout === "string", `${where}.stdout`, "expected text");
      check(
        typeof step.hold === "number" && !Number.isNaN(step.hold) && step.hold >= 0,
        `${where}.hold`,
        "expected seconds"
      );
      const stepRefs = refs(step);
      check(
        isPlainObject$1(stepRefs) && Object.entries(stepRefs).every(
          ([name, target]) => references.has(name) && Object.hasOwn(storage.addresses, target)
        ),
        `${where}.refs`,
        "expected references mapped to variables"
      );
      if (previous === null) {
        if (frames) {
          check(!Object.hasOwn(step, "frame"), `${where}.frame`, "the trace starts in main");
          check(!Object.hasOwn(step, "stack"), `${where}.stack`, "the trace starts with an empty stack");
        }
        check(
          step.op === null && Object.keys(stepRefs).length === 0,
          `${where}.op`,
          "the first step has no operation and no bound reference"
        );
      } else {
        const wasPending = frames ? state.pending !== null : false;
        const wasEntering = frames ? state.pendingEnter !== null : false;
        if (step.op !== null) {
          checkOperation(step.op, step, previous, storage, `${where}.op`, state);
        }
        if (frames) {
          const kind = (_b = step.op) == null ? void 0 : _b.kind;
          if (wasEntering) {
            check(kind === "enter", `${where}.op`, "enter follows its call");
          } else if (wasPending) {
            check(
              kind === "pass" || kind === "call",
              `${where}.op`,
              "call follows the last pass"
            );
          }
          if (kind !== "call" && kind !== "return") {
            check(
              (step.frame ?? "main") === (previous.frame ?? "main"),
              `${where}.frame`,
              `a ${kind ?? "statement"} does not change the frame`
            );
            check(
              deepEqual(step.stack ?? [], previous.stack ?? []),
              `${where}.stack`,
              `a ${kind ?? "statement"} does not change the stack`
            );
          }
        }
        checkChanges(step, previous, storage, where);
      }
      if (trace.bits) {
        checkBitsStep(step, previous, aliases, where);
      }
      updatePunningMem(step, previous, storage);
      check(
        index === steps.length - 1 || ((_c = step.op) == null ? void 0 : _c.kind) !== "clash",
        `${where}.op`,
        "nothing runs after a statement that does not compile"
      );
      previous = step;
    }
    if (frames) {
      check(state.next === frames.length, "trace.frames", "not every frame is allocated");
      check(state.pending === null, "trace.frames", "the last allocated frame is not called");
      check(state.pendingEnter === null, "trace.steps", "the last called frame is not entered");
      check(
        state.live.size === 1 && state.live.has("main"),
        "trace.steps",
        "the trace ends with a live call frame"
      );
      check(
        (previous.frame ?? "main") === "main" && (previous.stack ?? []).length === 0,
        "trace.steps",
        "the trace ends in main with an empty stack"
      );
    }
  }
  function checkBitsStep(step, previous, aliases, where) {
    check(
      (step.types ?? []).every((part) => integerSpelled(part.type, aliases) !== null),
      `${where}.types`,
      "expected integer types in a bits trace"
    );
    const { op } = step;
    if ((op == null ? void 0 : op.kind) !== "convert") return;
    const from = integerSpelled(op.from, aliases);
    const to = integerSpelled(op.to, aliases);
    const value = integerLiteral(op.value);
    check(
      from !== null && to !== null && value !== null,
      `${where}.op`,
      "expected an integer value converted between integer types in a bits trace"
    );
    const operand = previous && convertOperand(previous, op);
    check(
      operand !== null && from.holds(operand) && to.wrap(operand) === value,
      `${where}.op.value`,
      "the conversion must preserve the retained bits"
    );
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
  function separated(before, text) {
    const sign = before.at(-1);
    return (sign === "-" || sign === "+") && text.startsWith(sign) ? `(${text})` : text;
  }
  function traceLayout(source, frontend) {
    const file = new SourceFile(source, frontend, { ignoreExpansions: true });
    const [ast] = file.ast(frontend);
    const records = layoutsFromFrontend(ast, file.program, frontend, { layoutOnly: true });
    if (Object.keys(records).length === 0) {
      throw new Unsupported("layout requires at least one plain struct definition");
    }
    const result = {
      format: FORMAT,
      kind: "layout",
      records: Object.values(records).map((record) => ({
        name: record.name,
        size: record.size,
        alignment: record.alignment,
        fields: record.fields
      }))
    };
    validate(result);
    return result;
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
  const FLAG_NAMES = Object.keys(FLAGS);
  FLAG_NAMES.filter(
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
  function enabledFlags(flags) {
    return FLAG_NAMES.filter((flag) => flags[flag]);
  }
  function parseSettings(template, flags) {
    const chosen = template ?? DEFAULT_TEMPLATE;
    if (!isTemplate(chosen)) {
      throw new Unsupported(`unknown template '${chosen}'`);
    }
    const parsed = {};
    for (const flag of flags) {
      if (!isFlag(flag)) {
        throw new Unsupported(`unknown flag '${flag}'`);
      }
      if (!takesFlag(chosen, flag)) {
        throw new Unsupported(`the ${chosen} template does not take '${flag}'`);
      }
      parsed[flag] = true;
    }
    if (parsed.unsupported && !parsed.decoy) {
      throw new Unsupported("unsupported requires decoy");
    }
    if (parsed.decoy && Object.keys(parsed).some((flag) => flag !== "decoy" && flag !== "unsupported")) {
      throw new Unsupported("decoy cannot be combined with other flags");
    }
    return { template: chosen, flags: parsed };
  }
  function checkSettings(settings) {
    return parseSettings(settings.template, enabledFlags(settings.flags));
  }
  const DIFFERENCE_TYPE = "ptrdiff_t";
  const ELEMENT = /^(.*)\.\[(\d+)\]$/;
  function positionOf(target, ahead, count) {
    const match = ELEMENT.exec(target);
    if (!match) return { owner: target, index: ahead, count: 1, element: false };
    const owner = match[1];
    return { owner, index: Number(match[2]) + ahead, count: count(owner), element: true };
  }
  function moved(at, n, spelled) {
    const index = at.index + n;
    if (index < 0 || index > at.count) {
      throw new Unsupported(`pointer arithmetic that leaves ${spelled} is undefined`);
    }
    const last = Math.min(index, at.count - 1);
    return {
      target: at.element ? `${at.owner}.${elementLabel(last)}` : at.owner,
      ahead: index - last
    };
  }
  function distance(a, b) {
    if (a.owner !== b.owner) {
      throw new Unsupported("subtracting pointers into different objects is undefined");
    }
    return a.index - b.index;
  }
  function addressOf(target, ahead, addresses2, sizes2) {
    if (!ahead) return addresses2[target];
    const size = sizes2[target];
    if (size === void 0) {
      throw new Error(`missing storage size for ${target}`);
    }
    return addresses2[target] + ahead * size;
  }
  function pointedCell(target, ahead, addresses2, sizes2, cells) {
    if (!ahead) return target;
    const address = addressOf(target, ahead, addresses2, sizes2);
    const stride = sizes2[target];
    const live = (name) => Object.hasOwn(cells, name) || Object.keys(cells).some((k) => k.startsWith(name + "."));
    const sized = Object.keys(sizes2).find((name) => addresses2[name] === address && sizes2[name] === stride && live(name));
    return sized ?? Object.keys(cells).find((name) => addresses2[name] === address) ?? null;
  }
  const shifted = ([s, e], at, by) => s >= at ? [s + by, e + by] : [s, e];
  function sumSteps(text, offset, pointer, o) {
    const n = text.slice(...offset);
    const before = text.slice(0, offset[0]);
    const after = text.slice(offset[1]);
    const opened = `(${n} × sizeof(${o.pointee}))`;
    const scaled = `(${n} × ${o.size})`;
    const bytes = o.bytes < 0 && /[+-]$/.test(before.trimEnd()) ? `(${o.bytes})` : String(o.bytes);
    const at = (written) => shifted(pointer, offset[1], written.length - n.length);
    const typed = (span) => [{ span, type: o.type }];
    const sizeAt = offset[0] + `(${n} × `.length;
    return [
      { text: before + opened + after, span: offset, value: opened, pointers: [pointer], typed: typed(at(opened)) },
      {
        text: before + scaled + after,
        span: [sizeAt, sizeAt + `sizeof(${o.pointee})`.length],
        value: String(o.size),
        pointers: [at(opened)],
        typed: typed(at(scaled))
      },
      {
        text: before + bytes + after,
        span: [offset[0], offset[0] + scaled.length],
        value: bytes,
        pointers: [at(scaled)],
        typed: typed(at(bytes))
      },
      {
        text: o.result,
        span: [0, (before + bytes + after).length],
        value: o.result,
        pointers: [at(bytes)],
        typed: []
      }
    ];
  }
  function differenceSteps(text, left, right, o) {
    const opened = `(${text}) / sizeof(${o.pointee})`;
    const sized = `(${text}) / ${o.size}`;
    const bytes = String(o.bytes);
    const divided = `${bytes} / ${o.size}`;
    const inside = [shifted(left, 0, 1), shifted(right, 0, 1)];
    const typed = inside.map((span) => ({ span, type: o.type }));
    const sizeAt = `(${text}) / `.length;
    return [
      { text: opened, span: [0, text.length], value: opened, pointers: [left, right], typed },
      {
        text: sized,
        span: [sizeAt, sizeAt + `sizeof(${o.pointee})`.length],
        value: String(o.size),
        pointers: inside,
        typed
      },
      {
        text: divided,
        span: [0, text.length + 2],
        value: bytes,
        pointers: inside,
        typed: [{ span: [0, bytes.length], type: DIFFERENCE_TYPE }]
      },
      { text: o.result, span: [0, divided.length], value: o.result, pointers: [], typed: [] }
    ];
  }
  function numberSpelling(value, type) {
    if (type === "float" || type === "double") {
      if (Object.is(value, -0)) return "-0.0";
      const text = String(value);
      return /[.e]/.test(text) ? text : text + ".0";
    }
    return BigInt(value).toString() + (type.startsWith("unsigned ") ? "ULL" : "LL");
  }
  function numberOperand(value, type) {
    return `static_cast<${type}>(${numberSpelling(value, type)})`;
  }
  function constant(node) {
    if (node.kind === "ConstantExpr" && node.value !== void 0) return node.value;
    for (const child of node.inner ?? []) {
      const found = constant(child);
      if (found !== void 0) return found;
    }
    return void 0;
  }
  function enumValue(nodes, name) {
    var _a;
    for (const node of nodes) {
      if (node.kind !== "EnumDecl" || node.name !== name) continue;
      const declaration = (_a = node.inner) == null ? void 0 : _a.find((child) => child.kind === "EnumConstantDecl");
      const value = declaration && constant(declaration);
      if (value !== void 0 && /^-?\d+$/.test(value)) return BigInt(value);
    }
    throw new Unsupported("Clang did not return the requested constant value");
  }
  function drawnInteger(value) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) && value !== 2n ** 53n && value !== -(2n ** 53n)) {
      throw new Unsupported("integers beyond 2^53 are not drawn exactly");
    }
    return number;
  }
  class ClangNumbers {
    constructor(frontend) {
      __publicField(this, "values", /* @__PURE__ */ new Map());
      __publicField(this, "frontend");
      this.frontend = frontend;
    }
    evaluate(expression, type, diagnostic) {
      const key = type + ":" + expression;
      const previous = this.values.get(key);
      if (previous !== void 0) return previous;
      const bitsType = type === "float" ? "unsigned int" : type === "double" ? "unsigned long long" : null;
      const initializer = bitsType ? `__builtin_bit_cast(${bitsType}, static_cast<${type}>(${expression}))` : `static_cast<${type}>(${expression})`;
      const program = `enum __course_number : ${bitsType ?? type} { __course_value = ${initializer} };
`;
      let raw;
      try {
        raw = enumValue(this.frontend.astDump(program, "__course_number"), "__course_number");
      } catch (error) {
        if (error instanceof IllFormed && diagnostic) throw new Unsupported(diagnostic + " (" + error.message + ")");
        throw error;
      }
      let number;
      if (type === "float") {
        const buffer = new DataView(new ArrayBuffer(4));
        buffer.setUint32(0, Number(raw));
        number = buffer.getFloat32(0);
      } else if (type === "double") {
        const buffer = new DataView(new ArrayBuffer(8));
        buffer.setBigUint64(0, raw);
        number = buffer.getFloat64(0);
      } else {
        number = drawnInteger(raw);
      }
      if (!Number.isFinite(number)) throw new Unsupported(diagnostic ?? "non-finite floating-point value");
      this.values.set(key, number);
      return number;
    }
  }
  const CHECKS = `
template<class T, class U> constexpr bool __course_equal(T actual, U expected) {
  if constexpr (__is_same(T, float))
    return __builtin_bit_cast(unsigned, actual) ==
           __builtin_bit_cast(unsigned, static_cast<float>(expected));
  else if constexpr (__is_same(T, double))
    return __builtin_bit_cast(unsigned long long, actual) ==
           __builtin_bit_cast(unsigned long long, static_cast<double>(expected));
  else
    return actual == static_cast<T>(expected);
}
template<class T, class U> constexpr bool __course_points_to(T* actual, U* expected) {
  return static_cast<const U*>(static_cast<const void*>(actual)) == expected;
}
`;
  function verifyReplay(frontend, preamble, steps) {
    const chunks = [preamble, CHECKS, "constexpr int __course_replay() {\n"];
    for (const [index, step] of steps.entries()) {
      if (step.global) continue;
      if (step.opensStd) chunks.push("using namespace std;\n");
      if (step.source) chunks.push(step.source, "\n");
      if (step.checks.length) {
        chunks.push(`if (!(${step.checks.join(" && ")})) return ${index + 1};
`);
      }
    }
    chunks.push(
      "return 0;\n}\n",
      "enum __course_checkpoint : int { __course_result = __course_replay() };\n"
    );
    let result;
    try {
      result = enumValue(frontend.astDump(chunks.join(""), "__course_checkpoint", "c++2c"), "__course_checkpoint");
    } catch (error) {
      if (error instanceof IllFormed) throw new Unsupported("Clang could not evaluate the trace: " + error.message);
      throw error;
    }
    if (result !== 0n) throw new Unsupported(`compiler verification failed after statement ${result}`);
  }
  const POINTER = /^(.*?)\s*\*\s*(const)?$/;
  const NAMED = /^(?:const )?(?:std::)?\w[\w ]*(?: \*+)?$/;
  function unqualified(spelling) {
    return POINTER.test(spelling) ? spelling.replace(/\s*const$/, "") : spelling.replace(/^const /, "").replace(/ const$/, "");
  }
  function qualifiedLike(spelling, like) {
    if (unqualified(like) === like) return spelling;
    return POINTER.test(spelling) ? `${spelling}const` : `const ${spelling}`;
  }
  function pointerTo(spelling) {
    return POINTER.test(spelling) ? `${spelling}*` : `${spelling} *`;
  }
  function pointee(spelling) {
    var _a;
    return ((_a = POINTER.exec(spelling)) == null ? void 0 : _a[1]) ?? null;
  }
  function cArray(spelling) {
    const match = /^(.*?) ?\[(\d+)\]$/.exec(spelling);
    return match && { element: match[1], count: Number(match[2]) };
  }
  function elementOf(spelling) {
    const bare = unqualified(spelling);
    const array = stdArrayType(bare) ?? cArray(bare);
    return array && qualifiedLike(array.element, spelling);
  }
  function writtenElement(written) {
    const opening = /^(?:std::)?array</.exec(unqualified(written));
    if (!opening) return null;
    const rest = unqualified(written).slice(opening[0].length);
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "," && depth === 0) return rest.slice(0, i);
      depth += rest[i] === "<" ? 1 : rest[i] === ">" ? -1 : 0;
    }
    return null;
  }
  function childrenOf(node) {
    return [...node.inner ?? [], ...node.array_filler ?? []].filter(Boolean);
  }
  class TypeSpeller {
    constructor(file) {
      __publicField(this, "file");
      /** The spelling of each declaration's type, by its AST id. */
      __publicField(this, "declared", /* @__PURE__ */ new Map());
      /** The integer types behind aliases that arrays are declared with, by bare spelling. */
      __publicField(this, "aliases", {});
      this.file = file;
    }
    /**
     * Spells the type of `node` and of all it contains, and returns its own. A conversion or a
     * brace list has no spelling itself: it takes that of `target`, the storage it is for. One with
     * a `deduced` type takes its element's from its values.
     */
    spell(node, target = null, deduced = false) {
      const spelling = this.spelled(node, target, deduced);
      if (node.type) node.type = { ...node.type, spelling };
      return spelling;
    }
    spelled(node, target, deduced) {
      var _a, _b, _c, _d;
      const children = childrenOf(node);
      const [first, second] = children;
      switch (node.kind) {
        case "VarDecl":
          return this.declaration(node);
        case "DeclRefExpr": {
          const declared = this.declared.get(((_a = node.referencedDecl) == null ? void 0 : _a.id) ?? "");
          return this.fitting(node, declared == null ? void 0 : declared.replace(/\s*&+$/, ""));
        }
        case "ParenExpr":
        case "ExprWithCleanups":
        case "MaterializeTemporaryExpr":
        case "CXXConstructExpr":
          if (children.length !== 1) break;
          return this.fitting(node, this.spell(first, target, deduced), target);
        case "ImplicitCastExpr":
          return this.cast(node, first, target, deduced);
        case "CXXFunctionalCastExpr": {
          if (!first) break;
          const infers = this.deduces(bounds(node)[0], bounds(first)[0]);
          const own = this.own(node);
          const inner = this.spell(first, infers ? null : own, infers);
          return infers ? this.fitting(node, inner) : own;
        }
        case "InitListExpr":
          return this.list(node, target, deduced);
        case "UnaryOperator": {
          const operand = this.spell(first);
          if (node.opcode === "&") return this.fitting(node, pointerTo(operand));
          return this.fitting(node, node.opcode === "*" ? pointee(operand) : operand);
        }
        case "BinaryOperator":
          return node.opcode === "=" ? this.assignment(node, first, second) : this.operation(node, first, second);
        case "CompoundAssignOperator": {
          const left = this.assignment(node, first, second);
          const operands = [left, second.type.spelling];
          for (const type of [node.computeLHSType, node.computeResultType]) {
            if (type) type.spelling = this.fitting({ type }, ...operands);
          }
          return left;
        }
        case "ArraySubscriptExpr": {
          const [base] = children.map((child) => pointee(this.spell(child))).filter(Boolean);
          return this.fitting(node, base);
        }
        case "CXXOperatorCallExpr": {
          const [callee, object, argument] = children;
          this.spell(callee);
          if (operatorName(node) === "operator=" && argument) return this.assignment(node, object, argument);
          const operands = children.slice(1).map((child) => this.spell(child));
          return this.fitting(node, operatorName(node) === "operator[]" ? elementOf(operands[0]) : null);
        }
        case "CXXMemberCallExpr": {
          children.forEach((child) => this.spell(child));
          const object = first.name === "data" ? (_d = (_c = (_b = first.inner) == null ? void 0 : _b[0]) == null ? void 0 : _c.type) == null ? void 0 : _d.spelling : void 0;
          const array = object && first.isArrow ? pointee(object) : object;
          const element = array ? elementOf(array) : null;
          return this.fitting(node, element && pointerTo(element));
        }
      }
      children.forEach((child) => this.spell(child));
      return this.own(node);
    }
    declaration(node) {
      var _a;
      const name = (_a = node.loc) == null ? void 0 : _a.offset;
      const infers = name !== void 0 && this.deduces(bounds(node)[0], name);
      const own = this.own(node);
      const [initializer] = childrenOf(node);
      const value = initializer ? this.spell(initializer, infers ? null : own, infers) : null;
      const spelling = infers ? this.fitting(node, value) : own;
      if (node.id) this.declared.set(node.id, spelling);
      return spelling;
    }
    cast(node, operand, target, deduced) {
      switch (node.castKind) {
        case "LValueToRValue":
        case "NoOp":
          return this.fitting(node, this.spell(operand, target, deduced));
        case "ArrayToPointerDecay": {
          const element = elementOf(this.spell(operand));
          return this.fitting(node, element && pointerTo(element));
        }
      }
      this.spell(operand);
      return this.fitting(node, target);
    }
    list(node, target, deduced) {
      var _a;
      let spelling = this.fitting(node, target);
      const items = childrenOf(node);
      const element = elementOf(spelling);
      const array = stdArrayType(canonicalType(node));
      const storage = array && items.length === 1 && items[0].kind === "InitListExpr" && this.resolved(canonicalType(items[0])) === `${this.resolved(array.element)}[${array.count}]`;
      if (storage) {
        const inner = this.spell(items[0], deduced ? null : `${element}[${array.count}]`, deduced);
        if (deduced) spelling = this.fitting(node, `std::array<${elementOf(inner)}, ${array.count}>`);
        return spelling;
      }
      const spelled = items.map((item) => this.spell(item, deduced ? null : element, deduced));
      const values = new Set(spelled.map(unqualified));
      const count = (_a = cArray(canonicalType(node))) == null ? void 0 : _a.count;
      return deduced && count !== void 0 && values.size === 1 ? this.fitting(node, `${[...values][0]}[${count}]`) : spelling;
    }
    assignment(node, left, right) {
      const spelling = this.spell(left);
      this.spell(right, spelling);
      return this.fitting(node, spelling);
    }
    /** An operation converts its operands to one type, which Clang names after an alias they share. */
    operation(node, left, right) {
      const operands = [left, right].map((operand) => this.spell(operand));
      if (canonicalType(node).endsWith("*")) {
        return this.fitting(node, ...operands.filter((spelling) => POINTER.test(spelling)));
      }
      if (node.opcode === "<<" || node.opcode === ">>") return this.fitting(node, operands[0]);
      const converts = (operand) => operand.kind === "ImplicitCastExpr" && operand.castKind !== "LValueToRValue" && operand.castKind !== "NoOp" && canonicalType(operand) !== "int";
      if (converts(left) !== converts(right)) {
        const [converted, kept] = converts(left) ? [left, operands[1]] : [right, operands[0]];
        converted.type.spelling = this.fitting(converted, kept);
        return this.fitting(node, kept);
      }
      return this.fitting(node, unqualified(operands[0]) === unqualified(operands[1]) ? operands[0] : null);
    }
    /** Whether a type specifier leaves the type, or a `std::array`'s arguments, to its value. */
    deduces(start, end) {
      const tokens = this.file.tokens.filter((token) => token.start >= start && token.end <= end);
      const spelled = tokens.map((token) => this.file.program.slice(token.start, token.end));
      return spelled.some((text, i) => text === "auto" || text === "array" && spelled[i + 1] !== "<");
    }
    /** The first of `spellings` for the type of `node`, qualified as it is; else its own. */
    fitting(node, ...spellings) {
      const canonical = canonicalType(node);
      const [, value, reference2] = /^(.*?)\s*(&*)$/.exec(canonical);
      const type = this.resolved(unqualified(value));
      for (const spelling of spellings) {
        if (!spelling) continue;
        const bare = unqualified(spelling);
        if (this.resolved(bare) === type) {
          return qualifiedLike(bare, value) + (reference2 && ` ${reference2}`);
        }
      }
      return this.own(node);
    }
    /** The type of `node` as Clang spells it, with an array's extents evaluated. */
    own(node) {
      var _a;
      const written = ((_a = node.type) == null ? void 0 : _a.qualType) ?? "";
      const [, canonical, suffix] = /^(.*?)(\s*[*&][*& ]*)?$/.exec(canonicalType(node));
      const array = this.arraySpelling(written.replace(/\s*[*&][*& ]*$/, ""), canonical);
      return array ? qualifiedLike(array, canonical) + (suffix ?? "") : writtenType(node);
    }
    /** The `std::array` type `canonical` with its element as `written`, unqualified. */
    arraySpelling(written, canonical) {
      const array = stdArrayType(canonical);
      const element = writtenElement(written);
      if (!array || element === null) return null;
      const nested = this.arraySpelling(element, array.element);
      if (!nested && !NAMED.test(element)) return null;
      if (!nested && Object.hasOwn(INTEGERS, array.element)) this.aliases[bareSpelling(element)] = array.element;
      return `std::array<${nested ?? element}, ${array.count}>`;
    }
    /** `spelling` with every alias resolved, to compare types. */
    resolved(spelling) {
      const pointer = POINTER.exec(spelling);
      if (pointer) return `${this.resolved(pointer[1])}*${pointer[2] ?? ""}`;
      if (unqualified(spelling) !== spelling) return `const ${this.resolved(unqualified(spelling))}`;
      const std = stdArrayType(spelling);
      if (std) return `std::array<${this.resolved(std.element)}, ${std.count}>`;
      const array = cArray(spelling);
      if (array) return `${this.resolved(array.element)}[${array.count}]`;
      return integerName(spelling, this.aliases) ?? spelling.replace(/^struct /, "");
    }
  }
  function spellTypes(ast, file) {
    new TypeSpeller(file).spell(ast);
  }
  const hooks = {
    /** Apply a statement to the rendered state. */
    after: (statement, state) => storeResult(statement, state)
  };
  const FIRST_ADDRESS = 64;
  const POINTER_SIZE = 8;
  const MAX_STATEMENTS = 20;
  const MAX_VARIABLES = 8;
  class NothingPastEnd extends Unsupported {
    constructor() {
      super("dereferencing a pointer past the end of an array is undefined, and nothing is there");
    }
  }
  const FLOATINGS = Object.freeze({
    float: Object.freeze({ size: 4 }),
    double: Object.freeze({ size: 8 })
  });
  function floatNamed(spelling, records = {}) {
    const bare = spelling.replace(/^const /, "").replace(/^std::/, "");
    if (hasRecord(records, bare)) return null;
    return Object.hasOwn(FLOATINGS, bare) ? FLOATINGS[bare] : null;
  }
  function floatType(node, records = {}) {
    return floatNamed(canonicalType(node), records);
  }
  class Pointer {
    constructor(target = null, ahead = 0) {
      __publicField(this, "target");
      /** How many elements past `target` it points: 1 one past the end of an array. */
      __publicField(this, "ahead");
      if (!Number.isInteger(ahead) || ahead < 0 || target === null && ahead !== 0) {
        throw new RangeError(`invalid pointer offset ${ahead} for target ${String(target)}`);
      }
      this.target = target;
      this.ahead = ahead;
      Object.freeze(this);
    }
  }
  class PoisonedValue {
    constructor(bytes, text) {
      __publicField(this, "bytes");
      __publicField(this, "text");
      this.bytes = Object.freeze([...bytes]);
      this.text = text;
      Object.freeze(this);
    }
  }
  class PunningMemory {
    constructor(specs) {
      __publicField(this, "addresses", {});
      __publicField(this, "specs", /* @__PURE__ */ new Map());
      __publicField(this, "mem", /* @__PURE__ */ new Map());
      __publicField(this, "live", /* @__PURE__ */ new Set());
      __publicField(this, "endianTainted", /* @__PURE__ */ new Set());
      for (const spec of specs) {
        this.specs.set(spec.name, spec);
        this.addresses[spec.name] = spec.address;
      }
    }
    isEndianTainted(name) {
      return this.endianTainted.has(name);
    }
    byteAt(addr) {
      return this.mem.has(addr) ? this.mem.get(addr) : "?";
    }
    writeVar(name, value, tainted = false) {
      const spec = this.specs.get(name);
      if (!spec) return;
      this.live.add(name);
      if (tainted || value instanceof PoisonedValue && value.bytes.some((b) => typeof b === "number")) {
        this.endianTainted.add(name);
      } else {
        this.endianTainted.delete(name);
      }
      if (value === null) {
        for (let k = 0; k < spec.size; k++) this.mem.set(spec.address + k, "?");
        return;
      }
      if (value instanceof PoisonedValue) {
        for (let k = 0; k < spec.size; k++) {
          this.mem.set(spec.address + k, value.bytes[k] ?? "?");
        }
        return;
      }
      const raw = value instanceof Pointer ? value.target ? this.addresses[value.target] : 0 : typeof value === "number" ? value : null;
      if (raw === null) return;
      const encoded = encodeBytes(raw, spec.size);
      for (let k = 0; k < spec.size; k++) {
        this.mem.set(spec.address + k, encoded[k]);
      }
    }
    readVar(name) {
      const spec = this.specs.get(name);
      if (!spec) return null;
      const slice = [];
      for (let k = 0; k < spec.size; k++) {
        slice.push(this.byteAt(spec.address + k));
      }
      const decoded = formatByteSlice(slice, spec.signed);
      return (decoded == null ? void 0 : decoded.poisoned) ? new PoisonedValue(slice, decoded.text) : null;
    }
    readPun(targetName, pun, signed) {
      const target = this.specs.get(targetName);
      if (!target) throw new Unsupported(`unknown target ${targetName}`);
      const slice = [];
      for (let k = 0; k < pun.size; k++) {
        slice.push(this.byteAt(target.address + k));
      }
      const decoded = formatByteSlice(slice, signed);
      if (decoded.poisoned) return new PoisonedValue(slice, decoded.text);
      if (decoded.numeric === null) {
        throw new Unsupported("integer value exceeds the player safe range");
      }
      return drawnInteger(BigInt(decoded.numeric));
    }
    writePun(targetName, pun, value, state) {
      const target = this.specs.get(targetName);
      if (!target) throw new Unsupported(`unknown target ${targetName}`);
      const encoded = encodeBytes(value, pun.size);
      const start = target.address;
      const end = start + pun.size;
      for (let k = 0; k < pun.size; k++) {
        this.mem.set(start + k, encoded[k]);
      }
      const next = { ...state };
      for (const spec of this.specs.values()) {
        if (!this.live.has(spec.name)) continue;
        if (spec.address >= end || spec.address + spec.size <= start) continue;
        if (spec.pointer) {
          throw new Unsupported(`overwriting pointer ${spec.name} through a punned write is outside this category`);
        }
        this.endianTainted.add(spec.name);
        const slice = [];
        for (let k = 0; k < spec.size; k++) slice.push(this.byteAt(spec.address + k));
        const decoded = formatByteSlice(slice, spec.signed);
        if (!decoded) continue;
        if (decoded.poisoned) {
          next[spec.name] = new PoisonedValue(slice, decoded.text);
        } else if (decoded.numeric === null) {
          throw new Unsupported("integer value exceeds the player safe range");
        } else {
          next[spec.name] = drawnInteger(BigInt(decoded.numeric));
        }
      }
      return next;
    }
  }
  function asPointer(value) {
    if (!(value instanceof Pointer)) throw new Error("expected a pointer value");
    return value;
  }
  function fieldOf(value, field2) {
    if (!isPlainObject(value)) throw new Error(`expected a struct value with the field ${field2}`);
    return value[field2];
  }
  function isPlainObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Pointer) && !(value instanceof PoisonedValue);
  }
  function integerNamed(spelling, records = {}) {
    if (hasRecord(records, spelling.replace(/^const /, "").replace(/^std::/, ""))) return null;
    return integerSpelled(spelling);
  }
  function integerType(node, records = {}) {
    return integerNamed(canonicalType(node), records);
  }
  function hasRecord(records, name) {
    if (!records) return false;
    if (Array.isArray(records) || records instanceof Set) {
      return [...records].includes(name);
    }
    return Object.hasOwn(records, name);
  }
  function recordShape(record, records) {
    return {
      record: arrayType(record.name) ? null : record.name,
      fields: Object.fromEntries(
        record.fields.map((field2) => {
          const nested = field2.kind === "struct" && field2.type ? getRecord(records, field2.type) : void 0;
          return [field2.name, nested ? recordShape(nested, records) : field2.floating ? field2.size : null];
        })
      )
    };
  }
  function shapeOf(node, records) {
    if (typeSpelling(node) === "void") return null;
    const float = floatType(node, records);
    if (float) return float.size;
    const record = pointerDepth(node, records) ? void 0 : getRecord(records, recordName(node));
    return record ? recordShape(record, records) : null;
  }
  function getRecord(records, name) {
    if (!records || Array.isArray(records) || records instanceof Set) return void 0;
    const map = records;
    return Object.hasOwn(map, name) ? map[name] : void 0;
  }
  function pointerDepth(node, records = {}) {
    const qualified = typeSpelling(node);
    const intMatch = /^(const )?([\w: ]+?)(?: (\*+))?$/.exec(canonicalType(node));
    if (intMatch && (integerNamed(intMatch[2], records) || floatNamed(intMatch[2], records) || intMatch[2] === "void" && Boolean(intMatch[3])) && !(intMatch[1] && intMatch[3])) {
      return (intMatch[3] || "").length;
    }
    const recordType = recordName(node);
    if (hasRecord(records, recordType)) {
      return 0;
    }
    const pointerType = canonicalType(node).replace(/^struct /, "");
    const recPtrMatch = /^(\w+|(?:std::)?array<.+>) (\*+)$/.exec(pointerType);
    if (recPtrMatch && (hasRecord(records, recPtrMatch[1]) || arrayType(recPtrMatch[1]))) {
      return recPtrMatch[2].length;
    }
    if (qualified.includes("&")) {
      throw new Unsupported("references are not supported");
    }
    if (qualified.includes("[")) {
      throw new Unsupported(`only one-dimensional arrays of numbers, pointers or structs are supported, not ${qualified}`);
    }
    if (qualified.includes("*")) {
      throw new Unsupported(`only pointers to integers are supported, not ${qualified}`);
    }
    throw new Unsupported(`only integer and pointer values are supported, not ${qualified || "this type"}`);
  }
  function dedent(text) {
    const lines = text.split("\n");
    let margin = null;
    for (const line of lines) {
      const stripped = line.replace(/^[ \t]+/, "");
      if (!stripped) continue;
      const indent = line.slice(0, line.length - stripped.length);
      if (margin === null) {
        margin = indent;
      } else if (indent.startsWith(margin)) ;
      else if (margin.startsWith(indent)) {
        margin = indent;
      } else {
        let i = 0;
        while (i < margin.length && i < indent.length && margin[i] === indent[i]) i++;
        margin = margin.slice(0, i);
      }
    }
    if (!margin) return text;
    return lines.map((line) => line.startsWith(margin) ? line.slice(margin.length) : line.replace(/^[ \t]+$/, "")).join("\n");
  }
  function load(state, name, missing = false) {
    const [owner, ...path] = name.split(".");
    if (!missing && !Object.hasOwn(state, owner)) {
      throw new Error(`KeyError: ${owner}`);
    }
    let value = state[owner];
    for (const member of path) {
      value = fieldOf(value, member);
    }
    return value;
  }
  function flatten(state) {
    const cells = {};
    for (const [name, value] of Object.entries(state)) {
      if (isPlainObject(value)) {
        const sub = {};
        for (const [member, item] of Object.entries(value)) {
          sub[`${name}.${member}`] = item;
        }
        Object.assign(cells, flatten(sub));
      } else {
        cells[name] = value;
      }
    }
    return cells;
  }
  function filled(item, records, zero = false) {
    const record = item && "fields" in item && Array.isArray(item.fields) ? item : "kind" in item && item.kind === "struct" && item.type ? records[item.type] : null;
    if (record) {
      const res = {};
      for (const inner of record.fields) {
        res[inner.name] = filled(inner, records, zero);
      }
      return res;
    }
    return !zero ? null : "kind" in item && item.kind === "ptr" ? new Pointer() : 0;
  }
  function operandIsPointer(node) {
    return canonicalType(node).endsWith("*");
  }
  const NUMBER_CASTS = ["IntegralCast", "IntegralToFloating", "FloatingToIntegral", "FloatingCast"];
  function operandOf(node) {
    var _a;
    const casts = [];
    let inner = node;
    while (inner.kind === "ImplicitCastExpr" && NUMBER_CASTS.includes(inner.castKind ?? "") && ((_a = inner.inner) == null ? void 0 : _a.length) === 1) {
      casts.unshift(inner);
      inner = inner.inner[0];
    }
    if (casts.length) rejectPointerOperator(inner);
    return { inner, casts };
  }
  function isPointerArithmetic(node) {
    return (node == null ? void 0 : node.kind) === "BinaryOperator" && (node.opcode === "+" || node.opcode === "-") && (node.inner ?? []).some(operandIsPointer);
  }
  function isPointerSum(node) {
    return isPointerArithmetic(node) && operandIsPointer(node);
  }
  function isPointerDifference(node) {
    var _a;
    let inner = node;
    while ((inner == null ? void 0 : inner.kind) === "ParenExpr") inner = (_a = inner.inner) == null ? void 0 : _a[0];
    return isPointerArithmetic(inner) && !operandIsPointer(inner);
  }
  function exprDisplayedType(node) {
    return isPointerDifference(node) ? DIFFERENCE_TYPE : displayedType(node);
  }
  function rejectPointerOperator(node) {
    if ((node == null ? void 0 : node.kind) === "BinaryOperator" && !isPointerArithmetic(node) && (operandIsPointer(node) || (node.inner ?? []).some(operandIsPointer))) {
      throw new Unsupported("pointer comparison is not supported");
    }
  }
  class Reductions {
    constructor(state, locate, records, references, storageTypes, numbers, file, punningMem = null, scope = null, pointedCell2 = null) {
      __publicField(this, "state");
      __publicField(this, "locate");
      __publicField(this, "reductions");
      __publicField(this, "records");
      __publicField(this, "references");
      __publicField(this, "storageTypes");
      /** Whether the expression reads a compiler temporary, which the drawn memory leaves out. */
      __publicField(this, "temporary");
      __publicField(this, "numbers");
      __publicField(this, "file");
      __publicField(this, "punningMem");
      __publicField(this, "scope");
      __publicField(this, "pointedCell");
      __publicField(this, "pendingPun", null);
      __publicField(this, "exprTainted", false);
      this.scope = scope;
      this.pointedCell = pointedCell2;
      this.state = state;
      this.numbers = numbers;
      this.file = file;
      this.punningMem = punningMem;
      this.locate = locate;
      this.reductions = [];
      this.records = records;
      this.references = references;
      this.storageTypes = storageTypes;
      this.temporary = false;
    }
    consumePun() {
      var _a;
      const pun = ((_a = this.pendingPun) == null ? void 0 : _a.access) ?? null;
      this.pendingPun = null;
      return pun;
    }
    /** A type spelling with its pointee and integer typedefs resolved: `uint8_t *` is `unsigned char *`. */
    storageType(spelling) {
      var _a;
      const [, base, stars] = /^(.*?)((?:\s*\*)*)$/.exec(spelling.replace(/^struct /, "").trim());
      const name = ((_a = arrayType(base.trim())) == null ? void 0 : _a.name) ?? base.trim();
      const integer = hasRecord(this.records, bareSpelling(name)) ? null : integerName(name);
      return { base: integer ?? name, stars: stars.replace(/\s/g, "").length };
    }
    /**
     * Checks that `pointer`'s pointee matches `target`'s storage type.
     * In `punning` mode, returns pointee metadata when dereferencing an integer pointer of another
     * integer type; otherwise rejects mismatched pointees.
     */
    checkPointeeType(pointer, target, via) {
      if (!Object.hasOwn(this.storageTypes, target)) {
        throw new Unsupported(`the storage type of ${target} is unknown`);
      }
      const through = this.storageType(canonicalType(pointer));
      const held = this.storageType(this.storageTypes[target]);
      if (through.base !== held.base || through.stars !== held.stars + 1) {
        if (this.punningMem && via && through.stars === 1 && held.stars === 0) {
          const pointeeInt = integerNamed(through.base, this.records);
          const targetInt = integerNamed(held.base, this.records);
          if (pointeeInt && targetInt) {
            const displayedPtr = displayedType(pointer);
            const pointeeDisplay = displayedPtr.replace(/\s*\*$/, "").trim() || through.base;
            return {
              access: { type: pointeeDisplay, size: pointeeInt.size, via },
              signed: pointeeInt.signed
            };
          }
        }
        const spell = ({ base, stars }) => stars ? `${base} ${"*".repeat(stars)}` : base;
        throw new Unsupported(
          `dereferencing a pointer to ${spell({ ...through, stars: through.stars - 1 })} when ${target} holds ${spell(held)}`
        );
      }
      return null;
    }
    reduce(node, details) {
      this.reduceAt(this.locate(node), node, details);
    }
    /** A reduction at `span` to a value of the type of `typed`, a node or just its type. */
    reduceAt(span, typed, details) {
      this.reductions.push({
        ...details,
        span,
        type: displayedType(typed),
        shape: shapeOf(typed, this.records)
      });
    }
    /**
     * `left op= right`, already designated as `target`: the value it holds, read into the pane's
     * hidden copy of `left` at `copy`; the right side, unless `evaluated` already, then its
     * parentheses at `group`, if any; then the operation over `result` in the type Clang computes
     * it in, and back in the type of `left`.
     */
    compound(node, target, copy, result, group, evaluated = null) {
      var _a;
      const [left, right] = node.inner;
      const operator = node.opcode.slice(0, -1);
      const held = this.load(target);
      if (held instanceof PoisonedValue) {
        throw new Unsupported("arithmetic on an indeterminate byte value is undefined");
      }
      if ((_a = this.punningMem) == null ? void 0 : _a.isEndianTainted(target)) {
        throw new Unsupported("arithmetic on an endian-dependent punned value is not supported");
      }
      if (typeof held !== "number") {
        throw new Unsupported("compound pointer arithmetic is not supported");
      }
      this.reduceAt(copy, left, { kind: "read", name: target, record: null, compound: operator, grouped: group !== null });
      const computation = { type: node.computeLHSType };
      const resultType = { type: node.computeResultType };
      const spelled = [copy[1] + 1, copy[1] + 1 + operator.length];
      const { pending, read } = evaluated ?? this.compoundOperand(node);
      const operand = this.convertedAt(copy, held, computation, left, spelled);
      const other = this.promoted(pending, read, spelled);
      if (group) this.reduceAt(group, right, { kind: "eval", value: other, record: null });
      const value = this.operate(resultType, operator, operand, other, right);
      this.reduceAt(result, resultType, { kind: "eval", value, record: null });
      return this.convertedAt(result, value, left, resultType);
    }
    /** The right side of `left op= right`, as read before its conversions. */
    compoundOperand(node) {
      const pending = operandOf(node.inner[1]);
      const prevTainted = this.exprTainted;
      this.exprTainted = false;
      const read = this.numericOperand(pending.inner);
      if (this.exprTainted) {
        throw new Unsupported("arithmetic on an endian-dependent punned value is not supported");
      }
      this.exprTainted = prevTainted;
      return { pending, read };
    }
    /** `node`, which designates `target`, spelled as `target` is: `(s.x)` becomes `s.x`. */
    respell(node, target, written) {
      const span = this.locate(node);
      const spelled = this.reductions.some((item) => item.span[0] === span[0] && item.span[1] === span[1]);
      if (!spelled && written !== codeName(target)) this.reduce(node, { kind: "select", name: target });
    }
    /**
     * `value`, of the type of `source`, in the type of `node`; a step at `span` if the type changes,
     * one of `operator`'s conversions when given.
     */
    convertedAt(span, value, node, source, operator) {
      const from = exprDisplayedType(source);
      if (displayedType(node) === from) return value;
      const converted = this.convertNumber(value, node, source);
      this.reduceAt(span, node, {
        kind: "convert",
        value: converted,
        source: from,
        ...operator ? { operator } : {}
      });
      return converted;
    }
    /**
     * The operands of binary `node`, each evaluated before either converts: the conversions are the
     * operator's, so `a + a` reads both `a`s, then promotes each.
     */
    operands(node, nodes) {
      const operator = this.operatorOf(node);
      const operands = nodes.map(operandOf);
      const values = operands.map((operand) => this.numericOperand(operand.inner));
      return operands.map((operand, k) => this.promoted(operand, values[k], operator));
    }
    /** `value`, which `operand` evaluated to, through the conversions `operator` applies to it. */
    promoted({ inner, casts }, value, operator) {
      return casts.reduce((held, cast, k) => {
        const converted = this.convertNumber(held, cast, k ? casts[k - 1] : inner);
        this.conversion(cast, k ? casts[k - 1] : inner, converted, operator);
        return converted;
      }, value);
    }
    /** Where the operator of binary `node` stands: the first token after its left operand. */
    operatorOf(node) {
      const after = bounds(node.inner[0])[1];
      const token = this.file.tokens.find((token2) => token2.start >= after);
      if (!token) throw new Unsupported("macro-expanded statements are not supported");
      const at = { offset: token.start, tokLen: token.end - token.start };
      return this.locate({ range: { begin: at, end: at } });
    }
    /** A brace list inside another one is part of its value, not an evaluation of its own. */
    absorb(child, value) {
      const last = this.reductions[this.reductions.length - 1];
      const list = (child == null ? void 0 : child.kind) === "InitListExpr" || (child == null ? void 0 : child.kind) === "CXXFunctionalCastExpr" && arrayType(canonicalType(child));
      if (list && (last == null ? void 0 : last.kind) === "eval" && last.value === value) {
        this.reductions.pop();
      }
    }
    load(name) {
      const value = load(this.state, name);
      if (value === null || value === void 0) {
        throw new Unsupported(`reading uninitialized variable ${name}`);
      }
      return value;
    }
    variable(node) {
      const declaration = (node == null ? void 0 : node.referencedDecl) ?? {};
      if (this.scope) return this.scoped(node, declaration);
      const name = declaration.name ?? "";
      if ((node == null ? void 0 : node.kind) === "DeclRefExpr" && declaration.kind === "VarDecl" && Object.hasOwn(this.references, name)) {
        this.reduce(node, { kind: "alias", name, target: this.references[name] });
        return this.references[name];
      }
      if ((node == null ? void 0 : node.kind) !== "DeclRefExpr" || declaration.kind !== "VarDecl" || !Object.hasOwn(this.state, name)) {
        throw new Unsupported("expression references an undeclared or nonlocal variable");
      }
      return name;
    }
    /**
     * In a program with functions, `node` names a variable of the running function: its key.
     * A reference parameter stands for what it is bound to.
     */
    scoped(node, declaration) {
      const scope = this.scope;
      const name = declaration.name ?? "";
      if ((node == null ? void 0 : node.kind) !== "DeclRefExpr" || declaration.kind !== "VarDecl" && declaration.kind !== "ParmVarDecl") {
        throw new Unsupported("expression references an undeclared or nonlocal variable");
      }
      const key = scope.key(name);
      if (!Object.hasOwn(this.state, key)) {
        throw new Unsupported("expression references an undeclared or nonlocal variable");
      }
      if (scope.refs.has(name)) {
        const target = asPointer(this.state[key]).target;
        this.reduce(node, { kind: "alias", name: key, target });
        return target;
      }
      return key;
    }
    /** A call of one of the program's functions: its arguments, then its run. */
    call(node) {
      var _a, _b;
      const [callee, ...args] = node.inner ?? [];
      const name = ((_b = (_a = stripCasts(callee)) == null ? void 0 : _a.referencedDecl) == null ? void 0 : _b.name) ?? "";
      const program = this.scope.program;
      const fn = program.functions.get(name);
      if (args.length !== fn.params.length || args.some((arg) => arg.kind === "CXXDefaultArgExpr")) {
        throw new Unsupported("default arguments are not supported");
      }
      const passed = fn.params.map((param, i) => {
        var _a2, _b2;
        const arg = args[i].kind === "CXXConstructExpr" && ((_a2 = args[i].inner) == null ? void 0 : _a2.length) === 1 ? args[i].inner[0] : args[i];
        const span = this.locate(arg);
        if (param.ref) {
          let bound = arg;
          while (bound.kind === "ImplicitCastExpr" && bound.castKind === "NoOp" && ((_b2 = bound.inner) == null ? void 0 : _b2.length) === 1) {
            bound = bound.inner[0];
          }
          const target = this.lvalue(bound);
          this.respell(bound, target, this.file.program.slice(...bounds(bound)));
          return { param, span, value: new Pointer(target), target };
        }
        const [value2] = this.rvalue(arg);
        if (value2 === null) throw new Unsupported(`passing an uninitialized value to ${fn.name}`);
        if (typeof value2 === "number") this.reduce(arg, { kind: "eval", value: value2, record: null });
        return { param, span, value: value2, target: value2 instanceof Pointer ? value2.target : null };
      });
      const { activation, after } = program.invoke(fn, passed, this.state, this.scope.frame);
      this.state = after;
      const value = activation.value ?? null;
      const details = { kind: "call", activation, args: passed, after, value };
      this.reduce(node, details);
      return value;
    }
    arrayAccess(node) {
      const [callee, ...operands] = node.inner ?? [];
      if (node.kind === "ArraySubscriptExpr") {
        const object = decayed(callee);
        const array = object && cArrayType(canonicalType(object));
        if (!array) throw new Unsupported("indexing a pointer is not supported");
        return { object, array, member: null, args: operands };
      }
      if (node.kind === "CXXOperatorCallExpr" && operatorName(node) === "operator[]") {
        const [object, ...args] = operands;
        const array = arrayType(canonicalType(object));
        if (array && args.length === 1) return { object, array, member: null, args };
      }
      if (node.kind === "CXXMemberCallExpr" && (callee == null ? void 0 : callee.kind) === "MemberExpr") {
        const [object] = callee.inner ?? [];
        const array = arrayType(canonicalType(object).replace(/ \*$/, ""));
        if (array && object) return { object, array, member: callee, args: operands };
      }
      return null;
    }
    arrayObject(object, arrow = false) {
      const base = object.kind === "ImplicitCastExpr" && object.castKind === "NoOp" ? object.inner[0] : object;
      if (!arrow) return this.lvalue(base);
      const [value, via] = this.rvalue(base);
      const pointer = asPointer(value);
      if (via === null || pointer.target === null) {
        throw new Unsupported("array member access requires a non-null pointer variable");
      }
      const target = this.pointee(pointer);
      this.checkPointeeType(base, target);
      return target;
    }
    /** The element of the array `owner` that `node` designates. */
    element(node, owner, index) {
      const name = `${owner}.${elementLabel(index)}`;
      this.reduce(node, { kind: "select", name });
      return name;
    }
    /** The pointer to the first element of the array `owner` that `node` evaluates to. */
    firstAddress(node, owner) {
      pointerDepth(node, this.records);
      const name = `${owner}.${elementLabel(0)}`;
      this.reduce(node, { kind: "addr", name });
      return new Pointer(name);
    }
    lvalue(node, outer = null) {
      const kind = node == null ? void 0 : node.kind;
      const children = (node == null ? void 0 : node.inner) ?? [];
      if (kind === "ParenExpr" && children.length === 1) {
        return this.lvalue(children[0], outer ?? node);
      }
      if (kind === "DeclRefExpr") {
        return this.variable(node);
      }
      const access = this.arrayAccess(node);
      if (access && !access.member) {
        const owner = this.arrayObject(access.object);
        const indexNode = access.args[0];
        const index = this.integerOperand(indexNode.castKind === "IntegralCast" ? indexNode.inner[0] : indexNode);
        if (index < 0 || index >= access.array.count) {
          throw new Unsupported(`array index ${index} is out of bounds`);
        }
        return this.element(outer ?? node, owner, index);
      }
      if (kind === "MemberExpr" && children.length === 1) {
        if (node.isArrow) {
          const [value, via] = this.rvalue(children[0]);
          if (via === null) {
            throw new Unsupported("arrow access requires a pointer variable");
          }
          const pointer = asPointer(value);
          if (pointer.target === null) {
            throw new Unsupported(`dereferencing the null pointer ${via} is undefined`);
          }
          const target = this.pointee(pointer);
          const outside = target !== pointer.target;
          this.checkPointeeType(children[0], target);
          const name = `${target}.${node.name}`;
          this.reduce(outer ?? node, {
            kind: "deref",
            name: via,
            value: new Pointer(name),
            ...outside ? { outside: true } : {}
          });
          return name;
        }
        return `${this.lvalue(children[0])}.${node.name}`;
      }
      if (kind === "UnaryOperator" && node.opcode === "*" && children.length === 1) {
        const array = decayed(children[0]);
        if (array) return this.element(outer ?? node, this.lvalue(array), 0);
        const [value, via] = this.rvalue(children[0]);
        const spelled = via ?? "a computed address";
        if (value instanceof PoisonedValue) {
          throw new Unsupported(`dereferencing uninitialized pointer ${spelled} is undefined`);
        }
        const pointer = asPointer(value);
        if (pointer.target === null) {
          throw new Unsupported(`dereferencing the null pointer ${spelled} is undefined`);
        }
        const target = this.pointee(pointer);
        const outside = target !== pointer.target;
        const pun = this.checkPointeeType(children[0], target, outside ? void 0 : via ?? void 0);
        this.pendingPun = pun;
        this.reduce(outer ?? node, {
          kind: "deref",
          name: via,
          value: via === null || outside ? new Pointer(target) : null,
          ...pun ? { pun: pun.access } : {},
          ...outside ? { outside: true } : {}
        });
        return target;
      }
      throw new Unsupported(`unsupported assignable expression: ${kind}`);
    }
    rvalue(node) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i;
      const kind = node == null ? void 0 : node.kind;
      const children = (node == null ? void 0 : node.inner) ?? [];
      if (kind === "MaterializeTemporaryExpr" && children.length === 1) {
        this.temporary = true;
        return this.rvalue(children[0]);
      }
      if (kind === "ExprWithCleanups" && children.length === 1) {
        return this.rvalue(children[0]);
      }
      if (kind === "CallExpr" && ((_c = this.scope) == null ? void 0 : _c.program.functions.has(((_b = (_a = stripCasts(children[0])) == null ? void 0 : _a.referencedDecl) == null ? void 0 : _b.name) ?? ""))) {
        return [this.call(node), null];
      }
      if (kind === "ImplicitCastExpr" && children.length === 1) {
        const cast = node.castKind;
        if (cast === "LValueToRValue") {
          pointerDepth(node, this.records);
          const name = this.lvalue(children[0]);
          const pun = this.pendingPun;
          this.pendingPun = null;
          if (pun && this.punningMem) {
            const value3 = this.punningMem.readPun(name, pun.access, pun.signed);
            this.exprTainted = true;
            this.reduce(node, { kind: "read", name, record: null, pun: pun.access, readValue: value3 });
            return [value3, name];
          }
          if (this.punningMem && load(this.state, name) === null) {
            const value3 = this.punningMem.readVar(name);
            if (value3) {
              this.reduce(node, { kind: "read", name, record: null, readValue: value3 });
              return [value3, name];
            }
          }
          if (this.scope && load(this.state, name) === null && !pointerDepth(children[0], this.records)) {
            const program = this.scope.program;
            const value3 = program.leftover(name) ?? new PoisonedValue([], "?");
            program.indeterminate = true;
            this.reduce(node, { kind: "read", name, record: null, readValue: value3, indeterminate: true });
            return [value3, name];
          }
          const value2 = this.load(name);
          if ((_d = this.punningMem) == null ? void 0 : _d.isEndianTainted(name)) {
            this.exprTainted = true;
          }
          this.reduce(node, { kind: "read", name, record: null });
          return [value2, name];
        }
        if (cast === "NullToPointer" && pointerDepth(node, this.records)) {
          const literal = children[0];
          if ((literal == null ? void 0 : literal.kind) === "CXXNullPtrLiteralExpr" || (literal == null ? void 0 : literal.kind) === "IntegerLiteral" && (literal == null ? void 0 : literal.value) === "0") {
            this.reduce(node, { kind: "eval", value: new Pointer(), record: null });
            return [new Pointer(), null];
          }
        }
        if (cast === "NoOp") {
          return this.rvalue(children[0]);
        }
        const array = decayed(node);
        if (array) return [this.firstAddress(node, this.lvalue(array)), null];
        rejectPointerOperator(children[0]);
        if (cast === "IntegralCast" || cast === "IntegralToFloating" || cast === "FloatingToIntegral" || cast === "FloatingCast" || cast === "BitCast" && canonicalType(node) === "void *") {
          return [this.convert(node, children[0]), null];
        }
        throw new Unsupported(`implicit ${cast} conversions are outside this category`);
      }
      if (kind === "CXXStaticCastExpr" && children.length === 1) {
        let operand = children[0];
        while ((operand == null ? void 0 : operand.kind) === "ImplicitCastExpr" && (operand.castKind === "IntegralCast" || operand.castKind === "IntegralToFloating" || operand.castKind === "FloatingToIntegral" || operand.castKind === "FloatingCast" || operand.castKind === "NoOp" || operand.castKind === "BitCast" && canonicalType(operand) === "void *") && (operand.inner ?? []).length === 1) {
          operand = operand.inner[0];
        }
        return [this.convert(node, operand), null];
      }
      if (this.punningMem && (kind === "CXXReinterpretCastExpr" || kind === "CStyleCastExpr") && children.length === 1 && (node.castKind === "BitCast" || node.castKind === "NoOp")) {
        const depth2 = pointerDepth(node, this.records);
        let operand = children[0];
        while ((operand == null ? void 0 : operand.kind) === "ImplicitCastExpr" && operand.castKind === "NoOp" && (operand.inner ?? []).length === 1) {
          operand = operand.inner[0];
        }
        const operandDepth = pointerDepth(operand, this.records);
        if (depth2 === 1 && operandDepth === 1) {
          const [ptr] = this.rvalue(operand);
          if (ptr instanceof PoisonedValue) {
            throw new Unsupported("casting an uninitialized pointer is undefined");
          }
          const pointer = asPointer(ptr);
          this.conversion(node, operand, pointer);
          return [pointer, null];
        }
      }
      if (kind === "CallExpr" && children.length === 2 && ((_f = (_e = stripCasts(children[0])) == null ? void 0 : _e.referencedDecl) == null ? void 0 : _f.name) === "to_integer" && canonicalType(children[1]) === "std::byte") {
        return [this.convert(node, children[1]), null];
      }
      if (kind === "UnaryExprOrTypeTraitExpr" && node.name === "sizeof") {
        const target = node.argType ? { type: node.argType } : children[0];
        if (!target) throw new Unsupported("malformed sizeof expression");
        const argument = stripParentheses(target);
        const stringExtent = argument.kind === "StringLiteral" && /^const (?:char|char8_t)\[(\d+)\]$/.exec(canonicalType(argument));
        const size = stringExtent ? Number(stringExtent[1]) : this.byteSizeOf(target);
        this.reduce(node, { kind: "eval", value: size, record: null });
        return [size, null];
      }
      const access = this.arrayAccess(node);
      if ((access == null ? void 0 : access.member) && access.args.length === 0) {
        const { object, array, member } = access;
        if (member.name === "data" || member.name === "size") {
          const owner = this.arrayObject(object, member.isArrow);
          if (member.name === "size") {
            this.reduce(node, { kind: "eval", value: array.count, record: null });
            return [array.count, null];
          }
          return [this.firstAddress(node, owner), null];
        }
      }
      if (isPointerArithmetic(node)) return [this.pointerArithmetic(node, node), null];
      if (kind === "ParenExpr" && children.length === 1 && isPointerSum(children[0])) {
        return [this.pointerArithmetic(children[0], node), null];
      }
      const depth = pointerDepth(node, this.records);
      const record = !depth ? getRecord(this.records, recordName(node)) : null;
      if (record) {
        const array = arrayType(record.name);
        const displayRecord = array ? null : record.name;
        if (kind === "CXXFunctionalCastExpr" && children.length === 1) {
          const [value2] = this.rvalue(children[0]);
          this.absorb(children[0], value2);
          this.reduce(node, { kind: "eval", value: value2, record: displayRecord });
          return [value2, null];
        }
        if (kind === "InitListExpr") {
          if (!array && children.length === 1 && !pointerDepth(children[0], this.records) && recordName(children[0]) === record.name) {
            return this.rvalue(children[0]);
          }
          const value2 = {};
          const storage = cArrayType(record.name) ? node : children[0];
          const elements = array ? ((_g = storage == null ? void 0 : storage.array_filler) == null ? void 0 : _g.slice(1)) ?? (storage == null ? void 0 : storage.inner) ?? [] : children;
          for (const [i, item] of record.fields.entries()) {
            const child = elements[i];
            if (!child || child.kind === "ImplicitValueInitExpr") {
              value2[item.name] = filled(item, this.records, true);
            } else {
              const [childVal] = this.rvalue(child);
              value2[item.name] = childVal;
              this.absorb(child, childVal);
            }
          }
          this.reduce(node, { kind: "eval", value: value2, record: null });
          return [value2, null];
        }
        if (kind === "CXXConstructExpr") {
          if (children.length === 0) {
            return [filled(record, this.records), null];
          }
          if (children.length === 1) {
            return this.rvalue(children[0]);
          }
        }
        if (kind === "DeclRefExpr" || kind === "MemberExpr" || access && !access.member || kind === "UnaryOperator" && node.opcode === "*") {
          const name = this.lvalue(node);
          const value2 = this.load(name);
          if (Object.values(flatten({ [name]: value2 })).some((item) => item === null)) {
            throw new Unsupported(`reading uninitialized struct ${name}`);
          }
          this.reduce(node, { kind: "read", name, record: displayRecord });
          return [value2, name];
        }
      }
      if (kind === "IntegerLiteral") {
        return [drawnInteger(BigInt(node.value)), null];
      }
      if (kind === "FloatingLiteral") {
        const type = this.numericType(node);
        const spelling = this.file.program.slice(...bounds(node));
        return [this.numbers.evaluate(spelling, type, "non-finite floating-point value"), null];
      }
      if (kind === "InitListExpr" || kind === "CXXFunctionalCastExpr") {
        return [this.braces(node, depth), null];
      }
      let value;
      if (kind === "ParenExpr" && children.length === 1) {
        [value] = this.rvalue(children[0]);
      } else if (kind === "UnaryOperator" && node.opcode === "&" && children.length === 1) {
        if (((_h = children[0]) == null ? void 0 : _h.kind) !== "DeclRefExpr" && ((_i = children[0]) == null ? void 0 : _i.kind) !== "MemberExpr" && !this.arrayAccess(stripParentheses(children[0]))) {
          throw new Unsupported("only the address of a variable is supported");
        }
        const name = this.lvalue(children[0]);
        this.reduce(node, { kind: "addr", name });
        return [new Pointer(name), null];
      } else if (kind === "UnaryOperator" && ["+", "-", "~"].includes(node.opcode ?? "") && children.length === 1 && !depth) {
        const prevTainted = this.exprTainted;
        this.exprTainted = false;
        const operand = this.numericOperand(children[0]);
        if (this.exprTainted) {
          throw new Unsupported("arithmetic on an endian-dependent punned value is not supported");
        }
        this.exprTainted = prevTainted;
        const type = this.numericType(node);
        value = this.numbers.evaluate(
          `${node.opcode}(${numberOperand(operand, type)})`,
          type,
          "signed integer overflow is outside the timeline category"
        );
      } else if (kind === "BinaryOperator" && isTracedOperator(node.opcode) && children.length === 2) {
        rejectPointerOperator(node);
        const prevTainted = this.exprTainted;
        this.exprTainted = false;
        const [left, right] = this.operands(node, children);
        if (this.exprTainted) {
          throw new Unsupported("arithmetic on an endian-dependent punned value is not supported");
        }
        this.exprTainted = prevTainted;
        value = this.operate(node, node.opcode, left, right, children[1]);
      } else {
        throw new Unsupported(`unsupported expression: ${kind} ${(node == null ? void 0 : node.opcode) ?? ""}`.trimEnd());
      }
      this.reduce(node, { kind: "eval", value, record: null });
      return [value, null];
    }
    /**
     * `p + n`, `n + p`, `p - n` or `p - q`, written as `outer`: the pointer it gives, or the
     * elements between the two. The pane scales the count to bytes and back.
     */
    pointerArithmetic(node, outer) {
      const children = node.inner;
      const values = children.map((child) => this.rvalue(child)[0]);
      const k = operandIsPointer(children[0]) ? 0 : 1;
      const pointerNode = children[k];
      const at = this.position(pointerNode, values[k]);
      const pointerType = displayedType(pointerNode);
      const size = this.byteSizeOf({ type: { qualType: canonicalType(pointerNode).replace(/\s*\*$/, "") } });
      const pointers = children.filter(operandIsPointer).map((child) => this.locate(child));
      let details;
      let typed = pointerNode;
      if (pointers.length === 2) {
        const count = distance(at, this.position(children[1], values[1]));
        details = { kind: "scale", value: count, pointerType, size, bytes: count * size, offset: null, pointers };
        typed = { type: { qualType: DIFFERENCE_TYPE, desugaredQualType: canonicalType(node) } };
      } else {
        const n = values[1 - k];
        if (typeof n !== "number" || !Number.isInteger(n)) {
          throw new Unsupported("only an integer offset of a pointer is supported");
        }
        const { target, ahead } = moved(at, node.opcode === "-" ? -n : n, codeName(at.owner));
        details = {
          kind: "scale",
          value: new Pointer(target, ahead),
          pointerType,
          size,
          bytes: n * size,
          offset: this.locate(children[1 - k]),
          pointers
        };
      }
      this.reduceAt(this.locate(outer), typed, details);
      return details.value;
    }
    /** Where the pointer `value`, which `node` evaluated to, stands among its array's elements. */
    position(node, value) {
      if (value instanceof PoisonedValue) {
        throw new Unsupported("arithmetic on an uninitialized pointer is undefined");
      }
      const pointer = asPointer(value);
      if (pointer.target === null) {
        throw new Unsupported("arithmetic on the null pointer is undefined");
      }
      this.checkPointeeType(node, pointer.target);
      return positionOf(pointer.target, pointer.ahead, (owner) => {
        const array = load(this.state, owner);
        return isPlainObject(array) ? Object.keys(array).filter((key) => /^\[\d+\]$/.test(key)).length : 1;
      });
    }
    /** What `pointer` designates: past the end of an array, whatever lies there. */
    pointee(pointer) {
      var _a;
      if (!pointer.ahead) return pointer.target;
      const cell = (_a = this.pointedCell) == null ? void 0 : _a.call(this, pointer);
      if (!cell) {
        throw new NothingPastEnd();
      }
      return cell;
    }
    numericType(node) {
      const canonical = canonicalType(node).replace(/^const /, "");
      if (floatNamed(canonical, this.records)) return canonical;
      const integer = integerName(canonical);
      if (integer && !hasRecord(this.records, canonical)) return integer;
      throw new Unsupported(`only numeric arithmetic is supported, not ${typeSpelling(node) || "this type"}`);
    }
    /**
     * `left operation right`, with Clang's conversions already applied. The left operand has the
     * type of the result; a shift count, `rightNode`, keeps a type of its own.
     */
    operate(node, operation, left, right, rightNode) {
      const type = this.numericType(node);
      const expression = `${numberOperand(left, type)} ${operation} ${numberOperand(right, this.numericType(rightNode))}`;
      let diagnostic = "signed integer overflow is outside the timeline category";
      if (floatType(node, this.records)) {
        diagnostic = operation === "/" ? "undefined floating-point division" : "undefined floating-point arithmetic";
      } else if (operation === "/" || operation === "%") {
        diagnostic = "undefined integer division";
      } else if (operation === "<<" || operation === ">>") {
        diagnostic = "undefined shift";
      }
      return this.numbers.evaluate(expression, type, diagnostic);
    }
    byteSizeOf(node) {
      if (pointerDepth(node, this.records) > 0) return this.numbers.evaluate("sizeof(void*)", "unsigned long");
      const record = getRecord(this.records, recordName(node));
      if (record) return record.size;
      return this.numbers.evaluate(`sizeof(${this.numericType(node)})`, "unsigned long");
    }
    numericOperand(node) {
      const [value] = this.rvalue(node);
      if (value instanceof PoisonedValue) {
        throw new Unsupported("arithmetic or conversion on an indeterminate byte value is undefined");
      }
      if (typeof value !== "number") {
        throw new Unsupported("a pointer is not a number to compute with");
      }
      return value;
    }
    integerOperand(node) {
      const value = this.numericOperand(node);
      if (!Number.isInteger(value)) {
        throw new Unsupported(`only integer arithmetic is supported, not ${typeSpelling(node) || "this type"}`);
      }
      return value;
    }
    /** `operand` converted to the integer, float or pointer type of `node`, a cast written or implied. */
    convert(node, operand) {
      const depth = pointerDepth(node, this.records);
      const operandDepth = pointerDepth(operand, this.records);
      let value;
      if (depth > 0 && operandDepth > 0 && (canonicalType(node) === "void *" || canonicalType(operand) === "void *")) {
        const [ptr] = this.rvalue(operand);
        if (ptr instanceof PoisonedValue) {
          throw new Unsupported("casting an uninitialized pointer is undefined");
        }
        value = asPointer(ptr);
      } else {
        const [raw] = this.rvalue(operand);
        if (raw instanceof PoisonedValue) {
          const target = integerNamed(this.numericType(node), this.records);
          const from = integerNamed(this.numericType(operand), this.records);
          if (target && from && raw.bytes.every((b) => b === "?")) {
            const bytes = target.size > from.size && !from.signed ? [...Array(from.size).fill("?"), ...Array(target.size - from.size).fill(0)] : Array(target.size).fill("?");
            value = new PoisonedValue(bytes, formatByteSlice(bytes, target.signed).text);
          } else {
            throw new Unsupported("arithmetic or conversion on an indeterminate byte value is undefined");
          }
        } else if (typeof raw !== "number") {
          throw new Unsupported("pointer arithmetic and comparison are not supported");
        } else {
          value = this.convertNumber(raw, node, operand);
        }
      }
      this.conversion(node, operand, value);
      return value;
    }
    /** The step that turns `operand` into `value` in the type of `node`, one of `operator`'s. */
    conversion(node, operand, value, operator) {
      const source = exprDisplayedType(operand);
      if (source === displayedType(node)) {
        this.reduce(node, { kind: "eval", value, record: null });
      } else {
        this.reduce(node, { kind: "convert", value, source, ...operator ? { operator } : {} });
      }
    }
    convertNumber(value, node, source) {
      const target = this.numericType(node);
      const from = this.numericType(source);
      if (target === from) return value;
      if (this.exprTainted) {
        const targetInt = integerNamed(target, this.records);
        const fromInt = integerNamed(from, this.records);
        const lossless = targetInt && fromInt && (targetInt.size > fromInt.size && (!fromInt.signed || targetInt.signed) || targetInt.size === fromInt.size && targetInt.signed === fromInt.signed);
        if (!lossless) {
          throw new Unsupported("narrowing or sign-changing conversion on an endian-dependent punned value is not supported");
        }
      }
      const diagnostic = floatType(node, this.records) ? "non-finite floating-point value" : "floating-point conversion overflows integer type";
      return this.numbers.evaluate(numberOperand(value, from), target, diagnostic);
    }
    braces(node, depth) {
      var _a;
      const children = node.inner ?? [];
      let value;
      if (node.kind === "CXXFunctionalCastExpr") {
        if (children.length !== 1 || ((_a = children[0]) == null ? void 0 : _a.kind) !== "InitListExpr" || children[0].inner && children[0].inner.length > 1) {
          throw new Unsupported("only empty or single-element scalar functional initialization is supported");
        }
        const items = children[0].inner ?? [];
        if (items.length === 1) {
          [value] = this.rvalue(items[0]);
        } else {
          value = depth ? new Pointer() : 0;
        }
      } else if (children.length > 1) {
        throw new Unsupported("multiple initializer elements are unsupported");
      } else if (children.length === 1) {
        [value] = this.rvalue(children[0]);
      } else {
        value = depth ? new Pointer() : 0;
      }
      this.reduce(node, { kind: "eval", value, record: null });
      return value;
    }
  }
  function decayed(node) {
    const cast = stripParentheses(node);
    return (cast == null ? void 0 : cast.kind) === "ImplicitCastExpr" && cast.castKind === "ArrayToPointerDecay" ? cast.inner[0] : null;
  }
  function stripParentheses(node) {
    let cur = node;
    while ((cur == null ? void 0 : cur.kind) === "ParenExpr" && (cur.inner ?? []).length === 1) {
      cur = cur.inner[0];
    }
    return cur;
  }
  class Statement {
    constructor({
      source,
      span,
      pane,
      expr = null,
      result = null,
      value = null,
      reductions = [],
      designation = [],
      target = null,
      destination = null,
      declared = null,
      pointer = false,
      record = null,
      outputSuffix: outputSuffix2 = null,
      printed = null,
      bound = null,
      typed = [],
      slot = null,
      type = null,
      size = null,
      shape = null,
      fold = null,
      signs = /* @__PURE__ */ new Map(),
      definition = null,
      typeOnly = false,
      pun = null,
      tainted = false
    }) {
      __publicField(this, "source");
      __publicField(this, "span");
      __publicField(this, "pane");
      __publicField(this, "expr");
      __publicField(this, "result");
      __publicField(this, "value");
      __publicField(this, "reductions");
      /** The trailing reductions that walk an assignment's left side to the storage it names. */
      __publicField(this, "designation");
      __publicField(this, "target");
      __publicField(this, "destination");
      __publicField(this, "declared");
      __publicField(this, "pointer");
      __publicField(this, "record");
      __publicField(this, "outputSuffix");
      __publicField(this, "printed");
      __publicField(this, "bound");
      __publicField(this, "typed");
      __publicField(this, "slot");
      __publicField(this, "type");
      __publicField(this, "size");
      __publicField(this, "shape");
      __publicField(this, "fold");
      __publicField(this, "signs");
      __publicField(this, "definition");
      __publicField(this, "typeOnly");
      __publicField(this, "pun");
      __publicField(this, "tainted");
      __publicField(this, "global", false);
      /** Whether `using namespace std;` precedes the statement in main. */
      __publicField(this, "opensStd", false);
      /** A `return`: its value, if any, goes back to the caller. */
      __publicField(this, "returns", false);
      /** Memory once the functions the statement calls have returned, before it stores anything. */
      __publicField(this, "settled", null);
      /** The calls of output or a `return`, which replay runs for their effects alone. */
      __publicField(this, "effects", "");
      this.source = source;
      this.span = span;
      this.pane = pane;
      this.expr = expr;
      this.result = result;
      this.value = value;
      this.reductions = reductions;
      this.designation = designation;
      this.target = target;
      this.destination = destination;
      this.declared = declared;
      this.pointer = pointer;
      this.record = record;
      this.outputSuffix = outputSuffix2;
      this.printed = printed;
      this.bound = bound;
      this.typed = typed;
      this.slot = slot;
      this.type = type;
      this.size = size;
      this.shape = shape;
      this.fold = fold;
      this.signs = signs;
      this.definition = definition;
      this.typeOnly = typeOnly;
      this.pun = pun;
      this.tainted = tainted;
    }
    /** Whether it reaches past an array into whatever lies there: Clang cannot replay it. */
    get undefined() {
      return this.reductions.some(
        (reduction) => reduction.kind === "deref" && reduction.outside || reduction.kind === "call" && reduction.activation.statements.some((run) => run.statement.undefined)
      );
    }
  }
  function typedParts(node, locate, names, records, conversions = []) {
    var _a, _b;
    if (node.kind === "UnaryExprOrTypeTraitExpr" || node.kind === "ImplicitValueInitExpr") return [];
    let plain = node;
    while ((plain == null ? void 0 : plain.kind) === "MemberExpr" && !plain.isArrow && (plain.inner ?? []).length === 1) {
      plain = plain.inner[0];
    }
    const local = (plain == null ? void 0 : plain.kind) === "DeclRefExpr" && names.has(((_a = plain.referencedDecl) == null ? void 0 : _a.name) ?? "");
    const span = locate(node);
    const aggregate = (node.kind === "InitListExpr" || node.kind === "CXXFunctionalCastExpr") && hasRecord(records, recordName(node)) && !conversions.some(([start, end]) => span[0] <= start && end <= span[1]);
    if (local || aggregate || node.kind === "IntegerLiteral" || node.kind === "FloatingLiteral" || node.kind === "CXXNullPtrLiteralExpr") {
      return [[span, displayedType(node)]];
    }
    const [callee, ...args] = node.inner ?? [];
    if (node.kind === "CXXMemberCallExpr" && !args.length && (callee == null ? void 0 : callee.kind) === "MemberExpr" && typedParts(callee, locate, names, records, conversions).length) {
      return [[span, displayedType(node)]];
    }
    const children = ((_b = node.array_filler) == null ? void 0 : _b.slice(1)) ?? node.inner ?? [];
    return children.flatMap((child) => typedParts(child, locate, names, records, conversions));
  }
  function compareTyped([a, at], [b, bt]) {
    return a[0] - b[0] || a[1] - b[1] || (at < bt ? -1 : at > bt ? 1 : 0);
  }
  function paneParts(source, span, emptyInitializer) {
    const [start, end] = span;
    let prefix = source.slice(0, start);
    let suffix = source.slice(end).replace(/\s+$/, "").replace(/;$/, "").replace(/\s+$/, "");
    if (emptyInitializer) {
      prefix = prefix.replace(/\s+$/, "") + " = ";
    }
    if (prefix.replace(/\s+$/, "").endsWith("{") && suffix.replace(/^\s+/, "").startsWith("}")) {
      prefix = prefix.replace(/\s+$/, "").slice(0, -1).replace(/\s+$/, "");
      prefix += prefix.endsWith("=") ? " " : " = ";
      suffix = suffix.replace(/^\s+/, "").slice(1);
    }
    return [prefix, suffix];
  }
  function coutOperands(node) {
    var _a, _b;
    let cur = node;
    while (((cur == null ? void 0 : cur.kind) === "ImplicitCastExpr" || (cur == null ? void 0 : cur.kind) === "ExprWithCleanups") && (cur.inner ?? []).length === 1) {
      cur = cur.inner[0];
    }
    if ((cur == null ? void 0 : cur.kind) === "DeclRefExpr" && ((_a = cur.referencedDecl) == null ? void 0 : _a.name) === "cout") {
      return [];
    }
    if ((cur == null ? void 0 : cur.kind) !== "CXXOperatorCallExpr" || (cur.inner ?? []).length !== 3) {
      throw new Unsupported("only std::cout insertion calls are supported");
    }
    let [callee, left, right] = cur.inner;
    while ((callee == null ? void 0 : callee.kind) === "ImplicitCastExpr" && callee.inner && callee.inner.length > 0) {
      callee = callee.inner[0];
    }
    if (((_b = callee == null ? void 0 : callee.referencedDecl) == null ? void 0 : _b.name) !== "operator<<") {
      throw new Unsupported("only stream insertion calls are supported");
    }
    return [...coutOperands(left), right];
  }
  function stripCasts(operand) {
    let cur = operand;
    while ((cur == null ? void 0 : cur.kind) === "ImplicitCastExpr" && cur.inner && cur.inner.length > 0) {
      cur = cur.inner[0];
    }
    return cur;
  }
  function whitespace(operand) {
    var _a;
    const stripped = stripCasts(operand);
    if (((_a = stripped == null ? void 0 : stripped.referencedDecl) == null ? void 0 : _a.name) === "endl") {
      return "\n";
    }
    if ((stripped == null ? void 0 : stripped.kind) === "CharacterLiteral") {
      const code = Number.parseInt(stripped.value ?? "", 10);
      if (code === 9 || code === 10 || code === 32) {
        return String.fromCharCode(code);
      }
    }
    return null;
  }
  function outputSuffix(operands) {
    let suffix = "";
    for (const operand of operands) {
      const printed = whitespace(operand);
      if (printed === null) {
        throw new Unsupported("one integer output followed only by whitespace or endl is supported");
      }
      suffix += printed;
    }
    return suffix;
  }
  function referred(node) {
    const type = Object.fromEntries(
      Object.entries(node.type ?? {}).map(([key, text]) => [key, String(text).slice(0, -1).replace(/\s+$/, "")])
    );
    return { type };
  }
  function stored(storageTypes, name, node, record, records) {
    if (record) {
      storageTypes[name] = record;
      recordPaths(name, records[record], records, storageTypes);
    } else {
      storageTypes[name] = canonicalType(node).replace(/^struct /, "");
    }
  }
  function recordPaths(prefix, rec, records, storageTypes) {
    for (const field2 of rec.fields) {
      const path = `${prefix}.${field2.name}`;
      if (field2.canonical) storageTypes[path] = field2.canonical;
      if (field2.kind === "struct" && field2.type && Object.hasOwn(records, field2.type)) {
        recordPaths(path, records[field2.type], records, storageTypes);
      }
    }
  }
  function listed(file, node) {
    let cur = node;
    while ((cur == null ? void 0 : cur.kind) === "ExprWithCleanups" && (cur.inner ?? []).length === 1) {
      cur = cur.inner[0];
    }
    const [start, end] = bounds(cur);
    const finish = file.statementEnd(end);
    const [display, mapping] = file.display(start, end);
    return { cur, start, end, finish, source: finish > end ? display + ";" : display, mapping };
  }
  function callEffects(file, node) {
    if (node.kind === "UnaryExprOrTypeTraitExpr" || node.kind === "CXXNoexceptExpr") return "";
    if (node.kind === "CallExpr") return `(void)(${file.program.slice(...bounds(node))});`;
    return (node.inner ?? []).map((child) => callEffects(file, child)).filter(Boolean).join(" ");
  }
  function analyzeStatement(node, file, state, records, references, storageTypes, numbers, punningMem = null, scope = null, pointed = null) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
    const { cur, start, end, finish, source, mapping } = listed(file, node);
    let left = null;
    let declared = null;
    let outSuffix = null;
    let printed = null;
    let root = null;
    let nameOffset = null;
    let whole = false;
    let pointer = false;
    let emptyInitializer = false;
    let reference2 = false;
    let record = null;
    let size = null;
    let variable = null;
    let returns = false;
    let written = null;
    if (cur.kind === "DeclStmt") {
      const children = cur.inner ?? [];
      if (children.length === 1 && ((_a = children[0]) == null ? void 0 : _a.kind) === "CXXRecordDecl") {
        return new Statement({
          source,
          span: null,
          pane: source.replace(/;$/, ""),
          typeOnly: true,
          definition: children[0].completeDefinition ? [children[0].name, recordSource(file, start, finish)] : null
        });
      }
      if (children.length !== 1 || ((_b = children[0]) == null ? void 0 : _b.kind) !== "VarDecl") {
        throw new Unsupported("one scalar declaration per statement is required");
      }
      variable = children[0];
      if ((variable.inner ?? []).some((child) => (child.kind ?? "").endsWith("Attr"))) {
        throw new Unsupported("declaration attributes need a separate memory-layout visualization");
      }
      const spelling = typeSpelling(variable);
      reference2 = spelling.endsWith("&");
      if (reference2) {
        if (spelling.endsWith("&&")) {
          throw new Unsupported("rvalue references are not supported");
        }
        pointerDepth(referred(variable), records);
      } else {
        pointer = pointerDepth(variable, records) > 0;
        size = pointer ? POINTER_SIZE : ((_c = integerType(variable, records) ?? floatType(variable, records)) == null ? void 0 : _c.size) ?? null;
      }
      const aggregate = recordName(variable);
      record = !reference2 && !pointer && Object.hasOwn(records, aggregate) ? aggregate : null;
      written = variable.name ?? null;
      declared = written && scope ? scope.key(written) : written;
      if (!declared || declared.startsWith("__course_") || // A function's variables are in memory before their declarations run.
      !scope && Object.hasOwn(state, declared) || Object.hasOwn(references, declared)) {
        throw new Unsupported("unique variable names are required");
      }
      if (variable.storageClass || variable.constexpr) {
        throw new Unsupported("static and constexpr storage are outside this category");
      }
      if (!reference2 && declared) stored(storageTypes, declared, variable, record, records);
      nameOffset = ((_d = variable.loc) == null ? void 0 : _d.offset) ?? null;
      if (nameOffset === null) {
        throw new Unsupported("macro-expanded declarations are not supported");
      }
      const varChildren = variable.inner ?? [];
      root = varChildren.length > 0 ? varChildren[0] : null;
      if (root && root.kind === "InitListExpr" && (root.inner ?? []).length === 1 && (!record || !arrayType(record) && !pointerDepth(root.inner[0], records) && recordName(root.inner[0]) === record)) {
        root = root.inner[0];
      }
      while (reference2 && root && root.castKind === "NoOp" && (root.inner ?? []).length === 1) {
        root = root.inner[0];
      }
      const array = record !== null && arrayType(record) !== null;
      if (record && (!root || root.kind === "CXXConstructExpr" && (!root.inner || root.inner.length === 0))) {
        const pane2 = source.replace(/;$/, "");
        return new Statement({
          source,
          span: null,
          pane: pane2,
          value: filled(records[record], records),
          target: declared,
          declared,
          record,
          slot: [0, pane2.length],
          type: displayedType(variable)
        });
      }
      if (record && root && root.kind === "CXXConstructExpr" && (root.inner ?? []).length === 1) {
        root = root.inner[0];
      }
      emptyInitializer = !array && Boolean(root) && root.kind === "InitListExpr" && (!root.inner || root.inner.length === 0);
    } else if (cur.kind === "BinaryOperator" && cur.opcode === "=" || cur.kind === "CXXOperatorCallExpr" && (cur.inner ?? []).length === 3 && operatorName(cur) === "operator=" && Object.hasOwn(records, recordName(cur))) {
      const inner = cur.inner;
      left = inner[inner.length - 2];
      root = inner[inner.length - 1];
      pointerDepth(left, records);
      if (left.kind === "ParenExpr" && stripParentheses(left).kind === "DeclRefExpr") {
        throw new Unsupported("a parenthesized variable as assignment target is not supported");
      }
      const leftName = ((_e = left.referencedDecl) == null ? void 0 : _e.name) ?? "";
      whole = left.kind !== "DeclRefExpr" || Object.hasOwn(references, leftName) || Boolean(scope == null ? void 0 : scope.refs.has(leftName));
    } else if (cur.kind === "CompoundAssignOperator") {
      return analyzeCompound(cur, source, (offset) => mapping[offset - start], file, {
        state,
        records,
        references,
        storageTypes
      }, numbers, punningMem, scope);
    } else if (cur.kind === "CXXOperatorCallExpr") {
      const operands = coutOperands(cur);
      if (operands.length === 0) {
        throw new Unsupported("empty output expression");
      }
      root = operands[0];
      outSuffix = outputSuffix(operands.slice(1));
      printed = whitespace(root);
      if (((_f = stripCasts(root)) == null ? void 0 : _f.kind) === "StringLiteral") {
        throw new Unsupported("string literal output is not supported");
      }
      if (root.kind === "ImplicitCastExpr" && (root.castKind === "BitCast" || root.castKind === "NoOp") && typeSpelling(root) === "const void *" && (root.inner ?? []).length === 1) {
        root = root.inner[0];
      }
    } else if (scope && cur.kind === "ReturnStmt") {
      returns = true;
      root = ((_g = cur.inner) == null ? void 0 : _g[0]) ?? null;
      if ((root == null ? void 0 : root.kind) === "CXXConstructExpr" && ((_h = root.inner) == null ? void 0 : _h.length) === 1) root = root.inner[0];
    } else if (scope && cur.kind === "CallExpr") {
      root = cur;
    } else {
      throw new Unsupported(`unsupported statement: ${cur.kind}`);
    }
    if (root === null && returns) {
      const statement2 = new Statement({ source, span: null, pane: "return" });
      statement2.returns = true;
      return statement2;
    }
    if (root === null) {
      const pane2 = source.replace(/;$/, "").replace(/\s+$/, "");
      return new Statement({
        source,
        span: null,
        pane: pane2,
        target: declared,
        declared,
        pointer,
        slot: [0, pane2.length],
        type: displayedType(variable),
        size,
        shape: shapeOf(variable, records)
      });
    }
    const [first, last] = whole ? [start, bounds(cur)[1]] : bounds(root);
    const span = [mapping[first - start], mapping[last - start]];
    let [prefix, suffix] = paneParts(source, span, emptyInitializer);
    let removed = 0;
    if (record && arrayType(record)) {
      if (/[\w\]]$/.test(prefix.trimEnd())) prefix = prefix.trimEnd() + " = ";
      const name = mapping[nameOffset - start];
      if (name > 21) {
        removed = name;
        prefix = prefix.slice(removed);
      }
    }
    const text = source.slice(span[0], span[1]);
    const spelled = prefix + text + suffix;
    const braceSpaces = arrayType(canonicalType(root)) ? [...spelled.matchAll(new RegExp("(?<=\\{) +| +(?=\\})", "g"))] : [];
    const pane = braceSpaces.length ? spelled.replace(new RegExp("(?<=\\{) +| +(?=\\})", "g"), "") : spelled;
    function paneOffset(at) {
      return at - braceSpaces.reduce((total, space) => total + Math.max(0, Math.min(space[0].length, at - space.index)), 0);
    }
    function toPane(offset) {
      const position = mapping[offset - start];
      return paneOffset(position < span[0] ? position - removed : position - span[0] + prefix.length);
    }
    function locate(item) {
      const [b0, b1] = bounds(item);
      return [toPane(b0), toPane(b1)];
    }
    if (printed !== null) {
      if (whitespaceOutput(text) !== printed) {
        throw new Unsupported("whitespace output is supported as std::endl, '\\n', '\\t' or ' '");
      }
      return new Statement({
        source,
        span,
        pane,
        expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
        result: locate(root),
        outputSuffix: outSuffix,
        printed
      });
    }
    const evaluator = new Reductions(
      state,
      locate,
      records,
      references,
      storageTypes,
      numbers,
      file,
      punningMem,
      scope,
      pointed
    );
    const names = /* @__PURE__ */ new Set([...Object.keys(state), ...Object.keys(references)]);
    const typedFor = (conversions = []) => [
      ...left !== null ? typedParts(left, locate, names, records, conversions) : [],
      ...typedParts(root, locate, names, records, conversions)
    ].sort(compareTyped);
    if (reference2) {
      const bound = evaluator.lvalue(root);
      evaluator.respell(root, bound, pane.slice(...locate(root)));
      if (evaluator.temporary) {
        throw new Unsupported("a reference bound to a temporary is not supported");
      }
      return new Statement({
        source,
        span,
        pane,
        expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
        result: locate(root),
        reductions: evaluator.reductions,
        declared,
        bound,
        destination: [toPane(nameOffset), toPane(nameOffset) + written.length],
        typed: typedFor(),
        slot: [0, toPane(nameOffset) + written.length],
        type: displayedType(variable)
      });
    }
    let target = declared;
    let destination = null;
    let designation = [];
    let writePun = null;
    const designate = (left2, from) => {
      target = evaluator.lvalue(left2);
      writePun = evaluator.consumePun();
      destination = locate(left2);
      evaluator.respell(left2, target, pane.slice(...destination));
      let renamed = from;
      while (renamed < evaluator.reductions.length && evaluator.reductions[renamed].kind === "alias") {
        renamed++;
      }
      const walk2 = evaluator.reductions.slice(renamed);
      evaluator.reductions = [...evaluator.reductions.slice(from, renamed), ...evaluator.reductions.slice(0, from)];
      return walk2;
    };
    if (left !== null && !scope) designation = designate(left, 0);
    const [value] = evaluator.rvalue(root);
    const rhsTainted = evaluator.exprTainted;
    if (left !== null && scope) designation = designate(left, evaluator.reductions.length);
    evaluator.reductions.push(...designation);
    const typed = typedFor(
      evaluator.reductions.filter((r) => r.kind === "convert").map((r) => r.span)
    );
    let slot = null;
    if (declared) {
      destination = [toPane(nameOffset), toPane(nameOffset) + written.length];
      const extent = ((_i = /^ ?\[[^\]]*\]/.exec(pane.slice(destination[1]))) == null ? void 0 : _i[0]) ?? "";
      slot = [0, destination[1] + extent.length];
    } else if (outSuffix !== null && (value instanceof PoisonedValue && value.bytes.some((b) => typeof b === "number") || rhsTainted)) {
      throw new Unsupported("printing an endian-dependent punned value is not supported");
    } else if (outSuffix !== null && isPlainObject(value)) {
      throw new Unsupported("only integer and pointer output is supported");
    } else if (outSuffix !== null && ((_j = integerType(root)) == null ? void 0 : _j.size) === 1) {
      throw new Unsupported("std::cout prints a one-byte integer as a character");
    }
    const statement = new Statement({
      source,
      span,
      pane,
      expr: [paneOffset(prefix.length), paneOffset(prefix.length + text.length)],
      result: locate(root),
      value,
      reductions: evaluator.reductions,
      designation,
      target,
      destination,
      declared,
      pointer,
      record,
      outputSuffix: outSuffix,
      typed,
      slot,
      type: declared ? displayedType(variable) : null,
      size,
      shape: shapeOf(declared ? variable : root, records),
      signs: file.signs(start, end, toPane),
      pun: writePun,
      tainted: rhsTainted
    });
    statement.returns = returns;
    if (returns || outSuffix !== null) statement.effects = callEffects(file, cur);
    if (scope) statement.settled = evaluator.state;
    return statement;
  }
  function analyzeCompound(node, source, toSource, file, context, numbers, punningMem = null, scope = null) {
    var _a;
    const { state, records, references, storageTypes } = context;
    const spelling = node.opcode;
    const operator = spelling.slice(0, -1);
    if (!isTracedOperator(operator)) {
      throw new Unsupported(`unsupported compound assignment ${spelling}`);
    }
    const [left, right] = node.inner ?? [];
    if (!left || !right || pointerDepth(left, records) > 0) {
      throw new Unsupported("pointer arithmetic and comparison are not supported");
    }
    if (left.kind === "ParenExpr" && stripParentheses(left).kind === "DeclRefExpr") {
      throw new Unsupported("a parenthesized variable as assignment target is not supported");
    }
    const written = source.replace(/;$/, "").replace(/\s+$/, "");
    const [l0, l1] = bounds(left).map(toSource);
    const [r0] = bounds(right).map(toSource);
    const token = file.tokens.find((token2) => toSource(token2.start) >= l1);
    const t0 = token ? toSource(token.start) : -1;
    const alternative = written.slice(l1, r0).trim();
    if (["and_eq", "or_eq", "xor_eq"].includes(alternative)) {
      throw new Unsupported(`${alternative} is not supported; write ${spelling}`);
    }
    if (t0 < 0 || t0 + spelling.length > r0 || written.slice(t0, t0 + spelling.length) !== spelling) {
      throw new Unsupported("macro-expanded statements are not supported");
    }
    const t1 = t0 + spelling.length;
    const copied = written.slice(l0, l1);
    let top = right;
    while (top.kind === "ImplicitCastExpr" && ((_a = top.inner) == null ? void 0 : _a.length) === 1) top = top.inner[0];
    const grouped = top.kind === "BinaryOperator" && needsGroup(operator, top.opcode);
    const opened = openCompound(written, [t0, t1], copied, operator, grouped);
    const pane = opened.text;
    const toPane = (offset) => {
      const at = toSource(offset);
      return at >= opened.from ? at - opened.from + opened.right : at;
    };
    const locate = (item) => {
      const [b0, b1] = bounds(item);
      return [toPane(b0), toPane(b1)];
    };
    const copy = opened.left;
    const result = [copy[0], pane.length];
    const head = written.slice(0, t0).trimEnd().length;
    const fold = [
      [head, copy[0], written.slice(head, t0)],
      [copy[0], copy[1], spelling],
      [copy[1], opened.right, written.slice(t1, opened.from)],
      ...grouped ? [[pane.length - 1, pane.length, ""]] : []
    ];
    const evaluator = new Reductions(state, locate, records, references, storageTypes, numbers, file, punningMem, scope);
    const names = /* @__PURE__ */ new Set([...Object.keys(state), ...Object.keys(references)]);
    const typed = [
      ...typedParts(left, locate, names, records),
      ...typedParts(right, locate, names, records)
    ].sort(compareTyped);
    const evaluated = scope ? evaluator.compoundOperand(node) : null;
    const target = evaluator.lvalue(left);
    if (evaluator.consumePun()) {
      throw new Unsupported("compound assignment through a punned pointer is not supported");
    }
    evaluator.respell(left, target, copied);
    const group = grouped ? [opened.right - 1, pane.length] : null;
    const value = evaluator.compound(node, target, copy, result, group, evaluated);
    const [first, last] = bounds(node).map(toSource);
    const statement = new Statement({
      source,
      span: [first, last],
      pane,
      fold,
      expr: result,
      result,
      value,
      reductions: evaluator.reductions,
      target,
      destination: locate(left),
      typed,
      shape: shapeOf(left, records),
      signs: file.signs(bounds(node)[0], bounds(node)[1], toPane)
    });
    if (scope) statement.settled = evaluator.state;
    return statement;
  }
  function storedAt(value, path, newValue) {
    if (path.length === 0) {
      return newValue;
    }
    const struct2 = value;
    return { ...struct2, [path[0]]: storedAt(fieldOf(struct2, path[0]), path.slice(1), newValue) };
  }
  function storeResult(statement, state, punningMem = null) {
    if (punningMem && statement.target !== null) {
      if (statement.pun) {
        if (typeof statement.value !== "number") {
          throw new Unsupported("storing a non-numeric value through a punned pointer is not supported");
        }
        return punningMem.writePun(statement.target, statement.pun, statement.value, state);
      }
      punningMem.writeVar(statement.target, statement.value, statement.tainted);
    }
    const after = { ...state };
    if (statement.target !== null) {
      const [owner, ...path] = statement.target.split(".");
      after[owner] = storedAt(after[owner], path, statement.value);
    }
    return after;
  }
  const AKA = String.raw`(?: \(aka '[^']+'\))?`;
  const MISMATCHES = [
    {
      pattern: String.raw`cannot initialize a variable of type '(?<to>[^']+)'${AKA} with an? \w+ of type '(?<from>[^']+)'`,
      assigns: false
    },
    {
      pattern: String.raw`assigning to '(?<to>[^']+)'${AKA} from (?:incompatible type )?'(?<from>[^']+)'`,
      assigns: true
    },
    { pattern: String.raw`no viable conversion from '(?<from>[^']+)'${AKA} to '(?<to>[^']+)'`, assigns: false },
    // A struct on the left: overload resolution fails, and the note names the types.
    {
      pattern: String.raw`no viable overloaded '='; note: .*?no known conversion from '(?<from>[^']+)'${AKA} ` + String.raw`to '(?:const )?(?<to>[^'&]+?)(?: &)?' for 1st argument`,
      assigns: true
    }
  ].map(({ pattern, assigns }) => ({ pattern: new RegExp(pattern), assigns }));
  function cutMismatch(file, error, frontend) {
    var _a, _b, _c, _d, _e;
    const match = MISMATCHES.map(({ pattern, assigns }) => ({ found: pattern.exec(error.message), assigns })).find(({ found: found2 }) => found2);
    const found = (_a = match == null ? void 0 : match.found) == null ? void 0 : _a.groups;
    const at = error.offset;
    if (!found || at === null) throw error;
    const { tokens, program } = file;
    let point = tokens.findIndex((token) => token.start === at);
    if (point < 0) throw error;
    const finish = tokens.findIndex((token, i) => i > point && token.kind === "semi");
    if (finish < 0) throw error;
    const tail = tokens.slice(finish + 1).map((token) => program.slice(token.start, token.end)).join(" ");
    if (tail !== (file.fragment ? "" : "}") && tail !== (file.fragment ? "return 0 ;" : "return 0 ; }")) {
      throw error;
    }
    let begin = point - 1;
    while (begin >= file.bodyStart && tokens[begin].kind !== "semi") begin--;
    if (begin < file.bodyStart) throw error;
    const start = tokens[begin + 1].start;
    if (tokens[point].kind === "equal") {
      point++;
    } else if (((_b = tokens[point - 1]) == null ? void 0 : _b.kind) !== "equal" && ((_c = tokens[point - 1]) == null ? void 0 : _c.kind) !== "l_brace") {
      if (tokens[point].kind !== "identifier" || ((_d = tokens[point + 1]) == null ? void 0 : _d.kind) !== "equal") throw error;
      point += 2;
    }
    const braced = tokens[point - 1].kind === "l_brace" && tokens[finish - 1].kind === "r_brace";
    const end = tokens[finish].end;
    const [source, mapping] = file.display(start, end);
    const span = [mapping[tokens[point].start - start], mapping[tokens[finish - (braced ? 2 : 1)].end - start]];
    const [prefix, suffix] = paneParts(source, span, false);
    const slot = prefix.trimEnd().replace(/=$/, "").trimEnd();
    if (suffix.trim() || !slot || source.includes('"') || source.includes("'")) throw error;
    const text = source.slice(...span);
    const equal = tokens[point - 1].kind === "equal" ? point - 1 : point - 2;
    const assigned = match.assigns && ((_e = tokens[equal]) == null ? void 0 : _e.kind) === "equal" ? program.slice(start, tokens[equal].start).trimEnd() : null;
    const selfAssigned = assigned === null ? null : file.replaced(tokens[equal + 1].start, tokens[finish - 1].end, assigned, frontend);
    const valueText = program.slice(tokens[point].start, tokens[finish - (braced ? 2 : 1)].end);
    const [given, needed] = expressionTypes(
      file,
      start,
      end,
      assigned === null ? [valueText] : [valueText, assigned],
      frontend
    );
    return [
      file.without(start, end, frontend),
      {
        source,
        span,
        pane: prefix + text,
        slot: [0, slot.length],
        value: [prefix.length, prefix.length + text.length],
        needed: needed ?? displayed(found.to),
        given: given ?? displayed(found.from),
        walk: null
      },
      selfAssigned
    ];
  }
  function expressionTypes(file, start, end, expressions, frontend) {
    try {
      const probe = file.replaced(start, end, expressions.map((text) => `(void)(${text});`).join(" "), frontend);
      const [ast] = probe.ast(frontend);
      resolveArrayAliases(ast);
      spellTypes(ast, probe);
      return (ast.inner ?? []).filter((node) => node.kind === "CStyleCastExpr" && node.castKind === "ToVoid").slice(-expressions.length).map((node) => displayedType(node.inner[0]));
    } catch (error) {
      if (error instanceof Unsupported) return [];
      throw error;
    }
  }
  function walkSlot(selfAssigned, mismatch, frontend) {
    var _a;
    let statements;
    try {
      [statements] = analyzeSource(selfAssigned, frontend);
    } catch (error) {
      if (error instanceof Unsupported) return null;
      throw error;
    }
    const statement = statements[statements.length - 1];
    const [start, end] = mismatch.slot;
    const slot = mismatch.pane.slice(start, end);
    if (((_a = statement.destination) == null ? void 0 : _a[0]) !== start || statement.pane.slice(start, end) !== slot) return null;
    return {
      reductions: statement.designation,
      typed: statement.typed.filter(([span]) => start <= span[0] && span[1] <= end),
      signs: statement.signs
    };
  }
  function recordSource({ program }, start, finish) {
    const line = Math.max(program.lastIndexOf("\n", start - 1), program.lastIndexOf("\r", start - 1)) + 1;
    const indent = program.slice(line, start);
    return dedent((/^[ \t]*$/.test(indent) ? indent : "") + program.slice(start, finish).replace(/\r\n?/g, "\n"));
  }
  function integerAliases(node, found = {}) {
    if (node.type) {
      const name = bareSpelling(displayedType(node));
      const canonical = bareSpelling(canonicalType(node));
      if (!integerSpelled(name) && Object.hasOwn(INTEGERS, canonical)) found[name] = canonical;
    }
    for (const child of node.inner ?? []) {
      if (child) integerAliases(child, found);
    }
    return found;
  }
  function opensStdAt(file, node) {
    var _a, _b;
    return node.kind === "DeclStmt" && ((_b = (_a = node.inner) == null ? void 0 : _a[0]) == null ? void 0 : _b.kind) === "UsingDirectiveDecl" && opensStdNamespace(file.tokenText(...bounds(node)));
  }
  function opensStdNamespace(directive) {
    return directive === "usingnamespacestd;" || directive === "usingnamespace::std;";
  }
  function buildPunningMemory(inner, records) {
    var _a, _b;
    let cursor = FIRST_ADDRESS;
    const specs = [];
    for (const node of inner) {
      if (node.kind !== "DeclStmt") continue;
      const children = node.inner ?? [];
      if (children.length === 1 && ((_a = children[0]) == null ? void 0 : _a.kind) === "CXXRecordDecl") {
        throw new Unsupported("punning traces support integer and pointer variables only");
      }
      if (children.length !== 1 || ((_b = children[0]) == null ? void 0 : _b.kind) !== "VarDecl") continue;
      const v = children[0];
      const spelling = typeSpelling(v);
      if (spelling.endsWith("&")) {
        throw new Unsupported("punning traces support integer and pointer variables only");
      }
      const depth = pointerDepth(v, records);
      const intInfo = depth === 0 ? integerType(v, records) : null;
      if (depth === 0 && !intInfo || depth > 1) {
        throw new Unsupported("punning traces support integer and single-level pointer variables only");
      }
      if (depth === 1) {
        const base = canonicalType(v).replace(/\s*\*$/, "").trim();
        if (base !== "void" && !integerNamed(base, records)) {
          throw new Unsupported("punning traces support pointers to integers or void* only");
        }
      }
      const size = depth > 0 ? POINTER_SIZE : intInfo.size;
      cursor = Math.ceil(cursor / size) * size;
      specs.push({
        name: v.name ?? "",
        address: cursor,
        size,
        pointer: depth > 0,
        signed: intInfo ? intInfo.signed : false
      });
      cursor += size;
    }
    return new PunningMemory(specs);
  }
  function analyzeSource(file, frontend, punning = false, [ast, globalCount] = file.ast(frontend), ascending = false) {
    var _a, _b;
    resolveArrayAliases(ast);
    spellTypes(ast, file);
    const records = layoutsFromFrontend(ast, file.program, frontend);
    const statements = [];
    const states = [];
    let state = {};
    const references = {};
    const storageTypes = {};
    const numbers = new ClangNumbers(frontend);
    const inner = ast.inner ?? [];
    const punningMem = punning ? buildPunningMemory(inner, records) : null;
    let opensStd = false;
    for (let i = 0; i < inner.length; i++) {
      const node = inner[i];
      if (node.kind === "ReturnStmt") {
        const children = node.inner ?? [];
        if (children.length === 1 && ((_a = children[0]) == null ? void 0 : _a.kind) === "IntegerLiteral" && ((_b = children[0]) == null ? void 0 : _b.value) === "0" && i === inner.length - 1) {
          continue;
        }
        throw new Unsupported("only a final return 0 is supported");
      }
      if (opensStdAt(file, node)) {
        opensStd = true;
        continue;
      }
      const pointed = (pointer) => {
        const { variables } = laidOut(statements, records, punningMem, false, ascending);
        return pointedCell(
          pointer.target,
          pointer.ahead,
          addresses(variables),
          sizes(variables),
          leaves(variables)
        );
      };
      const statement = analyzeStatement(
        node,
        file,
        state,
        records,
        references,
        storageTypes,
        numbers,
        punningMem,
        null,
        pointed
      );
      statement.global = i < globalCount;
      statement.opensStd = opensStd;
      opensStd = false;
      statements.push(statement);
      if (statements.length > MAX_STATEMENTS) {
        throw new Unsupported("too many statements");
      }
      state = punningMem ? storeResult(statement, state, punningMem) : hooks.after(statement, state);
      states.push(state);
      if (statement.bound && statement.declared) {
        references[statement.declared] = statement.bound;
      }
      if (Object.keys(state).length > MAX_VARIABLES) {
        throw new Unsupported("too many variables");
      }
    }
    if (Object.keys(state).length === 0) {
      throw new Unsupported("a variable timeline requires at least one variable");
    }
    return [statements, records, integerAliases(ast), punningMem, states];
  }
  const MAX_CALL_STATEMENTS = 30;
  const MAX_LIVE_VARIABLES = 12;
  const BOOKKEEPING = 16;
  const INDENT = "    ";
  class Scope {
    constructor(program, frame, refs2 = /* @__PURE__ */ new Set()) {
      __publicField(this, "program");
      __publicField(this, "frame");
      __publicField(this, "refs");
      this.program = program;
      this.frame = frame;
      this.refs = refs2;
    }
    /** The variable `name` in memory: `name@frame`, or just `name` in main. */
    key(name) {
      return this.frame === "main" ? name : `${name}@${this.frame}`;
    }
  }
  function slotOf(node, param, records) {
    var _a;
    const name = node.name;
    if (!name) throw new Unsupported("unnamed parameters are not supported");
    const spelling = typeSpelling(node);
    if (spelling.endsWith("&&")) throw new Unsupported("rvalue references are not supported");
    const ref = spelling.endsWith("&");
    if (ref && !param) throw new Unsupported("a reference variable in a program with functions is not supported");
    const pointer = pointerDepth(ref ? referred(node) : node, records) > 0 || ref;
    const aggregate = recordName(node);
    const record = !pointer && Object.hasOwn(records, aggregate) ? aggregate : null;
    const size = pointer ? POINTER_SIZE : record ? records[record].size : (_a = integerType(node, records) ?? floatType(node, records)) == null ? void 0 : _a.size;
    if (!size) throw new Unsupported("only integer, floating, pointer and struct variables are supported");
    const alignment = record ? records[record].alignment : size;
    return { name, node, size, alignment, pointer, ref, record, param };
  }
  function body(fn) {
    return (fn.inner ?? []).find((child) => child.kind === "CompoundStmt");
  }
  class Program {
    constructor(file, records, numbers) {
      __publicField(this, "functions", /* @__PURE__ */ new Map());
      /** The listing, and the span of each statement's expression in its line. */
      __publicField(this, "source", []);
      __publicField(this, "spans", []);
      __publicField(this, "frames", []);
      /** Each variable's address, by its key. */
      __publicField(this, "addresses", {});
      /** The output statements of the functions, left out of the replay but for their calls. */
      __publicField(this, "silenced", []);
      /** Whether a run read a local no one wrote, which compile-time replay cannot evaluate. */
      __publicField(this, "indeterminate", false);
      /** Each scalar variable's size, by its key. */
      __publicField(this, "sizes", {});
      /** Every placed object's size, including aggregates, by its key. */
      __publicField(this, "objectSizes", {});
      /** What gone frames left in memory: a number at an address, of a size. */
      __publicField(this, "left", /* @__PURE__ */ new Map());
      __publicField(this, "storageTypes", {});
      /** Where each frame's variables end. */
      __publicField(this, "tops", /* @__PURE__ */ new Map());
      __publicField(this, "running", []);
      __publicField(this, "calls", /* @__PURE__ */ new Map());
      __publicField(this, "executed", 0);
      __publicField(this, "file");
      __publicField(this, "records");
      __publicField(this, "numbers");
      this.file = file;
      this.records = records;
      this.numbers = numbers;
    }
    /** Lists the function `node` with the statements of its `statements`, by default its body. */
    define(node, statements = body(node).inner ?? []) {
      var _a;
      const params = (node.inner ?? []).filter((child) => child.kind === "ParmVarDecl");
      if (params.some((param) => {
        var _a2;
        return (_a2 = param.inner) == null ? void 0 : _a2.length;
      })) throw new Unsupported("default arguments are not supported");
      const result = (((_a = node.type) == null ? void 0 : _a.qualType) ?? "").replace(/\s*\(.*$/, "");
      if (result.endsWith("&")) throw new Unsupported("returning a reference is not supported");
      const opening = bounds(body(node))[0];
      const header = this.file.display(bounds(node)[0], this.file.tokens.filter((token) => token.end <= opening).at(-1).end)[0];
      const line = this.list(`${header} {`);
      const lines = statements.map((statement) => {
        const { cur, start, finish, source } = listed(this.file, statement);
        if (cur.kind === "CXXOperatorCallExpr" && operatorName(cur) === "operator<<") {
          this.silenced.push({ span: [start, finish], effects: callEffects(this.file, cur) });
        }
        return this.list(INDENT + source);
      });
      const info = {
        name: node.name ?? "",
        params: params.map((param) => slotOf(param, true, this.records)),
        locals: statements.flatMap((statement) => {
          var _a2;
          return statement.kind === "DeclStmt" && ((_a2 = statement.inner) == null ? void 0 : _a2.length) === 1 && statement.inner[0].kind === "VarDecl" ? [slotOf(statement.inner[0], false, this.records)] : [];
        }),
        body: statements,
        returnsValue: result !== "void",
        line,
        lines,
        end: this.list("}")
      };
      if (info.name !== "main") this.functions.set(info.name, info);
      return info;
    }
    /** Runs `main`, the statements after `opensStd` with `using namespace std;` before them. */
    run(main, opensStd) {
      const scope = new Scope(this, "main");
      this.frames.push({ id: "main", fn: main, base: null });
      this.tops.set("main", this.place(scope, main.locals, FIRST_ADDRESS));
      return this.execute(main, scope, this.declared(scope, main.locals, {}), opensStd);
    }
    /**
     * Runs `fn`, called from `caller` with `passed` in memory `state`: the run, and memory once
     * its frame is gone.
     */
    invoke(fn, passed, state, caller) {
      if (this.running.includes(fn.name)) throw new Unsupported("recursion is not supported");
      const count = (this.calls.get(fn.name) ?? 0) + 1;
      this.calls.set(fn.name, count);
      const frame = `${fn.name}#${count}`;
      const scope = new Scope(this, frame, new Set(fn.params.filter((param) => param.ref).map((param) => param.name)));
      const base = alignUp(this.tops.get(caller), POINTER_SIZE);
      this.frames.push({ id: frame, fn, base });
      this.tops.set(frame, this.place(scope, [...fn.params, ...fn.locals], base + BOOKKEEPING));
      const allocated = this.declared(scope, fn.params, state);
      const passing = { ...allocated, ...Object.fromEntries(passed.map((arg) => [scope.key(arg.param.name), arg.value])) };
      this.running.push(fn.name);
      const { statements, returned, finished } = this.execute(fn, scope, this.declared(scope, fn.locals, passing));
      this.running.pop();
      if (fn.returnsValue && !returned) throw new Unsupported(`${fn.name} must end with a return`);
      const value = fn.returnsValue ? returned.value : void 0;
      const own = (name) => name.split(".")[0].endsWith(`@${frame}`);
      const after = Object.fromEntries(Object.entries(finished).filter(([name]) => !own(name)));
      const dangles = (item) => item instanceof Pointer ? item.target !== null && own(item.target) : isPlainObject(item) && Object.values(item).some(dangles);
      if (dangles(value) || Object.values(after).some(dangles)) {
        throw new Unsupported("a pointer to a local variable outlives its function");
      }
      this.leave([...fn.params, ...fn.locals].map((slot) => scope.key(slot.name)), finished);
      const activation = { frame, fn, scope, allocated, statements, implicit: !returned, finished, value };
      return { activation, after };
    }
    /**
     * The number a gone frame left where variable `key` now is, of its size, if one did: what
     * reading it before writing it gets on a typical unoptimised build.
     */
    leftover(key) {
      const held = this.left.get(this.addresses[key]);
      return held && held.size === this.sizes[key] ? held.value : null;
    }
    /** Memory as a frame with variables `keys` leaves it: each scalar's number stays behind. */
    leave(keys, finished) {
      for (const key of keys) {
        this.leaveValue(key, finished[key]);
      }
    }
    leaveValue(key, value) {
      var _a;
      if (isPlainObject(value)) {
        for (const [member, item] of Object.entries(value)) {
          this.leaveValue(`${key}.${member}`, item);
        }
        return;
      }
      const address = this.addresses[key];
      const size = this.sizes[key];
      if (size === void 0) return;
      if (value === null && ((_a = this.left.get(address)) == null ? void 0 : _a.size) === size) return;
      for (const [at, held] of this.left) {
        if (at < address + size && address < at + held.size) this.left.delete(at);
      }
      if (typeof value === "number") this.left.set(address, { size, value });
    }
    /** Runs the statements of `fn` from `state`: each with memory around it, and the `return`. */
    execute(fn, scope, state, opensStd = /* @__PURE__ */ new Set()) {
      const statements = [];
      let returned = null;
      const limit = (live) => {
        if (Object.keys(live).length > MAX_LIVE_VARIABLES) throw new Unsupported("too many variables");
      };
      limit(state);
      fn.body.forEach((node, i) => {
        const live = flatten(state);
        const pointed = (pointer) => pointedCell(pointer.target, pointer.ahead, this.addresses, this.objectSizes, live);
        const statement = analyzeStatement(
          node,
          this.file,
          state,
          this.records,
          {},
          this.storageTypes,
          this.numbers,
          null,
          scope,
          pointed
        );
        statement.opensStd = opensStd.has(node);
        if (statement.typeOnly) throw new Unsupported("a struct definition inside a function is not supported");
        if (statement.returns && i !== fn.body.length - 1) {
          throw new Unsupported("a return before the end of a function is not supported");
        }
        if (statement.returns && fn.name === "main" && statement.value !== 0) {
          throw new Unsupported("only a final return 0 is supported");
        }
        const after = hooks.after(statement, statement.settled ?? state);
        const line = fn.lines[i];
        statements.push({ statement, line, before: state, after });
        this.spans[line] = statement.span && [statement.span[0] + INDENT.length, statement.span[1] + INDENT.length];
        if (++this.executed > MAX_CALL_STATEMENTS) throw new Unsupported("too many statements");
        limit(after);
        if (statement.returns) returned = statement;
        state = after;
      });
      return { statements, returned, finished: state };
    }
    /** Memory with `slots` of `scope` declared, not yet holding values. */
    declared(scope, slots, state) {
      const result = { ...state };
      for (const slot of slots) {
        const key = scope.key(slot.name);
        result[key] = slot.record ? filled(this.records[slot.record], this.records) : null;
        if (!slot.ref) stored(this.storageTypes, key, slot.node, slot.record, this.records);
      }
      return result;
    }
    /** Lays out `slots` of `scope` upward from `start`; returns where they end. */
    place(scope, slots, start) {
      let cursor = start;
      for (const slot of slots) {
        cursor = alignUp(cursor, slot.alignment);
        const key = scope.key(slot.name);
        this.addresses[key] = cursor;
        this.objectSizes[key] = slot.size;
        if (slot.record) {
          this.placeFields(key, cursor, this.records[slot.record]);
        } else {
          this.sizes[key] = slot.size;
        }
        cursor += slot.size;
      }
      return cursor;
    }
    placeFields(prefix, base, record) {
      for (const field2 of record.fields) {
        const path = `${prefix}.${field2.name}`;
        const address = base + field2.offset;
        this.addresses[path] = address;
        this.objectSizes[path] = field2.size;
        if (field2.kind === "struct" && field2.type && Object.hasOwn(this.records, field2.type)) {
          this.placeFields(path, address, this.records[field2.type]);
        } else {
          this.sizes[path] = field2.size;
        }
      }
    }
    list(text) {
      this.source.push(text);
      this.spans.push(null);
      return this.source.length - 1;
    }
  }
  function alignUp(at, alignment) {
    return Math.ceil(at / alignment) * alignment;
  }
  function traceCalls(file, frontend, options, parsed) {
    if (options.types || options.bits || options.punning) {
      throw new Unsupported("a program with functions is traced without types, bits or punning");
    }
    const [ast, globalCount, definitions, mainNode] = parsed;
    resolveArrayAliases(ast);
    definitions.forEach(resolveArrayAliases);
    const records = layoutsFromFrontend(ast, file.program, frontend, { functions: definitions });
    const numbers = new ClangNumbers(frontend);
    const inner = ast.inner ?? [];
    const structs = Object.fromEntries(inner.slice(0, globalCount).flatMap((node) => {
      const { definition } = analyzeStatement(node, file, {}, records, {}, {}, numbers);
      return definition ? [definition] : [];
    }));
    const program = new Program(file, records, numbers);
    definitions.forEach((definition) => program.define(definition));
    const statements = [];
    const opensStd = /* @__PURE__ */ new Set();
    let opening = false;
    for (const node of inner.slice(globalCount)) {
      if (opensStdAt(file, node)) {
        opening = true;
        continue;
      }
      if (opening) opensStd.add(node);
      opening = false;
      statements.push(node);
    }
    const main = program.define(mainNode, statements);
    const { statements: executed, returned, finished } = program.run(main, opensStd);
    const defined = executed.findIndex((run) => run.statement.undefined);
    const replayed = defined < 0 ? executed : executed.slice(0, defined);
    if (!program.indeterminate) verifyReplay(
      frontend,
      file.replayPreambleWith(definitions, program.silenced),
      replaySteps(replayed.map((run) => run.statement), replayed.map((run) => run.after))
    );
    const colors = /* @__PURE__ */ new Map();
    const shades = {};
    const variables = program.frames.flatMap(({ id, fn }) => [...fn.params, ...fn.locals].map((slot) => {
      const shared = `${fn.name} ${slot.name}`;
      if (!colors.has(shared)) colors.set(shared, colors.size);
      const color = colors.get(shared);
      const address = program.addresses[id === "main" ? slot.name : `${slot.name}@${id}`];
      const { name } = slot;
      const variable = slot.record ? struct(name, records[slot.record].name, address, slot.size, traceFields(records[slot.record], records, shades), color) : {
        ...scalar(
          name,
          address,
          slot.size,
          slot.pointer ? "ptr" : "int",
          color,
          null,
          !slot.pointer && floatType(slot.node, records) !== null
        ),
        ...slot.ref ? { ref: true } : {}
      };
      if (id !== "main") variable.frame = id;
      if (slot.param) variable.param = true;
      return variable;
    }));
    if (variables.length === 0) throw new Unsupported("a variable timeline requires at least one variable");
    const renderer = new Renderer(addresses(variables), leaves(variables), sizes(variables));
    for (const run of executed) renderer.statement(run.line, run.statement, run.before, run.after);
    if (!returned) renderer.add(main.end, new Pane("return 0"), null, finished);
    renderer.steps[renderer.steps.length - 1].hold = 3;
    const result = {
      format: FORMAT,
      source: program.source,
      spans: program.spans,
      frames: program.frames.map(({ id, fn, base }) => ({
        id,
        fn: fn.name,
        line: fn.line,
        end: fn.end,
        ...base === null ? {} : { base }
      })),
      variables,
      steps: renderer.steps
    };
    if (Object.keys(structs).length > 0) result.types = structs;
    validated(result);
    return result;
  }
  function floorDiv(a, b) {
    return Math.floor(a / b);
  }
  function pyMod(a, b) {
    return (a % b + b) % b;
  }
  function normalizeAddresses(addresses2, sizes2) {
    const alignment = Math.max(...Object.values(sizes2));
    const lowest = Math.min(...Object.values(addresses2));
    const base = lowest - pyMod(lowest, alignment);
    const result = {};
    for (const [name, address] of Object.entries(addresses2)) {
      result[name] = FIRST_ADDRESS + address - base;
    }
    return result;
  }
  function replaySteps(statements, states) {
    return statements.map((statement, i) => {
      const checks = [];
      for (const [name, value] of Object.entries(flatten(states[i]))) {
        if (value === null) continue;
        const path = codeName(name);
        if (value instanceof Pointer) {
          const pointee2 = value.target && `&${codeName(value.target)}${value.ahead ? ` + ${value.ahead}` : ""}`;
          checks.push(pointee2 ? `__course_points_to(${path}, ${pointee2})` : `${path} == nullptr`);
        } else if (typeof value === "number") {
          const literal = Number.isSafeInteger(value) && !Object.is(value, -0) ? numberSpelling(value, "long long") : numberSpelling(value, "double");
          checks.push(`__course_equal(${path}, ${literal})`);
        }
      }
      if (statement.bound && statement.declared) {
        checks.push(`__course_points_to(&${statement.declared}, &${codeName(statement.bound)})`);
      }
      const omitted = statement.outputSuffix !== null || statement.returns;
      return {
        source: omitted ? statement.effects : statement.source,
        global: statement.global,
        opensStd: statement.opensStd,
        checks
      };
    });
  }
  function spaceless(text) {
    return text.replace(/\s+/g, "");
  }
  class Pane {
    constructor(text, typed = [], slot = null, fold = null) {
      __publicField(this, "original");
      __publicField(this, "edits");
      // The typed parts, in original coordinates; `slot` is one of them.
      __publicField(this, "typed");
      __publicField(this, "slot");
      __publicField(this, "fold");
      this.fold = fold ?? [];
      this.edits = this.fold.map((edit) => [...edit]);
      this.original = text;
      this.typed = [...typed];
      this.slot = slot;
    }
    /**
     * Show the original text the fold hid, with `[start, end)` replaced; returns the span that
     * `[start, end)` covered in the folded text.
     */
    unfold(start, end, newText, type) {
      const span = this.locate(start, end);
      this.edits = this.edits.filter((edit) => !this.fold.some(([s, e]) => s === edit[0] && e === edit[1]));
      this.fold = [];
      this.replace(start, end, newText, type);
      return span;
    }
    /** The typed parts of the current text, in order. */
    get types() {
      return [...this.typed].sort(compareTyped).map(([[start, end], type]) => {
        const part = { span: this.locate(start, end), type };
        if (this.slot && this.slot[0] === start && this.slot[1] === end) part.slot = true;
        return part;
      });
    }
    /** Whether `[start, end)` lies strictly inside one of the pane's typed parts. */
    insideTyped(start, end) {
      const same = ([begin, finish]) => begin === start && finish === end;
      return this.typed.some(([span]) => span[0] <= start && end <= span[1] && !same(span));
    }
    /**
     * The original `[start, end)` is now one value of `type`: its parts are no longer. Inside a
     * typed part (the `rs` of `rs.f`) nothing changes: the part keeps its type.
     */
    retype(start, end, type) {
      var _a;
      const same = ([begin, finish]) => begin === start && finish === end;
      if (this.insideTyped(start, end)) return;
      const kept = type || ((_a = this.typed.find(([span]) => same(span))) == null ? void 0 : _a[1]);
      this.typed = this.typed.filter(([span]) => !(start <= span[0] && span[1] <= end));
      if (kept) this.typed.push([[start, end], kept]);
    }
    get text() {
      const parts = [];
      let cursor = 0;
      for (const [start, end, newText] of this.edits) {
        parts.push(this.original.slice(cursor, start), newText);
        cursor = end;
      }
      return parts.join("") + this.original.slice(cursor);
    }
    locate(start, end) {
      const shift = (at) => {
        let delta = 0;
        for (const [begin, finish, newText] of this.edits) {
          if (finish <= at) {
            delta += newText.length - (finish - begin);
          }
        }
        return at + delta;
      };
      return [shift(start), shift(end)];
    }
    read(start, end) {
      const [first, last] = this.locate(start, end);
      return this.text.slice(first, last);
    }
    /**
     * Replace the original `[start, end)`; returns the span it covered in the old text. The new
     * text has `type`, or keeps the type the span had as a whole.
     */
    replace(start, end, newText, type = null) {
      const span = this.locate(start, end);
      this.retype(start, end, type);
      const filtered = this.edits.filter((edit) => !(start <= edit[0] && edit[1] <= end));
      filtered.push([start, end, newText]);
      filtered.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      this.edits = filtered;
      return span;
    }
  }
  function valuesEqual(a, b) {
    if (a === b) return true;
    if (a instanceof Pointer && b instanceof Pointer) {
      return a.target === b.target && a.ahead === b.ahead;
    }
    if (isPlainObject(a) && isPlainObject(b)) {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      return ka.length === kb.length && ka.every((k) => valuesEqual(a[k], b[k]));
    }
    return false;
  }
  class Renderer {
    constructor(addresses2, cells, sizes2, hasReferences = false, types = false) {
      __publicField(this, "addresses");
      __publicField(this, "cells");
      __publicField(this, "sizes");
      // Types are drawn only where an example asks for them: elsewhere they are noise.
      __publicField(this, "types");
      __publicField(this, "refs");
      __publicField(this, "order");
      __publicField(this, "steps");
      __publicField(this, "stdout");
      /** The running function's frame, and the callers waiting for it, outermost first. */
      __publicField(this, "frame", "main");
      __publicField(this, "stack", []);
      this.addresses = addresses2;
      this.cells = cells;
      this.sizes = sizes2;
      this.types = types;
      this.refs = hasReferences ? {} : null;
      const keys = Object.keys(cells);
      this.order = keys.sort((a, b) => addresses2[a] - addresses2[b]);
      this.steps = [];
      this.stdout = "";
    }
    printed(pointer) {
      const address = this.stored(pointer);
      return address ? `0x${address.toString(16).padStart(16, "0")}` : "0";
    }
    /** The cell `pointer` points at: past the end of an array, whatever lies there, if anything. */
    pointedCell(pointer, cells = this.cells) {
      return pointer.target && pointedCell(pointer.target, pointer.ahead, this.addresses, this.sizes, cells);
    }
    /**
     * A value as the pane spells it. The records nested in it carry their names, as `{1, N{2, 3}}`,
     * and so does the record itself when `named`, where nothing else in the pane names its type.
     */
    show(value, shape, named = false) {
      if (value instanceof PoisonedValue) return value.text;
      if (isPlainObject(value)) {
        const record = shape !== null && typeof shape === "object" ? shape : null;
        const fields = (record == null ? void 0 : record.fields) ?? {};
        return `${named && (record == null ? void 0 : record.record) || ""}{${Object.entries(value).map(([field2, item]) => this.show(item, fields[field2] ?? null, true)).join(", ")}}`;
      }
      const val = this.stored(value);
      if (typeof val !== "number") return String(val);
      return displayNumber(val, typeof shape === "number" ? shape : null);
    }
    stored(value) {
      if (value instanceof Pointer) {
        return value.target ? addressOf(value.target, value.ahead, this.addresses, this.sizes) : 0;
      }
      if (value instanceof PoisonedValue) {
        return value.text;
      }
      if (typeof value !== "number") throw new Error("only an integer or a pointer is stored in a cell");
      return value;
    }
    add(line, pane, expr, state, op = null, hold = 1) {
      const view = { text: pane.text, expr: expr && pane.locate(expr[0], expr[1]), types: pane.types };
      this.push(line, view, state, op, hold);
    }
    /** A step that shows `view`, a pane the `Pane` holds no edits for. */
    push(line, view, state, op, hold = 1) {
      const flat = flatten(state);
      const values = {};
      for (const name of this.order) {
        values[name] = !Object.hasOwn(flat, name) ? null : flat[name] === null ? UNKNOWN : this.stored(flat[name]);
      }
      const targets = {};
      for (const [name, value] of Object.entries(flat)) {
        const cell = value instanceof Pointer && this.pointedCell(value, flat);
        if (cell) targets[name] = cell;
      }
      const step = {
        line,
        pane: view.text,
        op,
        stdout: this.stdout,
        hold,
        values,
        targets
      };
      if (view.expr) step.expr = view.expr;
      if (this.frame !== "main") step.frame = this.frame;
      if (this.stack.length) step.stack = this.stack.map((suspended) => ({ ...suspended }));
      this.typedAs(step, view.types);
      if (this.refs !== null) {
        step.refs = { ...this.refs };
      }
      this.steps.push(step);
    }
    /** Give a step the pane's types, in a trace that shows them. */
    retyped(step, pane) {
      this.typedAs(step, pane.types);
    }
    typedAs(step, types) {
      if (this.types && types.length) step.types = types;
      else delete step.types;
    }
    /**
     * A step for each reduction that changes the pane, from the state `before` the statement;
     * returns the state the calls among them leave.
     */
    reduce(line, pane, expr, before, reductions, signs) {
      var _a;
      for (const reduction of reductions) {
        let text;
        let op;
        if (reduction.kind === "call") {
          before = this.call(line, pane, expr, before, reduction);
          continue;
        }
        if (reduction.kind === "scale") {
          this.scale(line, pane, expr, before, reduction, signs);
          continue;
        }
        if (reduction.kind === "read" && reduction.compound) {
          text = this.show(load(before, reduction.name), reduction.shape);
          const [start, end] = reduction.span;
          const span = pane.unfold(start, end, text, reduction.type);
          const op2 = {
            kind: "read",
            name: reduction.name,
            value: text,
            compound: reduction.compound,
            grouped: reduction.grouped
          };
          this.add(line, pane, expr, before, { ...op2, span });
          continue;
        }
        if (reduction.kind === "read") {
          if (reduction.pun) {
            text = this.show(reduction.readValue, reduction.shape);
            op = { kind: "read", name: reduction.name, value: text, pun: reduction.pun };
          } else {
            const shown = reduction.readValue !== void 0 ? reduction.readValue : load(before, reduction.name);
            text = this.show(shown, reduction.shape, reduction.record !== null);
            op = { kind: "read", name: reduction.name, value: text, ...reduction.indeterminate ? { indeterminate: true } : {} };
          }
        } else if (reduction.kind === "addr") {
          text = String(this.addresses[reduction.name]);
          op = { kind: "addr", name: reduction.name, value: text };
        } else if (reduction.kind === "alias") {
          text = codeName(reduction.target);
          op = { kind: "alias", name: reduction.name, target: reduction.target };
        } else if (reduction.kind === "select") {
          text = codeName(reduction.name);
          op = { kind: "eval", value: text };
        } else if (reduction.kind === "deref") {
          const target = (reduction.value ?? asPointer(load(before, reduction.name))).target;
          const via = reduction.name !== null ? { via: reduction.name } : {};
          if (reduction.pun) {
            const span = pane.locate(reduction.span[0], reduction.span[1]);
            pane.retype(reduction.span[0], reduction.span[1], reduction.type);
            this.add(line, pane, expr, before, { kind: "deref", target, ...via, pun: reduction.pun, span });
            continue;
          }
          text = codeName(target);
          op = { kind: "deref", target, ...via, ...reduction.outside ? { outside: true } : {} };
        } else if (reduction.kind === "convert" && this.types && !pane.insideTyped(reduction.span[0], reduction.span[1])) {
          text = this.show(reduction.value, reduction.shape);
          op = {
            kind: "convert",
            value: text,
            from: reduction.source,
            to: reduction.type,
            ...reduction.operator ? { operator: pane.locate(...reduction.operator) } : {}
          };
        } else {
          text = this.show(reduction.value, reduction.shape, reduction.kind === "eval" && reduction.record !== null);
          op = { kind: "eval", value: text };
          const unnamed = (spelled) => spaceless(withoutNestedNames(spelled));
          if (isPlainObject(reduction.value) && unnamed(pane.read(reduction.span[0], reduction.span[1])) === unnamed(text)) {
            text = pane.read(reduction.span[0], reduction.span[1]);
          }
        }
        const sign = signs.get(reduction.span[0]);
        if (sign && text.startsWith(sign)) text = "(" + text + ")";
        if (pane.read(reduction.span[0], reduction.span[1]) !== text || op.kind === "convert") {
          const span = pane.replace(reduction.span[0], reduction.span[1], text, reduction.type);
          this.add(line, pane, expr, before, { ...op, span });
        } else {
          pane.retype(reduction.span[0], reduction.span[1], reduction.type);
          const last = this.steps[this.steps.length - 1];
          if (((_a = last.op) == null ? void 0 : _a.kind) !== "convert") this.retyped(last, pane);
        }
      }
      return before;
    }
    /**
     * Pointer arithmetic, a step for each part of its scaling: `72 + 1` becomes
     * `72 + (1 × sizeof(int))`, `72 + (1 × 4)`, `72 + 4`, then `76`, the last in the pane.
     */
    scale(line, pane, expr, before, reduction, signs) {
      const [start, end] = pane.locate(...reduction.span);
      const text = pane.text;
      const written = text.slice(start, end);
      const local = ([s, e]) => {
        const [first, last] = pane.locate(s, e);
        return [first - start, last - start];
      };
      let result = this.show(reduction.value, reduction.shape);
      const sign = signs.get(reduction.span[0]);
      if (sign && result.startsWith(sign)) result = `(${result})`;
      const type = reduction.pointerType;
      const scaling = {
        type,
        pointee: type.replace(/\*$/, ""),
        size: reduction.size,
        bytes: reduction.bytes,
        result
      };
      const [pointer, other] = reduction.pointers.map(local);
      const frames = reduction.offset ? sumSteps(written, local(reduction.offset), pointer, scaling) : differenceSteps(written, pointer, other, scaling);
      const at = ([s, e]) => [s + start, e + start];
      const opOf = (frame) => ({
        kind: "eval",
        value: frame.value,
        span: at(frame.span),
        scaling: { type, pointers: frame.pointers.map(at) }
      });
      const whole = expr && pane.locate(...expr);
      const outside = pane.types.filter(({ span: [s, e] }) => !(start <= s && e <= end));
      const enclosed = outside.some(({ span: [s, e] }) => s <= start && end <= e);
      for (const frame of frames.slice(0, -1)) {
        const shift = (at2) => at2 >= end ? at2 + frame.text.length - written.length : at2;
        const moved2 = ([s, e]) => [shift(s), shift(e)];
        const types = [
          ...outside.map((part) => ({ ...part, span: moved2(part.span) })),
          ...enclosed ? [] : frame.typed.map((part) => ({ ...part, span: at(part.span) }))
        ].sort((a, b) => compareTyped([a.span, a.type], [b.span, b.type]));
        const view = { text: text.slice(0, start) + frame.text + text.slice(end), expr: whole && moved2(whole), types };
        this.push(line, view, before, opOf(frame));
      }
      pane.replace(...reduction.span, result, reduction.type);
      this.add(line, pane, expr, before, opOf(frames[frames.length - 1]));
    }
    /**
     * A call in the caller's `pane`: the callee's frame is allocated and its arguments passed,
     * the pane waits on the stack while the callee runs, and the call becomes its value.
     */
    call(line, pane, expr, before, reduction) {
      const { activation, args } = reduction;
      const { frame } = activation;
      let state = activation.allocated;
      this.add(line, pane, expr, state, { kind: "alloc", frame });
      for (const arg of args) {
        const name = activation.scope.key(arg.param.name);
        state = { ...state, [name]: arg.value };
        const op2 = {
          kind: "pass",
          name,
          value: pane.read(...arg.span),
          span: pane.locate(...arg.span),
          ...arg.target ? { target: arg.target } : {}
        };
        this.add(line, pane, expr, state, op2, 1.2);
      }
      const call = pane.locate(...reduction.span);
      this.stack.push({ frame: this.frame, line, pane: pane.text, call });
      this.frame = frame;
      this.add(line, new Pane(""), null, state, { kind: "call", frame, span: call });
      let entering = { kind: "enter", frame };
      for (const executed of activation.statements) {
        this.statement(executed.line, executed.statement, executed.before, executed.after, entering);
        entering = null;
      }
      if (activation.implicit) this.add(activation.fn.end, new Pane("return"), null, activation.finished, entering);
      const returned = this.steps[this.steps.length - 1].pane.replace(/^return\b ?/, "");
      this.frame = this.stack.pop().frame;
      if (activation.value !== void 0) {
        pane.replace(...reduction.span, separated(pane.text.slice(0, call[0]), returned), reduction.type);
      }
      const op = { kind: "return", frame, ...activation.value !== void 0 ? { value: returned } : {} };
      this.add(line, pane, expr, reduction.after, op, 1.2);
      return reduction.after;
    }
    /** The steps of `statement` at `line`, the first with the `opening` operation, if any. */
    statement(line, statement, before, after, opening = null) {
      const typed = statement.slot ? [...statement.typed, [statement.slot, statement.type]] : statement.typed;
      const pane = new Pane(statement.pane, typed, statement.slot, statement.fold);
      const expr = statement.expr;
      this.add(line, pane, expr, statement.result !== null ? before : after, opening);
      before = this.reduce(line, pane, expr, before, statement.reductions, statement.signs);
      if (statement.result === null) {
        return;
      }
      if (statement.bound && statement.declared && statement.destination) {
        this.refs[statement.declared] = statement.bound;
        const op2 = {
          kind: "bind",
          name: statement.declared,
          target: statement.bound,
          span: pane.locate(statement.result[0], statement.result[1]),
          destination: pane.locate(statement.destination[0], statement.destination[1])
        };
        this.add(line, pane, expr, after, op2, 1.2);
        return;
      }
      if (typeof statement.value === "number") {
        const shown = statement.outputSuffix !== null && typeof statement.shape === "number" ? formatFloat(statement.value) : this.show(statement.value, statement.shape);
        if (pane.read(statement.result[0], statement.result[1]) !== shown) {
          const op2 = {
            kind: "eval",
            value: shown,
            span: pane.replace(statement.result[0], statement.result[1], shown)
          };
          this.add(line, pane, expr, before, op2);
        }
      }
      if (statement.returns && statement.value === null && pane.text !== "return") {
        this.add(line, new Pane("return"), null, before);
        return;
      }
      if (statement.target === null && statement.outputSuffix === null) return;
      let span = pane.locate(statement.result[0], statement.result[1]);
      let text = pane.read(statement.result[0], statement.result[1]);
      if (statement.printed !== null) {
        text = statement.printed;
      } else if (statement.outputSuffix !== null && statement.value instanceof Pointer) {
        text = this.printed(statement.value);
        if (pane.read(statement.result[0], statement.result[1]) !== text) {
          const op2 = {
            kind: "eval",
            value: text,
            span: pane.replace(statement.result[0], statement.result[1], text)
          };
          this.add(line, pane, expr, before, op2);
          span = pane.locate(statement.result[0], statement.result[1]);
        }
      }
      if (statement.outputSuffix !== null) {
        this.stdout += text + statement.outputSuffix;
        this.add(line, pane, expr, after, { kind: "print", value: text, span }, 1.2);
        return;
      }
      const name = statement.target;
      const old = load(before, name, true);
      const op = {
        kind: "write",
        name,
        value: text,
        span,
        destination: pane.locate(statement.destination[0], statement.destination[1]),
        ...statement.pun ? { pun: statement.pun } : {}
      };
      const redirected = old instanceof Pointer && Boolean(old.target) && !valuesEqual(old, load(after, name));
      this.add(line, pane, expr, after, op, redirected ? 1.6 : 1.2);
    }
    /**
     * The statement as written, then the walk from its left side to the storage it names, as a
     * write would make it, and then its value's type against the type that storage needs.
     */
    mismatch(line, mismatch, state) {
      const { walk: walk2 } = mismatch;
      const typed = [
        ...walk2 ? walk2.typed : [[mismatch.slot, mismatch.needed]],
        [mismatch.value, mismatch.given]
      ];
      const pane = new Pane(mismatch.pane, typed, mismatch.slot);
      const walks = walk2 !== null && walk2.reductions.length > 0;
      const expr = walks ? [0, mismatch.pane.length] : mismatch.value;
      this.add(line, pane, expr, state);
      if (walks) this.reduce(line, pane, expr, state, walk2.reductions, walk2.signs);
      pane.retype(...mismatch.slot, mismatch.needed);
      this.retyped(this.steps[this.steps.length - 1], pane);
      const op = {
        kind: "clash",
        span: pane.locate(...mismatch.value),
        destination: pane.locate(...mismatch.slot),
        from: mismatch.given,
        to: mismatch.needed
      };
      this.add(line, pane, mismatch.value, state, op);
    }
  }
  const PUNNING_RECOVERABLE = [
    /^unsupported expression: CXXReinterpretCastExpr\b/,
    /^unsupported expression: CStyleCastExpr\b/,
    /^dereferencing a pointer to /,
    /^reading uninitialized variable /,
    /^Clang could not evaluate the trace:/
  ];
  function tracesWithFlag(source, options, flag, patterns, message) {
    var _a;
    if (!patterns.some((pattern) => pattern.test(message))) return false;
    try {
      const traced = traceWithFrontend(source, { ...options, [flag]: true });
      (_a = options.accept) == null ? void 0 : _a.call(options, traced);
      return true;
    } catch {
      return false;
    }
  }
  function traceFields(record, records, shades) {
    return record.fields.map((item) => {
      if (!Object.hasOwn(shades, item.name)) shades[item.name] = Object.keys(shades).length;
      const shade = shades[item.name];
      return item.kind === "struct" ? structField(item.name, item.type, item.offset, item.size, traceFields(records[item.type], records, shades), shade) : field(item.name, item.offset, item.size, item.kind, shade, Boolean(item.floating));
    });
  }
  function laidOut(statements, records, punningMem, typed = false, ascending = false) {
    const declarations = statements.filter((s) => s.declared);
    const variables = [];
    const references = {};
    let top = ascending ? 0 : -8;
    const place = (size, alignment) => {
      if (!ascending) return top = floorDiv(top - size, alignment) * alignment;
      const at = alignUp(top, alignment);
      top = at + size;
      return at;
    };
    const fieldColors = {};
    for (let color = 0; color < declarations.length; color++) {
      const declaration = declarations[color];
      const name = declaration.declared;
      if (declaration.bound) {
        references[name] = reference(name, color);
        continue;
      }
      const record = declaration.record ? records[declaration.record] : void 0;
      const size = record ? record.size : declaration.size;
      const alignment = record ? record.alignment : size;
      const addr = punningMem ? punningMem.addresses[name] : place(size, alignment);
      if (record) {
        const type = typed && arrayType(record.name) ? declaration.type : record.name;
        variables.push(struct(name, type, addr, size, traceFields(record, records, fieldColors), color));
      } else {
        variables.push(
          scalar(
            name,
            addr,
            size,
            declaration.pointer ? "ptr" : "int",
            color,
            typed ? declaration.type : null,
            typeof declaration.shape === "number"
          )
        );
      }
    }
    return { variables, references };
  }
  function traceWithFrontend(source, options) {
    const { bits = false, punning = false, frontend } = options;
    if (bits && punning) {
      throw new Unsupported("bits and punning cannot be combined");
    }
    const types = bits || (options.types ?? false);
    let file = new SourceFile(source, frontend);
    let parsed;
    try {
      parsed = file.ast(frontend);
    } catch (error) {
      if (!(error instanceof IllFormed)) throw error;
    }
    if (parsed && parsed[2].length > 0) return traceCalls(file, frontend, options, parsed);
    let mismatch = null;
    let statements;
    let records;
    let aliases;
    let punningMem;
    let analyzedStates;
    let predicted;
    let ascending = false;
    try {
      try {
        try {
          [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(file, frontend, punning, parsed);
        } catch (error) {
          if (punning || !(error instanceof NothingPastEnd)) throw error;
          ascending = true;
          [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(
            file,
            frontend,
            punning,
            parsed,
            true
          );
        }
      } catch (error) {
        if (!(error instanceof IllFormed)) throw error;
        if (!types) {
          const mismatchPatterns = MISMATCHES.map(({ pattern }) => pattern);
          throw tracesWithFlag(source, options, "types", mismatchPatterns, error.message) ? new NeedsFlag(error.message, "types", error.offset) : error;
        }
        let selfAssigned;
        [file, mismatch, selfAssigned] = cutMismatch(file, error, frontend);
        [statements, records, aliases, punningMem, analyzedStates] = analyzeSource(file, frontend, punning);
        if (selfAssigned && !punning) mismatch.walk = walkSlot(selfAssigned, mismatch, frontend);
      }
      if (punning) {
        predicted = analyzedStates;
      } else {
        predicted = [];
        let state = {};
        for (const statement of statements) {
          state = hooks.after(statement, state);
          predicted.push(state);
        }
        const defined = statements.findIndex((statement) => statement.undefined);
        const replayed = defined < 0 ? statements : statements.slice(0, defined);
        verifyReplay(frontend, file.replayPreamble, replaySteps(replayed, predicted));
      }
    } catch (error) {
      if (!punning && !bits && error instanceof Unsupported && !(error instanceof IllFormed) && !(error instanceof NeedsFlag) && tracesWithFlag(source, options, "punning", PUNNING_RECOVERABLE, error.message)) {
        throw new NeedsFlag(error.message, "punning", null, "Unsupported");
      }
      throw error;
    }
    const declarations = statements.filter((s) => s.declared);
    const { variables, references } = laidOut(statements, records, punningMem, types || punning, ascending);
    if (bits && (Object.keys(references).length > 0 || variables.some((v) => v.kind !== "int" || !integerSpelled(v.type ?? "", aliases)))) {
      throw new Unsupported("bits draw integer variables only");
    }
    let addresses$1;
    if (punningMem) {
      addresses$1 = addresses(variables);
    } else {
      const alignment = Math.max(
        ...Object.values(records).map((r) => r.alignment),
        ...declarations.filter((d) => !d.record && !d.bound).map((d) => d.size),
        4
      );
      addresses$1 = normalizeAddresses(addresses(variables), { ABI: alignment });
      for (const variable of variables) {
        variable.address = addresses$1[variable.name];
      }
    }
    variables.sort((a, b) => a.address - b.address);
    const shown = [];
    for (let i = 0; i < statements.length; i++) {
      if (!statements[i].typeOnly) {
        shown.push([statements[i], predicted[i]]);
      }
    }
    if (shown.length === 0) {
      throw new Unsupported("a snippet of only struct definitions has nothing to step through");
    }
    const hasRefs = Object.keys(references).length > 0;
    const renderer = new Renderer(addresses$1, leaves(variables), sizes(variables), hasRefs, types);
    let previous = {};
    for (let line = 0; line < shown.length; line++) {
      const [statement, after] = shown[line];
      renderer.statement(line, statement, previous, after);
      previous = after;
    }
    const shownStatements = shown.map(([s]) => s);
    if (mismatch) {
      renderer.mismatch(shownStatements.length, mismatch, previous);
      shownStatements.push(mismatch);
    }
    renderer.steps[renderer.steps.length - 1].hold = 3;
    const result = {
      format: FORMAT,
      source: shownStatements.map((s) => s.source),
      spans: shownStatements.map((s) => s.span ? [...s.span] : null),
      variables,
      steps: renderer.steps
    };
    const structs = Object.fromEntries(statements.flatMap((s) => s.definition ? [s.definition] : []));
    if (Object.keys(structs).length > 0) {
      result.types = structs;
    }
    if (hasRefs) {
      result.references = Object.values(references);
    }
    if (bits || punning) {
      if (bits) result.bits = true;
      if (punning) result.punning = true;
      const spelled = new Set(
        [
          ...variables.map((v) => v.kind !== "struct" ? v.type : void 0),
          ...renderer.steps.flatMap((step) => {
            var _a;
            return [
              ...(step.types ?? []).map((part) => part.type),
              ...((_a = step.op) == null ? void 0 : _a.kind) === "convert" ? [step.op.from, step.op.to] : [],
              ...step.op && "pun" in step.op && step.op.pun ? [step.op.pun.type] : []
            ];
          })
        ].filter((type) => Boolean(type)).map((type) => bareSpelling(type.replace(/\s*\*+$/, "")))
      );
      const used = Object.entries(aliases).filter(([name]) => spelled.has(name));
      if (used.length > 0) result.integers = Object.fromEntries(used);
    }
    validated(result);
    return result;
  }
  function validated(trace) {
    try {
      validate(trace);
    } catch (exc) {
      if (exc instanceof FormatError) {
        throw new Unsupported(`the tracer produced an invalid trace: ${exc.message}`);
      }
      throw exc;
    }
  }
  const UNSUPPORTED_REQUIRES_VALID_CPP = "decoy unsupported is for valid C++ that compiles; drop unsupported for non-compiling examples";
  function buildDecoy(reason, diagnostic) {
    const result = { format: FORMAT, kind: "decoy", reason, diagnostic };
    validate(result);
    return result;
  }
  function compileCheck(source, frontend) {
    try {
      const file = new SourceFile(source, frontend);
      mainAst(frontend, file.program);
      return null;
    } catch (error) {
      if (error instanceof IllFormed) return error;
      if (!(error instanceof Unsupported)) throw error;
    }
    try {
      frontend.astDump(wrapRawSnippet(source), "main");
      return null;
    } catch (error) {
      if (error instanceof IllFormed) return error;
      throw error;
    }
  }
  function traceDecoy(source, frontend, {
    unsupported = false,
    accept
  } = {}) {
    const compileError = compileCheck(source, frontend);
    if (unsupported) {
      if (compileError) throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
      try {
        const traced = traceWithFrontend(source, { frontend, accept });
        accept == null ? void 0 : accept(traced);
      } catch (error) {
        if (error instanceof IllFormed || error instanceof NeedsFlag && error.causeName === "IllFormed") {
          throw new Unsupported(UNSUPPORTED_REQUIRES_VALID_CPP);
        }
        if (error instanceof Unsupported) return buildDecoy("unsupported", error.message);
        throw error;
      }
      throw new Unsupported("decoy unsupported is only for examples the tracer does not support");
    }
    if (compileError) return buildDecoy("ill-formed", compileError.message);
    throw new Unsupported("decoy is only for examples that do not compile");
  }
  function traceSnippet(source, settings, context) {
    const { template, flags } = checkSettings(settings);
    const traces = {
      layout: () => traceLayout(source, context.frontend),
      "expression-timeline": () => flags.decoy ? traceDecoy(source, context.frontend, {
        unsupported: Boolean(flags.unsupported),
        accept: context.accept
      }) : traceWithFrontend(source, { ...context, ...flags })
    };
    return traces[template]();
  }
  const EBADF = 8;
  const ENOENT = 44;
  const ENOSYS = 52;
  const ESPIPE = 70;
  const FILETYPE_CHARACTER_DEVICE = 2;
  class WasiExit extends Error {
    constructor(code) {
      super(`WASI proc_exit(${code})`);
      __publicField(this, "code");
      this.name = "WasiExit";
      this.code = code;
    }
  }
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  function runWasiModule(module, options) {
    const args = options.args;
    const argBytes = args.map((arg) => encoder.encode(`${arg}\0`));
    const envEntries = Object.entries(options.env ?? {}).map(
      ([key, value]) => encoder.encode(`${key}=${value}\0`)
    );
    const stdinBytes = typeof options.stdin === "string" ? encoder.encode(options.stdin) : options.stdin ?? new Uint8Array(0);
    let stdinOffset = 0;
    const stdoutChunks = [];
    const stderrChunks = [];
    let memory;
    const view = () => new DataView(memory.buffer);
    const bytes = () => new Uint8Array(memory.buffer);
    const wasi_snapshot_preview1 = {
      args_sizes_get(argcPtr, argvBufSizePtr) {
        const dv = view();
        dv.setUint32(argcPtr, argBytes.length, true);
        let total = 0;
        for (const arg of argBytes) total += arg.length;
        dv.setUint32(argvBufSizePtr, total, true);
        return 0;
      },
      args_get(argvPtr, argvBufPtr) {
        const dv = view();
        const mem = bytes();
        let bufOffset = argvBufPtr;
        for (let i = 0; i < argBytes.length; i++) {
          dv.setUint32(argvPtr + i * 4, bufOffset, true);
          mem.set(argBytes[i], bufOffset);
          bufOffset += argBytes[i].length;
        }
        return 0;
      },
      environ_sizes_get(countPtr, bufSizePtr) {
        const dv = view();
        dv.setUint32(countPtr, envEntries.length, true);
        let total = 0;
        for (const entry of envEntries) total += entry.length;
        dv.setUint32(bufSizePtr, total, true);
        return 0;
      },
      environ_get(environPtr, environBufPtr) {
        const dv = view();
        const mem = bytes();
        let bufOffset = environBufPtr;
        for (let i = 0; i < envEntries.length; i++) {
          dv.setUint32(environPtr + i * 4, bufOffset, true);
          mem.set(envEntries[i], bufOffset);
          bufOffset += envEntries[i].length;
        }
        return 0;
      },
      clock_res_get(_id, resPtr) {
        view().setBigUint64(resPtr, 1000000n, true);
        return 0;
      },
      clock_time_get(_id, _precision, timePtr) {
        const ns = BigInt(Date.now()) * 1000000n;
        view().setBigUint64(timePtr, ns, true);
        return 0;
      },
      random_get(bufPtr, bufLen) {
        const slice = bytes().subarray(bufPtr, bufPtr + bufLen);
        globalThis.crypto.getRandomValues(slice);
        return 0;
      },
      fd_prestat_get(_fd, _bufPtr) {
        return EBADF;
      },
      fd_prestat_dir_name(_fd, _pathPtr, _pathLen) {
        return EBADF;
      },
      fd_fdstat_get(fd, statPtr) {
        if (fd < 0 || fd > 2) return EBADF;
        const dv = view();
        bytes().fill(0, statPtr, statPtr + 24);
        dv.setUint8(statPtr, FILETYPE_CHARACTER_DEVICE);
        dv.setBigUint64(statPtr + 8, 0xffffffffffffffffn, true);
        dv.setBigUint64(statPtr + 16, 0xffffffffffffffffn, true);
        return 0;
      },
      fd_fdstat_set_flags(fd, _flags) {
        return fd >= 0 && fd <= 2 ? 0 : EBADF;
      },
      fd_filestat_get(fd, statPtr) {
        if (fd < 0 || fd > 2) return EBADF;
        const dv = view();
        bytes().fill(0, statPtr, statPtr + 64);
        dv.setBigUint64(statPtr + 8, BigInt(fd), true);
        dv.setUint8(statPtr + 16, FILETYPE_CHARACTER_DEVICE);
        dv.setBigUint64(statPtr + 24, 1n, true);
        dv.setBigUint64(statPtr + 32, fd === 0 ? BigInt(stdinBytes.length) : 0n, true);
        return 0;
      },
      fd_seek(_fd, _offset, _whence, _newOffsetPtr) {
        return ESPIPE;
      },
      fd_read(fd, iovsPtr, iovsLen, nreadPtr) {
        if (fd !== 0) return EBADF;
        const dv = view();
        const mem = bytes();
        let totalRead = 0;
        for (let i = 0; i < iovsLen; i++) {
          const ptr = dv.getUint32(iovsPtr + i * 8, true);
          const len = dv.getUint32(iovsPtr + i * 8 + 4, true);
          const available = Math.min(len, stdinBytes.length - stdinOffset);
          if (available > 0) {
            mem.set(stdinBytes.subarray(stdinOffset, stdinOffset + available), ptr);
            stdinOffset += available;
            totalRead += available;
          }
          if (available < len) break;
        }
        dv.setUint32(nreadPtr, totalRead, true);
        return 0;
      },
      fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
        if (fd !== 1 && fd !== 2) return EBADF;
        const dv = view();
        const mem = bytes();
        const target = fd === 1 ? stdoutChunks : stderrChunks;
        let totalWritten = 0;
        for (let i = 0; i < iovsLen; i++) {
          const ptr = dv.getUint32(iovsPtr + i * 8, true);
          const len = dv.getUint32(iovsPtr + i * 8 + 4, true);
          if (len > 0) {
            target.push(mem.slice(ptr, ptr + len));
            totalWritten += len;
          }
        }
        dv.setUint32(nwrittenPtr, totalWritten, true);
        return 0;
      },
      fd_close(fd) {
        return fd >= 0 && fd <= 2 ? 0 : EBADF;
      },
      fd_sync(fd) {
        return fd >= 0 && fd <= 2 ? 0 : EBADF;
      },
      fd_datasync(fd) {
        return fd >= 0 && fd <= 2 ? 0 : EBADF;
      },
      fd_readdir() {
        return EBADF;
      },
      path_open() {
        return ENOENT;
      },
      path_filestat_get() {
        return ENOENT;
      },
      sched_yield() {
        return 0;
      },
      poll_oneoff() {
        return ENOSYS;
      },
      proc_exit(code) {
        throw new WasiExit(code);
      }
    };
    const proxy = new Proxy(wasi_snapshot_preview1, {
      get(target, prop) {
        if (typeof prop === "string" && prop in target) {
          return target[prop];
        }
        return () => ENOSYS;
      }
    });
    const instance = new WebAssembly.Instance(module, {
      wasi_snapshot_preview1: proxy
    });
    memory = instance.exports.memory;
    let returncode = 0;
    try {
      const start = instance.exports._start;
      start();
    } catch (err) {
      if (err instanceof WasiExit) {
        returncode = err.code;
      } else {
        throw err;
      }
    }
    return {
      returncode,
      stdout: concatUtf8(stdoutChunks),
      stderr: concatUtf8(stderrChunks)
    };
  }
  function concatUtf8(chunks) {
    if (chunks.length === 0) return "";
    if (chunks.length === 1) return decoder.decode(chunks[0]);
    let total = 0;
    for (const chunk of chunks) total += chunk.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return decoder.decode(out);
  }
  const macroCache = /* @__PURE__ */ new WeakMap();
  const needsByteShimCache = /* @__PURE__ */ new WeakMap();
  const BYTE_PRELUDE = 'namespace std { enum class byte : unsigned char {}; template<class T> constexpr T to_integer(byte b) noexcept { return static_cast<T>(b); } }\n#line 1 "/virtual/source.cpp"\n';
  function shiftAstOffsets(node, delta, inSource = true) {
    var _a, _b;
    let current = inSource;
    const shift = (place) => {
      if (!place) return;
      if (place.file !== void 0) current = place.file === "/virtual/source.cpp";
      if (current && typeof place.offset === "number" && place.offset >= -delta) {
        place.offset += delta;
      }
    };
    shift(node.loc);
    shift((_a = node.range) == null ? void 0 : _a.begin);
    shift((_b = node.range) == null ? void 0 : _b.end);
    for (const child of [...node.inner ?? [], ...node.array_filler ?? []]) {
      shiftAstOffsets(child, delta, current);
    }
  }
  function createWasmClangFrontend(module) {
    const clang = (program, args, standard = "c++20") => runWasiModule(module, { args: ["clang-trace-frontend", ...STANDARD_FLAGS[standard], ...args, "-"], stdin: program });
    const needsByteShim = () => {
      let missing = needsByteShimCache.get(module);
      if (missing === void 0) {
        const check2 = clang("#include <cstddef>\nusing __course_byte_check = std::byte;\n", []);
        missing = check2.returncode !== 0;
        needsByteShimCache.set(module, missing);
      }
      return missing;
    };
    const withByteShim = (program) => {
      if (/\bbyte\b/.test(program) && needsByteShim()) {
        return { text: BYTE_PRELUDE + program, shift: BYTE_PRELUDE.length };
      }
      return { text: program, shift: 0 };
    };
    return {
      tokens(program, options) {
        const result = clang(program, ["-Xclang", "-dump-tokens"]);
        if (result.returncode !== 0) throw illFormed(stripTokenDump(result.stderr), program, { locatedOnly: true });
        return readTokens(result.stderr, "/virtual/source.cpp", program, options);
      },
      macros(program) {
        let cache = macroCache.get(module);
        if (!cache) macroCache.set(module, cache = memo(16));
        return cache(program, () => {
          const result = clang(program, ["-E", "-dM"]);
          if (result.returncode !== 0) throw illFormed(result.stderr, program);
          return definedMacros(result.stdout);
        });
      },
      astDump(program, filter, standard = "c++20") {
        const { text, shift } = withByteShim(program);
        const result = clang(text, ["-Xclang", "-ast-dump=json", "-Xclang", "-ast-dump-filter=" + filter], standard);
        if (result.returncode !== 0) {
          const err = illFormed(result.stderr, text);
          if (!shift) throw err;
          throw new IllFormed(err.message, err.offset !== null && err.offset >= shift ? err.offset - shift : null);
        }
        const nodes = parseAstDump(result.stdout);
        if (shift) {
          for (const node of nodes) shiftAstOffsets(node, -shift);
        }
        return nodes;
      },
      recordLayoutsDump(program) {
        const { text } = withByteShim(program);
        const result = clang(text, ["-Xclang", "-fdump-record-layouts-complete"]);
        if (result.returncode !== 0) {
          throw new Unsupported("Clang could not compute record layouts");
        }
        return result.stdout;
      },
      typeSizes(types) {
        if (types.length === 0) return {};
        const probe = types.map((t, i) => `enum { __course_${i} = sizeof(${t}) };
`).join("");
        const { text } = withByteShim(probe);
        const result = clang(text, ["-Xclang", "-ast-dump=json"]);
        if (result.returncode !== 0) {
          throw new Unsupported("Clang could not obtain field sizes");
        }
        return extractEnumConstantSizes(JSON.parse(result.stdout), types);
      }
    };
  }
  function traceWithWasmModule(source, module, settings) {
    return traceSnippet(source, settings, { frontend: createWasmClangFrontend(module) });
  }
  const workerSelf = self;
  let activeKey = null;
  let activeModule = null;
  let activeMeta = null;
  let queue = Promise.resolve();
  async function ensureLoaded(id, wasmUrl = DEFAULT_WASM_URL, cacheName = DEFAULT_CACHE_NAME) {
    const resolvedUrl = resolveWasmUrl(wasmUrl);
    const key = `${cacheName}::${resolvedUrl}`;
    if (activeModule && activeMeta && activeKey === key) {
      return { module: activeModule, meta: activeMeta };
    }
    const loaded = await loadWasmModule(resolvedUrl, {
      cacheName,
      onProgress(progress) {
        workerSelf.postMessage({ id, type: "progress", progress });
      }
    });
    const meta = {
      wasmUrl: loaded.wasmUrl,
      cacheName: loaded.cacheName,
      fromCache: loaded.fromCache,
      byteLength: loaded.byteLength,
      elapsedMs: loaded.elapsedMs
    };
    activeKey = key;
    activeModule = loaded.module;
    activeMeta = meta;
    return { module: loaded.module, meta };
  }
  async function handleRequest(request) {
    try {
      if (request.type === "init") {
        const { meta } = await ensureLoaded(request.id, request.wasmUrl, request.cacheName);
        workerSelf.postMessage({ id: request.id, type: "init-ok", load: meta });
        return;
      }
      if (request.type === "clear-cache") {
        const cleared = await clearWasmCache({
          wasmUrl: request.wasmUrl,
          cacheName: request.cacheName
        });
        if (!request.wasmUrl || resolveWasmUrl(request.wasmUrl) === (activeMeta == null ? void 0 : activeMeta.wasmUrl)) {
          activeKey = null;
          activeModule = null;
          activeMeta = null;
        }
        workerSelf.postMessage({ id: request.id, type: "clear-ok", cleared });
        return;
      }
      if (request.type === "trace") {
        const { module, meta } = await ensureLoaded(request.id, request.wasmUrl, request.cacheName);
        const start = performance.now();
        const trace = traceWithWasmModule(request.source, module, request.settings);
        const durationMs = Math.round(performance.now() - start);
        workerSelf.postMessage({
          id: request.id,
          type: "trace-ok",
          trace,
          durationMs,
          load: meta
        });
        return;
      }
    } catch (err) {
      const error = err instanceof Error ? {
        name: err.name || "Error",
        message: err.message,
        ...err instanceof NeedsFlag ? { flag: err.flag, diagnostic: err.diagnostic, causeName: err.causeName } : {}
      } : { name: "Error", message: String(err) };
      workerSelf.postMessage({ id: request.id, type: "error", error });
    }
  }
  workerSelf.addEventListener("message", (event) => {
    const request = event.data;
    queue = queue.then(() => handleRequest(request));
  });
})();
