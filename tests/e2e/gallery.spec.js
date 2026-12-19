import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { OVH_URL, PAGES_URL } from '../../playwright.config.js';

/** Fails the test on any console error, page error or CSP violation. */
function watchForErrors(page) {
  const problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  return problems;
}

const tiles = (page) => page.locator('[data-grid] > li:not([hidden])');
const dialog = (page) => page.locator('dialog[data-lightbox]');

// The same behaviour must hold for the self-contained copy and for the cross-origin skeleton.
for (const [name, url] of [
  ['pages copy (same origin)', PAGES_URL],
  ['ovh skeleton (cross origin)', OVH_URL],
]) {
  test.describe(name, () => {
    test('renders the grid with real images and no errors', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await expect(tiles(page)).toHaveCount(5);
      await expect(page.locator('[data-status]')).toBeHidden();
      await expect(page.locator('[data-stats]')).toContainText('5 scatti · 2023 → 2026 · Fujifilm X-T50');
      // The first image really decoded (not just an <img> element in the DOM).
      const first = tiles(page).first().locator('img');
      await expect(first).toHaveClass(/is-loaded/);
      expect(await first.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await expect(first).toHaveAttribute('alt', 'Immagine di prova: alba in quota');
      expect(problems).toEqual([]);
    });

    test('opens a photo with its shooting data, steps with the keyboard and closes with Esc', async ({ page }) => {
      const problems = watchForErrors(page);
      await page.goto(url);
      await tiles(page).first().locator('a').click();
      await expect(dialog(page)).toBeVisible();
      await expect(page).toHaveURL(/#foto=alba-in-quota$/);
      await expect(page.locator('[data-lb-counter]')).toHaveText('01 / 05');
      await expect(page.locator('[data-lb-title]')).toHaveText('Alba in quota');
      await expect(page.locator('[data-lb-picture] img')).toHaveClass(/is-loaded/);

      // Info is open by default only where there is room: open it on small screens.
      if (!(await page.locator('[data-lb-panel]').isVisible())) await page.locator('[data-lb-info]').click();
      const meta = page.locator('[data-lb-meta]');
      await expect(meta).toContainText('Fujifilm X-T50');
      await expect(meta).toContainText('23 mm (≈ 35 mm su pieno formato)');
      await expect(meta).toContainText('f/8');
      await expect(meta).toContainText('1/250 s');
      await expect(meta).toContainText('ISO125');
      await expect(meta).toContainText('Classic Chrome');
      await expect(meta).toContainText('12 ottobre 2026');
      await expect(meta).toContainText('Valle di prova');
      // Markup in a caption is shown as text, never interpreted.
      await expect(page.locator('[data-lb-caption]')).toHaveText('Didascalia di prova con <b>caratteri</b> speciali & "virgolette".');
      expect(await page.locator('[data-lb-caption] b').count()).toBe(0);

      await page.keyboard.press('ArrowRight');
      await expect(page.locator('[data-lb-counter]')).toHaveText('02 / 05');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft'); // wraps around
      await expect(page.locator('[data-lb-counter]')).toHaveText('05 / 05');
      await page.keyboard.press('Home');
      await expect(page.locator('[data-lb-counter]')).toHaveText('01 / 05');

      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      await expect(page).not.toHaveURL(/#foto=/);
      expect(problems).toEqual([]);
    });

    test('Back closes the lightbox, and a direct link opens the right photo', async ({ page }) => {
      await page.goto(url);
      await tiles(page).nth(1).locator('a').click();
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('ArrowRight');
      await page.goBack();
      await expect(dialog(page)).toBeHidden();
      await expect(page).toHaveURL(url);

      await page.goto(`${url}#foto=lago-verticale`);
      await expect(dialog(page)).toBeVisible();
      await expect(page.locator('[data-lb-title]')).toHaveText('Lago verticale');
      await page.locator('[data-lb-close]').click();
      await expect(dialog(page)).toBeHidden();
      await expect(page).toHaveURL(url);

      // A link to a photo that no longer exists falls back to the grid.
      await page.goto(`${url}#foto=non-esiste`);
      await expect(tiles(page)).toHaveCount(5);
      await expect(dialog(page)).toBeHidden();
      await expect(page).toHaveURL(url);
    });

    test('filters by tag and keeps the lightbox inside the filter', async ({ page }) => {
      await page.goto(url);
      const filters = page.locator('[data-filters] button');
      await expect(filters.first()).toHaveText('tutte 5');
      await page.locator('[data-filters] button', { hasText: 'montagna' }).click();
      await expect(tiles(page)).toHaveCount(3);
      await expect(page.locator('[data-filters] button', { hasText: 'montagna' })).toHaveAttribute('aria-pressed', 'true');
      await tiles(page).first().locator('a').click();
      await expect(page.locator('[data-lb-counter]')).toHaveText('01 / 03');
      await page.keyboard.press('Escape');
      await filters.first().click();
      await expect(tiles(page)).toHaveCount(5);
    });

    test('theme toggle switches and survives a reload', async ({ page }) => {
      await page.goto(url);
      const html = page.locator('html');
      const wasDark = await html.evaluate((node) => node.classList.contains('dark'));
      await page.locator('[data-theme-toggle]').click();
      await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);
      await page.reload();
      await expect(html).toHaveClass(wasDark ? /^(?!.*\bdark\b)/ : /\bdark\b/);
      await expect(html).toHaveAttribute('data-theme-source', 'manual');
    });

    test('english page uses english labels and falls back to italian texts', async ({ page }) => {
      await page.goto(url);
      await page.locator('header a[hreflang="en"]').click();
      await expect(page).toHaveURL(`${url}en/`);
      await expect(page.locator('h1')).toHaveText('Photography');
      await expect(tiles(page)).toHaveCount(5);
      await expect(page.locator('[data-stats]')).toContainText('5 shots');
      await tiles(page).first().locator('a').click();
      await expect(page.locator('[data-lb-title]')).toHaveText('Sunrise up high');
      if (!(await page.locator('[data-lb-panel]').isVisible())) await page.locator('[data-lb-info]').click();
      await expect(page.locator('[data-lb-meta]')).toContainText('12 October 2026');
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('[data-lb-title]')).toHaveText('Bosco quadrato'); // no english title: italian shown
    });

    for (const theme of ['dark', 'light']) {
      test(`has no accessibility violations (${theme})`, async ({ page }) => {
        await page.addInitScript((mode) => {
          localStorage.setItem('theme-override', JSON.stringify({ mode, until: Date.now() + 3600000 }));
        }, theme);
        await page.goto(url);
        await expect(tiles(page)).toHaveCount(5);
        await expect(tiles(page).last().locator('img')).toHaveClass(/is-loaded/);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await tiles(page).first().locator('a').click();
        await expect(page.locator('[data-lb-picture] img')).toHaveClass(/is-loaded/);
        if (!(await page.locator('[data-lb-panel]').isVisible())) await page.locator('[data-lb-info]').click();
        expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
      });
    }
  });
}

