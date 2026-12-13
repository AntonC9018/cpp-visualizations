// Write `demo.html`: the player inside a lesson-like page, for checking the engine locally.
//
// It traces a few examples from `en/labs/cpp/02_variables.md`, `03_numeric_conversions.md`,
// `04_pointer.md` and `11_pointer_arithmetic.md` with the compiler-backed tracer and adds the pointer and struct fixtures. Each player sits in a
// collapsed `<details>`, as on the site; the buttons in the header switch `<html data-theme>`
// and `lang`, as Starlight does.
// Run from the course root, inside the default shell (Clang):
//   nix develop --command node visualizations/player/demo.mjs
// Then open player/demo.html (git-ignored).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dumpsSorted } from '../core/json_format.ts';
import { type ExecutionTrace, validate } from '../core/trace_format.ts';
import { trace } from './tracing.ts';

const PLAYER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../player');

const EXAMPLES: Record<string, string> = {
  'Assigning one variable to another':
    'int a = 5;\nint b = 6;\na = b;\nb = 7;\nstd::cout << a << std::endl;\n',
  'Literals, variables and operators are expressions':
    'int a = 5;\nint b = a;\nint c = a + 6;\nstd::cout << b << std::endl;\nstd::cout << c << std::endl;\n',
  'Empty initialization': 'int a{};\nstd::cout << a << std::endl;\n',
  'Swapping variables':
    'int a { 1 };\nint b { 2 };\na = b;\nb = a;\nstd::cout << a << std::endl;\nstd::cout << b << std::endl;\n',
};

// Lesson 04: copying a pointer and a value; a pointer to a pointer; two pointers to one variable.
const POINTER_EXAMPLES: Record<string, string> = {
  'Copying a pointer and the value it points to':
    'int value{ 5 };\nint* p{ &value };\nauto copy{ p };\nauto copiedValue{ *p };\n' +
    '*copy = 8;\nstd::cout << value << std::endl;\nstd::cout << copiedValue << std::endl;\n',
  'A pointer to a pointer':
    'int value{ 5 };\nint* p{ &value };\nauto pp{ &p };\n**pp = 9;\nstd::cout << value << std::endl;\n',
  'Two pointers to one variable':
    'int x{ 0 };\nint* px{ &x };\nint y{ x };\nint* py{ px };\n*px = 1;\n' +
    'std::cout << x << std::endl;\nstd::cout << y << std::endl;\n' +
    'std::cout << *px << std::endl;\nstd::cout << *py << std::endl;\n',
  'Null pointer initialization':
    'int a = 5;\nint* p{};\np = &a;\n*p = 6;\nstd::cout << a << std::endl;\n',
};

// Examples about types, traced with them shown: a deduced type, and a value that does not fit.
const TYPE_EXAMPLES: Record<string, string> = {
  'auto deduces a pointer type':
    'int value{ 5 };\nauto p{ &value };\n*p = 8;\nstd::cout << value << std::endl;\n',
  'A pointer does not fit where a pointer to a pointer is needed':
    'struct A { int f1; int f2; };\nA a{ 1, 2 };\nA* value{ &a };\nA** p{ value };\n',
};

// Lesson 03, with types shown: truncation and an implicit widening; sign changes; a sign
// extension; promotion.
const CONVERSION_EXAMPLES: Record<string, string> = {
  'Truncation, then an implicit widening':
    'uint32_t a{ 256 };\nuint8_t b{ static_cast<uint8_t>(a) };\nuint32_t c{ b };\nstd::cout << c << std::endl;\n',
  'Truncating negative numbers':
    'int a{ -3 };\nint8_t b{ static_cast<int8_t>(a) };\nstd::cout << static_cast<int>(b) << std::endl;\n' +
    'int c{ -200 };\nint8_t d{ static_cast<int8_t>(c) };\nstd::cout << static_cast<int>(d) << std::endl;\n',
  'Sign extension': 'int8_t a{ -3 };\nint b{ static_cast<int>(a) };\n',
  'Promotion before arithmetic, and two-byte integers':
    'uint8_t a{ 200 };\nint16_t s{ -2 };\nuint16_t u = s;\nlong sum = a + u;\nstd::cout << sum << std::endl;\n',
};

// Lesson 11: moving a pointer, dereferencing a computed address, subtracting pointers, and
// writing past an array; traced with types and without.
const POINTER_ARITHMETIC_EXAMPLES: Record<string, string> = {
  'Moving a pointer by 1': 'std::array<int, 2> arr{};\nint* p = &arr[0];\np = p + 1;\n*p = 2;\n',
  'Accessing an array element through an expression':
    'std::array<int, 2> arr{};\nint* p = &arr[0];\n*(p + 1) = 6;\nstd::cout << *p << std::endl;\n',
  'Subtracting pointers':
    'std::array<int, 2> arr{};\nint* pStart = &arr[0];\nint* p = pStart + 1;\n' +
    'ptrdiff_t x = p - pStart;\nptrdiff_t x1 = pStart - p;\n',
  'Subtracting byte-element pointers':
    'std::array<uint8_t, 5> arr{};\nuint8_t* first{ &arr[0] };\nuint8_t* last{ &arr[4] };\n' +
    'ptrdiff_t distance{ last - first };\n',
  'Writing past an array':
    'std::array<int, 2> arr{};\nint neighbor{ 6 };\nint* past{ arr.data() + arr.size() };\n*past = 7;\n' +
    'std::cout << neighbor << std::endl;\n',
};

