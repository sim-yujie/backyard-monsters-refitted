"""Check the packed pixels, including the two wraparound seams."""
import json
import sys

import numpy as np
from PIL import Image

from common import IDLES, Monster
from compare import GRASS
from measure import contacts


def body(cell, cutoff=128):
    y, x = np.where(np.asarray(cell.getchannel("A")) > cutoff)
    if not len(x):
        raise ValueError("Missing body")
    return (len(x)/16, (np.ptp(x)+1)/4, (np.ptp(y)+1)/4,
            (x.min()+x.max()+1)/8, (y.max()+1)/4)


def contrast(strip):
    rgba = np.asarray(strip)
    rgb = rgba[rgba[..., 3] > 128, :3].astype(float)
    luma = np.array([.2126, .7152, .0722])
    light = rgb @ luma
    chroma = rgb - light[:, None]
    gap = np.linalg.norm(chroma - (GRASS - GRASS @ luma), axis=1)
    return np.mean(abs(light - GRASS @ luma)), gap.mean(), np.ptp(np.percentile(light, [5, 95]))


def motion(cells):
    # L1 distance over premultiplied colour and coverage, per opaque pixel.
    values = np.stack([np.asarray(im.convert("RGBa")) for im in cells]).astype(np.int16)
    steps = np.abs(values - np.roll(values, -1, axis=0)).sum(axis=(1, 2, 3))
    areas = (values[..., 3] > 128).sum(axis=(1, 2))
    return steps / (4*255*np.maximum(areas, 1))


