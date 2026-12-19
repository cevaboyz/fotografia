# fotografia

Galleria fotografica statica per un sito personale con poco spazio: sul sito resta solo uno
scheletro di circa 150 kB (HTML, CSS, JavaScript, font), mentre le immagini sono servite da
GitHub Pages.

```
photos/*.jpg + *.yml ──► GitHub Actions ──► GitHub Pages   immagini AVIF/WebP + manifest.json
                              │
                              └──────────► sito personale  /fotografia/  (scheletro, nessuna immagine)

visitatore ──► /fotografia/ ──► legge manifest.json da GitHub Pages ──► mostra griglia e schede
```

- Griglia a righe giustificate, filtro per tema, vista a schermo intero con didascalia e dati di
  scatto, navigazione da tastiera e a gesti, link diretto a ogni foto, tema giorno/notte, italiano e inglese.
- Le immagini pubblicate non contengono metadati: i dati di scatto stanno in un file di testo accanto a ogni foto.
- Cambiare host delle immagini richiede solo una variabile (`MEDIA_BASE_URL`).

## Uso quotidiano

```bash
npm install
```

```bash
npm run ingest -- /percorso/foto-esportata.jpg
```

Poi si compilano titolo e testo alternativo nel file `.yml` creato in `photos/`, si fa commit e push
su `main`: il resto è automatico. Dettagli in [docs/AGGIUNGERE-FOTO.md](docs/AGGIUNGERE-FOTO.md).

| Comando               | Cosa fa                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| `npm run ingest -- …` | Prepara una o più foto: ridimensiona, toglie i metadati, crea il file `.yml` |
| `npm run validate`    | Controlla `photos/` (metadati, testi, dimensioni)                            |
| `npm run build`       | Genera `dist/site-pages`; in CI anche `dist/site-ovh` (lo scheletro)         |
| `npm run serve`       | Anteprima locale su http://127.0.0.1:4173/                                   |
| `npm test`            | Test unitari e della pipeline                                                |
| `npm run build:demo`  | Galleria di prova con immagini sintetiche, usata dai test nel browser        |
| `npm run serve:demo`  | Anteprima locale della galleria di prova                                     |
| `npm run test:e2e`    | Test nel browser (griglia, scheda, accessibilità, sicurezza)                 |
| `npm run check`       | Tutti i controlli in sequenza, come in CI                                    |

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
