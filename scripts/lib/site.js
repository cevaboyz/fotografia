// Renders the static pages. The same template produces two variants:
//  - "pages": self-contained copy published on GitHub Pages next to the images (preview, not indexed)
//  - "ovh":   the light skeleton for the personal site, which loads images from the media URL
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './config.js';

const SITE_DIR = path.join(ROOT, 'site');
// Exactly the faces styles.css names: every other weight would be dead weight on the skeleton.
const FONT_FILES = [
  ['@fontsource/ibm-plex-mono', ['latin-400', 'latin-ext-400', 'latin-500']],
  ['@fontsource/space-grotesk', ['latin-300', 'latin-500']],
];

export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** JSON that is safe inside a <script> element: "</script>" and "<!--" cannot appear. */
export const jsonForScript = (value) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, '');

/** {{name}} is HTML-escaped, {{{name}}} is inserted as is. An unknown name is a bug, so it throws. */
export function renderTemplate(template, values) {
  const lookup = (name) => {
    if (!(name in values)) throw new Error(`Template: valore mancante per "${name}"`);
    return values[name];
  };
  // One pass: inserted text is never scanned again, so braces inside a value stay literal.
  return template.replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g, (_, raw, escaped) =>
    raw ? String(lookup(raw)) : escapeHtml(lookup(escaped)),
  );
}

export function buildCsp({ siteOrigin, mediaOrigin }) {
  const img = ["'self'", 'data:', siteOrigin, mediaOrigin].filter(Boolean);
  const connect = ["'self'", mediaOrigin].filter(Boolean);
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    `img-src ${[...new Set(img)].join(' ')}`,
    `connect-src ${[...new Set(connect)].join(' ')}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

async function fingerprint(file) {
  const content = await readFile(path.join(SITE_DIR, 'assets', file));
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 10);
  const ext = path.extname(file);
  return { name: `${path.basename(file, ext)}.${hash}${ext}`, content };
}

/**
 * Writes one variant of the site into outDir.
 * mediaBaseUrl: absolute URL for the "ovh" variant, null for "pages" (images sit next to the page).
 * contact: the address for requests as lib/contact.js prepares it; without it people are sent to the contacts of the site.
 */
export async function buildSite({ outDir, variant, config, mediaBaseUrl, share, year, contact }) {
  const template = await readFile(path.join(SITE_DIR, 'index.template.html'), 'utf8');
  const strings = JSON.parse(await readFile(path.join(SITE_DIR, 'strings.json'), 'utf8'));
  const assetsDir = path.join(outDir, 'assets');
  await mkdir(path.join(assetsDir, 'fonts'), { recursive: true });

  const [css, theme, app] = await Promise.all(['styles.css', 'theme.js', 'app.js'].map(fingerprint));
  for (const asset of [css, theme, app]) await writeFile(path.join(assetsDir, asset.name), asset.content);
  for (const [pkg, faces] of FONT_FILES) {
    const family = pkg.split('/')[1];
    for (const face of faces) {
      const file = `${family}-${face}-normal.woff2`;
      await cp(path.join(ROOT, 'node_modules', pkg, 'files', file), path.join(assetsDir, 'fonts', file));
    }
  }

  const { origin, path: sitePath, author } = config.site;
  const urls = { it: `${origin}${sitePath}`, en: `${origin}${sitePath}en/` };
  const mediaOrigin = mediaBaseUrl ? new URL(mediaBaseUrl).origin : null;
  // Always the same address (see buildShareImage): the skeleton keeps working when the cover photo changes.
  const shareUrl = mediaBaseUrl ? new URL(share?.src ?? 'media/share.jpg', mediaBaseUrl).href : null;

  for (const lang of ['it', 'en']) {
    const t = strings[lang];
    const other = lang === 'it' ? 'en' : 'it';
    const toRoot = lang === 'it' ? '' : '../';
    const clientConfig = {
      lang,
      // Relative for the self-contained copy, absolute when images live on another host.
      mediaBase: mediaBaseUrl ?? (toRoot || './'),
      tagLabels: config.tagLabels ?? {},
      ...(contact && { contact }),
      strings: t,
    };
    const html = renderTemplate(template, {
      ...t,
      lang,
      otherLang: other,
      otherLangUrl: lang === 'it' ? 'en/' : '../',
      csp: buildCsp({ siteOrigin: origin, mediaOrigin }),
      // Only the copy on the personal site should be indexed; the Pages copy is a duplicate.
      robots: variant === 'ovh' ? 'index, follow' : 'noindex, follow',
      canonical: urls[lang],
      urlIt: urls.it,
      urlEn: urls.en,
      ogLocale: lang === 'it' ? 'it_IT' : 'en_GB',
      shareTags: shareUrl
        ? `<meta property="og:image" content="${escapeHtml(shareUrl)}" />\n    <meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />\n    <meta name="twitter:card" content="summary_large_image" />`
        : '<meta name="twitter:card" content="summary" />',
      preconnect: mediaOrigin && mediaOrigin !== origin ? `<link rel="preconnect" href="${escapeHtml(mediaOrigin)}" crossorigin />` : '',
      siteOrigin: origin,
      homeUrl: lang === 'it' ? `${origin}/` : `${origin}/en/`,
      privacyUrl: lang === 'it' ? `${origin}/privacy/` : `${origin}/en/privacy/`,
      contactUrl: lang === 'it' ? `${origin}/#contact` : `${origin}/en/#contact`,
      assets: `${toRoot}assets/`,
      cssFile: css.name,
      themeFile: theme.name,
      appFile: app.name,
      author,
      year,
      configJson: jsonForScript(clientConfig),
    });
    const dir = lang === 'it' ? outDir : path.join(outDir, 'en');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), html);
  }

  if (variant === 'ovh') {
    // As an HTTP header the policy can also forbid framing, which a <meta> policy cannot.
    const headerCsp = `${buildCsp({ siteOrigin: origin, mediaOrigin })}; frame-ancestors 'none'`;
    const htaccess = await readFile(path.join(SITE_DIR, 'htaccess.txt'), 'utf8');
    await writeFile(path.join(outDir, '.htaccess'), htaccess.replace('{{csp}}', headerCsp));
  } else {
    // Tells GitHub Pages to publish the files untouched (no Jekyll processing).
    await writeFile(path.join(outDir, '.nojekyll'), '');
  }
}

/** Total size of a directory tree in bytes. */
export async function directorySize(dir) {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await readFile(path.join(entry.parentPath, entry.name))).length;
  }
  return total;
}
