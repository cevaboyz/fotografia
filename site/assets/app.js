// Gallery front end, "Visore": the gallery as the viewfinder of a camera. It opens on the contact sheet, every
// photograph at a glance; the one a visitor chooses opens in the finder. One photograph per screen in a reel that
// snaps, the instrument around the photograph and never over it, a data panel.
// No framework and no build step: one ES module that reads the manifest produced by scripts/build.js.
//
// Everything that comes from the manifest is written with textContent or through the CSSOM, never as HTML,
// because the manifest may live on another origin.

// This script runs: the page is not the one for browsers without scripts, even if theme.js did not arrive to say so.
document.documentElement.classList.remove('no-js');

const config = JSON.parse(document.getElementById('gallery-config').textContent);
const { lang, strings: t } = config;
const mediaBase = new URL(config.mediaBase, document.baseURI);
const HASH_PREFIX = '#foto=';
const MANIFEST_TIMEOUT_MS = 15000;
// Generous ceilings: a real manifest is a few hundred kB. They bound the work a broken or hostile one can cause.
const MANIFEST_MAX_CHARS = 5_000_000;
const MAX_PHOTOS = 1000;
const MAX_SOURCES = 16;
const MAX_TAG_CHARS = 60;
const READ_KEYS = ['focal', 'aperture', 'shutter', 'iso'];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const pad = (n) => String(n).padStart(2, '0');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 60rem) and (min-height: 34rem)');

// How far the focus brackets stand from the photograph: close when it is sharp, looser while it is being found.
const REST = 6;
const seekMargin = () => (wide.matches ? 18 : 11);

// On a wide screen the title stands beside a portrait photograph. It needs this much room (px) to do so;
// with less, title and data go under the photograph as they do for a landscape one.
const SIDE_GAP = 64;
const SIDE_MIN = 200;

// A thumb that drags a frame this share of its height and lets go means "next", even without a flick.
const ASSIST_MIN = 0.12;
// ...unless it came back this many pixels from its furthest point: then the visitor changed their mind.
// A fingertip that rolls a little as it leaves the glass comes back less than this.
const RETREAT = 10;

const el = {
  finder: $('[data-finder]'),
  reel: $('[data-reel]'),
  hud: $('[data-hud]'),
  brackets: $('[data-brackets]'),
  scale: $('[data-scale]'),
  ticks: $('[data-scale-ticks]'),
  mark: $('[data-scale-mark]'),
  scrub: $('[data-scrub]'),
  scrubPreview: $('[data-scrub-preview]'),
  scrubN: $('[data-scrub-n]'),
  scrubTitle: $('[data-scrub-title]'),
  title: $('[data-title]'),
  meta: $('[data-meta]'),
  retry: $('[data-retry]'),
  cue: $('[data-cue]'),
  readout: $('[data-readout]'),
  helpKey: $('[data-help]'),
  helpText: $('[data-help-text]'),
  tipKey: $('[data-tip-key]'),
  countNow: $('[data-count-now]'),
  countTotal: $('[data-count-total]'),
  chip: $('[data-filter-clear]'),
  chipName: $('[data-filter-name]'),
  live: $('[data-live]'),
  ambient: $$('[data-ambient]'),
  panel: $('[data-panel]'),
  panelKey: $('[data-toggle-panel][aria-controls]'),
  themeColor: $('meta[name="theme-color"]'),
  sheet: $('[data-sheet]'),
  strip: $('[data-strip]'),
  tags: $('[data-tags]'),
  stats: $('[data-stats]'),
  theme: $('[data-theme]'),
};

const state = {
  photos: [], // every photograph, in the order of the manifest
  set: [], // the ones in the finder now: all of them, or one theme
  index: 0,
  filter: '',
  frameHeight: 1,
  shown: null, // the photograph the instrument is on: it follows the frame in view when the reel arrives
  moving: false, // the reel is travelling between two frames
  touching: false, // a finger is on the reel
  pending: null, // the frame a ride this page asked for is heading to
  keep: null, // { index, until }: a frame the page put the reel on, held against the browser for a moment
  assisted: false, // the ride in flight took over from the browser's snap after a drag
  heading: null, // the frame a gesture or a command is taking the reel to; null at rest, and when only the browser knows
  way: 0, // which way the reel last moved: 1 forward, -1 back, 0 at rest
  clean: false, // only the photograph, no instrument
  panel: false,
  help: false, // the legend that says how to move through the series is open
  resumePanel: false, // the data panel was open when the instrument was put away
  scrubbing: false,
  scrubIndex: 0,
  view: 'mirino', // or 'provini': set the moment the visitor asks, before the page has changed
  resizing: false, // the window is changing size: scroll positions mean nothing until the reel is laid out again
  confirmed: null, // the photograph the brackets last confirmed
  facts: null, // what the contact sheet says about the whole series
  ambientSide: 0,
};

const current = () => state.set[state.index];

/** Fills the {names} of a sentence from the language table. The result is only ever written as text. */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));

// A theme is stored as a slug ("bianco-e-nero") and written as words, or with the label the configuration gives
// it for this language. Object.hasOwn: a theme called "constructor" must not pick up an inherited property.
const themeName = (tag) => (Object.hasOwn(config.tagLabels ?? {}, tag) && config.tagLabels[tag]?.[lang]) || tag.replaceAll('-', ' ');

// What a screen reader hears about the frame in view.
const spoken = () => {
  const photo = current();
  const said = fill(t.photoOf, { n: state.index + 1, total: state.set.length, title: photo.title });
  return photo.frame.classList.contains('is-missing') ? `${said}. ${t.missingSpoken}` : said;
};

// ---------------------------------------------------------------- data

/** Picks the page language, falling back to Italian (always present). */
const pick = (value) => (value && (value[lang] || value.it)) || '';
/** "it" when pick() had to fall back to Italian on a page in another language: the text is marked as Italian. */
const fellBack = (value) => (lang !== 'it' && !value[lang] && value.it ? 'it' : '');
/** Says in which language a text is, when it is not the language of the page. Assistive technology reads it so. */
const setLang = (element, code) => (code ? element.setAttribute('lang', code) : element.removeAttribute('lang'));

/** Resolves a manifest path and refuses anything that would leave the media origin (empty string). */
function mediaUrl(src) {
  try {
    const url = new URL(String(src), mediaBase);
    // The protocol too: the origin of a blob: address is the page it was made on, not where a file is.
    return url.protocol === mediaBase.protocol && url.origin === mediaBase.origin ? url.href : '';
  } catch {
    return '';
  }
}

const isText = (value) => typeof value === 'string';
/** A text of the manifest, cut at a length no real one reaches: what the page lays out and measures stays bounded. */
const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const textMap = (value) =>
  value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, text]) => isText(text))) : {};

/**
 * The files of one format, smallest first. An absent list is empty; a list that is not what the build writes,
 * or that names a file outside the media origin, is refused whole (null).
 */
function sourceList(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SOURCES) return null;
  const files = list.map((item) => ({ w: Number(item?.w), h: Number(item?.h), url: isText(item?.src) ? mediaUrl(item.src) : '' }));
  const sound = (file) => file.w > 0 && file.h > 0 && Number.isFinite(file.w) && Number.isFinite(file.h) && file.url;
  return files.every(sound) ? files.sort((a, b) => a.w - b.w) : null;
}

/**
 * The date and time the camera wrote ("2026-10-12T07:41:00"), reduced to what the page shows: a day, and the hour
 * and minute when they are there. A value that is not a date is dropped rather than shown as nonsense.
 */
function cleanTakenAt(value) {
  const found = isText(value) ? /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value) : null;
  if (!found) return '';
  const [year, month, day, hour, minute] = found.slice(1).map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return '';
  // The last day of that month, in a year with the same leap rule (years repeat every 400).
  if (day > new Date(Date.UTC(2000 + (year % 400), month, 0)).getUTCDate()) return '';
  const date = found[0].slice(0, 10);
  return hour <= 23 && minute <= 59 ? `${date}T${found[4]}:${found[5]}` : date;
}

/**
 * One entry of the manifest, checked and reduced to what the page uses, with every text already in the page
 * language. Entries that fail a check are dropped one by one (null): a single bad photo never blanks the gallery.
 */
function cleanPhoto(raw) {
  if (!raw || !isText(raw.id) || raw.id.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.id)) return null;
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null;
  const avif = sourceList(raw.sources?.avif);
  const webp = sourceList(raw.sources?.webp);
  if (!avif || !webp || avif.length + webp.length === 0) return null;
  const exif = textMap(raw.exif);
  const lqip = isText(raw.lqip) && raw.lqip.length < 8000 ? raw.lqip : '';
  const [title, alt, caption] = [raw.title, raw.alt, raw.caption].map(textMap);
  return {
    id: raw.id,
    title: cut(pick(title) || raw.id, 120),
    titleLang: fellBack(title),
    alt: cut(pick(alt), 600),
    altLang: fellBack(alt),
    caption: cut(pick(caption), 2000),
    captionLang: fellBack(caption),
    width,
    height,
    ratio: width / height,
    // Strict shape check: the value ends up inside a CSS url(), so nothing but base64 may pass.
    lqip: /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(lqip) ? lqip : '',
    avif,
    webp,
    // The files a plain <img> can always show: WebP, or AVIF when a manifest carries nothing else.
    plain: webp.length ? webp : avif,
    exif: Object.fromEntries(
      ['camera', 'lens', 'focal', 'focal35', 'aperture', 'shutter', 'iso', 'filmSimulation'].map((key) => [key, cut(exif[key] ?? '', 100)]),
    ),
    location: isText(raw.location) ? cut(raw.location, 200) : '',
    // A theme is a short slug; one that is not would be a key as wide as its text.
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((tag) => isText(tag) && tag.length > 0 && tag.length <= MAX_TAG_CHARS).slice(0, 20)
      : [],
    takenAt: cleanTakenAt(raw.takenAt),
  };
}

async function loadManifest() {
  const url = new URL('manifest.json', mediaBase);
  // AbortSignal.timeout is missing in Safari 15: a plain controller does the same.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  try {
    // Asked again at every visit: whoever has just been here must see a photograph published since. If nothing has
    // changed the answer is one line long.
    const response = await fetch(url, { credentials: 'omit', cache: 'no-cache', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > MANIFEST_MAX_CHARS) throw new Error('Manifest too large');
    const data = JSON.parse(text);
    if (data?.schema !== 1 || !Array.isArray(data.photos)) throw new Error('Unsupported manifest');
    const photos = [];
    const ids = new Set();
    for (const raw of data.photos.slice(0, MAX_PHOTOS)) {
      const photo = cleanPhoto(raw);
      // The id is the address of a photograph: a second entry with the same one could never be reached by its link.
      if (!photo || ids.has(photo.id)) continue;
      ids.add(photo.id);
      photos.push(photo);
    }
    return photos;
  } finally {
    clearTimeout(timer);
  }
}

