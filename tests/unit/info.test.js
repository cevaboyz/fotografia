// What a person writes next to a photograph, in all the ways a person writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig, ROOT } from '../../scripts/lib/config.js';
import { asideFrom, namedIn, partFor, readDate, readFields, readInfo, speaks, titleFrom } from '../../scripts/lib/info.js';
import { loadPhotos } from '../../scripts/lib/photos.js';

const KNOWN = ['alberi', 'animali', 'bianco-e-nero', 'cina', 'lago', 'montagna', 'nebbia', 'persone'];
const FOUR = `titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
luogo: Alta Val Brembana
temi: montagna, lago
`;
const read = (text, more) => readInfo(text, { knownTags: KNOWN, ...more });
/** Why a photograph with these words waits; empty when it goes on. */
const why = (text) => read(text).problems.join('\n');
/** The page to confirm. */
const page = (text, more) => read(text, more).lines;

test('four lines are enough', () => {
  const { info, problems, notes, lines } = read(FOUR);
  assert.deepEqual([problems, notes], [[], []]);
  assert.deepEqual(info, {
    title: { it: "Lago Nero all'alba", en: '' },
    alt: { it: 'Lago alpino con il riflesso delle cime illuminate dal primo sole', en: '' },
    caption: { it: '', en: '' },
    location: 'Alta Val Brembana',
    tags: ['montagna', 'lago'],
    featured: false,
  });
  assert.equal(lines, FOUR); // the page to confirm says the same, and can be read back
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
  // Sentences with our words in them, and with a colon, are sentences.
  for (const words of [
    'Il posto: una valle. La data: ieri',
    'Una baita di pietra\nnascosta tra gli alberi del bosco',
    'Tre cime\ne in fondo alla valle un paese: luci',
  ]) {
    const { info: one, problems: none } = read(`titolo: Uno\ndescrizione: ${words}`);
    assert.deepEqual([none, one.alt.it], [[], words.replaceAll('\n', ' ')]);
  }
});

test('quotes around a text go away, quotes inside it stay', () => {
  assert.equal(readFields("titolo: 'Lago Nero'").raw.title, 'Lago Nero');
  assert.equal(readFields("titolo: L'alba'").raw.title, "L'alba'");
  assert.equal(readFields('descrizione: "Casa" vista dal "Ponte"').raw.alt, '"Casa" vista dal "Ponte"');
  assert.equal(readFields("titolo: 'Alba' e 'tramonto'").raw.title, "'Alba' e 'tramonto'");
});

test('descriptions and captions can begin in the line below, and go on over several lines', () => {
  const { raw, strays } = readFields('titolo: Uno\ndescrizione:\n\nUn prato\ncon due cavalli\n\ndidascalia: Due ore\ndi salita');
  assert.deepEqual(raw, { title: 'Uno', alt: 'Un prato con due cavalli', caption: 'Due ore di salita' });
  assert.deepEqual(strays, []);
});

test('what is written for oneself is never published, wherever it stands and however it looks', () => {
  const secret = 'casa di Mario, 45.91 9.87';
  const lines = FOUR.trim().split('\n');
  const notes = [
    `nota privata: ${secret}`,
    `NB = ${secret}`,
    `\n${secret}`,
    `costo: ${secret}`,
    `post: ${secret}`,
    `Scattata da ${secret}`,
  ];
  // The way some programs break a line inside a paragraph.
  notes.push(`\u2028nota privata: ${secret}`);
  let tried = 0;
  for (const note of notes) {
    for (let at = 0; at <= lines.length; at += 1) {
      for (const empty of [false, true]) {
        // Under a description a line without a name is its continuation: that is the rule, and the instructions say so.
        if (at === 2 && !/^\n|[:=]/.test(note)) continue;
        const text = [...lines.slice(0, at), note, ...lines.slice(at)].join('\n').replace(empty ? /(luogo|temi): .*/g : /$^/, '$1:');
        const { info, problems } = read(text);
        assert.doesNotMatch(JSON.stringify(info), /Mario/i, text);
        assert.ok(problems.length > 0, `the person is asked: ${text}`);
        tried += 1;
      }
    }
  }
  assert.ok(tried > 60);
  // With a # in front it is a note: the photograph goes on, without it.
  const noted = read(`# prima\n${FOUR}# nota: ${secret}\n#anche questa`);
  assert.deepEqual(noted.problems, []);
  assert.doesNotMatch(JSON.stringify(noted), /Mario/);
});

