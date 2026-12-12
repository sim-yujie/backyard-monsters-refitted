"""build_lance.py — Procedural, strictly watertight 3D builder and renderer for
Frostmaw Icicle Lance (Concept B: "Rime Watchtower"), tiers 1/2/3.

Architecture:
  - Fixed Body (`LanceBody`): stone plinth, lower cobbled masonry shaft, 4 corner timber logs,
    crossbeams, rope lashings, tattered hide banners, carved ivory fangs, snow drifts, upper story
    (tier 1 timber/stone crown -> tier 2 riveted iron collar + 4 glacier-ice corner pillars ->
    tier 3 armoured siege parapet battlements), and fixed lower swivel bearing ring.
  - Separate Rotating Turret (`TurretPivot`, rotating cleanly around Z on the visible circular
    swivel collar):
      - `TurretStatic`: upper swivel collar, launcher cradle, hooded breech box with bronze front
        arch, dark forged-iron forward guide-cheeks (high contrast on snow, keeps icicle inside
        footprint), t2+ circular iron reticle sight with smoky-violet glass, t3 bolted siege-iron
        flank armour with embossed Frostmaw rune, twin iron crest fins, and snow-rimmed glacier
        crystal crown spire.
      - `TurretRecoilBarrel`: cylindrical launch sleeve (animates along local X on recoil).
      - `TurretIcicle`: razor-sharp 6-sided faceted glacier-ice lance (animates along local X
        during firing; RELEASE_FRAME = 20 of 48 at 20 fps = 2.40 s).

Usage (always run via scripts/run_blender_gpu.sh):
  run_blender_gpu.sh -b --python build_lance.py -- --tier 1 --mode build --samples 48
  run_blender_gpu.sh -b --python build_lance.py -- --tier 3 --mode headings --samples 36
  run_blender_gpu.sh -b --python build_lance.py -- --tier 3 --mode turntable --samples 24
  run_blender_gpu.sh -b --python build_lance.py -- --tier 1 --mode fire --samples 24
"""
import argparse
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import lance_common as L  # noqa: E402

# Canvas at @4x (PPU = 150 px/BU; @2x is half = 75 px/BU; @1x is quarter = 37.5 px/BU)
# Base ground center (0, 0, 0) placed at (CX4, GY4) so all 3 tiers share ONE camera frame!
W4, H4 = 480, 720
CX4, GY4 = 240, 620

# Firing loop timing (20 fps, 48 frames = 2.40 s)
FIRE_FRAMES = 48
FIRE_FPS = 20
RELEASE_FRAME = 20

# 8 isometric game headings (degrees; 90 = down-left / +X = concept pose)
GAME_HEADINGS = [0, 45, 90, 135, 180, 225, 270, 315]


def heading_to_rot_z(bearing_deg):
    """Turret local +X aims at world ground bearing `bearing_deg` (90 deg -> rot_z = 0)."""
    return math.radians(90.0 - float(bearing_deg))


# ======================================================================================
# SHARED FIXED BODY BUILDER (t1 base -> t2 ice-pillar story -> t3 parapet armour)
# ======================================================================================
def build_cobble_wall_ring(bm, z0, z1, w_bot, w_top, n_courses, blocks_per_face,
                           mat_block, seed=101):
    """Embed chunky staggered watertight rounded boulder/cobble blocks onto all 4 faces."""
    rng = random.Random(seed)
    dh = (z1 - z0) / n_courses
    for c in range(n_courses):
        t_mid = (c + 0.5) / n_courses
        zc = z0 + (c + 0.5) * dh
        half_w = 0.5 * (w_bot * (1.0 - t_mid) + w_top * t_mid)
        span = half_w * 1.44
        n_b = blocks_per_face if (c % 2 == 0) else max(2, blocks_per_face - 1)
        bw_nom = span / n_b
        for face in range(4):
            ang = face * math.pi * 0.5
            stagger = (0.22 if (c % 2 == 1) else -0.14) * bw_nom
            for bi in range(n_b):
                u_frac = (bi + 0.5) / n_b - 0.5
                u = u_frac * span + stagger * 0.35 + rng.uniform(-0.018, 0.018)
                u_max = half_w * 0.62
                u = max(-u_max, min(u_max, u))
                bw = bw_nom * rng.uniform(0.84, 0.96)
                bh = dh * rng.uniform(0.80, 0.92)
                depth = rng.uniform(0.11, 0.145)
                # Keep cobble faces safely recessed behind crossbeams & banners (<= half_w + 0.02)
                out_offset = half_w - depth * 0.44 + rng.uniform(-0.010, 0.012)
                m = (
                    Matrix.Rotation(ang, 4, 'Z')
                    @ Matrix.Translation((out_offset, u, zc + rng.uniform(-0.010, 0.010)))
                    @ Matrix.Rotation(rng.uniform(-0.05, 0.05), 4, 'X')
                )
                L.add_rbox(bm, (depth, bw, bh), mat_world=m, bevel=0.036, segs=2,
                           mat_idx=mat_block, base_z0=False)


