// Photographs that arrive in the private repository, on real git repositories made for the occasion: what goes on to the
// gallery, what waits and why, and what never leaves (GPS, serial numbers, the original).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import YAML from 'yaml';
import { loadConfig, ROOT } from '../../scripts/lib/config.js';
import { readEmbedded } from '../../scripts/lib/exif.js';
import { loadPhotos } from '../../scripts/lib/photos.js';
import { makeFixtures } from '../../scripts/make-fixtures.js';

const run = promisify(execFile);
let originals; // JPEGs as a camera makes them, with GPS and serial numbers
let config;
let tmp;
let inbox;
let photos;
let count = 0;

before(async () => {
  const fixtures = await makeFixtures();
  originals = fixtures.originals;
  config = await loadConfig();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'arrivo-'));
});
after(() => rm(tmp, { recursive: true, force: true }));

const git = async (dir, ...args) =>
  (await run('git', ['-C', dir, '-c', 'user.name=Prova', '-c', 'user.email=prova@example.com', ...args])).stdout.trim();

/** A fresh private repository and a gallery with one photograph in it. */
beforeEach(async () => {
  count += 1;
  inbox = path.join(tmp, `inbox-${count}`);
  photos = path.join(tmp, `photos-${count}`);
  await mkdir(inbox);
  await git(inbox, 'init', '-q', '-b', 'main');
  await writeFile(path.join(inbox, 'README.md'), '# Arrivo\n');
  await commit('Inizio');
  await run('node', ['scripts/ingest.js', path.join(originals, 'bosco-quadrato.jpg'), '--out', photos], { cwd: ROOT });
  await writeFile(
    path.join(photos, 'bosco-quadrato.yml'),
    'title:\n  it: Bosco quadrato\n  en: Square wood\nalt:\n  it: Un bosco\ntags: [bosco, nebbia]\nexif:\n  iso: 200\n',
  );
});

async function commit(message) {
  await git(inbox, 'add', '-A');
  await git(inbox, 'commit', '-q', '--allow-empty', '-m', message);
}
/** Puts files in the private repository, as the upload page of GitHub does: one commit, with a title and a text. */
async function send(files, message = 'Add files via upload') {
  for (const [name, from] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(inbox, name)), { recursive: true });
    if (from.endsWith?.('.jpg')) await copyFile(path.join(originals, from), path.join(inbox, name));
    else await writeFile(path.join(inbox, name), from);
  }
  await commit(message);
}
async function arrive() {
  const out = path.join(tmp, `out-${count}`);
  const { stdout } = await run('node', ['scripts/arrivo.js', '--inbox', inbox, '--out', out, '--photos', photos], { cwd: ROOT });
  const read = (name) => readFile(path.join(out, name), 'utf8');
  return {
    ...JSON.parse(await read('arrivo.json')),
    files: await read('files'),
    commit: await read('commit'),
    moves: (await read('moves')).split('\0').slice(0, -1),
    stdout,
  };
}
const sidecar = async (id) => YAML.parse(await readFile(path.join(photos, `${id}.yml`), 'utf8'));

const FOUR = `titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime
luogo: Alta Val Brembana
temi: nebbia, lago`;

