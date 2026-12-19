// Checks photos/ without building anything. Fast enough for the pre-commit hook.
//   node scripts/validate.js [--photos <dir>]
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig, ROOT } from './lib/config.js';
import { loadPhotos } from './lib/photos.js';

const { values } = parseArgs({ options: { photos: { type: 'string' } } });
try {
  const config = await loadConfig();
  const { photos, errors, warnings, totalBytes } = await loadPhotos(path.resolve(ROOT, values.photos ?? 'photos'), config);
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
