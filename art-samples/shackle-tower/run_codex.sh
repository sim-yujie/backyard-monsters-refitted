#!/bin/bash
# One Codex image call: bash run_codex.sh <job folder> <reference images...>
# The prompt is <job folder>/prompt.txt (it must say: "Generate an image using your image generation tool
# (one image only...)" and "Save the final PNG as <name>.png in the current working directory").
# Codex writes the PNG into the job folder; its log is <job folder>/codex.log (last line "exit N").
# Check first: `codex login status` (if logged out, the OWNER must run `codex login`; you cannot).
# Runs in the foreground, usually 2-6 minutes; give the Bash call a 600000 ms timeout.
dir="$1"; shift
args=()
for img in "$@"; do args+=(-i "$(cd "$(dirname "$img")" && pwd)/$(basename "$img")"); done
cd "$dir" && codex exec -m gpt-6.1-sol --skip-git-repo-check -s workspace-write "${args[@]}" - < prompt.txt > codex.log 2>&1
echo "exit $?" >> codex.log
tail -3 codex.log
