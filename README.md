# Execution visualizations for C++

Step through how C++ snippets execute: code on the left, memory above an expression-evaluation
pane on the right. A Clang-backed tracer produces the traces; a browser player plays them.

Try it in the [playground], which has the supported examples in its picker.
The tracer rejects anything outside its subset with an explicit reason.

Built for the [course] and mounted there as a submodule:

```sh
git submodule add https://github.com/AntonC9018/cpp-visualizations visualizations
```

Commands below run from this repository's root;
from the host repository, prefix paths with `visualizations/`.

## Layout

The tracer in `src/core/` has no Node dependencies, so the command line (`src/node/`) and the
playground's Web Worker (`src/browser/`) share it. `src/player/` is the player, bundled into
`player/`; [`player/README.md`](player/README.md) documents it and the trace format.
`wasm/` builds the Clang frontend the playground runs.

## Tagging lesson examples

```sh
node discover.mjs                      # list candidates, write nothing
node discover.mjs --tag en/labs/cpp/05_struct.md:670 ru/labs/cpp/05_struct.md:674
node discover.mjs --types --tag en/labs/cpp/03_numeric_conversions.md:93
```

Traceable is not the same as worth tracing: tag only examples where watching memory change is
the point. Course maintenance traces every tag in CI and caches results by content and by the
tracer `revision`; a tag that cannot be traced fails the build.

Flags, spelled as tag attributes (`<visualization types>`):

- `types` — label every value with its type and show conversions as steps;
  a last statement that fails on a type mismatch becomes a final, unexecuted step.
- `bits` — draw integers as bytes and bits, with an endianness switch. Implies `types`.
- `punning` — reading or writing through a pointer to another type, and uninitialized reads,
  on a byte strip with padding and undefined-behaviour markers.

A `<visualization template="layout">` tag inside an answer block shows a struct's field layout,
padding and alignment instead of a step-through.

To trace a single file:

```sh
node generate.mjs probe --source snippet.cpp
node generate.mjs trace --source snippet.cpp --types
```

## Toolchain and tests

The flake pins the tools. `nix develop .#visualizations` has Clang and Node, as used in CI;
the default shell adds Chromium for the browser tests.

```sh
nix develop .#visualizations --command npm run test:tracer
nix develop --command npm ci
nix develop --command npm run typecheck
nix develop --command npm run build
nix develop --command npm run test:player
nix develop --command npm run test:wasm
nix develop --command npm run dev
```

## Rebuilding the WASM frontend

```sh
patch -d /path/to/llvm-project-21.1.8.src -p1 < wasm/llvm-wasi.patch
LLVM_SRC=/path/to/llvm-project-21.1.8.src JOBS=4 ./wasm/build.sh
```

Bump `WASM_VERSION` in `src/browser/cache.ts` with every rebuilt binary,
so browsers drop the cached one.

## Adding a template or flag

Templates and flags are listed once in `src/core/settings.ts`; the command line, lesson tags,
worker and playground all read that list. A new flag also needs handling in the tracer, and a
new template its function in `snippet.ts`. `tests/settings.test.ts` checks that each one reaches
every entry point and has a playground preset.

[playground]: https://cpp.curmanschii.top/playground/
[course]: https://github.com/AntonC9018/uniCourse_dataStructuresAndAlgorithms
