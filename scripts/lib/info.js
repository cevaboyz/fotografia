// Reads what a person writes next to a photograph, and says what is missing. Pure: no files, no network.
//
//   titolo: Lago Nero all'alba
//   descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
//   luogo: Alta Val Brembana
//   temi: montagna, alba
//
// It is written by hand, in the box of a commit or in a small text file, so it is read with patience: capitals,
// accents, bullets, quotes and synonyms do not matter, a text can go on over several lines, and a colon inside a text
// is only a colon. (That is why this is not YAML: "titolo: Alba: il primo sole" would not be valid there.) A slip of
// the finger is put right and reported; only what cannot be guessed stops a photograph.
import { slugify } from './slug.js';

// The first name of each field is the one the messages use.
const LABELS = {
  title: ['titolo', 'title', 'nome'],
  alt: ['descrizione', 'description', 'alt', 'testo alternativo'],
  location: ['luogo', 'location', 'posto', 'dove'],
  tags: ['temi', 'tema', 'tag', 'tags', 'argomenti'],
  title_en: ['titolo inglese', 'titolo en', 'titolo in inglese', 'title en', 'english title'],
  alt_en: ['descrizione inglese', 'descrizione en', 'descrizione in inglese', 'description en', 'english description'],
  caption: ['didascalia', 'caption'],
  caption_en: ['didascalia inglese', 'didascalia en', 'didascalia in inglese', 'caption en', 'english caption'],
  featured: ['in evidenza', 'evidenza', 'featured'],
  hidden: ['nascosta', 'nascondi', 'hidden'],
  film_simulation: ['pellicola', 'simulazione pellicola', 'film'],
  taken_at: ['data', 'data di scatto', 'scattata il'],
  replaces: ['sostituisce', 'sostituisci', 'al posto di'],
};
const ALWAYS = ['title', 'alt', 'location', 'tags'];
const NAME = Object.fromEntries(Object.entries(LABELS).map(([field, names]) => [field, names[0]]));

const normalize = (label) =>
  label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
const FIELD_OF = new Map(Object.entries(LABELS).flatMap(([field, names]) => names.map((name) => [normalize(name), field])));
const lines = (text) =>
  String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n');

/** How many letters to change, add or take away to turn one word into another. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** The known word that was meant, if one is only a slip of the finger away. Short words must be exact. */
function nearest(word, known) {
  let best;
  for (const candidate of known) {
    const allowed = candidate.length < 5 ? 0 : candidate.length < 8 ? 1 : 2;
    const far = distance(word, candidate);
    if (far <= allowed && (!best || far < best.far)) best = { candidate, far };
  }
  return best?.candidate;
}

// Signatures that tools add at the end of a commit message are not part of what the person wrote.
const TRAILER = /^(co-authored-by|signed-off-by|reviewed-by|claude-session)\s*:/i;
const LABEL_LINE = /^\s*(?:[-*•]\s+)?\**\s*(\p{L}[\p{L} _-]{1,30}?)\s*\**\s*[:=]\s*\**\s*(.*)$/u;
const unquote = (value) =>
  value
    .trim()
    .replace(/^(["'“«])(.*)(["'”»])$/u, '$2')
    .trim();

/** Splits a text into the fields it names. Returns { raw, slips }. */
export function readFields(text) {
  const raw = {};
  const slips = [];
  let open = null; // the field that a line without a label goes on with
  for (const line of lines(text)) {
    if (/^\s*#/.test(line) || TRAILER.test(line.trim())) continue;
    const match = LABEL_LINE.exec(line);
    const label = match ? normalize(match[1]) : '';
    const exact = FIELD_OF.get(label);
    const field = exact ?? (label ? FIELD_OF.get(nearest(label, FIELD_OF.keys())) : undefined);
    if (field) {
      if (!exact) slips.push({ written: match[1].trim(), meant: NAME[field] });
      open = field;
      raw[field] = match[2].trim();
    } else if (!line.trim()) {
      // An empty line ends a text, unless the text has not begun yet ("descrizione:" and then the words below it).
      if (open && raw[open]) open = null;
    } else if (open) raw[open] = `${raw[open]} ${line.trim()}`.trim();
  }
  for (const field of Object.keys(raw)) raw[field] = unquote(raw[field]);
  return { raw, slips };
}

const bare = (name) => name.replace(/\.[^.]+$/, '');

/**
 * The part of a text that is about one photograph. A line with nothing but the name of a file opens the part of that
 * file. Returns { text }, or { text: '', ambiguous: true } when it does not say which photograph it is about.
 */
export function partFor(text, fileName, allNames) {
  if (allNames.length < 2) {
    // Alone, a photograph needs no name; if it is there, it is only a heading.
    return {
      text: lines(text)
        .filter((line) => !isHeading(line, [fileName]))
        .join('\n'),
    };
  }
  const parts = new Map([['', []]]);
  let current = '';
  for (const line of lines(text)) {
    const head = isHeading(line, allNames);
    if (head) {
      current = head;
      if (!parts.has(head)) parts.set(head, []);
    } else parts.get(current).push(line);
  }
  if (parts.has(fileName)) return { text: parts.get(fileName).join('\n') };
  // One text for several photographs: nobody can tell whose title it is.
  const ambiguous = Object.keys(readFields(parts.get('').join('\n')).raw).length > 0;
  return ambiguous ? { text: '', ambiguous } : { text: '' };
}

function isHeading(line, names) {
  const written = line.replace(/^[\s#*>-]+|[\s:*]+$/g, '').toLowerCase();
  return written && names.find((name) => written === name.toLowerCase() || written === bare(name).toLowerCase());
}

const YES = /^(si|yes|true|vero|x|1)$/;
const NO = /^(no|false|falso|0|)$/;

/** "12/10/2026 07:41" or "2026-10-12 07:41" -> "2026-10-12T07:41:00"; null when it is not a date. */
export function readDate(value) {
  const time = String.raw`(?:[ T,]+(?:ore\s+)?(\d{1,2})[:.](\d{2})(?::(\d{2}))?)?`;
  const iso = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})${time}$`).exec(value.trim());
  const italian = new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})${time}$`).exec(value.trim());
  if (!iso && !italian) return null;
  const [year, month, day] = iso ? [iso[1], iso[2], iso[3]] : [italian[3], italian[2], italian[1]];
  const [hour, minute, second] = (iso ?? italian).slice(4, 7).map((part) => Number(part ?? 0));
  if (hour > 23 || minute > 59 || second > 59) return null;
  const at = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), hour, minute, second));
  // A day that does not exist (31/02) rolls over to another one: it is not the one that was written.
  if (at.getUTCMonth() !== Number(month) - 1 || at.getUTCDate() !== Number(day)) return null;
  return at.toISOString().slice(0, 19);
}

