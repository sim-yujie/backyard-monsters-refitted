#!/usr/bin/env python3
"""Pack Modern & Classic GAME-READY 30x20 sprite sheets and 8-frame magma blob strips
from rendered 4x cells (`work/game_cells_4x/{modern,classic}/`) into `sheets/game/`.

Downscales 4x -> 2x and 1x using exact premultiplied-alpha Lanczos (zero edge fringing,
silky soft ground shadow preservation), and writes `sheets/game/gobbard-game-layout.json`
including measured size numbers from `measure_size.py`.

Usage:
  python3 scripts/pack_game_sheets.py
"""
import json
import os
import sys
from pathlib import Path
from PIL import Image

Image.MAX_IMAGE_PIXELS = None

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
WORK = BASE / "work"
GAME_OUT = BASE / "sheets" / "game"
GAME_OUT.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(HERE))
import measure_size as ms


def downscale_premul_lanczos(im: Image.Image, target_w: int, target_h: int) -> Image.Image:
    """Premultiplied-alpha Lanczos downscale for crisp edges and clean soft ground shadows."""
    im = im.convert("RGBA")
    w, h = im.size
    if (w, h) == (target_w, target_h):
        return im.copy()
    r, g, b, a = im.split()
    # Premultiply R, G, B by A/255 in 32-bit float ('F') images
    af = a.convert("F")
    rf = Image.eval(r, float)
    gf = Image.eval(g, float)
    bf = Image.eval(b, float)

    # PIL ImageMath or pure byte/float channels: use ImageChops.multiply on 8-bit? No, keep full float precision!
    from PIL import ImageMath

    pr = ImageMath.lambda_eval(lambda d: d["c"] * (d["a"] / 255.0), c=rf, a=af)
    pg = ImageMath.lambda_eval(lambda d: d["c"] * (d["a"] / 255.0), c=gf, a=af)
    pb = ImageMath.lambda_eval(lambda d: d["c"] * (d["a"] / 255.0), c=bf, a=af)

    pr_s = pr.resize((target_w, target_h), Image.LANCZOS)
    pg_s = pg.resize((target_w, target_h), Image.LANCZOS)
    pb_s = pb.resize((target_w, target_h), Image.LANCZOS)
    a_s = af.resize((target_w, target_h), Image.LANCZOS)

    # Unpremultiply safely where alpha > 0.5 (clamp to [0, 255])
    safe_a = ImageMath.lambda_eval(lambda d: d["a"] * (d["a"] > 0.5) + 1.0 * (d["a"] <= 0.5), a=a_s)
    ur = ImageMath.lambda_eval(lambda d: (d["p"] * 255.0 / d["sa"]) * (d["a"] > 0.5), p=pr_s, sa=safe_a, a=a_s)
    ug = ImageMath.lambda_eval(lambda d: (d["p"] * 255.0 / d["sa"]) * (d["a"] > 0.5), p=pg_s, sa=safe_a, a=a_s)
    ub = ImageMath.lambda_eval(lambda d: (d["p"] * 255.0 / d["sa"]) * (d["a"] > 0.5), p=pb_s, sa=safe_a, a=a_s)

    def to_u8(f_img):
        return ImageMath.lambda_eval(
            lambda d: d["convert"](d["min"](d["max"](d["x"] + 0.5, 0.0), 255.0), "L"),
            x=f_img,
        )

    return Image.merge("RGBA", (to_u8(ur), to_u8(ug), to_u8(ub), to_u8(a_s)))


def pack_body_sheet(look: str):
    cdir = WORK / "game_cells_4x" / look
    meta = json.loads((cdir / "meta.json").read_text())
    w1, h1 = meta["frameWidth"], meta["frameHeight"]
    cols, rows = meta["columns"], meta["rows"]
    w4, h4 = w1 * 4, h1 * 4
    w2, h2 = w1 * 2, h1 * 2

    sh4 = Image.new("RGBA", (cols * w4, rows * h4), (0, 0, 0, 0))
    sh2 = Image.new("RGBA", (cols * w2, rows * h2), (0, 0, 0, 0))
    sh1 = Image.new("RGBA", (cols * w1, rows * h1), (0, 0, 0, 0))

    bdir = cdir / "body"
    for r in range(rows):
        src_r = 0 if r == 12 else r  # Row 12 (idle_loop_0) == Row 0 (idle_stand), byte-identical!
        for c in range(cols):
            cell4 = Image.open(bdir / f"r{src_r:02d}_c{c:02d}.png").convert("RGBA")
            assert cell4.size == (w4, h4), f"Cell {src_r},{c} size {cell4.size} != {(w4, h4)}"
            sh4.paste(cell4, (c * w4, r * h4))
            sh2.paste(downscale_premul_lanczos(cell4, w2, h2), (c * w2, r * h2))
            sh1.paste(downscale_premul_lanczos(cell4, w1, h1), (c * w1, r * h1))

    written = []
    if look == "modern":
        for tag, im in (("gobbard-anim@4x.png", sh4), ("gobbard-anim@2x.png", sh2), ("gobbard-anim.png", sh1)):
            out = GAME_OUT / tag
            im.save(out, optimize=True)
            print(f"WROTE {out} size={im.size} ({out.stat().st_size / 1e6:.2f} MB)")
            written.append(out)
    else:
        for tag, im in (("gobbard@2x.png", sh2), ("gobbard.png", sh1)):
            out = GAME_OUT / tag
            im.save(out, optimize=True)
            print(f"WROTE {out} size={im.size} ({out.stat().st_size / 1e6:.2f} MB)")
            written.append(out)
    return meta


