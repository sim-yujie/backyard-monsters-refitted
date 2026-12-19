"""models.py : parts/<name>.json (OSM shapes) -> models/<name>.json, the solids landmark3d.py builds in Blender.

    python -I models.py NAME [NAME ...] | all

A solid is one of
  prism : rings (outer first, then holes) extruded from z0 to z1, then a roof (flat, pyramidal, dome, onion, gabled,
          hipped) of height roof_h on top; mat names a material in landmark3d.py's palette; rock=True roughens it
  wall  : a polyline (a wall's centre line) of width w from z0 to z1, with battlements if merlons=True
  cyl   : a column (x, y, r, z0, z1), optionally fluted
All in metres, x east / y north turned by the candidate's yaw (prep.py), then turned again here (`turn`) so the
landmark's long side runs along the screen. `plain` is the OSM shape alone (for the plain render): every part as a
prism of its own height, nothing added. `styled` is the game model.
"""
import json
import math
import sys
from pathlib import Path

from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
PARTS = HERE.parent / "parts"
OUT = HERE.parent / "models"


def poly_of(part):
    outs = [Polygon(r["pts"]) for r in part["rings"] if r["role"] == "outer" and len(r["pts"]) > 3]
    ins = [Polygon(r["pts"]) for r in part["rings"] if r["role"] == "inner" and len(r["pts"]) > 3]
    g = unary_union([o.buffer(0) for o in outs]) if outs else None
    if g is not None and ins:
        g = g.difference(unary_union([i.buffer(0) for i in ins]))
    return g


def rings_of(g):
    """shapely polygon(s) -> list of ring lists ([outer, hole, hole...]) per polygon."""
    polys = list(g.geoms) if isinstance(g, MultiPolygon) else [g]
    out = []
    for p in polys:
        if p.is_empty or p.area < 0.05:
            continue
        p = p.simplify(0.05)
        out.append([[list(map(lambda v: round(v, 3), c)) for c in p.exterior.coords[:-1]]] +
                   [[list(map(lambda v: round(v, 3), c)) for c in h.coords[:-1]] for h in p.interiors])
    return out


def prism(g, z0, z1, mat, roof="flat", roof_h=0.0, **kw):
    return [dict(kind="prism", rings=r, z0=z0, z1=z1, mat=mat, roof=roof, roof_h=roof_h, **kw) for r in rings_of(g)]


def principal_angle(points):
    """Angle (degrees) of the long axis of a point cloud."""
    n = len(points)
    mx, my = sum(p[0] for p in points) / n, sum(p[1] for p in points) / n
    sxx = sum((p[0] - mx) ** 2 for p in points)
    syy = sum((p[1] - my) ** 2 for p in points)
    sxy = sum((p[0] - mx) * (p[1] - my) for p in points)
    return math.degrees(0.5 * math.atan2(2 * sxy, sxx - syy))


def height_of(p, default_h=3.0):
    """OSM height, else building:levels x 3.2 m, else default_h (the plain render then shows the outline only)."""
    if p["z1"] is not None:
        return p["z1"]
    lv = p["tags"].get("building:levels")
    try:
        return float(lv) * 3.2 + p["z0"]
    except (TypeError, ValueError):
        return p["z0"] + default_h


def plain(d, default_h=3.0):
    solids = []
    for p in d["parts"]:
        if p["rings"][0]["role"] == "line":
            for r in p["rings"]:
                solids.append(dict(kind="wall", pts=r["pts"], w=float(p["tags"].get("width", 5)), z0=0.0,
                                   z1=p["z1"] or 6.0, mat="clay"))
            continue
        g = poly_of(p)
        if g is None or g.is_empty:
            continue
        z1 = height_of(p, default_h)
        roof = p["roof"] if p["roof"] in ("pyramidal", "dome", "onion", "gabled", "hipped", "round") else "flat"
        rh = p["roof_h"] or (0.0 if roof == "flat" else min(3.0, (z1 - p["z0"]) * 0.4))
        solids += prism(g, p["z0"], z1, "clay", roof, rh)
    return solids


