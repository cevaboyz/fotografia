// Checks photos/ without building anything. Fast enough for the pre-commit hook.
//   node scripts/validate.js [--photos <dir>]
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, ROOT } from './lib/config.js';
import { loadPhotos } from './lib/photos.js';

const { values } = parseArgs({ options: { photos: { type: 'string' } } });
try {
  const config = await loadConfig();
  const { photos, errors, warnings, totalBytes } = await loadPhotos(path.resolve(ROOT, values.photos ?? 'photos'), config);
  // Images belong in photos/ only, where they are checked. Anything tracked or staged
  // elsewhere (a camera file dropped in docs/, say) would be published unchecked.
  if (!values.photos) {
    let tracked = [];
    try {
      tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: ROOT,
        encoding: 'utf8',
      }).split('\0');
    } catch {
      // Not a git checkout (or git missing): nothing to compare against.
    }
    for (const file of tracked) {
      if (/\.(jpe?g|png|webp|avif|heic|heif|tiff?|raf|dng|gif|bmp)$/i.test(file) && !/^photos\/[^/]+$/.test(file)) {
        errors.push(
          `${file}: le immagini sono ammesse solo in photos/ (dove vengono controllate). Spostala fuori dal repo o passala da "npm run ingest". ` +
            'Se è un originale ed è già su GitHub, cancellarlo non basta: vedi "Se un originale è finito qui per sbaglio" in docs/AGGIUNGERE-FOTO.md.',
        );
      }
    }
  }
  for (const warning of warnings) console.warn(`avviso  ${warning}`);
  for (const error of errors) console.error(`errore  ${error}`);
  if (errors.length) {
    console.error(`\n${errors.length} problemi da risolvere.`);
    process.exitCode = 1;
  } else {
    console.log(`ok      ${photos.length} foto valide, ${(totalBytes / 1e6).toFixed(1)} MB in photos/`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
