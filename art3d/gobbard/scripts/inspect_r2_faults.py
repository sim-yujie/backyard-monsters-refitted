#!/usr/bin/env python3
"""Generate Round 2 visual self-inspection sheets in work/ covering all 8 faults
(vs concept, idle pouch/mouth, walk legs, attack spit & arc, modern vs classic, 1x scale & eye check)."""
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
REVIEW = os.path.join(BASE, "review")
WORK = os.path.join(BASE, "work")
REFS = os.path.join(BASE, "refs")
REPO = os.path.abspath(os.path.join(BASE, "..", ".."))
LAVA = os.path.join(REPO, "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png")
os.makedirs(WORK, exist_ok=True)


def trim(im):
    bb = im.getchannel("A").getbbox()
    return im.crop(bb) if bb else im


def lava_bg(w, h, sc=1):
    t = Image.open(LAVA).convert("RGBA")
    if sc != 1:
        t = t.resize((t.width * sc, t.height * sc), Image.LANCZOS)
    bg = Image.new("RGBA", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.alpha_composite(t, (x, y))
    return bg


def main():
    # 1. vs Concept + Modern vs Classic
    con = Image.open(os.path.join(REFS, "concept/gobbard-t3-full.png")).convert("RGBA")
    m4 = trim(Image.open(os.path.join(REVIEW, "modern-still@4x.png")).convert("RGBA"))
    c4 = trim(Image.open(os.path.join(REVIEW, "classic-still@4x.png")).convert("RGBA"))
    m1 = trim(Image.open(os.path.join(REVIEW, "modern-still@1x.png")).convert("RGBA"))
    c1 = trim(Image.open(os.path.join(REVIEW, "classic-still@1x.png")).convert("RGBA"))

    H = 380
    con_r = con.resize((round(con.width * H / con.height), H), Image.LANCZOS)
    m4_r = m4.resize((round(m4.width * H / m4.height), H), Image.LANCZOS)
    c4_r = c4.resize((round(c4.width * H / c4.height), H), Image.LANCZOS)
    sheet = Image.new("RGBA", (con_r.width + m4_r.width + c4_r.width + 60, H + 40), (205, 205, 205, 255))
    sheet.alpha_composite(con_r, (10, 30))
    sheet.alpha_composite(m4_r, (con_r.width + 25, 30))
    sheet.alpha_composite(c4_r, (con_r.width + m4_r.width + 45, 30))
    d = ImageDraw.Draw(sheet)
    d.text((15, 8), "Concept (take 3)", fill=(20, 20, 20))
    d.text((con_r.width + 30, 8), f"R2 Modern 4x (1x={m1.width}x{m1.height})", fill=(20, 20, 20))
    d.text((con_r.width + m4_r.width + 50, 8), "R2 Classic 4x", fill=(20, 20, 20))
    sheet.convert("RGB").save(os.path.join(WORK, "r2_inspect_vs_concept.png"))

    # 2. Modern vs Classic on lava + 1x beside Grokus & Sabnox (4x hard pixels)
    grok1 = trim(Image.open(os.path.join(REFS, "inferno-sprites/grokus-heading6@1x.png")).convert("RGBA"))
    sab1 = trim(Image.open(os.path.join(REFS, "inferno-sprites/sabnox-heading6@1x.png")).convert("RGBA"))
    kw1 = trim(Image.open(os.path.join(REFS, "inferno-sprites/kingwormzer-heading6@1x.png")).convert("RGBA"))
    items = [("Grokus", grok1), ("Gobbard Mod", m1), ("Gobbard Cls", c1), ("Sabnox", sab1), ("KingW", kw1)]
    sc = 4
    w_tot = sum(i.width * sc + 24 for _, i in items) + 24
    h_max = max(i.height * sc for _, i in items)
    bg = lava_bg(w_tot, h_max + 44, sc=2)
    draw = ImageDraw.Draw(bg)
    x = 24
    for lbl, im in items:
        im_s = im.resize((im.width * sc, im.height * sc), Image.NEAREST)
        bg.alpha_composite(im_s, (x, 12 + h_max - im_s.height))
        draw.text((x, h_max + 18), f"{lbl} ({im.width}x{im.height})", fill=(255, 255, 255))
        x += im_s.width + 24
    bg.convert("RGB").save(os.path.join(WORK, "r2_inspect_1x_scale_and_classic.png"))

    # 3. Idle pouch/mouth check (f0, f12, f30, f34 blink)
    idle_fs = [0, 12, 30, 34]
    ims = []
    for f in idle_fs:
        p = os.path.join(REVIEW, "frames/idle", f"f{f:04d}.png")
        if os.path.exists(p):
            ims.append((f"f{f:04d}", Image.open(p).convert("RGBA")))
    if ims:
        w, h = ims[0][1].size
        out = Image.new("RGBA", (w * len(ims), h), (100, 100, 104, 255))
        dr = ImageDraw.Draw(out)
        for i, (lbl, im) in enumerate(ims):
            out.alpha_composite(im, (i * w, 0))
            dr.text((i * w + 8, 8), f"idle {lbl}", fill=(255, 255, 0))
        out.convert("RGB").save(os.path.join(WORK, "r2_inspect_idle.png"))

    # 4. Walk legs check (every 3 frames)
    walk_fs = [0, 3, 6, 9, 12, 15, 18, 21]
    ims = []
    for f in walk_fs:
        p = os.path.join(REVIEW, "frames/walk", f"f{f:04d}.png")
        if os.path.exists(p):
            ims.append((f"f{f:04d}", Image.open(p).convert("RGBA")))
    if ims:
        w, h = ims[0][1].size
        out = Image.new("RGBA", (w * 4, h * 2), (100, 100, 104, 255))
        dr = ImageDraw.Draw(out)
        for i, (lbl, im) in enumerate(ims[:8]):
            r, c = divmod(i, 4)
            out.alpha_composite(im, (c * w, r * h))
            dr.text((c * w + 8, r * h + 8), f"walk {lbl}", fill=(255, 255, 0))
        out.convert("RGB").save(os.path.join(WORK, "r2_inspect_walk.png"))

    # 5. Attack spit & high arc check (f6, f12, f13, f14, f15, f16, f17, f19, f21, f24)
    atk_fs = [6, 12, 13, 14, 15, 16, 17, 19, 21, 24]
    ims = []
    for f in atk_fs:
        p = os.path.join(REVIEW, "frames/attack", f"f{f:04d}.png")
        if os.path.exists(p):
            ims.append((f"f{f:04d}", Image.open(p).convert("RGBA")))
    if ims:
        w, h = ims[0][1].size
        cols = 5
        rows = (len(ims) + cols - 1) // cols
        out = Image.new("RGBA", (w * cols, h * rows), (100, 100, 104, 255))
        dr = ImageDraw.Draw(out)
        for i, (lbl, im) in enumerate(ims):
            r, c = divmod(i, cols)
            out.alpha_composite(im, (c * w, r * h))
            dr.text((c * w + 8, r * h + 8), f"atk {lbl}", fill=(255, 255, 0))
        out.convert("RGB").save(os.path.join(WORK, "r2_inspect_attack.png"))

    print("WROTE r2_inspect_*.png in", WORK)


if __name__ == "__main__":
    main()
