// Loads photos/<id>.jpg + photos/<id>.yml and checks everything that could break the
// gallery or leak something private. Used by both `validate` (report) and `build` (gate).
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import YAML from 'yaml';
import { readEmbedded, normalizeTakenAt } from './exif.js';
import { jpegExtras } from './jpeg.js';
import { SLUG_PATTERN } from './slug.js';

const IMAGE_EXT = /\.jpe?g$/i;
const OS_NOISE = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i;
const TOP_KEYS = ['title', 'alt', 'caption', 'location', 'tags', 'featured', 'hidden', 'order', 'exif'];
const EXIF_KEYS = ['camera', 'lens', 'focal_length', 'focal_length_35', 'aperture', 'exposure_time', 'iso', 'taken_at', 'film_simulation'];
const NUMERIC_EXIF = ['focal_length', 'focal_length_35', 'aperture', 'exposure_time', 'iso'];
const LANGS = ['it', 'en'];

/** Accepts "text" or { it, en }; returns { it, en? } with empty values dropped, or an error string. */
export function localized(value, { required }) {
  if (value == null || value === '') return required ? 'mancante' : {};
  if (typeof value === 'string') return { it: value.trim() };
  if (typeof value !== 'object' || Array.isArray(value)) return 'deve essere un testo oppure { it, en }';
  const out = {};
  for (const [lang, text] of Object.entries(value)) {
    if (!LANGS.includes(lang)) return `lingua non supportata "${lang}" (usa it, en)`;
    if (text == null || text === '') continue;
    if (typeof text !== 'string') return `"${lang}" deve essere un testo`;
    if (text.trim()) out[lang] = text.trim();
  }
  if (required && !out.it) return 'il testo italiano ("it") è obbligatorio';
  return out;
}

const hasTodo = (text) => /\bTODO\b/.test(text);

/** Validates one parsed sidecar. Pure: returns { meta, errors }. */
export function validateSidecar(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { meta: null, errors: ['il file deve contenere campi chiave: valore'] };
  }
  for (const key of Object.keys(data)) {
    if (!TOP_KEYS.includes(key)) errors.push(`campo sconosciuto "${key}" (ammessi: ${TOP_KEYS.join(', ')})`);
  }
  const meta = {};
  for (const [field, required] of [
    ['title', true],
    ['alt', true],
    ['caption', false],
  ]) {
    const result = localized(data[field], { required });
    if (typeof result === 'string') {
      errors.push(`${field}: ${result}`);
      meta[field] = {};
    } else {
      meta[field] = result;
      for (const [lang, text] of Object.entries(result)) {
        if (hasTodo(text)) errors.push(`${field}.${lang}: contiene ancora "TODO"`);
      }
    }
  }
  if (meta.title.it && meta.title.it.length > 80) errors.push('title.it: massimo 80 caratteri');
  if (meta.alt.it && meta.alt.it.length > 300) errors.push('alt.it: massimo 300 caratteri');

  if (data.location != null && typeof data.location !== 'string') errors.push('location: deve essere un testo');
  meta.location = typeof data.location === 'string' ? data.location.trim() : '';
  if (hasTodo(meta.location)) errors.push('location: contiene ancora "TODO"');

  meta.tags = [];
  if (data.tags != null) {
    if (!Array.isArray(data.tags)) errors.push('tags: deve essere una lista, es. [montagna, alba]');
    else {
      for (const tag of data.tags) {
        if (typeof tag !== 'string' || !SLUG_PATTERN.test(tag)) {
          errors.push(`tags: "${tag}" non valido (solo minuscole, numeri e trattini)`);
        } else if (!meta.tags.includes(tag)) meta.tags.push(tag);
      }
    }
  }
  for (const flag of ['featured', 'hidden']) {
    if (data[flag] != null && typeof data[flag] !== 'boolean') errors.push(`${flag}: deve essere true o false`);
    meta[flag] = data[flag] === true;
  }
  if (data.order != null && !Number.isFinite(data.order)) errors.push('order: deve essere un numero');
  meta.order = Number.isFinite(data.order) ? data.order : null;

  meta.exif = {};
  if (data.exif != null) {
    if (typeof data.exif !== 'object' || Array.isArray(data.exif)) errors.push('exif: deve contenere campi chiave: valore');
    else {
      for (const [key, value] of Object.entries(data.exif)) {
        if (!EXIF_KEYS.includes(key)) {
          errors.push(`exif: campo sconosciuto "${key}" (ammessi: ${EXIF_KEYS.join(', ')})`);
          continue;
        }
        if (value == null || value === '') continue;
        if (NUMERIC_EXIF.includes(key)) {
          if (typeof value !== 'number' || !(value > 0)) errors.push(`exif.${key}: deve essere un numero positivo`);
          else meta.exif[key] = value;
        } else if (key === 'taken_at') {
          const normalized = normalizeTakenAt(value);
          if (!normalized) errors.push('exif.taken_at: usa il formato 2026-10-12T07:41:00');
          else meta.exif.taken_at = normalized;
        } else if (typeof value !== 'string') errors.push(`exif.${key}: deve essere un testo`);
        else meta.exif[key] = value.trim();
      }
    }
  }
  return { meta, errors };
}

