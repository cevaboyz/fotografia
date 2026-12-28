// What a person writes next to a photograph, in all the ways a person writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partFor, readDate, readFields, readInfo, template } from '../../scripts/lib/info.js';

const KNOWN = ['alberi', 'animali', 'bianco-e-nero', 'cina', 'lago', 'montagna', 'nebbia', 'persone'];
const FOUR = `titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
luogo: Alta Val Brembana
temi: montagna, lago
`;

test('four lines are enough', () => {
  const { info, problems, notes } = readInfo(FOUR, { knownTags: KNOWN });
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, []);
  assert.deepEqual(info, {
    title: { it: "Lago Nero all'alba", en: '' },
    alt: { it: 'Lago alpino con il riflesso delle cime illuminate dal primo sole', en: '' },
    caption: { it: '', en: '' },
    location: 'Alta Val Brembana',
    tags: ['montagna', 'lago'],
    featured: false,
    hidden: false,
  });
});

test('capitals, bullets, quotes, synonyms, Windows lines and colons do not matter', () => {
  const text = [
    '- **Titolo**: "Alba: il primo sole"',
    '* DESCRIZIONE = Tre cime: una in luce,',
    '  due ancora in ombra',
    'Dove : Orobie',
    'TAGS: Montagna; bianco e nero',
    'titolo inglese: «Dawn: first light»',
    'In evidenza: Sì',
    '',
    'Co-authored-by: Qualcuno <x@example.com>',
  ].join('\r\n');
  const { info, problems } = readInfo(text, { knownTags: KNOWN });
  assert.deepEqual(problems, []);
  assert.deepEqual(info.title, { it: 'Alba: il primo sole', en: 'Dawn: first light' });
  assert.equal(info.alt.it, 'Tre cime: una in luce, due ancora in ombra');
  assert.equal(info.location, 'Orobie');
  assert.deepEqual(info.tags, ['montagna', 'bianco-e-nero']);
  assert.equal(info.featured, true);
});

test('a text can begin on the line below its name, and an empty line ends it', () => {
  const { raw } = readFields('titolo: Uno\ndescrizione:\n\nUn prato\ncon due cavalli\n\nCiao, grazie!\nluogo: Gleno');
  assert.deepEqual(raw, { title: 'Uno', alt: 'Un prato con due cavalli', location: 'Gleno' });
});

test('a slip of the finger is put right and reported, not refused', () => {
  const { info, problems, notes } = readInfo('titlo: Gregge\ndescrizone: Pecore nella nebbia\ntemi: animale, nebia, neve', {
    knownTags: KNOWN,
  });
  assert.deepEqual(problems, []);
  assert.equal(info.title.it, 'Gregge');
  assert.equal(info.alt.it, 'Pecore nella nebbia');
  assert.deepEqual(info.tags, ['animali', 'nebbia', 'neve']);
  assert.match(notes.join('\n'), /«titlo» come «titolo»/);
  assert.match(notes.join('\n'), /«descrizone» come «descrizione»/);
  assert.match(notes.join('\n'), /«animale» come «animali»/);
  assert.match(notes.join('\n'), /«neve» è un tema nuovo/);
});

test('themes joined by "e" are two, unless they are one', () => {
  assert.deepEqual(readInfo(`${FOUR}temi: montagna e nebbia`, { knownTags: KNOWN }).info.tags, ['montagna', 'nebbia']);
  assert.deepEqual(readInfo(`${FOUR}temi: Bianco e nero`, { knownTags: KNOWN }).info.tags, ['bianco-e-nero']);
  // With no themes to compare with (an empty gallery) every word is taken as it is.
  assert.deepEqual(readInfo(`${FOUR}temi: mare, #sole`).info.tags, ['mare', 'sole']);
});

