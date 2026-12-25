# Polish list: every monster seen large beside its portrait (25 Dec)

The bar: seen large, side by side, it must look like the same creature by the same artist as the Locker portrait. Nothing is enlarged to read better
in battle. This replaces the "better / about equal" verdicts in PROGRESS.md, which were judged at battle size only.
Judged on `<monster>/review/portrait-vs-3d.jpg` (portrait left, ours right). Pokey is done (sheets too) and is the standard; it is not in this list.

Grades: **close** = small corrections; **needs polish** = shape holds, face, surface or materials don't; **rebuild** = the shape or the character is off too.
Result: 9 rebuild, 16 needs polish, 2 close. The owner named Eye-ra and Valgos as decent, so Valgos counts as close.

## Clean, but detailed (owner, 25 Dec, on Pokey)

"Good, but cleaner: no warts, cracks or frilly skin edges"; at game size "crisper and lighter". So: wrinkles, folds, lids, lips, layers and soft unevenness, yes. Scars, cracks,
warts, torn edges and brown stains, only where the portrait itself shows them. A horn or claw comes out of a smooth, simple skin ring. Where a line further down says otherwise, this
wins. The crisper, lighter finish is in `kit/pack.py`; other monsters get it when their sheets are packed again.

## The target: detail on three levels (owner, 25 Dec)

"Very blobby, like not an actual monster but more of a simple cheap figurine." Eye-ra and Valgos are decent. What those two have and the others lack:

- **Layers inside layers.** Eye-ra: a ribbed collar, under it folds of slime over other folds, each with a drooping edge, drips and a dark gap below. Valgos: ringed lip,
  ribbed throat, ringed cuffs round every eye stalk. The eye always finds a smaller shape inside the larger one.
- **Many small parts that differ.** Valgos: eight eyes on stalks, side teeth, rows of back plates that shrink, claws in cuffs. The blobby ones have few parts, each a smooth
  egg, tube or cone, often the same one copied.
- **Surfaces that differ.** Eye-ra: glassy eye, soft collar, wet slime. Valgos: gloss balls, dry horn, moist throat, spotted hide. The blobby ones use one matt skin all over.
- **Dark gaps.** Real depth between the forms, so there is shadow and not only a change of colour.

What every monster needs before it counts as done:
1. Big: uneven left and right, weight, muscle and fat; no perfect sphere; no two spikes or teeth alike.
2. Middle: wrinkles round eyes, mouth and roots, soft veins, gum ridges, smooth skin rings; every join blended.
3. Fine: mottling, soft growth lines; dark in creases, light on ridges; wet, dry and soft surfaces side by side.
4. Colour in layers: warm light, cool or plum shadow, edge light.

## How: what Pokey taught (`pokey/review/ways-compared.jpg`)

- **Sculpted detail by script** gives the most: folds, lids and rings that hold from every side and move with the bite. `kit/flesh.py` has the tools. It does not
  reach the loose, uneven hand of the painter: colour shifts, broken highlights, the small accidents.
- **The portrait's own paint on the skin** (`pokey/paintover.py`, `pokey/build.py`) gives that part, and costs no modelling: colour and height for the front, a seamless
  tile cut from calm skin for the sides and back. On the smooth sculpt it was the largest single gain; on the detailed one it is a smaller, visible one.
- **Limits of the paint:** the model must match the portrait to a few pixels, so the shape comes first. On teeth and spikes it smeared, so those stay modelled. The painter's light is
  partly in it. The portrait shows one side only, and at 1080 x 720 it has no pores to give. It suits round-faced skin (Fang, Wormzer, Bandito, Sabnox, Octo-ooze), less so thin
  limbs, wings and tentacles.
- **Unroll the paint** (`fink/unroll.py`, `fink/shell.py`): for a round or flat part whose outline is known, trace its inner and outer edge in the portrait, flatten the
  paint between them, and use its brightness as real height and its colour as paint. No pixel match with the model is needed. Suits shells, bellies and collars.
- **Use both:** sculpt to match, then paint.
- **Game size:** in the 4x sheet, the largest the game has, Pokey is 46 pixels wide. Brow, eyes, fangs and spikes survive; fine folds and veins do not
  (`pokey/review/large-vs-game-size.png`). Portrait-sized eyes and spikes also read weaker in battle than the enlarged ones did.

