#!/usr/bin/env python3
"""Contact sheet for one storyboard: frames in order, time and caption under each.

    python3 contact_sheet.py <frames dir with frames.json> <out.jpg> [--title "..."] [--cols 3] [--width 2400]

frames.json: [{"file": "a01.png", "shot": 1, "time": "0-4 s", "caption": "..."}, ...]
Every frame is stamped "STORYBOARD SKETCH - not a game shot" so a sheet cannot be mistaken for footage.
"""
import argparse
import json
import os
import textwrap

from PIL import Image, ImageDraw, ImageFont

BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("frames_dir")
    ap.add_argument("out")
    ap.add_argument("--title", default="")
    ap.add_argument("--cols", type=int, default=3)
    ap.add_argument("--width", type=int, default=2400)
    ap.add_argument("--stamp", default="STORYBOARD SKETCH")
    ap.add_argument("--footer", default="Storyboard sketches painted by an image model, not game shots.")
    a = ap.parse_args()

    items = json.load(open(os.path.join(a.frames_dir, "frames.json")))
    pad = 24
    cell_w = (a.width - pad * (a.cols + 1)) // a.cols
    cell_h = cell_w * 9 // 16
    f_time = ImageFont.truetype(BOLD, 26)
    f_cap = ImageFont.truetype(REG, 22)
    f_title = ImageFont.truetype(BOLD, 40)
    f_stamp = ImageFont.truetype(BOLD, 16)
    cap_lines = 3
    text_h = 36 + cap_lines * 28 + 10
    rows = (len(items) + a.cols - 1) // a.cols
    top = 90 if a.title else pad
    H = top + rows * (cell_h + text_h + pad) + 40
    sheet = Image.new("RGB", (a.width, H), (24, 26, 30))
    d = ImageDraw.Draw(sheet)
    if a.title:
        d.text((pad, 24), a.title, font=f_title, fill=(250, 214, 80))
    d.text((a.width - pad, H - 30), a.footer,
           font=f_cap, fill=(160, 160, 160), anchor="ra")

    for i, it in enumerate(items):
        x = pad + (i % a.cols) * (cell_w + pad)
        y = top + (i // a.cols) * (cell_h + text_h + pad)
        im = Image.open(os.path.join(a.frames_dir, it["file"])).convert("RGB")
        # cover-crop to 16:9
        sw, sh = im.size
        r = 16 / 9
        if sw / sh > r:
            nw = int(sh * r); im = im.crop(((sw - nw) // 2, 0, (sw - nw) // 2 + nw, sh))
        else:
            nh = int(sw / r); im = im.crop((0, (sh - nh) // 2, sw, (sh - nh) // 2 + nh))
        im = im.resize((cell_w, cell_h), Image.LANCZOS)
        sheet.paste(im, (x, y))
        # stamp
        stamp = a.stamp
        tw = d.textlength(stamp, font=f_stamp)
        d.rectangle((x + 8, y + 8, x + 16 + tw, y + 32), fill=(0, 0, 0))
        d.text((x + 12, y + 11), stamp, font=f_stamp, fill=(255, 255, 255))
        ty = y + cell_h + 8
        d.text((x, ty), f"{it['file'].split('.')[0].upper()}  ·  shot {it.get('shot', '?')}  ·  {it['time']}",
               font=f_time, fill=(250, 214, 80))
        lines = textwrap.wrap(it["caption"], width=int(cell_w / 12.2))[:cap_lines]
        for j, line in enumerate(lines):
            d.text((x, ty + 36 + j * 28), line, font=f_cap, fill=(230, 230, 230))
    sheet.save(a.out, quality=88)
    print(a.out, sheet.size)


if __name__ == "__main__":
    main()
