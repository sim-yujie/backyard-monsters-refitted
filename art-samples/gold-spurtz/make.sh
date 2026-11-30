#!/bin/bash
# make.sh <A|B|C> : the Gold Spurtz Cannon's (151, GOLD_SPURTZ_TYPE) whole art set in the owner's chosen look, both looks:
#   Classic  server/public/assets/buildings/goldspurtztower/{normal,damaged,destroyed}_base.png, the two turret strips,
#            the Flash shadow, and buildingbuttons/gold_spurtz_cannon_button.jpg (recolour.py, from the real Flash art)
#   Modern   goldspurtztower/{top,body,turret}.t1@2x.webp (spurtz3d.py tier 3 in Blender, spurtzpost.py 3, export3d.py
#            goldspurtz with AIM_SPLICE=1 so only the "151.t1" aims go into turretAimData.ts), then the @1x/@1.5x copies
# Run from anywhere on the WSL PC (Blender at ~/.local/bin/blender, uv for numpy/pillow/scipy). Takes a GPU lock
# (helper-brief: blender-lock-0, else -1) for the renders only. The rows it prints go in buildingArtTiers.ts (151);
# for C (the Black's bell) they differ from A's and B's, so check them against the 151 row there after a change of look.
set -euo pipefail
LOOK=${1:?usage: make.sh A|B|C}
WT=$(cd "$(dirname "$0")/../.." && pwd)
REPO=/home/yujiesim/Coding/backyard-monsters-refitted
PY="uv run -q --with numpy --with pillow --with scipy python -I"
OUT=$WT/server/public/assets/buildings/goldspurtztower

echo "== Classic: recolour the Flash sprites ($LOOK)"
$PY "$WT/art-samples/gold-spurtz/recolour.py" "$WT" "$LOOK" "$OUT" "$WT/server/public/assets/buildingbuttons/gold_spurtz_cannon_button.jpg"

echo "== Modern: Blender, tier 3"
if mkdir "$REPO/blender-lock-0" 2>/dev/null; then G=0; elif mkdir "$REPO/blender-lock-1" 2>/dev/null; then G=1; else
  echo "both GPU locks are taken: wait and run again"; exit 1; fi
trap 'rmdir "$REPO/blender-lock-$G" 2>/dev/null || true' EXIT
cd "$WT/art-samples/spurtz-3d"
rm -rf render/t3 t3
for m in body turret aim clash; do
  SPURTZ_GOLD=$LOOK LOOK3D_NO_LINE=1 CUDA_VISIBLE_DEVICES=$G "$HOME/.local/bin/blender" -b --factory-startup \
    -P spurtz3d.py -- 3 $m 2>&1 | grep -E "DONE|CLASH|Traceback|Error:" | cut -c1-160
done
rmdir "$REPO/blender-lock-$G"; trap - EXIT

echo "== Modern: pieces and game files"
SPURTZ_GOLD=$LOOK $PY spurtzpost.py 3
cd "$WT"
AIM=web/src/game/yard/turretAimData.ts
TMP=$(mktemp -d)
cp "$AIM" "$TMP/before.ts"
AIM_SPLICE=1 $PY web/tools/tower-tiers/export3d.py "$WT" goldspurtz
# format the new entry alone (the file in git wraps a little earlier than today's prettier) and put it back in place
cp "$AIM" "$TMP/turretAimData.ts" && cp "$TMP/before.ts" "$AIM"
(cd web && npx --yes prettier@3 --print-width 100 --write "$TMP/turretAimData.ts" > /dev/null)
python3 "$WT/art-samples/gold-spurtz/aim_block.py" "$TMP/turretAimData.ts" "$AIM" 151.t1
rm -rf "$TMP"

echo "== Quality copies (@1x, @1.5x)"
(cd web && npx vite-node tools/building-copies/list-art.ts > tools/building-copies/art-uses.json)
(cd web && python3 tools/building-copies/make_copies.py assets/buildings/goldspurtztower/top.t1@2x.webp \
  assets/buildings/goldspurtztower/body.t1@2x.webp assets/buildings/goldspurtztower/turret.t1@2x.webp)
echo "done: $LOOK"
