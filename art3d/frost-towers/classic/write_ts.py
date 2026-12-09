"""write_ts.py : writes `FROSTMAW_CLASSIC_ART` (web/src/game/yard/frostmawArt.ts, between its BEGIN/END lines) from
rows/*.jsonl (static_export.py, turn_export.py). Run after either.

    python3 write_ts.py
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
TS = HERE.parents[2] / "web/src/game/yard/frostmawArt.ts"
ORDER = [(160, "Frost Spire", "frostspire"), (161, "Aurora Beacon", "aurorabeacon"), (162, "Icicle Lance", "iciclelance"),
         (163, "Snowball Mortar", "snowballmortar"), (164, "Hush Totem", "hushtotem"), (165, "Rime Wall", "rimewall"),
         (166, "Ice Spike Trap", "icespiketrap")]
BEGIN = "  // BEGIN classic rows (art3d/frost-towers/classic/write_ts.py)\n"
END = "  // END classic rows\n"


def img(v):
    return "null" if v is None else "[" + ", ".join(json.dumps(x) for x in v) + "]"


def timeline(tl):
    return "[" + ", ".join(f'{{ row: {json.dumps(s["row"])}, seconds: {s["seconds"]} }}' for s in tl) + "]"


out = []
for type_, name, folder in ORDER:
    p = HERE / "rows" / f"{folder}.jsonl"
    if not p.exists():
        continue
    rows = [json.loads(l) for l in p.read_text().splitlines()]
    plain = [r for r in rows if "state" not in r]
    dmg = {r["level"]: r for r in rows if r.get("state") == "damaged"}
    dead = next((r for r in rows if r.get("state") == "destroyed"), None)
    out.append(f"  // {type_} {name}\n  {type_}: [\n")
    for r in plain:
        t = r["level"]
        frm = {1: 1, 2: 3, 3: 5}[t]
        s = f"    {{ from: {frm},\n      top: {img(r['top'])},\n      shadow: {img(r['shadow'])},\n      lift: 0,\n"
        if "turret" in r:
            tu, fi = r["turret"], r["fire"]
            s += (f"      turret: {{ body: {img(tu['body'])}, strip: {img(tu['strip'])}, grid: {tu['grid']}, pivot: [{tu['pivot'][0]}, {tu['pivot'][1]}],\n"
                  f"        aim: FROSTMAW_TURRET_AIM[\"{folder}.t{t}\"] }},\n"
                  f"      fire: {{ strip: {img(fi['strip'])}, grid: {fi['grid']}, headings: {fi['headings']}, releaseRow: {fi['release_row']},\n"
                  f"        timeline: {timeline(fi['timeline'])} }},\n")
        d = dmg.get(t)
        if d:
            s += f"      damaged: {{ top: {img(d['top'])}, shadow: {img(d['shadow'])} }},\n"
        if dead:
            s += f"      destroyed: {{ top: {img(dead['top'])}, shadow: {img(dead['shadow'])} }} }},\n"
        else:
            s = s.rstrip(",\n") + " },\n"
        out.append(s)
    out.append("  ],\n")
src = TS.read_text()
i, j = src.index(BEGIN) + len(BEGIN), src.index(END)
TS.write_text(src[:i] + "".join(out) + src[j:])
print("wrote", len([o for o in out if o.startswith("  //")]), "types")
