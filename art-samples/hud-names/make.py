"""Builds every painted HUD button from parts (style C "nameplate", owner pick 15 Dec 2026).

One painted base per look (b1/sheet.png: Modern slate + Build orange, Classic brown + Build orange, all
Codex), one painted icon per button (i1/i2/i3 sheets, Codex, the same icon in both looks except More),
and the button's word set on the plate in the game's own display font (Titan One, web/public/fonts),
condensed by WORD_SQUEEZE, at ONE letter height for every button in CSS px (CAP_CSS). So the set shares
one rim, one plate, one lettering; only the icon and the word change.

    python3 make.py            # all buttons, both looks -> out/<look>/<name>.png + game files
    python3 make.py --sheet    # also the side-by-side rows (sheets/row-<look>.png)

Game files: web/public/ui/dock/<look>/<name>.webp at 3x the phone's CSS size of that button's disc
(DISC_CSS), i.e. at least 2x of the desktop's.
"""
import os
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
WT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402

FONT = os.path.join(WT, "web/public/fonts/titan-one/titan-one-latin.woff2")
OUT_GAME = os.path.join(WT, "web/public/ui/dock")
SCALE = 3  # output px per phone CSS px
# The phone's disc sizes (yard-hud.css, bubble-menu.css, noticeBoard.css); other screens scale them together.
DISC_CSS = {"small": 72, "big": 88, "board": 94}
CAP_CSS = 8.0  # letter (cap) height on the phone, CSS px, the same on every button
WORD_SQUEEZE = 0.72  # Titan One is wide: condensed so the longest names fit the plate at one height
# One line for every word: its caps' middle this far down the disc (the upper plate, where it is widest).
WORD_Y = 0.69
# The plate's inner edge (the rim's inside), measured on the painted bases: 0.44 of the disc across.
PLATE_R = 0.44
INK = {"modern": (44, 26, 4), "classic": (58, 28, 0)}
EDGE = {"modern": (255, 226, 140), "classic": (255, 248, 228)}

# name: (word, icon, base, size)
BUTTONS = {
    "map": ("MAP", "map", "plain", "small"),
    "friends": ("FRIENDS", "friends", "plain", "small"),
    "monsters": ("MONSTERS", "monsters", "plain", "small"),
    "build": ("BUILD", "build", "build", "big"),
    "more": ("MORE", "more-{look}", "plain", "small"),
    "collect": ("COLLECT ALL", "collect", "plain", "big"),
    "board": ("NOTICE BOARD", "board", "plain", "board"),
    "layout": ("LAYOUT", "layout", "plain", "small"),
    "goals": ("GOALS", "goals", "plain", "small"),
    "defences": ("DEFENCES", "defences", "plain", "small"),
    "mail": ("MAIL", "mail", "plain", "small"),
    "alliance": ("ALLIANCE", "alliance", "plain", "small"),
    "reports": ("REPORTS", "reports", "plain", "small"),
    "daydream": ("DAYDREAM", "daydream", "plain", "small"),
}
# States and the buttons of other yards (a visit, an outpost), so no dock button keeps an old sign.
EXTRA = {
    "stop": ("STOP", "stop", "build", "big"),
    "home": ("HOME", "home", "plain", "small"),
    "attack": ("ATTACK", "attack", "build", "big"),
    "kits": ("KITS", "kits", "plain", "small"),
}

# Icon sheets: 4 columns x 2 rows, names in reading order ("-" = unused cell); keyed "connected" where an
# icon is pink or purple (plain keying eats it).
ICON_SHEETS = {
    "i1": ["map", "friends", "monsters", "build", "more-modern", "more-classic", "collect", "board"],
    "i2": ["layout", "goals", "defences", "mail", "alliance", "reports", "daydream", "stop"],
    "i3": ["home", "attack", "kits", "-", "-", "-", "-", "-"],
}
CONNECTED = {"friends", "monsters", "daydream", "reports"}
# Per icon size against the shared box (1 = fills it): flat wide rows of dots stay smaller.
ICON_AREA = 0.50
ICON_FIT = {"more-modern": 0.86, "more-classic": 0.86, "collect": 0.62, "stop": 0.82}

# The Modern plate's two rivets sit at the plate's ends half way down, right where the longest names
# need the room: they move up into the plate's top corners (fractions of the 400 px painted base).
RIVETS_FROM = ((67 / 400, 281 / 400), (334 / 400, 280 / 400))
RIVETS_TO = ((47 / 400, 254 / 400), (353 / 400, 254 / 400))
RIVET_R = 16 / 400