test('a line without a clear place stops the photograph, and says which one it is', () => {
  assert.match(why(`${FOUR}obiettivo: 23 mm`), /non conosco la voce «obiettivo»: «obiettivo: 23 mm»/);
  assert.match(why(FOUR.replace('luogo:', 'luogo')), /mancano i due punti dopo «luogo»/);
  assert.match(why(FOUR.replace("Lago Nero all'alba", 'Lago Nero\nal tramonto')), /a quale voce appartiene la riga «al tramonto»/);
  assert.match(why(`Ecco la foto!\n${FOUR}`), /a quale voce appartiene la riga «Ecco la foto!»/);
  assert.match(why(`${FOUR}didascalia: Primo paragrafo.\n\nSecondo paragrafo.`), /la riga «Secondo paragrafo\.»/);
  assert.match(why(FOUR.replaceAll('\n', ' ')), /ci sono più voci sulla stessa riga/);
  assert.match(why(`Da casa di Mario ${FOUR.replaceAll('\n', ' ')}`), /ci sono più voci sulla stessa riga/);
  assert.match(why(`${FOUR}titolo: Un altro`), /la voce «titolo» c'è due volte: «Lago Nero all'alba» e «Un altro»/);
  assert.match(why(FOUR.replace('temi: montagna, lago', 'temi:\n- montagna\n- lago')), /il testo di «temi» va sulla stessa riga del nome$/);
  // Many lines like that are counted, not listed.
  assert.match(why(`${FOUR}a\nb\nc\nd\ne\nf`), /e altre 3 righe che non capisco/);
});

test('the page to confirm has the guess ready, and the lines without a place as notes', () => {
  assert.equal(page(FOUR.replace('luogo:', 'luogo')), FOUR);
  assert.equal(page(FOUR.replaceAll('\n', ' ')), FOUR);
  assert.equal(page(FOUR.replaceAll('\n', ' ').replace('descrizione', '**descrizione**')), FOUR);
  assert.equal(page(`Da casa di Mario ${FOUR.replaceAll('\n', ' ')}`), `${FOUR}# Da casa di Mario\n`);
  assert.equal(page(FOUR.replace('luogo: ', 'luogo:\n')), FOUR);
  for (const list of ['- montagna\n- lago', 'montagna\nlago', '#montagna #lago']) {
    assert.deepEqual(read(page(FOUR.replace('temi: montagna, lago', `temi:\n${list}`))).info.tags, ['montagna', 'lago'], list);
  }
  assert.equal(page(`${FOUR}nota: di Mario`), `${FOUR}# nota: di Mario\n`);
  assert.equal(page(`${FOUR}titolo: Un altro`), `${FOUR}# titolo: Un altro\n`);
  assert.equal(page(FOUR.replace('luogo:', 'luoho:')), FOUR);
  assert.equal(
    page('titolo: Uno\ndidascalia: Due ore di salita'),
    'titolo: Uno\ndescrizione:\nluogo:\ntemi:\ndidascalia: Due ore di salita\n',
  );
  // Whatever was wrong, confirming the page is enough.
  for (const text of [
    FOUR.replace('luogo:', 'luogo'),
    FOUR.replaceAll('\n', ' '),
    `${FOUR}nota: di Mario`,
    `${FOUR}titolo: Un altro`,
    `Ecco la foto!\n${FOUR}`,
    `${FOUR}didascalia: Uno.\n\nDue.`,
  ]) {
    assert.notEqual(why(text), '', text);
    assert.equal(why(page(text)), '', text);
  }
});

test('only the last words count, whole: what was taken away is gone', () => {
  const hints = { title: 'Uno', alt: 'Una festa', location: 'casa di Mario', caption: 'Il compleanno di Mario', taken_at: 'ottobre 2026' };
  const before = Object.keys(hints);
  // The page came back without the place, the caption and the date.
  for (const text of [
    'titolo: Uno\ndescrizione: Una festa\nluogo:\ntemi:',
    'titolo: Uno\ndescrizione: Una festa\n# luogo: casa di Mario',
  ]) {
    const { info, problems, lines } = read(text, { hints, before });
    assert.deepEqual(problems, []);
    assert.doesNotMatch(JSON.stringify(info) + lines, /Mario|ottobre/);
  }
  // Words that are not a whole page lack something: what was written before is ready, and nothing goes on without a yes.
  const short = read('descrizione: Una festa in giardino', { hints, before });
  assert.match(short.problems.join(), /^manca il titolo \(nella pagina ho messo «Uno»: conferma o correggi\)$/);
  assert.match(short.lines, /^titolo: Uno\ndescrizione: Una festa in giardino\nluogo: casa di Mario\n/);
  // Also for one that takes the place of another, which could do without.
  assert.match(read('sostituisce: Alba', { hints, before }).problems.join(), /prima avevi scritto anche «titolo», «descrizione», «luogo»/);
  assert.deepEqual(read('sostituisce: Alba').problems, []);
  assert.deepEqual(read('sostituisce: Alba\ntitolo:\ndescrizione:', { hints, before }).problems, []);
});

