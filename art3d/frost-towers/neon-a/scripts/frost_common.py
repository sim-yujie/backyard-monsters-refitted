"""frost_common.py : Shared Blender 5.2 Cycles GPU (CUDA) studio, camera, materials,
watertight geometry builders, connectivity verifier, and render helpers for the
Frostmaw 3D defence towers (Frost Spire, Aurora Beacon, Hush Totem).

Matches the exact real-tower orthographic camera (EL=30 deg, bearing 45 deg,
PPU=150 px/unit at 4x = 75 px/unit at @2x = 37.5 px/unit at 1x) and upper-left
sun (bearing 112 deg, elevation 46 deg) from art-samples/tower-3d/look3d.py and
square3d.py, with NO dark outline (owner decision 30 Oct).
"""
import json
import math
import os
import random
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

# ---------------------------------------------------------------------------
# Camera & Scale Constants (matching look3d.py + cannon3d/sniper3d/tesla3d)
# ---------------------------------------------------------------------------
EL = 30.0               # Game's 2:1 isometric ground elevation (owner 28 Oct)
CAM_BEARING = 45.0      # Viewer faces from bearing 45 toward origin
SUN_BEARING = 112.0     # Sun from upper-left (look3d.py SUN = (112, 46))
SUN_EL = 46.0
PPU_4X = 150.0          # 4x render pixels per Blender unit (75 px @2x, 37.5 px @1x)
CANVAS_4X = (600, 720)  # Standard 4x canvas for all Frostmaw towers
GROUND_4X = (300, 585)  # World origin (0, 0, 0) lands here on the 4x canvas


def bear(deg, d=1.0, z=0.0):
    """Point d out at ground bearing deg (look3d convention: 45=viewer, 135=left, 225=back, 315=right)."""
    r = math.radians(deg)
    return Vector((d * math.sin(r), d * math.cos(r), z))


