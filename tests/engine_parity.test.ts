// Differential SMIL rendering parity test: Chromium vs WebKit.
// Samples every animated step of all player/test fixtures plus representative
// --bits and --punning traces and verifies geometry, CTM, stroke-dashoffset,
// opacity, SMIL timing, and reverse-seek parity between both engines.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { type Browser, type Page, chromium, webkit } from 'playwright';

import type { ExecutionTrace } from '../src/core/trace_format.ts';
import { trace as traceSource } from '../src/node/tracing.ts';

const playerDir = new URL('../player/', import.meta.url);
const testFixturesDir = new URL('./fixtures/', import.meta.url);
const readPlayer = (name: string): string => readFileSync(new URL(name, playerDir), 'utf8');

const CSS = readPlayer('player.css');
const JS = readPlayer('player.js');

const makePage = (traceJson: string): string =>
  `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8">
<style>${CSS}</style>
<div class="course-visualization"><script type="application/json">${traceJson.replace(/</g, '\\u003c')}</script></div>
<script>${JS}</script>`;

interface NamedTrace {
  name: string;
  json: string;
}

const collectTraces = (): NamedTrace[] => {
  const traces: NamedTrace[] = [];

  const playerFixtures = readdirSync(new URL('fixtures/', playerDir))
    .filter(f => f.endsWith('.json'))
    .sort();
  for (const file of playerFixtures) {
    traces.push({
      name: `player/fixtures/${file}`,
      json: readPlayer(`fixtures/${file}`),
    });
  }

  const testFixtures = readdirSync(testFixturesDir)
    .filter(f => f.endsWith('.json'))
    .sort();
  for (const file of testFixtures) {
    const raw = readFileSync(new URL(file, testFixturesDir), 'utf8');
    const parsed = JSON.parse(raw) as { kind?: string };
    if (parsed.kind === 'layout') continue;
    traces.push({
      name: `tests/fixtures/${file}`,
      json: raw,
    });
  }

  const bitsCases: Array<[string, string]> = [
    ['bits-sign-copy', 'int8_t a{ -3 }; int b{ static_cast<int>(a) }; uint8_t c{ 253 }; int d{ c };'],
    ['bits-hex-64', 'int16_t a{ 0x1234 }; int64_t b{ a };'],
    ['bits-padding-pulse', 'int8_t a{ 5 }; int b; b = 5; b = 2;'],
  ];
  for (const [name, code] of bitsCases) {
    const t: ExecutionTrace = traceSource(code, { bits: true });
    traces.push({ name, json: JSON.stringify(t) });
  }

  const punningCases: Array<[string, string]> = [
    [
      'punning-write-ub',
      'int8_t a = 5;\nint* b = reinterpret_cast<int*>(&a);\n*b = 300;',
    ],
    [
      'punning-read-poison',
      'int8_t a = 5;\nint* b = reinterpret_cast<int*>(&a);\nint x = *b;',
    ],
    [
      'punning-clean-store',
      'int a = 300;\nuint8_t* b = reinterpret_cast<uint8_t*>(&a);\nuint8_t x = *b;',
    ],
    [
      'punning-uninit-read',
      'int a;\nint b = a;\nstd::cout << b << std::endl;',
    ],
  ];
  for (const [name, code] of punningCases) {
    const t: ExecutionTrace = traceSource(code, { punning: true });
    traces.push({ name, json: JSON.stringify(t) });
  }

  return traces;
};

interface SmilTiming {
  tag: string;
  attr: string | null;
  begin: number;
  dur: number;
}

interface ElementSample {
  tag: string;
  ctm: [number, number, number, number, number, number] | null;
  bbox: [number, number, number, number] | null;
  opacity: number;
  dashOffset: number | null;
  isText: boolean;
}

interface TimeSlice {
  label: string;
  t: number;
  samples: ElementSample[];
}

interface StepReport {
  step: number;
  timings: SmilTiming[];
  slices: TimeSlice[];
}

