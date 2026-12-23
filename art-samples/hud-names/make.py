"""Builds every painted HUD button from parts (style B "stamped rim", owner pick 15 Dec 2026).

The owner first chose style C (a nameplate across the lower disc), saw it on all 14 buttons and switched
to B (desk hud-names1, 15 Dec): "long words tend to take a lot of space. Like almost half of the circle.
Notice board can be trimmed to Board." So the name now runs along a thick crescent at the bottom of the
rim, like the lettering round a coin, and the face above it holds a larger icon.

One painted base per look (r2/sheet.png: Modern slate + Build orange, Classic brown + Build orange, all
Codex, the band blank), one painted icon per button (i1/i2/i3 sheets, Codex, the same icon in both looks
except More; Prev/Next use the game's own painted friend arrows), and the button's word set along the
band in the game's own display font (Titan One, web/public/fonts), at ONE letter height for every button
in CSS px (CAP_CSS), bent round one shared arc (ARC_R, ARC_BOTTOM), checked to stay inside the band. So the set
shares one rim, one band, one lettering; only the icon and the word change.

    python3 make.py            # all buttons, both looks -> out/<look>/<name>.png + game files
    python3 make.py --sheet    # also the side-by-side rows (sheets/row-<look>.png)
    python3 make.py --bare     # the set the game shows since beta 13 (owner, 23 Dec 2026): no band at all, as
                               # the game writes the word itself on its own plate (dockArt.ts), so the icon
                               # is larger; blank discs r3/sheet.png -> web/public/ui/dock/bare/<name>.webp
    python3 make.py --view     # the small view buttons (zoom, sound, full screen), painted whole in
                               # v1/sheet.png -> web/public/ui/view/<name>.webp

Game files: web/public/ui/dock/<look>/<name>.webp at 3x the phone's CSS size of that button's disc
(DISC_CSS), i.e. at least 2x of the desktop's.
"""
import math
import os
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
WT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402

FONT = os.path.join(WT, "web/public/fonts/titan-one/titan-one-latin.woff2")
OUT_GAME = os.path.join(WT, "web/public/ui/dock")
GAME_ICONS = os.path.join(WT, "web/public/ui/icons")
SCALE = 3  # output px per phone CSS px
# The phone's disc sizes (dock-art.css); other screens scale them together. The Notice Board is a
# normal button now that its word is BOARD.
DISC_CSS = {"small": 72, "big": 88}
CAP_CSS = 8.5  # letter (cap) height on the phone, CSS px, the same on every button
WORD_SQUEEZE = 0.74  # Titan One is wide: condensed so MONSTERS / DAYDREAM / DEFENCES fit the band
TRACK = 0.03  # extra room between letters, in caps
# How far inside the band the letters (with the Classic outline) must stay: from its top edge, the
# disc's edge, a rivet, in caps. 8.5 px letters fit both bands with this; 9 px no longer fit Modern's.
MARGIN = 0.12
# The arc every word follows, as fractions of the disc: centred on its upright middle line, radius
# ARC_R, crossing that line ARC_BOTTOM down. The rim's own curve (R 0.5), chosen with a search over
# radius and height (the gentler arcs of 0.55+ push MONSTERS / DAYDREAM out of the band's ends).
ARC_R = 0.50
ARC_BOTTOM = 0.845
# Dark letters pressed into the band in both looks, a light edge under them. Classic first had the B
# sample's cream letters with a dark red outline; astra (round 1) found cream on gold the weakest at
# 8 px, so Classic is engraved dark brown too (and without the outline the letters can be larger).
INK = {"modern": (44, 26, 4), "classic": (66, 26, 6)}
EDGE = {"modern": (255, 226, 140), "classic": (255, 246, 214)}

