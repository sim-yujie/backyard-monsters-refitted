#!/usr/bin/env bash
# render_classic.sh mortar|lance : the Classic re-render of a turning Frostmaw tower (owner: "render", desk
# frost-classic-r1): the Modern scripts (game/mortar_game.py, game/lance_game.py, game/frost_game.py) unchanged, run
# through classic_run.py (classic3d.apply() before each render), into classic/render/<what>/. One GPU lock (gpu.sh).
# Only the poses the game uses are rendered (Mortar: idle 0 + fire 9, 12, 28, 36, 45; Lance: idle 0 + fire 17, 24, 39).
# Damaged: the same seeds as Modern (Mortar 20 + tier with its turret at the still's heading, Lance 30 + tier), so
# they stand on the Modern damaged shadows. Destroyed: one wreck each (its own seed; its shadow is made from it).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
G="$HERE/../game"
NB=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-towers-files/art3d/frost-towers/neon-b/models
NL=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-towers-files/art3d/frost-towers/neon-lance/models
R="$HERE/render"
RUN="--python-exit-code 1 -P $HERE/classic_run.py --"
F='grep -E "DONE|CLASSIC|Error|Traceback"'
job="$R/_job-$1.sh"
mkdir -p "$R"
case $1 in
  mortar)
    {
      for t in 1 2 3; do
        echo "blender -b --factory-startup $RUN $G/mortar_game.py $t $R/mortar/t$t stills 2>&1 | $F"
        echo "blender -b --factory-startup $RUN $G/mortar_game.py $t $R/mortar/t$t cells 0,9,12,28,36,45 2>&1 | $F"
        echo "TURN=MortarTurret:326.25 blender -b $NB/mortar-t$t.blend $RUN $G/frost_game.py $R/mortar-states L$t-damaged- -60,-84,120,76 8 70 damaged $((20 + t)) 2>&1 | $F"
      done
      echo "TURN=MortarTurret:326.25 blender -b $NB/mortar-t1.blend $RUN $G/frost_game.py $R/mortar-states L1-destroyed- -60,-84,120,76 8 70 destroyed 25 2>&1 | $F"
    } > "$job" ;;
  lance)
    {
      for t in 1 2 3; do
        echo "CLASSIC3D=SKY=0.82,GLOW=0.55 blender -b $NL/lance-t$t.blend $RUN $G/lance_game.py $t $R/lance/t$t stills 2>&1 | $F"
        echo "CLASSIC3D=SKY=0.82,GLOW=0.55 blender -b $NL/lance-t$t.blend $RUN $G/lance_game.py $t $R/lance/t$t cells 0,17,24,39 2>&1 | $F"
        echo "CLASSIC3D=SKY=0.82,GLOW=0.55 blender -b $NL/lance-t$t.blend $RUN $G/frost_game.py $R/lance-states L$t-damaged- -70,-150,70,80 8 70 damaged $((30 + t)) 2>&1 | $F"
      done
      echo "CLASSIC3D=SKY=0.82,GLOW=0.55 blender -b $NL/lance-t1.blend $RUN $G/frost_game.py $R/lance-states L1-destroyed- -70,-150,70,80 8 70 destroyed 35 2>&1 | $F"
    } > "$job" ;;
esac
"$G/gpu.sh" "bash $job"
rm -f "$job"
echo "RENDER DONE $1"
