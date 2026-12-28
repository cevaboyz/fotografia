// Takes the photographs that wait in the private repository and prepares them for the gallery, which is public.
//
//   node scripts/arrivo.js --inbox <private repository> --out <folder for the results> [--photos <dir>]
//
// A photograph waits as long as it is in the private repository outside "pubblicate/". What to write about it is read
// from the message of the commit that brought it, or from a text file with the same name beside it. Each photograph
// stands on its own: one that lacks something waits, and says what it lacks, while the others go on.
//
// This step only writes files, in a job that holds no key: it runs code that comes from packages, on files that may
// come from anywhere. Sending, filing and telling are in another job (see arrivo/pubblica.yml).
import { execFile } from 'node:child_process';
import { access, appendFile, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';
import YAML from 'yaml';
import { loadConfig, ROOT } from './lib/config.js';
import { mediaHash } from './lib/images.js';
import { isField, partFor, readFields, readInfo, template, titleFrom } from './lib/info.js';
import { loadPhotos } from './lib/photos.js';
import { prepareImage, sidecarText } from './lib/prepare.js';
import { slugify } from './lib/slug.js';

export const DONE = 'pubblicate';
const PHOTO = /\.(jpe?g|png|tiff?|webp)$/i;
const NOT_WAITING = /^(pubblicate\/|readme\.md$|licen[sc]e)|(^|\/)\./i;
const run = promisify(execFile);
const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );
const fileName = (file) => path.posix.basename(file);
/** The same path but for the ending: "viaggio/DSCF1.JPG" and "viaggio/dscf1.txt". */
const stem = (file) =>
  file
    .replace(/\.[^./]+$/, '')
    .normalize('NFC')
    .toLowerCase();
const isWaitingPhoto = (file) => PHOTO.test(file) && !NOT_WAITING.test(file);

/** The private repository: the files that wait, as { file: blob }, and its commits from the newest. */
async function look(inbox) {
  const git = async (...args) => (await run('git', ['-C', inbox, ...args], { maxBuffer: 2 ** 28 })).stdout;
  const files = new Map();
  for (const entry of (await git('ls-files', '-s', '-z')).split('\0').filter(Boolean)) {
    // Ordinary files only: a link could lead anywhere.
    const [, blob, file] = /^100\d+ ([0-9a-f]+) \d+\t([\s\S]*)$/.exec(entry) ?? [];
    if (file && !NOT_WAITING.test(file)) files.set(file, blob);
  }
  // Names are never given to git as patterns: "foto[1].jpg" would also be foto1.jpg.
  const log = await git('log', '--no-renames', '--name-status', '-z', '--format=%x01%H%x00%B%x00');
  const commits = log
    .split(/\x01(?=[0-9a-f]{40,64}\0)/) // eslint-disable-line no-control-regex
    .slice(1)
    .map((entry) => {
      const [sha, message, ...rest] = entry.split('\0');
      const changes = rest.map((part) => part.replace(/^\n/, '')).filter(Boolean);
      const touched = new Map();
      for (let i = 0; i + 1 < changes.length; i += 2) touched.set(changes[i + 1], changes[i]);
      return { sha, message, touched };
    });
  return { files, commits };
}

/** The fields that a text has something to say about. */
const fieldsOf = ({ raw, guesses }) => Object.fromEntries(Object.entries({ ...guesses, ...raw }).filter(([, value]) => value));

/**
 * Everything that was written about a photograph since its file is there. Returns
 *   pieces   what was written each time, from the oldest (see readInfo)
 *   doubt    why the last text does not say which photograph it is about, if it does not
 *   guesses  the fields that were probably meant for it
 *   note     the text file beside it, if there is one
 *   sha      the last commit that has to do with it: the one to answer to
 */
