#!/usr/bin/env python3
"""Build side-by-side before (Round 2 at git HEAD) vs after (Round 3) 4x crops
for all 5 look faults in `art3d/gobbard/review/r3-check/`:
  - pouch-size.png
  - veins-and-blob.png
  - warts.png
  - skin.png
  - mouth.png

All crops come strictly from untouched 3D renders (Round 2 from git HEAD, Round 3 from current worktree),
scaled cleanly for side-by-side comparison on neutral studio grey with crisp labels.
"""
import io
import os
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
REPO = BASE.parents[1]
OUT = BASE / "review" / "r3-check"
OUT.mkdir(parents=True, exist_ok=True)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def get_font(sz=22):
    return ImageFont.truetype(FONT, sz)


def load_git_head(rel_path: str) -> Image.Image:
    data = subprocess.check_output(["git", "show", f"HEAD:{rel_path}"], cwd=str(REPO))
    return Image.open(io.BytesIO(data)).convert("RGBA")


def load_cur(rel_path: str) -> Image.Image:
    return Image.open(REPO / rel_path).convert("RGBA")


def trim(im: Image.Image, pad=8) -> Image.Image:
    bb = im.getchannel("A").getbbox()
    if not bb:
        return im
    x0 = max(0, bb[0] - pad)
    y0 = max(0, bb[1] - pad)
    x1 = min(im.width, bb[2] + pad)
    y1 = min(im.height, bb[3] + pad)
    return im.crop((x0, y0, x1, y1))


def crop_rel(im: Image.Image, rx0, ry0, rx1, ry1) -> Image.Image:
    """Crop relative to the tight alpha bounding box of `im` (normalizes Round 2 vs Round 3 scale cleanly!)."""
    bb = im.getchannel("A").getbbox()
    assert bb, "Empty image"
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
    x0 = max(0, int(round(bb[0] + rx0 * bw)))
    y0 = max(0, int(round(bb[1] + ry0 * bh)))
    x1 = min(im.width, int(round(bb[0] + rx1 * bw)))
    y1 = min(im.height, int(round(bb[1] + ry1 * bh)))
    return im.crop((x0, y0, x1, y1))


def crop_body_rel(im: Image.Image, rx0, ry0, rx1, ry1) -> Image.Image:
    """Crop relative to the tight opaque-body (alpha > 128) bounding box (ignores soft ground shadow)."""
    a = im.getchannel("A")
    mask = a.point(lambda v: 255 if v > 128 else 0)
    bb = mask.getbbox()
    assert bb, "Empty body image"
    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
    x0 = max(0, int(round(bb[0] + rx0 * bw)))
    y0 = max(0, int(round(bb[1] + ry0 * bh)))
    x1 = min(im.width, int(round(bb[0] + rx1 * bw)))
    y1 = min(im.height, int(round(bb[1] + ry1 * bh)))
    return im.crop((x0, y0, x1, y1))


def make_panel(items, target_h=300, bg=(140, 140, 140, 255), gap=16):
    """items: list of (label, RGBA image). Scales each to `target_h` preserving aspect ratio, labeled on top."""
    fnt = get_font(20)
    hdr_h = 34
    panels = []
    for label, im in items:
        sc = target_h / float(max(im.height, 1))
        tw = max(1, int(round(im.width * sc)))
        resized = im.resize((tw, target_h), Image.NEAREST if sc > 1.5 else Image.LANCZOS)
        p = Image.new("RGBA", (max(tw + 16, 180), target_h + hdr_h + 12), bg)
        ox = (p.width - tw) // 2
        p.alpha_composite(resized, (ox, hdr_h + 4))
        d = ImageDraw.Draw(p)
        d.rectangle([0, 0, p.width, hdr_h], fill=(38, 34, 32, 255))
        d.text((10, 6), label, font=fnt, fill=(245, 240, 230, 255))
        panels.append(p)
    W = sum(p.width for p in panels) + gap * (len(panels) + 1)
    H = max(p.height for p in panels) + 2 * gap
    out = Image.new("RGBA", (W, H), (55, 50, 48, 255))
    x = gap
    for p in panels:
        out.alpha_composite(p, (x, gap))
        x += p.width + gap
    return out.convert("RGB")


def load_r2(name: str, git_fallback: str = None) -> Image.Image:
    snap = BASE / "work" / "r2_before_ref" / name
    if snap.exists():
        return Image.open(snap).convert("RGBA")
    if git_fallback:
        data = subprocess.check_output(["git", "show", f"HEAD:{git_fallback}"], cwd=str(REPO))
        return Image.open(io.BytesIO(data)).convert("RGBA")
    raise FileNotFoundError(f"Missing Round 2 before ref: {snap}")