def pack_blob_strip(look: str):
    cdir = WORK / "game_cells_4x" / look
    meta = json.loads((cdir / "meta.json").read_text())
    bw1 = meta["blobCellSize1x"]
    n = meta["blobFrames"]
    bw4, bw2 = bw1 * 4, bw1 * 2

    s4 = Image.new("RGBA", (n * bw4, bw4), (0, 0, 0, 0))
    s2 = Image.new("RGBA", (n * bw2, bw2), (0, 0, 0, 0))
    s1 = Image.new("RGBA", (n * bw1, bw1), (0, 0, 0, 0))

    bdir = cdir / "blob"
    for i in range(n):
        c4 = Image.open(bdir / f"b{i:02d}.png").convert("RGBA")
        assert c4.size == (bw4, bw4), f"Blob cell {i} size {c4.size} != {(bw4, bw4)}"
        s4.paste(c4, (i * bw4, 0))
        s2.paste(downscale_premul_lanczos(c4, bw2, bw2), (i * bw2, 0))
        s1.paste(downscale_premul_lanczos(c4, bw1, bw1), (i * bw1, 0))

    if look == "modern":
        for tag, im in (("gobbard-blob@4x.png", s4), ("gobbard-blob@2x.png", s2), ("gobbard-blob.png", s1)):
            out = GAME_OUT / tag
            im.save(out, optimize=True)
            print(f"WROTE {out} size={im.size} ({out.stat().st_size / 1024:.1f} KB)")
    else:
        out = GAME_OUT / "gobbard-blob-classic.png"
        s1.save(out, optimize=True)
        print(f"WROTE {out} size={s1.size} ({out.stat().st_size / 1024:.1f} KB)")


def main():
    meta_mod = pack_body_sheet("modern")
    pack_blob_strip("modern")
    pack_body_sheet("classic")
    pack_blob_strip("classic")

    # Measure exact size numbers on row 0 of Modern gobbard-anim@4x.png using scripts/measure_size.py
    w1, h1 = meta_mod["frameWidth"], meta_mod["frameHeight"]
    measured = ms.measure("gobbard", GAME_OUT / "gobbard-anim@4x.png", w1, h1, meta_mod["columns"], 0)

    layout = dict(
        frameWidth=w1,
        frameHeight=h1,
        anchorX=meta_mod["anchorX"],
        anchorY=meta_mod["anchorY"],
        columns=meta_mod["columns"],
        rows=meta_mod["rows"],
        directions=meta_mod["directions"],
        directionOffset=meta_mod["directionOffset"],
        headingRule=meta_mod["headingRule"],
        animations=dict(
            idle=dict(first=0, count=1, ticksPerFrame=8),
            walk=dict(first=1, count=6, ticksPerFrame=8),
            attack=dict(first=7, count=5, ticksPerFrame=4),
            idleLoop=dict(first=12, count=8, ticksPerFrame=6),
        ),
        strikeRow=meta_mod["strikeRow"],
        strikeFrame=meta_mod["strikeFrameInAttack"],
        rowTable=meta_mod["rowTable"],
        blob=dict(
            cellWidth=meta_mod["blobCellSize1x"],
            cellHeight=meta_mod["blobCellSize1x"],
            centerX=meta_mod["blobCenter1x"][0],
            centerY=meta_mod["blobCenter1x"][1],
            frames=meta_mod["blobFrames"],
            files=dict(
                modern4x="gobbard-blob@4x.png",
                modern2x="gobbard-blob@2x.png",
                modern1x="gobbard-blob.png",
                classic1x="gobbard-blob-classic.png",
            ),
        ),
        files=dict(
            modern4x="gobbard-anim@4x.png",
            modern2x="gobbard-anim@2x.png",
            modern1x="gobbard-anim.png",
            classic2x="gobbard@2x.png",
            classic1x="gobbard.png",
        ),
        downscaleMethod="premultiplied-alpha Lanczos from 4x Cycles render",
        k_px_per_unit_1x=meta_mod["k_px_per_unit_1x"],
        measuredSize1x=dict(
            frontLeftBox=[round(measured["front"][0], 2), round(measured["front"][1], 2)],
            largestBox=[round(measured["largest"][0], 2), round(measured["largest"][1], 2)],
            meanBodyAreaPx=round(measured["area"], 1),
        ),
    )
    out_json = GAME_OUT / "gobbard-game-layout.json"
    out_json.write_text(json.dumps(layout, indent=2) + "\n")
    print(f"WROTE {out_json}")


if __name__ == "__main__":
    main()
