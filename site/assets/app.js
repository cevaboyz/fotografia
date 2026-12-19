// Gallery front end. No framework and no build step: one ES module that reads the
// manifest produced by scripts/build.js and renders grid, filters and lightbox.
//
// Everything that comes from the manifest is written with textContent or through the
// CSSOM, never as HTML, because the manifest may live on another origin.

const config = JSON.parse(document.getElementById('gallery-config').textContent);
const { lang, strings: t } = config;
const mediaBase = new URL(config.mediaBase, document.baseURI);
const HASH_PREFIX = '#foto=';
const MANIFEST_TIMEOUT_MS = 15000;
// Generous ceilings: a real manifest is a few hundred kB. They bound the work a broken or hostile one can cause.
const MANIFEST_MAX_CHARS = 5_000_000;
const MAX_PHOTOS = 1000;
const MAX_SOURCES = 16;
// British English gives day-month-year, the order used everywhere else on the site.
const DATE_LOCALE = { it: 'it-IT', en: 'en-GB' };

const $ = (selector, root = document) => root.querySelector(selector);
const grid = $('[data-grid]');
const statusBox = $('[data-status]');
const statusText = $('[data-status-text]');
const retryButton = $('[data-retry]');
const filtersBox = $('[data-filters]');
const statsLine = $('[data-stats]');
const dialog = $('[data-lightbox]');
const lb = {
  counter: $('[data-lb-counter]'),
  figure: $('[data-lb-figure]'),
  picture: $('[data-lb-picture]'),
  stage: $('[data-lb-stage]'),
  file: $('[data-lb-file]'),
  title: $('[data-lb-title]'),
  caption: $('[data-lb-caption]'),
  meta: $('[data-lb-meta]'),
  tags: $('[data-lb-tags]'),
  info: $('[data-lb-info]'),
  prev: $('[data-lb-prev]'),
  next: $('[data-lb-next]'),
};

/** All photos from the manifest, and the subset left after filtering (what the lightbox walks). */
let photos = [];
let visible = [];
let activeTag = null;
let current = -1;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Picks the page language, falling back to Italian (always present). */
const pick = (value) => (value && (value[lang] || value.it)) || '';

// Object.hasOwn: a tag called "constructor" must not pick up an inherited property.
const tagLabel = (tag) => (Object.hasOwn(config.tagLabels ?? {}, tag) && config.tagLabels[tag]?.[lang]) || tag;

/** Resolves a manifest path and refuses anything that would leave the media origin. */
function mediaUrl(src) {
  const url = new URL(src, mediaBase);
  if (url.origin !== mediaBase.origin) throw new Error(`Unexpected media origin: ${url.origin}`);
  return url.href;
}

const srcset = (list) => list.map((item) => `${mediaUrl(item.src)} ${item.w}w`).join(', ');

/** The entry closest to (and not below) the wanted width: used as the plain `src` fallback. */
function closest(list, width) {
  return list.find((item) => item.w >= width) ?? list[list.length - 1];
}

function buildPicture(picture, photo, { sizes, alt, eager }) {
  picture.replaceChildren();
  for (const format of ['avif', 'webp']) {
    const list = photo.sources?.[format];
    if (!list?.length) continue;
    const source = el('source');
    source.type = `image/${format}`;
    source.srcset = srcset(list);
    source.sizes = sizes;
    picture.append(source);
  }
  const img = el('img');
  const fallback = closest(photo.sources.webp ?? photo.sources.avif, 960);
  img.alt = alt;
  img.width = fallback.w;
  img.height = fallback.h;
  img.decoding = 'async';
  img.loading = eager ? 'eager' : 'lazy';
  const done = () => img.classList.add('is-loaded');
  img.addEventListener('load', done);
  img.addEventListener('error', done); // show the alt text instead of an invisible box
  img.src = mediaUrl(fallback.src);
  picture.append(img);
  if (img.complete) done();
  return img;
}

/** "2026-10-12T07:41:00" is camera local time: format the date without any zone shift. */
function formatDate(takenAt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(takenAt ?? '');
  if (!m) return '';
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat(DATE_LOCALE[lang] ?? lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    date,
  );
}

function shortMeta(photo) {
  const e = photo.exif ?? {};
  return [e.focal, e.aperture, e.shutter, e.iso].filter(Boolean).join(' · ');
}

// ---------- grid ----------