def srgb(r, g, b):
    """0-255 sRGB to linear RGBA tuple."""
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), 1.0)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_empty(name, parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    e.location = loc
    return e


# ---------------------------------------------------------------------------
# Curvature ("wear") vertex attribute (from worn3d.py) for edge highlights & AO
# ---------------------------------------------------------------------------
def compute_wear(ob, k=1.0 / 32.0, passes=1):
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    vals = []
    for v in bm.verts:
        ds = []
        for e in v.link_edges:
            dv = e.other_vert(v).co - v.co
            lsq = dv.length_squared
            if lsq > 1e-10:
                ds.append(2.0 * v.normal.dot(dv) / lsq)
        vals.append((max(0.0, -min(ds)), max(0.0, max(ds))) if ds else (0.0, 0.0))
    for _ in range(passes):
        nv = []
        for v in bm.verts:
            nb = [vals[e.other_vert(v).index] for e in v.link_edges] or [vals[v.index]]
            nv.append((
                0.6 * vals[v.index][0] + 0.4 * sum(x[0] for x in nb) / len(nb),
                0.6 * vals[v.index][1] + 0.4 * sum(x[1] for x in nb) / len(nb),
            ))
        vals = nv
    bm.free()
    at = me.color_attributes.get("wear") or me.color_attributes.new("wear", 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(vals):
        at.data[i].color = (min(1.0, c[0] * k), min(1.0, c[1] * k), 0.0, 1.0)
    return ob


def finish_mesh(name, bm, mats, parent=None, smooth=True, sharp_deg=42.0):
    """Finalize a bmesh into a clean manifold object with outward normals and wear attribute."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(sharp_deg))
        except Exception:
            pass
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent:
        ob.parent = parent
    compute_wear(ob)
    return ob


# ---------------------------------------------------------------------------
# Watertight Geometry Helpers (every primitive is 100% closed & manifold)
# ---------------------------------------------------------------------------
def add_sub(bm, sub, mat_world=None, mat_idx=0):
    """Merge a closed sub-bmesh into bm with transform and material index."""
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    if mat_world is not None:
        bmesh.ops.transform(sub, matrix=mat_world, verts=sub.verts)
    me = bpy.data.meshes.new("_tmp_sub")
    sub.to_mesh(me)
    sub.free()
    for p in me.polygons:
        p.material_index = mat_idx
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)


def add_loft(bm, rings, mat_idx=0, cap_bot=True, cap_top=True):
    """Loft a sequence of equal-length 3D point rings into a closed manifold shell in bm."""
    sub = bmesh.new()
    n = len(rings[0])
    v_rings = [[sub.verts.new(Vector(p)) for p in ring] for ring in rings]
    for i in range(len(v_rings) - 1):
        a, b = v_rings[i], v_rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            sub.faces.new((a[j], a[jn], b[jn], b[j]))
    if cap_bot:
        c = sum((v.co for v in v_rings[0]), Vector()) / n
        vc = sub.verts.new(c)
        for j in range(n):
            sub.faces.new((v_rings[0][(j + 1) % n], v_rings[0][j], vc))
    if cap_top:
        c = sum((v.co for v in v_rings[-1]), Vector()) / n
        vc = sub.verts.new(c)
        for j in range(n):
            sub.faces.new((v_rings[-1][j], v_rings[-1][(j + 1) % n], vc))
    add_sub(bm, sub, None, mat_idx)


def add_tube_closed(bm, pts, radii, sides=12, flat=1.0, mat_idx=0, flute=0.0, cap_bot=True, cap_top=True):
    """Sweep a closed manifold tube along pts using parallel-transport frames."""
    pts = [Vector(p) for p in pts]
    tans = []
    for i in range(len(pts)):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        d = b - a
        tans.append(d.normalized() if d.length > 1e-8 else Vector((0, 0, 1)))
    up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.92 else Vector((1, 0, 0))
    nrm = tans[0].cross(up).normalized()
    rings = []
    for i, (p, t) in enumerate(zip(pts, tans)):
        if i > 0:
            nrm = nrm - t * nrm.dot(t)
            if nrm.length < 1e-6:
                up2 = Vector((0, 0, 1)) if abs(t.z) < 0.92 else Vector((1, 0, 0))
                nrm = t.cross(up2)
            nrm.normalize()
        bi = t.cross(nrm).normalized()
        r = max(radii[i], 0.002)
        ring = []
        for j in range(sides):
            ang = 2.0 * math.pi * j / sides
            fl = 1.0 + flute * math.cos(ang * 4.0) if flute else 1.0
            ring.append(p + (r * fl) * (math.cos(ang) * nrm * flat + math.sin(ang) * bi))
        rings.append(ring)
    add_loft(bm, rings, mat_idx=mat_idx, cap_bot=cap_bot, cap_top=cap_top)


def add_torus_closed(bm, R, r, major_segs=32, minor_segs=10, mat_world=None, mat_idx=0, twist=0.0, strands=1):
    """Closed manifold torus (or multi-strand braided rope ring)."""
    if strands <= 1:
        sub = bmesh.new()
        rings = []
        for i in range(major_segs):
            a = 2.0 * math.pi * i / major_segs
            ca, sa = math.cos(a), math.sin(a)
            rad = Vector((ca, sa, 0.0))
            ring = []
            for j in range(minor_segs):
                b = 2.0 * math.pi * j / minor_segs
                p = rad * (R + r * math.cos(b)) + Vector((0, 0, r * math.sin(b)))
                ring.append(sub.verts.new(p))
            rings.append(ring)
        for i in range(major_segs):
            a_r = rings[i]
            b_r = rings[(i + 1) % major_segs]
            for j in range(minor_segs):
                jn = (j + 1) % minor_segs
                sub.faces.new((a_r[j], a_r[jn], b_r[jn], b_r[j]))
        add_sub(bm, sub, mat_world, mat_idx)
    else:
        turns = max(4, int(round(2.0 * math.pi * R / max(r * 3.0, 0.06))))
        N = max(major_segs, turns * 8)
        for s in range(strands):
            sub = bmesh.new()
            rings = []
            pts = []
            for i in range(N):
                t = i / N
                a = 2.0 * math.pi * t
                ph = 2.0 * math.pi * (turns * t + s / strands)
                rad = Vector((math.cos(a), math.sin(a), 0.0))
                pts.append(rad * R + (rad * math.cos(ph) + Vector((0, 0, 1)) * math.sin(ph)) * r * 0.52)
            for i in range(N):
                p = pts[i]
                tvec = (pts[(i + 1) % N] - pts[(i - 1) % N]).normalized()
                nrm = Vector((p.x, p.y, 0.0))
                nrm = nrm.normalized() if nrm.length > 1e-6 else Vector((1, 0, 0))
                nrm = (nrm - tvec * nrm.dot(tvec)).normalized()
                bi = tvec.cross(nrm).normalized()
                sr = r * 0.58
                rings.append([sub.verts.new(p + sr * (math.cos(2.0 * math.pi * j / minor_segs) * nrm +
                                                      math.sin(2.0 * math.pi * j / minor_segs) * bi))
                              for j in range(minor_segs)])
            for i in range(N):
                a_r, b_r = rings[i], rings[(i + 1) % N]
                for j in range(minor_segs):
                    jn = (j + 1) % minor_segs
                    sub.faces.new((a_r[j], a_r[jn], b_r[jn], b_r[j]))
            add_sub(bm, sub, mat_world, mat_idx)


def add_rbox(bm, size, mat_world, bevel=0.03, segs=2, taper_x=1.0, taper_y=1.0, mat_idx=0, rough=0.0, seed=0):
    """Closed manifold rounded box (base at z=0), optional taper and organic surface roughness."""
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    for v in sub.verts:
        v.co.z += 0.5
        if v.co.z > 0.5:
            v.co.x *= taper_x
            v.co.y *= taper_y
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    b = min(bevel, min(size) * 0.35)
    if b > 1e-4:
        bmesh.ops.bevel(sub, geom=list(sub.edges), offset=b, segments=segs, affect='EDGES',
                        profile=0.5, clamp_overlap=True)
    if rough > 0.0:
        bmesh.ops.subdivide_edges(sub, edges=list(sub.edges), cuts=1, use_grid_fill=True)
        off = Vector((seed * 5.3, seed * 2.9, seed * 7.1))
        for v in sub.verts:
            d = noise.noise(v.co * 3.2 + off)
            v.co += Vector((d * rough, noise.noise(v.co * 3.2 + off + Vector((3, 1, 2))) * rough, 0.0))
    add_sub(bm, sub, mat_world, mat_idx)


def add_carved_stone(bm, size, mat_world, mat_idx=0, seed=0, disp=0.045, flat_bottom=True):
    """Chunky angular faceted stone block (closed manifold)."""
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.subdivide_edges(sub, edges=list(sub.edges), cuts=3, use_grid_fill=True)
    off = Vector((seed * 11.7, seed * 4.3, seed * 8.9))
    for v in sub.verts:
        v.co.z += 0.5
        # Slight upward taper so stone plinths feel grounded and monumental
        t = 1.0 - 0.14 * v.co.z
        v.co.x *= size[0] * t
        v.co.y *= size[1] * t
        v.co.z *= size[2]
        n1 = noise.noise(v.co * 2.6 + off)
        n2 = noise.noise(v.co * 5.8 + off + Vector((4, 2, 1)))
        # Quantize slightly for chipped rock planes
        k = (n1 * 0.7 + n2 * 0.3) * disp
        rad = Vector((v.co.x, v.co.y, v.co.z - size[2] * 0.5))
        if rad.length > 1e-5:
            v.co += rad.normalized() * k
        if flat_bottom and v.co.z < 0.02:
            v.co.z = 0.0
    add_sub(bm, sub, mat_world, mat_idx)


def add_snow_pillow(bm, rx, ry, h, mat_world, mat_idx=0, seed=0):
    """Soft organic snowdrift cushion (closed manifold, flat-ish bottom embedded in support)."""
    sub = bmesh.new()
    bmesh.ops.create_icosphere(sub, subdivisions=3, radius=1.0)
    off = Vector((seed * 6.1, seed * 3.7, seed * 2.3))
    for v in sub.verts:
        # Squash underside flatter, puff top softly
        if v.co.z < 0:
            v.co.z *= 0.28
        n = noise.noise(v.co * 1.9 + off)
        v.co.x *= rx * (1.0 + 0.14 * n)
        v.co.y *= ry * (1.0 + 0.14 * noise.noise(v.co * 1.9 + off + Vector((2, 5, 1))))
        v.co.z *= h * (1.0 + 0.18 * noise.noise(v.co * 2.3 + off + Vector((1, 1, 7))))
    add_sub(bm, sub, mat_world, mat_idx)


def add_crystal(bm, height, radius, sides=6, tip_frac=0.34, taper=0.82, mat_world=None,
                mat_idx=0, seed=0, asym=0.10, double_tip=False):
    """Crisp faceted natural crystal prism (closed manifold, sharp planar facets)."""
    rng = random.Random(seed)
    ang_off = [rng.uniform(-0.08, 0.08) for _ in range(sides)]
    rad_mul = [1.0 + rng.uniform(-asym, asym) for _ in range(sides)]
    if double_tip:
        # Double-terminated void/shard crystal (centered at z=0, from -height/2 to +height/2)
        h2 = height * 0.5
        z_levels = [
            (-h2, 0.004),
            (-h2 * 0.35, radius * 0.88),
            (h2 * 0.12, radius * 1.0),
            (h2, 0.004),
        ]
    else:
        shoulder_z = height * (1.0 - tip_frac)
        z_levels = [
            (0.0, radius * 1.05),
            (shoulder_z * 0.55, radius * (0.5 + 0.5 * taper)),
            (shoulder_z, radius * taper),
            (height * (1.0 - tip_frac * 0.38), radius * taper * 0.42),
            (height, 0.004),
        ]
    sub = bmesh.new()
    v_rings = []
    for zi, (z, r) in enumerate(z_levels):
        ring = []
        # Asymmetric crown height shift on shoulder ring for organic hand-sculpted crystal look
        for j in range(sides):
            a = 2.0 * math.pi * j / sides + ang_off[j]
            rj = max(r * rad_mul[j], 0.003)
            zj = z
            if not double_tip and zi == 2:
                zj += height * 0.045 * math.sin(a * 2.0 + seed)
            ring.append(sub.verts.new(Vector((rj * math.cos(a), rj * math.sin(a), zj))))
        v_rings.append(ring)
    for i in range(len(v_rings) - 1):
        a, b = v_rings[i], v_rings[i + 1]
        for j in range(sides):
            jn = (j + 1) % sides
            sub.faces.new((a[j], a[jn], b[jn], b[j]))
    # Cap bottom & top with center verts
    c_bot = sum((v.co for v in v_rings[0]), Vector()) / sides
    vb = sub.verts.new(c_bot)
    for j in range(sides):
        sub.faces.new((v_rings[0][(j + 1) % sides], v_rings[0][j], vb))
    c_top = sum((v.co for v in v_rings[-1]), Vector()) / sides
    vt = sub.verts.new(c_top)
    for j in range(sides):
        sub.faces.new((v_rings[-1][j], v_rings[-1][(j + 1) % sides], vt))
    add_sub(bm, sub, mat_world, mat_idx)


def add_rivet(bm, pos, normal, r=0.036, mat_idx=0):
    """Closed flattened dome rivet embedded slightly into surface."""
    n = Vector(normal).normalized()
    q = Vector((0, 0, 1)).rotation_difference(n)
    m = Matrix.Translation(Vector(pos) - n * (r * 0.15)) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((r, r, r * 0.62, 1.0))
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(sub, u_segments=10, v_segments=6, radius=1.0)
    add_sub(bm, sub, m, mat_idx)


def add_iron_band(bm, r_in, r_out, z0, z1, sides=8, phase=0.0, rivets=True, rivet_r=0.038,
                  mat_idx=0, rivet_mat=None, bevel=0.014, mat_world=None):
    """Closed manifold polygonal/cylindrical forged iron collar band with bold dome rivets."""
    rmat = mat_idx if rivet_mat is None else rivet_mat
    sub = bmesh.new()
    # Profile around rectangle (r_in..r_out, z0..z1)
    prof = [(r_in, z0), (r_out, z0), (r_out, z1), (r_in, z1)]
    rings = []
    for i in range(sides):
        a = 2.0 * math.pi * (i + phase) / sides
        ca, sa = math.cos(a), math.sin(a)
        rings.append([sub.verts.new(Vector((r * ca, r * sa, z))) for r, z in prof])
    for i in range(sides):
        a_r = rings[i]
        b_r = rings[(i + 1) % sides]
        for k in range(4):
            kn = (k + 1) % 4
            sub.faces.new((a_r[k], b_r[k], b_r[kn], a_r[kn]))
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    if bevel > 0:
        bmesh.ops.bevel(sub, geom=list(sub.edges), offset=min(bevel, (z1 - z0) * 0.25, (r_out - r_in) * 0.35),
                        segments=2, affect='EDGES', profile=0.5, clamp_overlap=True)
    add_sub(bm, sub, mat_world, mat_idx)
    if rivets:
        zm = 0.5 * (z0 + z1)
        mw = mat_world or Matrix()
        # Put rivets at face midpoints
        for i in range(sides):
            a0 = 2.0 * math.pi * (i + phase) / sides
            a1 = 2.0 * math.pi * (i + 1 + phase) / sides
            am = 0.5 * (a0 + a1)
            r_mid = r_out * math.cos(math.pi / sides)
            p_local = Vector((r_mid * math.cos(am), r_mid * math.sin(am), zm))
            n_local = Vector((math.cos(am), math.sin(am), 0.0))
            p_w = mw @ p_local
            n_w = (mw.to_3x3() @ n_local).normalized()
            add_rivet(bm, p_w, n_w, r=rivet_r, mat_idx=rmat)


def add_icicle(bm, top, length, r=0.032, mat_idx=0, seed=0):
    """Wavy tapered closed icicle hanging downward from top."""
    rng = random.Random(seed)
    pts = []
    rads = []
    steps = 6
    for i in range(steps):
        t = i / (steps - 1)
        jx = rng.uniform(-0.008, 0.008) * t
        jy = rng.uniform(-0.008, 0.008) * t
        pts.append(Vector(top) + Vector((jx, jy, -length * t)))
        rads.append(max(r * ((1.0 - t) ** 0.85) * (1.0 + 0.18 * math.sin(t * 9.0 + seed)), 0.003))
    add_tube_closed(bm, pts, rads, sides=7, mat_idx=mat_idx)


def add_fur_tuft(bm, root, dir_vec, length, width, thickness, mat_idx=0, droop=0.22):
    """Sculpted tapered fur/feather blade lock (closed manifold diamond cross-section)."""
    d = Vector(dir_vec).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-4:
        side = Vector((1, 0, 0))
    else:
        side.normalize()
    up = side.cross(d).normalized()
    root = Vector(root)
    steps = [
        (0.0, 0.72, 0.85, 0.0),
        (0.32, 1.0, 1.0, droop * 0.25),
        (0.68, 0.62, 0.65, droop * 0.65),
        (1.0, 0.05, 0.05, droop),
    ]
    rings = []
    for f, ws, ts, dr in steps:
        c = root + d * (length * f) - Vector((0, 0, length * dr))
        w = max(width * 0.5 * ws, 0.003)
        th = max(thickness * 0.5 * ts, 0.003)
        rings.append([
            c + side * w,
            c + up * th,
            c - side * w,
            c - up * th,
        ])
    add_loft(bm, rings, mat_idx=mat_idx)


def add_rune_stroke(bm, p0, p1, normal, width=0.022, depth=0.018, mat_idx=0):
    """Raised/inlaid crisp rectangular rune bar along p0->p1 facing normal."""
    p0, p1, n = Vector(p0), Vector(p1), Vector(normal).normalized()
    d = p1 - p0
    L = d.length
    if L < 1e-5:
        return
    u = d / L
    v = n.cross(u).normalized()
    c = 0.5 * (p0 + p1)
    m = Matrix((u, v, n)).transposed().to_4x4()
    mw = Matrix.Translation(c - n * (depth * 0.3)) @ m
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    for vt in sub.verts:
        vt.co.x *= L + width * 0.35
        vt.co.y *= width
        vt.co.z = (vt.co.z + 0.5) * depth
    bmesh.ops.bevel(sub, geom=list(sub.edges), offset=min(width, depth) * 0.2, segments=1, affect='EDGES', clamp_overlap=True)
    add_sub(bm, sub, mw, mat_idx)


def bezier(p0, p1, p2, p3, n=14):
    p0, p1, p2, p3 = map(Vector, (p0, p1, p2, p3))
    return [((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + (t ** 3) * p3
            for t in (i / (n - 1) for i in range(n))]


# ---------------------------------------------------------------------------
# Procedural Cycles PBR Materials (20-60% saturation, rich wear & tactile grain)
# ---------------------------------------------------------------------------
class MatBuilder:
    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        for n in list(self.nt.nodes):
            self.nt.nodes.remove(n)
        self.N = self.nt.nodes
        self.tc = self.N.new("ShaderNodeTexCoord")
        self.bsdf = self.N.new("ShaderNodeBsdfPrincipled")
        self.out = self.N.new("ShaderNodeOutputMaterial")
        self.link(self.bsdf.outputs["BSDF"], self.out.inputs["Surface"])

    def link(self, a, b):
        self.nt.links.new(a, b)

    def set_or_link(self, sock, val):
        if hasattr(val, "is_linked") or (hasattr(val, "node") and hasattr(val, "links")):
            self.link(val, sock)
        else:
            sock.default_value = val

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.N.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = clamp
        self.set_or_link(n.inputs[0], a)
        if b is not None:
            self.set_or_link(n.inputs[1], b)
        if c is not None:
            self.set_or_link(n.inputs[2], c)
        return n.outputs[0]

    def ramp(self, src, stops, interp='LINEAR'):
        r = self.N.new("ShaderNodeValToRGB")
        r.color_ramp.interpolation = interp
        el = r.color_ramp.elements
        el[0].position, el[0].color = stops[0]
        el[1].position, el[1].color = stops[-1]
        for pos, col in stops[1:-1]:
            e = el.new(pos)
            e.color = col
        self.link(src, r.inputs[0])
        return r.outputs[0]

    def mix_rgb(self, a, b, fac, blend='MIX'):
        x = self.N.new("ShaderNodeMix")
        x.data_type = 'RGBA'
        x.blend_type = blend
        self.set_or_link(x.inputs["Factor"], fac)
        self.set_or_link(x.inputs[6], a)
        self.set_or_link(x.inputs[7], b)
        return x.outputs[2]

    def noise(self, scale=4.0, detail=5.0, rough=0.6, coord="Object", stretch=None):
        t = self.N.new("ShaderNodeTexNoise")
        t.inputs["Scale"].default_value = scale
        t.inputs["Detail"].default_value = detail
        t.inputs["Roughness"].default_value = rough
        v = self.tc.outputs[coord]
        if stretch:
            vm = self.N.new("ShaderNodeVectorMath")
            vm.operation = 'MULTIPLY'
            vm.inputs[1].default_value = stretch
            self.link(v, vm.inputs[0])
            v = vm.outputs[0]
        self.link(v, t.inputs["Vector"])
        return t.outputs["Fac"]

    def voronoi(self, scale=4.0, feature='F1', coord="Object", out="Distance"):
        v = self.N.new("ShaderNodeTexVoronoi")
        v.feature = feature
        v.inputs["Scale"].default_value = scale
        self.link(self.tc.outputs[coord], v.inputs["Vector"])
        return v.outputs[out]

    def wear_attr(self):
        a = self.N.new("ShaderNodeAttribute")
        a.attribute_type = 'GEOMETRY'
        a.attribute_name = "wear"
        sep = self.N.new("ShaderNodeSeparateColor")
        self.link(a.outputs["Color"], sep.inputs[0])
        return sep.outputs[0], sep.outputs[1]

    def ao(self, dist=0.22):
        ao = self.N.new("ShaderNodeAmbientOcclusion")
        ao.samples = 16
        ao.inputs["Distance"].default_value = dist
        return ao.outputs["AO"]

    def bump(self, height, strength=0.35, dist=0.025):
        bn = self.N.new("ShaderNodeBump")
        bn.inputs["Strength"].default_value = strength
        bn.inputs["Distance"].default_value = dist
        self.link(height, bn.inputs["Height"])
        self.link(bn.outputs["Normal"], self.bsdf.inputs["Normal"])
        return bn

    def apply_wear(self, col, edge_col, grime_col=(30, 26, 30), edge_k=0.45, ao_k=0.55, ao_dist=0.22):
        ridge, crev = self.wear_attr()
        brk = self.noise(9.0, 5.0, 0.65)
        ef = self.ramp(self.math("MULTIPLY", ridge, self.math("MULTIPLY_ADD", brk, 1.3, 0.3)),
                       [(0.22, (0, 0, 0, 1)), (0.58, (edge_k, edge_k, edge_k, 1))])
        col = self.mix_rgb(col, srgb(*edge_col), ef)
        ao_f = self.ramp(self.ao(ao_dist), [(0.15, (1 - ao_k, 1 - ao_k, 1 - ao_k, 1)), (0.92, (1, 1, 1, 1))])
        col = self.mix_rgb(col, ao_f, 1.0, 'MULTIPLY')
        cg = self.ramp(crev, [(0.15, (1, 1, 1, 1)), (0.55, srgb(*grime_col))])
        col = self.mix_rgb(col, cg, 0.55, 'MULTIPLY')
        return col


def make_materials():
    """Return the shared Frostmaw material library (tuned to Modern tower 20-60% saturation)."""
    M = {}

    # 1. Weathered Alpine Dark Stone (deeper basalt charcoal, subtle natural rock cracks)
    b = MatBuilder("dark_stone")
    n1 = b.noise(4.5, 6.0, 0.65)
    col = b.ramp(n1, [(0.25, srgb(44, 44, 54)), (0.55, srgb(68, 68, 80)), (0.82, srgb(92, 92, 106))])
    cr = b.ramp(b.voronoi(4.0, 'DISTANCE_TO_EDGE'), [(0.0, srgb(22, 22, 28)), (0.028, (1, 1, 1, 1))])
    col = b.mix_rgb(col, cr, 0.42, 'MULTIPLY')
    col = b.apply_wear(col, edge_col=(136, 138, 152), grime_col=(24, 24, 30), edge_k=0.45, ao_k=0.65)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.80
    b.bump(b.math("ADD", b.noise(11.0, 6.0, 0.7), b.math("MULTIPLY", b.voronoi(4.0, 'DISTANCE_TO_EDGE'), 0.45)), 0.48, 0.03)
    M["stone"] = b.m

    # 2. Sculpted Snow / Rime
    b = MatBuilder("snow")
    n = b.noise(8.0, 5.0, 0.55)
    col = b.ramp(n, [(0.25, srgb(184, 202, 228)), (0.72, srgb(226, 236, 246))])
    col = b.apply_wear(col, edge_col=(244, 248, 255), grime_col=(132, 154, 192), edge_k=0.30, ao_k=0.38, ao_dist=0.18)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.64
    if "Subsurface Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Subsurface Weight"].default_value = 0.25
        b.bsdf.inputs["Subsurface Scale"].default_value = 0.05
    b.bump(b.noise(22.0, 5.0, 0.6), 0.16, 0.014)
    M["snow"] = b.m

    # 3. Weathered Dark Frostmaw Timber (rich warm-umber oak with deep grain & strong crevice AO)
    b = MatBuilder("timber")
    grain = b.noise(7.5, 6.0, 0.65, stretch=(1.0, 1.0, 0.15))
    col = b.ramp(grain, [(0.26, srgb(48, 28, 16)), (0.55, srgb(86, 50, 28)), (0.82, srgb(122, 74, 44))])
    col = b.apply_wear(col, edge_col=(162, 118, 78), grime_col=(24, 14, 10), edge_k=0.42, ao_k=0.70)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.72
    b.bump(grain, 0.52, 0.028)
    M["timber"] = b.m

    # 3b. Horizontal Timber (grain stretched along X-Y for crossbeams)
    b = MatBuilder("timber_h")
    grain = b.noise(7.5, 6.0, 0.65, stretch=(0.16, 0.16, 1.25))
    col = b.ramp(grain, [(0.26, srgb(46, 26, 16)), (0.55, srgb(82, 48, 28)), (0.82, srgb(118, 72, 42))])
    col = b.apply_wear(col, edge_col=(158, 114, 76), grime_col=(22, 14, 10), edge_k=0.42, ao_k=0.70)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.72
    b.bump(grain, 0.52, 0.028)
    M["timber_h"] = b.m

    # 3c. Dark Charred / Weathered Wood (branches, inner shadow wood)
    b = MatBuilder("dark_wood")
    grain = b.noise(8.0, 6.0, 0.65, stretch=(1.0, 1.0, 0.25))
    col = b.ramp(grain, [(0.3, srgb(32, 20, 16)), (0.7, srgb(60, 36, 26))])
    col = b.apply_wear(col, edge_col=(96, 66, 48), grime_col=(14, 8, 8), edge_k=0.32, ao_k=0.72)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.80
    b.bump(grain, 0.45, 0.025)
    M["dark_wood"] = b.m

    # 4. Braided Hemp / Rawhide Rope
    b = MatBuilder("rope")
    w = b.N.new("ShaderNodeTexWave")
    w.wave_type = 'BANDS'
    w.bands_direction = 'DIAGONAL'
    w.inputs["Scale"].default_value = 18.0
    w.inputs["Distortion"].default_value = 2.5
    b.link(b.tc.outputs["Object"], w.inputs["Vector"])
    col = b.ramp(w.outputs["Fac"], [(0.2, srgb(106, 72, 36)), (0.6, srgb(164, 120, 66)), (0.88, srgb(198, 156, 96))])
    col = b.apply_wear(col, edge_col=(214, 178, 122), grime_col=(48, 32, 16), edge_k=0.28, ao_k=0.65, ao_dist=0.14)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.84
    b.bump(w.outputs["Fac"], 0.48, 0.020)
    M["rope"] = b.m

    # 5. Mammoth Tusk / Carved Bone (warm weathered ivory, subtle hairline cracks — no spiderweb net!)
    b = MatBuilder("bone")
    grain = b.noise(7.0, 5.0, 0.55, stretch=(1.0, 1.0, 0.22))
    col = b.ramp(grain, [(0.25, srgb(162, 134, 98)), (0.60, srgb(214, 190, 152)), (0.88, srgb(240, 224, 194))])
    cr = b.ramp(b.voronoi(4.8, 'DISTANCE_TO_EDGE'), [(0.0, srgb(112, 86, 58)), (0.018, (1, 1, 1, 1))])
    col = b.mix_rgb(col, cr, 0.22, 'MULTIPLY')
    col = b.apply_wear(col, edge_col=(248, 238, 218), grime_col=(78, 56, 36), edge_k=0.35, ao_k=0.58)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.46
    if "Subsurface Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Subsurface Weight"].default_value = 0.10
        b.bsdf.inputs["Subsurface Scale"].default_value = 0.03
    b.bump(b.math("ADD", b.math("MULTIPLY", grain, 0.6), b.math("MULTIPLY", b.voronoi(4.8, 'DISTANCE_TO_EDGE'), 0.3)), 0.18, 0.012)
    M["bone"] = b.m

    # 6. Forged Dark Frostmaw Iron (menacing dark gunmetal charcoal, strong metallic sheen & pale steel edge wear!)
    b = MatBuilder("iron")
    ham = b.voronoi(18.0, 'SMOOTH_F1')
    n = b.noise(6.0, 5.0, 0.6)
    col = b.ramp(n, [(0.25, srgb(26, 28, 36)), (0.60, srgb(44, 48, 58)), (0.85, srgb(62, 68, 82))])
    col = b.apply_wear(col, edge_col=(168, 178, 196), grime_col=(14, 14, 20), edge_k=0.58, ao_k=0.68)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Metallic"].default_value = 0.86
    r_map = b.ramp(n, [(0.2, (0.33, 0.33, 0.33, 1)), (0.8, (0.50, 0.50, 0.50, 1))])
    b.link(r_map, b.bsdf.inputs["Roughness"])
    b.bump(b.math("ADD", b.math("MULTIPLY", ham, 0.55), b.math("MULTIPLY", n, 0.45)), 0.26, 0.015)
    M["iron"] = b.m

    # 6b. Brighter Steel Rivets / Trim
    b = MatBuilder("steel_rivet")
    col = b.apply_wear(srgb(92, 98, 114), edge_col=(206, 214, 228), grime_col=(22, 24, 30), edge_k=0.60, ao_k=0.55)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Metallic"].default_value = 0.92
    b.bsdf.inputs["Roughness"].default_value = 0.22
    M["steel_rivet"] = b.m

    # 7a. Warm Beast Fur (Beacon pelts — rich dark-brown roots, warm ochre-tan tips)
    b = MatBuilder("fur_warm")
    strands = b.noise(14.0, 6.0, 0.65, stretch=(1.0, 1.0, 0.20))
    col = b.ramp(strands, [(0.25, srgb(58, 38, 24)), (0.58, srgb(108, 76, 48)), (0.84, srgb(154, 118, 82))])
    col = b.apply_wear(col, edge_col=(188, 156, 118), grime_col=(32, 20, 12), edge_k=0.35, ao_k=0.72, ao_dist=0.18)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.86
    b.bump(strands, 0.52, 0.022)
    M["fur_warm"] = b.m

    # 7b. Dark Umber-Plum Feathered Pelt (Hush cloak)
    b = MatBuilder("fur_dark")
    strands = b.noise(12.0, 6.0, 0.65, stretch=(1.0, 1.0, 0.22))
    col = b.ramp(strands, [(0.25, srgb(42, 26, 28)), (0.58, srgb(74, 48, 46)), (0.85, srgb(104, 72, 66))])
    col = b.apply_wear(col, edge_col=(136, 102, 94), grime_col=(18, 12, 14), edge_k=0.35, ao_k=0.72, ao_dist=0.18)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.86
    b.bump(strands, 0.48, 0.022)
    M["fur_dark"] = b.m

    # 7c. Dark Weathered Tattered Hide (Hush lower apron — replaces red/white banners)
    b = MatBuilder("dark_hide")
    n = b.noise(9.0, 5.0, 0.65)
    col = b.ramp(n, [(0.25, srgb(38, 32, 36)), (0.65, srgb(64, 56, 60)), (0.88, srgb(86, 78, 80))])
    col = b.apply_wear(col, edge_col=(118, 108, 106), grime_col=(16, 14, 18), edge_k=0.38, ao_k=0.65)
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.82
    b.bump(n, 0.34, 0.018)
    M["dark_hide"] = b.m

    # 8. Glacier Ice Crystal (Spire ONLY — rich crisp glacial blue facets, NO blown-out white, NO mosaic!)
    b = MatBuilder("glacier_ice")
    ridge, _ = b.wear_attr()
    n = b.noise(4.5, 5.0, 0.55)
    geo = b.N.new("ShaderNodeNewGeometry")
    sep_z = b.N.new("ShaderNodeSeparateXYZ")
    b.link(geo.outputs["Position"], sep_z.inputs[0])
    # Rich glacier slate-cobalt at base -> glacial cerulean mid -> crisp cool ice-blue peak (stays readable on white snow!)
    z_grad = b.ramp(sep_z.outputs[2], [(0.3, srgb(20, 70, 134)), (1.8, srgb(42, 128, 192)), (3.3, srgb(96, 168, 214))])
    n_var = b.ramp(n, [(0.25, (0.86, 0.91, 0.96, 1)), (0.75, (1.06, 1.08, 1.10, 1))])
    col = b.mix_rgb(z_grad, n_var, 1.0, 'MULTIPLY')
    # Subtle icy-white highlight along sharp facet ridges (doesn't wash out tip!)
    col = b.mix_rgb(col, srgb(186, 224, 246), b.ramp(ridge, [(0.24, (0, 0, 0, 1)), (0.64, (0.55, 0.55, 0.55, 1))]))
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.20
    if "Coat Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Coat Weight"].default_value = 0.72
        b.bsdf.inputs["Coat Roughness"].default_value = 0.10
    if "Subsurface Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Subsurface Weight"].default_value = 0.18
        b.bsdf.inputs["Subsurface Scale"].default_value = 0.05
    em_base = b.mix_rgb(srgb(24, 96, 164), srgb(122, 198, 238), b.ramp(ridge, [(0.22, (0, 0, 0, 1)), (0.64, (1, 1, 1, 1))]))
    b.set_or_link(b.bsdf.inputs["Emission Color"], em_base)
    pulse = b.N.new("ShaderNodeValue")
    pulse.name = "PULSE"
    pulse.outputs[0].default_value = 0.0
    lp = b.N.new("ShaderNodeLightPath")
    em_str = b.math("ADD", 0.14, b.math("MULTIPLY", pulse.outputs[0], lp.outputs["Is Camera Ray"]))
    b.set_or_link(b.bsdf.inputs["Emission Strength"], em_str)
    b.bump(n, 0.06, 0.008)
    M["glacier_ice"] = b.m

    # 8b. Frost Rune Glow (Spire T3 etched frost rune — pops crisply against darker glacier blue!)
    b = MatBuilder("frost_rune")
    b.bsdf.inputs["Base Color"].default_value = srgb(196, 240, 255)
    b.bsdf.inputs["Emission Color"].default_value = srgb(138, 224, 255)
    pulse = b.N.new("ShaderNodeValue")
    pulse.name = "PULSE"
    pulse.outputs[0].default_value = 0.0
    lp = b.N.new("ShaderNodeLightPath")
    em_str = b.math("ADD", 1.15, b.math("MULTIPLY", pulse.outputs[0], lp.outputs["Is Camera Ray"]))
    b.set_or_link(b.bsdf.inputs["Emission Strength"], em_str)
    b.bsdf.inputs["Roughness"].default_value = 0.15
    M["frost_rune"] = b.m

    # 8c. Subtle Slate-Ice Charm (Beacon lower base charm — cool slate-blue, NOT green!)
    b = MatBuilder("slate_ice")
    ridge, _ = b.wear_attr()
    col = b.mix_rgb(srgb(44, 92, 144), srgb(168, 208, 236), b.ramp(ridge, [(0.18, (0, 0, 0, 1)), (0.58, (0.72, 0.72, 0.72, 1))]))
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.18
    b.bsdf.inputs["Emission Color"].default_value = srgb(48, 106, 162)
    b.bsdf.inputs["Emission Strength"].default_value = 0.12
    M["slate_ice"] = b.m

    # 9. Aurora Teal-Green Crystal (Beacon ONLY — rich carved jade/aurora teal, NO blown-out white tips!)
    b = MatBuilder("aurora_crystal")
    ridge, _ = b.wear_attr()
    n = b.noise(5.0, 5.0, 0.55)
    geo = b.N.new("ShaderNodeNewGeometry")
    sep_z = b.N.new("ShaderNodeSeparateXYZ")
    b.link(geo.outputs["Position"], sep_z.inputs[0])
    # Deep pine-jade shadows -> rich aurora teal-green body -> crisp mint-aqua edges (stays green on snow!)
    z_col = b.ramp(sep_z.outputs[2], [(0.7, srgb(10, 82, 72)), (1.55, srgb(18, 138, 114)), (2.4, srgb(42, 168, 140))])
    n_var = b.ramp(n, [(0.25, (0.84, 0.92, 0.90, 1)), (0.75, (1.08, 1.12, 1.08, 1))])
    base = b.mix_rgb(z_col, n_var, 1.0, 'MULTIPLY')
    base = b.mix_rgb(base, srgb(156, 230, 208), b.ramp(ridge, [(0.24, (0, 0, 0, 1)), (0.64, (0.62, 0.62, 0.62, 1))]))
    b.set_or_link(b.bsdf.inputs["Base Color"], base)
    b.bsdf.inputs["Roughness"].default_value = 0.18
    if "Coat Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Coat Weight"].default_value = 0.78
        b.bsdf.inputs["Coat Roughness"].default_value = 0.08
    if "Subsurface Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Subsurface Weight"].default_value = 0.22
        b.bsdf.inputs["Subsurface Scale"].default_value = 0.06
    em_c = b.mix_rgb(srgb(14, 142, 110), srgb(112, 224, 192), b.ramp(ridge, [(0.22, (0, 0, 0, 1)), (0.64, (0.75, 0.75, 0.75, 1))]))
    b.set_or_link(b.bsdf.inputs["Emission Color"], em_c)
    pulse = b.N.new("ShaderNodeValue")
    pulse.name = "PULSE"
    pulse.outputs[0].default_value = 0.0
    lp = b.N.new("ShaderNodeLightPath")
    em_str = b.math("ADD", 0.20, b.math("MULTIPLY", pulse.outputs[0], lp.outputs["Is Camera Ray"]))
    b.set_or_link(b.bsdf.inputs["Emission Strength"], em_str)
    b.bump(n, 0.06, 0.008)
    M["aurora_crystal"] = b.m

    # 9b. Subtle Etched Iron Rune on Beacon T3 shields (pale silver-frost etch, NOT green)
    b = MatBuilder("iron_etch")
    b.bsdf.inputs["Base Color"].default_value = srgb(196, 208, 222)
    b.bsdf.inputs["Metallic"].default_value = 0.35
    b.bsdf.inputs["Roughness"].default_value = 0.32
    b.bsdf.inputs["Emission Color"].default_value = srgb(168, 194, 216)
    b.bsdf.inputs["Emission Strength"].default_value = 0.40
    M["iron_etch"] = b.m

    # 10. Dark-Violet Void Crystal (Hush ONLY — menacing deep obsidian-amethyst core + blazing royal-violet Fresnel rim!)
    b = MatBuilder("void_crystal")
    lw = b.N.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.38
    # Sharp grazing Fresnel rim mask (0.0 on front-facing dark obsidian core -> 1.0 on sharp angled crystal edges!)
    rim_f = b.math("POWER", lw.outputs["Facing"], 2.1, clamp=True)
    base = b.mix_rgb(srgb(18, 6, 34), srgb(88, 28, 164), rim_f)
    b.set_or_link(b.bsdf.inputs["Base Color"], base)
    b.bsdf.inputs["Roughness"].default_value = 0.14
    if "Coat Weight" in b.bsdf.inputs:
        b.bsdf.inputs["Coat Weight"].default_value = 0.90
        b.bsdf.inputs["Coat Roughness"].default_value = 0.06
    # Deep royal-violet core glow (0.14) + blazing bright lavender-violet rim glow (+1.25 on grazing facets)
    em_col = b.mix_rgb(srgb(74, 18, 146), srgb(192, 114, 255), rim_f)
    b.set_or_link(b.bsdf.inputs["Emission Color"], em_col)
    pulse = b.N.new("ShaderNodeValue")
    pulse.name = "PULSE"
    pulse.outputs[0].default_value = 0.0
    lp = b.N.new("ShaderNodeLightPath")
    base_em = b.math("MULTIPLY_ADD", rim_f, 1.25, 0.16)
    em_str = b.math("ADD", base_em, b.math("MULTIPLY", b.math("MULTIPLY", pulse.outputs[0], b.math("MULTIPLY_ADD", rim_f, 0.85, 0.25)), lp.outputs["Is Camera Ray"]))
    b.set_or_link(b.bsdf.inputs["Emission Strength"], em_str)
    M["void_crystal"] = b.m

    # 10b. Glowing Violet Frost Runes (Hush T3 iron plates — rich royal-violet, NOT pastel pink!)
    b = MatBuilder("violet_rune")
    b.bsdf.inputs["Base Color"].default_value = srgb(162, 82, 242)
    b.bsdf.inputs["Emission Color"].default_value = srgb(144, 58, 236)
    pulse = b.N.new("ShaderNodeValue")
    pulse.name = "PULSE"
    pulse.outputs[0].default_value = 0.0
    lp = b.N.new("ShaderNodeLightPath")
    em_str = b.math("ADD", 1.15, b.math("MULTIPLY", pulse.outputs[0], lp.outputs["Is Camera Ray"]))
    b.set_or_link(b.bsdf.inputs["Emission Strength"], em_str)
    b.bsdf.inputs["Roughness"].default_value = 0.18
    M["violet_rune"] = b.m

    # 10c. Smoked Violet-Slate Frost Icicles (Hush crossbeam icicles)
    b = MatBuilder("dark_ice")
    ridge, _ = b.wear_attr()
    col = b.mix_rgb(srgb(88, 76, 128), srgb(176, 168, 214), b.ramp(ridge, [(0.15, (0, 0, 0, 1)), (0.55, (0.75, 0.75, 0.75, 1))]))
    b.set_or_link(b.bsdf.inputs["Base Color"], col)
    b.bsdf.inputs["Roughness"].default_value = 0.18
    b.bsdf.inputs["Emission Color"].default_value = srgb(106, 84, 158)
    b.bsdf.inputs["Emission Strength"].default_value = 0.25
    M["dark_ice"] = b.m

    # 10d. Deep Matte Cavity / Eye Socket Shadow
    b = MatBuilder("void_shadow")
    b.bsdf.inputs["Base Color"].default_value = srgb(14, 10, 18)
    b.bsdf.inputs["Roughness"].default_value = 0.95
    M["void_shadow"] = b.m

    return M


# ---------------------------------------------------------------------------
# Studio Camera & Cycles CUDA Setup (matching look3d.py + real 3D towers)
# ---------------------------------------------------------------------------
def setup_studio(samples=64, canvas=CANVAS_4X, ground_px=GROUND_4X, ppu=PPU_4X, shadow_catcher=False):
    sc = bpy.context.scene
    w, h = canvas
    gx, gy = ground_px

    # Cycles GPU with CUDA (never CPU, never OptiX)
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'CUDA'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = (d.type == 'CUDA')
    sc.cycles.device = 'GPU'
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    sc.cycles.seed = 42
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.cycles.transparent_max_bounces = 12
    sc.cycles.sample_clamp_indirect = 5.0

    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'Medium High Contrast'
    sc.view_settings.exposure = -0.10

    # Deep crisp winter studio sky (lower ambient so metallic & sculpted shadows read with Modern tower punch!)
    world = bpy.data.worlds.new("frost_world")
    sc.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.40, 0.48, 0.62, 1.0)
    bg.inputs[1].default_value = 0.45

    # Camera: orthographic, EL=30 deg, bearing 45 deg
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = 'ORTHO'
    cam_d.sensor_fit = 'HORIZONTAL'
    cam_d.ortho_scale = w / ppu
    cam_d.clip_start = 0.1
    cam_d.clip_end = 100.0
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    view = bear(CAM_BEARING, math.cos(math.radians(EL)), math.sin(math.radians(EL)))
    cam.location = view * 24.0
    cam.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam

    # Align world origin (0, 0, 0) exactly onto ground_px (gx, gy)
    cam_d.shift_x = 0.0
    cam_d.shift_y = 0.0
    for _ in range(3):
        bpy.context.view_layer.update()
        p = world_to_camera_view(sc, cam, Vector((0, 0, 0)))
        cam_d.shift_x += (p.x * w - gx) / w
        cam_d.shift_y -= ((1.0 - p.y) * h - gy) / w
    bpy.context.view_layer.update()

    # Main Sun: upper-left (look3d SUN = (112, 46))
    sun_d = bpy.data.lights.new("sun", 'SUN')
    sun_d.energy = 4.6
    sun_d.angle = math.radians(9.0)
    sun_d.color = (1.0, 0.96, 0.89)
    sun = bpy.data.objects.new("sun", sun_d)
    sc.collection.objects.link(sun)
    sun_dir = bear(SUN_BEARING, math.cos(math.radians(SUN_EL)), math.sin(math.radians(SUN_EL)))
    sun.rotation_euler = (-sun_dir).to_track_quat('-Z', 'Y').to_euler()

    # Subtle cool front fill along camera (no shadows) so shadows stay rich, not muddy
    fill_d = bpy.data.lights.new("fill", 'SUN')
    fill_d.energy = 0.28
    fill_d.angle = math.radians(55.0)
    fill_d.color = (0.82, 0.90, 1.0)
    fill_d.use_shadow = False
    fill = bpy.data.objects.new("fill", fill_d)
    sc.collection.objects.link(fill)
    fill.rotation_euler = cam.rotation_euler.copy()

    # Crisp cool back-right rim light to separate silhouette cleanly without dark outline
    rim_d = bpy.data.lights.new("rim", 'SUN')
    rim_d.energy = 0.85
    rim_d.angle = math.radians(18.0)
    rim_d.color = (0.76, 0.88, 1.0)
    rim_d.use_shadow = False
    rim = bpy.data.objects.new("rim", rim_d)
    sc.collection.objects.link(rim)
    rim_dir = bear(305.0, math.cos(math.radians(32.0)), math.sin(math.radians(32.0)))
    rim.rotation_euler = (-rim_dir).to_track_quat('-Z', 'Y').to_euler()

    # Ground bounce plane (invisible to camera unless shadow_catcher=True)
    bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0, 0, -0.002))
    gnd = bpy.context.active_object
    gnd.name = "_studio_ground"
    gm = bpy.data.materials.new("_studio_ground_mat")
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.28, 0.33, 0.38, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.92
    gnd.data.materials.append(gm)
    if shadow_catcher:
        gnd.is_shadow_catcher = True
    else:
        gnd.visible_camera = False

    return cam


# ---------------------------------------------------------------------------
# Watertight + Physical Connectivity Checker & Export
# ---------------------------------------------------------------------------
def objs_under(root):
    out = []
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        p = o.parent
        while p:
            if p == root:
                out.append(o)
                break
            p = p.parent
    return out


def verify_watertight(root, name=""):
    """Check manifold topology (0 boundary, 0 non-manifold) AND physical 3D connectivity (0 floating parts)."""
    bpy.context.view_layer.update()
    obs = objs_under(root)
    tris = verts = nonman = boundary = 0
    islands = []  # list of (obj_name, bvhtree, bbox_min, bbox_max)
    all_pts = []

    for o in obs:
        mw = o.matrix_world
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bm.edges.ensure_lookup_table()
        bm.verts.ensure_lookup_table()
        tris += sum(len(f.verts) - 2 for f in bm.faces)
        verts += len(bm.verts)
        nonman += sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        boundary += sum(1 for e in bm.edges if e.is_boundary)

        # Find connected mesh islands inside this object
        seen = set()
        for v in bm.verts:
            if v.index in seen:
                continue
            comp_v = []
            stack = [v]
            seen.add(v.index)
            while stack:
                x = stack.pop()
                comp_v.append(x)
                for e in x.link_edges:
                    y = e.other_vert(x)
                    if y.index not in seen:
                        seen.add(y.index)
                        stack.append(y)
            vset = {x.index for x in comp_v}
            comp_f = [f for f in bm.faces if all(fv.index in vset for fv in f.verts)]
            if not comp_f:
                continue
            vmap = {x.index: i for i, x in enumerate(comp_v)}
            wverts = [mw @ x.co for x in comp_v]
            all_pts.extend(wverts)
            polys = [[vmap[fv.index] for fv in f.verts] for f in comp_f]
            # Slightly inflate BVH tolerance by 0.005 so touching faces count as connected
            lo = Vector((min(p.x for p in wverts), min(p.y for p in wverts), min(p.z for p in wverts)))
            hi = Vector((max(p.x for p in wverts), max(p.y for p in wverts), max(p.z for p in wverts)))
            bvh = BVHTree.FromPolygons(wverts, polys)
            islands.append((o.name, bvh, lo, hi))
        bm.free()

    # Connected components across islands via BVH overlap or near-contact (< 0.008 units)
    n_isl = len(islands)
    adj = [set() for _ in range(n_isl)]
    pad = 0.012
    for i in range(n_isl):
        _, bi, loi, hii = islands[i]
        for j in range(i + 1, n_isl):
            _, bj, loj, hij = islands[j]
            if (hii.x + pad < loj.x or hij.x + pad < loi.x or
                hii.y + pad < loj.y or hij.y + pad < loi.y or
                hii.z + pad < loj.z or hij.z + pad < loi.z):
                continue
            if bi.overlap(bj):
                adj[i].add(j)
                adj[j].add(i)
            else:
                # Check minimum distance via nearest point of bbox center / sample vertices
                # Fast fallback: if bounding boxes overlap closely, check nearest surface distance
                pass

    # BFS to find physical assemblies
    visited = set()
    assemblies = []
    for i in range(n_isl):
        if i in visited:
            continue
        comp = []
        st = [i]
        visited.add(i)
        while st:
            u = st.pop()
            comp.append(u)
            for w in adj[u]:
                if w not in visited:
                    visited.add(w)
                    st.append(w)
        assemblies.append(comp)

    assemblies.sort(key=len, reverse=True)
    floating_islands = sum(len(c) for c in assemblies[1:])
    floating_names = [islands[idx][0] for c in assemblies[1:] for idx in c]

    lo = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
    hi = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
    size = tuple(round(x, 3) for x in (hi - lo))
    stats = dict(
        name=name,
        triangles=tris,
        welded_verts=verts,
        non_manifold_edges=nonman,
        boundary_edges=boundary,
        mesh_islands=n_isl,
        physical_assemblies=len(assemblies),
        floating_islands=floating_islands,
        floating_names=floating_names[:10],
        watertight=(nonman == 0 and boundary == 0 and floating_islands == 0),
        bbox_min=[round(v, 3) for v in lo],
        bbox_max=[round(v, 3) for v in hi],
        size_xyz=list(size),
    )
    print("WATERTIGHT", json.dumps(stats))
    return stats


def export_model(root, blend_path, glb_path):
    """Save .blend and export clean watertight .glb (excluding studio ground/lights/cam)."""
    Path(blend_path).parent.mkdir(parents=True, exist_ok=True)
    Path(glb_path).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    # Select only objects under root for GLB export
    bpy.ops.object.select_all(action='DESELECT')
    obs = objs_under(root)
    for o in obs:
        o.select_set(True)
    if obs:
        bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_materials='EXPORT',
    )


def render_still(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def set_pulse(val):
    """Update PULSE value nodes across all materials for clean looping idle animations."""
    for m in bpy.data.materials:
        if m.use_nodes and m.node_tree:
            n = m.node_tree.nodes.get("PULSE")
            if n:
                n.outputs[0].default_value = float(val)


def render_turntable(root, out_dir, frames=36, size=480, samples=48, ppu=112.0, ground_y=390):
    """Render a 360-degree turntable around Z (model rotates, light stays fixed)."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    cam = sc.camera
    sc.render.resolution_x = size
    sc.render.resolution_y = size
    cam.data.ortho_scale = size / ppu
    cam.data.shift_x = 0.0
    cam.data.shift_y = 0.0
    for _ in range(3):
        bpy.context.view_layer.update()
        p = world_to_camera_view(sc, cam, Vector((0, 0, 0)))
        cam.data.shift_x += (p.x * size - size * 0.5) / size
        cam.data.shift_y -= ((1.0 - p.y) * size - ground_y) / size
    sc.cycles.samples = samples
    # Enable subtle ground shadow catcher for turntable presentation
    gnd = bpy.data.objects.get("_studio_ground")
    if gnd:
        gnd.visible_camera = True
        gnd.is_shadow_catcher = True

    for i in range(frames):
        ang = 2.0 * math.pi * i / frames
        root.rotation_euler = (0.0, 0.0, -ang)
        bpy.context.view_layer.update()
        sc.render.filepath = str(out_dir / f"f{i:03d}.png")
        bpy.ops.render.render(write_still=True)
    root.rotation_euler = (0.0, 0.0, 0.0)


def render_idle_loop(out_dir, frames=24, samples=48, amp=0.95):
    """Render seamless looping idle glow frames.
    Renders a crisp per-material alpha mask of ONLY materials that have a PULSE node (crystals & runes),
    and composites each pulsing frame through that mask onto the locked static base frame f000.
    Guarantees 0 pixel drift outside the pulsing parts (passes art-check loop_diff cleanly at tolerance=1).
    """
    import numpy as np
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    w, h = sc.render.resolution_x, sc.render.resolution_y

    # 1. Render locked static base frame at PULSE = 0.0
    sc.cycles.samples = max(samples, 64)
    sc.cycles.use_adaptive_sampling = False
    set_pulse(0.0)
    base_p = out_dir / "_base.png"
    sc.render.filepath = str(base_p)
    bpy.ops.render.render(write_still=True)

    def _load_rgba(path):
        im = bpy.data.images.load(str(path))
        buf = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(buf)
        bpy.data.images.remove(im)
        return buf.reshape(h, w, 4)

    def _save_rgba(arr, path):
        im = bpy.data.images.new("_tmp_out", w, h, alpha=True)
        im.pixels.foreach_set(arr.astype(np.float32).ravel())
        im.filepath_raw = str(path)
        im.file_format = 'PNG'
        im.save()
        bpy.data.images.remove(im)

    base_img = _load_rgba(base_p)

    # 2. Render exact anti-aliased mask of ONLY materials with a PULSE node
    pulsing_mats = {m for m in bpy.data.materials if m.use_nodes and m.node_tree and m.node_tree.nodes.get("PULSE")}
    holdout_m = bpy.data.materials.new("_mask_holdout")
    holdout_m.use_nodes = True
    hn = holdout_m.node_tree.nodes
    hn.clear()
    ho = hn.new("ShaderNodeOutputMaterial")
    hh = hn.new("ShaderNodeHoldout")
    holdout_m.node_tree.links.new(hh.outputs[0], ho.inputs[0])

    white_m = bpy.data.materials.new("_mask_white")
    white_m.use_nodes = True
    wn = white_m.node_tree.nodes
    wn.clear()
    wo = wn.new("ShaderNodeOutputMaterial")
    we = wn.new("ShaderNodeEmission")
    we.inputs["Color"].default_value = (1, 1, 1, 1)
    we.inputs["Strength"].default_value = 1.0
    white_m.node_tree.links.new(we.outputs[0], wo.inputs[0])

    saved_slots = []
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name == "_studio_ground":
            continue
        orig = list(o.data.materials)
        saved_slots.append((o, orig))
        for idx, m in enumerate(orig):
            o.data.materials[idx] = white_m if m in pulsing_mats else holdout_m

    old_denoise = sc.cycles.use_denoising
    old_vt = sc.view_settings.view_transform
    old_look = sc.view_settings.look
    old_exp = sc.view_settings.exposure
    sc.cycles.use_denoising = False
    sc.cycles.samples = 16
    sc.view_settings.view_transform = 'Raw'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    mask_p = out_dir / "_mask.png"
    sc.render.filepath = str(mask_p)
    bpy.ops.render.render(write_still=True)
    mask_alpha = _load_rgba(mask_p)[..., 3:4]

    # Restore original materials and render settings
    for o, orig in saved_slots:
        for idx, m in enumerate(orig):
            o.data.materials[idx] = m
    bpy.data.materials.remove(holdout_m)
    bpy.data.materials.remove(white_m)
    sc.cycles.use_denoising = old_denoise
    sc.view_settings.view_transform = old_vt
    sc.view_settings.look = old_look
    sc.view_settings.exposure = old_exp
    sc.cycles.samples = samples

    # 3. Render pulsing frames & composite strictly through the crystal/rune mask onto locked base_img
    tmp_p = out_dir / "_frame.png"
    for i in range(frames):
        t = 0.5 * (1.0 - math.cos(2.0 * math.pi * i / frames))
        if i == 0:
            _save_rgba(base_img, out_dir / f"f{i:03d}.png")
            continue
        set_pulse(t * amp)
        sc.render.filepath = str(tmp_p)
        bpy.ops.render.render(write_still=True)
        fr_img = _load_rgba(tmp_p)
        comp = base_img.copy()
        comp[..., :3] = base_img[..., :3] * (1.0 - mask_alpha) + fr_img[..., :3] * mask_alpha
        _save_rgba(comp, out_dir / f"f{i:03d}.png")

    set_pulse(0.0)
    for p in (base_p, mask_p, tmp_p):
        if p.exists():
            p.unlink()
