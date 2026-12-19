# Configurazione iniziale

Da fare una volta sola. I passi 1-3 mettono online le immagini, il passo 4 pubblica la pagina sul
sito, i passi 5-6 completano sicurezza e integrazione.

## 1. Repository

Il repository deve essere **pubblico**: con il piano gratuito di GitHub, Pages è disponibile solo
per i repository pubblici.

## 2. Attivare GitHub Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

Poi **Actions → Deploy → Run workflow** (oppure un qualsiasi push su `main`).

## 3. Verificare l'anteprima

A deploy finito, la copia di anteprima è su `https://<utente>.github.io/<repository>/`.
È una copia completa e funzionante, non indicizzata dai motori di ricerca.

## 4. Pubblicare lo scheletro sul sito

Lo scheletro cambia solo quando cambia il codice della pagina, non quando si aggiungono foto.

### Modo A, a mano (consigliato per iniziare)

1. **Actions → Deploy →** ultima esecuzione riuscita **→ Artifacts → `ovh-skeleton`**: scarica lo zip.
2. Nello zip c'è una cartella `fotografia/`. Caricala nella cartella radice del sito (su OVH di
   solito `www/`), in modo da ottenere `www/fotografia/index.html`. Controlla che venga caricato
   anche il file nascosto `.htaccess`.
3. Usa una connessione cifrata: SFTP (porta 22) se è attivo sul tuo hosting, altrimenti FTP con
   TLS esplicito. Il nome del server e lo stato di SFTP sono nella scheda **FTP - SSH** dell'hosting.
4. Apri `https://www.andreacastagna.info/fotografia/`.

Perché a mano: sul piano gratuito c'è un solo utente FTP, e la sua password dà accesso all'intero
sito. Finché lo scheletro cambia di rado, tenerla fuori da GitHub è la scelta più prudente.

### Modo B, automatico

A ogni push su `main` il workflow carica lo scheletro, solo se è cambiato.

1. **Settings → Environments → New environment**, nome `ovh`. In **Deployment branches and tags**
   scegli _Selected branches_ e aggiungi `main`. Facoltativo ma consigliato: _Required reviewers_
   con te stesso, così ogni caricamento attende un tuo clic.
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
qualunque destinazione diversa. Il caricamento è stato provato con SFTP su un server di test; con
il server OVH reale va verificato alla prima esecuzione, soprattutto la variante `ftps`.

### In entrambi i modi

Quando la pagina è online imposta la variabile di repository `OVH_LIVE` = `true`: da quel momento
la verifica settimanale e quella dopo ogni deploy controllano anche la pagina sul sito.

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
record DNS `CNAME` verso `<utente>.github.io`, dominio personalizzato in **Settings → Pages**, e
variabile di repository `MEDIA_BASE_URL` con il nuovo indirizzo completo, barra finale compresa.
Poi va ricaricato lo scheletro sul sito, perché contiene l'indirizzo delle immagini.

## Cambiare utente o nome del repository

L'indirizzo delle immagini è ricavato da utente e nome del repository. Se uno dei due cambia,
lo scheletro sul sito va rigenerato e ricaricato.
