"""
make_sheets.py — Build 8-row TikTok comparison sheets (out/A/steps.png, out/B/steps.png).
Left column: matching TikTok frame(s) cropped from refs/tiktok-sheet.png (>=440px wide).
Right column: our Blender render still at the same step moment (>=640px wide).
"""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

# TikTok sheet layout: 2304 x 1536 -> 8 columns x 3 rows -> 288 x 512 per cell
CELL_W = 288
CELL_H = 512

# Exact reference frames requested by the contract (row, col) 1-indexed:
# step 1 = 1.4 (and 1.6), step 2 = 1.8, step 3 = 2.2, step 4 = 2.4 (and 2.5),
# step 5 = 2.7, step 6 = 3.1 (and 3.2), step 7 = 3.4 and 3.5, step 8 = 3.7
STEPS_SPEC = [
    (1, "Step 1: Charge up",   [(1, 4)],          [8]),
    (2, "Step 2: Spikes",      [(1, 8)],          [15]),
    (3, "Step 3: Grow",        [(2, 2)],          [20]),
    (4, "Step 4: Fan out",     [(2, 4)],          [24]),
    (5, "Step 5: Crack floor", [(2, 7)],          [28]),
    (6, "Step 6: Big finish",  [(3, 1)],          [34]),
    (7, "Step 7: Shatter",     [(3, 4), (3, 5)],  [41, 45]),
    (8, "Step 8: Frost",       [(3, 7)],          [52]),
]


def load_font(size=20):
    for p in [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def crop_tiktok(sheet, row, col):
    x0 = (col - 1) * CELL_W
    y0 = (row - 1) * CELL_H
    # Crop title + 3D viewport + top of caption (y=72..412 -> 288x340)
    return sheet.crop((x0, y0 + 72, x0 + CELL_W, y0 + 412))


def fit_box(img, target_w, target_h, bg=(12, 16, 22)):
    out = Image.new("RGB", (target_w, target_h), bg)
    rw = target_w / img.width
    rh = target_h / img.height
    scale = min(rw, rh)
    nw = max(1, int(round(img.width * scale)))
    nh = max(1, int(round(img.height * scale)))
    res = img.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    out.paste(res, (ox, oy))
    return out


def make_sheet(variant, frames_dir, out_path, tiktok_path, fps=30):
    sheet = Image.open(tiktok_path).convert("RGB")
    font_hdr = load_font(22)
    font_sub = load_font(16)

    left_w = 500
    right_w = 720
    row_h = 405
    bar_h = 34
    pad = 14

    total_w = pad + left_w + pad + right_w + pad
    header_h = 46
    total_h = header_h + len(STEPS_SPEC) * (bar_h + row_h + pad) + pad

    canvas = Image.new("RGB", (total_w, total_h), (14, 18, 26))
    draw = ImageDraw.Draw(canvas)

    variant_desc = "A (Ground Line -> Rising Cluster)" if variant == "A" else "B (Slant -> Airborne Cluster)"
    draw.text((pad, 10), f"Krampus Ice Spikes — Variant {variant_desc}", fill=(225, 245, 255), font=font_hdr)
    sub_txt = "Cycles CUDA | Ortho EL=23 deg, Bearing=45"
    sub_w = draw.textlength(sub_txt, font=font_sub)
    draw.text((total_w - pad - sub_w, 14), sub_txt, fill=(160, 210, 240), font=font_sub)

    y = header_h
    for step_num, label, tt_cells, our_frames in STEPS_SPEC:
        # Row header bar
        draw.rectangle([pad, y, total_w - pad, y + bar_h], fill=(24, 34, 48))
        tt_tags = ", ".join(f"{r}.{c}" for r, c in tt_cells)
        our_tags = ", ".join(f"f{f} ({int(round((f - 1) * 1000 / fps))} ms)" for f in our_frames)
        draw.text((pad + 10, y + 7), f"{label}  |  TikTok {tt_tags}", fill=(170, 225, 255), font=font_sub)
        draw.text((pad + left_w + pad + 10, y + 7), f"Variant {variant}  |  {our_tags}", fill=(240, 250, 255), font=font_sub)
        y += bar_h

        # Left cell: TikTok reference(s)
        if len(tt_cells) == 1:
            crop = crop_tiktok(sheet, *tt_cells[0])
            left_img = fit_box(crop, left_w, row_h, bg=(8, 12, 20))
        else:
            sub_w = (left_w - 6) // len(tt_cells)
            left_img = Image.new("RGB", (left_w, row_h), (8, 12, 20))
            for idx, (r, c) in enumerate(tt_cells):
                crop = crop_tiktok(sheet, r, c)
                sub = fit_box(crop, sub_w, row_h, bg=(8, 12, 20))
                left_img.paste(sub, (idx * (sub_w + 6), 0))
        canvas.paste(left_img, (pad, y))

        # Right cell: Our rendered still(s)
        if len(our_frames) == 1:
            fp = Path(frames_dir) / f"frame_{our_frames[0]:04d}.png"
            im = Image.open(fp).convert("RGB")
            right_img = fit_box(im, right_w, row_h, bg=(10, 14, 10))
        else:
            # Side-by-side melt & shatter stills (mild horizontal crop to focus on action without shrinking too much)
            sub_w = (right_w - 6) // len(our_frames)
            right_img = Image.new("RGB", (right_w, row_h), (10, 14, 10))
            for idx, f in enumerate(our_frames):
                fp = Path(frames_dir) / f"frame_{f:04d}.png"
                im = Image.open(fp).convert("RGB")
                # Keep full action (trim 8% left/right margin so each side-by-side frame stays big)
                mx = int(im.width * 0.08)
                im_c = im.crop((mx, 0, im.width - mx, im.height))
                sub = fit_box(im_c, sub_w, row_h, bg=(10, 14, 10))
                right_img.paste(sub, (idx * (sub_w + 6), 0))
        canvas.paste(right_img, (pad + left_w + pad, y))

        y += row_h + pad

    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    print(f"[make_sheets] Saved {out_path} ({canvas.size[0]}x{canvas.size[1]})")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--variant", choices=["A", "B"], required=True)
    p.add_argument("--frames-dir", default=None)
    p.add_argument("--out", default=None)
    args = p.parse_args()

    base = Path(__file__).resolve().parents[1]
    frames_dir = args.frames_dir or str(base / "out" / args.variant / "film-frames")
    out_path = args.out or str(base / "out" / args.variant / "steps.png")
    tiktok_path = str(base / "refs" / "tiktok-sheet.png")
    make_sheet(args.variant, frames_dir, out_path, tiktok_path)


if __name__ == "__main__":
    main()