## Wrong on nearly all of them

1. Skin looks like modelling clay or plastic: flat colour with cloudy blotches, too saturated, no wet sheen, no warm and cool shift. The skin material
   shines by itself, which kills the shading.
2. Eyes too large and too bright, lying on the head; no socket, no lids over the ball. Portraits: small, deep, half covered.
3. Teeth and claws are cream cones of one size stuck on. Portraits: slim, uneven, streaked, brown at the root, out of a gum or a skin fold.
4. Folds, muscles and lips are separate sausages laid on top. Portraits: one skin with fine wrinkles.
5. Small life is missing: veins, scales, hairs, drool, stains, warts.
6. Many are squatter than the portrait, with a bigger head. Partly on purpose, to match the battle sprite's outline. How far to go back to the portrait's
   proportions is a choice: the outline in battle changes with it.

## Rebuild (worst first)

### 1. Malphus (IC3)
- Proportions: portrait is a tall upright body on a narrow, muscled waist with the head held high; ours is a big head on a squat box with no chest or waist.
- Eyes: bulging white balls with bright red rings, a cartoon stare. Portrait: pale, half-lidded, small red pupils under a heavy brow.
- Fur: faceted purple slabs with hard edges. Portrait: long soft strands on shoulders, elbows and down the chest.
- Head: round with a neat row of teeth. Portrait: long wrinkled snout, crooked crowded teeth in wet gums, pink folds, drool.
- Arms are short stumps. Portrait: long sinewy arms with hanging hands and thin orange claws.
- Belly is a flat orange beehive. Portrait: glossy segmented amber, light in the middle, dark at the edges.

