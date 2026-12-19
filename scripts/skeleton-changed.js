// Tells the deploy workflow whether the skeleton on the personal site needs a new upload.
//   node scripts/skeleton-changed.js <built skeleton folder>
// Compares the freshly built pages with the ones currently online. The HTML names every
// CSS and JS file by content hash, so identical pages mean an identical skeleton.
// (A change to .htaccess or fonts alone is not visible this way: run the Deploy workflow
// by hand with "force upload" for those.)
// Prints changed=true|false and appends it to $GITHUB_OUTPUT when set.
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from './lib/config.js';

const dir = process.argv[2];
if (!dir) {
  console.error('uso: node scripts/skeleton-changed.js <cartella dello scheletro>');
  process.exit(1);
}
const config = await loadConfig();
const base = `${config.site.origin}${config.site.path}`;

let changed = false;
for (const page of ['index.html', 'en/index.html']) {
  const local = await readFile(path.join(dir, page), 'utf8');
  try {
    const url = `${base}${page.replace(/index\.html$/, '')}`;
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const live = response.ok ? await response.text() : null;
    if (live !== local) {
      changed = true;
      console.log(`diverso  ${url}${response.ok ? '' : ` (HTTP ${response.status})`}`);
    } else console.log(`uguale   ${url}`);
  } catch (error) {
    // Unreachable site: uploading again is the safe answer.
    changed = true;
    console.log(`non raggiungibile ${base}${page} (${error.message})`);
  }
}
console.log(`changed=${changed}`);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
