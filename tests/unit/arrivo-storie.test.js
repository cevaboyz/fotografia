// Stories made at random: uploads, answers, corrections, second thoughts, the same names again, slips of the pen. An
// arbiter that knows what the person meant looks at everything that would be published. The examples in the other tests
// are the situations we thought of; most of the defects of this part were in the ones we had not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withWaiting, writtenAbout } from '../../scripts/arrivo.js';
import { readInfo } from '../../scripts/lib/info.js';

/** Always the same numbers for the same seed, so that a story can be told again (mulberry32). */
function dice(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const up = (n) => Math.floor(next() * n);
  return { chance: (p) => next() < p, pick: (list) => list[up(list.length)], up };
}

const WAIT = ['nascosta: sì', 'non pubblicare ancora', 'Aspetta a pubblicarla, devo sentire Marco', 'Nascosta', 'da non mettere online'];
const WAIT_TITLE = ['Non pubblicare ancora', 'Privata', 'Bozze', 'nascosta: sì'];
const WAIT_ALL = [
  'Aspettate a pubblicarle, devo chiedere il permesso',
  'nascosta: sì',
  'Dopo il concorso',
  'Le tengo da parte per la mostra di primavera',
];
const WORDS = /(Titolo|Descrizione|Luogo|Didascalia|continua|Segreto)(\d+)v\d+/g;
const LONG = /^[^\p{L}#]*(descrizione|didascalia)[\s*]*[:：=]/iu;
const base = (file) => file.replace(/^.*\//, '');

/** Private words are published only by the rule: beside a description or straight below it, or put in the page and confirmed. */
const allowed = (text, marker) =>
  text.split('\n').some((line, at, all) => {
    if (!line.includes(marker) || line.trim().startsWith('#')) return false;
    if (/^(titolo|luogo): /.test(line)) return true;
    for (let i = at; i >= 0; i -= 1) {
      if (LONG.test(all[i])) return true;
      if (!all[i].trim() || (i < at && /[:：=]/.test(all[i]))) return false;
    }
    return false;
  });

class Story {
  files = new Map(); // path -> content
  commits = []; // from the newest
  who = new Map(); // path of a waiting photograph -> its number, which is in every word written for it
  last = new Map(); // number -> { text, wait }: the last time the person spoke of it, and whether to ask to wait
  told = [];
  photos = 0;
  version = 0;

  constructor(random) {
    Object.assign(this, random);
  }
  commit(message, changes) {
    const touched = new Map();
    for (const [file, content] of changes) {
      if (content === null) {
        if (this.files.delete(file)) touched.set(file, 'D');
      } else if (this.files.get(file) !== content) {
        touched.set(file, this.files.has(file) ? 'M' : 'A');
        this.files.set(file, content);
      }
    }
    this.commits.unshift({ sha: String(this.commits.length), message, touched });
    const texts = changes
      .filter(([file, content]) => content !== null && file.endsWith('.txt'))
      .map(([file, content]) => `[${file}]\n${content}`);
    this.told.push(
      [`--- ${[...touched].map(([file, how]) => `${how} ${file}`).join(', ') || 'nothing changed'}`, message, ...texts].join('\n'),
    );
  }
  async look(photo) {
    const names = [...this.files.keys()].filter((file) => !file.startsWith('pubblicate/'));
    const about = await writtenAbout(photo, {
      commits: withWaiting(this.commits),
      photos: names.filter((file) => /\.(jpe?g|png)$/i.test(file)),
      texts: names.filter((file) => file.endsWith('.txt')),
      read: async (file) => ({ text: this.files.get(file), sure: true }),
    });
    const result = readInfo(about.texts, { knownTags: ['montagna', 'lago'], ...about });
    return {
      ...about,
      ...result,
      notes: [...about.notes, ...result.notes],
      problems: about.doubt ? [about.doubt, ...result.asked] : result.problems,
    };
  }

  /** The lines about photograph k: right, careless, with private words in them, at times asking to wait. */
  block(k, { whole = false } = {}) {
    const { chance, pick, up } = this;
    const id = `${k}v${this.version}`;
    const name = (one) =>
      pick([one, one, one.toUpperCase(), `- ${one}`, `**${one}**`, `📍 ${one}`]) + pick([': ', ': ', ':', ' = ', '： ']);
    const lines = [
      ...(whole || chance(0.9) ? [`${name('titolo')}Titolo${id} ${pick(['Alba', 'Torre - di notte', 'Alba: il sole'])}`] : []),
      ...(whole || chance(0.9)
        ? [`${name('descrizione')}Descrizione${id} di tre cime: una in luce${chance(0.2) ? `\ncontinua${id} sotto` : ''}`]
        : []),
      ...(chance(0.6) ? [`${name(pick(['luogo', 'località']))}Luogo${id}`] : []),
      ...(chance(0.5) ? [`${name('temi')}montagna, lago`] : []),
      ...(chance(0.1) ? [`${name('didascalia')}Didascalia${id} lunga`] : []),
      ...(chance(0.05) ? [pick(['luogo:', 'temi:'])] : []),
    ];
    const add = (line) => lines.splice(up(lines.length + 1), 0, line);
    if (chance(0.12))
      add(pick([`nota: Segreto${id}`, `Segreto${id} da Mario`, `Segreto${id}: 40 euro`, `luoghi Segreto${id}`, `# Segreto${id}`]));
    const wait = chance(0.06);
    if (wait) add(pick(WAIT));
    return { text: chance(0.03) ? lines.join(' ').replaceAll('\n', ' ') : lines.join(chance(0.05) ? '\n\n' : '\n'), wait };
  }

  upload() {
    const { chance, pick, up } = this;
    const waiting = [...this.who.keys()];
    const known = new Set(waiting.map((file) => file.toLowerCase()));
    this.version += 1;
    const brought = [];
    for (let n = pick([1, 1, 1, 2, 2, 3]); n > 0; n -= 1) {
      let file;
      do {
        const name = chance(0.1) ? pick(['Foto 1', 'foto-alba', 'alba', 'lago', 'image', '2. alba']) : `DSCF${1 + up(6)}`;
        file = `${chance(0.1) ? 'viaggio/' : ''}${name}${pick(['.jpg', '.jpg', '.JPG', '.jpeg', '.png'])}`;
      } while (known.has(file.toLowerCase()));
      known.add(file.toLowerCase());
      brought.push([file, (this.photos += 1)]);
    }
    const several = brought.length > 1;
    const slip = chance(0.12);
    const under = several && chance(0.05);
    const parts = [];
    const spoken = new Map(); // number -> does it ask to wait
    for (const [file, k] of brought) {
      if (chance(0.1) && !under) continue; // without words. (With the names below the words nobody could tell whose they are.)
      // Where a name may be missing the words are whole: a place alone, under another name, is that one's for anybody.
      const { text, wait } = this.block(k, { whole: slip });
      let name = several || chance(0.2) ? pick([file, base(file), base(file), `Foto: ${base(file)}`, `## ${base(file)}`]) : '';
      let beside = false;
      if (name && slip && chance(0.5)) {
        // Wrong, missing, or the one of a photograph that was here already, copied from the time before.
        name = pick([
          name.replace(/\d/, '9'),
          '',
          `${name} e altro`,
          base(file).replace(/\.\w+$/, ''),
          ...(waiting.length ? [pick(waiting)] : []),
        ]);
      } else if (name && chance(0.05)) {
        name += pick([' (non pubblicare ancora)', ' nascosta: sì']);
        beside = true;
      }
      parts.push(under ? `${text}\n${name}` : name ? `${name}\n${text}` : text);
      spoken.set(k, wait || beside);
    }
    let other; // words for one that was waiting already, under its whole name
    if (!several && parts.length && waiting.length && chance(0.15)) {
      const [[file, k]] = brought;
      const [mine, its] = [this.block(k), pick(waiting)];
      const { text, wait } = this.block(this.who.get(its), { whole: true });
      parts.splice(0, 1, `${file}\n${mine.text}`, `${its}\n${text}`);
      spoken.set(k, mine.wait);
      other = [this.who.get(its), wait];
    }
    // A request for all of them: at the beginning, at the end, or above a name in the middle, where it is for that one but
    // the one before cannot know it.
    const all = several && parts.length && chance(0.09) && pick(['above', 'below', ...(parts[1] ? ['between'] : [])]);
    if (all === 'below') parts.push(pick(['Non pubblicarle ancora, aspetto il permesso', 'nascosta: sì', 'Da non mettere online']));
    if (all === 'between') parts[1] = `${pick(['Questa non pubblicarla ancora:', 'nascosta: sì'])}\n${parts[1]}`;
    const heading = several && parts.length && chance(0.12) && pick(['Viaggio in Cina', 'luogo: Ovunque', '# non pubblicare']);
    const above = all === 'above' ? pick(WAIT_ALL) : heading;
    const title = chance(0.05) ? pick(WAIT_TITLE) : chance(0.08) ? pick(['Nuove foto', 'Prima neve']) : 'Add files via upload';
    const message = [title, above, ...parts].filter(Boolean).join('\n\n');
    const changes = brought.map(([file]) => [file, `image ${this.version} ${file}`]);
    let note = '';
    if (chance(0.06) && !slip) {
      const [[file, k]] = brought;
      const { text, wait } = this.block(k, { whole: true });
      const name = chance(0.5) ? `${file}.txt` : file.replace(/\.\w+$/, '.txt');
      if (!this.files.has(name)) {
        changes.push([name, text]);
        note = text;
        spoken.set(k, spoken.get(k) || wait);
      }
    }
    this.commit(message, changes);
    const everyone = Boolean(all) || WAIT_TITLE.includes(title);
    for (const [file, k] of brought) {
      this.who.set(file, k);
      if (spoken.has(k) || everyone) this.last.set(k, { text: `${message}\n${note}`, wait: spoken.get(k) || everyone });
    }
    if (other) this.last.set(other[0], { text: message, wait: other[1] });
  }

  /** Opens the page of a photograph that waits, reads it, completes it and saves it. */
  async answer() {
    const { chance, pick } = this;
    const file = pick([...this.who.keys()]);
    const k = this.who.get(file);
    this.version += 1;
    const id = `${k}v${this.version}`;
    const { page, lines } = await this.look(file);
    const mine = [...lines.matchAll(WORDS)].every(([, , number]) => Number(number) === k);
    let text = (mine ? lines : 'titolo:\ndescrizione:\n')
      .replace(/^titolo:$/m, `titolo: Titolo${id}`)
      .replace(/^descrizione:$/m, `descrizione: Descrizione${id}`)
      .replace(/^nascosta:$/m, `nascosta: ${pick(['sì', 'no', 'no'])}`);
    if (chance(0.4)) text = text.replace(/^nascosta: sì\n/m, '');
    else if (chance(0.06)) text = `${text.replace(/^nascosta: .*\n/m, '')}nascosta: sì\n`;
    if (this.files.get(page.path) === text) text += '\n';
    const box = chance(0.1) ? pick([...WAIT, `${file}\nnascosta: sì`, 'Ecco le righe', 'pellicola: Velvia', '# nascosta: sì']) : '';
    const title = chance(0.04) ? pick(WAIT_TITLE) : `Create ${base(page.path)}`;
    const message = box ? `${title}\n\n${box}` : title;
    this.commit(message, [[page.path, text]]);
    const wait = /^nascosta: sì/m.test(`${text}\n${box}`) || WAIT.includes(box) || WAIT_TITLE.includes(title);
    this.last.set(k, { text: `${message}\n${text}`, wait });
  }

  /** The same file again: only to write its lines, or because this version is better. */
  again() {
    const { chance, pick } = this;
    const file = pick([...this.who.keys()]);
    this.version += 1;
    const same = chance(0.5);
    const words = chance(0.6) && this.block(this.who.get(file));
    const named = (same && this.who.size > 1) || chance(0.3);
    const message = ['Add files via upload', ...(words ? [`${named ? `${file}\n` : ''}${words.text}`] : [])].join('\n\n');
    this.commit(message, same ? [] : [[file, `image ${this.version}`]]);
    if (words) this.last.set(this.who.get(file), { text: message, wait: words.wait });
  }

  /** Something that has to do with no photograph, but may name one. */
  elsewhere() {
    const file = this.chance(0.5) && this.pick([...this.who.keys()]);
    this.version += 1;
    const message = `Update README.md\n\n${file ? `${file}\n` : ''}nascosta: sì`;
    this.commit(message, [['README.md', String(this.version)]]);
    if (file) this.last.set(this.who.get(file), { text: message, wait: true });
  }

  remove() {
    const file = this.pick([...this.who.keys()]);
    this.commit(`Delete ${base(file)}`, [[file, null], ...(this.chance(0.5) ? [[`${file}.txt`, null]] : [])]);
    this.who.delete(file);
  }

  /** What the workflow does: publishes what can go, and files it away. */
  async publish(count) {
    const gone = [];
    for (const [file, k] of this.who) {
      const { info, problems, notes, note, page, lines } = await this.look(file);
      const story = (what) => `${file} (${k}): ${what}\n${JSON.stringify(info)}\n\n${this.told.join('\n')}`;
      const words = this.last.get(k);
      if (problems.length) {
        count.waits += 1;
        // A yes to its page settles it, but for what only the person knows.
        const after = new Story(this);
        Object.assign(after, { files: new Map(this.files), commits: [...this.commits] });
        after.commit('Create x', [[page.path, this.files.get(page.path) === lines ? `${lines}\n` : lines]]);
        const left = (await after.look(file)).problems;
        const fair = /^(manca |il titolo è di |la descrizione è di |dopo «nascosta:»|hai scritto «nascosta: sì»)/;
        assert.deepEqual(left.filter((why) => !fair.test(why)), [], story(`the page does not settle it:\n${lines}`)); // prettier-ignore
        continue;
      }
      count.published += 1;
      gone.push([file, null], ...(note ? [[note, null]] : []), [`pubblicate/${k}.jpg`, 'x']);
      const out = JSON.stringify(info);
      assert.ok(words, story('published without words'));
      assert.ok(!words.wait, story('published although it was asked to wait'));
      for (const [word, kind, number] of out.matchAll(WORDS)) {
        assert.equal(Number(number), k, story(`published with the words of another, ${word}`));
        assert.ok(words.text.includes(word), story(`published with old words, ${word}`));
        assert.ok(kind !== 'Segreto' || allowed(words.text, word), story(`a private line was published, ${word}`));
      }
      const heard = `${out}\n${notes.join('\n')}`.toLowerCase();
      for (const line of words.text.split('\n').filter((one) => !one.trim().startsWith('#'))) {
        const [word, , number] = [...line.matchAll(WORDS)][0] ?? [];
        assert.ok(!word || Number(number) !== k || heard.includes(word.toLowerCase()), story(`«${line}» was lost in silence`));
      }
    }
    if (!gone.length) return;
    this.commit('Pubblicate: originali archiviati', gone);
    for (const [file] of gone) this.who.delete(file);
  }
}

test('in any story: whoever asks to wait is heard, each photograph has its own last words, nothing is lost or let out', async () => {
  const random = dice(20261228);
  const count = { published: 0, waits: 0 };
  for (let n = 0; n < 1000; n += 1) {
    const story = new Story(random);
    for (let steps = 3 + random.up(9); steps > 0; steps -= 1) {
      const next = story.who.size ? random.up(100) : 0;
      if (next < 40) story.upload();
      else if (next < 75) await story.answer();
      else if (next < 87) story.again();
      else if (next < 93) story.elsewhere();
      else story.remove();
      if (random.chance(0.7)) await story.publish(count); // several things may happen before the work begins
    }
    await story.publish(count);
  }
  assert.ok(count.published > 3500 && count.waits > 3500, `both ways were really tried: ${JSON.stringify(count)}`);
});
