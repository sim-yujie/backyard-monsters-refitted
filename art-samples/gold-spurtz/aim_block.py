"""aim_block.py <formatted aims file> <aims file in git> <key> : copies one entry (e.g. "151.t1") from a prettier-formatted
copy of turretAimData.ts into the real one, in place of its old entry or before the end, so no other entry is reflowed
(the file in git was formatted by an older prettier that wraps a little earlier)."""
import sys
from pathlib import Path

src, dst, key = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]


def block(text):
    at = text.find(f'\n  "{key}": {{')
    if at < 0:
        return None, None
    return at, text.find("\n  },", at) + len("\n  },")


s = src.read_text(encoding="utf-8")
a, b = block(s)
assert a is not None, f"{key} not in {src}"
entry = s[a:b]
d = dst.read_text(encoding="utf-8")
a2, b2 = block(d)
if a2 is None:
    end = d.rindex("\n} satisfies")
    d = d[:end] + entry + d[end:]
else:
    d = d[:a2] + entry + d[b2:]
dst.write_text(d, encoding="utf-8")
print("aims:", key, "in", dst.name)
