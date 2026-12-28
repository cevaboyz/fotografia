// After the photographs have been prepared: sending them to the gallery, filing the originals away, telling the person.
// Real git repositories, a pretend ssh, and a small server that plays GitHub and the published gallery.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { goodNews, mark, orphanIssue, troubleIssue, waitingIssue, waitUntilLive } from '../../scripts/arrivo-avvisi.js';
import { ROOT } from '../../scripts/lib/config.js';

const run = promisify(execFile);
let tmp;
before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'consegna-'));
});
after(() => rm(tmp, { recursive: true, force: true }));

const git = async (dir, ...args) =>
  (await run('git', ['-C', dir, '-c', 'user.name=Prova', '-c', 'user.email=prova@example.com', ...args])).stdout.trim();

/** A repository on a "server" with some files in it, and a working copy of it. */
async function repository(name, files) {
  const server = path.join(tmp, `${name}.git`);
  const copy = path.join(tmp, name);
  await run('git', ['init', '-q', '--bare', '-b', 'main', server]);
  await run('git', ['clone', '-q', server, copy], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
  await put(copy, files, 'Inizio');
  await git(copy, 'push', '-q', 'origin', 'HEAD:main');
  return { server, copy };
}
async function put(dir, files, message) {
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), text);
  }
  await git(dir, 'add', '-A');
  await git(dir, 'commit', '-q', '-m', message);
}
/** Something that happens in a repository while a step is at work. */
async function meanwhile(server, name, files, message) {
  const other = path.join(tmp, name);
  await run('git', ['clone', '-q', server, other]);
  await put(other, files, message);
  await git(other, 'push', '-q', 'origin', 'HEAD:main');
}
async function results(name, files) {
  const dir = path.join(tmp, name);
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), text);
  }
  return dir;
}
const shell = (script, args, env) => run('bash', [path.join(ROOT, 'scripts', script), ...args], { env: { ...process.env, ...env } });
const CONFIG = JSON.stringify({ images: { sourceMaxBytes: 1000 } });
const outcome = async (out) => (await readFile(path.join(out, 'spedizione'), 'utf8')).trim();

test('sending: only the new photographs, on top of whatever changed in the gallery meanwhile', async () => {
  const { server, copy } = await repository('galleria', { 'photos/a.jpg': 'a', 'README.md': 'x', 'gallery.config.json': CONFIG });
  const out = await results('esito', {
    'photos/lago.jpg': 'lago',
    'photos/lago.yml': 'title: Lago',
    'photos/avanzo.yml': 'must stay here',
    files: 'photos/lago.jpg\nphotos/lago.yml\n',
    commit: 'Foto: Lago\n',
  });
  await meanwhile(server, 'altro', { 'README.md': 'y' }, 'Testi');
  await shell('arrivo-spedisci.sh', [copy, out], { GALLERIA_URL: server });
  assert.equal(await outcome(out), 'ok');
  assert.deepEqual((await git(server, 'log', '--format=%s', 'main')).split('\n'), ['Foto: Lago', 'Testi', 'Inizio']);
  assert.deepEqual((await git(server, 'show', '--name-only', '--format=', 'main')).split('\n'), ['photos/lago.jpg', 'photos/lago.yml']);

  // Only this step run again: the photographs are there already, nothing is sent twice.
  const again = path.join(tmp, 'ancora');
  await run('git', ['clone', '-q', server, again]);
  await shell('arrivo-spedisci.sh', [again, out], { GALLERIA_URL: server });
  assert.equal((await git(server, 'log', '--format=%s', 'main')).split('\n').length, 3);
});

