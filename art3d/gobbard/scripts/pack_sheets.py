#!/usr/bin/env python3
"""Pack rendered 4x 16-heading cells into game sprite sheets at 4x, 2x, and 1x,
plus standalone projectile spin strip and gobbard-L1-layout.json.

Outputs (under art3d/gobbard/sheets/):
  - gobbard-L1-idle@{1x,2x,4x}.png          (16 cols x 48 rows)
  - gobbard-L1-walk@{1x,2x,4x}.png          (16 cols x 24 rows)
  - gobbard-L1-attack@{1x,2x,4x}.png        (16 cols x 36 rows, includes g_blob)
  - gobbard-L1-attack-noblob@{1x,2x,4x}.png (16 cols x 36 rows, body only)
  - gobbard-blob@{1x,4x}.png                (8 spin frames x 1 row, projectile only)
  - gobbard-L1-layout.json
"""
import json
import math
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
WORK = os.path.join(BASE, "work")
CELLS_DIR = os.path.join(WORK, "sheet_cells_4x")
SHEETS_DIR = os.path.join(BASE, "sheets")
os.makedirs(SHEETS_DIR, exist_ok=True)


def heading_turn_deg(col):
    return (4 - col) * 22.5


def screen_facing_label(col):
    """Compute human-readable screen-space facing direction for each column under
    game camera (EL=30 deg, AZ=-45 deg) with rest body facing -Y."""
    # World facing vector of body (rest faces -Y = (0, -1, 0)) rotated by turn_deg around +Z:
    rad = math.radians(heading_turn_deg(col))
    fx, fy = math.sin(rad), -math.cos(rad)
    # Camera RIGHT_G and UP_G projected onto XY plane:
    # FWD_G = (-0.6124, +0.6124, -0.5) -> horizontal projection of camera-forward (screen UP) is (-0.7071, +0.7071)
    # RIGHT_G = (+0.7071, +0.7071, 0)
    # Screen-right (+X) = dot(f, RIGHT_G); Screen-down (+Y) = -dot(f, screen_UP) = dot(f, (+0.7071, -0.7071))
    sx = fx * 0.70710678 + fy * 0.70710678
    sy = fx * 0.70710678 - fy * 0.70710678  # screen-down positive (S=90, SW=135, W=180, NW=225, N=270, NE=315, E=0, SE=45)
    ang = math.degrees(math.atan2(sy, sx)) % 360.0  # 0=Right(E), 90=Down(S), 180=Left(W), 270=Up(N)
    names = [
        "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW",
        "W", "WNW", "NW", "NNW", "N", "NNE", "NE", "ENE",
    ]
    idx = int(round(ang / 22.5)) % 16
    return names[idx], round(ang, 1)


def pack_action_sheet(tag, n_frames, w1, h1, fallback_tag=None):
    cdir = os.path.join(CELLS_DIR, tag)
    fbdir = os.path.join(CELLS_DIR, fallback_tag) if fallback_tag else None
    w4, h4 = w1 * 4, h1 * 4
    w2, h2 = w1 * 2, h1 * 2

    sh4 = Image.new("RGBA", (w4 * 16, h4 * n_frames), (0, 0, 0, 0))
    sh2 = Image.new("RGBA", (w2 * 16, h2 * n_frames), (0, 0, 0, 0))
    sh1 = Image.new("RGBA", (w1 * 16, h1 * n_frames), (0, 0, 0, 0))

    for r in range(n_frames):
        for c in range(16):
            p = os.path.join(cdir, f"r{r:02d}_c{c:02d}.png")
            if not os.path.exists(p) and fbdir:
                p = os.path.join(fbdir, f"r{r:02d}_c{c:02d}.png")
            im4 = Image.open(p).convert("RGBA")
            assert im4.size == (w4, h4), f"Expected {(w4, h4)}, got {im4.size} for {p}"
            sh4.paste(im4, (c * w4, r * h4))
            sh2.paste(im4.resize((w2, h2), Image.LANCZOS), (c * w2, r * h2))
            sh1.paste(im4.resize((w1, h1), Image.LANCZOS), (c * w1, r * h1))

    sizes = {}
    for sc_tag, img in (("1x", sh1), ("2x", sh2), ("4x", sh4)):
        out_p = os.path.join(SHEETS_DIR, f"gobbard-L1-{tag}@{sc_tag}.png")
        img.save(out_p, optimize=True)
        mb = os.path.getsize(out_p) / (1024 * 1024)
        sizes[sc_tag] = round(mb, 2)
        flag = " [>40MB]" if mb > 40.0 else ""
        print(f"WROTE {os.path.basename(out_p):38s} {img.size[0]:5d}x{img.size[1]:5d}  {mb:6.2f} MB{flag}")
    return sizes


