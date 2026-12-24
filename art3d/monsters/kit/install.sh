#!/bin/bash
# install.sh <folder> <output>: copies a finished monster's three sheets to where the game reads them.
# The game draws them only with ?monsters3d=1 in a development build (web/src/game/attack/monsters3dTrial.ts).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
for s in "@4x" "@2x" ""; do cp "$here/../$1/sheets/$2$s.png" "$here/../../../server/public/assets/monsters/$2$s.png"; done