# ---------------------------------------------------------------------------------------------------- Stonehenge
def stonehenge(d):
    """Each OSM stone outline (way, natural=stone) becomes a stone of its own shape. Heights are not in OSM: from the
    stone's ring and size (the published layout): the outer sarsen circle stands 4.1 m with lintels on top where two
    uprights stand close (OSM's long curved outline on the north-east IS a lintel run seen from above: uprights are
    added under it); the five big outlines of the inner horseshoe are the trilithons (split into two uprights, 6-7 m,
    and a lintel); bluestones 1.8 m; big outlines elsewhere lie fallen (1 m); the Altar Stone (level -1) lies flat."""
    solids, uprights = [], []
    stones = []
    for p in d["parts"]:
        g = poly_of(p)
        if g is None or g.is_empty:
            continue
        c = g.centroid
        stones.append(dict(g=g, r=math.hypot(c.x, c.y), a=g.area, tags=p["tags"], id=p["id"]))
    for s in stones:
        g, r, a = s["g"], s["r"], s["a"]
        rect = g.minimum_rotated_rectangle
        xs = list(rect.exterior.coords)
        e1, e2 = math.dist(xs[0], xs[1]), math.dist(xs[1], xs[2])
        long_ = max(e1, e2)
        if s["tags"].get("name") == "Altar Stone":
            solids += prism(g, 0, 0.55, "stone", rock=True)
        elif a > 18:                                   # the lintel run of the outer circle, seen from above
            solids += prism(g, 4.1, 4.95, "lintel", rock=True, bevel=0.12)
            # uprights under it: the run cut into pieces 2.1 m long round the circle, 1.0 m gaps
            ang = [math.atan2(y, x) for x, y in g.exterior.coords]
            a0, a1 = min(ang), max(ang)
            rr = r
            n = max(2, int((a1 - a0) * rr / 3.2))
            for i in range(n):
                t = a0 + (i + 0.5) * (a1 - a0) / n
                post = Point(rr * math.cos(t), rr * math.sin(t))
                box = affinity.rotate(Polygon([(-1.05, -0.55), (1.05, -0.55), (1.05, 0.55), (-1.05, 0.55)]),
                                      math.degrees(t) + 90, origin=(0, 0))
                box = affinity.translate(box, post.x, post.y).intersection(g.buffer(0.1))
                if box.area > 0.5:
                    solids += prism(box, 0, 4.1, "sarsen", rock=True, bevel=0.1)
        elif 5.5 < r < 9.6 and a > 7:                  # a trilithon: two uprights and a lintel
            ang = math.radians(principal_angle(list(g.exterior.coords)))
            cx, cy = g.centroid.x, g.centroid.y
            h = 7.3 if a > 15 else 6.5 if a > 11 else 6.0
            for side in (-1, 1):
                cut = affinity.rotate(Polygon([(0.35 * side, -20), (20 * side, -20), (20 * side, 20), (0.35 * side, 20)]),
                                      math.degrees(ang), origin=(0, 0))
                half = g.intersection(affinity.translate(cut, cx, cy)).buffer(-0.08)
                solids += prism(half, 0, h, "sarsen", rock=True, bevel=0.12)
            lint = g.buffer(-0.15).minimum_rotated_rectangle
            solids += prism(affinity.scale(lint, 1.0, 1.0), h, h + 1.0, "lintel", rock=True, bevel=0.12)
        elif a > 7:                                    # a big stone lying fallen
            solids += prism(g, 0, 1.0, "fallen", rock=True, bevel=0.2)
        elif a > 2.5 and r > 13.5:                     # an upright of the outer circle
            solids += prism(g, 0, 4.1, "sarsen", rock=True, bevel=0.1)
            uprights.append(s)
        elif a > 2.5:
            solids += prism(g, 0, 2.4, "sarsen", rock=True, bevel=0.1)
        elif a > 0.7:                                  # bluestones
            solids += prism(g, 0, 1.8, "blue", rock=True, bevel=0.08)
        else:
            solids += prism(g, 0, 0.7, "blue", rock=True, bevel=0.06)
    # lintels on the outer circle where two neighbouring uprights stand close
    ups = sorted(uprights, key=lambda s: math.atan2(s["g"].centroid.y, s["g"].centroid.x))
    for s1, s2 in zip(ups, ups[1:] + ups[:1]):
        if s1["g"].distance(s2["g"]) < 1.6:
            band = unary_union([s1["g"], s2["g"]]).convex_hull.buffer(0.05)
            ring = Point(0, 0).buffer(s1["r"] + 0.6).difference(Point(0, 0).buffer(s1["r"] - 0.6))
            lint = band.intersection(ring)
            if lint.area > 1:
                solids += prism(lint, 4.1, 4.9, "lintel", rock=True, bevel=0.1)
    return solids, dict(ground="lawn", vex=1.5, turn=0, fill=0.88)


