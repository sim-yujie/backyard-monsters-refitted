"""uh12_classic.py prep <level> | prepruin <level> | cut : the Classic (Flash) look of the Under Hall's beta 12 levels
7-10. Flash's Under Hall has three looks (levels 1, 2 and 3-10); the Classic look keeps them and from level 7 adds this
project's own, each a Codex sol edit of the Classic level below (level 6 = Flash's level 3 picture) in Flash's own
pre-rendered finish, adding the same parts as the Modern level (uh12_levels.py), shown to Codex as the Modern level's
picture. Damaged and destroyed: one Codex call per level, both side by side, in the manner of Flash's own level 3 ruins.
Written at Flash's own size (1x PNG, as Flash's art is) to final/classic/top.k<N>[.damaged|.destroyed].png and
classic.json ([file, x, y] in game px). Run with ~/.cache/bymr-art-venv/bin/python from art-samples/b8.
"""
import json
import sys

import numpy as np
from PIL import Image

from b8lib import B, HERE, key_green, resize_pm

FIN = HERE / "underhall-levels" / "final"
OUT = FIN / "classic"
JOBS = FIN / "jobs"
FX0, FY0, FWC, FHC, S = -100, -170, 200, 310, 4          # the classic frame in 1x game px, worked at 4x on the canvas
OXC, OYC = 112, 236                                     # canvas px of the frame's (0, 0)
F3 = ("top.3.v2.png", -51, -57)                          # Flash's level 3 (levels 3-10 in Flash)
HEAD = "Generate an image using your image generation tool (one image only, do not make variations or extra files). Do not write code.\n\n"
STYLE = """STYLE (most important): exactly the finish of base.png and flash.png, the original 2009 Flash game: a small PRE-RENDERED 3D model (late-2000s CG, like a 3ds Max render) shown enlarged: soft, slightly grainy and muted, fairly dark, one soft key light from the upper left, the right and lower sides in deep shadow, gentle ambient occlusion, small soft highlights, simple chunky shapes, no crisp modern painted gloss, no rim light, no outline, no cel shading. NOT the polished style of modern.png: modern.png only shows WHICH parts to add and their shape."""
ADD = {
    7: "four heavy curved BUTTRESSES of bone wrapped in dark iron bands, one at each corner of the stone base, rising and leaning in to brace the lower edge of the copper roof, bolted on at both ends; and a second brass collar ring round the funnel under its mouth",
    8: "a crest of tall dark iron spikes on an iron ring round the top of the copper roof, at the foot of the funnel; a tall dark iron spearhead on top of each front buttress; a dark iron rim with short spikes along the roof's lower edge; dark iron armour plates with a small glowing round lava porthole on the lava cage",
    9: "an upper forge chamber: a squat drum of riveted dark iron with brass bands and narrow glowing slit vents, standing on the roof's peak, the funnel lifted onto its top",
    10: "a dark iron crown ring with short thick spikes and dull gold trim round the upper chamber, two big curved dark iron horns rising from its sides and curving inward, taller than the funnel; a thin glowing lava line down each front buttress",
}


def frame_of(im, x, y):
    f = Image.new("RGBA", (FWC, FHC), (0, 0, 0, 0))
    f.alpha_composite(im.convert("RGBA"), (x - FX0, y - FY0))
    return f


def on_green(frame):
    c = Image.new("RGBA", (1024, 1536), (0, 255, 0, 255))
    c.alpha_composite(resize_pm(frame, (FWC * S, FHC * S)), (OXC, OYC))
    return c.convert("RGB")


def below(level):
    if level == 7:
        f, x, y = F3
        return frame_of(Image.open(B / "itownhall" / f), x, y)
    return Image.open(OUT / f"frame{level - 1}.png").convert("RGBA")


def modern(level):
    p = FIN / "fire2" / "glow" / f"top.c{level}@2x.webp"
    return Image.open(p).convert("RGBA")


