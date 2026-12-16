#!/bin/bash
# Codex sol as art director: one short critique/ranking per poster. bash critique/run.sh <poster> [round]
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2
p=$1; r=${2:-1}
case $p in
  krallen) char="$H/refs/krallen-ref.png"; who="KRALLEN (krallen-ref.png: 4 legs + 2 long clawed arms from the upper back/shoulders, golden-yellow with dark-brown rosettes, cream belly/jaw, dark-brown spikes along back and neck, long thin tail with curled tip)";;
  madness|weekend) char="$H/refs/monsters-ref.png"; who="the game's real monsters (monsters-ref.png, named portraits) and the builder worker (yard-ref.png: a blue monster in a yellow hard hat)";;
  rookie) char="$H/refs/bob-ref.png"; who="BOB (bob-ref.png: round green monster, two cream horns, darker green spots on the head, big brown eyes, two buck teeth, pale-yellow belly, green glove-like cuffs with two silver rivets)";;
esac
imgs=(-i $H/refs/finish-posters-modern.png -i $char -i $H/refs/yard-ref.png)
list=""
for k in 1 2 3 4; do imgs+=(-i $H/$p/m$k/$p-m$k.png); list="$list
- $p-m$k.png: concept $k, \"$(cat $H/$p/m$k/title.txt)\""; done
cat > $H/critique/$p-r$r.prompt.txt <<P
You are the ART DIRECTOR for the game Backyard Monsters Revamped. Do NOT generate or edit any image; only look and write.
Attached: finish-posters-modern.png (our two APPROVED event posters, Frostmaw and Brukkarg: the quality bar and format), the character reference, yard-ref.png (the game's real buildings and builder worker), and four new Modern-look poster concepts for the "$p" event poster:$list

The poster is shown 3:4. Rules it must meet: the hero must be $who, true to the reference (body plan, colours, markings, limb count); no invented creatures, no humans; the top 18% calm (the game prints the title there); the hero's face between 25% and 50% of the height; on a phone the card shows only the CENTRAL 45% of the width, so the hero must read in that strip; the bottom 25% calmer and darker (a text panel covers it); no text, letters, digits, logos or watermark anywhere; Modern look = premium stylised fantasy key art, crisp, glossy, cinematic light, not photoreal, not sticker/clip-art.

Write a SHORT critique in Markdown (at most ~220 words in total):
1. A ranking of the four concepts, best first, one line each with the main reason.
2. For each concept, the concrete faults you can see, described factually (wrong character/limb count/markings, garbled anatomy or hands/claws, text or letters, things in the top 18%, hero outside the central 45%, off-style). Say "none" if none.
3. A final line: "REPAINT: <list of concepts that are clearly broken and must be repainted, with the one-line fix each>" or "REPAINT: none". Only call a concept broken for a real fault (wrong character, garbled anatomy, text, off-style, hero lost in the phone strip), not for taste.
P
cd $H/critique && codex exec --skip-git-repo-check -s read-only "${imgs[@]}" -o $H/critique/$p-r$r.md - < $H/critique/$p-r$r.prompt.txt > $H/critique/$p-r$r.log 2>&1
echo "exit $? $p"