function createTile(photo) {
  const ratio = photo.width / photo.height;
  const li = el('li', 'tile');
  li.dataset.id = photo.id;
  li.style.setProperty('--ar', ratio.toFixed(4));
  // Strict shape check: the value ends up inside a CSS url(), so nothing but base64 may pass.
  if (typeof photo.lqip === 'string' && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(photo.lqip)) {
    li.style.backgroundImage = `url("${photo.lqip}")`;
  }
  const link = el('a');
  link.href = `${HASH_PREFIX}${photo.id}`;
  const picture = el('picture');
  // Tiles are roughly ratio * row height wide; wide panoramas need a larger candidate.
  const desktop = Math.min(100, Math.max(25, Math.round(ratio * 22)));
  buildPicture(picture, photo, {
    sizes: `(max-width: 40rem) 100vw, (max-width: 64rem) ${Math.min(100, desktop * 2)}vw, ${desktop}vw`,
    alt: pick(photo.alt),
  });
  const caption = el('span', 'tile-caption');
  caption.append(el('span', 'tile-title', pick(photo.title)));
  const meta = shortMeta(photo);
  if (meta) caption.append(el('span', 'tile-meta label-term', meta));
  link.append(picture, caption);
  li.append(link);
  return li;
}

function renderGrid() {
  visible = activeTag ? photos.filter((photo) => photo.tags?.includes(activeTag)) : photos;
  const shown = new Set(visible.map((photo) => photo.id));
  for (const tile of grid.children) tile.hidden = !shown.has(tile.dataset.id);
}

