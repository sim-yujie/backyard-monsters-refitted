#!/bin/bash
# Repaints after the sol critique: weekend m1/m3 (builder needs FOUR arms, worker-ref.png added), madness m3 (Zafreeti/Teratorn mix-up).
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
bash $S/run_codex.sh $H/weekend/m1 $H/refs/finish-posters-modern.png $H/refs/worker-ref.png $H/refs/monsters-ref.png $H/refs/yard-ref.png > /dev/null &
bash $S/run_codex.sh $H/weekend/m3 $H/refs/finish-posters-modern.png $H/refs/worker-ref.png $H/refs/monsters-ref.png $H/refs/yard-ref.png > /dev/null &
bash $S/run_codex.sh $H/madness/m3 $H/refs/finish-posters-modern.png $H/refs/monsters-ref.png $H/refs/yard-ref.png > /dev/null &
wait
for j in weekend/m1 weekend/m3 madness/m3; do echo "$j $(tail -n 1 $H/$j/codex.log) $(ls $H/$j/*.png 2>/dev/null)"; done
