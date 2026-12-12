"""sheet.py : the desk pictures for the landmark candidates (owner picks 6) and the two proofs.

    python -I sheet.py      -> ../sheets/card-<name>.png (one per candidate), ../sheets/candidates.png (all ten),
                               ../sheets/proof-<name>.png (the two proofs), ../sheets/in-game.png

A card: the OSM base shape seen from above (plans/<name>.png), the OSM shape alone in clay at the game camera
(render/<name>/plain.png), the quick styled model at the game camera beside a real game decoration of the same
footprint (the Taj Mahal Wonder, size 70) and a real 3D building (Twig Snapper level 10), all at the game's @2x
scale, and the facts.
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
REPO = ROOT.parents[1]
ASSETS = REPO / "server/public/assets/buildings"
OUT = ROOT / "sheets"
BG = (104, 140, 52)
INK = (30, 28, 24)

# name: footprint, price (Glimmers), doubts. Facts (title, place, year, OSM id) come from parts/<name>.json.
FACTS = {
    "colosseum": (90, 750, "Italy's heritage code (arts. 107-108) lets the state charge for commercial pictures of "
                           "state monuments (used in court for Michelangelo's David, 2023). Low risk for a stylised "
                           "game model, but ask before shipping."),
    "stonehenge": (70, 500, "None found."),
    "parthenon": (70, 500, "Greek antiquities law (3028/2002) asks permission/fees for commercial copies of "
                           "monuments. Same kind of low risk as Italy; ask before shipping."),
    "stbasil": (70, 600, "None found (built 1555-61)."),
    "angkor": (90, 750, "None legal. It is on Cambodia's flag and a sacred site; we already sell the Cambodian flag."),
    "badaling": (70, 500, "None found (Ming wall)."),
    "towerbridge": (70, 600, "The City of London holds 'Tower Bridge' name trademarks for goods; the 1894 design is "
                             "free to show. Check the name before shipping."),
    "himeji": (70, 600, "None found (1609). OSM has outlines only: the roofs are hand-made."),
    "templeheaven": (70, 500, "None found (hall rebuilt 1889-96). OSM has the hall's outline only: terraces and roofs "
                              "are hand-made."),
    "pisa": (40, 350, "Same Italian heritage-code question as the Colosseum (the tower belongs to a church "
                      "foundation, so likely less)."),
}
ORDER = ["colosseum", "stonehenge", "stbasil", "pisa", "parthenon", "angkor", "towerbridge", "himeji",
         "templeheaven", "badaling"]


def font(size, bold=False):
    f = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(f, size)


def at2x(path, k):
    """A render made at k px per game px, scaled to the game's @2x."""
    im = Image.open(path).convert("RGBA")
    im = im.resize((round(im.width * 2 / k), round(im.height * 2 / k)), Image.LANCZOS)
    return im.crop(im.getbbox())


def wrap(text, f, width, draw):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=f) > width:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    return lines


def reference_pair():
    taj = Image.open(ASSETS / "decorations/wonders/taj-mahal.modern@2x.webp").convert("RGBA")
    twig = Image.open(ASSETS / "twigsnapper.v2/body.3d10@2x.webp").convert("RGBA")
    return taj.crop(taj.getbbox()), twig.crop(twig.getbbox())


