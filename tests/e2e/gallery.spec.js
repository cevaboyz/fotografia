import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { OVH_URL, PAGES_URL } from '../../playwright.config.js';

const { site } = JSON.parse(readFileSync(new URL('../../gallery.config.json', import.meta.url), 'utf8'));

// The pages name the icon of the personal site, and a browser asks for it again whenever the address of the page
// changes. The tests must not depend on that site being reachable: here it gets an empty picture for an answer.
test.beforeEach(async ({ context }) => {
  await context.route(`${site.origin}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }),
  );
});

/** Fails the test on any console error, page error or CSP violation. */
function watchForErrors(page) {
  const problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  return problems;
}

const frames = (page) => page.locator('[data-reel] > li:not([hidden])');
const title = (page) => page.locator('[data-title] .roll__cur');
const place = (page) => page.locator('[data-meta] .roll__cur');
const counter = (page) => page.locator('[data-count-now] .roll__cur');
const total = (page) => page.locator('[data-count-total]');
const panel = (page) => page.locator('[data-panel]');
const sheet = (page) => page.locator('[data-sheet]');
const cells = (page) => page.locator('[data-strip] > li');
const key = (page, name) => page.locator(`.keys [data-${name}]`);

/** The photograph in view: the frame the reel is resting on. */
const frameInView = (page) =>
  page.evaluate(() => {
    const reel = document.querySelector('[data-reel]');
    const shown = [...reel.children].filter((frame) => !frame.hidden);
    const index = Math.round(reel.scrollTop / reel.getBoundingClientRect().height);
    const frame = shown[index];
    const box = frame.querySelector('.photo').getBoundingClientRect();
    return {
      index,
      offset: Math.abs(reel.scrollTop - index * reel.getBoundingClientRect().height),
      sharp: frame.classList.contains('is-sharp'),
      photo: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
    };
  });

/** Waits until the page has stopped on a photograph and shows it sharp. */
async function ready(page, count = 5) {
  await expect(frames(page)).toHaveCount(count);
  await expect(page.locator('body')).not.toHaveClass(/is-booting/);
  await expect.poll(async () => (await frameInView(page)).sharp).toBe(true);
}

// The same behaviour must hold for the self-contained copy and for the cross-origin skeleton.
for (const [name, url] of [
  ['pages copy (same origin)', PAGES_URL],
  ['ovh skeleton (cross origin)', OVH_URL],
]) {
  test.describe(name, () => {
    test('opens on the first photograph, sharp, with its data and no errors', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await ready(page);
      await expect(title(page)).toHaveText('Alba in quota');
      await expect(place(page)).toHaveText('Valle di prova, 12\u00a0ottobre\u00a02026');
      await expect(counter(page)).toHaveText('01');
      await expect(total(page)).toHaveText('05');
      await expect(page.locator('[data-readout]')).toContainText('23\u00a0mm');
      await expect(page.locator('[data-readout]')).toContainText('f/8');
      await expect(page.locator('[data-readout]')).toContainText('1/250\u00a0s');
      await expect(page.locator('[data-readout]')).toContainText('ISO\u00a0125');
      // The first image really decoded (not just an <img> element in the DOM).
      const first = frames(page).first().locator('img');
      expect(await first.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await expect(first).toHaveAttribute('alt', 'Immagine di prova: alba in quota');
      // A visitor who has not moved keeps a clean address.
      await expect(page).toHaveURL(url);
      expect(problems).toEqual([]);
    });

    test('moves one photograph per key press, and the address follows the photograph', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await ready(page);
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await expect(counter(page)).toHaveText('02');
      await expect(title(page)).toHaveText('Bosco quadrato');
      await expect(page).toHaveURL(/#foto=bosco-quadrato$/);
      await page.keyboard.press('End');
      await expect(counter(page)).toHaveText('05');
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      await page.keyboard.press('ArrowDown'); // nothing after the last one
      await page.keyboard.press('Home');
      await expect(counter(page)).toHaveText('01');
      await expect(title(page)).toHaveText('Alba in quota');
      await expect(page).toHaveURL(/#foto=alba-in-quota$/);
      await expect.poll(async () => (await frameInView(page)).offset).toBeLessThan(1);
      // Moving through the series adds nothing to the history: Back leaves the gallery in one step.
      expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2);
      expect(problems).toEqual([]);
    });

    test('the data panel shows shooting data, the caption as plain text and the themes', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await ready(page);
      await key(page, 'toggle-panel').click();
      await expect(panel(page)).toBeVisible();
      await expect(panel(page).locator('[data-p-title]')).toHaveText('Alba in quota');
      await expect(panel(page).locator('[data-p-where]')).toHaveText('Valle di prova, 12\u00a0ottobre\u00a02026, ore\u00a007:41');
      await expect(panel(page).locator('[data-p-grid]')).toContainText('23 mm');
      await expect(panel(page).locator('[data-p-grid]')).toContainText('f/8');
      await expect(panel(page).locator('[data-p-grid]')).toContainText('1/250 s');
      await expect(panel(page).locator('[data-p-grid]')).toContainText('125');
      await expect(panel(page).locator('[data-p-gear]')).toHaveText(
        'Fujifilm X-T50, XF16-50mmF2.8-4.8 R LM WR. Equivale a 35\u00a0mm su pieno formato. Simulazione pellicola Classic Chrome.',
      );
      // Markup in a caption is shown as text, never interpreted.
      await expect(panel(page).locator('[data-p-caption]')).toHaveText('Didascalia di prova con <b>caratteri</b> speciali & "virgolette".');
      expect(await panel(page).locator('[data-p-caption] b').count()).toBe(0);
      await expect(panel(page).locator('[data-p-tags] button')).toHaveText(['montagna', 'alba']);
      // The histogram is read from the pixels: across origins that needs the image host to allow it (CORS).
      await expect(panel(page).locator('[data-p-histo]')).toBeVisible();
      await expect(panel(page).locator('[data-p-optics]')).toBeVisible();
      // The photograph stays whole and clear of the panel.
      const view = await frameInView(page);
      const box = await panel(page).boundingBox();
      const beside = box.x >= view.photo.right - 1; // a column beside the photograph on wide screens
      expect(beside || box.y >= view.photo.bottom - 1).toBe(true);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeHidden();
      expect(problems).toEqual([]);
    });

    test('contact sheet: themes filter the series, a chosen frame opens in the finder, Back closes the sheet', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await ready(page);
      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      await expect(cells(page)).toHaveCount(5);
      await expect(page.locator('[data-stats]')).toHaveText(
        '5 fotogrammi in 1 luogo, dal 5\u00a0novembre\u00a02023 al 12\u00a0ottobre\u00a02026. Scegli un fotogramma per guardarlo nel mirino.',
      );
      await expect(page.locator('[data-tags] button').first()).toHaveText('tutti5');

      await page.locator('[data-tags] button[data-tag="montagna"]').click();
      await expect(page.locator('[data-tags] button[data-tag="montagna"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-strip] > li:not(.is-dim)')).toHaveCount(3);
      await expect(page.locator('[data-stats]')).toHaveText(
        '3 fotogrammi su 5 per il tema «montagna». Gli altri restano spenti: sceglierne uno toglie il filtro.',
      );
      await page.locator('[data-strip] > li:not(.is-dim) button').nth(1).click();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect(counter(page)).toHaveText('02');
      await expect(total(page)).toHaveText('03');
      await expect(page.locator('[data-filter-clear]')).toHaveText('montagna');
      await expect(page).toHaveURL(/#foto=cresta-panoramica$/);

      // The chip clears the theme and keeps the photograph.
      await page.locator('[data-filter-clear]').click();
      await expect(total(page)).toHaveText('05');
      await expect(title(page)).toHaveText('Cresta panoramica');

      // Back closes the sheet instead of leaving the gallery.
      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      await page.goBack();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect(page).toHaveURL(/#foto=cresta-panoramica$/);
      // Closed from its own key, the sheet takes its history entry away with it.
      await key(page, 'open-sheet').click();
      await page.locator('[data-close-sheet]').click();
      await expect(sheet(page)).toBeHidden();
      await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
      expect(problems).toEqual([]);
    });

    test('a direct link opens the right photograph, and a stale one falls back to the first', async ({ page }) => {
      await page.goto(`${url}#foto=lago-verticale`);
      await ready(page);
      await expect(title(page)).toHaveText('Lago verticale');
      await expect(counter(page)).toHaveText('03');
      await expect(page.locator('[data-live]')).toHaveText('Fotografia 3 di 5: Lago verticale');
      await expect.poll(async () => (await frameInView(page)).index).toBe(2);
      await expect(page).toHaveURL(/#foto=lago-verticale$/);

      // The address changes under the page (a pasted link): the finder follows.
      await page.evaluate(() => {
        location.hash = '#foto=nebbia-a-valle';
      });
      await expect(title(page)).toHaveText('Nebbia a valle');
      await expect(counter(page)).toHaveText('05');

      await page.goto(`${url}#foto=non-esiste`);
      await page.reload();
      await ready(page);
      await expect(title(page)).toHaveText('Alba in quota');
      await expect(page).toHaveURL(url);
    });

    test('the finder is dark at any hour; the contact sheet follows the day and night of the site and remembers it', async ({ page }) => {
      await page.addInitScript(() => {
        if (!sessionStorage.getItem('seeded')) {
          localStorage.setItem('theme-override', JSON.stringify({ mode: 'light', until: Date.now() + 3600000 }));
          sessionStorage.setItem('seeded', '1');
        }
      });
      await page.goto(url);
      await ready(page);
      const html = page.locator('html');
      await expect(html).not.toHaveClass(/\bdark\b/);
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(6, 9, 20)');
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#060914');

      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      expect(await sheet(page).evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(243, 240, 231)');
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f3f0e7');
      await expect(page.locator('[data-theme]')).toHaveText('camera oscura');

      await page.locator('[data-theme]').click();
      await expect(html).toHaveClass(/\bdark\b/);
      await expect(page.locator('[data-theme]')).toHaveText('tavolo luminoso');
      expect(await sheet(page).evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(6, 9, 20)');
      await page.reload();
      await ready(page);
      await expect(html).toHaveClass(/\bdark\b/);
      await expect(html).toHaveAttribute('data-theme-source', 'manual');
    });

    test('english page: english labels and dates, italian texts where a photograph has no english', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await ready(page);
      await key(page, 'open-sheet').click();
      await page.locator('.sheet__foot a[hreflang="en"]').click();
      await expect(page).toHaveURL(`${url}en/`);
      await ready(page);
      await expect(page.locator('h1')).toHaveText('Photography');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(key(page, 'open-sheet')).toHaveText('contact sheet');
      await expect(title(page)).toHaveText('Sunrise up high');
      await expect(place(page)).toHaveText('Valle di prova, 12\u00a0October\u00a02026');
      await key(page, 'toggle-panel').click();
      await expect(panel(page).locator('[data-p-gear]')).toContainText(
        'Equivalent to 35\u00a0mm on full frame. Classic Chrome film simulation.',
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await expect(title(page)).toHaveText('Bosco quadrato'); // no english title: italian shown
      await expect(page.locator('[data-live]')).toHaveText('Photograph 2 of 5: Bosco quadrato');
      await key(page, 'open-sheet').click();
      await expect(page.locator('[data-stats]')).toHaveText(
        '5 frames in 1 place, from 5\u00a0November\u00a02023 to 12\u00a0October\u00a02026. Choose a frame to see it in the viewfinder.',
      );
      await expect(page.locator('.sheet__foot a[hreflang="it"]')).toHaveAttribute('href', '../');
      expect(problems).toEqual([]);
    });

    for (const theme of ['dark', 'light']) {
      test(`has no accessibility violations (${theme})`, async ({ page }) => {
        // Colours are measured at rest, not halfway through a fade.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript((mode) => {
          localStorage.setItem('theme-override', JSON.stringify({ mode, until: Date.now() + 3600000 }));
        }, theme);
        await page.goto(url);
        await ready(page);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await key(page, 'toggle-panel').click();
        await expect(panel(page)).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await page.keyboard.press('Escape');
        await key(page, 'open-sheet').click();
        await expect(sheet(page)).toBeVisible();
        await expect(cells(page).last().locator('img')).toHaveJSProperty('complete', true);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  });
}

test.describe('layout and gestures', () => {
  /** A quick flick of the thumb, as real touch input (pointer events made in the page would not scroll). */
  async function flick(page, direction = 1) {
    const client = await page.context().newCDPSession(page);
    const { width, height } = page.viewportSize();
    const x = width / 2;
    const from = height * (direction > 0 ? 0.75 : 0.3);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
    for (let step = 1; step <= 6; step += 1) {
      await page.waitForTimeout(8);
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from - direction * 45 * step }] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('the instrument stands around the photograph, never over it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // measure where things end up, not a move in progress
    await page.goto(PAGES_URL);
    await ready(page);
    for (const press of [null, 'ArrowDown', 'ArrowDown', 'ArrowDown']) {
      if (press) {
        await page.locator('[data-reel]').focus();
        await page.keyboard.press(press);
        await expect.poll(async () => (await frameInView(page)).sharp).toBe(true);
      }
      const { photo } = await frameInView(page);
      const { width, height } = page.viewportSize();
      expect(photo.left).toBeGreaterThanOrEqual(0);
      expect(photo.top).toBeGreaterThanOrEqual(0);
      expect(photo.right).toBeLessThanOrEqual(width);
      expect(photo.bottom).toBeLessThanOrEqual(height);
      for (const selector of ['.hud__top .logo', '.counter', '[data-plate]', '[data-readout]', '.keys']) {
        const box = await page.locator(selector).boundingBox();
        const apart =
          box.x >= photo.right - 1 ||
          box.x + box.width <= photo.left + 1 ||
          box.y >= photo.bottom - 1 ||
          box.y + box.height <= photo.top + 1;
        expect(apart, `${selector} lies over the photograph`).toBe(true);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('controls are large enough for a finger', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch layout');
    await page.goto(PAGES_URL);
    await ready(page);
    for (const selector of ['.keys [data-open-sheet]', '.keys [data-toggle-clean]', '.keys [data-toggle-panel]']) {
      const box = await page.locator(selector).boundingBox();
      expect(box.height, selector).toBeGreaterThanOrEqual(44);
    }
    await key(page, 'toggle-panel').click();
    expect((await panel(page).locator('[data-toggle-panel]').boundingBox()).height).toBeGreaterThanOrEqual(44);
    await panel(page).locator('[data-toggle-panel]').click();
    await key(page, 'open-sheet').click();
    await expect(sheet(page)).toBeVisible();
    for (const selector of ['[data-theme]', '[data-close-sheet]', '[data-tags] button >> nth=0', '.sheet__foot a >> nth=0']) {
      const box = await page.locator(selector).boundingBox();
      expect(box.height, selector).toBeGreaterThanOrEqual(44);
    }
  });

  test('a flick of the thumb moves one photograph, and a tap leaves the photograph alone on the screen', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch gestures');
    await page.goto(PAGES_URL);
    await ready(page);
    await flick(page, 1);
    await expect(counter(page)).toHaveText('02');
    await expect(title(page)).toHaveText('Bosco quadrato');
    await expect.poll(async () => (await frameInView(page)).offset).toBeLessThan(1);
    await flick(page, -1);
    await expect(counter(page)).toHaveText('01');
    await expect.poll(async () => (await frameInView(page)).offset).toBeLessThan(1);

    // A tap on the photograph puts the instrument away; another tap brings it back.
    const { photo } = await frameInView(page);
    await page.touchscreen.tap((photo.left + photo.right) / 2, (photo.top + photo.bottom) / 2);
    await expect(page.locator('[data-finder]')).toHaveClass(/is-clean/);
    await expect(page.locator('.keys')).toBeHidden();
    await page.touchscreen.tap(20, 20);
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);
    await expect(page.locator('.keys')).toBeVisible();
  });

  test('with reduced motion the data panel still leaves the photograph whole', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGES_URL);
    await ready(page);
    await key(page, 'toggle-panel').click();
    await expect(panel(page)).toBeVisible();
    const { photo } = await frameInView(page);
    const box = await panel(page).boundingBox();
    const bar = await page.locator('.hud__top').boundingBox();
    expect(photo.top).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    expect(box.x >= photo.right - 1 || box.y >= photo.bottom - 1).toBe(true);
  });

  test('the keyboard reaches everything and focus is never lost', async ({ page }) => {
    await page.goto(PAGES_URL);
    await ready(page);
    await page.locator('[data-reel]').focus();
    await page.keyboard.press('p');
    await expect(sheet(page)).toBeVisible();
    // Keyboard and screen readers land on the frame the visitor came from.
    await expect(cells(page).first().locator('button')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-reel]')).toBeFocused();
    await page.keyboard.press('f');
    await expect(page.locator('[data-finder]')).toHaveClass(/is-clean/);
    await expect(page.locator('[data-live]')).toHaveText('Solo la fotografia. Esc, un clic o un tocco riportano il mirino.');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);
    await page.keyboard.press('d');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('d');
    await expect(panel(page)).toBeHidden();
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  });
});

