"""Colour step: the portrait's shade, middle and light tones, and the body's average at battle size.

`python colour.py ../<monster>` prints portrait, today's painting and the 3D sheet side by side. The 3D body must lie
between the two: about a third of the way from the painting to the portrait in brightness, no more saturated than either.
Separate it from the grass with light edges on the forms, not with a lighter body.
"""
import argparse
import colorsys

import numpy as np
from PIL import Image

from common import KIT, Monster


def background(rgb):
    """A smooth background fitted through the picture's border."""
    h, w, _ = rgb.shape
    y, x = np.mgrid[0:h, 0:w]
    x, y = x/w - .5, y/h - .5
    terms = np.stack([np.ones_like(x), x, y, x*x, y*y, x*y], -1)
    edge = np.zeros((h, w), bool)
    edge[:h//25] = edge[:, :w//25] = edge[:, -w//25:] = True
    fit = np.linalg.lstsq(terms[edge], rgb[edge], rcond=None)[0]
    return terms @ fit


def portrait_pixels(path):
    im = Image.open(path).convert("RGBA")
    im.thumbnail((400, 400))
    data = np.asarray(im).astype(float)
    rgb, alpha = data[..., :3], data[..., 3] > 200
    if alpha.all():
        alpha = np.abs(rgb - background(rgb)).max(-1) > 34
        # Soft ground shadow: darker background of the same hue.
        chroma = rgb.max(-1) - rgb.min(-1)
        alpha &= (chroma > 22) | (rgb.max(-1) < 60)
    return rgb[alpha]


def sheet_pixels(m, painting=False):
    with Image.open(m.sheet(1, painting)) as im:
        data = np.asarray(im.convert("RGBA")).astype(float)[:m.rows*m.h]
    return data[data[..., 3] > 200][:, :3]


def row(name, rgb):
    luma = rgb @ (.299, .587, .114)
    low, high = np.percentile(luma, (30, 80))
    text = f"{name:9}"
    mean = {}
    for label, part in (("shade", rgb[luma <= low]), ("middle", rgb[(luma > low) & (luma < high)]),
                        ("light", rgb[luma >= high]), ("body", rgb)):
        c = part.mean(0)
        h, s, _ = colorsys.rgb_to_hsv(*(c/255))
        mean[label] = (h*360, s, c @ (.299, .587, .114))
        text += f"  {label} #{int(c[0]):02x}{int(c[1]):02x}{int(c[2]):02x} h{h*360:3.0f} s{s*100:3.0f} l{mean[label][2]:3.0f}"
    print(text)
    return mean["body"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("monster")
    m = Monster(parser.parse_args().monster)
    portrait_id = m.config.get("portraitId", m.layout["id"])
    portrait = row("portrait", portrait_pixels(KIT.parent / "refs" / portrait_id / "portrait.png"))
    painting = row("painting", sheet_pixels(m, True))
    ours = row("3D", sheet_pixels(m))
    turn = lambda a, b: abs((a-b+180) % 360 - 180)
    span = turn(portrait[0], painting[0])
    faults = []
    if min(turn(ours[0], portrait[0]), turn(ours[0], painting[0])) > max(8, span/2 + 4):
        faults.append("hue is off both")
    if ours[1] > max(portrait[1], painting[1]) + .04:
        faults.append("more saturated than both")
    goal = painting[2] + (portrait[2] - painting[2]) / 3
    if ours[2] > goal * 1.1:
        faults.append(f"too light, aim for l{goal:.0f}")
    if ours[2] < goal * .85:
        faults.append(f"too dark, aim for l{goal:.0f}")
    print("COLOUR " + ("OK" if not faults else "FAULT: " + ", ".join(faults)))


if __name__ == "__main__":
    main()
