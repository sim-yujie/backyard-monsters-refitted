"""uh12_levels.py : the Under Hall's beta 12 levels 7-10, direction A "Rising Forge" (ranked first by Codex sol,
work-art/sol/sol-ranking-r1.md, with its fixes): what each level adds (ADD, for uh12_prep.py's Codex edits), what its
ruins show (PARTS), the concept column as its design sketch (design), and for the animation where each level's funnel
mouth stands and its glow zones (MOUTHS, ZONES; read by uh_final_anim.py) and which levels keep the furnace gate.

The Codex canvas for 7-10 is the whole 340x660 frame at 2x (UPB 2), frame (0, 0) at canvas (172, 108), so a taller
hall fits: `uh12.py` sets uh_final_lib's UPB, CX, CY to it before cutting.
"""
import os

from PIL import Image

from b8lib import key_green

UPB, CX, CY = 2, 288, 692          # frame -> canvas: canvas = frame * 2 + (172, 108); CX = L3X * 2 + 172, CY = L3Y * 2 + 108
A_SHEET = os.path.join(os.path.dirname(__file__), "../../work-art/concepts/A/sheet.png")

ADD = {
    7: ("LEVEL 7 = base.png (level 6) plus ONLY these additions:\n"
        "- four heavy curved BUTTRESSES of bone clad in black iron (thick curved bone horns wrapped in riveted black iron "
        "bands), one at each corner of the stone base, rising and leaning in to brace the lower edge of the copper roof; "
        "each stands on a big riveted black iron foot bolted onto its corner of the stone base and ends in a black iron "
        "collar bolted under the roof edge, so it is clearly attached at both ends; they stay inside the corners of the "
        "stone base; the two at the back are partly hidden behind the building;\n"
        "- a second, wider brass collar ring with rivets round the funnel just under its mouth.\n"
        "Nothing is moved: the lava core, the gate, the roof and the funnel stay exactly where they are."),
    8: ("LEVEL 8 = base.png (level 7) plus ONLY these additions (nothing moves); they must be clearly visible even when the picture is small:\n"
        "- a CREST of tall black iron spikes standing up all round the top of the copper roof, round the foot of the funnel "
        "(like a spiked iron crown on the roof peak, about 70 px tall in this canvas), on a riveted black iron ring;\n"
        "- on top of each of the two front buttresses (where they meet the roof), a tall black iron spearhead finial pointing up;\n"
        "- the copper roof's lower edge gets a thick black iron rim with a row of short downward spikes;\n"
        "- riveted black iron armour plates bolted over the lava cage on both sides of the furnace gate, each with a small "
        "round lava porthole sunk deep in it."),
    9: ("LEVEL 9 = base.png (level 8) with its brass funnel already lifted up on purpose, leaving an EMPTY GAP between the "
        "peak of the copper roof and the bottom of the funnel. Add ONLY this:\n"
        "- an UPPER FORGE CHAMBER filling exactly that gap: a squat drum of riveted black iron plates with brass bands, about "
        "as wide as the lava core, standing on the roof's peak, the funnel standing on its top; a ring of narrow vertical "
        "glowing slit vents round it (not round windows, and no second roof). Do not move the funnel or anything else."),
    10: ("LEVEL 10 = base.png (level 9) plus ONLY these additions, making it the mightiest hall. This is a small EDIT: "
         "repaint nothing else, keep every existing pixel where it is (same position, same size, same scale):\n"
         "- a black iron CROWN ring with short thick spikes and gold-brimstone (dull yellow-gold) trim, wrapped round the "
         "MIDDLE of the upper forge chamber (the drum with slit vents under the funnel); the brass funnel bowl with its "
         "glowing open mouth stays exactly as it is on top, fully visible, not covered;\n"
         "- two big curved black iron HORNS growing out of the crown's left and right sides, thick at the root, sweeping up "
         "and curving inward, their tips higher than the funnel's rim but inside the width of the copper roof;\n"
         "- a thin glowing lava line running down the outer face of each of the two front buttresses."),
}
PARTS = {
    7: "one corner buttress snapped and lying on the ground, its iron bands bent, the brass collar dented",
    8: "a buttress snapped and lying on the ground, the black iron armour course cracked and dented with some portholes dark, roof spikes bent",
    9: "a buttress snapped, the armour course cracked, the upper forge chamber dented and torn open, its vents dark",
    10: "a buttress snapped, the armour course cracked, the upper forge chamber torn open, the crown knocked askew with one crown horn snapped off",
}


def cols(sheet):
    """The five pictures, split at the four widest empty gaps between them (Codex does not keep to equal columns)."""
    import numpy as np
    cut = key_green(sheet)
    a = np.asarray(cut.getchannel("A")) > 40
    filled = a.sum(0) > 2
    gaps, x = [], 0
    while x < len(filled):
        if not filled[x]:
            x1 = x
            while x1 < len(filled) and not filled[x1]:
                x1 += 1
            if x > 0 and x1 < len(filled):
                gaps.append((x1 - x, (x + x1) // 2))
            x = x1
        else:
            x += 1
    splits = sorted(m for _, m in sorted(gaps)[-4:])
    edges = [0] + splits + [cut.width]
    out = []
    for x0, x1 in zip(edges, edges[1:]):
        c = cut.crop((x0, 0, x1, cut.height))
        m = c.getchannel("A").point(lambda v: 255 if v > 40 else 0)
        out.append(c.crop(m.getbbox()))
    return out


def design(level):
    """The concept column for `level` from direction A's sheet, at the frame's scale, on green, on the canvas."""
    cs = cols(Image.open(A_SHEET))
    body6 = 342 * UPB                                       # the game's level 6 body height, on the canvas
    k = body6 / cs[0].height
    c = cs[level - 6]
    c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
    out = Image.new("RGBA", (1024, 1536), (0, 255, 0, 255))
    foot_y, mid_x = 108 + (400 - 110 + 342) * 2, 172 + (160 - 102 + 117) * 2
    out.alpha_composite(c, (mid_x - c.width // 2, max(0, foot_y - c.height)))
    return out.convert("RGB")


# The animation (uh_final_anim.py, uh_fire2_anim.py "glow"): level 6's zones carry on; level 8 adds the armour's
# portholes, 9 and 10 the upper chamber's slit vents; from level 9 the funnel stands 40 frame px higher (uh12_prep.LIFT).
_L6 = [("core", (96, 440, 232, 578), "pulse", 0.16), ("cracks", (130, 566, 240, 600), "pulse", 0.20),
       ("streams", (152, 582, 208, 606), "down", 0.40), ("pools", (144, 596, 224, 616), "down", 0.22),
       ("gate", (134, 496, 222, 562), "up", 0.20)]
_PORTS = ("ports", (100, 470, 250, 540), "pulse", 0.22)
_VENTS = ("vents", (136, 300, 194, 352), "pulse", 0.30)
MOUTHS = {9: (163, 282, 30, 13), 10: (163, 282, 30, 13)}
ZONES = {
    7: _L6 + [("mouth", (130, 304, 196, 340), "up", 0.08)],
    8: _L6 + [_PORTS, ("mouth", (130, 304, 196, 340), "up", 0.08)],
    9: _L6 + [_PORTS, _VENTS, ("mouth", (130, 264, 196, 300), "up", 0.08)],
    10: _L6 + [_PORTS, _VENTS, ("mouth", (130, 264, 196, 300), "up", 0.08)],
}
GATED = (7, 8, 9, 10)
