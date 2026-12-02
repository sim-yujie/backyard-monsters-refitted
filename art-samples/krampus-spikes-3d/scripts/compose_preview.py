"""
compose_preview.py — Build preview sheets for the standalone Krampus ice spike pieces:
  1. out/pieces/contact.png  — every piece & frame on mid-grey background with labels + pivot ticks
  2. out/pieces/on-plate.png — composite over refs/game-plate-100pct.png at GAME size (1/4 render)
                               plus a 2x enlarged crop of the action area.
"""

import json
import math
import random
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont


def load_font(size=14):
    for p in [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


# ======================================================================================
# 1. CONTACT SHEET (out/pieces/contact.png)
# ======================================================================================
def build_contact_sheet(out_root: Path, manifest: dict):
    pieces = manifest["pieces"]
    font_hdr = load_font(20)
    font_lbl = load_font(12)

    # Collect ordered entries: (label, copy, path, size, pivot)
    entries = []
    for name, info in pieces.items():
        for copy in info["copies"]:
            for f_i in range(info["frames"]):
                fp = out_root / copy / f"{name}_{f_i}.png"
                tag = f"{name}_{f_i}" if len(info["copies"]) == 1 else f"{name}_{f_i} [{copy}]"
                entries.append((tag, copy, fp, info["size"], info["pivot"]))

    cols = 8
    cell_w = 188
    cell_h = 200
    lbl_h = 22
    pad = 10
    hdr_h = 44

    rows = math.ceil(len(entries) / cols)
    total_w = pad + cols * (cell_w + pad)
    total_h = hdr_h + pad + rows * (cell_h + lbl_h + pad)

    mid_grey = (118, 120, 124)
    canvas = Image.new("RGB", (total_w, total_h), mid_grey)
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, total_w, hdr_h], fill=(42, 46, 54))
    draw.text(
        (pad, 11),
        f"Krampus Ice Spikes — Standalone Piece Set Contact Sheet ({len(pieces)} pieces, {len(entries)} frames)",
        fill=(230, 245, 255),
        font=font_hdr,
    )

    for idx, (tag, copy, fp, size, pivot) in enumerate(entries):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (cell_w + pad)
        y0 = hdr_h + pad + r * (cell_h + lbl_h + pad)

        # Tile background: mid-grey for rgba, dark slate for black additive pieces so bloom reads clearly
        tile_bg = (118, 120, 124) if copy == "rgba" else (18, 20, 26)
        draw.rectangle([x0, y0, x0 + cell_w - 1, y0 + cell_h - 1], fill=tile_bg, outline=(80, 84, 90))

        im = Image.open(fp)
        w, h = im.size
        # Scale down to fit cell_w-16 x cell_h-16 (upscale tiny snow/sparkle <= 2x so visible)
        max_w = cell_w - 16
        max_h = cell_h - 16
        scale = min(max_w / w, max_h / h)
        if w <= 32 and h <= 32:
            scale = min(scale, 3.0)
        else:
            scale = min(scale, 1.0)
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        res = im.resize((nw, nh), Image.Resampling.LANCZOS)

        ox = x0 + (cell_w - nw) // 2
        oy = y0 + (cell_h - nh) // 2

        if copy == "rgba":
            res_rgba = res.convert("RGBA")
            canvas.paste(res_rgba, (ox, oy), res_rgba)
        else:
            # Additive blend onto dark tile background
            res_rgb = res.convert("RGB")
            sub = canvas.crop((ox, oy, ox + nw, oy + nh))
            blended = ImageChops.add(sub, res_rgb)
            canvas.paste(blended, (ox, oy))

        # Draw tiny magenta pivot tick marks along tile edges (doesn't obscure the sprite!)
        px_s = ox + int(round(pivot[0] * scale))
        py_s = oy + int(round(pivot[1] * scale))
        draw.line([(px_s, y0 + 1), (px_s, y0 + 6)], fill=(255, 80, 180), width=1)
        draw.line([(px_s, y0 + cell_h - 7), (px_s, y0 + cell_h - 2)], fill=(255, 80, 180), width=1)
        draw.line([(x0 + 1, py_s), (x0 + 6, py_s)], fill=(255, 80, 180), width=1)
        draw.line([(x0 + cell_w - 7, py_s), (x0 + cell_w - 2, py_s)], fill=(255, 80, 180), width=1)

        # Label bar
        draw.rectangle([x0, y0 + cell_h, x0 + cell_w - 1, y0 + cell_h + lbl_h - 1], fill=(56, 60, 68))
        dim_txt = f"{tag} ({w//4}x{h//4})"
        draw.text((x0 + 4, y0 + cell_h + 4), dim_txt, fill=(235, 244, 252), font=font_lbl)

    out_path = out_root / "contact.png"
    canvas.save(out_path)
    print(f"[compose_preview] Saved {out_path} ({canvas.size[0]}x{canvas.size[1]})")