test('sending: a list with anything but photographs is refused', async () => {
  const { server, copy } = await repository('galleria-lista', { 'photos/a.jpg': 'a', 'gallery.config.json': CONFIG });
  for (const name of ['.github/workflows/x.yml', 'photos/../scripts/x.jpg', 'photos/Lago.jpg', '/etc/passwd', 'photos/x.html']) {
    const out = await results('esito-lista', { files: `photos/a.jpg\n${name}\n`, commit: 'x', 'photos/a.jpg': 'b' });
    await assert.rejects(shell('arrivo-spedisci.sh', [copy, out], { GALLERIA_URL: server }), /non ci sono solo foto/, name);
    assert.equal(await outcome(out), 'altro');
  }
  assert.equal(await git(server, 'log', '--format=%s', 'main'), 'Inizio');
});

test('sending: nothing but the image enters a public history, whatever the other machine says', async () => {
  const { server, copy } = await repository('galleria-serratura', { 'photos/a.jpg': 'a', 'gallery.config.json': CONFIG });
  const marks = ['Exif\0\0MM', 'http://ns.adobe.com/xap/1.0/', 'ICC_PROFILE\0', 'Photoshop 3.0\0', 'x'.repeat(1001)];
  for (const mark of marks) {
    const image = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x80]), Buffer.from(mark), Buffer.from([0xfe, 0x00])]);
    const out = await results('esito-serratura', { files: 'photos/a.jpg\n', commit: 'x', 'photos/a.jpg': image });
    await assert.rejects(shell('arrivo-spedisci.sh', [copy, out], { GALLERIA_URL: server }), /altro oltre all'immagine/, mark.slice(0, 20));
  }
  assert.equal(await git(server, 'log', '--format=%s', 'main'), 'Inizio');
});

test('the key: told apart when it is missing, refused or read-only, and never left around', async () => {
  const { copy } = await repository('galleria-chiave', { 'photos/a.jpg': 'a' });
  const bin = path.join(tmp, 'bin');
  await mkdir(bin);
  await writeFile(
    path.join(bin, 'ssh'),
    '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > "$SEEN"\nenv >> "$SEEN"\necho "$SAYS" >&2\nexit 255\n',
  );
  await chmod(path.join(bin, 'ssh'), 0o755);
  const secret = '-----BEGIN OPENSSH PRIVATE KEY-----\nc2VncmV0bw\n-----END OPENSSH PRIVATE KEY-----';
  const seen = path.join(tmp, 'seen');
  const work = path.join(tmp, 'work');
  await mkdir(work);
  const attempt = async (env) => {
    const out = await results('esito-chiave-prova', { files: '', commit: '' }); // nothing to send: the key is only tried
    await assert.rejects(
      shell('arrivo-spedisci.sh', [copy, out], {
        GALLERIA: 'io/foto',
        PATH: `${bin}:${process.env.PATH}`,
        TMPDIR: work,
        // Only what is written here: a machine may have its own idea of where github.com is.
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_COUNT: '0',
        SEEN: seen,
        SAYS: '',
        ...env,
      }),
    );
    return outcome(out);
  };
  assert.equal(await attempt({ CHIAVE_GALLERIA: '' }), 'chiave-manca');
  const withKey = { CHIAVE_GALLERIA: secret };
  assert.equal(await attempt({ ...withKey, SAYS: 'git@github.com: Permission denied (publickey).' }), 'chiave-rifiutata');
  assert.equal(await attempt({ ...withKey, SAYS: 'ERROR: Permission to io/foto.git denied to deploy key' }), 'chiave-rifiutata');
  assert.equal(await attempt({ ...withKey, SAYS: 'Load key "/tmp/x/key": error in libcrypto' }), 'chiave-rifiutata');
  assert.equal(
    await attempt({ ...withKey, SAYS: 'ERROR: The key you are authenticating with has been marked as read only.' }),
    'chiave-sola-lettura',
  );
  assert.equal(await attempt({ ...withKey, SAYS: 'Host key verification failed.' }), 'server');
  assert.equal(
    await attempt({ ...withKey, SAYS: 'remote: error: GH013: Repository rule violations found for refs/heads/main.' }),
    'regole',
  );
  // ssh gets the name of a file, and nobody but GitHub is trusted; the key is in no argument, variable or leftover file.
  const passed = await readFile(seen, 'utf8');
  assert.match(passed, /StrictHostKeyChecking=yes[\s\S]*scripts\/github-known-hosts/);
  assert.doesNotMatch(passed, /c2VncmV0bw/);
  assert.deepEqual(await readdir(work), []);
});

