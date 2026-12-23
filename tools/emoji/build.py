#!/usr/bin/env python3
"""
Builds the chat's emoji files (beta 13) from their sources:

  web/public/emoji/twemoji/*.svg   Twemoji's drawings (art CC BY 4.0)
  web/public/emoji/neocat/*.webp   the chosen Neocats at 128 px (Volpeon, CC BY-NC-SA 4.0)
  web/src/game/emoji/unicode.txt   the picker's list: names and search words

  python3 -I tools/emoji/build.py <twemoji checkout> <emojibase-data package> <neocat folder>

Twemoji: https://github.com/jdecked/twemoji (made from b6b55fe).
Emojibase: https://www.npmjs.com/package/emojibase-data (18.0.0, MIT), names only.

Left out of Twemoji: country flags the game already draws (web/public/flags),
and couples and handshakes in two different skin tones (415 files), which the
page then leaves to the device's own font.
"""
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "web/public/emoji"
SIZE = 128
TONES = {f"1f3f{n}" for n in "bcdef"}

# Code (without colons) -> Volpeon's file, "neocat_<name>.png". Left out of the
# set: flags, guns and knives, police, and the ones that draw other companies'
# characters or products (kirby, amogus, haj, pikachu, toblerone).
NEOCAT = {
    "cathappy": "happy", "catlaugh": "laugh", "catlaughtears": "laugh_tears", "catlaughsweat": "laugh_sweat",
    "catlul": "lul", "catwink": "wink", "catcute": "cute", "catcool": "cool", "catsmug": "smug", "cathyper": "hyper",
    "catangel": "angel", "catdevil": "devil", "catevil": "evil", "catsad": "sad", "catcry": "cry",
    "catcryloud": "cry_loud", "catsob": "sob", "catpensive": "pensive", "catpleading": "pleading", "catpout": "pout",
    "catangry": "angry", "catyell": "yell", "catglare": "glare", "catconfused": "confused", "catthink": "think",
    "catthinking": "thinking", "catmagnify": "magnify", "catfacepalm": "facepalm", "catnervous": "nervous",
    "catshocked": "shocked", "catsurprised": "surprised", "catscream": "scream", "catdizzy": "dizzy",
    "catwoozy": "woozy", "catgoogly": "googly", "catmelt": "melt", "catblep": "blep", "catblush": "blush",
    "catowo": "owo", "catuwu": "uwu", "catheart": "heart", "cathug": "hug", "cathugheart": "hug_heart", "catpat": "pat",
    "catboop": "boop", "catapprove": "approve", "catthumbsup": "thumbsup", "catthumbsdown": "thumbsdown",
    "catreject": "reject", "catyes": "sign_yes", "catno": "sign_no", "catthx": "sign_thx", "catfloof": "floof",
    "catcomfy": "comfy", "catcomfymug": "comfy_mug", "catsip": "sip", "catsleep": "flop_sleep",
    "catcookie": "nom_cookie", "catpizza": "nom_pizza", "catbongodown": "bongo_down", "catlaptop": "laptop",
    "catbox": "box", "catpeek": "peek", "catastronaut": "astronaut", "catsanta": "santa",
}


def fresh(folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.iterdir():
        old.unlink()
    return folder


def twemoji(source: Path) -> set[str]:
    ours = {f.stem.upper() for f in (ROOT / "web/public/flags").iterdir()}
    out = fresh(PUBLIC / "twemoji")
    kept = set()
    for svg in sorted((source / "assets/svg").glob("*.svg")):
        points = svg.stem.split("-")
        if sum(point in TONES for point in points) > 1:
            continue
        if len(points) == 2 and all(re.fullmatch(r"1f1(e[6-9a-f]|f[0-9a-f])", point) for point in points):
            if "".join(chr(int(point, 16) - 0x1F1E6 + ord("A")) for point in points) in ours:
                continue
        shutil.copyfile(svg, out / svg.name)
        kept.add(svg.stem)
    shutil.copyfile(source / "LICENSE-GRAPHICS", out / "LICENSE")
    return kept


def file_of(emoji: str) -> str:
    points = [f"{ord(ch):x}" for ch in emoji]
    return "-".join(points if "200d" in points else [point for point in points if point != "fe0f"])


def names(package: Path, kept: set[str]) -> None:
    data = json.loads((package / "en/data.json").read_text())
    sets = [json.loads((package / f"en/shortcodes/{name}.json").read_text()) for name in ("joypixels", "github", "emojibase")]
    groups: dict[int, list[tuple[int, str]]] = {}
    for one in data:
        # 2 is "component": bare skin tones and hair. No group: single flag letters.
        if one.get("group") in (None, 2):
            continue
        flag = one["group"] == 9 and len(one["emoji"]) == 2
        if file_of(one["emoji"]) not in kept and not flag:
            continue
        codes: list[str] = []
        for each in sets:
            found = each.get(one["hexcode"], [])
            for code in [found] if isinstance(found, str) else found:
                if code not in codes and re.fullmatch(r"[a-z0-9_+\-]+", code):
                    codes.append(code)
        if not codes:
            continue
        said = set(re.split(r"[_\-]", " ".join(codes).replace(" ", "_")))
        words = [w for w in re.findall(r"[a-z0-9]+", " ".join([one["label"], *one.get("tags", [])]).lower()) if w not in said]
        line = f"{one['emoji']} {','.join(codes[:4])} {' '.join(dict.fromkeys(words))}".rstrip()
        groups.setdefault(one["group"], []).append((one["order"], line))
    text = "\n\n".join("\n".join(line for _, line in sorted(groups[key])) for key in sorted(groups))
    (ROOT / "web/src/game/emoji").mkdir(parents=True, exist_ok=True)
    (ROOT / "web/src/game/emoji/unicode.txt").write_text(text + "\n")


def neocat(source: Path) -> None:
    out = fresh(PUBLIC / "neocat")
    for code, name in NEOCAT.items():
        image = Image.open(source / f"neocat_{name}.png").convert("RGBA")
        image.thumbnail((SIZE, SIZE), Image.LANCZOS)
        image.save(out / f"{code}.webp", quality=82, method=6)
    shutil.copyfile(source / "LICENSE", out / "LICENSE")
    (out / "README.txt").write_text(
        "Neocat emojis by Volpeon, https://volpeon.ink/emojis/neocat/\n"
        "Licence: CC BY-NC-SA 4.0 (the LICENSE file here).\n"
        "Changed for the game: renamed, made 128 pixels and saved as WebP. The changed files keep the same licence.\n"
    )


if __name__ == "__main__":
    twemoji_source, emojibase, cats = (Path(arg) for arg in sys.argv[1:4])
    names(emojibase, twemoji(twemoji_source))
    neocat(cats)
