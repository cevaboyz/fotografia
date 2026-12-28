# Aggiungere, modificare e togliere fotografie

## Aggiungere dal sito di GitHub

Si fa dal **repository di arrivo**, che è privato: trascini lì l'originale, scrivi quattro righe (titolo,
descrizione, luogo, temi) nel riquadro sotto il file e premi «Commit changes». Il resto è automatico:

1. l'originale viene ridotto a 3000 px e ripulito da GPS, numeri di serie e altri metadati; i dati di scatto
   passano nel file `.yml`;
2. la foto entra in `photos/` con un nome ricavato dal titolo e parte la pubblicazione;
3. quando è online arriva un avviso con il link, e l'originale resta archiviato nel repository privato.

Ogni foto fa per sé: se a una manca qualcosa aspetta, con una segnalazione che dice cosa scrivere, e le altre vanno
avanti. Le istruzioni complete sono nella pagina di quel repository (la copia è in [arrivo/README.md](../arrivo/README.md)),
la configurazione iniziale in [SETUP.md](SETUP.md#7-repository-di-arrivo).

Non caricare mai un originale direttamente in questo repository: è pubblico, e ciò che entra nella cronologia ci resta.

## Aggiungere dal computer, con il terminale

1. Esporta la foto dal tuo editor in JPEG (o TIFF/PNG), a piena risoluzione e con i metadati
   incorporati: servono per leggere i dati di scatto. Il file esportato resta sul tuo computer.
2. Dai un nome parlante al file, perché diventa l'indirizzo della foto
   (`2026-10-lago-nero.jpg` diventa `…/fotografia/#foto=2026-10-lago-nero`).
3. Esegui:

   ```bash
   npm run ingest -- /percorso/2026-10-lago-nero.jpg
   ```

   Si può passare anche una cartella intera. Il comando scrive in `photos/`:
   - `2026-10-lago-nero.jpg`, ridotta a 3000 px sul lato lungo e **senza alcun metadato**
     (GPS, numeri di serie, dati personali);
   - `2026-10-lago-nero.yml`, con i dati di scatto letti dall'originale.

4. Apri il file `.yml` e compila i campi segnati `TODO`:

   ```yaml
   title:
     it: Lago Nero all'alba
     en: Lago Nero at dawn # facoltativo
   alt:
     it: Lago alpino con il riflesso delle cime illuminate dal primo sole
   caption:
     it: Due ore di salita al buio per dieci minuti di luce.
   location: Alta Val Brembana # tienila generica: è un sito pubblico
   tags: [montagna, alba]
   featured: false # true: in testa alla galleria e usata come anteprima dei link
   exif:
     camera: Fujifilm X-T50
     lens: XF16-50mmF2.8-4.8 R LM WR
     focal_length: 23
     focal_length_35: 35
     aperture: 8
     exposure_time: 0.004 # secondi: 0.004 = 1/250
     iso: 125
     taken_at: 2026-10-12T07:41:00
     film_simulation: Classic Chrome # da compilare a mano
   ```

   Altri campi facoltativi: `order: 1` (posizione fissa, i numeri bassi vengono prima) e
   `hidden: true` (resta nel repo ma non viene pubblicata).

5. Controlla e guarda il risultato in locale:

   ```bash
   npm run validate
   ```

   ```bash
   npm run build
   ```

   ```bash
   npm run serve
   ```

6. Commit e push su `main`. Dopo qualche minuto la foto è online: non serve toccare il sito personale.

## Modificare

- **Testi o dati di scatto**: apri `photos/<nome>.yml` sul sito di GitHub, premi la matita, correggi e fai commit
  (oppure modifica il file sul computer, commit e push). Il nome è quello che si legge nell'indirizzo della foto,
  dopo `#foto=`.
- **Sostituire l'immagine** mantenendo i testi: dal repository di arrivo con la riga `sostituisce: nome-esistente`,
  oppure con `npm run ingest -- nuovo-file.jpg --slug nome-esistente --force`.

## Togliere

Cancella i due file (`.jpg` e `.yml`), commit e push. La foto sparisce dal sito al deploy successivo.

Attenzione: resta nella **cronologia git** del repo, che è pubblico. Per toglierla anche da lì
bisogna riscrivere la cronologia (ad esempio con `git filter-repo`) e forzare il push. È il motivo
per cui nel repo entrano solo versioni ridotte e già ripulite.

## Ordine delle foto

Prima quelle con `order`, poi quelle con `featured: true`, poi dalla più recente alla più vecchia
secondo `exif.taken_at`.

## Quanto spazio ho

`npm run build` stampa il peso totale. Il limite di GitHub Pages è 1 GB per sito pubblicato; la
build avvisa a 700 MB e si ferma a 950 MB. A titolo indicativo una foto occupa 1 o 2 MB tra tutte
le sue versioni, ma dipende molto dal soggetto: fa fede il numero stampato dalla build.

## Se il commit viene bloccato

Il controllo prima del commit (lo stesso di CI) blocca:

| Messaggio                           | Cosa fare                                                   |
| ----------------------------------- | ----------------------------------------------------------- |
| `contiene metadati incorporati`     | La foto non è passata da `npm run ingest`: rifallo          |
| `COORDINATE GPS`                    | Come sopra. Non aggirare il controllo: il repo è pubblico   |
| `contiene ancora "TODO"`            | Compila titolo e testo alternativo nel file `.yml`          |
| `manca … .yml` / `nessuna immagine` | Ogni foto ha bisogno di entrambi i file, con lo stesso nome |
| `lato lungo … il limite è 3000px`   | Ripassala da `npm run ingest`                               |
