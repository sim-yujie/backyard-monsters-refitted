"""osmshapes.py : read an Aleph map.osm (OpenStreetMap XML, ODbL) and pull out the shapes of one landmark: every closed
way or multipolygon relation with a building / building:part / historic / man_made / barrier / natural=stone tag inside
a radius of a centre, with its tags and its outline in metres (x east, y north) from the centre.

    python osmshapes.py map.osm LAT LON RADIUS_M [--list] [--json OUT.json] [--keep KEY=VAL ...]
"""
import json
import math
import sys
import xml.etree.ElementTree as ET

KEYS = ("building", "building:part", "historic", "man_made", "barrier", "natural", "tourism", "amenity", "wall",
        "archaeological_site", "megalith_type", "leisure", "water", "waterway", "place_of_worship", "religion")


def load(path):
    root = ET.parse(path).getroot()
    nodes = {n.get("id"): (float(n.get("lat")), float(n.get("lon")), {t.get("k"): t.get("v") for t in n.findall("tag")})
             for n in root.findall("node")}
    ways = {w.get("id"): ([nd.get("ref") for nd in w.findall("nd")], {t.get("k"): t.get("v") for t in w.findall("tag")})
            for w in root.findall("way")}
    rels = {r.get("id"): ([(m.get("type"), m.get("ref"), m.get("role")) for m in r.findall("member")],
                          {t.get("k"): t.get("v") for t in r.findall("tag")}) for r in root.findall("relation")}
    return nodes, ways, rels


def xy(lat, lon, lat0, lon0):
    return ((lon - lon0) * 111320.0 * math.cos(math.radians(lat0)), (lat - lat0) * 110540.0)


def area(ring):
    return 0.5 * sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))


def main():
    path, lat0, lon0, rad = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
    keep = [a.split("=", 1) for a in sys.argv[sys.argv.index("--keep") + 1:]] if "--keep" in sys.argv else []
    nodes, ways, rels = load(path)
    out = []

    def ring_of(refs):
        return [xy(nodes[r][0], nodes[r][1], lat0, lon0) for r in refs if r in nodes]

    def interesting(tags):
        if keep:
            return any(tags.get(k) == v or (v == "*" and k in tags) for k, v in keep)
        return any(k in tags for k in KEYS)

    for wid, (refs, tags) in ways.items():
        if not interesting(tags):
            continue
        ring = ring_of(refs)
        if not ring:
            continue
        cx = sum(p[0] for p in ring) / len(ring)
        cy = sum(p[1] for p in ring) / len(ring)
        if math.hypot(cx, cy) > rad:
            continue
        closed = refs[0] == refs[-1]
        out.append(dict(id=f"way/{wid}", tags=tags, closed=closed, rings=[ring], area=abs(area(ring)) if closed else 0))
    for rid, (members, tags) in rels.items():
        if not interesting(tags) or tags.get("type") not in ("multipolygon", "building"):
            continue
        rings = []
        for kind, ref, role in members:
            if kind == "way" and ref in ways and role in ("outer", "inner", "outline"):
                rings.append(dict(role=role, pts=ring_of(ways[ref][0])))
        if not rings:
            continue
        pts = [p for r in rings for p in r["pts"]]
        cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if math.hypot(cx, cy) > rad:
            continue
        out.append(dict(id=f"relation/{rid}", tags=tags, closed=True, rings=[r["pts"] for r in rings],
                        roles=[r["role"] for r in rings], area=sum(abs(area(r["pts"])) for r in rings if r["role"] != "inner")))
    for nid, (lat, lon, tags) in nodes.items():
        if tags and interesting(tags) and ("natural" in tags or "historic" in tags or "man_made" in tags):
            x, y = xy(lat, lon, lat0, lon0)
            if math.hypot(x, y) <= rad:
                out.append(dict(id=f"node/{nid}", tags=tags, closed=False, rings=[[(x, y)]], area=0))
    out.sort(key=lambda o: -o["area"])
    if "--list" in sys.argv:
        for o in out:
            t = {k: v for k, v in o["tags"].items() if not k.startswith(("name:", "wikipedia:", "source", "alt_name:", "old_name:"))}
            print(f"{o['id']:18} area={o['area']:9.0f} n={sum(len(r) for r in o['rings']):4} {json.dumps(t, ensure_ascii=False)[:260]}")
    if "--json" in sys.argv:
        with open(sys.argv[sys.argv.index("--json") + 1], "w") as f:
            json.dump(dict(centre=[lat0, lon0], radius=rad, shapes=out), f)


main()
