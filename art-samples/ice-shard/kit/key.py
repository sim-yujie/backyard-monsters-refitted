"""Key a colour-baked sheet painted on flat magenta into RGBA, and cut regions of it into pieces.

Ice and frost cloud are never magenta: their red channel sits at or below their green (cyan, cobalt, navy,
slate, white), while magenta's red is far above its green. So the score min(R, B) - G is ~235 on the
ground and <= ~15 on the paint; alpha follows the score between the two, and each edge pixel is un-mixed from
the ground colour (P = a F + (1 - a) K), then its red is held at or below its green (+12) so no pink fringe is left (ice-shard: was blue, for fire).

  from key import key_sheet, cut_box
"""
import numpy as np
from PIL import Image
from scipy import ndimage


def key_sheet(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    H, W = a.shape[:2]
    border = np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3), a[:, :6].reshape(-1, 3), a[:, -6:].reshape(-1, 3)])
    K = np.median(border, axis=0)
    score = np.minimum(a[..., 0], a[..., 2]) - a[..., 1]
    k = float(min(K[0], K[2]) - K[1])
    fg = 18.0
    alpha = np.clip((k - score) / (k - fg), 0, 1)
    # un-mix the edges from the ground colour
    am = np.maximum(alpha, 1e-3)[..., None]
    F = (a - (1 - alpha[..., None]) * K) / am
    F = np.clip(F, 0, 255)
    F[..., 0] = np.minimum(F[..., 0], F[..., 1] + 12)
    # tiny alpha noise off
    alpha[alpha < 0.04] = 0
    rgba = np.concatenate([F, alpha[..., None] * 255], axis=2).astype(np.uint8)
    return rgba, K


def cut_box(rgba, box, keep_specks=False, pad=4):
    """The piece inside box (x0, y0, x1, y1), cropped to its paint; stray specks dropped unless keep_specks."""
    x0, y0, x1, y1 = box
    p = rgba[y0:y1, x0:x1].copy()
    al = p[..., 3].astype(np.float32) / 255
    if not keep_specks:
        lab, n = ndimage.label(ndimage.binary_dilation(al > 0.05, iterations=5))
        if n > 1:
            sizes = ndimage.sum(al, lab, range(1, n + 1))
            keep = np.isin(lab, 1 + np.nonzero(sizes > 0.03 * sizes.max())[0])
            p[..., 3] = (p[..., 3] * keep).astype(np.uint8)
            al = p[..., 3].astype(np.float32) / 255
    ys, xs = np.nonzero(al > 0.03)
    if len(xs) == 0:
        return None
    a0, a1 = max(0, ys.min() - pad), min(p.shape[0], ys.max() + 1 + pad)
    b0, b1 = max(0, xs.min() - pad), min(p.shape[1], xs.max() + 1 + pad)
    return Image.fromarray(p[a0:a1, b0:b1], 'RGBA')


def bands(rgba, y0, y1, min_rows=20):
    """Row runs that hold paint between y0 and y1 (for stacked horizontal bands)."""
    al = rgba[y0:y1, :, 3] > 20
    rows = al.sum(axis=1) > 3
    lab, n = ndimage.label(rows)
    return [(y0 + s[0].start, y0 + s[0].stop) for s in ndimage.find_objects(lab) if s[0].stop - s[0].start >= min_rows]


def cols(rgba, x0, x1, y0, y1, min_cols=20):
    al = rgba[y0:y1, x0:x1, 3] > 20
    c = al.sum(axis=0) > 3
    lab, n = ndimage.label(c)
    return [(x0 + s[0].start, x0 + s[0].stop) for s in ndimage.find_objects(lab) if s[0].stop - s[0].start >= min_cols]
