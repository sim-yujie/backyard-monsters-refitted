#!/bin/bash
# Codex sol critique of one round-3 take: bash critique/run_r3.sh <job> <take>   (job: krallen/r3a, classic/weekend, ...)
R=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2/r3
job=$1; take=$2; tag=$(echo $job | tr '/' '-')-$take
img=$R/$job/$take/poster.png
case $job in
  krallen/*)
    refs=(-i $R/refs/krallen-l5-ref.png)
    intro="Attached: krallen-l5-ref.png (Krallen at LEVEL 5, the game's real 3D model), then a new Modern event poster take (\"$job\")."
    check="The owner rejected the last round because it showed Krallen at level 3. Judge LIKENESS to the LEVEL-5 model strictly: body plan (4 legs + a second pair of long clawed arms from the shoulders, one tail with a curled tip), dozens of long thin glossy DARK-MAROON SPIKES on back, neck, shoulders, back of head, arms and tail plus one big spike on top of the head, TWO long curved dark-maroon TUSKS from the corners of the mouth, broad head with small narrow amber eyes and small round black ears, smooth hairless vinyl-like surface (no fur, no whiskers, no mane of hair), golden-yellow with dark-brown blotch spots, cream muzzle/belly. Also check: no text/letters/digits anywhere; top 15% calm (spike tips allowed); her face (eyes to tusks) between 22% and 40% of the height and inside the central 45% of the width.";;
  classic/*)
    n=${job#classic/}
    refs=(-i $R/refs/modern-$n.png -i $R/refs/classic-look-ref.png)
    intro="Attached: modern-$n.png (the approved MODERN poster), classic-look-ref.png (our two shipped posters in both looks: what the Classic look does), then the new CLASSIC repaint (\"$job\")."
    check="The Classic poster must be the SAME picture as the Modern one in the 2009 Flash game's look. Check: (1) same composition: every character and object at the same place, size and pose, hero's face at the same height; (2) same characters on-model (body plan, limbs, colours, markings), nothing added or removed; (3) Classic look like classic-look-ref.png: darker (about 10 points), more muted and dusty, gritty pre-rendered texture, deep near-black shadows, no outlines, no modern gloss; (4) no text/letters/digits anywhere; (5) top calm sky kept.";;
esac
cat > $R/critique/$tag.prompt.txt <<P
You are the ART DIRECTOR for the game Backyard Monsters Revamped. Do NOT generate or edit any image; only look and write.
$intro
$check
Write at most ~150 words in Markdown: one line per check item (OK or the fault, factually), then a last line exactly "VERDICT: PASS" or "VERDICT: FAIL - <the one-line fix>". FAIL only for a real likeness/sameness fault or a broken rule, not for taste.
P
cd $R/critique && codex exec --skip-git-repo-check -s read-only "${refs[@]}" -i $img -o $R/critique/$tag.md - < $R/critique/$tag.prompt.txt > $R/critique/$tag.log 2>&1
echo "exit $? $tag"; tail -2 $R/critique/$tag.md