function renderFilters() {
  const counts = new Map();
  for (const photo of photos) for (const tag of photo.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  filtersBox.replaceChildren();
  // A single tag (or none) would be a filter with nothing to choose.
  if (counts.size < 2) {
    filtersBox.hidden = true;
    return;
  }
  const add = (tag, label, count) => {
    const button = el('button', 'btn-term btn-ghost', `${label} ${count}`);
    button.type = 'button';
    button.dataset.tag = tag ?? '';
    button.setAttribute('aria-pressed', String(activeTag === tag));
    filtersBox.append(button);
  };
  add(null, t.all, photos.length);
  for (const [tag, count] of [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    add(tag, tagLabel(tag), count);
  }
  filtersBox.hidden = false;
}

function setFilter(tag) {
  activeTag = tag;
  for (const button of filtersBox.children) {
    button.setAttribute('aria-pressed', String((button.dataset.tag || null) === tag));
  }
  renderGrid();
}

function renderStats() {
  const years = photos
    .map((photo) => photo.takenAt?.slice(0, 4))
    .filter(Boolean)
    .sort();
  const cameras = [...new Set(photos.map((photo) => photo.exif?.camera).filter(Boolean))].slice(0, 2);
  const parts = [`${photos.length} ${photos.length === 1 ? t.shotOne : t.shotMany}`];
  if (years.length) parts.push(years[0] === years.at(-1) ? years[0] : `${years[0]} → ${years.at(-1)}`);
  parts.push(...cameras);
  statsLine.textContent = parts.join(' · ');
}

function showStatus(message, { retry = false } = {}) {
  statusText.textContent = message;
  retryButton.hidden = !retry;
  statusBox.hidden = false;
}

// ---------- lightbox ----------

function metaRow(label, value) {
  if (!value) return;
  lb.meta.append(el('dt', '', label), el('dd', '', value));
}

function preloadNeighbour(index) {
  const photo = visible[index];
  const list = photo?.sources?.avif;
  if (!list?.length) return;
  const link = el('link');
  link.rel = 'preload';
  link.as = 'image';
  link.type = 'image/avif'; // browsers without AVIF skip the hint instead of fetching a file they cannot use
  link.imageSrcset = srcset(list);
  link.imageSizes = lightboxSizes();
  link.dataset.lbPreload = '';
  document.head.append(link);
}

const lightboxSizes = () => (dialog.classList.contains('is-info-hidden') ? '100vw' : '(min-width: 60rem) calc(100vw - 22rem), 100vw');

function renderLightbox() {
  const photo = visible[current];
  const e = photo.exif ?? {};
  lb.counter.textContent = `${String(current + 1).padStart(2, '0')} / ${String(visible.length).padStart(2, '0')}`;
  lb.file.textContent = `~/${t.section}/${photo.id}`;
  lb.title.textContent = pick(photo.title);
  lb.caption.textContent = pick(photo.caption);

  lb.meta.replaceChildren();
  metaRow(t.camera, e.camera);
  metaRow(t.lens, e.lens);
  metaRow(t.focal, e.focal35 ? `${e.focal} (≈ ${e.focal35} ${t.focalEq})` : e.focal);
  metaRow(t.aperture, e.aperture);
  metaRow(t.shutter, e.shutter);
  metaRow(t.iso, e.iso?.replace(/^ISO\s*/, '')); // the row label already says ISO
  metaRow(t.film, e.filmSimulation);
  metaRow(t.date, formatDate(photo.takenAt));
  metaRow(t.location, photo.location);
  lb.meta.hidden = lb.meta.childElementCount === 0;

  lb.tags.replaceChildren(...(photo.tags ?? []).map((tag) => el('li', 'label-term', `#${tagLabel(tag)}`)));

  // With a single photo there is nowhere to step to.
  lb.prev.hidden = lb.next.hidden = visible.length < 2;

  lb.figure.classList.remove('is-loaded');
  const img = buildPicture(lb.picture, photo, { sizes: lightboxSizes(), alt: pick(photo.alt), eager: true });
  // isConnected: a slow image from a photo the visitor already left must not hide the loading text.
  const loaded = () => {
    if (img.isConnected) lb.figure.classList.add('is-loaded');
  };
  img.addEventListener('load', loaded);
  img.addEventListener('error', loaded);
  if (img.complete) loaded();

  for (const old of document.head.querySelectorAll('link[data-lb-preload]')) old.remove();
  if (visible.length > 1) {
    preloadNeighbour((current + 1) % visible.length);
    preloadNeighbour((current - 1 + visible.length) % visible.length);
  }
}

// No decoding: valid ids are plain [a-z0-9-], anything else simply matches no photo.
const hashId = () => (location.hash.startsWith(HASH_PREFIX) ? location.hash.slice(HASH_PREFIX.length) : null);

/** Opens a photo from a user action: adds a history entry, so Back closes the lightbox. */
function openPhoto(id) {
  history.pushState({ lightbox: true }, '', `${HASH_PREFIX}${id}`);
  syncFromHash();
}

function step(delta) {
  if (visible.length < 2) return;
  current = (current + delta + visible.length) % visible.length;
  // Replace, not push: stepping through 30 photos must not need 30 presses of Back.
  history.replaceState(history.state, '', `${HASH_PREFIX}${visible[current].id}`);
  renderLightbox();
}

function clearHash() {
  history.replaceState(null, '', location.pathname + location.search);
}

/** Single source of truth: the URL fragment decides whether the lightbox is open and on which photo. */
function syncFromHash() {
  const id = hashId();
  if (!id) {
    if (dialog.open) dialog.close();
    return;
  }
  if (!photos.some((photo) => photo.id === id)) {
    clearHash(); // stale or mistyped link: show the grid
    if (dialog.open) dialog.close();
    return;
  }
  // A shared link must work even if the photo is outside the current filter.
  if (!visible.some((photo) => photo.id === id)) setFilter(null);
  current = visible.findIndex((photo) => photo.id === id);
  if (!dialog.open) {
    dialog.classList.toggle('is-info-hidden', !infoWanted());
    lb.info.setAttribute('aria-pressed', String(infoWanted()));
    dialog.showModal();
  }
  renderLightbox();
}

// The info panel starts open where there is room for it, closed on small screens.
let infoChoice = null;
const infoWanted = () => infoChoice ?? window.matchMedia('(min-width: 60rem)').matches;

function toggleInfo() {
  infoChoice = !infoWanted();
  dialog.classList.toggle('is-info-hidden', !infoChoice);
  lb.info.setAttribute('aria-pressed', String(infoChoice));
}

function bindLightbox() {
  grid.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#foto="]');
    // Let the browser handle modified clicks (new tab, etc.).
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openPhoto(link.closest('.tile').dataset.id);
  });

  lb.prev.addEventListener('click', () => step(-1));
  lb.next.addEventListener('click', () => step(1));
  $('[data-lb-close]').addEventListener('click', () => dialog.close());
  lb.info.addEventListener('click', toggleInfo);

  dialog.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'Home') step(-current);
    else if (event.key === 'End') step(visible.length - 1 - current);
    else if (event.key === 'i' || event.key === 'I') toggleInfo();
    else return;
    event.preventDefault();
  });

  // Runs for Esc, the close button and Back alike.
  dialog.addEventListener('close', () => {
    for (const old of document.head.querySelectorAll('link[data-lb-preload]')) old.remove();
    lb.picture.replaceChildren();
    if (!hashId()) return;
    // Opened from the grid: go back, so the history has no dead "photo" entry.
    // Opened from a direct link: there is nothing to go back to, just drop the fragment.
    if (history.state?.lightbox) history.back();
    else clearHash();
  });

  // Horizontal swipe on touch screens.
  let start = null;
  lb.stage.addEventListener('pointerdown', (event) => {
    // A second finger means pinch-zoom, not a swipe.
    start = event.pointerType === 'touch' && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
  });
  lb.stage.addEventListener('pointerup', (event) => {
    if (!start || !event.isPrimary) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });
  lb.stage.addEventListener('pointercancel', () => {
    start = null;
  });

  window.addEventListener('popstate', syncFromHash);
  window.addEventListener('hashchange', syncFromHash);
}