test('the title of the commit is only a guess for the title of the photograph', () => {
  assert.equal(titleFrom('Due cavalli'), 'Due cavalli');
  for (const subject of ['Add files via upload', 'Create lago.txt', 'Update lago.txt', '', 'titolo: Uno', 'DSCF1234.jpg']) {
    assert.equal(titleFrom(subject), '', subject);
  }
  // The two boxes of the page, filled as they come: the page has both, and waits for a yes.
  const { problems, lines } = read('Un lago tra le cime', { hints: { title: 'Lago Nero' } });
  assert.equal(problems.length, 2);
  assert.equal(lines, 'titolo: Lago Nero\ndescrizione: Un lago tra le cime\nluogo:\ntemi:\n');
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
  assert.deepEqual(themes('#montagna #lago'), ['montagna', 'lago']);
  // With no themes to compare with (an empty gallery) every word is taken as it is.
  assert.deepEqual(themes('mare, #sole', []), ['mare', 'sole']);
});

test('what is missing or cannot be is asked for, in plain words', () => {
  assert.match(why(''), /manca il titolo[\s\S]*manca la descrizione \(una frase/);
  assert.match(why(`titolo: ${'x'.repeat(81)}\ndescrizione: a`), /il titolo è di 81 caratteri, il massimo è 80/);
  assert.match(why(`titolo: a\ndescrizione: ${'x'.repeat(301)}`), /la descrizione è di 301 caratteri, il massimo è 300/);
  assert.match(why(`${FOUR}in evidenza: forse`), /«in evidenza» può essere sì o no, non «forse»/);
  assert.match(why(`${FOUR}data: ieri`), /non capisco la data «ieri»[\s\S]*o togli la riga/);
});

test('a photograph that perhaps must not be seen does not go to a public repository, in whatever way it is said', () => {
  assert.match(why(`${FOUR}nascosta: sì`), /resta qui e non la vede nessuno/);
  for (const words of [
    'nascosta:',
    'nascosta sì',
    'nascosta',
    'NASCOSTA',
    'nascosta per ora',
    'privata',
    'NON PUBBLICARE ANCORA',
    'da non pubblicare',
  ]) {
    for (const text of [`${FOUR}${words}`, `${words}\n${FOUR}`, FOUR.replace('\nluogo', `\n${words}\nluogo`)])
      assert.notEqual(why(text), '', text);
  }
  for (const line of ['luogo: Alta Val Brembana', 'temi: montagna, lago', 'titolo: Lago', 'descrizione: Un lago']) {
    assert.match(
      why(`${FOUR.replace(new RegExp(`${line.split(':')[0]}: .*`), line)}`.replace(line, `${line} nascosta: sì`)),
      /più voci sulla stessa riga/,
    );
  }
  assert.match(why('title: Lake description: An alpine lake location: Val Brembana tags: mountain hidden: yes'), /più voci/);
  assert.equal(why(`${FOUR}nascosta: no`), '');
  // A yes to the page is not an answer to that question: it is there to be answered.
  for (const words of ['nascosta:', 'nascosta', 'NON PUBBLICARE ANCORA']) {
    const again = page(`${FOUR}${words}`);
    assert.match(again, /\nnascosta:\n/, words);
    assert.match(why(again), /dopo «nascosta:» scrivi sì o no/, words);
    assert.equal(why(again.replace('nascosta:', 'nascosta: no')), '', words);
  }
});

test('dates in the Italian and in the international way, real ones only', () => {
  assert.equal(readDate('12/10/2026'), '2026-10-12T00:00:00');
  assert.equal(readDate('12/10/2026 07:41'), '2026-10-12T07:41:00');
  assert.equal(readDate('2-1-2026, ore 7.05'), '2026-01-02T07:05:00');
  assert.equal(readDate('2026-10-12T07:41:09'), '2026-10-12T07:41:09');
  for (const wrong of ['31/02/2026', '2026-13-01', '12/10/26', '12/10/2026 25:00', 'ottobre']) assert.equal(readDate(wrong), null, wrong);
});

const PHOTOS = ['DSCF1234.jpg', 'DSCF1240.jpeg'];
const LAKE = 'titolo: Lago Nero\ndescrizione: Un lago';
const HORSES = 'titolo: Due cavalli\ndescrizione: Due cavalli in controluce';
/** What a photograph gets from a text for several: its title, or why it waits. */
function got(text, photo, photos = PHOTOS) {
  const { texts, doubt, asides } = partFor(text, photo, photos);
  if (doubt) return { doubt };
  const { info, problems } = read(texts, { asides });
  return problems.length ? { problems } : { title: info.title.it, info };
}

test('one text for several photographs: each has the part under its own name', () => {
  for (const name of [
    'DSCF1240.jpeg',
    'dscf1240',
    '## DSCF1240.JPEG',
    '2) DSCF1240.jpeg',
    'Foto DSCF1240.jpeg',
    'file: DSCF1240.jpeg',
    '**DSCF1240.jpg**:',
    '"DSCF1240.jpeg"',
  ]) {
    const text = `DSCF1234.jpg\n${LAKE}\n\n${name}\n${HORSES}`;
    assert.equal(got(text, 'DSCF1234.jpg').title, 'Lago Nero', name);
    assert.equal(got(text, 'DSCF1240.jpeg').title, 'Due cavalli', name);
  }
  // Names with spaces and accents, as a Mac writes them (the accent apart from its letter) and as a person does.
  const city = 'Città (1).jpg'.normalize('NFD');
  assert.equal(got(`Città (1).jpg\n${LAKE}\n\nb.jpg\n${HORSES}`, city, [city, 'b.jpg']).title, 'Lago Nero');
  // Only one of them is described: the other has no words, and no doubt.
  assert.deepEqual(partFor(`DSCF1234.jpg\n${LAKE}`, 'DSCF1240.jpeg', PHOTOS), { texts: [], own: '', asides: [], notes: [] });
  // A word about the whole upload is not about any of them: it is not published, and that is said once.
  const trip = `Viaggio in Cina\n\nDSCF1234.jpg\n${LAKE}\n\nDSCF1240.jpeg\n${HORSES}`;
  assert.match(partFor(trip, 'DSCF1234.jpg', PHOTOS).notes.join(), /non ho usato quello che c'è sopra il primo nome: «Viaggio in Cina»/);
  assert.equal(got(trip, 'DSCF1240.jpeg').title, 'Due cavalli');
  // A photograph alone needs no name, and may have it, also under its words.
  for (const text of [LAKE, `X.jpg\n${LAKE}`, `${LAKE}\nx.jpg`]) assert.equal(got(text, 'x.jpg', ['x.jpg']).title, 'Lago Nero', text);
});

test('nobody ever gets the words of another photograph', () => {
  const right = { 'DSCF1234.jpg': 'Lago Nero', 'DSCF1240.jpeg': 'Due cavalli' };
  const texts = [
    // The second name is wrong, or is not a name, or is not there.
    ...['DSCF1204.jpg', '1240', 'la seconda', '', 'XDSCF1240.jpeg'].map((wrong) => `DSCF1234.jpg\n${LAKE}\n\n${wrong}\n${HORSES}`),
    // The first is missing.
    `${LAKE}\n\nDSCF1240.jpeg\n${HORSES}`,
    // The names are under the words, as in a caption.
    `${LAKE}\nDSCF1234.jpg\n\n${HORSES}\nDSCF1240.jpeg`,
    `${LAKE}\nDSCF1234.jpg\n${HORSES}\nDSCF1240.jpeg\n`,
    // The same, and the last name is wrong, or has something beside it.
    `${LAKE}\nDSCF1234.jpg\n\n${HORSES}\n2`,
    `${LAKE}\nDSCF1234.jpg\n\n${HORSES}\nDSCF1240.jpeg - ieri`,
    // No names at all.
    LAKE,
    `${LAKE}\n\n${HORSES}`,
  ];
  for (const text of texts) {
    for (const photo of PHOTOS)
      assert.ok([undefined, right[photo]].includes(got(text, photo).title), `${photo} got ${got(text, photo).title} from:\n${text}`);
  }
  const under = PHOTOS.map((photo) => partFor(texts[6], photo, PHOTOS));
  for (const { doubt } of under) assert.match(doubt, /i nomi dei file siano scritti sotto le righe/);
  assert.match(under[0].guess, /Lago Nero/); // and the page to confirm has the right ones
  assert.match(under[1].guess, /Due cavalli/);
  // A name that did not arrive is quoted, and its words are ready for the only photograph that has none.
  const { doubt, guess } = partFor(texts[0], 'DSCF1240.jpeg', PHOTOS);
  assert.match(doubt, /righe per «DSCF1204\.jpg», ma in questo caricamento non c'è una foto con questo nome/);
  assert.match(guess, /Due cavalli/);
  // The second name is not there, and each lacks what the other has: they are not put together.
  for (const [mine, yours] of [
    ['descrizione: Un lago\nluogo: Gleno', 'titolo: Due cavalli\ntemi: animali'],
    ['titolo: Lago Nero', 'descrizione: Due cavalli in controluce'],
  ]) {
    const both = `DSCF1234.jpg\n${mine}\n\n${yours}`;
    assert.deepEqual(partFor(both, 'DSCF1234.jpg', PHOTOS).texts, [mine]);
    assert.equal(partFor(both, 'DSCF1240.jpeg', PHOTOS).guess, yours);
    // When everybody has words, or there is nobody else, an empty line is only an empty line.
    assert.deepEqual(partFor(both, 'DSCF1234.jpg', ['DSCF1234.jpg']).texts, [`${mine}\n\n${yours}`]);
  }
  // The first name forgotten: both wait for a yes, each with the words that are probably its own.
  const forgotten = PHOTOS.map((photo) => partFor(texts[5], photo, PHOTOS));
  assert.match(forgotten[0].guess, /Lago Nero/);
  assert.match(forgotten[1].guess, /Due cavalli/);
  assert.match(forgotten[1].doubt, /sopra le prime righe manca il nome del loro file/);
  assert.match(partFor(LAKE, 'DSCF1234.jpg', PHOTOS).doubt, /sono arrivate 2 foto insieme/);
  assert.equal(partFor(LAKE, 'DSCF1234.jpg', PHOTOS).guess, '');
  // A name inside another one: 11.jpg is not 1.jpg.
  assert.match(got(`11.jpg\n${LAKE}\n\n2.jpg\n${HORSES}`, '1.jpg', ['1.jpg', '2.jpg']).doubt, /«11\.jpg»/);
  // Words left over, when every photograph has its own, are said once.
  const extra = `DSCF1234.jpg\n${LAKE}\nDSCF1240.jpeg\n${HORSES}\nDSCF1300.jpg\n${LAKE}`;
  assert.match(partFor(extra, 'DSCF1234.jpg', PHOTOS).notes.join(), /DSCF1300\.jpg/);
  assert.deepEqual(partFor(extra, 'DSCF1240.jpeg', PHOTOS).notes, []);
  // But if they ask to wait, everybody waits: it may be a wrong name.
  for (const photo of PHOTOS)
    assert.match(got(`${extra}\nnascosta: sì`, photo).problems.join(), /non so se vuoi nasconderla \(«nascosta: sì»\)/);
});

test('the same name in two folders is told apart by the folder, or asked for', () => {
  const both = ['milano/IMG_1.jpg', 'roma/IMG_1.jpg'];
  const text = `roma/IMG_1.jpg\n${LAKE}`;
  assert.equal(got(text, 'roma/IMG_1.jpg', both).title, 'Lago Nero');
  assert.ok(got(text, 'milano/IMG_1.jpg', both).problems);
  for (const photo of both)
    assert.match(
      got(`IMG_1.jpg\n${LAKE}`, photo, both).doubt,
      /2 foto che si chiamano «IMG_1\.jpg», in cartelle diverse, e non so di quale parla/,
    );
  // Also when one of them is in no folder: its name is written in the same way.
  const mixed = ['IMG_1.jpg', 'roma/IMG_1.jpg'];
  for (const photo of mixed) assert.ok(got(`IMG_1.jpg\n${LAKE}`, photo, mixed).doubt);
  assert.equal(got(`roma/IMG_1.jpg\n${LAKE}`, 'roma/IMG_1.jpg', mixed).title, 'Lago Nero');
});

test('what stands beside the name of a file is not thrown away', () => {
  const line = (rest) => `DSCF1234.jpg${rest}\n${LAKE}\n\nDSCF1240.jpeg\n${HORSES}`;
  assert.match(got(line(' nascosta: sì'), 'DSCF1234.jpg').problems.join(), /non la vede nessuno/);
  assert.match(got(line(' (non pubblicare ancora)'), 'DSCF1234.jpg').problems.join(), /vuoi nasconderla/);
  assert.match(got(line(' - Alba sul Gleno'), 'DSCF1234.jpg').problems.join(), /la riga «Alba sul Gleno»/);
  // It was probably the title, if there is no other.
  const [words] = partFor('DSCF1234.jpg - Alba sul Gleno\ndescrizione: Un alba\n\nDSCF1240.jpeg\n' + HORSES, 'DSCF1234.jpg', PHOTOS).texts;
  assert.equal(page(words), 'titolo: Alba sul Gleno\ndescrizione: Un alba\nluogo:\ntemi:\n');
  assert.equal(got(line(' nascosta: sì'), 'DSCF1240.jpeg').title, 'Due cavalli');
});

test('a word of the text that is also the name of a file is only a word', () => {
  const words = 'titolo: Uno\ndescrizione: Due persone salgono verso il\nmonte\ndurante una nevicata, la stessa di x.jpg ma al mattino';
  const { info } = got(words, 'monte.jpg', ['monte.jpg']);
  assert.match(info.alt.it, /verso il monte durante una nevicata, la stessa di x\.jpg ma al mattino$/);
  assert.equal(got(`monte.jpg\n${words}\n\nx.jpg\n${LAKE}`, 'monte.jpg', ['monte.jpg', 'x.jpg']).info.alt.it, info.alt.it);
  // Also when a line begins with it. What could be a name, or a piece of the text, is asked.
  assert.match(
    got('titolo: Uno\ndescrizione: La stessa vista di\nx.jpg ma al mattino', 'x.jpg', ['x.jpg']).info.alt.it,
    /vista di x\.jpg ma al mattino$/,
  );
  assert.match(got('titolo: Uno\ndescrizione: Un lago\n\nla stessa vista di y.jpg', 'x.jpg', ['x.jpg']).doubt, /vista di y\.jpg/);
});

test('place and themes written once, above the first name, are those of every photograph', () => {
  const text = `luogo: Val Brembana\ntemi: montagna\n\nDSCF1234.jpg\n${LAKE}\nluogo: Gleno\n\nDSCF1240.jpeg\n${HORSES}`;
  const one = got(text, 'DSCF1234.jpg').info;
  const two = got(text, 'DSCF1240.jpeg').info;
  assert.deepEqual([one.location, one.tags], ['Gleno', ['montagna']]);
  assert.deepEqual([two.location, two.tags], ['Val Brembana', ['montagna']]);
  // They are also in the page of the one that waits because its name is wrong.
  assert.match(
    partFor(text.replace('DSCF1240.jpeg', 'DSCF1204.jpg'), 'DSCF1240.jpeg', PHOTOS).guess,
    /^luogo: Val Brembana\n[\s\S]*Due cavalli/,
  );
  // A line without a place among them stops them all: nobody can tell what it is about.
  for (const photo of PHOTOS)
    assert.ok(got(`luogo: Val Brembana\nnota: di Mario\n\nDSCF1234.jpg\n${LAKE}\n\nDSCF1240.jpeg\n${HORSES}`, photo).problems);
});

test('names of files that begin like something else', () => {
  for (const [one, two] of [
    ['Foto 1.jpg', 'Foto 2.jpg'],
    ['image.jpg', 'image-2.jpg'],
    ['1. alba.jpg', '2. lago.jpg'],
    ['alba.jpg', 'foto-alba.jpg'],
    ['foto-alba.jpg', 'alba.jpg'],
    ['1.jpg', '1) 1.jpg'],
  ]) {
    for (const bullet of ['', '- ', '**', 'Foto: ']) {
      const text = `${bullet}${one}\n${LAKE}\n\n${bullet}${two}\n${HORSES}`;
      assert.deepEqual([got(text, one, [one, two]).title, got(text, two, [one, two]).title], ['Lago Nero', 'Due cavalli'], text);
      // Only the second one is described: the first gets nothing.
      const half = got(`${bullet}${two}\n${HORSES}`, one, [one, two]);
      assert.ok(half.problems && half.title === undefined, `${one} got ${half.title} from the words of ${two}`);
    }
  }
  // Without the ending too, when several have come.
  assert.equal(got(`Foto 1\n${LAKE}\n\nFoto 2\n${HORSES}`, 'Foto 2.jpg', ['Foto 1.jpg', 'Foto 2.jpg']).title, 'Due cavalli');
  // One that did not arrive is not another that did.
  assert.match(got(`foto-gita.jpg\n${LAKE}`, 'gita.jpg', ['gita.jpg']).doubt, /righe per «foto-gita\.jpg»/);
});

test('words above the first name: a heading is only told, a sentence stops them all', () => {
  const upload = (above) => `${above}\n\nDSCF1234.jpg\n${LAKE}\n\nDSCF1240.jpeg\n${HORSES}`;
  for (const heading of ['Viaggio in Cina', 'Giro al rifugio Curò, ottobre 2026', '# Non pubblicatele ancora']) {
    for (const photo of PHOTOS) assert.ok(got(upload(heading), photo).title, heading);
  }
  for (const sentence of [
    'Aspettate a pubblicarle, devo chiedere il permesso alla sposa',
    'Queste non sono da pubblicare per ora',
    'Non metterle online prima di maggio',
    'Dopo il concorso',
    'Bozze',
    'nascosta: sì',
    'Le tengo da parte per la mostra che facciamo a maggio',
  ]) {
    for (const photo of PHOTOS) {
      assert.ok(got(upload(sentence), photo).problems, sentence);
      // The page has the words of that photograph, and once answered it goes on.
      const { asides, texts } = partFor(upload(sentence), photo, PHOTOS);
      const lines = page(texts, { asides });
      assert.match(lines, photo === PHOTOS[0] ? /^titolo: Lago Nero\n/ : /^titolo: Due cavalli\n/);
      assert.equal(why(lines.replace(/nascosta:.*/, 'nascosta: no')), '', lines);
    }
  }
});

test('a request to wait that stands by itself is for all the photographs of the upload', () => {
  const [one, two] = [`DSCF1234.jpg\n${LAKE}`, `DSCF1240.jpeg\n${HORSES}`];
  for (const text of [
    `${one}\n\n${two}\n\nNon pubblicarle ancora, aspetto il permesso degli sposi`,
    `${one}\n\n${two}\nNon pubblicatele ancora`, // the last line of all
    `${one}\n\n${two}\n\nnascosta: sì`,
    `${one}\n\nQuesta non pubblicarla ancora:\n${two}`,
    `${one}\n\nnascosta: sì\n\n${two}`,
  ]) {
    for (const photo of PHOTOS) assert.ok(got(text, photo).problems, `${photo} did not wait in:\n${text}`);
  }
  // One that is among the lines of a photograph is only for that one, and a note is for nobody.
  for (const line of ['nascosta: sì', 'da non mettere online']) {
    const text = `DSCF1234.jpg\n${line}\n${LAKE}\n\n${two}`;
    assert.ok(got(text, 'DSCF1234.jpg').problems, line);
    assert.equal(got(text, 'DSCF1240.jpeg').title, 'Due cavalli', line);
  }
  for (const photo of PHOTOS) assert.ok(got(`${one}\n\n${two}\n\n# non pubblicare la prossima volta`, photo).title);
});

test('a text that came with something else counts only under the whole name of the photograph', () => {
  const lone = (text, came = [], more) => partFor(text, 'lago.jpg', came, { others: ['lago.jpg', 'x.jpg'], ...more }).texts;
  assert.deepEqual(lone(LAKE), []);
  assert.deepEqual(lone(`lago.jpg\n${LAKE}`), [LAKE]);
  assert.deepEqual(lone(`iseo.jpg\n${HORSES}\n\nlago.jpg\n${LAKE}`, ['iseo.jpg']), [LAKE]);
  // "Lago" may be a heading for the photograph that has come. And a name left from the time before is the wrong one.
  assert.deepEqual(lone(`Lago\n${HORSES}`, ['iseo.jpg']), []);
  for (const more of ['', 'nascosta: sì\n\n']) {
    const { texts, doubt: unsure } = partFor(`${more}lago.jpg\n${HORSES}`, 'lago.jpg', ['iseo.jpg'], { others: ['lago.jpg'] });
    assert.equal(texts, undefined);
    assert.match(unsure, /arrivate insieme a «iseo\.jpg», che è rimasta senza/);
  }
  const { doubt, guess } = partFor(`lago.jpg\n${HORSES}`, 'iseo.jpg', ['iseo.jpg'], { others: ['lago.jpg'] });
  assert.match(doubt, /righe per «lago\.jpg», ma in questo caricamento non c'è/);
  assert.match(guess, /Due cavalli/);
  assert.deepEqual(namedIn(`Lago\n\nlago.jpg\n${LAKE}\n\ny.jpg\n${LAKE}`, ['lago.jpg', 'x.jpg']), ['lago.jpg']);
  assert.equal(speaks(LAKE), true);
  assert.equal(speaks('Create x.txt\n# titolo: una nota'), false);
});

test('a small word after a name says that it is a word of the sentence', () => {
  // The page has the sentence whole, and a yes is enough.
  for (const [text, whole] of [
    ['descrizione: La chiesa,\nluogo di culto dal 1400\ne meta di pellegrini', 'La chiesa, luogo di culto dal 1400 e meta di pellegrini'],
    [
      'descrizione: Il lago ghiacciato, una sottile\npellicola di ghiaccio copre la riva',
      'Il lago ghiacciato, una sottile pellicola di ghiaccio copre la riva',
    ],
    ['descrizione: Un bel luogo: il lago visto dalla cresta', 'Un bel luogo: il lago visto dalla cresta'],
  ]) {
    for (const more of ['', '\nluogo: Bergamo', '\npellicola: Velvia']) {
      const { problems, lines } = read(`titolo: Uno\n${text}${more}`);
      assert.equal(problems.length, 1, problems.join());
      const { info, problems: after } = read(lines);
      assert.deepEqual([after, info.alt.it], [[], whole], lines);
      assert.equal(info.location, more.includes('Bergamo') ? 'Bergamo' : '');
      assert.doesNotMatch(lines, /^#/m);
    }
  }
  // A name that lost its colon is something else: the common mistake, right under the description.
  assert.equal(
    page('titolo: Uno\ndescrizione: Un lago\nluogo Alta Val Brembana'),
    'titolo: Uno\ndescrizione: Un lago\nluogo: Alta Val Brembana\ntemi:\n',
  );
  assert.equal(page('titolo: Uno\ndescrizione: Un lago luogo: Gleno'), 'titolo: Uno\ndescrizione: Un lago\nluogo: Gleno\ntemi:\n');
});

test('whoever asks to wait is asked, wherever it is written', () => {
  // Under the description, where a line would be its continuation.
  for (const line of [
    'Aspetta a pubblicarla, devo sentire Marco',
    'Da pubblicare a Natale',
    'non metterla ancora',
    'Aspetta, devo chiedere il permesso a Marco',
    'Riservata fino a maggio',
    'Privata, solo per la famiglia',
    'manca il consenso degli sposi',
  ]) {
    assert.match(why(`titolo: Uno\ndescrizione: Un lago\n${line}`), /non so se vuoi nasconderla/, line);
    assert.match(page(`titolo: Uno\ndescrizione: Un lago\n${line}`), /^descrizione: Un lago\n[\s\S]*\nnascosta:\n# /m, line);
  }
  for (const line of [
    'dove il pubblico non arriva',
    'nascosta tra gli alberi',
    'ancora sotto la neve',
    'aspetta il suo turno',
    'aspetta a riva',
    'in una piazza pubblica',
    'privata del campanile',
    'fotografata con il permesso del museo',
  ]) {
    assert.equal(why(`titolo: Uno\ndescrizione: Una chiesa\n${line}`), '', line);
  }
  // Asked with a name of its own invention: the page has the question all the same.
  for (const line of ['privata: sì', 'pubblica: no', '\nNon pubblicatela ancora: aspetto Marco']) {
    assert.match(page(`${FOUR}${line}`), /\nnascosta:\n# /, line);
  }
  // The title of the commit: one that GitHub writes, or that says what the photograph is, asks for nothing.
  for (const title of ['Non pubblicare ancora', 'Privata', 'Bozza', 'Aspettare il permesso', 'Upload da non pubblicare']) {
    assert.deepEqual(asideFrom(title), [title]);
    assert.equal(titleFrom(title), '', title);
  }
  for (const title of ['Add files via upload', 'Create DSCF1.jpg.txt', 'Update nascosta.txt', 'Lago Nero', 'Prima neve', 'nascosta: sì'])
    assert.deepEqual(asideFrom(title), [], title);
  // They are a question in the page, and only a question.
  const { problems, asked, lines } = read(FOUR, { asides: ['Non pubblicare ancora'] });
  assert.deepEqual(problems, asked);
  assert.equal(lines, `${FOUR}nascosta:\n# Non pubblicare ancora\n`);
  assert.equal(why(lines.replace('nascosta:', 'nascosta: no')), '');
});

test('small things that a person writes and a machine does not expect', () => {
  const tags = (value) => read(`${FOUR}temi: ${value}`.replace('temi: montagna, lago\n', '')).info.tags;
  assert.deepEqual(tags('montagna e lago e neve'), ['montagna', 'lago', 'neve']);
  assert.deepEqual(tags('bianco e nero, luna e stelle'), ['bianco-e-nero', 'luna-e-stelle']);
  assert.deepEqual(tags('montagna lago / nebbia'), ['montagna', 'lago', 'nebbia']);
  assert.deepEqual(tags('lago ghiacciato'), ['lago-ghiacciato']);
  // One of our names in a title: the page has it whole, between quotes, and a yes is enough.
  const title = page('titolo: Un luogo: la baita\ndescrizione: Una baita');
  assert.match(title, /^titolo: "Un luogo: la baita"\n/);
  assert.equal(read(title).info.title.it, 'Un luogo: la baita');
  assert.equal(readDate('12 ottobre 2026'), '2026-10-12T00:00:00');
  assert.equal(readDate('1° Maggio 2026, ore 7.05'), '2026-05-01T07:05:00');
  for (const wrong of ['12 brumaio 2026', '31 febbraio 2026', 'ottobre 2026']) assert.equal(readDate(wrong), null, wrong);
  assert.equal(read(`${FOUR}in evidenza: Sì!`).info.featured, true);
  assert.equal(page(`${FOUR}in evidenza: forse`), `${FOUR}in evidenza:\n`);
  assert.match(why(`${FOUR}in evidenza:`), /dopo «in evidenza:» scrivi sì o no/);
  // The photograph they came with has the words ready, the one that was here already has not.
  const [here, there] = ['z/DSCF1.jpg', 'v/DSCF1.jpg'].map((photo) =>
    partFor(`DSCF1.jpg\n${LAKE}\n\nb.jpg\n${HORSES}`, photo, ['z/DSCF1.jpg', 'b.jpg'], { others: ['v/DSCF1.jpg'] }),
  );
  assert.match(here.guess, /Lago Nero/);
  assert.ok(there.doubt && !there.guess);
});

test('the texts of the real gallery would all have passed without a question', async () => {
  const { photos } = await loadPhotos(`${ROOT}/photos`, await loadConfig());
  assert.ok(photos.length > 0);
  for (const { id, title, alt, caption, location, tags } of photos) {
    // The description on more lines, as in a box that is not wide.
    const folded = (text) => text.replace(/(.{25,40}) /g, '$1\n');
    const text = `titolo: ${title.it}\ndescrizione: ${folded(alt.it)}\n${caption?.it ? `didascalia: ${folded(caption.it)}\n` : ''}luogo: ${location}\ntemi: ${tags.join(', ')}`;
    const { info, problems } = readInfo(text, { knownTags: tags, asides: asideFrom(title.it).filter((words) => words !== title.it) });
    assert.deepEqual([problems, info.title.it, info.alt.it], [[], title.it, alt.it], id);
  }
});
