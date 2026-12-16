"""Try 2 of round 2 (after sol's likeness critique, critique/*-1.md). Writes <job>/prompt.txt from take1/prompt.txt."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
def base(job): return open(os.path.join(HERE, job, "take1", "prompt.txt")).read()
def put(job, text): open(os.path.join(HERE, job, "prompt.txt"), "w").write(text); print(job, len(text))

FIXPASS = "\n\nTHIS IS A FIX PASS. The LAST attached image, poster.png, is our previous take of this poster. KEEP its composition, scene, characters, colours, lighting and finish as they are, and change ONLY this:\n"
for job, fixes in {
  "weekend/r2a": "- Move the front hero worker UP so his two eyes sit at about 35-40% of the poster height (he bounces higher; his hat must still stay below the top 18%), and make him a little bigger. Everything else unchanged.",
  "weekend/r2b": "- Move the front hero worker (and his crate and marshmallow) UP so his two eyes sit at about 38-42% of the poster height, and make him a little bigger.\n- REPLACE the green crocodile-like monster on the left with EYE-RA from monsters-ref.png (a giant white eyeball with an orange iris sitting in a puddle of glossy red goo), glowing in the firelight. Remove the green monster completely.",
  "madness/r2": "- Korath's lava: like the 3D model, his rock plates are smaller and more numerous, separated by a network of THIN branching glowing cracks (finer seams), not broad molten gaps between big balls.\n- His back blades: the jagged, chipped, uneven grey-steel blade plates of the model (rough, notched edges), not smooth cones.\n- Raise Korath slightly so his whole face including his open mouth and chin sits above the 50% height line (mouth at about 42-46%). Keep the fire plume, the tower and everything else as they are; polish the whole image.",
}.items():
    put(job, base(job).replace("\nSave the final PNG", FIXPASS + fixes + "\n\nSave the final PNG"))

HEADFIX = """
LIKENESS FIXES FROM OUR ART DIRECTOR (the last take still drifted toward a big cat):
- HEAD: copy the face close-ups in krallen-3d-ref.png. A low, flat-topped, WEDGE-shaped head that continues the line of her back (the knobbly bumps run over the back of her head almost to the brow); SMALL round black ears set low and wide at the sides; a short, narrow cream muzzle with NO puffy cat cheek/whisker pads; the mouth is a wide straight snarling slit with black lips across the front of the wedge, showing a dark-red inside and rows of small white teeth with two lower fangs. Narrow amber eyes under a heavy straight brow.
- LEGS: her four walking legs are SLIM and long with neat pale-cream claws (not chunky cat paws); her two shoulder arms are long and thin and are lifted forward in the air, never touching the ground. Count: exactly 4 paws on the ground.
- SIZE: she is the BIG hero: she fills about 65-75% of the poster width and her body spans from about 22% to 70% of the height, her face at about 35-45% of the height, centred. Camera close."""
for job, concept_old, concept_new in [
  ("krallen/r2a", "Camera at her eye level, close.", "Camera at her eye level, very close: she is big in the frame."),
  ("krallen/r2b", "Dynamic, low camera, her face big in the centre.", "Dynamic, low camera, close: she is big in the frame, her face big in the centre."),
]:
    t = base(job).replace(concept_old, concept_new)
    t = t.replace("\n\nTHE MODERN LOOK:", "\n" + HEADFIX + "\n\nTHE MODERN LOOK:")
    put(job, t)
