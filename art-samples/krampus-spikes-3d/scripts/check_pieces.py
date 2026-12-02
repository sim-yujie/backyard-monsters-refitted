"""
check_pieces.py — Validate rendered Krampus ice spike game pieces & manifest.json.

Checks:
  1. All expected pieces exist in manifest.json with valid metadata.
  2. Every manifest piece has every frame and requested copy on disk.
  3. Every image matches the manifest size and is 8-bit PNG.
  4. Every `rgba` frame has non-empty alpha and NO opaque border (outer 2 px fully transparent).
  5. Every `black` frame has a pure-black outer 2 px border and non-empty RGB content.
  6. Pivots lie strictly inside the image.
  7. Upright pieces (ridge_*, fan_*, spire_*) have their pivot at the bottom of their alpha.
"""

import json
import sys
from pathlib import Path
from PIL import Image

EXPECTED_PIECES = {
    **{f"ridge_v{i}": (4, ["rgba"]) for i in range(1, 9)},
    **{f"fan_v{v}_a{a}": (3, ["rgba"]) for v in (1, 2) for a in range(5)},
    **{f"spire_v{i}": (4, ["rgba"]) for i in range(1, 4)},
    "crack": (4, ["rgba"]),
    **{f"chunk_v{i}": (1, ["rgba"]) for i in range(1, 5)},
    **{f"shard_v{i}": (1, ["rgba", "black"]) for i in range(1, 7)},
    "charge": (6, ["black"]),
    "mist_v1": (1, ["rgba"]),
    "mist_v2": (1, ["rgba"]),
    "sparkle": (3, ["black"]),
    "snow_v1": (1, ["black"]),
    "snow_v2": (1, ["black"]),
    "glow_round": (1, ["black"]),
    "glow_long": (1, ["black"]),
}


def is_upright(name: str) -> bool:
    return name.startswith(("ridge_", "fan_", "spire_"))


def check_rgba_image(path: Path, expected_size, pivot, upright: bool, frame_idx: int):
    errors = []
    im = Image.open(path)
    if im.size != tuple(expected_size):
        errors.append(f"{path.name}: size {im.size} != manifest {tuple(expected_size)}")
        return errors
    if im.mode != "RGBA":
        errors.append(f"{path.name}: mode {im.mode} != RGBA")
        return errors

    w, h = im.size
    alpha = im.getchannel("A")
    bbox = alpha.getbbox()
    if bbox is None:
        errors.append(f"{path.name}: completely empty alpha")
        return errors

    # Check outer 2 px border is fully transparent (alpha == 0)
    a_px = alpha.load()
    max_border_a = 0
    for y in range(h):
        for x in range(w):
            if x < 2 or x >= w - 2 or y < 2 or y >= h - 2:
                val = a_px[x, y]
                if val > max_border_a:
                    max_border_a = val
    if max_border_a > 0:
        errors.append(f"{path.name}: opaque/non-zero border pixel in outer 2px (max alpha={max_border_a})")

    # For upright pieces, verify pivot_y sits at the bottom of their alpha
    if upright:
        # Compute alpha vertical extent (pixels with meaningful alpha > 8)
        y_min, y_max = None, None
        for y in range(h):
            row_has = False
            for x in range(w):
                if a_px[x, y] > 8:
                    row_has = True
                    break
            if row_has:
                if y_min is None:
                    y_min = y
                y_max = y

        px_x, px_y = pivot
        if y_min is None or y_max is None:
            errors.append(f"{path.name}: no pixels with alpha > 8")
        else:
            # Base center (0,0,0) in 23-deg ortho sits slightly above front base rim (~12-26 render px)
            dist_from_bottom = y_max - px_y
            if dist_from_bottom < -2 or dist_from_bottom > 34:
                errors.append(
                    f"{path.name}: upright pivot y={px_y} not at bottom of alpha "
                    f"(alpha y=[{y_min}..{y_max}], dist_from_bottom={dist_from_bottom})"
                )
            if frame_idx == 0:
                span = max(1, y_max - y_min)
                rel_pos = (px_y - y_min) / span
                if rel_pos < 0.70:
                    errors.append(
                        f"{path.name}: frame 0 upright pivot y={px_y} too high in alpha "
                        f"(rel={rel_pos:.2f}, alpha y=[{y_min}..{y_max}])"
                    )

    return errors


