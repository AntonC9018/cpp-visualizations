// Browser tests for the site player: keyboard focus survives every redraw.
// Run from the course root (see visualizations/README.md):
//   nix develop --command npm test --prefix visualizations
// Chromium comes from $CHROMIUM_EXECUTABLE (the default shell sets it).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { type Browser, type Page, chromium, webkit } from 'playwright';

import type { ExecutionTrace, LayoutTrace } from '../src/core/trace_format.ts';
import { trace as traceSource } from '../src/node/tracing.ts';
import type {} from '../src/player/index.ts';
import { STRIPES } from '../src/player/constants.ts';
import type { Geometry } from '../src/player/geometry.ts';

const player = new URL('../player/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, player), 'utf8');
// Lines: int a = 5; int b = 6; int* p = &a; int** pp = &p; **pp = 7; …
const trace = read('fixtures/pointer-double.json').replace(/</g, '\\u003c');
const PAGE = `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
<style>${read('player.css')}</style>
<div class="course-visualization"><script type="application/json">${trace}</script></div>
<script>${read('player.js')}</script>`;

interface PlayerElement extends HTMLElement {
  cvPlayer: {
    index: number;
    m: { steps: unknown[] };
    svg: SVGSVGElement;
    g: Geometry;
    settle(step: number): void;
    inspect(step: number, progress: number): void;
    duration: number;
    phases(step: number): { name: string; begin: number; end: number }[];
    end(): void;
  };
}

let browser: Browser | undefined;
let page: Page;
before(async () => {
  const explicit = process.env.PLAYWRIGHT_BROWSER;
  const legacy = process.env.BROWSER;
  const kind =
    explicit ??
    (legacy === 'chromium' || legacy === 'webkit' ? legacy : 'chromium');
  if (kind === 'webkit') {
    browser = await webkit.launch();
  } else if (kind === 'chromium') {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
  } else {
    throw new Error(`Unsupported PLAYWRIGHT_BROWSER=${kind}; expected "chromium" or "webkit"`);
  }
});
after(() => browser?.close());
beforeEach(async () => {
  page = await browser!.newPage({ viewport: { width: 1100, height: 900 } });
  // A fake clock drives requestAnimationFrame, so animations finish on demand.
  await page.clock.install();
  await page.setContent(PAGE);
});

const index = (): Promise<number> =>
  page.evaluate(
    () => (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.index
  );
const focused = (): Promise<{
  inside: boolean;
  line: string | null;
  action: string | null;
  tag: string;
}> =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const root = document.querySelector('.cv-player')!;
    return {
      inside: root.contains(active),
      line: active?.dataset?.line ?? null,
      action: active?.dataset?.action ?? null,
      tag: active?.tagName ?? '',
    };
  });
const finishAnimation = (): Promise<void> => page.clock.runFor(20_000);
// The first step of each source line, from the trace.
const firstStep = (line: number): number =>
  (JSON.parse(read('fixtures/pointer-double.json')) as ExecutionTrace).steps.findIndex(
    s => s.line === line
  );

test('Enter on a code line keeps focus there and the arrow keys step', async () => {
  await page.focus('.cv-line[data-line="1"]');
  await page.keyboard.press('Enter');
  assert.equal(await index(), firstStep(1));
  assert.deepEqual(await focused(), { inside: true, line: '1', action: null, tag: 'rect' });

  await page.keyboard.press('ArrowRight');
  assert.equal(await index(), firstStep(1) + 1);
  // Mid-animation and after the closing redraw, focus is still on the line.
  await page.clock.runFor(300);
  assert.equal((await focused()).line, '1');
  await finishAnimation();
  assert.equal((await focused()).line, '1');
  await page.keyboard.press('ArrowRight');
  assert.equal(await index(), firstStep(1) + 2);
});

test('the instant speed jumps to each settled state, and playing holds each a moment', async () => {
  const player = (): Promise<{ index: number; animated: boolean; steps: number }> =>
    page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        index: number;
        animated: boolean;
        m: { steps: unknown[] };
      };
      return { index: p.index, animated: p.animated, steps: p.m.steps.length };
    });
  assert.deepEqual(
    await page.$$eval('.cv-speed option', options => options.map(o => o.textContent)),
    ['0.5×', '1×', '1.5×', '2×', '⚡']
  );
  assert.equal(await page.getAttribute('.cv-speed option[value=instant]', 'aria-label'), 'Instant');
  await page.selectOption('.cv-speed', 'instant');
  await page.click('[data-action=next]');
  assert.deepEqual(await player(), { ...(await player()), index: 1, animated: false });
  await page.click('[data-action=play]');
  await page.clock.runFor(500);
  assert.equal((await player()).index, 2, 'the next state shows at once');
  await page.clock.runFor(1000);
  assert.equal((await player()).index, 3, 'and holds before the one after');
  const { steps } = await player();
  await page.clock.runFor(steps * 1000);
  assert.equal((await player()).index, steps - 1);
});

test('instant holds in wall-clock time and settles a paused step without playing it', async () => {
  const player = (): Promise<{ index: number; animated: boolean; running: boolean }> =>
    page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        index: number;
        animated: boolean;
        running: boolean;
      };
      return { index: p.index, animated: p.animated, running: p.running };
    });
  // A word to find while the menu has focus, a glyph once chosen or left.
  await page.focus('.cv-speed');
  assert.equal(await page.textContent('.cv-speed option[value=instant]'), 'Instant ⚡');
  await page.focus('[data-action=next]');
  assert.equal(await page.textContent('.cv-speed option[value=instant]'), '⚡');

  await page.selectOption('.cv-speed', '2');
  await page.selectOption('.cv-speed', 'instant');
  await page.click('[data-action=play]');
  await page.clock.runFor(600);
  assert.equal((await player()).index, 0, 'a hold does not follow the 2× rate');
  await page.clock.runFor(400);
  assert.equal((await player()).index, 1);
  await page.click('[data-action=play]');

  await page.selectOption('.cv-speed', '1');
  await page.click('[data-action=next]');
  await page.clock.runFor(300);
  await page.click('[data-action=play]'); // pauses the step under way
  assert.deepEqual(await player(), { index: 2, animated: true, running: false });
  await page.selectOption('.cv-speed', 'instant');
  assert.deepEqual(await player(), { index: 2, animated: false, running: false }, 'settled, still paused');
  await page.click('[data-action=play]');
  await page.clock.runFor(100);
  assert.equal((await player()).index, 3, 'play goes on from the settled state');
});

test('a theme change keeps focus', async () => {
  await page.focus('.cv-line[data-line="2"]');
  await page.keyboard.press(' ');
  const shown = await index();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.waitForFunction(
      value => (document.querySelector('.cv-player') as HTMLElement).dataset.cvTheme === value,
      theme
    );
    assert.equal((await focused()).line, '2');
  }
  await page.keyboard.press('ArrowRight');
  assert.equal(await index(), shown + 1);
});

test('a theme change during an animation keeps focus', async () => {
  await page.focus('.cv-player [data-action="next"]');
  await page.keyboard.press('Enter');
  await page.clock.runFor(500);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.waitForFunction(
    () => (document.querySelector('.cv-player') as HTMLElement).dataset.cvTheme === 'light'
  );
  assert.equal((await focused()).action, 'next');
  await finishAnimation();
  assert.equal((await focused()).action, 'next');
});

test('a button disabled under focus hands focus to the player', async () => {
  await page.click('.cv-player [data-action="next"]');
  await page.focus('.cv-player [data-action="back"]');
  // Back returns to the first step, which disables the focused Back button.
  await page.keyboard.press('Enter');
  assert.equal(await index(), 0);
  assert.deepEqual(await focused(), { inside: true, line: null, action: null, tag: 'DIV' });
  await page.keyboard.press('ArrowRight');
  assert.equal(await index(), 1);
});

// This fixture is emitted by the compiler-backed tracer from lesson 05, example 26.
// Its copied pointer still points into s1, while s2.a keeps the old integer value.
test('a generated struct trace plays shallow copies in both themes', async () => {
  const generated = JSON.parse(
    readFileSync(new URL('fixtures/struct-generated.json', import.meta.url), 'utf8')
  ) as ExecutionTrace;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const theme of ['dark', 'light']) {
    const html = PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')).replace(
      'data-theme="dark"',
      `data-theme="${theme}"`
    );
    await page.setContent(html);
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    await page.evaluate(() => {
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      for (let step = 0; step < playerEl.m.steps.length; step++) {
        playerEl.settle(step);
        if (/NaN|undefined/.test(playerEl.svg.innerHTML)) throw new Error('invalid struct geometry');
      }
      playerEl.end();
    });
    await finishAnimation();
    const shown = (await page.locator('.cv-stage').textContent()) ?? '';
    assert.match(shown, /s1/);
    assert.match(shown, /s2/);
    assert.equal(generated.steps.at(-1)!.values['s1.a'], 2);
    assert.equal(generated.steps.at(-1)!.values['s2.a'], 1);
    assert.equal(generated.steps.at(-1)!.targets['s2.pa'], 's1.a');
  }
  assert.deepEqual(errors, []);
});

// Lesson 04, example 3: a bare `std::cout << std::endl;` prints a newline and no value.
test('a bare std::endl prints a visible newline glyph in both languages and themes', async () => {
  const generated = JSON.parse(
    readFileSync(new URL('fixtures/endl-generated.json', import.meta.url), 'utf8')
  ) as ExecutionTrace;
  const last = generated.steps.length - 1;
  assert.deepEqual(generated.steps[last].op, { kind: 'print', value: '\n', span: [13, 22] });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [lang, theme, status] of [
    ['en', 'dark', 'Print a newline'],
    ['ru', 'light', 'Вывод перевода строки'],
  ] as const) {
    await page.setContent(
      PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')).replace(
        'lang="en" data-theme="dark"',
        `lang="${lang}" data-theme="${theme}"`
      )
    );
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const midPrint = await page.evaluate(stepIndex => {
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      for (let step = 0; step <= stepIndex; step++) {
        playerEl.settle(step);
        if (/NaN|undefined/.test(playerEl.svg.innerHTML)) {
          throw new Error(`invalid geometry at step ${step}`);
        }
      }
      playerEl.inspect(stepIndex, 0.5);
      return [...playerEl.svg.querySelectorAll('text')].map(element => element.textContent);
    }, last);
    // The newline travels as a glyph from `std::endl` and lands as a line break.
    assert.ok(midPrint.includes('↵'), 'the travelling newline is visible');
    assert.equal(await page.locator('.cv-status').textContent(), status);
    await page.evaluate(() =>
      (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.end()
    );
    const settled = await page.evaluate(() =>
      [...document.querySelectorAll('.cv-player svg text')].map(element => element.textContent)
    );
    assert.ok(!settled.includes('↵'), 'no glyph stays in the output');
    assert.ok(settled.includes('2'), 'the earlier output stays');
  }
  assert.deepEqual(errors, []);
});

test('generated array frames show an element address only when used', async () => {
  const generated = traceSource(`
    std::array<int, 3> a{1, 2, 3};
    auto& row = a;
    int& last = row[2];
    int* p = &row[2];
    last = 7;
    p = nullptr;
  `);
  const start = generated.variables.find(v => v.name === 'a')!.address;
  const address = start + 8;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    const snapshots = await page.evaluate(({ address, start }) => {
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      return playerEl.m.steps.map((_, index) => {
        playerEl.settle(index);
        if (/NaN|undefined/.test(playerEl.svg.innerHTML)) {
          throw new Error(`invalid geometry at step ${index}`);
        }
        const labels = [...playerEl.svg.querySelectorAll('text')];
        // The addresses over the cells, lettered smaller than those in cells and in the pane.
        const addresses = [...playerEl.svg.querySelectorAll('.cv-address')]
          .filter(label => label.getAttribute('font-size') === '23.8');
        return {
          start: addresses.some(label => label.textContent === String(start)),
          element: addresses.some(label => label.textContent === String(address)),
          lastIndex: labels.some(label => label.textContent === '[2]'),
        };
      });
    }, { address, start });
    const addressTaken = generated.steps.findIndex(s => s.op?.kind === 'addr');
    const writing = generated.steps.findIndex(s => s.line === 4 && s.op?.kind === 'write');
    assert.deepEqual(snapshots[0], { start: true, element: false, lastIndex: true });
    assert.equal(snapshots[addressTaken].element, true);
    assert.equal(snapshots[writing].element, true);
    assert.equal(snapshots.at(-1)?.element, false);
  }
  assert.deepEqual(errors, []);
});

test('addresses are lettered in the embedded font, and plain values are not', async () => {
  // `a` stands at 84, and holds 84.
  const generated = traceSource('int a = 84; int* p = &a; int* n = nullptr; *p = 9; std::cout << a;');
  assert.equal(generated.variables.find(v => v.name === 'a')!.address, 84);
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const steps = {
    taken: generated.steps.findIndex(step => step.op?.kind === 'addr'),
    stored: generated.steps.findIndex(step => step.op?.kind === 'write' && step.op.name === 'n'),
  };
  const shown = await page.evaluate(async ({ taken, stored }) => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.inspect(taken, 0.5);
    const inFlight = [...p.svg.querySelectorAll('.cv-address')].map(text => text.textContent);
    p.settle(stored);
    await document.fonts.ready;
    const toScreen = p.svg.getScreenCTM()!;
    const cell = (name: string) => {
      const { x, y, w, h } = p.g.box(name)!;
      const middle = new DOMPoint(x + w / 2, y + h / 2).matrixTransform(toScreen);
      return [...p.svg.querySelectorAll('text')]
        .filter(text => {
          const { left, right, top, bottom } = text.getBoundingClientRect();
          return left < middle.x && middle.x < right && top < middle.y && middle.y < bottom;
        })
        .map(text => ({ text: text.textContent, lettered: text.classList.contains('cv-address') }));
    };
    return {
      inFlight,
      cells: { a: cell('a'), p: cell('p'), n: cell('n') },
      font: getComputedStyle(p.svg.querySelector('.cv-address')!).fontFamily,
      loaded: [...document.fonts].map(face => `${face.family.replace(/["']/g, '')} ${face.status}`),
    };
  }, steps);
  assert.ok(shown.inFlight.includes('84'));
  assert.deepEqual(shown.cells, {
    a: [{ text: '84', lettered: false }],
    p: [{ text: '84', lettered: true }],
    n: [{ text: '0', lettered: true }],
  });
  assert.match(shown.font, /^["']?cv-address/);
  assert.deepEqual(shown.loaded, ['cv-address loaded']);
});

test('the player wraps a long statement only as its available width shrinks', async () => {
  const generated = traceSource(`
    std::array<std::array<int, 2>, 3> arr{
        std::array{1, 2}, {3, 4}, {5, 6},
    };
    arr[2][1] = 8;
  `);
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.evaluate(() => {
    const root = document.querySelector('.course-visualization') as PlayerElement;
    root.cvPlayer.end();
  });

  const rowCount = () => page.evaluate(() => {
    const root = document.querySelector('.course-visualization') as PlayerElement;
    return root.cvPlayer.g.codeRows[0].length;
  });
  assert.equal(await rowCount(), 1);

  // Both widths use the side-by-side layout. Wrapping must still respond to the resize.
  await page.setViewportSize({ width: 820, height: 900 });
  await page.waitForFunction(() => {
    const { g } = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    return !g.stacked && g.codeRows[0].length > 1;
  });
  const spacing = await page.evaluate(() => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    const rows = p.g.codeRows[0];
    return {
      continuation: rows[1].y - rows[0].y,
      nextStatement: p.g.lineY(1) - rows.at(-1)!.y,
      valid: !/NaN|undefined/.test(p.svg.innerHTML),
    };
  });
  assert.ok(spacing.continuation < spacing.nextStatement);
  assert.ok(spacing.valid);
  assert.equal(await index(), generated.steps.length - 1);
  await page.focus('.cv-line[data-line="0"]');
  await page.keyboard.press('Enter');
  assert.equal(await index(), 0);
});

test('a phone hiding its URL bar on scroll does not rescale the player', async () => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.setContent(PAGE);
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForFunction(() =>
    (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.g.stacked
  );
  const size = () => page.evaluate(() => {
    const { svg } = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    const box = svg.getBoundingClientRect();
    return { viewBox: svg.getAttribute('viewBox'), width: box.width, height: box.height };
  });
  const before = await size();

  // The toolbar hides: innerHeight grows while the initial containing block keeps its height.
  await page.evaluate(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 820 });
    window.dispatchEvent(new Event('resize'));
  });
  await page.clock.runFor(100);
  assert.deepEqual(await size(), before);
});

test('a pointer to a narrow array element lands on its cell', async () => {
  const generated = traceSource(
    'std::array<uint8_t, 32> a; a[0] = 1; auto p = &a[1];'
  );
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  const landing = await page.evaluate(() => {
    const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    playerEl.end();
    const cell = playerEl.g.box('a.[1]')!;
    const arrow = playerEl.svg.querySelector('path[d="M -11 -6.5 L 0 0 L -11 6.5 Z"]')!;
    const transform = arrow.getAttribute('transform')!;
    return { x: Number(/^translate\(([^ ]+)/.exec(transform)![1]), left: cell.x, right: cell.x + cell.w };
  });
  assert.ok(landing.left <= landing.x && landing.x <= landing.right, JSON.stringify(landing));
});

// A typed trace: two conversions, then a statement whose types do not fit.
test('a typed trace labels types and shows a mismatch in both languages and themes', async () => {
  const generated = JSON.parse(
    readFileSync(new URL('fixtures/types-generated.json', import.meta.url), 'utf8')
  ) as ExecutionTrace;
  const last = generated.steps.length - 1;
  assert.equal(generated.steps[last].op?.kind, 'clash');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [lang, theme, status] of [
    ['en', 'dark', 'Does not compile: b is uint8_t, int* p needs int*'],
    ['ru', 'light', 'Не компилируется: b имеет тип uint8_t, а для int* p нужен int*'],
  ] as const) {
    await page.setContent(
      PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')).replace(
        'lang="en" data-theme="dark"',
        `lang="${lang}" data-theme="${theme}"`
      )
    );
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const labels = await page.evaluate(stepIndex => {
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      for (let step = 0; step <= stepIndex; step++) {
        playerEl.settle(step);
        if (/NaN|undefined/.test(playerEl.svg.innerHTML)) {
          throw new Error(`invalid geometry at step ${step}`);
        }
      }
      playerEl.inspect(stepIndex, 0.5);
      return [...playerEl.svg.querySelectorAll('text')].map(element => element.textContent);
    }, last);
    for (const label of ['uint32_t', 'uint8_t', 'int*', '≠']) {
      assert.ok(labels.includes(label), `${label} is drawn`);
    }
    assert.equal(await page.locator('.cv-status').textContent(), status);
  }
  assert.deepEqual(errors, []);
});

