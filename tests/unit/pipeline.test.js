// Runs the real pipeline on synthetic photos: fixtures -> validation -> ingest -> build output.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, cp, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { before, after, test } from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import YAML from 'yaml';
import { loadConfig, ROOT } from '../../scripts/lib/config.js';
import { readEmbedded } from '../../scripts/lib/exif.js';
import { buildDerivatives, publishedAt } from '../../scripts/lib/images.js';
import { jpegExtras } from '../../scripts/lib/jpeg.js';
import { loadPhotos } from '../../scripts/lib/photos.js';
import { makeFixtures } from '../../scripts/make-fixtures.js';

const run = promisify(execFile);
let fixtures;
let config;
let tmp;

before(async () => {
  fixtures = await makeFixtures();
  config = await loadConfig();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'fotografia-'));
});
after(() => rm(tmp, { recursive: true, force: true }));

test('camera originals are rejected: metadata, GPS and missing texts are all reported', async () => {
  const { errors } = await loadPhotos(fixtures.originals, config);
  const forGps = errors.filter((e) => e.startsWith('alba-in-quota.jpg'));
  assert.ok(
    forGps.some((e) => /COORDINATE GPS/.test(e)),
    errors.join('\n'),
  );
  assert.ok(forGps.some((e) => /manca alba-in-quota\.yml/.test(e)));
  assert.ok(errors.some((e) => e.startsWith('lago-verticale.jpg') && /metadati incorporati/.test(e) && /numeri di serie/.test(e)));
});

test('ingested fixtures are valid and sorted', async () => {
  const { photos, errors } = await loadPhotos(fixtures.photos, config);
  assert.deepEqual(errors, []);
  assert.equal(photos.length, 5);
  assert.equal(photos[0].id, 'alba-in-quota'); // featured first
  assert.equal(photos[0].exif.camera, 'Fujifilm X-T50');
  assert.equal(photos[0].exif.exposure_time, 0.004);
});

