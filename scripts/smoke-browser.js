// Opens the published gallery in a real browser, the way a visitor does. scripts/smoke.js proves that the
// files are reachable; this proves that the page works with them: photographs appear, the first one turns sharp,
// a key press moves on, and the console stays clean (a file the Content-Security-Policy refuses shows up there).
//   node scripts/smoke-browser.js
// MEDIA_BASE_URL / GITHUB_REPOSITORY select the image host (same rules as the build).
// CHECK_SITE=true also opens the page on the personal site, in both languages.
// SITE_URL overrides the address of that page (to try this script against a local build).
import { chromium } from '@playwright/test';
import { loadConfig, resolveMediaBaseUrl } from './lib/config.js';

const RETRIES = 6;
const WAIT_MS = 30000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A new deployment can take a minute to be served everywhere: retry before failing. */
async function attempt(label, check) {
  for (let i = 1; ; i += 1) {
    try {
      const result = await check();
      console.log(`ok      ${label}`);
      return result;
    } catch (error) {
      if (i >= RETRIES) throw new Error(`${label}: ${error.message}`);
      console.log(`riprovo ${label} (${error.message.split('\n')[0]})`);
      await sleep(10000 * i);
    }
  }
}

async function visit(browser, url, { lang, photos, own }) {
  // A phone: the layout most visitors get.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    // Only what belongs to the gallery counts: the page itself, its files and the images. The icon of the
    // personal site, which the page also names, is not this repository's to answer for.
    const from = message.location().url;
    if (from && !own.some((prefix) => from.startsWith(prefix))) return;
    problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: WAIT_MS });
    if (!response?.ok()) throw new Error(`HTTP ${response?.status()} per ${url}`);
    // The page has started and the photograph in view has arrived.
    await page.waitForFunction(
      () =>
        !document.body.classList.contains('is-booting') &&
        (document.querySelector('[data-reel] > li.is-sharp') || document.querySelector('.is-failed')),
      null,
      { timeout: WAIT_MS },
    );
    const seen = await page.evaluate(() => ({
      failed: Boolean(document.querySelector('.is-failed')),
      lang: document.documentElement.lang,
      frames: document.querySelectorAll('[data-reel] > li').length,
      decoded: document.querySelector('[data-reel] > li.is-sharp img')?.naturalWidth ?? 0,
      title: document.querySelector('[data-title]')?.textContent ?? '',
    }));
    if (seen.failed) throw new Error(`la pagina dice che le fotografie non si caricano ("${seen.title}")`);
    if (seen.lang !== lang) throw new Error(`lingua della pagina: ${seen.lang}, attesa: ${lang}`);
    if (seen.frames !== photos) throw new Error(`${seen.frames} fotografie nella pagina, ${photos} nel manifest`);
    if (!(seen.decoded > 0)) throw new Error('la prima fotografia non è stata decodificata');
    if (photos > 1) {
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(() => document.querySelector('[data-count-now] .roll__cur')?.textContent === '02', null, {
        timeout: WAIT_MS,
      });
    }
    if (problems.length) throw new Error(`errori nella console: ${problems.slice(0, 3).join(' | ')}`);
  } finally {
    await context.close();
  }
}

const config = await loadConfig();
const mediaBase = resolveMediaBaseUrl(config);
if (!mediaBase) {
  console.error('URL delle immagini sconosciuto: imposta MEDIA_BASE_URL o GITHUB_REPOSITORY.');
  process.exit(1);
}
const siteUrl = process.env.SITE_URL || `${config.site.origin}${config.site.path}`;

// PW_CHROMIUM_PATH lets a machine with its own Chromium skip the browser download, as in the tests.
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const own = [mediaBase, siteUrl];
try {
  const manifest = await (await fetch(new URL('manifest.json', mediaBase), { signal: AbortSignal.timeout(20000) })).json();
  const photos = manifest.photos.length;
  if (photos === 0) {
    console.log('avviso  nessuna foto pubblicata: niente da aprire');
  } else {
    // The self-contained copy next to the images: page and photographs on one origin.
    await attempt(`nel browser ${mediaBase}`, () => visit(browser, mediaBase, { lang: 'it', photos, own }));
    if (process.env.CHECK_SITE === 'true') {
      // The skeleton on the personal site: the photographs come from another origin, under its own policy.
      await attempt(`nel browser ${siteUrl}`, () => visit(browser, siteUrl, { lang: 'it', photos, own }));
      await attempt(`nel browser ${siteUrl}en/`, () => visit(browser, `${siteUrl}en/`, { lang: 'en', photos, own }));
    }
  }
  console.log('\nLa galleria funziona in un browser.');
} catch (error) {
  console.error(`\nerrore  ${error.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
