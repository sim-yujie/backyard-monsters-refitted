"""make_sheets.py : Generate all Frostmaw Round-1 review sheets, loop_diff checks,
and ffmpeg MP4 videos (turntables + idle loops).

Usage:
  python3 make_sheets.py [--item spire|beacon|hush|all] [--videos] [--loop-diff]

Outputs in art3d/frost-towers/review/:
  <item>-tiers.png        : tiers 1/2/3 side by side at game camera, same scale, beside real Cannon & Sniper
  <item>-vs-concept.png   : each tier beside its concept painting (inputs/), both >= 400 px tall
  <item>-ingame-size.png  : each tier at in-game size (1x and 3x) beside real Cannon, Sniper & Tesla on grass & snow
  <item>-turntable.mp4    : smooth 360-deg turntable of tier-3 model (from renders/<item>/turntable-t3/)
  <item>-t3-idle.mp4      : 2.4s looping idle glow video (>= 2x game size, from renders/<item>/idle-t3/)
  <item>-t3-loopdiff.png  : art-check loop_diff visualization proving only glowing crystals/runes change
"""
import argparse
import colorsys
import json
import math
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
FROST_DIR = HERE.parent
REPO_ROOT = FROST_DIR.parent.parent
INPUTS = FROST_DIR / "inputs"
RENDERS = FROST_DIR / "renders"
REVIEW = FROST_DIR / "review"

BUILDINGS = REPO_ROOT / "server/public/assets/buildings"
YARDBG = REPO_ROOT / "server/public/assets/yardbg"

ITEMS = {
    "spire":  dict(title="Frost Spire (Glacier Obelisk)", concept="spire-a"),
    "beacon": dict(title="Aurora Beacon (Aurora Prism)",  concept="beacon-a"),
    "hush":   dict(title="Hush Totem (Hollow Effigy)",    concept="hush-c"),
}


def get_font(size=22):
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def crop_alpha(im, pad=2):
    im = im.convert("RGBA")
    bbox = im.getbbox()
    if not bbox:
        return im
    x0 = max(0, bbox[0] - pad)
    y0 = max(0, bbox[1] - pad)
    x1 = min(im.width, bbox[2] + pad)
    y1 = min(im.height, bbox[3] + pad)
    return im.crop((x0, y0, x1, y1))


def load_render_at_scale(path, scale_from_4x=1.0):
    """Load a 4x render (PPU=150) and resize to target scale (0.5 = @2x, 0.25 = @1x)."""
    im = Image.open(path).convert("RGBA")
    if abs(scale_from_4x - 1.0) > 1e-4:
        nw = max(1, round(im.width * scale_from_4x))
        nh = max(1, round(im.height * scale_from_4x))
        im = im.resize((nw, nh), Image.LANCZOS)
    return im


def load_real_tower(folder, tier, scale_from_2x=1.0):
    """Load a real game tower top.t<tier>@2x.webp and resize by scale_from_2x (2.0 -> 4x, 1.0 -> @2x, 0.5 -> 1x)."""
    p = BUILDINGS / folder / f"top.t{tier}@2x.webp"
    im = crop_alpha(Image.open(p), pad=0)
    if abs(scale_from_2x - 1.0) > 1e-4:
        nw = max(1, round(im.width * scale_from_2x))
        nh = max(1, round(im.height * scale_from_2x))
        im = im.resize((nw, nh), Image.LANCZOS)
    return im


