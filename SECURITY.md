# Sicurezza

## Segnalare un problema

Usa la segnalazione privata di GitHub: scheda **Security** del repository, **Report a vulnerability**.
Per favore non aprire una issue pubblica per un problema di sicurezza.

## Cosa protegge il progetto, e come

| Rischio                                                                  | Difesa                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pubblicare posizione GPS, numeri di serie o dati personali               | `npm run ingest` toglie ogni metadato; validazione, hook di pre-commit e CI rifiutano qualunque JPEG in `photos/` che contenga altro oltre ai pixel (EXIF, XMP, IPTC, commenti, anteprime, profili, dati in coda), le sottocartelle e le immagini fuori da `photos/`; un test verifica che le immagini generate ne siano prive                                                         |
| Pubblicare originali a piena risoluzione                                 | Limite di 3000 px e 6 MB sulle sorgenti, 2400 px sulle immagini servite; RAW e TIFF in `.gitignore`                                                                                                                                                                                                                                                                                    |
| Codice iniettato nella pagina (XSS)                                      | Content-Security-Policy senza `unsafe-inline` né `unsafe-eval`, script solo dalla stessa origine; i dati del manifest sono scritti come testo, mai come HTML (regola ESLint); test con manifest ostile                                                                                                                                                                                 |
| Manifest o host delle immagini manomessi                                 | Il manifest può fornire solo testo e immagini: ogni URL è verificato contro l'origine attesa, le voci non valide sono scartate; la CSP limita `img-src` e `connect-src` a quell'origine                                                                                                                                                                                                |
| Furto delle credenziali del sito                                         | Caricamento solo cifrato (SFTP con chiave del server verificata; FTPS con certificato verificato per host che lo offrono), mai FTP in chiaro; credenziali in un environment dedicato, lette da un solo job                                                                                                                                                                             |
| Furto della chiave con cui il repository di arrivo scrive nella galleria | Sta in un secret del repository privato e la vede un solo passo, che usa git e ssh su una macchina dove non è mai girato codice di pacchetti: le foto le prepara un'altra macchina, senza chiavi. Il server di GitHub è verificato con le chiavi che GitHub pubblica (`scripts/github-known-hosts`). La chiave vale solo per questo repository e si revoca da _Settings → Deploy keys_ |
| Cancellazioni accidentali sul sito                                       | Lo script di caricamento accetta solo una sottocartella con il nome della galleria e rifiuta la radice del sito                                                                                                                                                                                                                                                                        |
| Workflow manomessi o Action compromesse                                  | Token in sola lettura per impostazione predefinita, permessi di scrittura solo al job che pubblica; Action fissate al commit; nessun `pull_request_target`; `persist-credentials: false`                                                                                                                                                                                               |
| Dipendenze compromesse                                                   | `npm ci --ignore-scripts` (nessun codice eseguito all'installazione), lockfile, `npm audit` e verifica delle firme ogni settimana, Dependabot, CodeQL                                                                                                                                                                                                                                  |
| Tracciamento dei visitatori                                              | Nessun cookie, nessuno script di terzi, font serviti dal sito stesso                                                                                                                                                                                                                                                                                                                   |

## Cosa non protegge

- Le fotografie pubblicate sono pubbliche: chiunque può scaricarle alla risoluzione servita. L'avviso accanto a ogni foto
  dice di chi è e a chi chiedere, non impedisce di copiarla.
- Un file entrato nella cronologia git resta recuperabile anche dopo la cancellazione, finché la
  cronologia non viene riscritta.
- Un originale caricato per errore direttamente in questo repository: la CI lo rifiuta e il sito non cambia, ma il file
  è già nella cronologia pubblica. Gli originali vanno solo nel repository di arrivo, che è privato.
  [Se succede](docs/AGGIUNGERE-FOTO.md#se-un-originale-è-finito-qui-per-sbaglio).
- Chi avesse la chiave del repository di arrivo potrebbe scrivere qui qualunque cosa, workflow compresi, e da lì
  raggiungere le credenziali del sito. Per chiudere anche questa strada: **Settings → Environments → ovh → Required
  reviewers** con il tuo nome. Costa una conferma a ogni cambio della pagina; le foto non ne hanno bisogno.
- Lo stesso vale nell'altro verso: il repository di arrivo esegue i workflow e gli script che stanno nel `main` di questo,
  con un token che può leggere e scrivere tutto quello che c'è lì. Chi può scrivere qui può quindi arrivare anche agli
  originali. Prima di unire una modifica a `.github/workflows/`, a `scripts/` o alle dipendenze va
  guardata, anche se la propone Dependabot.
- Le immagini sono servite da GitHub Pages: l'indirizzo IP di chi visita la galleria arriva ai
  server di GitHub, come per qualunque risorsa esterna. Va indicato nell'informativa privacy del sito.
- La sicurezza del sito personale nel suo insieme (intestazioni HTTP, HTTPS, account dell'hosting)
  resta fuori da questo repository.