// The camera writes local time without a zone: read the digits as they are, never through Date parsing.
function dateParts(takenAt) {
  const [year, month, day] = takenAt.slice(0, 10).split('-').map(Number);
  // Italian writes the first of the month as an ordinal.
  return { year, month: t.months[month - 1] ?? '', day: lang === 'it' && day === 1 ? '1º' : String(day) };
}

// The parts of a date are joined by non-breaking spaces, so that a line never ends in the middle of one.
function shortDate(takenAt) {
  if (!takenAt) return '';
  const { day, month, year } = dateParts(takenAt);
  return `${day}\u00a0${month}\u00a0${year}`;
}

function dateAndTime(takenAt) {
  if (!takenAt) return '';
  const time = /T(\d{2}:\d{2})/.exec(takenAt)?.[1];
  return time ? fill(t.dateTime, { date: shortDate(takenAt), time }) : shortDate(takenAt);
}

// The days a set of photographs spans, as part of a sentence. The year is said once when both dates share it,
// and so is the month. Italian: "dall'8 agosto al 27 ottobre 2026", "dal 3 al 27 agosto 2026" (the preposition is
// elided before 8 and 11, which start with a vowel sound). English: "from 8 August to 27 October 2026".
function dateSpan(first, last) {
  const a = dateParts(first);
  const b = dateParts(last);
  const sameDay = first.slice(0, 10) === last.slice(0, 10);
  const sameYear = a.year === b.year;
  const sameMonth = sameYear && a.month === b.month;
  const start = `${a.day}${sameMonth ? '' : `\u00a0${a.month}`}${sameYear ? '' : `\u00a0${a.year}`}`;
  if (lang === 'it') {
    const elided = (day) => day === '8' || day === '11';
    if (sameDay) return `${elided(a.day) ? "l'" : 'il '}${shortDate(first)}`;
    return `${elided(a.day) ? "dall'" : 'dal '}${start} ${elided(b.day) ? "all'" : 'al '}${shortDate(last)}`;
  }
  return sameDay ? `on ${shortDate(first)}` : `from ${start} to ${shortDate(last)}`;
}

// ---------------------------------------------------------------- small DOM helpers

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

// Replace a value the way a counter does: the old one leaves upwards, the new one comes from below.
function roll(target, text) {
  const old = target.querySelector('.roll__cur');
  if (old && old.textContent === text) return;
  if (reduced.matches || !old) {
    target.replaceChildren(node('span', 'roll__cur', text));
    return;
  }
  for (const stale of target.querySelectorAll('.roll__old')) stale.remove();
  old.className = 'roll__old';
  old.setAttribute('aria-hidden', 'true');
  setTimeout(() => old.remove(), 260);
  target.append(node('span', 'roll__cur', text));
}

// ---------------------------------------------------------------- the reel of frames

function buildFrame(photo) {
  const frame = node('li', `frame frame--${photo.ratio < 1 ? 'tall' : 'wide'}`);
  const stage = node('div', 'frame__stage');
  const box = node('div', 'photo');
  const picture = node('picture');
  const img = node('img');
  img.alt = photo.alt || photo.title;
  setLang(img, photo.alt ? photo.altLang : photo.titleLang);
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('load', () => {
    frame.classList.add('is-loaded');
    // The thumbnail that was standing in for the file goes when the file has faded in over it.
    if (photo.standIn) setTimeout(() => backdrop(photo), 400);
    // A file that had been given up for missing has arrived after all: the connection is back, the visitor asked
    // again, or the browser chose another size after a turn of the phone.
    if (frame.classList.contains('is-missing')) found(photo);
    // The file of the photograph the instrument is on has arrived: it turns sharp, and the brackets confirm
    // if the reel is at rest. For any other frame nothing happens now: it will be focused when the reel gets there.
    if (state.shown !== photo) return;
    if (state.moving) sharpen();
    else lock();
  });
  img.addEventListener('error', () => fileFailed(photo));
  picture.append(img);
  box.append(picture);
  stage.append(box);
  frame.append(stage);
  Object.assign(photo, { frame, stage, box, picture, img, shown: { w: 0, h: 0 }, sourced: false });
  backdrop(photo);
  return frame;
}

// What a frame shows while its file is on its way or out of focus: the tiny blurred preview. Over it, for a photograph
// that has just been chosen on the contact sheet, the thumbnail it was chosen from: what the visitor has seen clearly
// does not turn into a blur while the file arrives.
function backdrop(photo, thumb = '') {
  photo.standIn = Boolean(thumb);
  photo.box.style.backgroundImage = [thumb, photo.lqip]
    .filter(Boolean)
    .map((url) => `url("${url}")`)
    .join(', ');
}

function setSources(photo) {
  // Two device pixels per CSS pixel are enough: beyond that the eye gains nothing and a phone pays in data.
  const ratio = devicePixelRatio || 1;
  const longEdge = Math.max(photo.shown.w, photo.shown.h);
  const cssWidth = photo.ratio >= 1 ? longEdge : longEdge * photo.ratio;
  const sizes = `${Math.max(1, Math.round((cssWidth * Math.min(ratio, 2)) / ratio))}px`;
  if (photo.sourced) {
    // Writing "sizes" again, even with the same value, makes the browser choose and load the file anew: only when it changed.
    for (const target of [...photo.picture.querySelectorAll('source'), photo.img]) if (target.sizes !== sizes) target.sizes = sizes;
    return;
  }
  photo.sourced = true;
  for (const [type, list] of [
    ['image/avif', photo.avif],
    ['image/webp', photo.webp],
  ]) {
    if (!list.length) continue;
    const source = node('source');
    source.type = type;
    source.sizes = sizes;
    source.srcset = list.map((item) => `${item.url} ${item.w}w`).join(', ');
    photo.picture.insertBefore(source, photo.img);
  }
  photo.img.sizes = sizes;
  photo.img.src = photo.plain[Math.min(1, photo.plain.length - 1)].url;
}

// A file that does not arrive is asked for once more. If it fails again the frame says so, over its blurred preview,
// and offers to try again: on a weak connection a frame must not look as if it were loading for ever.
let retriedAt = -Infinity; // when the visitor last pressed [riprova]

function fileFailed(photo) {
  // A sharper file for a new size failed, but one is already on screen: it stays.
  if (photo.frame.classList.contains('is-loaded')) return;
  photo.tries = (photo.tries ?? 0) + 1;
  if (photo.tries < 2) {
    setTimeout(() => askAgain(photo), 1500);
    return;
  }
  if (!photo.missing) {
    photo.missing = node('div', 'photo__missing');
    const key = node('button', 'key', t.retryKey);
    key.type = 'button';
    key.addEventListener('click', (event) => {
      event.stopPropagation(); // a tap on this key is not a tap on the photograph
      // While the file is being asked for the key stays where it is, and takes the taps of an impatient thumb.
      if (key.getAttribute('aria-disabled') === 'true') return;
      retriedAt = performance.now();
      retry(photo);
      if (state.shown === photo) el.live.textContent = t.retryingSpoken;
    });
    photo.missing.append(node('p', '', t.missing), key);
    photo.box.append(photo.missing);
    photo.retryKey = key;
  }
  asking(photo, false);
  // Only the frame in view offers its key to the Tab key: one in a frame nearby would pull the reel to itself.
  photo.retryKey.tabIndex = state.shown === photo ? 0 : -1;
  photo.frame.classList.add('is-missing');
  if (state.shown !== photo) return;
  el.live.textContent = spoken();
  lock();
}

// The notice of a missing file, while the file is being asked for again: it stays, and its key says so.
function asking(photo, on) {
  if (!photo.retryKey) return;
  photo.retryKey.textContent = on ? t.retryingKey : t.retryKey;
  photo.retryKey.setAttribute('aria-disabled', String(on));
}

function askAgain(photo) {
  // Writing the address again, even unchanged, makes the browser ask for the file again.
  photo.img.setAttribute('src', photo.img.getAttribute('src'));
}

// Another round of asking. The notice stays up meanwhile: it goes when the file arrives.
function retry(photo) {
  photo.tries = 0;
  asking(photo, true);
  askAgain(photo);
}

// The file of a frame that said it was missing has arrived.
function found(photo) {
  // The key is about to go with the notice: keep the keyboard on the photographs.
  if (photo.missing?.contains(document.activeElement)) el.reel.focus({ preventScroll: true });
  photo.tries = 0;
  photo.frame.classList.remove('is-missing');
  asking(photo, false);
  if (state.shown === photo && state.view === 'mirino' && !state.clean) el.live.textContent = spoken();
}

function loadAround(index) {
  for (let i = index - 1; i <= index + 2; i += 1) if (state.set[i]) setSources(state.set[i]);
}

// Give every photograph its size. "place" also puts the reel back on the frame in view: needed when frames have
// come or gone or the index has been moved. When only the room around the photograph changes (a panel, the
// instrument put away) the reel is where it should be, and whatever is moving it is left to finish.
function layout(place = false) {
  if (!state.set.length) return;
  const portraitScreen = innerHeight > innerWidth;

  // Is there room for the title beside a portrait photograph? Measured with the full-height stage it would get.
  el.finder.classList.remove('is-narrow');
  if (wide.matches && !state.clean) {
    const probe = state.set.find((photo) => photo.ratio < 1);
    if (probe) {
      const width = Math.min(probe.stage.clientWidth, probe.stage.clientHeight * probe.ratio);
      el.finder.classList.toggle('is-narrow', (el.finder.clientWidth - width) / 2 - SIDE_GAP < SIDE_MIN);
    }
  }

  // Every frame of the same shape has the same stage: measure one of each first, then write them all.
  // Measuring each frame after writing the one before would make the browser lay the page out forty times.
  const stages = {};
  for (const photo of state.set) {
    const shape = photo.ratio < 1 ? 'tall' : 'wide';
    stages[shape] ??= { width: photo.stage.clientWidth, height: photo.stage.clientHeight };
    if (stages.tall && stages.wide) break;
  }
  for (const photo of state.set) {
    const { width: stageWidth, height: stageHeight } = stages[photo.ratio < 1 ? 'tall' : 'wide'];
    // With the instrument off, a landscape photograph fills a portrait screen lying on its side.
    const turned = state.clean && portraitScreen && photo.ratio > 1;
    const scale = turned
      ? Math.min(stageWidth / photo.height, stageHeight / photo.width)
      : Math.min(stageWidth / photo.width, stageHeight / photo.height);
    const width = Math.max(1, Math.floor(photo.width * scale));
    const height = Math.max(1, Math.floor(photo.height * scale));
    photo.box.style.width = `${width}px`;
    photo.box.style.height = `${height}px`;
    photo.box.classList.toggle('is-turned', turned);
    photo.shown = turned ? { w: height, h: width } : { w: width, h: height };
    if (photo.sourced) setSources(photo);
  }
  // The exact height, fractions included: on many phones a screen is not a whole number of pixels tall,
  // and forty frames of rounding would add up to a visible offset.
  const height = el.reel.getBoundingClientRect().height || 1;
  const resized = height !== state.frameHeight;
  state.frameHeight = height;
  let placed = false;
  if (place) {
    cutTo(state.index);
    placed = true;
  } else if (resized) {
    if (state.pending != null) {
      // A ride is on its way: it goes on to its frame, which is now somewhere else.
      ride(state.pending, state.assisted);
    } else {
      // The reel goes back onto its photograph. If a gesture was taking it to the next one (a flick, and then the
      // phone is turned before the reel has got far), that is the photograph it goes to.
      const to = state.heading ?? state.index;
      if (to !== state.index) select(to);
      cutTo(to);
      placed = true;
    }
  }
  // Under the contact sheet nobody is looking at the finder: its files are not asked for, and the instrument turns to
  // the photograph when the sheet closes on it.
  if (state.view === 'mirino') {
    loadAround(state.index);
    // The instrument turns to the frame in view when the reel has just been put on it or is resting on it;
    // if the reel is on its way, it will when the reel arrives.
    if (placed || !state.moving) arrive();
  }
  placeBrackets(state.shown, el.brackets.classList.contains('is-seeking') ? seekMargin() : REST);
  shapeHud();
}

