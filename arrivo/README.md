# Foto in arrivo

Lascia qui le foto: vengono ripulite, vanno nella [galleria](https://www.andreacastagna.info/fotografia/) e
l'originale resta in questo repository, che è privato.

## Caricare una foto

1. Apri **[Carica una foto](../../upload/main)** e trascina il file: un JPEG a piena risoluzione con i suoi
   metadati (servono per i dati di scatto), fino a 25 MB.
2. Nel riquadro grande sotto il file scrivi queste righe:

   ```text
   titolo: Lago Nero all'alba
   descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole
   luogo: Alta Val Brembana
   temi: montagna, lago
   ```

3. Premi **Commit changes**.

Dopo una decina di minuti la foto è online e ricevi un avviso da GitHub con il link.

- **descrizione**: una frase che dice cosa si vede, per chi non può vedere la foto. È obbligatoria, come il titolo.
- **luogo**: tienilo generico (una valle, una città), perché la galleria è pubblica.
- **temi**: separati da virgole. Quelli che ci sono già li vedi nei provini della galleria; un tema nuovo si aggiunge
  da solo ai filtri.

Il nome del file non conta: l'indirizzo della foto nasce dal titolo.

## Più foto insieme

Trascinale tutte e scrivi sopra le righe di ognuna il nome del suo file:

```text
DSCF1234.jpg
titolo: Lago Nero all'alba
descrizione: Lago alpino con il riflesso delle cime illuminate dal primo sole

DSCF1240.jpg
titolo: Due cavalli
descrizione: Due cavalli in controluce brucano sulla linea dell'orizzonte
```

## Se manca qualcosa

La foto aspetta, le altre vanno avanti e la galleria resta com'era. In [Issues](../../issues) trovi una segnalazione che
dice cosa manca, con il link **Completa qui**: apre una pagina con le righe già pronte da riempire. Quando la foto è
online la segnalazione si chiude da sola.

## Righe facoltative

| Riga                                     | A cosa serve                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| `titolo inglese:` `descrizione inglese:` | Per la pagina inglese. Se mancano mostra l'italiano                      |
| `didascalia:` `didascalia inglese:`      | Un testo più lungo, nel pannello dei dati                                |
| `in evidenza: sì`                        | In testa alla galleria                                                   |
| `pellicola: Classic Chrome`              | La simulazione pellicola, che il file non dice                           |
| `data: 12/10/2026 07:41`                 | Solo se il file non ha la data di scatto, o ne ha una sbagliata          |
| `sostituisce: lago-nero-all-alba`        | Prende il posto di una foto già online. I testi che non riscrivi restano |
| `nascosta: sì`                           | Entra nella galleria senza comparire sul sito                            |

## Dove finiscono gli originali

In [`pubblicate/`](pubblicate), con il nome che la foto ha nella galleria. Nella galleria pubblica va solo una versione
ridotta a 3000 px, senza GPS, numeri di serie e altri metadati.

Per cambiare i testi di una foto già online, o per toglierla, si lavora nella galleria:
[le istruzioni sono qui](https://github.com/cevaboyz/fotografia/blob/main/docs/AGGIUNGERE-FOTO.md#modificare).

## Una volta sola

Questo repository ha bisogno di una chiave per scrivere nella galleria. Dal Terminale del Mac:

1. Crea la chiave (due file sulla Scrivania):

   ```bash
   ssh-keygen -t ed25519 -N "" -C "arrivo foto" -f ~/Desktop/chiave-galleria
   ```

2. Copia la parte **pubblica**:

   ```bash
   pbcopy < ~/Desktop/chiave-galleria.pub
   ```

   Incollala nelle [Deploy keys della galleria](https://github.com/cevaboyz/fotografia/settings/keys/new): titolo
   `Arrivo foto`, accendi **Allow write access**, poi **Add key**.

3. Copia la parte **privata**:

   ```bash
   pbcopy < ~/Desktop/chiave-galleria
   ```

   Incollala in un [nuovo secret di questo repository](../../settings/secrets/actions/new): nome `CHIAVE_GALLERIA`, poi
   **Add secret**.

4. Cancella i due file dalla Scrivania:

   ```bash
   rm ~/Desktop/chiave-galleria ~/Desktop/chiave-galleria.pub
   ```

La chiave vale solo per la galleria. Se pensi che qualcuno l'abbia vista, cancellala dalle
[Deploy keys](https://github.com/cevaboyz/fotografia/settings/keys) e ripeti questi passi: le foto già online non ne
risentono.
