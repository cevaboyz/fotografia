#!/usr/bin/env bash
# TEMPORARY, never in main: the commands of the instructions, on a real Mac. The key is thrown away.
set -euo pipefail
sw_vers
ssh-keygen -t ed25519 -N "" -C "arrivo foto" -f /tmp/chiave-galleria
pbcopy < /tmp/chiave-galleria.pub
[ "$(pbpaste)" = "$(cat /tmp/chiave-galleria.pub)" ] && echo 'ok    la parte pubblica negli appunti'
pbcopy < /tmp/chiave-galleria
[ "$(pbpaste)" = "$(cat /tmp/chiave-galleria)" ] && echo 'ok    la parte privata negli appunti'
umask 077
printf '%s\n' "$(pbpaste)" | tr -d '\r' > /tmp/arrivata
[ "$(ssh-keygen -y -f /tmp/arrivata | cut -d' ' -f1,2)" = "$(cut -d' ' -f1,2 /tmp/chiave-galleria.pub)" ] && echo 'ok    la chiave incollata funziona'
rm /tmp/arrivata
rm /tmp/chiave-galleria /tmp/chiave-galleria.pub; pbcopy < /dev/null
[ ! -e /tmp/chiave-galleria ] && [ ! -e /tmp/chiave-galleria.pub ] && [ -z "$(pbpaste)" ] && echo 'ok    cancellati i file e svuotati gli appunti'
