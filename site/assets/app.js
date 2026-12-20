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
// Layout breakpoints, kept in step with styles.css.
const wideGrid = window.matchMedia('(min-width: 40rem)');
const wideLightbox = window.matchMedia('(min-width: 60rem)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
// Thumbnails gain nothing visible beyond two device pixels per CSS pixel, and cost a lot of data on 3x phones.
const TILE_DENSITY_CAP = 2;

const $ = (selector, root = document) => root.querySelector(selector);
const grid = $('[data-grid]');
const statusBox = $('[data-status]');
const statusText = $('[data-status-text]');
const retryButton = $('[data-retry]');
const filtersBox = $('[data-filters]');
const statsLine = $('[data-stats]');
const dialog = $('[data-lightbox]');
const endLine = $('[data-end]');
const endText = $('[data-end-text]');
const lb = {
  counter: $('[data-lb-counter]'),
  live: $('[data-lb-live]'),
  loading: $('[data-lb-loading]'),
  peek: $('[data-lb-peek]'),
  peekTitle: $('[data-lb-peek-title]'),
  peekMeta: $('[data-lb-peek-meta]'),
  figure: $('[data-lb-figure]'),
  picture: $('[data-lb-picture]'),
  stage: $('[data-lb-stage]'),
  file: $('[data-lb-file]'),
  title: $('[data-lb-title]'),
  caption: $('[data-lb-caption]'),
  meta: $('[data-lb-meta]'),
  tags: $('[data-lb-tags]'),
  info: $('[data-lb-info]'),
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

/** Empties a <picture> without side effects: a detached <img> would otherwise go and fetch its plain src. */
function clearPicture(picture) {
  for (const img of picture.querySelectorAll('img')) {
    img.removeAttribute('srcset');
    img.removeAttribute('src');
  }
  picture.replaceChildren();
}

function buildPicture(picture, photo, { sizes, alt, eager }) {
  clearPicture(picture);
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
  if (eager) img.fetchPriority = 'high';
  const done = () => img.classList.add('is-loaded');
  img.addEventListener('load', done);
  img.addEventListener('error', done); // show the alt text instead of an invisible box
  img.src = mediaUrl(fallback.src);
  picture.append(img);
  if (img.complete) done();
  return img;
}

/** Tells the browser how wide an image is really drawn, so it picks the right file. */
function setSizes(picture, cssWidth) {
  const value = `${Math.max(1, Math.ceil(cssWidth))}px`;
  for (const node of picture.children) if (node.sizes !== value) node.sizes = value;
}

// Strict shape check: the value ends up inside a CSS url(), so nothing but base64 may pass.
const safeLqip = (photo) =>
  typeof photo.lqip === 'string' && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(photo.lqip) ? `url("${photo.lqip}")` : '';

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

function createTile(photo, index) {
  const ratio = photo.width / photo.height;
  const li = el('li', 'tile');
  li.dataset.id = photo.id;
  li.style.setProperty('--ar', ratio.toFixed(4));
  li.style.setProperty('--i', String(Math.min(index, 11))); // stagger of the first-load reveal
  const link = el('a');
  link.href = `${HASH_PREFIX}${photo.id}`;
  const frame = el('span', 'tile-frame');
  frame.style.backgroundImage = safeLqip(photo);
  const picture = el('picture');
  // The first photo is what the visitor came for: no lazy loading, top priority.
  buildPicture(picture, photo, { sizes: '100vw', alt: pick(photo.alt), eager: index === 0 });
  frame.append(picture);
  const caption = el('span', 'tile-caption');
  const number = el('span', 'tile-index label-term', String(index + 1).padStart(2, '0'));
  number.setAttribute('aria-hidden', 'true');
  caption.append(number, el('span', 'tile-title', pick(photo.title)));
  const meta = shortMeta(photo);
  if (meta) caption.append(el('span', 'tile-meta label-term', meta));
  link.append(frame, caption);
  li.append(link);
  return li;
}

/**
 * Splits tiles into rows that fill the width exactly, all tiles of a row at the same height.
 * No DOM access: `ratios` are width/height, the result is one { width, height } per tile.
 */
function justifyRows(ratios, width, gap, target) {
  const sizes = [];
  let row = [];
  let sum = 0;
  const flush = (justify) => {
    if (row.length === 0) return;
    const inner = width - gap * (row.length - 1);
    // A lone portrait would otherwise be scaled up to the full width: cap the row height.
    const height = Math.min(justify ? inner / sum : target, target * 1.45);
    const filled = justify && height === inner / sum;
    let used = 0;
    row.forEach((ratio, i) => {
      // The last tile of a justified row absorbs the rounding, so the right edge is straight.
      const w = filled && i === row.length - 1 ? inner - used : Math.floor(ratio * height);
      used += w;
      sizes.push({ width: w, height: Math.round(height) });
    });
    row = [];
    sum = 0;
  };
  for (const ratio of ratios) {
    const without = row.length > 0 ? (width - gap * (row.length - 1)) / sum : Infinity;
    const withIt = (width - gap * row.length) / (sum + ratio);
    // Break before this tile when the row is already closer to the target height without it.
    if (row.length > 0 && withIt < target && Math.abs(without - target) < Math.abs(withIt - target)) flush(true);
    row.push(ratio);
    sum += ratio;
    if ((width - gap * (row.length - 1)) / sum <= target) flush(true);
  }
  // Last row: justified only when nearly full, otherwise left at the target height.
  flush(row.length > 0 && sum * target + gap * (row.length - 1) >= width * 0.7);
  return sizes;
}

let layoutFrame = 0;
function layoutGrid() {
  const tiles = [...grid.children].filter((tile) => !tile.hidden);
  // Rounded down from the real width: clientWidth rounds half-pixels up (125% display scaling),
  // and rows one pixel too wide would wrap their last photo.
  const width = Math.floor(grid.getBoundingClientRect().width);
  const scale = Math.min(window.devicePixelRatio || 1, TILE_DENSITY_CAP) / (window.devicePixelRatio || 1);
  if (!wideGrid.matches || width === 0) {
    // Phones: one photo per row at full width, sized by CSS alone.
    grid.classList.remove('is-justified');
    for (const tile of tiles) setSizes(tile.querySelector('picture'), (width || window.innerWidth) * scale);
    return;
  }
  const style = getComputedStyle(grid);
  const gap = parseFloat(style.columnGap) || 0;
  const target = parseFloat(style.getPropertyValue('--row-px')) || 280;
  const ratios = tiles.map((tile) => Math.min(3.2, Math.max(0.6, Number(tile.style.getPropertyValue('--ar')) || 1.5)));
  justifyRows(ratios, width, gap, target).forEach((size, i) => {
    tiles[i].style.setProperty('--w', `${size.width}px`);
    tiles[i].style.setProperty('--h', `${size.height}px`);
    setSizes(tiles[i].querySelector('picture'), size.width * scale);
  });
  grid.classList.add('is-justified');
}

function scheduleLayout() {
  cancelAnimationFrame(layoutFrame);
  layoutFrame = requestAnimationFrame(layoutGrid);
}

function renderGrid() {
  visible = activeTag ? photos.filter((photo) => photo.tags?.includes(activeTag)) : photos;
  const shown = new Set(visible.map((photo) => photo.id));
  for (const tile of grid.children) tile.hidden = !shown.has(tile.dataset.id);
  layoutGrid();
  endText.textContent = `// EOF · ${visible.length} ${visible.length === 1 ? t.shotOne : t.shotMany}`;
  endLine.hidden = false;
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
    const pressed = (button.dataset.tag || null) === tag;
    button.setAttribute('aria-pressed', String(pressed));
    // On phones the filters are one scrolling line: keep the chosen one in view.
    if (pressed) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  grid.classList.remove('is-fresh'); // the reveal animation is for the first load only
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
  endLine.hidden = true;
}

// ---------- lightbox ----------

function metaRow(label, value) {
  if (!value) return;
  lb.meta.append(el('dt', '', label), el('dd', '', value));
}

/** Width of the largest box with this photo's proportions that fits the stage (0 if the stage has no size yet). */
function fitWidth(photo) {
  const stage = lb.stage.getBoundingClientRect();
  const style = getComputedStyle(lb.stage);
  const availW = stage.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const availH = stage.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  if (availW <= 0 || availH <= 0) return 0;
  return Math.min(availW, (availH * photo.width) / photo.height);
}

function fitFigure() {
  const photo = visible[current];
  if (!photo || !dialog.open) return 0;
  const ratio = photo.width / photo.height;
  const width = fitWidth(photo);
  if (width <= 0) return 0;
  lb.picture.style.width = `${Math.floor(width)}px`;
  lb.picture.style.height = `${Math.floor(width / ratio)}px`;
  setSizes(lb.picture, width);
  return width;
}

function preloadNeighbour(index) {
  const photo = visible[index];
  const list = photo?.sources?.avif;
  if (!list?.length || photo === visible[current]) return;
  // Each photo is hinted at its own drawn size: a portrait next to a landscape needs a different file.
  const width = fitWidth(photo);
  if (width <= 0) return;
  const link = el('link');
  link.rel = 'preload';
  link.as = 'image';
  link.type = 'image/avif'; // browsers without AVIF skip the hint instead of fetching a file they cannot use
  link.imageSrcset = srcset(list);
  link.imageSizes = `${Math.ceil(width)}px`;
  link.dataset.lbPreload = '';
  document.head.append(link);
}

const clearPreloads = () => {
  for (const old of document.head.querySelectorAll('link[data-lb-preload]')) old.remove();
};

let loadingTimer = 0;
function renderLightbox() {
  const photo = visible[current];
  const e = photo.exif ?? {};
  const title = pick(photo.title);
  const position = String(current + 1).padStart(2, '0');
  const total = String(visible.length).padStart(2, '0');
  lb.counter.textContent = `${position} / ${total}`;
  // Screen readers get a sentence instead of "02 / 07".
  lb.live.textContent = t.photoOf
    .replace('{n}', String(current + 1))
    .replace('{total}', String(visible.length))
    .replace('{title}', title);
  lb.file.textContent = `~/${t.section}/${photo.id}`;
  lb.title.textContent = title;
  lb.caption.textContent = pick(photo.caption);
  lb.peekTitle.textContent = title;
  lb.peekMeta.textContent = shortMeta(photo);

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
  for (const button of dialog.querySelectorAll('[data-lb-prev], [data-lb-next]')) button.hidden = visible.length < 2;

  // The blurred preview fills the frame at once; the sharp image fades in over it.
  lb.picture.style.backgroundImage = safeLqip(photo);
  const img = buildPicture(lb.picture, photo, { sizes: '100vw', alt: pick(photo.alt), eager: true });
  fitFigure();

  clearPreloads();
  clearTimeout(loadingTimer);
  lb.loading.hidden = true;
  // Only a slow connection gets to see the loading line.
  loadingTimer = setTimeout(() => {
    if (img.isConnected && !img.classList.contains('is-loaded')) lb.loading.hidden = false;
  }, 600);
  let settled = false;
  const loaded = () => {
    // isConnected: a slow image from a photo the visitor already left must not act on the current one.
    // settled: a cached image reports "complete" and then fires "load" as well.
    if (!img.isConnected || settled) return;
    settled = true;
    lb.loading.hidden = true;
    // Neighbours wait until the photo on screen has arrived; the next one first.
    if (visible.length > 1) {
      preloadNeighbour((current + 1) % visible.length);
      preloadNeighbour((current - 1 + visible.length) % visible.length);
    }
  };
  img.addEventListener('load', loaded);
  img.addEventListener('error', loaded);
  if (img.complete) loaded();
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
    setInfo(infoWanted());
    dialog.classList.remove('is-immersive');
    dialog.showModal();
  }
  renderLightbox();
}

// The info panel starts open where there is room for it, closed on small screens.
let infoChoice = null;
const infoWanted = () => infoChoice ?? wideLightbox.matches;

function setInfo(open) {
  dialog.classList.toggle('is-info-hidden', !open);
  lb.info.setAttribute('aria-pressed', String(open));
  lb.peek.setAttribute('aria-expanded', String(open));
}

function toggleInfo() {
  infoChoice = !infoWanted();
  // The title line disappears when the details open: move focus first, or it would fall
  // out of the dialog and the keyboard shortcuts would stop working.
  if (infoChoice && document.activeElement === lb.peek) lb.info.focus();
  dialog.classList.remove('is-immersive');
  setInfo(infoChoice);
  fitFigure();
}

/** After the viewer closes, focus the tile of the last photo seen and bring it into view. */
let returnTo = null;
function showReturnTile() {
  const tile = returnTo && grid.querySelector(`[data-id="${returnTo}"] a`);
  if (!tile) return;
  tile.focus({ preventScroll: true });
  const box = tile.getBoundingClientRect();
  if (box.top < 0 || box.bottom > window.innerHeight) tile.scrollIntoView({ block: 'center' });
}

/** Small helper around the Web Animations API; resolves at once when motion is unwanted. */
function animate(node, keyframes, duration) {
  if (reducedMotion.matches || !node.animate) return Promise.resolve(null);
  const animation = node.animate(keyframes, { duration, easing: 'ease-out', fill: 'forwards' });
  return animation.finished.then(
    () => animation,
    () => null,
  );
}

/** Slides the current photo out and the next one in, starting from where the finger left it. */
async function slideTo(direction, fromX = 0) {
  const width = lb.stage.clientWidth;
  const out = await animate(
    lb.figure,
    [{ transform: `translate3d(${fromX}px,0,0)` }, { transform: `translate3d(${-direction * width}px,0,0)` }],
    140,
  );
  lb.figure.style.transform = '';
  // The viewer may have been closed during the slide: stepping now would reopen its URL.
  if (!dialog.open) {
    out?.cancel();
    return;
  }
  step(direction);
  out?.cancel();
  const back = await animate(
    lb.figure,
    [
      { transform: `translate3d(${direction * width * 0.3}px,0,0)`, opacity: 0.4 },
      { transform: 'translate3d(0,0,0)', opacity: 1 },
    ],
    180,
  );
  back?.cancel();
}

function bindGestures() {
  let gesture = null;
  const release = () => {
    lb.figure.style.transform = '';
    lb.figure.style.opacity = '';
  };
  const settle = async (fromTransform) => {
    release();
    const animation = await animate(lb.figure, [{ transform: fromTransform }, { transform: 'translate3d(0,0,0)' }], 160);
    animation?.cancel();
  };

  lb.stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return;
    // A second finger means pinch-zoom: drop the gesture and put the photo back.
    if (!event.isPrimary || event.target.closest('button')) {
      gesture = null;
      release();
      return;
    }
    gesture = { x: event.clientX, y: event.clientY, time: event.timeStamp, axis: null, dx: 0, dy: 0 };
  });

  lb.stage.addEventListener('pointermove', (event) => {
    if (!gesture || !event.isPrimary) return;
    // While the page is zoomed in, dragging pans the zoomed photo: leave it to the browser.
    if ((window.visualViewport?.scale ?? 1) > 1.01) {
      gesture = null;
      release();
      return;
    }
    gesture.dx = event.clientX - gesture.x;
    gesture.dy = event.clientY - gesture.y;
    if (!gesture.axis && Math.hypot(gesture.dx, gesture.dy) > 10) {
      gesture.axis = Math.abs(gesture.dx) > Math.abs(gesture.dy) ? 'x' : gesture.dy > 0 ? 'y' : 'none';
    }
    if (gesture.axis === 'x') {
      // With a single photo the drag resists, to show there is nothing on either side.
      lb.figure.style.transform = `translate3d(${visible.length < 2 ? gesture.dx / 4 : gesture.dx}px,0,0)`;
    } else if (gesture.axis === 'y') {
      lb.figure.style.transform = `translate3d(0,${gesture.dy}px,0)`;
      lb.figure.style.opacity = String(Math.max(0.35, 1 - gesture.dy / 500));
    }
  });

  lb.stage.addEventListener('pointerup', (event) => {
    if (!gesture || !event.isPrimary) return;
    const { axis, dx, dy } = gesture;
    const elapsed = Math.max(1, event.timeStamp - gesture.time);
    gesture = null;
    if (!axis) {
      // A plain tap hides or shows the controls, leaving the photograph alone on the stage.
      if (elapsed < 350 && !event.target.closest('button')) dialog.classList.toggle('is-immersive');
      return;
    }
    if (axis === 'x' && visible.length > 1 && (Math.abs(dx) > lb.stage.clientWidth * 0.2 || Math.abs(dx) / elapsed > 0.5)) {
      slideTo(dx < 0 ? 1 : -1, dx);
    } else if (axis === 'y' && (dy > 96 || dy / elapsed > 0.6)) {
      release();
      dialog.close(); // same path as the close button and Esc, so the URL logic is untouched
    } else {
      settle(lb.figure.style.transform || 'translate3d(0,0,0)');
    }
  });

  lb.stage.addEventListener('pointercancel', () => {
    gesture = null;
    release();
  });
}

