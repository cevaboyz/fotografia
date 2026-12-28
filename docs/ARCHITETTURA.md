# Architettura

## Scelte principali

| Scelta                                                     | Motivo                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Scheletro sul sito personale, immagini su GitHub Pages     | Lo spazio sul sito è poco; Pages offre 1 GB per sito e 100 GB al mese di banda (limite "soft")    |
| La pagina legge `manifest.json` da Pages a ogni visita     | Pubblicare una foto è un push: lo scheletro sul sito non va ricaricato                            |
| Nessun framework, nessun bundler                           | Un file HTML, un CSS, due JS: meno dipendenze da aggiornare, niente da rompere                    |
| Immagini AVIF con ripiego WebP, lato lungo massimo 2400 px | Qualità alta con file piccoli; mai la piena risoluzione in un repo pubblico                       |
| Sorgenti senza metadati, dati di scatto nei file `.yml`    | Niente GPS o numeri di serie nella cronologia git; i dati mostrati sono testo che si può rivedere |
| Nomi dei file con hash del contenuto                       | Una foto sostituita ha un indirizzo nuovo: nessuna cache può servire la versione vecchia          |
| URL delle immagini in una sola variabile                   | Per passare a un altro host basta `MEDIA_BASE_URL`                                                |

## Flusso

1. L'originale diventa `photos/nome.jpg`, ripulita, e `photos/nome.yml`: con `scripts/ingest.js` in locale, oppure
   dal repository di arrivo (sotto).
2. `scripts/build.js` (in CI): valida, genera le versioni AVIF/WebP in `dist/site-pages/media/`,
   scrive `manifest.json` e due copie della pagina:
   - `dist/site-pages/`: copia completa pubblicata su GitHub Pages. Serve le immagini e funziona da
     anteprima; ha `noindex` perché è un duplicato.
   - `dist/site-ovh/fotografia/`: lo scheletro per il sito personale, con l'URL assoluto delle immagini.
3. `site/assets/app.js` (nel browser): scarica il manifest e disegna i provini con i filtri per tema,
   il mirino (una fotografia per schermata) e il pannello dei dati.

## Repository di arrivo

Un repository privato riceve gli originali caricati dal sito di GitHub. Il suo workflow sono poche righe
([arrivo/pubblica.yml](../arrivo/pubblica.yml)) che chiamano quello di questo repository
([arrivo.yml](../.github/workflows/arrivo.yml)), sempre nella versione di `main`: due lavori su due macchine diverse, con
gli script che stanno qui.

| Lavoro     | Passo                        | Cosa fa                                                                                              | Che chiavi ha in mano           |
| ---------- | ---------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------- |
| `prepara`  | `scripts/arrivo.js`          | Legge le foto in attesa e le righe scritte da chi le ha caricate, le ripulisce, ricontrolla tutto    | Nessuna (token in sola lettura) |
| `consegna` | `scripts/arrivo-spedisci.sh` | Un commit con le sole foto nuove, sul `main` di questo repository                                    | La deploy key della galleria    |
| `consegna` | `scripts/arrivo-archivia.sh` | Sposta gli originali in `pubblicate/`, nel repository privato                                        | Il token del repository privato |
| `consegna` | `scripts/arrivo-avvisi.js`   | Aspetta che la foto sia nel manifest pubblicato e lo dice; apre una segnalazione per ogni foto ferma | Il token del repository privato |

- Il codice che viene da pacchetti (sharp, exifr, yaml) gira solo in `prepara`, dove non ci sono chiavi. Tra un lavoro e
  l'altro passano file, che `consegna` ricontrolla: verso la galleria solo `photos/<nome>.jpg` e `.yml`, e nessuna immagine
  che contenga altro oltre ai pixel; nel repository privato solo `pubblicate/`. Riavviare solo `consegna` non rispedisce
  foto preparate prima.
- Le righe sono testo semplice (`scripts/lib/info.js`), con due regole: ogni riga ha la sua voce davanti o comincia con
  `#`, e vale solo l'ultima cosa scritta per quella foto, per intero. Una riga che non ha un posto chiaro ferma la foto,
  perché quello che esce di qui è pubblico per sempre; l'ipotesi, se c'è, è già scritta nella pagina da confermare.
- Un testo può arrivare con il commit che porta la foto, da un file di testo con il suo nome (`DSCF1.jpg.txt`, quello delle
  pagine «Completa qui», o `DSCF1.txt`), o ricaricando la foto. Quello che è stato scritto nello stesso commit si legge
  insieme: il file, il messaggio, e il titolo quando sembra chiedere di aspettare. Con più foto insieme, ognuna ha le righe
  sotto il nome del suo file.
