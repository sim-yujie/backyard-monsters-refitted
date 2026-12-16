#!/bin/bash
# Codex sol likeness critique of one round-2 take: bash critique/run_r2.sh <poster> <tag> [try]
R=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2/r2
p=$1; t=$2; n=${3:-1}
case $p in
  krallen) ref=$R/refs/krallen-3d-ref.png; check="KRALLEN must match krallen-3d-ref.png (the game's 3D model): body plan (4 slim legs + a second pair of long clawed arms from the shoulders reaching forward, one thin tail with a curled tip), head shape (short wide wedge head, small round black ears, snarling monster face, NOT a lion/leopard face), NO mane/ruff/crest of hair, smooth hairless vinyl-like surface (no fur, no whiskers), golden-yellow with dark-brown blotch spots, cream muzzle/belly, knobbly rounded dark-brown bumps on the back, neck and back of the head";;
  weekend) ref=$R/refs/worker-yard-ref.png; check="the WORKER(s) must match worker-yard-ref.png (the yard sprite): a small ROUND glossy blue ball body, two big white googly eyes with black pupils, a yellow hard hat, NO arms, hands, legs, teeth or tail; other monsters must be the game's real monsters (Pokey = pink spiky ball, Octo-ooze = teal tentacled blob, Bandito = green brute) and not invented";;
  madness) ref=$R/refs/korath-3d-ref.png; check="KORATH must match korath-3d-ref.png (the game's new 3D model): hunched knuckle-walking gorilla-like lava golem, small low head, dark-brown/black lumpy rock plates with glowing orange-yellow lava cracks everywhere, a steel shoulder band, jagged grey steel blade plates on the back, spiked steel wrist cuffs, glowing yellow eyes and jagged glowing mouth; the fire breath must look like the game's (korath-poster-ref.png bottom: a plume of billowing puffy orange/yellow fire-cloud balls with heat arcs and dark smoke), and the composition should echo today's poster (Korath breathing fire diagonally at a junk-built tower)";;
esac
extra=(); [ $p = madness ] && extra=(-i $R/refs/korath-poster-ref.png)
cat > $R/critique/$p-$t-$n.prompt.txt <<P
You are the ART DIRECTOR for the game Backyard Monsters Revamped. Do NOT generate or edit any image; only look and write.
Attached: the character reference from the game's real art, then a new Modern event poster take ("$p-$t").
The game's owner rejected the previous round because the characters did not look like the game's characters. Judge LIKENESS strictly: $check.
Also check: no text/letters/digits anywhere; top 18% calm; the hero's face between 25% and 50% of the height and inside the central 45% of the width.
Write at most ~150 words in Markdown: one line per check item (OK or the fault, factually), then a last line exactly "VERDICT: PASS" or "VERDICT: FAIL - <the one-line fix>". FAIL only for a real likeness fault or a broken rule, not for taste.
P
cd $R/critique && codex exec --skip-git-repo-check -s read-only -i $ref "${extra[@]}" -i $R/$p/$t/poster.png -o $R/critique/$p-$t-$n.md - < $R/critique/$p-$t-$n.prompt.txt > $R/critique/$p-$t-$n.log 2>&1
echo "exit $? $p $t"; tail -2 $R/critique/$p-$t-$n.md
