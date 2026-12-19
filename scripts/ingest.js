// Prepares photos for the public repo.
//
//   npm run ingest -- <file or folder>... [--slug nome] [--force]
//
// For each input image it writes into photos/:
//   <slug>.jpg  resized to the configured long edge, with ALL metadata removed
//   <slug>.yml  the shooting data read from the original, plus the texts to fill in
//
// The original is never modified. Doing this locally, before the first commit, is the
// point: once a GPS position is in the history of a public repo it cannot be taken back.
import { readdir, readFile, stat, writeFile, access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import YAML from 'yaml';
import { loadConfig, ROOT } from './lib/config.js';
import { readEmbedded } from './lib/exif.js';
import { slugify, SLUG_PATTERN } from './lib/slug.js';

const INPUT_EXT = /\.(jpe?g|tiff?|png|webp)$/i;
const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );

const SIDECAR_HEADER = `# Testi e dati di scatto di questa fotografia.
# Compila i campi segnati TODO, poi controlla con: npm run validate
# "en" è facoltativo: se manca, la pagina inglese mostra il testo italiano.
# location: tienila generica (valle, zona), è un sito pubblico.
`;

export function sidecarTemplate(exif) {
  const doc = {
    title: { it: 'TODO', en: '' },
    alt: { it: 'TODO descrivi cosa si vede, per chi non può vedere la foto', en: '' },
    caption: { it: '', en: '' },
    location: '',
    tags: [],
    featured: false,
    exif: { ...exif, film_simulation: '' },
  };
  return SIDECAR_HEADER + YAML.stringify(doc);
}

async function expand(inputs) {
  const files = [];
  for (const input of inputs) {
    const info = await stat(input);
    if (info.isDirectory()) {
      for (const name of (await readdir(input)).sort()) {
        if (INPUT_EXT.test(name)) files.push(path.join(input, name));
      }
    } else files.push(input);
  }
  return files;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { slug: { type: 'string' }, force: { type: 'boolean', default: false }, out: { type: 'string' } },
  });
  if (positionals.length === 0) {
    console.error('Uso: npm run ingest -- <file o cartella>... [--slug nome] [--force]');
    process.exitCode = 1;
    return;
  }
  const config = await loadConfig();
  const outDir = path.resolve(ROOT, values.out ?? 'photos');
  await mkdir(outDir, { recursive: true });
  const files = await expand(positionals);
  if (values.slug && files.length !== 1) throw new Error('--slug si può usare con un solo file alla volta.');

  for (const file of files) {
    if (!INPUT_EXT.test(file)) {
      console.warn(`salto   ${file}: formato non supportato (JPEG, TIFF, PNG, WebP)`);
      continue;
    }
    const slug = values.slug ?? slugify(path.basename(file).replace(/\.[^.]+$/, ''));
    if (!SLUG_PATTERN.test(slug)) throw new Error(`Nome non valido "${slug}": usa minuscole, numeri e trattini.`);
    const jpgPath = path.join(outDir, `${slug}.jpg`);
    const ymlPath = path.join(outDir, `${slug}.yml`);
    // Cleaning a file that already sits in photos/ (what the validator asks for) needs no --force.
    const inPlace = path.resolve(file) === jpgPath;
    if ((await exists(jpgPath)) && !values.force && !inPlace) {
      console.warn(`salto   ${slug}: photos/${slug}.jpg esiste già (usa --force per sostituire l'immagine)`);
      continue;
    }

    // Read once into memory, so input and output may be the same file.
    const input = await readFile(file);
    const { exif, hasGps } = await readEmbedded(input);
    const edge = config.images.sourceMaxEdge;
    // rotate() bakes in the EXIF orientation before the metadata is dropped;
    // sharp writes no metadata unless asked to, and converts to sRGB.
    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' })
      .toBuffer({ resolveWithObject: true });
    await writeFile(jpgPath, data);
    const { width, height, size } = info;

    // Texts are never overwritten: --force replaces the image only.
    if (await exists(ymlPath)) {
      console.log(`foto    ${slug}.jpg ${width}x${height} ${(size / 1e6).toFixed(2)} MB (testi in ${slug}.yml lasciati invariati)`);
    } else {
      await writeFile(ymlPath, sidecarTemplate(exif));
      console.log(`foto    ${slug}.jpg ${width}x${height} ${(size / 1e6).toFixed(2)} MB + ${slug}.yml da compilare`);
    }
    if (hasGps) console.log(`        coordinate GPS trovate nell'originale e NON copiate`);
    if (Object.keys(exif).length === 0)
      console.warn(`avviso  ${slug}: nessun dato di scatto nell'originale, compila exif a mano in ${slug}.yml`);
  }
}

// Run only when called directly, not when imported by a test (pathToFileURL keeps this true on Windows too).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
