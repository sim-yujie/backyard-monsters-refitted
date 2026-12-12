"""sheet2.py : round 2's sheets (owner desk and Codex sol), all at the game's @2x unless said.

    python sheet2.py set   OUT [names...]   the set at game size (@2x) beside the Taj Mahal Wonder and Twig Snapper L10
    python sheet2.py close OUT [names...]   each landmark at 4 render px per game px (detail)
    python sheet2.py redo  OUT               the REDO four: round 1 (from its desk card) | round 2 Modern | round 2 Classic
    python sheet2.py final OUT [names...]   the IN ones finished: Modern | Classic, at @2x and 1x, with the references
Run with: uv run --with numpy --with pillow python -I sheet2.py ...
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
REPO = ROOT.parent.parent
ASSETS = REPO / "server/public/assets/buildings"
YARD = (82, 112, 34)            # the Modern yard's grass, measured from round 1's in-game shot
INK = (30, 28, 24)
PAPER = (246, 242, 232)
TITLES = dict(colosseum="Colosseum", stonehenge="Stonehenge", stbasil="St Basil's Cathedral", angkor="Angkor Wat",
              pisa="Leaning Tower of Pisa", parthenon="Parthenon", himeji="Himeji Castle",
              templeheaven="Temple of Heaven")
ALL = ["colosseum", "stonehenge", "stbasil", "angkor", "pisa", "parthenon", "himeji", "templeheaven"]


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    try:
        return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/{name}", size)
    except OSError:
        return ImageFont.load_default()


def render_at(name, scale=2.0, what="styled"):
    fr = json.loads((ROOT / "render" / name / "frame-styled.json").read_text())
    im = Image.open(ROOT / "render" / name / f"{what}.png").convert("RGBA")
    k = fr["k"]
    im = im.resize((round(im.width * scale / k), round(im.height * scale / k)), Image.LANCZOS)
    return im.crop(im.getbbox()), fr


def refs(scale=2.0):
    taj = Image.open(ASSETS / "decorations/wonders/taj-mahal.modern@2x.webp").convert("RGBA")
    twig = Image.open(ASSETS / "twigsnapper.v2/body.3d10@2x.webp").convert("RGBA")
    out = []
    for im in (taj, twig):
        im = im.crop(im.getbbox())
        if scale != 2.0:
            im = im.resize((round(im.width * scale / 2), round(im.height * scale / 2)), Image.LANCZOS)
        out.append(im)
    return out


def strip(items, labels, gap=28, bg=YARD, label_h=34, pad=20):
    w = sum(i.width for i in items) + gap * (len(items) + 1)
    h = max(i.height for i in items) + label_h + pad * 2
    im = Image.new("RGBA", (w, h), bg + (255,))
    g = ImageDraw.Draw(im)
    x = gap
    for it, lab in zip(items, labels):
        im.alpha_composite(it, (x, h - label_h - pad - it.height))
        g.text((x, h - label_h + 4), lab, font=font(15), fill=(240, 240, 230))
        x += it.width + gap
    return im


def titled(im, title, sub=None):
    top = 70 if sub else 46
    out = Image.new("RGBA", (im.width + 40, im.height + top + 20), PAPER + (255,))
    g = ImageDraw.Draw(out)
    g.text((20, 10), title, font=font(26, True), fill=INK)
    if sub:
        g.text((20, 44), sub, font=font(15), fill=INK)
    out.alpha_composite(im, (20, top))
    return out


def stack(ims, gap=16):
    w = max(i.width for i in ims)
    out = Image.new("RGBA", (w, sum(i.height for i in ims) + gap * (len(ims) - 1)), PAPER + (255,))
    y = 0
    for i in ims:
        out.alpha_composite(i, (0, y))
        y += i.height + gap
    return out


def set_sheet(out, names):
    taj, twig = refs()
    items, labs = [], []
    for n in names:
        im, fr = render_at(n)
        items.append(im)
        labs.append(f"{TITLES[n]} ({fr['size']:.0f})")
    rows = [strip(items[:4] + [taj, twig], labs[:4] + ["Taj Mahal (70)", "Twig Snapper L10"]),
            strip(items[4:] + [taj, twig], labs[4:] + ["Taj Mahal (70)", "Twig Snapper L10"])]
    titled(stack(rows), "Glimmer landmarks, round 2: the set at game size (@2x), on the yard's grass",
           "Footprint in brackets. Taj Mahal Wonder and Twig Snapper L10 = real game art, same scale.").save(out)


def close_sheet(out, names):
    ims = []
    for n in names:
        im, fr = render_at(n, 4.0)
        ims.append(strip([im], [f"{TITLES[n]} at 2x the @2x size (detail)"]))
    rows = [ims[i:i + 2] for i in range(0, len(ims), 2)]
    rr = []
    for r in rows:
        w = sum(i.width for i in r) + 16 * (len(r) - 1)
        o = Image.new("RGBA", (w, max(i.height for i in r)), PAPER + (255,))
        x = 0
        for i in r:
            o.alpha_composite(i, (x, 0))
            x += i.width + 16
        rr.append(o)
    titled(stack(rr), "Round 2 close-ups (4 render px per game px)").save(out)


CLASSIC = ROOT / "classic" / "out2"
SLUG = dict(colosseum="colosseum", stonehenge="stonehenge", stbasil="st-basils", angkor="angkor-wat",
            pisa="pisa-tower", parthenon="parthenon", himeji="himeji-castle", templeheaven="temple-of-heaven")


def classic_at(name, scale=2.0):
    f = CLASSIC / f"{SLUG[name]}@2x.png"
    if not f.exists():
        return None
    im = Image.open(f).convert("RGBA")
    if scale != 2.0:
        im = im.resize((round(im.width * scale / 2), round(im.height * scale / 2)), Image.LANCZOS)
    return im.crop(im.getbbox())


def placeholder(w, h, text):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((10, h // 2), text, font=font(16), fill=(240, 240, 230))
    return im


def card_panel(name):
    """Round 1's panel 3 (styled beside the Taj Mahal and Twig Snapper, one scale) from its desk card."""
    card = Image.open(ROOT / "sheets" / f"card-{name}.png").convert("RGBA")
    return card.crop((690, 110, 1260, 421))