test('long pane type labels neither overlap nor leave the pane', async () => {
  for (const source of [
    'unsigned long long a{ 1 }; unsigned long b{ 2 }; unsigned long long c = a + b;',
    'auto a = 1ull; std::cout << a;',
    'int a{ 5 }; int& r{ a };',
  ]) {
    const typed = traceSource(source, { types: true });
    await page.setContent(PAGE.replace(trace, JSON.stringify(typed).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const problems = await page.evaluate(steps => {
      type Box = { x: number; y: number; w: number; h: number };
      const box = (rect: Element): Box => {
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(a => Number(rect.getAttribute(a)));
        return { x, y, w, h };
      };
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      const found: string[] = [];
      for (let step = 0; step < steps; step++) {
        playerEl.settle(step);
        const pane = box(playerEl.svg.querySelector('.cv-pane rect')!);
        const labels = [...playerEl.svg.querySelectorAll('.cv-pane-type')].map(g => ({
          text: g.querySelector('text')!.textContent,
          ...box(g.querySelector('rect')!),
        }));
        labels.forEach((a, i) => {
          if (a.x < pane.x || a.x + a.w > pane.x + pane.w || a.y < pane.y || a.y + a.h > pane.y + pane.h) {
            found.push(`step ${step}: ${a.text} leaves the pane`);
          }
          for (const b of labels.slice(i + 1)) {
            const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
            if (!apart) found.push(`step ${step}: ${a.text} overlaps ${b.text}`);
          }
        });
      }
      return found;
    }, typed.steps.length);
    assert.deepEqual(problems, [], source);
  }
});

test('a bits trace draws bytes in either order and copies the sign bit, in both themes', async () => {
  const bits = traceSource('int8_t a{ -3 }; int b{ static_cast<int>(a) }; uint8_t c{ 253 }; int d{ c };', {
    bits: true,
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const host = page.locator('.course-visualization');
  const bytesOf = (name: string): Promise<string> =>
    page.evaluate(
      name => (document.querySelector(`.cv-byte-hex[data-name="${name}"]`)?.textContent ?? '').replace(/(..)/g, '$1 ').trim(),
      name
    );
  const convertFrom = (type: string): number =>
    bits.steps.findIndex(step => step.op?.kind === 'convert' && step.op.from === type);
  const workbench = (step: number): Promise<string[]> =>
    host.evaluate((h: PlayerElement, step) => {
      h.cvPlayer.settle(step);
      return [...h.cvPlayer.svg.querySelectorAll('.cv-bit-byte')].map(g => g.getAttribute('data-bits')!);
    }, step);

  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), theme);
    await page.getByRole('button', { name: 'Little-endian' }).click();
    await host.evaluate((h: PlayerElement) => h.cvPlayer.end());
    assert.equal(await bytesOf('b'), 'FD FF FF FF');
    assert.equal(await bytesOf('d'), 'FD 00 00 00');
    await page.getByRole('button', { name: 'Big-endian' }).click();
    assert.equal(await page.getByRole('button', { name: 'Big-endian' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await bytesOf('b'), 'FF FF FF FD');

    const signed = await workbench(convertFrom('int8_t'));
    assert.deepEqual([...signed].sort(), ['11111101', '11111111', '11111111', '11111111']);
    const unsigned = await workbench(convertFrom('uint8_t'));
    assert.deepEqual([...unsigned].sort(), ['00000000', '00000000', '00000000', '11111101']);
  }
  assert.deepEqual(errors, []);
});

test('a bits trace reads hex literals and fits eight bytes in a narrow player', async () => {
  const bits = traceSource('int16_t a{ 0x1234 }; int64_t b{ a };', { bits: true });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 391, height: 900 });
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const host = page.locator('.course-visualization');
  const converts = bits.steps.flatMap((step, i) => (step.op?.kind === 'convert' ? [i] : []));
  const workbench = (step: number) =>
    host.evaluate((h: PlayerElement, step) => {
      h.cvPlayer.settle(step);
      const stage = h.cvPlayer.svg.getBoundingClientRect();
      return [...h.cvPlayer.svg.querySelectorAll('.cv-bit-byte')].map(g => {
        const box = g.getBoundingClientRect();
        return { bits: g.getAttribute('data-bits')!, inside: box.left >= stage.left && box.right <= stage.right };
      });
    }, step);

  const narrowed = await workbench(converts[0]);
  assert.deepEqual(narrowed.map(b => b.bits).slice(-2), ['00010010', '00110100']);
  const widened = await workbench(converts[1]);
  assert.equal(widened.length, 8);
  assert.deepEqual(widened.filter(b => !b.inside), []);
  assert.deepEqual(errors, []);
});

test('a bits trace keeps the value in the workbench while printing it', async () => {
  const bits = traceSource('int a{ 7 }; std::cout << a;', { bits: true });
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const print = bits.steps.findIndex(step => step.op?.kind === 'print');
  const shown = await page.locator('.course-visualization').evaluate((h: PlayerElement, step) => {
    h.cvPlayer.settle(step);
    return [...h.cvPlayer.svg.querySelectorAll('.cv-bit-byte')].map(g => g.getAttribute('data-bits')!);
  }, print);
  assert.deepEqual(shown, ['00000000', '00000000', '00000000', '00000111']);
});

test('a bits trace stacks the operands of a bitwise operator over their result', async () => {
  const bits = traceSource('uint8_t a{ 6 }; uint8_t b = static_cast<uint8_t>(a & 3); b ^= 7;', { bits: true });
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const evals = bits.steps.flatMap((step, i) => (step.op?.kind === 'eval' ? [i] : []));
  const rows = await page.locator('.course-visualization').evaluate((h: PlayerElement, steps) =>
    steps.map(step => {
      h.cvPlayer.settle(step);
      const bytes = [...h.cvPlayer.svg.querySelectorAll('.cv-bit-byte')].map(g => g.getAttribute('data-bits')!);
      return bytes.filter((_, i) => i % 4 === 3);   // the lowest byte of each int
    }), evals);
  assert.deepEqual(rows, [
    ['00000110', '00000011', '00000010'],
    ['00000010', '00000111', '00000101'],
  ]);
});

/** Each bitwise step of `source` at moments `share` of the way through its work: the lowest result byte shown. */
async function resultDuringWork(source: string, shares: number[]): Promise<{ seconds: number; shown: string[] }[]> {
  const bits = traceSource(source, { bits: true });
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  return page.locator('.course-visualization').evaluate((h: PlayerElement, shares) => {
    const visible = (node: Element): boolean => {
      for (let el: Element | null = node; el && el.tagName !== 'svg'; el = el.parentElement)
        if (Number(getComputedStyle(el).opacity) < 0.5) return false;
      return true;
    };
    const player = h.cvPlayer;
    return player.m.steps.flatMap((_, i) => {
      const bits = player.phases(i).filter(({ name }) => ['columns', 'sweep', 'shift'].includes(name));
      if (!bits.length) return [];
      const work = { begin: bits[0].begin, end: bits.at(-1)!.end };
      const shown = shares.map(share => {
        const at = work.begin + share * (work.end - work.begin);
        player.inspect(i, at);
        // The digits standing on the workbench's lowest line of bits, over the lowest byte.
        const digits = [...player.svg.querySelectorAll('.cv-bit-byte text')]
          .filter(text => text.getAttribute('font-size') === '24' && visible(text))
          .map(text => ({ box: text.getBoundingClientRect(), bit: text.textContent! }));
        const line = Math.max(...digits.map(d => d.box.bottom));
        const low = digits.filter(d => line - d.box.bottom < 3).sort((a, b) => a.box.left - b.box.left);
        return low.map(d => d.bit).join('').slice(-8);
      });
      return [{ seconds: work.end - work.begin, shown }];
    });
  }, shares);
}

test('the bits of a bitwise operator meet one column at a time', async () => {
  // 5 ^ 3 takes four turns: one for each of the three low columns, and one for the zeros above.
  const [xor] = await resultDuringWork('int a{ 5 }; int b = a ^ 3;', [0.15, 0.35, 0.55, 0.99]);
  assert.deepEqual(xor.shown, ['0', '10', '110', '00000110']);
  assert.ok(xor.seconds > 2, `three bits and the rest meet in ${xor.seconds} s`);
  // Many columns share a bounded time.
  const [wide] = await resultDuringWork('int a{ 1431655765 }; int b = a | 3;', [0.99]);
  assert.ok(wide.seconds < 6.3 && wide.seconds > 4, `${wide.seconds}`);
});

test('a bitwise not flips its bits in turn, and a shift carries them over', async () => {
  const [not] = await resultDuringWork('int a{ 5 }; int b = ~a;', [0, 0.35, 0.99]);
  assert.deepEqual(not.shown, ['00000101', '00000110', '11111010']);
  for (const [source, before, after] of [
    ['int a{ 5 }; int b = a << 2;', '00000101', '00010100'],
    ['int a{ 5 }; int b = a >> 1;', '00000101', '00000010'],
    ['int a{ -5 }; int b = a >> 1;', '11111011', '11111101'],
  ]) {
    const [shift] = await resultDuringWork(source, [0, 1]);
    assert.deepEqual([shift.shown[0], shift.shown[1]], [before, after], source);
  }
});

test('the operands of a bitwise operator stay inside their card, pane and drawing', async () => {
  const sources = [
    'int a{ 255 }; int b = a & 1;',
    'int a{ 6 }; auto b = a & 0xFFFFFFFF;',
    'int a{ -5 }; int b = a | -1000000000;',
    'uint32_t a{ 6 }; int b{ -1 }; uint32_t c = a bitand b;',
    'int64_t a{ 9007199254740991LL }; int64_t b = a & 1LL;',
  ];
  for (const width of [1100, 340]) {
    await page.setViewportSize({ width, height: 900 });
    for (const source of sources) {
      const bits = traceSource(source, { bits: true });
      await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
      await page.evaluate(() => window.CourseVisualization!.scan());
      await page.waitForSelector('.cv-player');
      const step = bits.steps.findIndex(({ op }) => op?.kind === 'eval');
      const { rows, outside } = await page.locator('.course-visualization').evaluate((h: PlayerElement, step) => {
        h.cvPlayer.settle(step);
        const bench = h.cvPlayer.svg.querySelector('.cv-bits-workbench')!;
        const card = bench.querySelector('rect')!.getBoundingClientRect();
        const stage = h.cvPlayer.svg.getBoundingClientRect();
        const within = (box: DOMRect, frame: DOMRect): boolean => box.left >= frame.left - 0.5 && box.right <= frame.right + 0.5;
        return {
          rows: new Set([...bench.querySelectorAll('.cv-bit-byte')].map(g => Math.round(g.getBoundingClientRect().top))).size,
          outside: [...bench.querySelectorAll('text')]
            .filter(text => !within(text.getBoundingClientRect(), card) || !within(card, stage))
            .map(text => text.textContent),
        };
      }, step);
      assert.equal(rows, 3, `${source} at ${width}`);
      assert.deepEqual(outside, [], `${source} at ${width}`);
    }
  }
});

test('a bits trace lays variables flush on the byte grid, hatches padding, and pulses only changed bytes', async () => {
  const bits = traceSource('int8_t a{ 5 }; int b; b = 5; b = 2;', { bits: true });
  await page.setContent(PAGE.replace(trace, JSON.stringify(bits).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const write2 = bits.steps.findIndex(step => step.op?.kind === 'write' && step.op.value === '2');
  const uninitStep = bits.steps.findIndex(step => step.values.b === '?');
  const report = await page.locator('.course-visualization').evaluate((h: PlayerElement, { write2, uninitStep }) => {
    const g = h.cvPlayer.g;
    const base = Math.min(...g.leaves.map(l => l.address));
    const bLeaf = g.leaves.find(l => l.name === 'b')!;
    const aligned = g.leaves.every(
      l => Math.abs(l.x - (g.memX + (l.address - base) * g.byteWidth)) < 0.01 &&
           Math.abs(l.w - l.size * g.byteWidth) < 0.01
    );
    h.cvPlayer.settle(uninitStep);
    const uninitHex = h.cvPlayer.svg.querySelector('.cv-byte-hex[data-name="b"]')?.textContent ?? '';
    const paddingCount = h.cvPlayer.svg.querySelectorAll('.cv-byte-padding').length;
    h.cvPlayer.inspect(write2, 1.5);
    const lePulseGs = [...h.cvPlayer.svg.querySelectorAll('.cv-byte-hex[data-name="b"] animateTransform[type="scale"]')].map(
      el => el.parentElement!.parentElement!.getAttribute('transform') ?? ''
    );
    return { aligned, uninitHex, paddingCount, lePulseGs, bx: bLeaf.x, bw: g.byteWidth };
  }, { write2, uninitStep });
  await page.getByRole('button', { name: 'Big-endian' }).click();
  const bePulseGs = await page.locator('.course-visualization').evaluate((h: PlayerElement, step) => {
    h.cvPlayer.inspect(step, 1.5);
    return [...h.cvPlayer.svg.querySelectorAll('.cv-byte-hex[data-name="b"] animateTransform[type="scale"]')].map(
      el => el.parentElement!.parentElement!.getAttribute('transform') ?? ''
    );
  }, write2);
  const pulseX = (t: string): number => Number(t.match(/translate\(([-\d.]+)/)?.[1]);
  assert.equal(report.aligned, true);
  assert.equal(report.uninitHex, '????????');
  assert.equal(report.paddingCount, 1);
  // Only the modified byte pulses: byte 0 (leftmost) in LE, byte 3 (rightmost) in BE.
  assert.equal(report.lePulseGs.length, 1);
  assert.equal(bePulseGs.length, 1);
  assert.ok(Math.abs(pulseX(report.lePulseGs[0]) - (report.bx + report.bw / 2)) < 0.5);
  assert.ok(Math.abs(pulseX(bePulseGs[0]) - (report.bx + 3.5 * report.bw)) < 0.5);
});

test('a trace without bits has no byte order switch', async () => {
  await page.waitForSelector('.cv-player');
  assert.equal(await page.locator('.cv-endian').count(), 0);
});

// `struct A { uint8_t f1; int f2; uint8_t f3; }`: padding after f1 and after f3.
const PADDED_LAYOUT: LayoutTrace = {
  format: 1,
  kind: 'layout',
  records: [
    {
      name: 'A',
      size: 12,
      alignment: 4,
      fields: [
        { name: 'f1', type: 'uint8_t', offset: 0, size: 1, kind: 'int' },
        { name: 'f2', type: 'int', offset: 4, size: 4, kind: 'int' },
        { name: 'f3', type: 'uint8_t', offset: 8, size: 1, kind: 'int' },
      ],
    },
  ],
};

// `struct A { int a; int b; }`: no padding, so no alignment either.
const PLAIN_LAYOUT: LayoutTrace = {
  format: 1,
  kind: 'layout',
  records: [
    {
      name: 'A',
      size: 8,
      alignment: 4,
      fields: [
        { name: 'a', type: 'int', offset: 0, size: 4, kind: 'int' },
        { name: 'b', type: 'int', offset: 4, size: 4, kind: 'int' },
      ],
    },
  ],
};

const linkedBytes = (): Promise<number> => page.locator('.cv-byte.cv-linked').count();

test('static layout links fields, padding and bytes in both themes and initializes lazily', async () => {
  await page.close();
  page = await browser!.newPage({ viewport: { width: 1100, height: 900 } });
  await page.setContent(`<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
    <style>${read('player.css')}</style><details><summary>Answer</summary>
    <div class="course-visualization"><script type="application/json">${JSON.stringify(PADDED_LAYOUT)}</script>
    </div></details><script>${read('player.js')}</script>`);
  await page.evaluate(() => window.CourseVisualization!.scan());
  assert.equal(await page.locator('.cv-layout').count(), 0);
  await page.locator('summary').click();
  await page.waitForSelector('.cv-layout');
  const text = (await page.locator('.cv-layout-record').textContent()) ?? '';
  assert.match(text, /padding ×3.*padding ×3/);
  assert.match(text, /alignof = max\(1, 4, 1\) = 4/);
  assert.match(text, /padding 6 B/);
  const row = page.locator('.cv-layout-row[data-layout-key="0:1"]');
  const bytes = page.locator('.cv-byte[data-layout-key="0:1"]');
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.waitForFunction(
      value => (document.querySelector('.cv-player') as HTMLElement).dataset.cvTheme === value,
      theme
    );
    await page.mouse.move(1000, 800);
    await page.locator('.cv-layout').screenshot({ path: `/tmp/layout-${theme}-idle.png` });
    await row.hover();
    assert.equal(await linkedBytes(), 4);
    await page.locator('.cv-layout').screenshot({ path: `/tmp/layout-${theme}-hover.png` });
    await bytes.first().hover();
    assert.equal(await row.evaluate(e => e.classList.contains('cv-linked')), true);
    await row.focus();
    await page.keyboard.press('Enter');
    assert.equal(await linkedBytes(), 4);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.mouse.move(1000, 800);
    await page.locator('summary').focus();
  }
  await row.focus();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  assert.equal(await row.evaluate(e => e === document.activeElement), true);
  await page.locator('[data-layout-key="0:all"]').first().hover();
  assert.equal(await linkedBytes(), 12);
  // One padding row links its own run; the padding total links every padding byte.
  await page.locator('.cv-layout-padding').first().hover();
  assert.equal(await linkedBytes(), 3);
  await page.locator('.cv-layout-fact[data-layout-key="0:pad"]').hover();
  assert.equal(await linkedBytes(), 6);
  // alignof links the widest field.
  await page.locator('.cv-layout-fact[data-layout-key="0:widest"]').hover();
  assert.equal(await linkedBytes(), 4);
  assert.equal(await row.evaluate(e => e.classList.contains('cv-linked')), true);
  assert.equal(await page.locator('.cv-controls').count(), 0);
});

// `struct A { int a; int* p; }`: 8 bytes are the widest field the layout view draws.
const POINTER_LAYOUT: LayoutTrace = {
  format: 1,
  kind: 'layout',
  records: [
    {
      name: 'A',
      size: 16,
      alignment: 8,
      fields: [
        { name: 'a', type: 'int', offset: 0, size: 4, kind: 'int' },
        { name: 'p', type: 'int *', offset: 8, size: 8, kind: 'ptr' },
      ],
    },
  ],
};
// A fresh page without the fake clock, which would hold back lazy initialization.
const showLayout = async (layout: LayoutTrace, width: number): Promise<void> => {
  await page.close();
  page = await browser!.newPage({ viewport: { width: 1100, height: 900 } });
  await page.setContent(`<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
    <style>${read('player.css')}</style>
    <div class="course-visualization" style="width:${width}px">
    <script type="application/json">${JSON.stringify(layout)}</script></div>
    <script>${read('player.js')}</script>`);
  await page.waitForSelector('.cv-layout');
};

test('static layout shows alignment only when it inserted padding', async () => {
  await showLayout(PLAIN_LAYOUT, 760);
  const text = (await page.locator('.cv-layout-record').textContent()) ?? '';
  assert.doesNotMatch(text, /alignof|padding/);
  assert.equal(await page.locator('.cv-byte-slot').count(), 0);
  // Offsets mark where each field starts, and the end.
  assert.deepEqual(await page.locator('.cv-layout-tick').allTextContents(), ['0', '4', '8']);

  await showLayout(PADDED_LAYOUT, 760);
  assert.equal(await page.locator('.cv-byte-slot').count(), 3);
  assert.deepEqual(await page.locator('.cv-layout-tick').allTextContents(), ['0', '4', '8', '12']);
});

test('static layout exposes the locked selection as pressed toggle buttons', async () => {
  await showLayout(POINTER_LAYOUT, 760);
  const pressed = (): Promise<Array<string | undefined>> =>
    page
      .locator('[aria-pressed="true"]')
      .evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.layoutKey));
  const row = page.locator('.cv-layout-row[data-layout-key="0:1"]');
  assert.equal(await page.locator('.cv-layout-target:not([aria-pressed="false"])').count(), 0);
  await row.click();
  assert.deepEqual(await pressed(), ['0:1']);
  assert.equal(await linkedBytes(), 8);
  await row.click();
  assert.deepEqual(await pressed(), []);
  // Clicking a byte locks its field, and the field's row shows as pressed.
  await page.locator('.cv-byte[data-layout-key="0:0"]').first().click();
  assert.deepEqual(await pressed(), ['0:0']);
  await page.keyboard.press('Escape');
  assert.deepEqual(await pressed(), []);
  assert.equal(await page.locator('.cv-linked').count(), 0);
});

test('static layout fits the tape and field names in a narrow host without clipping', async () => {
  const node: LayoutTrace = {
    format: 1,
    kind: 'layout',
    records: [
      {
        name: 'Node',
        size: 32,
        alignment: 8,
        fields: [
          { name: 'tag', type: 'uint8_t', offset: 0, size: 1, kind: 'int' },
          { name: 'id', type: 'uint64_t', offset: 8, size: 8, kind: 'int' },
          { name: 'flags', type: 'uint8_t', offset: 16, size: 1, kind: 'int' },
          { name: 'count', type: 'int', offset: 20, size: 4, kind: 'int' },
          { name: 'next', type: 'Node *', offset: 24, size: 8, kind: 'ptr' },
        ],
      },
    ],
  };
  for (const [name, layout, width] of [
    ['pointer-narrow', POINTER_LAYOUT, 224],
    ['node-narrow', node, 300],
    ['node-desktop', node, 760],
  ] as const) {
    await showLayout(layout, width);
    const problems = await page.evaluate(() => {
      const host = document.querySelector('.course-visualization')!.getBoundingClientRect();
      const outside = [
        ...document.querySelectorAll('.cv-layout-target, .cv-layout-label > b, .cv-layout-tick'),
      ].filter(element => {
        const box = element.getBoundingClientRect();
        return box.left < host.left - 0.5 || box.right > host.right + 0.5;
      });
      const overflowing = [...document.querySelectorAll('.cv-player')].filter(
        element => element.scrollWidth > element.clientWidth
      );
      // Field names sharing a row must not touch.
      const names = [...document.querySelectorAll<HTMLElement>('.cv-layout-label')];
      const overlapping = names.filter((label, i) =>
        names.slice(i + 1).some(other => {
          if (other.style.gridRow !== label.style.gridRow) return false;
          const a = label.firstElementChild!.getBoundingClientRect();
          const b = other.firstElementChild!.getBoundingClientRect();
          return a.right > b.left && b.right > a.left;
        })
      );
      return [...outside, ...overflowing, ...overlapping].map(element =>
        element.outerHTML.slice(0, 80)
      );
    });
    assert.deepEqual(problems, [], `${name}: clipped, overflowing or overlapping elements`);
    await page.locator('.course-visualization').screenshot({ path: `/tmp/layout-${name}.png` });
  }
});

// `a += b` opens into `a = 5 + b` as the old value of a arrives at the operator.
test('a compound assignment reads into its operator in both languages', async () => {
  const generated = traceSource('struct P { int x; int y; }; P s{1, 2}; s.x += 4;');
  const read = generated.steps.findIndex(step => step.op?.kind === 'read');
  assert.equal(generated.steps[read].pane, 's.x = 1 + 4');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [lang, theme, status] of [
    ['en', 'dark', 'Read s.x: 1; s.x += … becomes s.x = 1 + …'],
    ['ru', 'light', 'Чтение s.x: 1; s.x += … превращается в s.x = 1 + …'],
  ] as const) {
    await page.setContent(
      PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')).replace(
        'lang="en" data-theme="dark"',
        `lang="${lang}" data-theme="${theme}"`
      )
    );
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const texts = await page.evaluate(stepIndex => {
      const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      const shown: string[][] = [];
      for (const progress of [0.1, 3]) {
        playerEl.inspect(stepIndex, progress);
        if (/NaN|undefined/.test(playerEl.svg.innerHTML)) throw new Error('invalid geometry');
        shown.push([...playerEl.svg.querySelectorAll('text')].map(element => element.textContent ?? ''));
      }
      return shown;
    }, read);
    assert.ok(texts[0].join('').includes('s.x += 4'), 'the pane reads as written until the value arrives');
    assert.ok(texts[1].join('').includes('= 1 +'), 'then the pane reads s.x = 1 + 4');
    assert.equal(await page.locator('.cv-status').textContent(), status);
  }
  assert.deepEqual(errors, []);
});