function rectOf(photo) {
  // The frame fills the finder when it is in view, so offsets inside the frame are offsets on screen.
  const { w, h } = photo.shown;
  return {
    x: photo.stage.offsetLeft + (photo.stage.clientWidth - w) / 2,
    y: photo.stage.offsetTop + (photo.stage.clientHeight - h) / 2,
    w,
    h,
  };
}

function placeBrackets(photo, margin) {
  if (!photo) return;
  const rect = rectOf(photo);
  el.brackets.style.left = `${rect.x - margin}px`;
  el.brackets.style.top = `${rect.y - margin}px`;
  el.brackets.style.width = `${rect.w + margin * 2}px`;
  el.brackets.style.height = `${rect.h + margin * 2}px`;
}

// On wide screens the instrument arranges itself around the shape of the photograph in view:
// beside a portrait one when there is room, under it otherwise. The title takes the size that fits.
function shapeHud() {
  const photo = state.shown ?? current();
  if (!photo) return;
  const beside = photo.ratio < 1 && !el.finder.classList.contains('is-narrow');
  el.hud.dataset.shape = beside ? 'tall' : 'wide';
  if (!wide.matches) {
    el.title.style.removeProperty('--title-size');
    return;
  }
  let size;
  if (beside) {
    const side = clamp(Math.floor(rectOf(photo).x - SIDE_GAP), 160, 544);
    el.hud.style.setProperty('--side', `${side}px`);
    // The longest word must fit in the column: a title can wrap between words, never inside one. And the whole
    // title must fit in the height beside the photograph: many short words at full size would run up over the
    // logo and off the screen.
    const longest = photo.title.split(/\s+/).reduce((most, word) => Math.max(most, word.length), 1);
    const room = el.finder.clientHeight - 160;
    size = clamp(Math.min(side / (longest * 0.58), Math.sqrt((room * side) / (photo.title.length * 0.75))), 16, 76);
  } else {
    size = clamp((el.finder.clientWidth * 0.54) / (photo.title.length * 0.5), 24, 48);
  }
  el.title.style.setProperty('--title-size', `${Math.round(size)}px`);
}

// ---------------------------------------------------------------- focus: the one orchestrated moment

// Focus has two beats. The file turns sharp as soon as its frame is the one in view (if it has arrived);
// the brackets close and blink once, when the reel has come to rest. Only one frame is ever sharp.
let lockTimer = 0;

function sharpen() {
  const photo = state.shown;
  if (!photo) return false;
  for (const other of state.set) if (other !== photo) other.frame.classList.remove('is-sharp');
  const ready = photo.frame.classList.contains('is-loaded');
  photo.frame.classList.toggle('is-sharp', ready);
  return ready;
}

function seek() {
  clearTimeout(lockTimer);
  el.brackets.classList.remove('is-locked');
  el.brackets.classList.add('is-seeking');
  // Hunting for a file that is on its way, or stopped on one that did not come.
  el.brackets.classList.toggle('is-missing', Boolean(state.shown?.frame.classList.contains('is-missing')));
  placeBrackets(state.shown, seekMargin());
}

function lock() {
  const photo = state.shown;
  if (!photo) return;
  if (!sharpen()) {
    // Still hunting: the file is not here yet, the blurred preview stays and the brackets stay loose.
    seek();
    return;
  }
  // Already confirmed, and the brackets never left it: a touch that goes nowhere is not an arrival.
  if (state.confirmed === photo && !el.brackets.classList.contains('is-seeking')) {
    placeBrackets(photo, REST);
    return;
  }
  state.confirmed = photo;
  el.brackets.classList.remove('is-seeking', 'is-locked', 'is-missing');
  placeBrackets(photo, REST);
  // Restart the confirmation blink even when two frames lock in quick succession.
  void el.brackets.offsetWidth;
  el.brackets.classList.add('is-locked');
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => el.brackets.classList.remove('is-locked'), 900);
}

// ---------------------------------------------------------------- what the instrument says

function readValue(photo, key) {
  const value = photo.exif[key];
  return key === 'iso' ? value : value.replace(/\s+/g, '\u00a0');
}

function renderHud() {
  const photo = current();
  if (!photo) return;
  const total = state.set.length;

  roll(el.title, photo.title);
  el.title.dataset.fit = photo.title.length > 31 ? 'xs' : photo.title.length > 26 ? 's' : photo.title.length > 19 ? 'm' : 'l';
  setLang(el.title, photo.titleLang);
  roll(el.meta, [photo.location, shortDate(photo.takenAt)].filter(Boolean).join(', ') || t.noPlaceDate);

  const hasData = READ_KEYS.some((key) => photo.exif[key]);
  el.readout.classList.toggle('is-empty', !hasData);
  for (const key of READ_KEYS) {
    const slot = $(`[data-read="${key}"]`, el.readout);
    const value = hasData ? readValue(photo, key) : key === 'focal' ? t.noDataShort : '';
    slot.hidden = !value;
    roll(slot, value);
  }

  roll(el.countNow, pad(state.index + 1));
  el.countTotal.textContent = pad(total);
  placeMark(state.index);
  el.scale.setAttribute('aria-valuenow', String(state.index + 1));
  el.scale.setAttribute('aria-valuetext', fill(t.photoOf, { n: state.index + 1, total, title: photo.title }));
  el.live.textContent = spoken();

  ambient(photo);
  shapeHud();
  if (state.panel) fillPanel(photo);
}

// The mark on the frame scale.
function placeMark(index) {
  const total = state.set.length;
  el.mark.style.top = `${total > 1 ? (index / (total - 1)) * 100 : 50}%`;
}

function ambient(photo) {
  if (!photo.lqip) return;
  state.ambientSide ^= 1;
  const show = el.ambient[state.ambientSide];
  const hide = el.ambient[state.ambientSide ^ 1];
  show.firstElementChild.style.backgroundImage = `url("${photo.lqip}")`;
  show.classList.add('is-on');
  hide.classList.remove('is-on');
}

// ---------------------------------------------------------------- moving through the series

// Who moves the reel matters. A finger, and the flick or snap the browser adds when it lifts, are the visitor's.
// A ride is a smooth scroll this page asked for (keys, wheel, a drag helped along). A cut puts the reel on a frame
// at once (the frame scale, the contact sheet, a phone that is turned).
//
// Two things were learned by measuring, and they shape everything below.
// 1. Work on the page while the browser is carrying the reel makes the browser overshoot its snap and pass a
//    frame. So while the reel moves only the counter and the mark on the scale follow it; the instrument turns
//    to a photograph when the reel arrives on it.
// 2. The browser does not let go of the reel when the page cuts to another frame: it carries on to where it was
//    going, whatever is tried to stop it. A cut holds only if it is made again at every scroll event until the
//    reel rests.

let settleTimer = 0;
let pendingTimer = 0;
let homing = 0;
let seenAt = null; // where the reel was at the last look, to tell rest from a quiet moment
let stillFor = 0; // how many looks in a row found it there
let lastStep = -Infinity; // when the last step of a run of keys or wheel was asked for
let lookTimer = 0; // the next look at whether the reel is getting where a gesture sent it (see bindTouch)
let owed = null; // the frame the last gesture was for, while the page is still watching whether the reel gets there

// A command (a key, the wheel, the frame scale, the contact sheet, a link) takes over from the gesture before it:
// the page stops watching whether the reel gets where that gesture sent it. Otherwise the look that follows a
// flick would find the reel elsewhere and take it back to the frame the flick was for.
function dropGesture() {
  clearTimeout(lookTimer);
  owed = null;
}

const topOf = (index) => index * state.frameHeight;
const offFrame = () => Math.abs(el.reel.scrollTop - topOf(state.index)) > 2;

// Another frame fills most of the finder. This runs while the reel moves: it only moves the counter and the mark.
function select(index) {
  if (index === state.index) return;
  state.index = index;
  setHelp(false);
  roll(el.countNow, pad(index + 1));
  placeMark(index);
}

// The reel is on a frame: the instrument turns to that photograph, unless it is on it already.
function arrive(again = false) {
  const photo = current();
  if (!photo) return;
  const changed = state.shown !== photo;
  if (!changed && !again) return;
  const left = state.shown;
  state.shown = photo;
  // The key of a missing file belongs to the keyboard only in the frame in view. If it had the focus when its
  // frame was left, the focus goes back to the photographs: out of sight it would take the next press of Space.
  if (left?.missing?.contains(document.activeElement)) el.reel.focus({ preventScroll: true });
  if (left?.retryKey) left.retryKey.tabIndex = -1;
  if (photo.retryKey) photo.retryKey.tabIndex = 0;
  // A file that failed while it was being fetched ahead gets another chance now that the visitor is here.
  if (changed && photo.frame.classList.contains('is-missing')) retry(photo);
  renderHud();
  if (changed) seek();
  sharpen();
}

// The reel has come to rest on the frame in view: its file and its neighbours' are asked for, and the brackets confirm.
function rest() {
  // A run of key presses or wheel steps may not be over yet: frames it only passes through are neither loaded
  // nor confirmed. Look again when no step has come for a moment.
  if (performance.now() - lastStep < 150) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 150);
    return;
  }
  // Nor is it rest when a ride to another frame has been asked for and has not begun: the browser reports the end
  // of the scroll that came before it. (A ride that never begins is forgotten after a moment.)
  if (state.pending != null && state.pending !== state.index) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 150);
    return;
  }
  homing = 0;
  seenAt = null;
  state.moving = false;
  state.heading = null; // nothing is taking the reel anywhere
  state.way = 0;
  el.brackets.classList.remove('is-moving');
  // A run of key presses is over only when the reel has reached the frame it was heading for.
  if (state.pending === state.index) state.pending = null;
  arrive();
  loadAround(state.index);
  lock();
  writeHash();
}

