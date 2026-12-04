#!/bin/bash
# One Codex (sol) image call for a Breath of Fire painting (after tools/labfx/sol.sh on feat/labfx-pilot):
#   bash art-samples/breath-jet/sol.sh <job folder holding prompt.txt> [reference images...]
# Writes <job>/sheet.png and <job>/codex.log. Runs in the foreground, 2-8 minutes.
set -e
dir="$1"; shift
[ -f "$dir/prompt.txt" ] || { echo "no $dir/prompt.txt" >&2; exit 2; }
args=()
for img in "$@"; do args+=(-i "$(cd "$(dirname "$img")" && pwd)/$(basename "$img")"); done
cd "$dir" && codex exec -m gpt-6.1-sol --skip-git-repo-check -s workspace-write "${args[@]}" - < prompt.txt > codex.log 2>&1 || true
grep -m1 -i "model" codex.log || true
tail -3 codex.log
[ -f sheet.png ] && echo "painted $dir/sheet.png" || { echo "no sheet.png: see $dir/codex.log" >&2; exit 1; }