test('with nothing to send, a good key is only tried', async () => {
  const { server, copy } = await repository('galleria-prova', { 'photos/a.jpg': 'a' });
  const out = await results('esito-prova', { files: '', commit: 'Foto: 0' });
  const { stdout } = await shell('arrivo-spedisci.sh', [copy, out], { GALLERIA_URL: server });
  assert.match(stdout, /La chiave della galleria funziona/);
  assert.equal(await outcome(out), 'ok');
  assert.equal(await git(server, 'log', '--format=%s', 'main'), 'Inizio');
});

test('whoever changes his mind in time is heard: if something has changed since the preparation, nothing goes', async () => {
  const gallery = await repository('galleria-ripensata', { 'photos/a.jpg': 'a', 'gallery.config.json': CONFIG });
  const inbox = await repository('privato-ripensato', { 'x.jpg': 'originale' });
  const head = await git(inbox.copy, 'rev-parse', 'HEAD');
  const out = await results('esito-ripensato', {
    'photos/lago.jpg': 'lago',
    'photos/lago.yml': 'title: Lago',
    files: 'photos/lago.jpg\nphotos/lago.yml\n',
    commit: 'Foto: Lago\n',
    moves: `x.jpg\0${await git(inbox.copy, 'rev-parse', 'HEAD:x.jpg')}\0pubblicate/lago.jpg\0`,
    'arrivo.json': JSON.stringify({ head }),
  });
  await put(inbox.copy, { 'x.jpg.txt': 'nascosta: sì' }, 'Create x.jpg.txt');
  await git(inbox.copy, 'push', '-q', 'origin', 'HEAD:main');
  const send = () => shell('arrivo-spedisci.sh', [gallery.copy, out, inbox.copy], { GALLERIA_URL: gallery.server });
  const fileAway = () => shell('arrivo-archivia.sh', [inbox.copy, out], { ARRIVO_URL: inbox.server, GITHUB_TOKEN: 'x' });
  const { stdout } = await send(); // not a failure: the next run is already in line
  assert.match(stdout, /se ne occupa la prossima esecuzione/);
  assert.equal(await outcome(out), 'superata');
  await fileAway();
  assert.equal(await git(gallery.server, 'log', '--format=%s', 'main'), 'Inizio');
  assert.equal(await git(inbox.server, 'show', 'main:x.jpg'), 'originale');

  // Prepared again on what is there now, it goes.
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ head: await git(inbox.copy, 'rev-parse', 'HEAD') }));
  await send();
  await fileAway();
  assert.equal(await outcome(out), 'ok');
  assert.equal(await git(gallery.server, 'log', '-1', '--format=%s', 'main'), 'Foto: Lago');
  assert.equal(await git(inbox.server, 'show', 'main:pubblicate/lago.jpg'), 'originale');
});

