"""lance_common.py — Shared camera, Cycles CUDA setup, Frostmaw Rime Watchtower materials,
and strictly watertight geometry helpers extending ref-mortar/common3d.py (read-only).
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, geometry, noise

REF_DIR = Path(__file__).resolve().parents[1] / "ref-mortar"
if str(REF_DIR) not in sys.path:
    sys.path.insert(0, str(REF_DIR))

import common3d as C  # noqa: E402
from common3d import (  # noqa: E402
    BEARING,
    EL,
    PPU,
    S2,
    SUN,
    MatBuilder,
    add_crystal_spike,
    add_cyl,
    add_rbox,
    add_rivets,
    add_sphere,
    add_sub_bm,
    add_torus_ring,
    add_tube,
    audit_watertight,
    bear,
    bezier_pts,
    diag,
    export_glb,
    finalize_mesh,
    frame_game,
    render_to,
    reset_scene,
    save_blend,
    set_turntable_camera,
    setup_camera_and_lights,
    setup_cycles_cuda,
    srgb,
)


def make_lance_materials():
    """Frostmaw Rime Watchtower PBR materials matching Frostspire/Aurora Beacon/Mortar family.
    Saturation stays in the Modern tower 20-60% range; weathered, tactile, rich darks, no dark outline.
    """
    mats = C.make_frost_materials()

    # Override timber to rich, warm weathered chestnut-cedar matching Frostspire & Concept B
    b = MatBuilder("MatLanceTimber")
    vc = b.coords(scale=(1.4, 1.4, 6.8))
    grain = b.noise(vc, 5.5, detail=8.0, rough=0.68, dist=0.55)
    col = b.ramp(grain, [
        (0.20, srgb(44, 16, 6)),
        (0.54, srgb(94, 38, 14)),
        (0.84, srgb(138, 60, 22)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.28, ao_dark=0.30, edge_bright=0.08)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.66
    b.bsdf.inputs["Specular IOR Level"].default_value = 0.22
    b.bump(grain, strength=0.36, dist=0.015)
    mats["timber"] = b.m

    # Override bone to crisp warm ivory so fangs pop cleanly against rich dark timber
    b = MatBuilder("MatLanceBone")
    vc = b.coords(scale=(2.0, 2.0, 6.0))
    nz = b.noise(vc, 6.0, detail=5.0, rough=0.52)
    col = b.ramp(nz, [
        (0.20, srgb(168, 140, 102)),
        (0.55, srgb(220, 200, 166)),
        (0.88, srgb(246, 234, 210)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.45, edge_bright=0.08)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.44
    b.bump(nz, strength=0.12, dist=0.006)
    mats["bone"] = b.m

    # Override rope to rich golden-ochre braided hemp matching Concept B & Frostspire
    b = MatBuilder("MatLanceRope")
    vc = b.coords(scale=(6.5, 6.5, 6.5))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='DIAGONAL')
    wv.inputs["Scale"].default_value = 10.0
    wv.inputs["Distortion"].default_value = 1.8
    b.link(vc, wv.inputs["Vector"])
    col = b.ramp(wv.outputs["Fac"], [
        (0.18, srgb(108, 68, 30)),
        (0.54, srgb(166, 114, 56)),
        (0.86, srgb(212, 160, 92)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.34, edge_bright=0.07)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.78
    b.bump(wv.outputs["Fac"], strength=0.42, dist=0.015)
    mats["rope"] = b.m

    # Slate / Basalt Plinth Stone (deep cool charcoal-slate with subtle plum-grey tone like Concept B & Frostspire)
    b = MatBuilder("MatStonePlinth")
    vc = b.coords(scale=(2.8, 2.8, 2.8))
    nz = b.noise(vc, 7.5, detail=7.0, rough=0.68)
    cr = b.voronoi(vc, 5.5, feature='DISTANCE_TO_EDGE')
    mix_h = b.mix(nz, cr, 0.30)
    col = b.ramp(mix_h, [
        (0.18, srgb(30, 27, 40)),
        (0.54, srgb(56, 52, 70)),
        (0.86, srgb(88, 84, 106)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.30, ao_dark=0.30, edge_bright=0.14)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.78
    b.bsdf.inputs["Specular IOR Level"].default_value = 0.22
    b.bump(mix_h, strength=0.34, dist=0.016)
    mats["stone_plinth"] = b.m

    # Masonry Cobble Stone Blocks (deep weathered warm-slate boulders with strong crevice AO)
    b = MatBuilder("MatStoneBlock")
    vc = b.coords(scale=(3.2, 3.2, 3.2))
    nz = b.noise(vc, 8.5, detail=7.0, rough=0.66)
    col = b.ramp(nz, [
        (0.18, srgb(46, 40, 52)),
        (0.54, srgb(80, 70, 84)),
        (0.86, srgb(116, 106, 120)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.26, ao_dark=0.28, edge_bright=0.10)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.80
    b.bsdf.inputs["Specular IOR Level"].default_value = 0.20
    b.bump(nz, strength=0.36, dist=0.015)
    mats["stone_block"] = b.m

    # Dark Mortar Core (recessed dark stonework behind cobbles)
    b = MatBuilder("MatStoneMortar")
    vc = b.coords(scale=(4.0, 4.0, 4.0))
    nz = b.noise(vc, 10.0, detail=6.0, rough=0.72)
    col = b.ramp(nz, [
        (0.20, srgb(20, 17, 26)),
        (0.80, srgb(40, 35, 48)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.22, ao_dark=0.30, edge_bright=0.03)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.90
    b.bump(nz, strength=0.25, dist=0.012)
    mats["stone_mortar"] = b.m

    # Warm Weathered Bronze / Burnished Copper-Iron Trim (launcher front bezel & cradle piers)
    b = MatBuilder("MatBronzeTrim")
    vc = b.coords(scale=(3.6, 3.6, 3.6))
    ham = b.noise(vc, 8.0, detail=6.0, rough=0.62)
    col = b.ramp(ham, [
        (0.18, srgb(62, 34, 26)),
        (0.54, srgb(108, 64, 46)),
        (0.86, srgb(154, 98, 72)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.22, ao_dark=0.30, edge_bright=0.20)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Metallic"].default_value = 0.76
    rgh = b.ramp(ham, [(0.2, (0.28, 0.28, 0.28, 1)), (0.8, (0.46, 0.46, 0.46, 1))])
    b.link(rgh, b.bsdf.inputs["Roughness"])
    b.bump(ham, strength=0.16, dist=0.008)
    mats["bronze"] = b.m

    # Dark Siege Iron (for guide-cheeks, corner brackets, swivel collar, t3 armour — menacing & crisp on snow)
    b = MatBuilder("MatSiegeIron")
    vc = b.coords(scale=(3.5, 3.5, 3.5))
    ham = b.noise(vc, 9.5, detail=6.0, rough=0.65)
    col = b.ramp(ham, [
        (0.18, srgb(22, 24, 34)),
        (0.54, srgb(44, 46, 62)),
        (0.86, srgb(76, 80, 100)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.24, ao_dark=0.26, edge_bright=0.24)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Metallic"].default_value = 0.88
    rgh = b.ramp(ham, [(0.2, (0.26, 0.26, 0.26, 1)), (0.8, (0.46, 0.46, 0.46, 1))])
    b.link(rgh, b.bsdf.inputs["Roughness"])
    b.bump(ham, strength=0.18, dist=0.008)
    mats["siege_iron"] = b.m

    # Tattered Weathered Hide / Buckskin Banner
    b = MatBuilder("MatHideBanner")
    vc = b.coords(scale=(3.5, 3.5, 5.0))
    nz = b.noise(vc, 9.0, detail=7.0, rough=0.72)
    col = b.ramp(nz, [
        (0.18, srgb(106, 66, 34)),
        (0.54, srgb(166, 114, 64)),
        (0.86, srgb(212, 160, 100)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.24, ao_dark=0.36, edge_bright=0.08)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.80
    b.bump(nz, strength=0.30, dist=0.012)
    mats["hide"] = b.m

    # Glacier Ice Lance / Pillar / Crown (crisp faceted glacial blue matching Frostspire t3)
    b = MatBuilder("MatGlacierLance")
    vc = b.coords(scale=(3.2, 3.2, 3.2))
    nz = b.noise(vc, 5.5, detail=5.0, rough=0.48)
    lw = b.n("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.38
    col = b.ramp(nz, [
        (0.16, srgb(18, 76, 178)),
        (0.54, srgb(56, 148, 234)),
        (0.86, srgb(148, 214, 252)),
    ])
    col = b.mix(col, srgb(232, 248, 255), b.math_mul(lw.outputs["Facing"], 0.52))
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.11
    b.bsdf.inputs["IOR"].default_value = 1.31
    b.bsdf.inputs["Coat Weight"].default_value = 0.88
    b.bsdf.inputs["Coat Roughness"].default_value = 0.04
    b.bsdf.inputs["Emission Color"].default_value = srgb(62, 158, 240)
    b.bsdf.inputs["Emission Strength"].default_value = 0.42
    b.bump(nz, strength=0.06, dist=0.005)
    mats["glacier_ice"] = b.m

    # Smoky Violet Sighting Glass (t2/t3 reticle lens — matches concept's painted purple glass)
    b = MatBuilder("MatSightGlass")
    lw = b.n("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.35
    col = b.mix(srgb(88, 56, 142), srgb(168, 146, 216), b.math_mul(lw.outputs["Facing"], 0.65))
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.10
    b.bsdf.inputs["Transmission Weight"].default_value = 0.55
    b.bsdf.inputs["IOR"].default_value = 1.48
    b.bsdf.inputs["Coat Weight"].default_value = 0.80
    b.bsdf.inputs["Emission Color"].default_value = srgb(112, 82, 170)
    b.bsdf.inputs["Emission Strength"].default_value = 0.24
    mats["sight_glass"] = b.m

    # Frost-Steel Embossed Rune (t3 side armour emblem)
    b = MatBuilder("MatFrostRune")
    b.bsdf.inputs["Base Color"].default_value = srgb(176, 208, 238)
    b.bsdf.inputs["Metallic"].default_value = 0.40
    b.bsdf.inputs["Roughness"].default_value = 0.22
    b.bsdf.inputs["Emission Color"].default_value = srgb(152, 198, 238)
    b.bsdf.inputs["Emission Strength"].default_value = 0.42
    mats["frost_rune"] = b.m

    return mats


# ======================================================================================
# ADDITIONAL STRICTLY WATERTIGHT GEOMETRY HELPERS
# ======================================================================================
def add_polygon_prism(bm, poly_2d, thickness, mat_world=Matrix(), mat_idx=0):
    """Strictly watertight solid prism extruded from an arbitrary simple (possibly concave) 2D polygon
    in the XY plane across z in [-thickness/2, +thickness/2]."""
    pts2 = [Vector((float(x), float(y), 0.0)) for x, y in poly_2d]
    # Ensure CCW winding via signed area
    area = 0.0
    n = len(pts2)
    for i in range(n):
        p0, p1 = pts2[i], pts2[(i + 1) % n]
        area += p0.x * p1.y - p1.x * p0.y
    if area < 0:
        pts2 = list(reversed(pts2))

    tris = geometry.tessellate_polygon([pts2])
    if not tris:
        return
    sub = bmesh.new()
    hz = thickness * 0.5
    fv = [sub.verts.new((p.x, p.y, +hz)) for p in pts2]
    bv = [sub.verts.new((p.x, p.y, -hz)) for p in pts2]
    for i in range(n):
        ni = (i + 1) % n
        sub.faces.new((bv[i], bv[ni], fv[ni], fv[i]))
    for a, b, c in tris:
        sub.faces.new((fv[a], fv[b], fv[c]))
        sub.faces.new((bv[c], bv[b], bv[a]))
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_arch_shell(bm, outer_xz, inner_xz, depth, mat_world=Matrix(), bevel=0.010, segs=2, mat_idx=0):
    """Strictly watertight thick-walled arch extruded along local Y in [-depth/2, +depth/2].
    outer_xz and inner_xz have the same length N >= 3, tracing from left foot over the top to right foot."""
    assert len(outer_xz) == len(inner_xz) and len(outer_xz) >= 3
    n = len(outer_xz)
    hy = depth * 0.5
    sub = bmesh.new()
    fo = [sub.verts.new((x, -hy, z)) for x, z in outer_xz]
    fi = [sub.verts.new((x, -hy, z)) for x, z in inner_xz]
    bo = [sub.verts.new((x, +hy, z)) for x, z in outer_xz]
    bi = [sub.verts.new((x, +hy, z)) for x, z in inner_xz]

    for i in range(n - 1):
        # Front face (y = -hy)
        sub.faces.new((fo[i], fo[i + 1], fi[i + 1], fi[i]))
        # Back face (y = +hy)
        sub.faces.new((bo[i], bi[i], bi[i + 1], bo[i + 1]))
        # Outer wall
        sub.faces.new((fo[i], bo[i], bo[i + 1], fo[i + 1]))
        # Inner wall
        sub.faces.new((fi[i], fi[i + 1], bi[i + 1], bi[i]))

    # Close left foot (i = 0) and right foot (i = n - 1)
    sub.faces.new((fo[0], fi[0], bi[0], bo[0]))
    sub.faces.new((fo[-1], bo[-1], bi[-1], fi[-1]))

    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    if bevel > 0:
        bmesh.ops.bevel(sub, geom=list(sub.edges), offset=bevel, segments=segs,
                        affect='EDGES', profile=0.5, clamp_overlap=True)
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_draped_banner(bm, width, height, thickness, mat_world=Matrix(),
                      cols=12, rows=10, mat_idx=0):
    """Watertight draped tattered hide banner hanging along local -Z from z=0, width along X,
    thickness along Y, with gentle cloth wave and jagged V-notched torn bottom edge."""
    sub = bmesh.new()

    def bottom_z(u):
        # u in [0, 1]: tattered silhouette matching lance-b (two longer outer/center points + V notches)
        # Main long center-right tongue + left tongue + deep V notches
        wave = (
            -0.22 * math.exp(-((u - 0.16) / 0.14) ** 2)
            + 0.16 * math.exp(-((u - 0.36) / 0.09) ** 2)
            - 0.28 * math.exp(-((u - 0.54) / 0.14) ** 2)
            + 0.18 * math.exp(-((u - 0.74) / 0.08) ** 2)
            - 0.14 * math.exp(-((u - 0.88) / 0.11) ** 2)
        )
        return -height * (0.84 - wave)

    def drape_y(u, v):
        # Gentle organic drape belly outward (+Y) and mild side folds
        fold = 0.032 * math.sin(math.pi * u) * math.sin(math.pi * v * 0.85)
        ripple = 0.012 * math.sin(2.0 * math.pi * u + 0.4) * v
        return fold + ripple

    front = []
    back = []
    ht = thickness * 0.5
    for r in range(rows + 1):
        v = r / rows
        frow, brow = [], []
        for c in range(cols + 1):
            u = c / cols
            # Slight pinch at top rod, gentle flare toward bottom
            x = (u - 0.5) * width * (0.94 + 0.08 * v)
            z = bottom_z(u) * v
            yc = drape_y(u, v)
            frow.append(sub.verts.new((x, yc + ht, z)))
            brow.append(sub.verts.new((x, yc - ht, z)))
        front.append(frow)
        back.append(brow)

    # Front & back faces
    for r in range(rows):
        for c in range(cols):
            sub.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]))
            sub.faces.new((back[r][c], back[r + 1][c], back[r + 1][c + 1], back[r][c + 1]))

    # Stitch all 4 perimeter edges
    for c in range(cols):
        sub.faces.new((front[0][c], back[0][c], back[0][c + 1], front[0][c + 1]))
        sub.faces.new((front[rows][c], front[rows][c + 1], back[rows][c + 1], back[rows][c]))
    for r in range(rows):
        sub.faces.new((front[r][0], front[r + 1][0], back[r + 1][0], back[r][0]))
        sub.faces.new((front[r][cols], back[r][cols], back[r + 1][cols], front[r + 1][cols]))

    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_faceted_lance(bm, length, r_base, mat_world=Matrix(), sides=6, seed=11, mat_idx=0):
    """Watertight razor-sharp faceted glacier icicle lance along local +Z (base at z=0, needle tip at z=length)."""
    rng = random.Random(seed)
    sub = bmesh.new()
    angs = [2.0 * math.pi * i / sides + rng.uniform(-0.07, 0.07) for i in range(sides)]
    r_jit = [1.0 + rng.uniform(-0.08, 0.08) for _ in range(sides)]

    # Axial profile: (z_frac, r_scale) — stout hexagonal base tapering sharply to needle point
    profile = [
        (0.00, 1.00),
        (0.24, 0.94),
        (0.52, 0.66),
        (0.78, 0.34),
    ]
    rings = []
    for k, (zf, rf) in enumerate(profile):
        twist = k * 0.03
        ring = [
            sub.verts.new((
                r_base * rf * r_jit[i] * math.cos(angs[i] + twist),
                r_base * rf * r_jit[i] * math.sin(angs[i] + twist),
                length * zf,
            ))
            for i in range(sides)
        ]
        rings.append(ring)

    tip = sub.verts.new((0.0, 0.0, length))
    sub.faces.new(list(reversed(rings[0])))
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(sides):
            ni = (i + 1) % sides
            sub.faces.new((a[i], a[ni], b[ni], b[i]))
    last = rings[-1]
    for i in range(sides):
        ni = (i + 1) % sides
        sub.faces.new((last[i], last[ni], tip))

    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_curved_fang(bm, length, r_base, curve=0.18, mat_world=Matrix(), sides=10, mat_idx=0):
    """Watertight hanging carved ivory fang/tusk along local -Z with slight organic curve."""
    pts = []
    radii = []
    steps = 8
    for i in range(steps):
        t = i / (steps - 1)
        x = curve * length * (t ** 1.8)
        z = -length * t
        pts.append(Vector((x, 0.0, z)))
        # Taper smoothly to sharp tip (kept >= 0.004 so end-cap stays clean)
        radii.append(max(r_base * (1.0 - t ** 1.35), 0.004))
    sub = bmesh.new()
    add_tube(sub, pts, radii, sides=sides, flat=0.92, mat_idx=0)
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_geared_collar(bm, r_outer, height, n_teeth=16, tooth_len=0.045,
                      mat_world=Matrix(), mat_idx=0):
    """Watertight circular swivel turntable ring with subtle gear teeth around its perimeter."""
    add_cyl(bm, r_outer, height, mat_world=mat_world, r2=r_outer * 0.97, segs=32, bevel=0.014, mat_idx=mat_idx)
    for i in range(n_teeth):
        ang = 2.0 * math.pi * i / n_teeth
        m = (
            mat_world
            @ Matrix.Rotation(ang, 4, 'Z')
            @ Matrix.Translation((r_outer + tooth_len * 0.30, 0.0, 0.0))
        )
        add_rbox(bm, (tooth_len, 2.0 * math.pi * r_outer / (n_teeth * 2.3), height * 0.72),
                 mat_world=m, bevel=0.008, segs=1, mat_idx=mat_idx, base_z0=False)


def add_snow_pillow(bm, center, rx, ry, rz, seed=1.0, mat_idx=0):
    """Watertight organic snow drift pillow squashed smoothly onto a ledge."""
    add_sphere(bm, center, 1.0, scale=(rx, ry, rz), u_segs=18, v_segs=10,
               wobble_amp=0.14, wobble_scale=2.6, seed=seed, mat_idx=mat_idx)