// Put the reel on a frame at once. If it was moving, the browser may still be carrying it somewhere else:
// then the frame is held for a moment, and onScroll puts the reel back on it as often as the browser takes it away.
function cutTo(index) {
  dropGesture();
  state.pending = null;
  state.heading = index;
  state.keep = state.moving ? { index, until: performance.now() + 1200 } : null;
  el.reel.scrollTo({ top: topOf(index), behavior: 'instant' });
}

// The reel must rest on a whole frame. If it stands still anywhere else, bring it home and look again when it
// gets there. Twice at most: if the browser will not hold it there, take the frame as it lies rather than push
// against it for ever.
function bringHome() {
  if (homing >= 2) {
    rest();
    return;
  }
  homing += 1;
  seenAt = null;
  state.keep = null;
  el.reel.scrollTo({ top: topOf(state.index), behavior: reduced.matches ? 'instant' : 'smooth' });
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, 160);
}

// Has the reel stopped? Asked a moment after its last news, and again until the answer is sure.
function settle() {
  // A finger resting on the glass has not finished: wait for it to lift. And under the contact sheet nobody is looking:
  // the reel is put in its place when the sheet closes. (On a phone the page changes height all the time.)
  if (state.touching || state.view !== 'mirino') return;
  // On a busy page the news from the reel comes late and in bunches, and a quiet moment is not yet rest.
  // Rest is the same position seen twice, a moment apart.
  const top = el.reel.scrollTop;
  if (top !== seenAt) {
    seenAt = top;
    stillFor = 0;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 90);
    return;
  }
  if (!offFrame()) {
    rest();
    return;
  }
  // Still, but not on a whole frame. A ride that was asked for may not have begun yet on a slow page, and where
  // the browser reports the end of a scroll that report is the one to trust: give both the time to come. Without
  // either, a slow page can still show the same position twice while the reel is moving: look a few times more.
  stillFor += 1;
  const riding = state.pending != null && state.pending !== state.index;
  if (stillFor < (riding || 'onscrollend' in window ? 8 : 4)) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 90);
    return;
  }
  bringHome();
}

// The browser says a scroll is over, where it can. On a whole frame that is rest, for sure and at once.
// Anywhere else something is about to move the reel again (a ride that was asked for, the browser's own snap):
// the slower look above decides.
function onScrollEnd() {
  if (state.scrubbing || state.resizing || state.touching || state.view !== 'mirino' || offFrame()) return;
  clearTimeout(settleTimer);
  rest();
}

let lastTop = 0; // where the reel was at its last news

function onScroll() {
  // Under the contact sheet the finder only follows what the sheet decides.
  if (state.scrubbing || state.resizing || state.view !== 'mirino') return;
  const top = el.reel.scrollTop;
  if (top !== lastTop) {
    state.way = Math.sign(top - lastTop);
    lastTop = top;
  }
  if (!state.touching) {
    const now = performance.now();
    if (state.pending != null) {
      // A ride has reached its frame. One that took the reel from the browser's own snap is held there for a
      // moment, like a cut: the browser sometimes goes back to finish what it was doing.
      if (Math.abs(top - topOf(state.pending)) < 1) {
        state.keep = state.assisted ? { index: state.pending, until: now + 600 } : null;
        state.pending = null;
      }
    } else if (state.keep) {
      if (now > state.keep.until) {
        state.keep = null;
      } else if (Math.abs(top - topOf(state.keep.index)) > 1) {
        // The browser is still carrying the reel to where it was going before the page moved it: take it back,
        // for as long as it insists.
        state.keep.until = Math.max(state.keep.until, now + 400);
        el.reel.scrollTo({ top: topOf(state.keep.index), behavior: 'instant' });
        return;
      }
    }
  }
  if (!state.moving) {
    state.moving = true;
    el.brackets.classList.add('is-moving');
  }
  const position = top / state.frameHeight;
  const nearest = clamp(Math.round(position), 0, state.set.length - 1);
  // A little hysteresis, so that a finger resting halfway does not flicker between two frames.
  if (nearest !== state.index && Math.abs(position - state.index) > 0.56) select(nearest);
  // Exactly on a frame, with no finger on the glass: the reel has arrived, even before it is known to rest.
  if (!state.touching && Math.abs(top - topOf(state.index)) < 1) arrive();
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, 120);
}

function go(index) {
  setHelp(false);
  if (!state.set.length) return;
  const target = clamp(index, 0, state.set.length - 1);
  if (target === state.index && state.pending == null) return;
  // A far jump is a cut, not a ride: sliding past dozens of frames would load every one of them for nothing.
  if (reduced.matches || Math.abs(target - state.index) > 2) jump(target);
  else ride(target);
}

// A smooth ride to a frame nearby. Where it is heading is remembered until it gets there, so that the next step
// starts from there and a slow start is not taken for rest.
function ride(target, assisted = false) {
  if (!assisted) dropGesture(); // asked for by a key or the wheel, not by the gesture itself
  state.pending = target;
  state.heading = target;
  state.assisted = assisted; // it takes over from the browser's own snap after a drag
  state.keep = null;
  // Whatever happens to the scroll, a heading that is not reached is forgotten after a moment.
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    state.pending = null;
  }, 1500);
  el.reel.scrollTo({ top: topOf(target), behavior: reduced.matches ? 'instant' : 'smooth' });
}

// One step from where the reel is heading (a run of key presses, a flick still on its way), not from where it
// happens to be: five quick presses move five frames.
function step(delta) {
  lastStep = performance.now();
  go((state.pending ?? state.heading ?? state.index) + delta);
}

// Cut to a frame: the reel, the counter and the instrument change together.
function jump(index) {
  if (!state.set.length) return;
  const target = clamp(index, 0, state.set.length - 1);
  clearTimeout(settleTimer);
  cutTo(target);
  select(target);
  arrive();
  // Rest, with its confirmation, follows at once unless this cut is one of a run.
  settleTimer = setTimeout(settle, 60);
}

// Native snapping only moves on when a frame is flicked or dragged past its middle. A thumb that drags a clear
// part of the way and lets go also means "next": when the browser does not take the reel there, the page does.
//
// "Next" is counted from the frame the reel was going to, not from where it happens to be. A finger that catches
// the reel on its way finds it between two frames, and the browser then only lets it finish the way it was on:
// the gesture would be lost. So each gesture adds one to the frame the last one was for, and ten quick flicks are
// ten frames. The page only ever takes the reel forward to that frame: it never takes it back from one the
// browser has carried it past.
function bindTouch() {
  let touch = null; // the finger on the reel: the frame it started from, where it came down, how far it has gone
  el.reel.addEventListener(
    'touchstart',
    (event) => {
      state.touching = true;
      // The reel is the visitor's now: a ride in flight ends under the finger, and nothing the page was holding
      // or waiting for stands in the way. (Where the ride was going is remembered in state.heading.)
      state.keep = null;
      state.pending = null;
      clearTimeout(pendingTimer);
      clearTimeout(lookTimer);
      const one = event.touches.length === 1 && !state.scrubbing;
      // The frame this gesture starts from: the one the gesture just before it was for, or the one the reel is
      // heading for, or the one it is resting on. When the reel is moving and only the browser knows where to, it
      // is the next whole frame the way the reel is going: that is where snapping takes it.
      const position = el.reel.scrollTop / state.frameHeight;
      const natural = state.way > 0 ? Math.ceil(position - 0.05) : state.way < 0 ? Math.floor(position + 0.05) : Math.round(position);
      const from = owed ?? (state.moving ? (state.heading ?? natural) : Math.round(position));
      owed = null;
      touch = one ? { from, height: state.frameHeight, y: event.touches[0].clientY, far: 0 } : null;
    },
    { passive: true },
  );
  el.reel.addEventListener(
    'touchmove',
    (event) => {
      if (!touch) return;
      // How far the finger has gone, up being forward. The finger, not the reel: the reel can move under a finger
      // that is only tapping, when a ride is in flight.
      const moved = touch.y - event.touches[0].clientY;
      if (Math.abs(moved) > Math.abs(touch.far)) touch.far = moved;
    },
    { passive: true },
  );
  el.reel.addEventListener(
    'touchend',
    (event) => {
      if (event.touches.length) return;
      state.touching = false;
      // If the reel does not move again after the finger lifts, it still has to settle.
      clearTimeout(settleTimer);
      settleTimer = setTimeout(settle, 160);
      const start = touch;
      touch = null;
      // Where the reel goes from here is the browser's business, unless this was a clear gesture for the next frame.
      state.heading = null;
      if (!start) return;
      const height = state.frameHeight;
      // The screen changed size under the finger (a phone that was turned): what was measured before the turn
      // cannot be compared with what is measured after it.
      if (start.height !== height || state.resizing) return;
      const moved = start.y - (event.changedTouches[0]?.clientY ?? start.y);
      const far = Math.abs(moved) > Math.abs(start.far) ? moved : start.far;
      if (Math.abs(moved) < height * ASSIST_MIN) return; // a tap or a hesitation: nothing to add
      // The finger came back from its furthest point: the visitor changed their mind.
      if (Math.sign(far) !== Math.sign(moved) || Math.abs(far) - Math.abs(moved) >= RETREAT) return;
      const direction = Math.sign(moved);
      const target = clamp(start.from + direction, 0, state.set.length - 1);
      state.heading = target;
      owed = target;
      // Give the browser a moment. While its own flick is carrying the reel towards the frame, leave it alone and
      // look again: a flick can run out, or stop one frame short, without getting there. When the reel is no longer
      // being carried and is not there, take it there.
      let seen = el.reel.scrollTop;
      const until = performance.now() + 1200;
      const look = () => {
        owed = null;
        // Not if the visitor has done something else in the meantime.
        if (state.touching || state.scrubbing || state.pending != null || state.view !== 'mirino' || state.frameHeight !== height) return;
        const now = el.reel.scrollTop;
        if ((now - target * height) * direction > -2) return; // there, or past it
        const gained = (now - seen) * direction;
        seen = now;
        if (gained > 6 && performance.now() < until) {
          owed = target;
          lookTimer = setTimeout(look, 170);
          return;
        }
        ride(target, true);
      };
      lookTimer = setTimeout(look, 70);
    },
    { passive: true },
  );
  el.reel.addEventListener(
    'touchcancel',
    () => {
      touch = null;
      owed = null;
      state.touching = false;
      state.heading = null;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(settle, 160);
    },
    { passive: true },
  );
}

// ---------------------------------------------------------------- the frame scale

function buildScale() {
  const total = state.set.length;
  el.ticks.replaceChildren(
    ...state.set.map((photo, i) => {
      const tick = node('i');
      tick.style.top = `${total > 1 ? (i / (total - 1)) * 100 : 50}%`;
      tick.style.setProperty('--i', String(i));
      if ((i + 1) % 10 === 0) {
        tick.className = 'is-major';
        tick.dataset.n = String(i + 1);
      }
      return tick;
    }),
  );
  el.scale.setAttribute('aria-valuemax', String(total));
}