// The bundled player shows floats as the tracer does: the shortest decimal that reads back.
test('memory cells show the short float display', async () => {
  const generated = traceSource('float f = 0.1f; double d = 1e20;');
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const texts = await page.evaluate(() => {
    const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    playerEl.end();
    return [...playerEl.svg.querySelectorAll('text')].map(element => element.textContent ?? '');
  });
  assert.ok(texts.includes('0.1') && texts.includes('1e+20'), texts.join(' | '));
  assert.ok(!texts.some(text => text.includes('0.100000001')), 'no float noise digits');
});

test('the phases of a step follow one another and fill its animation', async () => {
  const phasesOf = async (source: string, flags: object) => {
    const generated = traceSource(source, flags);
    await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const steps = await page.locator('.course-visualization').evaluate((h: PlayerElement) =>
      h.cvPlayer.m.steps.map((_, i) => {
        h.cvPlayer.inspect(i, 0);
        return { phases: h.cvPlayer.phases(i), seconds: h.cvPlayer.duration };
      }));
    return steps.map(({ phases, seconds }, i) => {
      phases.forEach(({ begin, end }, k) => {
        assert.equal(begin, k ? phases[k - 1].end : 0);
        assert.ok(end > begin);
      });
      assert.ok(Math.abs(phases.at(-1)!.end + generated.steps[i].hold - seconds) < 1e-9);
      return `${generated.steps[i].op?.kind ?? 'show'}: ${phases.map(({ name }) => name).join(' ')}`;
    });
  };
  assert.deepEqual(await phasesOf('int a{ 5 }; int b = (a ^ 3) >> 1;', { bits: true }), [
    'show: copy',
    'write: prepare move settle',
    'show: copy',
    'read: prepare move settle',
    'eval: move columns sweep settle',
    'eval: move settle', // (6) → 6
    'eval: move shift settle',
    'write: prepare move settle',
  ]);
  const calls = await phasesOf('int twice(int n) { return n * 2; }\nint main() { int a = twice(4); }', {});
  for (const step of ['call: move settle', 'enter: move', 'return: prepare move settle'])
    assert.ok(calls.some(found => found.startsWith(step)), `${step} in ${calls.join(', ')}`);
});

test('the walk phase lasts as long as the multi-level storage walk of a step', async () => {
  const generated = traceSource('struct Inner { int x; }; struct Outer { Inner i; }; Outer o{{3}}; o.i.x += 2;');
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  const walks = await page.evaluate(() => {
    const playerEl = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    return playerEl.m.steps.map((_, i) => {
      const walk = playerEl.phases(i).find(({ name }) => name === 'walk');
      return walk ? walk.end - walk.begin : 0;
    });
  });
  const readIndex = generated.steps.findIndex(step => step.op?.kind === 'read');
  const writeIndex = generated.steps.findIndex(
    (step, i) => i > readIndex && step.op?.kind === 'write'
  );
  assert.equal(walks[0], 0);
  assert.ok(Math.abs(walks[readIndex] - 1.75) < 1e-12, `3-level walk on read: ${walks[readIndex]}`);
  assert.equal(walks[writeIndex], 0, 'compound assignment write stays where read arrived');
});

test('punning view renders write UB, HUD reticle, and live endian switch in both themes', async () => {
  const generated = traceSource(
    `
      uint8_t a{ 5 };
      uint8_t c{ 26 };
      int* b = reinterpret_cast<int*>(&a);
      *b = 300;
    `,
    { punning: true }
  );
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    for (const theme of ['dark', 'light'] as const) {
      await page.setContent(
        PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')).replace(
          'data-theme="dark"',
          `data-theme="${theme}"`
        )
      );
      await page.evaluate(() => window.CourseVisualization!.scan());
      await page.waitForSelector('.cv-player');
      const le = await page.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
        for (let i = 0; i < p.m.steps.length; i++) {
          p.settle(i);
          if (/NaN|undefined/.test(p.svg.innerHTML)) throw new Error(`invalid SVG at step ${i}`);
        }
        return {
          reticles: p.svg.querySelectorAll('.cv-pun-reticle').length,
          ubBadges: p.svg.querySelectorAll('.cv-ub-badge').length,
          texts: [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? ''),
        };
      });
      assert.equal(le.reticles, 1);
      assert.equal(le.ubBadges, 1);
      assert.ok(le.texts.includes('44') && le.texts.includes('1') && le.texts.includes('2C'));
      assert.ok(le.texts.includes('⚠ UB'));

      // Flip to Big-endian live
      await page.getByRole('button', { name: 'Big-endian' }).click();
      const beTexts = await page.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
        if (/NaN|undefined/.test(p.svg.innerHTML)) throw new Error('invalid BE SVG');
        return [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? '');
      });
      assert.ok(!beTexts.includes('44'), 'LE value 44 disappears in BE');
      assert.ok(beTexts.includes('0') && beTexts.includes('2C'));
    }
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});

test('punning view updates poisoned hex reads live across LE and BE and routes 1-byte clean store to number', async () => {
  const poisoned = traceSource(
    `
      uint8_t a{ 42 };
      int c{ 10 };
      int* b = reinterpret_cast<int*>(&a);
      int x = *b;
    `,
    { punning: true }
  );
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    await page.setContent(PAGE.replace(trace, JSON.stringify(poisoned).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const readLe = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.end();
      return {
        texts: [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? ''),
        tspans: [...p.svg.querySelectorAll('tspan')].map(el => el.textContent ?? ''),
      };
    });
    assert.ok(readLe.texts.includes('0x??????2A'));
    assert.ok(readLe.tspans.includes('??????'));

    await page.getByRole('button', { name: 'Big-endian' }).click();
    const readBe = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      return {
        texts: [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? ''),
        tspans: [...p.svg.querySelectorAll('tspan')].map(el => el.textContent ?? ''),
        status: document.querySelector('.cv-status')?.textContent ?? '',
      };
    });
    assert.ok(readBe.texts.includes('0x2A??????'));
    assert.ok(readBe.tspans.includes('??????'));
    assert.ok(readBe.status.includes('0x2A??????'), `status bar updates to BE: ${readBe.status}`);

    // Settled render on an endian-patched read step must stay settled (showing BE value, not animated t=0 old expression)
    const readIdx = poisoned.steps.findIndex(s => s.op?.kind === 'read' && s.op.pun);
    const settledBeRead = await page.evaluate(idx => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.settle(idx);
      return {
        texts: [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? '').join(' '),
        status: document.querySelector('.cv-status')?.textContent ?? '',
      };
    }, readIdx);
    assert.ok(settledBeRead.texts.includes('0x2A??????'));
    assert.ok(!/\* ?64/.test(settledBeRead.texts));
    assert.ok(settledBeRead.status.includes('0x2A??????'));

    // Varying-length LE/BE static_cast<int>(*p) (`0` -> `255`) must animate cleanly without garbled pane text
    const castVarLen = traceSource(
      `
        int a{ -16777216 };
        uint8_t* p = reinterpret_cast<uint8_t*>(&a);
        int x = static_cast<int>(*p);
      `,
      { punning: true }
    );
    await page.setContent(PAGE.replace(trace, JSON.stringify(castVarLen).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    await page.getByRole('button', { name: 'Big-endian' }).click();
    const evalIdx = castVarLen.steps.findIndex(s => s.op?.kind === 'eval' && s.line === 2);
    const castBe = await page.evaluate(idx => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.inspect(idx, 1.5);
      const texts = [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? '');
      // Check that `op.span` on the eval step shifted to cover all of `static_cast<int>(255)` with no leftover `5)`
      const hasGarbledSuffix = texts.some(t => t === '5)' || t === 'static_cast<int>(25');
      p.end();
      const endText = [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? '');
      return { hasGarbledSuffix, endText };
    }, evalIdx);
    assert.equal(castBe.hasGarbledSuffix, false, 'old cast wrapper is replaced whole in BE');
    assert.ok(castBe.endText.includes('255'));

    // Clean 1-byte store (`uint8_t x = *b;`) uses native scalar transfer into x's number center, not a byte tile at y+70
    const smaller = traceSource(
      `
        int a{ 131077 };
        uint8_t* b = reinterpret_cast<uint8_t*>(&a);
        uint8_t x = *b;
      `,
      { punning: true }
    );
    await page.setContent(PAGE.replace(trace, JSON.stringify(smaller).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const motion = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      const last = p.m.steps.length - 1;
      p.inspect(last, 0.8);
      const paths = [...p.svg.querySelectorAll('animateMotion')].map(el => el.getAttribute('path') ?? '');
      const xBox = p.g.box('x')!;
      return { paths, targetY: xBox.y + xBox.h / 2, byteRowY: xBox.y + 70 };
    });
    assert.equal(motion.paths.length, 1);
    assert.ok(
      motion.paths[0].endsWith(` ${motion.targetY}`),
      `expected flight to number center y=${motion.targetY}, got ${motion.paths[0]}`
    );
    assert.ok(!motion.paths[0].endsWith(` ${motion.byteRowY}`));
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});

test('punning view renders direct uninitialized reads with UB badge and red poisoned hex', async () => {
  const generated = traceSource('int a;\nint b = a;\nstd::cout << b << std::endl;', { punning: true });
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const summary = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      for (let i = 0; i < p.m.steps.length; i++) {
        p.settle(i);
        if (/NaN|undefined/.test(p.svg.innerHTML)) throw new Error(`invalid SVG at step ${i}`);
      }
      return {
        ubBadges: p.svg.querySelectorAll('.cv-ub-badge').length,
        texts: [...p.svg.querySelectorAll('text')].map(el => el.textContent ?? ''),
        tspans: [...p.svg.querySelectorAll('tspan')].map(el => el.textContent ?? ''),
      };
    });
    assert.ok(summary.ubBadges >= 1);
    assert.ok(summary.texts.includes('⚠ UB'));
    assert.ok(summary.texts.includes('0x????????'));
    assert.ok(summary.tspans.includes('????????'));
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});

test('static layout renders array fields with element alignment and C-array syntax', async () => {
  const arrLayout: LayoutTrace = {
    format: 1,
    kind: 'layout',
    records: [
      {
        name: 'B',
        size: 16,
        alignment: 4,
        fields: [
          { name: 'tag', type: 'uint8_t', offset: 0, size: 1, kind: 'int' },
          { name: 'vals', type: 'int[2]', offset: 4, size: 8, kind: 'int', alignment: 4, count: 2 },
          { name: 'end', type: 'uint8_t', offset: 12, size: 1, kind: 'int' },
        ],
      },
    ],
  };
  await showLayout(arrLayout, 760);
  const text = (await page.locator('.cv-layout-record').textContent()) ?? '';
  assert.match(text, /int vals\[2\];/);
  assert.match(text, /alignof = max\(1, 4, 1\) = 4/);
  assert.match(text, /padding 6 B/);
  assert.equal(await page.locator('.cv-byte.cv-byte-elem').count(), 1);
  await page.locator('.cv-layout-fact[data-layout-key="0:widest"]').hover();
  assert.equal(await linkedBytes(), 8);
});

