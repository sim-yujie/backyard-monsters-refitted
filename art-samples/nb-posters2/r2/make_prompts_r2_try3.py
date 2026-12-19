"""Try 3 (last) of round 2: fix passes. NOT RUN YET (Codex usage limit, 16 Dec); prompts are saved as <job>/prompt-try3.txt:
to run, copy each to <job>/prompt.txt, then BASE=take2 bash run_r2.sh krallen/r2a krallen/r2b; BASE=take1 bash run_r2.sh madness/r2. Krallen on take 2 (BASE=take2), Madness on take 1 (BASE=take1)."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
def base(job, t): return open(os.path.join(HERE, job, t, "prompt.txt")).read()
def put(job, text): open(os.path.join(HERE, job, "prompt-try3.txt"), "w").write(text); print(job, len(text))
FIX = "\n\nTHIS IS A FIX PASS. The LAST attached image, poster.png, is our previous take of this poster. KEEP its composition, scene, pose, character design, colours, lighting and finish, and change ONLY this:\n"
KR = """- Move the whole Krallen UP in the frame so her entire face, including her open jaw and lower fangs, sits between 26% and 40% of the poster height (on the PC card a glass panel covers everything below about 42%) (extend the ground below her; nothing may enter the top 18%).
- Her muzzle: a short, NARROW wedge that flows straight down from her brow, like the face close-ups in krallen-3d-ref.png; NO round puffy cheek or whisker pads, no feline nose pad bulges, no whisker dots. The mouth stays a wide snarling slit with black lips.
"""
put("krallen/r2a", base("krallen/r2a", "take2").replace("\nSave the final PNG", FIX + KR + "\nSave the final PNG"))
put("krallen/r2b", base("krallen/r2b", "take2").replace("\nSave the final PNG", FIX + KR + "- Her front legs a little slimmer and longer, like the 3D model's.\n\nSave the final PNG".replace("\n\nSave", "\nSave")))
MM = """- His HEAD: lower and further forward, slung LOW between and slightly below his massive shoulders and under the front of the steel shoulder yoke, as in the 3D model (the back and shoulders rise above the head). Keep the whole face, including the open fire-breathing mouth, between 26% and 40% of the poster height and centred (on the PC card a glass panel covers everything below about 42%): move the whole of Korath up in the frame if needed (nothing in the top 18%).
- REMOVE the two curved steel horn-like pieces beside his face: in the model the jagged grey steel blade plates sit only on his shoulders and back, and nothing frames his face.
- Keep the bold, bright glowing lava seams between medium-size rounded rock plates (as in this take), and add a few thin branching cracks inside the larger plates, like the model.
- His face: the model's pointed rocky brow ridge running down the middle of the forehead, narrow glowing yellow eyes, and a wide jagged glowing mouth open as it breathes the fire.
- Keep the fire plume (the game's billowing fire-cloud balls), the tower, the sky and the ground. Polish everything: this is the final poster.
"""
put("madness/r2", base("madness/r2", "take1").replace("\nSave the final PNG", FIX + MM + "\nSave the final PNG"))
