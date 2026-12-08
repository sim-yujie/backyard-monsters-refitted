"""wall_3d.py — Rime Wall (Concept A "Glacier Blocks"): single 1-tile ice wall block
matching the real wall art (`walls/top.3d1..3d5@2x.webp`, 84x84 px @2x = 42x42 px @1x)
at the exact game camera (EL = 30.0 deg, bearing 45 deg, S2 = 75 px/BU).

Round 2:
  - True bold chiseled flat-shaded glacier crystal facets (no noisy Voronoi web, no fuzzy halo!).
  - Cycles `ShaderNodeBevel` edge-detection frost shader: lights up every sharp chiseled crystal
    edge with a crisp frosted-white ridge line, matching wall-a-run/corner/damaged.png while
    staying cleanly desaturated (34-54% saturation, deep glacial slate-blue shadows to pale frost)
    and holding crisp contrast on snow ground.
  - Exact 1-tile cube footprint: half-diagonal d = 40/75 = 0.5333 BU (side s = 0.7542 BU),
    height H = 0.6158 BU -> renders to 80x80 px content inside 84x84 px @2x (42x42 @1x).
  - States: intact, damaged (matching wall-a-damaged.png with sharp broken cliffs, fresh white
    rime frosting the broken ledges, and crisp regenerating crystal spires sprouting in cracks),
    damaged_heavy (heavily shattered with active rime & crystal regrowth).
"""
import argparse
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import common3d as C  # noqa: E402

# Exact 1-tile cube dimensions matching walls/top.3d1@2x.webp (80x81 px inside 84x84 @2x)
HALF_DIAG = 40.0 / C.S2                          # 0.53333 BU -> 80 px wide @2x
SIDE = HALF_DIAG * math.sqrt(2.0)                # 0.75425 BU tile pitch along X and Y
HALF_S = SIDE * 0.5                              # 0.37712 BU
WALL_H = 40.0 / (C.S2 * math.cos(math.radians(C.EL)))  # 0.61584 BU -> 80 px tall @2x

CANVAS_SINGLE = (220, 220)
GROUND_SINGLE = (110, 148)


