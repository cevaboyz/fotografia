// Tells the person how it went, in the private repository where the photographs were left:
//  - an issue for each photograph that waits, with what is missing and a link to a page ready to be filled in;
//  - a comment on the commit that brought a photograph, when it is online (and its issue, if there was one, is closed).
//
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=<private> GALLERIA=<gallery> node scripts/arrivo-avvisi.js <results>
//
// It holds a token, so it uses nothing but what comes with Node: no code from packages.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bare = (name) => name.replace(/\.[^.]+$/, '');
/** Text that a person wrote, or the name of a file, inside Markdown: shown as it is, never read as markup. */
const plain = (text) => String(text).replace(/[\\`*_[\]<>|~#]/g, '\\$&');
const list = (items) => items.map((item) => `- ${plain(item)}`).join('\n');

/** Which photograph an issue is about: written in it where a person does not see it. */
export const mark = (name) => `<!-- foto: ${encodeURIComponent(name)} -->`;

/** The issue for a photograph that waits. */
export function waitingIssue({ name, photo, note, reasons, template }, repository) {
  const page = `https://github.com/${repository}`;
  const lines = template && `\n\n\`\`\`text\n${template.trimEnd()}\n\`\`\``;
  const text = `${bare(photo)}.txt`.split('/').map(encodeURIComponent).join('/');
  let what;
  if (!template) {
    what = `Carica al suo posto un JPEG, poi [cancella questo file](${page}/delete/main/${photo.split('/').map(encodeURIComponent).join('/')}).`;
  } else if (note) {
    const file = note.split('/').map(encodeURIComponent).join('/');
    what = `**[Correggi qui](${page}/edit/main/${file})**: servono queste righe, riempi quelle vuote e premi «Commit changes».${lines}`;
  } else {
    what = `**[Completa qui](${page}/new/main?filename=${text}&value=${encodeURIComponent(template)})**: si apre una pagina con le righe già pronte. Riempi quelle vuote e premi «Commit changes».${lines}\n\nOppure carica di nuovo la foto e scrivi queste righe nel riquadro sotto il file.`;
  }
  const first = reasons[0].replace(/\s*\(.*$/, '');
  return {
    title: `${name}: ${first.length > 90 ? `${first.slice(0, 89)}…` : first}`,
    body: `La foto **${plain(name)}** è arrivata, ma non può ancora andare nella galleria:\n\n${list(reasons)}\n\n${what}\n\nQuando sarà online chiudo io questa segnalazione. Le altre foto non ne risentono.\n\n${mark(name)}`,
  };
}

const KEY_STEPS = (repository, gallery) =>
  `La chiave si crea una volta sola: le istruzioni sono nel [README](https://github.com/${repository}#una-volta-sola). La parte pubblica va in [Deploy keys](https://github.com/${gallery}/settings/keys) della galleria, con «Allow write access» acceso; la parte privata nel [secret](https://github.com/${repository}/settings/secrets/actions) \`CHIAVE_GALLERIA\` di questo repository.`;
const TROUBLE = {
  'chiave-manca': 'Manca la chiave che permette a questo repository di scrivere nella galleria.',
  'chiave-rifiutata': 'La galleria non riconosce la chiave: forse è stata tolta, o incollata solo in parte.',
  'chiave-sola-lettura': 'La chiave può leggere la galleria ma non scriverci: va aggiunta di nuovo con «Allow write access» acceso.',
};

/** The issue for photographs that are ready and could not be sent. */
export function troubleIssue(reason, { repository, gallery, runUrl }) {
  const known = TROUBLE[reason];
  const title = known
    ? 'Le foto sono pronte, ma manca la chiave della galleria'
    : reason === 'preparazione'
      ? 'Le foto aspettano: qualcosa non va, ma non dipende da loro'
      : 'Le foto sono pronte, ma la galleria non le ha accettate';
  return {
    title,
    body: `${known ? `${known}\n\n${KEY_STEPS(repository, gallery)}` : `I dettagli sono [qui](${runUrl}).`}\n\nLe foto restano in attesa, non si è perso nulla. Poi [avvia di nuovo](https://github.com/${repository}/actions/workflows/pubblica.yml) con «Run workflow».\n\n${mark('spedizione')}`,
  };
}

/** What to say on the commit that brought a photograph. */
export function goodNews(item, { site, gallery, live }) {
  const address = `${site.origin}${site.path}#foto=${item.id}`;
  const notes = item.notes.length ? `\n\n${list(item.notes)}` : '';
  if (item.hidden) return `**${plain(item.title)}** è nella galleria, nascosta come hai chiesto: sul sito non si vede.${notes}`;
  if (!live) {
    return `**${plain(item.title)}** è nella galleria, ma il sito non la mostra ancora. Di solito è questione di minuti; se resta così guarda [le pubblicazioni](https://github.com/${gallery}/actions/workflows/deploy.yml).${notes}`;
  }
  return `**Online:** [${plain(item.title)}](${address})${notes}`;
}

/** What the published gallery says about some photographs: { id: name of its first file }. */
async function published(manifestUrl) {
  // The question changes every time: a cache on the way must not answer with an old gallery.
  const response = await fetch(`${manifestUrl}?t=${Date.now()}`, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { photos } = await response.json();
  return new Map(photos.map((photo) => [photo.id, photo.sources?.webp?.[0]?.src]));
}

/** Waits for photographs to be in the published gallery. Returns the ids that got there in time. */
export async function waitUntilLive(items, manifestUrl, { every = 20000, atMost = 25 * 60000 } = {}) {
  const live = new Set();
  let old = new Map();
  try {
    old = await published(manifestUrl);
  } catch {
    /* it will be asked again */
  }
  const until = Date.now() + atMost;
  for (;;) {
    try {
      const now = await published(manifestUrl);
      // A photograph that takes the place of another is already there by name: it is online when its file has changed.
      for (const { id, replaces, already } of items) if (now.has(id) && (!replaces || already || now.get(id) !== old.get(id))) live.add(id);
    } catch (error) {
      console.log(`riprovo (${error.message})`);
    }
    if (live.size === items.length || Date.now() + every > until) return live;
    await sleep(every);
  }
}

async function main() {
  const out = process.argv[2];
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GALLERIA: gallery } = process.env;
  if (!out || !token || !repository || !gallery)
    throw new Error('Uso: node scripts/arrivo-avvisi.js <risultati>, con GITHUB_TOKEN, GITHUB_REPOSITORY e GALLERIA');
  const api = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const runUrl = `https://github.com/${repository}/actions/runs/${process.env.GITHUB_RUN_ID ?? ''}`;
  const [owner, name] = gallery.split('/');
  const manifestUrl = process.env.MANIFEST_URL ?? `https://${owner}.github.io/${name}/manifest.json`;
  const ask = async (method, where, body) => {
    const response = await fetch(`${api}/repos/${repository}${where}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'arrivo-foto',
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`${method} ${where}: HTTP ${response.status}`);
    return response.json();
  };

  const { ready, stopped, site } = JSON.parse(await readFile(path.join(out, 'arrivo.json'), 'utf8'));
  const sent = await readFile(path.join(out, 'spedizione'), 'utf8').then(
    (text) => text.trim(),
    () => (ready.some((item) => !item.already) ? 'altro' : 'ok'),
  );
  const open = (await ask('GET', '/issues?state=open&per_page=100')).filter((issue) => !issue.pull_request);
  const about = (what) => open.filter((issue) => issue.body?.includes(mark(what)));

  // One issue for each photograph, kept up to date: a second look must not open a second one.
  const report = async (what, { title, body }) => {
    const [known] = about(what);
    if (!known) await ask('POST', '/issues', { title, body });
    else if (known.body.replaceAll('\r', '') !== body || known.title !== title)
      await ask('PATCH', `/issues/${known.number}`, { title, body });
    console.log(`segnalata: ${title}`);
  };
  for (const item of stopped) await report(item.name, waitingIssue(item, repository));
  // An issue about a photograph that is no longer here (it was deleted, or renamed) has nothing left to say.
  const here = new Set([...stopped, ...ready].map((item) => mark(item.name)));
  for (const issue of open) {
    const [its] = issue.body?.match(/<!-- foto: \S+ -->/) ?? [];
    if (its && its !== mark('spedizione') && !here.has(its)) {
      await ask('POST', `/issues/${issue.number}/comments`, { body: 'Questa foto non è più in attesa: chiudo.' });
      await ask('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'not_planned' });
    }
  }

  if (sent !== 'ok') {
    await report('spedizione', troubleIssue(sent, { repository, gallery, runUrl }));
    return;
  }
  if (!ready.length) return;
  const expected = ready.filter((item) => !item.hidden);
  if (expected.length) console.log(`aspetto che ${expected.length === 1 ? 'la foto sia' : 'le foto siano'} online...`);
  const live = expected.length ? await waitUntilLive(expected, manifestUrl) : new Set();
  const news = new Map(); // what to say on each commit: ten photographs sent together are one message, not ten
  for (const item of ready) {
    const body = goodNews(item, { site, gallery, live: live.has(item.id) });
    news.set(item.sha, [...(news.get(item.sha) ?? []), body]);
    console.log(body.split('\n')[0]);
    for (const issue of about(item.name)) {
      await ask('POST', `/issues/${issue.number}/comments`, { body });
      await ask('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    }
  }
  for (const [sha, bodies] of news) await ask('POST', `/commits/${sha}/comments`, { body: bodies.join('\n\n') });
  for (const issue of about('spedizione')) await ask('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`errore  ${error.message}`);
    process.exitCode = 1;
  });
}