test('filing away: the originals move, the texts go, what has arrived meanwhile stays', async () => {
  const { server, copy } = await repository('privato', {
    'README.md': 'x',
    'viaggio/Lago Nero è.JPG': 'originale',
    'viaggio/lago nero è.txt': 'titolo: Lago',
    'pubblicate/lago.jpg': 'un originale di prima',
    'aspetta.jpg': 'manca qualcosa',
    'rifatta.jpg': 'prima versione',
    'rifatta.txt': 'titolo: Rifatta',
  });
  const entry = async (from, to = '') => `${from}\0${await git(copy, 'rev-parse', `HEAD:${from}`)}\0${to}\0`;
  const moves =
    (await entry('viaggio/Lago Nero è.JPG', 'pubblicate/lago.jpg')) +
    (await entry('viaggio/lago nero è.txt')) +
    (await entry('rifatta.jpg', 'pubblicate/rifatta.jpg')) +
    (await entry('rifatta.txt'));
  const out = await results('esito-archivio', { moves });
  // A new photograph, and a better version of one that has just gone: that version has never been online.
  await meanwhile(server, 'privato-altro', { 'nuova.jpg': 'appena arrivata', 'rifatta.jpg': 'seconda versione' }, 'Add files via upload');

  await shell('arrivo-archivia.sh', [copy, out], { ARRIVO_URL: server, GITHUB_TOKEN: 'x' });
  assert.deepEqual((await git(server, 'ls-tree', '-r', '--name-only', 'main')).split('\n'), [
    'README.md',
    'aspetta.jpg',
    'nuova.jpg',
    'pubblicate/lago-2.jpg',
    'pubblicate/lago.jpg',
    'rifatta.jpg',
    'rifatta.txt',
  ]);
  assert.equal(await git(server, 'show', 'main:pubblicate/lago-2.jpg'), 'originale');
  assert.equal(await git(server, 'show', 'main:pubblicate/lago.jpg'), 'un originale di prima');
  assert.equal(await git(server, 'show', 'main:rifatta.jpg'), 'seconda versione');
  // Once more: there is nothing left to do, and nothing is done.
  await shell('arrivo-archivia.sh', [copy, out], { ARRIVO_URL: server, GITHUB_TOKEN: 'x' });
  assert.equal((await git(server, 'log', '--format=%s', 'main')).split('\n').length, 3);
  // Files go to one place only.
  const elsewhere = await results('esito-altrove', { moves: await entry('README.md', '.github/workflows/x.yml') });
  await assert.rejects(shell('arrivo-archivia.sh', [copy, elsewhere], { ARRIVO_URL: server, GITHUB_TOKEN: 'x' }), /non archivio in/);
});

const SHA = 'ab'.repeat(20);
const context = { repository: 'io/arrivo', gallery: 'io/foto', who: 'andrea', runUrl: 'https://github.com/io/arrivo/actions/runs/1' };
const WAITS = {
  name: 'Lago_1.jpg',
  photo: 'viaggio/Lago_1.jpg',
  sha: SHA,
  reasons: ['manca la descrizione (una frase)', 'altro'],
  template: 'titolo: Lago\ndescrizione:\n',
  page: { path: 'viaggio/Lago_1.jpg.txt', exists: false },
};
const linkIn = (body, label) => new URL(new RegExp(`\\[${label}\\]\\(([^)\\s]+)\\)`).exec(body)[1]);