function indexAt(clientY) {
  const rect = el.ticks.getBoundingClientRect();
  const share = clamp((clientY - rect.top) / rect.height, 0, 1);
  return Math.round(share * (state.set.length - 1));
}

function scrubTo(index) {
  const photo = state.set[index];
  if (!photo) return;
  state.scrubIndex = index;
  const rect = rectOf(photo);
  el.scrubPreview.style.left = `${rect.x}px`;
  el.scrubPreview.style.top = `${rect.y}px`;
  el.scrubPreview.style.width = `${rect.w}px`;
  el.scrubPreview.style.height = `${rect.h}px`;
  el.scrubPreview.style.backgroundImage = photo.lqip ? `url("${photo.lqip}")` : 'none';
  // A light tick under the thumb for each frame that goes by, where the phone can give one.
  if (el.scrubN.textContent !== pad(index + 1)) navigator.vibrate?.(4);
  el.scrubN.textContent = pad(index + 1);
  el.scrubTitle.textContent = photo.title;
  setLang(el.scrubTitle, photo.titleLang);
  // The counter in the bar says the same number as the large one, without its rolling: the thumb is faster than that.
  el.countNow.replaceChildren(node('span', 'roll__cur', pad(index + 1)));
  placeMark(index);
  placeBrackets(photo, seekMargin());
}

function startScrub(index) {
  state.scrubbing = true;
  el.finder.classList.add('is-scrubbing');
  el.brackets.classList.remove('is-locked');
  el.brackets.classList.add('is-seeking');
  el.scrub.hidden = false;
  scrubTo(index);
}

function endScrub() {
  if (!state.scrubbing) return;
  state.scrubbing = false;
  el.finder.classList.remove('is-scrubbing');
  el.scrub.hidden = true;
  jump(state.scrubIndex);
}

function bindScale() {
  el.scale.addEventListener('pointerdown', (event) => {
    if (event.button || !state.set.length) return;
    event.preventDefault();
    el.scale.setPointerCapture(event.pointerId);
    startScrub(indexAt(event.clientY));
  });
  el.scale.addEventListener('pointermove', (event) => {
    if (state.scrubbing) scrubTo(indexAt(event.clientY));
  });
  el.scale.addEventListener('pointerup', endScrub);
  el.scale.addEventListener('pointercancel', endScrub);
  el.scale.addEventListener('lostpointercapture', endScrub);
}

// ---------------------------------------------------------------- how to move through the series

// A small legend of the gestures, around its key [?]. It is open the first time the finder is seen and leaves with the
// first thing the visitor does, so nobody has to close it; the key brings it back. It never covers the photograph, and
// nothing about it is remembered on the visitor's device. With one photograph there is nowhere to go: no legend.
let greeted = false; // the legend has had its moment in this visit

function greet() {
  if (greeted || state.set.length < 2) return;
  greeted = true;
  setHelp(true);
}

function setHelp(on) {
  if (on === state.help || (on && state.set.length < 2)) return;
  state.help = on;
  el.finder.classList.toggle('has-help', on);
  el.helpKey.setAttribute('aria-pressed', String(on));
}

let sayTimer = 0;

// The key was pressed. The legend is drawn for the eye: whoever presses the key with a screen reader hears it in words,
// whether the press opens the legend or closes it, since they cannot know that it was open. The live region is emptied
// first, or the same words said twice would be heard once.
function pressHelp(on) {
  setHelp(on);
  el.live.textContent = '';
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    if (!el.live.textContent) el.live.textContent = el.helpText.textContent;
  }, 100);
}

// ---------------------------------------------------------------- only the photograph

let cueTimer = 0;

function setClean(on) {
  if (on === state.clean || (on && !state.set.length)) return;
  setHelp(false);
  // The data panel gives way to the photograph and comes back with the instrument.
  const resume = !on && state.resumePanel;
  state.resumePanel = on && state.panel;
  if (on && state.panel) setPanel(false);
  // The key that was pressed is about to disappear with the instrument: keep the keyboard on the photographs.
  const stranded = on && el.hud.contains(document.activeElement);
  state.clean = on;
  el.finder.classList.toggle('is-clean', on);
  // Say once how to come back, then leave the photograph alone.
  clearTimeout(cueTimer);
  el.cue.classList.toggle('is-on', on);
  if (on) cueTimer = setTimeout(() => el.cue.classList.remove('is-on'), 2400);
  el.live.textContent = on ? t.cleanSpoken : `${t.finder}. ${spoken()}`;
  layout();
  if (stranded) el.reel.focus({ preventScroll: true });
  if (resume) setPanel(true);
}

// ---------------------------------------------------------------- shooting data panel

function setPanel(on) {
  if (on && !state.set.length) return;
  setHelp(false);
  if (on && state.clean) {
    state.resumePanel = false;
    setClean(false);
  }
  const held = document.activeElement;
  const hadFocus = el.panel.contains(held);
  state.panel = on;
  el.panel.hidden = !on;
  el.finder.classList.toggle('has-panel', on);
  el.panelKey.setAttribute('aria-expanded', String(on));
  if (on) fillPanel(current());
  // On a phone the panel is a sheet of constant height under the photograph, which moves up to stay whole;
  // on wider screens it is a column beside it.
  const stacked = on && getComputedStyle(el.panel).borderTopWidth !== '0px';
  if (stacked) el.finder.style.setProperty('--foot', `${el.panel.offsetHeight + 12}px`);
  else el.finder.style.removeProperty('--foot');
  layout();
  if (on) markMore();
  // The key that had the keyboard may have gone away under the panel (all of them on a phone, the one of the help
  // everywhere): the keyboard goes to the key that closes it.
  if (on && el.hud.contains(held) && getComputedStyle(held).visibility === 'hidden') {
    $('[data-toggle-panel]', el.panel).focus({ preventScroll: true });
  }
  if (!on && hadFocus) el.panelKey.focus({ preventScroll: true });
}

// A sheet that holds more than it shows says so: its foot fades until the end is reached.
function markMore() {
  el.panel.classList.toggle('has-more', el.panel.scrollHeight - el.panel.scrollTop - el.panel.clientHeight > 8);
}

function fillPanel(photo) {
  if (!photo) return;
  $('[data-p-file]', el.panel).textContent = photo.id;
  const title = $('[data-p-title]', el.panel);
  title.textContent = photo.title;
  setLang(title, photo.titleLang);
  $('[data-p-where]', el.panel).textContent = [photo.location, dateAndTime(photo.takenAt)].filter(Boolean).join(', ') || t.noPlaceDate;
  // The year it was taken: Italian law asks for it, next to the name, on every copy of a photograph (L. 633/1941, art. 90).
  $('[data-p-year]', el.panel).textContent = photo.takenAt ? dateParts(photo.takenAt).year : '';
  // A caption is optional: its line is there only when the photograph has one.
  const caption = $('[data-p-caption]', el.panel);
  caption.textContent = photo.caption;
  caption.hidden = !photo.caption;
  setLang(caption, photo.captionLang);

  const grid = $('[data-p-grid]', el.panel);
  const cells = [
    [t.focal, photo.exif.focal],
    [t.aperture, photo.exif.aperture],
    [t.shutter, photo.exif.shutter],
    [t.iso, photo.exif.iso.replace(/^ISO\s*/, '')],
  ].filter(([, value]) => value);
  grid.hidden = !cells.length;
  grid.replaceChildren(
    ...cells.map(([label, value]) => {
      const cell = node('div');
      cell.append(node('dt', '', label), node('dd', '', value));
      return cell;
    }),
  );

  const gear = [photo.exif.camera, photo.exif.lens].filter(Boolean).join(', ');
  // The number stays on one line with its unit, as in the read-out.
  const same =
    photo.exif.focal35 && photo.exif.focal35 !== photo.exif.focal
      ? fill(t.equivalent, { focal: photo.exif.focal35.replace(/\s+/g, '\u00a0') })
      : '';
  const film = photo.exif.filmSimulation ? fill(t.film, { name: photo.exif.filmSimulation }) : '';
  $('[data-p-gear]', el.panel).textContent =
    [gear, same, film]
      .filter(Boolean)
      .map((part) => `${part}.`)
      .join(' ') || t.noData;

  drawOptics(photo);
  drawHistogram(photo);
  markMore();

  const tags = $('[data-p-tags]', el.panel);
  // The keys of the themes are made anew for each photograph. If the keyboard was on one of them it stays in the
  // panel, on the first theme of the new photograph or on the key that closes the panel: not lost to the page.
  const held = tags.contains(document.activeElement);
  tags.replaceChildren(
    ...photo.tags.map((tag) => {
      const item = node('li');
      const button = node('button', 'key', themeName(tag));
      button.type = 'button';
      button.setAttribute('aria-label', fill(t.themeOpen, { theme: themeName(tag) }));
      button.addEventListener('click', () => openSheet(tag));
      item.append(button);
      return item;
    }),
  );
  if (held) ($('button', tags) ?? $('[data-toggle-panel]', el.panel)).focus({ preventScroll: true });
}

// ---------------------------------------------------------------- writing to the photographer

// The address, put together from the numbers the page carries (scripts/lib/contact.js explains why).
function address() {
  const [first, ...codes] = config.contact;
  let key = first;
  return String.fromCharCode(...codes.map((code) => code ^ (key = (key * 31 + 7) & 0xff)));
}

// Until it is pressed, and always when the page carries no address, the link leads to the contacts of the site.
// At the press it becomes a message with the photograph already in it, which the browser then opens as any link; the
// address takes the place of the label, for those who have no mail program.
function writeTo(event) {
  const link = event.currentTarget;
  if (!config.contact || !event.isTrusted) return;
  const photo = el.panel.contains(link) ? current() : null;
  const subject = photo ? fill(t.mailSubject, { title: photo.title }) : t.mailSubjectAll;
  const body = photo ? `&body=${encodeURIComponent(`${location.origin}${location.pathname}${HASH_PREFIX}${photo.id}\n\n`)}` : '';
  link.textContent = address();
  link.href = `mailto:${address()}?subject=${encodeURIComponent(subject)}${body}`;
}

