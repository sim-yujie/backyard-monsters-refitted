"""Run the standard packer with transparent backgrounds preserved during dithering."""
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "kit"))

import pack
from common import Monster


def preserve_clear_pixels(original):
    def palette(rgba):
        indexed = original(rgba)
        # Error diffusion can turn alpha 0 into alpha 1 or 2 next to the shadow.
        # Only map pixels with zero input coverage to the transparent swatch.
        alpha = indexed.convert("RGBA").getchannel("A")
        offset = alpha.tobytes().index(0)
        swatch = indexed.getpixel((offset % indexed.width, offset // indexed.width))
        indexed.paste(swatch, mask=rgba.getchannel("A").point(lambda a: 255 if a == 0 else 0))
        return indexed

    return palette


if __name__ == "__main__":
    pack.palette = preserve_clear_pixels(pack.palette)
    pack.pack(Monster(HERE), sharpen=True)
