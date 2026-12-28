// Tells the person how it went, in the private repository where the photographs were left:
//  - an issue for each photograph that waits, with what is missing and a link to a page ready to be filled in;
//  - when a photograph is online, its address and its texts: in its issue, if there was one (and the issue is closed), or
//    on the commit that brought it.
// The person is named in every message: GitHub sends a notice to who is named, whatever their settings are.
//
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=<private> GALLERIA=<gallery> node scripts/arrivo-avvisi.js <results>
//
// It holds a token, so it uses nothing but what comes with Node: no code from packages.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Text that a person wrote, or the name of a file, inside Markdown: shown as it is, never read as markup. */
const plain = (text) => String(text).replace(/[\\`*_[\]<>|~#]/g, '\\$&');
const list = (items) => items.map((item) => `- ${plain(item)}`).join('\n');
/** Text inside an address that stands between parentheses, as the links of Markdown do. */
const inUrl = (text) => encodeURIComponent(text).replace(/[()']/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
const inPath = (file) => file.split('/').map(inUrl).join('/');
/** A block of text shown as it is, whatever is written in it. */
function block(text) {
  const shown = text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
  const fence = '`'.repeat(Math.max(3, ...(shown.match(/`+/g) ?? []).map((ticks) => ticks.length + 1)));
  return `${fence}text\n${shown}\n${fence}`;
}

/** What an issue is about (the path of a file, or a word of ours): written in it where a person does not see it. */
export const mark = (what) => `<!-- foto: ${encodeURIComponent(what)} -->`;

/** The issue for a photograph that waits. */
export function waitingIssue({ name, photo, page, reasons, template, broken, confirm }, { repository, who }) {
  const here = `https://github.com/${repository}`;
  const folder = path.posix.dirname(photo);
  const upload = `${here}/upload/main${folder === '.' ? '' : `/${inPath(folder)}`}`;
  const remove = `${here}/delete/main/${inPath(photo)}`;
  let what;
  if (broken) {
    const written = /: \S/.test(template); // the lines to use again, if there are any
    const again = `[caricala](${upload}) con ${written ? 'queste' : 'le sue'} righe`;
    what = /\.jpe?g$/i.test(photo)
      ? `Esportala di nuovo in JPEG e ${again}. Se il nome non è identico, maiuscole comprese, poi [cancella questo file](${remove}).`
      : `Esportala in JPEG e ${again}, poi [cancella questo file](${remove}).`;
    if (written) what += `\n\n${block(template.trimEnd())}`;
  } else if (!template) {
    what = `Se è una foto, esportala in JPEG e [caricala](${upload}) con le sue righe. Poi [cancella questo file](${remove}).`;
  } else {
    const ready = `${here}/new/main?filename=${inPath(page.path)}&value=${inUrl(template)}`;
    const short = ready.length < 6000; // a longer address is refused
    if (page.exists)
      what = `**[Correggi qui](${here}/edit/main/${inPath(page.path)})**: le righe devono diventare così. Poi premi «Commit changes»${confirm ? ' (se sono già giuste aggiungi una riga vuota in fondo, altrimenti il tasto resta spento)' : ''}.`;
    else if (short)
      what = `**[Completa qui](${ready})**: si apre una pagina con le righe già pronte. Correggile o completale, poi premi «Commit changes».`;
    else
      what = `**[Completa qui](${ready.replace(/&value=.*$/, '')})**: copia nella pagina che si apre queste righe, corrette. Poi premi «Commit changes».`;
    what += ` Una risposta scritta qui sotto non la leggo.\n\n${block(template.trimEnd())}`;
    if (/^# /m.test(template)) {
      what +=
        '\n\nLe righe che cominciano con # sono appunti per te e non vengono pubblicate: se una è un testo, spostalo accanto alla sua voce.';
    }
  }
  const first = reasons[0].replace(/\s*\(.*$/, '');
  const end =
    template && !broken
      ? `Quando sarà online chiudo io questa segnalazione. Le altre foto non ne risentono. Se hai cambiato idea, [cancella la foto](${remove}).`
      : "Quando questo file non c'è più, o al suo posto ce n'è uno buono, chiudo io questa segnalazione.";
  return {
    title: `${name}: ${first.length > 90 ? `${first.slice(0, 89)}…` : first}`,
    body: `@${who} **${plain(name)}** è arrivata, ma non può ancora andare nella galleria:\n\n${list(reasons)}\n\n${what}\n\n${end}\n\n${mark(photo)}`,
  };
}

/** The issue for a text whose photograph is not there: a correction sent to the wrong place, or something left over. */
export function orphanIssue(file, { repository, gallery, who }) {
  const name = path.posix.basename(file);
  return {
    title: `${name}: è un testo senza la sua foto`,
    body: `@${who} **${plain(name)}** non ha accanto una foto con lo stesso nome.\n\n- Se la foto è già online, i suoi testi si correggono nella galleria: [come si fa](https://github.com/${gallery}/blob/main/docs/AGGIUNGERE-FOTO.md#modificare).\n- Se deve ancora arrivare, caricala con lo stesso nome.\n- Se non serve più, [cancella questo testo](https://github.com/${repository}/delete/main/${inPath(file)}): resterebbe in attesa della prima foto con questo nome.\n\n${mark(file)}`,
  };
}

const AGAIN = (repository) =>
  `crea una chiave nuova seguendo [«Una volta sola»](https://github.com/${repository}#una-volta-sola) dal punto 1`;
const TROUBLE = {
  'chiave-manca': {
    title: 'Manca la chiave della galleria',
    text: ({ repository }) =>
      `Questo repository non può ancora scrivere nella galleria. La chiave si crea una volta sola: [ecco come](https://github.com/${repository}#una-volta-sola).`,
  },
  'chiave-rifiutata': {
    title: 'La chiave della galleria non funziona',
    text: ({ repository, gallery }) =>
      `La galleria non riconosce la chiave: forse è stata tolta dalle [Deploy keys](https://github.com/${gallery}/settings/keys), aggiunta a quelle di un altro repository, o incollata solo in parte. La cosa più rapida: ${AGAIN(repository)}.`,
  },
  'chiave-sola-lettura': {
    title: 'La chiave della galleria non funziona',
    text: ({ repository, gallery }) =>
      `La chiave può leggere la galleria ma non scriverci, e questo non si cambia dopo: ${AGAIN(repository)}, questa volta con «Allow write access» acceso, e cancella la vecchia dalle [Deploy keys](https://github.com/${gallery}/settings/keys).`,
  },
  regole: {
    title: 'Una regola della galleria blocca la consegna',
    text: ({ gallery }) =>
      `La chiave funziona, ma una regola su «main» impedisce di scriverci. Nel [ruleset](https://github.com/${gallery}/settings/rules) che richiede i controlli aggiungi «Deploy keys» alla Bypass list: [perché](https://github.com/${gallery}/blob/main/docs/SETUP.md#5-impostazioni-di-sicurezza-del-repository).`,
  },
  server: {
    title: 'GitHub ha cambiato le chiavi dei suoi server',
    text: ({ gallery }) =>
      `Finché non sono aggiornate nel file [scripts/github-known-hosts](https://github.com/${gallery}/blob/main/scripts/github-known-hosts) non mando nulla. Lì c'è scritto da dove copiarle.`,
  },
  preparazione: {
    title: 'Le foto aspettano: non sono riuscito a prepararle',
    text: ({ runUrl }) => `Non dipende da come le hai caricate. I dettagli sono [qui](${runUrl}).`,
  },
  galleria: {
    title: 'Le foto aspettano: la galleria ha un errore da correggere',
    text: ({ gallery, problem }) => {
      const files = [...new Set(problem.map((line) => /^([a-z0-9-]+\.yml): /.exec(line)?.[1]).filter(Boolean))];
      const links = files.map((file) => `[Correggi ${file}](https://github.com/${gallery}/edit/main/photos/${file})`).join(', ');
      return `Non dipende dalle foto appena arrivate: finché c'è questo errore non posso aggiungere nulla.\n\n${list(problem.slice(0, 10))}${links && `\n\n${links}`}`;
    },
  },
  vecchia: {
    title: 'Hai riavviato solo metà del lavoro',
    text: ({ repository }) =>
      `Le foto erano state preparate la volta prima, e intanto la galleria può essere cambiata: per sicurezza non ho mandato nulla. Quelle che trovi in [pubblicate](https://github.com/${repository}/tree/main/pubblicate) sono già nella galleria.`,
  },
  pubblico: {
    title: 'Questo repository è pubblico: gli originali si vedono',
    text: ({ repository }) =>
      `Chiunque può vedere le foto originali, con la posizione e i numeri di serie. Rendilo privato da [Settings → General → Change visibility](https://github.com/${repository}/settings). Finché è pubblico non faccio nulla.`,
  },
  altro: { title: 'La galleria non ha accettato la consegna', text: ({ runUrl }) => `I dettagli sono [qui](${runUrl}).` },
};

/** What an issue of that kind is about: the photographs could not be prepared, or they could not be delivered. */
const stage = (reason) => (['preparazione', 'galleria', 'vecchia', 'pubblico'].includes(reason) ? 'preparazione' : 'spedizione');

/** The issue for something that is not about one photograph. */
export function troubleIssue(reason, context) {
  const { title, text } = TROUBLE[reason] ?? TROUBLE.altro;
  return {
    title,
    body: `@${context.who} ${text(context)}\n\nLe foto che sono ancora qui restano in attesa, non si è perso nulla. Quando è a posto [avvia di nuovo](https://github.com/${context.repository}/actions/workflows/pubblica.yml) con «Run workflow».\n\n${mark(stage(reason))}`,
  };
}

/** What to say of a photograph that has gone to the gallery. The texts too: a mistake is seen here, not after months. */
export function goodNews(item, { site, gallery, live }) {
  const { title, alt, caption, location, tags } = item.shown;
  const texts = [
    `descrizione: ${alt.it}`,
    `luogo: ${location ?? 'non indicato'}`,
    `temi: ${tags?.map((tag) => tag.replaceAll('-', ' ')).join(', ') ?? 'nessuno'}`,
    ...(caption?.it ? [`didascalia: ${caption.it}`] : []),
    ...(title.en ? [`titolo inglese: ${title.en}`] : []),
    ...(alt.en ? [`descrizione inglese: ${alt.en}`] : []),
  ];
  const state = item.hidden
    ? `**${plain(title.it)}** è nella galleria, nascosta come quella che ha sostituito.`
    : live
      ? `**Online:** [${plain(title.it)}](${site.origin}${site.path}#foto=${item.id})`
      : `**${plain(title.it)}** è nella galleria, ma il sito non la mostra ancora. Di solito è questione di minuti; se resta così guarda [le pubblicazioni](https://github.com/${gallery}/actions/workflows/deploy.yml).`;
  return `${state}\n\n${list([...texts, ...item.notes])}\n\n[Correggi i testi](https://github.com/${gallery}/edit/main/photos/${item.id}.yml)`;
}

/** True when an entry of the published gallery is this version of the photograph, with these texts. */
function shows(entry, { hash, shown }) {
  if (!entry?.sources?.webp?.[0]?.src.includes(`.${hash}.`)) return false;
  return ['title', 'alt', 'caption', 'location', 'tags', 'featured'].every(
    (key) => JSON.stringify(entry[key]) === JSON.stringify(shown[key]),
  );
}

/** Waits for photographs to be in the published gallery. Returns the ids that got there in time. */
export async function waitUntilLive(items, manifestUrl, { every = 20000, atMost = 25 * 60000 } = {}) {
  const live = new Set();
  const until = Date.now() + atMost;
  for (;;) {
    try {
      // The question changes every time: a cache on the way must not answer with an old gallery.
      const response = await fetch(`${manifestUrl}?t=${Date.now()}`, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const now = new Map((await response.json()).photos.map((photo) => [photo.id, photo]));
      for (const item of items) if (shows(now.get(item.id), item)) live.add(item.id);
    } catch (error) {
      console.log(`riprovo (${error.message})`);
    }
    if (items.every(({ id }) => live.has(id)) || Date.now() + every > until) return live;
    await sleep(every);
  }
}

/** The id of a commit: it comes from the other machine, and goes into an address that is called with a token. */
function commit(sha) {
  if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error('non è un commit');
  return sha;
}

async function main() {
  const out = process.argv[2];
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GALLERIA: gallery } = process.env;
  if (!out || !token || !repository || !gallery)
    throw new Error('Uso: node scripts/arrivo-avvisi.js <risultati>, con GITHUB_TOKEN, GITHUB_REPOSITORY e GALLERIA');
  const api = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const [owner, name] = gallery.split('/');
  const manifestUrl = process.env.MANIFEST_URL ?? `https://${owner}.github.io/${name}/manifest.json`;
  const context = {
    repository,
    gallery,
    who: process.env.GITHUB_ACTOR ?? repository.split('/')[0],
    runUrl: `https://github.com/${repository}/actions/runs/${process.env.GITHUB_RUN_ID ?? ''}`,
  };
  const ask = async (method, where, body, tries = 3) => {
    try {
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
      return await response.json();
    } catch (error) {
      // Only a question can be asked twice: a message sent again might appear twice.
      if (method !== 'GET' || tries < 2) throw error;
      await sleep(1000);
      return ask(method, where, body, tries - 1);
    }
  };
  // A message that does not get through must not take the others with it.
  const say = async (work) => {
    try {
      await work();
    } catch (error) {
      console.error(`errore  avviso non riuscito (${error.message})`);
      process.exitCode = 1;
    }
  };

  const open = [];
  for (let page = 1; ; page += 1) {
    const some = await ask('GET', `/issues?state=open&per_page=100&page=${page}`);
    open.push(...some.filter((issue) => !issue.pull_request));
    if (some.length < 100) break;
  }
  const about = (what) => open.filter((issue) => issue.body?.includes(mark(what)));
  const close = async ({ number }, reason, body) => {
    if (body) await ask('POST', `/issues/${number}/comments`, { body });
    await ask('PATCH', `/issues/${number}`, { state: 'closed', state_reason: reason });
  };
  // One issue for each thing, kept up to date. now: the person has just done something about it, and expects an answer
  // even if the answer is the same.
  const report = async (what, { title, body }, { now = false, answer = '' } = {}) => {
    const [known] = about(what);
    const changed = known && (known.body.replaceAll('\r', '') !== body || known.title !== title);
    if (!known) await ask('POST', '/issues', { title, body });
    else if (changed) await ask('PATCH', `/issues/${known.number}`, { title, body });
    if (known && (changed || now)) await ask('POST', `/issues/${known.number}/comments`, { body: `@${context.who} ${answer}` });
    console.log(`segnalata: ${title}`);
  };
  const trouble = (reason) => {
    const issue = troubleIssue(reason, context);
    return say(() => report(stage(reason), issue, { now: true, answer: `non ancora: ${issue.title}. Che cosa fare è scritto qui sopra.` }));
  };

  if (process.env.PRIVATO === 'false') return trouble('pubblico');
  if (process.env.VECCHIA === 'true') {
    process.exitCode = 1;
    return trouble('vecchia');
  }
  const results = await readFile(path.join(out, 'arrivo.json'), 'utf8').catch(() => null);
  if (!results) return trouble('preparazione');
  const { head, site, problem, ready, stopped, orphans, unheard } = JSON.parse(results);
  const outcome = await readFile(path.join(out, 'spedizione'), 'utf8').then(
    (text) => text.trim(),
    () => (ready?.some((item) => !item.already) ? 'altro' : ''), // nothing to send, nothing sent
  );
  // Something has changed since the preparation, and the run for that change is already in line: it will do the talking.
  if (outcome === 'superata') return console.log('Nel frattempo è arrivato altro: se ne occupa la prossima esecuzione.');
  if (problem) {
    context.problem = problem;
    process.exitCode = 1; // the preparation did its part, but the photographs are still here: the run must not look fine
    return trouble('galleria');
  }
  for (const issue of about('preparazione')) await say(() => close(issue, 'completed', 'Ora la preparazione funziona: chiudo.'));

  for (const item of stopped) {
    const lines = item.template ? '\n\nQui sopra trovi le righe aggiornate.' : '';
    const answer = `**${plain(item.name)}** aspetta ancora:\n\n${list(item.reasons)}${lines}`;
    await say(() => report(item.photo, waitingIssue(item, context), { now: item.sha === head, answer }));
  }
  for (const file of orphans) await say(() => report(file, orphanIssue(file, context)));
  // Lines that say of no photograph: they were not used, and silence would look like a yes. It is said once.
  for (const sha of unheard.slice(0, 5)) {
    const body = `@${context.who} nel riquadro ci sono delle righe che non dicono di quale foto parlano, e non le ho usate. Se sono per una foto che aspetta, scrivile nella pagina della sua [segnalazione](https://github.com/${repository}/issues); se sono per una foto nuova, caricala insieme alle sue righe.\n\n${mark('righe')}`;
    await say(async () => {
      const said = await ask('GET', `/commits/${commit(sha)}/comments`);
      if (!said.some((comment) => comment.body.includes(mark('righe')))) await ask('POST', `/commits/${commit(sha)}/comments`, { body });
    });
  }
  // An issue about something that is no longer here has nothing left to say.
  const here = new Set([...[...stopped, ...ready].map(({ photo }) => photo), ...orphans, 'spedizione', 'preparazione'].map(mark));
  for (const issue of open) {
    const [its] = issue.body?.match(/<!-- foto: \S+ -->/) ?? [];
    if (its && !here.has(its))
      await say(() =>
        close(
          issue,
          'not_planned',
          `Questo file non è più in attesa: o è andato nella galleria, e allora l'originale è in [pubblicate](https://github.com/${repository}/tree/main/pubblicate), o è stato tolto o rinominato. Chiudo.`,
        ),
      );
  }

  if (outcome && outcome !== 'ok') return trouble(outcome);
  if (outcome) for (const issue of about('spedizione')) await say(() => close(issue, 'completed', 'Ora la consegna funziona: chiudo.'));
  if (!ready.length) return;

  const expected = ready.filter((item) => !item.hidden);
  if (expected.length) console.log(`aspetto che ${expected.length === 1 ? 'la foto sia' : 'le foto siano'} online...`);
  const live = expected.length ? await waitUntilLive(expected, manifestUrl) : new Set();
  const news = new Map(); // what to say on each commit: ten photographs sent together are one message, not ten
  for (const item of ready) {
    const body = goodNews(item, { site, gallery, live: live.has(item.id) });
    console.log(body.split('\n')[0]);
    const issues = about(item.photo);
    for (const issue of issues) await say(() => close(issue, 'completed', `@${context.who} ${body}`));
    if (!issues.length) news.set(item.sha, [...(news.get(item.sha) ?? []), body]);
  }
  for (const [sha, bodies] of news) {
    await say(() => ask('POST', `/commits/${commit(sha)}/comments`, { body: `@${context.who} ${bodies.join('\n\n---\n\n')}` }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`errore  ${error.message}`);
    process.exitCode = 1;
  });
}
