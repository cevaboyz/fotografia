// After the photographs have been prepared: sending them to the gallery, filing the originals away, telling the person.
// Real git repositories, and a small server that plays GitHub and the published gallery.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { goodNews, mark, troubleIssue, waitingIssue, waitUntilLive } from '../../scripts/arrivo-avvisi.js';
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
async function results(name, files) {
  const dir = path.join(tmp, name);
  await mkdir(dir);
  for (const [file, text] of Object.entries(files)) await writeFile(path.join(dir, file), text);
  return dir;
}
const shell = (script, args, env) => run('bash', [path.join(ROOT, 'scripts', script), ...args], { env: { ...process.env, ...env } });

test('sending: only the new photographs, on top of whatever changed in the gallery meanwhile', async () => {
  const { server, copy } = await repository('galleria', { 'photos/a.jpg': 'a', 'README.md': 'x' });
  await writeFile(path.join(copy, 'photos/lago.jpg'), 'lago');
  await writeFile(path.join(copy, 'photos/lago.yml'), 'title: Lago');
  await writeFile(path.join(copy, 'photos/avanzo.tmp'), 'must stay here');
  const out = await results('esito', { files: 'photos/lago.jpg\nphotos/lago.yml\n', commit: 'Foto: Lago\n' });

  // Somebody publishes something else before the photographs get there.
  const other = path.join(tmp, 'altro');
  await run('git', ['clone', '-q', server, other]);
  await put(other, { 'README.md': 'y' }, 'Testi');
  await git(other, 'push', '-q', 'origin', 'HEAD:main');

  await shell('arrivo-spedisci.sh', [copy, out], { GALLERIA_URL: server, GALLERIA: 'x/y' });
  assert.equal((await readFile(path.join(out, 'spedizione'), 'utf8')).trim(), 'ok');
  assert.deepEqual((await git(server, 'log', '--format=%s', 'main')).split('\n'), ['Foto: Lago', 'Testi', 'Inizio']);
  assert.deepEqual((await git(server, 'show', '--name-only', '--format=', 'main')).split('\n'), ['photos/lago.jpg', 'photos/lago.yml']);
  assert.equal((await readFile(path.join(out, 'sha'), 'utf8')).trim(), await git(server, 'rev-parse', 'main'));
});

test('sending without the key says so, and touches nothing', async () => {
  const { copy } = await repository('galleria-senza-chiave', { 'photos/a.jpg': 'a' });
  const out = await results('esito-senza-chiave', { files: 'photos/a.jpg\n', commit: 'x\n' });
  await assert.rejects(
    shell('arrivo-spedisci.sh', [copy, out], { GALLERIA: 'x/y', CHIAVE_GALLERIA: '' }),
    /manca il secret CHIAVE_GALLERIA/,
  );
  assert.equal((await readFile(path.join(out, 'spedizione'), 'utf8')).trim(), 'chiave-manca');
  assert.equal(await git(copy, 'log', '--format=%s'), 'Inizio');
});

test('filing away: the originals move, the texts go, what has arrived meanwhile stays', async () => {
  const { server, copy } = await repository('privato', {
    'README.md': 'x',
    'viaggio/Lago Nero è.JPG': 'originale',
    'lago nero è.txt': 'titolo: Lago',
    'pubblicate/lago.jpg': 'un originale di prima',
    'aspetta.jpg': 'manca qualcosa',
  });
  const out = await results('esito-archivio', { moves: 'viaggio/Lago Nero è.JPG\0pubblicate/lago.jpg\0lago nero è.txt\0\0' });
  const other = path.join(tmp, 'privato-altro');
  await run('git', ['clone', '-q', server, other]);
  await put(other, { 'nuova.jpg': 'appena arrivata' }, 'Add files via upload');
  await git(other, 'push', '-q', 'origin', 'HEAD:main');

  await shell('arrivo-archivia.sh', [copy, out], { ARRIVO_URL: server, GITHUB_TOKEN: 'x' });
  assert.deepEqual((await git(server, 'ls-tree', '-r', '--name-only', 'main')).split('\n'), [
    'README.md',
    'aspetta.jpg',
    'nuova.jpg',
    'pubblicate/lago-2.jpg',
    'pubblicate/lago.jpg',
  ]);
  assert.equal(await git(server, 'show', 'main:pubblicate/lago-2.jpg'), 'originale');
  assert.equal(await git(server, 'show', 'main:pubblicate/lago.jpg'), 'un originale di prima');
  // Once more: there is nothing left to do, and nothing is done.
  await shell('arrivo-archivia.sh', [copy, out], { ARRIVO_URL: server, GITHUB_TOKEN: 'x' });
  assert.equal((await git(server, 'log', '--format=%s', 'main')).split('\n').length, 3);
});

