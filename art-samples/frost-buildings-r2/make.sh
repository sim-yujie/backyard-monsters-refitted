#!/bin/bash
# Frostmaw yards' own Town Hall (A "Glacier Dome") and Storage Silo (C "Tusk Cage"), round 2 (helper
# frost-buildings-r2, 9 Dec 2026): Classic repainted more Flash-like, damaged and destroyed in both looks, game files.
# Every command, in order. Run from this folder. Codex (gpt-6.2-sol) paints every picture; this folder only cuts,
# sizes and lays out. neon (foreman, gemini-4-neon, read-only) art-directed round 1 (neon/neon-out-r1.md); its review
# run hit the agy quota, so a Codex stand-in (gpt-6.1-sol, read-only) reviewed instead (review/standin-r1.log).
set -e
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
W=$(git rev-parse --show-toplevel)
B=assets/buildings

## 1. References (real game art only) and grey blueprints of the approved Modern looks (r1/, from round 1's cut/).
refs() {
  python3 $S/ref_sheet.py --repo $W --zoom 2 --cols 4 --labels --out refs/classic-th.png "TH 6=$B/townhall/top.6.png" \
    "TH 8=$B/townhall/top.8.png" "TH 9=$B/townhall/top.9.png" "TH 10=$B/townhall/top.10.png"
  python3 $S/ref_sheet.py --repo $W --zoom 2 --cols 4 --labels --out refs/modern-vs-classic.png \
    "TH10 MODERN=$B/townhall/top.new10@2x.webp" "TH10 CLASSIC=$B/townhall/top.10.png" \
    "Silo MODERN=$B/storagesilo/top.3d1@2x.webp" "Silo CLASSIC=$B/storagesilo/top.3.png"
  python3 $S/ref_sheet.py --repo $W --zoom 2 --cols 3 --labels --out refs/classic-damage.png \
    "TH10 CLASSIC damaged=$B/townhall/top.10.damaged.png" "TH10 CLASSIC destroyed=$B/townhall/top.10.destroyed.png" \
    "TH8 CLASSIC destroyed=$B/townhall/top.8.destroyed.png" "Silo CLASSIC=$B/storagesilo/top.3.png" \
    "Silo CLASSIC damaged=$B/storagesilo/top.3.damaged.png" "Silo CLASSIC destroyed=$B/storagesilo/top.3.destroyed.png"
  python3 $S/ref_sheet.py --repo $W --zoom 2 --cols 3 --labels --out refs/modern-damage.png \
    "Under Hall MODERN=$B/itownhall/top.c3@2x.webp" "Under Hall MODERN damaged=$B/itownhall/top.c3.damaged@2x.webp" \
    "Under Hall MODERN destroyed=$B/itownhall/top.c3.destroyed@2x.webp" "Silo MODERN=$B/storagesilo/top.3d1@2x.webp" \
    "Silo MODERN damaged=$B/storagesilo/top.3d1.damaged@2x.webp" "Silo MODERN destroyed=$B/storagesilo/top.3d1.destroyed@2x.webp"
  python3 $S/ref_sheet.py --repo $W --zoom 2 --cols 5 --labels --out refs/classic-materials-ref.png \
    "Classic TH 6=$B/townhall/top.6.png" "Classic TH 10=$B/townhall/top.10.png" "Classic Silo=$B/storagesilo/top.3.png" \
    "Classic tribal hall=$B/itownhall/top.3.v2.png" "Classic tribal silo=$B/istoragesilo/top.1.v2.png"
  # refs/th-a-m-blueprint.png, refs/silo-c-m-blueprint.png: r1/<piece>.png greyed (contrast 1.6) on magenta, 40 px margin.
}

## 2. Codex calls (prompts in jobs/<job>/prompt.txt, refs in jobs/<job>/refs.txt). 6 image calls in all.
calls() {
  bash tools/run_jobs.sh c1-th c1-silo d1-th-m d1-silo-m   # Classic takes 1-3 (neon r1 STYLE block); Modern damage
  bash tools/run_jobs.sh d1-th-c d1-silo-c                 # Classic damage, from the picked Classic take 1 of each
}

## 3. Cuts (Codex resolution, trimmed; *.box.json = where each sat in its cell).
cuts() {
  python3 tools/cut3.py c1-th th-c1,th-c2,th-c3 --width 154
  python3 tools/cut3.py c1-silo silo-c1,silo-c2,silo-c3 --width 68
  for j in "d1-th-m th-m" "d1-silo-m silo-m" "d1-th-c th-c" "d1-silo-c silo-c"; do
    set -- $j; python3 tools/cut3.py $1 $2-ref,$2-damaged,$2-destroyed --min-share 0.01
  done
  cp r1/th-a-m.png cut/th-m-intact.png; cp r1/silo-c-m.png cut/silo-m-intact.png   # the approved Modern looks
  cp cut/th-c1.png cut/th-c-intact.png; cp cut/silo-c1.png cut/silo-c-intact.png     # the picked Classic takes
}

## 4. Game files into server/public/assets/buildings/{townhall,storagesilo}/ (*.frost*), then the Low/Medium copies.
files() {
  python3 tools/frost_files.py
  (cd $W/web && npx vite-node tools/building-copies/list-art.ts > tools/building-copies/art-uses.json && python3 tools/building-copies/make_copies.py \
    assets/buildings/storagesilo/top.frost.damaged@2x.webp assets/buildings/storagesilo/top.frost.destroyed@2x.webp \
    assets/buildings/storagesilo/top.frost@2x.webp assets/buildings/townhall/top.frost.damaged@2x.webp \
    assets/buildings/townhall/top.frost.destroyed@2x.webp assets/buildings/townhall/top.frost@2x.webp)
}

## 5. Review sheets (layout and labels only).
sheets() { python3 tools/sheets.py takes; python3 tools/sheets.py damage; python3 tools/sheets.py soft; }

## 6. Real in-game shots: yardtester in DB copy frost_buildings_r2_db, server 3391/3392, vite 5391, Redis 12, the real
## Wasteland attack route. Kept health (HEALTH) = earlier attacks' damage, as the route serves it. Building ids from log.txt.
shots() {
  node tools/shoot.mjs ingame modern:home classic:home modern:attack:301 classic:attack:301 modern:attack:343 classic:attack:343
  HEALTH='{"0":8000,"105":10000,"19":0}' TAG=dmg node tools/shoot.mjs ingame modern:attack:301 classic:attack:301
  HEALTH='{"0":0,"105":0,"19":10000}' TAG=dst node tools/shoot.mjs ingame modern:attack:301 classic:attack:301
}

"${@:-refs}"