# ======================================================================================
# 2. ON-PLATE GAME COMPOSITE (out/pieces/on-plate.png)
# ======================================================================================
def paste_rgba_at_pivot(dst_rgb: Image.Image, src_rgba: Image.Image, pivot_render, target_xy, scale_from_render, flip_x=False, squash_y=1.0):
    """Scale a render-res RGBA piece and alpha-composite it onto dst_rgb with its pivot at target_xy."""
    im = src_rgba
    w, h = im.size
    px, py = pivot_render
    if flip_x:
        im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        px = w - px

    nw = max(1, int(round(w * scale_from_render)))
    nh = max(1, int(round(h * scale_from_render * squash_y)))
    res = im.resize((nw, nh), Image.Resampling.LANCZOS)

    npx = int(round(px * scale_from_render))
    npy = int(round(py * scale_from_render * squash_y))

    ox = int(round(target_xy[0] - npx))
    oy = int(round(target_xy[1] - npy))

    # Clip to canvas
    x0 = max(0, ox)
    y0 = max(0, oy)
    x1 = min(dst_rgb.width, ox + nw)
    y1 = min(dst_rgb.height, oy + nh)
    if x1 <= x0 or y1 <= y0:
        return

    crop_src = res.crop((x0 - ox, y0 - oy, x1 - ox, y1 - oy))
    dst_rgb.paste(crop_src, (x0, y0), crop_src)


def paste_additive_centered(dst_rgb: Image.Image, src_rgb: Image.Image, center_xy, scale_from_render, angle_deg=0.0, intensity=1.0):
    """Scale, optionally rotate, and additively blend a black-bg glow piece centered at center_xy."""
    w, h = src_rgb.size
    nw = max(1, int(round(w * scale_from_render)))
    nh = max(1, int(round(h * scale_from_render)))
    res = src_rgb.resize((nw, nh), Image.Resampling.LANCZOS)
    if abs(angle_deg) > 0.1:
        res = res.rotate(angle_deg, resample=Image.Resampling.BICUBIC, expand=True)
    if intensity < 0.999:
        res = res.point(lambda p: int(p * intensity))

    rw, rh = res.size
    ox = int(round(center_xy[0] - rw * 0.5))
    oy = int(round(center_xy[1] - rh * 0.5))

    x0 = max(0, ox)
    y0 = max(0, oy)
    x1 = min(dst_rgb.width, ox + rw)
    y1 = min(dst_rgb.height, oy + rh)
    if x1 <= x0 or y1 <= y0:
        return

    src_crop = res.crop((x0 - ox, y0 - oy, x1 - ox, y1 - oy))
    dst_crop = dst_rgb.crop((x0, y0, x1, y1))
    blended = ImageChops.add(dst_crop, src_crop)
    dst_rgb.paste(blended, (x0, y0))


