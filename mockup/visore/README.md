# Mockup "Visore"

Proposta di nuova interfaccia per la galleria. È un mockup: non entra nella build, non viene pubblicato e non tocca
né le foto né il sito in produzione.

## L'idea

La galleria vista dal mirino di una fotocamera. Si entra direttamente dentro una fotografia: lo strumento le sta
intorno e non la copre mai.

- **Mirino**: una foto per schermata. Si scorre in verticale, una foto alla volta: basta un colpo di pollice, oppure
  trascinare la foto per un tratto e lasciarla.
- **Messa a fuoco**: è il momento che dà carattere al tutto. Ogni foto arriva sfocata; quando si ferma diventa
  nitida, le parentesi di fuoco si stringono sull'inquadratura e lampeggiano in verde, una volta. Lo stato di
  caricamento e l'effetto coincidono: il verde significa che l'immagine è arrivata davvero. Mentre la serie
  scorre cambia solo il contatore; titolo, dati e luce d'ambiente seguono quando la foto è arrivata.
- **Scala dei fotogrammi**: sul bordo destro c'è una tacca per ogni foto. Trascinando il dito lungo la scala
  la serie scorre veloce, con il numero del fotogramma in grande.
- **Dati**: tempo, diaframma, ISO e focale sotto la foto, come in un mirino elettronico. Il pannello `[dati]`
  aggiunge l'angolo di campo e l'apertura disegnati a partire dai numeri, e l'istogramma calcolato dai pixel.
- **Provini**: tutte le foto in una pagina, intere e mai ritagliate, con i filtri per tema. Con il tema chiaro
  diventano un tavolo luminoso.
- **Solo foto**: toglie lo strumento, anche con un tocco sulla fotografia; un altro tocco lo riporta. Su un
  telefono in verticale una foto orizzontale si corica e riempie lo schermo: basta girare il telefono.
- **Connessione debole**: se una fotografia non arriva, il fotogramma lo dice sopra l'anteprima sfocata e offre
  `[riprova]`. Quando la connessione torna, la pagina riprova da sola.

Font, colori e dettagli (logo `AC_`, tasti tra parentesi quadre, linee da 1 px) sono quelli del sito principale.

## Provarlo in locale

Dalla cartella del repository:

```bash
node scripts/serve.js mockup/visore 4180
```

Poi apri `http://127.0.0.1:4180/`. Le fotografie arrivano dalla galleria pubblicata, quindi serve la connessione.
Per provarlo come su un telefono: strumenti per sviluppatori del browser, vista dispositivo, 390 x 844.

Tastiera: frecce per muoversi, `p` provini, `d` dati, `f` solo foto, `Esc` per tornare indietro.

## Cosa manca, di proposito

- La pagina inglese e i collegamenti diretti alla singola foto (`#foto=...`).
- I test automatici del progetto: il mockup è stato controllato con script a parte (tocco, tastiera, rotella e
  trackpad, sovrapposizioni su 19 formati di schermo, regole di accessibilità), che non fanno parte del repository.
- La memoria del tema giorno/notte condivisa con il sito.

## Limiti dei controlli

- Tutte le prove sono state fatte con Chromium su un computer: nessun telefono vero, né Safari né Firefox.
- Lo scorrimento con il trackpad è stato provato solo con una simulazione dell'inerzia.
- La fluidità dipende dal dispositivo: qui non si può misurare su un telefono reale.
- Safari segnala la fine dello scorrimento solo dalla versione 26.2: sugli iPhone meno aggiornati la pagina usa
  un'attesa al suo posto, provata qui solo in simulazione.

## Cosa servirebbe per portarlo in produzione

- Riscrivere `site/` con questa struttura e adeguare i test end-to-end.
- Nessuna modifica alla build delle immagini né al manifest: il mockup legge già quello attuale.
- La Content-Security-Policy resta quella di oggi: il mockup gira con la stessa regola.
