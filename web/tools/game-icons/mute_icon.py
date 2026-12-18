"""Make the chat strip's Mute icon from the painted chat bubble (owner, 18 Dec 2026).

usage: python -I mute_icon.py [variant] [out folder]
  variant: slash (default; the built one), ring, badge
  out folder: default web/public/ui/icons; writes mute-<side>.webp

The blue Protection shield stood in for Mute until now; the owner: "That icon
is a no go." The new one is the game's own painted chat bubble (`chat`,
painted by Codex 16 Dec 2026; its large cut is chat-large.png beside this
script) with a red sign over it in the same hand: a thick very dark outline,
a glossy highlight from the upper left, a deeper red to the lower right.

- slash: one fat red bar across the bubble, corner to corner (built: it reads
  as "no chat" at 16 px, and the bubble stays whole enough to know).
- ring: a red "no" ring and bar over the whole bubble (hides most of it).
- badge: the bubble a touch smaller, up-left, and a red disc with a white
  cross on its lower-right corner, as addfriend wears its green plus.
"""
import math
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ICONS = ROOT / "web" / "public" / "ui" / "icons"
VARIANT = sys.argv[1] if len(sys.argv) > 1 else "slash"
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ICONS
SIDES = [16, 24, 32, 48, 64]
S = 512  # working size

OUTLINE = (40, 16, 10, 255)
RED_TOP = (236, 70, 52)
RED_BOTTOM = (150, 18, 16)


def bubble(scale: float = 1.0) -> Image.Image:
    """The painted chat bubble, centred on an S square, `scale` of its width."""
    src = Image.open(HERE / "chat-large.png").convert("RGBA")
    src = src.crop(src.getbbox())
    side = int(S * 0.94 * scale)
    k = side / max(src.size)
    src = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS)
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    im.alpha_composite(src, ((S - src.width) // 2, (S - src.height) // 2))
    return im


def shift(mask: Image.Image, dx: int, dy: int) -> Image.Image:
    """`mask` moved by dx, dy without wrapping round the edges."""
    out = Image.new("L", mask.size, 0)
    out.paste(mask, (dx, dy))
    return out


def red_fill(mask: Image.Image) -> Image.Image:
    """Red painted into `mask`: light top-left to deep bottom-right, with a gloss."""
    w, h = mask.size
    grad = Image.new("RGBA", (w, h))
    gd = ImageDraw.Draw(grad)
    for i in range(w + h):
        t = i / (w + h)
        c = tuple(int(RED_TOP[j] + (RED_BOTTOM[j] - RED_TOP[j]) * t) for j in range(3)) + (255,)
        gd.line([(i, 0), (0, i)], fill=c, width=2)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    # gloss: the mask shrunk and nudged up-left, soft white on the upper part
    inner = mask.filter(ImageFilter.MinFilter(int(w * 0.03) | 1))
    shifted = shift(inner, -int(w * 0.012), -int(h * 0.016))
    top = Image.new("L", (w, h), 0)
    ImageDraw.Draw(top).rectangle([0, 0, w, int(h * 0.5)], fill=255)
    top = top.filter(ImageFilter.GaussianBlur(w * 0.12))
    gloss = ImageChops.multiply(ImageChops.multiply(shifted, top), Image.new("L", (w, h), 110))
    gloss = gloss.filter(ImageFilter.GaussianBlur(w * 0.01))
    out.paste(Image.new("RGBA", (w, h), (255, 236, 220, 255)), (0, 0), ImageChops.multiply(gloss, mask))
    return out


def outlined(mask: Image.Image, width: int) -> Image.Image:
    """The red shape with a dark outline `width` px around it and a soft shadow under it."""
    grown = mask.filter(ImageFilter.MaxFilter(width * 2 + 1))
    im = Image.new("RGBA", mask.size, (0, 0, 0, 0))
    shadow = shift(grown, int(S * 0.012), int(S * 0.018)).filter(ImageFilter.GaussianBlur(S * 0.012))
    im.paste(Image.new("RGBA", mask.size, (0, 0, 0, 150)), (0, 0), shadow)
    im.paste(Image.new("RGBA", mask.size, OUTLINE), (0, 0), grown)
    im.alpha_composite(red_fill(mask))
    return im


def bar_mask(cx: float, cy: float, length: float, thick: float, angle_deg: float) -> Image.Image:
    m = Image.new("L", (S, S), 0)
    a = math.radians(angle_deg)
    dx, dy = math.cos(a) * length / 2, math.sin(a) * length / 2
    ImageDraw.Draw(m).line([(cx - dx, cy - dy), (cx + dx, cy + dy)], fill=255, width=int(thick))
    # round the ends
    r = thick / 2
    d = ImageDraw.Draw(m)
    for ex, ey in ((cx - dx, cy - dy), (cx + dx, cy + dy)):
        d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=255)
    return m


def ring() -> Image.Image:
    im = bubble(0.9)
    c, r, t = S / 2, S * 0.40, S * 0.085
    m = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(m)
    d.ellipse([c - r, c - r, c + r, c + r], fill=255)
    d.ellipse([c - r + t, c - r + t, c + r - t, c + r - t], fill=0)
    # the bar from upper left to lower right, inside the ring
    bar = bar_mask(c, c, (r - t / 2) * 2, t, 45)
    inside = Image.new("L", (S, S), 0)
    ImageDraw.Draw(inside).ellipse([c - r + t / 2, c - r + t / 2, c + r - t / 2, c + r - t / 2], fill=255)
    m = ImageChops.lighter(m, ImageChops.multiply(bar, inside))
    im.alpha_composite(outlined(m, int(S * 0.022)))
    return im


def slash() -> Image.Image:
    im = bubble(0.92)
    m = bar_mask(S / 2, S / 2, S * 0.86, S * 0.11, 45)
    im.alpha_composite(outlined(m, int(S * 0.024)))
    return im


def badge() -> Image.Image:
    big = bubble(0.86)
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    im.alpha_composite(big, (-int(S * 0.06), -int(S * 0.08)))
    disc = S * 0.46
    x0, y0 = S - disc - S * 0.01, S - disc - S * 0.01
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).ellipse([x0, y0, x0 + disc, y0 + disc], fill=255)
    im.alpha_composite(outlined(m, int(S * 0.02)))
    # the white cross, its own dark edge for 16 px
    cx, cy = x0 + disc / 2, y0 + disc / 2
    cross = ImageChops.lighter(
        bar_mask(cx, cy, disc * 0.5, disc * 0.15, 45), bar_mask(cx, cy, disc * 0.5, disc * 0.15, -45)
    )
    edge = cross.filter(ImageFilter.MaxFilter(int(S * 0.012) | 1))
    im.paste(Image.new("RGBA", (S, S), (90, 10, 8, 255)), (0, 0), edge)
    im.paste(Image.new("RGBA", (S, S), (255, 250, 244, 255)), (0, 0), cross)
    return im


def save(im: Image.Image) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for side in SIDES:
        im.resize((side, side), Image.LANCZOS).save(OUT / f"mute-{side}.webp", lossless=True)


if __name__ == "__main__":
    save({"ring": ring, "slash": slash, "badge": badge}[VARIANT]())
