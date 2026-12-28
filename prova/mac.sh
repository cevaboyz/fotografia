#!/usr/bin/env bash
# TEMPORARY, never in main: the commands of the instructions, read from there, on a real Mac. The key is thrown away.
set -euo pipefail
sw_vers
python3 - <<'PY' > /tmp/comandi
import re
print('\n'.join(' '.join(b.split()) for b in re.findall(r'```bash\n(.*?)```', open('arrivo/README.md', encoding='utf-8').read(), re.S)))
PY
cat /tmp/comandi
command() { eval "$(sed -n "$1p" /tmp/comandi)"; }
command 1
command 2
[ "$(pbpaste)" = "$(cat /tmp/chiave-galleria.pub)" ] && echo 'ok    passo 2, negli appunti la parte pubblica'
command 3
[ "$(pbpaste)" = "$(cat /tmp/chiave-galleria)" ] && echo 'ok    passo 3, negli appunti la parte privata'
umask 077
printf '%s\n' "$(pbpaste)" | tr -d '\r' > /tmp/arrivata
[ "$(ssh-keygen -y -f /tmp/arrivata | cut -d' ' -f1,2)" = "$(cut -d' ' -f1,2 /tmp/chiave-galleria.pub)" ] && echo "ok    la chiave, com'è incollata, funziona"
rm /tmp/arrivata
command 4
[ ! -e /tmp/chiave-galleria ] && [ ! -e /tmp/chiave-galleria.pub ] && [ -z "$(pbpaste)" ] && echo 'ok    passo 5, cancellati i file e svuotati gli appunti'