def keyed(im, connected):
    im = artlib.key(im, connected=connected)
    im = artlib.clean(im, despill=not connected)
    return im.crop(im.getbbox())


def disc_mask(size, r, feather=2.0):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse((size / 2 - r, size / 2 - r, size / 2 + r, size / 2 + r), fill=255)
    return m.filter(ImageFilter.GaussianBlur(feather))


def move_rivets(im):
    W = im.width
    r = round(RIVET_R * W)
    box = 2 * r + 6
    out = im.copy()
    crops = []
    for (fx, fy) in RIVETS_FROM:
        cx, cy = round(fx * W), round(fy * W)
        crops.append(im.crop((cx - box // 2, cy - box // 2, cx - box // 2 + box, cy - box // 2 + box)))
    for (fx, fy) in RIVETS_FROM:
        cx, cy = round(fx * W), round(fy * W)
        shift = 34 if fx < 0.5 else -34  # bare plate beside it, towards the middle
        patch = im.crop((cx + shift - box // 2, cy - box // 2, cx + shift - box // 2 + box, cy - box // 2 + box))
        out.paste(patch, (cx - box // 2, cy - box // 2), disc_mask(box, r + 2))
    for crop, (fx, fy) in zip(crops, RIVETS_TO):
        cx, cy = round(fx * W), round(fy * W)
        rivet = crop.copy()
        rivet.putalpha(ImageChops.multiply(crop.getchannel("A"), disc_mask(box, r, 1.2)))
        out.alpha_composite(rivet, (cx - box // 2, cy - box // 2))
    return out


def bases():
    sheet = Image.open(os.path.join(HERE, "b1/sheet.png")).convert("RGBA")
    c = artlib.cells(sheet, 3, 2)
    out = {}
    for look, row in (("modern", 0), ("classic", 1)):
        for kind, col in (("plain", 0), ("build", 1)):
            im = keyed(c[row * 3 + col], False)
            out[(look, kind)] = move_rivets(im) if look == "modern" else im
    return out


def _is_plate(c, look):
    r, g, b, a = c
    return (r > 170 and g > 120 and b < 110) if look == "modern" else (r > 220 and g > 200 and b > 150)


def plate_top(base, look):
    """The plate's straight top edge, as a fraction of the base's height (scanned down the middle)."""
    px = base.load()
    x = base.width // 2
    for y in range(base.height // 3, base.height - 6):
        if all(_is_plate(px[x, y + k], look) for k in range(0, 6)):
            return y / base.height
    raise SystemExit(f"no plate found ({look})")


def plate_room(side, bottom):
    """Width the word may take: the plate's chord on the word's lowest row, less a margin each side."""
    dy = bottom - side / 2
    half = max(0.0, (PLATE_R * side) ** 2 - dy * dy) ** 0.5
    return 2 * half - 0.06 * side


def icons():
    out = {}
    for sheet, names in ICON_SHEETS.items():
        path = os.path.join(HERE, sheet, "sheet.png")
        if not os.path.exists(path):
            continue
        cs = artlib.cells(Image.open(path).convert("RGBA"), 4, 2)
        for name, cell in zip(names, cs):
            if name != "-":
                out[name] = keyed(cell, name in CONNECTED)
    return out


def word_image(text, cap_px, look):
    """The word in Titan One at `cap_px` cap height, condensed: ink, with a faint light edge under it."""
    big = 4  # drawn 4x, then scaled down: clean, even edges
    font = ImageFont.truetype(FONT, 100)
    bb = font.getbbox("H")
    size = round(100 * cap_px * big / (bb[3] - bb[1]))
    font = ImageFont.truetype(FONT, size)
    l, t, r, b = font.getbbox(text)
    pad = 8 * big
    mask = Image.new("L", (r - l + 2 * pad, b - t + 2 * pad), 0)
    ImageDraw.Draw(mask).text((pad - l, pad - t), text, font=font, fill=255)
    mask = mask.resize((round(mask.width * WORD_SQUEEZE / big), round(mask.height / big)), Image.LANCZOS)
    # A light edge one px below: pressed into the plate (letterpress), as on the approved sample.
    edge = ImageChops.offset(mask, 0, 1).filter(ImageFilter.GaussianBlur(0.4))
    out = Image.new("RGBA", mask.size, (0, 0, 0, 0))
    lit = Image.new("RGBA", mask.size, EDGE[look] + (0,))
    lit.putalpha(edge.point(lambda v: int(v * 0.55)))
    out.alpha_composite(lit)
    ink = Image.new("RGBA", mask.size, INK[look] + (0,))
    ink.putalpha(mask)
    out.alpha_composite(ink)
    bbox = out.getbbox()
    # The ink's cap top inside the cropped picture, so every word sits on one line.
    return out.crop(bbox), mask.getbbox()[1] - bbox[1]


def build_button(name, spec, look, kit, icon_set):
    word, icon_name, base_kind, size = spec
    icon_name = icon_name.format(look=look)
    side = DISC_CSS[size] * SCALE
    base = kit[(look, base_kind)]
    top_frac = plate_top(base, look)
    out = base.resize((side, round(base.height * side / base.width)), Image.LANCZOS)
    plate_y = top_frac * out.height
    # The icon: one shared box in the face, centred (the top right stays clear for a badge).
    icon = icon_set.get(icon_name)
    if icon is not None:
        fit = ICON_FIT.get(icon_name, 1.0)
        bw, bh = 0.54 * side * fit, (plate_y - 0.10 * side) * 0.86 * fit
        k = min(bw / icon.width, bh / icon.height)
        # One visual weight for the set: a wide or chunky icon (Mail, Monsters) takes no more painted area
        # than ICON_AREA of its box; a slim one (Reports, Daydream) fills the box.
        area = sum(icon.getchannel("A").point(lambda v: v // 255 if v > 127 else 0).getdata()) * k * k
        k *= min(1.0, (ICON_AREA * bw * bh / max(area, 1)) ** 0.5)
        ic = icon.resize((max(1, round(icon.width * k)), max(1, round(icon.height * k))), Image.LANCZOS)
        if icon_name == "collect":  # high in the face: the amount stands under it as real text
            cy = 0.12 * side + ic.height / 2
        else:
            cy = (0.07 * side + plate_y) / 2 + 0.01 * side
        out.alpha_composite(ic, (round(side / 2 - ic.width / 2), round(cy - ic.height / 2)))
    cap = CAP_CSS * SCALE
    w, cap_top = word_image(word, cap, look)
    wy = WORD_Y * side - cap / 2 - cap_top
    room = plate_room(side, WORD_Y * side + cap / 2 + 1)
    if w.width > room:
        raise SystemExit(f"{name} ({look}): word {w.width}px wider than the plate's {room:.0f}px")
    out.alpha_composite(w, (round(side / 2 - w.width / 2), round(wy)))
    return out, w.width / room


def main():
    kit = bases()
    icon_set = icons()
    made = {}
    for look in ("modern", "classic"):
        os.makedirs(os.path.join(HERE, "out", look), exist_ok=True)
        os.makedirs(os.path.join(OUT_GAME, look), exist_ok=True)
        for name, spec in {**BUTTONS, **EXTRA}.items():
            icon_name = spec[1].format(look=look)
            if icon_name not in icon_set:
                print(f"skip {name} ({look}): no icon {icon_name} yet")
                continue
            im, full = build_button(name, spec, look, kit, icon_set)
            if look == "modern":
                print(f"{name:9s} {im.width}px  word fills {full:.0%} of the plate's room")
            im.save(os.path.join(HERE, "out", look, f"{name}.png"))
            im.save(os.path.join(OUT_GAME, look, f"{name}.webp"), "WEBP", quality=90, method=6)
            made[(look, name)] = im
    print("made", len(made))
    if "--sheet" in sys.argv:
        sheets(made)


def sheets(made):
    os.makedirs(os.path.join(HERE, "sheets"), exist_ok=True)
    for look in ("modern", "classic"):
        names = [n for n in list(BUTTONS) + list(EXTRA) if (look, n) in made]
        # 2x of the phone's CSS size: each button at its own disc size, one row.
        items = []
        for n in names:
            im = made[(look, n)]
            k = 2 / SCALE
            items.append((n, im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)))
        row = artlib.row(items, gap=16, fsize=14)
        row.save(os.path.join(HERE, "sheets", f"row-{look}.png"))
        # The owner's 14 alone, the dock's seven over the More fan's seven.
        mine = dict(items)
        dock = artlib.row([(n, mine[n]) for n in list(BUTTONS)[:7]], gap=16, fsize=14)
        fan = artlib.row([(n, mine[n]) for n in list(BUTTONS)[7:]], gap=16, fsize=14)
        artlib.stack([dock, fan], gap=10).save(os.path.join(HERE, "sheets", f"row14-{look}.png"))
        print("sheet", look, row.size)


if __name__ == "__main__":
    main()