def build_body(tier, mats_list, mat_idx):
    """Build the strictly watertight fixed tower body (`LanceBody`) and return (obj, z_turret)."""
    bm = bmesh.new()

    m_plinth = mat_idx["stone_plinth"]
    m_stone = mat_idx["stone_block"]
    m_mortar = mat_idx["stone_mortar"]
    m_timber = mat_idx["timber"]
    m_rope = mat_idx["rope"]
    m_hide = mat_idx["hide"]
    m_bone = mat_idx["bone"]
    m_snow = mat_idx["snow"]
    m_iron = mat_idx["siege_iron"]
    m_steel = mat_idx["steel"]
    m_ice = mat_idx["glacier_ice"]

    # ----------------------------------------------------------------------------------
    # 1. HEAVY STONE PLINTH BASE (z = 0.00 .. 0.30, IDENTICAL across t1, t2, t3)
    #    Side L = 1.30 BU -> screen width 137.9 px @2x (69 px @1x), filling base diamond cleanly.
    # ----------------------------------------------------------------------------------
    plinth_w = 1.30
    plinth_h = 0.30
    L.add_rbox(bm, (plinth_w, plinth_w, plinth_h),
               mat_world=Matrix.Translation((0.0, 0.0, 0.0)),
               bevel=0.034, segs=2, taper_x=0.91, taper_y=0.91, mat_idx=m_plinth, base_z0=True)

    # Dressed chamfered corner plinth bumper blocks (4 corners) + lower plinth trim sill
    for sx in (-1, 1):
        for sy in (-1, 1):
            L.add_rbox(bm, (0.34, 0.34, 0.27),
                       mat_world=Matrix.Translation((sx * 0.46, sy * 0.46, 0.0)),
                       bevel=0.028, segs=2, taper_x=0.90, taper_y=0.90, mat_idx=m_plinth, base_z0=True)

    # Thick braided rope tie-downs strapping over plinth sides (2 per face, anchoring base)
    for face in range(4):
        ang = face * math.pi * 0.5
        rot = Matrix.Rotation(ang, 4, 'Z')
        for side_y in (-0.34, 0.34):
            pts = [
                rot @ Vector((0.42, side_y, 0.28)),
                rot @ Vector((0.60, side_y, 0.30)),
                rot @ Vector((0.66, side_y, 0.17)),
                rot @ Vector((0.67, side_y, 0.04)),
                rot @ Vector((0.56, side_y, 0.03)),
            ]
            # Double strand rope strap
            for dy in (-0.020, 0.020):
                off = rot @ Vector((0.0, dy, 0.0))
                L.add_tube(bm, [p + off for p in pts], [0.023] * len(pts), sides=10, mat_idx=m_rope)

    # Snow drifts nestled on the plinth upper ledge around the stonework
    snow_plinth = [
        (0.50, 0.04, 0.29, 0.14, 0.26, 0.065, 1.1),
        (0.04, 0.50, 0.29, 0.26, 0.14, 0.065, 2.3),
        (-0.50, -0.02, 0.29, 0.14, 0.25, 0.060, 3.7),
        (-0.02, -0.50, 0.29, 0.25, 0.14, 0.060, 4.9),
        (0.51, 0.51, 0.28, 0.15, 0.15, 0.062, 5.2),
        (-0.51, 0.51, 0.28, 0.15, 0.15, 0.062, 6.4),
        (0.51, -0.51, 0.28, 0.15, 0.15, 0.062, 7.6),
        (-0.51, -0.51, 0.28, 0.15, 0.15, 0.062, 8.8),
    ]
    for cx, cy, cz, rx, ry, rz, sd in snow_plinth:
        L.add_snow_pillow(bm, (cx, cy, cz), rx, ry, rz, seed=sd, mat_idx=m_snow)

    # ----------------------------------------------------------------------------------
    # 2. LOWER WATCHTOWER SHAFT (z = 0.24 .. 1.72, IDENTICAL across t1, t2, t3)
    # ----------------------------------------------------------------------------------
    # Dark mortar structural core (recessed behind cobbles so boulders stand proud on all 4 faces)
    L.add_rbox(bm, (0.82, 0.82, 1.50),
               mat_world=Matrix.Translation((0.0, 0.0, 0.24)),
               bevel=0.020, segs=1, taper_x=0.87, taper_y=0.87, mat_idx=m_mortar, base_z0=True)

    # Individual chunky rounded cobble courses on all 4 faces (5 boulder courses, deeper mortar)
    build_cobble_wall_ring(bm, z0=0.30, z1=1.68, w_bot=0.92, w_top=0.80,
                           n_courses=5, blocks_per_face=3, mat_block=m_stone, seed=42)

    # 4 heavy vertical corner timber logs (tapering slightly inward up the tower)
    log_z0 = 0.22
    log_z1 = 1.76 if tier >= 2 else 2.24
    for sx in (-1, 1):
        for sy in (-1, 1):
            p_bot = Vector((sx * 0.460, sy * 0.460, log_z0))
            p_mid = Vector((sx * 0.426, sy * 0.426, 1.15))
            p_top = Vector((sx * (0.405 if tier >= 2 else 0.390),
                            sy * (0.405 if tier >= 2 else 0.390), log_z1))
            pts = [p_bot, p_mid, p_top]
            rads = [0.115, 0.107, 0.100]
            L.add_tube(bm, pts, rads, sides=16, mat_idx=m_timber)

    # Horizontal timber tie-beams on all 4 faces at z = 1.34 (cleanly proud of the stone wall!)
    beam_z = 1.34
    beam_off = 0.462
    for face in range(4):
        ang = face * math.pi * 0.5
        rot = Matrix.Rotation(ang, 4, 'Z')
        p0 = rot @ Vector((beam_off, -0.49, beam_z))
        p1 = rot @ Vector((beam_off, +0.49, beam_z))
        L.add_tube(bm, [p0, p1], [0.062, 0.062], sides=14, mat_idx=m_timber)

    # Multi-wrap braided hemp rope lashings on every corner log (upper & lower bands)
    def corner_xy(z):
        t = (z - 0.22) / (1.76 - 0.22)
        return 0.460 * (1.0 - t) + 0.405 * t

    for sx in (-1, 1):
        for sy in (-1, 1):
            # Upper beam knot wraps (4 turns)
            for zr, dr in [(1.23, 0.0), (1.285, 0.004), (1.34, 0.008), (1.40, 0.003)]:
                c = corner_xy(zr)
                L.add_torus_ring(bm, 0.120 + dr, 0.026,
                                 mat_world=Matrix.Translation((sx * c, sy * c, zr)),
                                 maj_segs=24, min_segs=10, twist_amp=0.12, twist_freq=10, mat_idx=m_rope)
            # Lower mid-shaft binding wraps (2 turns)
            for zr in (0.87, 0.925):
                c = corner_xy(zr)
                L.add_torus_ring(bm, 0.124, 0.025,
                                 mat_world=Matrix.Translation((sx * c, sy * c, zr)),
                                 maj_segs=24, min_segs=10, twist_amp=0.12, twist_freq=10, mat_idx=m_rope)

    # Tattered weathered hide banners hanging cleanly proud of the +X and -X stone walls (ZERO clipping!)
    for ang_deg in (0.0, 180.0):
        rot_face = Matrix.Rotation(math.radians(ang_deg), 4, 'Z')
        # Local banner hangs along -Z, width along X, thickness along Y, belly outward (+Y).
        # Rotating -90 deg around Z maps local +Y -> world +X (outward from +X wall)!
        m_ban = (
            rot_face
            @ Matrix.Translation((beam_off + 0.036, 0.0, beam_z - 0.005))
            @ Matrix.Rotation(math.radians(-90.0), 4, 'Z')
            @ Matrix.Rotation(math.radians(-4.0), 4, 'X')
        )
        L.add_draped_banner(bm, width=0.58, height=0.73, thickness=0.026,
                            mat_world=m_ban, cols=14, rows=10, mat_idx=m_hide)
        # Twin rope hanger loops physically wrapping the crossbeam to hold the banner top
        for hy in (-0.21, 0.21):
            m_loop = (
                rot_face
                @ Matrix.Translation((beam_off + 0.01, hy, beam_z))
                @ Matrix.Rotation(math.radians(90.0), 4, 'X')
            )
            L.add_torus_ring(bm, 0.074, 0.021, mat_world=m_loop, maj_segs=18, min_segs=8,
                             twist_amp=0.10, twist_freq=8, mat_idx=m_rope)

    # Hanging carved bone/ivory fangs on +Y (front-right) and -Y (back-left) crossbeams
    for ang_deg in (90.0, 270.0):
        rot_face = Matrix.Rotation(math.radians(ang_deg), 4, 'Z')
        # Rope loop around crossbeam + vertical hanger cord + bone fang
        for hy in (0.14,):
            m_loop = (
                rot_face
                @ Matrix.Translation((beam_off + 0.01, hy, beam_z))
                @ Matrix.Rotation(math.radians(90.0), 4, 'X')
            )
            L.add_torus_ring(bm, 0.072, 0.020, mat_world=m_loop, maj_segs=18, min_segs=8,
                             twist_amp=0.10, twist_freq=8, mat_idx=m_rope)
            cord = [
                rot_face @ Vector((beam_off + 0.06, hy, beam_z - 0.04)),
                rot_face @ Vector((beam_off + 0.075, hy, beam_z - 0.17)),
            ]
            L.add_tube(bm, cord, [0.018, 0.018], sides=10, mat_idx=m_rope)
            L.add_torus_ring(bm, 0.036, 0.016,
                             mat_world=rot_face @ Matrix.Translation((beam_off + 0.075, hy, beam_z - 0.18)),
                             maj_segs=16, min_segs=8, mat_idx=m_rope)
            m_fang = (
                rot_face
                @ Matrix.Translation((beam_off + 0.075, hy, beam_z - 0.19))
                @ Matrix.Rotation(math.radians(12.0), 4, 'Y')
            )
            L.add_curved_fang(bm, length=0.25, r_base=0.046, curve=0.14, mat_world=m_fang, mat_idx=m_bone)

    # Corner fang talismans tucked into the lower corner rope lashings (all 4 corners)
    for sx in (-1, 1):
        for sy in (-1, 1):
            ang = math.atan2(sy, sx)
            c = corner_xy(0.88)
            p_base = Vector((sx * (c + 0.088), sy * (c + 0.088), 0.90))
            m_cf = (
                Matrix.Translation(p_base)
                @ Matrix.Rotation(ang, 4, 'Z')
                @ Matrix.Rotation(math.radians(-6.0), 4, 'Y')
            )
            L.add_curved_fang(bm, length=0.26, r_base=0.044, curve=0.12, mat_world=m_cf, mat_idx=m_bone)

    # Snow shoulder pillows at z = 1.66 (framing the transition to the upper watch-story)
    for face in range(4):
        ang = face * math.pi * 0.5
        rot = Matrix.Rotation(ang, 4, 'Z')
        p = rot @ Vector((0.39, 0.0, 1.68))
        L.add_snow_pillow(bm, p, 0.12 if face % 2 == 0 else 0.24,
                          0.24 if face % 2 == 0 else 0.12, 0.062, seed=12.0 + face, mat_idx=m_snow)
    for idx_c, (sx, sy) in enumerate([(-1, -1), (1, -1), (1, 1), (-1, 1)]):
        L.add_snow_pillow(bm, (sx * 0.42, sy * 0.42, 1.72 if tier >= 2 else 1.69),
                          0.125, 0.125, 0.068, seed=21.0 + idx_c, mat_idx=m_snow)

    # ----------------------------------------------------------------------------------
    # 3. UPPER WATCHTOWER STORY (Tier 1 vs Tier 2/3 additive upgrade)
    # ----------------------------------------------------------------------------------
    if tier == 1:
        # Tier 1: shorter upper stone continuation + corner logs up to timber parapet deck
        z_deck = 2.42
        L.add_rbox(bm, (0.80, 0.80, 0.56),
                   mat_world=Matrix.Translation((0.0, 0.0, 1.70)),
                   bevel=0.018, segs=1, taper_x=0.95, taper_y=0.95, mat_idx=m_mortar, base_z0=True)
        build_cobble_wall_ring(bm, z0=1.74, z1=2.24, w_bot=0.82, w_top=0.78,
                               n_courses=2, blocks_per_face=3, mat_block=m_stone, seed=77)

        # Timber parapet frame + planked deck top (z = 2.22 .. 2.42)
        L.add_rbox(bm, (0.94, 0.94, 0.20),
                   mat_world=Matrix.Translation((0.0, 0.0, 2.22)),
                   bevel=0.022, segs=2, mat_idx=m_timber, base_z0=True)
        # Individual deck planks on top surface (z = 2.40 .. 2.43)
        for pi in range(-2, 3):
            L.add_rbox(bm, (0.86, 0.155, 0.036),
                       mat_world=Matrix.Translation((0.0, pi * 0.172, 2.40)),
                       bevel=0.008, segs=1, mat_idx=m_timber, base_z0=True)

        # 4 Forged-iron riveted corner brackets on the parapet
        riv_pts = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                L.add_rbox(bm, (0.24, 0.24, 0.22),
                           mat_world=Matrix.Translation((sx * 0.375, sy * 0.375, 2.21)),
                           bevel=0.014, segs=2, mat_idx=m_iron, base_z0=True)
                riv_pts.append(((sx * 0.495, sy * 0.36, 2.32), (sx, 0, 0)))
                riv_pts.append(((sx * 0.36, sy * 0.495, 2.32), (0, sy, 0)))
        L.add_rivets(bm, riv_pts, r=0.024, mat_idx=m_steel)

        # Rope lashing wrapping back-right timber parapet beam (faithful detail from lance-b-t1)
        for dy in (-0.024, 0.024):
            pts_r = [
                Vector((-0.24, 0.32 + dy, 2.43)),
                Vector((-0.24, 0.49 + dy, 2.42)),
                Vector((-0.24, 0.50 + dy, 2.22)),
                Vector((-0.24, 0.36 + dy, 2.21)),
            ]
            L.add_tube(bm, pts_r, [0.022] * 4, sides=10, mat_idx=m_rope)

        # Snow rim patches on the t1 parapet corners
        L.add_snow_pillow(bm, (0.37, 0.37, 2.43), 0.14, 0.14, 0.055, seed=31.0, mat_idx=m_snow)
        L.add_snow_pillow(bm, (-0.36, 0.38, 2.43), 0.16, 0.13, 0.062, seed=32.0, mat_idx=m_snow)
        L.add_snow_pillow(bm, (0.36, -0.36, 2.43), 0.14, 0.14, 0.052, seed=33.0, mat_idx=m_snow)
        L.add_snow_pillow(bm, (0.43, 0.06, 2.42), 0.08, 0.18, 0.042, seed=34.0, mat_idx=m_snow)

    else:
        # Tier 2 & Tier 3: identical lower body + iron-riveted mid collar + 4 glacier-ice
        # corner crystal pillars + reinforced upper watch-deck (z_deck = 2.72)
        z_deck = 2.72

        # Heavy forged-iron mid-collar band (z = 1.72 .. 1.94)
        L.add_rbox(bm, (0.94, 0.94, 0.22),
                   mat_world=Matrix.Translation((0.0, 0.0, 1.72)),
                   bevel=0.018, segs=2, mat_idx=m_iron, base_z0=True)
        riv_mid = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                # Raised iron corner socket blocks holding the ice columns
                L.add_rbox(bm, (0.26, 0.26, 0.24),
                           mat_world=Matrix.Translation((sx * 0.375, sy * 0.375, 1.71)),
                           bevel=0.015, segs=2, mat_idx=m_iron, base_z0=True)
                riv_mid.append(((sx * 0.505, sy * 0.36, 1.83), (sx, 0, 0)))
                riv_mid.append(((sx * 0.36, sy * 0.505, 1.83), (0, sy, 0)))
        for face in range(4):
            ang = face * math.pi * 0.5
            rot = Matrix.Rotation(ang, 4, 'Z')
            for uy in (-0.14, 0.14):
                riv_mid.append((rot @ Vector((0.472, uy, 1.83)), rot @ Vector((1, 0, 0))))
        L.add_rivets(bm, riv_mid, r=0.023, mat_idx=m_steel)

        # Recessed stone masonry core between the 4 glowing ice pillars (z = 1.92 .. 2.54)
        L.add_rbox(bm, (0.78, 0.78, 0.62),
                   mat_world=Matrix.Translation((0.0, 0.0, 1.92)),
                   bevel=0.016, segs=1, mat_idx=m_mortar, base_z0=True)
        build_cobble_wall_ring(bm, z0=1.96, z1=2.50, w_bot=0.80, w_top=0.80,
                               n_courses=3, blocks_per_face=3, mat_block=m_stone, seed=88)

        # 4 Glowing Faceted Glacier-Ice Corner Pillars (z = 1.92 .. 2.54)
        for sx in (-1, 1):
            for sy in (-1, 1):
                # Chamfered crisp crystalline pillar (octagonal bevelled prism)
                L.add_cyl(bm, 0.105, 0.62,
                          mat_world=Matrix.Translation((sx * 0.39, sy * 0.39, 2.23))
                          @ Matrix.Rotation(math.radians(22.5), 4, 'Z'),
                          r2=0.105, segs=8, bevel=0.010, mat_idx=m_ice)

        # Upper parapet deck (z = 2.50 .. 2.72)
        L.add_rbox(bm, (0.96, 0.96, 0.22),
                   mat_world=Matrix.Translation((0.0, 0.0, 2.50)),
                   bevel=0.020, segs=2, mat_idx=m_timber, base_z0=True)
        for pi in range(-2, 3):
            L.add_rbox(bm, (0.88, 0.16, 0.036),
                       mat_world=Matrix.Translation((0.0, pi * 0.176, 2.70)),
                       bevel=0.008, segs=1, mat_idx=m_timber, base_z0=True)

        # Riveted iron corner brackets & side straps on the upper deck (t2 base)
        riv_top = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                h_brk = 0.25 if tier == 2 else 0.30
                w_brk = 0.26 if tier == 2 else 0.30
                L.add_rbox(bm, (w_brk, w_brk, h_brk),
                           mat_world=Matrix.Translation((sx * 0.375, sy * 0.375, 2.49)),
                           bevel=0.015, segs=2, mat_idx=m_iron, base_z0=True)
                riv_top.append(((sx * (0.375 + w_brk * 0.5), sy * 0.36, 2.61), (sx, 0, 0)))
                riv_top.append(((sx * 0.36, sy * (0.375 + w_brk * 0.5), 2.61), (0, sy, 0)))
                if tier == 3:
                    # Extra upper row of heavy siege rivets on t3 corner shields
                    riv_top.append(((sx * (0.375 + w_brk * 0.5), sy * 0.36, 2.72), (sx, 0, 0)))
                    riv_top.append(((sx * 0.36, sy * (0.375 + w_brk * 0.5), 2.72), (0, sy, 0)))
        for face in range(4):
            ang = face * math.pi * 0.5
            rot = Matrix.Rotation(ang, 4, 'Z')
            # Forged-iron face tie strap across the timber rim
            L.add_rbox(bm, (0.04, 0.52, 0.12),
                       mat_world=rot @ Matrix.Translation((0.48, 0.0, 2.61)),
                       bevel=0.008, segs=1, mat_idx=m_iron, base_z0=False)
            for uy in (-0.12, 0.12):
                riv_top.append((rot @ Vector((0.502, uy, 2.61)), rot @ Vector((1, 0, 0))))
        L.add_rivets(bm, riv_top, r=0.024, mat_idx=m_steel)

        if tier == 2:
            # Rope accent on back-right parapet corner + snow pillows
            for dy in (-0.024, 0.024):
                pts_r = [
                    Vector((-0.24, 0.33 + dy, 2.73)),
                    Vector((-0.24, 0.50 + dy, 2.72)),
                    Vector((-0.24, 0.51 + dy, 2.50)),
                    Vector((-0.24, 0.36 + dy, 2.49)),
                ]
                L.add_tube(bm, pts_r, [0.022] * 4, sides=10, mat_idx=m_rope)
            L.add_snow_pillow(bm, (0.38, 0.38, 2.74), 0.14, 0.14, 0.055, seed=41.0, mat_idx=m_snow)
            L.add_snow_pillow(bm, (-0.37, 0.39, 2.74), 0.16, 0.13, 0.062, seed=42.0, mat_idx=m_snow)
            L.add_snow_pillow(bm, (0.37, -0.37, 2.74), 0.14, 0.14, 0.052, seed=43.0, mat_idx=m_snow)
        else:
            # Tier 3: Crenellated siege-iron parapet breastwork shields bolted to all 4 faces
            riv_t3 = []
            for face in range(4):
                ang = face * math.pi * 0.5
                rot = Matrix.Rotation(ang, 4, 'Z')
                # Twin crenel merlons flanking a shallow notch along each parapet edge
                for uy in (-0.17, 0.17):
                    L.add_rbox(bm, (0.09, 0.21, 0.22),
                               mat_world=rot @ Matrix.Translation((0.465, uy, 2.58)),
                               bevel=0.012, segs=2, mat_idx=m_iron, base_z0=True)
                    riv_t3.append((rot @ Vector((0.512, uy, 2.72)), rot @ Vector((1, 0, 0))))
            L.add_rivets(bm, riv_t3, r=0.023, mat_idx=m_steel)
            L.add_snow_pillow(bm, (0.38, 0.38, 2.79), 0.13, 0.13, 0.050, seed=51.0, mat_idx=m_snow)
            L.add_snow_pillow(bm, (-0.38, 0.38, 2.79), 0.13, 0.13, 0.050, seed=52.0, mat_idx=m_snow)

    # ----------------------------------------------------------------------------------
    # 4. FIXED LOWER CIRCULAR SWIVEL COLLAR TRACK (bolted onto deck at z_deck)
    #    Visible circular geared bearing ring so turret aiming reads mechanically true!
    # ----------------------------------------------------------------------------------
    L.add_geared_collar(bm, r_outer=0.415, height=0.085, n_teeth=18, tooth_len=0.042,
                        mat_world=Matrix.Translation((0.0, 0.0, z_deck + 0.036)),
                        mat_idx=m_iron)
    # Bright steel inner raceway lip so the circular swivel ring catches light cleanly
    L.add_cyl(bm, 0.375, 0.045,
              mat_world=Matrix.Translation((0.0, 0.0, z_deck + 0.075)),
              r2=0.365, segs=32, bevel=0.008, mat_idx=m_steel)

    body_obj = L.finalize_mesh(bm, f"LanceBody_t{tier}", mats_list, smooth=True, sharp_deg=36.0)
    z_turret = z_deck + 0.115
    return body_obj, z_turret


