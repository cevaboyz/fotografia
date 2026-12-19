import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localized, sortPhotos, validateSidecar } from '../../scripts/lib/photos.js';
import { slugify, SLUG_PATTERN } from '../../scripts/lib/slug.js';
import { resolveMediaBaseUrl, validateConfig } from '../../scripts/lib/config.js';
import { scaledSize, targetEdges } from '../../scripts/lib/images.js';
import { buildCsp, escapeHtml, jsonForScript, renderTemplate } from '../../scripts/lib/site.js';

const valid = () => ({ title: { it: 'Alba' }, alt: 'Una montagna', tags: ['alba'] });

test('slugify produces safe names', () => {
  assert.equal(slugify('Lago Nero – Alba (2).JPG'), 'lago-nero-alba-2-jpg');
  assert.equal(slugify('Città Alta è bella'), 'citta-alta-e-bella');
  assert.equal(slugify('../../etc/passwd'), 'etc-passwd');
  assert.match(slugify('a'.repeat(200)), SLUG_PATTERN);
  assert.equal(SLUG_PATTERN.test('Lago_Nero'), false);
});

test('localized accepts a string or a language map', () => {
  assert.deepEqual(localized('  ciao ', { required: true }), { it: 'ciao' });
  assert.deepEqual(localized({ it: 'ciao', en: '' }, { required: true }), { it: 'ciao' });
  assert.deepEqual(localized(undefined, { required: false }), {});
  assert.equal(typeof localized({ en: 'hi' }, { required: true }), 'string');
  assert.equal(typeof localized({ it: 'ciao', de: 'hallo' }, { required: true }), 'string');
  assert.equal(typeof localized(['x'], { required: false }), 'string');
});

test('validateSidecar accepts a minimal file', () => {
  const { meta, errors } = validateSidecar(valid());
  assert.deepEqual(errors, []);
  assert.deepEqual(meta.title, { it: 'Alba' });
  assert.equal(meta.featured, false);
  assert.equal(meta.order, null);
});

test('validateSidecar reports every kind of mistake', () => {
  const cases = [
    [{ ...valid(), title: undefined }, /title: mancante/],
    [{ ...valid(), alt: { en: 'only english' } }, /alt: .*italiano/],
    [{ ...valid(), title: { it: 'TODO' } }, /TODO/],
    [{ ...valid(), titolo: 'x' }, /campo sconosciuto "titolo"/],
    [{ ...valid(), tags: 'montagna' }, /tags: deve essere una lista/],
    [{ ...valid(), tags: ['Alta Quota'] }, /tags: "Alta Quota" non valido/],
    [{ ...valid(), featured: 'yes' }, /featured/],
    [{ ...valid(), exif: { iso: '125' } }, /exif\.iso/],
    [{ ...valid(), exif: { taken_at: 'ieri' } }, /exif\.taken_at/],
    [{ ...valid(), exif: { gps: '45,9' } }, /exif: campo sconosciuto "gps"/],
    [{ ...valid(), title: { it: 'x'.repeat(81) } }, /massimo 80/],
    [null, /chiave: valore/],
    [['a'], /chiave: valore/],
  ];
  for (const [input, pattern] of cases) {
    const { errors } = validateSidecar(input);
    assert.ok(
      errors.some((e) => pattern.test(e)),
      `expected ${pattern} in ${JSON.stringify(errors)}`,
    );
  }
});

test('sortPhotos: explicit order, then featured, then newest first', () => {
  const p = (id, taken_at, extra = {}) => ({ id, order: null, featured: false, exif: { taken_at }, ...extra });
  const sorted = sortPhotos([
    p('old', '2020-01-01T00:00:00'),
    p('new', '2026-01-01T00:00:00'),
    p('undated'),
    p('pinned', '2019-01-01T00:00:00', { order: 1 }),
    p('star', '2021-01-01T00:00:00', { featured: true }),
  ]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['pinned', 'star', 'new', 'old', 'undated'],
  );
});

