// Takes the photographs that wait in the private repository and prepares them for the gallery, which is public.
//
//   node scripts/arrivo.js --inbox <private repository> --out <folder for the results> [--photos <dir>]
//
// A photograph waits as long as it is in the private repository outside "pubblicate/". What to write about it is read
// from the message of the commit that brought it, or from a text file with the same name beside it. Each photograph
// stands on its own: one that lacks something waits, and says what it lacks, while the others go on.
//
// This step only writes files, in a job that holds no key: it runs code that comes from packages, on files that may
// come from anywhere. Sending, filing and telling are in another job (see .github/workflows/arrivo.yml).
import { execFile } from 'node:child_process';
import { access, appendFile, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util';
import YAML from 'yaml';
import { loadConfig, ROOT } from './lib/config.js';
import { mediaHash } from './lib/images.js';
import { asideFrom, doubtful, isField, loose, namedIn, partFor, readFields, readInfo, speaks, titleFrom } from './lib/info.js';
import { loadPhotos } from './lib/photos.js';
import { prepareImage, sidecarText } from './lib/prepare.js';
import { slugify } from './lib/slug.js';

export const DONE = 'pubblicate';
const FILED = 'Pubblicate: '; // how the commit of arrivo-archivia.sh begins
const PHOTO = /\.(jpe?g|png|tiff?|webp)$/i;
const RAW = /\.(raf|dng|cr[23]|nef|arw)$/i;
const HEIC = /\.hei[cf]$/i;
const NOT_WAITING = /^(pubblicate\/|README\.md$|LICEN[SC]E(\.\w+)?$)|(^|\/)\./;
const run = promisify(execFile);
const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );
const fileName = (file) => path.posix.basename(file);
const fold = (file) => file.normalize('NFC').toLowerCase();
/** The same path but for the ending: "viaggio/DSCF1.JPG" and "viaggio/dscf1.txt". */
const stem = (file) => fold(file).replace(/\.[^./]+$/, '');
const isText = (file) => /\.txt$/i.test(file) && !NOT_WAITING.test(file);
const isPhoto = (file) => PHOTO.test(file) && !NOT_WAITING.test(file);
/** A photograph that has arrived, also in a format that cannot be read here. */
const isPicture = (file) => [PHOTO, RAW, HEIC].some((kind) => kind.test(file)) && !NOT_WAITING.test(file);
/** A text file is about a photograph when it has its name: "DSCF1.jpg.txt", which our own pages use, or "DSCF1.txt". */
const isAbout = (text, photo) => stem(text) === fold(photo) || stem(text) === stem(photo);

/**
 * Adds to each commit the photographs that waited right after it: a text without names is about the only one there was
 * when it was written, however many there are now. commits: from the newest.
 */
export function withWaiting(commits) {
  const waiting = new Set();
  for (const commit of [...commits].reverse()) {
    for (const [file, how] of commit.touched) {
      if (how === 'D') waiting.delete(file);
      else if (isPicture(file)) waiting.add(file);
    }
    commit.waiting = [...waiting];
  }
  return commits;
}

/** The private repository: its last commit (head), the files that wait, as { file: blob }, and its commits from the newest. */
async function look(inbox) {
  const git = async (...args) => (await run('git', ['-C', inbox, ...args], { maxBuffer: 2 ** 28 })).stdout;
  const files = new Map();
  for (const entry of (await git('ls-files', '-s', '-z')).split('\0').filter(Boolean)) {
    // Ordinary files only: a link could lead anywhere.
    const [, blob, file] = /^100\d+ ([0-9a-f]+) \d+\t([\s\S]*)$/.exec(entry) ?? [];
    if (file && !NOT_WAITING.test(file)) files.set(file, blob);
  }
  // Names are never given to git as patterns: "foto[1].jpg" would also be foto1.jpg. A merge says nothing of its own.
  // --date-order: from the newest, but never a commit after the one it was made upon, as may happen within one second.
  const log = await git('log', '--date-order', '--no-merges', '--no-renames', '--name-status', '-z', '--format=%x01%H%x00%B%x00');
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
  return { head: (await git('rev-parse', 'HEAD')).trim(), files, commits: withWaiting(commits) };
}