- Una foto è in attesa finché sta fuori da `pubblicate/`: ogni esecuzione riguarda tutte quelle in attesa. Se una si
  interrompe a metà, la successiva riprende da lì senza doppioni. Se nel frattempo nel repository privato è cambiato
  qualcosa non parte nulla: ricomincia da capo l'esecuzione nata da quel cambiamento.
- Una foto entra solo se la galleria, con lei dentro, supera gli stessi controlli della CI. È online quando il manifest
  pubblicato mostra quella versione (l'impronta è nel nome dei file) con quei testi.

## Controlli automatici

| Quando                   | Cosa                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prima di ogni commit     | `.githooks/pre-commit`: validazione di `photos/`                                                                                                              |
| Pull request e ogni push | `ci.yml`: validazione, test unitari e di pipeline, build, lint (ESLint, Prettier, validità HTML), test nel browser                                            |
| Push su `main`           | `deploy.yml`: gli stessi controlli, poi pubblicazione su Pages, caricamento facoltativo sul sito, verifica dal vivo (anche aprendo la galleria in un browser) |
| Ogni settimana           | `monitor.yml`: verifica dal vivo. `security.yml`: vulnerabilità delle dipendenze, firme del registro, analisi CodeQL                                          |
| Ogni settimana           | Dependabot propone gli aggiornamenti di dipendenze e Action                                                                                                   |

I test nel browser usano due server locali su porte diverse, uno al posto di GitHub Pages e uno al
posto del sito personale: così CORS e Content-Security-Policy sono provati davvero, su desktop e su
mobile. Coprono anche accessibilità (axe), manifest irraggiungibile, manifest vuoto e manifest ostile.

Limiti di peso verificati a ogni build (in `gallery.config.json`): scheletro entro 1,5 MB, sito su
Pages entro 950 MB con avviso a 700 MB, cartella `photos/` entro 600 MB.

## Convivenza con il sito principale

- La pagina usa la stessa chiave `theme-override` del sito per il tema giorno/notte: la scelta
  fatta su una pagina vale anche sull'altra. Il tema vale per i provini (di giorno un tavolo luminoso);
  il mirino resta scuro a ogni ora.
- Verificato il 19 dicembre 2026 sul sito online: chiave del tema, service worker e pagine
  `/privacy/` e `/en/privacy/` a cui punta il piè di pagina. Se il sito cambia, vanno ricontrollati.
- Il service worker del sito tratta `/fotografia/` come una normale pagina HTML (prima la rete,
  poi la cache) e non intercetta le richieste verso altri domini: non servono modifiche.
- Il `.htaccess` del sito imposta una Content-Security-Policy per tutte le pagine tranne `/china/`,
  e non ammette l'host delle immagini. `fotografia/.htaccess` la sostituisce per questa sola cartella
  con quella della galleria, dentro un blocco `<If>` perché Apache applica per ultimi i blocchi `<If>`
  (prima quelli della cartella madre, poi quelli della sottocartella). La stessa policy è anche in un
  tag `<meta>` della pagina.
- Il deploy del sito non cancella nulla sul server e la sua pulizia tocca solo `_astro/`.

## Interfaccia

- La galleria si apre sui provini, con tutte le fotografie: il loro indirizzo è quello senza `#foto=`.
  Quella che si sceglie si apre nel mirino, e Indietro torna ai provini. All'apertura si caricano solo
  le miniature: i file grandi si chiedono quando si sceglie una fotografia.
- L'indirizzo segue la fotografia nel mirino (`#foto=<nome>`), così si può copiare e mandare: chi lo
  apre arriva su quella fotografia. Viene riscritto sul posto: scorrere la serie non allunga la
  cronologia.
- Dal mirino, `[provini]` aggiunge una voce alla cronologia: Indietro li chiude, Avanti li riapre sulla
  fotografia in vista. Ricaricando la pagina con i provini aperti, i provini restano aperti. Un link
  a una fotografia aperto mentre i provini sono aperti li chiude su quella fotografia.
- Tastiera: nel mirino frecce, Pag su e Pag giù, Inizio, Fine e Spazio scorrono la serie da qualunque
  punto della pagina; sui provini scorrono la pagina. Le lettere `p`, `d` e `f` (provini, dati, solo foto) valgono solo quando la tastiera
  è su un elemento della galleria, cioè dopo Tab o un clic: una lettera battuta o dettata per errore
  a pagina appena aperta non fa nulla.
- L'aiuto dice in tre righe come ci si muove: il gesto per cambiare foto (tocco o mouse e tastiera,
  secondo il dispositivo), la scala a destra, che intanto si accende, e i provini. È aperto la prima
  volta che si vede il mirino, se ne va al primo gesto e torna con il tasto `[?]`. Non copre mai la fotografia: sul
  telefono prende per quel momento il posto del luogo e dei dati. Non scrive nulla sul dispositivo di
  chi visita, quindi si ripresenta a ogni visita. Con una sola fotografia, o con un tema che ne ha una
  sola, non c'è.
