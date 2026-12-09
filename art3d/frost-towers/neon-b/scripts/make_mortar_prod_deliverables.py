#!/usr/bin/env python3
"""make_mortar_prod_deliverables.py — Assemble Round 4 production Snowball Mortar review assets:
  1. Tier sheet (T1/T2/T3 loaded+cocked at full 4x size + 1x in-game size on snow & grass
     beside real Cannon and Sniper): art3d/frost-towers/renders/mortar/prod/mortar-tiers.png
  2. 8-heading T3 Step-2 throw check strip (0..315 step 45):
     art3d/frost-towers/renders/mortar/prod/t3-throw-8headings.png
  3. 2.5 s loop per tier at heading 330 (1x game size + 2x enlarged side-by-side on snow):
     art3d/frost-towers/renders/mortar/prod/t{1,2,3}-fire-cycle-h330.mp4
"""
import argparse
import colorsys
import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parents[1]
ASSETS = REPO / "server/public/assets/buildings"
YARDBG = REPO / "server/public/assets/yardbg"
PROD = ROOT / "renders/mortar/prod"


def get_font(size):
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


FONT_HUGE = get_font(40)
FONT_TITLE = get_font(24)
FONT_MED = get_font(18)
FONT_SM = get_font(15)


def load_rgba(p):
    return Image.open(p).convert("RGBA")


def crop_tight(im, pad=4):
    bb = im.getbbox()
    if not bb:
        return im
    return im.crop((max(0, bb[0] - pad), max(0, bb[1] - pad),
                    min(im.width, bb[2] + pad), min(im.height, bb[3] + pad)))


def scale_img(im, factor):
    return im.resize((max(1, int(round(im.width * factor))),
                      max(1, int(round(im.height * factor)))), Image.LANCZOS)


def tile_bg(kind, w, h):
    if kind == "snow":
        tile = load_rgba(YARDBG / "snow/layer1@2x.webp")
    else:
        tile = load_rgba(YARDBG / "grass/2174_isograss1_isograss1.png")
    bg = Image.new("RGBA", (w, h), (142, 160, 183, 255))
    for y in range(0, h, tile.height):
        for x in range(0, w, tile.width):
            bg.paste(tile, (x, y))
    return bg


def draw_text(draw, x, y, text, font, fill=(255, 255, 255, 255), stroke=3, center_w=None):
    if center_w is not None:
        tw = draw.textlength(text, font=font)
        x = x + (center_w - tw) / 2.0
    draw.text((x, y), text, font=font, fill=fill, stroke_width=stroke, stroke_fill=(14, 18, 26, 255))


def calc_sat_stats(im):
    """Return (overall_mean_sat_pct, warm_wood_mean_sat_pct) for opaque pixels."""
    overall, wood = [], []
    for r, g, b, a in im.convert("RGBA").get_flattened_data():
        if a < 180:
            continue
        mx = max(r, g, b)
        if mx < 25:
            continue
        h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        s_pct = s * 100.0
        overall.append(s_pct)
        # Warm wood hue band: ~5..48 deg, dark-to-medium brown/tan value (excludes pale snow/bone)
        h_deg = h * 360.0
        if 5.0 <= h_deg <= 48.0 and 0.14 <= v <= 0.72 and s >= 0.12:
            wood.append(s_pct)
    return (
        round(sum(overall) / len(overall), 1) if overall else 0.0,
        round(sum(wood) / len(wood), 1) if wood else 0.0,
    )


