#!/bin/bash
# run_sol.sh <job folder> <refs...>: run_codex.sh with the sol model (gpt-6.1-sol)
dir="$1"; shift
args=()
for img in "$@"; do args+=(-i "$(cd "$(dirname "$img")" && pwd)/$(basename "$img")"); done
cd "$dir" && codex exec -m gpt-6.1-sol --skip-git-repo-check -s workspace-write "${args[@]}" - < prompt.txt > codex.log 2>&1
echo "exit $?" >> codex.log
tail -3 codex.log