def flash_ref():
    pics = [Image.open(B / "itownhall" / f"top.{n}.v2.png").convert("RGBA") for n in (1, 2, 3)]
    pics += [Image.open(B / "itownhall" / f"top.3.{s}.v2.png").convert("RGBA") for s in ("damaged", "destroyed")]
    m = Image.new("RGBA", (sum(p.width * 3 + 30 for p in pics) + 30, max(p.height for p in pics) * 3 + 60), (0, 255, 0, 255))
    x = 30
    for p in pics:
        q = p.resize((p.width * 3, p.height * 3), Image.LANCZOS)
        m.alpha_composite(q, (x, m.height - 30 - q.height))
        x += q.width + 30
    return m.convert("RGB")


def prep(level):
    job = JOBS / f"K{level}"
    job.mkdir(parents=True, exist_ok=True)
    on_green(below(level)).save(job / "base.png")
    flash_ref().save(job / "flash.png")
    m = Image.new("RGBA", (900, 640), (0, 255, 0, 255))
    a, b = modern(level - 1) if level > 7 else Image.open(B / "itownhall" / "top.c6@2x.webp").convert("RGBA"), modern(level)
    m.alpha_composite(a, (40, 620 - a.height)); m.alpha_composite(b, (480, 620 - b.height))
    m.convert("RGB").save(job / "modern.png")
    (job / "prompt.txt").write_text(HEAD + f"""The attached images:
- base.png (1024x1536): the UNDER HALL, the town hall of the Inferno in the isometric game Backyard Monsters, in its CLASSIC look (the original Flash game's picture), enlarged, on green. APPROVED.
- flash.png: the original Flash Under Hall pictures (levels 1, 2, 3, then level 3 damaged and destroyed), enlarged: the style to match.
- modern.png: the same building in the game's modern look, before (left) and after (right) this upgrade: it shows WHICH parts this upgrade adds and their shape. Ignore its other differences (its extra chains, troughs, gate and spikes are not in the classic look).

Job: an EDIT of base.png: reproduce base.png exactly (same place, same size, same ground line, same colours, not mirrored) and add ONLY this upgrade: {ADD[level]}. The additions may make it taller and a little wider, within the stone base's footprint.

{STYLE}

Output: ONE image, 1024x1536, the building alone at the same place and scale as in base.png, complete and fully inside the image. Background everywhere: flat pure green #00FF00, also between the parts. No ground, no shadow, no smoke, no flame above the funnel, no text, no labels. No neon colours. The building contains no bright pure green.
Save the final PNG as sheet.png in the current working directory.
""")
    print("ready", job)


def prepruin(level):
    job = JOBS / f"K{level}r"
    job.mkdir(parents=True, exist_ok=True)
    whole = Image.open(OUT / f"frame{level}.png").convert("RGBA")
    c = Image.new("RGBA", (1536, 1024), (0, 255, 0, 255))
    q = resize_pm(whole, (FWC * 2, FHC * 2))
    c.alpha_composite(q, (568, 1000 - q.height))
    c.convert("RGB").save(job / "base.png")
    flash_ref().save(job / "flash.png")
    (job / "prompt.txt").write_text(HEAD + f"""The attached images:
- base.png: the UNDER HALL (the town hall of the Inferno in the isometric game Backyard Monsters) at level {level}, whole, in its CLASSIC look (the original Flash game's style), on green.
- flash.png: the original Flash Under Hall pictures: levels 1, 2, 3, then level 3 DAMAGED and level 3 DESTROYED: the manner, the degree of breaking and the style to match.

Job: paint TWO pictures of base.png's building side by side on one 1536x1024 canvas, each the same size as in base.png and standing on the same ground line (about 24 px above the bottom edge):
- LEFT half: DAMAGED (hit in a battle, still standing), battered like flash.png's damaged picture: roof torn, funnel bent, cracks, scorch marks, a broken buttress or horn, a few broken bits on the ground next to it.
- RIGHT half: DESTROYED, a low wreck like flash.png's destroyed picture: the stone base and the lower lava core left, the roof collapsed over it, the funnel and the upgrade parts (buttresses, spikes, chamber, horns) broken and fallen in the rubble; at most half as tall as the building.

{STYLE.replace(' and flash.png', '').replace(' NOT the polished style of modern.png: modern.png only shows WHICH parts to add and their shape.', '')}

Background everywhere: flat pure green #00FF00. No ground, no shadow, no smoke, no fire, no text, no labels. No neon colours.
Save the final PNG as sheet.png in the current working directory.
""")
    print("ready", job)


