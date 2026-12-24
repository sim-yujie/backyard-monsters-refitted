#!/usr/bin/env bash
# Run from server/. Keep the same non-DB web consumers as the original web job.
set -euo pipefail
manifest=$(mktemp)
trap 'rm -f -- "$manifest"' EXIT
git grep -lzE "\.\./web/|['\"]web['\"]|web/" -- '*.test.ts' ':!*.db.test.ts' > "$manifest" || {
  echo "Failed to select any server tests that read web files" >&2
  exit 1
}
mapfile -d '' -t files < "$manifest"
(( ${#files[@]} > 0 )) || exit 1
selected=()
for file in "${files[@]}"; do
  [[ "$file" == *.test.ts && "$file" != *.db.test.ts && -f "$file" ]] || exit 1
  # These four replays only read the combat and sandbox fixtures from web/.
  if [[ ${UI_ONLY:-false} == true ]]; then
    case "$file" in
      src/services/base/combat/attackLoot.test.ts|src/services/base/combat/battle.test.ts|src/services/base/combat/repeatParity.test.ts|src/services/base/finaliseAttack.test.ts) continue ;;
    esac
  fi
  selected+=("$file")
done
(( ${#selected[@]} > 0 )) || exit 1
echo "${#selected[@]} server test files read web files"
bun test --isolate "${selected[@]/#/./}"
