"""Takes sheet for one look: a row per take, the cut rings (levels 1-4) beside the take in the real game.

python3 -I make_takes.py <look: modern|classic> <out.png> [label per take, e.g. "rank 1"...]
Reads cut/<m|c><n>/<look>-cut.png and ../../.shots/try-<m|c><n>.png.
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SHOTS = HERE.parent.parent / ".shots"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
CROP = (560, 280, 1100, 580)  # the Under Hall and the towers in the 1366x768 shot


def main() -> None:
    look, out = sys.argv[1], Path(sys.argv[2])
    notes = sys.argv[3:]
    key = look[0]
    takes = sorted(p for p in (HERE / "cut").glob(f"{key}[0-9]") if (p / f"{look}-cut.png").exists())
    big = ImageFont.truetype(FONT, 44)
    small = ImageFont.truetype(FONT, 28)
    rings_w, rings_h = 1040, 520
    game_w, game_h = 1080, 600
    row_h = game_h + 70
    sheet = Image.new("RGB", (rings_w + game_w + 60, 90 + row_h * len(takes)), (24, 22, 26))
    draw = ImageDraw.Draw(sheet)
    draw.text((20, 18), f"Brimstone rune takes: {look.capitalize()}", font=big, fill=(255, 214, 90))
    for i, take in enumerate(takes):
        y = 90 + i * row_h
        label = f"Take {i + 1}" + (f"  ({notes[i]})" if i < len(notes) else "")
        draw.text((20, y), label, font=big, fill=(240, 240, 240))
        rings = Image.open(take / f"{look}-cut.png").resize((rings_w, rings_h), Image.Resampling.LANCZOS)
        sheet.paste(rings, (20, y + 60))
        for n in range(4):
            draw.text((30 + (n % 2) * rings_w // 2, y + 66 + (n // 2) * rings_h // 2), f"Rune {n + 1}", font=small, fill=(200, 200, 200))
        shot = SHOTS / f"try-{take.name}.png"
        if shot.exists():
            game = Image.open(shot).convert("RGB").crop(CROP).resize((game_w, game_h), Image.Resampling.LANCZOS)
            sheet.paste(game, (rings_w + 40, y + 60))
    sheet.save(out, quality=90) if out.suffix == ".webp" else sheet.save(out)
    print(out, sheet.size)


if __name__ == "__main__":
    main()