test('the title of the commit is the title of the photograph, unless GitHub wrote it', () => {
  const body = 'descrizione: Un prato';
  assert.equal(readInfo(body, { subject: 'Due cavalli' }).info.title.it, 'Due cavalli');
  for (const subject of ['Add files via upload', 'Create lago.txt', 'Update lago.txt', '']) {
    assert.deepEqual(readInfo(body, { subject }).problems, ['manca il titolo'], subject);
  }
  assert.equal(readInfo('titolo: Dal testo\ndescrizione: Un prato', { subject: 'Dal commit' }).info.title.it, 'Dal testo');
  // The first of the four lines, written in the first box.
  assert.equal(readInfo('titolo: Uno\n\ndescrizione: Un prato', { subject: 'titolo: Uno' }).info.title.it, 'Uno');
});

test('what cannot be guessed is asked for, in plain words', () => {
  const said = (text) => readInfo(text, { knownTags: KNOWN }).problems.join('\n');
  assert.match(said(''), /manca il titolo[\s\S]*manca la descrizione/);
  assert.match(said(`titolo: ${'x'.repeat(81)}\ndescrizione: a`), /il titolo è di 81 caratteri, il massimo è 80/);
  assert.match(said(`titolo: a\ndescrizione: ${'x'.repeat(301)}`), /la descrizione è di 301 caratteri, il massimo è 300/);
  assert.match(said(`${FOUR}in evidenza: forse`), /«in evidenza» può essere sì o no, non «forse»/);
  assert.match(said(`${FOUR}data: ieri`), /non capisco la data «ieri»/);
});

test('dates in the Italian and in the international way, real ones only', () => {
  assert.equal(readDate('12/10/2026'), '2026-10-12T00:00:00');
  assert.equal(readDate('12/10/2026 07:41'), '2026-10-12T07:41:00');
  assert.equal(readDate('2-1-2026, ore 7.05'), '2026-01-02T07:05:00');
  assert.equal(readDate('2026-10-12T07:41:09'), '2026-10-12T07:41:09');
  for (const wrong of ['31/02/2026', '2026-13-01', '12/10/26', '12/10/2026 25:00', 'ottobre']) assert.equal(readDate(wrong), null, wrong);
});

test('one text for several photographs: each has the part under its own name', () => {
  const names = ['Lago Nero.jpg', 'torre.JPG'];
  const text = `Add files via upload

Lago Nero.jpg
titolo: Lago Nero
descrizione: Un lago

## torre
titolo: La torre
descrizione: Una torre`;
  assert.equal(readFields(partFor(text, 'Lago Nero.jpg', names).text).raw.title, 'Lago Nero');
  assert.equal(readFields(partFor(text, 'torre.JPG', names).text).raw.alt, 'Una torre');
  // No name at all: it could be about either.
  assert.equal(partFor(FOUR, 'torre.JPG', names).ambiguous, true);
  assert.equal(partFor('Add files via upload', 'torre.JPG', names).ambiguous, undefined);
  // Only one of them is described: the other has no text, and that is not ambiguous.
  assert.deepEqual(partFor(`torre\n${FOUR}`, 'Lago Nero.jpg', names), { text: '' });
  // A photograph alone needs no name, and may have it.
  assert.equal(readFields(partFor(FOUR, 'torre.JPG', ['torre.JPG']).text).raw.title, "Lago Nero all'alba");
  assert.equal(readFields(partFor(`torre.jpg\n${FOUR}`, 'torre.JPG', ['torre.JPG']).text).raw.title, "Lago Nero all'alba");
});

test('the lines to fill in keep what was already written', () => {
  assert.equal(template(), 'titolo:\ndescrizione:\nluogo:\ntemi:\n');
  assert.equal(
    template(readFields('titolo: Uno\ndidascalia: Due ore di salita').raw),
    'titolo: Uno\ndescrizione:\nluogo:\ntemi:\ndidascalia: Due ore di salita\n',
  );
  // And they can be read back.
  assert.deepEqual(readFields(template(readFields(FOUR).raw)).raw, readFields(FOUR).raw);
});
