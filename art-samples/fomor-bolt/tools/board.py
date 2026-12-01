"""Comparison boards for the lead and neon (STILL MOCK-UPS, not wired): today's real bolt beside the new
pieces laid over the same real 100% still with the shot layer hidden (film-fomor.mjs's plate).

    python3 -I board.py insitu <out.png> <film dir> <run> <still n> <look> <label=cutdir>...
    python3 -I board.py strips <out.png> <look> <label=cutdir>...
    python3 -I board.py parts <out.png> <film dir> <run> <still n> <look> <cutdir> <zoom 1|2>
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lay  # noqa: E402

FONT = None
for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"):
    if os.path.exists(f):
        FONT = ImageFont.truetype(f, 15)
        break
FONT = FONT or ImageFont.load_default()


def label(img, text, h=24):
    out = Image.new("RGB", (img.width, img.height + h), (24, 20, 28))
    out.paste(img, (0, h))
    ImageDraw.Draw(out).text((6, 4), text, fill=(240, 230, 240), font=FONT)
    return out


def kit(cut_dir):
    return {p: lay.frames(cut_dir, p) for p in ("bolt", "launch", "impact")}


def shot_points(film, run, n):
    d = json.load(open(os.path.join(film, run + ".json")))
    s = d["shots"][n]
    shot = s["plateProbe"]["shots"][-1] if s["plateProbe"]["shots"] else s["before"]["shots"][-1]
    return s, tuple(shot["from"]), tuple(shot["to"])


def region(a, b, pad=56):
    x0 = int(min(a[0], b[0]) - pad - 30)
    x1 = int(max(a[0], b[0]) + pad + 30)
    y0 = int(min(a[1], b[1]) - pad - 20)
    y1 = int(max(a[1], b[1]) + pad)
    return x0, y0, x1, y1


def still_mock(plate, k, look, a, b, ages=(3, 8, 19)):
    """The plate with a launch, a bolt in flight and an impact (three shots at the given ages)."""
    base = plate.copy()
    for age in ages:
        lay.lay_shot(base, k, look, a, b, age)
    return base


def insitu(out, film, run, n, look, takes):
    s, a, b = shot_points(film, run, n)
    box = region(a, b)
    today = Image.open(os.path.join(film, s["name"])).convert("RGB").crop(box)
    plate = Image.open(os.path.join(film, s["plate"])).convert("RGB")
    cols = [("Today (real still)", today)]
    for name, cut in takes:
        cols.append((name, still_mock(plate, kit(cut), look, a, b).crop(box)))
    tiles = []
    for name, img in cols:
        big = img.resize((img.width * 2, img.height * 2), Image.LANCZOS)
        both = Image.new("RGB", (img.width + big.width + 8, big.height), (24, 20, 28))
        both.paste(img, (0, 0))
        both.paste(big, (img.width + 8, 0))
        tiles.append(label(both, f"{name}  |  100% (left), 2x enlarged (right)"))
    W = max(t.width for t in tiles)
    sheet = Image.new("RGB", (W * 2 + 8, (len(tiles) + 1) // 2 * (tiles[0].height + 8)), (24, 20, 28))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 2) * (W + 8), (i // 2) * (t.height + 8)))
    sheet = label(sheet, f"STILL MOCK-UP, not wired: Fomor's bolt, {look}, laid over a real 100% still ({run}). Launch at the mouth, bolt mid-flight, impact at the target.", 28)
    sheet.save(out)
    print(out, sheet.size)


def strips(out, look, takes, ground=(92, 74, 44)):
    rows = []
    for name, cut in takes:
        k = kit(cut)
        cell = 96
        img = Image.new("RGB", (cell * 6, cell * 3), ground)
        for r, part in enumerate(("bolt", "launch", "impact")):
            for i, f in enumerate(k[part]):
                lay.place(img, f, look, lay.SIZES[part] * 2, (i * cell + cell / 2, r * cell + cell / 2), t=i / 5)
        rows.append(label(img, f"{name}: bolt loop / launch / impact, tinted as the game would, 2x game size"))
    W = max(r.width for r in rows)
    sheet = Image.new("RGB", (W * 2 + 8, (len(rows) + 1) // 2 * (rows[0].height + 8)), (24, 20, 28))
    for i, r in enumerate(rows):
        sheet.paste(r, ((i % 2) * (W + 8), (i // 2) * (r.height + 8)))
    sheet.save(out)
    print(out, sheet.size)


def parts(out, film, run, n, look, cut, zoom):
    """Today | New at `zoom` (1 = true on-screen size): the whole path, then the launch, a bolt in flight and
    the impact, each in its own crop."""
    s, a, b = shot_points(film, run, n)
    box = region(a, b)
    today = Image.open(os.path.join(film, s["name"])).convert("RGB")
    new = still_mock(Image.open(os.path.join(film, s["plate"])).convert("RGB"), kit(cut), look, a, b)
    mid = lay.flight_point(a, b, 8)
    lead = lay.SIZES["launch"] * lay.LAUNCH_LEAD
    spots = [("launch", (a[0], a[1] + lead / 2)), ("flight", mid), ("impact", b)]
    r = 30
    rows = []
    for name, img in (("Today (real still)", today), ("New (still mock-up)", new)):
        tiles = [img.crop(box)]
        if img is new:
            # Today's shots are wherever they were at that moment, so only the new row gets part crops.
            tiles += [img.crop((round(x - r), round(y - r), round(x + r), round(y + r))) for _, (x, y) in spots]
        tiles = [t.resize((t.width * zoom, t.height * zoom), Image.LANCZOS) for t in tiles]
        h = max(t.height for t in tiles)
        row = Image.new("RGB", (max(1180, sum(t.width for t in tiles) + 8 * len(tiles)), h), (24, 20, 28))
        x = 0
        for t in tiles:
            row.paste(t, (x, 0))
            x += t.width + 8
        rows.append(label(row, f"{name}:  whole path" + ("  |  launch  |  bolt in flight  |  impact" if img is new else "")))
    sheet = Image.new("RGB", (max(1180, max(r_.width for r_ in rows)), sum(r_.height for r_ in rows) + 8), (24, 20, 28))
    y = 0
    for r_ in rows:
        sheet.paste(r_, (0, y))
        y += r_.height + 8
    size = "true on-screen size (100% zoom)" if zoom == 1 else f"{zoom}x enlarged"
    sheet = label(sheet, f"STILL MOCK-UP, not wired | Fomor's bolt, {look} | {size} | {run} | the same moment: today's still vs its plate with the new pieces", 28)
    sheet.save(out)
    print(out, sheet.size)


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "insitu":
        out, film, run, n, look = sys.argv[2:7]
        takes = [t.split("=", 1) for t in sys.argv[7:]]
        insitu(out, film, run, int(n), look, takes)
    elif mode == "parts":
        out, film, run, n, look, cut, zoom = sys.argv[2:9]
        parts(out, film, run, int(n), look, cut, int(zoom))
    else:
        out, look = sys.argv[2:4]
        takes = [t.split("=", 1) for t in sys.argv[4:]]
        strips(out, look, takes)
