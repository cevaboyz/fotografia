# photos/

Qui stanno le fotografie pubblicate: per ognuna un file `nome.jpg` e un file `nome.yml`.

Non copiare qui i file a mano. Usa sempre:

```bash
npm run ingest -- /percorso/della/foto-esportata.jpg
```

Il comando ridimensiona l'immagine, toglie tutti i metadati (GPS compreso) e crea il file `.yml`
con i dati di scatto letti dall'originale. Guida completa in [docs/AGGIUNGERE-FOTO.md](../docs/AGGIUNGERE-FOTO.md).
