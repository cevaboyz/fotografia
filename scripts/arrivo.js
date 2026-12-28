// Takes the photographs that wait in the private repository and prepares them for the gallery, which is public.
//
//   node scripts/arrivo.js --inbox <private repository> --out <folder for the results> [--photos <dir>]
//
// A photograph waits as long as it is in the private repository outside "pubblicate/". What to write about it is read
// from the message of the commit that brought it, or from a text file with the same name. Each photograph stands on
// its own: one that lacks something waits, and says what it lacks, while the others go on.
//
// This step only writes files. What leaves the machine, and with which key, is in arrivo-spedisci.sh.
import { execFile } from 'node:child_process';
import { access, appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import YAML from 'yaml';
import { loadConfig, ROOT } from './lib/config.js';
import { partFor, readInfo, template } from './lib/info.js';
import { loadPhotos } from './lib/photos.js';
import { prepareImage, sidecarText } from './lib/prepare.js';
import { slugify } from './lib/slug.js';

export const DONE = 'pubblicate';
const PHOTO = /\.(jpe?g|png|tiff?|webp)$/i;
const NOT_WAITING = /^(pubblicate\/|\.github\/|readme\.md$|licen[sc]e|\.git)/i;
const run = promisify(execFile);
const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );
const bare = (file) => path.posix.basename(file).replace(/\.[^.]+$/, '');

function gitIn(dir) {
  // Names as they are, also with accents and spaces.
  return async (...args) => (await run('git', ['-C', dir, '-c', 'core.quotePath=false', ...args], { maxBuffer: 2 ** 26 })).stdout;
}

/** The files that wait: { photos, texts, others }, as paths inside the private repository. */
async function waiting(git) {
  const files = (await git('ls-files', '-z')).split('\0').filter((file) => file && !NOT_WAITING.test(file));
  const photos = files.filter((file) => PHOTO.test(file)).sort();
  const texts = files.filter((file) => /\.txt$/i.test(file));
  return { photos, texts, others: files.filter((file) => !photos.includes(file) && !texts.includes(file)) };
}

/** Everything that was written about a photograph, from the weakest to the strongest. */
async function writtenAbout(git, inbox, photo, texts) {
  // The last commit that touched the file: sending it again with the right words is a way to correct it.
  const [sha, message = ''] = (await git('log', '-1', '--format=%H%x00%B', '--', photo)).split('\0');
  const together = (await git('show', '--no-renames', '--diff-filter=AM', '--name-only', '-z', '--format=', sha))
    .split('\0')
    .map((file) => file.trim())
    .filter((file) => PHOTO.test(file) && !NOT_WAITING.test(file))
    .map((file) => path.posix.basename(file));
  const part = partFor(message, path.posix.basename(photo), together.length ? together : [path.posix.basename(photo)]);
  const note = texts.find((file) => bare(file).toLowerCase() === bare(photo).toLowerCase());
  return {
    sha,
    note,
    texts: [part.text, note ? await readFile(path.join(inbox, note), 'utf8') : ''],
    ambiguous: Boolean(part.ambiguous) && !note,
    together: together.length,
    // The title of a commit that brought several photographs is not the title of any of them.
    subject: together.length > 1 ? '' : message.split('\n')[0],
  };
}