def fit_box(im, w, h):
    k = min(1.0, w / im.width, h / im.height)
    return im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)


def redo_sheet(out, names):
    taj, twig = refs()
    blocks = []
    for n in names:
        m, fr = render_at(n)
        r1 = card_panel(n)
        r2 = fit_box(strip([m, taj, twig], ["", "", ""], gap=24, label_h=0), 560, 300)
        top = Image.new("RGBA", (r1.width + r2.width + 60, max(r1.height, r2.height) + 30), PAPER + (255,))
        g = ImageDraw.Draw(top)
        g.text((0, 0), "Round 1 (its desk card, as judged)", font=font(15, True), fill=INK)
        g.text((r1.width + 40, 0), "Round 2, same layout and scale rule", font=font(15, True), fill=INK)
        top.alpha_composite(r1, (0, 24))
        top.alpha_composite(r2, (r1.width + 40, 24))
        c = classic_at(n) or placeholder(m.width, m.height, "Classic: not made yet")
        big = strip([m, c, taj, twig], [f"Round 2 Modern ({fr['size']:.0f})", "Round 2 Classic", "Taj Mahal (70)",
                                        "Twig Snapper L10"])
        blocks.append(titled(stack([top, big]), TITLES[n], "Bottom row at the game's @2x, on the yard's grass."))
    titled(stack(blocks), "REDO four: round 1 vs round 2 (the owner picks 2)").save(out)


def final_sheet(out, names):
    taj, twig = refs()
    blocks = []
    for n in names:
        m, fr = render_at(n)
        c = classic_at(n) or placeholder(m.width, m.height, "Classic: not made yet")
        m1, _ = render_at(n, 1.0)
        c1 = classic_at(n, 1.0) or placeholder(m1.width, m1.height, "-")
        t1, w1 = refs(1.0)
        row2 = strip([m, c, taj, twig], [f"Modern @2x ({fr['size']:.0f})", "Classic @2x", "Taj Mahal (70)",
                                         "Twig Snapper L10"])
        row1 = strip([m1, c1, t1, w1], ["Modern 1x", "Classic 1x", "Taj 1x", "Twig 1x"], label_h=30)
        blocks.append(titled(stack([row2, row1]), TITLES[n]))
    titled(stack(blocks), "Glimmer landmarks IN: finished, Modern and Classic",
           "On the yard's grass, beside real game art at the same scale.").save(out)


if __name__ == "__main__":
    cmd, out = sys.argv[1], sys.argv[2]
    names = sys.argv[3:] or ALL
    if cmd == "redo" and not sys.argv[3:]:
        names = ["pisa", "parthenon", "himeji", "templeheaven"]
    dict(set=set_sheet, close=close_sheet, redo=redo_sheet, final=final_sheet)[cmd](out, names)
