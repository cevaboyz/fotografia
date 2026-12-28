// What a person writes next to a photograph, in all the ways a person writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partFor, readDate, readFields, readInfo, template, titleFrom } from '../../scripts/lib/info.js';

const KNOWN = ['alberi', 'animali', 'bianco-e-nero', 'cina', 'lago', 'montagna', 'nebbia', 'persone'];
const FOUR = `titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
luogo: Alta Val Brembana
temi: montagna, lago
`;
const read = (text) => readInfo(text, { knownTags: KNOWN });
/** Why a photograph with these words waits; empty when it goes on. */
const why = (text) => read(text).problems.join('\n');

test('four lines are enough', () => {
  const { info, problems, notes } = read(FOUR);
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, []);
  assert.deepEqual(info, {
    title: { it: "Lago Nero all'alba", en: '' },
    alt: { it: 'Lago alpino con il riflesso delle cime illuminate dal primo sole', en: '' },
    caption: { it: '', en: '' },
    location: 'Alta Val Brembana',
    tags: ['montagna', 'lago'],
    featured: false,
  });
});

test('capitals, bullets, quotes, synonyms, Windows lines and colons do not matter', () => {
  const text = [
    '- **Titolo**: "Alba: il primo sole"',
    '* DESCRIZIONE = Tre cime: una in luce,',
    '  due ancora in ombra',
    '📍 Località : Orobie',
    'TAGS: Montagna; bianco e nero',
    'titolo (inglese)：«Dawn: first light»',
    'In evidenza: Sì',
    'data - 12/10/2026',
    '',
    'Co-authored-by: Qualcuno <x@example.com>',
  ].join('\r\n');
  const { info, problems } = read(text);
  assert.deepEqual(problems, []);
  assert.deepEqual(info.title, { it: 'Alba: il primo sole', en: 'Dawn: first light' });
  assert.equal(info.alt.it, 'Tre cime: una in luce, due ancora in ombra');
  assert.equal(info.location, 'Orobie');
  assert.deepEqual(info.tags, ['montagna', 'bianco-e-nero']);
  assert.equal(info.featured, true);
  assert.equal(info.taken_at, '2026-10-12T00:00:00');
});

test('quotes around a text go away, quotes inside it stay', () => {
  assert.equal(readFields("titolo: 'Lago Nero'").raw.title, 'Lago Nero');
  assert.equal(readFields("titolo: L'alba'").raw.title, "L'alba'");
  assert.equal(readFields('descrizione: "Casa" vista dal "Ponte"').raw.alt, '"Casa" vista dal "Ponte"');
  assert.equal(readFields("titolo: 'Alba' e 'tramonto'").raw.title, "'Alba' e 'tramonto'");
});

test('a text can begin on the line below its name; descriptions and captions go on over several lines', () => {
  const { raw, strays } = readFields('titolo: Uno\ndescrizione:\n\nUn prato\ncon due cavalli\n\nluogo:\nGleno');
  assert.deepEqual(raw, { title: 'Uno', alt: 'Un prato con due cavalli', location: 'Gleno' });
  assert.deepEqual(strays, []);
  // Themes one below the other, with bullets or with hashtags.
  for (const list of ['- montagna\n- lago', 'montagna\nlago', '#montagna #lago', 'montagna,\nlago']) {
    assert.deepEqual(read(`${FOUR.replace(/temi:.*\n/, '')}temi:\n${list}`).info.tags, ['montagna', 'lago'], list);
  }
});

