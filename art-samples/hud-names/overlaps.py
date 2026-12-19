"""Lists overlapping boxes in shoot.mjs measurements: python3 overlaps.py <dir>"""
import json, sys, glob, os
for f in sorted(glob.glob(os.path.join(sys.argv[1], "*.json"))):
    items = [d for d in json.load(open(f)) if d["disc"][2] > 2 and d["disc"][3] > 2]
    bad = []
    for i, a in enumerate(items):
        ax, ay, aw, ah = a["disc"]
        for b in items[i + 1:]:
            bx, by, bw, bh = b["disc"]
            ox = min(ax + aw, bx + bw) - max(ax, bx)
            oy = min(ay + ah, by + bh) - max(ay, by)
            if ox > 1 and oy > 1:
                bad.append(f"{a['dock']} x {b['dock']} ({ox}x{oy})")
    shown = [d["dock"] for d in items if d.get("labelShown") and d.get("painted")]
    print(os.path.basename(f), "OK" if not bad else "; ".join(bad), "| labels shown:" if shown else "", shown or "")