# ======================================================================================
# RAZOR-CRISP CHISELED GLACIER ICE & RIME REGROWTH MATERIALS (34-54% SATURATION)
# ======================================================================================
def make_wall_materials():
    mats = {}

    def build_glacier_shader(name, dark_rgb, mid_rgb, light_rgb, top_rgb,
                             edge_frost=0.82, rime_on_broken=False):
        b = C.MatBuilder(name)
        vc = b.coords(scale=(1.8, 1.8, 1.8))
        nz_big = b.noise(vc, 2.2, detail=4.0, rough=0.55)
        nz_fine = b.noise(vc, 9.0, detail=6.0, rough=0.65)
        # Subtle sparse large-scale internal glacial fracture lines (NOT a tiny net!)
        vor = b.voronoi(vc, 1.65, feature='DISTANCE_TO_EDGE')

        geo = b.n("ShaderNodeNewGeometry")
        sep_pos = b.n("ShaderNodeSeparateXYZ")
        b.link(geo.outputs["Position"], sep_pos.inputs[0])
        z_fac = b.n("ShaderNodeMapRange", clamp=True)
        z_fac.inputs["From Min"].default_value = 0.0
        z_fac.inputs["From Max"].default_value = WALL_H
        b.link(sep_pos.outputs["Z"], z_fac.inputs["Value"])

        # Facet normal directional shading (flat facets catch crisp glacier variation!)
        sep_n = b.n("ShaderNodeSeparateXYZ")
        b.link(geo.outputs["True Normal"], sep_n.inputs[0])
        top_fac = b.n("ShaderNodeMapRange", clamp=True)
        top_fac.inputs["From Min"].default_value = 0.45
        top_fac.inputs["From Max"].default_value = 0.88
        b.link(sep_n.outputs["Z"], top_fac.inputs["Value"])

        # Directional facet contrast (gives each flat triangle a distinct glacial tone)
        dot_k = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
        dot_k.inputs[1].default_value = (0.58, -0.35, 0.74)
        b.link(geo.outputs["True Normal"], dot_k.inputs[0])
        f_map = b.n("ShaderNodeMapRange", clamp=True)
        f_map.inputs["From Min"].default_value = -0.65
        f_map.inputs["From Max"].default_value = 0.92
        b.link(dot_k.outputs["Value"], f_map.inputs["Value"])

        # Blend facet light + subtle internal depth noise
        tone_fac = b.n("ShaderNodeMath", operation='MULTIPLY_ADD')
        tone_fac.inputs[1].default_value = 0.72
        b.link(f_map.outputs["Result"], tone_fac.inputs[0])
        nz_part = b.math_mul(nz_big, 0.28)
        tone_sum = b.n("ShaderNodeMath", operation='ADD', use_clamp=True)
        b.link(tone_fac.outputs[0], tone_sum.inputs[0])
        b.link(nz_part, tone_sum.inputs[1])

        body_col = b.ramp(tone_sum.outputs[0], [
            (0.10, C.srgb(*dark_rgb)),
            (0.52, C.srgb(*mid_rgb)),
            (0.88, C.srgb(*light_rgb)),
        ])

        # Deeper chilled base at bottom 30% so block stands out cleanly on pale snow ground!
        base_depth = b.ramp(z_fac.outputs["Result"], [
            (0.00, (0.58, 0.64, 0.74, 1.0)),
            (0.35, (0.88, 0.91, 0.95, 1.0)),
            (1.00, (1.04, 1.05, 1.06, 1.0)),
        ])
        col = b.mix(body_col, base_depth, 1.0, 'MULTIPLY')

        # Brighter frosted ice sheen on upward-facing planes
        col = b.mix(col, C.srgb(*top_rgb), b.math_mul(top_fac.outputs["Result"], 0.42))

        # Sparse hairline internal ice cracks
        crack = b.ramp(vor, [(0.0, (0.70, 0.70, 0.70, 1)), (0.022, (0, 0, 0, 1))])
        col = b.mix(col, C.srgb(198, 224, 240), b.math_mul(crack, 0.40))

        # RAZOR-CRISP EDGE FROST via Cycles Bevel Normal vs True Normal!
        bev = b.n("ShaderNodeBevel", samples=8)
        bev.inputs["Radius"].default_value = 0.024
        dot_e = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
        b.link(bev.outputs["Normal"], dot_e.inputs[0])
        b.link(geo.outputs["True Normal"], dot_e.inputs[1])
        edge_raw = b.n("ShaderNodeMath", operation='SUBTRACT', use_clamp=True)
        edge_raw.inputs[0].default_value = 1.0
        b.link(dot_e.outputs["Value"], edge_raw.inputs[1])
        edge_mask = b.ramp(edge_raw.outputs[0], [
            (0.015, (0.0, 0.0, 0.0, 1.0)),
            (0.110, (1.0, 1.0, 1.0, 1.0)),
        ])
        col = b.mix(col, C.srgb(226, 238, 246), b.math_mul(edge_mask, edge_frost))

        # Optional heavy fresh white rime frosting on upward-facing broken ledges (damaged states!)
        if rime_on_broken:
            rime_up = b.n("ShaderNodeMapRange", clamp=True)
            rime_up.inputs["From Min"].default_value = 0.50
            rime_up.inputs["From Max"].default_value = 0.78
            b.link(sep_n.outputs["Z"], rime_up.inputs["Value"])
            # Modulate with crisp frost noise so rime looks freshly grown, not painted flat
            r_mod = b.n("ShaderNodeMath", operation='MULTIPLY', use_clamp=True)
            b.link(rime_up.outputs["Result"], r_mod.inputs[0])
            rn = b.ramp(nz_fine, [(0.25, (0.45, 0.45, 0.45, 1)), (0.68, (1.0, 1.0, 1.0, 1))])
            b.link(rn, r_mod.inputs[1])
            col = b.mix(col, C.srgb(228, 239, 248), b.math_mul(r_mod.outputs[0], 0.85))

        # Crevice AO darkening for dramatic depth inside notches and facet joints
        ao = b.n("ShaderNodeAmbientOcclusion", samples=12)
        ao.inputs["Distance"].default_value = 0.22
        ao_col = b.ramp(ao.outputs["AO"], [(0.0, (0.36, 0.44, 0.56, 1.0)), (1.0, (1.0, 1.0, 1.0, 1.0))])
        col = b.mix(col, ao_col, 1.0, 'MULTIPLY')

        b.link(col, b.bsdf.inputs["Base Color"])
        # Edge frost is rougher (powdery snow/rime), flat ice facets are glossy!
        rgh = b.n("ShaderNodeMapRange", clamp=True)
        rgh.inputs["From Min"].default_value = 0.0
        rgh.inputs["From Max"].default_value = 1.0
        rgh.inputs["To Min"].default_value = 0.14
        rgh.inputs["To Max"].default_value = 0.58
        b.link(edge_mask, rgh.inputs["Value"])
        b.link(rgh.outputs["Result"], b.bsdf.inputs["Roughness"])

        b.bsdf.inputs["IOR"].default_value = 1.31
        b.bsdf.inputs["Coat Weight"].default_value = 0.85
        b.bsdf.inputs["Coat Roughness"].default_value = 0.06
        b.bsdf.inputs["Subsurface Weight"].default_value = 0.18
        b.bsdf.inputs["Subsurface Scale"].default_value = 0.05
        b.bump(nz_fine, strength=0.06, dist=0.005)
        return b.m

    # 1. Outer Chiseled Glacier Ice (desaturated Modern 38-52% sat, crisp white bevel ridges)
    mats["glacier"] = build_glacier_shader(
        "MatGlacierWall",
        dark_rgb=(30, 66, 102),
        mid_rgb=(58, 108, 152),
        light_rgb=(102, 154, 192),
        top_rgb=(162, 198, 222),
        edge_frost=0.86,
        rime_on_broken=False,
    )

    # 2. Broken / Frosted Glacier Ledge (damaged outer & upper fractured cliffs with fresh rime)
    mats["glacier_broken"] = build_glacier_shader(
        "MatGlacierBroken",
        dark_rgb=(24, 56, 90),
        mid_rgb=(50, 96, 140),
        light_rgb=(92, 144, 184),
        top_rgb=(188, 212, 228),
        edge_frost=0.88,
        rime_on_broken=True,
    )

    # 3. Sculpted Icicles & Rime Crust (pale frosted crystal ice)
    b = C.MatBuilder("MatRimeIcicle")
    vc = b.coords(scale=(6.0, 6.0, 6.0))
    nz = b.noise(vc, 9.0, detail=6.0, rough=0.65)
    col = b.ramp(nz, [
        (0.20, C.srgb(164, 196, 220)),
        (0.55, C.srgb(208, 226, 240)),
        (0.88, C.srgb(234, 244, 252)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.14, ao_dark=0.58, edge_bright=0.12)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.28
    b.bsdf.inputs["Coat Weight"].default_value = 0.70
    b.bsdf.inputs["Coat Roughness"].default_value = 0.08
    b.bump(nz, strength=0.14, dist=0.008)
    mats["rime"] = b.m

    # 4. Fresh Regrowing Crystal Spires (crisp electric-pastel glacial regrowth tell in cracks!)
    b = C.MatBuilder("MatRegrowthCrystal")
    vc = b.coords(scale=(4.0, 4.0, 4.0))
    nz = b.noise(vc, 6.0, detail=5.0, rough=0.55)
    geo = b.n("ShaderNodeNewGeometry")
    bev = b.n("ShaderNodeBevel", samples=6)
    bev.inputs["Radius"].default_value = 0.014
    dot_e = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
    b.link(bev.outputs["Normal"], dot_e.inputs[0])
    b.link(geo.outputs["True Normal"], dot_e.inputs[1])
    edge_raw = b.n("ShaderNodeMath", operation='SUBTRACT', use_clamp=True)
    edge_raw.inputs[0].default_value = 1.0
    b.link(dot_e.outputs["Value"], edge_raw.inputs[1])
    edge_m = b.ramp(edge_raw.outputs[0], [(0.02, (0, 0, 0, 1)), (0.14, (1, 1, 1, 1))])

    col = b.ramp(nz, [
        (0.15, C.srgb(68, 146, 200)),
        (0.55, C.srgb(114, 184, 226)),
        (0.90, C.srgb(176, 220, 244)),
    ])
    col = b.mix(col, C.srgb(238, 248, 255), b.math_mul(edge_m, 0.85))
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.12
    b.bsdf.inputs["Coat Weight"].default_value = 0.90
    b.bsdf.inputs["Coat Roughness"].default_value = 0.04
    b.bsdf.inputs["Emission Color"].default_value = C.srgb(120, 194, 236)
    b.bsdf.inputs["Emission Strength"].default_value = 0.42
    mats["regrowth"] = b.m

    return mats


# ======================================================================================
# BOLD CHISELED GLACIER BLOCK GEOMETRY (STRICTLY WATERTIGHT, EXACT 1-TILE FOOTPRINT)
# ======================================================================================
def build_chiseled_block_bm(state="intact", seed=10, mat_outer=0, mat_broken=1):
    """Build a strictly watertight, BOLDLY chiseled low-poly glacier crystal cube.
    Uses a coarse 3x3x3 subdivided cube triangulated into bold flat crystal planes,
    keeping outer tile boundaries strictly inside [-HALF_S, +HALF_S]^2."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    # Coarse cuts=3 (4 cells per edge) -> BIG bold chiseled glacier crystal facets!
    cuts = 3 if state == "intact" else 4
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=cuts, use_grid_fill=True)

    for v in bm.verts:
        v.co.x *= SIDE
        v.co.y *= SIDE
        v.co.z = (v.co.z + 0.5) * WALL_H

    rng = random.Random(seed)
    off = Vector((seed * 2.13, seed * 5.71, seed * 3.37))

    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        nx = abs(x) / HALF_S   # 0..1
        ny = abs(y) / HALF_S   # 0..1
        nz = z / WALL_H        # 0..1
        p = Vector((x, y, z))

        # 1. Crisp beveled glacier crown on top (matching wall-a-run's chamfered gem top!)
        if state == "intact":
            if nz > 0.95:
                # Top plane: pull outer rim down slightly & lift inner diamond slightly -> gem-cut top!
                rim = max(nx, ny)
                if rim > 0.95:
                    # Outer top edge: chamfer inward slightly and drop a touch
                    x *= 0.96
                    y *= 0.96
                    z -= 0.025
                elif nx < 0.60 and ny < 0.60:
                    # Inner faceted crown table
                    z += 0.030 + noise.noise(p * 3.5 + off) * 0.018
                else:
                    # Mid shoulder bevel ring
                    z += 0.008 + noise.noise(p * 4.0 + off) * 0.015
            elif z > 0.02:
                # Side faces: bold angular crystal facet indentations (never pushing past HALF_S!)
                # Keep bottom perimeter (z==0) crisp & square so wall sits grounded on the tile
                n_val = noise.noise(p * 3.2 + off)
                if nx > 0.95 and ny < 0.95:
                    # Mid-face vertices on +-X walls: indent slightly for bold angular side facets
                    x -= math.copysign(0.018 + max(0.0, n_val) * 0.028, x)
                    z += rng.uniform(-0.022, 0.022)
                elif ny > 0.95 and nx < 0.95:
                    y -= math.copysign(0.018 + max(0.0, n_val) * 0.028, y)
                    z += rng.uniform(-0.022, 0.022)
                elif nx > 0.95 and ny > 0.95:
                    # Corner edge mid-verts: slight inward chisel
                    x *= 0.975
                    y *= 0.975

        elif state == "damaged":
            # Matches wall-a-damaged.png! Sharp jagged chiseled V-cleft blasted across
            # center and front-left edge, leaving tall jagged back-left and right cliffs!
            if nz > 0.12:
                # Primary crater centered slightly forward-center (x=+0.05, y=+0.02)
                dx = (x - 0.04) / HALF_S
                dy = (y - 0.02) / HALF_S
                # Diagonal cleft running along front-left (+X) through center to back-right (-X,+Y)
                cleft_d = abs(dx * 0.55 + dy * 0.84 - 0.05)
                center_d = math.hypot(dx * 0.92, dy * 0.92)

                # Keep back corner (-X, -Y) tall like wall-a-damaged.png!
                back_peak = max(0.0, (-x - y) / (2.0 * HALF_S) - 0.15)
                # Deep angular chunk removed in center & front-center notch
                cut = max(0.0, 1.0 - center_d / 0.88) * 0.68
                notch = max(0.0, 1.0 - cleft_d / 0.55) * max(0.0, (x + y) / (2 * HALF_S) + 0.30) * 0.34
                total_drop = max(0.0, cut + notch - back_peak * 0.55)

                if total_drop > 0.04:
                    z = max(WALL_H * 0.26, z - WALL_H * total_drop * (0.45 + 0.55 * nz))
                elif nz > 0.92:
                    # Slight jagged bevel on surviving shoulder peaks
                    z += (back_peak * 0.08) + rng.uniform(-0.025, 0.025)
                    x *= 0.965
                    y *= 0.965

                # Subtle side facet chiseling
                if nx > 0.95 and ny < 0.95 and z > 0.04:
                    x -= math.copysign(0.015 + abs(noise.noise(p * 3.5 + off)) * 0.025, x)
                if ny > 0.95 and nx < 0.95 and z > 0.04:
                    y -= math.copysign(0.015 + abs(noise.noise(p * 3.5 + off)) * 0.025, y)

        elif state == "damaged_heavy":
            # Heavily shattered half-height glacier stump with crisp jagged broken rim (no thin slivers)
            if nz > 0.14:
                dx = x / HALF_S
                dy = y / HALF_S
                dist_c = math.hypot(dx, dy)
                ang = math.atan2(dy, dx)
                jag = 0.11 * math.sin(3.0 * ang + 0.7) + 0.07 * math.cos(4.0 * ang - 0.5)
                rim_h = WALL_H * (0.50 + jag)
                core_cut = max(0.0, 1.0 - dist_c / 0.92) * WALL_H * 0.30
                z = min(z, max(WALL_H * 0.20, rim_h - core_cut))
                if nx > 0.95 and ny < 0.95:
                    x -= math.copysign(0.015, x)
                if ny > 0.95 and nx < 0.95:
                    y -= math.copysign(0.015, y)

        v.co = Vector((x, y, max(0.0, z)))

    # Triangulate non-bottom faces so every quadrilateral bends cleanly into razor-sharp crystal facets!
    non_bot = [f for f in bm.faces if f.calc_center_median().z > 0.01]
    bmesh.ops.triangulate(bm, faces=non_bot, quad_method='SHORT_EDGE')

    bm.normal_update()
    for f in bm.faces:
        c = f.calc_center_median()
        if state == "intact":
            f.material_index = mat_outer
        else:
            # Assign frosted broken-glacier material to top & interior crater planes
            if f.normal.z > 0.25 or (c.z > WALL_H * 0.22 and abs(c.x) < HALF_S * 0.88 and abs(c.y) < HALF_S * 0.88):
                f.material_index = mat_broken
            else:
                f.material_index = mat_outer

    return bm


def add_faceted_icicles(bm, state, mat_rime):
    """Watertight chiseled hanging icicles draped smoothly from just below the upper lip
    (bases tucked inside the glacier block so no flat cap pokes above the top edge!)."""
    if state == "intact":
        icicles = [
            # Front-left (+X) upper lip icicles (base tucked inside chamfer)
            (HALF_S - 0.032, -0.22, WALL_H - 0.065, 0.25, 0.034, 11),
            (HALF_S - 0.032, -0.14, WALL_H - 0.065, 0.16, 0.024, 12),
            (HALF_S - 0.032, 0.24, WALL_H - 0.065, 0.27, 0.038, 13),
            # Front-right (+Y) upper lip icicles
            (0.24, HALF_S - 0.032, WALL_H - 0.065, 0.24, 0.036, 14),
            (0.15, HALF_S - 0.032, WALL_H - 0.065, 0.15, 0.024, 15),
            (-0.20, HALF_S - 0.032, WALL_H - 0.065, 0.20, 0.030, 16),
        ]
    elif state == "damaged":
        icicles = [
            (HALF_S - 0.032, -0.24, WALL_H * 0.72, 0.24, 0.035, 21),
            (HALF_S - 0.032, -0.16, WALL_H * 0.70, 0.15, 0.024, 22),
            (HALF_S - 0.032, 0.22, WALL_H * 0.64, 0.26, 0.038, 23),
            (0.22, HALF_S - 0.032, WALL_H * 0.64, 0.22, 0.034, 24),
            (-0.22, HALF_S - 0.032, WALL_H * 0.68, 0.20, 0.030, 25),
        ]
    else:
        icicles = [
            (HALF_S - 0.032, -0.20, WALL_H * 0.38, 0.16, 0.028, 31),
            (0.20, HALF_S - 0.032, WALL_H * 0.36, 0.15, 0.026, 32),
        ]

    for ix, iy, iz, ln, rd, sd in icicles:
        mw = Matrix.Translation((ix, iy, iz + 0.015)) @ Matrix.Rotation(math.pi, 4, 'X')
        C.add_crystal_spike(bm, rd, ln + 0.015, mw, sides=5, mid_frac=0.30,
                            mid_scale=0.60, asym=0.14, seed=sd, mat_idx=mat_rime)


def add_regrowth_crystals(bm, state, mat_regrowth, mat_rime):
    """Sprout bold faceted regenerating crystal clusters straight out of the fracture cracks!
    (Zero floating pieces; every spire base embedded deeply into the fractured glacier core.)"""
    if state == "intact":
        return

    if state == "damaged":
        # Matches wall-a-damaged.png: two prominent fresh regrowth clusters rising boldly above
        # the broken front-middle ledge and upper-right fracture shoulder + inner crater shoots!
        crystals = [
            # Front-center ledge regrowth cluster (hero spire + flanking shoots clearly above rim!)
            ((0.15, 0.14, WALL_H * 0.44), 0.078, 0.42, (8, -6), 61),
            ((0.22, 0.05, WALL_H * 0.44), 0.048, 0.26, (16, 12), 62),
            ((0.06, 0.22, WALL_H * 0.44), 0.046, 0.24, (-14, 16), 63),
            # Upper-right broken shoulder regrowth cluster (bold tall crystal pair!)
            ((-0.14, 0.16, WALL_H * 0.52), 0.084, 0.46, (-8, -6), 64),
            ((-0.05, 0.22, WALL_H * 0.50), 0.052, 0.29, (-20, 10), 65),
            ((-0.22, 0.07, WALL_H * 0.52), 0.048, 0.26, (10, -18), 66),
            # Deep crater center shoots knitting the fracture back together
            ((-0.02, -0.02, WALL_H * 0.24), 0.064, 0.34, (6, 8), 67),
            ((0.06, -0.10, WALL_H * 0.26), 0.044, 0.24, (14, -12), 68),
        ]
        # Crisp angular rime-frost wedges wedged into the fracture seam floor
        rime_wedges = [
            ((0.05, 0.05, WALL_H * 0.22), 0.12, 0.11, (0, 0), 81),
            ((-0.12, 0.12, WALL_H * 0.38), 0.09, 0.09, (0, 0), 82),
        ]
        for pos, br, h, (rx_d, ry_d), sd in rime_wedges:
            mw = Matrix.Translation(pos) @ Matrix.Rotation(math.radians(rx_d), 4, 'X')
            C.add_crystal_spike(bm, br, h, mw, sides=6, mid_frac=0.45,
                                mid_scale=0.85, asym=0.22, seed=sd, mat_idx=mat_rime)

    elif state == "damaged_heavy":
        # Vigorous fresh crystal crown actively regenerating out of the shattered bowl!
        crystals = [
            ((0.00, 0.00, WALL_H * 0.16), 0.092, 0.46, (3, -5), 71),
            ((0.12, 0.09, WALL_H * 0.18), 0.064, 0.34, (16, 10), 72),
            ((-0.11, 0.11, WALL_H * 0.18), 0.068, 0.36, (-14, -10), 73),
            ((-0.09, -0.11, WALL_H * 0.20), 0.058, 0.30, (-12, 16), 74),
            ((0.11, -0.12, WALL_H * 0.18), 0.054, 0.28, (18, -14), 75),
            ((0.02, 0.19, WALL_H * 0.22), 0.048, 0.24, (-22, 6), 76),
            ((0.18, -0.02, WALL_H * 0.20), 0.046, 0.23, (12, 22), 77),
        ]

    for pos, br, h, (rx_d, ry_d), sd in crystals:
        mw = (Matrix.Translation(pos)
              @ Matrix.Rotation(math.radians(rx_d), 4, 'X')
              @ Matrix.Rotation(math.radians(ry_d), 4, 'Y'))
        C.add_crystal_spike(bm, br, h, mw, sides=6, mid_frac=0.48,
                            mid_scale=0.80, asym=0.14, seed=sd, mat_idx=mat_regrowth)


def build_wall_block(state="intact", seed=10, location=(0, 0, 0), rot_z_deg=0.0,
                     mats_list=None, idx=None, name=None):
    bm = build_chiseled_block_bm(state=state, seed=seed,
                                 mat_outer=idx["glacier"], mat_broken=idx["glacier_broken"])
    add_faceted_icicles(bm, state, idx["rime"])
    add_regrowth_crystals(bm, state, idx["regrowth"], idx["rime"])

    # Flat-shaded crystalline glacier facets (`smooth=False` makes every triangular ice facet razor-crisp!)
    ob = C.finalize_mesh(bm, name or f"RimeWall_{state}", mats_list, smooth=False)
    ob.location = Vector(location)
    ob.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    return ob


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", default="all",
                    choices=["all", "states", "row_corner", "turntable"])
    ap.add_argument("--samples", type=int, default=48)
    args = ap.parse_args(argv)

    out_models = ROOT / "models"
    out_renders = ROOT / "renders" / "wall"
    out_models.mkdir(parents=True, exist_ok=True)
    out_renders.mkdir(parents=True, exist_ok=True)

    order = ["glacier", "glacier_broken", "rime", "regrowth"]
    idx = {k: i for i, k in enumerate(order)}

    if args.mode in ("all", "states"):
        for state, fname in [
            ("intact", "wall-intact"),
            ("damaged", "wall-damaged"),
            ("damaged_heavy", "wall-damaged-heavy"),
        ]:
            C.reset_scene()
            mats = make_wall_materials()
            mats_list = [mats[k] for k in order]
            ob = build_wall_block(state=state, seed=10, mats_list=mats_list, idx=idx, name=f"RimeWall_{state}")

            C.setup_cycles_cuda(samples=args.samples)
            cam = C.setup_camera_and_lights(sun_energy=4.3, sky_energy=0.86, rim_energy=1.35)
            C.frame_game(cam, CANVAS_SINGLE[0], CANVAS_SINGLE[1], GROUND_SINGLE[0], GROUND_SINGLE[1])

            audit = C.audit_watertight([ob])
            audit["state"] = state
            audit["tile_side_bu"] = round(SIDE, 4)
            audit["wall_height_bu"] = round(WALL_H, 4)
            (out_models / f"{fname}.audit.json").write_text(json.dumps(audit, indent=2))
            print(f"[{fname}] WATERTIGHT={audit['watertight']} verts={audit['verts']} faces={audit['faces']} "
                  f"nm={audit['non_manifold_edges']} bd={audit['boundary_edges']} loose={audit['loose_verts']}")

            C.save_blend(out_models / f"{fname}.blend")
            C.export_glb([ob], out_models / f"{fname}.glb")
            C.render_to(out_renders / f"{fname}-4x.png")

    if args.mode in ("all", "row_corner"):
        # Straight 3-block run along exact 1-tile grid (-X to +X -> screen up-right to down-left)
        C.reset_scene()
        mats = make_wall_materials()
        mats_list = [mats[k] for k in order]
        for k, (px, py, rot, sd) in enumerate([
            (-SIDE, 0.0, 0.0, 10),
            (0.0, 0.0, 0.0, 14),
            (SIDE, 0.0, 0.0, 18),
        ]):
            build_wall_block(state="intact", seed=sd, location=(px, py, 0.0), rot_z_deg=rot,
                             mats_list=mats_list, idx=idx, name=f"RunBlock_{k}")
        C.setup_cycles_cuda(samples=args.samples)
        cam = C.setup_camera_and_lights(sun_energy=4.3, sky_energy=0.86, rim_energy=1.35)
        C.frame_game(cam, 460, 420, 230, 260)
        C.render_to(out_renders / "wall-run-check-4x.png")

        # 3-block L-corner on exact 1-tile grid
        C.reset_scene()
        mats = make_wall_materials()
        mats_list = [mats[k] for k in order]
        for k, (px, py, rot, sd) in enumerate([
            (0.0, 0.0, 0.0, 10),
            (SIDE, 0.0, 0.0, 14),
            (0.0, SIDE, 0.0, 18),
        ]):
            build_wall_block(state="intact", seed=sd, location=(px, py, 0.0), rot_z_deg=rot,
                             mats_list=mats_list, idx=idx, name=f"CornerBlock_{k}")
        C.setup_cycles_cuda(samples=args.samples)
        cam = C.setup_camera_and_lights(sun_energy=4.3, sky_energy=0.86, rim_energy=1.35)
        C.frame_game(cam, 460, 400, 230, 195)
        C.render_to(out_renders / "wall-corner-check-4x.png")

    if args.mode == "turntable":
        C.reset_scene()
        mats = make_wall_materials()
        mats_list = [mats[k] for k in order]
        build_wall_block(state="damaged", seed=10, mats_list=mats_list, idx=idx, name="RimeWall_damaged")
        C.setup_cycles_cuda(samples=max(24, args.samples // 2))
        cam = C.setup_camera_and_lights(sun_energy=4.3, sky_energy=0.86, rim_energy=1.35)
        tdir = out_renders / "turntable"
        tdir.mkdir(parents=True, exist_ok=True)
        n_frames = 48
        for i in range(n_frames):
            ang = 360.0 * i / n_frames
            C.set_turntable_camera(cam, ang, target=(0.0, 0.0, WALL_H * 0.52), ortho_scale=1.65, res=512)
            C.render_to(tdir / f"frame_{i:03d}.png")


if __name__ == "__main__":
    main()