function bindLightbox() {
  grid.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#foto="]');
    // Let the browser handle modified clicks (new tab, etc.).
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openPhoto(link.closest('.tile').dataset.id);
  });

  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-lb-prev]')) step(-1);
    else if (event.target.closest('[data-lb-next]')) step(1);
    else if (event.target.closest('[data-lb-close]')) dialog.close();
    else if (event.target.closest('[data-lb-info], [data-lb-peek]')) toggleInfo();
  });

  dialog.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'Home') step(-current);
    else if (event.key === 'End') step(visible.length - 1 - current);
    else if (event.key === 'i' || event.key === 'I') toggleInfo();
    else return;
    dialog.classList.remove('is-immersive'); // keyboard users always get the controls back
    event.preventDefault();
  });

  // Runs for Esc, the close button, swipe down and Back alike.
  dialog.addEventListener('close', () => {
    // The event arrives a moment after close(): if the viewer has been opened again meanwhile
    // (Back followed at once by a direct link), this is old news and must not undo the new state.
    if (dialog.open) return;
    clearPreloads();
    clearTimeout(loadingTimer);
    clearPicture(lb.picture);
    lb.figure.style.transform = '';
    lb.figure.style.opacity = '';
    // Continue from the photo that was on screen, not from the one opened first.
    returnTo = visible[current]?.id ?? null;
    showReturnTile();
    if (!hashId()) return;
    // Opened from the grid: go back, so the history has no dead "photo" entry.
    // Opened from a direct link: there is nothing to go back to, just drop the fragment.
    if (history.state?.lightbox) history.back();
    else clearHash();
  });

  bindGestures();
  // The edge zones are mouse shortcuts hidden from assistive tech: they must not take focus.
  lb.stage.addEventListener('mousedown', (event) => {
    if (event.target.closest('.lb-zone')) event.preventDefault();
  });
  // The stage changes size with the window, the info panel and the hidden controls.
  new ResizeObserver(fitFigure).observe(lb.stage);
  window.addEventListener('popstate', () => {
    syncFromHash();
    // Going back makes the browser restore the old scroll position: once it has, return to the last photo seen.
    if (!hashId() && returnTo) {
      requestAnimationFrame(() => {
        showReturnTile();
        returnTo = null;
      });
    }
  });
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
    grid.classList.add('is-fresh');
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
$('[data-top]').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  $('h1').focus({ preventScroll: true });
});
// Rows are computed from the real width: redo them when it changes.
new ResizeObserver(scheduleLayout).observe(grid);
wideGrid.addEventListener('change', scheduleLayout);
bindTheme();
bindLightbox();
load();
