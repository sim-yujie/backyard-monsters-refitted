#!/bin/bash
# Puts the render's media into public/ (git-ignored): the game's own tunes, the CC0 sound effects from the
# beta 3 trailer (licences in SFX-LICENSES.md), and the footage clips from raw/clips (filmed with capture/).
set -e
cd "$(dirname "$0")/.."
REPO=$(git rev-parse --show-toplevel)
mkdir -p public/audio public/clips
ffmpeg -v error -y -i "$REPO/server/public/assets/sounds/music/Music_Attack.mp3" -ar 48000 public/audio/attack.wav
ffmpeg -v error -y -i "$REPO/server/public/assets/sounds/music/yard-theme.ogg" -ar 48000 public/audio/yard.wav
SFX=${SFX_DIR:-/mnt/d/Coding/BYMR/launch/trailer/public/audio}
for f in boom.wav whoosh.wav hit.wav riser.wav punch0.ogg punch1.ogg punch2.ogg; do cp "$SFX/$f" public/audio/; done
for c in raw/clips/*.mp4; do ln -f "$c" public/clips/; done
echo "assets ready; promo-clips cuts go in as public/clips/pc-gorgo.mp4 (first Gorgo cut), pc-korath.mp4, pc-drull.mp4"
