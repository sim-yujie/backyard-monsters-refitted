#!/bin/bash
# Brimstone rune rings (beta 12, owner desk 12 Dec "A4"). Every step, from the Codex sheets to the game files.
# Codex sol painted 3 takes per look (m1-m3 Modern, c1-c3 Classic; prompt.txt + codex.log in each), run by run_takes.sh.
# Sol ranked them (rank/prompt.txt, rank/codex.log): Modern take 1, Classic take 3.
set -e
cd "$(dirname "$0")"
OUT=../../server/public/assets/buildings/brimstonerunes
# Sol's tuning notes: Modern dim the bands at rune 3-4 so the lit marks stay brightest; Classic lift rune 1's faint groove.
python3 -I cut_rings.py m1/sheet.png modern cut/final --gamma 3=1.2,4=1.25
python3 -I cut_rings.py c3/sheet.png classic cut/final --gamma 1=0.85
mkdir -p $OUT && rm -f $OUT/*.webp && cp cut/final/*.webp $OUT/
# Takes sheets for the desk (in-game shots from .shots/try-*.png):
python3 -I make_takes.py modern rank/takes-modern.webp "sol rank 1 - shipped" "sol rank 3" "sol rank 2"
python3 -I make_takes.py classic rank/takes-classic.webp "sol rank 2" "sol rank 3" "sol rank 1 - shipped"