test('the message for a photograph that waits leads to a page ready to be filled in', () => {
  const { title, body } = waitingIssue(WAITS, context);
  assert.equal(title, 'Lago_1.jpg: manca la descrizione');
  assert.match(body, /^@andrea \*\*Lago\\_1\.jpg\*\*/); // named, so that GitHub sends a notice; the name of a file is not markup
  const link = linkIn(body, 'Completa qui');
  assert.equal(link.origin + link.pathname, 'https://github.com/io/arrivo/new/main');
  assert.equal(link.searchParams.get('filename'), 'viaggio/Lago_1.jpg.txt');
  assert.equal(link.searchParams.get('value'), WAITS.template);
  assert.ok(body.includes(mark('viaggio/Lago_1.jpg')));
  // Parentheses would close the link before its end; words that are too long for an address are only shown.
  const odd = { ...WAITS, photo: 'x).jpg', name: 'x).jpg', template: 'titolo: Lago :) (alba)\n```\n# nota\n' };
  assert.equal(linkIn(waitingIssue(odd, context).body, 'Completa qui').searchParams.get('value'), odd.template);
  assert.match(waitingIssue(odd, context).body, /````text\n[\s\S]*\n````\n\nLe righe che cominciano con #/);
  const long = waitingIssue({ ...WAITS, template: `descrizione: ${'è '.repeat(20000)}` }, context).body;
  assert.equal(linkIn(long, 'Completa qui').searchParams.get('value'), null);
  assert.ok(long.length < 10000);
  // The text file is there already: it is corrected, not created again.
  const there = { ...WAITS, page: { path: 'Lago 1.txt', exists: true } };
  assert.match(waitingIssue(there, context).body, /\[Correggi qui\]\([^)]*\/edit\/main\/Lago%201\.txt\)/);
  assert.match(waitingIssue({ ...there, confirm: true }, context).body, /aggiungi una riga vuota in fondo/);
  // An answer to the message is read by nobody, and the notice by mail invites to give one.
  assert.match(body, /Una risposta scritta qui sotto non la leggo/);
  // What is wrong is the file: its lines are there to be used again, not to be confirmed.
  const broken = { ...WAITS, broken: true, reasons: ["non riesco ad aprire l'immagine (x)"] };
  const same = waitingIssue(broken, context).body;
  assert.match(same, /\/upload\/main\/viaggio\) con queste righe\. Se il nome non è identico[\s\S]*\/delete\/main\/viaggio\/Lago_1\.jpg/);
  assert.match(same, /```text\ntitolo: Lago\n/);
  assert.doesNotMatch(same, /Completa qui/);
  const raw = waitingIssue({ ...broken, photo: 'x.raf', reasons: ['è un RAW'], template: 'titolo:\ndescrizione:\n' }, context).body;
  assert.match(raw, /Esportala in JPEG e \[caricala\][^)]*\) con le sue righe, poi \[cancella questo file\][^)]*x\.raf\)/);
  assert.match(raw, /Quando questo file non c'è più[\s\S]*chiudo io/);
  assert.doesNotMatch(raw, /```/);
  const film = waitingIssue({ ...WAITS, photo: 'x.mov', page: undefined, template: '' }, context).body;
  assert.match(film, /Se è una foto[\s\S]*\/delete\/main\/x\.mov/);
  assert.match(body, /Quando sarà online chiudo io[\s\S]*\/delete\/main\/viaggio\/Lago_1\.jpg/); // there is always a way out
  assert.match(orphanIssue('DSCF9.txt', context).body, /docs\/AGGIUNGERE-FOTO\.md#modificare/);
});

test('what is wrong with the delivery is called by its name', () => {
  const said = (reason) => troubleIssue(reason, context);
  assert.match(said('chiave-manca').title, /Manca la chiave/);
  assert.match(said('chiave-rifiutata').title, /non funziona/);
  assert.match(said('chiave-sola-lettura').body, /chiave nuova[\s\S]*Allow write access[\s\S]*cancella la vecchia/);
  assert.match(said('server').body, /github-known-hosts/);
  assert.match(said('regole').body, /Bypass list/);
  assert.match(said('pubblico').title, /pubblico: gli originali si vedono/);
  assert.match(said('qualunque').body, /actions\/runs\/1/);
  const wrong = troubleIssue('galleria', {
    ...context,
    problem: ['prova-uno.yml: un testo che contiene i due punti va messo tra virgolette'],
  });
  assert.match(
    wrong.body,
    /due punti[\s\S]*\[Correggi prova-uno\.yml\]\(https:\/\/github\.com\/io\/foto\/edit\/main\/photos\/prova-uno\.yml\)/,
  );
  for (const reason of ['chiave-manca', 'preparazione', 'vecchia', 'altro'])
    assert.match(said(reason).body, /^@andrea [\s\S]*Le foto che sono ancora qui restano in attesa, non si è perso nulla/);
});

