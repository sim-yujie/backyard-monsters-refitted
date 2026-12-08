#!/usr/bin/env python3
"""make_review.py — Assemble all review sheets, loop_diff checks, joint crops, and MP4 films
for Frostmaw defences Round 1 (Snowball Mortar, Rime Wall, Ice Spike Trap).

Runs with standard system python3 + PIL + ffmpeg (no GPU lock required).
All sprites are scaled consistently from their 4x renders (PPU = 150 px/BU) against the
real game @2x sprites (75 px/BU) so 1x, 2x, 3x, and 4x comparisons are 100% scale-accurate.
"""
import json
import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parents[1]
ASSETS = REPO / "server/public/assets/buildings"
YARDBG = REPO / "server/public/assets/yardbg"
INPUTS = ROOT / "inputs"
RENDERS = ROOT / "renders"
REVIEW = ROOT / "review"
REVIEW.mkdir(parents=True, exist_ok=True)


def get_font(size=20):
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


FONT_L = get_font(24)
FONT_M = get_font(18)
FONT_S = get_font(14)


def load_rgba(path):
    return Image.open(path).convert("RGBA")


def crop_tight(im, pad=4):
    bb = im.getbbox()
    if not bb:
        return im
    x0 = max(0, bb[0] - pad)
    y0 = max(0, bb[1] - pad)
    x1 = min(im.width, bb[2] + pad)
    y1 = min(im.height, bb[3] + pad)
    return im.crop((x0, y0, x1, y1))


def scale_img(im, factor, crisp=False):
    nw = max(1, int(round(im.width * factor)))
    nh = max(1, int(round(im.height * factor)))
    return im.resize((nw, nh), Image.NEAREST if crisp else Image.LANCZOS)


def fit_height(im, target_h):
    s = target_h / max(1, im.height)
    return scale_img(im, s)


def tile_bg(kind, w, h):
    """Build a realistic tiled grass or snow background from the actual game yardbg textures."""
    bg = Image.new("RGBA", (w, h), (40, 44, 52, 255))
    if kind == "grass":
        tile = load_rgba(YARDBG / "grass/2174_isograss1_isograss1.png")
    elif kind == "snow":
        # layer1@2x.webp is 800x400 at @2x; use at 1:1 for 2x/3x or half for 1x
        tile = load_rgba(YARDBG / "snow/layer1@2x.webp")
    else:
        return bg
    for y in range(0, h, tile.height):
        for x in range(0, w, tile.width):
            bg.paste(tile, (x, y))
    return bg


def draw_label(draw, x, y, text, font=FONT_M, fill=(240, 245, 255, 255), center_w=None):
    if center_w is not None:
        tw = draw.textlength(text, font=font)
        x = x + (center_w - tw) / 2.0
    draw.text((x, y), text, font=font, fill=fill, stroke_width=2, stroke_fill=(12, 16, 22, 255))


def calc_mean_hsv_sat(im):
    """Compute average HSV saturation (%) of opaque non-neutral-white/black pixels for reporting."""
    px = list(im.convert("RGBA").getdata())
    sats = []
    for r, g, b, a in px:
        if a < 180:
            continue
        mx = max(r, g, b)
        mn = min(r, g, b)
        if mx < 25:
            continue
        sat = (mx - mn) / float(mx)
        sats.append(sat * 100.0)
    return (sum(sats) / len(sats)) if sats else 0.0


# ======================================================================================
# 1. TIERS / STATES COMPARISON SHEETS (4x scale beside real Cannon, Sniper, Walls, Traps)
# ======================================================================================
def build_tiers_sheet(title, entries, out_path, bg_kind="dark", draw_marks_x=None):
    """entries: list of (label, im_at_4x_scale). Bottom-aligned on one shared baseline."""
    pad = 24
    header_h = 46
    footer_h = 54
    cropped = [(lab, crop_tight(im, pad=4)) for lab, im in entries]
    max_h = max(im.height for _, im in cropped)
    col_ws = [max(im.width + 28, 150) for _, im in cropped]
    W = max(sum(col_ws) + pad * 2, int(len(title) * 14.5) + 48)
    H = header_h + max_h + footer_h + pad

    if bg_kind == "snow":
        canvas = tile_bg("snow", W, H)
    elif bg_kind == "grass":
        canvas = tile_bg("grass", W, H)
    else:
        canvas = Image.new("RGBA", (W, H), (36, 42, 52, 255))

    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, header_h), fill=(20, 24, 32, 245))
    draw_label(draw, 18, 10, title, font=FONT_L)

    base_y = header_h + max_h + 10
    draw.line([(pad, base_y), (W - pad, base_y)], fill=(120, 140, 165, 160), width=1)

    x = pad
    for (lab, im), cw in zip(cropped, col_ws):
        px = x + (cw - im.width) // 2
        py = base_y - im.height
        canvas.alpha_composite(im, (px, py))
        draw_label(draw, x, base_y + 10, lab, font=FONT_S, center_w=cw)
        x += cw

    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"Saved {out_path} ({W}x{H})")


