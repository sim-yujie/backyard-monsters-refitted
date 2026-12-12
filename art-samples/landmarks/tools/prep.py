"""prep.py : one landmark's OpenStreetMap shapes (ODbL, "© OpenStreetMap contributors") -> parts/<name>.json for
landmark3d.py (Blender) and plan.py (the plain footprint drawing).

    python -I prep.py NAME [NAME ...]        (names in CANDIDATES below; `all` for every one)

Each part: its outline rings in metres (x east, y north, the landmark's middle at 0,0, turned by `yaw`), its bottom and
top height (OSM min_height/height, else the defaults below), its roof (OSM roof:shape/roof:height) and its OSM id and
tags. The source is Aleph's capture (aleph-data/captures/<name>/aleph-*/map.osm) when there is one, else the OSM API
copy of the same data (aleph-data/osmapi/<name>.osm, see osmapi_fetch.sh).
"""
import glob
import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path("/home/yujiesim/Coding/aleph-data")
OUT = HERE.parent / "parts"

# name: centre (lat, lon), radius (m) of what to keep, keep(tags) -> bool, default height, yaw (degrees, turns the
# landmark so its best side faces the game camera), and notes. Facts (year, OSM id) are for the desk sheet.
CANDIDATES = {
    "colosseum": dict(title="Colosseum", where="Rome, Italy", built="AD 70-80", osm="relation/1834818",
                      centre=(41.89021, 12.49223), radius=110, yaw=-20,
                      keep=lambda t: "building:part" in t and t.get("building:part") != "no" and t.get("min_level") != "-1"
                      and float(t.get("min_height", "0")) >= 0),
    "pisa": dict(title="Leaning Tower of Pisa", where="Pisa, Italy", built="1173-1372", osm="relation/12982355",
                 centre=(43.72302, 10.39663), radius=14, yaw=0,
                 keep=lambda t: t.get("building:part") == "yes"),
    "stonehenge": dict(title="Stonehenge", where="Wiltshire, England", built="c. 3000-1500 BC", osm="way/37118074",
                       centre=(51.17886, -1.82622), radius=28, yaw=40,
                       keep=lambda t: t.get("natural") == "stone" or t.get("historic") == "stone"),
    "parthenon": dict(title="Parthenon", where="Athens, Greece", built="447-432 BC", osm="way/910010406",
                      centre=(37.97150, 23.72662), radius=45, yaw=0,
                      keep=lambda t: t.get("building:part") == "yes"),
    "stbasil": dict(title="St Basil's Cathedral", where="Moscow, Russia", built="1555-1561", osm="relation/3030568",
                    centre=(55.75247, 37.62316), radius=40, yaw=0,
                    keep=lambda t: t.get("building:part") == "yes"),
    "angkor": dict(title="Angkor Wat", where="Siem Reap, Cambodia", built="early 1100s", osm="way/1113380295",
                   centre=(13.41250, 103.86700), radius=130, yaw=0,
                   keep=lambda t: t.get("building") == "temple" or t.get("building:part") == "yes"),
    "badaling": dict(title="Great Wall (Badaling)", where="Beijing, China", built="1505 (Ming)", osm="way/725267259",
                     centre=(40.3605, 116.0100), centre_on="725267259", radius=95, yaw=0,
                     keep=lambda t: t.get("building") == "tower" or t.get("barrier") == "city_wall"
                     or t.get("historic") == "citywalls"),
    "towerbridge": dict(title="Tower Bridge", where="London, England", built="1886-1894", osm="way/378541210",
                        centre=(51.50552, -0.07537), radius=75, yaw=0,
                        keep=lambda t: t.get("building:part") in ("yes", "bridge") or t.get("bridge:support") == "pier"),
    "himeji": dict(title="Himeji Castle", where="Himeji, Japan", built="1609", osm="way/23707900",
                   centre=(34.83933, 134.69402), radius=45, yaw=0,
                   keep=lambda t: "building" in t),
    "templeheaven": dict(title="Temple of Heaven", where="Beijing, China", built="1420 (hall rebuilt 1890)",
                         osm="way/43921139", centre=(39.88225, 116.40662), radius=30, yaw=0,
                         keep=lambda t: "building" in t),
}


def source(name):
    caps = sorted(glob.glob(str(DATA / "captures" / name / "aleph-*" / "map.osm")))
    if caps:
        return Path(caps[-1]), "aleph"
    return DATA / "osmapi" / f"{name}.osm", "osm-api"


def num(v, default=None):
    if v is None:
        return default
    try:
        return float(str(v).replace("m", "").strip().split(";")[0])
    except ValueError:
        return default


