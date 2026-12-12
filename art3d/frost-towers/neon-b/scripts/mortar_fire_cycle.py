"""mortar_fire_cycle.py — Round 2 Snowball Mortar fire-cycle concepts (A, B, C, D) at Tiers 1 & 3.

Uses the exact Round 1 Snowball Mortar model (base, crate, swivel turret, visible pivot axle,
throwing arm, T1/T3 upgrades) and exact Round 1 game tower camera (EL = 30.0 deg, bearing 45 deg,
orthographic, PPU = 150 px/BU, no dark outline), upgrading the wicker basket to a genuinely hollow
concave woven cup so the empty state right after firing reads clearly at both 1x and 2x.

Four distinct fire-cycle concepts (60 frames @ 24 fps = 2.50 s seamless loop):
  - a: Crate Scoop — turret swivels toward the side crate, arm dips down to scoop a snowball
       straight out of the crate, then swings back on target.
  - b: Flash-Freeze — arm returns empty on target while a swirling frost mist condenses and
       flash-freezes a new crystal-studded snowball right inside the empty bucket.
  - c: Side-Crate Chute — arm lowers beside a short timber chute attached to the side crate; a
       snowball rolls/hops down the chute into the waiting empty bucket, then cranks back up.
  - d: Rear Hopper Drop — arm pulls back beneath a compact rear hopper rack bolted to the A-frame
       that drops a fresh snowball from above straight into the empty bucket, then swings to aim.

Usage (via GPU-locked wrapper):
  art3d/frost-towers/scripts/run_blender.sh art3d/frost-towers/scripts/mortar_fire_cycle.py -- \
      --concept a --tier 1 --mode strip|anim --samples 24
"""
import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import common3d as C  # noqa: E402
import mortar_3d as M  # noqa: E402

HERO_HEADING = M.HERO_HEADING   # 285.0 deg
SWIVEL_Z = M.SWIVEL_Z           # 0.36 BU
PIVOT_Z = M.PIVOT_Z             # 0.90 BU
REL_PIV_Z = PIVOT_Z - SWIVEL_Z  # 0.54 BU
ARM_LEN = 0.62

# 4x render canvas at exact Round 1 scale (PPU = 150 px/BU) with generous upward headroom for the arc
CANVAS_W, CANVAS_H = 440, 540
GROUND_PX = (210, 445)
N_FRAMES = 60  # 2.50 s @ 24 fps seamless loop

# Key frames for the 5-step labelled strip (1: Loaded, 2: Throw, 3: Empty, 4: Reload, 5: Back to loaded)
STRIP_FRAMES = {
    "a": [2, 13, 20, 35, 55],
    "b": [2, 13, 21, 38, 55],
    "c": [2, 13, 21, 31, 55],
    "d": [2, 13, 22, 31, 55],
}


