"""lance_export.py : the Icicle Lance's game files from lance_game.py's renders, in the turning 3D towers' format
(`TierTurret` in buildingArtTiers.ts, as the Snowball Mortar's: mortar_export.py), into server/public/assets/
buildings/iciclelance/, and its rows into game/rows/iciclelance.jsonl.

    uv run --no-project --with numpy --with pillow python -I lance_export.py

Per tier <n>:
- `top.t<n>@2x.webp`  the whole tower at rest (armed, facing cell 8 = neon's concept heading), for icons and the ghost
- `body.t<n>@2x.webp` LanceBody alone (the turret taken off)
- `turret.t<n>.g8@2x.webp` the idle turret, armed: 32 cells, one per heading (cell k faces ground bearing 11.25 k),
  8 a row (`grid` 8, as the Aerial Defense's and the Mortar's): the existing turret format, turned as it is
- `fire.t<n>.g16@2x.webp` the shot: FIRE_POSES (neon frames) x the same 32 headings, cell `pose * 32 + heading`,
  16 a row, all cut round the same pivot; FIRE_TIMELINE says which pose shows when (neon's 48 frames at 20 a second)
- aim (game/rows/iciclelance-aim.json, the `TurretAim` shape): every cell's screen angle, `muzzle` the armed icicle's
  tip (where the game's flying icicle starts), `mouth` the barrel's muzzle collar (for the frost puff), both from the
  pivot in 1x px; `ground` the pivot's height over the ground middle; `tilt` 0 (the barrel is level)
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
NAME = "iciclelance"
OUTDIR = ROOT / "server/public/assets/buildings" / NAME
RENDER = HERE / "render/lance"
MAX_W = 4096
FPS, FRAMES = 20, 48
# (row, first neon frame shown, frames shown); row "idle" is the turret strip, the poses the fire strip.
# Neon frames 24, 28 and 34 look alike at game size (the barrel empty; the new icicle's tip only clears the barrel
# mouth from about frame 35), so one pose stands for 20-35. The icicle leaves on neon frame 20: the first frame of
# pose 1 (recoiled, empty), where the game spawns its flying icicle.
FIRE_POSES = (17, 24, 39)
FIRE_TIMELINE = [("idle", 0, 14), (0, 14, 6), (1, 20, 16), (2, 36, 8), ("idle", 44, 4)]
RELEASE_ROW = 1
assert sum(n for _, _, n in FIRE_TIMELINE) == FRAMES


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
    cx, cy = meta["cell_frame"][0], meta["cell_frame"][1]
    whole = load(d / "whole.png")
    body = load(d / "body.png")
    row = dict(building=NAME, tier=t, level=t)
    row["top"] = picture(whole, bbox(whole[..., 3], k), k, f"top.t{t}@2x.webp", fx, fy)
    row["shadow"] = [f"shadow.t{t}.jpg", 0, 0]                # made by shadows.py from `top`
    tb = picture(body, bbox(body[..., 3], k), k, f"body.t{t}@2x.webp", fx, fy)
    idle = [load(d / f"cell-p00-h{h:02d}.png") for h in range(32)]
    turret = strip(idle, k, f"turret.t{t}.g8@2x.webp", cx, cy, 8)
    del idle
    fire_cells = [load(d / f"cell-p{p:02d}-h{h:02d}.png") for p in FIRE_POSES for h in range(32)]
    fire = strip(fire_cells, k, f"fire.t{t}.g16@2x.webp", cx, cy, 16)
    del fire_cells
    cells = meta["cells"]
    aims[f"{NAME}.t{t}"] = dict(headings=32, aim=[c["aim_deg"] for c in cells],
                                muzzle=[v for c in cells for v in c["tip"]],
                                mouth=[v for c in cells for v in c["muzzle"]],
                                ground=round(35 - meta["pivot"][1], 2), tilt=0, elevation=30)
    row["turret"] = dict(body=tb, strip=turret, grid=8, pivot=meta["pivot"])
    row["fire"] = dict(strip=fire, grid=16, headings=32, rows=len(FIRE_POSES), neon_frames=list(FIRE_POSES),
                       release_row=RELEASE_ROW, release_neon_frame=meta["release_frame"],
                       timeline=[dict(row=r, neon_from=a, neon_frames=n, seconds=round(n / FPS, 3))
                                 for r, a, n in FIRE_TIMELINE])
    files = [row["top"][0], tb[0], turret[0], fire[0]]
    row["bytes"] = {f: (OUTDIR / f).stat().st_size for f in files}
    rows.append(row)
    print(json.dumps({x: row[x] for x in ("tier", "top", "turret")}), "fire", fire, row["bytes"])

(HERE / "rows").mkdir(exist_ok=True)
rp = HERE / "rows" / f"{NAME}.jsonl"
old = [json.loads(l) for l in rp.read_text().splitlines()] if rp.exists() else []
states = [r for r in old if "state" in r]                       # damaged/destroyed rows from export3d_buildings.py
rp.write_text("".join(json.dumps(r) + "\n" for r in rows + states))
(HERE / "rows" / f"{NAME}-aim.json").write_text(json.dumps(aims, indent=1))
