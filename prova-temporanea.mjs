/* eslint-disable */
// Temporary: measures, on GitHub's own machine, what could put the legend over the title.
import { execSync, spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const sh = (command) => {
  try {
    return execSync(command, { encoding: 'utf8' }).trim();
  } catch (error) {
    return String(error.message).split('\n')[0];
  }
};
for (const name of ['monospace', 'ui-monospace', 'sans-serif', 'system-ui', 'Consolas', 'Menlo'])
  console.log('CARATTERE', name, '->', sh(`fc-match "${name}"`));
console.log('PROCESSORE', sh('nproc'), sh("grep -m1 'model name' /proc/cpuinfo"));
const server = spawn('node', ['scripts/serve.js', 'dist-demo/site-pages', '4173'], { stdio: 'ignore' });
await new Promise((done) => setTimeout(done, 1500));
const b = await chromium.launch();
const measure = () =>
  new Promise((done) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const ink = (e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const r = [...range.getClientRects()].filter((x) => x.width && x.height);
            return [Math.round(Math.min(...r.map((x) => x.top))), Math.round(Math.max(...r.map((x) => x.bottom)))];
          };
          const box = (s) => {
            const r = document.querySelector(s).getBoundingClientRect();
            return [Math.round(r.top), Math.round(r.bottom)];
          };
          const cur = document.querySelector('[data-title] .roll__cur');
          const tip = document.querySelector('[data-tip]').getBoundingClientRect();
          const t = ink(cur);
          done({
            sopra: tip.top < t[1] - 0.5 && tip.bottom > t[0] + 0.5,
            titolo: t,
            riquadro: box('[data-tip]'),
            luogo: box('[data-meta]'),
            dati: box('[data-readout]'),
            tasti: box('.keys'),
            entrata:
              cur
                .getAnimations()
                .map((a) => `${a.playState}${a.pending ? '/attesa' : ''}/${a.currentTime}`)
                .join() || '-',
            mancano:
              [...document.fonts]
                .filter((f) => f.status !== 'loaded')
                .map((f) => `${f.family} ${f.weight} ${f.status}`)
                .join('; ') || '-',
          });
        }),
      ),
    ),
  );
const open = async (hold, lang, id) => {
  const c = await b.newContext({ viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  await c.route('https://www.andreacastagna.info/**', (r) => r.fulfill({ status: 200, body: '' }));
  let go;
  const held = new Promise((r) => {
    go = r;
  });
  if (hold)
    await c.route(
      (u) => u.pathname.includes(hold),
      async (r) => {
        await held;
        await r.continue().catch(() => {});
      },
    );
  const p = await c.newPage();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`http://127.0.0.1:4173/${lang}?${id}#foto=${id}`, { waitUntil: hold ? 'commit' : 'load' });
  await p.waitForFunction(() => document.querySelector('[data-reel] > li.is-sharp') && document.querySelector('.has-help'));
  await p.setViewportSize({ width: 320, height: 568 });
  const seen = await p.evaluate(measure);
  go();
  await c.close();
  return seen;
};
for (const hold of [
  '',
  'ibm-plex-mono-latin-400',
  'ibm-plex-mono-latin-500',
  'space-grotesk-latin-300',
  'space-grotesk-latin-500',
  'woff2',
])
  for (const [lang, id] of [
    ['', 'cresta-panoramica'],
    ['en/', 'lago-verticale'],
  ]) {
    const s = await open(hold, lang, id);
    console.log('MISURA in ritardo:', hold || 'nulla', '|', lang || 'it/', id, '|', s.sopra ? 'SOVRAPPOSTI' : 'a posto', JSON.stringify(s));
  }
// and with nothing held back, many times, four at once: does it happen by itself, and in what state?
let n = 0;
const found = [];
const late = {};
const until = Date.now() + 90000;
await Promise.all(
  Array.from({ length: 4 }, async (_, w) => {
    while (Date.now() < until) {
      const s = await open('', w % 2 ? 'en/' : '', n % 2 ? 'lago-verticale' : 'cresta-panoramica');
      n += 1;
      late[`${s.mancano} | ${s.entrata}`] = (late[`${s.mancano} | ${s.entrata}`] ?? 0) + 1;
      if (s.sopra) found.push(s);
    }
  }),
);
console.log('DA SOLO', n, 'prove,', found.length, 'sovrapposti', JSON.stringify(found.slice(0, 3)));
console.log('STATI', JSON.stringify(late));
await b.close();
server.kill();