/** The themes of a line, as slugs. Known ones are recognised also when misspelt. */
function readTags(value, known, notes) {
  const found = [];
  const add = (tag) => tag && !found.includes(tag) && found.push(tag);
  for (const word of value.split(/[,;#]/)) {
    const tag = slugify(word);
    if (!tag || !known.length || known.includes(tag)) add(tag);
    // "montagna e nebbia" without the comma, but not "bianco e nero", which is known as it is.
    else if (tag.split('-e-').every((part) => known.includes(part))) tag.split('-e-').forEach(add);
    else {
      const meant = nearest(tag, known);
      if (meant) notes.push(`ho letto il tema «${word.trim()}» come «${meant.replaceAll('-', ' ')}», che c'è già`);
      else notes.push(`«${word.trim()}» è un tema nuovo: comparirà tra i filtri dei provini`);
      add(meant ?? tag);
    }
  }
  return found;
}

/**
 * Turns what was written about one photograph into the fields of its sidecar file.
 * texts: one text or several, the last one being the one that counts when two of them name the same field.
 * subject: the title of the commit, taken for the title of the photograph when the texts give none.
 * Returns { info, problems, notes, raw }: with problems the photograph waits, notes do not stop it.
 */
export function readInfo(texts, { subject = '', knownTags = [] } = {}) {
  const raw = {};
  const notes = [];
  const problems = [];
  for (const { raw: found, slips } of [texts].flat().map(readFields)) {
    for (const [field, value] of Object.entries(found)) if (value) raw[field] = value;
    notes.push(...slips.map(({ written, meant }) => `ho letto «${written}» come «${meant}»`));
  }

  // What GitHub writes by itself in the title of a commit is not a title.
  const own = subject.trim();
  if (!raw.title && own && !/^(add files via upload|(create|update|delete|rename|merge|upload)\b)/i.test(own) && !LABEL_LINE.test(own)) {
    raw.title = unquote(own);
  }

  const info = {
    title: { it: raw.title ?? '', en: raw.title_en ?? '' },
    alt: { it: raw.alt ?? '', en: raw.alt_en ?? '' },
    caption: { it: raw.caption ?? '', en: raw.caption_en ?? '' },
    location: raw.location ?? '',
    tags: readTags(raw.tags ?? '', knownTags, notes),
    featured: false,
    hidden: false,
  };
  // A photograph that takes the place of another finds its texts there already.
  if (!info.title.it && !raw.replaces) problems.push('manca il titolo');
  if (!info.alt.it && !raw.replaces) {
    problems.push('manca la descrizione (una frase che dice cosa si vede, per chi non può vedere la foto)');
  }
  if (info.title.it.length > 80) problems.push(`il titolo è di ${info.title.it.length} caratteri, il massimo è 80`);
  if (info.alt.it.length > 300) problems.push(`la descrizione è di ${info.alt.it.length} caratteri, il massimo è 300`);

  for (const flag of ['featured', 'hidden']) {
    const value = normalize(raw[flag] ?? '');
    if (YES.test(value)) info[flag] = true;
    else if (!NO.test(value)) problems.push(`«${NAME[flag]}» può essere sì o no, non «${raw[flag]}»`);
  }
  if (raw.taken_at) {
    info.taken_at = readDate(raw.taken_at);
    if (!info.taken_at) problems.push(`non capisco la data «${raw.taken_at}»: scrivila così, 12/10/2026 oppure 12/10/2026 07:41`);
  }
  if (raw.film_simulation) info.film_simulation = raw.film_simulation;
  if (raw.replaces) info.replaces = slugify(raw.replaces);
  return { info, problems, notes, raw };
}

/** The lines to fill in, with what was already written in its place. */
export function template(raw = {}) {
  const others = Object.keys(LABELS).filter((field) => raw[field] && !ALWAYS.includes(field));
  return `${[...ALWAYS, ...others].map((field) => `${NAME[field]}: ${raw[field] ?? ''}`.trimEnd()).join('\n')}\n`;
}