def pack_blob_strip(n_frames, bw1, bh1):
    bdir = os.path.join(CELLS_DIR, "blob")
    bw4, bh4 = bw1 * 4, bh1 * 4
    sh4 = Image.new("RGBA", (bw4 * n_frames, bh4), (0, 0, 0, 0))
    sh1 = Image.new("RGBA", (bw1 * n_frames, bh1), (0, 0, 0, 0))
    for i in range(n_frames):
        p = os.path.join(bdir, f"b{i:02d}.png")
        im4 = Image.open(p).convert("RGBA")
        assert im4.size == (bw4, bh4), f"Expected {(bw4, bh4)}, got {im4.size} for {p}"
        sh4.paste(im4, (i * bw4, 0))
        sh1.paste(im4.resize((bw1, bh1), Image.LANCZOS), (i * bw1, 0))
    for sc_tag, img in (("1x", sh1), ("4x", sh4)):
        out_p = os.path.join(SHEETS_DIR, f"gobbard-blob@{sc_tag}.png")
        img.save(out_p, optimize=True)
        mb = os.path.getsize(out_p) / (1024 * 1024)
        print(f"WROTE {os.path.basename(out_p):38s} {img.size[0]:5d}x{img.size[1]:5d}  {mb:6.2f} MB")


def main():
    meta = json.load(open(os.path.join(WORK, "render_layout.json")))
    W1, H1, AX1, AY1 = meta["sheet_box_1x"]
    BW1, BH1, BAX1, BAY1 = meta["blob_box_1x"]
    fps = int(meta.get("fps", 20))
    counts = meta["action_frames"]
    blob_frames = int(meta.get("blob_frames", 8))

    file_sizes = {}
    file_sizes["idle"] = pack_action_sheet("idle", counts["idle"], W1, H1)
    file_sizes["walk"] = pack_action_sheet("walk", counts["walk"], W1, H1)
    file_sizes["attack"] = pack_action_sheet("attack", counts["attack"], W1, H1)
    file_sizes["attack-noblob"] = pack_action_sheet(
        "attack-noblob", counts["attack"], W1, H1, fallback_tag="attack"
    )
    pack_blob_strip(blob_frames, BW1, BH1)

    headings = []
    for c in range(16):
        compass, screen_deg = screen_facing_label(c)
        headings.append(
            dict(
                col=c,
                turnDeg=heading_turn_deg(c),
                screenCompass=compass,
                screenAngleDeg=screen_deg,
            )
        )

    layout = dict(
        monster="gobbard",
        level=1,
        frameWidth=W1,
        frameHeight=H1,
        anchorX=AX1,
        anchorY=AY1,
        kPxPerUnit1x=meta["k_px_per_unit_1x"],
        directions=16,
        directionOffset=45,
        headingFormula="turnDeg(col) = (4 - col) * 22.5",
        frontLeftCol=4,
        headings=headings,
        fps=fps,
        actions=dict(
            idle=dict(frames=counts["idle"], fps=fps, sheetPrefix="gobbard-L1-idle"),
            walk=dict(frames=counts["walk"], fps=fps, sheetPrefix="gobbard-L1-walk"),
            attack=dict(frames=counts["attack"], fps=fps, sheetPrefix="gobbard-L1-attack", includesBlob=True),
            attackNoblob=dict(frames=counts["attack"], fps=fps, sheetPrefix="gobbard-L1-attack-noblob", includesBlob=False),
        ),
        blob=dict(
            frameWidth=BW1,
            frameHeight=BH1,
            anchorX=BAX1,
            anchorY=BAY1,
            frames=blob_frames,
            fps=fps,
            sheetPrefix="gobbard-blob",
        ),
        scales=[1, 2, 4],
        fileSizesMB=file_sizes,
    )
    out_json = os.path.join(SHEETS_DIR, "gobbard-L1-layout.json")
    with open(out_json, "w") as f:
        json.dump(layout, f, indent=2)
    print("WROTE", out_json)


if __name__ == "__main__":
    main()