// Two drawings made from the numbers: how wide the lens saw, and how open it was.
function drawOptics(photo) {
  const optics = $('[data-p-optics]', el.panel);
  const focal = parseFloat(photo.exif.focal35);
  const stop = parseFloat(photo.exif.aperture.replace(/^f\//, ''));
  const field = $('[data-p-field]', optics);
  const iris = $('[data-p-iris]', optics);
  field.hidden = !(focal > 0);
  iris.hidden = !(stop > 0);
  optics.hidden = field.hidden && iris.hidden;

  if (focal > 0) {
    // Diagonal angle of view of a full-frame sensor (diagonal 43.27 mm) at this equivalent focal length.
    const angle = 2 * Math.atan(43.27 / (2 * focal));
    const radius = 46;
    const dx = radius * Math.sin(angle / 2);
    const dy = radius * Math.cos(angle / 2);
    const left = `${(48 - dx).toFixed(2)} ${(52 - dy).toFixed(2)}`;
    const right = `${(48 + dx).toFixed(2)} ${(52 - dy).toFixed(2)}`;
    $('[data-field-fill]', field).setAttribute('d', `M48 52 L${left} A${radius} ${radius} 0 0 1 ${right} Z`);
    $('[data-field-line]', field).setAttribute('d', `M${left} L48 52 L${right}`);
    captionOf($('[data-field-text]', field), `${Math.round((angle * 180) / Math.PI)}°`, t.angle);
  }
  if (stop > 0) {
    // The opening is as wide as the focal length divided by the f-number: drawn here against f/1.
    $('[data-iris-hole]', iris).setAttribute('r', (25 / stop).toFixed(2));
    captionOf($('[data-iris-text]', iris), photo.exif.aperture, t.iris);
  }
}

function captionOf(target, value, label) {
  target.replaceChildren(node('b', '', value), document.createTextNode(label));
}

const histograms = new Map();

function measure(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = Math.max(1, Math.round((160 * image.naturalHeight) / image.naturalWidth));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const bins = new Array(64).fill(0);
        for (let i = 0; i < data.length; i += 4) {
          const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          bins[Math.min(63, Math.floor(luma / 4))] += 1;
        }
        resolve(bins);
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = reject;
    image.src = url;
  });
}

// The histogram keeps its place while the next one is measured; the sheet has a constant height, so nothing else moves.
async function drawHistogram(photo) {
  const figure = $('[data-p-histo]', el.panel);
  let bins = histograms.get(photo.id);
  if (!bins) {
    try {
      bins = await measure(photo.plain[0].url);
      histograms.set(photo.id, bins);
    } catch {
      // The pixels cannot be read here: better no histogram than a wrong one.
      if (current() === photo) figure.hidden = true;
      return;
    }
  }
  if (current() !== photo || !state.panel) return;
  const canvas = $('[data-p-canvas]', el.panel);
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  // Clipped blacks and whites would flatten everything else: scale on the tallest of the other bins.
  const top = Math.max(1, ...bins.slice(1, -1));
  context.clearRect(0, 0, width, height);
  context.fillStyle = getComputedStyle(el.panel).color;
  context.globalAlpha = 0.85;
  const barWidth = width / bins.length;
  bins.forEach((count, i) => {
    const bar = Math.min(1, count / top) * (height - 2);
    context.fillRect(Math.round(i * barWidth), height - bar, Math.ceil(barWidth) - 1, bar);
  });
  figure.hidden = false;
  markMore();
}

// ---------------------------------------------------------------- contact sheet

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// With a theme on, the sheet says what the frames that went out are and what choosing one does.
function renderStats() {
  if (!state.facts) return;
  el.stats.textContent = state.filter
    ? fill(t.statsTheme, {
        frames: count(state.set.length, t.frameOne, t.frameMany),
        total: state.photos.length,
        theme: themeName(state.filter),
      })
    : state.facts;
}

function buildSheet() {
  const places = new Set(state.photos.map((photo) => photo.location).filter(Boolean));
  const dates = state.photos
    .map((photo) => photo.takenAt)
    .filter(Boolean)
    .sort();
  // "44 fotogrammi in 12 luoghi, dall'8 agosto al 27 ottobre 2026." The word "in" is the same in both languages.
  const where = places.size ? ` in ${count(places.size, t.placeOne, t.placeMany)}` : '';
  const when = dates.length ? `, ${dateSpan(dates[0], dates.at(-1))}` : '';
  state.facts = `${count(state.photos.length, t.frameOne, t.frameMany)}${where}${when}. ${t.choose}`;
  renderStats();

  const counts = new Map();
  for (const photo of state.photos) for (const tag of photo.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const tagButton = (tag, label, count) => {
    const button = node('button', 'tag', label);
    button.type = 'button';
    button.dataset.tag = tag;
    button.setAttribute('aria-pressed', String(tag === state.filter));
    button.append(node('small', '', String(count)));
    button.addEventListener('click', () => setFilter(tag === state.filter ? '' : tag));
    return button;
  };
  el.tags.replaceChildren(
    tagButton('', t.all, state.photos.length),
    ...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => tagButton(tag, themeName(tag), count)),
  );

  el.strip.replaceChildren(
    ...state.photos.map((photo, i) => {
      const cell = node('li', 'cell');
      cell.style.setProperty('--ar', String(photo.ratio));
      const button = node('button');
      button.type = 'button';
      // The name starts with the number the eye sees under the frame, so that voice control can call it.
      button.setAttribute('aria-label', fill(t.look, { n: pad(i + 1), title: photo.title }));
      // The lighter format first: these are the files every visit begins with.
      const picture = node('picture');
      if (photo.avif.length) {
        const source = node('source');
        source.type = 'image/avif';
        source.srcset = photo.avif[0].url;
        picture.append(source);
      }
      const thumb = node('img');
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.decoding = 'async';
      thumb.width = photo.width;
      thumb.height = photo.height;
      if (photo.lqip) thumb.style.backgroundImage = `url("${photo.lqip}")`;
      thumb.addEventListener('error', () => thumbFailed(photo));
      picture.append(thumb);
      thumb.src = photo.plain[0].url;
      button.append(picture, node('span', 'cell__n', pad(i + 1)));
      button.addEventListener('click', () => pickFromSheet(photo));
      cell.append(button);
      Object.assign(photo, { cell, thumb });
      return cell;
    }),
  );
}

// A thumbnail that does not arrive is asked for once more, then gives way to the blurred preview behind it: a
// contact sheet must not show the browser's mark for a broken image. It is asked for again when the connection
// comes back and when the sheet is opened again.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function thumbFailed(photo) {
  if (photo.thumbMissing) return;
  // The blank goes in at once, so that the mark is never seen, and the file is asked for once more behind it.
  photo.thumbMissing = true;
  photo.thumb.previousSibling?.remove(); // from here on the plain file: the blank, and then the one asked for again
  photo.thumb.src = BLANK;
  photo.thumbTries = (photo.thumbTries ?? 0) + 1;
  if (photo.thumbTries < 3) setTimeout(() => askThumb(photo), 1500);
}

// Asks for the file of a thumbnail behind the blank that stands in for it: the blank stays until the file is here.
function askThumb(photo) {
  const again = new Image();
  again.addEventListener('load', () => {
    if (!photo.thumbMissing) return;
    photo.thumbMissing = false;
    photo.thumb.src = again.src;
  });
  again.src = photo.plain[0].url;
}

function retryThumbs() {
  for (const photo of state.photos) {
    if (!photo.thumbMissing) continue;
    photo.thumbTries = 0;
    askThumb(photo);
  }
}

// The chosen theme is brought into view in its row, which scrolls sideways on a phone.
function showChosenTag() {
  const chosen = $('.tag[aria-pressed="true"]', el.tags);
  if (!chosen || el.sheet.hidden) return;
  const row = el.tags.getBoundingClientRect();
  const box = chosen.getBoundingClientRect();
  const room = parseFloat(getComputedStyle(el.tags).paddingLeft) || 16;
  if (box.left < row.left + room) el.tags.scrollLeft -= row.left + room - box.left;
  else if (box.right > row.right - room) el.tags.scrollLeft += box.right - (row.right - room);
}

// The finder is a dark room at any hour. The contact sheet follows the day and night of the site: a light table
// by day. Its key names the one it switches to.
function paintTheme() {
  el.theme.textContent = document.documentElement.classList.contains('dark') ? t.lightTable : t.darkRoom;
  paintChrome();
}

// The browser's own bar and the edge of the page take the colour of the table while the contact sheet is open.
function paintChrome() {
  const table = state.view === 'provini' && !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('is-table', table);
  if (el.themeColor) el.themeColor.content = table ? '#f3f0e7' : '#060914';
}

function setFilter(tag) {
  setHelp(false);
  const keep = current();
  state.filter = tag;
  state.set = tag ? state.photos.filter((photo) => photo.tags.includes(tag)) : state.photos;
  for (const photo of state.photos) {
    const inSet = state.set.includes(photo);
    photo.frame.hidden = !inSet;
    photo.cell.classList.toggle('is-dim', !inSet);
  }
  state.index = Math.max(0, state.set.indexOf(keep));
  for (const button of $$('.tag', el.tags)) button.setAttribute('aria-pressed', String(button.dataset.tag === tag));
  showChosenTag();
  el.finder.classList.toggle('is-single', state.set.length < 2);
  el.helpText.hidden = state.set.length < 2;
  el.chip.hidden = !tag;
  el.hud.classList.toggle('has-filter', Boolean(tag));
  renderStats();
  el.chipName.textContent = themeName(tag);
  el.chip.setAttribute('aria-label', fill(t.clearFilter, { theme: themeName(tag) }));
  buildScale();
  markCell();
  // Frames have left or joined the reel: bring it back onto the photograph in view before anything else reads it.
  layout(true);
  renderHud();
}

function markCell() {
  const here = state.photos.indexOf(current());
  for (const [i, photo] of state.photos.entries()) {
    photo.cell.classList.toggle('is-current', i === here);
    // The frames appear around the one the visitor was looking at, nearest first.
    photo.cell.style.setProperty('--d', String(Math.min(24, Math.abs(i - here))));
  }
}

// Move between the two views carrying the photograph across, where the browser can.
// "update" changes the page; "after" runs when the new view is fully there.
let changing = null; // a view change that was asked for and has not reached the page yet
let carried = false; // the browser itself has just shown the passage (a swipe back from the edge of the screen)

function swapView(update, from, to, after) {
  const plainly = () => {
    update();
    after?.();
  };
  if (changing) {
    // A second change before the first has reached the page: let the first one land, then make this one plainly.
    changing.then(plainly);
    return;
  }
  if (carried || !document.startViewTransition || reduced.matches) {
    plainly();
    return;
  }
  from.style.viewTransitionName = 'shot';
  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    update();
    to.style.viewTransitionName = 'shot';
  });
  const nothing = () => {};
  changing = transition.updateCallbackDone.catch(nothing).then(() => {
    changing = null;
  });
  // A transition cut short by the next one is not an error here: the page has changed all the same.
  transition.ready.catch(nothing);
  transition.finished.catch(nothing).then(() => {
    to.style.viewTransitionName = '';
    after?.();
  });
}

function pushSheet() {
  try {
    history.pushState({ sheet: true }, '');
  } catch {
    // A frame that may not touch its history: the sheet still opens, and closes from its own key.
  }
}

// The step back from the entry of the sheet, which the page asked for when the sheet was closed, has been made.
function landed() {
  leaving = false;
  // The sheet was opened again in the meantime: now it can have its entry. Otherwise the address is the one the
  // finder had before the sheet opened: bring it up to date.
  if (state.view === 'provini') pushSheet();
  else writeHash();
}

