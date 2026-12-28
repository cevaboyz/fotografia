#!/usr/bin/env bash
# Files the originals of the photographs that have gone to the gallery under "pubblicate/", in the private repository:
# no longer waiting, never thrown away. Nothing but git runs here.
#
#   GITHUB_TOKEN=<token of the workflow> bash scripts/arrivo-archivia.sh <private repository> <results>
set -euo pipefail

inbox=$1
out=$(cd "$2" && pwd)
remote=${ARRIVO_URL:-https://github.com/${GITHUB_REPOSITORY:-}.git}

# The token is read by git when it needs it: it is never on a command line, nor in a file.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.helper
# shellcheck disable=SC2016  # expanded by the shell that git starts, not by this one
export GIT_CONFIG_VALUE_0='!f() { echo username=x-access-token; echo "password=$GITHUB_TOKEN"; }; f'

cd "$inbox"
git config user.name 'Arrivo foto'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

is_there() { [ -n "$(git ls-files -- ":(literal)$1")" ]; }

file_away() {
  local from to target n
  while IFS= read -r -d '' from && IFS= read -r -d '' to; do
    is_there "$from" || continue # filed, or taken away by the person, in the meantime
    if [ -z "$to" ]; then
      git rm -q -- ":(literal)$from"
      continue
    fi
    # When a photograph takes the place of another, the original of the first one is kept as well.
    target=$to
    n=2
    while is_there "$target"; do
      target="${to%.*}-$n.${to##*.}"
      n=$((n + 1))
    done
    mkdir -p "$(dirname "$target")"
    git mv --sparse -- "$from" "$target"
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
