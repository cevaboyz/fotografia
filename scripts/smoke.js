// Checks the published gallery from the outside, the way a visitor's browser uses it.
//   node scripts/smoke.js
// MEDIA_BASE_URL / GITHUB_REPOSITORY select the image host (same rules as the build).
// CHECK_SITE=true also checks the page on the personal site.
import { loadConfig, resolveMediaBaseUrl } from './lib/config.js';

const RETRIES = 6;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** GitHub Pages can take a minute to serve a new deployment: retry before failing. */
async function attempt(label, check) {
  for (let i = 1; ; i += 1) {
    try {
      const result = await check();
      console.log(`ok      ${label}`);
      return result;
    } catch (error) {
      if (i >= RETRIES) throw new Error(`${label}: ${error.message}`);
      console.log(`riprovo ${label} (${error.message})`);
      await sleep(10000 * i);
    }
  }
}

async function get(url, init) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), ...init });
  if (!response.ok) throw new Error(`HTTP ${response.status} per ${url}`);
  return response;
}

const config = await loadConfig();
const mediaBase = resolveMediaBaseUrl(config);
if (!mediaBase) {
  console.error('URL delle immagini sconosciuto: imposta MEDIA_BASE_URL o GITHUB_REPOSITORY.');
  process.exit(1);
}
const siteUrl = `${config.site.origin}${config.site.path}`;

try {
  const manifest = await attempt(`manifest ${mediaBase}manifest.json`, async () => {
    // Same request a browser on the personal site makes: cross-origin, so CORS must allow it.
    const response = await get(new URL('manifest.json', mediaBase), { headers: { Origin: config.site.origin } });
    const allow = response.headers.get('access-control-allow-origin');
    if (allow !== '*' && allow !== config.site.origin) throw new Error(`CORS non consente ${config.site.origin} (header: ${allow})`);
    const data = await response.json();
    if (data.schema !== 1 || !Array.isArray(data.photos)) throw new Error('formato del manifest inatteso');
    return data;
  });

  if (manifest.photos.length > 0) {
    const first = manifest.photos[0].sources.webp[0].src;
    await attempt(`immagine ${first}`, async () => {
      const response = await get(new URL(first, mediaBase));
      const type = response.headers.get('content-type') ?? '';
      if (!type.startsWith('image/')) throw new Error(`content-type inatteso: ${type}`);
    });
  } else {
    console.log('avviso  nessuna foto pubblicata');
  }

  if (process.env.CHECK_SITE === 'true') {
    await attempt(`pagina ${siteUrl}`, async () => {
      const html = await (await get(siteUrl)).text();
      if (!html.includes('id="gallery-config"')) throw new Error('la pagina non è la galleria');
      if (!html.includes(`"mediaBase":"${mediaBase}"`))
        throw new Error(`la pagina non punta a ${mediaBase}: lo scheletro su OVH è da aggiornare`);
      if (!/http-equiv="content-security-policy"/i.test(html)) throw new Error('manca la Content-Security-Policy');
    });
    await attempt(`pagina ${siteUrl}en/`, async () => {
      await get(`${siteUrl}en/`);
    });
  }
  console.log('\nGalleria raggiungibile.');
} catch (error) {
  console.error(`\nerrore  ${error.message}`);
  process.exit(1);
}
