# Foto in arrivo

Lascia qui le foto: vengono ripulite, vanno nella [galleria](https://www.andreacastagna.info/fotografia/) e l'originale
resta in questo repository, che è privato.

## Cosa devi fare

1. **Una volta sola:** [crea la chiave](#una-volta-sola) con cui questo repository scrive nella galleria. Finché non c'è le
   foto aspettano qui, senza perdersi.
2. **Per ogni foto:** [caricala con quattro righe](#caricare-una-foto): titolo, descrizione, luogo e temi.
3. **Se ricevi una segnalazione:** apri il suo link e [completa quello che manca](#se-manca-qualcosa).

## Come funziona

Quando premi «Commit changes» parte tutto da solo:

1. vengono lette le tue righe e si prepara una copia della foto: 3000 px sul lato lungo, senza GPS, numeri di serie e
   altri metadati;
2. se manca qualcosa, o hai chiesto di aspettare, la foto resta qui e ricevi una segnalazione; le altre vanno avanti;
3. la copia e i suoi testi entrano nella galleria, che ricontrolla tutto e si aggiorna. Le foto già online non vengono
   toccate;
4. quando la foto è online ricevi un avviso con il link e i testi pubblicati, e l'originale passa nella cartella
   `pubblicate`, con il nome che la foto ha nella galleria.

Se vuoi seguirlo mentre lavora, è nella pagina [Actions](../../actions).

## Caricare una foto

1. Apri **[Carica una foto](../../upload/main)** e trascina il file: un JPEG a piena risoluzione con i suoi metadati
   (servono per i dati di scatto), fino a 25 MB. Se pesa di più esportalo con qualità 90: nella galleria va comunque a
   3000 px.
2. Nel riquadro grande sotto il file scrivi queste righe:

   ```text
   titolo: Lago Nero all'alba
   descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
   luogo: Alta Val Brembana
   temi: montagna, lago
   ```

3. Premi **Commit changes**.

Di solito in una decina di minuti la foto è online, e GitHub ti manda un avviso con il link e i testi pubblicati.

Ogni riga comincia con la sua voce e i due punti; solo la descrizione può continuare nelle righe sotto. Quello che scrivi
diventa pubblico: se vuoi lasciarti un appunto comincia la riga con **#**, e resta qui. La casella piccola sopra il
riquadro lasciala com'è.

- **titolo** e **descrizione** sono obbligatori. La descrizione è una frase che dice cosa si vede, per chi non può
  vedere la foto.
- **luogo**: tienilo generico (una valle, una città), perché la galleria è pubblica.
- **temi**: separati da virgole. Quelli che ci sono già li vedi nei provini della galleria; un tema nuovo si aggiunge da
  solo ai filtri.

Il nome del file non conta: l'indirizzo della foto nasce dal titolo.

## Più foto insieme

Trascinale tutte e scrivi sopra le righe di ognuna il nome del suo file. Luogo e temi uguali per tutte si scrivono una
volta sola, in cima:

```text
luogo: Alta Val Brembana
temi: montagna

DSCF1234.jpg
titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole

DSCF1240.jpg
titolo: Due cavalli
descrizione: Due cavalli in controluce brucano sulla linea dell'orizzonte
```

## Se manca qualcosa

Se manca il titolo o la descrizione, o c'è una riga che non si capisce, la foto aspetta: non viene pubblicato nulla a
caso. Le altre vanno avanti e la galleria resta com'era. Ricevi una segnalazione (le trovi tutte in
[Issues](../../issues)) che dice cosa non va, con il link **Completa qui** (o **Correggi qui**, se la pagina c'è già):
apre una pagina con le righe già pronte. Correggile, togli quello che non vuoi pubblicare e conferma: vale solo l'ultima
cosa che hai scritto, per intero. Quando la foto è online la segnalazione si chiude da sola.

Se nella pagina [Actions](../../actions) vedi un'esecuzione «Cancelled», non si è perso nulla: delle sue foto si occupa
quella dopo.

## Righe facoltative

| Riga                                     | A cosa serve                                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `titolo inglese:` `descrizione inglese:` | Per la pagina inglese. Se mancano mostra l'italiano                                                                 |
| `didascalia:` `didascalia inglese:`      | Un testo più lungo, nel pannello dei dati. Anche questo può continuare nelle righe sotto                            |
| `in evidenza: sì`                        | In testa alla galleria                                                                                              |
| `pellicola: Classic Chrome`              | La simulazione pellicola, che il file non dice                                                                      |
| `data: 12/10/2026 07:41`                 | Solo se il file non ha la data di scatto, o ne ha una sbagliata                                                     |
| `sostituisce: Lago Nero all'alba`        | Prende il posto di una foto già online, quella con questo titolo. I testi che non riscrivi restano                  |
| `nascosta: sì`                           | Per ora resta qui e non la vede nessuno. Quando vuoi pubblicarla, togli la riga nella pagina della sua segnalazione |

## Cambiare i testi di una foto già online, o toglierla

Si fa nella galleria: nell'avviso di ogni foto c'è il link **Correggi i testi**, e
[qui](https://github.com/cevaboyz/fotografia/blob/main/docs/AGGIUNGERE-FOTO.md#modificare) c'è come fare il resto.

## Una volta sola

Questo repository ha bisogno di una chiave per scrivere nella galleria. Si crea dal computer, in una finestra in cui si
incollano i comandi. Lasciala aperta fino all'ultimo passo.

- **Windows:** premi il tasto Windows, scrivi `PowerShell` e apri **Windows PowerShell**, quello senza ISE e senza (x86)
  nel nome.
- **Mac:** premi ⌘ spazio, scrivi `Terminale` e premi Invio.

1. Crea la chiave.

   Windows (fa due domande sulla _passphrase_: premi Invio tutte e due le volte, senza scrivere nulla):

   ```powershell
   ssh-keygen -t ed25519 -C "arrivo foto" -f $HOME\chiave-galleria
   ```

   Mac:

   ```bash
   ssh-keygen -t ed25519 -N "" -C "arrivo foto" -f /tmp/chiave-galleria
   ```

   Se chiede `Overwrite (y/n)?` c'è già la chiave di una prova precedente: scrivi `y`, premi Invio e rifai i punti 2 e 3
   con quella nuova.

2. Apri le [Deploy keys della galleria](https://github.com/cevaboyz/fotografia/settings/keys/new) e in **Title** scrivi
   `Arrivo foto`. Poi copia la parte **pubblica**.

   Windows:

   ```powershell
   Get-Content $HOME\chiave-galleria.pub | Set-Clipboard
   ```

   Mac:

   ```bash
   pbcopy < /tmp/chiave-galleria.pub
   ```

   Incollala in **Key** (comincia con `ssh-ed25519`), accendi **Allow write access** e premi **Add key**.

3. Apri un [nuovo secret di questo repository](../../settings/secrets/actions/new) e in **Name** scrivi
   `CHIAVE_GALLERIA`; se c'è già, aggiornalo dalla [lista](../../settings/secrets/actions), con la matita. Poi copia la
   parte **privata**.

   Windows:

   ```powershell
   Get-Content $HOME\chiave-galleria | Set-Clipboard
   ```

   Mac:

   ```bash
   pbcopy < /tmp/chiave-galleria
   ```

   Incollala in **Secret** (comincia con `-----BEGIN`) e premi **Add secret**. Tra il comando e l'incolla non copiare
   altro: gli appunti tengono una cosa sola. Dopo, invece, copia una parola qualsiasi: prende il posto della chiave.

4. Prova la chiave: [Pubblica le foto](../../actions/workflows/pubblica.yml), **Run workflow**. In un paio di minuti la
   riga nuova, in cima all'elenco, diventa verde; se qualcosa non va ricevi una segnalazione che dice cosa rifare.

5. Quando la prova è verde cancella i due file.

   Windows:

   ```powershell
   Remove-Item $HOME\chiave-galleria, $HOME\chiave-galleria.pub
   ```

   Poi apri **Impostazioni > Sistema > Appunti** e premi **Cancella**: Windows può tenere una cronologia di quello che
   copi, e lì dentro ci sarebbe anche la chiave.

   Mac:

   ```bash
   rm /tmp/chiave-galleria /tmp/chiave-galleria.pub; pbcopy < /dev/null
   ```

Se pensi che qualcuno abbia visto la chiave, cancellala dalle
[Deploy keys](https://github.com/cevaboyz/fotografia/settings/keys) e ripeti questi passi: quella vecchia non apre più
nulla. Le foto già online non ne risentono.
