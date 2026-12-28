// Reads what a person writes next to a photograph, and says what is missing. Pure: no files, no network.
//
//   titolo: Lago Nero all'alba
//   descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
//   luogo: Alta Val Brembana
//   temi: montagna, alba
//
// It is written by hand, in the box of a commit or in a small text file, so it is read with patience: capitals,
// accents, bullets, quotes, synonyms and slips of the finger do not matter, and a colon inside a text is only a colon.
// (That is why this is not YAML: "titolo: Alba: il primo sole" would not be valid there.)
// But what goes on from here is public, and stays so. A line without a clear place is never guessed, nor dropped in
// silence: the photograph waits and the person is asked, with the guess, if there is one, ready to be confirmed.
import { slugify } from './slug.js';

// The first name of each field is the one the messages use.
const LABELS = {
  title: ['titolo', 'title'],
  alt: ['descrizione', 'description', 'alt', 'testo alternativo'],
  location: ['luogo', 'località', 'location', 'posto', 'zona', 'dove', 'where', 'place'],
  tags: ['temi', 'tema', 'themes', 'theme', 'tag', 'tags', 'hashtag', 'argomenti', 'categorie', 'categoria'],
  title_en: ['titolo inglese', 'titolo en', 'titolo in inglese', 'title en', 'english title'],
  alt_en: ['descrizione inglese', 'descrizione en', 'descrizione in inglese', 'description en', 'english description'],
  caption: ['didascalia', 'caption'],
  caption_en: ['didascalia inglese', 'didascalia en', 'didascalia in inglese', 'caption en', 'english caption'],
  featured: ['in evidenza', 'evidenza', 'featured'],
  hidden: ['nascosta', 'nascondi', 'hidden'],
  film_simulation: ['pellicola', 'simulazione pellicola', 'film'],
  taken_at: ['data', 'data di scatto', 'data scatto', 'scattata il', 'date'],
  replaces: ['sostituisce', 'sostituisci', 'al posto di'],
};
const ALWAYS = ['title', 'alt', 'location', 'tags'];
const NAME = Object.fromEntries(Object.entries(LABELS).map(([field, names]) => [field, names[0]]));
/** The texts that can go on over several lines. A line under any other field has no clear place. */
const LONG = new Set(['alt', 'alt_en', 'caption', 'caption_en']);

const normalize = (label) =>
  label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_()[\]'’-]+/g, ' ')
    .trim();
const FIELD_OF = new Map(Object.entries(LABELS).flatMap(([field, names]) => names.map((name) => [normalize(name), field])));
const lines = (text) =>
  String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n');