function openSheet(tag, fromHistory = false) {
  if (!state.set.length || state.view === 'provini') return;
  state.view = 'provini';
  setHelp(false);
  // Back closes the sheet, as it closes any page the visitor opened: the sheet gets its own entry in the history.
  // (Opened by Forward, it already has one. Opened again while the step back from the last one is still on its
  // way, it gets its entry when that step has been made: see landed.) The reel may still be on its way to a photograph
  // the address does not name yet: both entries name the one in view.
  if (!fromHistory && !leaving) {
    nameInAddress();
    pushSheet();
  }
  if (typeof tag === 'string' && tag !== state.filter) setFilter(tag);
  if (state.clean) setClean(false);
  const photo = current();
  markCell();
  swapView(
    () => {
      el.sheet.hidden = false;
      if (!carried) el.sheet.classList.add('is-opening');
      el.finder.inert = true;
      document.body.dataset.view = 'provini';
      paintChrome();
      retryThumbs();
      showChosenTag();
      // The frame the visitor came from is in sight: in the middle of the screen, or, when it is in the first
      // screenful of the sheet, where it lies with the sheet at its top and its heading whole.
      el.sheet.scrollTop = 0;
      if (photo.cell.getBoundingClientRect().bottom > innerHeight) photo.cell.scrollIntoView({ block: 'center' });
      // Keyboard and screen readers land on the frame the visitor came from.
      $('button', photo.cell).focus({ preventScroll: true });
    },
    photo.box,
    photo.thumb,
    () => setTimeout(() => el.sheet.classList.remove('is-opening'), 700),
  );
}

let closedAt = -Infinity; // when the contact sheet last gave way to the finder

function closeSheet(photo = current(), fromHistory = false) {
  if (state.view !== 'provini') return;
  state.view = 'mirino';
  // From the sheet the gallery opens with, a photograph is a step forward: Back returns to the sheet.
  if (!fromHistory && atHome() && !leaving) pushPhoto(photo);
  // The entry the sheet added to the history goes with it. (Closed by Back, it is gone already; and if a step back
  // is already on its way, that is the one.)
  if (!fromHistory && history.state?.sheet && !leaving) {
    leaving = true;
    history.back();
    // Should the step back never be reported, the address must not stay frozen.
    setTimeout(() => {
      if (leaving) landed();
    }, 1500);
  }
  swapView(
    () => {
      closedAt = performance.now();
      el.sheet.hidden = true;
      el.finder.inert = false;
      document.body.dataset.view = 'mirino';
      paintChrome();
      state.index = Math.max(0, state.set.indexOf(photo));
      // A ride that was still in flight under the sheet may have moved the counter and the mark since the visitor
      // asked to close it: they say the frame the finder opens on.
      roll(el.countNow, pad(state.index + 1));
      placeMark(state.index);
      // The photograph arrives already sharp when its file is here: the visitor has just chosen it. When it is not,
      // the thumbnail stands in for it. (Wider than one pixel: that is the blank of a thumbnail that did not arrive.)
      const { frame, thumb } = photo;
      if (!frame.classList.contains('is-loaded') && thumb.complete && thumb.naturalWidth > 1) backdrop(photo, thumb.currentSrc);
      // Themes tried on the sheet write into the instrument. On the photograph it was already on, it would not turn to
      // it again by itself: it is given back its own words and data.
      const same = state.shown === photo;
      layout(true);
      if (same) renderHud();
      el.reel.focus({ preventScroll: true });
    },
    photo.thumb,
    photo.box,
    () => {
      rest();
      if (state.view === 'mirino') greet();
    },
  );
}

// The gallery opens here: every photograph at a glance. Nothing is asked of the visitor, so the keyboard stays where the
// browser puts it on a new page and nothing is scrolled.
function land() {
  state.view = 'provini';
  markCell();
  el.finder.inert = true;
  el.sheet.hidden = false;
  el.sheet.classList.add('is-opening');
  document.body.dataset.view = 'provini';
  paintChrome();
  setTimeout(() => el.sheet.classList.remove('is-opening'), 1000);
}

// The sheet scrolls inside the page. With the keyboard nowhere on it, as when the gallery opens, the browser finds nothing
// to scroll: the keys that scroll any page are passed on to the sheet. (From one of its keys the browser does it alone.)
function scrollSheet(event) {
  const screenful = Math.round(el.sheet.clientHeight * 0.875);
  const ways = {
    ArrowDown: 40,
    ArrowUp: -40,
    PageDown: screenful,
    PageUp: -screenful,
    ' ': event.shiftKey ? -screenful : screenful,
    Home: -el.sheet.scrollHeight,
    End: el.sheet.scrollHeight,
  };
  if (!Object.hasOwn(ways, event.key)) return;
  event.preventDefault();
  el.sheet.scrollBy({ top: ways[event.key], behavior: reduced.matches ? 'instant' : 'smooth' });
}

function pickFromSheet(photo) {
  if (state.view !== 'provini') return;
  // A frame outside the theme in use: the choice of the visitor wins and the theme is dropped.
  if (!state.set.includes(photo)) setFilter('');
  closeSheet(photo);
}

// ---------------------------------------------------------------- the address of a photograph

// The plain address is the contact sheet. A photograph has an address of its own (#foto=<id>): the page opens on it,
// and the address follows the photograph in view, so that it can be copied and sent. It is rewritten in place: moving
// through forty photographs must not need forty presses of Back.
//
// Chosen on the sheet the gallery opens with, a photograph is a new entry in the history, and Back returns to the
// sheet. Opened over a photograph, the sheet has an entry of its own, so that Back closes it. Its address is the one
// of the entry it was opened from: what makes it the entry of the sheet is its state.

let leaving = false; // the page has asked the history to step back from the entry of the sheet
let seenHash = location.hash; // the fragment as the page last saw or wrote it: a step that changes it is news

// No decoding: valid ids are plain [a-z0-9-], anything else simply matches no photograph.
const hashId = () => (location.hash.startsWith(HASH_PREFIX) ? location.hash.slice(HASH_PREFIX.length) : null);

// The browser is on the entry of the sheet the gallery opens with, not on that of a sheet opened over a photograph.
const atHome = () => hashId() == null && !history.state?.sheet;

function setAddress(url) {
  try {
    history.replaceState(history.state, '', url);
  } catch {
    // Some browsers limit how often an address may change: the next rest writes it.
  }
  seenHash = location.hash;
}

// The whole address without its fragment, not the path alone: a path that begins with two slashes would be read
// as the name of another site.
const dropHash = () => setAddress(location.href.split('#')[0]);

// The address of the entry the browser is on names the photograph in view.
function nameInAddress() {
  const photo = current();
  if (photo && hashId() !== photo.id) setAddress(`${HASH_PREFIX}${photo.id}`);
}

// A photograph chosen on the opening sheet: an entry of its own, after the one of the sheet.
function pushPhoto(photo) {
  try {
    history.pushState(null, '', `${HASH_PREFIX}${photo.id}`);
  } catch {
    // A frame that may not touch its history: the photograph opens all the same.
  }
  seenHash = location.hash;
}

// Called when the reel comes to rest.
function writeHash() {
  // While the step back from the sheet is on its way the address still belongs to the entry being left. And under
  // the sheet it waits: the entry of the sheet and the one below it keep the same address.
  if (leaving || state.view !== 'mirino') return;
  nameInAddress();
}

// The browser is on an entry whose address is news to the page (a link opened over the gallery, Back or Forward
// between two addresses): the page shows what that address names, a photograph or the contact sheet.
function readHash() {
  if (!state.set.length) return;
  const id = hashId();
  if (id == null) {
    openSheet(undefined, true); // what does not name a photograph is the address of the sheet
    return;
  }
  const photo = state.photos.find((item) => item.id === id);
  if (!photo) {
    // A stale or mistyped link: what is in view stays, and the address goes back to naming it.
    dropHash();
    if (state.view === 'mirino') nameInAddress();
    return;
  }
  // A link must work even when its photograph is outside the theme in use.
  if (!state.set.includes(photo)) setFilter('');
  // Such an entry has no sheet: opened while the sheet was up, it closes it on the photograph it names.
  if (state.view === 'provini') closeSheet(photo, true);
  else if (photo !== current()) jump(state.set.indexOf(photo));
}

function bindHistory() {
  const stepped = () => {
    const moved = location.hash !== seenHash;
    seenHash = location.hash;
    if (leaving) {
      landed(); // the page's own step back, after the sheet was closed from the page
    } else if (history.state?.sheet) {
      // Back or Forward onto the entry of the sheet. It may be an old one, left behind when the sheet was closed and
      // the visitor moved on: the sheet opens on the photograph in view and the entry takes its address. Read as a
      // link, the address it was left with would close the sheet again and send the visitor back to an earlier frame.
      if (state.view === 'mirino') openSheet(undefined, true);
      nameInAddress();
    } else if (state.view === 'provini' && !moved) {
      // Back from the sheet to the entry it was opened from: it closes on the photograph it has marked (a theme
      // chosen in the sheet may have changed it), and that entry takes its address.
      closeSheet(current(), true);
      nameInAddress();
    } else if (moved) {
      readHash();
    }
  };
  // A step in the history, and also a link opened over the gallery: the browser reports both this way.
  addEventListener('popstate', (event) => {
    carried = event.hasUAVisualTransition === true;
    stepped();
    carried = false;
  });
  // Where a link opened over the gallery is reported only as a change of fragment. Otherwise the step has been
  // dealt with above, and the fragment is as the page left it.
  addEventListener('hashchange', () => {
    const moved = location.hash !== seenHash;
    seenHash = location.hash;
    if (moved && !leaving && !history.state?.sheet) readHash();
  });
}

// ---------------------------------------------------------------- input