async function main() {
  const { values } = parseArgs({ options: { inbox: { type: 'string' }, out: { type: 'string' }, photos: { type: 'string' } } });
  if (!values.inbox || !values.out) throw new Error('Uso: node scripts/arrivo.js --inbox <repository privato> --out <cartella>');
  const inbox = path.resolve(values.inbox);
  const out = path.resolve(values.out);
  const photosDir = path.resolve(ROOT, values.photos ?? 'photos');
  const config = await loadConfig();
  const git = gitIn(inbox);
  await mkdir(out, { recursive: true });
  // What the last step tells the person if this one stops before its end.
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site: config.site, ready: [], stopped: [], orphans: [] }));
  await writeFile(path.join(out, 'spedizione'), 'preparazione\n');

  // The gallery as it is now. If it has a problem of its own nothing is added to it: that must be put right first.
  const before = await loadPhotos(photosDir, config);
  if (before.errors.length) throw new Error(`La galleria ha già un problema, che non viene da queste foto:\n${before.errors.join('\n')}`);
  const knownTags = [...new Set(before.photos.flatMap((photo) => photo.tags))].sort();
  const titles = new Map(before.photos.map((photo) => [photo.id, photo.title.it]));

  const { photos, texts, others } = await waiting(git);
  const ready = [];
  const stopped = [];
  const taken = new Set();
  for (const photo of photos) {
    const name = path.posix.basename(photo);
    const about = await writtenAbout(git, inbox, photo, texts);
    const { info, problems, notes, raw } = readInfo(about.texts, { subject: about.subject, knownTags });
    const stop = (reasons) => stopped.push({ photo, name, sha: about.sha, reasons, template: template(raw) });

    if (about.ambiguous) {
      stop([
        `sono arrivate ${about.together} foto insieme e il testo non dice di quale parla: scrivi sopra le righe di ognuna il nome del suo file`,
      ]);
      continue;
    }
    const { replaces } = info;
    const id = replaces || slugify(info.title.it);
    if (replaces && !titles.has(replaces)) problems.push(`non trovo la foto da sostituire: «${raw.replaces}»`);
    if (info.title.it && !id) problems.push('il titolo deve contenere almeno una lettera o un numero');
    if (problems.length) {
      stop(problems);
      continue;
    }

    let made;
    try {
      made = await prepareImage(await readFile(path.join(inbox, photo)), config.images);
    } catch (error) {
      stop([`non riesco ad aprire l'immagine (${error.message.split('\n')[0]}): esportala di nuovo in JPEG`]);
      continue;
    }
    const jpg = path.join(photosDir, `${id}.jpg`);
    const yml = path.join(photosDir, `${id}.yml`);
    const old = (await exists(jpg)) ? { jpg: await readFile(jpg), yml: await readFile(yml, 'utf8') } : null;
    // Sent, but not filed away yet because something went wrong after that: it only needs to be filed.
    const already = Boolean(old) && !taken.has(id) && old.jpg.equals(made.data);
    if (!already && (taken.has(id) || (old && !replaces))) {
      const whose = taken.has(id) ? "un'altra foto arrivata adesso" : `«${titles.get(id)}», che è già nella galleria`;
      stop([
        `ha lo stesso titolo di ${whose}: cambialo`,
        ...(old && !taken.has(id) ? [`oppure, se questa deve prendere il suo posto, aggiungi la riga «sostituisce: ${id}»`] : []),
      ]);
      continue;
    }

    const shot = { ...made.exif };
    if (info.taken_at) shot.taken_at = info.taken_at;
    if (info.film_simulation) shot.film_simulation = info.film_simulation;
    if (!already) {
      const doc = replaces ? YAML.parse(old.yml) : {};
      const both = (field) => ({
        ...[doc[field]].flat()[0],
        ...Object.fromEntries(Object.entries(info[field]).filter(([, text]) => text)),
      });
      await writeFile(jpg, made.data);
      await writeFile(
        yml,
        sidecarText({
          ...doc,
          title: replaces ? both('title') : info.title,
          alt: replaces ? both('alt') : info.alt,
          caption: replaces ? both('caption') : info.caption,
          location: info.location || doc.location || '',
          tags: raw.tags ? info.tags : (doc.tags ?? []),
          featured: raw.featured ? info.featured : (doc.featured ?? false),
          ...(info.hidden || (doc.hidden && !raw.hidden) ? { hidden: true } : {}),
          exif: Object.keys(shot).length ? shot : (doc.exif ?? {}),
        }),
      );
      // The same checks that guard the gallery, on the gallery with this photograph in it.
      const after = await loadPhotos(photosDir, config);
      if (after.errors.length) {
        if (old) {
          await writeFile(jpg, old.jpg);
          await writeFile(yml, old.yml);
        } else for (const file of [jpg, yml]) await rm(file);
        stop(after.errors.map((error) => error.replace(/^[^:]+\.(jpg|yml): /, '')));
        continue;
      }
    }
    taken.add(id);
    if (!shot.taken_at) notes.push("non ha una data di scatto: starà in fondo alla galleria, dopo quelle che ce l'hanno");
    if (made.hasGps) notes.push("nell'originale c'erano le coordinate GPS: nella galleria non ci sono");
    ready.push({
      photo,
      name,
      note: about.note,
      sha: about.sha,
      id,
      title: info.title.it || titles.get(id),
      hidden: info.hidden,
      replaces: Boolean(replaces),
      already,
      notes,
    });
  }

  // What cannot be a photograph is named too: silence would leave the person waiting.
  for (const file of others) {
    const raf = /\.(raf|dng|cr[23]|nef|arw)$/i.test(file)
      ? 'è un RAW: sviluppalo ed esportalo in JPEG'
      : 'non è un formato che so leggere: esportala in JPEG';
    stopped.push({ photo: file, name: path.posix.basename(file), sha: '', reasons: [raf], template: '' });
  }
  const orphans = texts.filter((file) => !photos.some((photo) => bare(photo).toLowerCase() === bare(file).toLowerCase()));

  await rm(path.join(out, 'spedizione'));
  const fresh = ready.filter((item) => !item.already);
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site: config.site, ready, stopped, orphans }, null, 2));
  // Plain files for the shell steps. Ids are made of letters, numbers and hyphens: nothing to quote.
  await writeFile(path.join(out, 'files'), fresh.flatMap(({ id }) => [`photos/${id}.jpg\n`, `photos/${id}.yml\n`]).join(''));
  await writeFile(
    path.join(out, 'commit'),
    fresh.length === 1
      ? `Foto: ${fresh[0].title}\n`
      : `Foto: ${fresh.length} dal repository di arrivo\n\n${fresh.map(({ title }) => `- ${title}`).join('\n')}\n`,
  );
  await writeFile(
    path.join(out, 'moves'),
    ready
      .flatMap(({ photo, note, id }) => [
        `${photo}\0${DONE}/${id}${path.posix.extname(photo).toLowerCase()}\0`,
        ...(note ? [`${note}\0\0`] : []),
      ])
      .join(''),
  );

  const summary = [
    ...ready.map(
      ({ name, id, title, notes }) => `- **${name}** pronta come «${title}» (\`${id}\`)${notes.map((note) => `\n  - ${note}`).join('')}`,
    ),
    ...stopped.map(({ name, reasons }) => `- **${name}** aspetta: ${reasons.join('; ')}`),
    ...orphans.map((file) => `- **${path.posix.basename(file)}** è un testo senza la sua foto`),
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
