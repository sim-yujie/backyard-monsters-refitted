"""Pack isolated 4x cells, sharpening after each premultiplied reduction."""
import argparse
import json
import os
os.environ.setdefault("OMP_NUM_THREADS", "2")

from imagequant import quantize_raw_rgba_bytes
import numpy as np
from PIL import Image, ImageFilter, PngImagePlugin

from common import Monster, IDLES, signature


def shadow(m, scale, moving=False):
    """The stand's shadow; `actionShadow` in monster.json replaces it in walk and attack rows."""
    img = Image.new("RGBA", (m.w*scale, m.h*scale))
    if m.layout["movement"] == "fly":
        return img
    cx, cy, rx, ry, peak = (moving and m.config.get("actionShadow")) or m.config.get("shadow") or m.registration["shadow"]
    y, x = (np.indices((img.height, img.width)) + .5) / scale
    radius = np.hypot((x-cx)/rx, (y-cy)/ry)
    t = np.clip((1-radius)/.59, 0, 1)
    border = np.minimum(np.minimum(x, m.w-x), np.minimum(y, m.h-y))
    a = peak * t*t*(3-2*t) * np.clip(border-1, 0, 1)
    img.paste((20, 25, 15, 255), (0, 0, *img.size))
    img.putalpha(Image.fromarray(a.round().astype("uint8")))
    return img


def palette(img):
    indices, rgba = quantize_raw_rgba_bytes(img.tobytes(), *img.size,
                                            dithering_level=.6, max_quality=95)
    pal = Image.frombytes("P", img.size, indices)
    pal.putpalette(rgba, rawmode="RGBA")
    # Dithering can turn empty pixels beside the shadow into alpha 1 or 2.
    clear = pal.convert("RGBA").getchannel("A").tobytes().find(0)
    if clear >= 0:
        swatch = pal.getpixel((clear % pal.width, clear // pal.width))
        pal.paste(swatch, mask=img.getchannel("A").point(lambda a: 255 if a == 0 else 0))
    return pal


def finish(rgb, light=1.16, contrast=1.1, colour=1.1):
    """Lighter, clearer colours for battle size. The same curve for every pixel of every cell, so nothing flickers; whites keep their detail."""
    a = np.asarray(rgb, float)/255
    grey = (a @ [.299, .587, .114])[..., None]
    a = grey+(a-grey)*colour
    a = np.clip((.4+(a-.4)*contrast)*light, 0, None)
    a = np.where(a > .85, .85+.15*np.tanh((a-.85)/.15), a)
    return Image.fromarray((a*255+.5).astype("u1"))


def pack(m, sharpen):
    if (m.cells / "signature").read_text() != signature(m):
        raise ValueError("Cells are stale. Run --final again")
    sheets = {}
    backgrounds = {}
    for s in (4, 2, 1):
        sheets[s] = Image.new("RGBA", (m.cols*m.w*s, (m.rows+IDLES)*m.h*s))
        backgrounds[s] = (shadow(m, s), shadow(m, s, True))
    for r in range(m.rows+IDLES):
        if r == m.rows and not m.perched_idle:
            continue
        for c in range(m.cols):
            path = m.cell(r, c % m.dirs)
            with Image.open(path) as im:
                if im.mode != "RGBA" or im.size != (m.w*4, m.h*4):
                    raise ValueError(f"Bad source {path}")
                for s, sheet in sheets.items():
                    # Pillow resamples RGBA via premultiplied RGBa.
                    body = im.resize(backgrounds[s][0].size, Image.Resampling.LANCZOS)
                    if sharpen:
                        # Avoid pulling transparent black into the silhouette.
                        lit = finish(body.convert("RGB"), **m.config.get("finish", {}))
                        sharp = lit.filter(ImageFilter.UnsharpMask(radius=.85, percent={4: 95, 2: 85, 1: 70}[s], threshold=2))
                        alpha = body.getchannel("A")
                        solid = alpha.point(lambda a: 255 if a == 255 else 0)
                        body = Image.merge("RGBA", (*Image.composite(sharp, lit, solid).split(), alpha))
                    # Shrinking leaves a rim of all but invisible pixels that can reach the cell's edge.
                    body.putalpha(body.getchannel("A").point(lambda a: 0 if a < 3 else a))
                    cell = Image.alpha_composite(backgrounds[s][0 < r < m.rows], body)
                    sheet.paste(cell, (c*m.w*s, r*m.h*s))
    m.sheet(4).parent.mkdir(exist_ok=True)
    for s, sheet in sheets.items():
        indexed = palette(sheet)
        # Copy after dithering so all channels match, even at the seam.
        if not m.perched_idle:
            indexed.paste(indexed.crop((0, 0, sheet.width, m.h*s)), (0, m.rows*m.h*s))
        meta = PngImagePlugin.PngInfo()
        meta.add_text("layout", json.dumps({k: m.layout[k] for k in
                                            ("id", "cellW", "cellH", "anchorX", "anchorY")}))
        meta.add_text("registration", json.dumps(m.ground))
        if s != 4:
            meta.add_text("bymr-copy-of", f"{m.sheet(4).name} {m.sheet(4).stat().st_size}")
        out = m.sheet(s)
        indexed.save(out, pnginfo=meta, compress_level=7)
        print(out.name, indexed.size, out.stat().st_size, "bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("monster")
    parser.add_argument("--no-sharpen", action="store_true")
    args = parser.parse_args()
    pack(Monster(args.monster), not args.no_sharpen)