/** Plays GitHub (issues and comments of a repository) and the published gallery. */
async function pretend(photos, issues = []) {
  const calls = [];
  const state = { photos, issues, comments: {}, refuses: () => false, faults: 0 };
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const answer = (data, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const url = new URL(request.url, 'http://x');
    if (url.pathname === '/manifest.json') return answer({ schema: 1, photos: state.photos });
    if (state.faults > 0) {
      state.faults -= 1;
      return answer({}, 502);
    }
    if (request.method === 'GET' && url.pathname.includes('/commits/')) return answer(state.comments[url.pathname] ?? []);
    if (request.method === 'GET')
      return answer(url.searchParams.get('page') === '1' ? state.issues.filter((issue) => issue.state !== 'closed') : []);
    const body = JSON.parse(text);
    if (state.refuses(body)) return answer({}, 422);
    calls.push({ method: request.method, where: url.pathname.replace('/repos/io/arrivo', ''), body, token: request.headers.authorization });
    if (url.pathname.includes('/commits/')) (state.comments[url.pathname] ??= []).push(body);
    if (request.method === 'POST' && url.pathname.endsWith('/issues'))
      state.issues.push({ number: 100 + state.issues.length, state: 'open', ...body });
    if (request.method === 'PATCH')
      Object.assign(
        state.issues.find(({ number }) => url.pathname.endsWith(`/${number}`)),
        body,
      );
    return answer({});
  });
  await new Promise((resolve) => server.unref().listen(0, '127.0.0.1', resolve)); // unref: a test that fails must end too
  const said = () => calls.map(({ method, where }) => `${method} ${where}`);
  return { calls, said, state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
const site = { origin: 'https://www.example.com', path: '/fotografia/' };
const shown = { title: { it: 'Lago [blu]', en: '' }, alt: { it: 'Un lago', en: '' }, location: 'Gleno', tags: ['bianco-e-nero'] };
const READY = {
  photo: 'a.jpg',
  name: 'a.jpg',
  sha: SHA,
  id: 'lago',
  title: 'Lago [blu]',
  hidden: false,
  already: false,
  shown,
  hash: 'aa',
  notes: ['una nota'],
};
const TOWER = {
  ...READY,
  photo: 'b.jpg',
  name: 'b.jpg',
  id: 'torre',
  hash: 'bb',
  shown: { title: { it: 'Torre' }, alt: { it: 'Una torre' } },
  notes: [],
};
const entry = ({ id, hash, shown: texts }) => ({ id, ...texts, sources: { webp: [{ src: `media/${id}/${id}-480.${hash}.webp` }] } });
const tell = (out, { url }, env = {}) =>
  run('node', ['scripts/arrivo-avvisi.js', out], {
    cwd: ROOT,
    env: {
      ...process.env,
      GITHUB_TOKEN: 'segreto',
      GITHUB_REPOSITORY: 'io/arrivo',
      GITHUB_ACTOR: 'andrea',
      GALLERIA: 'io/foto',
      PRIVATO: 'true',
      GITHUB_API_URL: url,
      MANIFEST_URL: `${url}/manifest.json`,
      ...env,
    },
  });
const arrivo = (lists) => JSON.stringify({ head: 'fff', site, ready: [], stopped: [], orphans: [], unheard: [], ...lists });

test('telling: one issue for each photograph that waits, one message for each upload that is online', async () => {
  const old = { number: 7, state: 'open', title: 'b.jpg: manca il titolo', body: `...${mark('b.jpg')}` };
  const gone = { number: 8, state: 'open', title: 'tolta.jpg: manca il titolo', body: `...${mark('tolta.jpg')}` };
  const mine = { number: 9, state: 'open', title: 'Una mia nota', body: 'da non toccare' };
  const github = await pretend([entry(READY), entry(TOWER)], [old, gone, mine]);
  const second = { ...READY, photo: 'c.jpg', name: 'c.jpg' };
  const out = await results('esito-avvisi', {
    'arrivo.json': arrivo({ ready: [READY, TOWER, second], stopped: [WAITS] }),
    spedizione: 'ok\n',
  });
  await tell(out, github);
  assert.deepEqual(github.said(), [
    'POST /issues', // the one that waits
    'POST /issues/8/comments', // no longer there
    'PATCH /issues/8',
    'POST /issues/7/comments', // it waited, now it is online: it is said there, and only there
    'PATCH /issues/7',
    `POST /commits/${SHA}/comments`,
  ]);
  const { body } = github.calls.at(-1).body;
  assert.match(body, /^@andrea \*\*Online:\*\* \[Lago \\\[blu\\\]\]\(https:\/\/www\.example\.com\/fotografia\/#foto=lago\)\n/);
  // The texts as they are now, so that a mistake is seen at once, and where to put it right.
  assert.match(
    body,
    /- descrizione: Un lago\n- luogo: Gleno\n- temi: bianco e nero\n- una nota\n\n\[Correggi i testi\]\(https:\/\/github\.com\/io\/foto\/edit\/main\/photos\/lago\.yml\)/,
  );
  assert.equal(body.match(/Online/g).length, 2, 'two photographs of the same upload, one message');
  assert.match(github.calls[3].body.body, /Torre[\s\S]*luogo: non indicato\n- temi: nessuno/);
  assert.ok(github.calls.every(({ token }) => token === 'Bearer segreto'));

  // At the next run, about something else, the same photograph still waits: nothing is said twice.
  const again = async (lists) => {
    github.calls.length = 0;
    await writeFile(path.join(out, 'arrivo.json'), arrivo(lists));
    await tell(out, github);
    return github.said();
  };
  assert.deepEqual(await again({ stopped: [WAITS] }), []);
  // But whoever has just done something about it gets an answer, even if it is the same.
  assert.deepEqual(await again({ head: SHA, stopped: [WAITS] }), ['POST /issues/103/comments']);
  assert.match(github.calls[0].body.body, /^@andrea \*\*Lago\\_1\.jpg\*\* aspetta ancora:\n\n- manca la descrizione/);
  // And a new reason is told too.
  assert.deepEqual(await again({ stopped: [{ ...WAITS, reasons: ['manca il titolo'] }] }), [
    'PATCH /issues/103',
    'POST /issues/103/comments',
  ]);
  // A text without its photograph has an issue of its own, closed when the photograph or the text is no longer alone.
  assert.deepEqual(await again({ orphans: ['DSCF9.txt'] }), ['POST /issues', 'POST /issues/103/comments', 'PATCH /issues/103']);
  assert.deepEqual(await again({}), ['POST /issues/104/comments', 'PATCH /issues/104']);
  assert.match(github.calls[0].body.body, /o è andato nella galleria[\s\S]*o è stato tolto o rinominato/);
  // Lines that say of no photograph: an answer on the commit that has them, once.
  assert.deepEqual(await again({ unheard: [SHA] }), [`POST /commits/${SHA}/comments`]);
  assert.match(github.calls[0].body.body, /^@andrea nel riquadro ci sono delle righe che non dicono di quale foto parlano/);
  assert.deepEqual(await again({ unheard: [SHA] }), []);
  // Something has changed in the meantime: the run for that change will speak, this one says nothing.
  await writeFile(path.join(out, 'spedizione'), 'superata\n');
  assert.deepEqual(await again({ ready: [READY], stopped: [WAITS], orphans: ['x.txt'] }), []);
  github.close();
});

test('telling: a preparation that failed closes nothing, and a message refused does not take the others with it', async () => {
  const waits = { number: 7, state: 'open', title: 'x.jpg: manca il titolo', body: `...${mark('x.jpg')}` };
  const github = await pretend([], [waits]);
  const out = await results('esito-niente', { 'altro.txt': '' });
  github.state.faults = 1; // a question that GitHub does not answer is asked again
  await tell(out, github);
  assert.deepEqual(github.said(), ['POST /issues']);
  assert.match(github.calls[0].body.title, /non sono riuscito a prepararle/);

  // The gallery has an error of its own: which one, and where to put it right. The run does not look fine.
  github.calls.length = 0;
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site, problem: ['a.yml: due punti'] }));
  await assert.rejects(tell(out, github));
  assert.deepEqual(github.said(), ['PATCH /issues/101', 'POST /issues/101/comments']);
  assert.match(github.calls[0].body.body, /a\.yml: due punti/);
  // Only half of the work was run again: nothing was sent, and it is said.
  await assert.rejects(tell(out, github, { VECCHIA: 'true' }));
  assert.match(github.calls.at(-2).body.title, /solo metà del lavoro/);

  github.calls.length = 0;
  github.state.refuses = ({ title }) => title?.startsWith('Lago_1');
  await writeFile(path.join(out, 'arrivo.json'), arrivo({ stopped: [WAITS, { ...WAITS, photo: 'y.jpg', name: 'y.jpg' }] }));
  await assert.rejects(tell(out, github), /avviso non riuscito/);
  // The preparation works again, so its issue is closed; then the photographs, each on its own.
  assert.deepEqual(github.said(), [
    'POST /issues/101/comments',
    'PATCH /issues/101',
    'POST /issues',
    'POST /issues/7/comments',
    'PATCH /issues/7',
  ]);
  assert.match(github.calls[2].body.title, /^y\.jpg/);
  github.close();
});