# ---------------------------------------------------------------------------------------------------- Colosseum
def colosseum(d):
    """OSM's parts as they are (outer wall 48.5 m where it stands, the rings of 36, 24 and 12 m, the radial walls of
    15 m on the fallen side, the arena's ruins), each with its own height; the arcades (80 arches round each of the
    three storeys, small windows in the attic) are cut into the walls in landmark3d.py (`arcade` on the solid)."""
    solids = []
    pts = [q for p in d["parts"] for r in p["rings"] for q in r["pts"]]
    storeys = (10.5, 22.3, 33.9)                       # the three arcaded storeys' tops; the attic above to 48.5
    arena = None
    for p in d["parts"]:
        g = poly_of(p)
        if g is None or g.is_empty:
            continue
        z1 = p["z1"]
        if p["id"] == "relation/1834825":              # the podium ring: its hole is the arena
            inner = [r["pts"] for r in p["rings"] if r["role"] == "inner"]
            if inner:
                arena = Polygon(inner[0]).buffer(0)
        travertine = z1 >= 36
        mat = "travertine" if travertine else "brick" if not p["tags"].get("ruins") else "ruin"
        n = sum(1 for z in storeys if z <= z1 + 0.5) if (travertine or z1 >= 24) and p["id"] != "relation/1834829" else 0
        solids += prism(g, 0, z1, mat, arcade=n + (1 if z1 >= 48 else 0), storeys=list(storeys))
        if z1 >= 48:                                    # the facade's cornices: a band at each storey line, along
            hull = g.convex_hull                        # the wall's outer face only (not past its broken ends)
            band = g.buffer(0.6, join_style=2).difference(g.buffer(-1.2)).intersection(hull)
            for z in storeys:
                if z < z1 - 1:
                    solids += prism(band, z - 0.5, z + 0.6, "cornice")
            solids += prism(g.buffer(0.3, join_style=2).intersection(hull), z1 - 0.9, z1 + 0.4, "cornice")
        elif travertine:                                # the inner arcade ring: its storey bands on the outer face
            outer = Polygon(max((r["pts"] for r in p["rings"] if r["role"] == "outer"), key=len)).buffer(0)
            band = outer.buffer(0.5, join_style=2).difference(outer.buffer(-1.0))
            for z in storeys:
                if z < z1 - 1:
                    solids += prism(band, z - 0.5, z + 0.6, "cornice")
            solids += prism(g.buffer(0.3, join_style=2), z1 - 0.9, z1 + 0.4, "cornice")
    if arena is not None:
        solids += prism(arena.buffer(0.3), 0, 1.2, "arena")
        # the hypogeum: the dark maze under the missing floor, a long slot down the middle and cross walls
        c = arena.centroid
        ang = principal_angle(list(arena.exterior.coords))
        slot = affinity.rotate(Polygon([(-30, -5), (30, -5), (30, 5), (-30, 5)]), ang, origin=(0, 0))
        solids += prism(affinity.translate(slot, c.x, c.y).intersection(arena.buffer(-4)), 1.15, 1.25, "pit")
    return solids, dict(ground="cobble", vex=1.6, turn=45 - principal_angle(pts))


# ------------------------------------------------------------------------------------------- the quick styled ones
def from_parts(d, mat_of, default_h=3.0, roof_of=None, skip=lambda p: False):
    """Every OSM part as a prism of its own height and roof, its material from mat_of(part)."""
    solids = []
    for p in d["parts"]:
        if skip(p) or p["rings"][0]["role"] == "line":
            continue
        g = poly_of(p)
        if g is None or g.is_empty:
            continue
        z1 = height_of(p, default_h)
        roof = roof_of(p) if roof_of else p["roof"]
        roof = roof if roof in ("pyramidal", "dome", "onion", "gabled", "hipped", "round", "bud") else "flat"
        rh = p["roof_h"] or (0.0 if roof == "flat" else min(3.0, (z1 - p["z0"]) * 0.4))
        solids += prism(g, p["z0"], z1, mat_of(p), roof, rh)
    return solids


