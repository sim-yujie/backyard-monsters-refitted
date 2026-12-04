#!/bin/bash
# Round 3 films: Modern after neon r2's fixes, Classic take 1 and take 2 (atlas rebuilt between), and Today in both looks.
cd "$(dirname "$0")/.."
P=tools/picks.json
pick() { echo "{\"a\":{\"modern\":\"m-a-2\",\"classic\":\"c-a-$1\"},\"b\":{\"modern\":\"m-b-2\",\"classic\":\"c-b-$1\"},\"c\":{\"modern\":\"m-c-2\",\"classic\":\"c-c-$1\"},\"d\":{\"modern\":\"m-d-2\",\"classic\":\"c-d-$1\"}}" > $P; uv run --no-project --with numpy --with pillow python -I tools/build_atlas.py > /dev/null; sleep 2; }
pick 1
wire/batch.sh m3 a b c d today
LOOK=classic wire/batch.sh c1 a b c d today
pick 2
LOOK=classic wire/batch.sh c2 a b c d
echo ROUND3-DONE