test('stacked bits view expands small memory, wraps long lines, and centers the workbench card', async () => {
  const narrowBits = traceSource(
    [
      'int8_t peace{ -1 };',
      'uint8_t rage = static_cast<uint8_t>(peace);',
      'std::cout << static_cast<int>(rage) << std::endl;',
    ].join('\n'),
    { bits: true }
  );
  const signExtBits = traceSource(
    ['int8_t temp{ -5 };', 'int16_t forecast = temp;', 'std::cout << forecast << std::endl;'].join('\n'),
    { bits: true }
  );
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    for (const width of [496, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [label, bitsTrace] of [
        ['narrow', narrowBits],
        ['sign-ext', signExtBits],
      ] as const) {
        await page.setContent(PAGE.replace(trace, JSON.stringify(bitsTrace).replace(/</g, '\\u003c')));
        await page.evaluate(() => window.CourseVisualization!.scan());
        await page.waitForSelector('.cv-player');
        const report = await page.evaluate(() => {
          const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
          const g = p.g;
          const outOfPane: string[] = [];
          let checkedSteps = 0;
          for (let step = 0; step < p.m.steps.length; step++) {
            p.settle(step);
            if (/NaN|undefined/.test(p.svg.innerHTML)) throw new Error(`invalid SVG at step ${step}`);
            const bytes = [...p.svg.querySelectorAll('.cv-bit-byte')];
            if (bytes.length > 0) {
              checkedSteps++;
              const paneBox = p.svg.querySelector('.cv-pane rect')!.getBoundingClientRect();
              for (const b of bytes) {
                const box = b.getBoundingClientRect();
                if (box.left < paneBox.left - 0.5 || box.right > paneBox.right + 0.5) {
                  outOfPane.push(`step ${step}`);
                }
              }
            }
          }
          // Verify workbench card is horizontally centered and fits vertically inside the pane.
          let oneByteStep = -1;
          let cardFitsVertically = true;
          for (let step = 0; step < p.m.steps.length; step++) {
            p.settle(step);
            const paneRect = p.svg.querySelector('.cv-pane rect')!;
            const cardRect = p.svg.querySelector('.cv-bits-workbench rect[rx="8"]');
            if (cardRect) {
              const py = Number(paneRect.getAttribute('y'));
              const ph = Number(paneRect.getAttribute('height'));
              const cy = Number(cardRect.getAttribute('y'));
              const ch = Number(cardRect.getAttribute('height'));
              if (cy < py || cy + ch > py + ph) cardFitsVertically = false;
            }
            if (oneByteStep < 0 && p.svg.querySelectorAll('.cv-bit-byte').length === 1) {
              oneByteStep = step;
            }
          }
          let cardCenterDelta: number | null = null;
          if (oneByteStep >= 0) {
            p.settle(oneByteStep);
            const paneRect = p.svg.querySelector('.cv-pane rect')!;
            const cardRect = p.svg.querySelector('.cv-bits-workbench rect[rx="8"]');
            if (cardRect) {
              const px = Number(paneRect.getAttribute('x'));
              const pw = Number(paneRect.getAttribute('width'));
              const cx = Number(cardRect.getAttribute('x'));
              const cw = Number(cardRect.getAttribute('width'));
              cardCenterDelta = Math.abs(cx + cw / 2 - (px + pw / 2));
            }
          }
          return {
            stacked: g.stacked,
            byteWidth: g.byteWidth,
            cellH: g.leaves[0].h,
            lastLineRows: g.codeRows.at(-1)!.length,
            outOfPane,
            checkedSteps,
            cardCenterDelta,
            cardFitsVertically,
          };
        });
        assert.equal(report.stacked, true, `${label}@${width}`);
        assert.ok(report.byteWidth > 100, `${label}@${width}: byteWidth=${report.byteWidth}`);
        assert.ok(report.cellH > 88, `${label}@${width}: cellH=${report.cellH}`);
        assert.ok(report.checkedSteps > 0, `${label}@${width}: checked workbench steps`);
        assert.deepEqual(report.outOfPane, [], `${label}@${width}: bytes stay inside pane`);
        assert.equal(report.cardFitsVertically, true, `${label}@${width}: card fits vertically in pane`);
        assert.ok(
          report.cardCenterDelta !== null && report.cardCenterDelta < 1,
          `${label}@${width}: card centered (delta=${report.cardCenterDelta})`
        );
        if (label === 'narrow') {
          assert.ok(report.lastLineRows > 1, `long std::cout line wraps at width=${width}`);
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});

test('wrapped stacked punning splits cross-row access overlays and routes arrows around siblings', async () => {
  const crossRowAccess = traceSource(
    `
      int a{ 1 };
      int b{ 2 };
      int c{ 3 };
      int d{ 4 };
      int64_t* p = reinterpret_cast<int64_t*>(&c);
      *p = 300;
    `,
    { punning: true }
  );
  const twoTargets = traceSource(
    `
      int a{ 1 };
      int b{ 2 };
      int* p = &a;
      int* q = &b;
    `,
    { punning: true }
  );
  const lowerSameRow = traceSource(
    `
      int64_t big{ 1 };
      int y{ 2 };
      int* p = &y;
    `,
    { punning: true }
  );
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    await page.setViewportSize({ width: 496, height: 900 });

    // 1. Cross-row access `[72, 80)` wraps across row 0 `[64, 76)` and row 1 `[76, 88)`.
    await page.setContent(PAGE.replace(trace, JSON.stringify(crossRowAccess).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const accessReport = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.end();
      const g = p.g;
      const reticle = p.svg.querySelector('.cv-pun-reticle[data-ptr="p"]')!;
      const rects = [...reticle.querySelectorAll('rect')].map(r => ({
        x: Number(r.getAttribute('x')),
        y: Number(r.getAttribute('y')),
        w: Number(r.getAttribute('width')),
      }));
      const ubPaths = [...p.svg.querySelectorAll('.cv-ub-badge[data-ptr="p"] path')].map(el => {
        const b = (el as SVGGeometryElement).getBBox();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      });
      const row0Right = g.memX + (g.flushRows[0].endAddress - g.flushRows[0].startAddress) * g.byteWidth + 4;
      return {
        rowCount: g.flushRows.length,
        rectCount: rects.length,
        rowYs: rects.map(r => Math.round(r.y)),
        maxRight: Math.max(...rects.map(r => r.x + r.w)),
        row0Right,
        ubBadges: p.svg.querySelectorAll('.cv-ub-badge').length,
        ubPathCount: ubPaths.length,
        ubPathRows: new Set(ubPaths.map(b => Math.round(b.y / 80))).size,
      };
    });
    assert.equal(accessReport.rowCount, 2);
    assert.equal(accessReport.rectCount, 2, 'reticle splits into one segment per flush row');
    assert.ok(accessReport.rowYs[1] > accessReport.rowYs[0] + 80, 'second reticle segment sits on row 1');
    assert.ok(accessReport.maxRight <= accessReport.row0Right + 1, 'reticle stays inside row bounds');
    assert.equal(accessReport.ubBadges, 1);
    assert.equal(accessReport.ubPathCount, 2, 'UB bracket splits across both rows');
    assert.equal(accessReport.ubPathRows, 2, 'UB bracket segments sit on separate rows');

    // 2. Two cross-row pointers to distinct targets get distinct tracks and clear the code panel.
    await page.setViewportSize({ width: 400, height: 900 });
    await page.setContent(PAGE.replace(trace, JSON.stringify(twoTargets).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const twoTargetReport = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.end();
      const g = p.g;
      const q = g.leaves.find(l => l.name === 'q')!;
      const paths = [...p.svg.querySelectorAll<SVGGeometryElement>('path[stroke-width="2.6"]')];
      const boxes = paths.map(el => {
        const b = el.getBBox();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      });
      const starts = paths.map(el => {
        const m = /^M\s+([-\d.]+)\s+([-\d.]+)/.exec(el.getAttribute('d') ?? '');
        return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
      });
      return {
        codeBottom: g.code.y + g.code.h,
        qTop: q.y,
        qCenterX: q.x + q.w / 2,
        boxes,
        starts,
      };
    });
    assert.equal(twoTargetReport.boxes.length, 2);
    assert.ok(
      Math.abs(twoTargetReport.boxes[0].x - twoTargetReport.boxes[1].x) >= 10,
      `distinct left gutters: ${JSON.stringify(twoTargetReport.boxes)}`
    );
    assert.ok(
      Math.abs(twoTargetReport.boxes[0].y - twoTargetReport.boxes[1].y) >= 10,
      `distinct top lanes: ${JSON.stringify(twoTargetReport.boxes)}`
    );
    assert.ok(
      twoTargetReport.boxes.every(b => b.y > twoTargetReport.codeBottom),
      `arrows stay below code panel (${twoTargetReport.codeBottom}): ${JSON.stringify(twoTargetReport.boxes)}`
    );
    const qStart = twoTargetReport.starts.find(
      s => s && Math.abs(s.x - twoTargetReport.qCenterX) < 1 && Math.abs(s.y - (twoTargetReport.qTop - 2)) < 1
    );
    assert.ok(qStart, `expected q arrow to exit from top center, got ${JSON.stringify(twoTargetReport.starts)}`);

    // 3. Same-row pointer on lower wrapped row clears row 0's type labels without wasting row 0 headroom.
    await page.setContent(PAGE.replace(trace, JSON.stringify(lowerSameRow).replace(/</g, '\\u003c')));
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const lowerSameReport = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.end();
      const g = p.g;
      const arcBox = p.svg.querySelector<SVGGeometryElement>('path[stroke-width="2.6"]')!.getBBox();
      const row0LabelBottom = Math.max(...g.typeLabels.filter(l => l.name === 'big').map(l => l.top + 25));
      return {
        rowCount: g.flushRows.length,
        arcTop: arcBox.y,
        row0LabelBottom,
        row0Headroom: g.memY - (g.code.y + g.code.h),
      };
    });
    assert.equal(lowerSameReport.rowCount, 2);
    assert.ok(
      lowerSameReport.arcTop > lowerSameReport.row0LabelBottom + 4,
      `lower-row arc (${lowerSameReport.arcTop}) clears row 0 label (${lowerSameReport.row0LabelBottom})`
    );
    assert.ok(
      lowerSameReport.row0Headroom < 80,
      `row 0 does not reserve unused arc headroom (${lowerSameReport.row0Headroom})`
    );
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});

test('desktop website column keeps punning and bits within 80% viewport height, uses full width, and supports layout overrides', async () => {
  const punning20 = traceSource(
    `
      uint16_t a{ 5 };
      uint16_t c{ 2 };
      int* b{ reinterpret_cast<int*>(&a) };
      int x{ *b };
    `,
    { punning: true }
  );
  const bits12 = traceSource(
    `
      uint32_t a{ 256 };
      uint8_t b{ static_cast<uint8_t>(a) };
      uint32_t c{ b };
      std::cout << c << std::endl;
    `,
    { bits: true }
  );
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on('pageerror', onError);
  try {
    // Typical Starlight desktop column (672px) inside a 1440x900 viewport and a shorter 1366x660 laptop viewport.
    for (const [vw, vh] of [
      [1440, 900],
      [1366, 660],
    ] as const) {
      await page.setViewportSize({ width: vw, height: vh });
      for (const [label, sample, expectStacked] of [
        ['punning-20b', punning20, true],
        ['bits-12b', bits12, false],
      ] as const) {
        const html = `<!doctype html><html lang="ru" data-theme="dark"><meta charset="utf-8">
          <style>body{margin:0;padding:8px;box-sizing:border-box}.col{width:672px;max-width:100%;margin:0 auto}${read('player.css')}</style>
          <div class="col"><div class="course-visualization"><script type="application/json">${JSON.stringify(sample).replace(/</g, '\\u003c')}</script></div></div>
          <script>${read('player.js')}</script>`;
        await page.setContent(html);
        await page.evaluate(() => window.CourseVisualization!.scan());
        await page.waitForSelector('.cv-player');
        const report = await page.evaluate(() => {
          const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
          p.end();
          const root = document.querySelector('.cv-player')!.getBoundingClientRect();
          const svg = p.svg.getBoundingClientRect();
          const btns = [...document.querySelector('.cv-transport')!.children].map(el => el.getBoundingClientRect());
          const centers = btns.map(b => b.top + b.height / 2).sort((a, b) => a - b);
          const ctrlRows = centers.reduce((n, y, idx) => (idx === 0 || y - centers[idx - 1]! > 10 ? n + 1 : n), 0);
          return {
            stacked: p.g.stacked,
            flushRows: p.g.flushRows.length,
            playerH: root.height,
            playerW: root.width,
            svgW: svg.width,
            ctrlRows,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        assert.equal(report.overflow, false, `${label}@${vw}x${vh}: no horizontal overflow`);
        assert.equal(report.stacked, expectStacked, `${label}@${vw}x${vh}: layout mode`);
        assert.equal(report.flushRows, 1, `${label}@${vw}x${vh}: single contiguous flush row`);
        assert.equal(report.ctrlRows, 1, `${label}@${vw}x${vh}: transport stays on one row`);
        assert.ok(
          report.playerH <= vh * 0.8 + 2,
          `${label}@${vw}x${vh}: playerH=${report.playerH} <= 80% of ${vh}`
        );
        if (vh === 900) {
          assert.ok(
            report.svgW >= report.playerW * 0.95,
            `${label}@${vw}x${vh}: uses full width (${report.svgW}/${report.playerW})`
          );
        }
      }
    }

    // Per-host data-cv-* layout overrides (e.g. cpp-shorts style stacked wrapped uncapped mode).
    await page.setViewportSize({ width: 1440, height: 660 });
    const overrideHtml = `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
      <style>body{margin:0;padding:8px;box-sizing:border-box}.col{width:672px;max-width:100%;margin:0 auto}${read('player.css')}</style>
      <div class="col"><div class="course-visualization" data-cv-layout="stacked" data-cv-max-height="none" data-cv-wrap-flush-above="10" data-cv-expand-cells="true">
        <script type="application/json">${JSON.stringify(punning20).replace(/</g, '\\u003c')}</script>
      </div></div>
      <script>${read('player.js')}</script>`;
    await page.setContent(overrideHtml);
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player');
    const overridden = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.end();
      return {
        stacked: p.g.stacked,
        flushRows: p.g.flushRows.length,
        playerH: document.querySelector('.cv-player')!.getBoundingClientRect().height,
      };
    });
    assert.equal(overridden.stacked, true);
    assert.equal(overridden.flushRows, 2);
    assert.ok(overridden.playerH > 550, `uncapped override respected: ${overridden.playerH}`);
    assert.deepEqual(errors, []);
  } finally {
    page.off('pageerror', onError);
  }
});



// How a bits trace is laid out in a player `width` CSS px wide: the squeeze the layout chose, the
// CSS px the code is drawn at, and for every step with a workbench card, its bytes' squeeze and
// whether the card and its bytes stay inside the pane.
async function squeezeReport(source: string, flags: Record<string, boolean>, width: number) {
  const generated = traceSource(source, flags);
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(PAGE.replace(trace, JSON.stringify(generated).replace(/</g, '\\u003c')));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
  return page.evaluate(() => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    const g = p.g;
    const cards: Array<{ bytes: number; squeeze: number; inside: boolean }> = [];
    for (let step = 0; step < p.m.steps.length; step++) {
      p.settle(step);
      if (/NaN|undefined/.test(p.svg.innerHTML)) throw new Error(`invalid SVG at step ${step}`);
      const bytes = [...p.svg.querySelectorAll('.cv-bit-byte')];
      const card = p.svg.querySelector('.cv-bits-workbench rect[rx="8"]');
      if (!card || !bytes.length) continue;
      const pane = p.svg.querySelector('.cv-pane rect')!.getBoundingClientRect();
      const within = (box: DOMRect) => box.left >= pane.left - 0.5 && box.right <= pane.right + 0.5;
      const transform = bytes[0].firstElementChild!.getAttribute('transform') ?? '';
      cards.push({
        bytes: bytes.length,
        squeeze: Number(/scale\(([\d.]+)/.exec(transform)?.[1] ?? 1),
        inside: within(card.getBoundingClientRect()) && bytes.every(b => within(b.getBoundingClientRect())),
      });
    }
    const scale = p.svg.getBoundingClientRect().width / g.width;
    return { squeeze: g.squeeze, stacked: g.stacked, codePx: 25 * scale, cards };
  });
}

const BIG_BASE = 'uint32_t side{ 65536 };\nuint64_t area = side * side;\nstd::cout << area << std::endl;';

test('a 64-bit bits trace in a narrow player squeezes its bits instead of shrinking everything', async () => {
  // Unsqueezed, the eight-byte card set the drawing's width and drew the code at 6 to 9 px.
  for (const [source, width, codePx] of [
    [BIG_BASE, 340, 9],
    [BIG_BASE, 496, 13.5],
    ['int8_t a{ -3 };\nint64_t b{ a };', 400, 11],
    ['int16_t a{ 0x1234 };\nint64_t b{ a };', 496, 13.5],
    ['int64_t a{ -9007199254740991 };\nstd::cout << a;', 340, 7.5],
    ['uint64_t a{ 9007199254740991u };\nuint8_t b = a;\nint16_t c = b;\nint32_t d = c;\nint64_t e = d;', 400, 9],
  ] as const) {
    const report = await squeezeReport(source, { bits: true }, width);
    const label = `${source.split('\n')[0]} at ${width}px`;
    assert.ok(report.squeeze < 1 && report.squeeze >= 0.5, `${label}: squeeze ${report.squeeze}`);
    assert.ok(report.codePx >= codePx, `${label}: code at ${report.codePx.toFixed(1)}px`);
    assert.ok(report.cards.length > 0, label);
    for (const card of report.cards) {
      assert.ok(card.inside, `${label}: a ${card.bytes}-byte card leaves the pane`);
      assert.ok(card.squeeze >= report.squeeze - 1e-6, `${label}: a card squeezes past the layout`);
    }
  }
});

test('a squeezed bits trace squeezes a narrower card only as far as it must', async () => {
  const report = await squeezeReport(BIG_BASE, { bits: true }, 496);
  const squeezeOf = (bytes: number) => Math.max(...report.cards.filter(c => c.bytes === bytes).map(c => c.squeeze));
  assert.ok(squeezeOf(4) > squeezeOf(8), `4-byte ${squeezeOf(4)} vs 8-byte ${squeezeOf(8)}`);
});

test('a bits trace drawn at a comfortable size, or any other trace, never squeezes', async () => {
  const comfortable = [
    'uint8_t a{ 5 };\nint b{ static_cast<int>(a) };',
    'int8_t a{ -3 };\nint b{ static_cast<int>(a) };',
    'int8_t temp{ -5 };\nint16_t forecast = temp;\nstd::cout << forecast << std::endl;',
  ];
  for (const source of comfortable) {
    for (const width of [496, 720, 1000, 1400]) {
      const report = await squeezeReport(source, { bits: true }, width);
      assert.equal(report.squeeze, 1, `${source.split('\n')[0]} at ${width}px`);
      assert.deepEqual(report.cards.filter(c => c.squeeze !== 1), []);
    }
  }
  // A wide trace has room on a desktop column.
  assert.equal((await squeezeReport(BIG_BASE, { bits: true }, 1400)).squeeze, 1);
  const punning = 'uint8_t a{ 5 };\nuint8_t c{ 10 };\nint* b = reinterpret_cast<int*>(&a);\n*b = 300;';
  for (const width of [340, 496]) {
    assert.equal((await squeezeReport(punning, { punning: true }, width)).squeeze, 1, `punning at ${width}px`);
  }
});

test('a squeeze never switches a bits trace between stacked and side by side', async () => {
  // At 720px these stack unsqueezed; squeezed, side by side would pass the readability check
  // with smaller code and bits than stacking gives.
  for (const source of [BIG_BASE, 'int8_t a{ -3 };\nint64_t b{ a };']) {
    const report = await squeezeReport(source, { bits: true }, 720);
    assert.equal(report.stacked, true, source.split('\n')[0]);
  }
});

test('every animated step finishes all SMIL animations within its animation budget (stepSeconds - hold)', async () => {
  const cases: Array<[string, string]> = [];
  for (const file of readdirSync(new URL('fixtures/', player)).filter(f => f.endsWith('.json')).sort()) {
    cases.push([`player/fixtures/${file}`, read(`fixtures/${file}`)]);
  }
  const testFixtures = new URL('./fixtures/', import.meta.url);
  for (const file of readdirSync(testFixtures).filter(f => f.endsWith('.json')).sort()) {
    const raw = readFileSync(new URL(file, testFixtures), 'utf8');
    if ((JSON.parse(raw) as { kind?: string }).kind === 'layout') continue;
    cases.push([`tests/fixtures/${file}`, raw]);
  }
  cases.push(
    [
      'bits-convert',
      JSON.stringify(
        traceSource('int8_t a{ -3 }; int b{ static_cast<int>(a) }; uint8_t c{ 253 }; int d{ c };', {
          bits: true,
        })
      ),
    ],
    [
      'bits-narrow-invert',
      JSON.stringify(
        traceSource('int32_t a{ 300 }; int8_t b{ static_cast<int8_t>(a) }; int c{ ~a };', {
          bits: true,
        })
      ),
    ],
    [
      'punning-write-8b',
      JSON.stringify(
        traceSource('int8_t a = 5; int64_t* p = reinterpret_cast<int64_t*>(&a); *p = 42;', {
          punning: true,
        })
      ),
    ],
    [
      'punning-read-store-8b',
      JSON.stringify(
        traceSource('int8_t a = 5; int64_t* p = reinterpret_cast<int64_t*>(&a); int64_t x = *p;', {
          punning: true,
        })
      ),
    ],
    [
      'punning-uninit-read',
      JSON.stringify(traceSource('int a; int b = a; std::cout << b << std::endl;', { punning: true })),
    ]
  );

  const overruns: string[] = [];
  for (const [name, raw] of cases) {
    const html = PAGE.replace(trace, raw.replace(/</g, '\\u003c'));
    await page.setContent(html);
    await page.evaluate(() => window.CourseVisualization!.scan());
    await page.waitForSelector('.cv-player svg');
    const stepOverruns = await page.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        m: { steps: Array<{ hold: number; op: { kind: string } | null }> };
        svg: SVGSVGElement;
        duration: number;
        inspect(step: number, seconds: number): void;
      };
      const bad: string[] = [];
      for (let i = 0; i < p.m.steps.length; i++) {
        p.inspect(i, 0);
        const budget = p.duration - p.m.steps[i]!.hold;
        let maxEnd = 0;
        for (const anim of Array.from(
          p.svg.querySelectorAll('animate, animateTransform, animateMotion, set')
        ) as SVGAnimationElement[]) {
          let begin = 0;
          let dur = 0;
          try {
            begin = anim.getStartTime();
          } catch {
            begin = 0;
          }
          try {
            dur = anim.getSimpleDuration();
          } catch {
            dur = 0;
          }
          if (!Number.isFinite(begin)) begin = 0;
          if (!Number.isFinite(dur)) dur = 0;
          if (begin + dur > maxEnd) maxEnd = begin + dur;
        }
        if (maxEnd > budget + 1e-3) {
          bad.push(
            `step ${i} (${p.m.steps[i]!.op?.kind ?? 'copy'}): maxEnd=${maxEnd.toFixed(3)}s > budget=${budget.toFixed(3)}s`
          );
        }
      }
      return bad;
    });
    for (const msg of stepOverruns) overruns.push(`${name} ${msg}`);
  }
  assert.deepEqual(overruns, []);
});

