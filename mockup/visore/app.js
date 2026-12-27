// Mockup "Visore": the gallery as the viewfinder of a camera.
//
// This is a design mockup, not production code. It keeps the production rules that shape the design
// (the manifest is untrusted data, no HTML strings, no inline styles, the same Content-Security-Policy)
// and leaves out what a mockup does not need: tests, deep links, the English page.

// Where the photographs come from. A local "kit" folder wins when it exists (offline preview);
// otherwise the page reads the live manifest and images of the gallery, which are public.
const SOURCES = ['kit/', 'https://cevaboyz.github.io/fotografia/'];

const MONTHS = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
];
const DAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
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
  readout: $('[data-readout]'),
  countNow: $('[data-count-now]'),
  countTotal: $('[data-count-total]'),
  chip: $('[data-filter-clear]'),
  live: $('[data-live]'),
  ambient: $$('[data-ambient]'),
  panel: $('[data-panel]'),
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
  clean: false, // only the photograph, no instrument
  panel: false,
  scrubbing: false,
  scrubIndex: 0,
  ambientSide: 0,
};

const current = () => state.set[state.index];

// ---------------------------------------------------------------- data

function mediaUrl(base, src) {
  try {
    const url = new URL(String(src), base);
    return url.origin === base.origin ? url.href : '';
  } catch {
    return '';
  }
}

function cleanPhoto(raw, base) {
  if (!raw || typeof raw.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(raw.id)) return null;
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (!(width > 0 && height > 0)) return null;
  const text = (value) => (typeof value === 'string' ? value : '');
  const pick = (list) =>
    (Array.isArray(list) ? list : [])
      .map((source) => ({ w: Number(source?.w), url: mediaUrl(base, source?.src) }))
      .filter((source) => source.w > 0 && source.url)
      .sort((a, b) => a.w - b.w);
  const webp = pick(raw.sources?.webp);
  if (!webp.length) return null;
  const exif = raw.exif && typeof raw.exif === 'object' ? raw.exif : {};
  const lqip = text(raw.lqip);
  return {
    id: raw.id,
    title: text(raw.title?.it) || raw.id,
    alt: text(raw.alt?.it),
    width,
    height,
    ratio: width / height,
    lqip: /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(lqip) ? lqip : '',
    webp,
    avif: pick(raw.sources?.avif),
    exif: Object.fromEntries(['camera', 'lens', 'focal', 'focal35', 'aperture', 'shutter', 'iso'].map((key) => [key, text(exif[key])])),
    location: text(raw.location),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag) => typeof tag === 'string') : [],
    takenAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text(raw.takenAt)) ? raw.takenAt : '',
  };
}

async function loadManifest() {
  for (const source of SOURCES) {
    const base = new URL(source, location.href);
    try {
      const response = await fetch(new URL('manifest.json', base), { credentials: 'omit' });
      if (!response.ok) continue;
      const data = await response.json();
      const photos = (Array.isArray(data?.photos) ? data.photos : []).map((raw) => cleanPhoto(raw, base)).filter(Boolean);
      if (photos.length) return photos;
    } catch {
      // Try the next source.
    }
  }
  throw new Error('No manifest could be loaded');
}

// The camera writes local time without a zone: read the digits as they are, never through Date parsing.
function dateParts(takenAt) {
  if (!takenAt) return null;
  const [year, month, day] = takenAt.slice(0, 10).split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, weekday, time: takenAt.slice(11, 16) };
}

function shortDate(takenAt) {
  const d = dateParts(takenAt);
  return d ? `${d.day} ${MONTHS[d.month - 1]} ${d.year}` : '';
}

function longDate(takenAt) {
  const d = dateParts(takenAt);
  return d ? `${DAYS[d.weekday]} ${d.day} ${MONTHS[d.month - 1]} ${d.year}, ore ${d.time}` : '';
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
  if (photo.lqip) box.style.backgroundImage = `url("${photo.lqip}")`;
  const picture = node('picture');
  const img = node('img');
  img.alt = photo.alt || photo.title;
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('load', () => {
    frame.classList.add('is-loaded');
    if (current() === photo) focus();
  });
  picture.append(img);
  box.append(picture);
  stage.append(box);
  frame.append(stage);
  Object.assign(photo, { frame, stage, box, picture, img, shown: { w: 0, h: 0 }, sourced: false });
  return frame;
}