def check_black_image(path: Path, expected_size):
    errors = []
    im = Image.open(path)
    if im.size != tuple(expected_size):
        errors.append(f"{path.name}: size {im.size} != manifest {tuple(expected_size)}")
        return errors
    if im.mode not in ("RGB", "RGBA"):
        errors.append(f"{path.name}: unexpected mode {im.mode}")
        return errors

    rgb = im.convert("RGB")
    w, h = rgb.size
    if rgb.getbbox() is None:
        errors.append(f"{path.name}: completely black (empty content)")
        return errors

    # Outer 2 px border must be black (max channel <= 2 to tolerate 8-bit dither, aim for 0)
    r_px = rgb.load()
    max_border = 0
    for y in range(h):
        for x in range(w):
            if x < 2 or x >= w - 2 or y < 2 or y >= h - 2:
                r, g, b = r_px[x, y]
                m = max(r, g, b)
                if m > max_border:
                    max_border = m
    if max_border > 2:
        errors.append(f"{path.name}: non-black border in outer 2px (max RGB={max_border})")

    return errors


def main():
    base = Path(__file__).resolve().parents[1]
    out_root = base / "out" / "pieces"
    manifest_path = out_root / "manifest.json"

    if not manifest_path.exists():
        print(f"FAIL: Missing manifest {manifest_path}")
        return 1

    manifest = json.loads(manifest_path.read_text())
    errors = []

    if manifest.get("render_px_per_game_px") != 4:
        errors.append(f"manifest render_px_per_game_px={manifest.get('render_px_per_game_px')} != 4")

    pieces = manifest.get("pieces", {})
    for exp_name, (exp_frames, exp_copies) in EXPECTED_PIECES.items():
        if exp_name not in pieces:
            errors.append(f"Missing expected piece in manifest: {exp_name}")
            continue
        info = pieces[exp_name]
        if info.get("frames") != exp_frames:
            errors.append(f"{exp_name}: frames={info.get('frames')} != expected {exp_frames}")
        if sorted(info.get("copies", [])) != sorted(exp_copies):
            errors.append(f"{exp_name}: copies={info.get('copies')} != expected {exp_copies}")

    total_files_checked = 0
    for name, info in pieces.items():
        frames = info.get("frames", 0)
        copies = info.get("copies", [])
        size = info.get("size", [])
        pivot = info.get("pivot", [])

        if len(size) != 2 or size[0] <= 0 or size[1] <= 0:
            errors.append(f"{name}: invalid size {size}")
            continue
        if len(pivot) != 2:
            errors.append(f"{name}: invalid pivot {pivot}")
            continue
        px, py = pivot
        w, h = size
        if not (0 <= px < w and 0 <= py < h):
            errors.append(f"{name}: pivot ({px},{py}) outside image {w}x{h}")

        upright = is_upright(name)
        for copy in copies:
            for f_i in range(frames):
                fp = out_root / copy / f"{name}_{f_i}.png"
                if not fp.exists():
                    errors.append(f"Missing file: {fp}")
                    continue
                total_files_checked += 1
                if copy == "rgba":
                    errors.extend(check_rgba_image(fp, size, pivot, upright, f_i))
                elif copy == "black":
                    errors.extend(check_black_image(fp, size))
                else:
                    errors.append(f"{name}: unknown copy type '{copy}'")

    if errors:
        print(f"FAIL: {len(errors)} error(s) across {len(pieces)} pieces ({total_files_checked} files):")
        for e in errors[:40]:
            print("  -", e)
        if len(errors) > 40:
            print(f"  ... and {len(errors) - 40} more")
        return 1

    print(f"PASS: {len(pieces)} pieces, {total_files_checked} image files verified cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
