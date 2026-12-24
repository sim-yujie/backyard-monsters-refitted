"""Puts design a (the big box) into server/public/assets/buildings/christmasgift/: python export_game.py
Classic as PNG and Modern as WebP, each @2x with its @1x; Modern also @1.5x (Medium Quality). Shadows are shared by both looks."""
import json
import shutil
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
GAME = HERE.parents[1] / "server/public/assets/buildings/christmasgift"
GAME.mkdir(parents=True, exist_ok=True)
rows = json.loads((HERE / "rows.json").read_text())
for state in ("closed", "open"):
    shutil.copy(HERE / "files" / f"a-{state}-shadow.jpg", GAME / f"{state}-shadow.jpg")
    for look, stem, ext in (("classic", state, "png"), ("modern", f"{state}.modern", "webp")):
        two = Image.open(HERE / "files" / f"a-{state}-{look}@2x.png")
        w, h = rows[f"a-{state}-{look}"]["size"]
        for k, tag in ((2, "@2x"), (1.5, "@1.5x"), (1, "@1x")):
            if k == 1.5 and look == "classic":
                continue
            im = two if k == 2 else two.convert("RGBa").resize((int(w * k), int(h * k)), Image.LANCZOS).convert("RGBA")
            path = GAME / f"{stem}{tag}.{ext}"
            im.save(path, **({"optimize": True} if ext == "png" else {"quality": 92, "method": 6}))
            print(path.name, im.size, path.stat().st_size, rows[f"a-{state}-{look}"]["top"], rows[f"a-{state}-{look}"]["shadow"])