def card(name):
    d = json.loads((ROOT / "parts" / f"{name}.json").read_text())
    size, price, doubt = FACTS[name]
    fr = json.loads((ROOT / "render" / name / "frame-styled.json").read_text())
    styled = at2x(ROOT / "render" / name / "styled.png", fr["k"])
    frp = json.loads((ROOT / "render" / name / "frame-plain.json").read_text())
    plain = at2x(ROOT / "render" / name / "plain.png", frp["k"])
    plan = Image.open(ROOT / "plans" / f"{name}.png").convert("RGBA").resize((300, 300))
    taj, twig = reference_pair()
    W, H = 1500, 470
    im = Image.new("RGBA", (W, H), (246, 242, 232, 255))
    g = ImageDraw.Draw(im)
    g.text((20, 14), f"{d['title']}", font=font(30, True), fill=INK)
    g.text((20, 54), f"{d['where']}  ·  built {d['built']}  ·  OSM {d['osm']}", font=font(18), fill=INK)
    im.alpha_composite(plan, (20, 120))
    g.text((20, 426), "1. OSM shape from above", font=font(16), fill=INK)
    # 2: plain, on grass
    box = Image.new("RGBA", (330, 300), BG + (255,))
    p = plain.copy()
    p.thumbnail((320, 290))
    box.alpha_composite(p, ((330 - p.width) // 2, 300 - p.height - 5))
    im.alpha_composite(box, (340, 120))
    g.text((340, 426), "2. OSM shape alone, game camera", font=font(16), fill=INK)
    # 3: styled beside the references at one scale
    row = [styled, taj, twig]
    gap = 24
    rw = sum(x.width for x in row) + gap * 4
    rh = max(x.height for x in row) + 40
    strip = Image.new("RGBA", (rw, rh), BG + (255,))
    x = gap
    for r in row:
        strip.alpha_composite(r, (x, rh - r.height - 20))
        x += r.width + gap
    k = min(1.0, 560 / strip.width, 300 / strip.height)
    strip = strip.resize((round(strip.width * k), round(strip.height * k)), Image.LANCZOS)
    im.alpha_composite(strip, (690, 120 + 300 - strip.height))
    g.text((690, 426), f"3. Styled (Modern 3D), next to the Taj Mahal Wonder (size 70) and Twig Snapper L10, one "
                       f"scale", font=font(16), fill=INK)
    # facts
    tx = 1270
    g.text((tx, 120), "Proposed", font=font(18, True), fill=INK)
    g.text((tx, 146), f"Footprint {size}", font=font(18), fill=INK)
    g.text((tx, 172), f"{price} Glimmers", font=font(18), fill=INK)
    g.text((tx, 210), "Doubts", font=font(18, True), fill=INK)
    y = 236
    for line in wrap(doubt, font(15), W - tx - 16, g):
        g.text((tx, y), line, font=font(15), fill=INK)
        y += 19
    src = "Aleph" if d["source_kind"] == "aleph" else "OSM API"
    g.text((W - 420, 20), f"Shape: © OpenStreetMap contributors ({src})", font=font(14), fill=(90, 86, 80))
    g.text((W - 420, 40), f"rendered at footprint {fr['size']:.0f}", font=font(14), fill=(90, 86, 80))
    return im


def proof(name):
    """OSM plan -> OSM alone -> Modern game file (2x and 3x of 1x) -> Classic idea (Codex)."""
    d = json.loads((ROOT / "parts" / f"{name}.json").read_text())
    plan = Image.open(ROOT / "plans" / f"{name}.png").convert("RGBA").resize((340, 340))
    frp = json.loads((ROOT / "render" / name / "frame-plain.json").read_text())
    plain = at2x(ROOT / "render" / name / "plain.png", frp["k"])
    modern = Image.open(ROOT / "game" / name / f"{name}.modern@2x.webp").convert("RGBA")
    classic = Image.open(ROOT / "classic" / "out" / f"{name}@2x.png").convert("RGBA")
    big = lambda im, k: im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    src = "Aleph" if d["source_kind"] == "aleph" else "OSM API"
    tiles = [(plan, f"1. OSM shape ({src})"), (big(plain, 1.5), "2. OSM shape alone, game camera"),
             (big(modern, 1.5), "3. Modern 3D (Blender), game file, 3x"), (big(classic, 1.5), "4. Classic idea (Codex paint), 3x")]
    W = sum(t.width for t, _ in tiles) + 40 * (len(tiles) + 1)
    H = max(t.height for t, _ in tiles) + 130
    im = Image.new("RGBA", (W, H), (246, 242, 232, 255))
    g = ImageDraw.Draw(im)
    g.text((20, 14), f"{d['title']}: the whole method", font=font(30, True), fill=INK)
    x = 40
    for t, label in tiles:
        box = Image.new("RGBA", t.size, BG + (255,)) if label[0] != "1" else Image.new("RGBA", t.size, (0, 0, 0, 0))
        box.alpha_composite(t)
        im.alpha_composite(box, (x, H - 50 - t.height))
        g.text((x, H - 40), label, font=font(16), fill=INK)
        x += t.width + 40
    g.text((W - 330, 20), "Shape: © OpenStreetMap contributors", font=font(14), fill=(90, 86, 80))
    return im


def main():
    OUT.mkdir(exist_ok=True)
    cards = []
    for n in ORDER:
        c = card(n)
        c.convert("RGB").save(OUT / f"card-{n}.png")
        cards.append(c)
    W = cards[0].width
    allim = Image.new("RGB", (W, sum(c.height + 10 for c in cards)), (200, 196, 186))
    y = 0
    for c in cards:
        allim.paste(c.convert("RGB"), (0, y))
        y += c.height + 10
    allim.save(OUT / "candidates.png")
    for n in ("colosseum", "stonehenge"):
        proof(n).convert("RGB").save(OUT / f"proof-{n}.png")
    print("sheets in", OUT)


main()