# ======================================================================================
# SEPARATE ROTATING TURRET BUILDER (Static hood + Recoil barrel + Launchable icicle)
# ======================================================================================
def build_frost_rune_mesh(bm, mat_world, mat_idx):
    """Watertight slender Frostmaw icicle-trident rune for t3 side armour plates (matching Concept B & Frostspire)."""
    poly = [
        (0.000, +0.185),
        (0.014, +0.135),
        (0.012, +0.050),
        (0.068, +0.140),
        (0.082, +0.128),
        (0.014, +0.005),
        (0.014, -0.095),
        (0.085, -0.025),
        (0.096, -0.042),
        (0.000, -0.185),
        (-0.096, -0.042),
        (-0.085, -0.025),
        (-0.014, -0.095),
        (-0.014, +0.005),
        (-0.082, +0.128),
        (-0.068, +0.140),
        (-0.012, +0.050),
        (-0.014, +0.135),
    ]
    L.add_polygon_prism(bm, poly, thickness=0.020, mat_world=mat_world, mat_idx=mat_idx)


def build_turret(tier, z_turret, mats_list, mat_idx):
    """Build separate rotating turret hierarchy pivoted at (0, 0, z_turret), aiming along +X.
    Returns dict(pivot, static, barrel, icicle).
    """
    pivot = bpy.data.objects.new(f"TurretPivot_t{tier}", None)
    bpy.context.scene.collection.objects.link(pivot)
    pivot.location = Vector((0.0, 0.0, z_turret))

    m_iron = mat_idx["siege_iron"]
    m_steel = mat_idx["steel"]
    m_bronze = mat_idx["bronze"]
    m_ice = mat_idx["glacier_ice"]
    m_snow = mat_idx["snow"]
    m_glass = mat_idx["sight_glass"]
    m_rune = mat_idx["frost_rune"]

    # ----------------------------------------------------------------------------------
    # A. TURRET STATIC HOUSING (does NOT move during firing — only rotates on heading)
    # ----------------------------------------------------------------------------------
    bm_st = bmesh.new()

    # 1. Rotating Upper Swivel Collar (sits cleanly on the body's geared bearing ring)
    L.add_cyl(bm_st, 0.355, 0.075,
              mat_world=Matrix.Translation((0.0, 0.0, -0.015)),
              r2=0.340, segs=32, bevel=0.012, mat_idx=m_iron)
    collar_rivs = []
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        collar_rivs.append(((0.355 * math.cos(a), 0.355 * math.sin(a), -0.015),
                            (math.cos(a), math.sin(a), 0.0)))
    L.add_rivets(bm_st, collar_rivs, r=0.020, mat_idx=m_steel)

    # 2. Launcher Bed Plate / Base Cradle (sits on top of swivel collar, z = 0.01 .. 0.17)
    L.add_rbox(bm_st, (0.68, 0.56, 0.16),
               mat_world=Matrix.Translation((-0.02, 0.0, 0.01)),
               bevel=0.020, segs=2, mat_idx=m_iron, base_z0=True)

    # 3. Thick-Walled Arched Launcher Hood (dark forged-iron shell + warm bronze front bezel)
    #    Arch profile in (y_across, z_up), extruded along X!
    #    add_arch_shell extrudes along local Y -> rotate -90 deg around Z so extrusion axis is X!
    rot_extrude_x = Matrix.Rotation(math.radians(-90.0), 4, 'Z')
    outer_arch = [
        (-0.29, 0.14),
        (-0.29, 0.52),
        (-0.18, 0.69),
        (+0.18, 0.69),
        (+0.29, 0.52),
        (+0.29, 0.14),
    ]
    inner_arch = [
        (-0.20, 0.14),
        (-0.20, 0.48),
        (-0.12, 0.59),
        (+0.12, 0.59),
        (+0.20, 0.48),
        (+0.20, 0.14),
    ]
    # Main dark forged-iron hood body (x = -0.35 .. +0.13)
    L.add_arch_shell(bm_st, outer_arch, inner_arch, depth=0.48,
                     mat_world=Matrix.Translation((-0.11, 0.0, 0.0)) @ rot_extrude_x,
                     bevel=0.014, segs=2, mat_idx=m_iron)

    # Warm weathered bronze-iron front arch bezel (x = +0.11 .. +0.22) — signature Concept B frame!
    outer_bez = [
        (-0.305, 0.13),
        (-0.305, 0.53),
        (-0.19, 0.705),
        (+0.19, 0.705),
        (+0.305, 0.53),
        (+0.305, 0.13),
    ]
    inner_bez = [
        (-0.195, 0.13),
        (-0.195, 0.475),
        (-0.115, 0.585),
        (+0.115, 0.585),
        (+0.195, 0.475),
        (+0.195, 0.13),
    ]
    L.add_arch_shell(bm_st, outer_bez, inner_bez, depth=0.115,
                     mat_world=Matrix.Translation((0.162, 0.0, 0.0)) @ rot_extrude_x,
                     bevel=0.012, segs=2, mat_idx=m_bronze)

    # Rear forged-iron breech bulkhead closing the back of the hood (x = -0.38 .. -0.29)
    L.add_rbox(bm_st, (0.10, 0.54, 0.50),
               mat_world=Matrix.Translation((-0.33, 0.0, 0.14)),
               bevel=0.022, segs=2, taper_y=0.72, mat_idx=m_iron, base_z0=True)
    # Rear steel breech cap drum (clean back silhouette on turntable & rear headings)
    L.add_cyl(bm_st, 0.145, 0.08,
              mat_world=Matrix.Translation((-0.39, 0.0, 0.37)) @ Matrix.Rotation(math.radians(90.0), 4, 'Y'),
              r2=0.125, segs=20, bevel=0.012, mat_idx=m_steel)

    # Lower side bolster iron bands with rivets (all tiers)
    hood_rivs = []
    for sy in (-1, 1):
        L.add_rbox(bm_st, (0.50, 0.065, 0.135),
                   mat_world=Matrix.Translation((-0.09, sy * 0.305, 0.15)),
                   bevel=0.010, segs=2, mat_idx=m_iron, base_z0=True)
        for rx in (-0.25, -0.08, 0.08):
            hood_rivs.append(((rx, sy * 0.338, 0.218), (0, sy, 0)))
        # Upper side plate bolt
        hood_rivs.append(((-0.10, sy * 0.292, 0.44), (0, sy, 0)))

    # 4. DARK FORGED-IRON FORWARD GUIDE-CHEEKS (sleek dark cradle framing icicle on snow without swallowing it!)
    for sy in (-1, 1):
        # Rear sturdy bronze/iron cheek blocks right in front of the arch (matching lance-b cheek piers)
        L.add_rbox(bm_st, (0.20, 0.102, 0.27),
                   mat_world=Matrix.Translation((0.26, sy * 0.215, 0.12)),
                   bevel=0.014, segs=2, taper_x=0.82, mat_idx=m_bronze, base_z0=True)
        # Forward tapered dark-iron guide-cheek rails extending out to x = +0.76, low enough to show upper crystal facets
        cheek_pts = [
            (0.24, 0.14),
            (0.76, 0.21),
            (0.76, 0.295),
            (0.52, 0.34),
            (0.24, 0.36),
        ]
        m_ck = Matrix.Translation((0.0, sy * 0.172, 0.0)) @ Matrix.Rotation(math.radians(90.0), 4, 'X')
        L.add_polygon_prism(bm_st, cheek_pts, thickness=0.056, mat_world=m_ck, mat_idx=m_iron)
        hood_rivs.append(((0.46, sy * 0.202, 0.27), (0, sy, 0)))
        hood_rivs.append(((0.64, sy * 0.202, 0.255), (0, sy, 0)))

    # Dark forged-iron under-trough spine directly beneath the icicle (crisp dark contrast edge on snow!)
    L.add_rbox(bm_st, (0.54, 0.28, 0.08),
               mat_world=Matrix.Translation((0.49, 0.0, 0.16)),
               bevel=0.012, segs=2, taper_x=0.90, taper_y=0.72, mat_idx=m_iron, base_z0=True)

    # 5. TIER 2+ CIRCULAR RETICLE SIGHT RING WITH PURPLE SIGHTING GLASS
    if tier >= 2:
        sx_ring = 0.50
        sz_ring = 0.61
        r_sight = 0.144
        # Stout iron clamp stem mounting ring rigidly to the front bezel/barrel top (NO floating!)
        L.add_rbox(bm_st, (0.17, 0.064, 0.18),
                   mat_world=Matrix.Translation((0.37, 0.0, 0.42)) @ Matrix.Rotation(math.radians(32.0), 4, 'Y'),
                   bevel=0.010, segs=1, mat_idx=m_iron, base_z0=True)
        # Outer dark-iron sighting ring (ring faces along X)
        m_ring = Matrix.Translation((sx_ring, 0.0, sz_ring)) @ Matrix.Rotation(math.radians(90.0), 4, 'Y')
        L.add_torus_ring(bm_st, r_sight, 0.026, mat_world=m_ring, maj_segs=28, min_segs=10, mat_idx=m_iron)
        # Iron crosshair bars
        L.add_cyl(bm_st, 0.012, r_sight * 1.96,
                  mat_world=Matrix.Translation((sx_ring, 0.0, sz_ring)),
                  segs=10, mat_idx=m_steel)
        L.add_cyl(bm_st, 0.012, r_sight * 1.96,
                  mat_world=Matrix.Translation((sx_ring, 0.0, sz_ring)) @ Matrix.Rotation(math.radians(90.0), 4, 'X'),
                  segs=10, mat_idx=m_steel)
        # Central sighting bead (tiny icy blue dot)
        L.add_sphere(bm_st, (sx_ring, 0.0, sz_ring), 0.026, u_segs=12, v_segs=8, mat_idx=m_ice)
        # Translucent smoky-violet sighting glass disc seated inside the ring
        L.add_cyl(bm_st, r_sight - 0.012, 0.012, mat_world=m_ring, segs=24, mat_idx=m_glass)

    # 6. TIER 3 SIEGE ARMOUR FLANKS, EMBOSSED FROST RUNE, TWIN CREST FINS & CROWN CRYSTAL
    if tier == 3:
        # Heavy bolted siege-iron side armour shields (flanking both sides of the launcher box)
        for sy in (-1, 1):
            # Main flank plate (taller so embossed Frostmaw rune reads super clearly!)
            L.add_rbox(bm_st, (0.50, 0.09, 0.48),
                       mat_world=Matrix.Translation((-0.09, sy * 0.32, 0.14)),
                       bevel=0.016, segs=2, mat_idx=m_iron, base_z0=True)
            # Top & bottom heavy armoured bumper bars with steel studs
            L.add_rbox(bm_st, (0.54, 0.115, 0.095),
                       mat_world=Matrix.Translation((-0.09, sy * 0.33, 0.54)),
                       bevel=0.014, segs=2, mat_idx=m_iron, base_z0=True)
            L.add_rbox(bm_st, (0.54, 0.115, 0.105),
                       mat_world=Matrix.Translation((-0.09, sy * 0.33, 0.13)),
                       bevel=0.014, segs=2, mat_idx=m_iron, base_z0=True)
            for rx in (-0.28, 0.10):
                hood_rivs.append(((rx, sy * 0.39, 0.588), (0, sy, 0)))
                hood_rivs.append(((rx, sy * 0.39, 0.182), (0, sy, 0)))

            # Embossed Frostmaw frost-rune trident on both outer side armour plates (upright on both sides!)
            m_rune_pos = (
                Matrix.Translation((-0.09, sy * 0.372, 0.385))
                @ Matrix.Rotation(math.radians(90.0), 4, 'X')
            )
            build_frost_rune_mesh(bm_st, m_rune_pos, mat_idx=m_rune)

            # Twin upright dark-iron crest fins / ears flanking the roof crystal (exact lance-b-t3 silhouette)
            fin_poly = [
                (-0.26, 0.65),
                (+0.06, 0.65),
                (+0.02, 0.98),
                (-0.18, 1.05),
                (-0.26, 0.90),
            ]
            m_fin = Matrix.Translation((0.0, sy * 0.240, 0.0)) @ Matrix.Rotation(math.radians(90.0), 4, 'X')
            L.add_polygon_prism(bm_st, fin_poly, thickness=0.072, mat_world=m_fin, mat_idx=m_iron)
            hood_rivs.append(((-0.09, sy * 0.278, 0.85), (0, sy, 0)))

        # Snow-rimmed dark iron crystal socket on the launcher roof
        L.add_rbox(bm_st, (0.44, 0.38, 0.10),
                   mat_world=Matrix.Translation((-0.10, 0.0, 0.66)),
                   bevel=0.018, segs=2, mat_idx=m_iron, base_z0=True)
        L.add_snow_pillow(bm_st, (0.05, 0.0, 0.755), 0.14, 0.17, 0.058, seed=61.0, mat_idx=m_snow)
        L.add_snow_pillow(bm_st, (-0.23, 0.0, 0.745), 0.12, 0.16, 0.052, seed=62.0, mat_idx=m_snow)

        # Bold swept-back faceted Glacier-Ice Crown Crystal Spire (matches lance-b-t3 dramatic sweep!)
        # Tilted -28 deg back (-X) so peak sweeps up-right while staying <= Tesla t3 (156px@1x)!
        m_crown = (
            Matrix.Translation((-0.07, 0.0, 0.67))
            @ Matrix.Rotation(math.radians(-28.0), 4, 'Y')
            @ Matrix.Rotation(math.radians(18.0), 4, 'Z')
        )
        L.add_crystal_spike(bm_st, base_r=0.215, height=0.69, mat_world=m_crown,
                            sides=6, mid_frac=0.50, mid_scale=0.82, asym=0.10, seed=93, mat_idx=m_ice)
    else:
        # Organic thin asymmetrical frost/snow drift along the back-left edge of t1 & t2 roof
        L.add_snow_pillow(bm_st, (-0.12, -0.07, 0.692), 0.15, 0.065, 0.018, seed=71.0, mat_idx=m_snow)
        L.add_snow_pillow(bm_st, (-0.01, -0.02, 0.690), 0.09, 0.045, 0.015, seed=73.0, mat_idx=m_snow)

    L.add_rivets(bm_st, hood_rivs, r=0.022, mat_idx=m_steel)
    static_obj = L.finalize_mesh(bm_st, f"TurretStatic_t{tier}", mats_list, parent=pivot,
                                 smooth=True, sharp_deg=34.0)

    # ----------------------------------------------------------------------------------
    # B. RECOILING LAUNCH BARREL / BREECH SLEEVE (animates along local X during firing)
    # ----------------------------------------------------------------------------------
    bm_bar = bmesh.new()
    bar_z = 0.365
    rot_x = Matrix.Rotation(math.radians(90.0), 4, 'Y')
    # Main cylindrical dark steel launch barrel
    L.add_cyl(bm_bar, 0.138, 0.56,
              mat_world=Matrix.Translation((0.14, 0.0, bar_z)) @ rot_x,
              r2=0.130, segs=24, bevel=0.012, mat_idx=m_steel)
    # Thick forged-iron muzzle collar ring at barrel front (x = +0.34 .. +0.47)
    L.add_cyl(bm_bar, 0.160, 0.135,
              mat_world=Matrix.Translation((0.40, 0.0, bar_z)) @ rot_x,
              r2=0.148, segs=24, bevel=0.016, mat_idx=m_iron)
    # Dark inner bore plug recessed inside muzzle so barrel reads hollow-dark behind icicle
    L.add_cyl(bm_bar, 0.112, 0.06,
              mat_world=Matrix.Translation((0.445, 0.0, bar_z)) @ rot_x,
              r2=0.112, segs=20, bevel=0.004, mat_idx=m_iron)
    barrel_obj = L.finalize_mesh(bm_bar, f"TurretRecoilBarrel_t{tier}", mats_list, parent=pivot,
                                 smooth=True, sharp_deg=35.0)

    # ----------------------------------------------------------------------------------
    # C. LAUNCHABLE FACETED GLACIER-ICE LANCE (animates along local X during firing!)
    #    Sharp 6-sided faceted crystal spear seated inside barrel out to x_tip = +1.12
    #    (stays inside plinth width at 90 deg; <= 76.5 px@1x even at worst-case 135 deg!)
    # ----------------------------------------------------------------------------------
    bm_ice = bmesh.new()
    m_lance = (
        Matrix.Translation((0.16, 0.0, bar_z))
        @ Matrix.Rotation(math.radians(90.0), 4, 'Y')
        @ Matrix.Rotation(math.radians(20.0), 4, 'Z')
    )
    L.add_faceted_lance(bm_ice, length=0.96, r_base=0.104, mat_world=m_lance,
                        sides=6, seed=19, mat_idx=m_ice)
    icicle_obj = L.finalize_mesh(bm_ice, f"TurretIcicle_t{tier}", mats_list, parent=pivot,
                                 smooth=True, sharp_deg=18.0)

    return dict(pivot=pivot, static=static_obj, barrel=barrel_obj, icicle=icicle_obj)