test('what is written for oneself is never published, and never glued to a text', () => {
  const secret = 'casa di Mario, 45.91 9.87';
  for (const line of [`nota privata: ${secret}`, secret, `\n${secret}`, `NB = ${secret}`]) {
    for (const end of ['titolo: Uno\nluogo: Gleno', 'titolo: Uno\ndescrizione: Prima\nluogo: Gleno', `${FOUR.trim()}`]) {
      const { info, problems } = read(`descrizione: Una prova\n${end}\n${line}`.replace(/^descrizione.*\n(?=[\s\S]*descrizione)/, ''));
      assert.doesNotMatch(JSON.stringify(info), /Mario/, `${end} / ${line}`);
      assert.ok(problems.length > 0, 'and the person is asked');
    }
  }
  // With a # in front it is a note: the photograph goes on, without it.
  const noted = read(`${FOUR}# nota: ${secret}\n#anche questa`);
  assert.deepEqual(noted.problems, []);
  assert.doesNotMatch(JSON.stringify(noted), /Mario/);
  // What comes before the first name is not beside anything: it is not published, and that is said.
  const before = read(`Ecco la foto nuova!\n\n${FOUR}`);
  assert.deepEqual(before.problems, []);
  assert.match(before.notes.join('\n'), /non ho pubblicato la riga «Ecco la foto nuova!»/);
});

test('a line without a clear place stops the photograph, and says which one it is', () => {
  assert.match(why(`${FOUR}obiettivo: 23 mm`), /non conosco la voce «obiettivo»: «obiettivo: 23 mm»/);
  assert.match(why(FOUR.replace('luogo:', 'luogo')), /mancano i due punti dopo «luogo»/);
  assert.match(why(FOUR.replace("Lago Nero all'alba", 'Lago Nero\nal tramonto')), /a quale voce appartiene la riga «al tramonto»/);
  assert.match(why(`${FOUR}didascalia: Primo paragrafo.\n\nSecondo paragrafo.`), /la riga «Secondo paragrafo\.»/);
  assert.match(why(FOUR.replaceAll('\n', ' ')), /ci sono più voci sulla stessa riga/);
  assert.match(why(`${FOUR}titolo: Un altro`), /la voce «titolo» c'è due volte: «Lago Nero all'alba» e «Un altro»/);
  // A sentence with a colon in it is not a name.
  assert.equal(why('titolo: Uno\ndescrizione: Tre cime\ne in fondo alla valle un paese: le luci sono accese'), '');
  // Many lines like that are counted, not listed.
  assert.match(why(`${FOUR}a\nb\nc\nd\ne\nf`), /e altre 2 righe che non capisco/);
});

test('the lines to fill in have the guess ready, and the lines without a place as notes', () => {
  const page = (text, more) => {
    const { raw, strays, guesses } = read(text);
    return template(raw, { guesses: { ...more, ...guesses }, strays });
  };
  assert.equal(page(FOUR.replace('luogo:', 'luogo')), FOUR);
  assert.equal(page(FOUR.replaceAll('\n', ' ')), FOUR);
  assert.equal(page(`${FOUR}nota: di Mario`), `${FOUR}# nota: di Mario\n`);
  assert.equal(page(`${FOUR}titolo: Un altro`), `${FOUR}# titolo: Un altro\n`);
  // The two boxes of the page, filled as they come.
  assert.equal(
    page('Un lago tra le cime', { title: titleFrom('Lago Nero') }),
    'titolo: Lago Nero\ndescrizione: Un lago tra le cime\nluogo:\ntemi:\n',
  );
  // Each of them is accepted as it is: confirming is enough.
  for (const text of [FOUR.replace('luogo:', 'luogo'), FOUR.replaceAll('\n', ' '), `${FOUR}nota: di Mario`, `${FOUR}titolo: Un altro`]) {
    assert.equal(why([text, page(text)]), '', text);
  }
});

test('the title of the commit is only a guess for the title of the photograph', () => {
  assert.equal(titleFrom('Due cavalli'), 'Due cavalli');
  for (const subject of ['Add files via upload', 'Create lago.txt', 'Update lago.txt', '', 'titolo: Uno', 'DSCF1234.jpg']) {
    assert.equal(titleFrom(subject), '', subject);
  }
});

test('a slip of the finger is put right and reported, not refused', () => {
  const { info, problems, notes } = read('titlo: Gregge\ndescrizone: Pecore nella nebbia\ntemi: animale, nebia, neve');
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
  const themes = (list, known = KNOWN) => readInfo(FOUR.replace('montagna, lago', list), { knownTags: known }).info.tags;
  assert.deepEqual(themes('montagna e nebbia'), ['montagna', 'nebbia']);
  assert.deepEqual(themes('Bianco e nero'), ['bianco-e-nero']);
  // With no themes to compare with (an empty gallery) every word is taken as it is.
  assert.deepEqual(themes('mare, #sole', []), ['mare', 'sole']);
});