### 2. King Wormzer (IC8)
- Body: stacked brown clay cushions. Portrait: one huge muscled torso with veins, eight belly muscles, orange to olive skin, sores.
- Face: round teddy head with a smooth red tongue. Portrait: skull-like, small deep-set glowing eyes, many crooked teeth, torn lumpy tongue.
- Eyes: large flat cyan shapes, three times the portrait's.
- Drills: grey with camouflage patches. Portrait: bright worn steel with clear spiral edges and running, dripping blood. (How much blood is the owner's choice.)
- Chest machine: a toy box with a green line. Portrait: dented screen with a red line, pipes, cables and an engine under it.
- Tail with the barbed tip is hardly there; back spikes are smooth brown cones, not dark iron.

### 3. Rezghul (C19)
- Ghost body: solid neon turquoise with a hard cut-out swirl. Portrait: see-through dark green to teal, fine spiral of light, brown again at the tail.
- Head: small, on a neck-less body with two yellow dot eyes. Portrait: huge maw as wide as the shoulders, dark sunken eyes, knobbly brow, ears.
- Skin: orange patches with sharp edges like camouflage. Portrait: red-brown leather with soft light, folds and pores.
- The hanging torn membranes between arms and body are small stubs. Portrait: wide dark green rags with holes.
- No lightning from the hands to the vortex.
- Claws are big straight cones; fingers have no joints. Portrait: bony knuckles, short hooked claws.

### 4. Brain (C9)
- Brain: long smooth garden hoses in flat magenta. Portrait: short, fat, knotted lumps with cross wrinkles, violet-pink with many wet highlights.
- Shape: low and stretched. Portrait: tall round dome, twice as high as the face.
- Face: orange mask with big yellow eyes and three purple eggs as brows. Portrait: narrow burnt skull, small glowing slits, brow made by the brain itself.
- Front hands: bunches of green pods. Portrait: long knobbly three-finger claws with joints and thorns.
- Legs: plain blue rods. Portrait: thin insect legs with ribs, barbs and a ringed root at the body.

### 5. Spurtz (IC1)
- Head shape: a pumpkin with a few big flames on it. Portrait: the whole upper half IS fire, flames flowing up from the brow and cheeks; only the lower bowl is solid red.
- Flames: thick yellow horns. Portrait: many thin tongues, yellow inside and orange-red at the edge, with loose sparks.
- Eyes about a third too large, without the dark swollen ring.
- Mouth: a zigzag band. Portrait: ragged white-hot opening that pulls down in a snarl, with a dark red lower lip.
- Nose: a small button. Portrait: broad, wrinkled bridge with flared nostrils.

### 6. Grokus (IC6)
- Tentacles: a few thick grey-green tubes. Portrait: shiny blue-green with pearl shimmer, clearly tapered, armoured rings on the claw arms.
- Eyes: large lemon patches on the side of the head. Portrait: small amber slits right under the brow ridge, in purple folds.
- Crown: plain red paper crystals. Portrait: rubies with many small cuts, light inside, growing out of the skull.
- Ear fins: flat blue plates. Portrait: thin, see-through, scaled, with pink and green tint and torn edge.
- Claw arms: thorns scattered over suckers. Portrait: an open mouth-like row of teeth along a purple inside.

### 7. Fink (C4)
**Rebuilt as large stills (25 Dec), sheets not made yet: `fink/review/before-portrait-now.jpg`. The points below describe the old one.**
- Head: rounded with bubbles on top. Portrait: long flat-topped skull, drooping cheeks ending in white tusks, small mouth between them.
- Shell: soft cloth folds. Portrait: finely wrinkled, wet, warty shell with a knobbly rim.
- Blades: bright turquoise tubes, too thick. Portrait: thin blue-green blades, dark at the root, with side hooks.
- Legs: smooth green pipes with cream cones. Portrait: jointed crab armour with ridges, dark green claws of the same shell.
- Neck: fluted column. Portrait: bundle of dark sinews that sinks into a hole with a lip.

### 8. Bandito (C7)
- Eye: a third of the face, yellow glass with a black bar. Portrait: medium eye with a heavy wrinkled lid above and below, thin slit, veined iris.
- Muscles: green balloons side by side. Portrait: long muscles under one skin, with veins and soft light.
- Head: wide and low with coils on the forehead. Portrait: narrow and long, pulled down into the tusks, fine wrinkles.
- Tusks: short, thick, yellowish. Portrait: long, slim, grooved, reaching the chest.
- Back: smooth. Portrait: clear yellow-green scales; crest fins are thin and ribbed, ours are plain purple thorns.
- Claws: bulbs. Portrait: narrow, dark at the root, out of ringed fingers.

### 9. Ichi (C6)
- Head: low and wide like a frog. Portrait: a tall tilted wedge with two big horns at its top corners.
- Eyes: large yellow almonds. Portrait: narrow black slits with a small orange glow.
- Body: brown wooden leaves. Portrait: dark leather sails stretched from the head to the legs, with a seam and green ivy along the edge. The ivy is missing.
- Mouth: bright red ribbons. Portrait: dark red, wet, knotted flesh, crowded uneven teeth.
- Horns and tusks: straight cones. Portrait: curved, grooved, in skin cuffs.
- Leg fur: a ring of petals. Portrait: shaggy straw fur.

## Needs polish (worst first)

### 10. Zagnoid (IC2)
- Skin: dry mustard clay. Portrait: wet yellow-green slime with pink patches, bright highlights and running drops.
- Fringe: thick banana-like strands in a pudding-bowl cut. Portrait: fine greasy hair hanging forward over the eyes to a point.
- Teeth: even white pegs. Portrait: thin, crooked, yellowed, partly behind slime.
- Feelers: big yellow light bulbs. Portrait: small glowing tips in a red cup.
- Tail and side feelers: missing the little red fingers at the tail and flank.
- Arms: smooth red worms with stubby fingers. Portrait: bony, spotted, wet, black claws.

### 11. Slimeattikus (C17)
- Eyes: large, wide open, angry. Portrait: small, sleepy, under heavy lids, on two raised bumps.
- Mouths: two round openings with even teeth. Portrait: three different ones, torn and dripping, teeth crooked in all directions.
- Shape: a frog head on a puddle. Portrait: a wide heap of bubbles and lumps, twice as wide as high.
- Slime: flat neon green. Portrait: see-through, dark olive in the depth, light yellow-green at the thin edges, small bubbles.
- Hairs: thick black thorns. Portrait: thin curled hairs in small tufts.

### 12. Slimeattikus, mini
- The same model and the same faults; correct Slimeattikus and make it again. The eyes are larger still.

### 13. Balthazar (IC5)
- Skull: rounded, with worm-like brows and tubes over the teeth. Portrait: bone and skin in one, sharp cheekbones, a real nose hole.
- Mouth: a neat curtain of teeth over a flat red box. Portrait: wide torn cheeks, wet ribbed throat, crooked lower teeth.
- Wings: plain red cloth. Portrait: thin veined leather, torn edge, wrinkles along the bones.
- Head back: brown rolls. Portrait: red muscle and a row of tall thin spines; ours has one big one.
- Foot: two thin hands. Portrait: one heavy bird claw with scales.

### 14. Wormzer (C13)
- Body: hot pink balloon rings. Portrait: violet with soft pink light and deep folds, darker below.
- Face: smooth, brows as two sausages. Portrait: heavy hanging wrinkles, knobbly forehead, blood-red cracks.
- Eyes: too big and yellow. Portrait: small, orange, deep under the brow.
- Mouth: round, with even teeth. Portrait: wide with a flat lower edge, uneven teeth in gums, palate, flat tongue.
- Horns: blotchy sand colour. Portrait: polished horn with lengthwise streaks, dark at the tip.
- A row of thorns behind the head that the portrait does not have.

### 15. Octo-ooze (C2)
- Shape: a short cone. Portrait: a high thin eye stalk at the back and a big barrel of a jaw in front, body trailing behind.
- Eyes: large, flat red ring with a wide black slit, staring. Portrait: smaller, pearly, thin veined slit pupil.
- Upper lip: hanging sausages. Portrait: drooping wet skin with teeth in small groups along a wavy rim.
- Skin: matt turquoise with white dots like paint drops. Portrait: glossy teal, green at the back, small highlights.
- Tentacles: dusty pink and thick with a sharp bend. Portrait: grey-brown, shiny, long, thin S curves.

### 16. Sabnox (IC7)
- Head: round frog face with two sausages as brows. Portrait: long heavy snout, folds around the eyes, thick upper lip.
- Eyes: large flat yellow. Portrait: small gold eye with a slit, lids all round.
- Size and pose: small and low. Portrait: neck in a high arch over the head, body thick at the front.
- Skin: matt plum with regular rings. Portrait: shiny, irregular tiger stripes, pink light.
- Drool and long curling barbels missing or very short; the crest is a row of leaves, not one ragged fin.

### 17. Crabatron (C10)
- Face: big blue eyes under two orange sausages. Portrait: small deep eyes, brow is the edge of the shell, narrow nose.
- Stalk eyes: loose blue balls on stands. Portrait: balls held in orange lids, joined by a bridge, on bent warty stalks.
- Shell: large black holes and thorns. Portrait: bumpy sponge, few shallow pits, soft warts, no thorns.
- Purple: too bright. Portrait: dusty grey-violet with brown.
- Legs: short and straight. Portrait: long, high knees above the shell, claw tips dark.
- Pincers: smooth with a neat point. Portrait: toothed inner edge, thicker, worn.

### 18. Vorg (C16)
- Eyes: large white discs. Portrait: small, softly glowing, in round metal-like rings.
- Head: wide flat pan. Portrait: narrow, green-black, polished like armour, with side horns.
- Wings: flat blades with a printed pattern. Portrait: thick curved leaves of real raised scales with a bent tip.
- Quills: few, blue-white, in rows. Portrait: thick coat of dark blue-grey quills in all directions.
- Gold spikes: one block of yellow petals. Portrait: separate slim spikes, olive to yellow.
- Tusks salmon pink. Portrait: bone white with a brown root.

### 19. Teratorn (C14)
- Feathers: thick clay leaves. Portrait: fine layered feathers, small and pointed, blue on the head and green on the body.
- Wings: orange and hot pink with white blots. Portrait: see-through amber with violet, dense net of thin veins, dark edge.
- Beak and brow: smooth orange toy beak. Portrait: grey-gold horn, wide, cracked, with folds.
- Mouth: rounded peanut with a brown tube as lip. Portrait: wide, toothed all round, thin lip, tongue.
- Legs: yellow sticks hanging down. Portrait: scaly green thighs, thin claws; tail feathers below.

### 20. Bolt (C3)
- Colour: bright terracotta. Portrait: dark flesh red with pale stretched skin at the chest.
- Skin: regular rings like a spring. Portrait: fine wrinkles that follow the twist of the neck.
- Chest mouth: a neat flower with a disc. Portrait: a wound-like hole with uneven ribs and light flesh.
- Head cuffs: a few balls and cones. Portrait: crowded bony plates and thorns.
- Back spikes too large and too many; legs red with see-through tips. Portrait: small dark red hooks.
- Shell: folds like cloth. Portrait: hard glossy blue-black segments.

### 21. Zafreeti (C15)
- Orbs: pale turquoise glass with white dots. Portrait: larger, dark at the edge, bright in the middle, tiny stars, sunk in a wooden frame.
- Shell: smooth leather ball. Portrait: root-like ridges and plates that wrap round the orbs.
- Crystal stripe: flat light blue tiles with white lines. Portrait: clear ice with depth, violet and green inside, uneven blocks.
- Face: plain folds, larger than in the portrait. Portrait: fine wrinkles, small nose, spots on the tentacles.
- Thorns: now too many and too long. Portrait: about ten short thick ones.
- Red gills: a ball of rope. Portrait: soft open petals.

### 22. D.A.V.E. (C12)
- Metal: clean bronze and cream with soft clouds. Portrait: dirty grey steel, flaking paint, rust running from edges and rivets, violet in the shadows.
- Horn: a smooth bell with a black cap. Portrait: one curved horn of bolted plates.
- Eyes: red balls with two white dots. Portrait: lamp with a small white centre and a soft glow, in ringed sockets.
- Teeth: clean picket fence. Portrait: bent, chipped plates, taller, touching each other.
- Tracks: low, wide apart, plain planks. Portrait: closer together, heavy, with links.
- Gears and pipes behind the teeth hardly visible.

### 23. D.A.V.E., gold
- Same model as D.A.V.E.; make it again from the corrected one. There is no gold portrait, and the game does not draw this sheet today.

### 24. Project X (C11)
- Eye about a third too large for the body, iris with a white dot sticker. Portrait: smaller iris, soft light, faint veins.
- Body warts: few, large, pale. Portrait: many small ones of the same green, in rows.
- Tentacles: short, smooth, light violet. Portrait: long, thin at the end, with fine rings and spots.
- Stem: three straight pipes. Portrait: four twisted vines, thorns of different sizes, some light green.
- Leaves: plain. Portrait: toothed edge.

### 25. Fang (C8)
- Body: small and flat. Portrait: high, heavy head with a hanging chin; the head is most of the picture.
- Skin: flat bright red. Portrait: dark red with pink light, veins, cracks and fine wrinkles; wet lip.
- Tail: thin with few rings. Portrait: thick at the root, many rings, high S curve, darker orange.
- Tail star: soft starfish. Portrait: hard hooked claws round a cluster of balls.
- Legs: mirror chrome with a bend. Portrait: brushed steel blades with an edge line.

## Close

### 26. Valgos (IC4)
- Skin: brown sandpaper. Portrait: light sand to orange, smooth scales, soft blue patches that fade.
- Rim of the mouth: a clean pink ring. Portrait: thick wrinkled folds with a fleshy cuff round each eye stalk.
- Back plates: flat blue leaves in two rows. Portrait: thick, curved, wave-like spikes in a crowded crest.
- Beak and tusks: spotted cream. Portrait: polished, streaked horn.
- Eye balls: speckled, larger. Portrait: smooth glossy orange on thin dark stalks.

### 27. Eye-ra (C5)
- Slime: orange-red plastic. Portrait: darker blood red, see-through at the thin edges, smaller drips and rounded blobs.
- Iris a third too large; veins drawn as two brown cracks. Portrait: no such cracks, yellow and pink tint on the ball.
- Collar and layers: right. The skirt could spread wider and lower.

## Order

Worst first is not the cheapest order. Skin, eyes, teeth, horns and collars made for Pokey go straight into Wormzer, Fang, Sabnox, Bandito, Ichi and Malphus.
Slime (Slimeattikus, the mini, Zagnoid, Eye-ra, Octo-ooze) and hard shell or metal (D.A.V.E., Fink, Crabatron, Vorg) are two more families that each need
one good example first.

## Battle-only sizes (owner, 25 Dec)

The large model follows the portrait. In the game sheets only, the parts that carry the look (spikes, eyes, blades, claws) may be a bit bigger, up to
the size in today's painting. Use the `battle` setting (`kit/README.md`) and measure. Colour may move to the painting's too (`tones`). Pokey and Fink are done.