test.describe('failure modes', () => {
  test('shows a message and a working retry when the manifest is unreachable', async ({ page }) => {
    let fail = true;
    await page.route('**/manifest.json', (route) => (fail ? route.abort() : route.continue()));
    await page.goto(OVH_URL);
    await expect(page.locator('[data-status-text]')).toHaveText('Non riesco a caricare le fotografie in questo momento.');
    fail = false;
    await page.locator('[data-retry]').click();
    await expect(tiles(page)).toHaveCount(5);
  });

  test('shows the empty state for a manifest without photos', async ({ page }) => {
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, count: 0, photos: [] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.goto(OVH_URL);
    await expect(page.locator('[data-status-text]')).toHaveText('Nessuna fotografia pubblicata per ora.');
  });

  test('a hostile manifest cannot inject markup, scripts or foreign image hosts', async ({ page }) => {
    const problems = watchForErrors(page);
    const good = await (await page.request.get(`${PAGES_URL}manifest.json`)).json();
    const evil = structuredClone(good.photos[0]);
    evil.id = 'evil';
    evil.title = { it: '<img src=x onerror="window.__pwned=1">' };
    evil.alt = { it: '"><script>window.__pwned=1</script>' };
    evil.lqip = 'data:image/webp;base64,AAAA");background:url(https://evil.example/x.png';
    evil.exif = { camera: '<script>window.__pwned=1</script>' };
    const foreign = structuredClone(good.photos[1]);
    foreign.id = 'foreign';
    for (const list of Object.values(foreign.sources)) for (const item of list) item.src = 'https://evil.example/track.webp';
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.route('**/manifest.json', (route) =>
      route.fulfill({
        json: { schema: 1, photos: [evil, { id: '../bad id' }, good.photos[2]] },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await page.goto(OVH_URL);
    await expect(tiles(page)).toHaveCount(2); // the malformed entry is dropped
    await expect(tiles(page).first().locator('.tile-title')).toHaveText('<img src=x onerror="window.__pwned=1">');
    await tiles(page).first().locator('a').click();
    await expect(dialog(page)).toBeVisible();
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    expect(
      await tiles(page)
        .first()
        .evaluate((li) => li.style.backgroundImage),
    ).toBe('');
    expect(requests.filter((u) => u.includes('evil.example'))).toEqual([]);
    expect(problems).toEqual([]);

    // A photo pointing at another host is dropped rather than loaded from there.
    await page.unroute('**/manifest.json');
    await page.route('**/manifest.json', (route) =>
      route.fulfill({ json: { schema: 1, photos: [foreign] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.goto(OVH_URL);
    await expect(page.locator('[data-status-text]')).toHaveText('Nessuna fotografia pubblicata per ora.');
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
