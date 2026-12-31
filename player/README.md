# Course visualization player

`player.js` and `player.css` play execution traces inside lessons. They need no libraries and
make no network requests. The site loads both on every page:

```html
<link rel="stylesheet" href="…/player.css">
<script defer src="…/player.js"></script>
```

Each visualization is one element; the site emits it inside a lesson's `<details>`:

```html
<div class="course-visualization"><script type="application/json">TRACE_JSON</script></div>
```

`TRACE_JSON` is the output of `generate.mjs trace`, with every `<` escaped as `\u003c`.
Nothing else is required from the page.

## Behaviour

- **Discovery.** On load, and on Astro's `astro:page-load`, the engine finds every
  `div.course-visualization`. A player inside a closed `<details>` initializes when it opens;
  closing it pauses playback. A host that fails to parse shows a short message, not an exception.
- **One global.** `window.CourseVisualization` holds `version`, the live `players`, `scan()` and
  `configure(layout)`. Each host element also gets `cvPlayer`; `cvPlayer.inspect(step, seconds)`
  freezes a step at a given animation time, and `cvPlayer.setLayout(layout)` updates layout
  parameters live.
- **Theme.** The player follows `<html data-theme="dark|light">` (Starlight's switch) live,
  falling back to `prefers-color-scheme`. Colours live in `player.css` as `--cv-*` properties;
  the script reads them, so a palette changes in one place.
- **Language.** Labels come from `<html lang>`: English and Russian, English otherwise.
- **Size and layout parameters.** The stage is an SVG sized by its content and capped within
  76%–80% of the viewport height by default so header, controls, and taskbar stay visible with no
  horizontal overflow (`min(100%, …)`). Players narrower than 600 CSS pixels stack code above
  memory; byte-level views (`bits`, `punning`) choose side-by-side automatically when both code and
  bytes remain readable, and otherwise stack across the full container width, wrapping flush rows
  only when individual bytes would become cramped. Embedders (such as vertical video renderers or
  custom pages) can override any layout axis via `window.CourseVisualizationConfig`,
  `window.CourseVisualization.configure(…)`, `new Player(host, trace, layout)`, or per-element
  `data-cv-*` attributes (`data-cv-layout="auto|side-by-side|stacked"`,
  `data-cv-max-height="<px>|none"`, `data-cv-max-height-fraction`, `data-cv-max-scale`,
  `data-cv-min-byte-px`, `data-cv-min-code-px`, `data-cv-target-code-px`,
  `data-cv-expand-cells="true|false"`, `data-cv-wrap-flush-above`).
- **Controls.** Compact transport: Play/Pause, Back, Next, Replay, speed (0.5×–2×), Reset and a
  scrub slider. Clicking a code line, or Enter/Space on it, jumps to the start of that line.
  With the player focused: ←/→ step, Space plays or pauses, Home/End jump to the ends.
  Next and Replay animate; Back, Reset and the slider show the settled state.
  Over code that scrolls, the wheel moves only the code: at its ends the page stays still.
- **Focus.** Redraws replace only the drawing; code-line controls and buttons are created once,
  so steps, animations and theme changes keep keyboard focus. A focused button that becomes
  disabled hands focus to the player, where the arrow keys still step.
- **Motion.** Steps always animate, even with `prefers-reduced-motion: reduce`:
  the movement is what the player teaches, so the system setting is deliberately ignored.

## Visual language

Memory sits above an evaluation pane, right of the code (stacked on phones). Bytes are drawn to
scale, addresses start at 64, and alignment gaps are dashed. A struct is a frame hugging its
field cells; adjacent frames touch. A struct field is a smaller frame inside its owner's, in
the field's colour, with its name below its cells. A reference has no cell: once bound, its name is a rounded tag under the name of what it is
bound to. Tags of one name stack; a field's tags sit under the field's label, inside the
struct's frame, which grows to hold them. Every live pointer keeps an arc above memory, in the
pointer's colour, from its cell to the pointee. Arcs to a whole struct end on its frame; arcs
to a field reach the field cell. Ends sharing a cell spread apart and never cross.

An address is lettered by hand, in Caveat Bold, wherever it stands: in a pointer's cell, over the
cells, in the pane and in flight. Plain values are monospaced, so a pointer to 72 never looks like
the number 72. A null pointer is lettered too, whether spelled `nullptr`, `0` or `{}`. Text the
program prints stays plain, an address included.

`player.css` embeds the font, cut down to the characters an address has. It is
[Caveat](https://github.com/googlefonts/caveat), under the licence in `fonts/Caveat-OFL.txt`, and
fontTools makes the file from its variable font:

```sh
fonttools varLib.instancer 'Caveat[wght].ttf' wght=700 -o bold.ttf
pyftsubset bold.ttf --text='0123456789nulptr.' --layout-features='*' --no-hinting \
  --desubroutinize --flavor=woff2 --output-file=address.woff2
```

An array, `std::array` or C array, is a frame with indexed elements in one colour. Its starting address is shown
for a top-level variable, and further element addresses appear as pointers target them or the
expression takes their address. A nested access highlights the next part of the expression,
then the corresponding memory, before continuing down the path.

A called function's frame has room for its parameters, then widens as its locals are allocated on
entry; a cell over a value an earlier frame left shows from the start. Memory without a value of
its own is hatched, with a faint italic ghost of what was left there, or `?` where nothing was. A function that waits for its call to return keeps
its pane above the running one, smaller, with a border of diagonal stripes that move while a step
animates. Waiting panes glide up as another joins them, and down as one returns.

The code panel keeps a statement on one row when it fits at a readable size. It uses the
space available alongside memory and the evaluation pane, then wraps longer statements with
indented continuations and tighter spacing within the same statement.

A step's operation animates from the previous pane to the new one. Reads are blue, writes
yellow; a dereference selects its target with a neutral outline, and that target brightens just
before the followed arc arrives. Values land in the centre of the token they replace and cut
over on arrival: the old text disappears in the same frame the new value appears. Variables the
current statement does not involve are dimmed.

## Palettes

The dark palette is the approved prototype palette (stage `#101722`, panels `#192331`). The
light palette keeps the same roles on a cool paper stage (`#f5f7fb`, white panels, a pale blue
pane). Variable and field colours are darker versions of their dark hues (teal `#0b8a7c`,
amber `#b86a00`, violet `#7448d0`, rose `#c42e66`, green `#4b8710`; fields olive, magenta,
red, blue), each at least 3:1 against the stage. Reads use `#2f64d6` on `#d9e5ff`; writes use
`#b07d00` on `#fbefc6`.

## Trace format, version 1

`../src/core/trace_format.ts` defines the format, validates it (`validate(trace)`), builds traces by hand
(`Builder`). The compiler-backed tracer emits this format directly, and `../src/player/` imports its types and gets bundled into `player.js` via `npm run build` (`vite build`).

```text
trace     = {format: 1, source: [line…], variables: [variable…], steps: [step…],
             title?: text, spans?: [span | null per source line],
             types?: {struct name: definition text}, bits?: true, punning?: true,
             integers?: {alias: builtin integer type},
             references?: [{name, color}…]}
variable  = {name, address, size, kind: "int" | "ptr", color, type?}
          | {name, address, size, kind: "struct", color, type, fields: [field…]}
field     = {name, offset, size, kind: "int" | "ptr", color}
          | {name, offset, size, kind: "struct", color, type, fields: [field…]}
step      = {line, pane, values, targets, stdout, hold, op, expr?, refs?, types?}
typed     = {span, type, slot?: true}
span      = [start, end)  — character offsets
```

- `source` lists the example's lines; `spans[i]` is the evaluated part of line `i`, used for the
  code highlight (the whole line without `;` when absent). `title` is informational.
- Struct definitions are not steps, so they are not in `source`. `types` holds each one as the
  lesson writes it. Hovering (or tapping) its name in the code, under a faint dotted underline,
  or one of its frames in memory pops the definition out.
- `variables` are non-overlapping storage, in any order. `size` counts bytes, padding included.
  `color` indexes the palette's variable colours (fields: field colours) and wraps around.
- A *leaf* is a cell holding a value: a scalar by name, a struct field as `variable.field`.
  A struct field nests: its `offset` is relative to the struct that holds it, and its leaves
  are named by path (`outer.inner.x`).
- An array uses the aggregate storage shape with a canonical `std::array<T, N>` or `T[N]` type,
  spelled as the pane labels it (`array<uint8_t, 2>`) in a typed trace, and contiguous fields named `[0]` through `[N-1]`. In storage maps and operation targets,
  dots separate all path components (`matrix.[0].[1]`). The pane spells the same access
  as C++ (`matrix[0][1]`), including when an alias or dereference substitutes its target.
- `bits` draws integers as bytes and bits: memory shows each value above its bytes in hex, in
  the byte order of a Little-endian / Big-endian switch the player adds, and the pane shows the
  value's bits above their hex. Narrowing strikes out the dropped bytes; widening a signed value
  carries its sign bit into the new bytes, widening an unsigned one fills zeros. Every variable
  is then a typed integer, and there are no references. Every typed part is an integer, and a
  `convert` value is its operand converted to `to`.
- `punning` draws pointer type punning on a flush byte-accurate memory strip with a live
  Little-endian / Big-endian switch, a HUD scope reticle for each punned pointer, hazard hatch
  and `⚠ UB` caliper for out-of-bounds reads or writes, and bidirectional byte-tile flights.
  Mutually exclusive with `bits`. Every variable must be a typed integer or single-level pointer
  (to an integer or `void*`), with no references. A `deref`, `read`, or `write` through a
  mismatched integer pointer carries `pun: {type, size, via}` matching `via`'s pointee type; a
  punning `deref` keeps `*addr` in the pane, and a punning `write`'s `destination` covers `*addr`
  while its operand is an integer fitting `pun.type` (which need not equal the target cell's
  resulting value). A punning `write` updates only live integer cells whose storage overlaps
  `[addr, addr + pun.size)` according to little-endian byte overlay; it does not initialize
  not-yet-declared variables (`null`) and rejects overlaps with live pointers. Reading
  indeterminate bytes produces a poisoned hex value of complete byte pairs
  (`0x` followed by `size` pairs of `[0-9A-F]{2}` or `??`, with at least one `??`), which may
  appear in `values` and in `read`/`write` operands.
- `integers`, in a `bits` or `punning` trace only, names the builtin type behind each alias the
  trace spells that the player does not know (`{"streamsize": "long"}`), as Clang resolved it.
- `references` are names without storage. `refs` maps each reference bound so far to the
  variable or leaf it names; it only ever grows, by a `bind`.
- A scalar's `type` is its declared type as the lessons write it (`int*`, `uint8_t`); the
  player writes it under the name. `size` is its bytes: 1, 2, 4 or 8 for an integer.
- `types` lists the typed parts of the pane, ordered and disjoint: names, literals and values,
  each with the `type` of its label and underline. One of them may be the `slot`: the
  declaration (`int* p`) whose type the statement's value must fit. A compound expression has
  no part of its own until it has become a value. A trace without `types` is drawn unlabelled.
- `line` is the zero-based source line. `pane` is the statement as currently evaluated, in the
  lessons' notation (`int b{ a };` appears as `int b = a`, `int a{};` as `int a = {}`);
  `expr` is the part of the pane that is being evaluated, the rest being muted context.
- `values` maps every leaf to an integer, `"?"` (declared, value unknown), `null`
  (storage not yet in use), or—in a `punning` trace—a poisoned hex string (`0x??????2A`) of
  complete byte pairs. Pointers hold the address they store, `nullptr` being `0`.
- `targets` maps a pointer leaf to the variable or leaf it points to. A pointer with a target
  holds that target's address; a pointer holding a nonzero value has a target. `stdout` is everything printed so far. `hold` is the pause after the step,
  in seconds at 1×.

`op` describes what turned the previous step into this one. The first step and each new
statement have `op: null`; a new statement copies its pane from the code. Without an operation
a value may only change from `null` to `"?"` (a declaration).

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `read` | `name`, `value`, `span`, optional `compound` and `grouped` | `name`'s value replaces `span` of the previous pane. |
| `addr` | `name`, `value`, `span` | `&name`, at `span`, becomes the address `value`. |
| `deref` | `target`, `span`, optional `via` and `outside` | `*…` at `span` becomes `target`, which `via` pointed to. |
| `eval` | `value`, `span`, optional `scaling` | An operator, parentheses or `{}` at `span` reduce to `value`. |
| `write` | `name`, `value`, `span`, `destination` | `value` (at `span`) is stored in `name`. |
| `print` | `value`, `span` | `value` (at `span`) is appended to `stdout`. |
| `bind` | `name`, `target`, `span`, `destination` | The reference `name` (at `destination`) is bound to `target` (at `span`). |
| `alias` | `name`, `target`, `span` | The reference `name`, at `span`, becomes `target`, which it is bound to. |
| `convert` | `value`, `span`, `from`, `to` | The value at `span`, of type `from`, becomes `value` of type `to`. |
| `clash` | `span`, `destination`, `from`, `to` | The value at `span`, of type `from`, does not fit the slot at `destination`, which needs `to`. |

- For `read`, `addr`, `deref`, `eval` and `convert`, `span` indexes the previous pane, and the
  new pane is the previous one with that span replaced by `value` (`target` for `deref`).
- A `read` with `compound` (`+`, `-`, `*`, `/` or `%`) opens `a += b` into `a = 5 + b`: its
  `span` covers `+=`, and the replacement is `= 5 +`. The `grouped` flag records whether Clang's
  AST requires parentheses around the right operand, as in `a *= b + c`.
- A `convert` replaces a typed part of type `from`, or a written cast around one
  (`static_cast<uint8_t>(256)`), by a typed part of type `to`. The text may stay the same
  (`0` → `0`): the label and underline change colour all the same.
- A `clash` is the last step, on a statement that does not compile. It follows the statement
  as written, or, for an assignment, the walk from its left side to the storage it names
  (`*p = 8` → `*76 = 8` → `value = 8`), changes nothing, and its `destination` is the pane's `slot`.
- `write` and `print` leave the pane unchanged; their `span` covers `value` in it. A write's
  `destination` covers `name` in the pane (or `*addr` for a punned write). A print of whitespace alone is no value: its `span`
  covers the spelling that prints it, `std::endl` (or `endl`) or `'\n'` for `"\n"`, `'\t'`
  for `"\t"` and `' '` for `" "`. The player sends it to the output as a glyph (`↵`).
- Only a write changes values or targets, and only of the cells its `name` covers (all fields of
  a struct, or live integer cells overlapping `[addr, addr + pun.size)` for a punned write). Only a print changes `stdout`, by its value plus optional whitespace.
- Values agree with memory. A value is an integer, `nullptr` (stored as `0`), `"?"`, or (in a
  `punning` trace) a poisoned hex string of complete byte pairs; a struct
  is `{…}` of its fields' values, in order, optionally after its type's name (`A{…}`). A normal read's value is what `name` held before the step,
  a normal write's value what `name` holds after it, field by field (a punned read or write checks
  the little-endian byte slice `[addr, addr + pun.size)` against `pun.type`, so a punned write's
  operand need not equal `name`'s resulting cell value), and an `addr` value is the
  address of `name`. A dereference's `target` is `via`'s target or one of its fields.
- A `deref` without `via` dereferences a computed address: its `span` covers `*76`, and 76 is
  `target`'s address. With `outside`, the address lies past the array it was computed from, and
  the access is undefined: `target` only happens to be there.
- A pointer may hold the address just past a cell with no target, one past the end of an array.
- Pointer arithmetic counts in elements, and the pane scales it in `eval` steps with `scaling`
  (`type`, the pointer operands' type, and `pointers`, their addresses' spans in the previous
  pane): `72 + 1` → `72 + (1 × sizeof(int))` → `72 + (1 × 4)` → `72 + 4` → `76`, and
  `100 - 96` → `(100 - 96) / sizeof(int)` → `(100 - 96) / 4` → `4 / 4` → `1`. The
  parentheses of `*(p + 1)` drop with the last sum: `*(72 + 4)` → `*76`.

The double-pointer fixture shows a full reduction: `**pp = 7` → `**72 = 7` (read) → `*p = 7`
(deref) → `*64 = 7` (read) → `a = 7` (deref) → write.

### Function calls

A trace with `frames` steps through a program with functions. Its `source` is the whole
program, function headers and closing braces included, without struct definitions.

```text
trace     += {frames: [frame…]}
frame     = {id, fn, line, end, base?}
variable  += {frame?, param?: true, ref?: true}
step      += {frame?, stack?: [suspended…]}
suspended = {frame, line, pane, call: span}
```

- `frames` lists one entry per activation, in the order they are allocated. The first is
  `{id: "main", fn: "main"}`; every other `id` is `fn#n`, so recursion gets one frame per call.
  `line` is the function's header line and `end` its closing brace; activations of one function
  share them. `base` (every frame but `main`) is the address of the frame's 16 bookkeeping
  bytes, the saved frame pointer and the return address, drawn as a sliver.
- A variable with `frame` belongs to that activation; without it, to `main`. Its key, used in
  `values`, `targets` and operations, is `name@frame` (`a@add#1`, a field `p@add#1.x`); in
  `main` it is `name`. The pane spells the name alone: `codeName` drops `@frame`. `param`
  marks a parameter. `ref` marks a reference parameter, a `ptr` cell holding its target's
  address, drawn dashed.
- Cells of frames live at the same time do not overlap, bookkeeping bytes included; frames that
  are never live together may reuse addresses. A frame is live from its `alloc` until its
  `return`; `main` always.
- `frame` is the active frame (absent: `main`), and `stack` the suspended callers, outermost
  first (absent: none). Each `suspended` keeps the caller's `pane` and `line` and the `call`
  span in that pane. `line` is in the active frame's function, header to closing brace, except
  on a `call` step: it activates the callee but keeps the caller's `line`, which the validators
  check against the caller's function. The callee's lines start at its `enter`.
- A statement at a frame's `end` line is the implicit return: `return` in a function, `return 0`
  in `main`.
- `references` are not allowed with `frames`, nor are `bits` and `punning`. The trace ends in
  `main` with an empty stack.

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `alloc` | `frame` | The next frame in `frames` is allocated: its parameters go from `null` to `"?"`. |
| `pass` | `name`, `value`, `span`, optional `target` | The argument `value` at `span` is stored in the parameter `name` of the allocated frame. |
| `call` | `frame`, `span` | The pane, with the call at `span`, is suspended onto `stack`; `frame` becomes active with an empty pane. |
| `enter` | `frame` | The callee starts its first statement; its locals go from `null` to `"?"`. |
| `return` | `frame`, optional `value` | `frame` ends: its cells become `null`, the caller resumes with the call replaced by `value`. |

- `alloc` names the next unallocated frame in `frames`; at most one frame is allocated and not
  yet called. It, `pass` and `call` leave the pane unchanged, except that `call` empties it.
- `pass` writes one parameter of that frame, like a `write` without `destination`: `span`
  covers `value` in the pane. A pointer parameter with a target names it in `target`. A `ref`
  parameter's `value` is its target's name as the pane spells it, and the cell stores the
  target's address.
- `call` follows the last `pass` (or `alloc`, without parameters). `span` covers `fn(…)` in the
  pane. The step keeps `line`, makes `frame` active and pushes `{frame, line, pane, call}` of the
  caller onto `stack`.
- `enter` follows its `call`. Its step is the callee's first statement, or the implicit return.
- `return` follows a statement whose pane is `return value` (or `return` without `value`). Its
  step pops `stack`: the caller's `frame` and `line` come back, and its `pane` with `call`
  replaced by `value`, or unchanged without one. The frame's cells become `null` and lose their
  targets.
- An `alias` may name a `ref` cell: its `target` is the cell's target.

## Fixtures and demo

`fixtures.mjs` writes the manual pointer, struct and function-call traces from the approved
prototypes to `fixtures/*.json`; the tests check they are current. `demo.mjs` writes `demo.html`
(git-ignored)
with real tracer outputs for lesson 2, pointer and conversion lesson examples and every
fixture, each in a `<details>`, plus
theme and language switches:

```sh
node player/fixtures.mjs
nix develop --command node player/demo.mjs
```

## Static layout variant

A version 1 trace with `kind: "layout"` has `records` instead of timeline source, variables
and steps. Each record contains `name`, `size`, `alignment`, and ordered `fields`. Each field
contains `name`, `type` (display spelling), `kind` (`int` or `ptr`), `offset`, and `size`, plus
optional `alignment` and `count` when the field is a fixed-size array (`T[N]` or `std::array<T, N>`).
All sizes and offsets are bytes derived from Clang. Gaps and trailing padding are inferred
from these ranges. The validator checks record alignment, field sizes, array alignments/counts,
ordering and bounds.

The same global engine lazily creates the view when the answer opens: a field list with
`padding ×N` rows, a line of facts, and a tape of bytes with field names stacked above it
in as few rows as keep them apart. The list rows and facts are buttons and stay in the DOM
during theme changes, retaining keyboard focus; the tape is hidden from assistive technology
because the list says the same. Clicking locks highlighting; clicking again or Escape clears
the lock. There are no transport controls in this view.