// ---------------------------------------------------------------------------------------------
// Function calls

const callsPage = (...fixtures: string[]): string =>
  PAGE.replace(
    `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
    fixtures
      .map(
        name =>
          `<div class="course-visualization"><script type="application/json">${read(
            `fixtures/${name}.json`
          ).replace(/</g, '\\u003c')}</script></div>`
      )
      .join('')
  );

const showCalls = async (...fixtures: string[]): Promise<void> => {
  await page.setContent(callsPage(...fixtures));
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player svg');
};

/** The first step of `fixture` whose op is of `kind`. */
const firstOp = (fixture: string, kind: string): number =>
  (JSON.parse(read(`fixtures/${fixture}.json`)) as ExecutionTrace).steps.findIndex(
    s => s.op?.kind === kind
  );

test('calls describe their ops by function and bare parameter name', async () => {
  await showCalls('calls-ref');
  const said: Record<string, string> = {};
  for (const kind of ['alloc', 'pass', 'call', 'enter', 'return']) {
    const step = firstOp('calls-ref', kind);
    if (step < 0) continue;
    await page.evaluate(
      s => (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.settle(s),
      step
    );
    said[kind] = (await page.locator('.cv-status').textContent()) ?? '';
  }
  assert.equal(said.alloc, 'Allocate a frame for reset');
  assert.equal(said.pass, 'Pass apples into amount');
  assert.equal(said.call, 'Call reset; the caller waits');
  assert.equal(said.enter, 'Enter reset');
  for (const text of Object.values(said)) assert.doesNotMatch(text, /@|#\d/);
});

test('each caller waiting on the stack shows one suspended pane', async () => {
  await showCalls('calls-ref');
  const counts = await page.evaluate(() => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      m: { steps: Array<{ stack?: unknown[] }> };
      svg: SVGSVGElement;
      settle(step: number): void;
    };
    return p.m.steps.map((step, i) => {
      p.settle(i);
      return [step.stack?.length ?? 0, p.svg.querySelectorAll('.cv-suspended').length];
    });
  });
  assert.ok(counts.some(([waiting]) => waiting > 0));
  for (const [waiting, shown] of counts) assert.equal(shown, waiting);
});

/** The waiting panes' borders at `step`, `seconds` in, or settled: their paint and stripe offset. */
const waitingBorders = (step: number, seconds: number | null): Promise<Array<{ transform: string | null; offset: number }>> =>
  page.evaluate(
    ([s, t]) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        svg: SVGSVGElement;
        inspect(step: number, seconds: number | null): void;
      };
      p.inspect(s, t);
      return [...p.svg.querySelectorAll('.cv-suspended > rect:first-child')].map(box => {
        const pattern = p.svg.querySelector<SVGPatternElement>(box.getAttribute('stroke')!.slice(4, -1))!;
        return { transform: pattern.getAttribute('patternTransform'), offset: pattern.x.animVal.value };
      });
    },
    [step, seconds] as const
  );

test("a waiting caller's border has diagonal stripes that move while a step animates", async () => {
  await showCalls('calls-add');
  for (const kind of ['call', 'enter']) {
    const step = firstOp('calls-add', kind);
    const start = await waitingBorders(step, 0);
    const middle = await waitingBorders(step, 0.5);
    const end = await waitingBorders(step, 60);
    const settled = await waitingBorders(step, null);
    assert.ok(start.length, 'a caller waits');
    for (const border of [...start, ...middle, ...end, ...settled]) assert.equal(border.transform, 'rotate(45)');
    assert.ok(middle[0].offset > start[0].offset, `the stripes move during ${kind}`);
    assert.ok(end[0].offset > middle[0].offset);
    assert.equal(end[0].offset % STRIPES.size, settled[0].offset, 'the settled stripes stay where they stopped');
  }
});

test('a reference parameter draws a dashed cell', async () => {
  await showCalls('calls-ref');
  const step = firstOp('calls-ref', 'enter');
  const dashed = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.settle(s);
    return p.svg.querySelectorAll('[stroke-dasharray="7 5"]').length;
  }, step);
  assert.ok(dashed >= 1, 'the reference cell is dashed');
});

test('two call players on one page keep their own hatch patterns', async () => {
  await showCalls('calls-reuse', 'calls-add');
  await page.evaluate(step => {
    // Settled on its call, the second player also draws a waiting pane's striped border.
    const roots = document.querySelectorAll('.course-visualization');
    (roots[1] as PlayerElement).cvPlayer.settle(step);
  }, firstOp('calls-add', 'call'));
  const ids = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.cv-player')).map(root =>
      Array.from(root.querySelectorAll('pattern')).map(p => p.id)
    )
  );
  assert.equal(ids.length, 2);
  const all = ids.flat();
  assert.equal(new Set(all).size, all.length, 'pattern ids are unique on the page');
  const refs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.cv-player')).every(root =>
      ['fill', 'stroke'].every(paint =>
        Array.from(root.querySelectorAll(`[${paint}^="url(#"]`)).every(el =>
          root.querySelector(el.getAttribute(paint)!.slice(4, -1))
        )
      )
    )
  );
  assert.ok(refs, 'every pattern resolves inside its own player');
});

test('hovering a callee frame bookkeeping sliver explains the saved bp and return address', async () => {
  await showCalls('calls-ref');
  const step = firstOp('calls-ref', 'enter');
  const at = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      svg: SVGSVGElement;
      settle(step: number): void;
      stage: { shown?: Geometry; g: Geometry };
    };
    p.settle(s);
    const g = p.stage.shown ?? p.stage.g;
    const t = g.typeTargets.find(target => (target as { note?: string }).note);
    if (!t) return null;
    const point = new DOMPoint(t.x + t.w / 2, t.y + t.h / 2).matrixTransform(p.svg.getScreenCTM()!);
    return { x: point.x, y: point.y };
  }, step);
  assert.ok(at, 'the sliver has a hover target');
  await page.mouse.move(at.x, at.y);
  const tip = (await page.locator('.cv-type').textContent()) ?? '';
  assert.match(tip, /saved bp/);
  assert.match(tip, /return address \(main:6\)/);
});

/** The ghost values shown at `step` (animated to `seconds`, if given), and any shape drawn over one. */
const ghostCover = (step: number, seconds: number | null = null): Promise<{ ghosts: string[]; covered: string[] }> =>
  page.evaluate(
    ([s, t]) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        svg: SVGSVGElement;
        settle(step: number): void;
        inspect(step: number, seconds: number | null): void;
      };
      if (t === null) p.settle(s);
      else p.inspect(s, t);
      const ghosts = [...p.svg.querySelectorAll<SVGTextElement>('.cv-ghost')];
      const covered = ghosts.flatMap(ghost => {
        const x = Number(ghost.getAttribute('x'));
        const y = Number(ghost.getAttribute('y')) - Number(ghost.getAttribute('font-size')) / 3;
        return [...p.svg.querySelectorAll('rect')]
          .filter(rect => {
            const fill = rect.getAttribute('fill') ?? 'none';
            const [rx, ry, rw, rh] = ['x', 'y', 'width', 'height'].map(a => Number(rect.getAttribute(a)));
            return fill !== 'none' && !fill.startsWith('url(') && rx <= x && x <= rx + rw && ry <= y && y <= ry + rh;
          })
          .filter(rect => ghost.compareDocumentPosition(rect) & Node.DOCUMENT_POSITION_FOLLOWING)
          .map(rect => `${ghost.textContent} under ${rect.outerHTML}`);
      });
      return { ghosts: ghosts.map(g => g.textContent ?? ''), covered };
    },
    [step, seconds] as const
  );

test('a returned frame and a stale cell paint their ghost values over the cell', async () => {
  await showCalls('calls-bump');
  const ret = firstOp('calls-bump', 'return');
  for (const [step, seconds] of [[ret + 1, null], [ret, 3]] as const) {
    const { ghosts, covered } = await ghostCover(step, seconds);
    assert.deepEqual(ghosts, ['6'], 'the parameter keeps its last value as a ghost');
    assert.deepEqual(covered, []);
  }
  await showCalls('calls-reuse');
  const { ghosts, covered } = await ghostCover(firstOp('calls-reuse', 'read'));
  assert.ok(ghosts.includes('42'), 'the reused cell shows the stale value it reads');
  assert.deepEqual(covered, []);
});

test("a waiting caller's pane colours its names as its own frame's", async () => {
  await showCalls('calls-add');
  const colours = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.settle(s);
    const named = [...p.svg.querySelectorAll('.cv-suspended text')].find(t => t.textContent === 's');
    return { pane: named?.getAttribute('fill'), cell: p.g.leaves.find(leaf => leaf.name === 's')?.color };
  }, firstOp('calls-add', 'enter'));
  assert.ok(colours.cell);
  assert.equal(colours.pane, colours.cell);
});

test('the wheel scrolls long code, never the page around it, and stops on disconnect', async () => {
  await page.setContent(
    callsPage('calls-reuse').replace('<div class="course-visualization">', '<div class="course-visualization" data-cv-max-height="300">')
  );
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player svg');
  const wheel = (
    deltaY: number,
    { ctrlKey = false, cancelable = true } = {}
  ): Promise<{ prevented: boolean; offset: number }> =>
    page.evaluate(([deltaY, ctrlKey, cancelable]) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        svg: SVGSVGElement;
        g: Geometry;
        stage: { scroll: { offset: number } };
      };
      const { x, y, w, h } = p.g.code;
      const ctm = p.svg.getScreenCTM() ?? new DOMMatrix();
      const at = new DOMPoint(x + w / 2, y + h / 2).matrixTransform(ctm);
      const event = new WheelEvent('wheel', {
        deltaY,
        ctrlKey,
        clientX: at.x,
        clientY: at.y,
        cancelable,
        bubbles: true,
      });
      p.svg.dispatchEvent(event);
      return { prevented: event.defaultPrevented, offset: p.stage.scroll.offset };
    }, [deltaY, ctrlKey, cancelable] as const);
  assert.ok(
    await page.evaluate(() => (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.g.codeView),
    'the code scrolls'
  );
  await wheel(-1e6);
  assert.deepEqual(await wheel(-100), { prevented: true, offset: 0 }, 'at the top the page stays');
  const down = await wheel(100);
  assert.ok(down.prevented && down.offset > 0);
  await wheel(1e6);
  const end = await wheel(0);
  assert.deepEqual(await wheel(100), { prevented: true, offset: end.offset }, 'at the bottom the page stays');
  assert.deepEqual(await wheel(-100, { ctrlKey: true }), { prevented: false, offset: end.offset }, 'Ctrl+wheel still zooms');
  assert.deepEqual(
    await wheel(-100, { cancelable: false }),
    { prevented: false, offset: end.offset },
    'a scroll the page already began leaves the code alone'
  );
  await page.evaluate(() =>
    (document.querySelector('.course-visualization') as PlayerElement & { cvPlayer: { disconnect(): void } }).cvPlayer.disconnect()
  );
  assert.equal((await wheel(-100)).prevented, false, 'a disconnected player no longer takes the wheel');
});

test('touch drag on code panel and thumb scrolls long code on phone and hands off at boundaries', async () => {
  const ctx = await browser!.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true });
  const mobile = await ctx.newPage();
  try {
    const html = callsPage('calls-reuse').replace(
      '<div class="course-visualization">',
      '<div style="height:200px"></div><div class="course-visualization">'
    ) + '<div style="height:600px"></div>';
    await mobile.setContent(html);
    await mobile.evaluate(() => window.CourseVisualization!.scan());
    await mobile.waitForSelector('.cv-player svg');

    const setup = await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        g: Geometry;
        svg: SVGSVGElement;
        stage: { scroll: { offset: number } };
      };
      const thumb = p.svg.querySelector('.cv-code-thumb') as SVGGElement | null;
      return {
        stacked: p.g.stacked,
        maxScroll: p.g.codeView?.maxScroll ?? 0,
        thumbTouchAction: thumb ? getComputedStyle(thumb).touchAction : '',
      };
    });
    assert.equal(setup.stacked, true, 'phone viewport uses stacked layout');
    assert.ok(setup.maxScroll > 0, 'long calls code scrolls on phone');
    assert.equal(setup.thumbTouchAction, 'none', 'thumb disables native pan so touch drag works');

    const swipe = (deltas: number[], startAtTop = false, twoFingers = false) =>
      mobile.evaluate(({ deltas, startAtTop, twoFingers }) => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          g: Geometry;
          svg: SVGSVGElement;
          index: number;
          stage: { scroll: { offset: number } };
        };
        const { x, y, w, h } = p.g.code;
        const center = new DOMPoint(x + w / 2, y + h / 2).matrixTransform(p.svg.getScreenCTM()!);
        const makeTouch = (id: number, cx: number, cy: number) => {
          try {
            return new Touch({ identifier: id, target: p.svg, clientX: cx, clientY: cy });
          } catch {
            return { identifier: id, target: p.svg, clientX: cx, clientY: cy } as unknown as Touch;
          }
        };
        const makeTouchEvent = (type: string, touches: Touch[], changed: Touch[]) => {
          try {
            return new TouchEvent(type, {
              touches, targetTouches: touches, changedTouches: changed, bubbles: true, cancelable: true,
            });
          } catch {
            const ev = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperties(ev, {
              touches: { value: touches },
              targetTouches: { value: touches },
              changedTouches: { value: changed },
            });
            return ev;
          }
        };
        let cy = startAtTop ? center.y - 10 : center.y;
        const t0 = makeTouch(1, center.x, cy);
        const startTouches = twoFingers ? [t0, makeTouch(2, center.x + 20, cy)] : [t0];
        p.svg.dispatchEvent(makeTouchEvent('touchstart', startTouches, startTouches));
        const prevented: boolean[] = [];
        for (const dy of deltas) {
          cy += dy;
          const tm = makeTouch(1, center.x, cy);
          const moveTouches = twoFingers ? [tm, makeTouch(2, center.x + 20, cy)] : [tm];
          const ev = makeTouchEvent('touchmove', moveTouches, moveTouches);
          p.svg.dispatchEvent(ev);
          prevented.push(ev.defaultPrevented);
        }
        p.svg.dispatchEvent(makeTouchEvent('touchend', [], [makeTouch(1, center.x, cy)]));
        return { prevented, offset: p.stage.scroll.offset, index: p.index };
      }, { deltas, startAtTop, twoFingers });

    // Start at top (step 0 is line 10, so scroll to top first via wheel).
    await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        g: Geometry;
        svg: SVGSVGElement;
      };
      const at = new DOMPoint(p.g.code.x + p.g.code.w / 2, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
      p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -1e6, clientX: at.x, clientY: at.y, cancelable: true }));
    });
    await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));

    // At top, pulling finger down lets the page scroll (not trapped).
    const atTopDown = await swipe([12, 20], true);
    assert.deepEqual(atTopDown.prevented, [false, false], 'at top, downward drag hands off to page');
    assert.equal(atTopDown.offset, 0);

    // Dragging finger UP scrolls code down and prevents page scroll.
    const scrollDown = await swipe([-15, -35, -35]);
    assert.equal(scrollDown.prevented.every(Boolean), true, 'vertical drag inside code prevents page scroll');
    assert.ok(scrollDown.offset > 0, `expected code to scroll down, got offset=${scrollDown.offset}`);

    // Dragging finger DOWN scrolls code back up.
    const scrollUp = await swipe([20, 20]);
    assert.equal(scrollUp.prevented.every(Boolean), true);
    assert.ok(scrollUp.offset < scrollDown.offset, 'downward drag scrolls code back up');

    // Pinch-zoom (2 fingers) is never prevented.
    const pinch = await swipe([-20, -20], false, true);
    assert.deepEqual(pinch.prevented, [false, false], 'multi-touch pinch is never hijacked');

    // Scroll to bottom, then dragging finger UP hands off to page.
    await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        g: Geometry;
        svg: SVGSVGElement;
      };
      const at = new DOMPoint(p.g.code.x + p.g.code.w / 2, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
      p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: 1e6, clientX: at.x, clientY: at.y, cancelable: true }));
    });
    await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
    const atBottomUp = await swipe([-15, -25]);
    assert.deepEqual(atBottomUp.prevented, [false, false], 'at bottom, upward drag hands off to page');

    // Dragging the scrollbar thumb with touch events moves scroll offset cleanly (Chromium & WebKit).
    const thumbDrag = await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        svg: SVGSVGElement;
        stage: { scroll: { offset: number } };
      };
      const before = p.stage.scroll.offset;
      const hit = p.svg.querySelector('.cv-code-thumb-hit')!;
      const box = hit.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const mkTouch = (id: number, x: number, y: number) => {
        try {
          return new Touch({ identifier: id, target: hit, clientX: x, clientY: y });
        } catch {
          return { identifier: id, target: hit, clientX: x, clientY: y } as unknown as Touch;
        }
      };
      const mkEvent = (type: string, touches: Touch[], changed: Touch[]) => {
        try {
          return new TouchEvent(type, {
            touches, targetTouches: touches, changedTouches: changed, bubbles: true, cancelable: true,
          });
        } catch {
          const ev = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperties(ev, {
            touches: { value: touches },
            targetTouches: { value: touches },
            changedTouches: { value: changed },
          });
          return ev;
        }
      };
      const t0 = mkTouch(7, cx, cy);
      const startEv = mkEvent('touchstart', [t0], [t0]);
      hit.dispatchEvent(startEv);
      const t1 = mkTouch(7, cx, cy - 40);
      const moveEv = mkEvent('touchmove', [t1], [t1]);
      hit.dispatchEvent(moveEv);
      hit.dispatchEvent(mkEvent('touchend', [], [t1]));
      return { before, after: p.stage.scroll.offset, prevented: startEv.defaultPrevented && moveEv.defaultPrevented };
    });
    assert.equal(thumbDrag.prevented, true, 'touch drag on thumb prevents page pan');
    assert.ok(thumbDrag.after < thumbDrag.before, 'dragging thumb upward scrolls code upward');

    // Browser-driven native touch gesture test on Chromium: verify real scrollY stays pinned,
    // code offset moves, and releasing the drag does not jump to a line.
    if (browser?.browserType().name() === 'chromium') {
      await mobile.evaluate(() => {
        const spacer = document.createElement('div');
        spacer.style.height = '2000px';
        document.body.append(spacer);
        window.scrollTo(0, 120);
      });
      const beforeNative = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          g: Geometry;
          svg: SVGSVGElement;
          index: number;
          stage: { scroll: { offset: number } };
        };
        const at = new DOMPoint(p.g.code.x + p.g.code.w / 2, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
        p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -1e6, clientX: at.x, clientY: at.y, cancelable: true }));
        return { x: Math.round(at.x), y: Math.round(at.y), scrollY: window.scrollY, index: p.index };
      });
      await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const cdp = await ctx.newCDPSession(mobile);
      try {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: beforeNative.x, y: beforeNative.y, id: 1 }],
        });
        for (const dy of [-10, -30, -60, -90]) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: beforeNative.x, y: beforeNative.y + dy, id: 1 }],
          });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
      await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const afterNative = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          index: number;
          stage: { scroll: { offset: number } };
        };
        return { scrollY: window.scrollY, offset: p.stage.scroll.offset, index: p.index };
      });
      assert.ok(afterNative.offset > 0, `native touch drag scrolled code, got offset=${afterNative.offset}`);
      assert.equal(afterNative.scrollY, beforeNative.scrollY, 'native touch drag inside code kept page scrollY pinned');
      assert.equal(afterNative.index, beforeNative.index, 'releasing touch drag did not jump to a line');

      // Real finger drag on the scrollbar thumb itself must survive a mid-drag scene redraw
      // without panning the page.
      const thumbStart = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          g: Geometry;
          svg: SVGSVGElement;
          stage: { scroll: { offset: number } };
        };
        const at = new DOMPoint(p.g.code.x + p.g.code.w / 2, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
        p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -1e6, clientX: at.x, clientY: at.y, cancelable: true }));
        return { scrollY: window.scrollY };
      });
      await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const thumbPos = await mobile.evaluate(() => {
        const bar = document.querySelector('.cv-code-thumb-bar')!;
        const box = bar.getBoundingClientRect();
        return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
      });
      const cdpThumb = await ctx.newCDPSession(mobile);
      let thumbAfterRedraw = 0;
      try {
        await cdpThumb.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: thumbPos.x, y: thumbPos.y, id: 2 }],
        });
        await cdpThumb.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: thumbPos.x, y: thumbPos.y + 15, id: 2 }],
        });
        // Flush rAF so scene.innerHTML detaches the initial thumb element mid-gesture.
        thumbAfterRedraw = await mobile.evaluate(
          () =>
            new Promise<number>(r =>
              requestAnimationFrame(() => {
                const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
                  stage: { scroll: { offset: number } };
                };
                r(p.stage.scroll.offset);
              })
            )
        );
        for (const dy of [35, 60, 80]) {
          await cdpThumb.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: thumbPos.x, y: thumbPos.y + dy, id: 2 }],
          });
        }
        await cdpThumb.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdpThumb.detach();
      }
      await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const afterThumb = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          stage: { scroll: { offset: number } };
        };
        return { scrollY: window.scrollY, offset: p.stage.scroll.offset };
      });
      assert.ok(thumbAfterRedraw > 0, 'first thumb move scrolled code before redraw');
      assert.ok(
        afterThumb.offset > thumbAfterRedraw + 40,
        `thumb drag continued after redraw, got ${afterThumb.offset} vs ${thumbAfterRedraw}`
      );
      assert.equal(afterThumb.scrollY, thumbStart.scrollY, 'native finger drag on thumb kept page scrollY pinned');

      // Real finger drag starting on the left gutter must survive a mid-drag scene redraw.
      const gutterPos = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          g: Geometry;
          svg: SVGSVGElement;
          stage: { scroll: { offset: number } };
        };
        const at = new DOMPoint(p.g.code.x + 8, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
        return { x: Math.round(at.x), y: Math.round(at.y), offset: p.stage.scroll.offset, scrollY: window.scrollY };
      });
      const cdpGutter = await ctx.newCDPSession(mobile);
      let gutterAfterRedraw = 0;
      try {
        await cdpGutter.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: gutterPos.x, y: gutterPos.y, id: 3 }],
        });
        await cdpGutter.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: gutterPos.x, y: gutterPos.y + 25, id: 3 }],
        });
        // Flush rAF so scene.innerHTML detaches the initial gutter node mid-gesture.
        gutterAfterRedraw = await mobile.evaluate(
          () =>
            new Promise<number>(r =>
              requestAnimationFrame(() => {
                const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
                  stage: { scroll: { offset: number } };
                };
                r(p.stage.scroll.offset);
              })
            )
        );
        for (const dy of [50, 75, 100]) {
          await cdpGutter.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: gutterPos.x, y: gutterPos.y + dy, id: 3 }],
          });
        }
        await cdpGutter.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdpGutter.detach();
      }
      await mobile.evaluate(() => new Promise(r => requestAnimationFrame(() => r(undefined))));
      const afterGutter = await mobile.evaluate(() => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          stage: { scroll: { offset: number } };
        };
        return { scrollY: window.scrollY, offset: p.stage.scroll.offset };
      });
      assert.ok(gutterAfterRedraw < gutterPos.offset, 'first gutter move scrolled code before redraw');
      assert.ok(
        afterGutter.offset < gutterAfterRedraw,
        `gutter drag continued after redraw, got ${afterGutter.offset} vs ${gutterAfterRedraw}`
      );
      assert.equal(afterGutter.scrollY, gutterPos.scrollY, 'gutter-started finger drag kept page scrollY pinned');
    }
  } finally {
    await ctx.close();
  }
});

test('pruning a detached host removes its player DOM so reattaching and rescanning mounts a single working player', async () => {
  const fresh = await browser!.newPage({ viewport: { width: 900, height: 700 } });
  try {
    await fresh.setContent(callsPage('calls-add'));
    await fresh.evaluate(() => window.CourseVisualization!.scan());
    await fresh.waitForSelector('.cv-player svg');
    const report = await fresh.evaluate(async () => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      const parent = host.parentElement!;
      host.remove();
      // Theme toggle triggers restyle() -> pruneDisconnected().
      const prevTheme = document.documentElement.dataset.theme ?? 'dark';
      document.documentElement.dataset.theme = prevTheme === 'dark' ? 'light' : 'dark';
      await new Promise(r => setTimeout(r, 0));
      const rootsWhileDetached = host.querySelectorAll('.cv-player').length;
      parent.append(host);
      window.CourseVisualization!.scan();
      const rootsAfterReattach = host.querySelectorAll('.cv-player').length;
      const svgsAfterReattach = host.querySelectorAll('svg.cv-stage').length;
      const nextBtn = host.querySelector<HTMLButtonElement>('[data-action="next"]');
      nextBtn?.click();
      const indexAfterClick = host.cvPlayer.index;
      return { rootsWhileDetached, rootsAfterReattach, svgsAfterReattach, indexAfterClick };
    });
    assert.equal(report.rootsWhileDetached, 0, 'disconnect removed stale player root');
    assert.equal(report.rootsAfterReattach, 1, 'rescanning mounted exactly one player root');
    assert.equal(report.svgsAfterReattach, 1, 'rescanning mounted exactly one stage svg');
    assert.equal(report.indexAfterClick, 1, 'reattached player controls work');
  } finally {
    await fresh.close();
  }
});

test('stacked calls stackTethers attach to right edge of suspended pane and stale locals are not highlighted as params', async () => {
  await page.setViewportSize({ width: 390, height: 700 });
  await showCalls('calls-add');
  const enterStep = firstOp('calls-add', 'enter');
  const tetherReport = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.settle(s);
    const suspended = p.g.suspended[0]!;
    const paths = [...p.svg.querySelectorAll('path[stroke-width="1.4"]')].map(el => el.getAttribute('d') ?? '');
    return { stacked: p.g.stacked, rightEdge: suspended.x + suspended.w, leftEdge: suspended.x, paths };
  }, enterStep);
  assert.equal(tetherReport.stacked, true);
  assert.equal(tetherReport.paths.length, 1);
  const endMatch = /H\s+([\d.]+)$/.exec(tetherReport.paths[0]!);
  assert.ok(endMatch, `expected tether path ending with H <x>, got ${tetherReport.paths[0]}`);
  assert.ok(
    Math.abs(Number(endMatch[1]) - tetherReport.rightEdge) < 1,
    `expected stacked tether to connect to right edge ${tetherReport.rightEdge}, got ${endMatch[1]}`
  );

  // In calls-reuse, peek() has no parameters; its stale local must not get a parameter highlight on alloc.
  await showCalls('calls-reuse');
  const peekAlloc = (JSON.parse(read('fixtures/calls-reuse.json')) as ExecutionTrace).steps.findIndex(
    s => s.op?.kind === 'alloc' && s.op.frame === 'peek#1'
  );
  const staleHighlighted = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.inspect(s, 0.7);
    // paramHighlights draws a rect with opacity="0.22" over newly allocated params.
    return p.svg.querySelectorAll('rect[opacity="0.22"]').length;
  }, peekAlloc);
  assert.equal(staleHighlighted, 0, 'stale local variable must not receive parameter highlight during alloc');
});

const mountTrace = async (traceObj: unknown, attrs = ''): Promise<void> => {
  const raw = JSON.stringify(traceObj).replace(/</g, '\\u003c');
  const html = PAGE.replace(
    `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
    `<div class="course-visualization"${attrs ? ' ' + attrs : ''}><script type="application/json">${raw}</script></div>`
  );
  await page.setContent(html);
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player');
};