/** A text file. sure: false when it was not saved in UTF-8, so that its accents may have been read wrong. */
function decode(bytes) {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), sure: true };
  } catch {
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    return { text: new TextDecoder(wide ? 'utf-16le' : 'windows-1252').decode(bytes), sure: false };
  }
}

/** The text file of a photograph: { note } when it is surely about it, { unsure } when it may be about another one. */
function noteOf(photo, { commits, photos, texts }) {
  const age = (text) => commits.findIndex(({ touched }) => touched.has(text)); // how many commits ago it was saved
  const isTwin = (file) => file !== photo && isPhoto(file) && stem(file) === stem(photo);
  // "DSCF1.txt" does not say which one, if there is also a DSCF1.png, or there was when it was written.
  const sure = (text) =>
    stem(text) === fold(photo) ||
    !(photos.some(isTwin) || commits.slice(0, age(text) + 1).some(({ touched }) => [...touched.keys()].some(isTwin)));
  const near = texts.filter((text) => isAbout(text, photo)).sort((x, y) => age(x) - age(y));
  const note = near.find(sure);
  return { near, note, unsure: note ? undefined : near[0] };
}

/**
 * What was written about a photograph since its file is there. What was written together is read together: the text
 * file, the message of the commit that saved it or that brought the photograph, its title, the words above the names.
 * The last time counts, whole: what was written before is only kept to have it ready if something is missing.
 *   commits   from the newest: { sha, message, touched: Map of file to A, M or D, waiting }
 *   photos, texts   the paths of what waits; read: gives the content of a text, { text, sure }
 * Returns
 *   texts    the last words about it, and asides: the words around them that may be asking to wait (see readInfo)
 *   doubt    why nobody can tell what they say of it, if that is so
 *   before   the names of the fields written earlier
 *   hints    everything it was ever said to be, or seems to be meant: to be shown, never to be used
 *   note     its text file, if there is one; near: all those that may be about it
 *   page     where the person can write what is missing: { path, exists }
 *   heard    the commits whose message says something about it
 *   sha      the last commit that has to do with it: the one to answer to
 */