# ======================================================================================
# 2. VS-CONCEPT SHEETS (both enlarged >= 420 px tall, side-by-side)
# ======================================================================================
def build_vs_concept_sheet(title, pairs, out_path, row_h=440):
    """pairs: list of (label, concept_img, render_img)."""
    pad = 24
    header_h = 48
    label_h = 34
    rows = []
    for lab, c_im, r_im in pairs:
        cc = fit_height(crop_tight(c_im, 2), row_h)
        rr = fit_height(crop_tight(r_im, 2), row_h)
        rows.append((lab, cc, rr))

    col_w = max(max(max(c.width, r.width) for _, c, r in rows) + 32, 540)
    W = col_w * 2 + pad * 3
    H = header_h + len(rows) * (row_h + label_h + pad) + pad

    canvas = Image.new("RGBA", (W, H), (34, 40, 50, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, header_h), fill=(18, 22, 30, 255))
    draw_label(draw, 18, 11, title, font=FONT_L)

    y = header_h + pad // 2
    for lab, cc, rr in rows:
        draw.rectangle((pad, y, W - pad, y + label_h - 4), fill=(24, 30, 40, 230))
        draw_label(draw, pad + 10, y + 6, f"{lab} — Concept", font=FONT_S)
        draw_label(draw, pad * 2 + col_w + 10, y + 6, f"{lab} — 3D Render (EL=30°, no outline)", font=FONT_S)
        y_img = y + label_h
        # Subtle card backdrop
        draw.rectangle((pad, y_img, pad + col_w, y_img + row_h), fill=(46, 54, 66, 255))
        draw.rectangle((pad * 2 + col_w, y_img, pad * 2 + col_w * 2, y_img + row_h), fill=(46, 54, 66, 255))
        canvas.alpha_composite(cc, (pad + (col_w - cc.width) // 2, y_img + row_h - cc.height))
        canvas.alpha_composite(rr, (pad * 2 + col_w + (col_w - rr.width) // 2, y_img + row_h - rr.height))
        y += row_h + label_h + pad

    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"Saved {out_path} ({W}x{H})")


# ======================================================================================
# 3. IN-GAME SIZE SHEETS (1x and 3x on GRASS and on SNOW beside real towers/walls/traps)
# ======================================================================================
def build_ingame_sheet(title, items_at_1x, out_path):
    """items_at_1x: list of (label, im_at_1x_game_px).
    Draws 4 horizontal strips: 1x on Grass, 1x on Snow, 3x on Grass, 3x on Snow."""
    pad = 22
    header_h = 46
    sec_h = 30
    cropped_1x = [(lab, crop_tight(im, 1)) for lab, im in items_at_1x]
    cropped_3x = [(lab, scale_img(im, 3.0, crisp=True)) for lab, im in cropped_1x]

    max_h1 = max(im.height for _, im in cropped_1x)
    max_h3 = max(im.height for _, im in cropped_3x)
    col_w3 = [max(im.width + 26, 130) for _, im in cropped_3x]
    W = max(sum(col_w3) + pad * 2, 900)

    row1_h = max(max_h1 + 54, 130)
    row3_h = max_h3 + 58
    H = header_h + 2 * (sec_h + row1_h) + 2 * (sec_h + row3_h) + pad

    canvas = Image.new("RGBA", (W, H), (22, 26, 34, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, header_h), fill=(16, 20, 28, 255))
    draw_label(draw, 18, 10, title, font=FONT_L)

    y = header_h
    sections = [
        ("1x In-Game Size on Grass (real game pixels)", "grass", cropped_1x, row1_h),
        ("1x In-Game Size on Snow (Frostmaw yard)", "snow", cropped_1x, row1_h),
        ("3x Enlarged (hard pixels) on Grass", "grass", cropped_3x, row3_h),
        ("3x Enlarged (hard pixels) on Snow (Frostmaw yard)", "snow", cropped_3x, row3_h),
    ]
    for sec_title, bg_kind, row_items, rh in sections:
        draw.rectangle((0, y, W, y + sec_h), fill=(26, 32, 42, 255))
        draw_label(draw, 16, y + 5, sec_title, font=FONT_M)
        y += sec_h
        strip = tile_bg(bg_kind, W, rh)
        canvas.paste(strip, (0, y))
        base_y = y + rh - 28
        x = pad
        for (lab, im), cw in zip(row_items, col_w3):
            px = x + (cw - im.width) // 2
            py = base_y - im.height
            canvas.alpha_composite(im, (px, py))
            draw_label(draw, x, base_y + 6, lab, font=FONT_S, center_w=cw)
            x += cw
        y += rh

    canvas.convert("RGB").save(out_path, optimize=True)
    print(f"Saved {out_path} ({W}x{H})")


# ======================================================================================
# 4. MORTAR 8-HEADING CHECK SHEET + JOINT CROPS + IDLE LOOP_DIFF CHECK
# ======================================================================================
def build_mortar_headings_sheet():
    hdir = RENDERS / "mortar/t3-headings"
    headings = [0, 45, 90, 135, 180, 225, 270, 315]
    names = ["0° (DR)", "45° (Front)", "90° (DL)", "135° (Left)",
             "180° (UL)", "225° (Back)", "270° (UR)", "315° (Right)"]
    cell_w, cell_h = 260, 280
    pad = 16
    header_h = 48
    W = 4 * cell_w + 5 * pad
    H = header_h + 4 * (cell_h + 28) + 2 * pad
    canvas = Image.new("RGBA", (W, H), (34, 40, 50, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, header_h), fill=(18, 22, 30, 255))
    draw_label(draw, 18, 11, "Snowball Mortar Tier 3 — 8 Game Headings Check (Full + Turret-Only Holdout)", font=FONT_L)

    for idx_h, (h, nm) in enumerate(zip(headings, names)):
        row = idx_h // 4
        col = idx_h % 4
        # Full on top half (rows 0,1), Turret-only on bottom half (rows 2,3)
        full_im = scale_img(load_rgba(hdir / f"full-h{h:03d}.png"), 0.5)
        tur_im = scale_img(load_rgba(hdir / f"turret-h{h:03d}.png"), 0.5)
        for sub_r, (tag, im) in enumerate([("Full", full_im), ("Turret", tur_im)]):
            rr = row * 2 + sub_r
            x = pad + col * (cell_w + pad)
            y = header_h + pad + rr * (cell_h + 28)
            draw.rectangle((x, y, x + cell_w, y + cell_h), fill=(46, 54, 66, 255))
            canvas.alpha_composite(im, (x + (cell_w - im.width) // 2, y + (cell_h - im.height) // 2))
            draw_label(draw, x, y + cell_h + 4, f"{tag} — {nm}", font=FONT_S, center_w=cell_w)

    out = REVIEW / "mortar-t3-headings.png"
    canvas.convert("RGB").save(out, optimize=True)
    print(f"Saved {out} ({W}x{H})")


def build_mortar_crops_and_loop_diff():
    """Art-check rule 6 (loop_diff) & rule 8 (full-size zoomed crops of suspicious joints)."""
    # 1. Full-size 2x zoomed crops of Mortar T1/T2/T3 key areas: pivot axle, front shield/crest, crate/turntable
    t1 = load_rgba(RENDERS / "mortar/t1-full-4x.png")
    t2 = load_rgba(RENDERS / "mortar/t2-full-4x.png")
    t3 = load_rgba(RENDERS / "mortar/t3-full-4x.png")
    crop_boxes = [
        ("Pivot Axle & Torsion Rope", (175, 210, 325, 360)),
        ("Front Crest / Siege Shield", (105, 345, 295, 505)),
        ("Ammo Crate & Turntable Seam", (245, 325, 415, 480)),
        ("Basket, Collar & Snowball", (215, 100, 395, 275)),
    ]
    cw, ch = 260, 240
    pad = 16
    hdr = 44
    label_col_w = 255
    W = pad + label_col_w + 3 * (cw + pad)
    H = hdr + len(crop_boxes) * (ch + pad) + pad
    canvas = Image.new("RGBA", (W, H), (30, 36, 46, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, W, hdr), fill=(18, 22, 30, 255))
    draw_label(draw, 18, 10, "Art-Check Rule 8: Mortar Full-Size Detail & Joint Crops (T1 / T2 / T3)", font=FONT_L)

    for r_i, (label, box) in enumerate(crop_boxes):
        y = hdr + pad + r_i * (ch + pad)
        draw_label(draw, pad, y + ch // 2 - 10, label, font=FONT_S)
        for c_i, (tname, im) in enumerate([("Tier 1", t1), ("Tier 2", t2), ("Tier 3", t3)]):
            x = pad + label_col_w + c_i * (cw + pad)
            sub = im.crop(box)
            # Fit inside cw x ch with nearest/crisp enlargement
            s = min(cw / sub.width, ch / sub.height)
            big = scale_img(sub, s, crisp=False)
            draw.rectangle((x, y, x + cw, y + ch), fill=(48, 56, 68, 255))
            canvas.alpha_composite(big, (x + (cw - big.width) // 2, y + (ch - big.height) // 2))
            draw_label(draw, x + 6, y + 4, tname, font=FONT_S)
    out_c = REVIEW / "mortar-crops.png"
    canvas.convert("RGB").save(out_c, optimize=True)
    print(f"Saved {out_c} ({W}x{H})")

    # 2. Loop-diff check on Mortar T3 idle frames!
    idir = RENDERS / "mortar/t3-idle"
    frames = sorted(idir.glob("frame_*.png"))
    if frames:
        f0 = load_rgba(frames[0])
        w, h = f0.size
        p0 = f0.load()
        changed_mask = [[False] * w for _ in range(h)]
        tol = 12  # Cycles Monte Carlo sample tolerance
        for fp in frames[1:]:
            fi = load_rgba(fp)
            pi = fi.load()
            for y in range(h):
                for x in range(w):
                    a0 = p0[x, y]
                    ai = pi[x, y]
                    if max(abs(a0[0] - ai[0]), abs(a0[1] - ai[1]), abs(a0[2] - ai[2]), abs(a0[3] - ai[3])) > tol:
                        changed_mask[y][x] = True
        xs, ys = [], []
        vis = Image.new("RGBA", (w, h), (38, 44, 54, 255))
        vis.alpha_composite(f0, (0, 0))
        pv = vis.load()
        for y in range(h):
            for x in range(w):
                if changed_mask[y][x]:
                    xs.append(x)
                    ys.append(y)
                    r, g, b, a = pv[x, y]
                    pv[x, y] = (min(255, int(r * 0.4 + 220)), int(g * 0.3), int(b * 0.3), 255)
        n_chg = len(xs)
        bbox = (min(xs), min(ys), max(xs), max(ys)) if xs else (0, 0, 0, 0)
        draw = ImageDraw.Draw(vis)
        if xs:
            draw.rectangle(bbox, outline=(255, 60, 60, 255), width=2)
        draw_label(draw, 10, 10, f"Mortar T3 Idle Loop Diff (tol={tol})", font=FONT_M)
        draw_label(draw, 10, 34, f"Changed px: {n_chg}  bbox: {bbox}", font=FONT_S)
        out_d = REVIEW / "mortar-t3-idle-diff.png"
        vis.convert("RGB").save(out_d, optimize=True)
        print(f"Saved {out_d}: changed_px={n_chg}, bbox={bbox}")
        (RENDERS / "mortar/t3-idle-diff.json").write_text(json.dumps(
            dict(tolerance=tol, changed_pixels=n_chg, bbox=list(bbox), frame_size=[w, h]), indent=2
        ))


# ======================================================================================
# 5. MP4 ENCODING (TURNTABLES, MORTAR IDLE LOOP, TRAP BURST FILM)
# ======================================================================================
def encode_mp4_from_rgba(frame_dir, out_mp4, fps=24, bg_mode="slate", scale_up=1, extra_loops=1):
    """Composite transparent PNG frames onto a clean studio slate or real snow ground and
    encode H.264 yuv420p MP4 via ffmpeg."""
    frames = sorted(Path(frame_dir).glob("frame_*.png"))
    if not frames:
        print(f"WARNING: no frames in {frame_dir}")
        return
    tmp_dir = Path(frame_dir) / "_comp"
    tmp_dir.mkdir(exist_ok=True)
    first = load_rgba(frames[0])
    w, h = first.width * scale_up, first.height * scale_up
    # Ensure even dimensions for yuv420p
    w = (w // 2) * 2
    h = (h // 2) * 2

    if bg_mode == "snow":
        bg = tile_bg("snow", w, h)
    elif bg_mode == "grass":
        bg = tile_bg("grass", w, h)
    else:
        bg = Image.new("RGBA", (w, h), (38, 44, 54, 255))

    idx = 0
    for _ in range(extra_loops):
        for fp in frames:
            im = load_rgba(fp)
            if scale_up != 1:
                im = im.resize((w, h), Image.LANCZOS)
            comp = bg.copy()
            comp.alpha_composite(im, (0, 0))
            comp.convert("RGB").save(tmp_dir / f"c_{idx:04d}.png")
            idx += 1

    cmd = [
        "ffmpeg", "-y", "-framerate", str(fps),
        "-i", str(tmp_dir / "c_%04d.png"),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    # Clean temporary composited frames
    for p in tmp_dir.glob("c_*.png"):
        p.unlink()
    tmp_dir.rmdir()
    print(f"Encoded {out_mp4} ({idx} frames @ {fps} fps = {idx/fps:.2f}s, {w}x{h})")


def main():
    # Real Modern game assets (all loaded from @2x, so 4x = scale 2.0, 1x = scale 0.5)
    can1 = load_rgba(ASSETS / "cannontower/top.t1@2x.webp")
    can2 = load_rgba(ASSETS / "cannontower/top.t2@2x.webp")
    can3 = load_rgba(ASSETS / "cannontower/top.t3@2x.webp")
    snp1 = load_rgba(ASSETS / "snipertower/top.t1@2x.webp")
    snp3 = load_rgba(ASSETS / "snipertower/top.t3@2x.webp")
    tes1 = load_rgba(ASSETS / "lightningtower/top.t1@2x.webp")
    tes3 = load_rgba(ASSETS / "lightningtower/top.t3@2x.webp")
    w3d1 = load_rgba(ASSETS / "walls/top.3d1@2x.webp")
    w3d3 = load_rgba(ASSETS / "walls/top.3d3@2x.webp")
    w3d3d = load_rgba(ASSETS / "walls/top.3d3.damaged@2x.webp")
    w3d5 = load_rgba(ASSETS / "walls/top.3d5@2x.webp")
    booby = load_rgba(ASSETS / "boobytrap/top.3d1@2x.webp")
    heavy = load_rgba(ASSETS / "heavytrap/top.3d1@2x.webp")

    # Our 4x renders (PPU = 150 px/BU -> 1x = scale 0.25, 2x = scale 0.50)
    m1 = load_rgba(RENDERS / "mortar/t1-full-4x.png")
    m2 = load_rgba(RENDERS / "mortar/t2-full-4x.png")
    m3 = load_rgba(RENDERS / "mortar/t3-full-4x.png")

    wi = load_rgba(RENDERS / "wall/wall-intact-4x.png")
    wd = load_rgba(RENDERS / "wall/wall-damaged-4x.png")
    wh = load_rgba(RENDERS / "wall/wall-damaged-heavy-4x.png")
    wrun = load_rgba(RENDERS / "wall/wall-run-check-4x.png")
    wcor = load_rgba(RENDERS / "wall/wall-corner-check-4x.png")

    ta = load_rgba(RENDERS / "trap/trap-armed-4x.png")
    tb = load_rgba(RENDERS / "trap/trap-burst-4x.png")

    # Report mean HSV saturation for NOTES.md
    sat_stats = {
        "mortar_t1": round(calc_mean_hsv_sat(m1), 1),
        "mortar_t2": round(calc_mean_hsv_sat(m2), 1),
        "mortar_t3": round(calc_mean_hsv_sat(m3), 1),
        "wall_intact": round(calc_mean_hsv_sat(wi), 1),
        "wall_damaged": round(calc_mean_hsv_sat(wd), 1),
        "wall_damaged_heavy": round(calc_mean_hsv_sat(wh), 1),
        "wall_concept_run": round(calc_mean_hsv_sat(load_rgba(INPUTS / "wall-a-run.png")), 1),
        "trap_armed": round(calc_mean_hsv_sat(ta), 1),
        "trap_burst": round(calc_mean_hsv_sat(tb), 1),
        "cannon_t3": round(calc_mean_hsv_sat(can3), 1),
        "sniper_t3": round(calc_mean_hsv_sat(snp3), 1),
    }
    (RENDERS / "saturation_stats.json").write_text(json.dumps(sat_stats, indent=2))
    print("Mean HSV saturations (%):", sat_stats)

    # ---- SNOWBALL MORTAR SHEETS ----
    build_tiers_sheet(
        "Snowball Mortar Tiers 1 / 2 / 3 — Same Camera & Scale Beside Real Cannon & Sniper (4x)",
        [
            ("Mortar T1", m1),
            ("Mortar T2", m2),
            ("Mortar T3", m3),
            ("Cannon T1 (real)", scale_img(can1, 2.0)),
            ("Cannon T3 (real)", scale_img(can3, 2.0)),
            ("Sniper T1 (real)", scale_img(snp1, 2.0)),
        ],
        REVIEW / "mortar-tiers.png",
    )
    build_vs_concept_sheet(
        "Snowball Mortar — Concept A Painting vs 3D Render (Tiers 1 / 2 / 3)",
        [
            ("Tier 1", load_rgba(INPUTS / "mortar-a-t1.png"), m1),
            ("Tier 2", load_rgba(INPUTS / "mortar-a-t2.png"), m2),
            ("Tier 3 (mortar-specific siege upgrade)", load_rgba(INPUTS / "mortar-a-t3.png"), m3),
        ],
        REVIEW / "mortar-vs-concept.png",
        row_h=430,
    )
    build_ingame_sheet(
        "Snowball Mortar — In-Game Size (1x & 3x) Beside Real Towers on Grass & Snow",
        [
            ("Mortar T1", scale_img(m1, 0.25)),
            ("Mortar T2", scale_img(m2, 0.25)),
            ("Mortar T3", scale_img(m3, 0.25)),
            ("Cannon T1", scale_img(can1, 0.5)),
            ("Cannon T3", scale_img(can3, 0.5)),
            ("Sniper T1", scale_img(snp1, 0.5)),
            ("Tesla T1", scale_img(tes1, 0.5)),
        ],
        REVIEW / "mortar-ingame-size.png",
    )
    build_mortar_headings_sheet()
    build_mortar_crops_and_loop_diff()

    # ---- RIME WALL SHEETS ----
    build_tiers_sheet(
        "Rime Wall — Intact / Damaged / Heavy Damaged (1-Tile Block) Beside Real Walls & Cannon (4x)",
        [
            ("Rime Intact", wi),
            ("Rime Damaged", wd),
            ("Rime Heavy Dmg", wh),
            ("Real Wood Wall", scale_img(w3d1, 2.0)),
            ("Real Stone Wall", scale_img(w3d3, 2.0)),
            ("Real Stone Dmg", scale_img(w3d3d, 2.0)),
            ("Real Obsidian", scale_img(w3d5, 2.0)),
            ("Cannon T1 (scale)", scale_img(can1, 2.0)),
        ],
        REVIEW / "wall-tiers.png",
    )
    # Row & Corner tiling check sheet (on both grass and snow!)
    build_tiers_sheet(
        "Rime Wall — Multi-Block Tiling Check (Straight Run & L-Corner on Snow, 4x)",
        [
            ("Single Block", wi),
            ("3-Block Straight Run", wrun),
            ("3-Block L-Corner", wcor),
            ("Damaged Block", wd),
        ],
        REVIEW / "wall-row-corner.png",
        bg_kind="snow",
    )
    build_vs_concept_sheet(
        "Rime Wall — Concept A 'Glacier Blocks' vs 3D Render (Desaturated Modern Palette)",
        [
            ("Straight Run (3 blocks tiled)", load_rgba(INPUTS / "wall-a-run.png"), wrun),
            ("L-Corner (3 blocks tiled)", load_rgba(INPUTS / "wall-a-corner.png"), wcor),
            ("Damaged (fresh rime & crystal regrowth)", load_rgba(INPUTS / "wall-a-damaged.png"), wd),
        ],
        REVIEW / "wall-vs-concept.png",
        row_h=420,
    )
    build_ingame_sheet(
        "Rime Wall — In-Game Size (1x & 3x) Beside Real Walls & Towers on Grass & Snow",
        [
            ("Rime Intact", scale_img(wi, 0.25)),
            ("Rime Damaged", scale_img(wd, 0.25)),
            ("Rime Heavy", scale_img(wh, 0.25)),
            ("3-Block Run", scale_img(wrun, 0.25)),
            ("Real Wall 1", scale_img(w3d1, 0.5)),
            ("Real Wall 3", scale_img(w3d3, 0.5)),
            ("Real Wall 5", scale_img(w3d5, 0.5)),
            ("Cannon T1", scale_img(can1, 0.5)),
        ],
        REVIEW / "wall-ingame-size.png",
    )

    # ---- ICE SPIKE TRAP SHEETS ----
    build_tiers_sheet(
        "Ice Spike Trap — Armed (0.69-tile) & Burst (1.21-tile) Beside Real Traps, Wall & Cannon (4x)",
        [
            ("Trap Armed", ta),
            ("Trap Burst", tb),
            ("Booby Trap (real)", scale_img(booby, 2.0)),
            ("Heavy Trap (real)", scale_img(heavy, 2.0)),
            ("Rime Wall (1 tile)", wi),
            ("Cannon T1 (real)", scale_img(can1, 2.0)),
        ],
        REVIEW / "trap-tiers.png",
        bg_kind="snow",
    )
    build_vs_concept_sheet(
        "Ice Spike Trap — Concept C 'Black Ice Pool' vs 3D Render (Camouflaged Armed + Krampus Burst)",
        [
            ("Armed (frosted to hide on snow; organic stress rings)", load_rgba(INPUTS / "trap-c-armed.png"), ta),
            ("Burst (Krampus ice ridge style, 1.21-tile hit area)", load_rgba(INPUTS / "trap-c-burst.png"), tb),
        ],
        REVIEW / "trap-vs-concept.png",
        row_h=410,
    )
    build_ingame_sheet(
        "Ice Spike Trap — In-Game Size (1x & 3x) Beside Real Traps & Towers on Grass & Snow",
        [
            ("Trap Armed", scale_img(ta, 0.25)),
            ("Trap Burst", scale_img(tb, 0.25)),
            ("Booby Trap", scale_img(booby, 0.5)),
            ("Heavy Trap", scale_img(heavy, 0.5)),
            ("Rime Wall", scale_img(wi, 0.25)),
            ("Cannon T1", scale_img(can1, 0.5)),
            ("Sniper T1", scale_img(snp1, 0.5)),
        ],
        REVIEW / "trap-ingame-size.png",
    )

    # ---- MP4 FILMS ----
    encode_mp4_from_rgba(RENDERS / "mortar/t3-turntable", REVIEW / "mortar-turntable.mp4", fps=24, bg_mode="slate")
    encode_mp4_from_rgba(RENDERS / "mortar/t3-idle", REVIEW / "mortar-t3-idle.mp4", fps=24, bg_mode="snow", extra_loops=2)
    encode_mp4_from_rgba(RENDERS / "wall/turntable", REVIEW / "wall-turntable.mp4", fps=24, bg_mode="slate")
    encode_mp4_from_rgba(RENDERS / "trap/turntable", REVIEW / "trap-turntable.mp4", fps=24, bg_mode="slate")
    encode_mp4_from_rgba(RENDERS / "trap/burst-frames", REVIEW / "trap-burst.mp4", fps=30, bg_mode="snow", scale_up=2)


if __name__ == "__main__":
    main()