def fit(cut_frame_big, ref_frame):
    """Shift (in frame px at S) that lays the cut on the reference by the stone base (lowest 45 rows)."""
    ref = np.asarray(ref_frame).astype(np.float32) / 255
    best = None
    y1 = ref[..., 3].nonzero()[0].max()
    for dx in range(-6, 7):
        for dy in range(-6, 7):
            f = Image.new("RGBA", (FWC * S, FHC * S))
            f.alpha_composite(cut_frame_big, (dx * S // 2, dy * S // 2)) if dx >= 0 and dy >= 0 else f.paste(cut_frame_big, (dx * S // 2, dy * S // 2))
            a = np.asarray(f.resize((FWC, FHC), Image.LANCZOS)).astype(np.float32) / 255
            e = float(np.abs(a[y1 - 45:y1 + 1, :, 3] - ref[y1 - 45:y1 + 1, :, 3]).mean())
            if best is None or e < best[0]:
                best = (e, dx, dy)
    return best


def cut_whole(level):
    sheet = Image.open(JOBS / f"K{level}" / "sheet.png").convert("RGB")
    big = key_green(sheet).crop((OXC, OYC, OXC + FWC * S, OYC + FHC * S))
    e, dx, dy = fit(big, below(level))
    f = Image.new("RGBA", big.size)
    f.paste(big, (dx * S // 2, dy * S // 2))
    frame = f.convert("RGBa").resize((FWC, FHC), Image.LANCZOS).convert("RGBA")
    frame.save(OUT / f"frame{level}.png")
    print("classic", level, "fit", round(e, 4), dx, dy)
    return frame


def cut_ruins(level):
    sheet = Image.open(JOBS / f"K{level}r" / "sheet.png").convert("RGB")
    k = key_green(sheet)
    a = np.asarray(k.getchannel("A")) > 40
    cols = a.sum(0)
    mid = 600 + int(np.argmin(cols[600:936]))               # the gap between the two pictures
    whole = Image.open(OUT / f"frame{level}.png")
    wb = whole.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
    out = {}
    for name, (x0, x1) in (("damaged", (0, mid)), ("destroyed", (mid, 1536))):
        part = k.crop((x0, 0, x1, 1024))
        bb = part.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
        part = part.crop(bb)
        sc = 0.5
        if name == "damaged" and part.height * sc > (wb[3] - wb[1]) * 1.04:     # Codex drew it bigger: no taller than whole
            sc = (wb[3] - wb[1]) * 1.02 / part.height
        q = part.convert("RGBa").resize((round(part.width * sc), round(part.height * sc)), Image.LANCZOS).convert("RGBA")
        # stand it on the whole one's ground line, centred on it (Codex keeps the size: base.png was at 2x)
        cx = (wb[0] + wb[2]) // 2
        f = Image.new("RGBA", (FWC, FHC))
        f.alpha_composite(q, (cx - q.width // 2, wb[3] - q.height))
        out[name] = f
    return out


def save(level, frame, name=""):
    bb = frame.getchannel("A").point(lambda v: 255 if v > 6 else 0).getbbox()
    file = f"top.k{level}{name}.png"
    frame.crop(bb).save(OUT / file)
    return [file, FX0 + bb[0], FY0 + bb[1]]


def cut():
    OUT.mkdir(parents=True, exist_ok=True)
    info = {}
    for level in (7, 8, 9, 10):
        if not (JOBS / f"K{level}" / "sheet.png").exists():
            continue
        info[str(level)] = save(level, Image.open(OUT / f"frame{level}.png"))
        if (JOBS / f"K{level}r" / "sheet.png").exists():
            for name, f in cut_ruins(level).items():
                info[f"{level}.{name}"] = save(level, f, "." + name)
    (OUT / "classic.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    step = sys.argv[1]
    if step == "prep":
        prep(int(sys.argv[2]))
    elif step == "whole":
        cut_whole(int(sys.argv[2]))
    elif step == "prepruin":
        prepruin(int(sys.argv[2]))
    else:
        cut()
