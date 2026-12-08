"""build_hush.py : Hush Totem (Concept C "Hollow Effigy"), tiers 1/2/3.

Usage:
  blender -b --factory-startup -P build_hush.py -- <tier 1|2|3> [still|export|turntable|idle] [--samples 64]

Fixes vs concept (picked-fixes.md):
  - Rebuilt as a true deep 3D structure rendered at the exact 30-deg tower camera (not flat front view).
  - Red-and-white striped banners removed; replaced with weathered dark Frostmaw hide trim.
  - Tier 3 snowflake symbols replaced with angular glowing dark-violet frost runes.
  - Tier 3 spiked iron halo solidly bolted to the rear timber spine & crossbeam (nothing floating).
  - Void crystal enlarged, brightly edged in dark violet/lavender for 1x readability, and physically
    seated in a carved socket pedestal inside the hollow chest cavity (nothing floating).
  - Dark violet curse color is strictly unique to Hush Totem.
  - Strict tier inheritance: t1 base -> t2 adds iron cuffs, clamps, chest straps, base band & icicles ->
    t3 adds bolted spiked iron halo, spiked beam end-caps, and violet-rune iron chest & base shields.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT_DIR = HERE.parent
sys.path.insert(0, str(HERE))
import frost_common as F  # noqa: E402


def _add_violet_frost_rune(bm, center, normal, tang, scale=0.11, mat_idx=0):
    """Angular Nordic-style dark-violet curse/frost rune (NOT a snowflake!)."""
    up = Vector((0, 0, 1))
    def p(u, v):
        return center + tang * (u * scale) + up * (v * scale)
    # Sharp vertical bind-stave with asymmetric angular curse barbs & split diamond core
    strokes = [
        ((0.0, -1.15), (0.0, 1.15)),      # central vertical stave
        ((0.0, 0.90),  (-0.55, 0.50)),    # upper-left barb
        ((0.0, 0.90),  (0.55, 0.50)),     # upper-right barb
        ((-0.55, 0.50), (0.0, 0.10)),     # upper diamond left
        ((0.55, 0.50),  (0.0, 0.10)),     # upper diamond right
        ((0.0, -0.15), (-0.60, -0.58)),   # lower-left curse hook
        ((0.0, -0.15), (0.60, -0.58)),    # lower-right curse hook
        ((-0.60, -0.58), (-0.30, -0.95)), # lower-left barb tip
        ((0.60, -0.58),  (0.30, -0.95)),  # lower-right barb tip
    ]
    for (u0, v0), (u1, v1) in strokes:
        F.add_rune_stroke(bm, p(u0, v0), p(u1, v1), normal, width=0.020, depth=0.026, mat_idx=mat_idx)


def _add_gnarled_branch(bm, start, dir_vec, length, r0, mat_idx, seed=0):
    """Curved gnarled dead winter branch with forked twigs (closed manifold)."""
    rng = random.Random(seed)
    d = Vector(dir_vec).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-4:
        side = Vector((1, 0, 0))
    else:
        side.normalize()
    up = side.cross(d).normalized()
    p0 = Vector(start)
    p1 = p0 + d * (length * 0.35) + side * rng.uniform(-0.04, 0.04) + up * rng.uniform(-0.04, 0.03)
    p2 = p0 + d * (length * 0.72) + side * rng.uniform(-0.07, 0.07) - Vector((0, 0, length * 0.18))
    p3 = p0 + d * length + side * rng.uniform(-0.08, 0.08) - Vector((0, 0, length * 0.34))
    pts = F.bezier(p0, p1, p2, p3, n=8)
    rads = [max(r0 * (1.0 - 0.85 * t), 0.008) for t in (i / 7.0 for i in range(8))]
    F.add_tube_closed(bm, pts, rads, sides=7, mat_idx=mat_idx)
    # Forked side twig
    twig_root = pts[4]
    twig_dir = (d * 0.55 + side * rng.choice([-0.65, 0.65]) - Vector((0, 0, 0.55))).normalized()
    t_pts = [twig_root, twig_root + twig_dir * (length * 0.28), twig_root + twig_dir * (length * 0.52) - Vector((0, 0, 0.08))]
    F.add_tube_closed(bm, t_pts, [r0 * 0.55, r0 * 0.34, 0.008], sides=6, mat_idx=mat_idx)


def build_hush(tier):
    F.clear_scene()
    M = F.make_materials()
    mat_list = [
        M["timber"],       # 0
        M["timber_h"],     # 1
        M["dark_wood"],    # 2
        M["rope"],         # 3
        M["bone"],         # 4
        M["fur_dark"],     # 5
        M["dark_hide"],    # 6
        M["iron"],         # 7
        M["steel_rivet"],  # 8
        M["void_crystal"], # 9
        M["violet_rune"],  # 10
        M["dark_ice"],     # 11
        M["void_shadow"],  # 12
    ]

    root = F.make_empty(f"hush_t{tier}")

    # Effigy faces bearing 45 deg directly toward viewer!
    # Local basis: fwd = bear(45), right = bear(315) (screen-right), up = (0,0,1)
    fwd = F.bear(45.0, 1.0, 0.0).normalized()
    right = F.bear(315.0, 1.0, 0.0).normalized()
    up = Vector((0, 0, 1))
    # Matrix converting local (x=right, y=fwd, z=up) to world coordinates!
    M_EFF = Matrix((right, fwd, up)).transposed().to_4x4()

    def wpt(x, y, z):
        return M_EFF @ Vector((x, y, z))

    def wmat(x, y, z, rx=0.0, ry=0.0, rz=0.0):
        return (Matrix.Translation(wpt(x, y, z))
                @ M_EFF
                @ Matrix.Rotation(math.radians(rz), 4, 'Z')
                @ Matrix.Rotation(math.radians(ry), 4, 'Y')
                @ Matrix.Rotation(math.radians(rx), 4, 'X'))

    # ------------------------------------------------------------------
    # TIER 1 BASE (shared identically across t1, t2, t3 — zero shift!)
    # ------------------------------------------------------------------
    bm_base = bmesh.new()

    # 1. Grounded 3D Timber Base Plinth (solid central dark timber column + 4 corner splayed log bundles)
    # Fits cleanly inside a compact square tower footprint (half-diagonal <= 0.78 -> ~118 px @2x at ground)
    F.add_rbox(bm_base, (0.78, 0.68, 0.48), wmat(0.0, -0.02, 0.0), bevel=0.05, segs=2, taper_x=0.88, taper_y=0.88, mat_idx=2)

    # 4 splayed clusters of rough-hewn timber foot-logs (front-left, front-right, back-left, back-right)
    foot_clusters = [
        (-0.42,  0.26, -0.30,  0.18),  # front-left bundle
        ( 0.42,  0.26,  0.30,  0.18),  # front-right bundle
        (-0.38, -0.30, -0.28, -0.20),  # back-left bundle
        ( 0.38, -0.30,  0.28, -0.20),  # back-right bundle
    ]
    for ci, (bx, by, tx, ty) in enumerate(foot_clusters):
        for lj, (ox, oy) in enumerate(((-0.07, 0.0), (0.07, 0.0), (0.0, 0.06 if by > 0 else -0.06))):
            p0 = wpt(bx + ox, by + oy, -0.01)
            p1 = wpt(tx + ox * 0.7, ty + oy * 0.7, 0.56)
            ax = (p1 - p0).normalized()
            q = Vector((0, 0, 1)).rotation_difference(ax)
            F.add_rbox(bm_base, (0.125, 0.125, (p1 - p0).length),
                       Matrix.Translation(p0) @ q.to_matrix().to_4x4(),
                       bevel=0.022, segs=2, taper_x=0.88, taper_y=0.88, mat_idx=0, rough=0.010, seed=10 + ci * 4 + lj)
        # Rope bindings wrapping each leg bundle near z=0.22
        pc = wpt((bx + tx) * 0.52, (by + ty) * 0.52, 0.22)
        ax = (wpt(tx, ty, 0.56) - wpt(bx, by, 0.0)).normalized()
        q = Vector((0, 0, 1)).rotation_difference(ax)
        for rz_o in (-0.032, 0.032):
            F.add_torus_closed(bm_base, 0.155, 0.030, major_segs=20, minor_segs=8,
                               mat_world=Matrix.Translation(pc + ax * rz_o) @ q.to_matrix().to_4x4(),
                               mat_idx=3, strands=2)

    # 2. Rear Timber Spine Post (heavy central totem pole supporting crossbeam, back shell, head & t3 halo!)
    F.add_rbox(bm_base, (0.36, 0.28, 1.82), wmat(0.0, -0.26, 0.04),
               bevel=0.035, segs=2, taper_x=0.86, taper_y=0.88, mat_idx=2, rough=0.012, seed=25)

    # 3. 3D Hollow Wooden Rib-Frame Torso (thick curved oval wooden arch opening toward viewer + solid concave dark back)
    # Build the oval timber rib-ring in local (x, y, z) centered at (0, 0.06, 0.94), rx=0.41, rz=0.52
    n_arch = 24
    arch_pts = []
    for i in range(n_arch + 1):
        a = 2.0 * math.pi * i / n_arch
        arch_pts.append(wpt(0.41 * math.cos(a), 0.12 + 0.06 * math.cos(a * 2.0), 0.94 + 0.50 * math.sin(a)))
    # Sweep thick wooden rib frame along closed oval loop
    sub_arch = bmesh.new()
    arch_rings = []
    for i in range(n_arch):
        p = arch_pts[i]
        t = (arch_pts[(i + 1) % n_arch] - arch_pts[(i - 1) % n_arch]).normalized()
        rad_out = (p - wpt(0.0, 0.12, 0.94))
        rad_out = (rad_out - fwd * rad_out.dot(fwd)).normalized()
        # Oval beam cross-section: deeper front-to-back (fwd) so the hollow chamber has dramatic 3D depth!
        ring = []
        for j in range(10):
            b = 2.0 * math.pi * j / 10
            ring.append(sub_arch.verts.new(p + rad_out * (0.095 * math.cos(b)) + fwd * (0.155 * math.sin(b))))
        arch_rings.append(ring)
    for i in range(n_arch):
        ra, rb = arch_rings[i], arch_rings[(i + 1) % n_arch]
        for j in range(10):
            jn = (j + 1) % 10
            sub_arch.faces.new((ra[j], ra[jn], rb[jn], rb[j]))
    F.add_sub(bm_base, sub_arch, None, 0)

    # Deep concave shadowed back-shell closing the rear of the hollow rib chamber (solid 3D back for turntable!)
    back_rings = []
    for z, rx, y_off in ((0.44, 0.44, -0.08), (0.68, 0.48, -0.14), (0.98, 0.49, -0.16), (1.28, 0.44, -0.14), (1.48, 0.34, -0.10)):
        ring = []
        # D-shaped horseshoe shell wrapping the back half (from left to back to right)
        for k in range(14):
            ang = math.pi * k / 13.0  # 0=right, pi/2=back, pi=left
            x_v = rx * math.cos(ang)
            y_v = y_off - 0.24 * math.sin(ang)
            ring.append(wpt(x_v, y_v, z))
        # Close back through inner shadowed back wall (creating a real thick solid shell!)
        for k in range(13, -1, -1):
            ang = math.pi * k / 13.0
            x_v = (rx - 0.11) * math.cos(ang)
            y_v = y_off + 0.05 - 0.18 * math.sin(ang)
            ring.append(wpt(x_v, y_v, z))
        back_rings.append(ring)
    F.add_loft(bm_base, back_rings, mat_idx=2)

    # Dark shadowed inner recess liner inside the hollow cavity so the glowing void crystal pops wildly!
    F.add_rbox(bm_base, (0.62, 0.14, 0.88), wmat(0.0, -0.16, 0.48), bevel=0.04, segs=2, taper_x=0.85, mat_idx=12)

    # Curved floor cup ledge at bottom of hollow chest (z=0.45..0.55) holding the void crystal pedestal
    F.add_rbox(bm_base, (0.58, 0.42, 0.14), wmat(0.0, 0.02, 0.42), bevel=0.03, segs=2, mat_idx=0)
    # Dark carved iron/wood socket cup directly anchoring the bottom tip of the void crystal (NOTHING FLOATS!)
    F.add_rbox(bm_base, (0.18, 0.18, 0.12), wmat(0.0, 0.08, 0.50), bevel=0.022, segs=2, taper_x=0.70, taper_y=0.70, mat_idx=2)

    # Rope lashings gripping the left & right wooden ribs at mid-chest (z=0.92)
    for sgn in (-1.0, 1.0):
        for dz in (-0.038, 0.038):
            mw_r = wmat(sgn * 0.41, 0.10, 0.94 + dz, ry=sgn * 6.0) @ Matrix.Diagonal((0.92, 1.38, 1.0, 1.0))
            F.add_torus_closed(bm_base, 0.115, 0.028, major_segs=20, minor_segs=8, mat_world=mw_r, mat_idx=3, strands=2)

    # 4. Weathered Dark Frostmaw Tattered Hide Apron (REPLACES red-and-white striped banner — ragged dark hide strips!)
    for xi, (ux, len_t) in enumerate(((-0.15, 0.34), (-0.05, 0.42), (0.05, 0.40), (0.15, 0.32))):
        dr = fwd * 0.18 - up * 0.98
        F.add_fur_tuft(bm_base, wpt(ux, 0.25, 0.52), dr, length=len_t, width=0.14, thickness=0.065, mat_idx=6, droop=0.05)

    # 5. Horizontal Rough-Hewn Timber Crossbeam (trimmed compactly to 1.74 units -> ~74 px @1x T1/T2, ~84 px @1x T3!)
    F.add_rbox(bm_base, (1.74, 0.24, 0.25), wmat(0.0, -0.14, 1.30),
               bevel=0.028, segs=2, mat_idx=1, rough=0.014, seed=55)
    F.add_rbox(bm_base, (1.64, 0.18, 0.13), wmat(0.0, -0.16, 1.48),
               bevel=0.022, segs=2, mat_idx=1, rough=0.012, seed=56)

    # Rope lashings & gnarled hanging winter branches bundled beneath both crossbeam arms
    for sgn in (-1.0, 1.0):
        for rx_off in (0.58, 0.71):
            mw_br = (Matrix.Translation(wpt(sgn * rx_off, -0.14, 1.42))
                     @ M_EFF
                     @ Matrix.Rotation(math.radians(90), 4, 'Y')
                     @ Matrix.Diagonal((1.05, 1.0, 1.15, 1.0)))
            F.add_torus_closed(bm_base, 0.165, 0.032, major_segs=20, minor_segs=8, mat_world=mw_br, mat_idx=3, strands=2)
        for bi in range(3):
            bx = sgn * (0.60 + bi * 0.095)
            b_start = wpt(bx, -0.12 + (bi - 1) * 0.04, 1.34)
            b_dir = right * (sgn * (0.24 + bi * 0.12)) + fwd * ((bi - 1) * 0.15) - up * 0.88
            _add_gnarled_branch(bm_base, b_start, b_dir, length=0.42 - bi * 0.05, r0=0.036, mat_idx=2, seed=70 + bi + (0 if sgn > 0 else 10))
        st_start = wpt(sgn * 0.64, -0.14, 1.48)
        st_dir = right * (sgn * 0.65) + up * 0.75
        _add_gnarled_branch(bm_base, st_start, st_dir, length=0.24, r0=0.028, mat_idx=2, seed=90 + (0 if sgn > 0 else 5))

    # 6. Layered Sculpted Dark Plum-Brown Feather/Fur Cloak, Shoulder Mantle & Hood (mat_idx=5)
    # Side cloak cascading along both left and right outer flanks of the rib-frame (z=0.38..1.35)
    for sgn in (-1.0, 1.0):
        for row_i, (z_r, x_r, y_r, flen) in enumerate([
            (1.30, 0.44,  0.02, 0.42),
            (1.06, 0.48,  0.00, 0.44),
            (0.80, 0.50, -0.02, 0.42),
            (0.56, 0.48, -0.04, 0.36),
        ]):
            for fi in range(4):
                yo = y_r + (fi - 1.5) * 0.12
                xo = x_r - abs(fi - 1.5) * 0.04
                dr = right * (sgn * (0.58 + 0.12 * (fi % 2))) + fwd * ((fi - 1.5) * 0.18) - up * 0.82
                F.add_fur_tuft(bm_base, wpt(sgn * xo, yo, z_r), dr,
                               length=flen, width=0.17, thickness=0.11, mat_idx=5, droop=0.24)
        # Rear cloak cascade (so turntable back looks lush and shaggy!)
        for rz in (1.28, 0.98, 0.68):
            for rx_k in (-0.28, -0.10, 0.10, 0.28):
                dr = -fwd * 0.55 + right * (rx_k * 0.6) - up * 0.85
                F.add_fur_tuft(bm_base, wpt(rx_k, -0.34, rz), dr,
                               length=0.40, width=0.19, thickness=0.12, mat_idx=5, droop=0.22)

    # Thick shoulder collar ruff right below the skull mask (z=1.42..1.66)
    for k in range(18):
        ang = 2.0 * math.pi * k / 18.0
        # Angle 0 = front (fwd), pi/2 = right
        dir_xy = fwd * math.cos(ang) + right * math.sin(ang)
        root_p = wpt(0.0, -0.04, 1.58) + dir_xy * 0.22
        dr = dir_xy * 0.78 - up * 0.68
        F.add_fur_tuft(bm_base, root_p, dr, length=0.36 + 0.05 * (k % 2), width=0.16, thickness=0.11, mat_idx=5, droop=0.24)

    # Sculpted sweeping feathered hood crowning the head (layered backward-sweeping plumes, NOT hedgehog spikes!)
    F.add_rbox(bm_base, (0.44, 0.42, 0.50), wmat(0.0, -0.08, 1.54), bevel=0.11, segs=2, taper_x=0.76, taper_y=0.76, mat_idx=5)
    for k in range(11):
        ang = math.radians(-85 + k * (170.0 / 10.0))
        dir_c = right * (math.sin(ang) * 0.62) + up * (math.cos(ang) * 0.72) - fwd * 0.52
        p_h = wpt(0.0, -0.04, 1.88) + (right * math.sin(ang) + up * math.cos(ang)) * 0.14
        F.add_fur_tuft(bm_base, p_h, dir_c, length=0.26 + 0.04 * (k % 2), width=0.18, thickness=0.12, mat_idx=5, droop=0.12)

    # 7. Menacing Angular Carved Bone Effigy Mask (sharper pointed beak-chin & dramatic brow notch!)
    mask_rings = [
        [wpt(0.0,   0.19, 1.46), wpt( 0.035, 0.14, 1.52), wpt( 0.03, 0.05, 1.52), wpt(-0.03, 0.05, 1.52), wpt(-0.035, 0.14, 1.52)],
        [wpt(0.0,   0.26, 1.71), wpt( 0.145, 0.17, 1.72), wpt( 0.12, 0.03, 1.72), wpt(-0.12, 0.03, 1.72), wpt(-0.145, 0.17, 1.72)],
        [wpt(0.0,   0.27, 1.89), wpt( 0.175, 0.17, 1.90), wpt( 0.14, 0.02, 1.90), wpt(-0.14, 0.02, 1.90), wpt(-0.175, 0.17, 1.90)],
        [wpt(0.0,   0.18, 2.02), wpt( 0.115, 0.14, 2.04), wpt( 0.09, 0.03, 2.00), wpt(-0.09, 0.03, 2.00), wpt(-0.115, 0.14, 2.04)],
    ]
    F.add_loft(bm_base, mask_rings, mat_idx=4)
    F.add_rbox(bm_base, (0.048, 0.08, 0.38), wmat(0.0, 0.22, 1.60, rx=-7), bevel=0.010, segs=1, taper_x=0.60, mat_idx=4)
    for sgn in (-1.0, 1.0):
        F.add_rbox(bm_base, (0.082, 0.060, 0.125), wmat(sgn * 0.084, 0.215, 1.75, ry=sgn * 18, rz=sgn * -20),
                   bevel=0.010, segs=1, taper_x=0.72, mat_idx=12)

    # 8. Sweeping Curved Bull/Ram Horns emerging from the sides of the hooded head (z=1.78..2.22)
    for sgn in (-1.0, 1.0):
        h_p0 = wpt(sgn * 0.16, -0.02, 1.82)
        h_p1 = wpt(sgn * 0.44,  0.02, 1.84)
        h_p2 = wpt(sgn * 0.56,  0.06, 2.04)
        h_p3 = wpt(sgn * 0.36,  0.10, 2.24)
        h_pts = F.bezier(h_p0, h_p1, h_p2, h_p3, n=16)
        h_rads = [0.105 * ((1.0 - t) ** 0.72) + 0.006 for t in (i / 15.0 for i in range(16))]
        F.add_tube_closed(bm_base, h_pts, h_rads, sides=14, flat=0.92, mat_idx=4)
        # Wooden/leather horn base cuff collar (shared in t1; upgraded with iron band in t2!)
        h_tan = (h_pts[2] - h_pts[0]).normalized()
        q_h = Vector((0, 0, 1)).rotation_difference(h_tan)
        F.add_torus_closed(bm_base, 0.106, 0.026, major_segs=18, minor_segs=7,
                           mat_world=Matrix.Translation(h_pts[2]) @ q_h.to_matrix().to_4x4(),
                           mat_idx=2, strands=1)

    F.finish_mesh("hush_base", bm_base, mat_list, parent=root, smooth=True, sharp_deg=42.0)

    # ------------------------------------------------------------------
    # ENLARGED ATTACHED DARK-VIOLET VOID CRYSTAL (ONLY violet in set!)
    # ------------------------------------------------------------------
    bm_void = bmesh.new()
    vc_scale = {1: 1.0, 2: 1.08, 3: 1.15}[tier]
    # Physically seated at its lower tip directly inside the iron socket cup at (0, 0.08, 0.62) -> NOTHING FLOATS!
    vc_h = 0.68 * vc_scale
    vc_r = 0.21 * vc_scale
    vc_center_z = 0.58 + vc_h * 0.48
    mw_vc = wmat(0.0, 0.08, vc_center_z, rz=18.0)
    F.add_crystal(bm_void, height=vc_h, radius=vc_r, sides=6, mat_world=mw_vc,
                  mat_idx=9, seed=801, asym=0.06, double_tip=True)
    # 2 small sharp obsidian-violet crystal shards fused directly to its lower flank inside the socket
    for sgn, ang_y in ((-1.0, -24.0), (1.0, 24.0)):
        mw_s = wmat(sgn * 0.09, 0.08, 0.62, ry=ang_y)
        F.add_crystal(bm_void, height=0.28 * vc_scale, radius=0.072 * vc_scale, sides=5, tip_frac=0.45, taper=0.78,
                      mat_world=mw_s, mat_idx=9, seed=810 + int(sgn + 2))
    F.finish_mesh("hush_void_crystal", bm_void, mat_list, parent=root, smooth=False, sharp_deg=22.0)

    # ------------------------------------------------------------------
    # TIER 2 UPGRADES (kept identically in Tier 3!)
    # ------------------------------------------------------------------
    if tier >= 2:
        bm_t2 = bmesh.new()

        # 1. Forged Riveted Iron Horn Cuffs bolted around both horns!
        for sgn in (-1.0, 1.0):
            h_p0 = wpt(sgn * 0.16, -0.02, 1.82)
            h_p1 = wpt(sgn * 0.44,  0.02, 1.84)
            h_p2 = wpt(sgn * 0.56,  0.06, 2.04)
            h_p3 = wpt(sgn * 0.36,  0.10, 2.24)
            h_pts = F.bezier(h_p0, h_p1, h_p2, h_p3, n=16)
            h_tan = (h_pts[4] - h_pts[2]).normalized()
            q_h = Vector((0, 0, 1)).rotation_difference(h_tan)
            mw_hc = Matrix.Translation(h_pts[3]) @ q_h.to_matrix().to_4x4()
            F.add_iron_band(bm_t2, 0.085, 0.132, -0.06, 0.06, sides=12, rivets=True, rivet_r=0.024,
                            mat_idx=7, rivet_mat=8, bevel=0.010, mat_world=mw_hc)

        # 2. Spiked Riveted Iron Crossbeam Clamps bolted around both arms inward of the rope lashings
        for sgn in (-1.0, 1.0):
            cx = sgn * 0.49
            F.add_rbox(bm_t2, (0.14, 0.30, 0.34), wmat(cx, -0.14, 1.26), bevel=0.016, segs=2, mat_idx=7)
            for rz in (1.35, 1.50):
                F.add_rivet(bm_t2, wpt(cx, 0.01, rz), fwd, r=0.028, mat_idx=8)
            F.add_crystal(bm_t2, height=0.14, radius=0.048, sides=4, tip_frac=0.85, taper=0.95,
                          mat_world=wmat(cx, -0.14, 1.58), mat_idx=7, seed=820, asym=0.0)

        # 3. Heavy Curved Riveted Iron Flank Straps wrapping around the left & right wooden torso ribs
        for sgn in (-1.0, 1.0):
            mw_fs = wmat(sgn * 0.44, 0.06, 0.78, ry=sgn * 6.0)
            F.add_rbox(bm_t2, (0.14, 0.34, 0.24), mw_fs, bevel=0.016, segs=2, mat_idx=7)
            F.add_rivet(bm_t2, wpt(sgn * 0.46, 0.22, 0.90), fwd, r=0.032, mat_idx=8)
            F.add_rivet(bm_t2, wpt(sgn * 0.51, 0.08, 0.90), right * sgn, r=0.032, mat_idx=8)

        # 4. Riveted Iron Base Armor Collar bolting around the splayed timber base legs (z=0.12..0.32)
        F.add_iron_band(bm_t2, 0.42, 0.54, 0.12, 0.30, sides=8, phase=0.5,
                        rivets=True, rivet_r=0.036, mat_idx=7, rivet_mat=8, bevel=0.014)

        # 5. Hanging Smoked Violet-Slate Frost Icicles under both crossbeam arm tips
        for sgn in (-1.0, 1.0):
            for ii, (ox, ilen, ir) in enumerate(((0.76, 0.24, 0.028), (0.83, 0.19, 0.024))):
                F.add_icicle(bm_t2, wpt(sgn * ox, -0.10, 1.33), ilen, r=ir, mat_idx=11, seed=850 + ii + (0 if sgn > 0 else 10))

        F.finish_mesh("hush_t2_iron", bm_t2, mat_list, parent=root, smooth=True, sharp_deg=38.0)

    # ------------------------------------------------------------------
    # TIER 3 UPGRADES (bolted spiked halo + end-caps + violet-rune shields!)
    # ------------------------------------------------------------------
    if tier >= 3:
        bm_t3 = bmesh.new()

        # 1. ATTACHED Spiked Forged Iron Halo behind the hooded head (centered at local (0, -0.22, 1.88), R=0.58)
        # First: TWO heavy riveted iron mounting struts rigidly bolting the halo ring into the rear spine & crossbeam!
        for sgn in (-1.0, 1.0):
            # Angled rear bracket strut from crossbeam/spine (z=1.42) straight into the lower-side halo ring!
            p_b0 = wpt(sgn * 0.24, -0.22, 1.44)
            p_b1 = wpt(sgn * 0.46, -0.22, 1.72)
            ax = (p_b1 - p_b0).normalized()
            q = Vector((0, 0, 1)).rotation_difference(ax)
            F.add_rbox(bm_t3, (0.095, 0.095, (p_b1 - p_b0).length + 0.08),
                       Matrix.Translation(p_b0 - ax * 0.04) @ q.to_matrix().to_4x4(),
                       bevel=0.014, segs=2, mat_idx=7)
        # Central vertical spine iron bracket bolting the top of the spine directly into the halo!
        F.add_rbox(bm_t3, (0.14, 0.14, 0.62), wmat(0.0, -0.24, 1.46), bevel=0.015, segs=2, mat_idx=7)

        # The heavy riveted iron halo ring itself (in local XZ plane at y = -0.22, centered at z = 1.86)
        halo_c = (0.0, -0.22, 1.86)
        halo_r_in, halo_r_out = 0.50, 0.62
        halo_mw = (Matrix.Translation(wpt(*halo_c))
                   @ M_EFF
                   @ Matrix.Rotation(math.radians(90), 4, 'X'))  # maps band Z-axis along local -Y/fwd!
        F.add_iron_band(bm_t3, halo_r_in, halo_r_out, -0.055, 0.055, sides=20, phase=0.0,
                        rivets=False, mat_idx=7, bevel=0.012, mat_world=halo_mw)
        # Rivets facing the viewer around the upper arc of the iron halo
        for k in range(11):
            ang = math.radians(-115 + k * 23.0)  # 0 = top (+Z), +-90 = sides (+-X)
            r_mid = 0.5 * (halo_r_in + halo_r_out)
            rp = wpt(r_mid * math.sin(ang), halo_c[1] + 0.052, halo_c[2] + r_mid * math.cos(ang))
            F.add_rivet(bm_t3, rp, fwd, r=0.026, mat_idx=8)

        # 7 Dramatic Faceted Iron Spikes radiating from the upper arc of the halo (hero top spike tallest!)
        spike_degs = [-102.0, -68.0, -34.0, 0.0, 34.0, 68.0, 102.0]
        for si, sdeg in enumerate(spike_degs):
            rad = math.radians(sdeg)
            sp_h = 0.38 if abs(sdeg) < 1.0 else (0.31 if abs(sdeg) < 75 else 0.25)
            sp_r = 0.088 if abs(sdeg) < 1.0 else 0.072
            sp_base = wpt((halo_r_out - 0.03) * math.sin(rad), halo_c[1], halo_c[2] + (halo_r_out - 0.03) * math.cos(rad))
            sp_dir = (right * math.sin(rad) + up * math.cos(rad)).normalized()
            q_sp = Vector((0, 0, 1)).rotation_difference(sp_dir)
            F.add_crystal(bm_t3, height=sp_h, radius=sp_r, sides=4, tip_frac=0.90, taper=0.95,
                          mat_world=Matrix.Translation(sp_base) @ q_sp.to_matrix().to_4x4(),
                          mat_idx=7, seed=900 + si, asym=0.0)
        # Smaller inner teeth pointing inward along the upper halo arc
        for sdeg in (-51.0, -17.0, 17.0, 51.0):
            rad = math.radians(sdeg)
            ti_base = wpt((halo_r_in + 0.02) * math.sin(rad), halo_c[1], halo_c[2] + (halo_r_in + 0.02) * math.cos(rad))
            ti_dir = -(right * math.sin(rad) + up * math.cos(rad)).normalized()
            q_ti = Vector((0, 0, 1)).rotation_difference(ti_dir)
            F.add_crystal(bm_t3, height=0.14, radius=0.040, sides=4, tip_frac=0.88, taper=0.95,
                          mat_world=Matrix.Translation(ti_base) @ q_ti.to_matrix().to_4x4(),
                          mat_idx=7, seed=920, asym=0.0)

        # 2. Pyramidal Spiked Forged Iron End-Caps riveted onto both tips of the crossbeam + extra icicles!
        for sgn in (-1.0, 1.0):
            F.add_rbox(bm_t3, (0.16, 0.29, 0.30), wmat(sgn * 0.84, -0.14, 1.28), bevel=0.016, segs=2, mat_idx=7)
            cap_base = wpt(sgn * 0.88, -0.14, 1.43)
            q_cap = Vector((0, 0, 1)).rotation_difference(right * sgn)
            F.add_crystal(bm_t3, height=0.25, radius=0.155, sides=4, tip_frac=0.92, taper=0.96,
                          mat_world=Matrix.Translation(cap_base) @ q_cap.to_matrix().to_4x4() @ Matrix.Rotation(math.radians(45), 4, 'Z'),
                          mat_idx=7, seed=930, asym=0.0)
            F.add_rivet(bm_t3, wpt(sgn * 0.84, 0.005, 1.43), fwd, r=0.028, mat_idx=8)
            F.add_icicle(bm_t3, wpt(sgn * 0.90, -0.12, 1.32), 0.29, r=0.032, mat_idx=11, seed=940 + (0 if sgn > 0 else 5))

        # 3. Twin Winged Dark Iron Chest-Guard Plates with GLOWING VIOLET FROST RUNES (NO snowflakes!)
        # Angled slightly outward beside the hollow opening so they frame the enlarged void crystal without obscuring it!
        for sgn in (-1.0, 1.0):
            ang_z = sgn * -24.0  # angled slightly outward
            p_mw = wmat(sgn * 0.43, 0.22, 0.56, rx=-5.0, rz=ang_z)
            F.add_rbox(bm_t3, (0.34, 0.085, 0.62), p_mw, bevel=0.018, segs=2, taper_x=0.84, mat_idx=7)
            # Plate normal & tangent in world space
            n_pl = (p_mw.to_3x3() @ Vector((0, 1, 0))).normalized()
            t_pl = (p_mw.to_3x3() @ Vector((1, 0, 0))).normalized()
            # Glowing angular violet frost rune embedded on the face of the iron plate!
            rune_c = p_mw @ Vector((0.0, 0.042, 0.31))
            _add_violet_frost_rune(bm_t3, rune_c, n_pl, t_pl, scale=0.125, mat_idx=10)
            # Corner rivets
            for su, sz in ((-0.12, 0.10), (0.12, 0.10), (-0.10, 0.52), (0.10, 0.52)):
                F.add_rivet(bm_t3, p_mw @ Vector((su, 0.044, sz)), n_pl, r=0.026, mat_idx=8)

        # 4. Front Diamond Iron Base Shield bolted onto the T2 base collar (with glowing VIOLET FROST RUNE!)
        sh_mw = wmat(0.0, 0.44, 0.08, rx=-10.0)
        F.add_rbox(bm_t3, (0.38, 0.10, 0.36), sh_mw, bevel=0.018, segs=2, taper_x=0.76, mat_idx=7)
        n_sh = (sh_mw.to_3x3() @ Vector((0, 1, 0))).normalized()
        t_sh = (sh_mw.to_3x3() @ Vector((1, 0, 0))).normalized()
        _add_violet_frost_rune(bm_t3, sh_mw @ Vector((0.0, 0.050, 0.18)), n_sh, t_sh, scale=0.095, mat_idx=10)
        for su, sz in ((-0.13, 0.10), (0.13, 0.10), (0.0, 0.30)):
            F.add_rivet(bm_t3, sh_mw @ Vector((su, 0.052, sz)), n_sh, r=0.026, mat_idx=8)

        F.finish_mesh("hush_t3_armor", bm_t3, mat_list, parent=root, smooth=True, sharp_deg=34.0)

    return root


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["1", "still"]
    tier = int(args[0])
    mode = args[1] if len(args) > 1 else "still"
    samples = int(args[args.index("--samples") + 1]) if "--samples" in args else 64

    root = build_hush(tier)
    F.setup_studio(samples=samples)
    stats = F.verify_watertight(root, f"hush-t{tier}")

    models_dir = ROOT_DIR / "models"
    renders_dir = ROOT_DIR / "renders" / "hush"
    renders_dir.mkdir(parents=True, exist_ok=True)
    (renders_dir / f"hush-t{tier}-stats.json").write_text(json.dumps(stats, indent=2))

    if mode in ("still", "export", "all"):
        F.export_model(root, models_dir / f"hush-t{tier}.blend", models_dir / f"hush-t{tier}.glb")
        F.render_still(renders_dir / f"hush-t{tier}.png")
    if mode in ("turntable", "all"):
        F.render_turntable(root, renders_dir / f"turntable-t{tier}", frames=36, size=480, samples=samples, ppu=102.0, ground_y=395)
    if mode in ("idle", "all"):
        F.setup_studio(samples=samples)
        F.render_idle_loop(renders_dir / f"idle-t{tier}", frames=24, samples=samples, amp=1.35)


if __name__ == "__main__":
    main()
