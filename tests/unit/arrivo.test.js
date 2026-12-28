// Photographs that arrive in the private repository, on real git repositories made for the occasion: what goes on to the
// gallery, what waits and why, and what never leaves (GPS, serial numbers, the original).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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
  config = await loadConfig();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'arrivo-'));
  originals = (await makeFixtures(path.join(tmp, 'fixtures'))).originals;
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
    'title:\n  it: Bosco quadrato\n  en: Square wood\nalt:\n  it: Un bosco\ntags: [bosco, nebbia]\nexif:\n  iso: 200\n  film_simulation: Classic Chrome\n',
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
/** Files away what is ready, as the step after this one does. */
async function file({ ready }) {
  for (const { photo, note, id } of ready) {
    await mkdir(path.join(inbox, 'pubblicate'), { recursive: true });
    await git(inbox, 'mv', photo, `pubblicate/${id}.jpg`);
    if (note) await git(inbox, 'rm', '-q', note);
  }
  await commit('Pubblicate: originali archiviati');
}
async function arrive() {
  const out = path.join(tmp, `out-${count}`);
  await rm(out, { recursive: true, force: true });
  const { stdout } = await run('node', ['scripts/arrivo.js', '--inbox', inbox, '--out', out, '--photos', photos], { cwd: ROOT });
  const read = (name) => readFile(path.join(out, name), 'utf8');
  const results = JSON.parse(await read('arrivo.json'));
  return {
    ...results,
    ids: results.ready?.map(({ id }) => id),
    why: Object.fromEntries((results.stopped ?? []).map(({ photo, reasons }) => [photo, reasons.join('; ')])),
    files: await read('files'),
    sent: (await readdir(path.join(out, 'photos'))).sort(),
    commit: await read('commit'),
    moves: (await read('moves')).split('\0').slice(0, -1),
    stdout,
  };
}
const sidecar = async (id) => YAML.parse(await readFile(path.join(photos, `${id}.yml`), 'utf8'));
const blob = (name) => git(inbox, 'rev-parse', `HEAD:${name}`);

const FOUR = `titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime
luogo: Alta Val Brembana
temi: nebbia, lago`;