const short = (text) => (text.length > 70 ? `${text.slice(0, 69)}…` : text);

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
// Something that is not a letter (a bullet, a number, an emoji), a name, a mark, the rest. The mark is a colon (also the
// wide one of a Chinese keyboard), an equals sign, or a dash between spaces.
const LABEL_LINE = /^[^\p{L}#]*(\p{L}[\p{L}\p{M}'’()[\] _-]{0,40}?)[\s*_]*(?:([:：=])|\s[-–—]\s)\s*\**\s*(.*)$/u;
// These are not words that a sentence begins with: a line that does so has lost its colon.
const NO_COLON =
  /^[^\p{L}#]*((?:titolo|descrizione|luogo|temi|didascalia|pellicola|sostituisce|in evidenza|nascosta)(?: \(?inglese\)?)?)\s+(\S.*)$/iu;
// Four lines pasted in a box that holds only one.
const NEXT_LABEL = /\s+(?=(?:titolo|descrizione|luogo|temi|didascalia)(?: \(?inglese\)?)?\s*:)/giu;
const HASHTAGS = /^(?:#[\p{L}\p{M}\p{N}_-]+[\s,;]*)+$/u;

/**
 * The name a line begins with: { field, value } when it is one of ours (and { slip } when it was misspelt),
 * { written } when it has the shape of a name but is not one of ours, null for a line of text.
 */
function labelOf(line) {
  const match = LABEL_LINE.exec(line);
  if (!match) return null;
  const [, written, colon, value] = match;
  const name = normalize(written);
  const field = FIELD_OF.get(name);
  if (field) return { field, value };
  // "Alba - il primo sole" is a text, and so is a sentence that only later has a colon in it.
  if (!colon || name.split(' ').length > 3) return null;
  const meant = nearest(name, FIELD_OF.keys());
  return meant ? { field: FIELD_OF.get(meant), value, slip: written.trim() } : { written: written.trim() };
}

/** Quotes around the whole text go away; quotes inside it stay. */
function unquote(value) {
  const text = value.trim();
  const inner = /^["'“«](.*)["'”»]$/u.exec(text)?.[1];
  return inner === undefined || /["“”«»]|'\s|\s'/u.test(inner) ? text : inner.trim();
}

/**
 * Splits a text into the fields it names. Returns
 *   raw      what is written beside each name
 *   slips    names that were misspelt, and what they were taken for
 *   strays   lines without a clear place, each with the reason: { line, why, guessed: [the fields it was put under] }
 *   guesses  where those lines were probably meant to go; only to be shown, never to be used
 *   asides   what comes before the first name, if anything does
 */
export function readFields(text) {
  const raw = {};
  const slips = [];
  const strays = [];
  const guesses = {};
  const asides = [];
  const twice = {};
  let begun = false;
  let open = null; // the field that a line without a name goes on with
  let below = false; // its text is under the name, not beside it
  const stray = (line, why, guess) => {
    strays.push({ line, why, guessed: Object.keys(guess ?? {}) });
    for (const [field, value] of Object.entries(guess ?? {})) if (value) guesses[field] ??= value;
    open = null;
  };

  for (const line of lines(text)) {
    const words = line.trim();
    if (!words) {
      // An empty line ends a text, unless the text has not begun yet ("descrizione:" and then the words below it).
      if (open && raw[open]) open = null;
      continue;
    }
    if (TRAILER.test(words)) continue;
    // "#montagna #lago" under "temi:" are themes. Any other line that begins with # is a note for oneself.
    if (words.startsWith('#') && !(open === 'tags' && below && HASHTAGS.test(words))) continue;

    const label = labelOf(line);
    if (label?.field) {
      begun = true;
      const { field, value } = label;
      const apart = words.replace(NEXT_LABEL, '\n');
      if (apart.includes('\n') && !/^["“«]/u.test(value)) {
        stray(words, `ci sono più voci sulla stessa riga: «${short(words)}»`, readFields(apart).raw);
      } else if (raw[field] && value && value !== raw[field]) {
        twice[field] ??= words;
        open = null;
      } else {
        if (label.slip) slips.push({ written: label.slip, meant: NAME[field] });
        open = raw[field] ? null : field;
        below = !value;
        raw[field] ||= value;
      }
      continue;
    }

    const lost = NO_COLON.exec(words);
    const goesOn = open && !label && !lost && (!raw[open] || LONG.has(open) || (open === 'tags' && (below || /,$/.test(raw.tags))));
    if (goesOn) {
      const more = words.replace(/^[-*•]\s+/, '');
      raw[open] = raw[open] ? `${raw[open]}${open === 'tags' ? ', ' : ' '}${more}` : more;
    } else if (label) {
      begun = true;
      stray(words, `non conosco la voce «${label.written}»: «${short(words)}»`);
    } else if (lost) {
      begun = true;
      stray(words, `mancano i due punti dopo «${lost[1]}»: «${short(words)}»`, { [FIELD_OF.get(normalize(lost[1]))]: lost[2] });
    } else if (begun) stray(words, `non capisco a quale voce appartiene la riga «${short(words)}»`);
    else asides.push(words);
  }

  for (const [field, line] of Object.entries(twice)) {
    const other = labelOf(line).value;
    strays.unshift({ line, why: `la voce «${NAME[field]}» c'è due volte: «${short(raw[field])}» e «${short(other)}»`, guessed: [] });
    guesses[field] = raw[field];
    delete raw[field];
  }
  for (const field of Object.keys(raw)) raw[field] = unquote(raw[field]);
  // The two boxes of the page filled as they come: the title in one, and in the other a sentence without its name.
  if (!begun && asides.length) guesses.alt = asides.join(' ');
  return { raw, slips, strays, guesses, asides };
}

const bare = (name) => name.replace(/\.[^.]+$/, '');
const fold = (name) => name.normalize('NFC').toLowerCase();
const PHOTO_NAME = /[^\s"'“”«»()[\]:,;]+\.(?:jpe?g|png|tiff?|webp|hei[cf]|raf|dng)\b/i;
const tidy = (line) => line.replace(/^[\s#*>•–-]+|[\s:*]+$/g, '');

/** The photograph a line opens the part of: { name }, { name: null, written } for one that did not arrive, or null. */
function headingOf(line, names) {
  const written = [line.trim(), tidy(line)].map(fold);
  const exact = names.find((name) => written.includes(fold(name)) || written.includes(fold(bare(name))));
  if (exact) return { name: exact };
  // "descrizione: la stessa vista di DSCF1234.jpg" is a text, and "# come DSCF1234.jpg" is a note.
  if (line.trim().startsWith('#') || labelOf(line)?.field) return null;
  const [inside] = names.filter((name) => fold(line).includes(fold(name))).sort((a, b) => b.length - a.length);
  if (inside) return { name: inside };
  const [found] = PHOTO_NAME.exec(line) ?? [];
  if (!found) return null;
  const other = tidy(line).endsWith(found) ? tidy(line) : found; // a name can have spaces in it
  // .jpg written for .jpeg
  const twins = names.filter((name) => fold(bare(name)) === fold(bare(other)));
  return { name: twins.length === 1 ? twins[0] : null, written: other };
}

/**
 * What a text says about one photograph. A line with the name of a file opens the part of that file.
 *   names  the photographs that the text can be about
 *   named  true when the text did not come with this photograph: only a part under its name counts
 * Returns { texts, doubt, guess, notes }: the texts that are surely about it, from the weakest; when there is none, the
 * reason in plain words, and the lines that were probably meant for it.
 */
export function partFor(text, fileName, names, { named = false } = {}) {
  // Alone, a photograph needs no name.
  const parts = [{ name: names.length === 1 && !named ? names[0] : null, lines: [] }];
  for (const line of lines(text)) {
    const head = headingOf(line, names);
    if (head) parts.push({ ...head, lines: [] });
    else parts.at(-1).lines.push(line);
  }
  for (const part of parts) {
    part.text = part.lines.join('\n');
    const { raw, strays, guesses } = readFields(part.text);
    part.empty = !Object.keys(raw).length && !strays.length;
    part.describes = ['title', 'alt'].some((field) => raw[field] || (guesses[field] && strays.length));
  }
  const own = parts.filter(({ name, text }) => name === fileName && text.trim()).map((part) => part.text);
  if (named) return { texts: own, notes: [] };

  // Place and themes written once, above the first name, are those of every photograph of the upload. Once there is a
  // title or a description among them they are about one photograph, and nobody can tell which.
  const [first, ...others] = parts;
  const shared = first.name === null && !first.empty && !first.describes ? [first.text] : [];
  const lost = [...(first.name === null && first.describes ? [first] : []), ...others.filter(({ name, empty }) => name === null && !empty)];
  const waiting = names.filter((name) => !parts.some((part) => part.name === name && !part.empty));
  const said = (part) =>
    part.written
      ? `ci sono delle righe per «${part.written}», ma con questo nome non è arrivata nessuna foto`
      : `sono arrivate ${names.length} foto insieme e il testo non dice di quale parla: scrivi sopra le righe di ognuna il nome del suo file`;
  if (own.length) {
    // Words for a photograph that is not here are said once, beside the first of those that are.
    return { texts: [...shared, own.join('\n')], notes: waiting.length || names[0] !== fileName ? [] : lost.map(said) };
  }
  return {
    texts: shared,
    notes: [],
    ...(lost.length && { doubt: said(lost[0]), guess: lost.length === 1 && waiting.length === 1 ? lost[0].text : '' }),
  };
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
 * pieces: what was written each time, from the oldest: a text, or the texts of one occasion from the weakest. The last
 * one that names a field is the one that counts. Doubts are those of the last occasion: writing again settles the others.
 * Returns { info, problems, notes, raw, strays, guesses }: with problems the photograph waits, notes do not stop it.
 */
export function readInfo(pieces, { knownTags = [] } = {}) {
  const raw = {};
  const guesses = {};
  const notes = [];
  const read = [pieces]
    .flat()
    .map((piece) =>
      [piece]
        .flat()
        .filter((text) => text.trim())
        .map(readFields),
    )
    .filter((piece) => piece.length);
  for (const one of read.flat()) {
    for (const [field, value] of Object.entries(one.raw)) if (value) raw[field] = value;
    Object.assign(guesses, one.guesses);
    notes.push(...one.slips.map(({ written, meant }) => `ho letto «${written}» come «${meant}»`));
  }
  const last = read.findLast((piece) => piece.some((one) => Object.keys(one.raw).length || one.strays.length)) ?? read.at(-1) ?? [];
  const strays = last.flatMap((one) => one.strays);
  notes.push(...last.flatMap((one) => one.asides).map((line) => `non ho pubblicato la riga «${short(line)}»: non ha accanto una voce`));

  const problems = strays.slice(0, 4).map(({ why }) => why);
  if (strays.length > 4) problems.push(`e altre ${strays.length - 4} righe che non capisco`);
  const info = {
    title: { it: raw.title ?? '', en: raw.title_en ?? '' },
    alt: { it: raw.alt ?? '', en: raw.alt_en ?? '' },
    caption: { it: raw.caption ?? '', en: raw.caption_en ?? '' },
    location: raw.location ?? '',
    tags: readTags(raw.tags ?? '', knownTags, notes),
    featured: false,
  };
  // A photograph that takes the place of another finds its texts there already.
  if (!info.title.it && !raw.replaces) problems.push('manca il titolo');
  if (!info.alt.it && !raw.replaces) {
    problems.push('manca la descrizione (una frase che dice cosa si vede, per chi non può vedere la foto)');
  }
  if (info.title.it.length > 80) problems.push(`il titolo è di ${info.title.it.length} caratteri, il massimo è 80`);
  if (info.alt.it.length > 300) problems.push(`la descrizione è di ${info.alt.it.length} caratteri, il massimo è 300`);

  const flag = (field) => {
    const value = normalize(raw[field] ?? '');
    if (!YES.test(value) && !NO.test(value)) problems.push(`«${NAME[field]}» può essere sì o no, non «${raw[field]}»`);
    return YES.test(value);
  };
  info.featured = flag('featured');
  // The gallery is a public repository: a photograph that nobody should see yet does not go there at all.
  if (flag('hidden')) {
    problems.push('hai scritto «nascosta: sì»: resta qui e non la vede nessuno. Quando vuoi pubblicarla scrivi «nascosta: no»');
  }
  if (raw.taken_at) {
    info.taken_at = readDate(raw.taken_at);
    if (!info.taken_at) problems.push(`non capisco la data «${raw.taken_at}»: scrivila così, 12/10/2026 oppure 12/10/2026 07:41`);
  }
  if (raw.film_simulation) info.film_simulation = raw.film_simulation;
  if (raw.replaces) info.replaces = slugify(raw.replaces.replace(/^.*#foto=/, '')); // a title, or the address of the page
  return { info, problems, notes, raw, strays, guesses };
}

/** The lines to fill in: what was understood, what was guessed, and as notes (#) the lines that have no place. */
export function template(raw = {}, { guesses = {}, strays = [] } = {}) {
  const value = { ...guesses, ...raw };
  const others = Object.keys(LABELS).filter((field) => value[field] && !ALWAYS.includes(field));
  return `${[
    ...[...ALWAYS, ...others].map((field) => `${NAME[field]}: ${value[field] ?? ''}`.trimEnd()),
    ...strays.filter(({ guessed }) => guessed.every((field) => raw[field])).map(({ line }) => `# ${line}`),
  ].join('\n')}\n`;
}

/** The title of a commit, when a person wrote it: probably the title of the photograph, but only probably. */
export function titleFrom(subject) {
  const own = subject.trim();
  const byItself = /^(add files via upload|(create|update|delete|rename|merge|upload)\b)/i.test(own);
  return byItself || labelOf(own) || PHOTO_NAME.test(own) ? '' : unquote(own);
}

/** True for a line that belongs with the others though it was written in the box of the title. */
export const isField = (line) => Boolean(labelOf(line)?.field);