test('what is missing or cannot be is asked for, in plain words', () => {
  assert.match(why(''), /manca il titolo[\s\S]*manca la descrizione/);
  assert.match(why(`titolo: ${'x'.repeat(81)}\ndescrizione: a`), /il titolo è di 81 caratteri, il massimo è 80/);
  assert.match(why(`titolo: a\ndescrizione: ${'x'.repeat(301)}`), /la descrizione è di 301 caratteri, il massimo è 300/);
  assert.match(why(`${FOUR}in evidenza: forse`), /«in evidenza» può essere sì o no, non «forse»/);
  assert.match(why(`${FOUR}data: ieri`), /non capisco la data «ieri»/);
  // What must not be seen does not go to a public repository at all.
  assert.match(why(`${FOUR}nascosta: sì`), /resta qui e non la vede nessuno/);
  assert.equal(why([`${FOUR}nascosta: sì`, 'nascosta: no']), '');
});

test('writing again corrects what was written before, and settles its doubts', () => {
  const { info, problems } = read([`${FOUR}nota: di Mario`, 'titolo: Lago Nero\nluogo:']);
  assert.deepEqual(problems, []);
  assert.equal(info.title.it, 'Lago Nero');
  assert.equal(info.location, 'Alta Val Brembana'); // an empty line does not erase what was there
  // Two titles are still two if the new words are about something else.
  assert.match(why([`${FOUR}titolo: Un altro`, 'luogo: Gleno']), /manca il titolo/);
});

test('dates in the Italian and in the international way, real ones only', () => {
  assert.equal(readDate('12/10/2026'), '2026-10-12T00:00:00');
  assert.equal(readDate('12/10/2026 07:41'), '2026-10-12T07:41:00');
  assert.equal(readDate('2-1-2026, ore 7.05'), '2026-01-02T07:05:00');
  assert.equal(readDate('2026-10-12T07:41:09'), '2026-10-12T07:41:09');
  for (const wrong of ['31/02/2026', '2026-13-01', '12/10/26', '12/10/2026 25:00', 'ottobre']) assert.equal(readDate(wrong), null, wrong);
});

const NAMES = ['DSCF1234.jpg', 'DSCF1240.jpeg'];
const LAKE = 'titolo: Lago Nero\ndescrizione: Un lago';
const HORSES = 'titolo: Due cavalli\ndescrizione: Due cavalli in controluce';
const titleIn = (text, name, names = NAMES) => read([partFor(text, name, names).texts]).info.title.it;

test('one text for several photographs: each has the part under its own name', () => {
  for (const name of [
    'DSCF1240.jpeg',
    'dscf1240',
    '## DSCF1240.JPEG',
    '2) DSCF1240.jpeg',
    'Foto DSCF1240.jpeg - cavalli',
    'file: DSCF1240.jpeg',
    'DSCF1240.jpg:',
  ]) {
    const text = `DSCF1234.jpg\n${LAKE}\n\n${name}\n${HORSES}`;
    assert.equal(titleIn(text, 'DSCF1234.jpg'), 'Lago Nero', name);
    assert.equal(titleIn(text, 'DSCF1240.jpeg'), 'Due cavalli', name);
  }
  // Names with spaces and accents, as a Mac writes them (the accent apart from its letter) and as a person does.
  assert.equal(
    titleIn(`Città (1).jpg\n${LAKE}\n\nb\n${HORSES}`, 'Città (1).jpg'.normalize('NFD'), ['Città (1).jpg'.normalize('NFD'), 'b.jpg']),
    'Lago Nero',
  );
  // Only one of them is described: the other has no words, and no doubt.
  assert.deepEqual(partFor(`DSCF1234.jpg\n${LAKE}`, 'DSCF1240.jpeg', NAMES), { texts: [], notes: [] });
  // A photograph alone needs no name, and may have it.
  assert.equal(titleIn(LAKE, 'x.jpg', ['x.jpg']), 'Lago Nero');
  assert.equal(titleIn(`X.jpg\n${LAKE}`, 'x.jpg', ['x.jpg']), 'Lago Nero');
});

