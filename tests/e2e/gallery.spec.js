import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { OVH_URL, PAGES_URL } from '../../playwright.config.js';
import { veil } from '../../scripts/lib/contact.js';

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
const helpKey = (page) => page.locator('[data-help]');
const legend = (page) => page.locator('[data-tip]');
const middle = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** A tap or a click at a point of the screen, whatever is there. */
const pressAt = (page, { x, y }, isMobile) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
const pressHelp = async (page, isMobile) => pressAt(page, await middle(helpKey(page)), isMobile);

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

/** Opens the gallery in the finder, on its first photograph: the plain address is the contact sheet. */
async function openFirst(page, url = PAGES_URL, { id = 'alba-in-quota', count = 5 } = {}) {
  await page.goto(`${url}#foto=${id}`);
  await ready(page, count);
}

/** Waits until the page has started and shows the contact sheet. */
async function onSheet(page, count = 5) {
  await expect(page.locator('body')).not.toHaveClass(/is-booting/);
  await expect(sheet(page)).toBeVisible();
  await expect(cells(page)).toHaveCount(count);
}

// The same behaviour must hold for the self-contained copy and for the cross-origin skeleton.
for (const [name, url] of [
  ['pages copy (same origin)', PAGES_URL],
  ['ovh skeleton (cross origin)', OVH_URL],
]) {
  test.describe(name, () => {
    test('opens on the contact sheet: every photograph at a glance, and nothing asked of the visitor', async ({ page }) => {
      const problems = watchForErrors(page);
      const files = [];
      page.on('request', (request) => files.push(request.url()));
      await page.goto(url);
      await onSheet(page);
      await expect(page.locator('[data-stats]')).toContainText('5 fotogrammi in 1 luogo');
      await expect(cells(page).first().locator('button')).toHaveAttribute('aria-label', '01 Alba in quota: guarda nel mirino');
      await expect
        .poll(() =>
          cells(page)
            .last()
            .locator('img')
            .evaluate((img) => img.naturalWidth),
        )
        .toBeGreaterThan(1);
      await expect(page).toHaveURL(url);
      // The keyboard is where the browser puts it on a new page, and nothing of the finder can be reached.
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      expect(await sheet(page).evaluate((node) => node.scrollTop)).toBe(0);
      await expect(page.locator('[data-finder]')).toHaveJSProperty('inert', true);
      // There is nothing under it to go back to: Esc has nothing to close.
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeVisible();
      // The keys that scroll any page scroll this one, from the moment it opens.
      await page.setViewportSize({ width: 390, height: 420 });
      const scrolled = () => sheet(page).evaluate((node) => [node.scrollTop, node.scrollHeight - node.clientHeight].map(Math.round));
      await page.keyboard.press('ArrowDown');
      await expect.poll(async () => (await scrolled())[0]).toBe(40);
      await page.keyboard.press('ArrowUp');
      await expect.poll(async () => (await scrolled())[0]).toBe(0);
      await page.keyboard.press('Space');
      await expect.poll(async () => (await scrolled())[0]).toBe(368); // most of a screenful
      await page.keyboard.press('Shift+Space');
      await expect.poll(async () => (await scrolled())[0]).toBe(0);
      await page.keyboard.press('PageDown');
      await expect.poll(async () => (await scrolled())[0]).toBeGreaterThan(300);
      await page.keyboard.press('End');
      await expect.poll(async () => (await scrolled()).reduce((top, end) => end - top)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Home');
      await expect.poll(async () => (await scrolled())[0]).toBe(0);
      // Only what is on show has been asked for: the large files wait for a choice, also when the page changes size.
      await page.waitForTimeout(500);
      const images = files.filter((file) => /-\d+\.[^/]+$/.test(file));
      expect(images.length).toBeGreaterThanOrEqual(5);
      expect(images.filter((file) => !/-480\.[^/]+\.avif$/.test(file))).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('a photograph chosen on the opening sheet is a step forward: Back returns to the sheet, and from there leaves', async ({
      page,
    }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await onSheet(page);
      await cells(page).nth(2).locator('button').click();
      await expect(sheet(page)).toBeHidden();
      await ready(page);
      await expect(title(page)).toHaveText('Lago verticale');
      await expect(counter(page)).toHaveText('03');
      await expect(page).toHaveURL(/#foto=lago-verticale$/);
      await expect(page.locator('[data-live]')).toHaveText('Fotografia 3 di 5: Lago verticale');
      await expect(page.locator('[data-reel]')).toBeFocused();
      // The finder is seen for the first time: how to move is said now.
      await expect(legend(page)).toBeVisible();
      await page.keyboard.press('ArrowDown');
      await expect(page).toHaveURL(/#foto=cresta-panoramica$/);

      await page.goBack();
      await onSheet(page);
      await expect(page).toHaveURL(url);
      await expect(cells(page).nth(3)).toHaveClass(/is-current/);
      await expect(cells(page).nth(3).locator('button')).toBeFocused();
      await page.goForward();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect(page).toHaveURL(/#foto=cresta-panoramica$/);
      await expect(legend(page)).toBeHidden(); // once is enough

      // The sheet opened over a photograph closes on it; a photograph chosen there takes its place in the history.
      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      await cells(page).nth(4).locator('button').click();
      await expect(sheet(page)).toBeHidden();
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      await expect(title(page)).toHaveText('Nebbia a valle');
      await page.goBack();
      await onSheet(page);
      await expect(page).toHaveURL(url);
      await page.goBack();
      expect(page.url()).toBe('about:blank');
      expect(problems).toEqual([]);
    });

    test('the key [mirino] opens the finder on the first photograph, and a theme chosen on the opening sheet stays on', async ({
      page,
    }) => {
      await page.goto(url);
      await onSheet(page);
      await expect(page.locator('[data-close-sheet]')).toHaveText('mirino');
      await page.locator('[data-close-sheet]').click();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Alba in quota');
      await expect(page).toHaveURL(/#foto=alba-in-quota$/); // the plain address is the sheet, not the first photograph
      await page.goBack();
      await onSheet(page);
      await page.locator('[data-tags] button[data-tag="montagna"]').click();
      await page.locator('[data-strip] > li:not(.is-dim) button').nth(1).click();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect(total(page)).toHaveText('03');
      await expect(page.locator('[data-filter-clear]')).toHaveText('montagna');
    });

    test('a link to a photograph opens on it, sharp, with its data and no errors', async ({ page }) => {
      const problems = watchForErrors(page);
      await openFirst(page, url);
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
      await expect(first).not.toHaveAttribute('lang'); // Italian texts on the Italian page need no mark
      await expect(page).toHaveURL(`${url}#foto=alba-in-quota`);
      expect(problems).toEqual([]);
    });

    test('moves one photograph per key press, and the address follows the photograph', async ({ page }) => {
      const problems = watchForErrors(page);
      await openFirst(page, url);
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
      await openFirst(page, url);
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
      await openFirst(page, url);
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

    test('a direct link opens the right photograph, and a stale one the contact sheet', async ({ page }) => {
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

      // A stale link over the open gallery: the photograph in view stays, and the address goes back to naming it.
      await page.evaluate(() => {
        location.hash = '#foto=non-esiste';
      });
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      await expect(title(page)).toHaveText('Nebbia a valle');

      // A stale link as the address a page is opened with: the contact sheet, and a plain address.
      const fresh = await page.context().newPage();
      await fresh.goto(`${url}#foto=non-esiste`);
      await onSheet(fresh);
      await expect(fresh).toHaveURL(url);
      // The same over the sheet: it stays.
      await fresh.evaluate(() => {
        location.hash = '#foto=non-esiste';
      });
      await expect(fresh).toHaveURL(url);
      await onSheet(fresh);
    });

    test('Forward reopens the contact sheet on the photograph in view, not on the one it was first opened from', async ({ page }) => {
      const problems = watchForErrors(page);
      await openFirst(page, url);
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await expect(page).toHaveURL(/#foto=bosco-quadrato$/);
      await page.keyboard.press('p');
      await expect(sheet(page)).toBeVisible();
      await page.goBack();
      await expect(sheet(page)).toBeHidden();
      // The visitor moves on. The entry of the sheet stays ahead in the history, with the address it was opened on.
      await page.keyboard.press('End');
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      await page.goForward();
      await expect(sheet(page)).toBeVisible();
      await expect(cells(page).nth(4)).toHaveClass(/is-current/);
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      // The sheet stays open: its old address is not read as a link to the photograph it was opened from.
      await page.waitForTimeout(600);
      await expect(sheet(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toBeHidden();
      await expect(counter(page)).toHaveText('05');
      await expect(title(page)).toHaveText('Nebbia a valle');
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      expect(problems).toEqual([]);
    });

    test('a link opened while the contact sheet is up closes it on the photograph it names', async ({ page }) => {
      const problems = watchForErrors(page);
      await openFirst(page, url);
      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      await page.evaluate(() => {
        location.hash = '#foto=nebbia-a-valle';
      });
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Nebbia a valle');
      await expect(counter(page)).toHaveText('05');
      await expect.poll(async () => (await frameInView(page)).index).toBe(4);
      await expect(page).toHaveURL(/#foto=nebbia-a-valle$/);
      // Back goes through the sheet to the photograph the visitor was on, one press each.
      await page.goBack();
      await expect(sheet(page)).toBeVisible();
      await page.goBack();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Alba in quota');
      await expect(page).toHaveURL(/#foto=alba-in-quota$/);
      expect(problems).toEqual([]);
    });

    test('reloaded with the contact sheet open, the page opens on the sheet and Back closes it', async ({ page }) => {
      await page.goto(`${url}#foto=lago-verticale`);
      await ready(page);
      await key(page, 'open-sheet').click();
      await expect(sheet(page)).toBeVisible();
      await page.reload();
      await expect(frames(page)).toHaveCount(5);
      await expect(sheet(page)).toBeVisible();
      await expect(cells(page).nth(2)).toHaveClass(/is-current/);
      await page.goBack();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Lago verticale');
      await expect(page).toHaveURL(/#foto=lago-verticale$/);
      await expect(legend(page)).toBeHidden(); // whoever was on the sheet has found the way already
      await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    });

    test('a link opened over the opening sheet can be taken back: the plain address is the sheet', async ({ page }) => {
      await page.goto(url);
      await onSheet(page);
      await page.evaluate(() => {
        location.hash = '#foto=cresta-panoramica';
      });
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect(counter(page)).toHaveText('04');
      await page.goBack();
      await onSheet(page);
      await expect(page).toHaveURL(url);
      await page.goForward();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
      await expect.poll(async () => (await frameInView(page)).index).toBe(3);
      await expect(page).toHaveURL(/#foto=cresta-panoramica$/);
      // The other way round: the plain address opened over a photograph shows the sheet.
      await page.evaluate(() => {
        location.hash = '';
      });
      await onSheet(page);
      await expect(cells(page).nth(3)).toHaveClass(/is-current/);
      await page.goBack();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText('Cresta panoramica');
    });

    test('the finder is dark at any hour; the contact sheet follows the day and night of the site and remembers it', async ({ page }) => {
      await page.addInitScript(() => {
        if (!sessionStorage.getItem('seeded')) {
          localStorage.setItem('theme-override', JSON.stringify({ mode: 'light', until: Date.now() + 3600000 }));
          sessionStorage.setItem('seeded', '1');
        }
      });
      await openFirst(page, url);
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
      await openFirst(page, url);
      await key(page, 'open-sheet').click();
      await page.locator('.sheet__foot a[hreflang="en"]').click();
      await expect(page).toHaveURL(`${url}en/`);
      await onSheet(page);
      await expect(page.locator('h1')).toHaveText('Photography');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('[data-close-sheet]')).toHaveText('viewfinder');
      await cells(page).first().locator('button').click();
      await ready(page);
      await expect(key(page, 'open-sheet')).toHaveText('contact sheet');
      await expect(title(page)).toHaveText('Sunrise up high');
      await expect(page.locator('[data-title]')).not.toHaveAttribute('lang');
      // The description of this image exists only in Italian: a screen reader is told so.
      await expect(frames(page).first().locator('img')).toHaveAttribute('lang', 'it');
      await expect(place(page)).toHaveText('Valle di prova, 12\u00a0October\u00a02026');
      await key(page, 'toggle-panel').click();
      await expect(panel(page).locator('[data-p-caption]')).toHaveAttribute('lang', 'it');
      await expect(panel(page).locator('[data-p-gear]')).toContainText(
        'Equivalent to 35\u00a0mm on full frame. Classic Chrome film simulation.',
      );
      await page.keyboard.press('Escape');
      await page.locator('[data-reel]').focus();
      await page.keyboard.press('ArrowDown');
      await expect(title(page)).toHaveText('Bosco quadrato'); // no english title: italian shown, and marked
      await expect(page.locator('[data-title]')).toHaveAttribute('lang', 'it');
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
        await onSheet(page);
        await expect(cells(page).last().locator('img')).toHaveJSProperty('complete', true);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await cells(page).first().locator('button').click();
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
  async function flick(page, direction = 1, start = null) {
    const client = await page.context().newCDPSession(page);
    const { width, height } = page.viewportSize();
    const x = start?.x ?? width / 2;
    const from = start?.y ?? height * (direction > 0 ? 0.75 : 0.3);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
    for (let step = 1; step <= 6; step += 1) {
      await page.waitForTimeout(8);
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from - direction * 45 * step }] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('the instrument stands around the photograph, never over it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // measure where things end up, not a move in progress
    await openFirst(page);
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
      for (const selector of ['.hud__top .logo', '.counter', '[data-plate]', '[data-readout]', '.keys', '[data-help]', '[data-tip]']) {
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
    await openFirst(page);
    for (const selector of ['.keys [data-open-sheet]', '.keys [data-toggle-clean]', '.keys [data-toggle-panel]', '[data-help]']) {
      const box = await page.locator(selector).boundingBox();
      expect(box.height, selector).toBeGreaterThanOrEqual(44);
    }
    expect((await helpKey(page).boundingBox()).width).toBeGreaterThanOrEqual(44);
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
    await openFirst(page);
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

  test('the help is open when the finder is first seen, says the gestures of the device in hand, and leaves with the first of them', async ({
    page,
    isMobile,
  }) => {
    const problems = watchForErrors(page);
    await openFirst(page);
    await expect(legend(page)).toBeVisible();
    await expect(helpKey(page)).toHaveAttribute('aria-pressed', 'true');
    const said = await legend(page)
      .locator('dt')
      .evaluateAll((terms) => terms.map((term) => term.innerText.trim()));
    expect(said).toEqual([isMobile ? 'scorri su o giù' : 'scorri o usa ↑ ↓', 'tacche a destra', 'provini']);
    // It names the key of the contact sheet as the key itself does.
    await expect(key(page, 'open-sheet')).toHaveText(said[2]);
    // On arrival nobody asked for it: a screen reader hears the photograph, and finds the help under the heading.
    await expect(page.locator('[data-live]')).toHaveText('Fotografia 1 di 5: Alba in quota');
    await expect(page.locator('h1 + [data-help-text]')).toHaveText(/^Come si naviga: i provini mostrano tutte le fotografie/);
    await expect(page.locator('[data-help-text]')).not.toHaveAttribute('hidden');
    // The marks it speaks of are the lit ones. The data give way to it on every screen of this test, the place only
    // on a phone.
    const lit = await key(page, 'open-sheet').evaluate((node) => getComputedStyle(node, '::before').color);
    const mark = page.locator('[data-scale-ticks] i').first();
    await expect(mark).toHaveCSS('background-color', lit);
    await expect(helpKey(page)).toHaveCSS('opacity', '1'); // the last to come in: from here on nothing is on its way
    await expect(page.locator('[data-readout]')).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-meta]')).toHaveCSS('opacity', isMobile ? '0' : '1');

    // The first gesture does what it does at any other time, and the help goes. (On a phone the thumb may well start
    // on the legend itself, which says "swipe".)
    if (isMobile) {
      await flick(page, 1, await middle(legend(page).locator('dt').first()));
    } else {
      await page.mouse.move(400, 300);
      await page.mouse.wheel(0, 120);
    }
    await expect(counter(page)).toHaveText('02');
    await expect(legend(page)).toBeHidden();
    await expect(helpKey(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(title(page)).toHaveText('Bosco quadrato');
    await expect.poll(async () => (await frameInView(page)).offset).toBeLessThanOrEqual(2);
    // What had given way to it is back, and the marks are only marks.
    for (const selector of ['[data-meta]', '[data-readout]']) await expect(page.locator(selector)).toHaveCSS('opacity', '1');
    await expect(mark).not.toHaveCSS('background-color', lit);
    expect(problems).toEqual([]);
  });

  test('the help key says the help aloud at every press and brings the legend back; Esc and any press put it away', async ({
    page,
    isMobile,
  }) => {
    await openFirst(page);
    const words = await page.locator('[data-help-text]').textContent();
    const live = page.locator('[data-live]');
    // The very first press closes the legend, which is open. Whoever cannot see it does not know that: they pressed
    // the key to be told how to move, and they are.
    await expect(live).not.toHaveText(words);
    await pressHelp(page, isMobile);
    await expect(legend(page)).toBeHidden();
    await expect(live).toHaveText(words);
    await pressHelp(page, isMobile);
    await expect(legend(page)).toBeVisible();
    await expect(live).toHaveText(words);

    // A press on nothing in particular puts it away, as it begins, and does nothing else.
    await page.mouse.move(8, 90);
    await page.mouse.down();
    await expect(legend(page)).toBeHidden();
    await page.mouse.up();
    await expect(counter(page)).toHaveText('01');
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);

    // From the keyboard: the focus stays on the key, and Space on it is a press of the key, not a step forward.
    await helpKey(page).focus();
    await page.keyboard.press('Space');
    await expect(legend(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(legend(page)).toBeHidden();
    await expect(helpKey(page)).toBeFocused();
    await expect(counter(page)).toHaveText('01');

    // Another view takes its place.
    await pressHelp(page, isMobile);
    await expect(legend(page)).toBeVisible();
    await key(page, 'toggle-panel').click();
    await expect(panel(page)).toBeVisible();
    await expect(legend(page)).toBeHidden();
    await expect(helpKey(page)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(helpKey(page)).toBeVisible();
    await expect(legend(page)).toBeHidden();
    // Opened by its letter with the keyboard on the help key, which goes away: the keyboard is not left nowhere.
    await helpKey(page).focus();
    await page.keyboard.press('d');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).locator('[data-toggle-panel]')).toBeFocused();
    await page.keyboard.press('d');
    await expect(panel(page)).toBeHidden();
  });

  test('the key drawn in the legend works like the key it names', async ({ page, isMobile }) => {
    await openFirst(page);
    await expect(legend(page)).toBeVisible();
    const at = await middle(page.locator('[data-tip-key]'));
    await pressAt(page, at, isMobile);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(legend(page)).toBeHidden();
    // With the legend closed there is no key there. (The page hears no press while the view changes: wait for its end.)
    await page.waitForTimeout(700);
    await pressAt(page, at, isMobile);
    await page.waitForTimeout(500);
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);
  });

  test('a swipe can start on the help key and on its legend: it moves the series, as anywhere else', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch gestures');
    await openFirst(page);
    // With the help open, as on arrival: from the key itself.
    let at = await middle(helpKey(page));
    await flick(page, 1, at);
    await expect(counter(page)).toHaveText('02');
    await expect(legend(page)).toBeHidden();
    await expect(title(page)).toHaveText('Bosco quadrato');
    // With the help closed.
    await flick(page, 1, at);
    await expect(counter(page)).toHaveText('03');
    await expect(legend(page)).toBeHidden();
    await expect(title(page)).toHaveText('Lago verticale');
    // And from the key drawn in the legend: a swipe is not a tap.
    await pressHelp(page, isMobile);
    await expect(legend(page)).toBeVisible();
    at = await middle(page.locator('[data-tip-key]'));
    await flick(page, 1, at);
    await expect(counter(page)).toHaveText('04');
    await expect(legend(page)).toBeHidden();
    await expect(sheet(page)).toBeHidden();
  });

  test('the legend covers neither the photograph nor its title nor a key, on any screen and in both languages', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const screens = [
      [320, 568],
      [360, 780],
      [390, 664],
      [600, 960],
      [768, 1024],
      [568, 320],
      [667, 375],
      [844, 390],
      [960, 544],
      [1024, 600],
      [1180, 820],
      [1440, 900],
    ];
    for (const lang of ['', 'en/']) {
      for (const id of ['lago-verticale', 'cresta-panoramica']) {
        // A different query, so that the page is loaded anew: a link followed inside the gallery closes the help.
        await page.goto(`${PAGES_URL}${lang}?${id}#foto=${id}`);
        await ready(page);
        await expect(legend(page)).toBeVisible();
        // Without motion the words are in their place at once: there is no entrance they could be caught in halfway.
        expect(await title(page).evaluate((words) => words.getAnimations().length)).toBe(0);
        for (const [width, height] of screens) {
          await page.setViewportSize({ width, height }); // it stays open while the screen changes under it
          await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))),
          );
          const wrong = await page.evaluate(() => {
            // What the words occupy, not the box they could fill.
            const ink = (element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const rects = [...range.getClientRects()].filter((rect) => rect.width && rect.height);
              return {
                left: Math.min(...rects.map((rect) => rect.left)),
                right: Math.max(...rects.map((rect) => rect.right)),
                top: Math.min(...rects.map((rect) => rect.top)),
                bottom: Math.max(...rects.map((rect) => rect.bottom)),
              };
            };
            const $ = (selector) => document.querySelector(selector);
            const meet = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
            const reel = $('[data-reel]');
            const frame = reel.children[Math.round(reel.scrollTop / reel.getBoundingClientRect().height)];
            const tip = $('[data-tip]').getBoundingClientRect();
            const help = $('[data-help]').getBoundingClientRect();
            const others = {
              photograph: frame.querySelector('.photo').getBoundingClientRect(),
              brackets: $('[data-brackets]').getBoundingClientRect(),
              title: ink($('[data-title] .roll__cur')),
              keys: $('.keys').getBoundingClientRect(),
              logo: $('.hud .logo').getBoundingClientRect(),
              scale: $('[data-scale]').getBoundingClientRect(),
            };
            const found = [];
            for (const [name, box] of Object.entries(others)) {
              if (meet(tip, box)) found.push(`legend over ${name}`);
              if (meet(help, box)) found.push(`key over ${name}`);
            }
            if (tip.left < 0 || tip.top < 0 || tip.right > innerWidth || tip.bottom > innerHeight) found.push('legend off screen');
            if (help.left < 0 || help.top < 0 || help.right > innerWidth || help.bottom > innerHeight) found.push('key off screen');
            for (const word of document.querySelectorAll('[data-tip] dt, [data-tip] dd')) {
              const box = ink(word);
              if (box.left < tip.left || box.right > tip.right || box.top < tip.top || box.bottom > tip.bottom)
                found.push('words out of the frame');
              if (meet(box, ink($('[data-help]')))) found.push('words under the key');
            }
            if (!document.querySelector('[data-finder]').classList.contains('has-help')) found.push('closed');
            return found;
          });
          expect(wrong, `${lang || 'it/'} ${id} ${width}x${height}`).toEqual([]);
        }
      }
    }
  });

  test('where there is one photograph there is nowhere to go: no help', async ({ page }) => {
    await openFirst(page);
    await key(page, 'open-sheet').click();
    await page.locator('[data-tags] button[data-tag="lago"]').click();
    await page.locator('[data-strip] > li:not(.is-dim) button').click();
    await expect(sheet(page)).toBeHidden();
    await expect(total(page)).toHaveText('01');
    await expect(helpKey(page)).toBeHidden();
    await expect(page.locator('[data-help-text]')).toHaveAttribute('hidden');
    await page.locator('[data-filter-clear]').click();
    await expect(total(page)).toHaveText('05');
    await expect(helpKey(page)).toBeVisible();
    await expect(page.locator('[data-help-text]')).not.toHaveAttribute('hidden');

    // Whoever begins from a theme with one photograph has not seen the legend yet: it comes with the first finder that
    // has somewhere to go. (Without the animated passage: the finder is there, whole, as soon as it is seen.)
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${PAGES_URL}?tema`);
    await onSheet(page);
    await page.locator('[data-tags] button[data-tag="lago"]').click();
    await page.locator('[data-strip] > li:not(.is-dim) button').click();
    await expect(sheet(page)).toBeHidden();
    await ready(page, 1);
    await expect(legend(page)).toBeHidden();
    await page.goBack();
    await onSheet(page);
    await page.locator('[data-tags] button[data-tag=""]').click();
    await cells(page).first().locator('button').click();
    await expect(sheet(page)).toBeHidden();
    await expect(legend(page)).toBeVisible();

    await page.route('**/manifest.json', async (route) => {
      const response = await route.fetch();
      const manifest = await response.json();
      await route.fulfill({ response, json: { ...manifest, count: 1, photos: manifest.photos.slice(0, 1) } });
    });
    await openFirst(page, `${PAGES_URL}?una`, { count: 1 });
    await expect(helpKey(page)).toBeHidden();
    await expect(legend(page)).toBeHidden();
    await expect(page.locator('[data-help-text]')).toHaveAttribute('hidden');
  });

  test('a key pressed right after a flick has the last word', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch gestures');
    await page.goto(`${PAGES_URL}#foto=cresta-panoramica`);
    await ready(page);
    await flick(page, 1);
    await page.waitForTimeout(60);
    await page.keyboard.press('Home');
    await expect(counter(page)).toHaveText('01');
    // The page watches a flick for more than a second, to help it to its frame: after the key it must let go.
    await page.waitForTimeout(1600);
    await expect(counter(page)).toHaveText('01');
    await expect(title(page)).toHaveText('Alba in quota');
    const view = await frameInView(page);
    expect(view.index).toBe(0);
    // A cut made while the browser was still carrying the reel can leave it a pixel off: for the page a frame is
    // in place within two pixels (offFrame in app.js).
    expect(view.offset).toBeLessThanOrEqual(2);
    await expect(page).toHaveURL(/#foto=alba-in-quota$/);
  });

  test('counter and scale agree with the photograph when the sheet is opened and closed while the reel moves', async ({ page }) => {
    await page.goto(`${PAGES_URL}#foto=bosco-quadrato`);
    await ready(page);
    await page.locator('[data-reel]').focus();
    // An impatient hand: a step, the sheet opened by mistake and taken back at once.
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(60);
    await page.keyboard.press('p');
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect.poll(async () => (await frameInView(page)).sharp).toBe(true);
    await page.waitForTimeout(800);
    const view = await frameInView(page);
    expect(view.offset).toBeLessThanOrEqual(2); // in place, as the page counts it: see the test above
    await expect(counter(page)).toHaveText(`0${view.index + 1}`);
    await expect(page.locator('[data-scale]')).toHaveAttribute('aria-valuenow', String(view.index + 1));
    expect(await page.locator('[data-scale-mark]').evaluate((mark) => parseFloat(mark.style.top))).toBeCloseTo(view.index * 25, 3);
  });

  test('the sheet opened before the reel has settled marks the photograph its address names', async ({ page }) => {
    await openFirst(page);
    await page.locator('[data-reel]').focus();
    await page.keyboard.press('ArrowDown');
    await expect(counter(page)).toHaveText('02'); // in view already, and the address still names the first
    await page.keyboard.press('p');
    await expect(sheet(page)).toBeVisible();
    await expect(cells(page).nth(1)).toHaveClass(/is-current/);
    await expect(page).toHaveURL(/#foto=bosco-quadrato$/);
  });

  for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`the instrument speaks of the photograph in view, whatever themes were tried on the sheet (motion: ${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      const itsOwn = async () => {
        await expect(sheet(page)).toBeHidden();
        await expect(title(page)).toHaveText('Bosco quadrato');
        await expect(counter(page)).toHaveText('02');
        await expect(total(page)).toHaveText('05');
        await expect(page.locator('[data-read="focal"] .roll__cur')).toHaveText('33\u00a0mm');
        await expect(page.locator('[data-scale]')).toHaveAttribute('aria-valuetext', 'Fotografia 2 di 5: Bosco quadrato');
        await expect(page).toHaveURL(/#foto=bosco-quadrato$/);
      };
      await openFirst(page, PAGES_URL, { id: 'bosco-quadrato' });
      await itsOwn();
      // A theme it does not belong to, then all of them again; and the same photograph is chosen.
      await key(page, 'open-sheet').click();
      await page.locator('[data-tags] button[data-tag="montagna"]').click();
      await expect(cells(page).first()).toHaveClass(/is-current/);
      await page.locator('[data-tags] button[data-tag=""]').click();
      await cells(page).nth(1).locator('button').click();
      await itsOwn();
      // Chosen while the theme leaves it dimmed: the theme is dropped.
      await key(page, 'open-sheet').click();
      await page.locator('[data-tags] button[data-tag="montagna"]').click();
      await expect(cells(page).nth(1)).toHaveClass(/is-dim/);
      await cells(page).nth(1).locator('button').click();
      await itsOwn();
    });
  }

  test('a double click on a thumbnail is one choice: the photograph opens with its instrument and the legend', async ({ page }) => {
    // Without the animated passage the second press reaches the page, on whatever has come up under it.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [i, name] of ['Alba in quota', 'Bosco quadrato', 'Lago verticale', 'Cresta panoramica', 'Nebbia a valle'].entries()) {
      await page.goto(`${PAGES_URL}?${i}`);
      await onSheet(page);
      await cells(page).nth(i).locator('button').dblclick();
      await expect(sheet(page)).toBeHidden();
      await expect(title(page)).toHaveText(name);
      await page.waitForTimeout(100);
      await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);
      await expect(legend(page)).toBeVisible();
    }
    // A press that comes later is meant.
    await ready(page);
    await page.waitForTimeout(600);
    const { photo } = await frameInView(page);
    await page.mouse.click((photo.left + photo.right) / 2, (photo.top + photo.bottom) / 2);
    await expect(page.locator('[data-finder]')).toHaveClass(/is-clean/);
  });

  test('a passage the browser has already shown, as after a swipe back, is not played again', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', { get: () => window.swiped === true });
      const start = Document.prototype.startViewTransition;
      window.passages = 0;
      Document.prototype.startViewTransition = function (...args) {
        window.passages += 1;
        return start.apply(this, args);
      };
    });
    await page.goto(PAGES_URL);
    await onSheet(page);
    await cells(page).nth(1).locator('button').click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-reel]')).toBeFocused();
    expect(await page.evaluate(() => window.passages)).toBe(1);
    await page.evaluate(() => {
      window.swiped = true;
      window.entrances = 0;
      new MutationObserver(([{ target }]) => {
        if (target.classList.contains('is-opening')) window.entrances += 1;
      }).observe(document.querySelector('[data-sheet]'), { attributeFilter: ['class'] });
    });
    await page.goBack();
    await onSheet(page);
    // Neither the passage nor the thumbnails coming in one by one.
    expect(await page.evaluate(() => [window.passages, window.entrances])).toEqual([1, 0]);
    // The next passage, which only the page can show, is shown.
    await cells(page).nth(1).locator('button').click();
    await expect(sheet(page)).toBeHidden();
    await expect(title(page)).toHaveText('Bosco quadrato');
    expect(await page.evaluate(() => window.passages)).toBe(2);
  });

  test('while its file is on the way a chosen photograph keeps its thumbnail, and has its blurred preview back after', async ({ page }) => {
    await page.route(/-(?!480\.)\d+\.[^/]+$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await page.goto(PAGES_URL);
    await onSheet(page);
    const thumb = cells(page).nth(3).locator('img');
    await expect.poll(() => thumb.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(1);
    await cells(page).nth(3).locator('button').click();
    await expect(sheet(page)).toBeHidden();
    const box = frames(page).nth(3).locator('.photo');
    const behind = () => box.evaluate((node) => [...node.style.backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]));
    const [first, second] = await behind();
    expect(first).toBe(await thumb.evaluate((img) => img.currentSrc));
    expect(second).toMatch(/^data:image\//);
    await ready(page);
    await expect.poll(behind).toEqual([second]);
  });

  test('with the text much enlarged the keys of the contact sheet stay on the screen, in both languages', async ({ page }) => {
    // What a page 240 pixels wide shows is what a common phone shows with everything half as big again; 300 is where the
    // keys only just stop fitting on one line.
    for (const width of [240, 300, 320]) {
      await page.setViewportSize({ width, height: 560 });
      for (const path of ['', 'en/']) {
        await page.goto(`${PAGES_URL}${path}?${width}`);
        await onSheet(page);
        expect(await sheet(page).evaluate((node) => node.scrollWidth - node.clientWidth), `${path} ${width}`).toBe(0);
        const last = await page.locator('[data-close-sheet]').boundingBox();
        expect(last.x).toBeGreaterThanOrEqual(0);
        expect(last.x + last.width).toBeLessThanOrEqual(width);
      }
    }
  });

  test('a long title beside a portrait photograph stays on the screen, clear of the logo', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the title stands beside the photograph on wide screens only');
    await page.setViewportSize({ width: 1024, height: 600 });
    const good = await (await page.request.get(`${PAGES_URL}manifest.json`)).json();
    const tall = structuredClone(good.photos[2]);
    tall.title = { it: 'una '.repeat(20).trim() }; // many short words: the most lines a title of this length can take
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, photos: [tall] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await openFirst(page, OVH_URL, { id: tall.id, count: 1 });
    await expect(page.locator('[data-hud]')).toHaveAttribute('data-shape', 'tall');
    const box = await page.locator('[data-title]').boundingBox();
    const logo = await page.locator('.hud__top .logo').boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(logo.y + logo.height);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
  });

  test('with reduced motion the data panel still leaves the photograph whole', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFirst(page);
    await key(page, 'toggle-panel').click();
    await expect(panel(page)).toBeVisible();
    const { photo } = await frameInView(page);
    const box = await panel(page).boundingBox();
    const bar = await page.locator('.hud__top').boundingBox();
    expect(photo.top).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    expect(box.x >= photo.right - 1 || box.y >= photo.bottom - 1).toBe(true);
  });

  test('the keyboard reaches everything and focus is never lost', async ({ page }) => {
    await openFirst(page);
    // With the keyboard nowhere on the page, as when it opens, a letter is not a command: the arrows are.
    for (const letter of ['p', 'd', 'f']) await page.keyboard.press(letter);
    await page.keyboard.press('ArrowDown');
    await expect(counter(page)).toHaveText('02');
    await expect(sheet(page)).toBeHidden();
    await expect(panel(page)).toBeHidden();
    await expect(page.locator('[data-finder]')).not.toHaveClass(/is-clean/);
    await page.keyboard.press('ArrowUp');
    await expect(counter(page)).toHaveText('01');
    await page.locator('[data-reel]').focus();
    await page.keyboard.press('p');
    await expect(sheet(page)).toBeVisible();
    // Keyboard and screen readers land on the frame the visitor came from.
    await expect(cells(page).first().locator('button')).toBeFocused();
    // That frame is in the first screenful: the sheet is at its top, its heading whole. And the heading of the
    // page is not inside the finder, which is inert now.
    expect(await sheet(page).evaluate((node) => node.scrollTop)).toBe(0);
    await expect(page.locator('main > h1')).toHaveCount(1);
    expect(await page.locator('h1').evaluate((node) => Boolean(node.closest('[inert]')))).toBe(false);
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
    // On a theme key of the panel, the keyboard stays in the panel when the photograph changes under it.
    await panel(page).locator('[data-p-tags] button').first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(counter(page)).toHaveText('02');
    await expect(panel(page).locator('[data-p-title]')).toHaveText('Bosco quadrato');
    expect(await page.evaluate(() => Boolean(document.activeElement.closest('[data-panel]')))).toBe(true);
    await page.keyboard.press('d');
    await expect(panel(page)).toBeHidden();
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  });
});

test('while the photographs are on their way the page has already the colour of what it opens on', async ({ page }) => {
  await page.route('**/manifest.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const dark = 'rgb(6, 9, 20)';
  const table = 'rgb(243, 240, 231)';
  for (const [mode, address, colour] of [
    ['light', '', table],
    ['dark', '', dark],
    ['light', '#foto=lago-verticale', dark],
  ]) {
    await page.goto(PAGES_URL);
    await page.evaluate((mode) => localStorage.setItem('theme-override', JSON.stringify({ mode, until: Date.now() + 3600000 })), mode);
    await page.goto(`${PAGES_URL}?${mode}${address.length}${address}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toHaveClass(/is-booting/);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), `${mode} ${address}`).toBe(colour);
    // The shade around the photograph belongs to the finder: on the light table it would be a dark stain.
    await expect(page.locator('.ambient')).toBeVisible({ visible: colour === dark });
    if (address) await ready(page);
    else await onSheet(page);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), `${mode} ${address}`).toBe(colour);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', colour === table ? '#f3f0e7' : '#060914');
  }
  // Reloaded on a sheet opened over a photograph, by day: the light table, again from the first moment.
  await key(page, 'open-sheet').click();
  await expect(sheet(page)).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toHaveClass(/is-booting/);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(table);
  await onSheet(page);
});

test('a photograph published a moment ago is there at once: the list is asked again at every visit', async ({ page }) => {
  // Seen from the page: with requests intercepted, as they are here, the browser has no cache to be tested.
  await page.addInitScript(() => {
    const ask = window.fetch;
    window.asked = [];
    window.fetch = (url, options) => {
      window.asked.push([String(url).split('/').pop(), options?.cache]);
      return ask(url, options);
    };
  });
  await page.goto(PAGES_URL);
  await onSheet(page);
  expect(await page.evaluate(() => window.asked)).toEqual([['manifest.json', 'no-cache']]);
});

test.describe('whose photographs they are', () => {
  const rights = (page) => page.locator('.panel__rights');
  const ask = (page) => rights(page).locator('[data-write]');
  const askAll = (page) => page.locator('.sheet__foot [data-write]');

  test('each photograph names its author and its year, and says how to ask for it, in both languages', async ({ page }) => {
    await openFirst(page);
    await key(page, 'toggle-panel').click();
    await expect(rights(page)).toHaveText(/^\s*© 2026 Andrea Castagna\s+Per usarla o avere l'originale, scrivimi\s*$/);
    await expect(ask(page)).toHaveAttribute('href', `${site.origin}/#contact`);
    await page.goto(`${PAGES_URL}en/#provini`);
    await expect(page.locator('.sheet__foot')).toContainText('may not be copied, altered or republished without my written permission');
    await expect(askAll(page)).toHaveAttribute('href', `${site.origin}/en/#contact`);
  });

  test('a photograph without a date has its author, and no hole where the year would be', async ({ page }) => {
    await page.route('**/manifest.json', async (route) => {
      const manifest = await (await route.fetch()).json();
      delete manifest.photos[0].takenAt;
      await route.fulfill({ json: manifest });
    });
    await openFirst(page);
    await key(page, 'toggle-panel').click();
    expect(await rights(page).locator('p').first().innerText()).toBe('© Andrea Castagna');
  });

  test('with an address, pressing the key opens a message about the photograph in view', async ({ page }) => {
    const problems = watchForErrors(page);
    const address = 'prova@posta.example.com';
    await page.route(PAGES_URL, async (route) => {
      const response = await route.fetch();
      const html = (await response.text()).replace(/(id="gallery-config">\s*\{)/, `$1"contact":${JSON.stringify(veil(address))},`);
      await route.fulfill({ response, body: html });
    });
    await openFirst(page);
    // Nothing must open here: what counts is where the link leads at the end of the press.
    const stay = () =>
      page.evaluate(() => addEventListener('click', (event) => event.target.closest('[data-write]') && event.preventDefault()));
    await stay();
    const message = async (link) => {
      const url = new URL(await link.getAttribute('href'));
      return { to: url.protocol + url.pathname, subject: url.searchParams.get('subject'), body: url.searchParams.get('body') };
    };

    await key(page, 'toggle-panel').click();
    expect(await page.content()).not.toContain(address);
    await ask(page).click();
    await expect(ask(page)).toHaveText(address);
    expect(await message(ask(page))).toEqual({
      to: `mailto:${address}`,
      subject: 'Foto: Alba in quota',
      body: `${PAGES_URL}#foto=alba-in-quota\n\n`,
    });
    // On the next photograph the same key asks for that one.
    await page.keyboard.press('ArrowDown');
    await expect(panel(page).locator('[data-p-title]')).toHaveText('Bosco quadrato');
    await ask(page).click();
    expect((await message(ask(page))).subject).toBe('Foto: Bosco quadrato');
    // From the contact sheet the request is about no photograph in particular.
    await panel(page).locator('[data-toggle-panel]').click();
    await key(page, 'open-sheet').click();
    await askAll(page).click();
    expect(await message(askAll(page))).toEqual({ to: `mailto:${address}`, subject: 'Le tue fotografie', body: null });
    // A script that presses keys does not get the address out of the page.
    await page.reload();
    await ready(page);
    await stay();
    await page.evaluate(() => document.querySelectorAll('[data-write]').forEach((link) => link.click()));
    expect(await page.content()).not.toContain(address);
    expect(problems).toEqual([]);
  });
});

test.describe('failure modes', () => {
  test('shows a message and a working retry when the manifest is unreachable', async ({ page }) => {
    let fail = true;
    await page.route('**/manifest.json', (route) => (fail ? route.abort() : route.continue()));
    // By day the page begins as a light table: the message, which is in the finder, needs its dark room back.
    await page.addInitScript(() => localStorage.setItem('theme-override', JSON.stringify({ mode: 'light', until: Date.now() + 3600000 })));
    await page.goto(OVH_URL);
    await expect(title(page)).toHaveText('Le fotografie non si caricano');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(6, 9, 20)');
    await expect(place(page)).toHaveText('Controlla la connessione e riprova.');
    await expect(page.locator('.keys')).toBeHidden();
    await expect(helpKey(page)).toBeHidden();
    await expect(legend(page)).toBeHidden();
    await expect(page.locator('[data-help-text]')).toHaveAttribute('hidden');
    fail = false;
    await page.locator('[data-retry]').click();
    await onSheet(page);
  });

  test('a page that cannot be drawn says so, instead of leaving a contact sheet that does not work', async ({ page }) => {
    // Something unexpected, after the sheet has been put on show.
    await page.addInitScript(() => {
      Element.prototype.scrollTo = () => {
        throw new Error('a fault, for the test');
      };
    });
    await page.goto(PAGES_URL);
    await expect(title(page)).toHaveText('Le fotografie non si caricano');
    await expect(title(page)).toBeInViewport();
    await expect(sheet(page)).toBeHidden();
    await page.locator('[data-retry]').click({ trial: true });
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
    await page.goto(`${PAGES_URL}#foto=alba-in-quota`);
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

  test('the key to ask again works at once on a photograph chosen from the sheet', async ({ page }) => {
    // Without the animated passage: the key is there as soon as the sheet has closed.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let fail = true;
    await page.route(/\/media\/bosco-quadrato\/.*-(?!480\.)\d+\.[^/]+$/, (route) => (fail ? route.abort() : route.continue()));
    await page.goto(`${PAGES_URL}#foto=bosco-quadrato`);
    const notice = frames(page).nth(1).locator('.photo__missing');
    await expect(notice).toBeVisible({ timeout: 15000 });
    await key(page, 'open-sheet').click();
    fail = false;
    await cells(page).nth(1).locator('button').click();
    await notice.locator('button').click();
    await expect(notice).toBeHidden({ timeout: 15000 });
    await expect.poll(async () => (await frameInView(page)).sharp).toBe(true);
  });

  test('thumbnails that do not arrive never show a broken image, and come back when asked again', async ({ page }) => {
    let fail = true;
    await page.route(/-480\.[^/]+$/, (route) => (fail ? route.abort() : route.continue()));
    await page.goto(PAGES_URL);
    await onSheet(page);
    const thumbs = () =>
      page.evaluate(() => [...document.querySelectorAll('[data-strip] img')].map((img) => (img.complete ? img.naturalWidth : -1)));
    // Each failed file gives way at once to a blank (1 px) over the blurred preview: never the browser's mark.
    await expect.poll(thumbs).toEqual([1, 1, 1, 1, 1]);
    await page.waitForTimeout(1800); // the second try, behind the blank, fails too: nothing changes
    expect(await thumbs()).toEqual([1, 1, 1, 1, 1]);
    fail = false;
    await page.locator('[data-close-sheet]').click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-reel]')).toBeFocused();
    await page.keyboard.press('p');
    await expect(sheet(page)).toBeVisible();
    await expect.poll(async () => (await thumbs()).every((width) => width > 1)).toBe(true);
  });

  test('the loading line waits before it shows, also with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/manifest.json', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });
    await page.goto(PAGES_URL, { waitUntil: 'domcontentloaded' });
    // What the line looks like while the page is still waiting for the photographs, and when the look was taken.
    const line = () =>
      page.locator('.boot').evaluate((node) => ({
        shown: document.body.classList.contains('is-booting') && getComputedStyle(node).opacity === '1',
        at: performance.now(),
      }));
    // A quick load never sees it. (Told apart from a slow one only if this look comes well before the 0.7 s wait
    // is over: on a busy machine it may not, and then there is nothing to tell.)
    const first = await line();
    if (first.at < 500) expect(first.shown).toBe(false);
    // A slow load is told the photographs are on their way.
    await expect.poll(async () => (await line()).shown, { intervals: [100] }).toBe(true);
    await onSheet(page);
    await expect(page.locator('.boot')).toBeHidden();
  });

  test('odd data is shown plainly: no shooting data, a date that is not one, an id used twice', async ({ page }) => {
    const problems = watchForErrors(page);
    const good = await (await page.request.get(`${PAGES_URL}manifest.json`)).json();
    const bare = structuredClone(good.photos[0]);
    bare.exif = {};
    bare.takenAt = '2026-13-45T25:61:00';
    const twin = structuredClone(good.photos[1]);
    twin.title = { it: 'Doppione' };
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, photos: [bare, good.photos[1], twin] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await openFirst(page, `${OVH_URL}en/`, { count: 2 }); // the second entry with an id already taken is dropped
    await expect(page.locator('[data-readout]')).toHaveText('no shooting data');
    await expect(place(page)).toHaveText('Valle di prova'); // no "45  2026"
    await openFirst(page, OVH_URL, { count: 2 });
    await expect(page.locator('[data-readout]')).toHaveText('senza dati di scatto');
    await key(page, 'open-sheet').click();
    await expect(page.locator('[data-stats]')).toHaveText(
      '2 fotogrammi in 1 luogo, il 22\u00a0aprile\u00a02026. Scegli un fotogramma per guardarlo nel mirino.',
    );
    expect(problems).toEqual([]);
  });

  test('a stale link on a path with a doubled slash still opens the gallery', async ({ page }) => {
    const problems = watchForErrors(page);
    await page.goto(`${PAGES_URL}/x/#foto=non-esiste`);
    await onSheet(page);
    expect(new URL(page.url()).hash).toBe('');
    expect(problems).toEqual([]);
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
    await openFirst(page, OVH_URL, { id: 'evil', count: 2 }); // the malformed entry and the one on a foreign host are dropped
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
