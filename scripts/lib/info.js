// Reads what a person writes next to a photograph, and says what is missing. Pure: no files, no network.
//
//   titolo: Lago Nero all'alba
//   descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
//   luogo: Alta Val Brembana
//   temi: montagna, alba
//
// It is written by hand, in the box of a commit or in a small text file, so it is read with patience: capitals,
// accents, bullets, quotes and synonyms do not matter, and a colon inside a text is only a colon. (That is why this is
// not YAML: "titolo: Alba: il primo sole" would not be valid there.)
// But what goes on from here is public, and stays so. Each line has its name in front, or it is a note that begins with
// #; only descriptions and captions go on in the lines below. Any other line is never guessed, nor dropped in silence:
// the photograph waits and the person is asked, with the guess, if there is one, ready to be confirmed.
import { slugify } from './slug.js';

// The first name of each field is the one the messages and the instructions use.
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
/** The texts that can go on in the lines below. */
const LONG = new Set(['alt', 'alt_en', 'caption', 'caption_en']);
const NAME = Object.fromEntries(Object.entries(LABELS).map(([field, names]) => [field, names[0]]));

const normalize = (label) =>
  label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_()[\]'’-]+/g, ' ')
    .trim();
const FIELD_OF = new Map(Object.entries(LABELS).flatMap(([field, names]) => names.map((name) => [normalize(name), field])));
/** All the ways a line can end, also the ones that note-taking programs put inside a paragraph. */
const lines = (text) =>
  String(text)
    .replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n');
const short = (text) => (text.length > 70 ? `${text.slice(0, 69)}…` : text);
const filled = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value));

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
// Names that do not turn up in the middle of a sentence with a colon after them, as "data" or "posto" may. Found further
// on in a line they say that several lines were pasted in a box that holds only one.
const NEXT_NAME =
  /\s+(?=[^\p{L}\p{N}\s]{0,3}\s?(?:titolo|descrizione|luogo|temi|didascalia|pellicola|sostituisce|nascosta|in evidenza|title|description|location|tags|caption|hidden)(?: \(?inglese\)?)?[\s*]*[:：=])/giu;