const sampleTraceOnPage = async (page: Page, traceJson: string): Promise<StepReport[]> => {
  await page.setContent(makePage(traceJson));
  await page.evaluate(() => {
    const cv = (window as unknown as { CourseVisualization?: { scan(): void } }).CourseVisualization;
    cv?.scan();
  });
  await page.waitForSelector('.cv-player svg');

  return page.evaluate(() => {
    const host = document.querySelector('.course-visualization') as HTMLElement & {
      cvPlayer: {
        m: { steps: unknown[] };
        svg: SVGSVGElement;
        inspect(step: number, progress: number): void;
      };
    };
    const p = host.cvPlayer;
    const stepCount = p.m.steps.length;
    const reports: StepReport[] = [];

    const readSlice = (
      svg: SVGSVGElement,
      targets: SVGElement[],
      label: string,
      t: number
    ): TimeSlice => {
      svg.pauseAnimations();
      svg.setCurrentTime(t);
      const rootInv = svg.getCTM()?.inverse() ?? null;
      const samples: ElementSample[] = targets.map(el => {
        const tag = el.tagName.toLowerCase();
        const isText = tag === 'text' || tag === 'tspan' || el.querySelector('text, tspan') !== null;
        const g = el as unknown as SVGGraphicsElement;
        let ctm: [number, number, number, number, number, number] | null = null;
        if (rootInv && typeof g.getCTM === 'function') {
          const m = g.getCTM();
          if (m) {
            const rel = rootInv.multiply(m);
            ctm = [rel.a, rel.b, rel.c, rel.d, rel.e, rel.f];
          }
        }
        let bbox: [number, number, number, number] | null = null;
        if (!isText && typeof g.getBBox === 'function') {
          try {
            const b = g.getBBox();
            bbox = [b.x, b.y, b.width, b.height];
          } catch {
            bbox = null;
          }
        }
        const cs = getComputedStyle(el);
        const opacity = Number.parseFloat(cs.opacity);
        const hasDash = el.hasAttribute('data-grow') || el.hasAttribute('data-follow');
        const dashOffset = hasDash ? Number.parseFloat(cs.strokeDashoffset) : null;
        return { tag, ctm, bbox, opacity, dashOffset, isText };
      });
      return { label, t, samples };
    };

    for (let step = 0; step < stepCount; step++) {
      // inspect(step, 0) renders the animated scene at t = 0 and pauses it.
      p.inspect(step, 0);
      const svg = p.svg;
      const smilNodes = Array.from(
        svg.querySelectorAll('animate, animateTransform, animateMotion, set')
      ) as SVGAnimationElement[];
      if (smilNodes.length === 0) continue;

      const timings: SmilTiming[] = [];
      const targetSet = new Set<SVGElement>();
      const sampleTimes = new Map<string, number>();
      sampleTimes.set('t=0', 0);

      let maxEnd = 0;
      for (const anim of smilNodes) {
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
        timings.push({
          tag: anim.tagName.toLowerCase(),
          attr: anim.getAttribute('attributeName'),
          begin,
          dur,
        });
        if (anim.parentElement instanceof SVGElement) {
          targetSet.add(anim.parentElement);
        }
        const candidates = [
          Math.max(0, begin - 0.05),
          begin + dur / 2,
          begin + dur + 0.05,
        ];
        for (const rawT of candidates) {
          const t = Math.round(rawT * 1000) / 1000;
          sampleTimes.set(`t=${t.toFixed(3)}`, t);
        }
        if (begin + dur > maxEnd) maxEnd = begin + dur;
      }

      const targets = Array.from(targetSet);
      const ordered = Array.from(sampleTimes.entries()).sort((a, b) => a[1] - b[1]);
      const slices: TimeSlice[] = [];
      for (const [label, t] of ordered) {
        slices.push(readSlice(svg, targets, label, t));
      }
      // Seek to end, then reverse-seek back to 0 to verify reverse seek parity.
      svg.setCurrentTime(maxEnd + 0.1);
      slices.push(readSlice(svg, targets, 'reverse-seek-0', 0));

      reports.push({ step, timings, slices });
    }
    return reports;
  });
};

const HAS_WEBKIT = existsSync(webkit.executablePath()) || Boolean(process.env.REQUIRE_WEBKIT);

let chromiumBrowser: Browser | undefined;
let webkitBrowser: Browser | undefined;
let chromiumPage: Page;
let webkitPage: Page;

before(async () => {
  if (!HAS_WEBKIT) return;
  chromiumBrowser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  webkitBrowser = await webkit.launch();
  [chromiumPage, webkitPage] = await Promise.all([
    chromiumBrowser.newPage({ viewport: { width: 1100, height: 900 } }),
    webkitBrowser.newPage({ viewport: { width: 1100, height: 900 } }),
  ]);
});

after(async () => {
  await Promise.all([chromiumBrowser?.close(), webkitBrowser?.close()]);
});

const traces = collectTraces();