test('telling: a key that is missing, and then works; a repository that is public', async () => {
  const github = await pretend([]);
  const out = await results('esito-chiave', { 'arrivo.json': arrivo({ ready: [READY] }), spedizione: 'chiave-manca\n' });
  await tell(out, github);
  assert.deepEqual(github.said(), ['POST /issues']);
  assert.match(github.calls[0].body.title, /Manca la chiave/);
  await tell(out, github); // tried again, still missing: an answer comes all the same
  assert.equal(github.said().at(-1), 'POST /issues/100/comments');
  await writeFile(path.join(out, 'arrivo.json'), arrivo({}));
  await writeFile(path.join(out, 'spedizione'), 'ok\n');
  await tell(out, github);
  assert.deepEqual(github.said().slice(-2), ['POST /issues/100/comments', 'PATCH /issues/100']);
  assert.match(github.calls.at(-2).body.body, /Ora la consegna funziona/);

  await tell(out, github, { PRIVATO: 'false' });
  assert.match(github.calls.at(-1).body.title, /pubblico: gli originali si vedono/);
  github.close();
});

test('a photograph is online when the gallery shows this version of it, with these texts; and not for ever', async () => {
  const before = { ...TOWER, hash: 'old' };
  const github = await pretend([entry(before)]);
  const manifest = `${github.url}/manifest.json`;
  const quick = (items, atMost = 5000) => waitUntilLive(items, manifest, { every: 30, atMost });
  setTimeout(() => github.state.photos.push(entry(READY)), 100);
  setTimeout(() => (github.state.photos[0] = entry(TOWER)), 200);
  const started = Date.now();
  assert.deepEqual([...(await quick([READY, TOWER]))].sort(), ['lago', 'torre']);
  assert.ok(Date.now() - started >= 180, 'it waited for the new version of the second one');
  // The same image with other words is another version too.
  const reworded = { ...TOWER, shown: { ...TOWER.shown, alt: { it: 'Una torre al tramonto' } } };
  assert.deepEqual([...(await quick([reworded], 80))], []);
  github.state.photos[0] = entry(reworded);
  assert.deepEqual([...(await quick([reworded]))], ['torre']);
  github.close();
  // A gallery that does not answer is asked again, then the answer is "not yet".
  assert.deepEqual([...(await quick([READY], 60))], []);
  assert.match(goodNews(READY, { site, gallery: 'io/foto', live: false }), /non la mostra ancora/);
  assert.match(goodNews({ ...READY, hidden: true }, { site, gallery: 'io/foto', live: false }), /nascosta come quella che ha sostituito/);
});