export async function writtenAbout(photo, { commits, photos, texts, read }) {
  // An older photograph with the same name has been filed away with its own words: they are not about this one.
  const birth = commits.findIndex(({ touched }) => touched.get(photo) === 'A');
  const since = commits.slice(0, birth < 0 ? commits.length : birth + 1).reverse();
  const { near, note, unsure } = noteOf(photo, { commits, photos, texts });
  const beside = note ?? unsure;
  const saved = beside && commits.find(({ touched }) => touched.has(beside));
  const told = []; // from the oldest: { sha, mine, title, texts, asides, notes } or, for the texts, { doubt, guess }

  for (const commit of since) {
    const { sha, message, touched, waiting } = commit;
    const [subject, ...body] = message.split('\n');
    const text = isField(subject) ? message : body.join('\n');
    const files = [...touched].filter(([, how]) => how !== 'D').map(([file]) => file);
    // One that cannot be read (a RAW beside its JPEG) needs no words, unless it came alone.
    const brought = files.some(isPhoto) ? files.filter(isPhoto) : files.filter(isPicture);
    const served = waiting.filter((one) => files.some((file) => isText(file) && isAbout(file, one)));
    // The same files sent again only to correct their lines change nothing: all that is left of them is the message.
    const named = touched.size ? [] : namedIn(text, waiting);
    const again = touched.size || named.length || waiting.length > 1 ? named : waiting;
    const its = [...new Set([...brought, ...served, ...again])];
    const mine = its.includes(photo);
    const part = partFor(text, photo, its, { others: waiting.filter((one) => !its.includes(one)), served });
    const title = mine && its.length === 1 ? titleFrom(subject) : '';
    const moment = { sha, mine, title, ...part, asides: [...(mine ? asideFrom(subject) : []), ...part.asides] };
    if (commit === saved) await addNote(moment);
    told.push(moment);
  }
  // A text older than the photograph may be left over from another one with the same name: with other words beside the
  // photograph it is not about it, without them it is asked.
  let used = note;
  if (saved && !since.includes(saved)) {
    if (told.some((one) => one.doubt || one.texts.some(speaks))) used = undefined;
    else {
      const doubt = `il testo «${fileName(beside)}» era già qui prima della foto: conferma che parla di questa`;
      told.unshift({ sha: saved.sha, mine: false, title: '', doubt, guess: (await read(beside)).text, asides: [], notes: [] });
    }
  }

  /** Adds the text file to what was written in the message of its commit. */
  async function addNote(moment) {
    const { text, sure } = await read(beside);
    const own = moment.own ?? '';
    if (own && speaks(own)) moment.texts = [...moment.texts.slice(0, -1), `${own}\n\n${text}`];
    else if (!moment.doubt) {
      moment.texts = [...moment.texts.slice(0, own ? -1 : undefined), text];
      const words = loose(own);
      if (doubtful(words)) moment.asides.push(words);
      else if (words) moment.notes.push(`non ho usato quello che hai scritto nel riquadro: «${words}»`);
    }
    const why = unsure
      ? `il testo «${fileName(unsure)}» può parlare di più di una foto con questo nome: conferma quali righe sono di «${fileName(photo)}»`
      : `il testo «${fileName(note)}» non è salvato in UTF-8, e le lettere accentate potrebbero essere sbagliate: controllale`;
    if (moment.doubt) moment.guess = [moment.guess, text].filter(Boolean).join('\n\n');
    else if (unsure || !sure) Object.assign(moment, { doubt: why, guess: moment.texts.join('\n\n'), texts: undefined });
  }

  const last = told.findLast((one) => one.doubt || one.asides.length || one.texts.some(speaks));
  const filled = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
  const hints = {};
  const before = new Set();
  for (const one of [...told.filter((other) => other !== last), ...(last ? [last] : [])]) {
    for (const words of one.texts ?? [one.guess ?? '']) {
      const { raw, guesses } = readFields(words);
      Object.assign(hints, filled(guesses), filled(raw));
      if (one !== last) for (const field of Object.keys(filled(raw))) before.add(field);
    }
  }
  // The title of a commit is probably the title of the photograph, unless this one takes the place of another.
  const title = told.findLast((one) => one.title)?.title;
  if (title && !hints.replaces) hints.title ??= title;
  const page = used ?? texts.find((text) => fold(text) === fold(`${photo}.txt`)) ?? `${photo}.txt`;
  return {
    texts: last?.texts ?? [],
    // Words that are the title of the photograph ask for nothing.
    asides: (last?.asides ?? []).filter((words) => !hints.title || slugify(words) !== slugify(hints.title)),
    doubt: last?.doubt,
    before: [...before],
    hints,
    notes: last?.notes ?? [],
    note: used,
    near,
    page: { path: page, exists: texts.includes(page) },
    heard: told.filter((one) => one.mine || one.doubt || one.texts.length).map(({ sha }) => sha),
    sha: told.findLast((one) => one.mine || one.doubt || one.texts.length)?.sha ?? '',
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

  const count = (fresh, ready) =>
    process.env.GITHUB_OUTPUT ? appendFile(process.env.GITHUB_OUTPUT, `nuove=${fresh}\npronte=${ready}\n`) : null;

  // The gallery as it is now. If it has a problem of its own nothing is added to it: that must be put right first.
  const before = await loadPhotos(photosDir, config);
  if (before.errors.length) {
    console.error(`errore  la galleria ha già un problema, che non viene da queste foto:\n${before.errors.join('\n')}`);
    await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site: config.site, problem: before.errors }, null, 2));
    for (const list of ['files', 'commit', 'moves']) await writeFile(path.join(out, list), '');
    return count(0, 0);
  }
  const knownTags = [...new Set(before.photos.flatMap((photo) => photo.tags))].sort();
  const titles = new Map(before.photos.map((photo) => [photo.id, photo.title.it]));

  /** The photographs that "sostituisce:" can mean: by the title they have now, or by their address, born from the first one. */
  const called = (written) => {
    const [, address] = /#foto=([^&\s]+)/.exec(written) ?? [];
    if (address) return titles.has(address) ? [address] : [];
    const name = slugify(written);
    return [...titles].filter(([id, title]) => (name ? [id, slugify(title)].includes(name) : title === written)).map(([id]) => id);
  };
  /** How to call one of them so that it can only be that one. */
  const callIt = (id) => `sostituisce: ${called(id).length === 1 ? id : `#foto=${id}`}`;

  const { head, files, commits } = await look(inbox);
  const photos = [...files.keys()].filter(isPicture).sort();
  const texts = [...files.keys()].filter(isText);
  const others = [...files.keys()].filter((file) => !photos.includes(file) && !texts.includes(file));
  const read = async (file) => decode(await readFile(path.join(inbox, file)));
  const ready = [];
  const stopped = [];
  const taken = new Set();
  const heard = new Set(); // the commits whose message is about a photograph

  /** Prepares one photograph: { reasons, ... } when it waits, { id, ... } when it goes on. */
  async function prepare(photo) {
    const about = await writtenAbout(photo, { commits, photos, texts, read });
    for (const sha of about.heard) heard.add(sha);
    const { info, problems, asked, notes, raw, lines } = readInfo(about.texts, { knownTags, ...about });
    const base = { sha: about.sha, note: about.note, near: about.near, page: about.page };
    const wait = (reasons) => ({ ...base, reasons, template: lines });
    const unreadable = (reason) => ({ ...wait([reason]), broken: true });
    if (RAW.test(photo)) return unreadable('è un RAW');
    if (HEIC.test(photo)) return unreadable("è un HEIC, il formato delle foto dell'iPhone, che la galleria non sa leggere");
    if (about.doubt) return { ...wait([about.doubt, ...asked]), confirm: true };

    let replaces;
    if (raw.replaces) {
      const found = called(raw.replaces);
      if (found.length === 1) [replaces] = found;
      else if (found.length) {
        const choice = found.map((id) => `«sostituisce: #foto=${id}» per «${titles.get(id)}»`).join(', ');
        problems.push(`«${raw.replaces}» può essere più di una foto. Scrivi ${choice}`);
      } else
        problems.push(
          `non trovo nella galleria la foto da sostituire, «${raw.replaces}»: scrivi il suo titolo com'è adesso sul sito, o il suo indirizzo; se è una foto nuova togli la riga`,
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
      return unreadable(`non riesco ad aprire l'immagine (${error.message.split('\n')[0]})`);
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
      const its = titles.get(id);
      const same =
        slugify(its) === id
          ? `ha lo stesso titolo di «${its}», che è già nella galleria: cambialo`
          : `nella galleria c'è già «${its}», che all'inizio aveva questo titolo e ne tiene l'indirizzo: scegline un altro (dopo lo puoi correggere)`;
      return wait([
        sameImage
          ? `è già nella galleria, con altri testi: se vanno bene quelli cancella questa foto da qui, se vuoi cambiarli con questi aggiungi la riga «${callIt(id)}»`
          : `${same} oppure, se questa deve prendere il suo posto, aggiungi la riga «${callIt(id)}»`,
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
    stopped.push({ photo: file, name: fileName(file), sha: '', reasons: ['non è una foto che so leggere'], template: '' });
  }
  // While a photograph waits, no text with its name is left over. Once it goes, only its own goes with it.
  const used = new Set([...ready.map(({ note }) => note), ...stopped.flatMap(({ near }) => near ?? [])]);
  const orphans = texts.filter((file) => !used.has(file));
  // Lines that came with no photograph, and do not say which one they are about: they have not been used.
  const filed = commits.findIndex(({ message }) => message.startsWith(FILED));
  const unheard = commits
    .slice(0, filed < 0 ? undefined : filed)
    .filter(({ touched }) => [...touched.keys()].every((file) => NOT_WAITING.test(file)))
    .filter(({ sha, message }) => !heard.has(sha) && speaks(message.replace(/^.*\n?/, '')))
    .map(({ sha }) => sha);

  const fresh = ready.filter((item) => !item.already);
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ head, site: config.site, ready, stopped, orphans, unheard }, null, 2));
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
  await count(fresh.length, ready.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`errore  ${error.message}`);
    process.exitCode = 1;
  });
}
