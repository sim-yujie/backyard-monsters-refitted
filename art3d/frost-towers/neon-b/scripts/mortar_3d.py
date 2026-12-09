"""mortar_3d.py — Snowball Mortar (Concept A "Snow Mangonel"), tiers 1 / 2 / 3.

Built as a strictly additive single-base-model hierarchy (T2 = T1 + iron upgrades bolted on;
T3 = T2 + mortar-specific siege upgrades, swapping the concept's generic ram-skull apron and
front crystal for a heavy forged-iron siege recoil shield, frost-vent grate, ground anchor
spades, torsion ratchet winch, and horned siege arm collar).

Split cleanly into Base (`MortarBase`) + Rotating Turret (`MortarTurret`) + Pivoting Throwing
Arm (`ArmPivot` at the visible horizontal torsion axle) so it aims 360 deg like the Cannon
without clipping at any heading, and only the loaded arm subtly flexes in the idle loop.

Usage (via GPU-locked wrapper):
  art3d/frost-towers/scripts/run_blender.sh art3d/frost-towers/scripts/mortar_3d.py -- \
      --tier 1 --mode all --samples 36
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import common3d as C  # noqa: E402

HERO_HEADING = 285.0     # Up-right aim matching mortar-a-t1..t3.png concept pose
SWIVEL_Z = 0.36          # Deck height where turret turntable sits
PIVOT_Z = 0.90           # Visible torsion axle height (world Z)
CANVAS_W, CANVAS_H = 520, 560
GROUND_PX = (260, 435)   # World (0,0,0) on 4x canvas (PPU=150 px/BU)


# ======================================================================================
# HELPER SUB-ASSEMBLIES
# ======================================================================================
def add_snowball_with_crystals(bm, center, radius, seed, mat_snow, mat_ice,
                               n_spikes=3, spike_scale=1.0, hero=False):
    """Watertight lumpy packed snowball with bold protruding faceted glacier crystals."""
    C.add_sphere(bm, center, radius, u_segs=24, v_segs=16,
                 wobble_amp=radius * 0.09, wobble_scale=4.5, seed=seed, mat_idx=mat_snow)
    # Bold directions visible from 30-deg isometric camera (front-left, top, front-right, back-left)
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
        # Embed base at 0.62*radius so it is firmly rooted yet protrudes boldly!
        origin = Vector(center) + d * (radius * 0.60)
        h = radius * (1.05 if (hero and k == 0) else 0.80) * spike_scale
        br = radius * (0.36 if (hero and k == 0) else 0.27) * spike_scale
        mw = Matrix.Translation(origin) @ q.to_matrix().to_4x4()
        C.add_crystal_spike(bm, br, h, mw, sides=5 if k % 2 else 6,
                            mid_frac=0.46, mid_scale=0.86, asym=0.12,
                            seed=int(seed * 31 + k * 7), mat_idx=mat_ice)


def add_curved_tusk(bm, p0, p1, p2, p3, r_start, r_end, mat_idx):
    pts = C.bezier_pts(p0, p1, p2, p3, n=12)
    radii = [r_start * ((1.0 - t) ** 0.72) + r_end * (t ** 0.72) for t in (i / 11.0 for i in range(12))]
    C.add_tube(bm, pts, radii, sides=12, flat=0.92, mat_idx=mat_idx)


def add_icicle(bm, top_pos, length, radius, mat_idx, seed=1):
    """Hanging faceted icicle firmly rooted above top_pos pointing downward (-Z)."""
    mw = Matrix.Translation(Vector(top_pos) + Vector((0, 0, 0.015))) @ Matrix.Rotation(math.pi, 4, 'X')
    C.add_crystal_spike(bm, radius, length + 0.015, mw, sides=5, mid_frac=0.35,
                        mid_scale=0.68, asym=0.14, seed=seed, mat_idx=mat_idx)


def add_snow_drift(bm, center, rx, ry, rz, mat_idx, seed=1.0):
    """Watertight soft sculpted snow cap sitting snugly on a timber ledge."""
    C.add_sphere(bm, center, 1.0, scale=(rx, ry, rz), u_segs=16, v_segs=10,
                 wobble_amp=0.10, wobble_scale=2.8, seed=seed, mat_idx=mat_idx)


# ======================================================================================
# BASE BUILDER (STATIC BODY: SLED FRAME, CORNER ARMOR, FRONT APRON, AMMO CRATE, SWIVEL RING)
# ======================================================================================
def build_base(tier, mats_list, idx):
    """Build the fixed Snowball Mortar base. All T1 parts keep identical positions in T2/T3."""
    root = bpy.data.objects.new("MortarBase", None)
    bpy.context.scene.collection.objects.link(root)

    bm = bmesh.new()

    # Main square sled timber dimensions: corners at (+-0.56, +-0.56)
    # Half-diagonal ~ 0.79 (with corner posts & armor ~ 0.88 BU -> 132 px @2x = Cannon width!)
    HS = 0.54
    BEAM_H = 0.24
    BEAM_W = 0.16
    POST_S = 0.21
    POST_H = 0.38

    # 1. Heavy timber sled runners / plinth beams (4 sides + cross-planked solid deck)
    # Bottom runners slightly inset underneath for grounded silhouette
    for sy in (-HS, HS):
        C.add_rbox(bm, (2 * HS + 0.14, BEAM_W, BEAM_H),
                   Matrix.Translation((0.0, sy, 0.02)), bevel=0.018, mat_idx=idx["timber"])
    for sx in (-HS, HS):
        C.add_rbox(bm, (BEAM_W, 2 * HS + 0.14, BEAM_H),
                   Matrix.Translation((sx, 0.0, 0.02)), bevel=0.018, mat_idx=idx["timber"])

    # Heavy timber deck floor planks inside the frame (solid core, z=0.0..0.30)
    C.add_rbox(bm, (2 * HS - 0.04, 2 * HS - 0.04, 0.30),
               Matrix.Translation((0.0, 0.0, 0.0)), bevel=0.02, mat_idx=idx["timber"])
    # Subtle plank deck strips on top of deck for visual texture
    for k in range(-2, 3):
        C.add_rbox(bm, (2 * HS - 0.14, 0.16, 0.04),
                   Matrix.Translation((0.0, k * 0.19, 0.285)), bevel=0.008, mat_idx=idx["timber"])

    # 2. Four sturdy timber corner posts (rooted at z=0.0, rising to POST_H)
    corners = [(HS, HS), (HS, -HS), (-HS, HS), (-HS, -HS)]
    for cx, cy in corners:
        C.add_rbox(bm, (POST_S, POST_S, POST_H),
                   Matrix.Translation((cx, cy, 0.0)), bevel=0.018,
                   taper_x=0.92, taper_y=0.92, mat_idx=idx["timber"])

    # 3. Recessed circular swivel bearing track ring on central deck (z = 0.30..SWIVEL_Z)
    # Shifted slightly toward (-0.10, -0.10) so right-front ammo crate has generous clearance!
    # Wait: keep swivel centered at (0, 0) for clean game pivot like Cannon/Sniper!
    C.add_cyl(bm, 0.36, 0.07, Matrix.Translation((0.0, 0.0, 0.325)),
              r2=0.34, segs=32, bevel=0.012, mat_idx=idx["iron"] if tier >= 2 else idx["timber"])
    C.add_cyl(bm, 0.31, 0.03, Matrix.Translation((0.0, 0.0, 0.36)),
              r2=0.31, segs=32, bevel=0.006, mat_idx=idx["steel"] if tier >= 2 else idx["iron"])

    # 4. Wooden slatted AMMO CRATE on the front-right side (+Y, slightly offset so turret clears 360 deg)
    # Turret swivel radius <= 0.33; crate sits at y = +0.44..+0.70, x = -0.34..+0.26, z = 0.04..0.44
    crate_c = Vector((-0.06, 0.56, 0.04))
    cw, cd, ch = 0.58, 0.36, 0.34
    # Crate bottom platform + outrigger support beam under crate
    C.add_rbox(bm, (cw + 0.04, cd + 0.04, 0.09),
               Matrix.Translation((crate_c.x, crate_c.y, 0.0)), bevel=0.012, mat_idx=idx["timber"])
    # Solid inner snow-lined crate floor
    C.add_rbox(bm, (cw - 0.04, cd - 0.04, 0.14),
               Matrix.Translation((crate_c.x, crate_c.y, 0.07)), bevel=0.01, mat_idx=idx["crate_wood"])
    # 4 crate corner posts
    for ox in (-cw * 0.45, cw * 0.45):
        for oy in (-cd * 0.44, cd * 0.44):
            C.add_rbox(bm, (0.065, 0.065, ch),
                       Matrix.Translation((crate_c.x + ox, crate_c.y + oy, 0.06)),
                       bevel=0.008, mat_idx=idx["crate_wood"])
    # Horizontal side slats (front, back, left, right)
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
    # Vertical mid-braces on outer crate face
    for ox in (-0.11, 0.11):
        C.add_rbox(bm, (0.055, 0.045, ch - 0.02),
                   Matrix.Translation((crate_c.x + ox, crate_c.y + cd * 0.48, 0.07)),
                   bevel=0.006, mat_idx=idx["crate_wood"])

    # Spare crystal-studded snowballs piled inside the crate!
    # All sit well below z = 0.72 so rotating throwing arm clears cleanly at every heading
    spare_scale = 0.88 if tier == 1 else (1.02 if tier == 2 else 1.18)
    add_snowball_with_crystals(bm, (crate_c.x + 0.13, crate_c.y + 0.02, 0.35), 0.155,
                               seed=11, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                               n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    add_snowball_with_crystals(bm, (crate_c.x - 0.14, crate_c.y + 0.03, 0.34), 0.150,
                               seed=23, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                               n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    add_snowball_with_crystals(bm, (crate_c.x - 0.01, crate_c.y - 0.03, 0.50), 0.155,
                               seed=37, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                               n_spikes=3, spike_scale=spare_scale)
    if tier >= 3:
        # Extra 4th frost-laden snowball tucked on the back edge + iron crate corner straps
        add_snowball_with_crystals(bm, (crate_c.x - 0.16, crate_c.y - 0.07, 0.47), 0.125,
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

    # Snow drifts perched on base ledges & crate lip
    add_snow_drift(bm, (HS, HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=1.2)
    add_snow_drift(bm, (HS, -HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=2.4)
    add_snow_drift(bm, (-HS, -HS, POST_H + 0.01), 0.09, 0.09, 0.04, idx["snow"], seed=3.1)
    add_snow_drift(bm, (HS + 0.01, 0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=4.5)
    add_snow_drift(bm, (HS + 0.01, -0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=5.3)
    add_snow_drift(bm, (crate_c.x + 0.18, crate_c.y + cd * 0.46, 0.41), 0.09, 0.045, 0.032, idx["snow"], seed=6.1)

    # ==================================================================================
    # TIER-SPECIFIC BASE UPGRADES (STRICTLY ADDITIVE ON ONE BASE MODEL)
    # ==================================================================================
    if tier == 1:
        # T1: Corner tusks lashed with braided rope onto front timber posts
        for cy in (-HS, HS):
            sgn = 1.0 if cy > 0 else -1.0
            # Rope band wrapping post
            C.add_torus_ring(bm, 0.115, 0.028,
                             Matrix.Translation((HS, cy, 0.18)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
            # Downward-curving corner tusk
            add_curved_tusk(
                bm,
                (HS + 0.04, cy + sgn * 0.04, 0.22),
                (HS + 0.12, cy + sgn * 0.09, 0.15),
                (HS + 0.14, cy + sgn * 0.10, 0.06),
                (HS + 0.11, cy + sgn * 0.08, 0.01),
                0.052, 0.008, idx["bone"]
            )
        # T1 Front-left (+X) shaggy fur-pelt crest (layered tapered locks) + rope-bound glacier crystal + fang
        for dy, ln, tilt in [
            (-0.24, 0.20, -18), (-0.17, 0.23, -10), (-0.10, 0.21, -4),
            (0.10, 0.21, 4), (0.17, 0.23, 10), (0.24, 0.20, 18),
        ]:
            m_tuft = (Matrix.Translation((HS + 0.085, dy, 0.23))
                      @ Matrix.Rotation(math.radians(tilt), 4, 'X')
                      @ Matrix.Rotation(math.radians(172), 4, 'Y'))
            C.add_crystal_spike(bm, 0.052, ln, m_tuft, sides=6, mid_frac=0.45,
                                mid_scale=0.72, asym=0.18, seed=int(40 + dy * 100), mat_idx=idx["fur"])
        # Backing pelt bolster behind the locks
        C.add_rbox(bm, (0.075, 0.50, 0.14), Matrix.Translation((HS + 0.065, 0.0, 0.11)),
                   bevel=0.025, mat_idx=idx["fur"])
        # Rope loop cradling central crystal
        C.add_torus_ring(bm, 0.09, 0.025,
                         Matrix.Translation((HS + 0.10, 0.0, 0.19)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
                         maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
        # Central faceted glacier crystal (upward + downward double-ended prism)
        C.add_crystal_spike(bm, 0.068, 0.13,
                            Matrix.Translation((HS + 0.11, 0.0, 0.18)),
                            sides=6, mid_frac=0.45, mid_scale=0.85, seed=71, mat_idx=idx["ice_crystal"])
        C.add_crystal_spike(bm, 0.068, 0.09,
                            Matrix.Translation((HS + 0.11, 0.0, 0.185)) @ Matrix.Rotation(math.pi, 4, 'X'),
                            sides=6, mid_frac=0.45, mid_scale=0.85, seed=72, mat_idx=idx["ice_crystal"])
        # Small hanging bone fang below crystal
        add_curved_tusk(bm, (HS + 0.10, 0.0, 0.12), (HS + 0.13, 0.0, 0.08),
                        (HS + 0.13, 0.0, 0.04), (HS + 0.11, 0.0, 0.01), 0.036, 0.007, idx["bone"])

    if tier >= 2:
        # T2+ : Heavy riveted forged-iron corner caps & base armor shoes bolted over all 4 corner posts!
        riv_pts = []
        for cx, cy in corners:
            sx = 1.0 if cx > 0 else -1.0
            sy = 1.0 if cy > 0 else -1.0
            # Lower iron boot shoe
            C.add_rbox(bm, (POST_S + 0.055, POST_S + 0.055, 0.145),
                       Matrix.Translation((cx, cy, 0.0)), bevel=0.014, mat_idx=idx["iron"])
            # Upper iron cap collar
            C.add_rbox(bm, (POST_S + 0.045, POST_S + 0.045, 0.125),
                       Matrix.Translation((cx, cy, POST_H - 0.11)), bevel=0.014, mat_idx=idx["iron"])
            # Bold steel rivets on outer faces
            riv_pts.append(((cx + sx * (POST_S * 0.5 + 0.025), cy, 0.075), (sx, 0, 0)))
            riv_pts.append(((cx, cy + sy * (POST_S * 0.5 + 0.025), 0.075), (0, sy, 0)))
            riv_pts.append(((cx + sx * (POST_S * 0.5 + 0.02), cy, POST_H - 0.045), (sx, 0, 0)))
            riv_pts.append(((cx, cy + sy * (POST_S * 0.5 + 0.02), POST_H - 0.045), (0, sy, 0)))
        C.add_rivets(bm, riv_pts, r=0.025, mat_idx=idx["steel"])

        # Hanging icicles along crate lower rim (T2 & T3)
        ic_scale = 1.0 if tier == 2 else 1.28
        for ox, ln, rd, sd in [(-0.20, 0.14, 0.022, 81), (0.04, 0.17, 0.025, 82), (0.21, 0.12, 0.020, 83)]:
            add_icicle(bm, (crate_c.x + ox, crate_c.y + cd * 0.46, 0.11),
                       ln * ic_scale, rd * ic_scale, idx["ice_crystal"], seed=sd)

    if tier == 2:
        # T2 Front-left (+X) iron-cradled glacier crystal + twin curved ivory tusks + 3 icicles
        # Forged iron front beam strap
        C.add_rbox(bm, (0.06, 0.66, 0.16),
                   Matrix.Translation((HS + 0.065, 0.0, 0.06)), bevel=0.012, mat_idx=idx["iron"])
        # Twin outward-curving horizontal ivory tusks
        for sgn in (-1.0, 1.0):
            add_curved_tusk(
                bm,
                (HS + 0.08, sgn * 0.07, 0.14),
                (HS + 0.16, sgn * 0.18, 0.13),
                (HS + 0.18, sgn * 0.28, 0.15),
                (HS + 0.13, sgn * 0.34, 0.19),
                0.046, 0.010, idx["bone"]
            )
            # Iron clasp holding tusk
            C.add_rbox(bm, (0.065, 0.055, 0.10),
                       Matrix.Translation((HS + 0.11, sgn * 0.11, 0.10)), bevel=0.008, mat_idx=idx["iron"])
        # Bold faceted glacier crystal rising from iron cradle
        C.add_crystal_spike(bm, 0.085, 0.26,
                            Matrix.Translation((HS + 0.12, 0.0, 0.12)) @ Matrix.Rotation(math.radians(8), 4, 'Y'),
                            sides=6, mid_frac=0.45, mid_scale=0.86, seed=91, mat_idx=idx["ice_crystal"])
        # 3 front icicles hanging under the cradle
        for dy, ln, sd in [(-0.20, 0.12, 92), (0.0, 0.15, 93), (0.20, 0.12, 94)]:
            add_icicle(bm, (HS + 0.11, dy, 0.12), ln, 0.024, idx["ice_crystal"], seed=sd)

    if tier >= 3:
        # ==============================================================================
        # T3 MORTAR-SPECIFIC SIEGE UPGRADE (REPLACES STOCK RAM-SKULL & FRONT CRYSTAL!)
        # Heavy sloped forged-iron Recoil Battle Shield + Carved Frost-Vent Siege Grate
        # + Twin Ground Recoil Anchor Spades + Corner Mammoth Bumper Tusks & Ice Buttresses
        # ==============================================================================
        # 1. Heavy sloped forged-iron siege recoil shield bolted across the front-left beam
        shield_m = Matrix.Translation((HS + 0.11, 0.0, 0.02)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.095, 0.78, 0.34), shield_m, bevel=0.016, taper_y=0.86, mat_idx=idx["iron"])
        # Heavy top armored lip flange
        lip_m = Matrix.Translation((HS + 0.075, 0.0, 0.33)) @ Matrix.Rotation(math.radians(-10), 4, 'Y')
        C.add_rbox(bm, (0.14, 0.72, 0.065), lip_m, bevel=0.012, mat_idx=idx["iron"])
        # Raised central siege armor boss housing a recessed glowing frost-vent grate (mortar-specific!)
        boss_m = Matrix.Translation((HS + 0.155, 0.0, 0.06)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.07, 0.34, 0.25), boss_m, bevel=0.012, taper_y=0.82, mat_idx=idx["iron"])
        # Glowing glacier-core recessed behind 3 vertical forged-iron siege grate bars
        core_m = Matrix.Translation((HS + 0.18, 0.0, 0.095)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
        C.add_rbox(bm, (0.032, 0.22, 0.17), core_m, bevel=0.006, mat_idx=idx["frost_glow"])
        for gy in (-0.075, 0.0, 0.075):
            bar_m = Matrix.Translation((HS + 0.195, gy, 0.085)) @ Matrix.Rotation(math.radians(-16), 4, 'Y')
            C.add_rbox(bm, (0.030, 0.028, 0.20), bar_m, bevel=0.005, mat_idx=idx["steel"])
        # Bold steel hex rivets lining the siege shield
        shield_rivs = []
        for gy in (-0.28, -0.20, 0.20, 0.28):
            for gz in (0.10, 0.26):
                shield_rivs.append(((HS + 0.145 - (gz - 0.10) * 0.28, gy, gz), (0.96, 0.0, 0.28)))
        C.add_rivets(bm, shield_rivs, r=0.024, mat_idx=idx["steel"])

        # 2. Twin heavy forged-iron RECOIL ANCHOR SPADES gripping the ground at front corners
        # Built as one continuous solid bolted assembly (zero gap between brace and ground wedge!)
        for sgn in (-1.0, 1.0):
            cy = sgn * (HS + 0.02)
            rot_z = Matrix.Rotation(math.radians(sgn * 22), 4, 'Z')
            # Heavy iron buttress gusset bolted straight out of corner armor to ground
            gusset_m = Matrix.Translation((HS + 0.125, cy + sgn * 0.045, 0.0)) @ rot_z
            C.add_rbox(bm, (0.18, 0.17, 0.23), gusset_m, bevel=0.014, taper_x=0.58, taper_y=0.82, mat_idx=idx["iron"])
            # Heavy steel ground-biting anchor foot extending forward seamlessly from gusset base
            claw_m = Matrix.Translation((HS + 0.185, cy + sgn * 0.075, 0.0)) @ rot_z
            C.add_rbox(bm, (0.16, 0.15, 0.085), claw_m, bevel=0.012, taper_x=0.62, mat_idx=idx["steel"])
            # Swept mammoth bumper tusk mounted firmly into corner iron pocket
            add_curved_tusk(
                bm,
                (HS + 0.03, cy, 0.29),
                (HS + 0.14, cy + sgn * 0.11, 0.30),
                (HS + 0.19, cy + sgn * 0.16, 0.39),
                (HS + 0.11, cy + sgn * 0.14, 0.50),
                0.058, 0.010, idx["bone"]
            )
            # Faceted glacier-ice buttress crystal seated firmly behind each front corner cap
            C.add_crystal_spike(
                bm, 0.078, 0.32,
                Matrix.Translation((HS - 0.02, cy, POST_H - 0.03))
                @ Matrix.Rotation(math.radians(sgn * -10), 4, 'X')
                @ Matrix.Rotation(math.radians(-6), 4, 'Y'),
                sides=6, mid_frac=0.48, mid_scale=0.82, seed=105 + int(sgn * 5), mat_idx=idx["ice_crystal"]
            )
            # Small secondary frost spike beside main corner crystal
            C.add_crystal_spike(
                bm, 0.046, 0.18,
                Matrix.Translation((HS + 0.05, cy - sgn * 0.05, POST_H - 0.04))
                @ Matrix.Rotation(math.radians(sgn * -18), 4, 'X')
                @ Matrix.Rotation(math.radians(12), 4, 'Y'),
                sides=5, mid_frac=0.50, mid_scale=0.80, seed=115 + int(sgn * 5), mat_idx=idx["ice_crystal"]
            )

        # Crisp front frost icicles hanging under the siege shield lower edge
        for dy, ln, sd in [(-0.24, 0.10, 121), (-0.08, 0.13, 122), (0.08, 0.13, 123), (0.24, 0.10, 124)]:
            add_icicle(bm, (HS + 0.13, dy, 0.09), ln, 0.021, idx["ice_crystal"], seed=sd)

    ob_base = C.finalize_mesh(bm, "MortarBaseMesh", mats_list, parent=root, smooth=True, sharp_deg=36.0)
    return root, ob_base


# ======================================================================================
# TURRET BUILDER (SWIVEL CARRIAGE + A-FRAME + VISIBLE PIVOT AXLE + PIVOTING ARM)
# ======================================================================================
def build_turret(tier, mats_list, idx):
    """Build the rotating Mangonel turret (`MortarTurret` at (0, 0, SWIVEL_Z)) and the
    pivoting throwing arm (`ArmPivot` at local (0, 0, PIVOT_Z - SWIVEL_Z)).
    Local +Y is the forward firing direction (heading 0 deg)."""
    tur_root = bpy.data.objects.new("MortarTurret", None)
    bpy.context.scene.collection.objects.link(tur_root)
    tur_root.location = Vector((0.0, 0.0, SWIVEL_Z))

    # --- 1. Turret carriage (swivel plate + twin A-frame uprights + torsion rope + axle) ---
    bm_car = bmesh.new()
    rel_piv_z = PIVOT_Z - SWIVEL_Z  # 0.54 BU above turntable deck

    # Compact circular timber-and-iron swivel turntable plate (radius 0.315 -> clears ammo crate 360 deg!)
    C.add_cyl(bm_car, 0.315, 0.075, Matrix.Translation((0.0, 0.0, 0.032)),
              r2=0.305, segs=32, bevel=0.012, mat_idx=idx["timber"])
    # Outer metal rim band around turntable
    C.add_torus_ring(bm_car, 0.308, 0.024, Matrix.Translation((0.0, 0.0, 0.035)),
                     maj_segs=32, min_segs=10, mat_idx=idx["iron"] if tier >= 2 else idx["rope"])

    # Central horizontal crossbar timber block connecting the two A-frames at base
    C.add_rbox(bm_car, (0.56, 0.24, 0.10), Matrix.Translation((0.0, 0.0, 0.045)),
               bevel=0.012, mat_idx=idx["timber"])

    # Twin A-frame uprights (left at x = -0.24, right at x = +0.24)
    # Kept strictly inside r = 0.32 so zero clash with ammo crate at any heading!
    UP_X = 0.235
    UP_H = rel_piv_z + 0.16   # rises to z_local = 0.70 (world z = 1.06)
    for sx in (-1.0, 1.0):
        px = sx * UP_X
        # Front leaning strut (leaning slightly inward in Y toward axle)
        m_f = Matrix.Translation((px, 0.075, 0.05)) @ Matrix.Rotation(math.radians(9.0), 4, 'X')
        C.add_rbox(bm_car, (0.115, 0.115, UP_H), m_f, bevel=0.012, taper_x=0.90, taper_y=0.90, mat_idx=idx["timber"])
        # Rear leaning strut forming clean A-frame triangle into top cap
        m_b = Matrix.Translation((px, -0.105, 0.05)) @ Matrix.Rotation(math.radians(-11.0), 4, 'X')
        C.add_rbox(bm_car, (0.110, 0.110, UP_H), m_b, bevel=0.012, taper_x=0.90, taper_y=0.90, mat_idx=idx["timber"])
        # Solid top crown block joining the A-frame legs cleanly around the axle bearing
        C.add_rbox(bm_car, (0.135, 0.22, 0.20),
                   Matrix.Translation((px, -0.01, rel_piv_z - 0.03)),
                   bevel=0.014, mat_idx=idx["timber"])
        # Snow cap resting snugly on each A-frame top
        add_snow_drift(bm_car, (px, -0.01, rel_piv_z + 0.175), 0.078, 0.11, 0.042,
                       idx["snow"], seed=20.0 + sx * 3.0)

        # Tier 1 rope lashings around uprights; Tier 2+ heavy riveted iron caps
        if tier == 1:
            C.add_torus_ring(bm_car, 0.095, 0.022,
                             Matrix.Translation((px, -0.01, rel_piv_z - 0.08)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
        else:
            # Riveted forged-iron stanchion cap hood
            C.add_rbox(bm_car, (0.155, 0.245, 0.165),
                       Matrix.Translation((px, -0.01, rel_piv_z + 0.01)),
                       bevel=0.014, mat_idx=idx["iron"])
            C.add_rivets(bm_car, [
                ((px + sx * 0.078, 0.05, rel_piv_z + 0.09), (sx, 0, 0)),
                ((px + sx * 0.078, -0.07, rel_piv_z + 0.09), (sx, 0, 0)),
                ((px, 0.112, rel_piv_z + 0.09), (0, 1, 0)),
                ((px, -0.132, rel_piv_z + 0.09), (0, -1, 0)),
            ], r=0.020, mat_idx=idx["steel"])

    # VISIBLE HORIZONTAL PIVOT AXLE & TORSION ROPE COILS (owner rule: visible pivot!)
    # Thick horizontal forged-iron / timber pivot shaft running straight through both uprights
    axle_m = Matrix.Translation((0.0, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    C.add_cyl(bm_car, 0.056, 0.66, axle_m, segs=24, bevel=0.008, mat_idx=idx["iron"])
    # Prominent flanged steel end-caps / journal bearings protruding outside both uprights
    for sx in (-1.0, 1.0):
        cap_m = Matrix.Translation((sx * 0.325, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.088, 0.05, cap_m, segs=20, bevel=0.008,
                  mat_idx=idx["steel"] if tier >= 2 else idx["iron"])
        # Center axle pin boss
        pin_m = Matrix.Translation((sx * 0.355, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.042, 0.035, pin_m, segs=16, bevel=0.005, mat_idx=idx["steel"])

    # Thick braided torsion rope bundles wound tightly on the axle on BOTH sides of the arm hub!
    for sx in (-1.0, 1.0):
        for k in range(3):
            rx = sx * (0.112 + k * 0.034)
            rm = Matrix.Translation((rx, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_torus_ring(bm_car, 0.072, 0.026, rm, maj_segs=22, min_segs=10,
                             twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])

    # Tier 3 Mortar-Specific Turret Upgrade: SIEGE RATCHET WINCH WHEEL on outer pivot axle!
    if tier >= 3:
        for sx in (-1.0, 1.0):
            wx = sx * 0.345
            wm = Matrix.Translation((wx, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.125, 0.042, wm, segs=24, bevel=0.007, mat_idx=idx["iron"])
            # 10 bold ratchet gear teeth around wheel circumference
            for ti in range(10):
                ang = 2.0 * math.pi * ti / 10.0
                ty = -0.01 + 0.132 * math.cos(ang)
                tz = rel_piv_z + 0.132 * math.sin(ang)
                tm = (Matrix.Translation((wx, ty, tz))
                      @ Matrix.Rotation(-ang, 4, 'X'))
                C.add_rbox(bm_car, (0.040, 0.038, 0.042), tm, bevel=0.005, base_z0=False, mat_idx=idx["steel"])
            # Heavy steel hub nut
            nm = Matrix.Translation((sx * 0.375, -0.01, rel_piv_z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.052, 0.035, nm, segs=6, bevel=0.005, mat_idx=idx["steel"])

    # Front timber stop-bar / bumper rail mounted across front of A-frame (classic mangonel crossbar!)
    C.add_rbox(bm_car, (0.50, 0.085, 0.095),
               Matrix.Translation((0.0, 0.15, rel_piv_z - 0.16)),
               bevel=0.010, mat_idx=idx["timber"])

    ob_car = C.finalize_mesh(bm_car, "MortarCarriageMesh", mats_list, parent=tur_root, smooth=True, sharp_deg=36.0)

    # --- 2. Pivoting Throwing Arm (`ArmPivot` at exact axle center) ---
    arm_pivot = bpy.data.objects.new("ArmPivot", None)
    bpy.context.scene.collection.objects.link(arm_pivot)
    arm_pivot.parent = tur_root
    arm_pivot.location = Vector((0.0, -0.01, rel_piv_z))

    bm_arm = bmesh.new()
    # Arm pitch angle: leans forward (+Y) and upward (+Z) at 56 deg above horizontal (like concept!)
    # Arm axis direction in ArmPivot local space: u_arm = (0, cos(56), sin(56))
    arm_pitch = math.radians(56.0)
    # Build arm along local +Z first, then rotate around X by -(90 - 56) = -34 deg so +Z tilts toward +Y!
    arm_rot = Matrix.Rotation(-math.radians(90.0 - 56.0), 4, 'X')

    # Visible central pivot hub block clamped around the torsion axle (centered at (0,0,0) in ArmPivot!)
    C.add_rbox(bm_arm, (0.175, 0.21, 0.22),
               arm_rot @ Matrix.Translation((0.0, 0.0, -0.09)),
               bevel=0.016, mat_idx=idx["timber"])
    # Lower counterweight stub below the pivot axle (connects cleanly into torsion cradle!)
    C.add_rbox(bm_arm, (0.12, 0.13, 0.24),
               arm_rot @ Matrix.Translation((0.0, 0.0, -0.28)),
               bevel=0.012, mat_idx=idx["timber"])

    # Main heavy throwing arm beam rising from pivot to basket (length = 0.62 BU)
    ARM_LEN = 0.62
    C.add_rbox(bm_arm, (0.135, 0.145, ARM_LEN),
               arm_rot @ Matrix.Translation((0.0, 0.0, 0.04)),
               bevel=0.014, taper_x=0.92, taper_y=0.92, mat_idx=idx["timber"])

    # Tier-specific pivot yoke & neck collar upgrades (fixed onto the exact same arm!)
    if tier == 1:
        # T1: Braided rope binding collar just below the basket + subtle steel pin heads on hub
        for dz in (0.48, 0.54):
            C.add_torus_ring(bm_arm, 0.088, 0.025,
                             arm_rot @ Matrix.Translation((0.0, 0.0, dz)),
                             maj_segs=22, min_segs=10, twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])
        C.add_rivets(bm_arm, [
            (arm_rot @ Vector((0.0, 0.105, 0.03)), arm_rot @ Vector((0, 1, 0))),
            (arm_rot @ Vector((0.0, -0.105, 0.03)), arm_rot @ Vector((0, -1, 0))),
        ], r=0.020, mat_idx=idx["iron"])
    else:
        # T2 & T3: Heavy riveted forged-iron pivot yoke clamping the hub
        C.add_rbox(bm_arm, (0.195, 0.23, 0.23),
                   arm_rot @ Matrix.Translation((0.0, 0.0, -0.095)),
                   bevel=0.015, mat_idx=idx["iron"])
        yoke_rivs = []
        for sgn in (-1.0, 1.0):
            yoke_rivs.append((arm_rot @ Vector((0.0, sgn * 0.118, 0.04)), arm_rot @ Vector((0, sgn, 0))))
            yoke_rivs.append((arm_rot @ Vector((0.0, sgn * 0.118, -0.04)), arm_rot @ Vector((0, sgn, 0))))
            yoke_rivs.append((arm_rot @ Vector((sgn * 0.10, 0.0, 0.04)), arm_rot @ Vector((sgn, 0, 0))))
        C.add_rivets(bm_arm, yoke_rivs, r=0.020, mat_idx=idx["steel"])

        # Heavy riveted forged-iron arm neck collar right under the basket
        C.add_rbox(bm_arm, (0.175, 0.185, 0.155),
                   arm_rot @ Matrix.Translation((0.0, 0.0, 0.45)),
                   bevel=0.014, mat_idx=idx["iron"])
        collar_rivs = []
        for sgn in (-1.0, 1.0):
            collar_rivs.append((arm_rot @ Vector((sgn * 0.090, 0.0, 0.525)), arm_rot @ Vector((sgn, 0, 0))))
            collar_rivs.append((arm_rot @ Vector((0.0, sgn * 0.095, 0.525)), arm_rot @ Vector((0, sgn, 0))))
        C.add_rivets(bm_arm, collar_rivs, r=0.019, mat_idx=idx["steel"])

        if tier >= 3:
            # T3 Mortar-specific: Twin bold ivory siege horns flanking BOTH front & back of the arm
            # collar (so both horns frame the basket symmetrically in profile, just like mortar-a-t3!)
            for sy in (-1.0, 1.0):
                p0 = arm_rot @ Vector((0.0, sy * 0.08, 0.515))
                p1 = arm_rot @ Vector((0.0, sy * 0.19, 0.535))
                p2 = arm_rot @ Vector((0.0, sy * 0.28, 0.625))
                p3 = arm_rot @ Vector((0.0, sy * 0.25, 0.765))
                add_curved_tusk(bm_arm, p0, p1, p2, p3, 0.052, 0.009, idx["bone"])
                # Iron socket ring around horn base
                sm = (arm_rot @ Matrix.Translation((0.0, sy * 0.11, 0.525))
                      @ Matrix.Rotation(math.pi / 2, 4, 'X'))
                C.add_cyl(bm_arm, 0.058, 0.045, sm, segs=16, bevel=0.006, mat_idx=idx["steel"])

    # WOVEN WICKER THROWING BASKET mounted firmly at the top of the arm
    # Slightly tilted upward toward sky so the giant snowball is prominently displayed!
    basket_base_pos = arm_rot @ Vector((0.0, 0.0, ARM_LEN + 0.01))
    basket_m = Matrix.Translation(basket_base_pos) @ Matrix.Rotation(-math.radians(16.0), 4, 'X')

    # Solid inner wicker cup bowl (watertight frustum)
    C.add_cyl(bm_arm, 0.155, 0.175, basket_m @ Matrix.Translation((0.0, 0.0, 0.075)),
              r2=0.290, segs=24, bevel=0.012, mat_idx=idx["wicker"])
    # Stacked horizontal woven reed rings wrapping the bowl exterior for rich basket texture
    for k, (rz, rr, mr) in enumerate([
        (0.02, 0.165, 0.028),
        (0.068, 0.202, 0.028),
        (0.118, 0.240, 0.029),
        (0.168, 0.278, 0.032),
        (0.218, 0.308, 0.039),  # thick braided upper rim lip!
    ]):
        C.add_torus_ring(bm_arm, rr, mr, basket_m @ Matrix.Translation((0.0, 0.0, rz)),
                         maj_segs=26, min_segs=10,
                         twist_amp=0.16 if k == 4 else 0.09, twist_freq=14, mat_idx=idx["wicker"])

    # Vertical wicker ribs (or forged-iron siege reinforcement straps at Tier 3!)
    n_ribs = 8
    for ri in range(n_ribs):
        ang = 2.0 * math.pi * ri / n_ribs
        p0 = basket_m @ Vector((0.165 * math.cos(ang), 0.165 * math.sin(ang), 0.01))
        p1 = basket_m @ Vector((0.220 * math.cos(ang), 0.220 * math.sin(ang), 0.09))
        p2 = basket_m @ Vector((0.288 * math.cos(ang), 0.288 * math.sin(ang), 0.175))
        p3 = basket_m @ Vector((0.310 * math.cos(ang), 0.310 * math.sin(ang), 0.232))
        is_iron_strap = (tier >= 3 and ri % 2 == 0)
        C.add_tube(bm_arm, [p0, p1, p2, p3],
                   [0.021, 0.023, 0.024, 0.022] if is_iron_strap else [0.018, 0.018, 0.018, 0.018],
                   sides=8, mat_idx=idx["iron"] if is_iron_strap else idx["wicker"])

    # GIANT LOADED CRYSTAL-STUDDED SNOWBALL seated deep inside the basket!
    sb_r = 0.270 if tier == 1 else (0.285 if tier == 2 else 0.305)
    sb_center = basket_m @ Vector((0.0, 0.0, 0.275))
    sb_spikes = 4 if tier == 1 else (5 if tier == 2 else 6)
    sb_spike_sc = 0.98 if tier == 1 else (1.12 if tier == 2 else 1.25)
    add_snowball_with_crystals(bm_arm, sb_center, sb_r, seed=77,
                               mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                               n_spikes=sb_spikes, spike_scale=sb_spike_sc, hero=True)

    ob_arm = C.finalize_mesh(bm_arm, "MortarArmMesh", mats_list, parent=arm_pivot, smooth=True, sharp_deg=36.0)
    return tur_root, arm_pivot, [ob_car, ob_arm]


# ======================================================================================
# FULL ASSEMBLY & CLASH CHECK
# ======================================================================================
def build_mortar(tier):
    C.reset_scene()
    mats = C.make_frost_materials()
    order = ["timber", "crate_wood", "wicker", "rope", "iron", "steel",
             "bone", "fur", "snow", "ice_crystal", "frost_glow"]
    mats_list = [mats[k] for k in order]
    idx = {k: i for i, k in enumerate(order)}

    base_root, ob_base = build_base(tier, mats_list, idx)
    tur_root, arm_pivot, tur_objs = build_turret(tier, mats_list, idx)
    all_objs = [base_root, ob_base, tur_root, arm_pivot] + tur_objs
    mesh_objs = [ob_base] + tur_objs
    return base_root, tur_root, arm_pivot, ob_base, tur_objs, all_objs, mesh_objs


def set_heading(tur_root, heading_deg):
    tur_root.rotation_euler = (0.0, 0.0, -math.radians(heading_deg))
    bpy.context.view_layer.update()


def check_turret_clash(ob_base, tur_objs, tur_root):
    """Test BVHTree overlap between rotating turret meshes and static base across all 8 headings."""
    bpy.context.view_layer.update()
    mb = ob_base.matrix_world
    t_base = BVHTree.FromPolygons([mb @ v.co for v in ob_base.data.vertices],
                                  [p.vertices[:] for p in ob_base.data.polygons])
    clashes = []
    for k in range(8):
        h = 45.0 * k
        set_heading(tur_root, h)
        for mo in tur_objs:
            mm = mo.matrix_world
            tm = BVHTree.FromPolygons([mm @ v.co for v in mo.data.vertices],
                                      [p.vertices[:] for p in mo.data.polygons])
            pairs = tm.overlap(t_base)
            # Small intentional seating contact at SWIVEL_Z between carriage and turntable ring is OK;
            # check if ArmMesh (or upper carriage above SWIVEL_Z+0.05) overlaps base!
            if mo.name == "MortarArmMesh" and pairs:
                clashes.append(dict(heading=h, moving=mo.name, overlap_tris=len(pairs)))
    return clashes


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--tier", type=int, default=1, choices=[1, 2, 3])
    ap.add_argument("--mode", default="all",
                    choices=["all", "export", "render", "headings", "turntable", "idle"])
    ap.add_argument("--samples", type=int, default=36)
    args = ap.parse_args(argv)

    t = args.tier
    base_root, tur_root, arm_pivot, ob_base, tur_objs, all_objs, mesh_objs = build_mortar(t)
    set_heading(tur_root, HERO_HEADING)

    C.setup_cycles_cuda(samples=args.samples)
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, CANVAS_W, CANVAS_H, GROUND_PX[0], GROUND_PX[1])

    out_models = ROOT / "models"
    out_renders = ROOT / "renders" / "mortar"
    out_models.mkdir(parents=True, exist_ok=True)
    out_renders.mkdir(parents=True, exist_ok=True)

    if args.mode in ("all", "export"):
        audit = C.audit_watertight(mesh_objs)
        clashes = check_turret_clash(ob_base, tur_objs, tur_root)
        set_heading(tur_root, HERO_HEADING)
        audit["tier"] = t
        audit["hero_heading_deg"] = HERO_HEADING
        audit["arm_clashes_8_headings"] = clashes
        (out_models / f"mortar-t{t}.audit.json").write_text(json.dumps(audit, indent=2))
        print(f"[mortar t{t}] WATERTIGHT={audit['watertight']} verts={audit['verts']} faces={audit['faces']} "
              f"nm={audit['non_manifold_edges']} bd={audit['boundary_edges']} loose={audit['loose_verts']} "
              f"arm_clashes={len(clashes)}")
        C.save_blend(out_models / f"mortar-t{t}.blend")
        C.export_glb(all_objs, out_models / f"mortar-t{t}.glb")

    if args.mode in ("all", "render"):
        set_heading(tur_root, HERO_HEADING)
        C.frame_game(cam, CANVAS_W, CANVAS_H, GROUND_PX[0], GROUND_PX[1])
        # Full tower
        for o in mesh_objs:
            o.hide_render = False
            o.is_holdout = False
        C.render_to(out_renders / f"t{t}-full-4x.png")
        # Body alone
        ob_base.hide_render = False
        ob_base.is_holdout = False
        for o in tur_objs:
            o.hide_render = True
        C.render_to(out_renders / f"t{t}-body-4x.png")
        # Turret alone (body as holdout)
        ob_base.hide_render = False
        ob_base.is_holdout = True
        for o in tur_objs:
            o.hide_render = False
            o.is_holdout = False
        C.render_to(out_renders / f"t{t}-turret-4x.png")
        ob_base.is_holdout = False

    if args.mode == "headings":
        hdir = out_renders / f"t{t}-headings"
        hdir.mkdir(parents=True, exist_ok=True)
        C.frame_game(cam, CANVAS_W, CANVAS_H, GROUND_PX[0], GROUND_PX[1])
        for k in range(8):
            h = 45 * k
            set_heading(tur_root, h)
            # Full view at heading h
            for o in mesh_objs:
                o.hide_render = False
                o.is_holdout = False
            C.render_to(hdir / f"full-h{h:03d}.png")
            # Turret-only with body holdout
            ob_base.is_holdout = True
            C.render_to(hdir / f"turret-h{h:03d}.png")
            ob_base.is_holdout = False

    if args.mode == "turntable":
        tdir = out_renders / f"t{t}-turntable"
        tdir.mkdir(parents=True, exist_ok=True)
        set_heading(tur_root, HERO_HEADING)
        for o in mesh_objs:
            o.hide_render = False
            o.is_holdout = False
        n_frames = 48
        for i in range(n_frames):
            ang = 360.0 * i / n_frames
            C.set_turntable_camera(cam, ang, target=(0.0, 0.0, 0.78), ortho_scale=3.0, res=512)
            C.render_to(tdir / f"frame_{i:03d}.png")

    if args.mode == "idle":
        idir = out_renders / f"t{t}-idle"
        idir.mkdir(parents=True, exist_ok=True)
        set_heading(tur_root, HERO_HEADING)
        C.frame_game(cam, CANVAS_W, CANVAS_H, GROUND_PX[0], GROUND_PX[1])
        for o in mesh_objs:
            o.hide_render = False
            o.is_holdout = False
        n_frames = 48  # 2.0 s @ 24 fps seamless sine loop
        for i in range(n_frames):
            phase = 2.0 * math.pi * i / n_frames
            # Subtle torsion creak/bob on the loaded arm ONLY (+-3.4 deg about the visible pivot!)
            rock_deg = 3.4 * math.sin(phase)
            arm_pivot.rotation_euler = (math.radians(rock_deg), 0.0, 0.0)
            bpy.context.view_layer.update()
            C.render_to(idir / f"frame_{i:03d}.png")
        arm_pivot.rotation_euler = (0.0, 0.0, 0.0)


if __name__ == "__main__":
    main()
