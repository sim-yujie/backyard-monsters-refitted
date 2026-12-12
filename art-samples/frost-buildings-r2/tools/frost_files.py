"""Game files for the frost Town Hall (A Glacier Dome) and Storage Silo (C Tusk Cage), both looks, three states.

    python3 tools/frost_files.py            # run from art-samples/frost-buildings-r2/

Reads cut/<piece>-<look>-<state>.png (transparent, trimmed, Codex resolution; piece th|silo, look m|c,
state intact|damaged|destroyed). The intact picture is scaled to the in-game width in WIDTH; the damaged and
destroyed ones by the factor that brings cut/<piece>-<look>-ref.png (the intact building Codex drew beside them on
the same sheet, at the same scale) to that width, so they keep the building's size.
Writes into server/public/assets/buildings/<townhall|storagesilo>/:
  Modern:  top.frost[.damaged|.destroyed]@2x.webp           the picture at twice the game's size
  Classic: top.frost.classic[.damaged|.destroyed].png       a 1x picture, like the Flash files beside it (the
           Classic look carries only 1x detail, so it is as soft as Flash's; Codex stand-in review, 9 Dec)
  shadow.frost[.classic][.damaged|.destroyed].jpg           its ground shadow (multiplied onto the ground)
and prints the TierArt rows. Each picture is centred on x 0 with its bottom on the real building's bottom line
(Town Hall 101, the Modern Town Hall 10's; Silo 67, the 3D Silo's); a damaged or destroyed look stands where
Codex drew it beside its own intact drawing on the same sheet (cut/*.box.json), scaled. Shadows: the game-art skill's yard shadow (make_game_files.shadow_mask), leaned and darkened
like Flash's Town Hall and Silo shadows (darkest 64-72 of 255 on white; Flash's 56-64), reaching as far up the
ground (SQUASH 0.42).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import make_game_files as mgf  # noqa: E402

# The Flash Town Hall's and Silo's shadows reach about 0.42 of the building's height up the ground (Town Hall 10:
# 90 for 213 tall; Silo: 50 for 118); the decorations' 0.28 left these big buildings' shadows short.
mgf.SQUASH = 0.42

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
PUBLIC = ROOT / "server/public/assets/buildings"
FOLDER = {"th": "townhall", "silo": "storagesilo"}
BOTTOM = {"th": 101, "silo": 67}
# In-game width of the intact picture: the Modern ones as round 1 cut them (the real Town Hall 8-10 are 154-164
# wide, the real Silo 70); the Classic ones a little narrower, as their takes are a little taller, so they stand
# about as tall as the Modern ones.
WIDTH = {"th-m": 154, "th-c": 150, "silo-m": 68, "silo-c": 66}


def name(look, state, kind):
    s = "top.frost" if kind == "top" else "shadow.frost"
    if look == "c":
        s += ".classic"
    if state != "intact":
        s += "." + state
    if kind == "shadow":
        return s + ".jpg"
    return s + ("@2x.webp" if look == "m" else ".png")


def main():
    rows = {}
    for piece in ("th", "silo"):
        for look in ("m", "c"):
            width = WIDTH[f"{piece}-{look}"]
            for state in ("intact", "damaged", "destroyed"):
                src = HERE / "cut" / f"{piece}-{look}-{state}.png"
                if not src.exists():
                    continue
                im = Image.open(src).convert("RGBA")
                ref = im if state == "intact" else Image.open(HERE / "cut" / f"{piece}-{look}-ref.png")
                k = width / ref.width
                w1 = max(2, round(im.width * k))
                h1 = max(2, round(im.height * k))
                two = im.convert("RGBa").resize((w1 * 2, h1 * 2), Image.LANCZOS).convert("RGBA")
                one = im.convert("RGBa").resize((w1, h1), Image.LANCZOS).convert("RGBA")
                out = PUBLIC / FOLDER[piece]
                top = out / name(look, state, "top")
                if look == "m":
                    two.save(top, "WEBP", quality=92, alpha_quality=100, method=6)
                else:
                    one.save(top, "PNG", optimize=True)
                tx, ty = round(-w1 / 2), BOTTOM[piece] - h1
                if state != "intact":
                    # Where Codex stood it beside its own intact drawing: the same offset, scaled.
                    rb = json.loads((HERE / "cut" / f"{piece}-{look}-ref.box.json").read_text())
                    sb = json.loads((HERE / "cut" / f"{piece}-{look}-{state}.box.json").read_text())
                    tx = round(-ref.width * k / 2 + (sb[0] - rb[0]) * k)
                    ty = round(BOTTOM[piece] - (rb[3] - sb[1]) * k)
                mask, sx, sy = mgf.shadow_mask(one.getchannel("A"), dark=mgf.YARD_DARK, blur_px=mgf.YARD_BLUR,
                                               floor=mgf.YARD_FLOOR)
                sh = out / name(look, state, "shadow")
                ImageChops.subtract(Image.new("L", mask.size, 255), mask).convert("RGB").save(sh, quality=90)
                rows[f"{piece}-{look}-{state}"] = ([top.name, tx, ty], [sh.name, tx + sx, ty + h1 + sy], (w1, h1))
                print(f"{piece}-{look}-{state}: top {top.name} [{tx}, {ty}] {w1}x{h1}  shadow [{tx + sx}, {ty + h1 + sy}]")
    (HERE / "cut/rows.json").write_text(json.dumps(rows, indent=1) + "\n")


if __name__ == "__main__":
    main()
