"""mortar_export.py : the Snowball Mortar's game files from mortar_game.py's renders, in the turning 3D towers' format
(`TierTurret` in buildingArtTiers.ts, as export3d.py writes the Cannon's), into server/public/assets/buildings/
snowballmortar/, and its rows into game/rows/snowballmortar.jsonl.

    uv run --no-project --with numpy --with pillow python -I mortar_export.py

Per tier <n>:
- `top.t<n>@2x.webp`  the whole mortar at rest (loaded, cocked, facing cell 29), for icons and the placing ghost
- `body.t<n>@2x.webp` the base with the turret taken off
- `turret.t<n>.g8@2x.webp` the idle turret, loaded and cocked: 32 cells, one per heading (cell k faces ground bearing
  11.25 k), wrapped 8 a row (`grid` 8, as the Aerial Defense's, Railgun's and Magma Tower's `.g8` strips: 32 cells
  of 72 px would pass 4096 px at @2x): the existing turret format, so the Cannon's code turns it as it is
- `fire.t<n>.g16@2x.webp` the throw and the reload: 5 poses (neon frames 9, 12, 28, 36, 45) of the same 32
  headings, cell `pose * 32 + heading`, wrapped 16 a row, all cut round the same pivot; FIRE_TIMELINE says which pose
  shows when
- aim: every cell's screen angle (its ground bearing as the camera sees it) and the launch point from the pivot (where
  the ball leaves the bucket, neon's `compute_launch_origin`, the game's projectile spawn), into the row and into
  game/rows/snowballmortar-aim.json
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUTDIR = ROOT / "server/public/assets/buildings/snowballmortar"
RENDER = HERE / "render/mortar"
MAX_W = 4096
# neon's 60 frames at 24 a second (2.5 s), as the game's rows: (row, first neon frame shown, frames shown)
# row "idle" is the turret strip, poses 0-4 the fire strip; the ball leaves the bucket on fire pose 1 (neon frame 12)
FIRE_POSES = (9, 12, 28, 36, 45)
FIRE_TIMELINE = [("idle", 0, 9), (0, 9, 3), (1, 12, 14), (2, 26, 6), (3, 32, 10), (4, 42, 6), ("idle", 48, 12)]
assert sum(n for _, _, n in FIRE_TIMELINE) == 60


def load(p):
    return np.asarray(Image.open(p).convert("RGBA")).astype("float32") / 255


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
    """A box an even number of 1x px each way (whole @1.5x cells)."""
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
    """Cells cut to the box any of them covers, `columns` a row."""
    u = np.zeros(cells[0].shape[:2], bool)
    for c in cells:
        u |= c[..., 3] > 2 / 255
    box = even(bbox(u.astype("float32"), k, 0.5), k, u.shape)
    x0, y0, x1, y1 = box
    w, h = (x1 - x0) * 2 // k, (y1 - y0) * 2 // k
    assert columns * w <= MAX_W, (file, w)
    rows = -(-len(cells) // columns)
    sheet = Image.new("RGBA", (w * columns, h * rows), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.paste(resize_pm(c[y0:y1, x0:x1], (w, h)), ((i % columns) * w, (i // columns) * h))
    save(sheet, OUTDIR / file)
    return [file, fx + x0 // k, fy + y0 // k, w // 2, h // 2, len(cells)]


OUTDIR.mkdir(parents=True, exist_ok=True)
rows, aims = [], {}
for t in (1, 2, 3):
    d = RENDER / f"t{t}"
    meta = json.loads((d / "meta.json").read_text())
    k = meta["k"]
    fx, fy = meta["frame"][0], meta["frame"][1]
    whole = load(d / "whole.png")
    body = load(d / "body.png")
    row = dict(building="snowballmortar", tier=t, level=t)
    row["top"] = picture(whole, bbox(whole[..., 3], k), k, f"top.t{t}@2x.webp", fx, fy)
    row["shadow"] = [f"shadow.t{t}.jpg", 0, 0]                # made by shadows.py from `top`
    tb = picture(body, bbox(body[..., 3], k), k, f"body.t{t}@2x.webp", fx, fy)
    idle = [load(d / f"cell-p00-h{h:02d}.png") for h in range(32)]
    turret = strip(idle, k, f"turret.t{t}.g8@2x.webp", fx, fy, 8)
    del idle
    fire_cells = [load(d / f"cell-p{p:02d}-h{h:02d}.png") for p in FIRE_POSES for h in range(32)]
    fire = strip(fire_cells, k, f"fire.t{t}.g16@2x.webp", fx, fy, 16)
    del fire_cells
    cells = meta["cells"]
    aim = dict(headings=32, aim=[c["aim_deg"] for c in cells],
               muzzle=[v for c in cells for v in c["muzzle"]], elevation=30)
    row["turret"] = dict(body=tb, strip=turret, grid=8, pivot=meta["pivot"])
    row["fire"] = dict(strip=fire, grid=16, headings=32, rows=len(FIRE_POSES), neon_frames=list(FIRE_POSES), release_row=1,
                       timeline=[dict(row=r, neon_from=a, neon_frames=n, seconds=round(n / 24, 3))
                                 for r, a, n in FIRE_TIMELINE])
    aims[f"snowballmortar.t{t}"] = aim
    files = [row["top"][0], tb[0], turret[0], fire[0]]
    row["bytes"] = {f: (OUTDIR / f).stat().st_size for f in files}
    rows.append(row)
    print(json.dumps({x: row[x] for x in ("tier", "top", "turret")}), "fire", fire, row["bytes"])

(HERE / "rows").mkdir(exist_ok=True)
old = [json.loads(l) for l in (HERE / "rows/snowballmortar.jsonl").read_text().splitlines()] \
    if (HERE / "rows/snowballmortar.jsonl").exists() else []
states = [r for r in old if "state" in r]                       # damaged/destroyed rows from export3d_buildings.py
(HERE / "rows/snowballmortar.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows + states))
(HERE / "rows/snowballmortar-aim.json").write_text(json.dumps(aims, indent=1))