def main():
    r2_still = load_r2("modern-still@4x.png", "art3d/gobbard/review/modern-still@4x.png")
    r3_still = load_cur("art3d/gobbard/review/modern-still@4x.png")

    r2_idle12 = load_r2("idle_f0012.png")
    r3_idle12 = load_cur("art3d/gobbard/review/frames/idle/f0012.png")

    r2_atk12 = load_r2("attack_f0012.png")
    r3_atk12 = load_cur("art3d/gobbard/review/frames/attack/f0012.png")

    r2_atk14 = load_r2("attack_f0014.png")
    r3_atk14 = load_cur("art3d/gobbard/review/frames/attack/f0014.png")

    r2_atk16 = load_r2("attack_f0016.png")
    r3_atk16 = load_cur("art3d/gobbard/review/frames/attack/f0016.png")

    concept = load_cur("art3d/gobbard/refs/concept/gobbard-t3-full.png")

    # 1. pouch-size.png: Concept | R2 Stand | R3 Stand | R3 Peak Swell (idle f12) | R3 Attack Swell (atk f12)
    make_panel(
        [
            ("Concept (take 3)", concept),
            ("R2 Stand (before)", trim(r2_still, 10)),
            ("R3 Stand (after)", trim(r3_still, 10)),
            ("R3 Idle Peak (f12)", trim(r3_idle12, 10)),
            ("R3 Atk Swell (f12)", trim(r3_atk12, 10)),
        ],
        target_h=300,
        bg=(195, 195, 195, 255),
    ).save(OUT / "pouch-size.png")

    # 2. veins-and-blob.png: Pouch veins R2 vs R3 + Magma blob R2 vs R3 (atk f16)
    make_panel(
        [
            ("R2 Pouch Veins (Voronoi)", crop_rel(r2_still, 0.02, 0.35, 0.56, 0.92)),
            ("R3 Pouch Veins (Lightning)", crop_rel(r3_still, 0.00, 0.32, 0.56, 0.94)),
            ("R2 Blob (atk f16)", crop_rel(r2_atk16, 0.12, 0.00, 0.52, 0.42)),
            ("R3 Blob (atk f16)", crop_rel(r3_atk16, 0.12, 0.00, 0.52, 0.42)),
        ],
        target_h=300,
        bg=(120, 120, 120, 255),
    ).save(OUT / "veins-and-blob.png")

    # 3. warts.png: Shoulder, front leg & hind leg warts R2 (silver-grey) vs R3 (matte dark brown)
    make_panel(
        [
            ("R2 Shoulder/Leg Warts", crop_rel(r2_still, 0.36, 0.42, 0.96, 1.00)),
            ("R3 Shoulder/Leg Warts", crop_rel(r3_still, 0.36, 0.42, 0.96, 1.00)),
        ],
        target_h=320,
        bg=(165, 165, 165, 255),
    ).save(OUT / "warts.png")

    # 4. skin.png: Head, brow, legs & flanks R2 (orange-red) vs R3 (golden ochre) beside concept
    make_panel(
        [
            ("Concept Ochre", concept.crop((180, 70, 680, 470))),
            ("R2 Skin (before)", trim(r2_still, 8)),
            ("R3 Skin (ochre)", trim(r3_still, 8)),
        ],
        target_h=320,
        bg=(185, 185, 185, 255),
    ).save(OUT / "skin.png")

    # 5. mouth.png: Open mouth in idle f12, attack f14 (R2 vs R3) + R3 strike frame facing camera (game sheet row 9 col 8)
    sheet4x = load_cur("art3d/gobbard/sheets/game/gobbard-anim@4x.png")
    cw4, ch4 = 64 * 4, 56 * 4
    r3_strike_c08 = sheet4x.crop((8 * cw4, 9 * ch4, 9 * cw4, 10 * ch4))
    make_panel(
        [
            ("R2 Idle f12 Mouth", crop_rel(r2_idle12, 0.06, 0.14, 0.56, 0.62)),
            ("R3 Idle f12 Mouth", crop_rel(r3_idle12, 0.04, 0.14, 0.56, 0.62)),
            ("R2 Atk f14 Mouth", crop_rel(r2_atk14, 0.06, 0.02, 0.58, 0.56)),
            ("R3 Atk f14 Mouth", crop_rel(r3_atk14, 0.06, 0.02, 0.58, 0.56)),
            ("R3 Strike Col 8 (Front)", crop_body_rel(r3_strike_c08, 0.14, 0.00, 0.86, 0.66)),
        ],
        target_h=300,
        bg=(120, 120, 120, 255),
    ).save(OUT / "mouth.png")

    print("WROTE r3-check crops:", sorted(p.name for p in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