async function writtenAbout(photo, { inbox, commits, photos, texts }) {
  const name = fileName(photo);
  // An older photograph with the same name has been filed away with its own words: they are not about this one.
  const birth = commits.findIndex(({ touched }) => touched.get(photo) === 'A');
  const since = commits.slice(0, birth < 0 ? commits.length : birth + 1).reverse();
  const told = []; // from the oldest: { sha, mine, texts, doubt, guess, title, notes }

  for (const { sha, message, touched } of since) {
    const [subject, ...body] = message.split('\n');
    const text = isField(subject) ? message : body.join('\n');
    const came = [...touched].filter(([file, how]) => how !== 'D' && isWaitingPhoto(file)).map(([file]) => fileName(file));
    // The same file sent again only to write what was missing changes nothing: all that is left of it is the message.
    const again = !touched.size && photos.length === 1;
    if (touched.has(photo) || again) {
      const names = again ? [name] : came;
      told.push({ sha, mine: true, title: names.length === 1 ? titleFrom(subject) : '', ...partFor(text, name, names) });
    } else {
      const names = [...new Set([...came, ...photos.map(fileName)])];
      told.push({ sha, ...partFor(text, name, names, { named: true }) });
    }
  }

  let note = texts.find((file) => stem(file) === stem(photo));
  if (note) {
    const text = await readFile(path.join(inbox, note), 'utf8');
    const written = commits.findIndex(({ touched }) => touched.has(note));
    const at = since.findIndex(({ sha }) => sha === commits[written]?.sha);
    const known = told.some((one) => one.texts.some((words) => Object.keys(fieldsOf(readFields(words))).length));
    // A text older than the photograph may be left over from another one with the same name: it counts if nothing else does.
    if (at < 0 && known) note = undefined;
    else told.splice(at + 1, 0, { sha: commits[written]?.sha, mine: true, texts: [text], notes: [] });
  }

  const useful = told.filter((one) => one.texts.length || one.doubt || one.title);
  return {
    note,
    sha: told.findLast((one) => one.mine || one.texts.length)?.sha ?? '',
    pieces: useful.map((one) => one.texts),
    doubt: useful.at(-1)?.doubt,
    guesses: Object.assign(
      {},
      ...useful.map((one) => ({ ...(one.title && { title: one.title }), ...fieldsOf(readFields(one.guess ?? '')) })),
    ),
    notes: useful.flatMap((one) => one.notes),
  };
}

/** What the published gallery will say of a photograph: when it does, the photograph is online. */
const shown = ({ title, alt, caption, location, tags, featured }) => ({
  title,
  alt,
  ...(Object.keys(caption).length && { caption }),
  ...(location && { location }),
  ...(tags.length && { tags }),
  ...(featured && { featured }),
});