test('stale memory survives frame alloc, shows UB badge on read, and writes without flashing ?', async () => {
  const staleTrace = traceSource(`#include <iostream>
void f() {
    int a;
    std::cout << a << std::endl;
    a = 2;
}
void g() {
    int b{ 1 };
}
int main() {
    g();
    f();
    f();
}`);
  await mountTrace(staleTrace);
  const f1Alloc = staleTrace.steps.findIndex(s => s.op?.kind === 'alloc' && s.op.frame === 'f#1');
  const f1Read = staleTrace.steps.findIndex(s => s.op?.kind === 'read' && s.op.name === 'a@f#1');
  const f1Write = staleTrace.steps.findIndex(s => s.op?.kind === 'write' && s.op.name === 'a@f#1');
  const f2Read = staleTrace.steps.findIndex(s => s.op?.kind === 'read' && s.op.name === 'a@f#2');
  assert.ok(f1Alloc >= 0 && f1Read > f1Alloc && f1Write > f1Read && f2Read > f1Write);

  const report = await page.evaluate(
    ({ f1Alloc, f1Read, f1Write, f2Read }) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      const texts = () => [...p.svg.querySelectorAll('text')].map(t => t.textContent ?? '');
      const ghosts = () => [...p.svg.querySelectorAll('.cv-ghost')].map(t => t.textContent ?? '');
      const hasUb = () => texts().some(t => t.includes('UB'));

      p.settle(f1Alloc);
      const allocGhosts = ghosts();
      const allocQuestion = texts().includes('?');

      p.settle(f1Read);
      const readSettledUb = hasUb();
      const readSettledGhosts = ghosts();
      const readSettledQuestion = texts().includes('?');
      p.inspect(f1Read, 1.8);
      const readAnimatedUb = hasUb();

      // Mid-write before value lands: leftover ghost '1' remains visible (hidden at arrival) with no '?' flash.
      p.inspect(f1Write, 0.2);
      const writeMidGhosts = ghosts();
      const writeMidQuestion = texts().includes('?');
      const writeMidHideSets = p.svg.querySelectorAll('.cv-ghost').length > 0 &&
        Boolean(p.svg.querySelector('.cv-ghost')?.parentElement?.querySelector('set[attributeName="opacity"][to="0"]'));

      p.settle(f1Write);
      const writeSettledGhosts = ghosts();

      // Second activation f#2 reads leftover '2' with UB badge.
      p.settle(f2Read);
      const f2Ghosts = ghosts();
      const f2Ub = hasUb();

      return {
        allocGhosts,
        allocQuestion,
        readSettledUb,
        readSettledGhosts,
        readSettledQuestion,
        readAnimatedUb,
        writeMidGhosts,
        writeMidQuestion,
        writeMidHideSets,
        writeSettledGhosts,
        f2Ghosts,
        f2Ub,
      };
    },
    { f1Alloc, f1Read, f1Write, f2Read }
  );

  assert.ok(report.allocGhosts.includes('1'), 'stale value 1 shows as ghost from alloc');
  assert.equal(report.allocQuestion, false, 'no ? overlaps stale ghost at alloc');
  assert.equal(report.readSettledUb, true, 'UB badge appears on settled indeterminate read');
  assert.equal(report.readAnimatedUb, true, 'UB badge appears on animated indeterminate read');
  assert.ok(report.readSettledGhosts.includes('1'));
  assert.equal(report.readSettledQuestion, false, 'no ? overlaps stale ghost on read');
  assert.ok(report.writeMidGhosts.includes('1'), 'leftover value stays during write before arrival');
  assert.equal(report.writeMidHideSets, true, 'stale ghost hides cleanly at write arrival');
  assert.equal(report.writeMidQuestion, false, 'write over stale memory never flashes ?');
  assert.deepEqual(report.writeSettledGhosts, [], 'ghost clears once write settles');
  assert.ok(report.f2Ghosts.includes('2'), 'second activation reads value 2 left by first');
  assert.equal(report.f2Ub, true, 'UB badge appears on second activation read');
});

test('void return skips value flight while valued return flies and moving panes stay above active pane', async () => {
  // Void return (calls-bump): no animateMotion value flight, descending caller stays above .cv-pane.
  await showCalls('calls-bump');
  const bumpRet = firstOp('calls-bump', 'return');
  const voidReport = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.inspect(s, 0.2);
    const paneEl = p.svg.querySelector('.cv-pane')!;
    const descending = [...p.svg.querySelectorAll('animateTransform[type="translate"]')].find(el =>
      Boolean(paneEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    return {
      motions: p.svg.querySelectorAll('animateMotion').length,
      hasDescendingAfterPane: Boolean(descending),
    };
  }, bumpRet);
  assert.equal(voidReport.motions, 0, 'void return has no value flight');
  assert.equal(voidReport.hasDescendingAfterPane, true, 'descending caller pane draws above .cv-pane');

  // Valued return and call (calls-add): two-leg value flight, span replacement, moving panes above .cv-pane.
  await showCalls('calls-add');
  const addCall = firstOp('calls-add', 'call');
  const addRet = firstOp('calls-add', 'return');
  const valuedReport = await page.evaluate(
    ({ callStep, retStep }) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      p.inspect(callStep, 0.2);
      const callPaneEl = p.svg.querySelector('.cv-pane')!;
      const shrinkingAfterPane = [...p.svg.querySelectorAll('animateTransform[type="scale"]')].some(el =>
        Boolean(callPaneEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
      p.inspect(retStep, 0.5);
      const retPaneEl = p.svg.querySelector('.cv-pane')!;
      const motions = p.svg.querySelectorAll('animateMotion').length;
      const descendingAfterPane = [...p.svg.querySelectorAll('animateTransform[type="translate"]')].some(el =>
        Boolean(retPaneEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
      const hasReplaceScale = p.svg.querySelectorAll('animateTransform[type="scale"]').length >= 2;
      return { shrinkingAfterPane, motions, descendingAfterPane, hasReplaceScale };
    },
    { callStep: addCall, retStep: addRet }
  );
  assert.equal(valuedReport.shrinkingAfterPane, true, 'shrinking caller pane draws above .cv-pane');
  assert.ok(valuedReport.motions >= 2, 'valued return runs drop and rise animateMotion legs');
  assert.equal(valuedReport.descendingAfterPane, true, 'descending caller pane draws above .cv-pane');
  assert.equal(valuedReport.hasReplaceScale, true, 'returned value replaces call span with scale morph');
});

test('struct argument pass lights parameter fields and highlights argument in pane without undefined cells', async () => {
  const structPass = traceSource(`struct Vector { int x; int y; };
int use(Vector p) {
    return p.x + p.y;
}
int main() {
    Vector v{ 2, 3 };
    int r = use(v);
}`);
  await mountTrace(structPass);
  const passStep = structPass.steps.findIndex(s => s.op?.kind === 'pass');
  assert.ok(passStep >= 0);
  const report = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      m: { steps: unknown[] };
      svg: SVGSVGElement;
      P: { write: string; writeFill: string };
      settle(step: number): void;
      inspect(step: number, t: number): void;
    };
    let badSvg = false;
    for (let i = 0; i < p.m.steps.length; i++) {
      p.inspect(i, 0.4);
      if (/NaN|undefined/.test(p.svg.innerHTML)) badSvg = true;
    }
    p.inspect(s, 0.5);
    const writeRects = [...p.svg.querySelectorAll('rect')].filter(
      r => r.getAttribute('stroke') === p.P.write && r.getAttribute('fill') === p.P.writeFill
    ).length;
    const walkWashes = [...p.svg.querySelectorAll('rect')].filter(
      r => r.getAttribute('fill') === p.P.write
    ).length;
    return { badSvg, writeRects, walkWashes };
  }, passStep);
  assert.equal(report.badSvg, false, 'no NaN or literal undefined rendered in any step');
  assert.ok(report.writeRects >= 1, 'passed struct argument gets write-colour highlight box in pane');
  assert.ok(report.walkWashes >= 1, 'passing struct argument draws chain highlight wash on parameter');
});

