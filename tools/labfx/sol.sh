#!/bin/bash
# One Codex (sol) image call for a Lab-effect painting:
#   tools/labfx/sol.sh <job folder holding prompt.txt> [reference images...]
# Writes <job>/sheet.png (the painting) and <job>/codex.log. Style reference for take B:
# art-samples/labfx/b/style-ref.png (the pilot's light pieces); add the monster's portrait,
# server/public/assets/monsters/<id>-portrait.jpg. Run several jobs at once for several takes.
set -e
dir="$1"; shift
[ -f "$dir/prompt.txt" ] || { echo "no $dir/prompt.txt" >&2; exit 2; }
args=()
for img in "$@"; do args+=(-i "$(cd "$(dirname "$img")" && pwd)/$(basename "$img")"); done
cd "$dir" && codex exec -m gpt-6.1-sol --skip-git-repo-check -s workspace-write "${args[@]}" - < prompt.txt > codex.log 2>&1 || true
tail -3 codex.log
[ -f sheet.png ] && echo "painted $dir/sheet.png" || { echo "no sheet.png: see $dir/codex.log" >&2; exit 1; }
