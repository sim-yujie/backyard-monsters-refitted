#!/usr/bin/env python3
"""
Builds web/public/fonts/emoji-cats/emoji-cats.woff2: 256 private characters
(U+EE00 to U+EEFF), each an empty space one and a half letters wide. A cat in a
typing box is one of them (web/src/ui/emoji/catPictures.ts), so the box keeps
the room its picture is drawn over.

  python3 tools/emoji/cat-font.py        (needs fonttools and brotli)
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables._g_l_y_f import Glyph

OUT = Path(__file__).resolve().parents[2] / "web/public/fonts/emoji-cats/emoji-cats.woff2"
WIDTH = 1500

font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder([".notdef", "cat"])
font.setupCharacterMap({code: "cat" for code in range(0xEE00, 0xEF00)})
# Browsers refuse a font with no drawing in it at all: a box for the character it lacks, which no text asks for.
box = TTGlyphPen(None)
box.moveTo((100, 0))
box.lineTo((100, 500))
box.lineTo((500, 500))
box.lineTo((500, 0))
box.closePath()
font.setupGlyf({".notdef": box.glyph(), "cat": Glyph()})
font.setupHorizontalMetrics({".notdef": (WIDTH, 100), "cat": (WIDTH, 0)})
# Lower than any text beside it: it never makes a line taller.
font.setupHorizontalHeader(ascent=600, descent=-100)
font.setupOS2(sTypoAscender=600, sTypoDescender=-100, sTypoLineGap=0, usWinAscent=600, usWinDescent=100)
font.setupNameTable({"familyName": "BYM Emoji Cats", "styleName": "Regular"})
font.setupPost()
font.font.flavor = "woff2"
OUT.parent.mkdir(parents=True, exist_ok=True)
font.save(OUT)
print(OUT, OUT.stat().st_size, "bytes")
