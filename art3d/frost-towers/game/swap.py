"""swap.py apply|revert : the LOCAL in-game check only, never committed. Appends to web/src/game/yard/buildingArtTiers.ts
a block that, when localStorage "frostSwap" names a frost tower, draws every Tesla (25) as that tower (tiers from levels
1, 5, 7), every Block (17) as the Rime Wall and every Booby Trap (24) as the Ice Spike Trap, from the exported rows
(game/rows/*.jsonl). "snowballmortar" draws every Cannon (20) as the Mortar; "frostset" does all of it at once
(Cannon = Mortar, Tesla = Spire, Sniper = Beacon, Laser = Hush, walls and traps frost); "frostlance" the same with
the Icicle Lance on the Snipers. `revert` restores the file from git.
"""
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TS = ROOT / "web/src/game/yard/buildingArtTiers.ts"
MARK = "// ---- LOCAL FROST SWAP (never commit) ----"

if sys.argv[1] == "revert":
    subprocess.run(["git", "-C", str(ROOT), "checkout", "--", str(TS)], check=True)
    sys.exit()

rows = {p.stem: [json.loads(l) for l in p.read_text().splitlines()] for p in (HERE / "rows").glob("*.jsonl")}


def tiers(name, froms):
    out = []
    pre = f"../{name}/"
    for r, f in zip([r for r in rows[name] if "state" not in r], froms):
        t = {"from": f, "top": [pre + r["top"][0], *r["top"][1:]],
             "shadow": [pre + r["shadow"][0], *r["shadow"][1:]] if r["shadow"] else None, "lift": 0}
        if "anim" in r:
            t["anim"] = {"strip": [pre + r["anim"][0], *r["anim"][1:]], "body": [pre + r["body"][0], *r["body"][1:]]}
            if "columns" in r:
                t["anim"]["columns"] = r["columns"]
        for st in ("damaged", "destroyed"):
            s = next((x for x in rows[name] if x.get("state") == st and x["level"] == r["level"]), None) or \
                next((x for x in rows[name] if x.get("state") == st), None)
            if s:
                t[st] = {"top": [pre + s["top"][0], *s["top"][1:]],
                         "shadow": [pre + s["shadow"][0], *s["shadow"][1:]] if s["shadow"] else None}
        out.append(t)
    return out


swaps = {n: tiers(n, [1, 5, 7]) for n in ("frostspire", "aurorabeacon", "hushtotem") if n in rows}


def mortar(froms, name="snowballmortar"):
    """A turning frost tower (the Snowball Mortar, the Icicle Lance) in the turret format: its idle turret strip turns
    as the Cannon's barrel does."""
    pre = f"../{name}/"
    aims = json.loads((HERE / f"rows/{name}-aim.json").read_text())
    out = []
    for r, f in zip([r for r in rows[name] if "state" not in r], froms):
        tu = r["turret"]
        t = {"from": f, "top": [pre + r["top"][0], *r["top"][1:]], "shadow": [pre + r["shadow"][0], *r["shadow"][1:]],
             "lift": 0, "turret": {"body": [pre + tu["body"][0], *tu["body"][1:]],
                                   "strip": [pre + tu["strip"][0], *tu["strip"][1:]], "grid": 8, "pivot": tu["pivot"],
                                   "aim": aims[f"{name}.t{r['level']}"]}}
        for st in ("damaged", "destroyed"):
            s = next((x for x in rows[name] if x.get("state") == st and x["level"] == r["level"]), None) or \
                next((x for x in rows[name] if x.get("state") == st), None)
            if s:
                t[st] = {"top": [pre + s["top"][0], *s["top"][1:]], "shadow": [pre + s["shadow"][0], *s["shadow"][1:]]}
        out.append(t)
    return out
src = TS.read_text()
if MARK in src:
    src = src[:src.index(MARK)]
src += f"""{MARK}
{{
  const swap = (() => {{ try {{ return window.localStorage.getItem("frostSwap"); }} catch {{ return null; }} }})();
  const towers: Record<string, unknown> = {json.dumps(swaps)};
  if (swap === "snowballmortar") {{
    for (const t of [TOWER_TIER_ART, NEW_ART] as Record<number, unknown>[]) t[20] = {json.dumps(mortar([1, 4, 7])) if "snowballmortar" in rows else "null"};
  }}
  if (swap === "frostlance") {{
    // the Lance on the Snipers, beside the Mortars (Cannons), the Spires (Teslas) and the Hush Totems (Lasers)
    for (const t of [TOWER_TIER_ART, NEW_ART] as Record<number, unknown>[]) {{
      t[20] = {json.dumps(mortar([1, 4, 7])) if "snowballmortar" in rows else "null"};
      t[21] = {json.dumps(mortar([1, 4, 7], "iciclelance")) if "iciclelance" in rows else "null"};
      t[25] = towers.frostspire; t[23] = towers.hushtotem;
    }}
  }}
  if (swap === "frostset") {{
    // the whole frost set at once: Cannon = Mortar, Tesla = Frost Spire, Sniper = Aurora Beacon, Laser = Hush Totem
    for (const t of [TOWER_TIER_ART, NEW_ART] as Record<number, unknown>[]) {{
      t[20] = {json.dumps(mortar([1, 4, 7])) if "snowballmortar" in rows else "null"};
      t[25] = towers.frostspire; t[21] = towers.aurorabeacon; t[23] = towers.hushtotem;
    }}
  }}
  if (swap === "frostset" || swap === "frostlance" || (swap && towers[swap])) {{
    if (towers[swap]) for (const t of [TOWER_TIER_ART, NEW_ART] as Record<number, unknown>[]) t[25] = towers[swap];
    for (const t of [BUILDING_3D_ART, NEW_ART] as Record<number, unknown>[]) {{
      t[17] = {json.dumps(tiers("rimewall", [1]))};
      t[24] = {json.dumps(tiers("icespiketrap", [1]))};
    }}
  }}
}}
"""
TS.write_text(src)
print("swap applied:", list(swaps))
