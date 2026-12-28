# Configurazione iniziale

Da fare una volta sola. I passi 1-3 mettono online le immagini, il passo 4 pubblica la pagina sul
sito, i passi 5-6 completano sicurezza e integrazione, il passo 7 serve a caricare le foto dal sito di GitHub.

## 1. Repository

Il repository deve essere **pubblico**: con il piano gratuito di GitHub, Pages è disponibile solo
per i repository pubblici.

La prima esecuzione del workflow **Deploy**, partita con il primo push su `main`, fallisce al job
`pages`: è normale finché non completi il passo 2.

## 2. Attivare GitHub Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

Poi **Actions → Deploy → Run workflow** (oppure un qualsiasi push su `main`).

## 3. Verificare l'anteprima

A deploy finito, la copia di anteprima è su `https://<utente>.github.io/<repository>/`.
È una copia completa e funzionante, non indicizzata dai motori di ricerca. All'inizio mostra le
fotografie dimostrative presenti in `photos/` (vedi [LICENSE-PHOTOS.md](../LICENSE-PHOTOS.md)).

## 4. Pubblicare lo scheletro sul sito

Lo scheletro cambia solo quando cambia il codice della pagina, non quando si aggiungono foto.

### Modo A, automatico (consigliato)

Il sito principale pubblica già su OVH via SFTP da GitHub Actions: questo repository usa lo stesso
metodo e gli stessi nomi dei secret, quindi i valori si copiano uno a uno.

A ogni push su `main` il workflow confronta le pagine appena generate con quelle online e carica
lo scheletro solo se sono diverse: un push di sole fotografie non tocca il sito. Per forzare il
caricamento (ad esempio dopo una modifica al solo `.htaccess`): **Actions → Deploy → Run workflow**
con l'opzione _force_ovh_.

1. **Settings → Environments → New environment**, nome `ovh`. In **Deployment branches and tags**
   scegli _Selected branches and tags_ e aggiungi `main`.
