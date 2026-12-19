# Configurazione iniziale

Da fare una volta sola. I passi 1-3 mettono online le immagini, il passo 4 pubblica la pagina sul
sito, i passi 5-6 completano sicurezza e integrazione.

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

### Modo A, a mano (consigliato per iniziare)

1. **Actions → Deploy →** ultima esecuzione riuscita **→ Artifacts → `ovh-skeleton`**: scarica lo zip.
2. Nello zip c'è una cartella `fotografia/`. Caricala nella cartella radice del sito (su OVH di
   solito `www/`), in modo da ottenere `www/fotografia/index.html`. Controlla che venga caricato
   anche il file nascosto `.htaccess`.
3. Usa **SFTP** (porta 22). Server, utente e stato di SFTP sono nella scheda **FTP - SSH**
   dell'hosting: se SFTP non è attivo, attivalo lì. Evita l'FTP semplice (porta 21): non è cifrato,
   e la guida ufficiale OVH per l'hosting condiviso indica solo queste due modalità.
4. Apri `https://www.andreacastagna.info/fotografia/`.

Perché a mano: sul piano gratuito c'è un solo utente FTP, e la sua password dà accesso all'intero
sito. Finché lo scheletro cambia di rado, tenerla fuori da GitHub è la scelta più prudente.

### Modo B, automatico

A ogni push su `main` il workflow confronta le pagine appena generate con quelle online e carica
lo scheletro solo se sono diverse: un push di sole fotografie non tocca il sito. Per forzare il
caricamento (ad esempio dopo una modifica al solo `.htaccess`): **Actions → Deploy → Run workflow**
con l'opzione _force_ovh_.

1. **Settings → Environments → New environment**, nome `ovh`. In **Deployment branches and tags**
   scegli _Selected branches and tags_ e aggiungi `main`. Facoltativo: _Required reviewers_ con te
   stesso, così ogni caricamento sul sito attende un tuo clic (succede solo quando lo scheletro è
   cambiato; finché non rispondi, i deploy successivi restano in coda).
2. Nell'environment `ovh`, **Environment secrets**:

   | Nome           | Valore                                                |
   | -------------- | ----------------------------------------------------- |
   | `OVH_HOST`     | server FTP/SFTP, es. `ftp.clusterXXX.hosting.ovh.net` |
   | `OVH_USER`     | utente FTP                                            |
   | `OVH_PASSWORD` | password FTP                                          |

3. Nell'environment `ovh`, **Environment variables**:

   | Nome              | Valore                                                     |
   | ----------------- | ---------------------------------------------------------- |
   | `OVH_REMOTE_DIR`  | `www/fotografia` (deve finire con `/fotografia`)           |
   | `OVH_PROTOCOL`    | `sftp` (predefinito) oppure `ftps`                         |
   | `OVH_KNOWN_HOSTS` | solo per `sftp`: la chiave pubblica del server, vedi sotto |

   Per ottenere la chiave del server, dal tuo computer:

   ```bash
   ssh-keyscan -t ed25519,rsa ftp.clusterXXX.hosting.ovh.net
   ```

   Incolla in `OVH_KNOWN_HOSTS` le righe che non iniziano con `#`. Il workflow si rifiuta di
   inviare la password a un server che presenta una chiave diversa.

4. **Settings → Secrets and variables → Actions → Variables** (a livello di repository):
   `OVH_DEPLOY` = `true`.

Lo script cancella dal server i file non più usati, ma solo dentro `…/fotografia`: rifiuta
qualunque destinazione diversa. Il caricamento SFTP è stato provato contro un server di test
(compresi chiave del server errata e password errata), non contro il server OVH reale: la prima
esecuzione va seguita dal registro del workflow. La variante `ftps` non è stata provata.

### In entrambi i modi

Quando la pagina è online imposta la variabile di repository `OVH_LIVE` = `true`: da quel momento
la verifica settimanale e quella dopo ogni deploy controllano anche la pagina sul sito.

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
- **Rules → Rulesets → New branch ruleset** su `main`: blocca force push e cancellazione; se lavori
  con pull request, richiedi il controllo `check`.
- Sul tuo account: autenticazione a due fattori attiva.

## 6. Collegare la galleria al sito principale

Nel repository del sito, non in questo:

- aggiungi il link a `/fotografia/` nella navigazione e, se c'è, nella sitemap;
- controlla che il deploy del sito non cancelli le cartelle che non conosce, altrimenti
  `fotografia/` sparirebbe a ogni pubblicazione;
- aggiorna l'informativa privacy: le immagini della galleria sono caricate da GitHub Pages, quindi
  l'indirizzo IP del visitatore raggiunge i server di GitHub.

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
