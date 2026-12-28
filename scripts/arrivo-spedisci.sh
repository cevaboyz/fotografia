#!/usr/bin/env bash
# Sends the photographs prepared by arrivo.js to the gallery. It is the only step that holds the key of the gallery, so
# nothing but git and ssh runs here: no code that comes from packages.
#
#   CHIAVE_GALLERIA=<private key> GALLERIA=<owner/name> bash scripts/arrivo-spedisci.sh <gallery> <results>
#
# How it went is written in <results>/spedizione, for the step that tells the person.
set -euo pipefail

gallery=$1
out=$(cd "$2" && pwd)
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
  trap 'rm -f "$keys/key" "$keys/known_hosts"; rmdir "$keys"' EXIT
  printf '%s\n' "$CHIAVE_GALLERIA" | tr -d '\r' > "$keys/key"
  # The keys of GitHub's own servers, from GitHub, over a connection that is verified in another way (HTTPS).
  curl -fsS --retry 3 https://api.github.com/meta | jq -r '.ssh_keys[] | "github.com " + .' > "$keys/known_hosts"
  export GIT_SSH_COMMAND="ssh -i $keys/key -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$keys/known_hosts"
fi
unset CHIAVE_GALLERIA

cd "$gallery"
git config user.name 'Arrivo foto'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add --pathspec-from-file="$out/files"
git commit -q -F "$out/commit"

for _ in 1 2 3; do
  if git push -q "$remote" HEAD:main 2> "$out/push.log"; then
    git rev-parse HEAD > "$out/sha"
    echo ok > "$out/spedizione"
    echo "spedite nella galleria: $(git log -1 --format=%s)"
    exit 0
  fi
  cat "$out/push.log" >&2
  if grep -qiE 'read.only' "$out/push.log"; then
    give_up chiave-sola-lettura 'la chiave può leggere la galleria ma non scriverci'
  elif grep -qiE 'permission denied|invalid format|error in libcrypto|load key|repository not found' "$out/push.log"; then
    give_up chiave-rifiutata 'la galleria non riconosce la chiave'
  elif grep -qiE 'fetch first|non-fast-forward|\[rejected\]|cannot lock ref' "$out/push.log"; then
    # The gallery has changed in the meantime: the photographs go on top of the change.
    git fetch -q "$remote" main
    git rebase -q FETCH_HEAD || give_up altro 'la galleria è cambiata nello stesso momento, sugli stessi file'
  else
    sleep 5
  fi
done
give_up altro 'la galleria non ha accettato le foto'