const WAITS = {
  name: 'Lago_1.jpg',
  photo: 'viaggio/Lago_1.jpg',
  reasons: ['manca la descrizione (una frase)', 'altro'],
  template: 'titolo: Lago\ndescrizione:\n',
};

test('the message for a photograph that waits leads to a page ready to be filled in', () => {
  const { title, body } = waitingIssue(WAITS, 'io/arrivo');
  assert.equal(title, 'Lago_1.jpg: manca la descrizione');
  const link = new URL(/\*\*\[Completa qui\]\((\S+)\)\*\*/.exec(body)[1]);
  assert.equal(link.origin + link.pathname, 'https://github.com/io/arrivo/new/main');
  assert.equal(link.searchParams.get('filename'), 'viaggio/Lago_1.txt');
  assert.equal(link.searchParams.get('value'), WAITS.template);
  assert.match(body, /\*\*Lago\\_1\.jpg\*\*/); // the name of a file is not markup
  assert.ok(body.includes(mark('Lago_1.jpg')));
  // The text file is there already: it is corrected, not created again.
  assert.match(waitingIssue({ ...WAITS, note: 'Lago 1.txt' }, 'io/arrivo').body, /\/edit\/main\/Lago%201\.txt/);
  // What is not a photograph has no lines to fill in.
  assert.match(waitingIssue({ ...WAITS, photo: 'x.raf', reasons: ['è un RAW'], template: '' }, 'io/arrivo').body, /\/delete\/main\/x\.raf/);
  assert.match(troubleIssue('chiave-sola-lettura', { repository: 'io/arrivo', gallery: 'io/foto', runUrl: '' }).body, /Allow write access/);
});

/** Plays GitHub (issues and comments of a repository) and the published gallery. */
async function pretend(photos, issues = []) {
  const calls = [];
  const state = { photos, issues };
  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const answer = (data) => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const url = new URL(request.url, 'http://x');
    if (url.pathname === '/manifest.json') return answer({ schema: 1, photos: state.photos });
    if (request.method === 'GET') return answer(state.issues.filter((issue) => issue.state !== 'closed'));
    const body = JSON.parse(text);
    calls.push({ method: request.method, where: url.pathname.replace('/repos/io/arrivo', ''), body, token: request.headers.authorization });
    if (request.method === 'POST' && url.pathname.endsWith('/issues'))
      state.issues.push({ number: 100 + state.issues.length, state: 'open', ...body });
    if (request.method === 'PATCH')
      Object.assign(
        state.issues.find(({ number }) => url.pathname.endsWith(`/${number}`)),
        body,
      );
    return answer({});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { calls, state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
const site = { origin: 'https://www.example.com', path: '/fotografia/' };
const READY = {
  photo: 'a.jpg',
  name: 'a.jpg',
  sha: 'abc',
  id: 'lago',
  title: 'Lago [blu]',
  hidden: false,
  replaces: false,
  already: false,
  notes: ['una nota'],
};
const tell = (out, { url }) =>
  run('node', ['scripts/arrivo-avvisi.js', out], {
    cwd: ROOT,
    env: {
      ...process.env,
      GITHUB_TOKEN: 'segreto',
      GITHUB_REPOSITORY: 'io/arrivo',
      GALLERIA: 'io/foto',
      GITHUB_API_URL: url,
      MANIFEST_URL: `${url}/manifest.json`,
    },
  });

test('telling: one issue for each photograph that waits, one message for each upload that is online', async () => {
  const old = { number: 7, state: 'open', title: 'b.jpg: manca il titolo', body: `...${mark('b.jpg')}` };
  const gone = { number: 8, state: 'open', title: 'tolta.jpg: manca il titolo', body: `...${mark('tolta.jpg')}` };
  const mine = { number: 9, state: 'open', title: 'Una mia nota', body: 'da non toccare' };
  const github = await pretend([{ id: 'lago' }, { id: 'torre' }], [old, gone, mine]);
  const b = { ...READY, photo: 'b.jpg', name: 'b.jpg', id: 'torre', title: 'Torre', notes: [] };
  const out = await results('esito-avvisi', {
    'arrivo.json': JSON.stringify({ site, ready: [READY, b], stopped: [WAITS], orphans: [] }),
    spedizione: 'ok\n',
  });
  await tell(out, github);

  const said = github.calls.map(({ method, where }) => `${method} ${where}`);
  assert.deepEqual(said, [
    'POST /issues', // the one that waits
    'POST /issues/8/comments', // no longer there
    'PATCH /issues/8',
    'POST /issues/7/comments', // it waited, now it is online
    'PATCH /issues/7',
    'POST /commits/abc/comments',
  ]);
  assert.equal(
    github.calls.at(-1).body.body,
    '**Online:** [Lago \\[blu\\]](https://www.example.com/fotografia/#foto=lago)\n\n- una nota\n\n**Online:** [Torre](https://www.example.com/fotografia/#foto=torre)',
  );
  assert.ok(github.calls.every(({ token }) => token === 'Bearer segreto'));

  // The same photograph still waits at the next run: its issue is there, nothing is said twice.
  github.calls.length = 0;
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site, ready: [], stopped: [WAITS], orphans: [] }));
  await tell(out, github);
  assert.deepEqual(github.calls, []);
  github.close();
});