# ======================================================================================
# FIRING ANIMATION POSE (Frame 0..47, RELEASE_FRAME = 20)
# ======================================================================================
def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def apply_fire_frame(turret, frame):
    """Set exact local X transforms on TurretRecoilBarrel and TurretIcicle for frame in [0, 47].
    TurretStatic and LanceBody are NEVER touched (strictly 0 drift for loop_diff).

    Timeline (20 fps, 48 frames = 2.40 s):
      0..13 : Armed rest (exact idle pose)
      14..18: Cocking drawback (-0.14 BU) — clear anticipation telegraph
      19    : Surge forward (+0.26 BU)
      20    : RELEASE FRAME — icicle bursts clear past muzzle & guide-cheeks (+0.78 BU)
      21..23: Flying icicle exits frame along +X (+1.45, +2.30, +3.35 BU) while barrel recoils
      24..29: Barrel recovers from recoil (-0.15 -> 0.0); icicle hidden deep inside breech
      30..43: Fresh icicle extrudes / refreezes forward out of breech smoothly back to armed pose
      44..47: Locked armed rest (seamless loop to frame 0)
    """
    bar = turret["barrel"]
    ice = turret["icicle"]

    # Default rest
    bar_dx = 0.0
    ice_dx = 0.0
    ice_sx = 1.0
    ice_hide = False

    if frame <= 13:
        pass
    elif frame <= 18:
        t = smoothstep((frame - 13) / 5.0)
        bar_dx = -0.11 * t
        ice_dx = -0.13 * t
    elif frame == 19:
        bar_dx = +0.05
        ice_dx = +0.26
    elif frame == 20:
        # RELEASE FRAME: icicle clears guide-cheeks, game spawns flying projectile here!
        bar_dx = -0.06
        ice_dx = +0.78
    elif frame == 21:
        bar_dx = -0.15
        ice_dx = +1.48
    elif frame == 22:
        bar_dx = -0.13
        ice_dx = +2.35
    elif frame == 23:
        bar_dx = -0.09
        ice_dx = +3.40
    elif frame <= 29:
        t = smoothstep((frame - 23) / 6.0)
        bar_dx = -0.09 * (1.0 - t)
        ice_hide = True
    elif frame <= 43:
        # Smooth refreeze / extrusion of the next icicle out of the dark breech
        t = smoothstep((frame - 29) / 14.0)
        ice_sx = 0.15 + 0.85 * t
        # Keep base near breech while tip grows forward to exact armed position
        ice_dx = -0.34 * (1.0 - t)
    else:
        pass

    bar.location = Vector((bar_dx, 0.0, 0.0))
    if ice_hide:
        ice.hide_render = True
        ice.hide_viewport = True
        ice.location = Vector((-0.30, 0.0, 0.0))
        ice.scale = Vector((0.1, 0.1, 0.1))
    else:
        ice.hide_render = False
        ice.hide_viewport = False
        ice.location = Vector((ice_dx, 0.0, 0.0))
        ice.scale = Vector((ice_sx, 1.0, 1.0))


