#!/bin/bash
# Runs Codex image jobs in parallel (at most 4): bash tools/run_jobs.sh job1 job2 ...   (from art-samples/frost-buildings-r2/)
# Each job is jobs/<job>/prompt.txt with its reference pictures listed in jobs/<job>/refs.txt (paths from this folder).
cd "$(dirname "$0")/.."
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
one() { j=$1; bash $S/run_codex.sh jobs/$j $(cat jobs/$j/refs.txt) > /dev/null; echo "$j: $(tail -1 jobs/$j/codex.log)"; }
export -f one; export S
printf '%s\n' "$@" | xargs -P 4 -I{} bash -c 'one {}'