def verify(m, report):
    passed = True

    def test(ok, message):
        nonlocal passed
        passed &= bool(ok)
        report.append(f"{'PASS' if ok else 'FAIL'}  {message}")

    report.append(f"{m.output}  game anchor {m.layout['anchorX']}, {m.layout['anchorY']}  origin {m.ground}")
    for s in (1, 2, 4):
        w, h = m.w*s, m.h*s
        path = m.sheet(s)
        with Image.open(path) as im:
            metadata = json.loads(im.info.get("layout", "{}"))
            test(all(metadata.get(k) == m.layout[k] for k in ("id", "cellW", "cellH", "anchorX", "anchorY"))
                 and json.loads(im.info.get("registration", "[]")) == list(m.ground),
                 f"{s}x cell, anchor and registration")
            if s < 4:
                test(im.info.get("bymr-copy-of") == f"{m.sheet(4).name} {m.sheet(4).stat().st_size}",
                     f"{s}x copy stamp")
            if im.size != (w*m.cols, h*(m.rows+IDLES)):
                raise ValueError(f"{path.name} wrong dimensions {im.size}")
            sheet = im.convert("RGBA")
        old = Image.open(m.sheet(s, True)).convert("RGBA")
        if m.layout["id"] == "IC2":
            # The painted cast shadow reaches alpha 161, above the body cutoff.
            # Remove only its dark palette entries from the reference stand.
            stand_pixels = np.array(old.crop((0, 0, old.width, h)))
            shadow = (stand_pixels[..., :3].max(-1) < 32) & (stand_pixels[..., 3] <= 161)
            stand_pixels[shadow, 3] = 0
            old.paste(Image.fromarray(stand_pixels), (0, 0))
        test(old.size == (m.cols*w, m.rows*h), f"{s}x painted grid {old.size}, packed {sheet.size}")
        stand = sheet.crop((0, 0, sheet.width, h))
        idle = sheet.crop((0, m.rows*h, sheet.width, (m.rows+1)*h))
        if m.perched_idle:
            test(all(motion([m.crop(sheet, s, r, c) for r in (0, m.rows)])[0] > .005
                     for c in range(m.dirs)), f"{s}x perched idle distinct from flight at all headings")
        else:
            test(stand.tobytes() == idle.tobytes(), f"{s}x stand = first idle (RGBA)")
        margin = (float("inf"),)
        for r in range(m.rows+IDLES):
            for c in range(m.cols):
                alpha = m.crop(sheet, s, r, c).getchannel("A")
                if alpha.getextrema()[1] <= 128:
                    raise ValueError(f"{s}x empty body r{r} c{c}")
                l, t, right, b = alpha.getbbox()
                margin = min(margin, (min(l, t, w-right, h-b)/s, r, c))
        test(margin[0] >= 1, f"{s}x all bodies present, min margin {margin[0]:.2f}px r{margin[1]} c{margin[2]}")
        if s == 1:
            report.append("1x stand         |luma-grass|   chroma gap   luma p95-p05")
            for label, strip in [("painting", old.crop((0, 0, m.dirs*w, h))),
                                 ("3D", stand.crop((0, 0, m.dirs*w, h)))]:
                report.append(f"{label:15s}" + "".join(f"{v:13.1f}" for v in contrast(strip)))
        if s == 2:
            turns = np.array([motion([m.crop(sheet, s, r, c) for c in range(m.dirs)])
                              for r in range(m.rows+IDLES)])
            ends = np.array([motion([m.crop(sheet, s, m.rows+i, c) for i in range(IDLES)])
                             for c in range(m.dirs)])
            location = np.unravel_index(turns.argmax(), turns.shape)
            test(turns.max() < .45 and np.all(turns.max(1) < 3*np.median(turns, axis=1)+.05),
                 f"turn incl. wrap, worst change {turns.max():.3f} r{location[0]} c{location[1]}")
            test(np.mean(ends) > .005 and np.all(ends[:, -1] < 2.5*np.median(ends, axis=1)+.02)
                 and ends[:, -1].max() < .30,
                 f"idle mean change {ends.mean():.3f}, worst seam {ends[:, -1].max():.3f}")

    # Final iteration left the native 4x sheets loaded.
    # IC3's painted shadow reaches alpha 149. Use the outline threshold
    # for that reference so the shadow doesn't extend the feet or body box.
    painted_cutoff = 150 if m.layout["id"] == "IC3" else 128
    painted = np.array([body(m.crop(old, 4, 0, c, True), painted_cutoff) for c in range(m.dirs)])
    actual = np.array([body(m.crop(sheet, 4, 0, c)) for c in range(m.dirs)])
    report.append("col    area old/new    width old/new   height old/new   box base delta x,y")
    for c, (a, b) in enumerate(zip(painted, actual)):
        report.append(f"{c:3}" + "".join(f"  {x:6.1f}/{y:5.1f}" for x, y in zip(a[:3], b[:3]))
                      + f"     {b[3]-a[3]:+5.2f} {b[4]-a[4]:+5.2f}")
    errors = np.abs(actual[:, :3]/painted[:, :3]-1).mean(0)
    test(errors.max() <= .15, "mean absolute error " + "  ".join(
        f"{k} {v:.1%}" for k, v in zip(("area", "width", "height"), errors)))
    limit = max(1.0, .08*painted[:, 2].mean())
    distance = np.linalg.norm(actual[:, 3:] - painted[:, 3:], axis=1).mean()
    test(distance <= limit, f"mean box base distance {distance:.2f}px (limit {limit:.2f})")

    def footprint(im, cutoff=128):
        alpha = np.asarray(im.crop((0, 0, m.dirs*w, h)).getchannel("A"))
        mask = alpha.reshape(h, m.dirs, w).transpose(1, 0, 2) > cutoff
        return contacts(mask, 4).mean(axis=0) - m.ground

    old_feet, feet = footprint(old, painted_cutoff), footprint(sheet)
    test(np.linalg.norm(feet-old_feet) <= limit,
         f"footprint relative to origin, old {old_feet.round(2)}, new {feet.round(2)}")
    if m.cells.exists():
        # Quantisation can leave faint edge noise. Isolate shadow using
        # pixels with zero coverage in the original 4x body render.
        peaks = []
        for c in range(m.dirs):
            with Image.open(m.cell(0, c)) as raw:
                clear = np.asarray(raw.getchannel("A")) == 0
            alpha = np.asarray(m.crop(sheet, 4, 0, c).getchannel("A"))
            peaks.append(alpha[clear].max(initial=0))
        no_shadow = m.layout["movement"] == "fly" or ("shadow" in m.config and m.config["shadow"][4] == 0)
        ok = max(peaks) < 20 if no_shadow else min(peaks) >= 30 and max(peaks) <= 127
        test(ok, f"stand shadow peak range {min(peaks)}..{max(peaks)} / 255")
    return passed


def main(m):
    report = []
    try:
        ok = verify(m, report)
    except (OSError, ValueError) as exc:
        report.append(str(exc))
        ok = False
    report.append("PASS" if ok else "FAIL")
    message = "\n".join(report)
    (m.work / "check.txt").write_text(message + "\n")
    print(message)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(Monster(sys.argv[1])))
