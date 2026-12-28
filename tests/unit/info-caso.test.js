// What the reader promises, on thousands of texts made at random: right ones, careless ones, private lines anywhere,
// names of files above the words, under them, wrong, missing. The examples in info.test.js are the ones we thought of.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partFor, readInfo } from '../../scripts/lib/info.js';

const KNOWN = ['montagna', 'lago'];
const LONG = /^[^\p{L}#]*(descrizione|didascalia)[\s*]*[:：=]/iu;

/** Always the same texts for the same number, so that a failure can be looked at again (mulberry32). */
function dice(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: (p) => next() < p, pick: (list) => list[Math.floor(next() * list.length)], up: (n) => Math.floor(next() * n) };
}

/** The lines about one photograph. Its number is in every word, so that a word can be recognised wherever it ends up. */
function words(i, { chance, pick, up }) {
  const name = (one) => pick([one, one, one.toUpperCase(), `- ${one}`, `**${one}**`, `📍 ${one}`]) + pick([': ', ': ', ':', ' = ', '： ']);
  const secret = () =>
    pick([
      `nota: SEGRETO${i}`,
      `SEGRETO${i} da Mario`,
      `nota mia - SEGRETO${i}`,
      `costo: SEGRETO${i}`,
      `SEGRETO${i}: 40 euro`,
      `luoghi SEGRETO${i}`,
    ]);
  const lines = [
    `${name('titolo')}Titolo${i} ${pick(['Alba', 'Torre - di notte', 'Alba: il sole'])}`,
    `${name('descrizione')}Descrizione${i} di tre cime: una in luce${chance(0.2) ? `\nche continua${i} sotto` : ''}`,
    ...(chance(0.7) ? [`${name(pick(['luogo', 'località']))}Luogo${i}`] : []),
    ...(chance(0.7) ? [`${name('temi')}montagna, lago`] : []),
    ...(chance(0.1) ? [`${name('didascalia')}Didascalia${i} lunga`] : []),
    ...(chance(0.1) ? [pick(['luogo:', 'temi:'])] : []),
  ].flatMap((line) => [
    line,
    ...(chance(0.1) ? [''] : []),
    ...(chance(0.08) ? [secret()] : []),
    ...(chance(0.03) ? [`# SEGRETO${i}`] : []),
  ]);
  if (chance(0.05)) lines.unshift(secret());
  if (chance(0.06)) lines.splice(up(lines.length), 1);
  return chance(0.03) ? [lines.join(' ').replaceAll('\n', ' ')] : lines;
}

function upload(random) {
  const { chance, pick } = random;
  const photos = Array.from(
    { length: pick([1, 1, 2, 2, 3]) },
    (_, i) => `${chance(0.1) ? 'viaggio/' : ''}DSCF${1230 + i}${pick(['.jpg', '.JPG', '.jpeg'])}`,
  );
  const under = photos.length > 1 && chance(0.1);
  const lines = chance(0.05) ? [pick(['Viaggio in Cina', 'luogo: Ovunque']), ''] : [];
  photos.forEach((photo, i) => {
    let name = photo.replace(/^.*\//, '');
    if (chance(0.1))
      name = pick([
        name.replace(/\d/, '7'),
        name.replace(/\.\w+$/, ''),
        `${i + 1}`,
        '',
        `Foto ${name}`,
        `${i + 1}) ${name}`,
        `${name} - ieri`,
      ]);
    const block = words(i, random);
    if (photos.length > 1 || chance(0.3)) block[under ? 'push' : 'unshift'](name);
    lines.push(...block, ...(chance(0.9) ? [''] : []));
  });
  return { photos, text: lines.join('\n') };
}

/** Private words are published only by the rule: beside a description, or straight below it as its continuation. */
const allowed = (text, marker) =>
  text.split('\n').some((line, at, all) => {
    if (!line.includes(marker) || line.trim().startsWith('#')) return false;
    for (let i = at; i >= 0; i -= 1) {
      if (LONG.test(all[i])) return true;
      if (i < at && (!all[i].trim() || /[:：=]/.test(all[i]))) return false;
      if (!all[i].trim()) return false;
    }
    return false;
  });

test('on random texts: nothing private, nothing of another photograph, nothing lost, and a yes is always enough', () => {
  const random = dice(20261228);
  const count = { published: 0, waits: 0 };
  for (let run = 0; run < 6000; run += 1) {
    const { photos, text } = upload(random);
    const results = photos.map((photo, i) => {
      const part = partFor(text, photo, photos);
      return { i, part, waits: Boolean(part.doubt), ...readInfo(part.texts ?? [], { knownTags: KNOWN }) };
    });
    for (const one of results) one.waits ||= one.problems.length > 0;
    const published = results.filter(({ waits }) => !waits);
    count.published += published.length;
    count.waits += results.length - published.length;

    for (const { i, info } of published) {
      for (const [word, , number] of JSON.stringify(info).matchAll(/(Titolo|Descrizione|Luogo|Didascalia|continua|SEGRETO)(\d)/g)) {
        assert.equal(Number(number), i, `${photos[i]} got the words of another photograph from:\n${text}`);
        if (word.startsWith('SEGRETO')) assert.ok(allowed(text, word), `a private line was published from:\n${text}`);
      }
    }
    if (published.length === results.length) {
      const known = JSON.stringify(results.map(({ info, notes, part }) => [info, notes, part.notes]));
      for (const line of text.split('\n').filter((one) => !one.trim().startsWith('#'))) {
        const word = /(?:Titolo|Descrizione|Luogo|Didascalia|continua|SEGRETO)\d/.exec(line)?.[0];
        assert.ok(!word || known.includes(word), `«${line}» was lost in silence from:\n${text}`);
      }
    }
    for (const { part, lines } of results.filter(({ waits }) => waits)) {
      const page = part.doubt ? readInfo([], { hints: readInfo(part.guess ?? '').raw }).lines : lines;
      const wrong = readInfo(page, { knownTags: KNOWN }).problems.filter(
        (why) => !/^manca (il titolo|la descrizione)|il massimo è/.test(why),
      );
      assert.deepEqual(wrong, [], `the page does not settle it:\n${page}\nfrom:\n${text}`);
    }
  }
  // Both ways were really tried.
  assert.ok(count.published > 3000 && count.waits > 2000, JSON.stringify(count));
});