// Nor do sentences begin with these: a line that does has lost its colon. ("Nascosta tra gli alberi" may be a sentence.)
const NO_COLON =
  /^[^\p{L}#]*((?:titolo|descrizione|luogo|temi|didascalia|pellicola|sostituisce)(?: \(?inglese\)?)?|(?:nascosta|in evidenza)(?=\s+(?:s[iì]|no|yes)\s*$))\s+(\S.*)$/iu;
// A photograph that perhaps must not be seen: whatever the form, better to ask.
const KEEP =
  /^[^\p{L}#]*(?:(?:nascosta|nascondi(?:la)?|hidden|privat[ao])(?:\s+(?:per|ancora|al momento|finch|fino)\b.*)?|(?:da )?non pubblicar.*)[\s.!]*$/iu;
const HASHTAGS = /^(?:#[\p{L}\p{M}\p{N}_-]+[\s,;]*)+$/u;

/**
 * The name a line begins with: { field, value } when it is one of ours (and { slip } when it was misspelt),
 * { written, meant } when it has the shape of a name but is not one of ours, null for a line of text.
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
  // Put right only when no other word is that close: "costo" is not "posto", nor "luogo".
  const meant = nearest(name, Object.values(NAME).map(normalize));
  if (meant?.length > 5) return { field: FIELD_OF.get(meant), value, slip: written.trim() };
  return { written: written.trim(), value, meant: FIELD_OF.get(meant) };
}
/** True for a line that has one of our names in front. */
export const isField = (line) => Boolean(labelOf(line)?.field);

/** Quotes around the whole text go away; quotes inside it stay. */
function unquote(value) {
  const text = value.trim();
  const inner = /^["'“«](.*)["'”»]$/u.exec(text)?.[1];
  return inner === undefined || /["“”«»]|'\s|\s'/u.test(inner) ? text : inner.trim();
}

/**
 * Splits a text into the fields it names. Returns
 *   raw      what is written beside each name, also when it is nothing
 *   slips    names that were misspelt, and what they were taken for
 *   strays   lines without a clear place, each with the reason: { line, why, guessed: [the fields it was put under] }
 *   guesses  where those lines were probably meant to go: to be shown, never to be used
 */
export function readFields(text) {
  const raw = {};
  const slips = [];
  const strays = [];
  const guesses = {};
  const twice = {};
  const plain = []; // the lines before any name
  let open = null; // the description or the caption that a line without a name goes on with
  let empty = null; // the name above, when nothing is written beside it
  const stray = (line, why, guess = {}) => {
    strays.push({ line, why, guessed: Object.keys(guess) });
    for (const [field, value] of Object.entries(guess)) {
      guesses[field] = field === 'tags' && guesses.tags ? `${guesses.tags}, ${value}` : (guesses[field] ?? value);
    }
    open = null;
  };

  for (const line of lines(text)) {
    const words = line.trim();
    if (!words) {
      // An empty line ends a text, unless the text has not begun yet ("descrizione:" and then the words below it).
      if (raw[open]) open = null;
      empty = null;
      continue;
    }
    if (TRAILER.test(words)) continue;
    const hashtags = empty === 'tags' && HASHTAGS.test(words); // "#montagna #lago" under "temi:" are not notes
    if (words.startsWith('#') && !hashtags) continue;

    const label = labelOf(line);
    const lost = NO_COLON.exec(words);
    const pieces = words.split(NEXT_NAME);
    if (pieces.length > 1 && !/\p{L}/u.test(pieces[0])) pieces.splice(0, 2, `${pieces[0]} ${pieces[1]}`); // only a bullet
    if (KEEP.test(words)) {
      stray(words, `non so se vuoi nasconderla («${short(words)}»): dopo «nascosta:» scrivi sì o no`);
      guesses.hidden ??= '';
    } else if (pieces.length > 1 && !(label?.field && /^["“«]/u.test(label.value))) {
      const inside = readFields(pieces.join('\n'));
      empty = null;
      stray(words, `ci sono più voci sulla stessa riga: «${short(words)}»`, filled({ ...inside.guesses, ...inside.raw }));
      strays.push(...inside.strays.filter(({ guessed }) => !guessed.length));
    } else if (label?.field) {
      const { field, value } = label;
      open = null;
      empty = null;
      if (raw[field] && value && value !== raw[field]) twice[field] ??= { line: words, value };
      else {
        if (label.slip) slips.push({ written: label.slip, meant: NAME[field] });
        if (LONG.has(field) && !raw[field]) open = field;
        else if (!value) empty = field;
        raw[field] ||= value;
      }
    } else if (label) {
      stray(words, `non conosco la voce «${label.written}»: «${short(words)}»`, label.meant ? { [label.meant]: label.value } : {});
    } else if (lost) {
      stray(words, `mancano i due punti dopo «${lost[1]}»: «${short(words)}»`, { [FIELD_OF.get(normalize(lost[1]))]: lost[2] });
    } else if (open) raw[open] = `${raw[open]} ${words.replace(/^[-*•]\s+/, '')}`.trim();
    else if (empty) {
      const field = empty; // it may be a list, one line after the other
      stray(words, `il testo di «${NAME[field]}» va sulla stessa riga del nome`, { [field]: words.replace(/^[-*•]\s+/, '') });
      if (field !== 'tags') empty = null;
    } else if (!Object.keys(raw).length && !strays.length) plain.push(words);
    else stray(words, `non capisco a quale voce appartiene la riga «${short(words)}»`);
  }

  for (const [field, { line, value }] of Object.entries(twice)) {
    strays.unshift({ line, why: `la voce «${NAME[field]}» c'è due volte: «${short(raw[field])}» e «${short(value)}»`, guessed: [] });
    guesses[field] = raw[field];
    delete raw[field];
  }
  for (const field of Object.keys(raw)) raw[field] = unquote(raw[field]);
  // The two boxes of the page filled as they come: the title in one, and in the other a sentence without its name.
  if (!Object.keys(raw).length && !strays.length) {
    if (plain.length) guesses.alt = plain.join(' ');
  } else {
    // One line above the others, or beside the name of the file, is probably the title.
    const title = plain.length === 1 && !raw.title && !guesses.title;
    if (title) [guesses.title] = plain;
    const why = (line) => `non capisco a quale voce appartiene la riga «${short(line)}»`;
    strays.unshift(...plain.map((line) => ({ line, why: why(line), guessed: title ? ['title'] : [] })));
  }
  return { raw, slips, strays, guesses };
}
/** True when a text says something with a name in front: it is about a photograph, and not only a message. */
export const speaks = (text) => {
  const { raw, strays } = readFields(text);
  return Object.keys(raw).length > 0 || strays.length > 0;
};

const base = (file) => file.replace(/^.*\//, '');
const bare = (name) => name.replace(/\.[^./]+$/, '');
const fold = (name) => name.normalize('NFC').toLowerCase();
const ENDING = String.raw`\.(?:jpe?g|png|tiff?|webp|hei[cf]|raf|dng|cr[23]|nef|arw)`;

/**
 * The photographs a line opens the part of: { photos, written, rest }. A line does so when it begins with the name of a
 * file, after a bullet, a number or the word "foto"; what comes after the name is the first line of that part.
 *   photos   paths; none if no photograph has that name, more than one if several do
 *   apart    true for the first line of a text or after an empty one. Elsewhere the line may be the continuation of a
 *            description, so it must be nothing but a name (or have one of our lines after it).
 */
function headingOf(line, photos, apart) {
  const start = line
    .normalize('NFC')
    .replace(/^(?:[\s#*>•"'“«([–-]+|\d{1,3}[.)]\s+|(?:foto|file|immagine|photo|image)\b[\s:]*(?=\S))*/iu, '');
  const known = photos.flatMap((photo) => [photo, base(photo)]).sort((x, y) => y.length - x.length);
  const whole = known.find((name) => fold(start).startsWith(fold(name)) && !/^[\p{L}\p{N}_-]/u.test(start.slice(fold(name).length)));
  // A name that did not arrive, or that has another ending (.jpg for .jpeg). One with spaces must have the line for itself.
  const unknown = new RegExp(`^(?:[^\\s:]+${ENDING}(?![\\p{L}\\p{N}])|[^:]+${ENDING}(?=[\\s:*"'”»)\\]]*$))`, 'iu').exec(start)?.[0];
  const written = whole?.normalize('NFC') ?? unknown;
  if (written) {
    const rest = start.slice(written.length).replace(/^[\s:,;.*"'”»)\]–-]+/, '');
    if (!apart && ((rest && !isField(rest)) || (!whole && /\s/.test(written)))) return null;
    const same = (key) => photos.filter((photo) => key(photo) === key(written) || key(base(photo)) === key(written));
    const exact = photos.filter((photo) => fold(photo) === fold(written));
    return { photos: [exact, same(fold), same((name) => fold(bare(name)))].find((some) => some.length) ?? [], written, rest };
  }
  // Without its ending a name may also be a word of the text ("lago"): it counts at the head of a part, where there are several.
  if (!apart || photos.length < 2) return null;
  const name = fold(start.replace(/[\s:*"'”»)\]]+$/, ''));
  const found = photos.filter((photo) => [photo, base(photo)].some((one) => fold(bare(one)) === name));
  return found.length ? { photos: found, written: name, rest: '' } : null;
}

/**
 * What a text says about one photograph. photos: the paths of the photographs it can be about.
 * named: true when the text did not come with this photograph, so that only a part under its name counts.
 * Returns { texts }, the ones that are about it, from the weakest, or { doubt, guess }: why it is not clear, in plain
 * words, and the lines that were probably meant for it. notes: what else there is to say.
 */
export function partFor(text, photo, photos, { named = false } = {}) {
  const parts = [{ photos: [], lines: [] }]; // the first one is what comes before any name
  let apart = true;
  for (const line of lines(text)) {
    const head = headingOf(line, photos, apart);
    if (head) parts.push({ ...head, lines: [head.rest] });
    else parts.at(-1).lines.push(line);
    apart = !line.trim();
  }
  for (const part of parts) part.text = part.lines.join('\n').trim();
  const [first, ...headed] = parts;
  const alone = photos.length === 1 && !named; // then it needs no name
  if (alone) first.photos = photos;
  const mine = parts.filter((part) => part.text && part.photos.includes(photo));
  // With an empty line between them: a text does not go on from one part to the next.
  const own = mine.map((part) => part.text).join('\n\n');
  if (named) return { texts: own && mine.every((part) => part.photos.length === 1) ? [own] : [], notes: [] };

  const several = mine.find((part) => part.photos.length > 1)?.photos;
  if (several) {
    const doubt = `ci sono ${several.length} foto che si chiamano «${base(photo)}»: scrivi anche la cartella, per esempio «${photo}»`;
    return { doubt, notes: [] };
  }
  const describes = (words) => {
    const { raw, guesses } = readFields(words);
    return speaks(words) && Boolean(raw.title || raw.alt || guesses.title || guesses.alt);
  };
  const nameless = !alone && describes(first.text);
  // Place and themes written once, above the first name, are those of every photograph of the upload.
  const shared = !alone && !nameless && speaks(first.text) ? [first.text] : [];
  const ask = (doubt, guess = '') => ({ doubt, guess: [...shared, guess].join('\n\n').trim(), notes: [] });
  // Words that are about nobody we know, and the photographs that have none: probably they belong together.
  const lost = [...(nameless ? [first] : []), ...headed.filter((part) => !part.photos.length)];
  const silent = photos.filter((one) => !parts.some((part) => part.photos.includes(one) && speaks(part.text)));
  const said = ({ written }) =>
    written
      ? `ci sono delle righe per «${written}», ma con questo nome non è arrivata nessuna foto`
      : `sono arrivate ${photos.length} foto insieme e il testo non dice di quale parla: scrivi sopra le righe di ognuna il nome del suo file`;
  // Words before any name: the first name was forgotten, or all of them stand under the words and each photograph would
  // get those of the next one. Nobody can tell for sure, so they all wait, with what is more likely ready.
  if (nameless && headed.length) {
    const under = !describes(headed.at(-1).text);
    const before = parts[parts.findIndex((part) => part.photos.includes(photo)) - 1];
    const likely = under ? before?.text : own || (silent.length === 1 ? first.text : '');
    const doubt = under
      ? 'sembra che i nomi dei file siano scritti sotto le righe: vanno sopra'
      : `sopra le prime righe manca il nome del loro file: conferma quali sono quelle di «${base(photo)}»`;
    return ask(doubt, likely);
  }
  if (lost.length && silent.includes(photo)) {
    return ask(said(lost[0]), lost.length === 1 && silent.length === 1 ? lost[0].text : '');
  }
  // The same for one that is alone and whose words have no name: that name may be a mistake, or a piece of its text.
  if (alone && first.text && lost.length) return ask(said(lost[0]), own);

  const aside =
    !alone && first.text && !speaks(first.text)
      ? [`non ho usato quello che c'è sopra il primo nome: «${short(first.text.replace(/\s+/g, ' '))}»`]
      : [];
  // What is about no photograph is said once, beside the first of them.
  return {
    texts: [...shared, ...(own ? [own] : [])],
    notes: photo === photos[0] ? [...aside, ...(silent.length ? [] : lost.map(said))] : [],
  };
}

const YES = /^(si|yes|true|vero|x|1)$/;
const NO = /^(no|false|falso|0)$/;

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

/** The lines to fill in: what is known, what wants an answer and, as notes (#), the lines that have no place. */
function page(fields, strays) {
  const others = Object.keys(LABELS).filter(
    (field) => !ALWAYS.includes(field) && (fields[field] || (field === 'hidden' && field in fields)),
  );
  return `${[
    ...[...ALWAYS, ...others].map((field) => `${NAME[field]}: ${fields[field] ?? ''}`.trimEnd()),
    ...strays.map(({ line }) => `# ${line}`),
  ].join('\n')}\n`;
}

/**
 * Turns what was written about one photograph into the fields of its sidecar file.
 *   texts   the last thing that was written about it, whole: nothing older is added, so what was taken away is gone.
 *           (More than one text only for the words that an upload shares, which come first.)
 *   hints   what was written earlier, or seems to be meant. It is only made ready in the page, and only when the last
 *           words are not a whole page: one is whole when it names title and description.
 *   before  the names of the fields written earlier: none of them may be left out without saying so.
 * Returns { info, problems, notes, raw, lines }: with problems the photograph waits, notes do not stop it, lines is the
 * page to confirm.
 */
export function readInfo(texts, { knownTags = [], hints = {}, before = [] } = {}) {
  const read = [texts].flat().map(readFields);
  const raw = Object.assign({}, ...read.map((one) => one.raw));
  const strays = read.flatMap((one) => one.strays);
  const guesses = Object.assign({}, ...read.map((one) => one.guesses));
  const notes = read.flatMap((one) => one.slips).map(({ written, meant }) => `ho letto «${written}» come «${meant}»`);

  const whole = 'title' in raw && 'alt' in raw;
  const known = { ...(whole ? {} : hints), ...('hidden' in raw && { hidden: '' }), ...guesses, ...filled(raw) };
  const lines = page(
    known,
    strays.filter(({ guessed }) => guessed.every((field) => raw[field])),
  );
  const reasons = [...new Set(strays.map(({ why }) => why))];
  const problems = reasons.length > 4 ? [...reasons.slice(0, 3), `e altre ${reasons.length - 3} righe che non capisco`] : reasons;
  const forgotten = whole ? [] : before.filter((field) => !(field in raw));
  if (raw.replaces && forgotten.length) {
    problems.push(
      `prima avevi scritto anche ${forgotten.map((field) => `«${NAME[field]}»`).join(', ')}: conferma la pagina, o togli quello che non serve`,
    );
  }

  const info = {
    title: { it: raw.title ?? '', en: raw.title_en ?? '' },
    alt: { it: raw.alt ?? '', en: raw.alt_en ?? '' },
    caption: { it: raw.caption ?? '', en: raw.caption_en ?? '' },
    location: raw.location ?? '',
    tags: readTags(raw.tags ?? '', knownTags, notes),
    featured: false,
  };
  // A photograph that takes the place of another finds its texts there already.
  const missing = (what, field, hint) =>
    problems.push(`${what}${known[field] ? ` (nella pagina ho messo «${short(known[field])}»: conferma o correggi)` : hint}`);
  if (!info.title.it && !raw.replaces) missing('manca il titolo', 'title', '');
  if (!info.alt.it && !raw.replaces) {
    missing('manca la descrizione', 'alt', ' (una frase che dice cosa si vede, per chi non può vedere la foto)');
  }
  if (info.title.it.length > 80) problems.push(`il titolo è di ${info.title.it.length} caratteri, il massimo è 80`);
  if (info.alt.it.length > 300) problems.push(`la descrizione è di ${info.alt.it.length} caratteri, il massimo è 300`);

  const flag = (field) => {
    if (!(field in raw)) return false;
    const value = normalize(raw[field]);
    if (!YES.test(value) && !NO.test(value)) {
      problems.push(
        raw[field] ? `«${NAME[field]}» può essere sì o no, non «${short(raw[field])}»` : `dopo «${NAME[field]}:» scrivi sì o no`,
      );
    }
    return YES.test(value);
  };
  info.featured = flag('featured');
  // The gallery is a public repository: a photograph that nobody should see yet does not go there at all.
  if (flag('hidden')) {
    problems.push('hai scritto «nascosta: sì»: resta qui e non la vede nessuno. Quando vuoi pubblicarla togli quella riga');
  }
  if (raw.taken_at) {
    info.taken_at = readDate(raw.taken_at);
    if (!info.taken_at) {
      problems.push(`non capisco la data «${short(raw.taken_at)}»: scrivila così, 12/10/2026 oppure 12/10/2026 07:41, o togli la riga`);
    }
  }
  if (raw.film_simulation) info.film_simulation = raw.film_simulation;
  if (raw.replaces) info.replaces = slugify(raw.replaces.replace(/^.*#foto=/, '')); // a title, or the address of the page
  return { info, problems, notes, raw, lines };
}

/** The title of a commit, when a person wrote it: probably the title of the photograph, but only probably. */
export function titleFrom(subject) {
  const own = subject.trim();
  const byItself = /^(add files via upload|(create|update|delete|rename|merge|upload)\b)/i.test(own);
  return byItself || labelOf(own) || new RegExp(`${ENDING}$`, 'i').test(own) ? '' : unquote(own);
}