test('nested calls colour shrinking caller pane and repeated activations by their own frame', async () => {
  const nested = traceSource(`int inner(int a) {
    return a + 1;
}
int outer(int a) {
    int r = inner(a);
    return r;
}
int main() {
    int r = outer(1);
}`);
  await mountTrace(nested);
  const innerCall = nested.steps.findIndex(s => s.op?.kind === 'call' && s.op.frame === 'inner#1');
  assert.ok(innerCall >= 0);
  const colours = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.inspect(s, 0.2);
    const outerColour = p.g.leaves.find(l => l.name === 'r@outer#1')?.color;
    const mainColour = p.g.leaves.find(l => l.name === 'r')?.color;
    const paneEl = p.svg.querySelector('.cv-pane')!;
    const shrinkingTexts = [...p.svg.querySelectorAll('text')].filter(
      t =>
        t.textContent === 'r' &&
        Boolean(paneEl.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    return {
      outerColour,
      mainColour,
      shrinkingFills: shrinkingTexts.map(t => t.getAttribute('fill')),
    };
  }, innerCall);
  assert.ok(colours.outerColour && colours.mainColour && colours.outerColour !== colours.mainColour);
  assert.ok(
    colours.shrinkingFills.includes(colours.outerColour),
    `shrinking caller pane should use outer#1 colour ${colours.outerColour}, got ${colours.shrinkingFills}`
  );
  assert.ok(
    !colours.shrinkingFills.includes(colours.mainColour),
    `shrinking caller pane must not use main's colour ${colours.mainColour}`
  );

  // Repeated activations of the same function colour its code lines from the running activation.
  const repeated = traceSource(`void f() {
    int x = 1;
}
int main() {
    f();
    f();
}`);
  await mountTrace(repeated);
  const secondEnter = repeated.steps.findIndex(s => s.op?.kind === 'enter' && s.op.frame === 'f#2');
  const secondColours = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.settle(s);
    const f2Colour = p.g.leaves.find(l => l.name === 'x@f#2')?.color;
    const xLineTexts = [...p.svg.querySelectorAll('text')]
      .filter(t => t.textContent === 'x')
      .map(t => t.getAttribute('fill'));
    return { f2Colour, xLineTexts };
  }, secondEnter);
  assert.ok(secondColours.f2Colour);
  assert.ok(secondColours.xLineTexts.includes(secondColours.f2Colour));
});

test('calls view keeps alignment gaps during animated playback and does not re-fade an existing struct outline', async () => {
  const paddedStruct = traceSource(`#include <cstdint>
struct S { int x; int y; };
void f() {
    uint8_t c = 1;
    int n = 2;
    S s{ 3, 4 };
    n = 5;
}
int main() {
    f();
}`);
  await mountTrace(paddedStruct);
  const rewriteN = paddedStruct.steps.findIndex(
    (s, i) => s.op?.kind === 'write' && s.op.name === 'n@f#1' && i > 0 && paddedStruct.steps[i - 1].pane === 'n = 5'
  );
  assert.ok(rewriteN >= 0);
  const report = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.inspect(s, 0.3);
    const gapRects = p.svg.querySelectorAll('rect[stroke-dasharray="5 5"]').length;
    // Struct outlines use rx="10" (or rx="6" on frames); ensure no struct outline is inside a fading <g opacity="0"> appearing group.
    const fadingStructOutlines = [...p.svg.querySelectorAll('g[opacity="0"] rect[rx="10"]')].length;
    return { gapRects, fadingStructOutlines };
  }, rewriteN);
  assert.ok(report.gapRects >= 1, 'alignment gap remains drawn during animated playback');
  assert.equal(report.fadingStructOutlines, 0, 'already-visible struct outline must not re-fade on unrelated write');
});

test('scrolling code glides line targets, clamps running tether, refreshes hover tooltips on render, and isolates thumb drag pointers', async () => {
  await page.setContent(
    callsPage('calls-reuse').replace(
      '<div class="course-visualization">',
      '<div class="course-visualization" data-cv-max-height="300">'
    )
  );
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player svg');

  const reuseSteps = (JSON.parse(read('fixtures/calls-reuse.json')) as ExecutionTrace).steps;
  const seedEnter = reuseSteps.findIndex(s => s.op?.kind === 'enter' && s.op.frame === 'seed#1');
  const peekEnter = reuseSteps.findIndex(s => s.op?.kind === 'enter' && s.op.frame === 'peek#1');

  // 1. Auto-follow glide moves .cv-lines-scroll in lockstep with .cv-code-scroll.
  const glideReport = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
    p.settle(0); // main line 10 -> scrolled down
    p.inspect(s, 0); // jumps up to seed line 1 -> should glide both code and line targets
    const lineAnim = p.svg.querySelector('.cv-lines-scroll > animateTransform');
    const codeAnim = p.svg.querySelector('.cv-code-scroll animateTransform');
    return {
      lineFrom: lineAnim?.getAttribute('from') ?? null,
      codeFrom: codeAnim?.getAttribute('from') ?? null,
    };
  }, seedEnter);
  assert.ok(glideReport.codeFrom, 'code scrolls when jumping from main to seed');
  assert.equal(glideReport.lineFrom, glideReport.codeFrom, 'line targets glide with identical shift');

  // 2. Running tether clamps to code window when active line is scrolled out.
  const tetherY = await page.evaluate(async s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      svg: SVGSVGElement;
      g: Geometry;
      settle(step: number): void;
    };
    p.settle(s); // seed line 1 (top of file)
    const { x, y, w, h } = p.g.code;
    const at = new DOMPoint(x + w / 2, y + h / 2).matrixTransform(p.svg.getScreenCTM()!);
    p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: 1e6, clientX: at.x, clientY: at.y, cancelable: true }));
    await new Promise(r => requestAnimationFrame(() => r(undefined)));
    const path = p.svg.querySelector('path[stroke-width="2"]')?.getAttribute('d') ?? '';
    const match = /^M\s+[\d.]+\s+([\d.]+)/.exec(path);
    return { startY: match ? Number(match[1]) : null, codeTop: y, codeBottom: y + h };
  }, seedEnter);
  assert.ok(tetherY.startY !== null);
  assert.ok(
    tetherY.startY >= tetherY.codeTop && tetherY.startY <= tetherY.codeBottom,
    `running tether startY ${tetherY.startY} must stay clamped inside [${tetherY.codeTop}, ${tetherY.codeBottom}]`
  );

  // 3. Hover tooltip refreshes on render when underlying target changes or disappears.
  const sliverPt = await page.evaluate(s => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      svg: SVGSVGElement;
      settle(step: number): void;
      stage: { shown?: Geometry; g: Geometry };
    };
    p.settle(s);
    const t = (p.stage.shown ?? p.stage.g).typeTargets.find(target => (target as { note?: string }).note)!;
    const pt = new DOMPoint(t.x + t.w / 2, t.y + t.h / 2).matrixTransform(p.svg.getScreenCTM()!);
    return { x: pt.x, y: pt.y };
  }, seedEnter);
  await page.mouse.move(sliverPt.x, sliverPt.y);
  assert.match((await page.locator('.cv-type').textContent()) ?? '', /main:12/);
  // Without moving the mouse, advance to peek#1 at the same frame depth: tooltip must refresh to main:13.
  await page.evaluate(s => (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.settle(s), peekEnter);
  assert.match((await page.locator('.cv-type').textContent()) ?? '', /main:13/);
  // Step back to step 0 where no callee frame exists: tooltip must hide.
  await page.evaluate(() => (document.querySelector('.course-visualization') as PlayerElement).cvPlayer.settle(0));
  assert.equal(await page.locator('.cv-type').isHidden(), true);

  // 4. Multi-pointer thumb drag isolation and lostpointercapture cleanup.
  const dragReport = await page.evaluate(() => {
    const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
      svg: SVGSVGElement;
      g: Geometry;
      stage: { scroll: { offset: number } };
    };
    // Scroll to bottom first so dragging up moves offset cleanly.
    const center = new DOMPoint(p.g.code.x + p.g.code.w / 2, p.g.code.y + p.g.code.h / 2).matrixTransform(p.svg.getScreenCTM()!);
    p.svg.dispatchEvent(new WheelEvent('wheel', { deltaY: 1e6, clientX: center.x, clientY: center.y, cancelable: true }));
    const startOffset = p.stage.scroll.offset;
    const hit = p.svg.querySelector('.cv-code-thumb-hit')!;
    const box = hit.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;

    hit.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
    // Another pointer moving or lifting must NOT affect pointer 1's drag.
    p.svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: cx, clientY: cy - 50, bubbles: true }));
    const afterForeignMove = p.stage.scroll.offset;
    p.svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: cx, clientY: cy - 50, bubbles: true }));
    // Pointer 1 still owns the drag and moves the offset.
    p.svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: cx, clientY: cy - 30, bubbles: true }));
    const afterOwnMove = p.stage.scroll.offset;
    // lostpointercapture on pointer 1 ends the drag.
    p.svg.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true }));
    p.svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: cx, clientY: cy - 80, bubbles: true }));
    const afterLostCapture = p.stage.scroll.offset;
    return { startOffset, afterForeignMove, afterOwnMove, afterLostCapture };
  });
  assert.equal(dragReport.afterForeignMove, dragReport.startOffset, 'foreign pointermove is ignored');
  assert.ok(dragReport.afterOwnMove < dragReport.startOffset, 'owning pointer stays active after foreign pointerup');
  assert.equal(dragReport.afterLostCapture, dragReport.afterOwnMove, 'lostpointercapture terminates drag');
});

test('decoy view inherits player palette, renders localized ill-formed vs unsupported notices, and omits empty diagnostic', async () => {
  const decoys = [
    { format: 1, kind: 'decoy', reason: 'ill-formed', diagnostic: 'error: expected ;' },
    { format: 1, kind: 'decoy', reason: 'unsupported', diagnostic: 'unsupported: loops' },
    { format: 1, kind: 'decoy', reason: 'unsupported', diagnostic: '' },
  ];
  const html = PAGE.replace(
    `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
    decoys
      .map(d => `<div class="course-visualization"><script type="application/json">${JSON.stringify(d)}</script></div>`)
      .join('')
  );
  await page.setContent(html);
  await page.evaluate(() => window.CourseVisualization!.scan());

  const en = await page.evaluate(() =>
    [...document.querySelectorAll('.cv-decoy')].map(el => {
      const style = getComputedStyle(el);
      return {
        hasPlayerClass: el.classList.contains('cv-player'),
        borderVar: style.getPropertyValue('--cv-border').trim(),
        errorVar: style.getPropertyValue('--cv-error').trim(),
        message: el.querySelector('.cv-decoy-message')?.textContent ?? '',
        hasDiag: Boolean(el.querySelector('.cv-decoy-diagnostic')),
      };
    })
  );
  assert.equal(en.length, 3);
  for (const item of en) {
    assert.equal(item.hasPlayerClass, true, 'decoy carries .cv-player for shared palette variables');
    assert.ok(item.borderVar.length > 0 && item.errorVar.length > 0, 'palette CSS variables resolve on decoy');
  }
  assert.match(en[0].message, /does not compile/i);
  assert.equal(en[0].hasDiag, true);
  assert.match(en[1].message, /not supported/i);
  assert.equal(en[1].hasDiag, true);
  assert.match(en[2].message, /not supported/i);
  assert.equal(en[2].hasDiag, false, 'empty diagnostic omits <pre>');

  // Russian localization works cleanly on refresh and on Russian pages.
  await page.evaluate(() => {
    document.documentElement.lang = 'ru';
    document.documentElement.dataset.theme = 'light';
    for (const host of document.querySelectorAll<HTMLElement & { cvPlayer?: { refresh(): void } }>(
      '.course-visualization'
    )) {
      host.cvPlayer?.refresh();
    }
  });
  const ruMessages = await page.evaluate(() =>
    [...document.querySelectorAll('.cv-decoy .cv-decoy-message')].map(el => el.textContent ?? '')
  );
  assert.match(ruMessages[0], /не компилируется/i);
  assert.match(ruMessages[1], /не поддерживается/i);
});

test('static layout re-arranges field labels when font size changes at the same width', async () => {
  const layoutTrace: LayoutTrace = {
    format: 1,
    kind: 'layout',
    records: [
      {
        name: 'Tight',
        size: 8,
        alignment: 4,
        fields: [
          { name: 'firstLong', type: 'uint8_t', offset: 0, size: 1, kind: 'int' },
          { name: 'secondLong', type: 'uint8_t', offset: 1, size: 1, kind: 'int' },
          { name: 'tail', type: 'int', offset: 4, size: 4, kind: 'int' },
        ],
      },
    ],
  };
  await mountTrace(layoutTrace, 'style="width:420px"');
  await page.waitForSelector('.cv-layout-tape');
  try {
    // `.cv-layout` sizes labels in `rem`, so start with a small root font-size where all 3 labels
    // fit on a single row, then enlarge root font-size at the exact same host width (420px).
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '8px';
    });
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('.cv-layout-label')].map(el => el.style.gridRow);
      return rows.length === 3 && new Set(rows).size === 1;
    });
    const before = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('.course-visualization')!;
      const labels = [...document.querySelectorAll<HTMLElement>('.cv-layout-label')];
      return { width: host.clientWidth, rows: labels.map(el => el.style.gridRow) };
    });
    assert.equal(new Set(before.rows).size, 1, 'labels start on a single row at 8px root font');

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
    });
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('.cv-layout-label')].map(el => el.style.gridRow);
      return new Set(rows).size > 1;
    });
    const after = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('.course-visualization')!;
      const labels = [...document.querySelectorAll<HTMLElement>('.cv-layout-label')];
      return {
        width: host.clientWidth,
        labels: labels.map(el => ({
          row: el.style.gridRow,
          box: el.firstElementChild!.getBoundingClientRect(),
        })),
      };
    });
    assert.equal(after.width, before.width, 'host width stayed unchanged across root font-size change');
    // Labels on the same row must not horizontally overlap.
    for (let i = 0; i < after.labels.length; i++) {
      for (let j = i + 1; j < after.labels.length; j++) {
        if (after.labels[i].row !== after.labels[j].row) continue;
        assert.ok(
          after.labels[i].box.right <= after.labels[j].box.left + 1 ||
            after.labels[j].box.right <= after.labels[i].box.left + 1,
          `labels ${i} and ${j} overlap on row ${after.labels[i].row}`
        );
      }
    }
  } finally {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
  }
});

test('touch tap on a type target keeps its tooltip open after release, measures at full width, and dismisses on outside tap', async () => {
  if (browser?.browserType().name() !== 'chromium') return;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true });
  const mobile = await ctx.newPage();
  try {
    const structTrace = traceSource(
      'struct Record { int first_value; int second_value; };\nRecord a{ 1, 2 };\nRecord b{ a };\n'
    );
    const html = PAGE.replace(
      `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
      `<div id="outside" style="height:40px">outside</div><div class="course-visualization"><script type="application/json">${JSON.stringify(structTrace).replace(/</g, '\\u003c')}</script></div>`
    );
    await mobile.setContent(html);
    await mobile.evaluate(() => window.CourseVisualization!.scan());
    await mobile.waitForSelector('.cv-player svg');

    const target = await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        g: Geometry;
        svg: SVGSVGElement;
        index: number;
        stage: { shown: Geometry | null };
        typeBox: HTMLDivElement;
      };
      // Pre-place typeBox near the right edge to verify measurement resets left before measuring.
      p.typeBox.style.left = '320px';
      const g = p.stage.shown ?? p.g;
      // Pick the last underlined type target (on line 2: `Record b{ a };`, distinct from initial line 1).
      const underlined = g.typeTargets.filter(tt => tt.underline);
      const t = underlined[underlined.length - 1] ?? g.typeTargets[0]!;
      const at = new DOMPoint(t.x + t.w / 2, t.y + t.h / 2).matrixTransform(p.svg.getScreenCTM()!);
      return { x: Math.round(at.x), y: Math.round(at.y), index: p.index };
    });

    const cdp = await ctx.newCDPSession(mobile);
    try {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: target.x, y: target.y, id: 1 }],
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await mobile.evaluate(() => new Promise(r => setTimeout(r, 30)));

    const afterTap = await mobile.evaluate(() => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        index: number;
        typeBox: HTMLDivElement;
      };
      const rect = p.typeBox.getBoundingClientRect();
      return { hidden: p.typeBox.hidden, width: rect.width, index: p.index };
    });
    assert.equal(afterTap.hidden, false, 'touch tooltip stays visible after touchEnd / pointerleave');
    assert.ok(afterTap.width > 120, `tooltip was measured without right-edge squeeze, got width=${afterTap.width}`);
    assert.equal(afterTap.index, target.index, 'tapping a type target does not jump lines');

    // Tapping outside the SVG dismisses the tooltip.
    const outsideBox = await mobile.locator('#outside').boundingBox();
    const cdpOut = await ctx.newCDPSession(mobile);
    try {
      const ox = Math.round(outsideBox!.x + 10);
      const oy = Math.round(outsideBox!.y + 10);
      await cdpOut.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: ox, y: oy, id: 2 }],
      });
      await cdpOut.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdpOut.detach();
    }
    const hiddenAfterOutside = await mobile.evaluate(
      () =>
        (
          (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
            typeBox: HTMLDivElement;
          }
        ).typeBox.hidden
    );
    assert.equal(hiddenAfterOutside, true, 'tapping outside SVG dismisses touch tooltip');
  } finally {
    await ctx.close();
  }
});

