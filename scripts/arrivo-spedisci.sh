#!/usr/bin/env bash
# Sends the photographs prepared by arrivo.js to the gallery. It is the only step that holds the key of the gallery: it
# runs on a machine where no code that comes from packages has been, and uses nothing but git and ssh.
#
#   CHIAVE_GALLERIA=<private key> GALLERIA=<owner/name> bash scripts/arrivo-spedisci.sh <gallery> <results> [<private repository>]
#
# With nothing to send it only tries the key. How it went is written in <results>/spedizione, for the step that tells
# the person.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$2" && pwd)
now=$([ ! -d "${3:-}" ] || git -C "$3" rev-parse HEAD) # the private repository as it is at this moment
cd "$1"
remote=${GALLERIA_URL:-git@github.com:${GALLERIA:?owner/name of the gallery}.git}

give_up() {
  echo "$1" > "$out/spedizione"
  echo "errore  $2" >&2
  exit 1
}

if [[ $remote == git@github.com:* ]]; then
  [ -n "${CHIAVE_GALLERIA:-}" ] || give_up chiave-manca 'manca il secret CHIAVE_GALLERIA'
  umask 077
  keys=$(mktemp -d)
  trap 'rm -f "$keys/key"; rmdir "$keys"' EXIT
  printf '%s\n' "$CHIAVE_GALLERIA" | tr -d '\r' > "$keys/key"
  export GIT_SSH_COMMAND="ssh -F /dev/null -i '$keys/key' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$here/github-known-hosts' -o GlobalKnownHostsFile=/dev/null"
fi
unset CHIAVE_GALLERIA

push() { git push -q "$@" "$remote" HEAD:main 2> "$out/push.log"; }
# Says why GitHub did not accept the key, when that is the reason.
explain() {
  cat "$out/push.log" >&2
  if grep -qi 'host key verification failed' "$out/push.log"; then
    give_up server 'le chiavi dei server di GitHub non sono quelle scritte in scripts/github-known-hosts'
  elif grep -qiE 'read.only' "$out/push.log"; then
    give_up chiave-sola-lettura 'la chiave può leggere la galleria ma non scriverci'
  elif grep -qiE 'rule violations|protected branch' "$out/push.log"; then
    give_up regole 'una regola su main della galleria impedisce di scriverci'
  elif grep -qiE 'permission denied|permission to .* denied|invalid format|error in libcrypto|load key|repository not found' "$out/push.log"; then
    give_up chiave-rifiutata 'la galleria non riconosce la chiave'
  fi
}

if [ ! -s "$out/files" ]; then
  push --dry-run || { explain && give_up altro 'non riesco a raggiungere la galleria'; }
  echo ok > "$out/spedizione"
  echo 'La chiave della galleria funziona.' | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi

# Something has changed since the photographs were prepared: one may have been taken away, or hidden. What gets out does
# not come back, so nothing goes. The run for that change is already in line, and starts again from the beginning.
if [ -n "$now" ] && [ "$now" != "$(jq -r .head "$out/arrivo.json")" ]; then
  echo superata > "$out/spedizione"
  echo 'Nel frattempo è arrivato altro: non mando nulla, se ne occupa la prossima esecuzione.' | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi

# What comes from the other machine, where code from packages runs, is looked at again before it enters a public history:
# photographs and nothing else, small, with nothing in them but the image.
heaviest=$(jq .images.sourceMaxBytes gallery.config.json)
if grep -qvE '^photos/[a-z0-9-]+\.(jpg|yml)$' "$out/files"; then give_up altro 'nella lista da spedire non ci sono solo foto'; fi
while IFS= read -r file; do
  [ -f "$out/$file" ] && [ ! -L "$out/$file" ] || give_up altro "manca $file"
  if [ "$(wc -c < "$out/$file")" -gt "$heaviest" ] || LC_ALL=C grep -qaP 'Exif\x00\x00|http://ns\.adobe\.com/|ICC_PROFILE|Photoshop 3\.0' "$out/$file"; then
    give_up altro "$file contiene altro oltre all'immagine"
  fi
  cp -- "$out/$file" "$file"
done < "$out/files"

git config user.name 'Arrivo foto'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add --pathspec-from-file="$out/files"
# Nothing new when only this part is run again: they are there already.
git diff --cached --quiet || git commit -q -F "$out/commit"

for _ in 1 2 3; do
  if push; then
    echo ok > "$out/spedizione"
    echo "spedite nella galleria: $(git log -1 --format=%s)"
    exit 0
  fi
  explain
  if grep -qiE 'fetch first|non-fast-forward|\[rejected\]|cannot lock ref' "$out/push.log"; then
    # The gallery has changed in the meantime: the photographs go on top of the change.
    git fetch -q "$remote" main
    git rebase -q FETCH_HEAD || give_up altro 'la galleria è cambiata nello stesso momento, sugli stessi file'
  else
    sleep 5
  fi
done
give_up altro 'la galleria non ha accettato le foto'
