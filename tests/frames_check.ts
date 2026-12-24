import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { trace } from '../src/node/tracing.ts';
const read = (n: string) => readFileSync(new URL(`../player/${n}`, import.meta.url), 'utf8');
const t = trace(`int half(int v) {
    int h = v / 2;
    int u;
    return h;
}
int outer(int k) {
    int r = half(k);
    return r;
}
int main() {
    int z = outer(8);
}`);
const old = execFileSync('git', ['show', '60408e3:player/player.js'], { encoding: 'utf8', maxBuffer: 1e8 });
const html = (js: string) => `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8"><style>${read('player.css')}</style>
<div class="course-visualization"><script type="application/json">${JSON.stringify(t).replace(/</g, '\\u003c')}</script></div><script>${js}</script>`;
const at = (kind: string) => t.steps.findIndex(s => s.op?.kind === kind && (s.op as any).frame === 'half#1');
const FPS = 12.5;
const b = await chromium.launch();
for (const [name, js] of [['after', read('player.js')], ['before', old]] as const) {
  const page = await b.newPage({ viewport: { width: 1000, height: 620 }, deviceScaleFactor: 1.5 });
  await page.clock.install();
  await page.setContent(html(js));
  await page.waitForSelector('.cv-player svg');
  for (const kind of ['call', 'enter', 'return']) {
    const step = at(kind);
    const inspect = (x: number | null) => page.evaluate(([s, x]) => {
      const p = (document.querySelector('.course-visualization') as any).cvPlayer;
      p.inspect(s, x);
      return p.duration as number;
    }, [step, x] as const);
    const seconds = await inspect(0);
    console.log(`DURATION ${name} ${kind} ${step} ${seconds}`);
    for (let i = 0; i / FPS <= seconds; i++) {
      await inspect(i / FPS);
      const data = (await page.screenshot({ type: 'jpeg', quality: 80, clip: { x: 340, y: 60, width: 640, height: 270 } })).toString('base64');
      for (let k = 0; k < data.length; k += 4000) console.log(`FRAME ${name}-${kind}-${String(i).padStart(3, '0')} ${data.slice(k, k + 4000)}`);
    }
  }
}
await b.close();