// ---------- theme ----------

function bindTheme() {
  const button = $('[data-theme-toggle]');
  const theme = window.__theme;
  if (!button || !theme) return;
  const paint = () => {
    // The button shows the theme it switches to, like on the main site.
    const night = theme.isNight();
    $('[data-theme-icon]', button).textContent = night ? '☀' : '☾';
    $('[data-theme-label]', button).textContent = night ? t.day : t.night;
  };
  button.addEventListener('click', () => {
    theme.toggle();
    paint();
  });
  paint();
  button.hidden = false;
}

// ---------- data ----------

/** Every image of a photo must be a well-formed entry that stays on the media origin. */
function hasSafeSources(photo) {
  const lists = ['avif', 'webp'].map((format) => photo.sources?.[format]).filter((list) => list != null);
  if (lists.length === 0 || !lists.every((list) => Array.isArray(list) && list.length > 0 && list.length <= MAX_SOURCES)) return false;
  try {
    return lists.flat().every((item) => typeof item.src === 'string' && item.w > 0 && item.h > 0 && Boolean(mediaUrl(item.src)));
  } catch {
    return false; // mediaUrl() refused a foreign origin or a malformed URL
  }
}

/** Entries that fail this check are dropped one by one: a single bad photo never blanks the gallery. */
function isValidPhoto(photo) {
  return (
    photo &&
    typeof photo.id === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(photo.id) &&
    photo.width > 0 &&
    photo.height > 0 &&
    hasSafeSources(photo)
  );
}

const isText = (value) => typeof value === 'string';
const textMap = (value) =>
  value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, text]) => isText(text))) : {};

/** Keeps only fields of the expected type, so rendering code can rely on strings being strings. */
function cleanPhoto(photo) {
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    sources: photo.sources,
    lqip: isText(photo.lqip) && photo.lqip.length < 8000 ? photo.lqip : undefined,
    title: textMap(photo.title),
    alt: textMap(photo.alt),
    caption: textMap(photo.caption),
    exif: textMap(photo.exif),
    location: isText(photo.location) ? photo.location : '',
    tags: Array.isArray(photo.tags) ? photo.tags.filter(isText).slice(0, 20) : [],
    takenAt: isText(photo.takenAt) ? photo.takenAt : undefined,
  };
}

async function fetchManifest() {
  const url = new URL('manifest.json', mediaBase);
  // AbortSignal.timeout is missing in Safari 15: fall back to a plain controller.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: 'omit', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > MANIFEST_MAX_CHARS) throw new Error('Manifest too large');
    const data = JSON.parse(text);
    if (data?.schema !== 1 || !Array.isArray(data.photos)) throw new Error('Unsupported manifest');
    return data.photos.slice(0, MAX_PHOTOS).filter(isValidPhoto).map(cleanPhoto);
  } finally {
    clearTimeout(timer);
  }
}

async function load() {
  showStatus(t.loading);
  grid.replaceChildren();
  try {
    photos = await fetchManifest();
  } catch (error) {
    console.warn('Gallery manifest not available:', error);
    showStatus(t.loadError, { retry: true });
    return;
  }
  if (photos.length === 0) {
    showStatus(t.empty);
    return;
  }
  try {
    grid.append(...photos.map(createTile));
    renderFilters();
    renderGrid();
    renderStats();
  } catch (error) {
    // Unexpected data shape: fail visibly instead of leaving "loading" on screen forever.
    console.warn('Gallery could not be rendered:', error);
    grid.replaceChildren();
    showStatus(t.loadError, { retry: true });
    return;
  }
  statusBox.hidden = true;
  syncFromHash();
}

filtersBox.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-tag]');
  if (button) setFilter(button.dataset.tag || null);
});
retryButton.addEventListener('click', load);
bindTheme();
bindLightbox();
load();