const PAGE = `<!doctype html>
<html lang="en" data-theme="dark">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Player demo</title>
<script>
// Starlight sets these before paint; ?theme= and ?lang= let screenshots pick them.
const query = new URLSearchParams(location.search);
document.documentElement.dataset.theme = query.get('theme') || 'dark';
document.documentElement.lang = query.get('lang') || 'en';
</script>
<link rel="stylesheet" href="player.css">
<script defer src="player.js"></script>
<style>
:root {color-scheme: dark; --page: #17181c; --text: #dfe3ea; --muted: #9aa1ae; --code: #23262e;
 --line: #353945}
:root[data-theme=light] {color-scheme: light; --page: #ffffff; --text: #23262f; --muted: #5d6573;
 --code: #f4f5f8; --line: #dde1e8}
* {box-sizing: border-box}
body {margin: 0; background: var(--page); color: var(--text);
 font: 16px/1.6 system-ui, -apple-system, 'Segoe UI', sans-serif}
header {position: sticky; top: 0; z-index: 2; display: flex; gap: 8px; align-items: center;
 padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--page)}
header strong {margin-right: auto}
header button {font: inherit; font-size: 14px; color: inherit; background: var(--code);
 border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; cursor: pointer}
main {max-width: 45rem; margin: 0 auto; padding: 1rem 1rem 4rem}
h2 {font-size: 1.35rem; margin: 2.2rem 0 .8rem}
pre {background: var(--code); border: 1px solid var(--line); border-radius: 6px;
 padding: .8rem 1rem; overflow-x: auto; font-size: .875rem}
details {border-left: 3px solid var(--line); padding: .2rem 0 .2rem 1rem; margin: 1rem 0}
summary {cursor: pointer; font-weight: 600}
p {color: var(--muted)}
</style>
<header><strong>Player demo</strong>
 <button id="theme" type="button">Theme</button><button id="lang" type="button">Language</button></header>
<main>
<p>Compiler-traced examples from lessons 2, 4 and 3, then the manual pointer and struct fixtures.
The first trace is already open; the others initialize when opened.</p>
__SECTIONS__
</main>
<script>
document.getElementById('theme').onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
};
document.getElementById('lang').onclick = () => {
  const url = new URL(location.href);
  url.searchParams.set('lang', document.documentElement.lang === 'en' ? 'ru' : 'en');
  url.searchParams.set('theme', document.documentElement.dataset.theme);
  location.href = url;
};
</script>
</html>
`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function section(index: number, title: string, data: ExecutionTrace, opened: boolean): string {
  validate(data);
  const payload = dumpsSorted(data).replace(/</g, '\\u003c');
  const source = escapeHtml(data.source.join('\n'));
  return (
    `<h2 id="trace-${index}">${index}. ${escapeHtml(title)}</h2>\n<pre><code>${source}</code></pre>\n` +
    `<details${opened ? ' open' : ''}><summary>Execution trace</summary>\n` +
    `<div class="course-visualization"><script type="application/json">${payload}</script></div>\n` +
    `</details>`
  );
}

export function renderDemoHtml(): string {
  const traces: Array<[string, ExecutionTrace]> = [];
  for (const [title, source] of Object.entries({ ...EXAMPLES, ...POINTER_EXAMPLES })) {
    traces.push([title, trace(source)]);
  }
  for (const [title, source] of Object.entries({ ...TYPE_EXAMPLES, ...CONVERSION_EXAMPLES })) {
    traces.push([title, trace(source, { types: true })]);
  }
  for (const [title, source] of Object.entries(POINTER_ARITHMETIC_EXAMPLES)) {
    traces.push([title, trace(source)], [`${title}, with types`, trace(source, { types: true })]);
  }
  const fixturesDir = join(PLAYER_DIR, 'fixtures');
  const files = readdirSync(fixturesDir)
    .filter(f => f.endsWith('.json'))
    .sort();
  for (const file of files) {
    const data = JSON.parse(readFileSync(join(fixturesDir, file), 'utf8')) as ExecutionTrace;
    traces.push([data.title ?? basename(file, '.json'), data]);
  }
  const sections = traces.map(([title, data], i) => section(i + 1, title, data, i === 0));
  return PAGE.replace('__SECTIONS__', sections.join('\n\n'));
}

export function main(): void {
  const target = join(PLAYER_DIR, 'demo.html');
  writeFileSync(target, renderDemoHtml());
  console.log(target);
}