def tile_bg(bg_path, w, h, scale=1.0):
    t = Image.open(bg_path).convert("RGBA")
    if abs(scale - 1.0) > 1e-4:
        t = t.resize((max(1, round(t.width * scale)), max(1, round(t.height * scale))), Image.LANCZOS)
    out = Image.new("RGBA", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            out.paste(t, (x, y))
    return out


def draw_label(draw, x, y, text, font, fill=(255, 255, 255, 255), center_w=None):
    if center_w is not None:
        tw = draw.textlength(text, font=font)
        x = x + (center_w - tw) / 2
    draw.text((x, y), text, fill=fill, font=font, stroke_width=2, stroke_fill=(16, 20, 26, 255))


def measure_image(path):
    """Return @2x content bbox (w, h), @1x content bbox, and HSV saturation stats."""
    im4 = Image.open(path).convert("RGBA")
    im2 = im4.resize((im4.width // 2, im4.height // 2), Image.LANCZOS)
    b2 = im2.getbbox()
    w2 = (b2[2] - b2[0]) if b2 else 0
    h2 = (b2[3] - b2[1]) if b2 else 0
    sats, vals = [], []
    for r, g, b, a in im2.getdata():
        if a > 30:
            _, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            sats.append(s)
            vals.append(v)
    sats.sort()
    mean_s = (sum(sats) / len(sats) * 100.0) if sats else 0.0
    p90_s = (sats[int(len(sats) * 0.90)] * 100.0) if sats else 0.0
    mean_v = (sum(vals) / len(vals) * 100.0) if vals else 0.0
    return dict(w_2x=w2, h_2x=h2, w_1x=round(w2 / 2, 1), h_1x=round(h2 / 2, 1),
                sat_mean=round(mean_s, 1), sat_p90=round(p90_s, 1), val_mean=round(mean_v, 1))


def make_tiers_sheet(item):
    """review/<item>-tiers.png: T1, T2, T3 side by side at game camera (4x scale), beside Cannon T3 & Sniper T3."""
    REVIEW.mkdir(parents=True, exist_ok=True)
    info = ITEMS[item]
    # All at 4x scale (our renders are 4x natively; real @2x webps scaled 2x -> 4x!)
    entries = []
    for t in (1, 2, 3):
        im = crop_alpha(load_render_at_scale(RENDERS / item / f"{item}-t{t}.png", 1.0), pad=4)
        m = measure_image(RENDERS / item / f"{item}-t{t}.png")
        entries.append((f"Tier {t}\n({m['w_1x']:.0f}x{m['h_1x']:.0f} @1x)", im))
    can1 = load_real_tower("cannontower", 1, 2.0)
    can3 = load_real_tower("cannontower", 3, 2.0)
    sni3 = load_real_tower("snipertower", 3, 2.0)
    entries.append(("Real Cannon T1\n(66x72 @1x)", can1))
    entries.append(("Real Cannon T3\n(66x98 @1x)", can3))
    entries.append(("Real Sniper T3\n(80x161 @1x)", sni3))

    pad_x, pad_y, top_bar, bot_bar = 28, 24, 68, 56
    cell_w = max(im.width for _, im in entries) + 2 * pad_x
    max_h = max(im.height for _, im in entries)
    W = cell_w * len(entries)
    H = top_bar + max_h + bot_bar + pad_y

    sheet = Image.new("RGBA", (W, H), (46, 54, 64, 255))
    d = ImageDraw.Draw(sheet)
    # Subtle ground baseline line
    base_y = top_bar + max_h
    d.line([(16, base_y), (W - 16, base_y)], fill=(110, 125, 145, 255), width=2)
    f_title = get_font(28)
    f_lbl = get_font(18)
    draw_label(d, 0, 14, f"{info['title']} — Tiers 1 / 2 / 3 vs Real Towers (Same 4x Game Scale, EL=30°)", f_title, center_w=W)

    for i, (lbl, im) in enumerate(entries):
        cx = i * cell_w
        if i == 3:
            # Divider between Frostmaw tiers and real towers
            d.line([(cx, top_bar - 10), (cx, H - 12)], fill=(130, 150, 175, 180), width=2)
        sheet.alpha_composite(im, (cx + (cell_w - im.width) // 2, base_y - im.height))
        lines = lbl.split("\n")
        for li, line in enumerate(lines):
            draw_label(d, cx, base_y + 10 + li * 22, line, f_lbl, center_w=cell_w)

    out = REVIEW / f"{item}-tiers.png"
    sheet.convert("RGB").save(out, optimize=True)
    print("WROTE", out, sheet.size)


def make_vs_concept_sheet(item):
    """review/<item>-vs-concept.png: each tier beside its concept painting, both enlarged (>= 440 px tall)."""
    REVIEW.mkdir(parents=True, exist_ok=True)
    info = ITEMS[item]
    target_h = 460
    rows = []
    for t in (1, 2, 3):
        c_im = crop_alpha(Image.open(INPUTS / f"{info['concept']}-t{t}.png"), pad=2)
        r_im = crop_alpha(Image.open(RENDERS / item / f"{item}-t{t}.png"), pad=2)
        c_sc = target_h / c_im.height
        r_sc = target_h / r_im.height
        c_big = c_im.resize((round(c_im.width * c_sc), target_h), Image.LANCZOS)
        r_big = r_im.resize((round(r_im.width * r_sc), target_h), Image.LANCZOS)
        rows.append((t, c_big, r_big))

    pad = 24
    col_w = max(max(c.width, r.width) for _, c, r in rows) + 2 * pad
    top_bar = 64
    row_h = target_h + 62
    W = col_w * 2
    H = top_bar + row_h * 3 + pad

    sheet = Image.new("RGBA", (W, H), (52, 58, 68, 255))
    d = ImageDraw.Draw(sheet)
    f_title = get_font(20)
    f_lbl = get_font(18)
    draw_label(d, 0, 16, f"{info['title']} — Concept vs 3D (EL=30°)", f_title, center_w=W)

    for idx, (t, c_big, r_big) in enumerate(rows):
        y0 = top_bar + idx * row_h
        d.line([(16, y0), (W - 16, y0)], fill=(90, 100, 114, 255), width=1)
        draw_label(d, 0, y0 + 8, f"Tier {t} Concept ({info['concept']}-t{t})", f_lbl, center_w=col_w)
        draw_label(d, col_w, y0 + 8, f"Tier {t} 3D Model (EL=30°)", f_lbl, center_w=col_w)
        yb = y0 + row_h - 10
        sheet.alpha_composite(c_big, ((col_w - c_big.width) // 2, yb - c_big.height))
        sheet.alpha_composite(r_big, (col_w + (col_w - r_big.width) // 2, yb - r_big.height))

    out = REVIEW / f"{item}-vs-concept.png"
    sheet.convert("RGB").save(out, optimize=True)
    print("WROTE", out, sheet.size)


def make_ingame_size_sheet(item):
    """review/<item>-ingame-size.png: T1/T2/T3 at 1x and 3x beside real Cannon, Sniper & Tesla on grass and on snow."""
    REVIEW.mkdir(parents=True, exist_ok=True)
    info = ITEMS[item]
    grass_p = YARDBG / "grass/2174_isograss1_isograss1.png"
    snow_p = YARDBG / "snow/layer1@2x.webp"

    def make_strip(bg_path, bg_scale, zoom, title_str):
        # zoom=1 -> 1x game px (0.25 of 4x render, 0.5 of @2x real tower)
        # zoom=3 -> 3x game px (nearest-neighbor upscale of 1x so pixels stay honest!)
        towers = []
        for t in (1, 2, 3):
            im1 = crop_alpha(load_render_at_scale(RENDERS / item / f"{item}-t{t}.png", 0.25), pad=1)
            towers.append((f"T{t}", im1))
        towers.append(("Cannon", load_real_tower("cannontower", 3, 0.5)))
        towers.append(("Sniper", load_real_tower("snipertower", 3, 0.5)))
        towers.append(("Tesla",  load_real_tower("lightningtower", 3, 0.5)))

        scaled = []
        for lbl, im1 in towers:
            if zoom == 1:
                scaled.append((lbl, im1))
            else:
                scaled.append((lbl, im1.resize((im1.width * zoom, im1.height * zoom), Image.NEAREST)))

        pad_x = 18 * (2 if zoom > 1 else 1)
        cell_w = max(im.width for _, im in scaled) + pad_x
        max_h = max(im.height for _, im in scaled)
        bar_top = 34 if zoom == 1 else 44
        bar_bot = 26 if zoom == 1 else 36
        W = max(cell_w * len(scaled) + 32, 760)
        H = bar_top + max_h + bar_bot + 16
        strip = tile_bg(bg_path, W, H, scale=bg_scale * (zoom if zoom > 1 else 1) * 0.5)
        d = ImageDraw.Draw(strip)
        f_t = get_font(18 if zoom == 1 else 22)
        f_l = get_font(13 if zoom == 1 else 18)
        draw_label(d, 14, 8, title_str, f_t)
        start_x = (W - cell_w * len(scaled)) // 2
        base_y = bar_top + max_h + 6
        for i, (lbl, im) in enumerate(scaled):
            cx = start_x + i * cell_w
            # Subtle soft elliptical ground shadow under each tower for realistic game read
            sh = Image.new("RGBA", strip.size, (0, 0, 0, 0))
            sd = ImageDraw.Draw(sh)
            sw = int(im.width * 0.72)
            sh_h = max(6, int(sw * 0.42))
            sx = cx + (cell_w - sw) // 2
            sy = base_y - int(sh_h * 0.65)
            sd.ellipse([sx, sy, sx + sw, sy + sh_h], fill=(10, 14, 22, 95))
            strip = Image.alpha_composite(strip, sh)
            strip.alpha_composite(im, (cx + (cell_w - im.width) // 2, base_y - im.height))
            d = ImageDraw.Draw(strip)
            draw_label(d, cx, base_y + 4, lbl, f_l, center_w=cell_w)
        return strip

    s1_g = make_strip(grass_p, 1.0, 1, f"{info['title']} — 1x In-Game Size on Grass")
    s1_s = make_strip(snow_p,  0.5, 1, f"{info['title']} — 1x In-Game Size on Snow")
    s3_g = make_strip(grass_p, 1.0, 3, f"{info['title']} — 3x Enlarged (Hard Pixels) on Grass")
    s3_s = make_strip(snow_p,  0.5, 3, f"{info['title']} — 3x Enlarged (Hard Pixels) on Snow")

    strips = [s1_g, s1_s, s3_g, s3_s]
    W = max(s.width for s in strips)
    gap = 12
    H = sum(s.height for s in strips) + gap * (len(strips) + 1)
    out_im = Image.new("RGBA", (W, H), (24, 28, 34, 255))
    y = gap
    for s in strips:
        out_im.paste(s, ((W - s.width) // 2, y))
        y += s.height + gap

    out = REVIEW / f"{item}-ingame-size.png"
    out_im.convert("RGB").save(out, optimize=True)
    print("WROTE", out, out_im.size)


def make_loop_diff(item, tolerance=4):
    """art-check loop_diff check: highlight every pixel that changes across idle frames in red."""
    idle_dir = RENDERS / item / "idle-t3"
    frames = sorted(idle_dir.glob("f*.png"))
    if len(frames) < 2:
        print(f"SKIP loop_diff for {item} (no idle frames)")
        return None
    imgs = [Image.open(f).convert("RGBA") for f in frames]
    w, h = imgs[0].size
    base_px = list(imgs[0].getdata())
    max_diff = [0] * (w * h)
    for im in imgs[1:]:
        px = list(im.getdata())
        for i in range(w * h):
            d = max(abs(px[i][0] - base_px[i][0]),
                    abs(px[i][1] - base_px[i][1]),
                    abs(px[i][2] - base_px[i][2]),
                    abs(px[i][3] - base_px[i][3]))
            if d > max_diff[i]:
                max_diff[i] = d

    changed = 0
    xs, ys = [], []
    out_px = []
    for i, d in enumerate(max_diff):
        r, g, b, a = base_px[i]
        if d > tolerance:
            changed += 1
            xs.append(i % w)
            ys.append(i // w)
            out_px.append((255, 40, 40, 255))
        else:
            # Darken background slightly so changing pixels pop
            if a < 10:
                out_px.append((38, 44, 52, 255))
            else:
                out_px.append((r, g, b, 255))
    out = Image.new("RGBA", (w, h))
    out.putdata(out_px)
    box = [min(xs), min(ys), max(xs), max(ys)] if xs else None
    out_p = REVIEW / f"{item}-t3-loopdiff.png"
    out.convert("RGB").save(out_p, optimize=True)
    res = dict(item=item, frames=len(frames), tolerance=tolerance, changed_pixels=changed, changed_bbox=box)
    print("LOOP_DIFF", json.dumps(res))
    return res


def encode_mp4(frames_pattern, out_mp4, fps=12, bg_hex="2c3440"):
    """Composite transparent PNG frames over clean studio slate background and encode H.264 MP4."""
    out_mp4 = Path(out_mp4)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg", "-y", "-framerate", str(fps),
        "-i", str(frames_pattern),
        "-filter_complex",
        f"color=c=#{bg_hex}:s=16x16[bg];[bg][0:v]scale2ref[bg2][fg];[bg2][fg]overlay=shortest=1,format=yuv420p",
        "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("WROTE", out_mp4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--item", default="all", choices=["spire", "beacon", "hush", "all"])
    ap.add_argument("--videos", action="store_true")
    ap.add_argument("--loop-diff", action="store_true")
    a = ap.parse_args()

    items = list(ITEMS.keys()) if a.item == "all" else [a.item]
    metrics = {}
    for it in items:
        make_tiers_sheet(it)
        make_vs_concept_sheet(it)
        make_ingame_size_sheet(it)
        metrics[it] = {}
        for t in (1, 2, 3):
            metrics[it][f"t{t}"] = measure_image(RENDERS / it / f"{it}-t{t}.png")
        if a.videos:
            tt_dir = RENDERS / it / "turntable-t3"
            if (tt_dir / "f000.png").exists():
                encode_mp4(tt_dir / "f%03d.png", REVIEW / f"{it}-turntable.mp4", fps=12, bg_hex="323b48")
            id_dir = RENDERS / it / "idle-t3"
            if (id_dir / "f000.png").exists():
                encode_mp4(id_dir / "f%03d.png", REVIEW / f"{it}-t3-idle.mp4", fps=10, bg_hex="2a323e")
        if a.loop_diff:
            metrics[it]["loop_diff"] = make_loop_diff(it, tolerance=4)

    (REVIEW / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print("METRICS", json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
