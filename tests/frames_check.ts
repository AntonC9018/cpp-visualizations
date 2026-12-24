import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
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
const html = (theme: string) => `<!doctype html><html lang="en" data-theme="${theme}"><meta charset="utf-8"><style>${read('player.css')}</style>
<div class="course-visualization"><script type="application/json">${JSON.stringify(t).replace(/</g, '\\u003c')}</script></div><script>${read('player.js')}</script>`;
mkdirSync('frames', { recursive: true });
const at = (kind: string, frame: string) => t.steps.findIndex(s => s.op?.kind === kind && (s.op as any).frame === frame);
const shots: Array<[string, number, number | null]> = [
  ...[0, 0.25, 0.5, 0.8].map(x => ['call', at('call', 'half#1'), x] as [string, number, number]),
  ...[0.3, 0.7, 1.2].map(x => ['enter', at('enter', 'half#1'), x] as [string, number, number]),
  ['entered', at('enter', 'half#1'), null],
  ...[0.5, 1.45, 1.65, 1.85, 2.4].map(x => ['return', at('return', 'half#1'), x] as [string, number, number]),
];
for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]] as const) {
  const b = await engine.launch();
  for (const theme of ['dark', 'light']) {
    const page = await b.newPage({ viewport: { width: 1000, height: 620 } });
    await page.clock.install();
    await page.setContent(html(theme));
    await page.waitForSelector('.cv-player svg');
    let i = 0;
    for (const [label, step, sec] of shots) {
      await page.evaluate(([s, x]) => (document.querySelector('.course-visualization') as any).cvPlayer.inspect(s, x), [step, sec] as const);
      const file = `${name}-${theme}-${String(i++).padStart(2, '0')}-${label}-${sec ?? 'settled'}`;
      if (theme === 'light' && ![2, 7].includes(i)) continue;
      const data = (await page.screenshot({ type: 'jpeg', quality: 75 })).toString('base64');
      for (let k = 0; k < data.length; k += 4000) console.log(`FRAME ${file} ${data.slice(k, k + 4000)}`);
    }
  }
  await b.close();
}