test('ingest strips every metadata block, keeps shooting data in the sidecar and never overwrites texts', async () => {
  const out = path.join(tmp, 'ingested');
  const original = path.join(fixtures.originals, 'alba-in-quota.jpg');
  const { stdout } = await run('node', ['scripts/ingest.js', original, '--out', out, '--slug', 'prova-gps'], { cwd: ROOT });
  assert.match(stdout, /GPS trovate nell'originale e NON copiate/);

  const info = await sharp(path.join(out, 'prova-gps.jpg')).metadata();
  assert.equal(info.exif, undefined);
  assert.equal(info.xmp, undefined);
  assert.equal(info.iptc, undefined);
  assert.equal((await readEmbedded(path.join(out, 'prova-gps.jpg'))).hasGps, false);

  const sidecarPath = path.join(out, 'prova-gps.yml');
  const sidecar = YAML.parse(await readFile(sidecarPath, 'utf8'));
  assert.equal(sidecar.exif.camera, 'Fujifilm X-T50');
  assert.equal(sidecar.exif.taken_at, '2026-10-12T07:41:00');
  assert.equal(JSON.stringify(sidecar).toLowerCase().includes('gps'), false);
  assert.equal(JSON.stringify(sidecar).includes('TEST0000'), false, 'serial number must not be copied');

  // A fresh sidecar still has TODO markers, so it cannot be published by mistake.
  const { errors } = await loadPhotos(out, config);
  assert.ok(errors.some((e) => /TODO/.test(e)));

  await writeFile(sidecarPath, 'title: Mio titolo\nalt: Mio testo\n');
  await run('node', ['scripts/ingest.js', original, '--out', out, '--slug', 'prova-gps', '--force'], { cwd: ROOT });
  assert.equal(await readFile(sidecarPath, 'utf8'), 'title: Mio titolo\nalt: Mio testo\n');
});

test('loadPhotos flags orphans, bad names, oversized and stray files', async () => {
  const dir = path.join(tmp, 'broken');
  await cp(fixtures.photos, dir, { recursive: true });
  await cp(path.join(dir, 'lago-verticale.jpg'), path.join(dir, 'Bad Name.jpg'));
  await rm(path.join(dir, 'bosco-quadrato.jpg'));
  await writeFile(path.join(dir, 'note.txt'), 'x');
  await sharp({ create: { width: 3200, height: 100, channels: 3, background: '#000' } })
    .jpeg()
    .toFile(path.join(dir, 'troppo-grande.jpg'));
  await writeFile(path.join(dir, 'troppo-grande.yml'), 'title: x\nalt: y\n');
  const { errors } = await loadPhotos(dir, config);
  const has = (pattern) =>
    assert.ok(
      errors.some((e) => pattern.test(e)),
      `${pattern}\n${errors.join('\n')}`,
    );
  has(/Bad Name\.jpg: nome non valido/);
  has(/bosco-quadrato\.yml: nessuna immagine corrispondente/);
  has(/note\.txt: tipo di file non previsto/);
  has(/troppo-grande\.jpg: lato lungo 3200px/);
});

test('the build publishes metadata-free images and a manifest that matches the files', async () => {
  const out = path.join(tmp, 'dist');
  await run('node', ['scripts/build.js', '--photos', fixtures.photos, '--out', out], {
    cwd: ROOT,
    env: { ...process.env, MEDIA_BASE_URL: 'https://media.example.test/g/', GITHUB_REPOSITORY: '' },
  });
  const pages = path.join(out, 'site-pages');
  const manifest = JSON.parse(await readFile(path.join(pages, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.photos.length, 5);

  const first = manifest.photos[0];
  assert.deepEqual(first.exif, {
    camera: 'Fujifilm X-T50',
    lens: 'XF16-50mmF2.8-4.8 R LM WR',
    focal: '23 mm',
    focal35: '35 mm',
    aperture: 'f/8',
    shutter: '1/250 s',
    iso: 'ISO 125',
    filmSimulation: 'Classic Chrome',
  });
  assert.equal(first.takenAt, '2026-10-12T07:41:00');
  assert.match(first.lqip, /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/);
  assert.equal(JSON.stringify(manifest).toLowerCase().includes('gps'), false);

  for (const photo of manifest.photos) {
    for (const format of ['avif', 'webp']) {
      assert.ok(photo.sources[format].length >= 1);
      for (const source of photo.sources[format]) {
        const info = await sharp(path.join(pages, source.src)).metadata();
        assert.equal(info.width, source.w);
        assert.equal(info.height, source.h);
        assert.equal(info.exif, undefined, `${source.src} must not carry EXIF`);
        assert.equal(info.xmp, undefined);
        assert.ok(Math.max(info.width, info.height) <= 2400);
      }
    }
  }

  // The OVH skeleton holds no image at all and points at the media host.
  const ovh = path.join(out, 'site-ovh', 'fotografia');
  const files = await readdir(ovh, { recursive: true });
  assert.equal(
    files.some((f) => /\.(avif|webp|jpe?g|png)$/.test(f)),
    false,
  );
  assert.ok(files.includes('.htaccess'));
  // The folder's own policy header must name the image host, or the main site's policy would block it.
  const htaccess = await readFile(path.join(ovh, '.htaccess'), 'utf8');
  assert.match(
    htaccess,
    /<If "true">\s+Header always set Content-Security-Policy "default-src 'none';[^"]*connect-src 'self' https:\/\/media\.example\.test;[^"]*frame-ancestors 'none'"/,
  );
  assert.equal(htaccess.includes('{{'), false);
  for (const page of ['index.html', path.join('en', 'index.html')]) {
    const html = await readFile(path.join(ovh, page), 'utf8');
    assert.match(html, /"mediaBase":"https:\/\/media\.example\.test\/g\/"/);
    // Quotes are HTML-escaped inside the attribute; the browser decodes them.
    assert.match(html.replaceAll('&#39;', "'"), /connect-src 'self' https:\/\/media\.example\.test;/);
    assert.match(html, /content="index, follow"/);
    // Stable address: the skeleton is not re-uploaded when the cover photo changes.
    assert.match(html, /og:image" content="https:\/\/media\.example\.test\/g\/media\/share\.jpg"/);
    assert.equal(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")/.test(html), false, 'no inline scripts');
    assert.equal(/\sstyle="/.test(html), false, 'no inline styles');
  }
  assert.match(await readFile(path.join(pages, 'index.html'), 'utf8'), /content="noindex, follow"/);

  // Same input, same output: deploys of unchanged content are no-ops.
  const before = await readFile(path.join(pages, 'manifest.json'), 'utf8');
  await run('node', ['scripts/build.js', '--photos', fixtures.photos, '--out', out], {
    cwd: ROOT,
    env: { ...process.env, MEDIA_BASE_URL: 'https://media.example.test/g/' },
  });
  assert.equal(await readFile(path.join(pages, 'manifest.json'), 'utf8'), before);
});

test('sub-folders, links and non-pixel JPEG content are refused; OS files are ignored', async () => {
  const dir = path.join(tmp, 'sneaky');
  await cp(fixtures.photos, dir, { recursive: true });
  await mkdir(path.join(dir, '2026'));
  await cp(path.join(fixtures.originals, 'alba-in-quota.jpg'), path.join(dir, '2026', 'con-gps.jpg'));
  await writeFile(path.join(dir, '.DS_Store'), 'x');
  await writeFile(path.join(dir, '._lago-verticale.jpg'), 'x');

  const clean = await readFile(path.join(fixtures.photos, 'lago-verticale.jpg'));
  const segment = (marker, payload) => {
    const head = Buffer.alloc(4);
    head.writeUInt8(0xff, 0);
    head.writeUInt8(marker, 1);
    head.writeUInt16BE(payload.length + 2, 2);
    return Buffer.concat([head, Buffer.from(payload)]);
  };
  const inject = (extra) => Buffer.concat([clean.subarray(0, 2), extra, clean.subarray(2)]);
  const variants = {
    commento: [inject(segment(0xfe, 'Mario Rossi, via Roma 1')), /commento testuale/],
    profilo: [inject(segment(0xe2, 'ICC_PROFILE\0xx')), /profilo colore/],
    c2pa: [inject(segment(0xeb, 'JP\0\0manifest')), /APP11/],
    coda: [Buffer.concat([clean, Buffer.from('anteprima nascosta')]), /dopo la fine dell'immagine/],
  };
  for (const [name, [bytes]] of Object.entries(variants)) {
    await writeFile(path.join(dir, `${name}.jpg`), bytes);
    await writeFile(path.join(dir, `${name}.yml`), 'title: x\nalt: y\n');
  }
  assert.deepEqual(jpegExtras(clean), []);

  const { errors, photos } = await loadPhotos(dir, config);
  const has = (pattern) =>
    assert.ok(
      errors.some((e) => pattern.test(e)),
      `${pattern}\n${errors.join('\n')}`,
    );
  has(/^2026: in photos\/ non sono ammesse sottocartelle/);
  for (const [name, [, pattern]] of Object.entries(variants)) has(new RegExp(`^${name}\\.jpg: .*${pattern.source}`));
  assert.equal(
    errors.some((e) => /DS_Store|\._lago/.test(e)),
    false,
  );
  assert.equal(photos.length, 9); // every readable photo is still listed; errors are what blocks the build
});

test('ingest can clean a file that already sits in the photos folder', async () => {
  const dir = path.join(tmp, 'inplace');
  await mkdir(dir);
  await cp(path.join(fixtures.originals, 'alba-in-quota.jpg'), path.join(dir, 'alba-in-quota.jpg'));
  await run('node', ['scripts/ingest.js', path.join(dir, 'alba-in-quota.jpg'), '--out', dir], { cwd: ROOT });
  assert.deepEqual(jpegExtras(await readFile(path.join(dir, 'alba-in-quota.jpg'))), []);
  assert.equal((await readEmbedded(path.join(dir, 'alba-in-quota.jpg'))).hasGps, false);
});

test('the build refuses to wipe a folder that is not an earlier build', async () => {
  const dir = path.join(tmp, 'precious');
  await mkdir(dir);
  await writeFile(path.join(dir, 'tesi.docx'), 'x');
  await assert.rejects(run('node', ['scripts/build.js', '--photos', fixtures.photos, '--out', dir], { cwd: ROOT }), /non la cancello/);
  assert.equal(await readFile(path.join(dir, 'tesi.docx'), 'utf8'), 'x');
});

test('a build with invalid photos fails and says why', async () => {
  await assert.rejects(
    run('node', ['scripts/build.js', '--photos', fixtures.originals, '--out', path.join(tmp, 'never')], { cwd: ROOT }),
    /build interrotta/,
  );
});

test('with an empty cache, what is online already is not encoded again', async () => {
  const { photos } = await loadPhotos(fixtures.photos, config);
  const [photo] = photos;
  const small = { ...config, images: { ...config.images, longEdges: [480] } };
  const build = (name, published) => buildDerivatives(photo, small, path.join(tmp, name), path.join(tmp, `${name}-cache`), published);
  const { sources } = await build('first');
  const [avif, webp] = [sources.avif[0], sources.webp[0]];

  // A gallery that has the AVIF, recognisable because it was made in another way, and something else in place of the WebP.
  const online = await sharp(photo.filePath).resize(avif.w, avif.h, { fit: 'fill' }).avif({ quality: 10 }).toBuffer();
  let answer = { [`/foto/${avif.src}`]: online, [`/foto/${webp.src}`]: Buffer.from('<h1>Benvenuto</h1>') };
  const asked = [];
  const server = http.createServer((request, response) => {
    asked.push(request.url);
    response.statusCode = answer[request.url] ? 200 : 404;
    response.end(answer[request.url]);
  });
  await new Promise((resolve) => server.unref().listen(0, '127.0.0.1', resolve)); // unref: a test that fails must end too
  const base = `http://127.0.0.1:${server.address().port}/foto/`;
  const made = (name, { src }) => readFile(path.join(tmp, name, src.replace('media/', '')));

  const second = publishedAt(base);
  await build('second', second);
  assert.deepEqual(await made('second', avif), online);
  assert.deepEqual(await made('second', webp), await made('first', webp));
  assert.equal(second.count, 1);
  // With the files in the cache nothing is asked.
  asked.length = 0;
  await build('second', publishedAt(base));
  assert.deepEqual(asked, []);
  // An image of another size is not the right one; a photo that is not online is encoded.
  answer = { [`/foto/${avif.src}`]: await sharp(online).resize(100).avif().toBuffer() };
  await build('third', publishedAt(base));
  assert.deepEqual(await made('third', avif), await made('first', avif));
  // Nor is one that was cut short, an empty answer, or an image with something else in it.
  const wanted = { src: avif.src, format: 'avif', width: avif.w, height: avif.h };
  const signed = await sharp(online).withExif({ IFD0: { Artist: 'X' } }).avif().toBuffer(); // prettier-ignore
  for (const wrong of [online.subarray(0, online.length / 2), Buffer.alloc(0), signed]) {
    answer = { [`/foto/${avif.src}`]: wrong };
    assert.equal(await publishedAt(base)(wanted), null);
  }
  answer = { [`/foto/${avif.src}`]: online };
  assert.deepEqual(await publishedAt(base)(wanted), online);
  // The right image from another address is not taken: whoever sends elsewhere is not our gallery.
  const elsewhere = http.createServer((request, response) => response.writeHead(302, { location: `${base}${avif.src}` }).end());
  await new Promise((resolve) => elsewhere.unref().listen(0, '127.0.0.1', resolve));
  assert.equal(await publishedAt(`http://127.0.0.1:${elsewhere.address().port}/foto/`)(wanted), null);
  elsewhere.close();
  // A gallery that does not answer is asked once.
  await new Promise((resolve) => server.close(resolve));
  server.closeAllConnections();
  const away = publishedAt(base);
  await build('fourth', away);
  assert.deepEqual(await made('fourth', avif), await made('first', avif));
  assert.equal(await away({ src: avif.src, format: 'avif', width: avif.w, height: avif.h }), null);
});