def load(path):
    root = ET.parse(path).getroot()
    nodes = {n.get("id"): (float(n.get("lat")), float(n.get("lon"))) for n in root.findall("node")}
    ntags = {n.get("id"): {t.get("k"): t.get("v") for t in n.findall("tag")} for n in root.findall("node") if n.find("tag") is not None}
    ways = {w.get("id"): ([nd.get("ref") for nd in w.findall("nd")], {t.get("k"): t.get("v") for t in w.findall("tag")})
            for w in root.findall("way")}
    rels = {r.get("id"): ([(m.get("type"), m.get("ref"), m.get("role")) for m in r.findall("member")],
                          {t.get("k"): t.get("v") for t in r.findall("tag")}) for r in root.findall("relation")}
    return nodes, ntags, ways, rels


def join_rings(segments):
    """Join open member ways of a multipolygon into closed rings."""
    rings, segs = [], [list(s) for s in segments if len(s) > 1]
    while segs:
        ring = segs.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]:
                    ring += s[1:]
                elif s[-1] == ring[-1]:
                    ring += s[-2::-1]
                elif s[-1] == ring[0]:
                    ring = s[:-1] + ring
                elif s[0] == ring[0]:
                    ring = s[:0:-1] + ring
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        rings.append(ring)
    return rings


def prep(name):
    c = CANDIDATES[name]
    path, kind = source(name)
    nodes, ntags, ways, rels = load(path)
    lat0, lon0 = c["centre"]
    if c.get("centre_on"):          # centre on one way's middle (the Great Wall: one of its towers)
        refs = ways[c["centre_on"]][0][:-1]
        lat0 = sum(nodes[r][0] for r in refs) / len(refs)
        lon0 = sum(nodes[r][1] for r in refs) / len(refs)
    yaw = math.radians(c["yaw"])

    def xy(ref):
        lat, lon = nodes[ref]
        x, y = (lon - lon0) * 111320.0 * math.cos(math.radians(lat0)), (lat - lat0) * 110540.0
        return [round(x * math.cos(yaw) - y * math.sin(yaw), 3), round(x * math.sin(yaw) + y * math.cos(yaw), 3)]

    parts, used = [], set()
    for rid, (members, tags) in rels.items():
        if tags.get("type") not in ("multipolygon", "building") or not c["keep"](tags):
            continue
        outer = [ways[r][0] for k, r, role in members if k == "way" and r in ways and role in ("outer", "")]
        inner = [ways[r][0] for k, r, role in members if k == "way" and r in ways and role == "inner"]
        rings = [dict(role="outer", pts=[xy(n) for n in r if n in nodes]) for r in join_rings(outer)]
        rings += [dict(role="inner", pts=[xy(n) for n in r if n in nodes]) for r in join_rings(inner)]
        if rings:
            parts.append(dict(id=f"relation/{rid}", tags=tags, rings=rings))
            used.update(r for k, r, role in members if k == "way")
    for wid, (refs, tags) in ways.items():
        if wid in used and not c["keep"](tags):
            continue
        if not c["keep"](tags) or not all(r in nodes for r in refs):
            continue
        closed = refs[0] == refs[-1] and len(refs) > 3
        parts.append(dict(id=f"way/{wid}", tags=tags, rings=[dict(role="outer" if closed else "line", pts=[xy(n) for n in refs])]))
    keep = []
    for p in parts:
        if p["rings"][0]["role"] == "line":     # a wall line: keep the runs of points inside the radius
            runs, run = [], []
            for q in p["rings"][0]["pts"]:
                if math.hypot(*q) <= c["radius"]:
                    run.append(q)
                elif run:
                    runs.append(run)
                    run = []
            runs.append(run)
            p["rings"] = [dict(role="line", pts=r) for r in runs if len(r) > 1]
            if not p["rings"]:
                continue
        pts = [q for r in p["rings"] for q in r["pts"]]
        cx, cy = sum(q[0] for q in pts) / len(pts), sum(q[1] for q in pts) / len(pts)
        if math.hypot(cx, cy) > c["radius"] and p["rings"][0]["role"] != "line":
            continue
        t = p["tags"]
        p["z0"] = num(t.get("min_height"), 0.0)
        p["z1"] = num(t.get("height"), None)
        p["roof"] = t.get("roof:shape", "flat")
        p["roof_h"] = num(t.get("roof:height"), 0.0)
        p["colour"] = t.get("building:colour") or t.get("colour")
        p["roof_colour"] = t.get("roof:colour")
        p["material"] = t.get("building:material") or t.get("material")
        keep.append(p)
    OUT.mkdir(exist_ok=True)
    info = {k: v for k, v in c.items() if k != "keep"}
    info.update(name=name, source=str(path), source_kind=kind, parts=keep)
    (OUT / f"{name}.json").write_text(json.dumps(info))
    print(f"{name}: {len(keep)} parts from {kind} {path}")


if __name__ == "__main__":
    for n in (list(CANDIDATES) if sys.argv[1:] == ["all"] else sys.argv[1:]):
        prep(n)
