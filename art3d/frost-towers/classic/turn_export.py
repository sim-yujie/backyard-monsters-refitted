"""turn_export.py : the Classic game files of the two turning Frostmaw towers from `render_classic.sh`'s renders,
in exactly the Modern format (`game/mortar_export.py`, `game/lance_export.py`): same boxes, cells, grids, pivots and
aims (the re-render is the same geometry, only its look changes), so the rows equal the Modern ones but for the
names. Every render goes through `grade.py` (full size, before it is shrunk) first.

    uv run --no-project --with numpy --with pillow python -I turn_export.py mortar|lance

Per tier <n>, beside the Modern files in server/public/assets/buildings/<folder>/:
  top.c<n>@2x.webp, body.c<n>@2x.webp, turret.c<n>.g8@2x.webp (32 headings, 8 a row), fire.c<n>.g16@2x.webp (the
  fire poses x 32 headings, 16 a row), top.c<n>.damaged@2x.webp; and one top.c1.destroyed@2x.webp.
Shadows: the Modern ones (same silhouettes; the damaged looks use the Modern seeds), but the destroyed wreck, which has
its own seed, gets its own stand-in shadow (shadow.c1.destroyed.jpg, `game/shadows.py`'s rule).
Rows into rows/<folder>.jsonl; the check against the Modern rows is printed.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
import grade as GR  # noqa: E402

WHAT = sys.argv[1]
NAME = {"mortar": "snowballmortar", "lance": "iciclelance"}[WHAT]
OUTDIR = ROOT / "server/public/assets/buildings" / NAME
RENDER = HERE / "render" / WHAT
STATES = HERE / "render" / f"{WHAT}-states"
STATE_FRAME = {"mortar": (-60, -84), "lance": (-70, -150)}[WHAT]
STATE_K = 8
FIRE_POSES = {"mortar": (9, 12, 28, 36, 45), "lance": (17, 24, 39)}[WHAT]
MAX_W = 4096
MROWS = [json.loads(l) for l in (HERE.parent / "game/rows" / f"{NAME}.jsonl").read_text().splitlines()]


def load(p, k=4, grade=WHAT):
    a = np.asarray(Image.open(p).convert("RGBA")).astype("float64") / 255
    return GR.grade(a, grade, k).astype("float32")


def resize_pm(a, size):
    p = a.copy()
    p[..., :3] *= p[..., 3:]
    ch = [np.asarray(Image.fromarray(p[..., i], "F").resize(size, Image.LANCZOS)) for i in range(4)]
    o = np.dstack(ch)
    al = np.clip(o[..., 3:], 0, 1)
    rgb = np.where(al > 0, o[..., :3] / np.maximum(al, 1e-4), 0)
    return Image.fromarray((np.dstack([np.clip(rgb, 0, 1), al]) * 255 + 0.5).astype("uint8"), "RGBA")


def save(im, path):
    im.save(path, "WEBP", quality=90, alpha_quality=100, method=6)


def bbox(alpha, k, floor=2 / 255):
    ys, xs = np.nonzero(alpha > floor)
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    return x0 // k * k, y0 // k * k, -(-x1 // k) * k, -(-y1 // k) * k


def even(box, k, shape):
    x0, y0, x1, y1 = box
    x1 += (x1 - x0) // k % 2 * k
    y1 += (y1 - y0) // k % 2 * k
    assert x1 <= shape[1] and y1 <= shape[0], box
    return x0, y0, x1, y1


def picture(a, box, k, file, fx, fy):
    x0, y0, x1, y1 = box
    save(resize_pm(a[y0:y1, x0:x1], ((x1 - x0) * 2 // k, (y1 - y0) * 2 // k)), OUTDIR / file)
    return [file, fx + x0 // k, fy + y0 // k]


def strip(cells, k, file, fx, fy, columns):
    u = np.zeros(cells[0].shape[:2], bool)
    for c in cells:
        u |= c[..., 3] > 2 / 255
    x0, y0, x1, y1 = even(bbox(u.astype("float32"), k, 0.5), k, u.shape)
    w, h = (x1 - x0) * 2 // k, (y1 - y0) * 2 // k
    assert columns * w <= MAX_W, (file, w)
    sheet = Image.new("RGBA", (w * columns, h * -(-len(cells) // columns)), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.paste(resize_pm(c[y0:y1, x0:x1], (w, h)), ((i % columns) * w, (i // columns) * h))
    save(sheet, OUTDIR / file)
    return [file, fx + x0 // k, fy + y0 // k, w // 2, h // 2, len(cells)]


def stand_in_shadow(top, out):
    """game/shadows.py tower_shadow(): the 1x silhouette leaned back and flattened onto its lowest line, blurred."""
    file, tx, ty = top
    two = Image.open(OUTDIR / file).convert("RGBA")
    one = two.convert("RGBa").resize((two.width // 2, two.height // 2), Image.LANCZOS).convert("RGBA")
    pad = 8
    al = np.pad(np.asarray(one)[..., 3].astype(float) / 255, ((pad, pad), (pad, 0)))
    bot = int(np.where(al.max(1) > 0.5)[0].max())
    h, w = al.shape
    a = np.zeros((h, w + h), "uint8")
    a[:, :w] = (al * 255).astype("uint8")
    sq = Image.fromarray(a).transform((w + h, h), Image.AFFINE, (1, 0.9, -0.9 * bot, 0, 1 / 0.35, bot - bot / 0.35), Image.BILINEAR)
    sh = np.asarray(sq.filter(ImageFilter.GaussianBlur(3))).astype(float) / 255
    ys, xs = np.where(sh > 0.02)
    sx0, sy0, sx1, sy1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    mult = (255 * (1 - 0.45 * sh[sy0:sy1, sx0:sx1])).round().astype("uint8")
    Image.fromarray(mult).convert("RGB").save(OUTDIR / out, "JPEG", quality=85, optimize=True)
    return [out, int(tx - pad + sx0), int(ty - pad + sy0)]


def state(file_in, file_out):
    a = load(STATES / file_in, STATE_K, f"{WHAT}-states")
    return picture(a, bbox(a[..., 3], STATE_K), STATE_K, file_out, *STATE_FRAME)


ONLY_STATES = "--states" in sys.argv     # redo the damaged and destroyed looks only (the rows file is rebuilt from it)
rows = [json.loads(l) for l in (HERE / "rows" / f"{NAME}.jsonl").read_text().splitlines() if "state" not in l] if ONLY_STATES else []
for t in (1, 2, 3):
    if ONLY_STATES:
        md = next(r for r in MROWS if r.get("state") == "damaged" and r["level"] == t)
        rows.append(dict(building=NAME, level=t, state="damaged", top=state(f"L{t}-damaged-alone.png", f"top.c{t}.damaged@2x.webp"),
                         shadow=md["shadow"]))
        continue
    d = RENDER / f"t{t}"
    meta = json.loads((d / "meta.json").read_text())
    k = meta["k"]
    fx, fy = meta["frame"][0], meta["frame"][1]
    cx, cy = meta.get("cell_frame", meta["frame"])[:2]
    whole, body = load(d / "whole.png"), load(d / "body.png")
    m = next(r for r in MROWS if r.get("tier") == t and "state" not in r)
    row = dict(building=NAME, tier=t, level=t)
    row["top"] = picture(whole, bbox(whole[..., 3], k), k, f"top.c{t}@2x.webp", fx, fy)
    row["shadow"] = m["shadow"]
    tb = picture(body, bbox(body[..., 3], k), k, f"body.c{t}@2x.webp", fx, fy)
    turret = strip([load(d / f"cell-p00-h{h:02d}.png") for h in range(32)], k, f"turret.c{t}.g8@2x.webp", cx, cy, 8)
    fire = strip([load(d / f"cell-p{p:02d}-h{h:02d}.png") for p in FIRE_POSES for h in range(32)], k,
                 f"fire.c{t}.g16@2x.webp", cx, cy, 16)
    row["turret"] = dict(m["turret"], body=tb, strip=turret)
    row["fire"] = dict(m["fire"], strip=fire)
    md = next(r for r in MROWS if r.get("state") == "damaged" and r["level"] == t)
    rows.append(row)
    rows.append(dict(building=NAME, level=t, state="damaged", top=state(f"L{t}-damaged-alone.png", f"top.c{t}.damaged@2x.webp"),
                     shadow=md["shadow"]))
    same = lambda a, b: a[1:] == b[1:]  # noqa: E731
    print(f"t{t}", "top", row["top"], "same box as Modern" if same(row["top"], m["top"]) else f"MODERN {m['top']}",
          "| body", "same" if same(tb, m["turret"]["body"]) else f"MODERN {m['turret']['body']}",
          "| turret", "same" if same(turret, m["turret"]["strip"]) else f"{turret} MODERN {m['turret']['strip']}",
          "| fire", "same" if same(fire, m["fire"]["strip"]) else f"{fire} MODERN {m['fire']['strip']}",
          "| damaged", rows[-1]["top"], "MODERN", md["top"])
dead_top = state("L1-destroyed-alone.png", "top.c1.destroyed@2x.webp")
rows.append(dict(building=NAME, level=1, state="destroyed", top=dead_top, shadow=stand_in_shadow(dead_top, "shadow.c1.destroyed.jpg")))
print("destroyed", rows[-1])
(HERE / "rows").mkdir(exist_ok=True)
(HERE / "rows" / f"{NAME}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
for r in rows:
    files = [r["top"][0]] + ([r["turret"]["body"][0], r["turret"]["strip"][0], r["fire"]["strip"][0]] if "turret" in r else [])
    print(r.get("state", f"t{r['level']}"), {f: (OUTDIR / f).stat().st_size for f in files})
