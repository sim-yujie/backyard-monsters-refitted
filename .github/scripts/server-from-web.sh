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
for file in "${files[@]}"; do
  [[ "$file" == *.test.ts && "$file" != *.db.test.ts && -f "$file" ]] || exit 1
done
echo "${#files[@]} server test files read web files"
bun test --isolate "${files[@]/#/./}"
