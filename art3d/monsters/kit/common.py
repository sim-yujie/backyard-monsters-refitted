"""Layout and paths shared by the renderer and sheet utilities."""
import hashlib
import json
from pathlib import Path

KIT = Path(__file__).resolve().parent
ROOT = KIT.parents[2]
ASSETS = ROOT / "server/public/assets"
LAYOUTS = json.loads((KIT / "layouts.json").read_text())
IDLES = 8
_battle = {}                                                    # set by render.py for sheet cells only


def part(name, still=1):
    """A part's factor in the battle sheets ("battle" in monster.json). Always `still` in a large still."""
    return _battle.get(name, still)


class Monster:
    def __init__(self, path):
        path = Path(path).resolve()
        if path.is_dir():
            path /= "monster.json"
        self.folder = path.parent
        self.config = cfg = json.loads(path.read_text())
        self.layout = layout = LAYOUTS[cfg["id"]]
        self.w, self.h = layout["cellW"], layout["cellH"]
        self.cols, self.dirs = layout["columns"], layout["directions"]
        self.rows = layout["rows"]
        self.perched_idle = cfg.get("perchedIdle", False)
        self.output = cfg["output"]
        self.work = self.folder / "work" / self.output
        self.work.mkdir(parents=True, exist_ok=True)
        self.cells = self.folder / "cells" / self.output
        self.registration = json.loads((KIT / "registration.json").read_text())[cfg["id"]]
        self.ground = tuple(cfg.get(k, self.registration[k]) for k in ("groundX", "groundY"))
        self.elevation = cfg.get("elevation", 16)
        self.bias = cfg.get("bias", 0)
        if not (15 <= self.elevation <= 30 and 0 <= self.bias <= 25 and cfg["ppu"] > 0):
            raise ValueError("Expected 15..30 elevation, 0..25 bias and positive ppu")

    def pose(self, row):
        if self.perched_idle and row >= self.rows:
            return "perch", (row - self.rows) / IDLES
        if row in (0, self.rows):
            return "idle", 0
        if row > self.rows:
            return "idle", (row - self.rows) / IDLES
        if str(row) in self.config.get("poses", {}):
            return self.config["poses"][str(row)]
        for name, cycle in self.layout["animations"].items():
            index = row - cycle["first"]
            if 0 <= index < cycle["count"]:
                return name, index / cycle["count"]
        raise ValueError(f"Missing pose for row {row}")

    def sheet(self, scale, painting=False):
        suffix = ".png" if scale == 1 else f"@{scale}x.png"
        if painting:
            return ASSETS / self.layout["painting"].replace("@4x.png", suffix)
        return self.folder / "sheets" / (self.output + suffix)

    def cell(self, row, col):
        return self.cells / f"r{row:02d}-c{col:02d}.png"

    def crop(self, sheet, scale, row, col, painting=False):
        if painting:
            if self.layout["mirroredHeadings"]:
                col = (self.dirs // 2 - col) % self.dirs
            if row >= self.rows:
                row = 0
        w, h = self.w * scale, self.h * scale
        return sheet.crop((col*w, row*h, (col+1)*w, (row+1)*h))


def signature(m):
    files = [KIT / name for name in ("common.py", "render.py", "paint.py", "flesh.py")]
    files.extend(sorted(m.folder.glob("*.py")) + sorted((m.folder / "paint").glob("*.png")))
    key = hashlib.sha256(repr((m.layout, m.config, m.ground)).encode())
    for path in files:
        key.update(path.read_bytes())
    return key.hexdigest()