for (const { name, json } of traces) {
  test(`Chromium vs WebKit SMIL parity: ${name}`, { skip: !HAS_WEBKIT && 'WebKit browser not installed' }, async () => {
    const [crSteps, wkSteps] = await Promise.all([
      sampleTraceOnPage(chromiumPage, json),
      sampleTraceOnPage(webkitPage, json),
    ]);

    assert.equal(crSteps.length, wkSteps.length, `${name}: animated step count mismatch`);

    const failures: string[] = [];

    for (let si = 0; si < crSteps.length; si++) {
      const cr = crSteps[si]!;
      const wk = wkSteps[si]!;
      assert.equal(cr.step, wk.step);
      assert.equal(
        cr.timings.length,
        wk.timings.length,
        `${name} step ${cr.step}: SMIL element count mismatch`
      );

      // Collect discrete <set> begin boundaries so we skip |t - begin| < 1e-3
      // where WebIDL 32-bit float rounding in setCurrentTime(float) diverges.
      const setBegins: number[] = [];
      for (let ti = 0; ti < cr.timings.length; ti++) {
        const ct = cr.timings[ti]!;
        const wt = wk.timings[ti]!;
        if (Math.abs(ct.begin - wt.begin) > 1e-3 || Math.abs(ct.dur - wt.dur) > 1e-3) {
          failures.push(
            `${name} step ${cr.step} smil[${ti}] (${ct.tag}): timing cr=(${ct.begin},${ct.dur}) wk=(${wt.begin},${wt.dur})`
          );
        }
        if (ct.tag === 'set') setBegins.push(ct.begin);
      }

      assert.equal(cr.slices.length, wk.slices.length);
      for (let li = 0; li < cr.slices.length; li++) {
        const cs = cr.slices[li]!;
        const ws = wk.slices[li]!;
        const nearDiscreteSet = setBegins.some(b => Math.abs(cs.t - b) < 1e-3);

        for (let ei = 0; ei < cs.samples.length; ei++) {
          const ce = cs.samples[ei]!;
          const we = ws.samples[ei]!;

          if (ce.ctm && we.ctm) {
            const scaleDiff = Math.max(
              Math.abs(ce.ctm[0] - we.ctm[0]),
              Math.abs(ce.ctm[1] - we.ctm[1]),
              Math.abs(ce.ctm[2] - we.ctm[2]),
              Math.abs(ce.ctm[3] - we.ctm[3])
            );
            const transDiff = Math.max(
              Math.abs(ce.ctm[4] - we.ctm[4]),
              Math.abs(ce.ctm[5] - we.ctm[5])
            );
            if (scaleDiff > 0.02) {
              failures.push(
                `${name} step ${cr.step} ${cs.label} el[${ei}] <${ce.tag}>: CTM scale/rot diff ${scaleDiff.toFixed(4)}`
              );
            }
            if (transDiff > 0.5) {
              failures.push(
                `${name} step ${cr.step} ${cs.label} el[${ei}] <${ce.tag}>: CTM trans diff ${transDiff.toFixed(2)}u`
              );
            }
          }

          if (!ce.isText && ce.bbox && we.bbox) {
            const bboxDiff = Math.max(
              Math.abs(ce.bbox[0] - we.bbox[0]),
              Math.abs(ce.bbox[1] - we.bbox[1]),
              Math.abs(ce.bbox[2] - we.bbox[2]),
              Math.abs(ce.bbox[3] - we.bbox[3])
            );
            if (bboxDiff > 0.5) {
              failures.push(
                `${name} step ${cr.step} ${cs.label} el[${ei}] <${ce.tag}>: bbox diff ${bboxDiff.toFixed(2)}u`
              );
            }
          }

          if (ce.dashOffset !== null && we.dashOffset !== null) {
            const dashDiff = Math.abs(ce.dashOffset - we.dashOffset);
            if (dashDiff > 0.5) {
              failures.push(
                `${name} step ${cr.step} ${cs.label} el[${ei}] <${ce.tag}>: stroke-dashoffset diff ${dashDiff.toFixed(2)}u`
              );
            }
          }

          if (!nearDiscreteSet) {
            const opDiff = Math.abs(ce.opacity - we.opacity);
            if (opDiff > 0.05) {
              failures.push(
                `${name} step ${cr.step} ${cs.label} el[${ei}] <${ce.tag}>: opacity diff ${opDiff.toFixed(3)} (cr=${ce.opacity}, wk=${we.opacity})`
              );
            }
          }
        }
      }
    }

    assert.equal(failures.length, 0, failures.slice(0, 10).join('\n'));
  });
}
