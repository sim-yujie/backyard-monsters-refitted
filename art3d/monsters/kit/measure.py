"""Estimate fixed registration and soft ground shadows from painted stands."""
import json
import numpy as np
from PIL import Image

from common import ASSETS, KIT, LAYOUTS


def contacts(body, scale):
    """Centre of the lower 15% of each silhouette, on its feet line."""
    n, h, w = body.shape
    rows = body.any(axis=2)
    bottom = h - rows[:, ::-1].argmax(1)
    depth = np.maximum(2*scale, .15*(bottom - rows.argmax(1)))
    band = np.arange(h)[:, None] >= (bottom-depth)[:, None, None]
    foot = (body & band).any(axis=1)
    x = (foot.argmax(1) + w - foot[:, ::-1].argmax(1)) / 2
    return np.column_stack((x, bottom)) / scale


def measure(layout):
    s = layout["scale"]
    w, h = layout["cellW"]*s, layout["cellH"]*s
    n = layout["directions"]
    with Image.open(ASSETS / layout["painting"]) as im:
        strip = np.asarray(im.crop((0, 0, n*w, h)).convert("RGBA"))
    cells = strip.reshape(h, n, w, 4).transpose(1, 0, 2, 3)
    alpha = cells[..., 3]
    body = alpha > 128
    x, y = contacts(body, s).mean(axis=0)
    feet = h - body.any(axis=2)[:, ::-1].argmax(1)
    result = dict(groundX=round(x, 2), groundY=round(y, 2))
    if layout["movement"] != "fly":
        # Fit a single soft ellipse to the visible lower arc across the turn.
        # Reject antialiasing on the body and isolated specks below the feet.
        dark = (cells[..., :3].max(axis=3) < 55) & (alpha > 8) & (alpha < 128)
        arc = dark & (np.arange(h)[:, None] >= feet[:, None, None] - 3*s)
        _, sy, sx = np.nonzero(arc)
        if len(sx) > n*s*s*4:
            lo, hi = np.percentile(sx, [1, 99]) / s
            cx = (lo+hi)/2
            bottom = np.percentile(sy, 99)/s
            cy = np.clip(np.median(sy[alpha[arc] >= np.percentile(alpha[arc], 85)])/s, y-2, y+1.5)
            rx = (hi-lo)*.56
            ry = max(1.5, (bottom-cy)*1.2)
            peak = min(120, np.percentile(alpha[arc], 95))
        else:
            cx, cy, rx, ry, peak = x, y, w/s*.27, h/s*.1, 105
        result["shadow"] = [round(float(v), 2) for v in (cx, cy, rx, ry, peak)]
    return result


if __name__ == "__main__":
    rows = [f'  "{key}": {json.dumps(measure(layout))}' for key, layout in LAYOUTS.items()]
    (KIT / "registration.json").write_text("{\n" + ",\n".join(rows) + "\n}\n")
