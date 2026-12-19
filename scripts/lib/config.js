// Loads gallery.config.json and resolves the one value that depends on where the
// build runs: the public URL the images are served from.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function fail(message) {
  throw new Error(`gallery.config.json: ${message}`);
}

function withTrailingSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * The media base URL is resolved in this order:
 *  1. MEDIA_BASE_URL env var (used by tests, or to move the images to another host)
 *  2. media.baseUrl in the config, unless it is "auto"
 *  3. the GitHub Pages URL derived from GITHUB_REPOSITORY (set by GitHub Actions)
 * Returns null when nothing is known (plain local build): the caller then skips the
 * OVH variant, because a skeleton without an absolute image URL would be broken.
 */
export function resolveMediaBaseUrl(config, env = process.env) {
  const candidates = [env.MEDIA_BASE_URL, config.media.baseUrl === 'auto' ? '' : config.media.baseUrl];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let url;
    try {
      url = new URL(candidate);
    } catch {
      throw new Error(`URL delle immagini non valido: "${candidate}"`);
    }
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      throw new Error(`L'URL delle immagini deve essere https: "${candidate}"`);
    }
    return withTrailingSlash(url.href);
  }
  const repository = env.GITHUB_REPOSITORY;
  if (repository && /^[\w.-]+\/[\w.-]+$/.test(repository)) {
    const [owner, repo] = repository.split('/');
    const host = `${owner.toLowerCase()}.github.io`;
    // A repo named <owner>.github.io is the user site and is served from the root.
    return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
  }
  return null;
}

export function validateConfig(config) {
  if (!config || typeof config !== 'object') fail('deve essere un oggetto JSON');
  const { site, media, images, budgets } = config;
  if (!site || typeof site.origin !== 'string' || !/^https:\/\/[^/]+$/.test(site.origin)) {
    fail('site.origin deve essere un origin https senza barra finale, es. "https://www.example.com"');
  }
  if (typeof site.path !== 'string' || !/^\/([\w-]+\/)+$/.test(site.path)) {
    fail('site.path deve iniziare e finire con "/", es. "/fotografia/"');
  }
  if (typeof site.author !== 'string' || !site.author.trim()) fail('site.author mancante');
  if (!media || typeof media.baseUrl !== 'string') fail('media.baseUrl mancante (usa "auto")');
  const edges = images?.longEdges;
  if (!Array.isArray(edges) || edges.length === 0 || edges.some((n) => !Number.isInteger(n) || n < 200 || n > 6000)) {
    fail('images.longEdges deve essere una lista di interi tra 200 e 6000');
  }
  if ([...edges].sort((a, b) => a - b).join() !== edges.join() || new Set(edges).size !== edges.length) {
    fail('images.longEdges deve essere in ordine crescente e senza duplicati');
  }
  for (const key of ['avifQuality', 'webpQuality']) {
    if (!Number.isInteger(images[key]) || images[key] < 1 || images[key] > 100) fail(`images.${key} deve essere tra 1 e 100`);
  }
  for (const key of ['sourceMaxEdge', 'sourceMaxBytes']) {
    if (!Number.isInteger(images[key]) || images[key] <= 0) fail(`images.${key} deve essere un intero positivo`);
  }
  for (const key of ['ovhBytes', 'pagesWarnBytes', 'pagesMaxBytes', 'photosDirMaxBytes']) {
    if (!Number.isInteger(budgets?.[key]) || budgets[key] <= 0) fail(`budgets.${key} deve essere un intero positivo`);
  }
  if (config.tagLabels && typeof config.tagLabels !== 'object') fail('tagLabels deve essere un oggetto');
  return config;
}

export async function loadConfig(file = path.join(ROOT, 'gallery.config.json')) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    fail(`non leggibile (${error.message})`);
  }
  return validateConfig(parsed);
}
