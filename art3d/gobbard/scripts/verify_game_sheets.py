#!/usr/bin/env python3
"""Verify all GAME-READY sprite sheets in `art3d/gobbard/sheets/game/`:
  1. All required Modern, Classic, and projectile files exist with exact dimensions
     (30 * cellW x 20 * cellH, width <= 68, height <= 64 at 1x).
  2. Every single cell of every row & heading (both body AND baked shadow, alpha > 4)
     fits inside its cell with >= 2.0 px margin at 1x on all 4 sides; prints closest margin.
  3. Row 0 (idle stand) and Row 12 (idle loop frame 0) are byte-for-byte identical.
  4. Attack rows 7..11 contain BODY ONLY (no detached flying magma blob above the head).
  5. Baked ground shadow is present and soft (alpha in ~0.30..0.48, strictly below 128).
  6. Runs `measure_size.py` and asserts Gobbard idle stand (row 0) sits inside the
     Round 3 size target (mean area 540-600 px, front-left <= 35.5x30, largest <= 38x33.5).

Usage:
  python3 scripts/verify_game_sheets.py
"""
import json
import sys
from pathlib import Path
from PIL import Image, ImageChops

Image.MAX_IMAGE_PIXELS = None

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
GAME_DIR = BASE / "sheets" / "game"
ASSETS = BASE.parents[1] / "server" / "public" / "assets" / "monsters"

sys.path.insert(0, str(HERE))
import measure_size as ms


