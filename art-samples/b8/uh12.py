"""uh12.py <step> [levels] : run the levels 4-6 pipeline (uh_final_body, uh_final_ruin, uh_final_anim, uh_fire2_anim)
for the beta 12 levels 7-10 on their own Codex canvas (uh12_levels.UPB/CX/CY: the whole frame at 2x, so a taller hall
fits). Steps: body <level> | ruin | anim | fire. Run with ~/.cache/bymr-art-venv/bin/python from art-samples/b8.
"""
import os
import sys

import uh12_levels as L
import uh_final_lib as lib

lib.UPB, lib.CX, lib.CY = L.UPB, L.CX, L.CY

if __name__ == "__main__":
    step, args = sys.argv[1], [int(a) for a in sys.argv[2:]]
    if step == "body":
        import uh_final_body
        from uh_final_lib import Image
        if args[0] == 9:                                      # level 9 is an edit of level 8 with its funnel lifted
            uh_final_body.below_of = lambda level: Image.open(lib.WORK / "body8lift@2x.png").convert("RGBA")
        uh_final_body.main(args[0], f"/tmp/uh12-body{args[0]}.jpg")
    elif step == "ruin":
        os.environ["UH_LEVELS"] = ",".join(map(str, args or (7, 8, 9, 10)))
        import uh_final_ruin
        uh_final_ruin.main()
    elif step == "anim":
        import uh_final_anim
        uh_final_anim.main(args or (7, 8, 9, 10))
    elif step == "fire":
        import uh_fire2_anim
        uh_fire2_anim.main(["glow"], tuple(args or (7, 8, 9, 10)))