# ======================================================================================
# MAIN ENTRYPOINT
# ======================================================================================
def build_scene(tier, samples=48, heading=90.0):
    L.reset_scene()
    L.setup_cycles_cuda(samples=samples, max_bounces=8, transparent=True)
    cam = L.setup_camera_and_lights(el=L.EL, bearing=L.BEARING,
                                    sun_energy=4.4, sky_energy=0.88, rim_energy=1.18,
                                    shadow_catcher=False)

    mats = L.make_lance_materials()
    mat_keys = list(mats.keys())
    mats_list = [mats[k] for k in mat_keys]
    mat_idx = {k: i for i, k in enumerate(mat_keys)}

    body_obj, z_turret = build_body(tier, mats_list, mat_idx)
    turret = build_turret(tier, z_turret, mats_list, mat_idx)
    turret["pivot"].rotation_euler = Euler((0.0, 0.0, heading_to_rot_z(heading)), 'XYZ')
    bpy.context.view_layer.update()

    all_objs = [body_obj, turret["pivot"], turret["static"], turret["barrel"], turret["icicle"]]
    return cam, body_obj, turret, all_objs


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--tier", type=int, required=True, choices=(1, 2, 3))
    ap.add_argument("--mode", required=True, choices=("build", "headings", "turntable", "fire"))
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--heading", type=float, default=90.0)
    ap.add_argument("--turntable-frames", type=int, default=48)
    args = ap.parse_args(argv)

    cam, body_obj, turret, all_objs = build_scene(args.tier, samples=args.samples, heading=args.heading)
    L.frame_game(cam, W4, H4, CX4, GY4, at=(0.0, 0.0, 0.0), ppu=L.PPU)

    models_dir = ROOT_DIR / "models"
    renders_dir = ROOT_DIR / "renders"
    models_dir.mkdir(parents=True, exist_ok=True)
    renders_dir.mkdir(parents=True, exist_ok=True)

    if args.mode == "build":
        # Watertight audit
        audit = L.audit_watertight(all_objs)
        audit["tier"] = args.tier
        audit_path = models_dir / f"lance-t{args.tier}-audit.json"
        audit_path.write_text(json.dumps(audit, indent=2))
        print(f"[AUDIT t{args.tier}] watertight={audit['watertight']} "
              f"verts={audit['verts']} faces={audit['faces']} "
              f"nm={audit['non_manifold_edges']} bd={audit['boundary_edges']} "
              f"lv={audit['loose_verts']} le={audit['loose_edges']} "
              f"bbox={audit['bbox_min']}..{audit['bbox_max']}")
        if not audit["watertight"]:
            raise RuntimeError(f"Tier {args.tier} failed watertight audit!")

        # Export .glb and .blend
        L.export_glb(all_objs, models_dir / f"lance-t{args.tier}.glb")
        L.save_blend(models_dir / f"lance-t{args.tier}.blend")

        # Render @4x still at default heading (90 deg = down-left, matching concept)
        L.frame_game(cam, W4, H4, CX4, GY4, at=(0.0, 0.0, 0.0), ppu=L.PPU)
        L.render_to(renders_dir / f"lance-t{args.tier}-4x.png")

    elif args.mode == "headings":
        out_dir = renders_dir / f"headings-t{args.tier}"
        out_dir.mkdir(parents=True, exist_ok=True)
        L.frame_game(cam, W4, H4, CX4, GY4, at=(0.0, 0.0, 0.0), ppu=L.PPU)
        for h in GAME_HEADINGS:
            turret["pivot"].rotation_euler = Euler((0.0, 0.0, heading_to_rot_z(h)), 'XYZ')
            bpy.context.view_layer.update()
            L.render_to(out_dir / f"h{int(h):03d}.png")

    elif args.mode == "turntable":
        out_dir = renders_dir / f"turntable-t{args.tier}"
        out_dir.mkdir(parents=True, exist_ok=True)
        n = args.turntable_frames
        # Frame whole tier-3 watchtower comfortably in 600x600 square turntable
        for i in range(n):
            ang = 360.0 * i / n
            L.set_turntable_camera(cam, ang, target=(0.0, 0.0, 1.92), ortho_scale=4.75, el=L.EL, res=600)
            L.render_to(out_dir / f"frame_{i:03d}.png")

    elif args.mode == "fire":
        out_dir = renders_dir / f"fire-t{args.tier}"
        out_dir.mkdir(parents=True, exist_ok=True)
        # Render firing loop at 3x game scale (PPU = 112.5 -> 360x540 -> >= 2x game size!)
        # Shift center slightly right so flying icicle has clean launch corridor to down-left!
        w_f, h_f = 400, 560
        gx_f, gy_f = 248, 472
        L.frame_game(cam, w_f, h_f, gx_f, gy_f, at=(0.0, 0.0, 0.0), ppu=L.S2 * 1.5)  # 3x game size (112.5 px/BU)
        turret["pivot"].rotation_euler = Euler((0.0, 0.0, heading_to_rot_z(90.0)), 'XYZ')
        for f in range(FIRE_FRAMES):
            apply_fire_frame(turret, f)
            bpy.context.view_layer.update()
            L.render_to(out_dir / f"frame_{f:03d}.png")


if __name__ == "__main__":
    main()