test('targetEdges never upscales and keeps the source size when small', () => {
  assert.deepEqual(targetEdges(3000, [480, 960, 1600, 2400]), [480, 960, 1600, 2400]);
  assert.deepEqual(targetEdges(2000, [480, 960, 1600, 2400]), [480, 960, 1600, 2000]);
  assert.deepEqual(targetEdges(960, [480, 960, 1600, 2400]), [480, 960]);
  assert.deepEqual(targetEdges(300, [480, 960]), [300]);
  assert.deepEqual(scaledSize(3000, 2000, 960), { width: 960, height: 640 });
  assert.deepEqual(scaledSize(1600, 2400, 960), { width: 640, height: 960 });
});

test('resolveMediaBaseUrl: env, then config, then GitHub Pages', () => {
  const auto = { media: { baseUrl: 'auto' } };
  assert.equal(resolveMediaBaseUrl(auto, {}), null);
  assert.equal(resolveMediaBaseUrl(auto, { GITHUB_REPOSITORY: 'Some-User/fotografia' }), 'https://some-user.github.io/fotografia/');
  assert.equal(resolveMediaBaseUrl(auto, { GITHUB_REPOSITORY: 'user/user.github.io' }), 'https://user.github.io/');
  assert.equal(
    resolveMediaBaseUrl({ media: { baseUrl: 'https://media.example.com/foto' } }, { GITHUB_REPOSITORY: 'u/r' }),
    'https://media.example.com/foto/',
  );
  assert.equal(resolveMediaBaseUrl(auto, { MEDIA_BASE_URL: 'https://cdn.example.com/' }), 'https://cdn.example.com/');
  assert.throws(() => resolveMediaBaseUrl(auto, { MEDIA_BASE_URL: 'http://insecure.example.com/' }), /https/);
  assert.throws(() => resolveMediaBaseUrl(auto, { MEDIA_BASE_URL: 'not a url' }), /non valido/);
});

test('validateConfig rejects broken settings', () => {
  const base = () => ({
    site: { origin: 'https://www.example.com', path: '/fotografia/', author: 'A' },
    media: { baseUrl: 'auto' },
    images: { longEdges: [480, 960], avifQuality: 55, webpQuality: 80, sourceMaxEdge: 3000, sourceMaxBytes: 1 },
    budgets: { ovhBytes: 1, pagesWarnBytes: 1, pagesMaxBytes: 1, photosDirMaxBytes: 1 },
  });
  assert.doesNotThrow(() => validateConfig(base()));
  const broken = [
    (c) => (c.site.origin = 'http://www.example.com'),
    (c) => (c.site.origin = 'https://www.example.com/'),
    (c) => (c.site.path = 'fotografia'),
    (c) => (c.images.longEdges = [960, 480]),
    (c) => (c.images.longEdges = []),
    (c) => (c.images.avifQuality = 0),
    (c) => delete c.budgets.ovhBytes,
  ];
  for (const mutate of broken) {
    const config = base();
    mutate(config);
    assert.throws(() => validateConfig(config), /gallery\.config\.json/);
  }
});

test('templates escape values and refuse unknown names', () => {
  assert.equal(
    renderTemplate('<p title="{{a}}">{{{b}}}</p>', { a: '"><script>', b: '<b>ok</b>' }),
    '<p title="&quot;&gt;&lt;script&gt;"><b>ok</b></p>',
  );
  assert.throws(() => renderTemplate('{{missing}}', {}), /missing/);
  // Braces inside an inserted value are text, not a second placeholder.
  assert.equal(renderTemplate('{{{json}}}', { json: '{"x":"{{a}}"}', a: 'no' }), '{"x":"{{a}}"}');
  assert.equal(escapeHtml(`<a href='x'>&</a>`), '&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(jsonForScript({ x: '</script><!--' }).includes('<'), false);
  assert.deepEqual(JSON.parse(jsonForScript({ x: '</script>' })), { x: '</script>' });
});

test('the content security policy allows only what the page needs', () => {
  const csp = buildCsp({ siteOrigin: 'https://www.example.com', mediaOrigin: 'https://user.github.io' });
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /img-src 'self' data: https:\/\/www\.example\.com https:\/\/user\.github\.io;/);
  assert.match(csp, /connect-src 'self' https:\/\/user\.github\.io;/);
  assert.equal(/unsafe-inline|unsafe-eval|\*/.test(csp), false);
  assert.match(buildCsp({ siteOrigin: 'https://www.example.com', mediaOrigin: null }), /connect-src 'self';/);
});
