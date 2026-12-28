// Opens the published gallery in a real browser, the way a visitor does. scripts/smoke.js proves that the
// files are reachable; this proves that the page works with them: the contact sheet shows every photograph, the one
// that is chosen turns sharp, a key press moves on, and the console stays clean (a file the Content-Security-Policy
// refuses shows up there).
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

/** Waits for something to be true on the page. When the time is up, the error says in words what did not happen. */
async function until(page, missing, check) {
  try {
    await page.waitForFunction(check, null, { timeout: WAIT_MS });
  } catch (error) {
    throw error.name === 'TimeoutError' ? new Error(`dopo ${WAIT_MS / 1000} secondi ${missing}`) : error;
  }
}

/** Opens one page and checks it. Returns how many photographs it shows. */
async function visit(browser, url, { lang, own }) {
  // A phone: the layout most visitors get.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const problems = [];
  // How many photographs the page should show is read from the manifest this very page receives. Fetched apart,
  // the number could belong to another generation of the files: right after a deployment both are served for a while.
  let manifestSeen = null;
  page.on('response', (response) => {
    if (new URL(response.url()).pathname.endsWith('/manifest.json')) manifestSeen = response;
  });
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
    // The page has started, and the first photograph of the contact sheet has arrived. (Wider than one pixel: a file
    // that does not arrive gives way to a blank of that size.)
    await until(
      page,
      'i provini non mostrano la prima fotografia',
      () =>
        !document.body.classList.contains('is-booting') &&
        (document.querySelector('[data-strip] img')?.naturalWidth > 1 || document.querySelector('.is-failed')),
    );
    const seen = await page.evaluate(() => ({
      failed: Boolean(document.querySelector('.is-failed')),
      retry: document.querySelector('[data-retry]')?.hidden === false,
      lang: document.documentElement.lang,
      cells: document.querySelectorAll('[data-strip] > li').length,
      title: document.querySelector('[data-title]')?.textContent ?? '',
    }));
    if (seen.lang !== lang) throw new Error(`lingua della pagina: ${seen.lang}, attesa: ${lang}`);
    const list = manifestSeen?.ok() ? (await manifestSeen.json().catch(() => null))?.photos : null;
    const photos = Array.isArray(list) ? list.length : null;
    if (photos === 0) {
      // Nothing published yet: the page must say so, and without a key to try again (there is nothing to wait for).
      if (!seen.failed || seen.retry) throw new Error('il manifest non ha fotografie, ma la pagina non lo dice');
      if (problems.length) throw new Error(`errori nella console: ${problems.slice(0, 3).join(' | ')}`);
      return 0;
    }
    if (seen.failed) throw new Error(`la pagina dice che le fotografie non si caricano ("${seen.title}")`);
    if (photos == null) throw new Error('la pagina non ha ricevuto un manifest leggibile');
    if (seen.cells !== photos) throw new Error(`${seen.cells} fotografie nella pagina, ${photos} nel manifest`);
    // Chosen on the sheet, a photograph opens in the finder and turns sharp.
    await page.locator('[data-strip] > li button').first().click();
    await until(page, 'la fotografia scelta non è nitida', () => document.querySelector('[data-reel] > li.is-sharp img')?.naturalWidth > 0);
    if (photos > 1) {
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await until(
        page,
        'la freccia non ha portato alla seconda fotografia',
        () => document.querySelector('[data-count-now] .roll__cur')?.textContent === '02',
      );
    }
    if (problems.length) throw new Error(`errori nella console: ${problems.slice(0, 3).join(' | ')}`);
    return photos;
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
  // The self-contained copy next to the images: page and photographs on one origin.
  const photos = await attempt(`nel browser ${mediaBase}`, () => visit(browser, mediaBase, { lang: 'it', own }));
  if (process.env.CHECK_SITE === 'true') {
    // The skeleton on the personal site: the photographs come from another origin, under its own policy.
    await attempt(`nel browser ${siteUrl}`, () => visit(browser, siteUrl, { lang: 'it', own }));
    await attempt(`nel browser ${siteUrl}en/`, () => visit(browser, `${siteUrl}en/`, { lang: 'en', own }));
  }
  console.log(
    photos === 0 ? '\nNessuna foto pubblicata: la galleria lo dice, e funziona in un browser.' : '\nLa galleria funziona in un browser.',
  );
} catch (error) {
  console.error(`\nerrore  ${error.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