/** Newest first; an explicit `order` wins (lower comes first); featured breaks ties. */
export function sortPhotos(photos) {
  return [...photos].sort((a, b) => {
    const ao = a.order ?? Infinity;
    const bo = b.order ?? Infinity;
    if (ao !== bo) return ao - bo;
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const at = a.exif.taken_at ?? '';
    const bt = b.exif.taken_at ?? '';
    if (at !== bt) return at < bt ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  });
}

/**
 * Reads the whole photos directory.
 * Returns { photos, errors, warnings, totalBytes }; errors are strings prefixed with the file name.
 */
export async function loadPhotos(dir, config) {
  const errors = [];
  const warnings = [];
  const entries = [];
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      // Files the operating system drops into folders; .gitignore keeps them out of the repo.
      if (OS_NOISE.test(entry.name)) continue;
      if (entry.isFile()) entries.push(entry.name);
      // A sub-folder or link would escape every check below, so it is refused outright.
      else errors.push(`${entry.name}: in photos/ non sono ammesse sottocartelle o collegamenti, solo file .jpg e .yml`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const images = entries.filter((name) => IMAGE_EXT.test(name)).sort();
  const sidecars = new Set(entries.filter((name) => name.endsWith('.yml')));
  for (const name of entries) {
    if (IMAGE_EXT.test(name) || name.endsWith('.yml') || name === 'README.md' || name === '.gitkeep') continue;
    errors.push(`${name}: tipo di file non previsto in photos/ (solo .jpg e .yml). Usa "npm run ingest" per convertire.`);
  }

  const photos = [];
  const seen = new Set();
  let totalBytes = 0;
  for (const file of images) {
    const id = file.replace(IMAGE_EXT, '');
    const fail = (message) => errors.push(`${file}: ${message}`);
    if (!SLUG_PATTERN.test(id)) {
      fail('nome non valido: usa solo minuscole, numeri e trattini (es. 2026-10-lago-nero.jpg)');
      continue;
    }
    if (seen.has(id)) {
      fail(`esiste già un'altra immagine con lo stesso nome "${id}"`);
      continue;
    }
    seen.add(id);
    const sidecarName = `${id}.yml`;
    // Keep checking the image even without a sidecar: a GPS position must always be reported.
    const hasSidecar = sidecars.delete(sidecarName);
    if (!hasSidecar) fail(`manca ${sidecarName} con titolo e testo alternativo`);
    const filePath = path.join(dir, file);
    const bytes = (await stat(filePath)).size;
    totalBytes += bytes;
    if (bytes > config.images.sourceMaxBytes) {
      fail(
        `pesa ${(bytes / 1e6).toFixed(1)} MB, il limite è ${(config.images.sourceMaxBytes / 1e6).toFixed(1)} MB. Ripassala da "npm run ingest".`,
      );
    }

    let width;
    let height;
    try {
      const info = await sharp(filePath).metadata();
      if (info.format !== 'jpeg') fail(`il contenuto non è un JPEG (${info.format})`);
      width = info.width;
      height = info.height;
      // Policy: a committed source holds pixels only. EXIF, XMP and IPTC can carry GPS
      // positions, serial numbers, names and contact details, and the repo is public.
      const blocks = ['exif', 'xmp', 'iptc'].filter((key) => info[key]?.length > 0);
      if (blocks.length > 0) {
        const embedded = await readEmbedded(filePath);
        const worst = embedded.hasGps
          ? ' Tra questi ci sono COORDINATE GPS: non fare commit di questo file.'
          : embedded.serialKeys.length > 0
            ? " Tra questi ci sono numeri di serie dell'attrezzatura."
            : '';
        fail(
          `contiene metadati incorporati (${blocks.join(', ').toUpperCase()}).${worst} Ripassala da "npm run ingest", che li sposta nel file .yml e li toglie dall'immagine.`,
        );
      }
    } catch (error) {
      fail(`immagine illeggibile (${error.message})`);
      continue;
    }
    const longEdge = Math.max(width, height);
    if (longEdge > config.images.sourceMaxEdge) {
      fail(
        `lato lungo ${longEdge}px, il limite è ${config.images.sourceMaxEdge}px: nel repo pubblico vanno solo versioni ridotte. Ripassala da "npm run ingest".`,
      );
    }
    // Second, stricter look at the raw bytes: comments, previews, profiles, appended data.
    const extras = jpegExtras(await readFile(filePath));
    if (extras.length > 0) {
      fail(`oltre all'immagine contiene: ${extras.join('; ')}. Ripassala da "npm run ingest", che lascia solo i pixel.`);
    }
    if (longEdge < 1200) warnings.push(`${file}: lato lungo ${longEdge}px, apparirà poco nitida a schermo intero`);

    if (!hasSidecar) continue;
    let data;
    try {
      data = YAML.parse(await readFile(path.join(dir, sidecarName), 'utf8'));
    } catch (error) {
      // The usual reason: "it: Alba: il primo sole". The person who wrote it does not read English error messages.
      const hint = /mapping|implicit key/i.test(error.message)
        ? 'un testo che contiene i due punti va messo tra virgolette'
        : "c'è un errore di scrittura";
      errors.push(
        `${sidecarName}: ${hint}${error.linePos ? `, alla riga ${error.linePos[0].line}` : ''} (YAML non valido: ${error.message.split('\n')[0]})`,
      );
      continue;
    }
    const { meta, errors: sidecarErrors } = validateSidecar(data);
    for (const message of sidecarErrors) errors.push(`${sidecarName}: ${message}`);
    if (!meta) continue;

    const exif = meta.exif;
    if (!exif.taken_at) warnings.push(`${sidecarName}: manca exif.taken_at, la foto finirà in fondo all'ordinamento per data`);
    photos.push({ ...meta, exif, id, file, filePath, width, height, bytes });
  }
  for (const orphan of sidecars) {
    errors.push(`${orphan}: nessuna immagine corrispondente (${orphan.replace(/\.yml$/, '.jpg')})`);
  }
  if (totalBytes > config.budgets.photosDirMaxBytes) {
    errors.push(
      `photos/: ${(totalBytes / 1e6).toFixed(0)} MB in totale, oltre il limite di ${(config.budgets.photosDirMaxBytes / 1e6).toFixed(0)} MB impostato in gallery.config.json`,
    );
  }
  return { photos: sortPhotos(photos), errors, warnings, totalBytes };
}