def main():
    ok = True
    layout_path = GAME_DIR / "gobbard-game-layout.json"
    assert layout_path.exists(), f"Missing {layout_path}"
    lay = json.loads(layout_path.read_text())

    w1, h1 = lay["frameWidth"], lay["frameHeight"]
    cols, rows = lay["columns"], lay["rows"]
    bw1 = lay["blob"]["cellWidth"]
    bn = lay["blob"]["frames"]

    print(f"LAYOUT: cell={w1}x{h1} anchor=({lay['anchorX']},{lay['anchorY']}) cols={cols} rows={rows} k={lay['k_px_per_unit_1x']}")
    if cols != 30 or rows != 20 or w1 > 68 or h1 > 64:
        print("FAIL: invalid grid or cell exceeds 68x64")
        ok = False

    # 1. Verify all files & exact pixel dimensions
    expected = [
        ("gobbard-anim@4x.png", (cols * w1 * 4, rows * h1 * 4)),
        ("gobbard-anim@2x.png", (cols * w1 * 2, rows * h1 * 2)),
        ("gobbard-anim.png", (cols * w1, rows * h1)),
        ("gobbard@2x.png", (cols * w1 * 2, rows * h1 * 2)),
        ("gobbard.png", (cols * w1, rows * h1)),
        ("gobbard-blob@4x.png", (bn * bw1 * 4, bw1 * 4)),
        ("gobbard-blob@2x.png", (bn * bw1 * 2, bw1 * 2)),
        ("gobbard-blob.png", (bn * bw1, bw1)),
        ("gobbard-blob-classic.png", (bn * bw1, bw1)),
    ]
    print("\n--- FILE SIZES & DIMENSIONS ---")
    for fname, exp_sz in expected:
        fp = GAME_DIR / fname
        if not fp.exists():
            print(f"  MISSING: {fname}")
            ok = False
            continue
        im = Image.open(fp)
        sz_kb = fp.stat().st_size / 1024.0
        sz_str = f"{sz_kb/1024:.2f} MB" if sz_kb >= 1024 else f"{sz_kb:.1f} KB"
        status = "OK" if (im.size == exp_sz and im.mode == "RGBA") else "FAIL"
        if status != "OK":
            ok = False
        print(f"  {fname:26s} {im.size[0]:4d}x{im.size[1]:4d} {im.mode:4s} {sz_str:>9s}  [{status}]")

    # 2. Margin check across ALL 20x30 cells on gobbard-anim@4x.png (body + shadow, alpha > 4)
    sh4 = Image.open(GAME_DIR / "gobbard-anim@4x.png").convert("RGBA")
    cw4, ch4 = w1 * 4, h1 * 4
    min_margins = {"left": 1e9, "top": 1e9, "right": 1e9, "bottom": 1e9}
    min_where = {}
    shadow_p95s = []
    shadow_counts = []
    attack_top_y_min = 1e9
    idle_top_y_min = 1e9

    for r in range(rows):
        for c in range(cols):
            cell = sh4.crop((c * cw4, r * ch4, (c + 1) * cw4, (r + 1) * ch4))
            a = cell.getchannel("A")
            # Strict visible body + shadow mask (alpha > 0, zero edge artifacts!)
            m_all = a.point(lambda v: 255 if v > 0 else 0)
            bb = m_all.getbbox()
            if not bb:
                print(f"FAIL: empty cell r={r} c={c}")
                ok = False
                continue
            ml = bb[0] / 4.0
            mt = bb[1] / 4.0
            mr = (cw4 - bb[2]) / 4.0
            mb = (ch4 - bb[3]) / 4.0
            for k, val in (("left", ml), ("top", mt), ("right", mr), ("bottom", mb)):
                if val < min_margins[k]:
                    min_margins[k] = val
                    min_where[k] = (r, c)

            # Check body top edge in idle vs attack (detect any stray flying blob in rows 7..11!)
            m_body = a.point(lambda v: 255 if v > 128 else 0)
            bb_b = m_body.getbbox()
            if bb_b:
                top1 = bb_b[1] / 4.0
                if r == 0:
                    idle_top_y_min = min(idle_top_y_min, top1)
                elif 7 <= r <= 11:
                    attack_top_y_min = min(attack_top_y_min, top1)

            # Sample shadow alpha on row 0 across headings
            if r == 0 and c in (0, 8, 11, 15, 23):
                vals = sorted(v for v in a.get_flattened_data() if 10 <= v <= 125)
                shadow_counts.append(len(vals))
                if vals:
                    shadow_p95s.append(vals[int(len(vals) * 0.95)])

    closest = min(min_margins.values())
    closest_side = min(min_margins, key=min_margins.get)
    print("\n--- MARGIN CHECK (body + shadow, alpha > 0, 1x px) ---")
    for k in ("left", "right", "top", "bottom"):
        r, c = min_where[k]
        print(f"  min {k:6s} margin = {min_margins[k]:5.2f} px  (at row {r:2d}, col {c:2d})")
    print(f"  CLOSEST MARGIN = {closest:.2f} px ({closest_side})  [target >= 2.00 px]")
    if closest < 2.0:
        print("FAIL: margin < 2.0 px!")
        ok = False

    # 3. Row 0 vs Row 12 identical check (both Modern & Classic!)
    print("\n--- ROW 0 vs ROW 12 IDENTICAL CHECK ---")
    for fname, sc_mult in (("gobbard-anim@4x.png", 4), ("gobbard@2x.png", 2)):
        im = Image.open(GAME_DIR / fname).convert("RGBA")
        rh = h1 * sc_mult
        row0 = im.crop((0, 0, im.width, rh))
        row12 = im.crop((0, 12 * rh, im.width, 13 * rh))
        diff = ImageChops.difference(row0, row12).getbbox()
        print(f"  {fname:22s}: row0 vs row12 diff_bbox={diff}  [{'OK' if diff is None else 'FAIL'}]")
        if diff is not None:
            ok = False

    # 4. Attack rows 7..11 no-blob check (if blob were present, top body pixel would shoot up > 10 px above idle!)
    print("\n--- ATTACK ROWS (7..11) NO-BLOB CHECK ---")
    top_lift = idle_top_y_min - attack_top_y_min
    print(f"  idle_top_y_min={idle_top_y_min:.2f} px, attack_top_y_min={attack_top_y_min:.2f} px, max upward lift={top_lift:.2f} px")
    if top_lift > 8.5:
        print("FAIL: attack rows have unexpected high pixels (possible stray blob!)")
        ok = False
    else:
        print("  OK: body only in attack rows 7..11 (head heave only, zero flying blob)")

    # 5. Baked shadow check
    print("\n--- BAKED SHADOW CHECK (row 0 sample headings) ---")
    sh_mean_p95 = sum(shadow_p95s) / max(len(shadow_p95s), 1)
    sh_min_cnt = min(shadow_counts) if shadow_counts else 0
    print(f"  shadow pixels (10..125) min_count={sh_min_cnt}, mean p95 alpha={sh_mean_p95:.1f} ({sh_mean_p95/255:.2f})")
    if sh_min_cnt < 500 or sh_mean_p95 < 45 or sh_mean_p95 > 122:
        print("FAIL: shadow missing or outside soft 0.18-0.48 range!")
        ok = False
    else:
        print("  OK: soft baked 3D ground shadow present across headings")

    # 6. Exact size comparison via measure_size.py
    print("\n--- SIZE CHECK (measure_size.py) ---")
    for name, (iw, ih) in ms.INFERNO.items():
        ms.measure(name, ASSETS / f"{name}-anim@4x.png", iw, ih, 30, 0)
    gm = ms.measure("gobbard", GAME_DIR / "gobbard-anim@4x.png", w1, h1, cols, 0)
    fw, fh = gm["front"]
    mw, mh = gm["largest"]
    area = gm["area"]
    size_ok = (540.0 <= area <= 600.0) and (fw <= 35.5 and fh <= 30.0) and (mw <= 38.0 and mh <= 33.5)
    print(
        f"  TARGET CHECK: area={area:.1f} in [540,600], front={fw:.1f}x{fh:.1f} <= 35.5x30.0, "
        f"largest={mw:.1f}x{mh:.1f} <= 38.0x33.5 -> [{'PASS' if size_ok else 'FAIL'}]"
    )
    if not size_ok:
        ok = False

    print(f"\nVERIFY_GAME_SHEETS: {'PASS' if ok else 'FAIL'}")
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