test.describe('failure modes', () => {
  test('shows a message and a working retry when the manifest is unreachable', async ({ page }) => {
    let fail = true;
    await page.route('**/manifest.json', (route) => (fail ? route.abort() : route.continue()));
    await page.goto(OVH_URL);
    await expect(title(page)).toHaveText('Le fotografie non si caricano');
    await expect(place(page)).toHaveText('Controlla la connessione e riprova.');
    await expect(page.locator('.keys')).toBeHidden();
    fail = false;
    await page.locator('[data-retry]').click();
    await ready(page);
    await expect(title(page)).toHaveText('Alba in quota');
  });

  test('shows the empty state for a manifest without photos', async ({ page }) => {
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, count: 0, photos: [] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.goto(OVH_URL);
    await expect(title(page)).toHaveText('Nessuna fotografia pubblicata per ora.');
    await expect(page.locator('[data-retry]')).toBeHidden();
  });

  test('a photograph whose file does not arrive says so and can be asked for again', async ({ page }) => {
    let fail = true;
    await page.route(/\/media\/alba-in-quota\//, (route) => (fail ? route.abort() : route.continue()));
    await page.goto(PAGES_URL);
    await expect(frames(page)).toHaveCount(5);
    const notice = frames(page).first().locator('.photo__missing');
    await expect(notice).toBeVisible({ timeout: 15000 });
    await expect(notice.locator('p')).toHaveText('La fotografia non è arrivata');
    await expect(page.locator('[data-live]')).toHaveText('Fotografia 1 di 5: Alba in quota. La fotografia non è arrivata: riprova.');
    fail = false;
    await notice.locator('button').click();
    await expect(notice).toBeHidden({ timeout: 15000 });
    await expect.poll(async () => (await frameInView(page)).sharp).toBe(true);
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/); // the key is not the photograph
  });

  test('a hostile manifest cannot inject markup, scripts or foreign image hosts', async ({ page }) => {
    const problems = watchForErrors(page);
    const good = await (await page.request.get(`${PAGES_URL}manifest.json`)).json();
    const evil = structuredClone(good.photos[0]);
    evil.id = 'evil';
    evil.title = { it: '<img src=x onerror="window.__pwned=1">' };
    evil.alt = { it: '"><script>window.__pwned=1</script>' };
    evil.caption = { it: '<script>window.__pwned=1</script>' };
    evil.lqip = 'data:image/webp;base64,AAAA");background:url(https://evil.example/x.png';
    evil.exif = { camera: '<script>window.__pwned=1</script>' };
    evil.tags = ['<b>tag</b>', 'constructor'];
    const foreign = structuredClone(good.photos[1]);
    foreign.id = 'foreign';
    for (const list of Object.values(foreign.sources)) for (const item of list) item.src = 'https://evil.example/track.webp';
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route('**/manifest.json', (route) =>
      route.fulfill({
        json: { schema: 1, photos: [evil, { id: '../bad id' }, foreign, good.photos[2]] },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await page.goto(OVH_URL);
    await ready(page, 2); // the malformed entry and the one on a foreign host are dropped
    await expect(title(page)).toHaveText('<img src=x onerror="window.__pwned=1">');
    await key(page, 'toggle-panel').click();
    await expect(panel(page).locator('[data-p-caption]')).toHaveText('<script>window.__pwned=1</script>');
    await expect(panel(page).locator('[data-p-tags] button')).toHaveText(['<b>tag</b>', 'constructor']);
    await page.keyboard.press('Escape');
    await key(page, 'open-sheet').click();
    await expect(cells(page)).toHaveCount(2);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    expect(
      await frames(page)
        .first()
        .locator('.photo')
        .evaluate((node) => node.style.backgroundImage),
    ).toBe('');
    expect(requests.filter((u) => u.includes('evil.example'))).toEqual([]);
    expect(problems).toEqual([]);

    // A manifest whose only photograph points at another host is an empty gallery, not a request to that host.
    await page.unroute('**/manifest.json');
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, photos: [foreign] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.goto(OVH_URL);
    await expect(title(page)).toHaveText('Nessuna fotografia pubblicata per ora.');
    expect(requests.filter((u) => u.includes('evil.example'))).toEqual([]);
  });

  test('the page declares a strict content security policy', async ({ page }) => {
    await page.goto(OVH_URL);
    const csp = await page.locator('meta[http-equiv="content-security-policy"]').getAttribute('content');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    // An injected inline script must be blocked by the policy.
    const blocked = await page.evaluate(
      () =>
        new Promise((resolve) => {
          document.addEventListener('securitypolicyviolation', (event) => resolve(event.violatedDirective), { once: true });
          const script = document.createElement('script');
          script.textContent = 'window.__inline = 1';
          document.head.append(script);
          setTimeout(() => resolve(window.__inline ? 'executed' : 'none'), 1000);
        }),
    );
    expect(blocked).toMatch(/^script-src/);
  });
});