test('one photograph and four lines in the box of the commit: ready for the gallery, clean', async () => {
  await send({ 'DSCF 1234.JPG': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  const { ready, stopped, files, sent, commit: message, moves } = await arrive();
  assert.deepEqual(stopped, []);
  assert.equal(ready.length, 1);
  assert.equal(ready[0].id, 'lago-nero-all-alba');
  assert.equal(ready[0].sha, await git(inbox, 'rev-parse', 'HEAD'));
  assert.match(ready[0].notes.join('\n'), /coordinate GPS: nella galleria non ci sono/);
  assert.match(ready[0].notes.join('\n'), /«lago» è un tema nuovo/);
  assert.equal(files, 'photos/lago-nero-all-alba.jpg\nphotos/lago-nero-all-alba.yml\n');
  assert.deepEqual(sent, ['lago-nero-all-alba.jpg', 'lago-nero-all-alba.yml']);
  assert.equal(message, "Foto: Lago Nero all'alba\n");
  assert.deepEqual(moves, ['DSCF 1234.JPG', await blob('DSCF 1234.JPG'), 'pubblicate/lago-nero-all-alba.jpg']);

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
  await send({ 'due.jpg': 'lago-verticale.jpg' }, 'Add files via upload\n\ntitolo: Due\ndescrizione: La seconda');
  await send({ 'rotta.jpg': 'non è una foto' }, 'Add files via upload\n\ntitolo: Rotta\ndescrizione: La terza');
  await send({ 'negativo.raf': 'raw', 'iphone.HEIC': 'heic', '.DS_Store': 'x' });
  const { ids, stopped, why, sent } = await arrive();
  assert.deepEqual(ids, ['due']);
  assert.match(why['uno.jpg'], /^manca la descrizione/);
  assert.match(why['rotta.jpg'], /non riesco ad aprire l'immagine/);
  assert.match(why['negativo.raf'], /RAW/);
  assert.match(why['iphone.HEIC'], /HEIC/);
  assert.equal(stopped.length, 4);
  // What was already written is not asked for again.
  assert.equal(stopped.find(({ name }) => name === 'uno.jpg').template, 'titolo: Uno\ndescrizione:\nluogo:\ntemi:\n');
  assert.deepEqual(sent, ['due.jpg', 'due.yml']);
  assert.deepEqual((await readdir(photos)).sort(), ['bosco-quadrato.jpg', 'bosco-quadrato.yml', 'due.jpg', 'due.yml']);

  // Exported again under the same name, without words: those it had are still there.
  await send({ 'rotta.jpg': 'cresta-panoramica.jpg' });
  assert.ok((await arrive()).ids.includes('rotta'));
});

test('the two boxes filled as they come: nothing is published on a guess, but the guess is ready', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, 'Lago Nero\n\nUn lago tra le cime');
  const { ids, stopped } = await arrive();
  assert.deepEqual(ids, []);
  assert.equal(stopped[0].template, 'titolo: Lago Nero\ndescrizione: Un lago tra le cime\nluogo:\ntemi:\n');
});

test('a text file with the name of the photograph completes or corrects the commit', async () => {
  await send({ 'Lago Nero.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Lgo Nero\nluogo: Gleno\nnota: di Mario');
  const { stopped: first } = await arrive();
  assert.match(first[0].template, /\n# nota: di Mario\n$/);
  await send({ 'lago nero.txt': 'titolo: Lago Nero\ndescrizione: Un lago\nluogo:\n# nota: di Mario\n' }, 'Create lago nero.txt');
  const { ready, stopped, orphans, moves } = await arrive();
  assert.deepEqual([stopped, orphans], [[], []]);
  assert.equal(ready[0].id, 'lago-nero');
  assert.equal(ready[0].sha, await git(inbox, 'rev-parse', 'HEAD'));
  const data = await sidecar('lago-nero');
  assert.equal(data.title.it, 'Lago Nero');
  assert.equal(data.location, ''); // what was taken away is gone, though the commit still says it
  assert.deepEqual(moves, [
    'Lago Nero.jpg',
    await blob('Lago Nero.jpg'),
    'pubblicate/lago-nero.jpg',
    'lago nero.txt',
    await blob('lago nero.txt'),
    '',
  ]);
});

test('the same file sent again only to write the lines: they count, though nothing changed', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' });
  assert.equal((await arrive()).stopped.length, 1);
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  assert.equal(await git(inbox, 'show', '--name-only', '--format='), '', 'the commit is empty');
  assert.deepEqual((await arrive()).ids, ['lago-nero-all-alba']);
  // And the newest words win, wherever they were written: whole, or after a yes.
  await send({ 'x.txt': 'titolo: Lgo\ndescrizione: Un lago\nluogo: Gleno' }, 'Create x.txt');
  assert.equal((await arrive()).ready[0].title, 'Lgo');
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Lago');
  const { stopped } = await arrive();
  assert.equal(stopped[0].template, 'titolo: Lago\ndescrizione: Un lago\nluogo: Gleno\ntemi: nebbia, lago\n');
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Lago\ndescrizione: Un altro lago');
  assert.deepEqual((await arrive()).ready[0].shown, { title: { it: 'Lago' }, alt: { it: 'Un altro lago' } });
});

test('several photographs in one go, each under its own name; without the right name they wait', async () => {
  const both = { 'viaggio/Primo.jpg': 'alba-in-quota.jpg', 'viaggio/secondo.jpg': 'lago-verticale.jpg' };
  await send(both, `Viaggio\n\n${FOUR}`);
  const unnamed = await arrive();
  assert.equal(unnamed.ready.length, 0);
  assert.match(unnamed.stopped[0].reasons[0], /sono arrivate 2 foto insieme/);

  await writeFile(path.join(inbox, 'viaggio/Primo.jpg'), await readFile(path.join(originals, 'cresta-panoramica.jpg')));
  await writeFile(path.join(inbox, 'viaggio/secondo.jpg'), await readFile(path.join(originals, 'nebbia-a-valle.jpg')));
  await commit(
    'Viaggio\n\nluogo: Gleno\n\nPrimo.jpg\ntitolo: Il primo\ndescrizione: Uno\n\nsecond.jpg\ntitolo: Il secondo\ndescrizione: Due',
  );
  const { ids, why, stopped } = await arrive();
  assert.deepEqual(ids, ['il-primo']);
  assert.deepEqual((await sidecar('il-primo')).title, { it: 'Il primo', en: '' });
  assert.match(why['viaggio/secondo.jpg'], /righe per «second\.jpg», ma in questo caricamento non c'è una foto con questo nome/);
  assert.equal(stopped[0].template, 'titolo: Il secondo\ndescrizione: Due\nluogo: Gleno\ntemi:\n');

  await send({ 'viaggio/secondo.txt': stopped[0].template }, 'Create secondo.txt');
  const done = await arrive();
  assert.deepEqual(done.stopped, []);
  assert.equal(done.ready[1].id, 'il-secondo');
});

test('two photographs cannot have the same address, and one can take the place of another only if asked to', async () => {
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Bosco quadrato\ndescrizione: Un altro bosco');
  await send(
    { 'b.jpg': 'lago-verticale.jpg', 'c.jpg': 'nebbia-a-valle.jpg' },
    'Due\n\nb\ntitolo: Lago\ndescrizione: b\n\nc\ntitolo: lago!\ndescrizione: c',
  );
  const before = await readFile(path.join(photos, 'bosco-quadrato.jpg'));
  const { ids, why } = await arrive();
  assert.deepEqual(ids, ['lago']);
  assert.match(why['a.jpg'], /stesso titolo di «Bosco quadrato»[\s\S]*sostituisce: bosco-quadrato/);
  assert.match(why['c.jpg'], /stesso titolo di un'altra foto arrivata adesso, «Lago»/);
  assert.deepEqual(await readFile(path.join(photos, 'bosco-quadrato.jpg')), before);
});

test('one that takes the place of another keeps what was not written again', async () => {
  // The title of the commit is not the title of the photograph.
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, 'Versione migliore\n\nsostituisce: Bosco quadrato\ndescrizione: Un bosco visto meglio');
  const { ready, stopped } = await arrive();
  assert.deepEqual(stopped, []);
  const data = await sidecar('bosco-quadrato');
  assert.deepEqual(data.title, { it: 'Bosco quadrato', en: 'Square wood' });
  assert.equal(data.alt.it, 'Un bosco visto meglio');
  assert.deepEqual(data.tags, ['bosco', 'nebbia']);
  // The shooting data are those of the new file, but the film: no file says it.
  assert.equal(data.exif.iso, 125);
  assert.equal(data.exif.film_simulation, 'Classic Chrome');
  assert.equal(ready[0].already, false);
  assert.deepEqual(ready[0].shown.title, { it: 'Bosco quadrato', en: 'Square wood' });

  await send(
    { 'z.jpg': 'lago-verticale.jpg' },
    'Add files via upload\n\nsostituisce: https://www.andreacastagna.info/fotografia/#foto=bosco',
  );
  assert.match((await arrive()).why['z.jpg'], /non trovo nella galleria la foto da sostituire[\s\S]*scrivi il suo titolo/);
});

test('a title that has passed from one photograph to another: which one to replace is asked', async () => {
  // Published as "Alba" and then renamed; the one that is called "Alba" now has another address.
  const put = async (id, title) => {
    await copyFile(path.join(photos, 'bosco-quadrato.jpg'), path.join(photos, `${id}.jpg`));
    await writeFile(path.join(photos, `${id}.yml`), `title:\n  it: ${title}\nalt:\n  it: x\n`);
  };
  await put('alba', 'Vecchia');
  await put('alba-2', 'Alba');
  const before = await readFile(path.join(photos, 'alba.jpg'));
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\nsostituisce: Alba');
  assert.match((await arrive()).why['a.jpg'], /«sostituisce: #foto=alba» per «Vecchia», «sostituisce: #foto=alba-2» per «Alba»/);
  assert.deepEqual(await readFile(path.join(photos, 'alba.jpg')), before);
  await send({ 'a.txt': 'sostituisce: #foto=alba-2' }, 'Create a.txt');
  assert.deepEqual((await arrive()).ids, ['alba-2']);
  assert.deepEqual(await readFile(path.join(photos, 'alba.jpg')), before);
  // By the title it has now, when that can only be one; and a new photograph with the old title is told the truth.
  await send({ 'b.jpg': 'lago-verticale.jpg' }, 'Add files via upload\n\nsostituisce: Vecchia');
  const renamed = await arrive();
  assert.ok(renamed.ids.includes('alba'));
  await file(renamed);
  await send({ 'c.jpg': 'nebbia-a-valle.jpg' }, 'Add files via upload\n\ntitolo: Alba\ndescrizione: x');
  assert.match((await arrive()).why['c.jpg'], /c'è già «Vecchia», che all'inizio aveva questo titolo[\s\S]*«sostituisce: #foto=alba»/);
});

test('run again after a stop halfway, a photograph already in the gallery is only filed away', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  await arrive();
  const { ready, stopped, files, sent, moves } = await arrive();
  assert.deepEqual(stopped, []);
  assert.equal(ready[0].already, true);
  assert.deepEqual([files, sent], ['', []]);
  assert.deepEqual(moves, ['x.jpg', await blob('x.jpg'), 'pubblicate/lago-nero-all-alba.jpg']);
});

test('new words for a photograph that is already there are never thrown away in silence', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  await file(await arrive());
  // The same photograph, the same title, another description.
  await send({ 'y.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR.replace('Lago alpino', 'Laghetto')}`);
  const { why, stopped } = await arrive();
  assert.match(
    why['y.jpg'],
    /è già nella galleria, con altri testi[\s\S]*cancella questa foto da qui[\s\S]*sostituisce: lago-nero-all-alba/,
  );
  // The line alone would leave out the words written before: it is asked, not guessed.
  await send({ 'y.txt': 'sostituisce: lago-nero-all-alba' }, 'Create y.txt');
  assert.match((await arrive()).why['y.jpg'], /prima avevi scritto anche «titolo», «descrizione»/);
  await send({ 'y.txt': `${stopped[0].template}sostituisce: lago-nero-all-alba` }, 'Update y.txt');
  const { ready, files } = await arrive();
  assert.equal(ready[0].already, false);
  assert.match(files, /lago-nero-all-alba\.yml/);
  assert.equal((await sidecar('lago-nero-all-alba')).alt.it, 'Laghetto con il riflesso delle cime');
});

test('what is taken away in the page is not published, whatever it was', async () => {
  const words =
    'titolo: Prova\nluogo: Via Roma 12, casa di Mario\ndidascalia: Mario nel suo giardino\ndata: ottobre 2026\nsostituisce: Nessuna';
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${words}`);
  const { stopped } = await arrive();
  assert.match(stopped[0].reasons.join(), /non capisco la data[\s\S]*togli la riga/);
  assert.match(stopped[0].template, /luogo: Via Roma 12, casa di Mario\n/); // it is all there, to be decided upon
  await send({ 'x.txt': 'titolo: Prova\ndescrizione: Un giardino\nluogo:\n# temi: Mario\n' }, 'Create x.txt');
  const { ids, why } = await arrive();
  assert.deepEqual([ids, why], [['prova'], {}]);
  assert.doesNotMatch(await readFile(path.join(photos, 'prova.yml'), 'utf8'), /Mario|Roma/);
});

test('another photograph under the name of one that waits does not get its words', async () => {
  await send(
    { 'image.jpg': 'alba-in-quota.jpg' },
    'Add files via upload\n\ntitolo: Festa\nluogo: casa di Mario\ndidascalia: Il compleanno di Mario',
  );
  assert.equal((await arrive()).stopped.length, 1);
  await send({ 'image.jpg': 'lago-verticale.jpg' }, 'Add files via upload\n\ntitolo: Lago\ndescrizione: Un lago');
  assert.deepEqual((await arrive()).ready[0].shown, { title: { it: 'Lago' }, alt: { it: 'Un lago' } });
});

test('lines that say of no photograph are not lost in silence', async () => {
  const head = () => git(inbox, 'rev-parse', 'HEAD');
  await send({ 'a.jpg': 'alba-in-quota.jpg', 'b.jpg': 'lago-verticale.jpg' });
  assert.deepEqual((await arrive()).unheard, []);
  // The same file sent again, when two wait: nothing says which one it was.
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  const lost = [await head()];
  // Also when something else has come after it, and when they were written beside a file that has nothing to do with it.
  await send({ 'README.md': '# Ciao\n' }, 'Update README.md\n\nnascosta: sì');
  lost.unshift(await head());
  await send({ 'a.txt': 'titolo: Uno\ndescrizione: x' }, 'Create a.txt');
  const done = await arrive();
  assert.deepEqual([done.ids, done.unheard], [['uno'], lost]);
  await file(done);
  assert.deepEqual((await arrive()).unheard, []); // it has been said
});

test('the same files sent again together, each under its name: the lines count, those above the names too', async () => {
  const both = { 'a.jpg': 'alba-in-quota.jpg', 'b.jpg': 'lago-verticale.jpg' };
  const words = 'a.jpg\ntitolo: Uno\ndescrizione: x\n\nb.jpg\ntitolo: Due\ndescrizione: x';
  await send(both, `Add files via upload\n\nAspettate il permesso di Mario\n\n${words}`);
  assert.equal((await arrive()).stopped.length, 2);
  await send(both, `Add files via upload\n\nluogo: Gleno\n\n${words}`);
  const { ready, unheard } = await arrive();
  assert.deepEqual(
    ready.map(({ title, shown }) => [title, shown.location]),
    [
      ['Uno', 'Gleno'],
      ['Due', 'Gleno'],
    ],
  );
  assert.deepEqual(unheard, []);
});

test('what is written in the message of the page counts with the page', async () => {
  const page = 'titolo: Uno\ndescrizione: x\nluogo:\ntemi:\n';
  let n = 0;
  /** One photograph, its page, and the message of the commit that saves the page. */
  const answer = async (message, files = {}, first = 'Add files via upload') => {
    n += 1;
    const photo = `${n}.jpg`;
    await send({ [photo]: 'alba-in-quota.jpg' }, first);
    await send({ [`${photo}.txt`]: page.replace('Uno', `Prova ${n}`), ...files }, message.replaceAll('X', photo));
    if (n % 2) await send({ [`altro-${n}.txt`]: 'x' }); // something else has come before the work began
    const { ready, stopped, why } = await arrive();
    return { ready: ready.find((one) => one.photo === photo), why: why[photo], stopped: stopped.find((one) => one.photo === photo) };
  };
  for (let twice = 0; twice < 2; twice += 1) {
    for (const message of ['Create X.txt\n\nnascosta: sì', 'Create X.txt\n\nX\nnascosta: sì']) {
      const { why, stopped } = await answer(message);
      assert.match(why, /resta qui e non la vede nessuno/, message);
      assert.match(stopped.template, /^titolo: Prova \d+\ndescrizione: x\n[\s\S]*nascosta: sì\n$/);
    }
    for (const message of ['Create X.txt\n\nAspetta a pubblicarla', 'Non pubblicare ancora'])
      assert.match((await answer(message)).why, /non so se vuoi nasconderla/, message);
    assert.match((await answer('Create X.txt\n\ntitolo: Un altro')).why, /la voce «titolo» c'è due volte/);
    assert.equal((await answer('Create X.txt\n\nluogo: Gleno')).ready.shown.location, 'Gleno');
    const { ready } = await answer('Create X.txt\n\nEcco le righe\n# un appunto');
    assert.match(ready.notes.join(), /non ho usato quello che hai scritto nel riquadro: «Ecco le righe»/);
  }

  // Everything in one upload: the photograph, its text, and the message.
  await send({ 'insieme.jpg': 'lago-verticale.jpg', 'insieme.txt': 'titolo: Insieme\ndescrizione: x' }, 'x\n\nnascosta: sì');
  const together = await arrive();
  assert.match(together.why['insieme.jpg'], /resta qui e non la vede nessuno/);
  // The next answer is a new one: what was said before is over.
  await send({ 'insieme.txt': 'titolo: Insieme\ndescrizione: xx' }, 'Update insieme.txt');
  assert.ok((await arrive()).ids.includes('insieme'));
});

test('a title of the commit that asks to wait is asked about, one that is the title of the photograph is not', async () => {
  await send({ 'a.jpg': 'alba-in-quota.jpg' }, `Non pubblicare ancora\n\n${FOUR}`);
  const { why, stopped } = await arrive();
  assert.match(why['a.jpg'], /non so se vuoi nasconderla \(«Non pubblicare ancora»\)/);
  assert.equal(stopped[0].template, `${FOUR}\nnascosta:\n# Non pubblicare ancora\n`);
  await send({ 'a.jpg.txt': stopped[0].template.replace('nascosta:', 'nascosta: no') }, 'Create a.jpg.txt');
  assert.deepEqual((await arrive()).ids, ['lago-nero-all-alba']);
  await send({ 'b.jpg': 'lago-verticale.jpg' }, 'Privata\n\ntitolo: Privata\ndescrizione: Un cartello su un cancello');
  assert.ok((await arrive()).ids.includes('privata'));
});

test('two photographs with the same name and another ending: each has its own page', async () => {
  await send({ 'IMG_1.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Il jpg');
  await sharp(path.join(originals, 'lago-verticale.jpg')).png().toFile(path.join(inbox, 'IMG_1.png'));
  await send({}, 'Add files via upload\n\ntitolo: Il png');
  const { stopped } = await arrive();
  assert.deepEqual(
    stopped.map(({ page }) => page),
    [
      { path: 'IMG_1.jpg.txt', exists: false },
      { path: 'IMG_1.png.txt', exists: false },
    ],
  );
  // A text that does not say which one is asked about, and goes on being asked about when one of them has gone.
  await send({ 'IMG_1.txt': 'titolo: Il jpg\ndescrizione: Quello in jpg' }, 'Create IMG_1.txt');
  const both = await arrive();
  assert.deepEqual([both.ids, both.orphans], [[], []]);
  for (const photo of ['IMG_1.jpg', 'IMG_1.png']) assert.match(both.why[photo], /«IMG_1\.txt» può parlare di più di una foto/);
  await send({ 'IMG_1.jpg.txt': 'titolo: Il jpg\ndescrizione: Quello in jpg' }, 'Create IMG_1.jpg.txt');
  const one = await arrive();
  assert.deepEqual([one.ids, one.ready[0].photo], [['il-jpg'], 'IMG_1.jpg']);
  await file(one);
  assert.match((await arrive()).why['IMG_1.png'], /può parlare di più di una foto/);
  await send({ 'IMG_1.png.txt': 'titolo: Il png\ndescrizione: Quello in png' }, 'Create IMG_1.png.txt');
  const two = await arrive();
  assert.deepEqual([two.ids, two.ready[0].photo, two.orphans], [['il-png'], 'IMG_1.png', ['IMG_1.txt']]);
});

test('formats that cannot be read: one message, with the lines ready to be used again', async () => {
  await send({ 'IMG_1.HEIC': 'heic' }, `Add files via upload\n\n${FOUR}`);
  const { stopped, unheard } = await arrive();
  assert.deepEqual([stopped[0].broken, stopped[0].template, unheard], [true, `${FOUR}\n`, []]);
  // A RAW beside its JPEG asks for nothing: the words are those of the JPEG.
  await send({ 'DSCF1.JPG': 'alba-in-quota.jpg', 'DSCF1.RAF': 'raw' }, `Add files via upload\n\n${FOUR}`);
  const { ids, why } = await arrive();
  assert.deepEqual(ids, ['lago-nero-all-alba']);
  assert.equal(why['DSCF1.RAF'], 'è un RAW');
});

test('a text that was not saved in UTF-8 is shown before it is used', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' });
  await send({ 'x.txt': Buffer.from('titolo: La citt\xe0\ndescrizione: Una citt\xe0 di notte', 'latin1') }, 'Create x.txt');
  const { why, stopped } = await arrive();
  assert.match(why['x.jpg'], /non è salvato in UTF-8/);
  assert.equal(stopped[0].template, 'titolo: La città\ndescrizione: Una città di notte\nluogo:\ntemi:\n');
});

test('the words of another photograph with the same file name are left alone', async () => {
  // Camera names come back: the first DSCF0001 has been filed away with its words.
  await send({ 'DSCF0001.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  await file(await arrive());
  await send({ 'DSCF0001.jpg': 'lago-verticale.jpg' });
  assert.match((await arrive()).why['DSCF0001.jpg'], /manca il titolo/);
  // A text left over from somewhere does not beat the words that came with the photograph...
  await git(inbox, 'rm', '-q', 'DSCF0001.jpg');
  await send({ 'DSCF0001.txt': 'titolo: Vecchio\ndescrizione: Vecchia\nluogo: Gleno' }, 'Create DSCF0001.txt');
  await send({ 'DSCF0001.jpg': 'lago-verticale.jpg' }, 'Add files via upload\n\ntitolo: Bosco nuovo\ndescrizione: Un bosco');
  const { ready, orphans } = await arrive();
  assert.deepEqual([ready[0].title, ready[0].note, ready[0].shown.location], ['Bosco nuovo', undefined, undefined]);
  assert.deepEqual(orphans, ['DSCF0001.txt']);
  // While that photograph waits for a word, the page to correct is the one that is there already.
  await git(inbox, 'mv', 'DSCF0001.txt', 'DSCF0001.jpg.txt');
  await git(inbox, 'rm', '-q', 'DSCF0001.jpg');
  await commit('via');
  await send({ 'DSCF0001.jpg': 'cresta-panoramica.jpg' }, 'Add files via upload\n\ntitolo: Cresta nuova');
  const { stopped: again, orphans: none } = await arrive();
  assert.deepEqual([again[0].page, none], [{ path: 'DSCF0001.jpg.txt', exists: true }, []]);
  await git(inbox, 'rm', '-q', 'DSCF0001.jpg', 'DSCF0001.jpg.txt');
  // ...and if that came without any, or without names, it is asked: first the text and then the photograph may be right.
  await send({ 'prima.txt': 'titolo: Prima il testo\ndescrizione: E poi la foto' }, 'Create prima.txt');
  await send({ 'prima.jpg': 'nebbia-a-valle.jpg' }, 'Add files via upload\n\nuna riga senza voce');
  const asked = await arrive();
  assert.match(asked.why['prima.jpg'], /«prima\.txt» era già qui prima della foto: conferma/);
  const [{ template, confirm }] = asked.stopped;
  assert.deepEqual([template, confirm], ['titolo: Prima il testo\ndescrizione: E poi la foto\nluogo:\ntemi:\n', true]);
  await send({ 'prima.txt': `${template}\n` }, 'Update prima.txt');
  assert.ok((await arrive()).ids.includes('prima-il-testo'));
});

test('the same file name in two folders: each photograph has its own text', async () => {
  await send({ 'feb/DSCF1.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Cavalli\ndescrizione: Due cavalli');
  await send({ 'gen/DSCF1.jpg': 'lago-verticale.jpg', 'gen/DSCF1.txt': 'titolo: Lago\ndescrizione: Un lago' });
  const { ready, stopped } = await arrive();
  assert.deepEqual(stopped, []);
  assert.deepEqual(
    ready.map(({ photo, title }) => [photo, title]),
    [
      ['feb/DSCF1.jpg', 'Cavalli'],
      ['gen/DSCF1.jpg', 'Lago'],
    ],
  );
});

test('odd names are only names, and what cannot be read does not stop the others', async () => {
  const words = (title) => `Add files via upload\n\ntitolo: ${title}\ndescrizione: x`;
  await send({ 'foto[12].jpg': 'alba-in-quota.jpg' }, words('Uno'));
  await send({ 'foto1.jpg': 'lago-verticale.jpg' }, words('Due'));
  await send({ ':)$(touch x) `id` "è" -rf.jpg': 'nebbia-a-valle.jpg' }, words('Tre'));
  await symlink('/etc/passwd', path.join(inbox, 'altrove.jpg'));
  await send({ 'quattro.jpg': 'cresta-panoramica.jpg' }, 'x\n\nquattro.jpg\ntitolo: Quattro\ndescrizione: x');
  await symlink('nowhere', path.join(inbox, 'quattro.txt'));
  await commit('un collegamento');
  const { ready, stopped } = await arrive();
  assert.deepEqual(stopped, []);
  assert.deepEqual(ready.map(({ title }) => title).sort(), ['Due', 'Quattro', 'Tre', 'Uno']);
});

test('only the files of the repository itself are not photographs that wait', async () => {
  const words = (title) => `Add files via upload\n\ntitolo: ${title}\ndescrizione: x`;
  await send({ 'License-plate.jpg': 'alba-in-quota.jpg' }, words('Targa'));
  await send({ 'Pubblicate/x.jpg': 'lago-verticale.jpg' }, words('Cartella'));
  await send({ LICENSE: 'x', 'pubblicate/y.jpg': 'nebbia-a-valle.jpg' }, words('Archiviata'));
  const { ids, stopped } = await arrive();
  assert.deepEqual([ids.sort(), stopped], [['cartella', 'targa'], []]);
});

test('optional lines: date, film, in front; what must not be seen stays here', async () => {
  const more = 'data: 1/2/2025 06:30\npellicola: Classic Chrome\nin evidenza: sì\ntitolo inglese: Black Lake at dawn';
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}\n${more}`);
  await send({ 'y.jpg': 'lago-verticale.jpg' }, `Add files via upload\n\n${FOUR.replace('alba', 'tramonto')}\nnascosta: sì`);
  const { ids, why, sent } = await arrive();
  const data = await sidecar('lago-nero-all-alba');
  assert.equal(data.featured, true);
  assert.equal(data.title.en, 'Black Lake at dawn');
  assert.equal(data.exif.taken_at, '2025-02-01T06:30:00');
  assert.equal(data.exif.film_simulation, 'Classic Chrome');
  assert.deepEqual(ids, ['lago-nero-all-alba']);
  assert.match(why['y.jpg'], /resta qui e non la vede nessuno/);
  assert.deepEqual(sent, ['lago-nero-all-alba.jpg', 'lago-nero-all-alba.yml']);
});

test('a merge says nothing of its own, and is the last commit all the same', async () => {
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, 'Add files via upload\n\ntitolo: Uno');
  await git(inbox, 'checkout', '-q', '-b', 'altro');
  await send({ 'x.jpg.txt': 'titolo: Uno\nluogo: Gleno' }, 'Create x.jpg.txt');
  await git(inbox, 'checkout', '-q', 'main');
  await git(inbox, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1 from io/altro\n\nCreate x.jpg.txt', 'altro');
  const { stopped, head } = await arrive();
  assert.equal(stopped[0].template, 'titolo: Uno\ndescrizione:\nluogo: Gleno\ntemi:\n');
  assert.equal(head, await git(inbox, 'rev-parse', 'HEAD'));
});

test('nothing waits: nothing happens; a gallery with a problem of its own is left alone', async () => {
  const quiet = await arrive();
  assert.deepEqual([quiet.ready, quiet.stopped, quiet.files, quiet.moves], [[], [], '', []]);
  assert.match(quiet.stdout, /Nessuna foto in attesa/);

  // A text corrected by hand in the gallery, with a colon and no quotes: it is said in words that can be acted upon.
  await writeFile(path.join(photos, 'bosco-quadrato.yml'), 'title:\n  it: Bosco: il quadrato\nalt: y\n');
  await send({ 'x.jpg': 'alba-in-quota.jpg' }, `Add files via upload\n\n${FOUR}`);
  const { problem, files, sent } = await arrive();
  assert.match(problem.join(), /^bosco-quadrato\.yml: un testo che contiene i due punti va messo tra virgolette, alla riga 2/);
  assert.deepEqual([files, sent], ['', []]);
  assert.equal((await readdir(photos)).includes('lago-nero-all-alba.jpg'), false);
});