function setSources(photo) {
  // Two device pixels per CSS pixel are enough: beyond that the eye gains nothing and a phone pays in data.
  const ratio = devicePixelRatio || 1;
  const longEdge = Math.max(photo.shown.w, photo.shown.h);
  const cssWidth = photo.ratio >= 1 ? longEdge : longEdge * photo.ratio;
  const sizes = `${Math.max(1, Math.round((cssWidth * Math.min(ratio, 2)) / ratio))}px`;
  if (photo.sourced) {
    for (const source of photo.picture.querySelectorAll('source')) source.sizes = sizes;
    photo.img.sizes = sizes;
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
  photo.img.src = photo.webp[Math.min(1, photo.webp.length - 1)].url;
}

// Load the frame in view and its neighbours, so that the next one is already there when the visitor moves.
function loadAround(index) {
  for (let i = index - 1; i <= index + 2; i += 1) if (state.set[i]) setSources(state.set[i]);
}

function layout() {
  const portraitScreen = innerHeight > innerWidth;
  for (const photo of state.set) {
    const stageWidth = photo.stage.clientWidth;
    const stageHeight = photo.stage.clientHeight;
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
  state.frameHeight = el.reel.clientHeight || 1;
  el.reel.scrollTo({ top: state.index * state.frameHeight, behavior: 'instant' });
  loadAround(state.index);
  placeBrackets(current(), REST);
  sideRoom();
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

// On wide screens the title stands beside a portrait photograph: tell the stylesheet how much room there is.
function sideRoom() {
  const photo = current();
  if (!photo) return;
  const rect = rectOf(photo);
  el.hud.style.setProperty('--side', `${Math.max(160, Math.floor(rect.x - 64))}px`);
}

// ---------------------------------------------------------------- focus: the one orchestrated moment

let lockTimer = 0;

function focus() {
  const photo = current();
  if (!photo) return;
  // Only the frame under the finder is ever in focus.
  for (const other of state.set) if (other !== photo) other.frame.classList.remove('is-sharp');
  if (!photo.frame.classList.contains('is-loaded')) {
    // Still hunting: the file is not here yet, the blurred preview stays.
    el.brackets.classList.remove('is-locked');
    el.brackets.classList.add('is-seeking');
    placeBrackets(photo, seekMargin());
    return;
  }
  photo.frame.classList.add('is-sharp');
  el.brackets.classList.remove('is-seeking', 'is-locked');
  placeBrackets(photo, REST);
  // Restart the confirmation blink even when two frames lock in quick succession.
  void el.brackets.offsetWidth;
  el.brackets.classList.add('is-locked');
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => el.brackets.classList.remove('is-locked'), 900);
}

function seek() {
  clearTimeout(lockTimer);
  el.brackets.classList.remove('is-locked');
  el.brackets.classList.add('is-seeking');
  placeBrackets(current(), seekMargin());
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
  el.title.dataset.fit = photo.title.length > 26 ? 's' : photo.title.length > 19 ? 'm' : 'l';
  roll(el.meta, [photo.location, shortDate(photo.takenAt)].filter(Boolean).join(', ') || 'senza luogo né data');

  const hasData = READ_KEYS.some((key) => photo.exif[key]);
  el.readout.classList.toggle('is-empty', !hasData);
  for (const key of READ_KEYS) {
    const slot = $(`[data-read="${key}"]`, el.readout);
    const value = hasData ? readValue(photo, key) : key === 'focal' ? 'senza dati di scatto' : '';
    slot.hidden = !value;
    roll(slot, value);
  }

  roll(el.countNow, pad(state.index + 1));
  el.countTotal.textContent = pad(total);
  el.mark.style.top = `${total > 1 ? (state.index / (total - 1)) * 100 : 50}%`;
  el.scale.setAttribute('aria-valuenow', String(state.index + 1));
  el.scale.setAttribute('aria-valuetext', `Fotografia ${state.index + 1} di ${total}: ${photo.title}`);
  el.live.textContent = `Fotografia ${state.index + 1} di ${total}: ${photo.title}`;
  el.hud.dataset.shape = photo.ratio < 1 ? 'tall' : 'wide';

  ambient(photo);
  sideRoom();
  if (state.panel) fillPanel(photo);
}

function ambient(photo) {
  if (!photo.lqip) return;
  state.ambientSide ^= 1;
  const show = el.ambient[state.ambientSide];
  const hide = el.ambient[state.ambientSide ^ 1];
  show.style.backgroundImage = `url("${photo.lqip}")`;
  show.classList.add('is-on');
  hide.classList.remove('is-on');
}

// ---------------------------------------------------------------- moving through the series

let settleTimer = 0;

function select(index) {
  if (index === state.index) return;
  state.index = index;
  el.finder.classList.add('has-moved');
  renderHud();
  loadAround(index);
  seek();
}

function settle() {
  focus();
}

function onScroll() {
  // Under the contact sheet the finder only follows what the sheet decides.
  if (state.scrubbing || !el.sheet.hidden) return;
  const position = el.reel.scrollTop / state.frameHeight;
  const nearest = clamp(Math.round(position), 0, state.set.length - 1);
  // A little hysteresis, so that a finger resting halfway does not flicker between two frames.
  if (nearest !== state.index && Math.abs(position - state.index) > 0.56) select(nearest);
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, 120);
}

function go(index) {
  const target = clamp(index, 0, state.set.length - 1);
  if (target === state.index) return;
  // A far jump is a cut, not a ride: sliding past dozens of frames would load every one of them for nothing.
  if (reduced.matches || Math.abs(target - state.index) > 2) {
    jump(target);
    return;
  }
  el.reel.scrollTo({ top: target * state.frameHeight, behavior: 'smooth' });
}

function jump(index) {
  const target = clamp(index, 0, state.set.length - 1);
  el.reel.scrollTo({ top: target * state.frameHeight, behavior: 'instant' });
  if (target !== state.index) select(target);
  else renderHud();
  focus();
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
  el.mark.style.top = `${state.set.length > 1 ? (index / (state.set.length - 1)) * 100 : 50}%`;
  placeBrackets(photo, seekMargin());
}

function startScrub(index) {
  state.scrubbing = true;
  el.finder.classList.add('is-scrubbing', 'has-moved');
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
    if (event.button) return;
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

// ---------------------------------------------------------------- only the photograph

function setClean(on) {
  state.clean = on;
  el.finder.classList.toggle('is-clean', on);
  if (on && state.panel) setPanel(false);
  layout();
}

// ---------------------------------------------------------------- shooting data panel

function setPanel(on) {
  state.panel = on;
  el.panel.hidden = !on;
  el.finder.classList.toggle('has-panel', on);
  for (const button of $$('[data-toggle-panel][aria-controls]')) button.setAttribute('aria-expanded', String(on));
  if (on) fillPanel(current());
  // On a phone the panel takes the lower part of the screen and the photograph moves up to stay whole.
  const stacked = on && getComputedStyle(el.panel).borderTopWidth !== '0px';
  if (stacked) el.finder.style.setProperty('--foot', `${el.panel.offsetHeight + 12}px`);
  else el.finder.style.removeProperty('--foot');
  layout();
}

function fillPanel(photo) {
  if (!photo) return;
  $('[data-p-file]', el.panel).textContent = `~/fotografia/${photo.id}`;
  $('[data-p-title]', el.panel).textContent = photo.title;
  $('[data-p-where]', el.panel).textContent = [photo.location, longDate(photo.takenAt)].filter(Boolean).join(', ') || 'senza luogo né data';

  const grid = $('[data-p-grid]', el.panel);
  const cells = [
    ['focale', photo.exif.focal],
    ['diaframma', photo.exif.aperture],
    ['tempo', photo.exif.shutter],
    ['ISO', photo.exif.iso.replace(/^ISO\s*/, '')],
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
  const same = photo.exif.focal35 && photo.exif.focal35 !== photo.exif.focal ? `${photo.exif.focal35} su pieno formato` : '';
  $('[data-p-gear]', el.panel).textContent = [gear, same].filter(Boolean).join('. ') || 'Per questa fotografia non ci sono dati di scatto.';

  drawOptics(photo);
  drawHistogram(photo);

  $('[data-p-tags]', el.panel).replaceChildren(
    ...photo.tags.map((tag) => {
      const item = node('li');
      const button = node('button', 'key', tag);
      button.type = 'button';
      button.setAttribute('aria-label', `Apri i provini sul tema ${tag}`);
      button.addEventListener('click', () => openSheet(tag));
      item.append(button);
      return item;
    }),
  );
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
    captionOf($('[data-field-text]', field), `${Math.round((angle * 180) / Math.PI)}°`, 'angolo di campo');
  }
  if (stop > 0) {
    // The opening is as wide as the focal length divided by the f-number: drawn here against f/1.
    $('[data-iris-hole]', iris).setAttribute('r', (25 / stop).toFixed(2));
    captionOf($('[data-iris-text]', iris), photo.exif.aperture, 'apertura del diaframma');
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

// On a phone the panel sits under the photograph: when its height changes, the photograph has to make room again.
function refitPanel() {
  if (!el.finder.style.getPropertyValue('--foot')) return;
  el.finder.style.setProperty('--foot', `${el.panel.offsetHeight + 12}px`);
  layout();
}

async function drawHistogram(photo) {
  const figure = $('[data-p-histo]', el.panel);
  let bins = histograms.get(photo.id);
  if (!bins) {
    try {
      bins = await measure(photo.webp[0].url);
      histograms.set(photo.id, bins);
    } catch {
      // The pixels cannot be read here: better no histogram than a wrong one.
      if (current() === photo && !figure.hidden) {
        figure.hidden = true;
        refitPanel();
      }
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
  const step = width / bins.length;
  bins.forEach((count, i) => {
    const bar = Math.min(1, count / top) * (height - 2);
    context.fillRect(Math.round(i * step), height - bar, Math.ceil(step) - 1, bar);
  });
  if (figure.hidden) {
    figure.hidden = false;
    refitPanel();
  }
}

// ---------------------------------------------------------------- contact sheet

function buildSheet() {
  const places = new Set(state.photos.map((photo) => photo.location).filter(Boolean));
  const dates = state.photos
    .map((photo) => photo.takenAt)
    .filter(Boolean)
    .sort();
  const span = dates.length ? `, dal ${shortDate(dates[0])} al ${shortDate(dates.at(-1))}` : '';
  el.stats.textContent = `${state.photos.length} fotogrammi in ${places.size} luoghi${span}. Tocca un fotogramma per guardarlo nel mirino.`;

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
    tagButton('', 'tutte', state.photos.length),
    ...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => tagButton(tag, tag, count)),
  );

  el.strip.replaceChildren(
    ...state.photos.map((photo, i) => {
      const cell = node('li', 'cell');
      cell.style.setProperty('--ar', String(photo.ratio));
      const button = node('button');
      button.type = 'button';
      button.setAttribute('aria-label', `${photo.title}: guarda nel mirino`);
      const thumb = node('img');
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.decoding = 'async';
      thumb.width = photo.width;
      thumb.height = photo.height;
      if (photo.lqip) thumb.style.backgroundImage = `url("${photo.lqip}")`;
      thumb.src = photo.webp[0].url;
      button.append(thumb, node('span', 'cell__n', pad(i + 1)));
      button.addEventListener('click', () => pickFromSheet(photo));
      cell.append(button);
      Object.assign(photo, { cell, thumb });
      return cell;
    }),
  );
}

function setFilter(tag) {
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
  el.chip.hidden = !tag;
  el.chip.textContent = tag;
  el.chip.setAttribute('aria-label', `Togli il filtro ${tag}`);
  buildScale();
  markCell();
  // Frames have left or joined the reel: bring it back onto the photograph in view before anything else reads it.
  layout();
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
function swapView(update, from, to, after) {
  if (!document.startViewTransition || reduced.matches) {
    update();
    after?.();
    return;
  }
  from.style.viewTransitionName = 'shot';
  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    update();
    to.style.viewTransitionName = 'shot';
  });
  transition.finished.finally(() => {
    to.style.viewTransitionName = '';
    after?.();
  });
}

function openSheet(tag) {
  if (typeof tag === 'string' && tag !== state.filter) setFilter(tag);
  if (state.clean) setClean(false);
  const photo = current();
  markCell();
  swapView(
    () => {
      el.sheet.hidden = false;
      el.sheet.classList.add('is-opening');
      el.finder.inert = true;
      document.body.dataset.view = 'provini';
      photo.cell.scrollIntoView({ block: 'center' });
      // Keyboard and screen readers land on the frame the visitor came from.
      $('button', photo.cell).focus({ preventScroll: true });
    },
    photo.box,
    photo.thumb,
    () => setTimeout(() => el.sheet.classList.remove('is-opening'), 700),
  );
}

function closeSheet(photo = current()) {
  swapView(
    () => {
      el.sheet.hidden = true;
      el.finder.inert = false;
      document.body.dataset.view = 'mirino';
      state.index = Math.max(0, state.set.indexOf(photo));
      layout();
      renderHud();
      // The photograph arrives already sharp when its file is here: the visitor has just chosen it.
      for (const item of state.set) item.frame.classList.toggle('is-sharp', item === photo && item.frame.classList.contains('is-loaded'));
      el.reel.focus({ preventScroll: true });
    },
    photo.thumb,
    photo.box,
    focus,
  );
}

function pickFromSheet(photo) {
  // A frame outside the theme in use: the choice of the visitor wins and the theme is dropped.
  if (!state.set.includes(photo)) setFilter('');
  closeSheet(photo);
}

// ---------------------------------------------------------------- input

function bind() {
  el.reel.addEventListener('scroll', onScroll, { passive: true });

  // A mouse wheel moves a few lines at a time and would never get past half a frame: one notch, one frame.
  let wheelSum = 0;
  let wheelLock = 0;
  el.reel.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const now = performance.now();
      if (now < wheelLock) return;
      wheelSum += event.deltaY;
      if (Math.abs(wheelSum) < 40) return;
      go(state.index + Math.sign(wheelSum));
      wheelSum = 0;
      wheelLock = now + 650;
    },
    { passive: false },
  );

  el.reel.addEventListener('click', (event) => {
    if (event.target.closest('.photo')) setClean(!state.clean);
  });

  for (const button of $$('[data-toggle-panel]')) button.addEventListener('click', () => setPanel(!state.panel));
  $('[data-toggle-clean]').addEventListener('click', () => setClean(true));
  $('[data-open-sheet]').addEventListener('click', () => openSheet());
  $('[data-close-sheet]').addEventListener('click', () => closeSheet());
  el.chip.addEventListener('click', () => {
    setFilter('');
    focus();
  });
  el.theme.addEventListener('click', () => {
    const light = document.documentElement.classList.toggle('light');
    el.theme.textContent = light ? 'camera oscura' : 'tavolo luminoso';
  });

  bindScale();

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const onControl = event.target.closest?.('button, a, input');
    if (!el.sheet.hidden) {
      if (event.key === 'Escape') closeSheet();
      return;
    }
    const actions = {
      ArrowDown: () => go(state.index + 1),
      ArrowRight: () => go(state.index + 1),
      PageDown: () => go(state.index + 1),
      ArrowUp: () => go(state.index - 1),
      ArrowLeft: () => go(state.index - 1),
      PageUp: () => go(state.index - 1),
      Home: () => go(0),
      End: () => go(state.set.length - 1),
      p: () => openSheet(),
      d: () => setPanel(!state.panel),
      f: () => setClean(!state.clean),
      Escape: () => (state.panel ? setPanel(false) : state.clean ? setClean(false) : null),
    };
    if (event.key === ' ' && !onControl) actions.ArrowDown();
    else if (actions[event.key]) actions[event.key]();
    else return;
    event.preventDefault();
  });

  let resizeFrame = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (state.panel) setPanel(true);
      else layout();
    });
  });
}

// ---------------------------------------------------------------- start

async function boot() {
  bind();
  try {
    state.photos = await loadManifest();
  } catch {
    document.body.classList.remove('is-booting');
    roll(el.title, 'Non riesco a caricare le fotografie');
    roll(el.meta, 'Controlla la connessione e ricarica la pagina.');
    return;
  }
  state.set = state.photos;
  el.reel.replaceChildren(...state.photos.map(buildFrame));
  buildScale();
  buildSheet();
  layout();
  renderHud();
  // The brackets start wide and close on the first photograph while its file arrives.
  seek();
  document.body.classList.remove('is-booting');
  focus();
}

boot();