def ease_in_out(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def ease_out_cubic(t):
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_in_cubic(t):
    t = max(0.0, min(1.0, t))
    return t * t * t


def lerp(a, b, t):
    return a + (b - a) * t


def lerp_vec(a, b, t):
    return Vector(a).lerp(Vector(b), t)


def quad_bezier(p0, p1, p2, t):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    u = 1.0 - t
    return (u * u) * p0 + (2.0 * u * t) * p1 + (t * t) * p2


# ======================================================================================
# EXTRA MATERIALS (DARK HOLLOW BASKET INTERIOR + TRANSLUCENT FROST VORTEX)
# ======================================================================================
def make_extra_materials():
    extra = {}

    # Darker recessed woven basket interior so the EMPTY cup reads unmistakably at 1x!
    b = C.MatBuilder("MatWickerInner")
    vc = b.coords(scale=(9.0, 9.0, 9.0))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='Z')
    wv.inputs["Scale"].default_value = 7.0
    wv.inputs["Distortion"].default_value = 2.0
    b.link(vc, wv.inputs["Vector"])
    col = b.ramp(wv.outputs["Fac"], [
        (0.20, C.srgb(34, 18, 8)),
        (0.60, C.srgb(62, 34, 16)),
        (0.90, C.srgb(88, 50, 24)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.22, ao_dark=0.25, edge_bright=0.04)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.86
    b.bump(wv.outputs["Fac"], strength=0.35, dist=0.012)
    extra["wicker_inner"] = b.m

    # Swirling frost condensation mist / glow ring for Concept B (Flash-Freeze)
    m = bpy.data.materials.new("MatFrostVortex")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    mix_sh = nt.nodes.new("ShaderNodeMixShader")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = C.srgb(140, 212, 250)
    em.inputs["Strength"].default_value = 2.2
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.45
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 8.0
    nz.inputs["Detail"].default_value = 5.0
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = 'MULTIPLY'
    mul.use_clamp = True
    nt.links.new(lw.outputs["Facing"], mul.inputs[0])
    nt.links.new(nz.outputs["Fac"], mul.inputs[1])
    op_mul = nt.nodes.new("ShaderNodeMath")
    op_mul.operation = 'MULTIPLY'
    op_mul.use_clamp = True
    op_mul.inputs[1].default_value = 0.78
    nt.links.new(mul.outputs[0], op_mul.inputs[0])
    nt.links.new(op_mul.outputs[0], mix_sh.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix_sh.inputs[1])
    nt.links.new(em.outputs[0], mix_sh.inputs[2])
    nt.links.new(mix_sh.outputs[0], out.inputs["Surface"])
    extra["frost_vortex"] = m

    return extra


# ======================================================================================
# STANDALONE SNOWBALL OBJECT BUILDER (SEPARATE SO IT CAN FLY, SCALE, ROLL, DROP!)
# ======================================================================================
def build_snowball_obj(name, radius, seed, mats_list, idx, n_spikes=4, spike_scale=1.0, hero=True, parent=None):
    """Build a standalone watertight crystal-studded snowball centered at local (0,0,0).
    Returns (snow_obj, spikes_obj) so Concept B can pop the ice spikes out after snow forms!"""
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    if parent is not None:
        root.parent = parent

    bm_s = bmesh.new()
    C.add_sphere(bm_s, (0, 0, 0), radius, u_segs=24, v_segs=16,
                 wobble_amp=radius * 0.09, wobble_scale=4.5, seed=seed, mat_idx=idx["snow"])
    ob_snow = C.finalize_mesh(bm_s, f"{name}_Snow", mats_list, parent=root, smooth=True, sharp_deg=36.0)

    bm_c = bmesh.new()
    dirs_hero = [
        Vector((0.10, 0.08, 0.99)),
        Vector((0.76, 0.42, 0.49)),
        Vector((0.28, 0.84, 0.46)),
        Vector((-0.55, 0.58, 0.60)),
        Vector((0.72, -0.45, 0.52)),
        Vector((-0.35, -0.62, 0.70)),
    ]
    dirs_spare = [
        Vector((0.55, 0.62, 0.56)),
        Vector((0.15, 0.78, 0.60)),
        Vector((0.78, 0.05, 0.62)),
        Vector((-0.25, 0.55, 0.79)),
    ]
    dirs = dirs_hero if hero else dirs_spare
    for k in range(min(n_spikes, len(dirs))):
        d = dirs[k].normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        origin = d * (radius * 0.60)
        h = radius * (1.05 if (hero and k == 0) else 0.80) * spike_scale
        br = radius * (0.36 if (hero and k == 0) else 0.27) * spike_scale
        mw = Matrix.Translation(origin) @ q.to_matrix().to_4x4()
        C.add_crystal_spike(bm_c, br, h, mw, sides=5 if k % 2 else 6,
                            mid_frac=0.46, mid_scale=0.86, asym=0.12,
                            seed=int(seed * 31 + k * 7), mat_idx=idx["ice_crystal"])
    ob_ice = C.finalize_mesh(bm_c, f"{name}_Ice", mats_list, parent=root, smooth=True, sharp_deg=24.0)
    return root, ob_snow, ob_ice


# ======================================================================================
# HOLLOW WATERTIGHT WICKER BASKET (CLEARLY SHOWS EMPTY RECESS AFTER THROW!)
# ======================================================================================
def add_hollow_wicker_basket(bm, basket_m, tier, idx):
    """Watertight thick-walled CONCAVE woven wicker basket (outer shell + recessed darker
    inner woven bowl so the empty bucket reads immediately at 1x and 2x after firing!)."""
    n_seg = 24
    # Profile of a thick-walled hollow cup revolving around Z:
    # (r, z, is_inner_face)
    prof = [
        (0.001, 0.00, False),   # bottom outer center
        (0.155, 0.00, False),   # bottom outer edge
        (0.220, 0.08, False),   # mid outer wall
        (0.285, 0.17, False),   # upper outer wall
        (0.308, 0.22, False),   # outer rim top
        (0.268, 0.228, True),   # inner rim lip
        (0.228, 0.145, True),   # recessed inner upper wall
        (0.155, 0.068, True),   # recessed inner lower wall
        (0.001, 0.055, True),   # inner bowl floor center!
    ]
    sub = bmesh.new()
    rings = []
    for r, z, _ in prof:
        if r <= 0.002:
            v = sub.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = [sub.verts.new((r * math.cos(2 * math.pi * j / n_seg),
                                   r * math.sin(2 * math.pi * j / n_seg), z))
                    for j in range(n_seg)]
            rings.append(ring)

    # Connect consecutive profile levels
    for i in range(len(prof) - 1):
        a, b = rings[i], rings[i + 1]
        is_in = prof[i][2] and prof[i + 1][2]
        m_id = idx["wicker_inner"] if is_in else idx["wicker"]
        if len(a) == 1:
            for j in range(n_seg):
                nj = (j + 1) % n_seg
                f = sub.faces.new((a[0], b[nj], b[j]))
                f.material_index = m_id
        elif len(b) == 1:
            for j in range(n_seg):
                nj = (j + 1) % n_seg
                f = sub.faces.new((a[j], a[nj], b[0]))
                f.material_index = m_id
        else:
            for j in range(n_seg):
                nj = (j + 1) % n_seg
                f = sub.faces.new((a[j], a[nj], b[nj], b[j]))
                f.material_index = m_id

    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    me = bpy.data.meshes.new("_tmp_cup")
    sub.to_mesh(me)
    sub.free()
    me.transform(basket_m)
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)

    # Stacked horizontal woven reed rings wrapping the exterior
    for k, (rz, rr, mr) in enumerate([
        (0.025, 0.168, 0.026),
        (0.072, 0.205, 0.027),
        (0.122, 0.244, 0.028),
        (0.170, 0.282, 0.030),
        (0.220, 0.304, 0.036),   # thick braided upper rim lip!
    ]):
        C.add_torus_ring(bm, rr, mr, basket_m @ Matrix.Translation((0.0, 0.0, rz)),
                         maj_segs=26, min_segs=10,
                         twist_amp=0.16 if k == 4 else 0.09, twist_freq=14, mat_idx=idx["wicker"])

    # Vertical wicker ribs (or forged-iron siege straps at Tier 3)
    n_ribs = 8
    for ri in range(n_ribs):
        ang = 2.0 * math.pi * ri / n_ribs
        p0 = basket_m @ Vector((0.168 * math.cos(ang), 0.168 * math.sin(ang), 0.015))
        p1 = basket_m @ Vector((0.225 * math.cos(ang), 0.225 * math.sin(ang), 0.092))
        p2 = basket_m @ Vector((0.292 * math.cos(ang), 0.292 * math.sin(ang), 0.175))
        p3 = basket_m @ Vector((0.310 * math.cos(ang), 0.310 * math.sin(ang), 0.230))
        is_iron_strap = (tier >= 3 and ri % 2 == 0)
        C.add_tube(bm, [p0, p1, p2, p3],
                   [0.021, 0.023, 0.024, 0.022] if is_iron_strap else [0.018, 0.018, 0.018, 0.018],
                   sides=8, mat_idx=idx["iron"] if is_iron_strap else idx["wicker"])


# ======================================================================================
# REBUILD BASE + TURRET WITH MOVABLE AMMO & OPTIONAL CONCEPT C CHUTE / CONCEPT D HOPPER
# ======================================================================================
def build_fire_cycle_mortar(tier, concept):
    """Build exact Round 1 Mortar (T1 or T3) with:
      - Hollow empty wicker basket
      - Movable LoadedSnowball + CrateTopSnowball + CrateRefillSnowball
      - Concept B: FrostVortex swirling mist & sparkles inside the empty basket
      - Concept C: Compact timber/iron loading chute bolted to the inner rim of the side crate
      - Concept D: Compact rear feed hopper + hinged gate bolted to back of A-frame stanchions
    """
    C.reset_scene()
    mats = C.make_frost_materials()
    mats.update(make_extra_materials())
    order = ["timber", "crate_wood", "wicker", "wicker_inner", "rope", "iron", "steel",
             "bone", "fur", "snow", "ice_crystal", "frost_glow", "frost_vortex"]
    mats_list = [mats[k] for k in order]
    idx = {k: i for i, k in enumerate(order)}

    # --- 1. Base (exact Round 1 base geometry, minus top spare snowball which is animated!) ---
    base_root = bpy.data.objects.new("MortarBase", None)
    bpy.context.scene.collection.objects.link(base_root)
    bm = bmesh.new()

    HS = 0.54
    BEAM_H = 0.24
    BEAM_W = 0.16
    POST_S = 0.21
    POST_H = 0.38

    for sy in (-HS, HS):
        C.add_rbox(bm, (2 * HS + 0.14, BEAM_W, BEAM_H),
                   Matrix.Translation((0.0, sy, 0.02)), bevel=0.018, mat_idx=idx["timber"])
    for sx in (-HS, HS):
        C.add_rbox(bm, (BEAM_W, 2 * HS + 0.14, BEAM_H),
                   Matrix.Translation((sx, 0.0, 0.02)), bevel=0.018, mat_idx=idx["timber"])
    C.add_rbox(bm, (2 * HS - 0.04, 2 * HS - 0.04, 0.30),
               Matrix.Translation((0.0, 0.0, 0.0)), bevel=0.02, mat_idx=idx["timber"])
    for k in range(-2, 3):
        C.add_rbox(bm, (2 * HS - 0.14, 0.16, 0.04),
                   Matrix.Translation((0.0, k * 0.19, 0.285)), bevel=0.008, mat_idx=idx["timber"])

    corners = [(HS, HS), (HS, -HS), (-HS, HS), (-HS, -HS)]
    for cx, cy in corners:
        C.add_rbox(bm, (POST_S, POST_S, POST_H),
                   Matrix.Translation((cx, cy, 0.0)), bevel=0.018,
                   taper_x=0.92, taper_y=0.92, mat_idx=idx["timber"])

    C.add_cyl(bm, 0.36, 0.07, Matrix.Translation((0.0, 0.0, 0.325)),
              r2=0.34, segs=32, bevel=0.012, mat_idx=idx["iron"] if tier >= 2 else idx["timber"])
    C.add_cyl(bm, 0.31, 0.03, Matrix.Translation((0.0, 0.0, 0.36)),
              r2=0.31, segs=32, bevel=0.006, mat_idx=idx["steel"] if tier >= 2 else idx["iron"])

    # Side ammo crate (identical coordinates to Round 1!)
    crate_c = Vector((-0.06, 0.56, 0.04))
    cw, cd, ch = 0.58, 0.36, 0.34
    C.add_rbox(bm, (cw + 0.04, cd + 0.04, 0.09),
               Matrix.Translation((crate_c.x, crate_c.y, 0.0)), bevel=0.012, mat_idx=idx["timber"])
    C.add_rbox(bm, (cw - 0.04, cd - 0.04, 0.14),
               Matrix.Translation((crate_c.x, crate_c.y, 0.07)), bevel=0.01, mat_idx=idx["crate_wood"])
    for ox in (-cw * 0.45, cw * 0.45):
        for oy in (-cd * 0.44, cd * 0.44):
            C.add_rbox(bm, (0.065, 0.065, ch),
                       Matrix.Translation((crate_c.x + ox, crate_c.y + oy, 0.06)),
                       bevel=0.008, mat_idx=idx["crate_wood"])
    for sz in (0.14, 0.25, 0.35):
        C.add_rbox(bm, (cw, 0.035, 0.075),
                   Matrix.Translation((crate_c.x, crate_c.y + cd * 0.45, sz)),
                   bevel=0.006, mat_idx=idx["crate_wood"])
        C.add_rbox(bm, (cw, 0.035, 0.075),
                   Matrix.Translation((crate_c.x, crate_c.y - cd * 0.45, sz)),
                   bevel=0.006, mat_idx=idx["crate_wood"])
        C.add_rbox(bm, (0.035, cd, 0.075),
                   Matrix.Translation((crate_c.x + cw * 0.46, crate_c.y, sz)),
                   bevel=0.006, mat_idx=idx["crate_wood"])
        C.add_rbox(bm, (0.035, cd, 0.075),
                   Matrix.Translation((crate_c.x - cw * 0.46, crate_c.y, sz)),
                   bevel=0.006, mat_idx=idx["crate_wood"])
    for ox in (-0.11, 0.11):
        C.add_rbox(bm, (0.055, 0.045, ch - 0.02),
                   Matrix.Translation((crate_c.x + ox, crate_c.y + cd * 0.48, 0.07)),
                   bevel=0.006, mat_idx=idx["crate_wood"])

    # Lower 2 spare snowballs inside the crate (static base pile)
    spare_scale = 0.88 if tier == 1 else 1.18
    M.add_snowball_with_crystals(bm, (crate_c.x + 0.13, crate_c.y + 0.02, 0.35), 0.155,
                                 seed=11, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                 n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    M.add_snowball_with_crystals(bm, (crate_c.x - 0.14, crate_c.y + 0.03, 0.34), 0.150,
                                 seed=23, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                 n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    if tier >= 3:
        M.add_snowball_with_crystals(bm, (crate_c.x - 0.16, crate_c.y - 0.07, 0.47), 0.125,
                                     seed=51, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                     n_spikes=3, spike_scale=1.15)
        for ox in (-cw * 0.47, cw * 0.47):
            for oy in (-cd * 0.46, cd * 0.46):
                C.add_rbox(bm, (0.08, 0.08, 0.12),
                           Matrix.Translation((crate_c.x + ox, crate_c.y + oy, 0.29)),
                           bevel=0.008, mat_idx=idx["iron"])
                C.add_rbox(bm, (0.08, 0.08, 0.09),
                           Matrix.Translation((crate_c.x + ox, crate_c.y + oy, 0.06)),
                           bevel=0.008, mat_idx=idx["iron"])

    # Concept C small clean addition: hinged timber & iron spring-flipper ramp mounted visibly on
    # the side ammo crate rim to toss a spare snowball cleanly up into the waiting open bucket!
    flipper_pivot = None
    if concept == "c":
        # Raised angled timber launch guide rails on the inner-front rim of the side ammo crate
        guide_m = (Matrix.Translation((crate_c.x - 0.14, crate_c.y - 0.08, 0.44))
                   @ Matrix.Rotation(math.radians(32.0), 4, 'Z')
                   @ Matrix.Rotation(math.radians(28.0), 4, 'Y'))
        for sy in (-0.11, 0.11):
            C.add_rbox(bm, (0.28, 0.032, 0.095),
                       guide_m @ Matrix.Translation((0.0, sy, 0.0)),
                       bevel=0.005, mat_idx=idx["iron"] if tier >= 3 else idx["timber"])
        # Hinged wooden spring-flipper paddle pivoted at outer edge of the crate!
        flipper_pivot = bpy.data.objects.new("CrateFlipperPivot", None)
        bpy.context.scene.collection.objects.link(flipper_pivot)
        flipper_pivot.parent = base_root
        flipper_pivot.location = Vector((crate_c.x + 0.08, crate_c.y + 0.12, 0.40))
        bm_f = bmesh.new()
        # Paddle beam & iron hinge band sitting underneath CrateTopSnowball
        C.add_rbox(bm_f, (0.26, 0.24, 0.036), Matrix.Translation((-0.11, -0.14, 0.0)),
                   bevel=0.006, mat_idx=idx["crate_wood"])
        C.add_rbox(bm_f, (0.06, 0.26, 0.055), Matrix.Translation((0.0, -0.02, 0.0)),
                   bevel=0.006, mat_idx=idx["iron"] if tier >= 3 else idx["rope"])
        C.finalize_mesh(bm_f, "CrateFlipperMesh", mats_list, parent=flipper_pivot, smooth=True)

    # Snow drifts
    M.add_snow_drift(bm, (HS, HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=1.2)
    M.add_snow_drift(bm, (HS, -HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=2.4)
    M.add_snow_drift(bm, (-HS, -HS, POST_H + 0.01), 0.09, 0.09, 0.04, idx["snow"], seed=3.1)
    M.add_snow_drift(bm, (HS + 0.01, 0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=4.5)
    M.add_snow_drift(bm, (HS + 0.01, -0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=5.3)
    M.add_snow_drift(bm, (crate_c.x + 0.18, crate_c.y + cd * 0.46, 0.41), 0.09, 0.045, 0.032, idx["snow"], seed=6.1)

    # Tier 1 / Tier 3 base trim (identical to Round 1!)
    if tier == 1:
        for cy in (-HS, HS):
            sgn = 1.0 if cy > 0 else -1.0
            C.add_torus_ring(bm, 0.115, 0.028, Matrix.Translation((HS, cy, 0.18)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
            M.add_curved_tusk(bm, (HS + 0.04, cy + sgn * 0.04, 0.22), (HS + 0.12, cy + sgn * 0.09, 0.15),
                              (HS + 0.14, cy + sgn * 0.10, 0.06), (HS + 0.11, cy + sgn * 0.08, 0.01),
                              0.052, 0.008, idx["bone"])
        for dy, ln, tilt in [(-0.24, 0.20, -18), (-0.17, 0.23, -10), (-0.10, 0.21, -4),
                             (0.10, 0.21, 4), (0.17, 0.23, 10), (0.24, 0.20, 18)]:
            m_tuft = (Matrix.Translation((HS + 0.085, dy, 0.23))
                      @ Matrix.Rotation(math.radians(tilt), 4, 'X')
                      @ Matrix.Rotation(math.radians(172), 4, 'Y'))
            C.add_crystal_spike(bm, 0.052, ln, m_tuft, sides=6, mid_frac=0.45,
                                mid_scale=0.72, asym=0.18, seed=int(40 + dy * 100), mat_idx=idx["fur"])
        C.add_rbox(bm, (0.075, 0.50, 0.14), Matrix.Translation((HS + 0.065, 0.0, 0.11)),
                   bevel=0.025, mat_idx=idx["fur"])
        C.add_torus_ring(bm, 0.09, 0.025,
                         Matrix.Translation((HS + 0.10, 0.0, 0.19)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
                         maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
        C.add_crystal_spike(bm, 0.068, 0.13, Matrix.Translation((HS + 0.11, 0.0, 0.18)),
                            sides=6, mid_frac=0.45, mid_scale=0.85, seed=71, mat_idx=idx["ice_crystal"])
        C.add_crystal_spike(bm, 0.068, 0.09,
                            Matrix.Translation((HS + 0.11, 0.0, 0.185)) @ Matrix.Rotation(math.pi, 4, 'X'),
                            sides=6, mid_frac=0.45, mid_scale=0.85, seed=72, mat_idx=idx["ice_crystal"])
        M.add_curved_tusk(bm, (HS + 0.10, 0.0, 0.12), (HS + 0.13, 0.0, 0.08),
                          (HS + 0.13, 0.0, 0.04), (HS + 0.11, 0.0, 0.01), 0.036, 0.007, idx["bone"])
    else:
        # Tier 3 corner armor, siege recoil shield, frost-vent grate, ground anchor spades, tusks, crystals
        riv_pts = []
        for cx, cy in corners:
            sx = 1.0 if cx > 0 else -1.0
            sy = 1.0 if cy > 0 else -1.0
            C.add_rbox(bm, (POST_S + 0.055, POST_S + 0.055, 0.145),
                       Matrix.Translation((cx, cy, 0.0)), bevel=0.014, mat_idx=idx["iron"])
            C.add_rbox(bm, (POST_S + 0.045, POST_S + 0.045, 0.125),
                       Matrix.Translation((cx, cy, POST_H - 0.11)), bevel=0.014, mat_idx=idx["iron"])
            riv_pts.append(((cx + sx * (POST_S * 0.5 + 0.025), cy, 0.075), (sx, 0, 0)))
            riv_pts.append(((cx, cy + sy * (POST_S * 0.5 + 0.025), 0.075), (0, sy, 0)))
            riv_pts.append(((cx + sx * (POST_S * 0.5 + 0.02), cy, POST_H - 0.045), (sx, 0, 0)))
            riv_pts.append(((cx, cy + sy * (POST_S * 0.5 + 0.02), POST_H - 0.045), (0, sy, 0)))
        C.add_rivets(bm, riv_pts, r=0.025, mat_idx=idx["steel"])
        # Crate icicles trimmed cleanly above z=0
        for ox, ln, rd, sd in [(-0.20, 0.10, 0.022, 81), (0.04, 0.11, 0.025, 82), (0.21, 0.09, 0.020, 83)]:
            M.add_icicle(bm, (crate_c.x + ox, crate_c.y + cd * 0.46, 0.12), ln, rd, idx["ice_crystal"], seed=sd)

        shield_m = Matrix.Translation((HS + 0.11, 0.0, 0.02)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.095, 0.78, 0.34), shield_m, bevel=0.016, taper_y=0.86, mat_idx=idx["iron"])
        lip_m = Matrix.Translation((HS + 0.075, 0.0, 0.33)) @ Matrix.Rotation(math.radians(-10), 4, 'Y')
        C.add_rbox(bm, (0.14, 0.72, 0.065), lip_m, bevel=0.012, mat_idx=idx["iron"])
        boss_m = Matrix.Translation((HS + 0.155, 0.0, 0.06)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.07, 0.34, 0.25), boss_m, bevel=0.012, taper_y=0.82, mat_idx=idx["iron"])
        core_m = Matrix.Translation((HS + 0.18, 0.0, 0.095)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.032, 0.22, 0.17), core_m, bevel=0.006, mat_idx=idx["frost_glow"])
        for gy in (-0.075, 0.0, 0.075):
            bar_m = Matrix.Translation((HS + 0.195, gy, 0.085)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
            C.add_rbox(bm, (0.030, 0.028, 0.20), bar_m, bevel=0.005, mat_idx=idx["steel"])
        shield_rivs = []
        for gy in (-0.28, -0.20, 0.20, 0.28):
            for gz in (0.10, 0.26):
                shield_rivs.append(((HS + 0.145 - (gz - 0.10) * 0.28, gy, gz), (0.96, 0.0, 0.28)))
        C.add_rivets(bm, shield_rivs, r=0.024, mat_idx=idx["steel"])

        for sgn in (-1.0, 1.0):
            cy = sgn * (HS + 0.02)
            rot_z = Matrix.Rotation(math.radians(sgn * 22), 4, 'Z')
            gusset_m = Matrix.Translation((HS + 0.125, cy + sgn * 0.045, 0.0)) @ rot_z
            C.add_rbox(bm, (0.18, 0.17, 0.23), gusset_m, bevel=0.014, taper_x=0.58, taper_y=0.82, mat_idx=idx["iron"])
            claw_m = Matrix.Translation((HS + 0.185, cy + sgn * 0.075, 0.0)) @ rot_z
            C.add_rbox(bm, (0.16, 0.15, 0.085), claw_m, bevel=0.012, taper_x=0.62, mat_idx=idx["steel"])
            M.add_curved_tusk(bm, (HS + 0.03, cy, 0.29), (HS + 0.14, cy + sgn * 0.11, 0.30),
                              (HS + 0.19, cy + sgn * 0.16, 0.39), (HS + 0.11, cy + sgn * 0.14, 0.50),
                              0.058, 0.010, idx["bone"])
            C.add_crystal_spike(bm, 0.078, 0.32,
                                Matrix.Translation((HS - 0.02, cy, POST_H - 0.03))
                                @ Matrix.Rotation(math.radians(sgn * -10), 4, 'X')
                                @ Matrix.Rotation(math.radians(-6), 4, 'Y'),
                                sides=6, mid_frac=0.48, mid_scale=0.82, seed=105 + int(sgn * 5), mat_idx=idx["ice_crystal"])
            C.add_crystal_spike(bm, 0.046, 0.18,
                                Matrix.Translation((HS + 0.05, cy - sgn * 0.05, POST_H - 0.04))
                                @ Matrix.Rotation(math.radians(sgn * -18), 4, 'X')
                                @ Matrix.Rotation(math.radians(12), 4, 'Y'),
                                sides=5, mid_frac=0.50, mid_scale=0.80, seed=115 + int(sgn * 5), mat_idx=idx["ice_crystal"])
        for dy, ln, sd in [(-0.24, 0.09, 121), (-0.08, 0.10, 122), (0.08, 0.10, 123), (0.24, 0.09, 124)]:
            M.add_icicle(bm, (HS + 0.13, dy, 0.10), ln, 0.021, idx["ice_crystal"], seed=sd)

    ob_base = C.finalize_mesh(bm, "MortarBaseMesh", mats_list, parent=base_root, smooth=True, sharp_deg=36.0)

    # Separate movable top crate snowball + rising refill snowball inside crate (used in A & C!)
    crate_top_pos = Vector((crate_c.x - 0.01, crate_c.y - 0.03, 0.50))
    crate_sb, _, _ = build_snowball_obj("CrateTopSnowball", 0.165, 37, mats_list, idx,
                                        n_spikes=3, spike_scale=spare_scale, hero=False, parent=base_root)
    crate_sb.location = crate_top_pos.copy()

    crate_refill_sb, _, _ = build_snowball_obj("CrateRefillSnowball", 0.155, 61, mats_list, idx,
                                               n_spikes=3, spike_scale=spare_scale, hero=False, parent=base_root)
    crate_refill_sb.location = crate_top_pos + Vector((0, 0, -0.22))
    crate_refill_sb.scale = (0.01, 0.01, 0.01)

    # --- 2. Turret Carriage (exact Round 1 geometry + optional Concept D rear hopper!) ---
    tur_root = bpy.data.objects.new("MortarTurret", None)
    bpy.context.scene.collection.objects.link(tur_root)
    tur_root.location = Vector((0.0, 0.0, SWIVEL_Z))

    bm_car = bmesh.new()
    C.add_cyl(bm_car, 0.315, 0.075, Matrix.Translation((0.0, 0.0, 0.032)),
              r2=0.305, segs=32, bevel=0.012, mat_idx=idx["timber"])
    C.add_torus_ring(bm_car, 0.308, 0.024, Matrix.Translation((0.0, 0.0, 0.035)),
                     maj_segs=32, min_segs=10, mat_idx=idx["iron"] if tier >= 2 else idx["rope"])
    C.add_rbox(bm_car, (0.56, 0.24, 0.10), Matrix.Translation((0.0, 0.0, 0.045)),
               bevel=0.012, mat_idx=idx["timber"])

    UP_X = 0.235
    UP_H = REL_PIV_Z + 0.16
    for sx in (-1.0, 1.0):
        px = sx * UP_X
        m_f = Matrix.Translation((px, 0.075, 0.05)) @ Matrix.Rotation(math.radians(9.0), 4, 'X')
        C.add_rbox(bm_car, (0.115, 0.115, UP_H), m_f, bevel=0.012, taper_x=0.90, taper_y=0.90, mat_idx=idx["timber"])
        m_b = Matrix.Translation((px, -0.105, 0.05)) @ Matrix.Rotation(math.radians(-11.0), 4, 'X')
        C.add_rbox(bm_car, (0.110, 0.110, UP_H), m_b, bevel=0.012, taper_x=0.90, taper_y=0.90, mat_idx=idx["timber"])
        C.add_rbox(bm_car, (0.135, 0.22, 0.20),
                   Matrix.Translation((px, -0.01, REL_PIV_Z - 0.03)), bevel=0.014, mat_idx=idx["timber"])
        M.add_snow_drift(bm_car, (px, -0.01, REL_PIV_Z + 0.175), 0.078, 0.11, 0.042, idx["snow"], seed=20.0 + sx * 3.0)

        if tier == 1:
            C.add_torus_ring(bm_car, 0.095, 0.022, Matrix.Translation((px, -0.01, REL_PIV_Z - 0.08)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
        else:
            C.add_rbox(bm_car, (0.155, 0.245, 0.165),
                       Matrix.Translation((px, -0.01, REL_PIV_Z + 0.01)), bevel=0.014, mat_idx=idx["iron"])
            C.add_rivets(bm_car, [
                ((px + sx * 0.078, 0.05, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px + sx * 0.078, -0.07, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px, 0.112, REL_PIV_Z + 0.09), (0, 1, 0)),
                ((px, -0.132, REL_PIV_Z + 0.09), (0, -1, 0)),
            ], r=0.020, mat_idx=idx["steel"])

    axle_m = Matrix.Translation((0.0, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    C.add_cyl(bm_car, 0.056, 0.66, axle_m, segs=24, bevel=0.008, mat_idx=idx["iron"])
    for sx in (-1.0, 1.0):
        cap_m = Matrix.Translation((sx * 0.325, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.088, 0.05, cap_m, segs=20, bevel=0.008, mat_idx=idx["steel"] if tier >= 2 else idx["iron"])
        pin_m = Matrix.Translation((sx * 0.355, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.042, 0.035, pin_m, segs=16, bevel=0.005, mat_idx=idx["steel"])
    for sx in (-1.0, 1.0):
        for k in range(3):
            rx = sx * (0.112 + k * 0.034)
            rm = Matrix.Translation((rx, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_torus_ring(bm_car, 0.072, 0.026, rm, maj_segs=22, min_segs=10,
                             twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])

    if tier >= 3:
        for sx in (-1.0, 1.0):
            wx = sx * 0.345
            wm = Matrix.Translation((wx, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.125, 0.042, wm, segs=24, bevel=0.007, mat_idx=idx["iron"])
            for ti in range(10):
                ang = 2.0 * math.pi * ti / 10.0
                ty = -0.01 + 0.132 * math.cos(ang)
                tz = REL_PIV_Z + 0.132 * math.sin(ang)
                tm = Matrix.Translation((wx, ty, tz)) @ Matrix.Rotation(-ang, 4, 'X')
                C.add_rbox(bm_car, (0.040, 0.038, 0.042), tm, bevel=0.005, base_z0=False, mat_idx=idx["steel"])
            nm = Matrix.Translation((sx * 0.375, -0.01, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.052, 0.035, nm, segs=6, bevel=0.005, mat_idx=idx["steel"])

    C.add_rbox(bm_car, (0.50, 0.085, 0.095),
               Matrix.Translation((0.0, 0.15, REL_PIV_Z - 0.16)), bevel=0.010, mat_idx=idx["timber"])

    # Concept D small clean addition: compact overhead REAR FEED HOPPER bolted to the back of the A-frame!
    # Positioned directly above where the basket parks when arm pulls back to theta = +60 deg!
    # Wait: at theta = +60 deg, basket_center (local arm (0, 0.40, 0.86) in ArmPivot) rotates to:
    # y' = 0.40*cos(60) - 0.86*sin(60) = 0.20 - 0.74 = -0.54, z' = 0.40*sin(60) + 0.86*cos(60) = 0.35 + 0.43 = +0.78
    # (world z = 0.90 + 0.78 = 1.68? Wait: arm_len = 0.62, basket center along arm_rot is ~(0.0, 0.42, 0.76) ->
    # let's compute exact basket local pos in ArmPivot and place hopper mouth cleanly +0.46 BU directly ABOVE it!)
    hopper_gate = None
    hopper_sb_low = None
    hopper_sb_high = None
    if concept == "d":
        # Twin tall rear hopper support arms rising cleanly from the back of the A-frame stanchions!
        # Supports hold an angled open-ribbed gravity hopper rack centered at local (0, -0.52, REL_PIV_Z + 1.05)
        frame_mat = idx["iron"] if tier >= 3 else idx["timber"]
        trim_mat = idx["steel"] if tier >= 3 else idx["rope"]
        for sx in (-1.0, 1.0):
            px = sx * 0.22
            # Diagonal rear support beam from stanchion up to hopper mouth
            p0 = Vector((px, -0.06, REL_PIV_Z + 0.06))
            p1 = Vector((px, -0.34, REL_PIV_Z + 0.62))
            p2 = Vector((px, -0.50, REL_PIV_Z + 1.08))
            C.add_tube(bm_car, [p0, p1, p2], [0.048, 0.044, 0.042], sides=8, mat_idx=frame_mat)
            # Lower triangulating brace back to carriage base
            C.add_tube(bm_car, [Vector((px, -0.14, 0.08)), Vector((px, -0.34, REL_PIV_Z + 0.62))],
                       [0.036, 0.036], sides=8, mat_idx=idx["timber"])
        # Open-cage funnel hopper mouth at (0, -0.46, REL_PIV_Z + 1.06), tilted forward so snowballs feed down!
        hop_m = Matrix.Translation((0.0, -0.47, REL_PIV_Z + 1.06)) @ Matrix.Rotation(math.radians(-18.0), 4, 'X')
        # Funnel collar ring (open bottom so ball visibly drops out!)
        C.add_torus_ring(bm_car, 0.215, 0.034, hop_m @ Matrix.Translation((0.0, 0.0, 0.0)),
                         maj_segs=24, min_segs=10, mat_idx=frame_mat)
        C.add_torus_ring(bm_car, 0.245, 0.030, hop_m @ Matrix.Translation((0.0, 0.0, 0.24)),
                         maj_segs=24, min_segs=10, mat_idx=trim_mat)
        C.add_torus_ring(bm_car, 0.265, 0.032, hop_m @ Matrix.Translation((0.0, 0.0, 0.48)),
                         maj_segs=24, min_segs=10, mat_idx=frame_mat)
        # 6 open vertical cage slats so the stacked snowballs inside the hopper are 100% VISIBLE!
        for k in range(6):
            ang = 2.0 * math.pi * k / 6.0 + math.radians(30.0)
            p0 = hop_m @ Vector((0.215 * math.cos(ang), 0.215 * math.sin(ang), -0.02))
            p1 = hop_m @ Vector((0.268 * math.cos(ang), 0.268 * math.sin(ang), 0.50))
            C.add_tube(bm_car, [p0, p1], [0.022, 0.022], sides=8, mat_idx=idx["crate_wood"])

        # Hinged release gate flap under the hopper mouth
        hopper_gate = bpy.data.objects.new("HopperGatePivot", None)
        bpy.context.scene.collection.objects.link(hopper_gate)
        hopper_gate.parent = tur_root
        hopper_gate.location = hop_m @ Vector((0.0, -0.20, -0.03))
        bm_g = bmesh.new()
        C.add_rbox(bm_g, (0.28, 0.34, 0.032), Matrix.Translation((0.0, 0.16, -0.015)),
                   bevel=0.006, mat_idx=idx["iron"] if tier >= 3 else idx["timber"])
        C.finalize_mesh(bm_g, "HopperGateMesh", mats_list, parent=hopper_gate, smooth=True)

        # Two visible spare snowballs stacked inside the open-cage hopper!
        sb_r_hop = 0.195 if tier == 1 else 0.210
        hopper_sb_low, _, _ = build_snowball_obj("HopperSnowballLow", sb_r_hop, 81, mats_list, idx,
                                                 n_spikes=4 if tier == 1 else 5,
                                                 spike_scale=0.92 if tier == 1 else 1.10,
                                                 hero=True, parent=tur_root)
        hopper_sb_high, _, _ = build_snowball_obj("HopperSnowballHigh", sb_r_hop * 0.94, 93, mats_list, idx,
                                                  n_spikes=3 if tier == 1 else 4,
                                                  spike_scale=0.90 if tier == 1 else 1.05,
                                                  hero=True, parent=tur_root)
        hopper_sb_low.location = hop_m @ Vector((0.0, 0.0, 0.16))
        hopper_sb_high.location = hop_m @ Vector((0.0, 0.0, 0.44))

    ob_car = C.finalize_mesh(bm_car, "MortarCarriageMesh", mats_list, parent=tur_root, smooth=True, sharp_deg=36.0)

    # --- 3. Pivoting Throwing Arm + Hollow Wicker Basket (exact Round 1 arm!) ---
    arm_pivot = bpy.data.objects.new("ArmPivot", None)
    bpy.context.scene.collection.objects.link(arm_pivot)
    arm_pivot.parent = tur_root
    arm_pivot.location = Vector((0.0, -0.01, REL_PIV_Z))

    bm_arm = bmesh.new()
    arm_rot = Matrix.Rotation(-math.radians(90.0 - 56.0), 4, 'X')

    C.add_rbox(bm_arm, (0.175, 0.21, 0.22), arm_rot @ Matrix.Translation((0.0, 0.0, -0.09)),
               bevel=0.016, mat_idx=idx["timber"])
    C.add_rbox(bm_arm, (0.12, 0.13, 0.24), arm_rot @ Matrix.Translation((0.0, 0.0, -0.28)),
               bevel=0.012, mat_idx=idx["timber"])
    C.add_rbox(bm_arm, (0.135, 0.145, ARM_LEN), arm_rot @ Matrix.Translation((0.0, 0.0, 0.04)),
               bevel=0.014, taper_x=0.92, taper_y=0.92, mat_idx=idx["timber"])

    if tier == 1:
        for dz in (0.48, 0.54):
            C.add_torus_ring(bm_arm, 0.088, 0.025, arm_rot @ Matrix.Translation((0.0, 0.0, dz)),
                             maj_segs=22, min_segs=10, twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])
        C.add_rivets(bm_arm, [
            (arm_rot @ Vector((0.0, 0.105, 0.03)), arm_rot @ Vector((0, 1, 0))),
            (arm_rot @ Vector((0.0, -0.105, 0.03)), arm_rot @ Vector((0, -1, 0))),
        ], r=0.020, mat_idx=idx["iron"])
    else:
        C.add_rbox(bm_arm, (0.195, 0.23, 0.23), arm_rot @ Matrix.Translation((0.0, 0.0, -0.095)),
                   bevel=0.015, mat_idx=idx["iron"])
        yoke_rivs = []
        for sgn in (-1.0, 1.0):
            yoke_rivs.append((arm_rot @ Vector((0.0, sgn * 0.118, 0.04)), arm_rot @ Vector((0, sgn, 0))))
            yoke_rivs.append((arm_rot @ Vector((0.0, sgn * 0.118, -0.04)), arm_rot @ Vector((0, sgn, 0))))
            yoke_rivs.append((arm_rot @ Vector((sgn * 0.10, 0.0, 0.04)), arm_rot @ Vector((sgn, 0, 0))))
        C.add_rivets(bm_arm, yoke_rivs, r=0.020, mat_idx=idx["steel"])

        C.add_rbox(bm_arm, (0.175, 0.185, 0.155), arm_rot @ Matrix.Translation((0.0, 0.0, 0.45)),
                   bevel=0.014, mat_idx=idx["iron"])
        collar_rivs = []
        for sgn in (-1.0, 1.0):
            collar_rivs.append((arm_rot @ Vector((sgn * 0.090, 0.0, 0.525)), arm_rot @ Vector((sgn, 0, 0))))
            collar_rivs.append((arm_rot @ Vector((0.0, sgn * 0.095, 0.525)), arm_rot @ Vector((0, sgn, 0))))
        C.add_rivets(bm_arm, collar_rivs, r=0.019, mat_idx=idx["steel"])

        for sy in (-1.0, 1.0):
            p0 = arm_rot @ Vector((0.0, sy * 0.08, 0.515))
            p1 = arm_rot @ Vector((0.0, sy * 0.19, 0.535))
            p2 = arm_rot @ Vector((0.0, sy * 0.28, 0.625))
            p3 = arm_rot @ Vector((0.0, sy * 0.25, 0.765))
            M.add_curved_tusk(bm_arm, p0, p1, p2, p3, 0.052, 0.009, idx["bone"])
            sm = arm_rot @ Matrix.Translation((0.0, sy * 0.11, 0.525)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
            C.add_cyl(bm_arm, 0.058, 0.045, sm, segs=16, bevel=0.006, mat_idx=idx["steel"])

    basket_base_pos = arm_rot @ Vector((0.0, 0.0, ARM_LEN + 0.01))
    basket_m = Matrix.Translation(basket_base_pos) @ Matrix.Rotation(-math.radians(16.0), 4, 'X')
    add_hollow_wicker_basket(bm_arm, basket_m, tier, idx)

    ob_arm = C.finalize_mesh(bm_arm, "MortarArmMesh", mats_list, parent=arm_pivot, smooth=True, sharp_deg=36.0)

    # Empty anchor marking exact resting center of loaded snowball inside the hollow basket!
    basket_seat = bpy.data.objects.new("BasketSeat", None)
    bpy.context.scene.collection.objects.link(basket_seat)
    basket_seat.parent = arm_pivot
    basket_seat.location = basket_m @ Vector((0.0, 0.0, 0.275))

    # Standalone hero projectile snowball (world-space animated so it flies smoothly out of basket!)
    sb_r = 0.270 if tier == 1 else 0.305
    sb_spikes = 4 if tier == 1 else 6
    sb_spike_sc = 0.98 if tier == 1 else 1.25
    hero_sb, hero_snow, hero_ice = build_snowball_obj("HeroSnowball", sb_r, 77, mats_list, idx,
                                                      n_spikes=sb_spikes, spike_scale=sb_spike_sc, hero=True)

    # Concept B frost condensation vortex & converging crystal motes inside the basket!
    vortex_root = None
    vortex_ring = None
    vortex_motes = []
    if concept == "b":
        vortex_root = bpy.data.objects.new("FrostVortex", None)
        bpy.context.scene.collection.objects.link(vortex_root)
        vortex_root.parent = basket_seat

        bm_v = bmesh.new()
        C.add_torus_ring(bm_v, 0.34, 0.068, Matrix(), maj_segs=28, min_segs=10,
                         twist_amp=0.25, twist_freq=8, mat_idx=idx["frost_vortex"])
        C.add_torus_ring(bm_v, 0.22, 0.052, Matrix.Translation((0, 0, 0.09)), maj_segs=24, min_segs=10,
                         twist_amp=0.22, twist_freq=6, mat_idx=idx["frost_vortex"])
        vortex_ring = C.finalize_mesh(bm_v, "FrostVortexRing", mats_list, parent=vortex_root, smooth=True)

        # 8 converging glowing ice-shard motes that spiral inward into the forming snowball!
        for k in range(8):
            bm_m = bmesh.new()
            C.add_crystal_spike(bm_m, 0.044, 0.135, Matrix.Translation((0, 0, -0.06)),
                                sides=5, mid_frac=0.5, mid_scale=0.8, seed=300 + k, mat_idx=idx["frost_glow"])
            ob_m = C.finalize_mesh(bm_m, f"FrostMote_{k}", mats_list, parent=vortex_root, smooth=False)
            vortex_motes.append(ob_m)

    rig = dict(
        tier=tier,
        concept=concept,
        base_root=base_root,
        tur_root=tur_root,
        arm_pivot=arm_pivot,
        basket_seat=basket_seat,
        hero_sb=hero_sb,
        hero_snow=hero_snow,
        hero_ice=hero_ice,
        crate_sb=crate_sb,
        crate_refill_sb=crate_refill_sb,
        crate_top_pos=crate_top_pos,
        flipper_pivot=flipper_pivot,
        vortex_root=vortex_root,
        vortex_ring=vortex_ring,
        vortex_motes=vortex_motes,
        hopper_gate=hopper_gate,
        hopper_sb_low=hopper_sb_low,
        hopper_sb_high=hopper_sb_high,
    )
    return rig


# ======================================================================================
# SHARED THROW + CONCEPT-SPECIFIC RELOAD ANIMATION EVALUATOR (60 FRAMES = 2.50s LOOP)
# ======================================================================================
def set_hide_tree(root_obj, hide):
    root_obj.hide_render = hide
    for ch in root_obj.children:
        ch.hide_render = hide


def evaluate_frame(rig, frame):
    """Pose the mortar rig at frame in [0..59] for concepts a / b / c / d."""
    c = rig["concept"]
    tur = rig["tur_root"]
    arm = rig["arm_pivot"]
    seat = rig["basket_seat"]
    hero_sb = rig["hero_sb"]
    hero_snow = rig["hero_snow"]
    hero_ice = rig["hero_ice"]
    crate_sb = rig["crate_sb"]
    crate_ref = rig["crate_refill_sb"]
    crate_pos = rig["crate_top_pos"]

    # Defaults
    heading_deg = HERO_HEADING
    arm_deg = 0.0
    set_hide_tree(hero_sb, False)
    hero_sb.scale = (1.0, 1.0, 1.0)
    hero_snow.scale = (1.0, 1.0, 1.0)
    hero_ice.scale = (1.0, 1.0, 1.0)
    set_hide_tree(crate_sb, False)
    crate_sb.location = crate_pos.copy()
    crate_sb.scale = (1.0, 1.0, 1.0)
    set_hide_tree(crate_ref, True)
    if rig["flipper_pivot"] is not None:
        rig["flipper_pivot"].rotation_euler = (0.0, 0.0, 0.0)
    if rig["vortex_root"] is not None:
        set_hide_tree(rig["vortex_root"], True)
    if rig["hopper_gate"] is not None:
        rig["hopper_gate"].rotation_euler = (0.0, 0.0, 0.0)
        set_hide_tree(rig["hopper_sb_low"], False)
        set_hide_tree(rig["hopper_sb_high"], False)

    # Precompute launch start point (world position of basket_seat at throw release f12, arm_deg = -16 deg)
    tur.rotation_euler = (0.0, 0.0, -math.radians(HERO_HEADING))
    arm.rotation_euler = (math.radians(-16.0), 0.0, 0.0)
    bpy.context.view_layer.update()
    launch_origin = seat.matrix_world.translation.copy()
    fwd_dir = C.bear(HERO_HEADING).normalized()

    # ==================================================================================
    # STEP 1 (f00..f07): LOADED & AIMED — subtle ready tension breath
    # ==================================================================================
    if frame <= 7:
        arm_deg = 1.5 * math.sin(math.pi * frame / 7.0)
        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        hero_sb.location = seat.matrix_world.translation.copy()
        hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        return

    # ==================================================================================
    # STEP 2 (f08..f17): THE THROW — anticipation cock -> whip forward -> snowball lobs!
    # ==================================================================================
    if 8 <= frame <= 17:
        if frame <= 10:
            u = ease_in_out((frame - 8) / 2.0)
            arm_deg = lerp(0.0, 22.0, u)
        elif frame <= 14:
            u = ease_out_cubic((frame - 10) / 4.0)
            arm_deg = lerp(22.0, -28.0, u)
        else:
            # Crisp recoil bounce off front crossbar
            u = (frame - 14) / 3.0
            arm_deg = lerp(-28.0, -14.0, ease_out_cubic(u))

        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()

        if frame <= 12:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        else:
            # Parabolic high-arc lob shooting up-right cleanly out of the basket!
            dt = (frame - 12) / 5.0   # 0.2 .. 1.0
            pos = launch_origin + fwd_dir * (1.25 * dt) + Vector((0.0, 0.0, 2.35 * dt - 0.55 * dt * dt))
            hero_sb.location = pos
            hero_sb.rotation_euler = (dt * 2.5, dt * 1.4, -math.radians(heading_deg))
            # Hide once flown past top of frame
            if frame >= 17:
                set_hide_tree(hero_sb, True)
        return

    # ==================================================================================
    # STEPS 3, 4, 5 (f18..f59): CONCEPT-SPECIFIC EMPTY LOOK + RELOAD + BACK TO LOADED!
    # ==================================================================================
    # Helper for Concept A (Crate Scoop)
    if c == "a":
        # Step 3 (f18..f23): Empty basket bounces & rests clearly empty at HERO_HEADING
        if frame <= 23:
            u = ease_in_out((frame - 18) / 5.0)
            arm_deg = lerp(-14.0, -4.0, u)
            set_hide_tree(hero_sb, True)
        # Step 4 (f24..f49): Turret swivels to crate (354 deg), arm dips down into crate (-48 deg),
        # scoops CrateTopSnowball cleanly into basket, lifts up & swivels back to 285 deg!
        elif frame <= 33:
            # Swivel toward side crate & dip empty arm down
            u = ease_in_out((frame - 24) / 9.0)
            heading_deg = lerp(HERO_HEADING, 354.0, u)
            arm_deg = lerp(-4.0, -48.0, ease_in_out(max(0.0, (u - 0.15) / 0.85)))
            set_hide_tree(hero_sb, True)
        elif frame <= 37:
            # Scoop pause & lift cleanly out of crate top snowball (f35 is Strip Step 4!)
            u = ease_in_out((frame - 33) / 4.0)
            heading_deg = 354.0
            arm_deg = lerp(-48.0, -38.0, u)
            # Transfer snowball from crate smoothly into basket!
            tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
            arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
            bpy.context.view_layer.update()
            seat_w = seat.matrix_world.translation.copy()
            set_hide_tree(crate_sb, True)
            set_hide_tree(hero_sb, False)
            hero_sb.location = lerp_vec(crate_pos + Vector((0, 0, 0.04)), seat_w, u)
            sc = lerp(0.70, 1.0, u)
            hero_sb.scale = (sc, sc, sc)
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
            # Replacement snowball peeks up inside crate
            set_hide_tree(crate_ref, False)
            crate_ref.location = lerp_vec(crate_pos + Vector((0, 0, -0.22)), crate_pos, u * 0.5)
            crate_ref.scale = (0.85, 0.85, 0.85)
            return
        elif frame <= 49:
            # Lift loaded arm back up & swivel turret smoothly back to HERO_HEADING!
            u = ease_in_out((frame - 37) / 12.0)
            heading_deg = lerp(354.0, HERO_HEADING, u)
            arm_deg = lerp(-38.0, 0.0, ease_out_cubic(min(1.0, u * 1.15)))
            set_hide_tree(crate_sb, True)
            set_hide_tree(crate_ref, False)
            crate_ref.location = lerp_vec(crate_pos + Vector((0, 0, -0.11)), crate_pos, min(1.0, u * 1.4))
            sc_r = lerp(0.85, 1.0, min(1.0, u * 1.4))
            crate_ref.scale = (sc_r, sc_r, sc_r)
        else:
            # Step 5 (f50..f59): Settled back on target, subtle mechanical bounce into f00
            u = (frame - 50) / 9.0
            arm_deg = 2.2 * math.sin(u * math.pi) * (1.0 - u)

        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        if not hero_sb.hide_render:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        return

    # Helper for Concept B (Flash-Freeze Condense in Bucket)
    if c == "b":
        # Step 3 (f18..f25): Arm settles smoothly back to aimed pose EMPTY (hollow cup visible!)
        if frame <= 25:
            u = ease_in_out((frame - 18) / 7.0)
            arm_deg = lerp(-14.0, 0.0, u)
            set_hide_tree(hero_sb, True)
        # Step 4 (f26..f49): Swirling frost mist & converging crystal motes condense & flash-freeze
        # a new snowball straight inside the empty hollow basket!
        elif frame <= 49:
            u = (frame - 26) / 23.0  # 0..1 over 0.96 s
            arm_deg = 1.6 * math.sin(u * math.pi * 2.0)  # subtle icy shudder while freezing
            tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
            arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
            bpy.context.view_layer.update()

            # Frost vortex swirls around the hollow cup (peaks f32..f43, vanishes by f49)
            vr = rig["vortex_root"]
            v_ring = rig["vortex_ring"]
            set_hide_tree(vr, False)
            v_env = math.sin(min(1.0, u * 1.05) * math.pi)
            v_ring.rotation_euler = (0.0, 0.0, u * 9.0)
            v_sc = (0.55 + 0.65 * v_env)
            v_ring.scale = (v_sc, v_sc, 0.6 + 0.5 * v_env)
            if v_env < 0.05:
                v_ring.hide_render = True

            # 8 crystal motes spiral inward into the basket center (f26..f44)
            for k, mote in enumerate(rig["vortex_motes"]):
                mu = max(0.0, min(1.0, (u - k * 0.03) / 0.65))
                if mu <= 0.01 or mu >= 0.99:
                    mote.hide_render = True
                else:
                    mote.hide_render = False
                    ang = k * (2.0 * math.pi / 8.0) + mu * 4.5
                    rad = lerp(0.52, 0.04, ease_in_cubic(mu))
                    zz = lerp(0.32, 0.0, mu)
                    mote.location = Vector((rad * math.cos(ang), rad * math.sin(ang), zz))
                    mote.rotation_euler = (mu * 3.0, 0.6, ang)
                    ms = math.sin(mu * math.pi) * 1.15
                    mote.scale = (ms, ms, ms)

            # Snowball core condenses from 0 -> full packed ball (f29..f44), then blue crystal
            # spikes burst crisply outward (f41..f48)!
            if frame < 29:
                set_hide_tree(hero_sb, True)
            else:
                set_hide_tree(hero_sb, False)
                hero_sb.location = seat.matrix_world.translation.copy()
                hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
                sn_u = ease_out_cubic(min(1.0, (frame - 29) / 15.0))
                hero_snow.scale = (sn_u, sn_u, sn_u)
                if frame < 39:
                    hero_ice.hide_render = True
                else:
                    hero_ice.hide_render = False
                    ic_u = ease_out_cubic(min(1.0, (frame - 39) / 8.0))
                    # Snappy pop overshoot on freeze-lock!
                    pop = ic_u + 0.14 * math.sin(ic_u * math.pi)
                    hero_ice.scale = (pop, pop, pop)
            return
        else:
            # Step 5 (f50..f59): Solid loaded snowball ready on aim
            u = (frame - 50) / 9.0
            arm_deg = 1.5 * math.sin(u * math.pi) * (1.0 - u)

        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        if not hero_sb.hide_render:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        return

    # Helper for Concept C (Side-Crate Spring Flipper Toss-Up Loader)
    if c == "c":
        # Turret STAYS AIMED ON TARGET (zero off-target turn!).
        # Step 3 (f18..f25): Arm lowers to an open upright catch pose (arm_deg = -22 deg, hollow
        # wicker cup clearly open to the sky!).
        catch_deg = -20.0
        if frame <= 25:
            u = ease_in_out((frame - 18) / 7.0)
            arm_deg = lerp(-14.0, catch_deg, u)
            set_hide_tree(hero_sb, True)
        # Step 4 (f26..f49): Crate's hinged wooden spring-flipper pops up & arcs a spare snowball
        # cleanly THROUGH THE AIR from the side crate into the open waiting basket (f26..f39,
        # peak mid-air arc at f33!), basket dips on heavy catch, then cranks back up to aim (f40..f49)!
        elif frame <= 39:
            u = (frame - 26) / 13.0   # 0..1
            # Spring-flipper kicks up sharply at f26..f30, then settles back down f31..f39
            if frame <= 30:
                fu = ease_out_cubic((frame - 26) / 4.0)
                flip_ang = 52.0 * fu
            else:
                fu = ease_in_out((frame - 30) / 9.0)
                flip_ang = 52.0 * (1.0 - fu)
            rig["flipper_pivot"].rotation_euler = (math.radians(-flip_ang * 0.6), math.radians(-flip_ang * 0.8), 0.0)

            # Basket catch recoil dip when snowball lands at f37..f39
            if frame >= 37:
                arm_deg = catch_deg - 7.5 * math.sin((frame - 37) / 2.0 * math.pi)
            else:
                arm_deg = catch_deg

            tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
            arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
            bpy.context.view_layer.update()
            seat_w = seat.matrix_world.translation.copy()

            # High readable parabolic toss arc from side crate directly into the open woven cup!
            arc_u = ease_in_out(min(1.0, (frame - 27) / 10.0)) if frame >= 27 else 0.0
            if frame < 27:
                set_hide_tree(hero_sb, True)
            else:
                set_hide_tree(crate_sb, True)
                set_hide_tree(hero_sb, False)
                apex = lerp_vec(crate_pos, seat_w, 0.44) + Vector((0.02, 0.14, 0.96))
                pos = quad_bezier(crate_pos + Vector((0, 0, 0.05)), apex, seat_w, arc_u)
                sc = lerp(0.72, 1.0, arc_u)
                hero_sb.location = pos
                hero_sb.scale = (sc, sc, sc)
                hero_sb.rotation_euler = (arc_u * 4.2, -arc_u * 2.8, -math.radians(heading_deg))

                # Replacement snowball rises cleanly inside crate
                set_hide_tree(crate_ref, False)
                crate_ref.location = lerp_vec(crate_pos + Vector((0, 0, -0.22)), crate_pos, min(1.0, arc_u * 1.1))
                sc_r = lerp(0.75, 1.0, min(1.0, arc_u * 1.1))
                crate_ref.scale = (sc_r, sc_r, sc_r)
            return
        elif frame <= 49:
            # Loaded arm rises smoothly from catch pose back to aimed ready pose!
            u = ease_in_out((frame - 39) / 10.0)
            arm_deg = lerp(catch_deg, 0.0, u)
            set_hide_tree(crate_sb, True)
            set_hide_tree(crate_ref, False)
            crate_ref.location = crate_pos.copy()
            crate_ref.scale = (1.0, 1.0, 1.0)
        else:
            u = (frame - 50) / 9.0
            arm_deg = 2.0 * math.sin(u * math.pi) * (1.0 - u)

        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        if not hero_sb.hide_render:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        return

    # Helper for Concept D (Rear Turret Hopper Drop-In)
    if c == "d":
        hop_m = Matrix.Translation((0.0, -0.47, REL_PIV_Z + 1.06)) @ Matrix.Rotation(math.radians(-18.0), 4, 'X')
        slot_low = hop_m @ Vector((0.0, 0.0, 0.16))
        slot_high = hop_m @ Vector((0.0, 0.0, 0.44))
        slot_above = hop_m @ Vector((0.0, 0.0, 0.72))

        rig["hopper_sb_low"].location = slot_low.copy()
        rig["hopper_sb_high"].location = slot_high.copy()
        rig["hopper_sb_low"].scale = (1.0, 1.0, 1.0)
        rig["hopper_sb_high"].scale = (1.0, 1.0, 1.0)

        # Park hollow empty basket DEAD-CENTER directly beneath hopper mouth (arm_deg = +46 deg!)
        park_deg = 46.0
        # Step 3 (f18..f25): Arm pulls sharply back (+46 deg) parking EMPTY hollow basket under hopper!
        if frame <= 25:
            u = ease_in_out((frame - 18) / 7.0)
            arm_deg = lerp(-14.0, park_deg, u)
            set_hide_tree(hero_sb, True)
        # Step 4 (f26..f49): Hopper gate snaps open, snowball drops straight down from above into
        # the empty basket (f27..f35), backup slides down in hopper, arm swings up to aim (f37..f49)!
        elif frame <= 37:
            u = (frame - 26) / 11.0
            if u < 0.72:
                g_open = ease_out_cubic(min(1.0, u / 0.25))
            else:
                g_open = 1.0 - ease_in_out((u - 0.72) / 0.28)
            rig["hopper_gate"].rotation_euler = (math.radians(-72.0 * g_open), 0.0, 0.0)

            if frame >= 34:
                arm_deg = park_deg + 7.0 * math.sin((frame - 34) / 3.0 * math.pi)
            else:
                arm_deg = park_deg

            tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
            arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
            bpy.context.view_layer.update()
            seat_w = seat.matrix_world.translation.copy()
            drop_start_w = tur.matrix_world @ slot_low

            if frame < 27:
                set_hide_tree(hero_sb, True)
            else:
                du = min(1.0, (frame - 27) / 8.0)
                set_hide_tree(rig["hopper_sb_low"], True)
                set_hide_tree(hero_sb, False)
                hero_sb.location = lerp_vec(drop_start_w, seat_w, ease_in_cubic(du))
                sc = lerp(0.78, 1.0, du)
                hero_sb.scale = (sc, sc, sc)
                hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))

                su = ease_in_out(max(0.0, (du - 0.25) / 0.75))
                rig["hopper_sb_high"].location = lerp_vec(slot_high, slot_low, su)
            return
        elif frame <= 49:
            u = ease_in_out((frame - 37) / 12.0)
            arm_deg = lerp(park_deg, 0.0, u)
            # Refill hopper top slot cleanly
            rig["hopper_sb_low"].location = slot_low.copy()
            rig["hopper_sb_high"].location = lerp_vec(slot_above, slot_high, min(1.0, u * 1.4))
            sc_h = lerp(0.2, 1.0, min(1.0, u * 1.4))
            rig["hopper_sb_high"].scale = (sc_h, sc_h, sc_h)
        else:
            u = (frame - 50) / 9.0
            arm_deg = 2.0 * math.sin(u * math.pi) * (1.0 - u)

        tur.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        if not hero_sb.hide_render:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
        return


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--concept", required=True, choices=["a", "b", "c", "d"])
    ap.add_argument("--tier", type=int, required=True, choices=[1, 3])
    ap.add_argument("--mode", default="anim", choices=["strip", "anim"])
    ap.add_argument("--samples", type=int, default=22)
    args = ap.parse_args(argv)

    rig = build_fire_cycle_mortar(args.tier, args.concept)
    C.setup_cycles_cuda(samples=args.samples)
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, CANVAS_W, CANVAS_H, GROUND_PX[0], GROUND_PX[1])

    out_dir = ROOT / "renders/mortar/fire-cycle" / args.concept / f"t{args.tier}-frames"
    out_dir.mkdir(parents=True, exist_ok=True)

    frames = STRIP_FRAMES[args.concept] if args.mode == "strip" else list(range(N_FRAMES))
    for f in frames:
        evaluate_frame(rig, f)
        C.render_to(out_dir / f"frame_{f:03d}.png")
    print(f"[fire-cycle] concept={args.concept} tier={args.tier} mode={args.mode} rendered {len(frames)} frames")


if __name__ == "__main__":
    main()