test('telling: when the key is missing the photographs wait and the person knows what to do', async () => {
  const github = await pretend([]);
  const out = await results('esito-chiave', {
    'arrivo.json': JSON.stringify({ site, ready: [READY], stopped: [], orphans: [] }),
    spedizione: 'chiave-manca\n',
  });
  await tell(out, github);
  assert.equal(github.calls.length, 1);
  assert.match(github.calls[0].body.title, /manca la chiave/);
  assert.match(github.calls[0].body.body, /non si è perso nulla/);
  // The gallery has a problem of its own: the preparation stopped, and says so.
  await writeFile(path.join(out, 'arrivo.json'), JSON.stringify({ site, ready: [], stopped: [], orphans: [] }));
  await writeFile(path.join(out, 'spedizione'), 'preparazione\n');
  await tell(out, github);
  assert.match(github.calls.at(-1).body.title, /non dipende da loro/);
  github.close();
});

test('waiting for the gallery: a new photograph by its name, a replaced one by its file, and not for ever', async () => {
  const entry = (id, src) => ({ id, sources: { webp: [{ src }] } });
  const github = await pretend([entry('torre', 'torre.1.webp')]);
  const manifest = `${github.url}/manifest.json`;
  setTimeout(() => github.state.photos.push(entry('lago', 'lago.1.webp')), 120);
  setTimeout(() => (github.state.photos[0] = entry('torre', 'torre.2.webp')), 240);
  const items = [{ id: 'lago' }, { id: 'torre', replaces: true }];
  const started = Date.now();
  assert.deepEqual([...(await waitUntilLive(items, manifest, { every: 40, atMost: 5000 }))].sort(), ['lago', 'torre']);
  assert.ok(Date.now() - started >= 200);
  assert.deepEqual([...(await waitUntilLive([{ id: 'mai' }], manifest, { every: 20, atMost: 100 }))], []);
  github.close();
  // A gallery that does not answer is asked again, then the answer is "not yet".
  assert.deepEqual([...(await waitUntilLive([{ id: 'x' }], manifest, { every: 20, atMost: 60 }))], []);
  assert.match(goodNews(READY, { site, gallery: 'io/foto', live: false }), /non la mostra ancora/);
  assert.match(goodNews({ ...READY, hidden: true }, { site, gallery: 'io/foto', live: false }), /nascosta come hai chiesto/);
});