def parthenon(d):
    sol = from_parts(d, lambda p: "marble_old")
    pts = [q for p in d["parts"] for r in p["rings"] for q in r["pts"]]
    return sol, dict(ground="rock", vex=1.35, turn=45 - principal_angle(pts), fill=0.9)


def stbasil(d):
    """Walls red brick with white trim; the gold parts (OSM #ffd700) gold; the domes (round roofs and the small parts
    above 18 m) striped and coloured per chapel by the bearing from the middle, as the real nine domes differ."""
    pal = ["dome_green", "dome_redwhite", "dome_blue", "dome_yellow", "dome_greenyellow", "dome_redgreen",
           "dome_bluewhite", "dome_orange"]

    def mat(p):
        if p.get("colour") == "#ffd700" or p.get("roof_colour") == "#ffd700":
            return "gold"
        g = poly_of(p)
        c = g.centroid if g is not None and not g.is_empty else Point(0, 0)
        if p["roof"] == "round" or (p["z0"] >= 18 and g is not None and g.area < 90):
            if math.hypot(c.x, c.y) < 3:
                return "tent"
            k = int(((math.degrees(math.atan2(c.y, c.x)) + 360 + 22.5) % 360) // 45)
            return pal[k]
        if p["roof"] in ("pyramidal", "gabled", "hipped") and p["z0"] >= 12:
            return "roof_green"
        return "brick_red" if p["z0"] < 18 else "brick_red2"
    return from_parts(d, mat), dict(ground="cobble", vex=1.0, turn=0, fill=0.88)


def angkor(d):
    def roof(p):
        return "bud" if p["roof"] == "round" else p["roof"]
    sol = from_parts(d, lambda p: "sandstone", roof_of=roof)
    for x in sol:                                   # the lotus-bud towers: much taller than OSM's 2 m round roofs
        if x.get("roof") == "bud":
            rh = max(x["roof_h"], (x["z1"] - x["z0"]) * 1.6)
            x["z1"] += rh - x["roof_h"]
            x["roof_h"] = rh
    return sol, dict(ground="grass", vex=1.5, turn=0, fill=0.92)


def towerbridge(d):
    def mat(p):
        t = p["tags"]
        if t.get("building:colour") == "lightblue" or t.get("building:material") == "steel":
            return "bridge_blue"
        if p["roof"] in ("pyramidal", "gabled"):
            return "slate"
        return "portland"
    pts = [q for p in d["parts"] for r in p["rings"] for q in r["pts"]]
    return from_parts(d, mat), dict(ground="water", vex=1.0, turn=45 - principal_angle(pts), fill=0.95)


def pisa(d):
    """From OSM's storey rings and capitals: the solid base, the bands and gallery floors (OSM rings 7.6-8.1 m) as
    discs, a recessed core wall behind the galleries, a column under every OSM capital (0.2 m rings, 30 per storey)
    from the floor below up to it, and the belfry. OSM maps the tower upright; the lean (3.97 degrees, to the south)
    is added as a shear in landmark3d.py (opts.shear)."""
    sol = []
    parts = []
    for p in d["parts"]:
        for r in p["rings"]:
            if r["role"] == "outer" and len(r["pts"]) > 3:
                g = Polygon(r["pts"]).buffer(0)
                parts.append((p, g, math.sqrt(g.area / math.pi)))
    floors = sorted({p["z1"] for p, g, R in parts if R > 7.5})
    for p, g, R in parts:
        if R > 5.9 and (p["z1"] - p["z0"]) > 0.15 or R > 7.5:
            sol += prism(g, p["z0"], p["z1"], "marble" if R < 8 else "marble_trim")
    core = [p for p, g, R in parts if 4 < R < 5]
    c = parts[0][1].centroid
    sol += prism(Point(c.x, c.y).buffer(6.5, 32), 13.0, 48.0, "marble_shade")
    for p, g, R in parts:
        if R < 0.3:
            ctr = g.centroid
            z1 = p["z0"]
            z0 = max([f for f in floors if f <= z1 - 0.5], default=z1 - 4.0)
            if p["z1"] - p["z0"] > 2:                       # the belfry's columns are mapped full height
                z0, z1 = p["z0"], p["z1"]
            sol.append(dict(kind="cyl", x=ctr.x, y=ctr.y, r=0.34, z0=z0, z1=z1 + 0.1, mat="marble"))
    sol += prism(Point(c.x, c.y).buffer(1.2, 16), 56.0, 57.5, "marble_trim", "dome", 1.2)
    return sol, dict(ground="lawn_sq", vex=1.0, turn=0, fill=0.5, shear=(0.0, -math.tan(math.radians(3.97))))


def himeji(d):
    """Footprints only in OSM (the keep: building=castle, 6 levels): each building is a battered stone base, then
    white plastered storeys, each under a grey hipped roof that overhangs, smaller going up."""
    sol = []
    blds = []
    for p in d["parts"]:
        g = poly_of(p)
        if g is None or g.is_empty or g.area < 60:
            continue
        blds.append((p, g.minimum_rotated_rectangle))
    for p, g in blds:
        keep = p["tags"].get("building") == "castle"
        tiers = 5 if keep else 2 if g.area > 200 else 1
        base = 9.0 if keep else 6.0
        sol += prism(g.buffer(1.5, join_style=2), 0, base, "castle_stone", taper=0.86)
        c = g.centroid
        z = base
        for i in range(tiers):
            k = 0.86 * (1 - 0.13 * i)
            ring = affinity.scale(g, k, k, origin=c)
            h = 4.2 if keep else 3.6
            sol += prism(ring, z, z + h, "plaster")
            sol += prism(affinity.scale(ring, 1.28, 1.28, origin=c), z + h - 0.2, z + h + 2.4, "roof_grey", "hipped", 2.2)
            z += h + 1.6
    pts = [q for p, g in blds for q in g.exterior.coords]
    return sol, dict(ground="gravel", vex=1.0, turn=0, fill=0.9)


def templeheaven(d):
    """OSM has the hall's round outline (38 m tall); the three marble terraces round it and the three blue roofs are
    added from the hall's real proportions."""
    g = poly_of(d["parts"][0])
    c = g.centroid
    R = math.sqrt(g.area / math.pi)
    circ = lambda r: Point(c.x, c.y).buffer(r, 48)
    sol = []
    for i, (k, h) in enumerate(((2.3, 1.6), (1.95, 1.6), (1.6, 1.6))):
        sol += prism(circ(R * k), 2.0 * i, 2.0 * i + h, "marble")
        sol += prism(circ(R * k + 0.4).difference(circ(R * k - 0.4)), 2.0 * i + h, 2.0 * i + h + 0.9, "marble_trim")
    z = 4.8
    for i, (k, wh, rh) in enumerate(((1.0, 7.0, 3.2), (0.8, 5.0, 3.0), (0.6, 4.0, 4.2))):
        sol += prism(circ(R * k * 0.95), z, z + wh, "lacquer_red")
        sol += prism(circ(R * k * 1.22), z + wh, z + wh + rh, "glazed_blue", "taper", rh, taper=0.55 if i < 2 else 0.05)
        z += wh + rh * 0.55
    sol += prism(circ(R * 0.06), z + 1.0, z + 3.0, "gold", "pyramidal", 1.0)
    return sol, dict(ground="cobble", vex=1.35, turn=0, fill=0.92)


def badaling(d):
    """The wall's OSM line (and its towers' outlines) on a ridge: the wall runs along the top of a hill, 7 m high
    with battlements, the towers 11 m (OSM) with a parapet."""
    sol = []
    for p in d["parts"]:
        if p["rings"][0]["role"] == "line":
            for r in p["rings"]:
                sol.append(dict(kind="wall", pts=r["pts"], w=9.0, z0=-4.0, z1=8.0, mat="wall_grey", hill=True,
                                merlons=True))
        else:
            g = poly_of(p)
            if g is not None and not g.is_empty:
                sol += prism(g.buffer(2.5, join_style=2), -4.0, 14.0, "wall_grey", hill=True, merlons=True)
    pts = [q for p in d["parts"] for r in p["rings"] for q in r["pts"]]
    return sol, dict(ground="ridge", vex=1.4, turn=45 - principal_angle(pts), fill=0.95,
                     ridge=[q for p in d["parts"] if p["rings"][0]["role"] == "line" for r in p["rings"] for q in r["pts"]])


# ------------------------------------------------------------------------------------------- round 2 (detail.py)
def ghost(g):
    """Solids that only set the fit (the landmark's plan extent); detail.py builds the landmark itself."""
    return [dict(x, ghost=True) for x in prism(g, 0, 0.1, "clay")]


def pisa2(d):
    """Round 2: the tower is modelled in detail.py (`pisa`) round OSM's base circle (R 7.74 m + its two steps)."""
    lean = math.tan(math.radians(4.0)) / math.sqrt(2)  # sol r1: lean toward the screen's left, ~8% of the height
    return ghost(Point(0, 0).buffer(9.0, 48)), dict(ground="lawn_sq", vex=1.0, turn=0, fill=0.55,
                                                     shear=(-lean, -lean), detail={})


def templeheaven2(d):
    """Round 2: OSM's round hall (its radius) on the terraces, all modelled in detail.py (`templeheaven`)."""
    g = poly_of(d["parts"][0])
    R = math.sqrt(g.area / math.pi)
    return ghost(Point(0, 0).buffer(R * 2.25 + 4.3, 64)), dict(ground="cobble", vex=1.3, turn=0, fill=0.94,
                                                                 hall_r=round(R, 2), detail={})


def poly_rings(x):
    return Polygon(x["rings"][0], x["rings"][1:]).buffer(0)


def colosseum2(d):
    """Round 2 (sol r1, MEDIUM): the outer wall's top broken in four places (2.5 m notches through the attic and
    its cornice), so the rim is not one clean ring."""
    sol, opts = colosseum(d)
    out, notch = [], None
    tall = [x for x in sol if x["mat"] == "travertine" and x["z1"] >= 48]
    if tall:
        g = unary_union([poly_rings(x) for x in tall])
        pts = list(g.exterior.coords) if g.geom_type == "Polygon" else [q for gg in g.geoms for q in gg.exterior.coords]
        mx, my = sum(q[0] for q in pts) / len(pts), sum(q[1] for q in pts) / len(pts)
        cx, cy = -1.5, 2.0                              # the ellipse's middle (OSM arena), roughly
        angs = sorted(math.atan2(q[1] - cy, q[0] - cx) for q in pts)
        a0, a1 = angs[int(len(angs) * 0.08)], angs[int(len(angs) * 0.92)]
        cuts = []
        for t, w in ((0.18, 7.0), (0.41, 4.5), (0.63, 9.0), (0.86, 5.5)):
            a = a0 + (a1 - a0) * t
            box = affinity.rotate(Polygon([(0, -w / 2), (120, -w / 2), (120, w / 2), (0, w / 2)]), math.degrees(a),
                                  origin=(0, 0))
            cuts.append(affinity.translate(box, cx, cy))
        notch = unary_union(cuts)
    for x in sol:
        if notch is not None and x["mat"] == "travertine" and x["z1"] >= 48:
            g = poly_rings(x)
            out.append(dict(x, z1=46.0))
            top = g.difference(notch)
            out += prism(top, 46.0, x["z1"], "travertine")
        elif notch is not None and x["mat"] == "cornice" and x["z0"] >= 47:
            out += prism(poly_rings(x).difference(notch), x["z0"], x["z1"], "cornice")
        else:
            out.append(x)
    return out, opts


def stonehenge2(d):
    """Round 2 (sol r1): bigger stones (each outline grown 0.1-0.25 m, so widths vary), taller (vex), the lawn
    trimmed close round the circle (fill), footprint 60."""
    sol, opts = stonehenge(d)
    rnd = __import__("random").Random(11)
    out = []
    for x in sol:
        g = poly_rings(x).buffer(rnd.uniform(0.1, 0.25), join_style=2)
        out += [dict(x, rings=r) for r in rings_of(g)] if not g.is_empty else []
    opts.update(vex=1.9, fill=1.0)
    return out, opts


def parthenon_rect():
    return [-40.0, -21.0, 40.0, 21.0]


def parthenon2(d):
    """Round 2: OSM's stylobate (69.5 x 30.9 m) and its pediments' height (19.96 m); detail.py (`parthenon`) models
    it, the long side along x (seen with one pediment end)."""
    # sol r1: taller (vex 1.6) and filling more of its square; the rock only round the temple, the rest the yard
    return ghost(Polygon([(-37, -20), (37, -20), (37, 20), (-37, 20)])), dict(ground="rock", vex=1.6, turn=0,
                                                                              fill=0.97, detail={},
                                                                              plinth_rect=parthenon_rect())


def himeji2(d):
    """Round 2: OSM's keep (building=castle, 46.4 m) and the outline of the small keeps' ring, modelled in detail.py
    (`himeji`), turned so the small keeps stand behind and left of the main keep as seen from the game camera."""
    rot = 30.0
    g = affinity.rotate(Polygon([(-38, -14), (15, -14), (15, 32), (-38, 32)]), rot, origin=(0, 0))
    return ghost(g), dict(ground="gravel", vex=1.15, turn=0, fill=0.92, detail=dict(rot=rot))


def stbasil2(d):
    """Round 2: OSM's body as round 1, less the onion domes' ring stacks; detail.py (`stbasil`) puts modelled onion
    domes at OSM's places and heights (the clusters of round parts over each chapel's drum)."""
    domes = [  # centre x, y; bulb base z; bulb radius; bulb height; cross top (OSM); paint
        (-19.3, -5.0, 29.5, 5.3, 11.0, 46.0, "sb_greenyellow"),
        (0.3, -10.6, 27.5, 5.0, 10.5, 44.0, "sb_redwhite"),
        (-11.6, 13.9, 27.5, 5.0, 10.5, 44.0, "sb_bluewhite"),
        (7.1, 8.1, 27.5, 5.0, 10.5, 44.0, "sb_pineapple"),
        (-10.1, -8.7, 20.6, 3.95, 8.1, 33.0, "sb_redgreen"),
        (5.1, -1.0, 20.6, 3.95, 8.1, 33.0, "sb_orange"),
        (-1.8, 12.1, 20.6, 3.95, 8.1, 33.0, "sb_greenwhite"),
        (-16.9, 4.4, 20.6, 3.95, 8.1, 33.0, "sb_bluegold"),
        (-6.1, 1.7, 53.2, 2.0, 5.0, 64.0, "gold"),
    ]   # sol r1: the four small domes 13% wider than OSM's rings, so they do not merge into the towers

    def skip(p):
        g = poly_of(p)
        if g is None or g.is_empty:
            return False
        c = g.centroid
        for x, y, z0, R, hb, top, _ in domes:
            if math.hypot(c.x - x, c.y - y) < 3.5 and p["z0"] >= z0 - 0.6:
                return True
        return False
    sol, opts = stbasil(dict(d, parts=[p for p in d["parts"] if not skip(p)]))
    for x in sol:                   # the drums left under the modelled domes: brick with white trim, so the domes
        if x["mat"].startswith("dome_"):    # lead; the central tent roof its own red-and-cream bands
            cx_, cy_ = sum(q[0] for q in x["rings"][0]) / len(x["rings"][0]), sum(q[1] for q in x["rings"][0]) / len(x["rings"][0])
            central = math.hypot(cx_ + 6.1, cy_ - 1.7) < 4.0
            x["mat"] = "tent" if central and x.get("roof") == "pyramidal" else "brick_red2"
    turn = 16.0                     # the four big chapels' square square to the footprint (OSM's plan is ~16 deg off)
    c, s_ = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    domes = [(round(x * c - y * s_, 3), round(x * s_ + y * c, 3)) + tuple(rest) for x, y, *rest in domes]
    opts.update(detail={}, domes=domes, turn=turn, fill=0.92)
    return sol, opts


def angkor2(d):
    """Round 2: OSM's second gallery (142 x 126 m) and the central terrace and galleries inside it, as they are;
    the outer gallery and the west cruciform galleries are left out so the temple fills the footprint; OSM's stepped
    tower blocks are replaced by detail.py's lotus towers (`angkor`) at their places."""
    keep = []
    towers = []
    for p in d["parts"]:
        g = poly_of(p)
        if g is None or g.is_empty:
            continue
        x0, y0, x1, y1 = g.bounds
        if p["id"] == "relation/1535019" or x0 < -86 or x1 > 64 or y0 < -72 or y1 > 66:
            continue
        if (x1 - x0) < 16 and (p["z0"] >= 26 or (p["tags"].get("building:part") and not p["tags"].get("height"))):
            towers.append(((x0 + x1) / 2, (y0 + y1) / 2))
            continue
        keep.append(p)
    sol = from_parts(dict(d, parts=keep), lambda p: "sandstone")
    opts = dict(ground="grass", turn=0)
    cen = min(towers, key=lambda t: math.hypot(t[0] + 7, t[1] + 5))
    corners = []
    for t in towers:
        if math.hypot(t[0] - cen[0], t[1] - cen[1]) > 10 and all(math.hypot(t[0] - c[0], t[1] - c[1]) > 3 for c in corners):
            corners.append(t)
    gal = {p["id"]: poly_of(p).bounds for p in d["parts"] if p["id"] in ("way/886790457", "way/886790458",
                                                                         "way/886790459", "way/886790460")}
    cent = next(poly_of(p) for p in d["parts"] if p["id"] == "relation/1648455")
    bx0, bx1 = (gal["way/886790457"][0] + gal["way/886790457"][2]) / 2, (gal["way/886790458"][0] + gal["way/886790458"][2]) / 2
    by0, by1 = (gal["way/886790459"][1] + gal["way/886790459"][3]) / 2, (gal["way/886790460"][1] + gal["way/886790460"][3]) / 2
    tx0, ty0, tx1, ty1 = cent.bounds
    opts.update(detail={}, centre=list(cen), corners=corners, vex=1.35, fill=0.95,
                gallery_corners=[(bx0, by0), (bx1, by0), (bx1, by1), (bx0, by1)],
                terrace=[tx0, tx1, ty0, ty1],
                gallery_faces=[gal["way/886790458"][2], gal["way/886790459"][1],
                               (gal["way/886790458"][1] + 3, gal["way/886790458"][3] - 3),
                               (gal["way/886790459"][0] + 3, gal["way/886790459"][2] - 3)])
    return sol, opts


MODELS = dict(stonehenge=stonehenge2, colosseum=colosseum2, parthenon=parthenon2, stbasil=stbasil2, angkor=angkor2,
              towerbridge=towerbridge, pisa=pisa2, himeji=himeji2, templeheaven=templeheaven2, badaling=badaling)


def build(name):
    d = json.loads((PARTS / f"{name}.json").read_text())
    pl = plain(d)
    if name in MODELS:
        st, opts = MODELS[name](d)
    else:
        st, opts = None, {}
    turn = opts.get("turn", 0)

    def rot(sol):
        c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
        f = (lambda q: [round(q[0] * c - q[1] * s, 3), round(q[0] * s + q[1] * c, 3)])
        for x in sol or []:
            if "rings" in x:
                x["rings"] = [[f(q) for q in r] for r in x["rings"]]
            if "pts" in x:
                x["pts"] = [f(q) for q in x["pts"]]
            if "x" in x:
                x["x"], x["y"] = f((x["x"], x["y"]))
        return sol

    OUT.mkdir(exist_ok=True)
    if opts.get("ridge"):
        opts["ridge"] = rot([dict(pts=opts["ridge"])])[0]["pts"]
    out = dict(name=name, title=d["title"], plain=rot(pl), styled=rot(st), opts=opts)
    (OUT / f"{name}.json").write_text(json.dumps(out))
    print(f"{name}: plain {len(pl)} solids, styled {len(st) if st else '-'}")


if __name__ == "__main__":
    for n in ([p.stem for p in sorted(PARTS.glob("*.json"))] if sys.argv[1:] == ["all"] else sys.argv[1:]):
        build(n)