// One gesture, one frame. A mouse wheel sends one event for each notch; a trackpad sends a stream that goes on by
// inertia well after the fingers have left it. After a step the stream is ignored until it stops, or turns back
// (inertia never does), or picks up speed again (the fingers pushed once more), or holds its speed after a while
// (a wheel that keeps being turned: inertia always slows down). Times are the events' own: when the page is busy
// they reach it late and in bunches, and the time of arrival would show pauses that never were.
function bindWheel() {
  const speeds = []; // pixels per millisecond of the last events of the stream
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  let sum = 0;
  let armed = true;
  let lastAt = -Infinity;
  let stepAt = 0;
  let stepWay = 0;
  let back = 0; // how far the stream has gone against the last step
  let low = Infinity; // the slowest the stream has been since the push that made the last step was over
  // On the whole finder, so that the wheel also works with the pointer on a key or on the frame scale.
  el.finder.addEventListener(
    'wheel',
    (event) => {
      // A pinch, or a sideways swipe: those belong to the browser (zoom, back and forward).
      // The data panel scrolls by itself.
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.target.closest?.('[data-panel]')) return;
      event.preventDefault();
      const at = event.timeStamp;
      // Some browsers count a mouse wheel in lines or pages.
      const delta = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1);
      const gap = at - lastAt;
      lastAt = at;
      if (gap > 140) {
        // Silence: whatever comes now is a new gesture.
        armed = true;
        sum = 0;
        back = 0;
        speeds.length = 0;
      }
      speeds.push(Math.abs(delta) / (speeds.length ? clamp(gap, 8, 140) : 16));
      if (speeds.length > 12) speeds.shift();
      // An event that reaches the page a second or more after it was made (a page that cannot keep up) counts for
      // the shape of the stream and for nothing else: the reel must not go on moving by itself long after the
      // hand has stopped. A shorter delay is forgiven, or a busy moment would eat a notch of the wheel.
      if (at < 1e12 && performance.now() - at > 1000) return;
      const stepTo = (way) => {
        stepWay = way;
        step(way);
        armed = false;
        stepAt = at;
        sum = 0;
        back = 0;
        low = Infinity;
      };
      if (!armed) {
        if (delta !== 0 && Math.sign(delta) !== stepWay) {
          // The stream has turned back, which inertia never does: enough of it is a new gesture the other way.
          back += delta;
          if (Math.abs(back) >= 40) stepTo(Math.sign(back));
          return;
        }
        back = 0;
        const since = at - stepAt;
        // Pushed again: clearly faster than the slowest the stream has been since the push that made the step.
        // Inertia only slows down. (For the first 200 ms the fingers may still be pushing: the stream is followed
        // up and down, and its slowest point is looked for only after that.)
        const now = speeds.length >= 3 ? middle(speeds.slice(-3)) : Infinity;
        const pushedAgain = since > 200 && now >= 0.4 && now > low * 1.5;
        low = since > 200 ? Math.min(low, now) : now;
        // Still turning: as fast as a good while ago, long after the step.
        const recent = speeds.length >= 8 ? middle(speeds.slice(-4)) : 0;
        const before = speeds.length >= 8 ? middle(speeds.slice(0, 4)) : Infinity;
        const stillTurning = since > 650 && recent >= 0.6 && recent > before * 0.9;
        if (!pushedAgain && !stillTurning) return;
        armed = true;
        sum = 0;
        speeds.length = 0;
      }
      sum += delta;
      if (Math.abs(sum) >= 40) stepTo(Math.sign(sum));
    },
    { passive: false },
  );
}

function bind() {
  el.reel.addEventListener('scroll', onScroll, { passive: true });
  el.reel.addEventListener('scrollend', onScrollEnd, { passive: true });
  bindTouch();

  bindWheel();

  // The help stands where a thumb comes down to swipe. So its legend, and on a touch screen its key too, let every press
  // through to the reel (see the style sheet), and a swipe can start on them. A tap is still a tap on what is drawn
  // there: the key of the help, or the key of the contact sheet that the legend shows.
  let legendUp = false; // the legend was open when the last press began
  const justClosed = () => performance.now() - closedAt < 600; // the contact sheet has just given way to the finder
  const isOn = (element, { clientX: x, clientY: y }, slack = 0) => {
    const { left, right, top, bottom, width } = element.getBoundingClientRect();
    return width > 0 && x >= left && x <= right && y >= top - slack && y <= bottom + slack;
  };

  // A tap on the photograph leaves it alone on the screen; from there a tap anywhere brings the instrument back.
  el.reel.addEventListener('click', (event) => {
    if (state.clean) setClean(false);
    else if (!state.panel && isOn(el.helpKey, event)) pressHelp(!legendUp);
    else if (legendUp && isOn(el.tipKey, event, 5)) openSheet();
    // Not right after [riprova]: when the file arrives at once its notice goes, and a second impatient tap would
    // land on the photograph that was under it.
    else if (event.target.closest('.photo') && performance.now() - retriedAt > 600) setClean(true);
  });
  el.panel.addEventListener('scroll', markMore, { passive: true });

  el.helpKey.addEventListener('click', () => pressHelp(!state.help));
  // The first press anywhere else closes it, as the press begins: the gesture it starts finds the instrument whole.
  document.addEventListener(
    'pointerdown',
    (event) => {
      legendUp = state.help;
      if (!event.target.closest?.('[data-help]') && !justClosed()) setHelp(false);
    },
    { capture: true, passive: true },
  );
  // A double click on the contact sheet chooses a photograph with its first press. The second lands on what has just
  // come up under it, the photograph or a key, and is not meant for that: nor does it put the legend away. (On the
  // photograph, not on a key over it, any press so soon counts as the second: not every browser numbers them.)
  el.finder.addEventListener(
    'click',
    (event) => {
      const second = event.detail > 1 || (event.target.closest('.photo') && !event.target.closest('button'));
      if (!justClosed() || !second) return;
      event.stopPropagation();
      event.preventDefault();
    },
    { capture: true },
  );
  for (const button of $$('[data-toggle-panel]')) button.addEventListener('click', () => setPanel(!state.panel));
  for (const link of $$('[data-write]')) link.addEventListener('click', writeTo);
  $('[data-toggle-clean]').addEventListener('click', () => setClean(true));
  $('[data-open-sheet]').addEventListener('click', () => openSheet());
  $('[data-close-sheet]').addEventListener('click', () => closeSheet());
  el.retry.addEventListener('click', () => location.reload());
  el.chip.addEventListener('click', () => {
    setFilter('');
    lock();
    // The chip has just gone: keep the keyboard on the photographs.
    el.reel.focus({ preventScroll: true });
  });
  el.theme.addEventListener('click', () => {
    // The same switch as on the rest of the site, with its memory (theme.js). Without it, for this visit only.
    if (window.__theme) window.__theme.toggle();
    else document.documentElement.classList.toggle('dark');
    paintTheme();
  });

  bindScale();

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const onControl = event.target.closest?.('button, a, input');
    if (state.view === 'provini') {
      // Esc closes what the visitor opened. The sheet the gallery opens with has nothing under it to go back to.
      if (event.key === 'Escape' && !atHome()) closeSheet();
      else if (document.activeElement === document.body) scrollSheet(event);
      return;
    }
    // Letters work with Caps Lock on, too.
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // The keys that move through the series work wherever the keyboard is on the page.
    const actions = {
      ArrowDown: () => step(1),
      ArrowRight: () => step(1),
      PageDown: () => step(1),
      ArrowUp: () => step(-1),
      ArrowLeft: () => step(-1),
      PageUp: () => step(-1),
      Home: () => go(0),
      End: () => go(state.set.length - 1),
      Escape: () => (state.help ? setHelp(false) : state.panel ? setPanel(false) : state.clean ? setClean(false) : null),
    };
    // A letter is a command only while the keyboard is on something of the gallery (the photographs, a key, the
    // panel). With the keyboard nowhere, as it is when the page opens, a letter that is typed by mistake, or spoken
    // to a program that types what it hears, is not meant for the gallery.
    const letters = {
      p: () => openSheet(),
      d: () => setPanel(!state.panel),
      f: () => setClean(!state.clean),
    };
    const held = document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement;
    if (key === ' ' && !onControl) step(event.shiftKey ? -1 : 1);
    else if (Object.hasOwn(actions, key)) actions[key]();
    else if (Object.hasOwn(letters, key) && held) letters[key]();
    else return;
    event.preventDefault();
  });

  // The connection is back: ask again for the files that did not arrive.
  addEventListener('online', () => {
    for (const photo of state.photos) if (photo.frame?.classList.contains('is-missing')) retry(photo);
    retryThumbs();
  });

  // When the window changes size (a phone is turned) every frame changes height, and the browser moves the reel
  // before this page can: until the reel is back on its photograph, what it reports is ignored.
  let resizeFrame = 0;
  addEventListener('resize', () => {
    state.resizing = true;
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (state.panel) setPanel(true);
      else layout();
      resizeFrame = requestAnimationFrame(() => {
        state.resizing = false;
        // Scroll news was ignored meanwhile: make sure the reel is looked at once more.
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, 120);
      });
    });
  });
}

// ---------------------------------------------------------------- start

// On a phone held sideways the keys stand in a column beside the photograph. The layout leaves them the room
// their words need, whatever the language: the style sheet reads their width from here.
function measureKeys() {
  const widest = Math.max(0, ...$$('.keys .key').map((key) => key.getBoundingClientRect().width));
  document.documentElement.style.setProperty('--keys-w', `${Math.ceil(widest)}px`);
}

// The photographs could not be loaded, or there are none: only a message remains and, when it can help, a key to
// try again.
function fail(title, hint = '') {
  document.body.classList.remove('is-booting');
  paintChrome();
  el.finder.classList.add('is-failed');
  el.reel.tabIndex = -1; // empty: not a stop for the Tab key
  el.helpText.hidden = true; // and nothing to move through
  roll(el.title, title);
  roll(el.meta, hint);
  el.retry.hidden = !hint;
  el.live.textContent = [title, hint].filter(Boolean).join(' ');
}

async function boot() {
  bind();
  bindHistory();
  // After a reload the browser would put the reel back where it was, some time after the page has placed it on the
  // photograph its address names: the two would race. The address decides, alone.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  try {
    state.photos = await loadManifest();
  } catch (error) {
    console.warn('Gallery manifest not available:', error);
    fail(t.loadErrorTitle, t.loadErrorHint);
    return;
  }
  if (!state.photos.length) {
    fail(t.empty);
    return;
  }
  try {
    state.set = state.photos;
    // A link to one photograph opens on it. A stale or mistyped one loses its fragment and opens on the contact sheet.
    const wanted = hashId();
    if (wanted != null) {
      const index = state.photos.findIndex((photo) => photo.id === wanted);
      if (index >= 0) state.index = index;
      else dropHash();
    }
    el.finder.classList.toggle('is-single', state.set.length < 2);
    el.helpText.hidden = state.set.length < 2;
    el.reel.replaceChildren(...state.photos.map(buildFrame));
    buildScale();
    buildSheet();
    paintTheme();
    measureKeys();
    if (atHome()) land();
    // The brackets start wide and close on the first photograph when its file arrives.
    layout(true);
  } catch (error) {
    // Unexpected data: fail in sight instead of leaving an empty finder on screen.
    console.warn('Gallery could not be rendered:', error);
    // Nothing is left for the keys to act on: with no photographs they do nothing. The message is in the finder.
    el.sheet.hidden = true;
    el.finder.inert = false;
    document.body.dataset.view = 'mirino';
    state.view = 'mirino';
    state.set = [];
    state.photos = [];
    el.reel.replaceChildren();
    fail(t.loadErrorTitle, t.loadErrorHint);
    return;
  }
  document.body.classList.remove('is-booting');
  if (state.view === 'mirino') {
    lock();
    // Reloaded, or brought back by the browser, on the entry of a sheet opened over a photograph: the sheet is open, as
    // that entry says, and Back closes it. (Without this the first press of Back would seem to do nothing.) Whoever is
    // there has found the way already.
    if (history.state?.sheet) {
      greeted = true;
      openSheet(undefined, true);
    } else {
      greet();
    }
  }
  // The words are measured again in their own typeface, which may arrive after the page has started.
  document.fonts?.ready.then(() => {
    measureKeys();
    layout();
  });
}

boot();
