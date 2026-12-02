#!/bin/bash
# batch.sh <tag> <option>...: one arena film per option (Krampus L6 vs a caged Fomor L6, centred, 100% zoom) and its
# 8-frame strip (shot 3, synced on the swing mark). LOOK=classic, LOW=1, EXTRA env pass through to arena.mjs.
cd "$(dirname "$0")/../../../web"
tag=$1; shift
for o in "$@"; do
  NODE_OPTIONS=--no-webstorage node ../art-samples/krampus-spikes/wire/arena.mjs --out $tag-$o --spikes $o --look ${LOOK:-modern} --low ${LOW:-0} --secs ${SECS:-8} --zoom ${ZOOM:-100} --centre ${CENTRE:-500,500} $ARGS 2>&1 | tail -1
  python3 ../art-samples/krampus-spikes/tools/strip.py $tag-$o --shot ${SHOT:-3} --at 0,60,120,170,230,320,440,560 --rows 2 --box ${BOX:-480,400} --zoom ${SZOOM:-1.5} --label "$tag $o" | tail -1
done
