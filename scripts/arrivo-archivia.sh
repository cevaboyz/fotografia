#!/usr/bin/env bash
# Files the originals of the photographs that have gone to the gallery under "pubblicate/", in the private repository:
# no longer waiting, never thrown away. Nothing but git runs here.
#
#   GITHUB_TOKEN=<token of the workflow> bash scripts/arrivo-archivia.sh <private repository> <results>
set -euo pipefail

out=$(cd "$2" && pwd)
cd "$1"
# What has not been sent stays where it is.
if [ -f "$out/spedizione" ] && [ "$(cat "$out/spedizione")" != ok ]; then exit 0; fi
remote=${ARRIVO_URL:-https://github.com/${GITHUB_REPOSITORY:-}.git}

# The token is read by git when it needs it: it is never on a command line, nor in a file.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.helper
# shellcheck disable=SC2016  # expanded by the shell that git starts, not by this one
export GIT_CONFIG_VALUE_0='!f() { echo username=x-access-token; echo "password=$GITHUB_TOKEN"; }; f'

git config user.name 'Arrivo foto'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

# What the repository holds under a name now; nothing if the name is not there.
content() { git ls-files -s -- ":(literal)$1" | cut -d ' ' -f 2; }

file_away() {
  local from blob to target n moved=no
  while IFS= read -r -d '' from && IFS= read -r -d '' blob && IFS= read -r -d '' to; do
    # Filed or taken away in the meantime, or sent again: what is there now is another photograph, and it waits.
    if [ "$(content "$from")" != "$blob" ]; then
      [ -z "$to" ] || moved=no
      continue
    fi
    if [ -z "$to" ]; then
      # A text goes with its photograph, which comes just before it in the list.
      if [ $moved = yes ] && [[ $from == *.[tT][xX][tT] ]]; then git rm -q -- ":(literal)$from"; fi
      continue
    fi
    if ! [[ $to =~ ^pubblicate/[a-z0-9-]+\.(jpe?g|png|tiff?|webp)$ ]]; then
      echo "errore  non archivio in $to" >&2
      exit 1
    fi
    # When a photograph takes the place of another, the original of the first one is kept as well.
    target=$to
    n=2
    while [ -n "$(content "$target")" ]; do
      target="${to%.*}-$n.${to##*.}"
      n=$((n + 1))
    done
    mkdir -p pubblicate
    git mv --sparse -- "$from" "$target"
    moved=yes
  done < "$out/moves"
}

for _ in 1 2 3; do
  file_away
  git diff --cached --quiet && exit 0
  git commit -q -m 'Pubblicate: originali archiviati'
  git push -q "$remote" HEAD:main && echo 'originali archiviati in pubblicate/' && exit 0
  # Something else has arrived meanwhile: start again from there.
  git fetch -q "$remote" main
  git reset -q --hard FETCH_HEAD
done
echo 'errore  non riesco ad archiviare gli originali: riprovo alla prossima foto' >&2
exit 1