2. Nell'environment `ovh`, **Environment secrets**:

   | Nome               | Valore                                                                                  |
   | ------------------ | --------------------------------------------------------------------------------------- |
   | `SFTP_HOST`        | lo stesso del repository del sito (server SFTP dell'hosting)                            |
   | `SFTP_USERNAME`    | lo stesso del repository del sito                                                       |
   | `SFTP_PASSWORD`    | lo stesso del repository del sito                                                       |
   | `SFTP_SERVER_DIR`  | lo stesso del repository del sito: la cartella radice del sito, **senza** `/fotografia` |
   | `SFTP_KNOWN_HOSTS` | la chiave pubblica del server, vedi sotto. Qui è obbligatoria                           |

   GitHub non mostra i valori dei secret già salvati: vanno reinseriti a partire dai dati
   dell'hosting (scheda **FTP - SSH**).

   Per ottenere la chiave del server, dal tuo computer:

   ```bash
   ssh-keyscan -t ed25519,rsa IL_TUO_SFTP_HOST
   ```

   Incolla in `SFTP_KNOWN_HOSTS` le righe che non iniziano con `#`, dopo aver confrontato le
   impronte con quelle che il deploy del sito stampa nel suo registro. Il workflow si rifiuta di
   inviare la password a un server che presenta una chiave diversa. Lo stesso valore conviene
   metterlo anche nel repository del sito, che oggi senza quel secret accetta qualunque chiave.

3. **Settings → Secrets and variables → Actions → Variables** (a livello di repository):
   `OVH_DEPLOY` = `true`.

Lo script carica in `<SFTP_SERVER_DIR>/fotografia` e cancella i file non più usati solo lì dentro:
rifiuta qualunque altra destinazione. Il caricamento SFTP è stato provato contro un server di test
(compresi chiave del server errata e password errata), non contro il server OVH reale: la prima
esecuzione va seguita dal registro del workflow.

### Modo B, a mano

1. **Actions → Deploy →** ultima esecuzione riuscita **→ Artifacts → `ovh-skeleton`**: scarica lo zip.
2. Nello zip c'è una cartella `fotografia/`. Caricala via SFTP nella cartella radice del sito, in
   modo da ottenere `fotografia/index.html` accanto all'`index.html` del sito. Controlla che venga
   caricato anche il file nascosto `.htaccess`: senza, la galleria non riesce a caricare le foto.

### In entrambi i modi

Quando la pagina è online imposta la variabile di repository `OVH_LIVE` = `true`: da quel momento
la verifica settimanale e quella dopo ogni deploy controllano anche la pagina sul sito. Un deploy
che ha appena ricaricato lo scheletro controlla la pagina sul sito anche senza la variabile.

Le variabili `OVH_DEPLOY`, `OVH_LIVE` e `MEDIA_BASE_URL` vanno create a livello di **repository**
(Settings → Secrets and variables → Actions → Variables), non nell'environment `ovh`: sono lette
anche da job che non usano quell'environment.

Dopo 60 giorni senza attività nel repository GitHub disattiva i controlli settimanali
(`Monitor` e `Security`): si riattivano da **Actions**, selezionando il workflow, oppure con un push.

## 5. Impostazioni di sicurezza del repository

In **Settings**:

- **Advanced Security** (o _Code security_): attiva _Dependabot alerts_, _Dependabot security
  updates_, _Secret scanning_ con _Push protection_, _Private vulnerability reporting_.
- **Actions → General → Workflow permissions**: _Read repository contents and packages permissions_.
- **Rules → Rulesets → New branch ruleset** su `main`: blocca force push e cancellazione, con la _Bypass list_ vuota.
  Se lavori con pull request e vuoi richiedere il controllo `check`, fallo in un secondo ruleset; con il repository di
  arrivo (passo 7) aggiungi a quello, e solo a quello, _Deploy keys_ nella _Bypass list_, altrimenti le sue foto vengono
  rifiutate.
- **Environments → ovh → Required reviewers** (facoltativo): con il tuo nome qui, ogni nuova versione della pagina
  aspetta la tua conferma prima di andare sul sito. Le foto non passano da lì. Vedi [SECURITY.md](../SECURITY.md).
- Sul tuo account: autenticazione a due fattori attiva.

## 6. Collegare la galleria al sito principale

La galleria è fatta per convivere con il sito senza modificarne il deploy (verificato sul
repository del sito il 19 dicembre 2026 e su un Apache locale con il suo `.htaccess`):

- il deploy del sito carica senza mai cancellare, quindi `fotografia/` resta al suo posto;
- la pulizia dei file vecchi del sito lavora solo dentro `_astro/`;
- la Content-Security-Policy del sito non ammette l'host delle immagini: il file
  `fotografia/.htaccess` la sostituisce, solo per questa cartella, con quella della galleria.

Nel repository del sito restano da fare, a mano:

- il link a `/fotografia/` nella navigazione;
- la voce nella sitemap, se la vuoi indicizzata (la sitemap è generata dal sito e non conosce
  questa cartella);
- l'informativa privacy: le immagini della galleria sono caricate da GitHub Pages, quindi
  l'indirizzo IP del visitatore raggiunge i server di GitHub.

Se in futuro cambia la regola della CSP nel `.htaccess` del sito, va ricontrollato che
`/fotografia/` risponda ancora con la propria.

## 7. Repository di arrivo

Serve a caricare le foto dal sito di GitHub, senza terminale: vedi [AGGIUNGERE-FOTO.md](AGGIUNGERE-FOTO.md).

1. Crea un repository **privato** (per esempio `fotografia-arrivo`), con il branch `main`.
2. Copiaci due file, con il pulsante **Copy raw file** di GitHub:
   [arrivo/README.md](../arrivo/README.md) come `README.md` e [arrivo/pubblica.yml](../arrivo/pubblica.yml) come
   `.github/workflows/pubblica.yml`.
3. Apri il README **del repository privato**, non la copia che c'è qui (i suoi link funzionano solo da là), e segui
   «Una volta sola»: crea la chiave, la mette al suo posto e la prova.

Le regole stanno tutte qui: il workflow del repository privato chiama [arrivo.yml](../.github/workflows/arrivo.yml), sempre
nella versione di `main`. Quando qui cambia qualcosa non c'è nulla da ricopiare, tranne le istruzioni se sono cambiate.

Quanto consuma: nei repository privati le Actions sono a consumo. Il piano gratuito comprende 12 dollari al mese, che al
prezzo di dicembre 2026 (0,006 dollari al minuto) sono 2.000 minuti; un caricamento ne usa all'incirca una decina, quasi
tutti per aspettare che la foto sia online. Finita la quota, se l'account non ha un metodo di pagamento le Actions si
fermano e non viene addebitato nulla: [i dettagli](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Facoltativo: farti scrivere direttamente dalla galleria

Accanto a ogni foto, e in fondo ai provini, c'è scritto che per usarla o avere l'originale bisogna chiederti
l'autorizzazione. Il tasto **[scrivimi]** porta alla sezione contatti del sito. Se vuoi che apra direttamente
un'email, con il titolo della foto già nell'oggetto e il suo link nel testo:

1. **Settings → Secrets and variables → Actions → Secrets → New repository secret**: nome `CONTACT_EMAIL`, valore il
   solo indirizzo;
2. **Actions → Deploy → Run workflow**.

L'indirizzo non compare nel repository, nel registro dei workflow né, in chiaro, nella pagina: lo legge chi preme il
tasto. È una difesa contro i programmi che raccolgono indirizzi, non un segreto. Per tornare al collegamento con la
sezione contatti, cancella il secret e rilancia il Deploy.

## Facoltativo: un dominio tuo per le immagini

Per servire le immagini da un sottodominio (es. `media.tuodominio`) invece che da `github.io`:

1. crea il record DNS `CNAME` verso `<utente>.github.io` e la variabile di repository
   `MEDIA_BASE_URL` con il nuovo indirizzo completo, barra finale compresa;
2. salva il dominio personalizzato in **Settings → Pages**;
3. lancia subito **Deploy** e carica il nuovo scheletro sul sito.

Tra il passo 2 e il passo 3 la galleria sul sito non carica le foto: GitHub reindirizza il vecchio
indirizzo al nuovo dominio, che lo scheletro vecchio non è autorizzato a contattare.

## Cambiare utente o nome del repository

L'indirizzo delle immagini è ricavato da utente e nome del repository. Se uno dei due cambia,
lo scheletro sul sito va rigenerato e ricaricato.
