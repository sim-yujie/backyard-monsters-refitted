#!/usr/bin/env python3
"""Verify all packed Round 2 game sprite sheets and gobbard-L1-layout.json,
checking exact dimensions, RGBA transparency, anchor alignment, blob vs noblob delta,
and building a visual verification sheet in work/sheet_verify_preview.png."""
import json
import os
from PIL import Image, ImageChops, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
SHEETS = os.path.join(BASE, "sheets")
WORK = os.path.join(BASE, "work")
REPO = os.path.abspath(os.path.join(BASE, "..", ".."))
LAVA = os.path.join(REPO, "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png")


def main():
    layout_path = os.path.join(SHEETS, "gobbard-L1-layout.json")
    layout = json.load(open(layout_path))
    W1 = layout["frameWidth"]
    H1 = layout["frameHeight"]
    AX1 = layout["anchorX"]
    AY1 = layout["anchorY"]
    dirs = layout["directions"]
    assert dirs == 16, f"Expected 16 directions, got {dirs}"

    expected = [
        ("gobbard-L1-idle", layout["actions"]["idle"]["frames"]),
        ("gobbard-L1-walk", layout["actions"]["walk"]["frames"]),
        ("gobbard-L1-attack", layout["actions"]["attack"]["frames"]),
        ("gobbard-L1-attack-noblob", layout["actions"]["attackNoblob"]["frames"]),
    ]

    for prefix, n_frames in expected:
        for sc in (1, 2, 4):
            p = os.path.join(SHEETS, f"{prefix}@{sc}x.png")
            assert os.path.exists(p), f"Missing {p}"
            im = Image.open(p)
            exp_sz = (W1 * sc * 16, H1 * sc * n_frames)
            assert im.size == exp_sz, f"{p}: got {im.size}, expected {exp_sz}"
            assert im.mode == "RGBA", f"{p}: mode={im.mode}"
            mb = os.path.getsize(p) / (1024 * 1024)
            flag = " [OVER 40MB]" if mb > 40.0 else ""
            print(f"OK {os.path.basename(p):38s} {im.size[0]:5d}x{im.size[1]:5d}  {mb:6.2f} MB{flag}")

    # Verify attack vs attack-noblob actually differ at f16 (blob visible) and match at f0 (blob hidden)
    atk1 = Image.open(os.path.join(SHEETS, "gobbard-L1-attack@1x.png")).convert("RGBA")
    nb1 = Image.open(os.path.join(SHEETS, "gobbard-L1-attack-noblob@1x.png")).convert("RGBA")
    diff_f0 = max(ex[1] for ex in ImageChops.difference(atk1.crop((0, 0, W1 * 16, H1)), nb1.crop((0, 0, W1 * 16, H1))).getextrema())
    diff_f16 = max(ex[1] for ex in ImageChops.difference(atk1.crop((0, 16 * H1, W1 * 16, 17 * H1)), nb1.crop((0, 16 * H1, W1 * 16, 17 * H1))).getextrema())
    print(f"CHECK attack vs noblob: f0 max_diff={diff_f0} (expect 0), f16 max_diff={diff_f16} (expect >200)")
    assert diff_f0 == 0 and diff_f16 > 200

    # Verify standalone blob spin sheets
    binfo = layout["blob"]
    bw1, bh1, bf = binfo["frameWidth"], binfo["frameHeight"], binfo["frames"]
    for sc in (1, 4):
        p = os.path.join(SHEETS, f"gobbard-blob@{sc}x.png")
        assert os.path.exists(p), f"Missing {p}"
        im = Image.open(p)
        exp_sz = (bw1 * sc * bf, bh1 * sc)
        assert im.size == exp_sz, f"{p}: got {im.size}, expected {exp_sz}"
        mb = os.path.getsize(p) / (1024 * 1024)
        print(f"OK {os.path.basename(p):38s} {im.size[0]:5d}x{im.size[1]:5d}  {mb:6.2f} MB")

    # Build a crisp visual preview of:
    # Row 1: All 16 headings of idle@1x row 0 (upscaled 2x nearest) with anchor crosshairs
    # Row 2: Attack@1x f17 (all 16 headings, upscaled 2x nearest) showing high mortar arc in all 16 directions
    # Row 3: Attack-noblob@1x f17 (all 16 headings, upscaled 2x nearest)
    # Row 4: gobbard-blob@4x all 8 spin frames!
    idle1 = Image.open(os.path.join(SHEETS, "gobbard-L1-idle@1x.png")).convert("RGBA")
    atk1_im = Image.open(os.path.join(SHEETS, "gobbard-L1-attack@1x.png")).convert("RGBA")
    nb1_im = Image.open(os.path.join(SHEETS, "gobbard-L1-attack-noblob@1x.png")).convert("RGBA")
    blob4 = Image.open(os.path.join(SHEETS, "gobbard-blob@4x.png")).convert("RGBA")

    row_idle = idle1.crop((0, 0, W1 * 16, H1))
    row_atk = atk1_im.crop((0, 17 * H1, W1 * 16, 18 * H1))
    row_nb = nb1_im.crop((0, 17 * H1, W1 * 16, 18 * H1))

    # Draw subtle cyan anchor dot at (AX1, AY1) on row_idle to confirm ground-point alignment across all 16 cols!
    W_out = W1 * 16
    H_out = H1 * 3 + bh1 * 4 + 90
    out = Image.new("RGBA", (W_out, H_out), (55, 52, 56, 255))
    dr = ImageDraw.Draw(out)

    y = 20
    dr.text((8, y - 16), "idle@1x f0 (all 16 headings, cyan dot = anchorX,anchorY)", fill=(255, 255, 160))
    out.alpha_composite(row_idle, (0, y))
    for c in range(16):
        cx, cy = c * W1 + AX1, y + AY1
        dr.rectangle((cx - 1, cy - 1, cx + 1, cy + 1), fill=(0, 255, 255, 255))
    y += H1 + 22

    dr.text((8, y - 16), "attack@1x f17 (all 16 headings, with magma bomb + droplets)", fill=(255, 255, 160))
    out.alpha_composite(row_atk, (0, y))
    y += H1 + 22

    dr.text((8, y - 16), "attack-noblob@1x f17 (all 16 headings, body only)", fill=(255, 255, 160))
    out.alpha_composite(row_nb, (0, y))
    y += H1 + 22

    dr.text((8, y - 16), "gobbard-blob@4x (8 seamless spin frames)", fill=(255, 255, 160))
    out.alpha_composite(blob4, (8, y))

    dst = os.path.join(WORK, "sheet_verify_preview.png")
    out.convert("RGB").save(dst)
    print("WROTE", dst)


if __name__ == "__main__":
    main()