test('with a name that is not right nobody gets the words of another photograph', () => {
  for (const wrong of ['DSCF1204.jpg', '1240', 'la seconda', '']) {
    const text = `DSCF1234.jpg\n${LAKE}\n\n${wrong}\n${HORSES}`;
    for (const name of NAMES) {
      const { texts, doubt } = partFor(text, name, NAMES);
      const { info, problems } = read([texts]);
      const waits = problems.length > 0 || Boolean(doubt);
      assert.ok(name === 'DSCF1234.jpg' ? waits || info.title.it === 'Lago Nero' : waits, `${name}, with «${wrong}»`);
    }
  }
  // A name that did not arrive is quoted, and its words are ready for the only photograph that has none.
  const { doubt, guess } = partFor(`DSCF1234.jpg\n${LAKE}\n\nDSCF1204.jpg\n${HORSES}`, 'DSCF1240.jpeg', NAMES);
  assert.match(doubt, /righe per «DSCF1204\.jpg», ma con questo nome non è arrivata nessuna foto/);
  assert.match(guess, /Due cavalli/);
  // No name at all: it could be about either.
  assert.match(partFor(LAKE, 'DSCF1234.jpg', NAMES).doubt, /sono arrivate 2 foto insieme/);
  assert.equal(partFor(LAKE, 'DSCF1234.jpg', NAMES).guess, '');
  // Words left over, when every photograph has its own, are said once.
  const extra = `DSCF1234.jpg\n${LAKE}\nDSCF1240.jpeg\n${HORSES}\nDSCF1300.jpg\n${LAKE}`;
  assert.match(partFor(extra, 'DSCF1234.jpg', NAMES).notes.join(), /DSCF1300\.jpg/);
  assert.deepEqual(partFor(extra, 'DSCF1240.jpeg', NAMES).notes, []);
});

test('place and themes written once, above the first name, are those of every photograph', () => {
  const text = `luogo: Val Brembana\ntemi: montagna\n\nDSCF1234.jpg\n${LAKE}\nluogo: Gleno\n\nDSCF1240.jpeg\n${HORSES}`;
  const infoOf = (name) => read([partFor(text, name, NAMES).texts]).info;
  assert.deepEqual([infoOf('DSCF1234.jpg').location, infoOf('DSCF1234.jpg').tags], ['Gleno', ['montagna']]);
  assert.deepEqual([infoOf('DSCF1240.jpeg').location, infoOf('DSCF1240.jpeg').tags], ['Val Brembana', ['montagna']]);
  // With a title among them they are the words of one photograph whose name is missing: not of the others.
  const first = `${LAKE}\nluogo: Gleno\n\nDSCF1240.jpeg\n${HORSES}`;
  assert.equal(read([partFor(first, 'DSCF1240.jpeg', NAMES).texts]).info.location, '');
  assert.match(partFor(first, 'DSCF1234.jpg', NAMES).guess, /Lago Nero/);
});

test('a text that came with something else counts only under the name of the photograph', () => {
  const named = { named: true };
  assert.deepEqual(partFor(LAKE, 'x.jpg', ['x.jpg'], named), { texts: [], notes: [] });
  assert.equal(partFor(`x.jpg\n${LAKE}`, 'x.jpg', ['x.jpg', 'y.jpg'], named).texts.length, 1);
});

test('the lines to fill in keep what was already written, and can be read back', () => {
  assert.equal(template(), 'titolo:\ndescrizione:\nluogo:\ntemi:\n');
  assert.equal(
    template(readFields('titolo: Uno\ndidascalia: Due ore di salita').raw),
    'titolo: Uno\ndescrizione:\nluogo:\ntemi:\ndidascalia: Due ore di salita\n',
  );
  assert.deepEqual(readFields(template(readFields(FOUR).raw)).raw, readFields(FOUR).raw);
});