test('one photograph and four lines in the box of the commit: ready for the gallery, clean', async () => {
  await send({ 'DSCF 1234.JPG': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  const { ready, stopped, files, commit: message, moves } = await arrive();
  assert.deepEqual(stopped, []);
  assert.equal(ready.length, 1);
  assert.equal(ready[0].id, 'lago-nero-all-alba');
  assert.match(ready[0].notes.join('\n'), /coordinate GPS: nella galleria non ci sono/);
  assert.match(ready[0].notes.join('\n'), /«lago» è un tema nuovo/);
  assert.equal(files, 'photos/lago-nero-all-alba.jpg\nphotos/lago-nero-all-alba.yml\n');
  assert.equal(message, "Foto: Lago Nero all'alba\n");
  assert.deepEqual(moves, ['DSCF 1234.JPG', 'pubblicate/lago-nero-all-alba.jpg']);

  // Nothing of the original but its pixels and the shooting data.
  const jpg = path.join(photos, 'lago-nero-all-alba.jpg');
  const info = await sharp(jpg).metadata();
  assert.deepEqual([info.exif, info.xmp, info.iptc], [undefined, undefined, undefined]);
  assert.ok(Math.max(info.width, info.height) <= config.images.sourceMaxEdge);
  const embedded = await readEmbedded(jpg);
  assert.deepEqual([embedded.hasGps, embedded.serialKeys], [false, []]);
  const text = await readFile(path.join(photos, 'lago-nero-all-alba.yml'), 'utf8');
  assert.doesNotMatch(text, /gps|serial|DSCF/i);
  const data = YAML.parse(text);
  assert.deepEqual(data.title, { it: "Lago Nero all'alba", en: '' });
  assert.equal(data.location, 'Alta Val Brembana');
  assert.deepEqual(data.tags, ['nebbia', 'lago']);
  assert.equal(data.exif.camera, 'Fujifilm X-T50');
  assert.equal(data.exif.exposure_time, 0.004);
  // The gallery is whole: the new photograph and the one that was there.
  const { errors, photos: all } = await loadPhotos(photos, config);
  assert.deepEqual(errors, []);
  assert.equal(all.length, 2);
});

test('a photograph that lacks something waits and says what, the others go on', async () => {
  await send({ 'uno.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Uno');
  await send({ 'due.jpg': 'lago-verticale.jpg' }, 'Due\n\ndescrizione: La seconda');
  await send({ 'rotta.jpg': 'non è una foto' }, 'Rotta\n\ndescrizione: La terza');
  await send({ 'negativo.raf': 'raw' });
  const { ready, stopped } = await arrive();
  assert.deepEqual(
    ready.map(({ id }) => id),
    ['due'],
  );
  const why = Object.fromEntries(stopped.map(({ name, reasons }) => [name, reasons.join('; ')]));
  assert.match(why['uno.jpg'], /^manca la descrizione/);
  assert.match(why['rotta.jpg'], /non riesco ad aprire l'immagine/);
  assert.match(why['negativo.raf'], /RAW/);
  // What was already written is not asked for again.
  assert.equal(stopped.find(({ name }) => name === 'uno.jpg').template, 'titolo: Uno\ndescrizione:\nluogo:\ntemi:\n');
  assert.deepEqual((await readdir(photos)).sort(), ['bosco-quadrato.jpg', 'bosco-quadrato.yml', 'due.jpg', 'due.yml']);
});

test('a text file with the name of the photograph completes or corrects the commit', async () => {
  await send({ 'Lago Nero.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Lgo Nero\nluogo: Gleno');
  assert.equal((await arrive()).stopped.length, 1);
  await send({ 'lago nero.txt': 'titolo: Lago Nero\ndescrizione: Un lago\nluogo:\n' }, 'Create lago nero.txt');
  const { ready, stopped, orphans, moves } = await arrive();
  assert.deepEqual([stopped, orphans], [[], []]);
  assert.equal(ready[0].id, 'lago-nero');
  const data = await sidecar('lago-nero');
  assert.equal(data.title.it, 'Lago Nero');
  assert.equal(data.location, 'Gleno'); // an empty line does not erase what was there
  assert.deepEqual(moves, ['Lago Nero.jpg', 'pubblicate/lago-nero.jpg', 'lago nero.txt', '']);
});

test('several photographs in one go, each under its own name; without names they wait', async () => {
  const both = { 'viaggio/Primo.jpg': 'alba-in-quota.jpg', 'viaggio/secondo.jpg': 'lago-verticale.jpg' };
  await send(both, `Viaggio\n\n${FOUR}`);
  const unnamed = await arrive();
  assert.equal(unnamed.ready.length, 0);
  assert.match(unnamed.stopped[0].reasons[0], /sono arrivate 2 foto insieme/);

  // Sent again with the right words: the last commit is the one that counts.
  await writeFile(path.join(inbox, 'viaggio/Primo.jpg'), await readFile(path.join(originals, 'cresta-panoramica.jpg')));
  await writeFile(path.join(inbox, 'viaggio/secondo.jpg'), await readFile(path.join(originals, 'nebbia-a-valle.jpg')));
  await commit('Viaggio\n\nPrimo.jpg\ntitolo: Il primo\ndescrizione: Uno\n\nsecondo\ntitolo: Il secondo\ndescrizione: Due');
  const { ready, stopped, commit: message } = await arrive();
  assert.deepEqual(stopped, []);
  assert.deepEqual(
    ready.map(({ id }) => id),
    ['il-primo', 'il-secondo'],
  );
  assert.equal(message, 'Foto: 2 dal repository di arrivo\n\n- Il primo\n- Il secondo\n');
});

test('two photographs cannot have the same address, and one can take the place of another only if asked to', async () => {
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, 'Bosco quadrato\n\ndescrizione: Un altro bosco');
  const before = await readFile(path.join(photos, 'bosco-quadrato.jpg'));
  const refused = await arrive();
  assert.match(refused.stopped[0].reasons.join('\n'), /stesso titolo di «Bosco quadrato»[\s\S]*sostituisce: bosco-quadrato/);
  assert.deepEqual(await readFile(path.join(photos, 'bosco-quadrato.jpg')), before);

  await send({ 'a.txt': 'sostituisce: Bosco quadrato\ndescrizione: Un bosco visto meglio' });
  const { ready, stopped } = await arrive();
  assert.deepEqual(stopped, []);
  assert.equal(ready[0].replaces, true);
  assert.notDeepEqual(await readFile(path.join(photos, 'bosco-quadrato.jpg')), before);
  const data = await sidecar('bosco-quadrato');
  // The texts that were not written again are the ones that were there; the shooting data are those of the new file.
  assert.deepEqual(data.title, { it: 'Bosco quadrato', en: 'Square wood' });
  assert.equal(data.alt.it, 'Un bosco visto meglio');
  assert.deepEqual(data.tags, ['bosco', 'nebbia']);
  assert.equal(data.exif.iso, 125);
});

test('run again after a stop halfway, a photograph already in the gallery is only filed away', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  await arrive();
  const { ready, stopped, files, moves } = await arrive();
  assert.deepEqual(stopped, []);
  assert.equal(ready[0].already, true);
  assert.equal(files, '');
  assert.deepEqual(moves, ['x.jpg', 'pubblicate/lago-nero-all-alba.jpg']);
});

test('optional lines: date, film, hidden, in front', async () => {
  await send(
    { 'x.jpg': 'alba-in-quota.jpg' },
    `${FOUR.replace('titolo: ', '')}\ndata: 1/2/2025 06:30\npellicola: Classic Chrome\nnascosta: sì\nin evidenza: sì\ntitolo inglese: Black Lake at dawn`,
  );
  const { ready } = await arrive();
  const data = await sidecar('lago-nero-all-alba');
  assert.equal(ready[0].hidden, true);
  assert.equal(data.hidden, true);
  assert.equal(data.featured, true);
  assert.equal(data.title.en, 'Black Lake at dawn');
  assert.equal(data.exif.taken_at, '2025-02-01T06:30:00');
  assert.equal(data.exif.film_simulation, 'Classic Chrome');
});

test('nothing waits: nothing happens; a gallery with a problem of its own is left alone', async () => {
  const quiet = await arrive();
  assert.deepEqual([quiet.ready, quiet.stopped, quiet.files, quiet.moves], [[], [], '', []]);
  assert.match(quiet.stdout, /Nessuna foto in attesa/);

  await writeFile(path.join(photos, 'orfano.yml'), 'title: x\nalt: y\n');
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  await assert.rejects(arrive(), /La galleria ha già un problema/);
  assert.equal(await readFile(path.join(tmp, `out-${count}`, 'spedizione'), 'utf8'), 'preparazione\n');
  assert.equal((await readdir(photos)).includes('lago-nero-all-alba.jpg'), false);
});
