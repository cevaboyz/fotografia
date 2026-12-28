// Builds everything into dist/:
//   dist/site-pages/        -> published on GitHub Pages: images, manifest.json and a preview of the gallery
//   dist/site-ovh/fotografia/ -> the light skeleton to upload to the personal site
//
// Usage: node scripts/build.js [--photos <dir>] [--out <dir>]
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConfig, resolveMediaBaseUrl, ROOT } from './lib/config.js';
import { contactFrom } from './lib/contact.js';
import { presentExif } from './lib/exif.js';
import { buildDerivatives, buildShareImage, publishedAt } from './lib/images.js';
import { loadPhotos } from './lib/photos.js';
import { buildSite, directorySize } from './lib/site.js';

const mb = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;

export function toManifestEntry(photo, derivatives) {
  const entry = {
    id: photo.id,
    title: photo.title,
    alt: photo.alt,
    width: derivatives.sources.webp.at(-1).w,
    height: derivatives.sources.webp.at(-1).h,
    lqip: derivatives.lqip,
    sources: derivatives.sources,
    exif: presentExif(photo.exif),
  };
  if (Object.keys(photo.caption).length) entry.caption = photo.caption;
  if (photo.location) entry.location = photo.location;
  if (photo.tags.length) entry.tags = photo.tags;
  if (photo.featured) entry.featured = true;
  if (photo.exif.taken_at) entry.takenAt = photo.exif.taken_at;
  return entry;
}

async function main() {
  const { values } = parseArgs({
    options: { photos: { type: 'string' }, out: { type: 'string' }, 'media-base-url': { type: 'string' } },
  });
  const config = await loadConfig();
  const contact = contactFrom();
  const photosDir = path.resolve(ROOT, values.photos ?? 'photos');
  const outRoot = path.resolve(ROOT, values.out || 'dist');
  const pagesDir = path.join(outRoot, 'site-pages');
  const ovhDir = path.join(outRoot, 'site-ovh', config.site.path.replace(/^\/|\/$/g, ''));
  const cacheDir = path.join(ROOT, '.cache', 'derivatives');

  const { photos: all, errors, warnings } = await loadPhotos(photosDir, config);
  for (const warning of warnings) console.warn(`avviso  ${warning}`);
  if (errors.length) {
    for (const error of errors) console.error(`errore  ${error}`);
    throw new Error(`${errors.length} problemi nelle foto: build interrotta, nulla è stato pubblicato.`);
  }
  const photos = all.filter((photo) => !photo.hidden);

  // The output folder is wiped before every build. Refuse to wipe anything that is not
  // an earlier build (or empty), so a mistyped --out can never delete the repo or a home folder.
  const existing = await readdir(outRoot).catch(() => []);
  const foreign = existing.filter((name) => name !== 'site-pages' && name !== 'site-ovh');
  if (foreign.length > 0) {
    throw new Error(
      `La cartella di output ${outRoot} contiene altri file (${foreign.slice(0, 3).join(', ')}): non la cancello. Scegli una cartella vuota con --out.`,
    );
  }
  await rm(outRoot, { recursive: true, force: true });
  await mkdir(pagesDir, { recursive: true });

  const mediaBaseUrl = resolveMediaBaseUrl(
    config,
    values['media-base-url'] ? { ...process.env, MEDIA_BASE_URL: values['media-base-url'] } : process.env,
  );
  // Only the real gallery is online.
  const published = mediaBaseUrl && !values.photos ? publishedAt(mediaBaseUrl) : undefined;

  const entries = [];
  for (const [index, photo] of photos.entries()) {
    const derivatives = await buildDerivatives(photo, config, path.join(pagesDir, 'media'), cacheDir, published);
    entries.push(toManifestEntry(photo, derivatives));
    console.log(`foto    ${String(index + 1).padStart(2)}/${photos.length} ${photo.id} (${mb(derivatives.bytes)})`);
  }

  if (published?.count) console.log(`cache   ${published.count} file ripresi dalla galleria che è già online`);

  // The link-preview image: the first featured photo, otherwise the first one.
  const cover = photos.find((photo) => photo.featured) ?? photos[0];
  const share = cover ? await buildShareImage(cover, path.join(pagesDir, 'media')) : null;

  // No timestamp inside: identical photos must give an identical manifest, so unchanged
  // content keeps its cache validators and deploys stay no-ops.
  const manifest = { schema: 1, count: entries.length, photos: entries };
  await writeFile(path.join(pagesDir, 'manifest.json'), JSON.stringify(manifest));

  const year = String(new Date().getFullYear());
  await buildSite({ outDir: pagesDir, variant: 'pages', config, mediaBaseUrl: null, share: null, year, contact });

  if (mediaBaseUrl) {
    await buildSite({ outDir: ovhDir, variant: 'ovh', config, mediaBaseUrl, share, year, contact });
    const ovhBytes = await directorySize(ovhDir);
    console.log(`ovh     ${mb(ovhBytes)} in ${path.relative(ROOT, ovhDir)} (immagini da ${mediaBaseUrl})`);
    if (ovhBytes > config.budgets.ovhBytes) {
      throw new Error(`Lo scheletro per OVH pesa ${mb(ovhBytes)}, oltre il limite di ${mb(config.budgets.ovhBytes)}.`);
    }
  } else {
    console.warn('avviso  URL delle immagini sconosciuto (né MEDIA_BASE_URL né GITHUB_REPOSITORY): salto lo scheletro per OVH.');
  }

  const pagesBytes = await directorySize(pagesDir);
  console.log(`pages   ${mb(pagesBytes)} in ${path.relative(ROOT, pagesDir)} (${entries.length} foto)`);
  if (pagesBytes > config.budgets.pagesMaxBytes) {
    throw new Error(
      `Il sito su GitHub Pages peserebbe ${mb(pagesBytes)}: il limite di GitHub è 1 GB. Togli qualche foto o riduci images.longEdges.`,
    );
  }
  if (pagesBytes > config.budgets.pagesWarnBytes) {
    const message = `Il sito su GitHub Pages pesa ${mb(pagesBytes)}: ti stai avvicinando al limite di 1 GB.`;
    console.warn(`avviso  ${message}`);
    // Shown as a yellow annotation in the GitHub Actions run summary.
    if (process.env.GITHUB_ACTIONS) console.log(`::warning::${message}`);
  }
}

// Run only when called directly, not when imported by a test (pathToFileURL keeps this true on Windows too).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  });
}