def build_on_plate_preview(base: Path, out_root: Path, manifest: dict):
    plate_path = base / "refs" / "game-plate-100pct.png"
    plate = Image.open(plate_path).convert("RGB")
    pieces = manifest["pieces"]
    rng = random.Random(42)

    # Load helper cache
    rgba_cache = {}
    black_cache = {}

    def get_rgba(name, frame=0):
        key = (name, frame)
        if key not in rgba_cache:
            rgba_cache[key] = Image.open(out_root / "rgba" / f"{name}_{frame}.png").convert("RGBA")
        return rgba_cache[key]

    def get_black(name, frame=0):
        key = (name, frame)
        if key not in black_cache:
            black_cache[key] = Image.open(out_root / "black" / f"{name}_{frame}.png").convert("RGB")
        return black_cache[key]

    # Key gameplay anchor points on refs/game-plate-100pct.png (1280x720):
    # Krampus green champion lower-left (feet ~446, 388)
    # Fomor pink flyer upper-right (body center ~568, 196; ground shadow ~568, 304)
    p_cast = (452.0, 382.0)
    p_fomor_gnd = (568.0, 304.0)

    dx = p_fomor_gnd[0] - p_cast[0]
    dy = p_fomor_gnd[1] - p_cast[1]
    dist = math.hypot(dx, dy)
    ux, uy = dx / dist, dy / dist
    # Perpendicular screen vector (left of line from Krampus to Fomor)
    lx, ly = uy, -ux  # points up-left of the ridge line
    # Angle for PIL.Image.rotate (CCW degrees): screen y is down so angle = -atan2(dy, dx)
    ridge_angle_deg = -math.degrees(math.atan2(dy, dx))

    # 1) Ground crack_3 (crack_f4) squashed to half height under Fomor's ground point
    crack_img = get_rgba("crack", 3)
    crack_info = pieces["crack"]
    paste_rgba_at_pivot(
        plate, crack_img, crack_info["pivot"], (p_fomor_gnd[0], p_fomor_gnd[1] + 4),
        scale_from_render=0.25, squash_y=0.50,
    )

    # 2) Additive glow_long halos along the ridge + glow_round under Fomor's cluster
    glow_long = get_black("glow_long", 0)
    glow_round = get_black("glow_round", 0)
    for t_g, sc_g, inten in [(0.30, 0.25, 0.72), (0.64, 0.34, 0.92), (0.88, 0.32, 0.85)]:
        gx = p_cast[0] + dx * t_g
        gy = p_cast[1] + dy * t_g
        paste_additive_centered(plate, glow_long, (gx, gy), scale_from_render=sc_g, angle_deg=ridge_angle_deg, intensity=inten)

    # Cluster under-glow + mid-air crystal bloom around Fomor
    paste_additive_centered(plate, glow_round, p_fomor_gnd, scale_from_render=0.52, intensity=0.95)
    paste_additive_centered(plate, glow_round, (p_fomor_gnd[0], p_fomor_gnd[1] - 62), scale_from_render=0.55, intensity=0.72)

    # 3) Collect all 2.5D upright spikes (ridge, ridge fans, cluster spires & cluster fans)
    #    and Y-sort them back-to-front by their ground-contact Y coordinate!
    draw_list = []

    # 3a) ~30 ridge spikes from Krampus's feet toward Fomor's ground point, growing from ~8 to ~36 px tall
    ridge_names = [f"ridge_v{i}" for i in range(1, 9)]
    n_ridge = 30
    for i in range(n_ridge):
        t = i / (n_ridge - 1)
        # Keep ridge stopping just into the base of the cluster
        t_pos = 0.04 + 0.90 * t
        jitter = rng.uniform(-5.5, 5.5) * (0.35 + 0.65 * t)
        gx = p_cast[0] + dx * t_pos + lx * jitter
        gy = p_cast[1] + dy * t_pos + ly * jitter
        target_h_game = (8.0 + 28.0 * (t ** 1.15)) * rng.uniform(0.86, 1.16)
        name = rng.choice(ridge_names)
        # Render height of 1.0 BU spike is ~216-228 px (~54-57 game px); scale directly to target_h_game
        scale_r = target_h_game / pieces[name]["size"][1]
        flip = rng.random() < 0.45
        draw_list.append((gy, name, 0, (gx, gy), scale_r, flip))

    # 3b) ~10 fan spikes on the far half of the ridge (5 each side, leaning outward!)
    n_ridge_fans = 10
    for i in range(n_ridge_fans):
        side = -1 if i % 2 == 0 else 1  # -1 = up-left flank, +1 = down-right flank
        k = i // 2
        t = 0.46 + 0.46 * (k / 4.0)
        lat = (10.0 + 12.0 * t) * side
        gx = p_cast[0] + dx * t + lx * lat
        gy = p_cast[1] + dy * t + ly * lat
        v_tag = "v1" if i % 2 == 0 else "v2"
        if side == -1:
            # Up-left side -> lean up-left (a1) or left (a0)
            a_tag = "a1" if k % 2 == 0 else "a0"
            flip = False
        else:
            # Down-right side -> mirror down-left (a2) or left (a0)
            a_tag = "a2" if k % 2 == 0 else "a0"
            flip = True
        name = f"fan_{v_tag}_{a_tag}"
        target_scale = (0.14 + 0.11 * t) * rng.uniform(0.90, 1.12)  # ~0.18-0.25 of render size
        draw_list.append((gy, name, 0, (gx, gy), target_scale, flip))

    # 3c) Big finish cluster around Fomor's ground point: ~8 spires + ~8 fans
    #     Owner: cluster is "toned", ~100 px wide, reaching from ground to just above Fomor (~150 px)
    #     Leave an open front sightline window so Fomor's pink face reads clearly inside the crystal crown!
    spire_names = ["spire_v1", "spire_v2", "spire_v3"]
    spire_layout = [
        # (dx, dy, scale_r, flip, spire_idx)  -- framing Fomor's flanks & crown (~100 px wide, ~150 px tall)
        (-46, -6,  0.225, False, 0),
        (-34, -16, 0.250, False, 1),
        (-22, -20, 0.215, False, 2),
        (24,  -18, 0.250, True,  0),
        (38,  -8,  0.235, True,  1),
        (42,  8,   0.165, True,  2),
        (-38, 10,  0.160, False, 1),
        (2,   18,  0.110, False, 0),  # low front-center spire so Fomor shines inside crown!
    ]
    for rx, ry, sc, flip, s_idx in spire_layout:
        gx = p_fomor_gnd[0] + rx
        gy = p_fomor_gnd[1] + ry
        name = spire_names[s_idx]
        draw_list.append((gy, name, 0, (gx, gy), sc, flip))

    # 8 bristling outward fan spikes ringing the base of the cluster
    cluster_fan_angles = [
        (-42, -8, "a0", False),
        (-34, -18, "a1", False),
        (-12, -20, "a3", False),
        (28, -17, "a1", True),
        (42, -6, "a0", True),
        (34, 14, "a2", True),
        (0, 20, "a4", False),
        (-32, 14, "a2", False),
    ]
    for idx, (ox, oy, a_tag, flip) in enumerate(cluster_fan_angles):
        name = f"fan_v{(idx % 2) + 1}_{a_tag}"
        sc = rng.uniform(0.22, 0.27)
        draw_list.append((p_fomor_gnd[1] + oy, name, 0, (p_fomor_gnd[0] + ox, p_fomor_gnd[1] + oy), sc, flip))

    # Draw Y-sorted spikes
    draw_list.sort(key=lambda item: item[0])
    for _, name, frame, xy, sc, flip in draw_list:
        im = get_rgba(name, frame)
        paste_rgba_at_pivot(plate, im, pieces[name]["pivot"], xy, scale_from_render=sc, flip_x=flip)

    # Subtle top-layer additive crystal bloom pass + couple of sparkles for genuine TikTok glow pop
    paste_additive_centered(plate, glow_round, (p_fomor_gnd[0], p_fomor_gnd[1] - 78), scale_from_render=0.38, intensity=0.45)
    paste_additive_centered(plate, glow_long, (p_cast[0] + dx * 0.62, p_cast[1] + dy * 0.62 - 12), scale_from_render=0.25, angle_deg=ridge_angle_deg, intensity=0.42)

    spark_big = get_black("sparkle", 2)
    spark_med = get_black("sparkle", 1)
    for sx, sy, sp_img, sp_sc in [
        (536, 178, spark_big, 0.28),
        (602, 168, spark_big, 0.25),
        (566, 148, spark_med, 0.25),
        (498, 336, spark_med, 0.22),
        (532, 304, spark_med, 0.22),
    ]:
        paste_additive_centered(plate, sp_img, (sx, sy), scale_from_render=sp_sc, intensity=0.95)

    # 4) Assemble final on-plate.png: full 100% plate on left + 2x enlarged action crop on right!
    # Crop box covering Krampus + ridge + Fomor + cluster: (360, 105) -> (680, 445) = 320 x 340 -> 2x = 640 x 680
    crop_box = (360, 105, 680, 445)
    crop = plate.crop(crop_box)
    crop_2x = crop.resize((crop.width * 2, crop.height * 2), Image.Resampling.NEAREST)

    pad = 12
    hdr_h = 38
    out_w = plate.width + pad + crop_2x.width + 2 * pad
    out_h = hdr_h + max(plate.height, crop_2x.height) + 2 * pad

    sheet = Image.new("RGB", (out_w, out_h), (20, 24, 30))
    draw = ImageDraw.Draw(sheet)
    font_hdr = load_font(18)

    draw.rectangle([0, 0, out_w, hdr_h], fill=(32, 38, 48))
    draw.text((pad, 9), "On-Plate Check (100% Game Scale, 1/4 Render)", fill=(230, 246, 255), font=font_hdr)
    draw.text((pad + plate.width + pad, 9), "2x Enlarged Action Crop", fill=(165, 225, 255), font=font_hdr)

    sheet.paste(plate, (pad, hdr_h + pad))
    sheet.paste(crop_2x, (pad + plate.width + pad, hdr_h + pad + (plate.height - crop_2x.height) // 2))

    # Draw subtle cyan box showing cropped area on 100% view
    draw.rectangle(
        [pad + crop_box[0], hdr_h + pad + crop_box[1], pad + crop_box[2], hdr_h + pad + crop_box[3]],
        outline=(80, 220, 255),
        width=1,
    )

    out_path = out_root / "on-plate.png"
    sheet.save(out_path)
    print(f"[compose_preview] Saved {out_path} ({sheet.size[0]}x{sheet.size[1]})")


def main():
    base = Path(__file__).resolve().parents[1]
    out_root = base / "out" / "pieces"
    manifest = json.loads((out_root / "manifest.json").read_text())
    build_contact_sheet(out_root, manifest)
    build_on_plate_preview(base, out_root, manifest)


if __name__ == "__main__":
    main()