test('pointer arithmetic highlights pointee without resizing pill on a phone, slides arc, badges computed deref and UB', async () => {
  const renderTrace = async (target: Page, source: string, typed: boolean, theme: 'dark' | 'light' = 'dark') => {
    const built = traceSource(source, { types: typed });
    const html = PAGE.replace('data-theme="dark"', `data-theme="${theme}"`).replace(
      `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
      `<div class="course-visualization"><script type="application/json">${JSON.stringify(built).replace(/</g, '\\u003c')}</script></div>`
    );
    await target.setContent(html);
    await target.evaluate(() => window.CourseVisualization!.scan());
    await target.waitForSelector('.cv-player svg');
    return built;
  };

  // 1. Narrow viewport (phone): pill keeps exact geometry before, during, and after highlight.
  const phone = await browser!.newPage({ viewport: { width: 390, height: 844 } });
  try {
    const moveSource = 'std::array<int, 2> arr{};\nint* p = &arr[0];\np = p + 1;\n*p = 2;\n';
    const moveTyped = await renderTrace(phone, moveSource, true, 'light');
    const openIdx = moveTyped.steps.findIndex(s => s.pane.includes('sizeof(int)'));
    const writeIdx = moveTyped.steps.findIndex((s, i) => i > openIdx && s.op?.kind === 'write');
    assert.ok(openIdx > 0 && writeIdx > openIdx);

    const pillBoxes = await phone.evaluate(
      ([open]) => {
        const host = document.querySelector('.course-visualization') as PlayerElement;
        const measure = (step: number, sec: number | null) => {
          host.cvPlayer.inspect(step, sec as unknown as number);
          const pills = [...host.querySelectorAll('svg .cv-pane-type')].filter(g => g.textContent?.trim() === 'int*');
          const r = pills[0]?.querySelector('rect')?.getBoundingClientRect();
          return r ? { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) } : null;
        };
        return [
          measure(open - 1, null),
          measure(open, 0.05),
          measure(open, 0.85),
          measure(open, 1.3),
          measure(open, null),
        ];
      },
      [openIdx]
    );
    assert.ok(pillBoxes[0], 'int* pill rendered before opening');
    for (const box of pillBoxes.slice(1)) {
      assert.deepEqual(box, pillBoxes[0], 'int* pill must not resize or shift during pointee highlight');
    }
    const highlightRendered = await phone.evaluate(
      ([open]) => {
        const host = document.querySelector('.course-visualization') as PlayerElement;
        host.cvPlayer.inspect(open, 0.85);
        return Boolean(
          host.querySelector('svg clipPath[id^="cv-pointee-"]') &&
            host.querySelector('svg g[font-weight="700"] text')
        );
      },
      [openIdx]
    );
    assert.equal(highlightRendered, true, 'pointee highlight renders bold clipped text during the opening step');

    // Arc slide animates `d` when writing the computed address into p.
    const hasArcSlide = await phone.evaluate(
      ([write]) => {
        const host = document.querySelector('.course-visualization') as PlayerElement;
        host.cvPlayer.inspect(write, 0.1);
        return Boolean(host.querySelector('svg path animate[attributeName="d"]'));
      },
      [writeIdx]
    );
    assert.equal(hasArcSlide, true, 'computed pointer write slides its arc');
  } finally {
    await phone.close();
  }

  // 2. Types off: int* operand label appears during scaling and disappears once consumed.
  const moveOff = await renderTrace(
    page,
    'std::array<int, 2> arr{};\nint* p = &arr[0];\np = p + 1;\n*p = 2;\n',
    false,
    'dark'
  );
  const openOff = moveOff.steps.findIndex(s => s.pane.includes('sizeof(int)'));
  const sumOff = moveOff.steps.findIndex((s, i) => i > openOff && s.pane === 'p = 76');
  const offLabels = await page.evaluate(
    ([open, sum]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      const count = (step: number, sec: number | null) => {
        host.cvPlayer.inspect(step, sec as unknown as number);
        return [...host.querySelectorAll('svg text')].filter(t => t.textContent === 'int*').length;
      };
      return {
        before: count(open - 1, null),
        during: count(open, 0.85),
        settledOpen: count(open, null),
        afterSum: count(sum, null),
      };
    },
    [openOff, sumOff]
  );
  assert.equal(offLabels.before, 0, 'no int* pill before scaling with types off');
  assert.ok(offLabels.during >= 1 && offLabels.settledOpen >= 1, 'int* pill appears during scaling with types off');
  assert.equal(offLabels.afterSum, 0, 'int* pill disappears once scaling finishes');

  // 3. Computed-address deref badges target cell address early in the step.
  const derefTrace = await renderTrace(
    page,
    'std::array<int, 2> arr{};\nint* p = &arr[0];\n*(p + 1) = 6;\nstd::cout << *p << std::endl;\n',
    true,
    'dark'
  );
  const derefIdx = derefTrace.steps.findIndex(s => s.op?.kind === 'deref' && !s.op.via);
  assert.ok(derefIdx > 0);
  const badgeShown = await page.evaluate(
    ([idx]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(idx, 0.5);
      return [...host.querySelectorAll('svg text')].some(t => t.textContent === '76');
    },
    [derefIdx]
  );
  assert.equal(badgeShown, true, 'computed-address deref badges the target cell with its address');

  // 4. Writing past an array (lab example 12 order) displays the UB badge on neighbor.
  const ubTrace = await renderTrace(
    page,
    'std::array<int, 2> arr{};\nint neighbor{ 6 };\nint* past{ arr.data() + arr.size() };\n*past = 7;\nstd::cout << neighbor << std::endl;\n',
    false,
    'light'
  );
  const ubIdx = ubTrace.steps.findIndex(s => s.op?.kind === 'deref' && s.op.outside);
  assert.ok(ubIdx > 0);
  const hasUb = await page.evaluate(
    ([idx]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(idx + 1, null as unknown as number);
      return [...host.querySelectorAll('svg text')].some(t => t.textContent?.includes('UB'));
    },
    [ubIdx]
  );
  assert.equal(hasUb, true, 'writing past an array renders a UB badge on the overwritten cell');

  // 5. Inside a function call, the types-off operand label clears the suspended caller pane.
  const callTrace = await renderTrace(
    page,
    '#include <array>\n#include <iostream>\nint* nextElement(int* current) { return current + 1; }\n' +
      'int main() { std::array<int, 3> arr{ 4, 7, 9 }; int* next{ nextElement(&arr[0]) }; *next = 8; std::cout << arr[1] << std::endl; }\n',
    false,
    'dark'
  );
  const callOpen = callTrace.steps.findIndex(s => s.pane.includes('sizeof(int)'));
  assert.ok(callOpen > 0);
  const callClear = await page.evaluate(
    ([idx]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(idx, null as unknown as number);
      const pill = [...host.querySelectorAll('svg text')].find(t => t.textContent === 'int*');
      const paneRect = host.querySelector('svg .cv-pane rect');
      if (!pill || !paneRect) return false;
      return pill.getBoundingClientRect().top > paneRect.getBoundingClientRect().bottom;
    },
    [callOpen]
  );
  assert.equal(callClear, true, 'operand label in a callee sits below the active pane, clear of suspended callers');

  // 6. Two outside dereferences on distinct cells both receive UB badges.
  const doubleUb = await renderTrace(
    page,
    'int n1{ 1 }; std::array<int, 1> a{}; int n2{ 2 }; std::array<int, 1> b{}; *(a.data() + 1) = 3; *(b.data() + 1) = 4;',
    false,
    'dark'
  );
  const ubCount = await page.evaluate(
    ([last]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(last, null as unknown as number);
      return [...host.querySelectorAll('svg text')].filter(t => t.textContent?.includes('UB')).length;
    },
    [doubleUb.steps.length - 1]
  );
  assert.equal(ubCount, 2, 'each cell hit by an outside access displays its own UB badge');

  // 7. Dereferencing a scaled pointer before writing does not falsely slide the written pointer's arc.
  const derefWrite = await renderTrace(
    page,
    'int a = 1; int* p = &a; int** pp = &p; int* q = *(pp + 0);',
    false,
    'dark'
  );
  const qWriteIdx = derefWrite.steps.findIndex(s => s.op?.kind === 'write' && s.op.name === 'q');
  assert.ok(qWriteIdx > 0);
  const falseSlide = await page.evaluate(
    ([idx]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(idx, 0.1);
      return Boolean(host.querySelector('svg path animate[attributeName="d"]'));
    },
    [qWriteIdx]
  );
  assert.equal(falseSlide, false, 'pointer write fed by a dereference does not slide from the dereferenced pointer');

  // 8. Opening scaling finishes its landed-text fade within its declared duration even with hold=0.
  const zeroHold = traceSource('std::array<int, 2> arr{}; int* p = &arr[0]; p = p + 1;', { types: true });
  const openZero = zeroHold.steps.findIndex(s => s.pane.includes('sizeof(int)'));
  zeroHold.steps[openZero].hold = 0;
  const htmlZero = PAGE.replace(
    `<div class="course-visualization"><script type="application/json">${trace}</script></div>`,
    `<div class="course-visualization"><script type="application/json">${JSON.stringify(zeroHold).replace(/</g, '\\u003c')}</script></div>`
  );
  await page.setContent(htmlZero);
  await page.evaluate(() => window.CourseVisualization!.scan());
  await page.waitForSelector('.cv-player svg');
  const budgetOk = await page.evaluate(
    ([idx]) => {
      const host = document.querySelector('.course-visualization') as PlayerElement;
      host.cvPlayer.inspect(idx, 0.01);
      const parseTime = (v: string | null) => (v && v.endsWith('s') ? Number.parseFloat(v) : 0);
      let maxEnd = 0;
      for (const el of host.querySelectorAll('svg animate, svg animateTransform, svg set')) {
        const end = parseTime(el.getAttribute('begin')) + parseTime(el.getAttribute('dur'));
        if (end > maxEnd) maxEnd = end;
      }
      const stepDur = (host.cvPlayer as unknown as { duration: number }).duration;
      return maxEnd <= stepDur + 0.01;
    },
    [openZero]
  );
  assert.equal(budgetOk, true, 'opening scaling animations complete within stepDuration when hold is 0');
});

test('narrow stacked boxed layouts expand memory cells, honour minWidth natively, and compact codeLineHeight', async () => {
  const ctx = await browser!.newContext({ viewport: { width: 540, height: 960 } });
  const narrow = await ctx.newPage();
  try {
    const src = [
      '#include <iostream>',
      'void swap(int a, int b) {',
      '    int t = a;',
      '    a = b;',
      '    b = t;',
      '}',
      'int main() {',
      '    int a{ 1 };',
      '    int b{ 9 };',
      '    swap(a, b);',
      '    std::cout << a << std::endl;',
      '}',
    ].join('\n');
    const traced = traceSource(src);
    const passIdx = traced.steps.findIndex(s => s.op?.kind === 'pass' && s.op.name.startsWith('b@'));
    assert.ok(passIdx > 0, 'trace has pass step for second parameter');
    const passOp = traced.steps[passIdx].op as { kind: 'pass'; name: string };
    const html = `<!doctype html><html lang="en" data-theme="dark"><head><style>${read('player.css')}</style></head><body>` +
      `<div class="course-visualization" style="width:496px" data-cv-min-width="860" data-cv-line-height="44">` +
      `<script type="application/json">${JSON.stringify(traced).replace(/</g, '\\u003c')}</script></div>` +
      `<script>${read('player.js')}</script></body></html>`;
    await narrow.setContent(html);
    await narrow.evaluate(() => window.CourseVisualization!.scan());
    await narrow.waitForSelector('.cv-player svg');

    const report = await narrow.evaluate(([idx, paramName, lastLine]) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer;
      const g = p.g;
      p.inspect(idx, 0.2);
      const cell = g.box(paramName)!;
      const motion = p.svg.querySelector('animateMotion');
      const path = motion?.getAttribute('path') ?? '';
      const nums = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      const endX = nums.at(-2) ?? NaN;
      const endY = nums.at(-1) ?? NaN;
      p.settle(p.m.steps.length - 1);
      const pill = [...p.svg.querySelectorAll('text')].find(t => t.textContent === 'return 0;');
      const lastLineY = g.lineY(lastLine);
      return {
        stacked: g.stacked,
        width: g.width,
        byteWidth: g.byteWidth,
        cellH: g.leaves[0].h,
        lineStep: g.lineY(1) - g.lineY(0),
        endDx: Math.abs(endX - (cell.x + cell.w / 2)),
        endDy: Math.abs(endY - (cell.y + cell.h / 2)),
        pillY: pill ? Number(pill.getAttribute('y')) : NaN,
        lastLineY,
      };
    }, [passIdx, passOp.name, traced.source.length - 1] as const);

    assert.equal(report.stacked, true);
    assert.ok(report.width >= 859, `minWidth applied natively (got ${report.width})`);
    assert.ok(report.byteWidth > 28, `stacked boxed byteWidth expands past 28 (got ${report.byteWidth})`);
    assert.ok(report.cellH > 64, `stacked boxed cell height expands past 64 (got ${report.cellH})`);
    assert.equal(report.lineStep, 44, 'codeLineHeight sets line spacing');
    assert.ok(report.endDx < 1 && report.endDy < 1, `pass flight lands on parameter centre (dx=${report.endDx}, dy=${report.endDy})`);
    assert.ok(Math.abs(report.pillY - report.lastLineY) < 10, `implicit return sits inline with closing brace (pillY=${report.pillY}, lastLineY=${report.lastLineY})`);
  } finally {
    await narrow.close();
    await ctx.close();
  }
});

const NESTED_CALLS = `int half(int v) {
    int h = v / 2;
    return h;
}
int outer(int k) {
    int r = half(k);
    return r;
}
int main() {
    int z = outer(8);
}`;

/** The boxes `selector` finds at `step`, `seconds` in, or settled, as they show on the stage. */
const boxesAt = (selector: string, step: number, seconds: number | null) =>
  page.evaluate(
    ([sel, s, t]) => {
      const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
        svg: SVGSVGElement;
        inspect(step: number, seconds: number | null): void;
      };
      p.inspect(s, t);
      return [...p.svg.querySelectorAll(sel)].map(el => {
        const { y, width, height } = el.getBoundingClientRect();
        return { y, width, height };
      });
    },
    [selector, step, seconds] as const
  );

const near = (a: number, b: number, message: string): void =>
  assert.ok(Math.abs(a - b) < 0.6, `${message}: ${a} is not ${b}`);

test('panes already waiting glide as a call joins them and as a return leaves', async () => {
  const nested = traceSource(NESTED_CALLS);
  await mountTrace(nested);
  const opOf = (kind: string): number =>
    nested.steps.findIndex(s => s.op?.kind === kind && 'frame' in s.op && s.op.frame === 'half#1');
  for (const [kind, direction] of [['call', -1], ['return', 1]] as const) {
    const step = opOf(kind);
    for (const selector of ['.cv-suspended', '.cv-stack-tether']) {
      const [before] = await boxesAt(selector, step - 1, null);
      const [start] = await boxesAt(selector, step, 0);
      const [end] = await boxesAt(selector, step, 60);
      const [settled] = await boxesAt(selector, step, null);
      for (const side of ['y', 'height'] as const) {
        near(start[side], before[side], `${selector} starts its ${kind} where it waited`);
        near(end[side], settled[side], `${selector} ends its ${kind} where it settles`);
      }
    }
    const start = (await boxesAt('.cv-suspended', step, 0))[0].y;
    const end = (await boxesAt('.cv-suspended', step, 60))[0].y;
    assert.ok((end - start) * direction > 5, `the pane moves on ${kind}`);
    let between = 0;
    for (const seconds of [0.3, 0.5, 0.7, 0.9, 1.1, 1.3]) {
      const [{ y }] = await boxesAt('.cv-suspended', step, seconds);
      if (y > Math.min(start, end) + 1 && y < Math.max(start, end) - 1) between++;
    }
    assert.ok(between, `the pane glides on ${kind}`);
  }
});

test("a callee's frame has room for its parameters, then widens for its locals as it is entered", async () => {
  await showCalls('calls-add');
  const enter = firstOp('calls-add', 'enter');
  const callee = async (step: number, seconds: number | null): Promise<number> =>
    (await boxesAt('.cv-frame', step, seconds))[1].width;
  const allocated = await callee(firstOp('calls-add', 'alloc'), null);
  const settled = await callee(enter, null);
  assert.ok(settled > allocated * 1.2, 'the frame grows');
  near(await callee(enter, 0), allocated, 'it starts at the width of its parameters');
  const middle = await callee(enter, 0.7);
  assert.ok(middle > allocated && middle < settled, 'it widens smoothly');
  near(await callee(enter, 60), settled, 'it ends with its locals inside');

  // reset's only cell is its parameter, so there is nothing to make room for.
  await showCalls('calls-ref');
  near(await callee(firstOp('calls-ref', 'alloc'), null), await callee(firstOp('calls-ref', 'enter'), null), 'no locals');
});

test('untouched memory shows a hatched ghost ? until a value lands in it', async () => {
  const fresh = traceSource(`void f() {
    int a;
    a = 7;
    int b;
}
int main() {
    f();
}`);
  await mountTrace(fresh);
  const ret = fresh.steps.findIndex(s => s.op?.kind === 'return');
  const enter = fresh.steps.findIndex(s => s.op?.kind === 'enter');
  const write = fresh.steps.findIndex(s => s.op?.kind === 'write');
  const cellAt = (step: number, seconds: number | null) =>
    page.evaluate(
      ([s, t]) => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          svg: SVGSVGElement;
          inspect(step: number, seconds: number | null): void;
        };
        p.inspect(s, t);
        const ghosts = [...p.svg.querySelectorAll('.cv-ghost')];
        return {
          ghosts: ghosts.map(g => g.textContent),
          italic: ghosts.every(g => g.getAttribute('font-style') === 'italic'),
          hatched: ghosts.every(g => /^url\(#.*-stale\)$/.test(g.previousElementSibling?.getAttribute('fill') ?? '')),
          plain: [...p.svg.querySelectorAll('text:not(.cv-ghost)')].filter(text => text.textContent === '?').length,
        };
      },
      [step, seconds] as const
    );
  const untouched = { ghosts: ['?', '?'], italic: true, hatched: true, plain: 0 };
  assert.deepEqual(await cellAt(enter, null), untouched);
  assert.deepEqual(await cellAt(write, 0.2), untouched, 'the ghost stays until the value lands');
  assert.deepEqual((await cellAt(write, null)).ghosts, ['?']);
  assert.deepEqual((await cellAt(ret, null)).ghosts, ['7', '?'], 'a torn-down frame keeps what its cells showed');
});

test('an indeterminate value written to memory replaces the ghost of what was there', async () => {
  const passed = traceSource(`void f(int a) {
    int b = a;
}
int g(int a) {
    return a;
}
int main() {
    int z;
    f(9);
    int r = g(z);
}`);
  await mountTrace(passed);
  const pass = passed.steps.findIndex(s => s.op?.kind === 'pass' && s.op.name === 'a@g#1');
  const ret = passed.steps.findIndex(s => s.op?.kind === 'return' && s.op.frame === 'g#1');
  /** The ghosts showing in `a`, the first cell of the callee's frame. */
  const ghostsIn = (step: number, seconds: number | null): Promise<string[]> =>
    page.evaluate(
      ([s, t]) => {
        const p = (document.querySelector('.course-visualization') as PlayerElement).cvPlayer as unknown as {
          svg: SVGSVGElement;
          g: Geometry;
          inspect(step: number, seconds: number | null): void;
        };
        p.inspect(s, t);
        const cell = p.g.leaves.find(leaf => leaf.name === 'a@g#1')!;
        const opacity = (el: Element | null): number =>
          el && el !== p.svg ? Number(getComputedStyle(el).opacity) * opacity(el.parentElement) : 1;
        return [...p.svg.querySelectorAll('.cv-ghost')]
          .filter(g => Math.abs(Number(g.getAttribute('x')) - (cell.x + cell.w / 2)) < 1 && opacity(g) > 0.05)
          .map(g => g.textContent ?? '');
      },
      [step, seconds] as const
    );
  assert.deepEqual(await ghostsIn(pass - 1, null), ['9'], 'f left 9 where a goes');
  assert.deepEqual(await ghostsIn(pass, 0.2), ['9'], 'it stays until the argument lands');
  assert.deepEqual(await ghostsIn(pass, null), ['?'], 'then the cell holds the indeterminate argument');
  assert.deepEqual(await ghostsIn(ret, null), ['?'], 'and so does the torn-down frame');
});