def make_tier_sheet():
    m1 = load_rgba(PROD / "t1-cocked-4x.png")
    m2 = load_rgba(PROD / "t2-cocked-4x.png")
    m3 = load_rgba(PROD / "t3-cocked-4x.png")

    can1 = load_rgba(ASSETS / "cannontower/top.t1@2x.webp")
    can3 = load_rgba(ASSETS / "cannontower/top.t3@2x.webp")
    snp1 = load_rgba(ASSETS / "snipertower/top.t1@2x.webp")

    # Compare saturation vs Round 1 full-4x renders!
    stats = {}
    for t, im in [(1, m1), (2, m2), (3, m3)]:
        ov, wd = calc_sat_stats(im)
        r1_p = ROOT / f"renders/mortar/t{t}-full-4x.png"
        r1_ov, r1_wd = calc_sat_stats(load_rgba(r1_p)) if r1_p.exists() else (0.0, 0.0)
        stats[f"t{t}"] = {
            "prod_overall_sat": ov, "r1_overall_sat": r1_ov, "delta_overall": round(ov - r1_ov, 1),
            "prod_wood_sat": wd, "r1_wood_sat": r1_wd, "delta_wood": round(wd - r1_wd, 1),
        }
    (PROD / "timber_saturation.json").write_text(json.dumps(stats, indent=2))
    print("Timber saturation comparison (Prod R4 vs R1):", json.dumps(stats, indent=2))

    # Row 1: Full 4x size (PPU = 150 px/BU; real @2x sprites scaled 2.0x -> exact 4x!)
    entries_4x = [
        ("Mortar T1 (Cocked)", crop_tight(m1, 4)),
        ("Mortar T2 (Cocked)", crop_tight(m2, 4)),
        ("Mortar T3 (Cocked)", crop_tight(m3, 4)),
        ("Cannon T1 (real)", crop_tight(scale_img(can1, 2.0), 4)),
        ("Cannon T3 (real)", crop_tight(scale_img(can3, 2.0), 4)),
        ("Sniper T1 (real)", crop_tight(scale_img(snp1, 2.0), 4)),
    ]
    # Row 2 & 3: Exact 1x in-game size on Snow & Grass (4x * 0.25, @2x * 0.50)
    entries_1x = [
        ("Mortar T1", crop_tight(scale_img(m1, 0.25), 2)),
        ("Mortar T2", crop_tight(scale_img(m2, 0.25), 2)),
        ("Mortar T3", crop_tight(scale_img(m3, 0.25), 2)),
        ("Cannon T1", crop_tight(scale_img(can1, 0.50), 2)),
        ("Cannon T3", crop_tight(scale_img(can3, 0.50), 2)),
        ("Sniper T1", crop_tight(scale_img(snp1, 0.50), 2)),
    ]

    pad = 24
    hdr_h = 52
    row1_h = max(im.height for _, im in entries_4x) + 46
    col_ws = [max(im.width + 28, 220) for _, im in entries_4x]
    W = sum(col_ws) + pad * 2
    sub_h = 34
    ig_panel_h = max(im.height for _, im in entries_1x) + 64
    H = hdr_h + row1_h + sub_h + ig_panel_h + pad

    canvas = Image.new("RGBA", (W, H), (28, 34, 44, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, hdr_h), fill=(16, 20, 28, 255))
    draw_text(draw, 18, 12,
              "Snowball Mortar Production Tiers 1 / 2 / 3 (Loaded & Cocked, Warmer Timber) Beside Real Cannon & Sniper",
              FONT_TITLE, stroke=2)

    # Top row (full 4x size on studio slate)
    base_y = hdr_h + row1_h - 34
    draw.line([(pad, base_y), (W - pad, base_y)], fill=(120, 140, 165, 160), width=1)
    x = pad
    for (lab, im), cw in zip(entries_4x, col_ws):
        canvas.alpha_composite(im, (x + (cw - im.width) // 2, base_y - im.height))
        draw_text(draw, x, base_y + 8, lab, FONT_SM, stroke=2, center_w=cw)
        x += cw

    # Bottom row: two side-by-side 1x in-game size strips (left = Frostmaw Snow, right = Grass)
    y_sub = hdr_h + row1_h
    draw.rectangle((0, y_sub, W, y_sub + sub_h), fill=(20, 25, 34, 255))
    half_w = (W - pad * 3) // 2
    draw_text(draw, pad, y_sub + 7, "1x In-Game Size on Frostmaw Snow", FONT_MED, stroke=2, center_w=half_w)
    draw_text(draw, pad * 2 + half_w, y_sub + 7, "1x In-Game Size on Classic Grass", FONT_MED, stroke=2, center_w=half_w)

    y_ig = y_sub + sub_h
    for panel_idx, (px0, bg_kind) in enumerate([(pad, "snow"), (pad * 2 + half_w, "grass")]):
        panel = tile_bg(bg_kind, half_w, ig_panel_h)
        canvas.paste(panel, (px0, y_ig))
        draw.rectangle((px0, y_ig, px0 + half_w, y_ig + ig_panel_h), outline=(42, 52, 66, 255), width=2)
        slot_w = half_w // len(entries_1x)
        ig_base = y_ig + ig_panel_h - 30
        for i, (lab, im) in enumerate(entries_1x):
            sx = px0 + i * slot_w
            canvas.alpha_composite(im, (sx + (slot_w - im.width) // 2, ig_base - im.height))
            draw_text(draw, sx, ig_base + 6, lab, FONT_SM, stroke=2, center_w=slot_w)

    out_path = PROD / "mortar-tiers.png"
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"Saved tier sheet {out_path} ({W}x{H})")


def make_throw8_strip():
    hdir = PROD / "t3-throw8"
    headings = [
        (0, "0° (Down-Right)"),
        (45, "45° (Toward Viewer)"),
        (90, "90° (Down-Left)"),
        (135, "135° (Screen Left)"),
        (180, "180° (Up-Left)"),
        (225, "225° (Away)"),
        (270, "270° (Up-Right)"),
        (315, "315° (Screen Right)"),
    ]
    cell_w, cell_h = 360, 386  # exact 540:580 aspect ratio
    pad = 14
    hdr_h = 52
    ftr_h = 34
    W = 4 * cell_w + 5 * pad
    H = hdr_h + 2 * (cell_h + ftr_h + pad) + pad

    canvas = Image.new("RGBA", (W, H), (22, 26, 34, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, hdr_h), fill=(16, 20, 28, 255))
    draw_text(draw, 18, 12,
              "Snowball Mortar T3 Production — Step 2 Throw at 8 Headings (Ball Leaving Toward Aim Direction)",
              FONT_TITLE, stroke=2)

    snow_cell = tile_bg("snow", cell_w, cell_h)
    for idx, (h, label) in enumerate(headings):
        row = idx // 4
        col = idx % 4
        im = load_rgba(hdir / f"step2-h{h:03d}.png")
        x = pad + col * (cell_w + pad)
        y = hdr_h + pad + row * (cell_h + ftr_h + pad)
        cell = snow_cell.copy()
        cell.alpha_composite(im.resize((cell_w, cell_h), Image.LANCZOS), (0, 0))
        canvas.paste(cell, (x, y))
        draw.rectangle((x, y, x + cell_w, y + cell_h), outline=(36, 46, 60, 255), width=2)
        draw_text(draw, x + 12, y + cell_h - 52, f"{h}°", FONT_HUGE, fill=(255, 240, 140, 255), stroke=4)
        draw_text(draw, x, y + cell_h + 6, label, FONT_MED, stroke=2, center_w=cell_w)

    out_path = PROD / "t3-throw-8headings.png"
    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"Saved 8-heading throw check strip {out_path} ({W}x{H})")


def make_h330_mp4(tier, fps=24):
    fdir = PROD / f"t{tier}-h330-frames"
    frames = sorted(fdir.glob("frame_*.png"))
    if len(frames) < 60:
        print(f"SKIP h330 MP4 for T{tier}: only {len(frames)} frames")
        return

    left_w, right_w = 220, 300
    panel_h = 290
    pad = 12
    hdr_h = 40
    ftr_h = 30
    W = ((left_w + right_w + 3 * pad) // 2) * 2
    H = ((hdr_h + panel_h + ftr_h) // 2) * 2

    base_bg = Image.new("RGBA", (W, H), (22, 26, 34, 255))
    lx, ly = pad, hdr_h
    rx, ry = pad * 2 + left_w, hdr_h
    base_bg.paste(tile_bg("snow", left_w, panel_h), (lx, ly))
    base_bg.paste(tile_bg("snow", right_w, panel_h), (rx, ry))
    d0 = ImageDraw.Draw(base_bg)
    d0.rectangle((0, 0, W, hdr_h), fill=(16, 20, 28, 255))
    draw_text(d0, 12, 9, f"Snowball Mortar T{tier} (Flash-Freeze) — 330°", FONT_MED, stroke=2)
    draw_text(d0, lx, ly + panel_h + 6, "1x In-Game Size", FONT_SM, stroke=2, center_w=left_w)
    draw_text(d0, rx, ry + panel_h + 6, "2x Enlarged", FONT_SM, stroke=2, center_w=right_w)

    tmp_dir = fdir / "_mp4tmp"
    tmp_dir.mkdir(exist_ok=True)
    for i, fp in enumerate(frames):
        im4 = load_rgba(fp)
        im1 = im4.resize((120, 130), Image.LANCZOS)
        im2 = im4.resize((240, 260), Image.LANCZOS)
        comp = base_bg.copy()
        comp.alpha_composite(im1, (lx + (left_w - im1.width) // 2, ly + panel_h - 30 - im1.height))
        comp.alpha_composite(im2, (rx + (right_w - im2.width) // 2, ry + panel_h - 14 - im2.height))
        comp.convert("RGB").save(tmp_dir / f"c_{i:04d}.png")

    out_mp4 = PROD / f"t{tier}-fire-cycle-h330.mp4"
    subprocess.run([
        "ffmpeg", "-y", "-framerate", str(fps),
        "-i", str(tmp_dir / "c_%04d.png"),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-movflags", "+faststart",
        str(out_mp4),
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for p in tmp_dir.glob("c_*.png"):
        p.unlink()
    tmp_dir.rmdir()
    print(f"Encoded {out_mp4} ({len(frames)} frames @ {fps} fps = {len(frames)/fps:.2f}s, {W}x{H})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiers-sheet", action="store_true")
    ap.add_argument("--throw8", action="store_true")
    ap.add_argument("--mp4s", default="")
    args = ap.parse_args()

    if args.tiers_sheet:
        make_tier_sheet()
    if args.throw8:
        make_throw8_strip()
    if args.mp4s:
        for t in [int(x) for x in args.mp4s.split(",")]:
            make_h330_mp4(t)


if __name__ == "__main__":
    main()