- L'aiuto sta dove il pollice si appoggia per scorrere, quindi al tocco il tasto e il riquadro lasciano
  passare le dita alla serie: uno scorrimento può cominciare lì, un tocco vale come pressione del tasto.
- Chi usa un lettore di schermo trova la spiegazione, in parole adatte alla tastiera, sotto il titolo
  della pagina, e la sente a ogni pressione di `[?]`.
- Mentre la serie scorre la pagina aggiorna solo il contatore: titolo, dati e nitidezza seguono quando
  la foto arriva. Il lavoro fatto durante lo scorrimento fa saltare un fotogramma ad alcuni browser.
- I testi stanno in `site/strings.json`, in italiano e in inglese; i temi sono scritti come parole, o
  con l'etichetta data in `tagLabels` (in `gallery.config.json`) per ciascuna lingua.
- Titolo, descrizione e didascalia di una foto che esistono solo in italiano compaiono così anche
  nella pagina inglese, marcati come italiano (`lang="it"`) per chi usa un lettore di schermo.
- I dati del manifest sono letti con sospetto: testi troppo lunghi vengono troncati, una data che
  non è una data non viene mostrata, un nome di foto ripetuto vale una volta sola.

## Tornare indietro

Lo scheletro sul sito nasce dal contenuto di `main`. Per tornare alla versione precedente si annulla
il commit e si lascia fare alla pubblicazione:

```bash
git revert <commit>
```

```bash
git push
```

Il workflow Deploy ricostruisce lo scheletro, vede che è diverso da quello online e lo ricarica; le
fotografie non cambiano. Se il workflow fallisce all'ultimo passo, "Open the live gallery in a
browser", la galleria online non funziona in un browser: è il segnale per annullare.

## Limiti noti

- I test automatici usano Chromium, anche emulando un telefono. Safari e Firefox non ne fanno parte.
- Durante il passaggio animato tra mirino e provini (meno di mezzo secondo) la pagina non sente
  tocchi e clic: lo fanno le transizioni di vista del browser. La tastiera funziona anche lì.
- Con il testo del browser ingrandito a una volta e mezza o più, sul telefono il riquadro dell'aiuto può
  coprire il titolo finché è aperto. Se ne va al primo gesto.
- Una foto il cui file `.yml` non ha `alt.en` porta nella pagina inglese la descrizione italiana
  (marcata come italiano). Le foto pubblicate finora le hanno entrambe.
- Senza JavaScript la galleria non mostra fotografie (c'è un messaggio). Le immagini non sono
  nell'HTML, quindi i motori di ricerca le indicizzano meno bene di una pagina statica.
- Se GitHub Pages non risponde, la pagina mostra un messaggio con un pulsante per riprovare.
- Le immagini già codificate si riprendono dalla cache di GitHub Actions che, dopo una settimana senza build, viene
  svuotata: allora si riprendono dalla galleria pubblicata. Si codificano da capo solo le foto nuove, o tutte se cambiano
  le impostazioni di codifica (circa 20 secondi l'una). Per rifarle comunque dai sorgenti, per esempio se si sospetta che
  un'immagine pubblicata sia stata alterata, si alza `PIPELINE_VERSION` in `scripts/lib/images.js`.
- GitHub Pages può tenere in cache il manifest per qualche minuto: una foto nuova può comparire con questo ritardo. Il
  browser invece lo richiede a ogni visita.
- Le fotografie sono pubbliche e scaricabili: il limite di 2400 px è l'unica protezione.
- I controlli settimanali si disattivano dopo 60 giorni senza attività nel repository (regola di
  GitHub per i repository pubblici): vanno riattivati dalla scheda Actions.
- L'immagine di anteprima dei link (`media/share.jpg`) ha un indirizzo fisso: dopo un cambio di
  foto di copertina i social possono mostrare la vecchia finché la loro cache non scade.
- `film_simulation` va scritta a mano: non è tra i dati standard letti dall'originale.