async function main() {
  const { values } = parseArgs({ options: { inbox: { type: 'string' }, out: { type: 'string' }, photos: { type: 'string' } } });
  if (!values.inbox || !values.out) throw new Error('Uso: node scripts/arrivo.js --inbox <repository privato> --out <cartella>');
  const inbox = path.resolve(values.inbox);
  const out = path.resolve(values.out);
  const photosDir = path.resolve(ROOT, values.photos ?? 'photos');
  const config = await loadConfig();
  await mkdir(path.join(out, 'photos'), { recursive: true });

  // The gallery as it is now. If it has a problem of its own nothing is added to it: that must be put right first.
  const before = await loadPhotos(photosDir, config);
  if (before.errors.length) throw new Error(`La galleria ha già un problema, che non viene da queste foto:\n${before.errors.join('\n')}`);
  const knownTags = [...new Set(before.photos.flatMap((photo) => photo.tags))].sort();
  const titles = new Map(before.photos.map((photo) => [photo.id, photo.title.it]));

  const { files, commits } = await look(inbox);
  const photos = [...files.keys()].filter(isWaitingPhoto).sort();
  const texts = [...files.keys()].filter((file) => /\.txt$/i.test(file));
  const others = [...files.keys()].filter((file) => !photos.includes(file) && !texts.includes(file));
  const ready = [];
  const stopped = [];
  const taken = new Set();
  const used = new Set();

  /** Prepares one photograph: { reasons, ... } when it waits, { id, ... } when it goes on. */
  async function prepare(photo) {
    const about = await writtenAbout(photo, { inbox, commits, photos, texts });
    if (about.note) used.add(about.note);
    const { info, problems, notes, raw, strays, guesses } = readInfo(about.pieces, { knownTags });
    const base = { sha: about.sha, note: about.note };
    const lines = template(raw, { guesses: { ...about.guesses, ...guesses }, strays });
    const wait = (reasons) => ({ ...base, reasons, template: lines });
    let { replaces } = info;
    if (about.doubt && !replaces && (!info.title.it || !info.alt.it)) return wait([about.doubt]);

    if (replaces && !titles.has(replaces)) {
      // Called by its title as it is now: the address was born from the first one, and does not follow it.
      const same = [...titles].filter(([, title]) => slugify(title) === replaces).map(([one]) => one);
      if (same.length === 1) [replaces] = same;
      else if (same.length)
        problems.push(`ci sono ${same.length} foto con il titolo «${raw.replaces}»: scrivi quella giusta così, ${same.join(' oppure ')}`);
      else
        problems.push(
          `non trovo nella galleria la foto da sostituire, «${raw.replaces}»: scrivi il suo titolo com'è adesso sul sito, o il suo indirizzo`,
        );
    }
    const id = replaces || slugify(info.title.it);
    if (info.title.it && !id)
      problems.push("dal titolo nasce l'indirizzo della foto: deve avere almeno una lettera o un numero del nostro alfabeto");
    if (problems.length) return wait(problems);

    let made;
    try {
      made = await prepareImage(await readFile(path.join(inbox, photo)), config.images);
    } catch (error) {
      return { ...base, reasons: [`non riesco ad aprire l'immagine (${error.message.split('\n')[0]})`], template: '', broken: true };
    }

    const jpg = path.join(photosDir, `${id}.jpg`);
    const yml = path.join(photosDir, `${id}.yml`);
    const old = (await exists(jpg)) ? { jpg: await readFile(jpg), yml: await readFile(yml, 'utf8') } : null;
    if (taken.has(id)) return wait([`ha lo stesso titolo di un'altra foto arrivata adesso, «${titles.get(id)}»: cambialo`]);

    const shot = { ...made.exif };
    if (info.taken_at) shot.taken_at = info.taken_at;
    if (info.film_simulation) shot.film_simulation = info.film_simulation;
    // One that takes the place of another keeps the texts that were not written again, and the film, which no file says.
    const doc = replaces ? YAML.parse(old.yml) : {};
    if (doc.exif?.film_simulation) shot.film_simulation ??= doc.exif.film_simulation;
    const both = (field) => ({
      ...(typeof doc[field] === 'string' ? { it: doc[field] } : doc[field]),
      ...Object.fromEntries(Object.entries(info[field]).filter(([, text]) => text)),
    });
    const sidecar = sidecarText({
      ...doc,
      title: replaces ? both('title') : info.title,
      alt: replaces ? both('alt') : info.alt,
      caption: replaces ? both('caption') : info.caption,
      location: info.location || doc.location || '',
      tags: raw.tags ? info.tags : (doc.tags ?? []),
      featured: raw.featured ? info.featured : (doc.featured ?? false),
      exif: Object.keys(made.exif).length ? shot : { ...doc.exif, ...shot },
    });
    const sameImage = Boolean(old?.jpg.equals(made.data));
    // Sent, but not filed away yet because something went wrong after that: it only needs to be filed.
    const already = sameImage && isDeepStrictEqual(YAML.parse(old.yml), YAML.parse(sidecar));
    if (old && !already && !replaces) {
      return wait([
        sameImage
          ? `è già nella galleria, con altri testi: se vuoi cambiarli aggiungi la riga «sostituisce: ${id}»`
          : `ha lo stesso titolo di «${titles.get(id)}», che è già nella galleria: cambialo oppure, se questa deve prendere il suo posto, aggiungi la riga «sostituisce: ${id}»`,
      ]);
    }

    await writeFile(jpg, made.data);
    if (!already) await writeFile(yml, sidecar);
    // The same checks that guard the gallery, on the gallery with this photograph in it.
    const after = await loadPhotos(photosDir, config);
    if (after.errors.length) {
      if (old) {
        await writeFile(jpg, old.jpg);
        await writeFile(yml, old.yml);
      } else for (const file of [jpg, yml]) await rm(file);
      return wait(after.errors.map((error) => error.replace(/^[^:]+\.(jpg|yml): /, '')));
    }
    if (!already) for (const file of [jpg, yml]) await copyFile(file, path.join(out, 'photos', path.basename(file)));
    const now = after.photos.find((one) => one.id === id);
    taken.add(id);
    titles.set(id, now.title.it);
    if (!now.exif.taken_at) notes.push("non ha una data di scatto: starà in fondo alla galleria, dopo quelle che ce l'hanno");
    if (made.hasGps) notes.push("nell'originale c'erano le coordinate GPS: nella galleria non ci sono");
    return {
      ...base,
      id,
      title: now.title.it,
      hidden: now.hidden,
      already,
      shown: shown(now),
      hash: mediaHash(made.data, config.images),
      notes: [...about.notes, ...notes],
    };
  }

  for (const photo of photos) {
    const item = { photo, name: fileName(photo) };
    try {
      const result = await prepare(photo);
      (result.reasons ? stopped : ready).push({ ...item, ...result });
    } catch (error) {
      // One photograph that cannot even be looked at must not hold back the others.
      stopped.push({ ...item, sha: '', reasons: [`non riesco a leggerla (${error.message.split('\n')[0]})`], template: '', broken: true });
    }
  }

  // What cannot be a photograph is named too: silence would leave the person waiting.
  for (const file of others) {
    const what = /\.(raf|dng|cr[23]|nef|arw)$/i.test(file)
      ? 'è un RAW'
      : /\.hei[cf]$/i.test(file)
        ? "è un HEIC, il formato delle foto dell'iPhone, che la galleria non sa leggere"
        : 'non è una foto che so leggere';
    stopped.push({ photo: file, name: fileName(file), sha: '', reasons: [what], template: '' });
  }
  const orphans = texts.filter((file) => !used.has(file));

  const fresh = ready.filter((item) => !item.already);
  await writeFile(
    path.join(out, 'arrivo.json'),
    JSON.stringify({ head: commits[0]?.sha, site: config.site, ready, stopped, orphans }, null, 2),
  );
  // Plain files for the shell steps. Ids are made of letters, numbers and hyphens: nothing to quote.
  await writeFile(path.join(out, 'files'), fresh.flatMap(({ id }) => [`photos/${id}.jpg\n`, `photos/${id}.yml\n`]).join(''));
  await writeFile(
    path.join(out, 'commit'),
    fresh.length === 1
      ? `Foto: ${fresh[0].title}\n`
      : `Foto: ${fresh.length} dal repository di arrivo\n\n${fresh.map(({ title }) => `- ${title}`).join('\n')}\n`,
  );
  // From, its content, to: a file that has changed in the meantime is another one, and stays where it is.
  await writeFile(
    path.join(out, 'moves'),
    ready
      .flatMap(({ photo, note, id }) => [
        `${photo}\0${files.get(photo)}\0${DONE}/${id}${path.posix.extname(photo).toLowerCase()}\0`,
        ...(note ? [`${note}\0${files.get(note)}\0\0`] : []),
      ])
      .join(''),
  );

  const summary = [
    ...ready.map(
      ({ name, id, title, notes }) => `- **${name}** pronta come «${title}» (\`${id}\`)${notes.map((note) => `\n  - ${note}`).join('')}`,
    ),
    ...stopped.map(({ name, reasons }) => `- **${name}** aspetta: ${reasons.join('; ')}`),
    ...orphans.map((file) => `- **${fileName(file)}** è un testo senza la sua foto`),
  ];
  console.log(summary.length ? summary.join('\n').replaceAll('**', '') : 'Nessuna foto in attesa.');
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n') || 'Nessuna foto in attesa.'}\n`);
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, `nuove=${fresh.length}\npronte=${ready.length}\nferme=${stopped.length}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`errore  ${error.message}`);
    process.exitCode = 1;
  });
}
