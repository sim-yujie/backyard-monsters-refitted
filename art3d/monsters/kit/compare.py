"""Side by side stills. Use identical turf under each pair."""
import sys
from PIL import Image

from common import ASSETS, KIT, IDLES, Monster

GRASS = (96, 130, 70)


def grass(size, scale):
    tile = Image.open(ASSETS / "yardbg/grass/2174_isograss1_isograss1.png").convert("RGB")
    tile = Image.blend(Image.new("RGB", tile.size, GRASS), tile, .42)
    tile = tile.resize((tile.width*scale, tile.height*scale), Image.Resampling.BICUBIC)
    bg = Image.new("RGB", size)
    for y in range(0, size[1], tile.height):
        for x in range(0, size[0], tile.width):
            bg.paste(tile, (x, y))
    return bg


def pair(m, scale, sheets, row, cols):
    w, h = m.w*scale, m.h*scale
    strip = grass((w*len(cols), h), scale)
    result = Image.new("RGB", (strip.width, h*2))
    for i, sheet in enumerate(sheets):
        result.paste(strip, (0, i*h))
        for j, c in enumerate(cols):
            cell = m.crop(sheet, scale, row, c, painting=i == 0)
            result.paste(cell, (j*w, i*h), cell)
    return result


def stack(images):
    result = Image.new("RGB", (max(im.width for im in images),
                               sum(im.height+4 for im in images)-4), (38, 50, 32))
    y = 0
    for im in images:
        result.paste(im, (0, y))
        y += im.height + 4
    return result


def portrait(m):
    path = KIT.parent / "refs" / m.config.get("portraitId", m.layout["id"]) / "portrait.png"
    if path.exists():
        design = Image.open(path).convert("RGB")
    else:
        path = KIT.parents[2] / "web/public/portraits" / (m.layout["id"].replace("Gold", "") + ".webp")
        if not path.exists():
            print("No portrait for", m.layout["id"])
            return
        design = Image.open(path).convert("RGB")
    c = m.config.get("portraitCol", round(3*m.dirs/8))
    hero = Image.open(m.work / "hero" / m.cell(0, c).name).convert("RGBA").resize((1200, 1200), Image.Resampling.LANCZOS)
    out = Image.new("RGB", (2400, 1200), (165, 162, 145))
    design = design.resize((1200, round(1200*design.height/design.width)), Image.Resampling.LANCZOS)
    out.paste(design, (0, (1200-design.height)//2))
    out.paste(hero, (1200, 0), hero)
    out.save(m.work / "portrait-vs-3d.png")


def compare(m):
    for s in (1, 4):
        sheets = [Image.open(m.sheet(s, p)).convert("RGBA") for p in (True, False)]
        turn = pair(m, s, sheets, 0, range(m.dirs))
        if s == 1:
            parts = [turn]
            for i in range(3):
                part = turn.crop((i*m.dirs//3*m.w, 0, (i+1)*m.dirs//3*m.w, turn.height))
                parts.append(part.resize((3*part.width, 3*part.height), Image.Resampling.NEAREST))
            stack(parts).save(m.work / "compare-1x.png")
        else:
            turn.save(m.work / "compare-4x-turn.png")
            cols = [i*m.dirs//8 for i in range(8)]
            for start in range(0, m.rows+IDLES, 4):
                parts = [pair(m, s, sheets, r, cols) for r in range(start, start+4)]
                stack(parts).save(m.work / f"compare-4x-rows-{start:02d}.png")
    portrait(m)
    print(m.work)


if __name__ == "__main__":
    compare(Monster(sys.argv[1]))