# name: (word, icon, base, size). No Monsters (owner, 15 Dec 2026, via the lead): that button is being
# removed from the dock (the monster buildings open their own panels), so it is not painted in this set and
# keeps its earlier picture until it goes. MONSTERS still sized the letters: DAYDREAM and DEFENCES are as long.
BUTTONS = {
    "map": ("MAP", "map", "plain", "small"),
    "friends": ("FRIENDS", "friends", "plain", "small"),
    "build": ("BUILD", "build", "build", "big"),
    "more": ("MORE", "more-{look}", "plain", "small"),
    "collect": ("COLLECT ALL", "collect", "plain", "big"),
    "board": ("BOARD", "board", "plain", "small"),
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
    "friend-prev": ("PREV", "game:friendprev", "plain", "small"),
    "friend-next": ("NEXT", "game:friendnext", "plain", "small"),
    # The new HUD's right-hand column (owner, 16 Dec 2026: "use the game's existing icons for now"):
    # Settings with the game's tools icon, Shop with the HUD's own Shiny coin stack.
    "settings": ("SETTINGS", "game:tools", "plain", "small"),
    "shop": ("SHOP", "file:server/public/assets/alliances/shiny-icon.png", "plain", "small"),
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
ICON_FIT = {"more-modern": 0.86, "more-classic": 0.86, "collect": 0.62, "stop": 0.82, "game:friendprev": 0.9,
            "game:friendnext": 0.9}


def keyed(im, connected):
    im = artlib.key(im, connected=connected)
    im = artlib.clean(im, despill=not connected)
    return im.crop(im.getbbox())


def bases():
    sheet = Image.open(os.path.join(HERE, "r2/sheet.png")).convert("RGBA")
    c = artlib.cells(sheet, 3, 2)
    out = {}
    for look, row in (("modern", 0), ("classic", 1)):
        for kind, col in (("plain", 0), ("build", 1)):
            out[(look, kind)] = keyed(c[row * 3 + col], False)
    return out


def _is_band(c, look):
    r, g, b, a = c
    if a < 200:
        return False
    if look == "modern":  # worn yellow scrap metal
        return r > 160 and g > 100 and b < 120 and r - b > 80
    return r > 190 and g > 140 and r - b > 45  # polished gold-cream


def band_shape(base, look):
    """The band's top edge, as a fraction of the base's height, for each column (None where there is
    none), and the columns its two ends (the rivets) reach to."""
    px = base.load()
    W, H = base.size
    top = []
    for x in range(W):
        y0 = None
        for y in range(H // 2, H):
            if _is_band(px[x, y], look) and all(_is_band(px[x, y + k], look) for k in range(1, 4) if y + k < H):
                y0 = y
                break
        top.append(None if y0 is None else y0 / H)
    return top


def allowed(side, top, look, base):
    """Where letters may go on a `side` px button: inside the band by MARGIN, clear of the rivets."""
    W = len(top)
    m = Image.new("L", (side, side), 0)
    px = m.load()
    k = side / W
    for x in range(side):
        t = top[min(W - 1, int(x / k))]
        if t is None:
            continue
        dx = (x + 0.5) / side - 0.5
        for y in range(round(t * side), side):
            dy = (y + 0.5) / side - 0.5
            if (dx * dx + dy * dy) ** 0.5 < 0.475:
                px[x, y] = 255
    # Not on a rivet: the painted base's dark round heads within the band's ends.
    bpx = base.resize((side, side), Image.LANCZOS).load()
    for x in range(side):
        for y in range(side // 2, side):
            if px[x, y]:
                r, g, b, a = bpx[x, y]
                if look == "modern" and max(r, g, b) - min(r, g, b) < 40 and abs(x / side - 0.5) > 0.3:
                    px[x, y] = 0
    return m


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


def game_icon(name, look):
    """One of the game's own painted icons (web/public/ui/icons), its Classic paint for Classic, at the
    largest size made (128, else 96, else 64); or `file:<path from the worktree>`, a picture used whole."""
    if name.startswith("file:"):
        im = Image.open(os.path.join(WT, name[5:])).convert("RGBA")
        return im.crop(im.getbbox())
    for n in ((name + "classic", name) if look == "classic" else (name,)):
        for side in (128, 96, 64):
            path = os.path.join(GAME_ICONS, f"{n}-{side}.webp")
            if os.path.exists(path):
                im = Image.open(path).convert("RGBA")
                return im.crop(im.getbbox())
    raise SystemExit(f"no game icon {name}")


def word_masks(text, cap_px, look):
    """The word straight, in Titan One at `cap_px` cap height, condensed, as masks drawn 4x larger:
    (ink, edge), and where the caps' top and bottom are."""
    big = 4
    font = ImageFont.truetype(FONT, 100)
    bb = font.getbbox("H")
    size = round(100 * cap_px * big / (bb[3] - bb[1]))
    font = ImageFont.truetype(FONT, size)
    cap_top = font.getbbox("H")[1]
    cap = font.getbbox("H")[3] - cap_top
    track = TRACK * cap
    widths = [font.getlength(ch) for ch in text]
    total = sum(widths) + track * (len(text) - 1)
    pad = 12 * big
    W, H = round(total + 2 * pad), round(cap * 2 + 2 * pad)
    ink = Image.new("L", (W, H), 0)
    di = ImageDraw.Draw(ink)
    x = pad
    y = pad - cap_top
    for ch, w in zip(text, widths):
        di.text((x, y), ch, font=font, fill=255)
        x += w + track
    # A light edge one px (at the phone's 3x) under the letters: pressed into the band.
    edge = ImageChops.offset(ink, 0, round(big * 1.0)).filter(ImageFilter.GaussianBlur(big * 0.4))
    edge = ImageChops.subtract(edge, ink)
    # Condense across, then back to 1x of the output for the warp's sampling (still 4x supersampled below).
    sq = lambda m: m.resize((round(W * WORD_SQUEEZE), H), Image.LANCZOS)  # noqa: E731
    return sq(ink), sq(edge), pad + cap / 2, big


def _bilinear(px, w, h, x, y):
    if x < 0 or y < 0 or x >= w - 1 or y >= h - 1:
        return 0
    x0, y0 = int(x), int(y)
    fx, fy = x - x0, y - y0
    a = px[x0, y0] * (1 - fx) + px[x0 + 1, y0] * fx
    b = px[x0, y0 + 1] * (1 - fx) + px[x0 + 1, y0 + 1] * fx
    return a * (1 - fy) + b * fy


def bend(masks, mid_y, big, side, cy, R):
    """Bends the straight word round the arc (centre (side/2, cy*side), radius R*side), the caps'
    middle on the arc, the letters' tops towards the centre, the word's middle at the bottom."""
    ss = 2  # supersampling of the output
    S = side * ss
    cx, ccy, rr = S / 2, cy * S, R * S
    k = big / ss  # source px per output px
    w0, h0 = masks[0].size
    outs = []
    pxs = [m.load() for m in masks]
    res = [Image.new("L", (S, S), 0) for _ in masks]
    rpx = [r.load() for r in res]
    half = w0 / 2
    # Only the band's rows: from the arc's radius less two caps to the disc's edge.
    y_from = int(ccy + rr - h0 / k)
    for y in range(max(0, y_from), S):
        dy = y + 0.5 - ccy
        for x in range(S):
            dx = x + 0.5 - cx
            rho = math.hypot(dx, dy)
            phi = math.atan2(dx, dy)
            sx = half + rr * phi * k
            sy = mid_y + (rho - rr) * k
            if 0 <= sx < w0 and 0 <= sy < h0:
                for p, rp in zip(pxs, rpx):
                    v = _bilinear(p, w0, h0, sx, sy)
                    if v:
                        rp[x, y] = int(v)
    for r in res:
        outs.append(r.resize((side, side), Image.LANCZOS))
    return outs


def word_layer(word, look, side, cy, R):
    ink, edge, mid_y, big = word_masks(word, CAP_CSS * SCALE, look)
    ink, edge = bend((ink, edge), mid_y, big, side, cy, R)
    out = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    lit = Image.new("RGBA", (side, side), EDGE[look] + (0,))
    lit.putalpha(edge.point(lambda v: int(v * 0.55)))
    out.alpha_composite(lit)
    fill = Image.new("RGBA", (side, side), INK[look] + (0,))
    fill.putalpha(ink)
    out.alpha_composite(fill)
    return out


def build_button(name, spec, look, kit, icon_set, shapes):
    word, icon_name, base_kind, size = spec
    icon_name = icon_name.format(look=look)
    side = DISC_CSS[size] * SCALE
    base = kit[(look, base_kind)]
    top, (cy, R) = shapes[(look, base_kind)]
    out = base.resize((side, round(base.height * side / base.width)), Image.LANCZOS)
    band_y = min(t for t in top[len(top) // 2 - 4: len(top) // 2 + 4] if t is not None) * side
    # The icon: one shared box in the face, centred (the top right stays clear for a badge).
    icon = (
        game_icon(icon_name[5:], look)
        if icon_name.startswith("game:")
        else game_icon(icon_name, look)
        if icon_name.startswith("file:")
        else icon_set.get(icon_name)
    )
    if icon is not None:
        fit = ICON_FIT.get(icon_name, 1.0)
        bw, bh = 0.54 * side * fit, (band_y - 0.10 * side) * 0.80 * fit
        k = min(bw / icon.width, bh / icon.height)
        # One visual weight for the set: a wide or chunky icon (Mail, Monsters) takes no more painted area
        # than ICON_AREA of its box; a slim one (Reports, Daydream) fills the box.
        area = icon.getchannel("A").point(lambda v: 1 if v > 127 else 0).histogram()[1] * k * k
        k *= min(1.0, (ICON_AREA * bw * bh / max(area, 1)) ** 0.5)
        ic = icon.resize((max(1, round(icon.width * k)), max(1, round(icon.height * k))), Image.LANCZOS)
        if icon_name == "collect":  # high in the face: the amount stands under it as real text
            cy_icon = 0.13 * side + ic.height / 2
        else:
            cy_icon = (0.07 * side + band_y) / 2 + 0.015 * side
        out.alpha_composite(ic, (round(side / 2 - ic.width / 2), round(cy_icon - ic.height / 2)))
    w = word_layer(word, look, side, cy, R)
    # The word stays inside the band: every inked px on the allowed area, eroded by MARGIN.
    room = allowed(side, top, look, base)
    grow = max(1, round(MARGIN * CAP_CSS * SCALE))
    room = room.filter(ImageFilter.MinFilter(2 * grow + 1))
    ink = w.getchannel("A").point(lambda v: 255 if v > 96 else 0)
    outside = ImageChops.subtract(ink, room)
    if outside.getbbox():
        raise SystemExit(f"{name} ({look}): word leaves the band at {outside.getbbox()}")
    out.alpha_composite(w)
    span = ink.getbbox()
    return out, (span[2] - span[0]) / side


# The word's plate (dock-art.css) covers the disc's foot from about here down.
PLATE_TOP = 0.80
# The right-hand column's discs are small and the plate is not, so there it covers more of the disc: icons higher.
COLUMN = {"board", "settings", "mail", "shop", "layout"}


def softer(p):
    """The blank slate came out a little violet: towards the grey-blue the other buttons had."""
    r, g, b = p[:3]
    if b > r + 18 and g < 135 and b < 190:
        return (round(r * 1.16), round(g * 1.12), round(b * 0.93))
    return (r, g, b)


def round_cut(cell, radius):
    """A disc centred in its cell, cut with a smooth circle (no magenta left on its rim)."""
    w, h = cell.size
    im = cell.convert("RGB")
    im.putdata([softer(p) for p in im.getdata()])
    mask = Image.new("L", (w * 4, h * 4), 0)
    box = [(w / 2 - radius) * 4, (h / 2 - radius) * 4, (w / 2 + radius) * 4, (h / 2 + radius) * 4]
    ImageDraw.Draw(mask).ellipse(box, fill=255)
    im.putalpha(mask.resize((w, h), Image.LANCZOS))
    r = math.ceil(radius)
    return im.crop((w // 2 - r, h // 2 - r, w // 2 + r, h // 2 + r))


def bare():
    sheet = Image.open(os.path.join(HERE, "r3/sheet.png")).convert("RGB")
    discs = {"plain": round_cut(sheet.crop((0, 0, 768, 1024)), 349), "build": round_cut(sheet.crop((768, 0, 1536, 1024)), 349)}
    icon_set = icons()
    out_dir = os.path.join(OUT_GAME, "bare")
    os.makedirs(out_dir, exist_ok=True)
    for name, (_, icon_name, kind, size) in {**BUTTONS, **EXTRA}.items():
        icon_name = icon_name.format(look="modern")
        side = DISC_CSS[size] * SCALE
        out = discs[kind].resize((side, side), Image.LANCZOS)
        icon = game_icon(icon_name.removeprefix("game:"), "modern") if ":" in icon_name else icon_set[icon_name]
        fit = ICON_FIT.get(icon_name, 1.0)
        bw, bh = 0.66 * side * fit, (0.53 if name in COLUMN else 0.60) * side * fit
        k = min(bw / icon.width, bh / icon.height)
        area = icon.getchannel("A").point(lambda v: 1 if v > 127 else 0).histogram()[1] * k * k
        k *= min(1.0, (0.58 * bw * bh / max(area, 1)) ** 0.5)
        ic = icon.resize((round(icon.width * k), round(icon.height * k)), Image.LANCZOS)
        # In the middle of what the plate leaves free; Collect's arrow high, its amount stands under it.
        mid = 0.24 if icon_name == "collect" else 0.365 if name in COLUMN else (0.05 + PLATE_TOP) / 2 + 0.01
        out.alpha_composite(ic, (round(side / 2 - ic.width / 2), round(mid * side - ic.height / 2)))
        out.save(os.path.join(out_dir, f"{name}.webp"), "WEBP", quality=90, method=6)


def view():
    sheet = Image.open(os.path.join(HERE, "v1/sheet.png")).convert("RGB")
    out_dir = os.path.join(OUT_GAME, "..", "view")
    os.makedirs(out_dir, exist_ok=True)
    for i, name in enumerate(["zoom-in", "zoom-out", "sound", "sound-off", "fullscreen", "fullscreen-off"]):
        x, y = 512 * (i % 3), 512 * (i // 3)
        im = round_cut(sheet.crop((x, y, x + 512, y + 512)), 221.5).resize((144, 144), Image.LANCZOS)
        im.save(os.path.join(out_dir, f"{name}.webp"), "WEBP", quality=90, method=6)


def main():
    if "--bare" in sys.argv or "--view" in sys.argv:
        if "--bare" in sys.argv:
            bare()
        if "--view" in sys.argv:
            view()
        return
    kit = bases()
    icon_set = icons()
    shapes = {}
    for key, base in kit.items():
        top = band_shape(base, key[0])
        shapes[key] = (top, (ARC_BOTTOM - ARC_R, ARC_R))
        print(f"{key[0]:8s} {key[1]:6s} band top {top[len(top) // 2]:.3f}")
    made = {}
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    for look in ("modern", "classic"):
        os.makedirs(os.path.join(HERE, "out", look), exist_ok=True)
        os.makedirs(os.path.join(OUT_GAME, look), exist_ok=True)
        for name, spec in {**BUTTONS, **EXTRA}.items():
            if only and name not in only:
                continue
            im, span = build_button(name, spec, look, kit, icon_set, shapes)
            if look == "modern":
                print(f"{name:11s} {im.width}px  word {span:.0%} of the disc across")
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
        # The dock's six over the More fan's seven, then the states and other yards' six.
        mine = dict(items)
        dock = ["map", "friends", "build", "more", "collect", "board"]
        fan = [n for n in BUTTONS if n not in dock]
        parts = [artlib.row([(n, mine[n]) for n in dock], gap=16, fsize=14),
                 artlib.row([(n, mine[n]) for n in fan], gap=16, fsize=14)]
        extra = [n for n in EXTRA if n in mine]
        parts.append(artlib.row([(n, mine[n]) for n in extra], gap=16, fsize=14))
        artlib.stack(parts, gap=10).save(os.path.join(HERE, "sheets", f"rows-all-{look}.png"))
        print("sheet", look, row.size)


if __name__ == "__main__":
    main()
