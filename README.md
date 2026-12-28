# fotografia

Galleria fotografica statica per un sito personale con poco spazio: sul sito resta solo uno
scheletro di circa 150 kB (HTML, CSS, JavaScript, font), mentre le immagini sono servite da
GitHub Pages.

```
photos/*.jpg + *.yml ──► GitHub Actions ──► GitHub Pages   immagini AVIF/WebP + manifest.json
                              │
                              └──────────► sito personale  /fotografia/  (scheletro, nessuna immagine)

visitatore ──► /fotografia/ ──► legge manifest.json da GitHub Pages ──► mostra provini e mirino
```

- La galleria si apre sui provini, con tutte le foto in una pagina e i filtri per tema. Quella che si
  sceglie si guarda come dal mirino di una fotocamera: una fotografia per schermata, lo strumento
  intorno e mai sopra la foto. Si scorre con il dito, la rotella o le frecce; la scala sul bordo fa
  correre lungo la serie. Ogni foto diventa nitida quando si ferma.
- `[dati]` apre i dati di scatto con angolo di campo, apertura e istogramma; `[provini]` torna a tutte
  le foto; `[solo foto]` toglie lo strumento.
- La prima volta che si vede il mirino un piccolo riquadro spiega i gesti e se ne va al primo di essi;
  `[?]` lo riporta.
- Link diretto a ogni foto, italiano e inglese, tastiera, mirino sempre scuro e provini che seguono
  il tema giorno/notte del sito.
- Le immagini pubblicate non contengono metadati: i dati di scatto stanno in un file di testo accanto a ogni foto.
- Cambiare host delle immagini richiede solo una variabile (`MEDIA_BASE_URL`).

## Uso quotidiano

Dal sito di GitHub: si trascina l'originale nel repository privato di arrivo, si scrivono titolo, descrizione, luogo e
temi, e la foto va online da sola ([come funziona](docs/AGGIUNGERE-FOTO.md)). Dal computer, con il terminale:

```bash
npm install
```

```bash
npm run ingest -- /percorso/foto-esportata.jpg
```

Poi si compilano titolo e testo alternativo nel file `.yml` creato in `photos/`, si fa commit e push
su `main`: il resto è automatico. Dettagli in [docs/AGGIUNGERE-FOTO.md](docs/AGGIUNGERE-FOTO.md).

| Comando                 | Cosa fa                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `npm run ingest -- …`   | Prepara una o più foto: ridimensiona, toglie i metadati, crea il file `.yml` |
| `npm run validate`      | Controlla `photos/` (metadati, testi, dimensioni)                            |
| `npm run build`         | Genera `dist/site-pages`; in CI anche `dist/site-ovh` (lo scheletro)         |
| `npm run serve`         | Anteprima locale su http://127.0.0.1:4173/                                   |
| `npm test`              | Test unitari e della pipeline                                                |
| `npm run build:demo`    | Galleria di prova con immagini sintetiche, usata dai test nel browser        |
| `npm run serve:demo`    | Anteprima locale della galleria di prova                                     |
| `npm run test:e2e`      | Test nel browser (mirino, provini, accessibilità, sicurezza)                 |
| `npm run check`         | Tutti i controlli in sequenza, come in CI                                    |
| `npm run smoke`         | Verifica dall'esterno che la galleria pubblicata sia raggiungibile           |
| `npm run smoke:browser` | Apre la galleria pubblicata in un browser e controlla che funzioni           |

In locale `npm run build` non conosce l'indirizzo pubblico delle immagini e salta lo scheletro: per
generarlo aggiungi `-- --media-base-url https://<utente>.github.io/<repository>/`.

`npm run test:e2e` richiede Chromium: la prima volta `npx playwright install chromium`.

## Documentazione

- [docs/SETUP.md](docs/SETUP.md): configurazione iniziale, passo per passo
- [docs/AGGIUNGERE-FOTO.md](docs/AGGIUNGERE-FOTO.md): aggiungere, modificare e togliere fotografie
- [docs/ARCHITETTURA.md](docs/ARCHITETTURA.md): come è fatto, controlli automatici, limiti noti
- [SECURITY.md](SECURITY.md): modello di sicurezza e segnalazioni

## Licenza

Il codice è distribuito con licenza MIT ([LICENSE](LICENSE)). Le fotografie in `photos/` non sono
coperte dalla licenza MIT: vedi [LICENSE-PHOTOS.md](LICENSE-PHOTOS.md).
