"""mortar_prod.py — Round 4 Production Snowball Mortar (Tiers 1, 2, 3).

Folds owner's Round 3 picks into the production Mortar:
  - Reload: Concept B (Flash-Freeze in Bucket: frost vortex + converging ice motes condense
    a fresh crystal snowball inside the cocked bucket; side ammo crate stays as Round 1 decoration).
  - Timber: Warmer wood (+6-8% rendered saturation) on EVERY wooden part across all 3 tiers
    (timber sled/frame/arm, crate wood, exterior & interior woven wicker).
  - Corrected catapult motion (Round 3): cocked back (+64 deg) -> explosive forward whip (+64 -> -14 deg)
    -> hard stop on visible overhead front crossbar (T1 rope-padded, T2 iron-strapped + rope cushion,
    T3 heavy riveted iron bumper) -> hollow concave empty wicker bucket -> crank back down -> flash-freeze.
  - Watertight T1/T2/T3 .blend + .glb exports (strictly additive single-base-model hierarchy;
    T2/T3 lower crate icicles trimmed above z = 0).

Modes:
  --mode export     Save models/mortar-t<T>.blend, .glb, .audit.json + hero 4x loaded+cocked still
  --mode throw8     Render T3 Step-2 throw (with ball in flight) at 8 headings (0,45,...,315)
  --mode h330       Render 60-frame 4x loop at heading 330 (with ball in flight) for 1x+2x MP4
  --mode prod32     Render 32-heading game sequences under renders/mortar/prod/t<T>/h<00..31>/
                    (at exact @2x game scale PPU=75, 220x240, ball hidden from release_frame=12 onward
                    because the game spawns its own projectile there) + writes aim.json data.
"""
import argparse
import json
import math
import shutil
import sys
import time
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import common3d as C  # noqa: E402
import mortar_3d as M  # noqa: E402
import mortar_fire_cycle as R2  # noqa: E402

SWIVEL_Z = M.SWIVEL_Z           # 0.36 BU
PIVOT_Z = M.PIVOT_Z             # 0.90 BU
REL_PIV_Z = PIVOT_Z - SWIVEL_Z  # 0.54 BU
ARM_LEN = 0.58

COCKED_DEG = 64.0     # Loaded & cocked back (bucket low behind pivot, away from aim)
STOP_DEG = -14.0      # Slammed forward & up against overhead front crossbar stop
HERO_HEADING = 330.0  # Hero profile heading for 2.5 s loops and tier stills

N_FRAMES = 60         # 2.50 s @ 24 fps seamless loop
RELEASE_FRAME = 12    # 0-indexed frame where snowball leaves the bucket (game spawns projectile here)

# 4x review / loop canvas (PPU = 150 px/BU)
CANVAS_4X = (480, 520)
GROUND_4X = (230, 425)

# @2x production game sprite canvas (PPU = 75 px/BU, matching real cannontower @2x sprites)
PROD_PPU = C.S2       # 75.0 px/BU
CANVAS_PROD = (220, 240)
GROUND_PROD = (110, 185)


# ======================================================================================
# WARMER WOOD MATERIALS (+6-8% RENDERED SATURATION ON EVERY WOODEN PART)
# ======================================================================================
def make_prod_materials():
    """Clone shared Frostmaw materials and warm EVERY wooden material (+6-8% rendered sat)."""
    mats = C.make_frost_materials()
    mats.update(R2.make_extra_materials())

    # 1. Heavy Timber (sled, deck, corner posts, A-frame, throwing arm, crossbar)
    b = C.MatBuilder("MatTimberWarmProd")
    vc = b.coords(scale=(1.2, 1.2, 6.5))
    grain = b.noise(vc, 5.0, detail=8.0, rough=0.68, dist=0.55)
    col = b.ramp(grain, [
        (0.22, C.srgb(68, 30, 12)),
        (0.52, C.srgb(118, 56, 20)),
        (0.78, C.srgb(160, 82, 30)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.25, ao_dark=0.38, edge_bright=0.10)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.67
    b.bump(grain, strength=0.30, dist=0.014)
    mats["timber"] = b.m

    # 2. Crate Wood (warm weathered cedar/pine slats)
    b = C.MatBuilder("MatCrateWoodWarmProd")
    vc = b.coords(scale=(4.0, 1.5, 4.5))
    grain = b.noise(vc, 6.0, detail=7.0, rough=0.65, dist=0.40)
    col = b.ramp(grain, [
        (0.22, C.srgb(116, 56, 18)),
        (0.55, C.srgb(174, 98, 32)),
        (0.82, C.srgb(210, 130, 46)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.20, ao_dark=0.42, edge_bright=0.08)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.63
    b.bump(grain, strength=0.26, dist=0.012)
    mats["crate_wood"] = b.m

    # 3. Woven Wicker Basket Exterior (warmer golden-brown reeds)
    b = C.MatBuilder("MatWickerWarmProd")
    vc = b.coords(scale=(9.0, 9.0, 9.0))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='Z')
    wv.inputs["Scale"].default_value = 7.0
    wv.inputs["Distortion"].default_value = 2.2
    b.link(vc, wv.inputs["Vector"])
    nz = b.noise(vc, 9.0, detail=6.0, rough=0.62)
    col = b.ramp(wv.outputs["Fac"], [
        (0.18, C.srgb(90, 42, 13)),
        (0.55, C.srgb(156, 82, 26)),
        (0.88, C.srgb(198, 118, 44)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.38, edge_bright=0.07)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.69
    b.bump(b.mix(wv.outputs["Fac"], nz, 0.35), strength=0.38, dist=0.015)
    mats["wicker"] = b.m

    # 4. Hollow Wicker Basket Interior (deep shaded warm brown so empty state pops sharply)
    b = C.MatBuilder("MatWickerInnerWarmProd")
    vc = b.coords(scale=(10.0, 10.0, 10.0))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='Z')
    wv.inputs["Scale"].default_value = 8.0
    wv.inputs["Distortion"].default_value = 2.0
    b.link(vc, wv.inputs["Vector"])
    col = b.ramp(wv.outputs["Fac"], [
        (0.20, C.srgb(42, 18, 7)),
        (0.75, C.srgb(74, 36, 13)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.22, ao_dark=0.28, edge_bright=0.0)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.84
    b.bump(wv.outputs["Fac"], strength=0.35, dist=0.014)
    mats["wicker_inner"] = b.m

    return mats


# ======================================================================================
# PRODUCTION MORTAR BUILDER (TIERS 1 / 2 / 3 — STRICTLY ADDITIVE, CONCEPT B FLASH-FREEZE)
# ======================================================================================
def build_prod_mortar(tier, include_vortex=True):
    """Build production Snowball Mortar (T1, T2, or T3) with:
      - Round 1 additive base & side decorative ammo crate (no crate swing/flipper/hopper)
      - Warmer wooden materials on every wooden part
      - Overhead front crossbar stop: T1 rope-padded, T2 iron-clamped + rope cushion, T3 full iron bumper
      - Arm built along +Z, default posed cocked back (+64 deg), hollow concave wicker basket
      - Separate HeroSnowball (snow + ice crystal child meshes) + Concept B FrostVortex rig
    """
    C.reset_scene()
    mats = make_prod_materials()
    order = ["timber", "crate_wood", "wicker", "wicker_inner", "rope", "iron", "steel",
             "bone", "fur", "snow", "ice_crystal", "frost_glow", "frost_vortex"]
    mats_list = [mats[k] for k in order]
    idx = {k: i for i, k in enumerate(order)}

    # --- 1. Base (`MortarBase`) ---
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

    # Swivel ring
    C.add_cyl(bm, 0.36, 0.07, Matrix.Translation((0.0, 0.0, 0.325)),
              r2=0.34, segs=32, bevel=0.012, mat_idx=idx["iron"] if tier >= 2 else idx["timber"])
    C.add_cyl(bm, 0.31, 0.03, Matrix.Translation((0.0, 0.0, 0.36)),
              r2=0.31, segs=32, bevel=0.006, mat_idx=idx["steel"] if tier >= 2 else idx["iron"])

    # Side wooden ammo crate (Round 1 front-right decoration, fixed to body)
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

    # Decorative spare snowballs piled inside the crate (static in Concept B!)
    spare_scale = 0.88 if tier == 1 else (1.02 if tier == 2 else 1.18)
    M.add_snowball_with_crystals(bm, (crate_c.x + 0.13, crate_c.y + 0.02, 0.35), 0.155,
                                 seed=11, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                 n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    M.add_snowball_with_crystals(bm, (crate_c.x - 0.14, crate_c.y + 0.03, 0.34), 0.150,
                                 seed=23, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                 n_spikes=2 if tier == 1 else 3, spike_scale=spare_scale)
    M.add_snowball_with_crystals(bm, (crate_c.x - 0.01, crate_c.y - 0.03, 0.50), 0.155,
                                 seed=37, mat_snow=idx["snow"], mat_ice=idx["ice_crystal"],
                                 n_spikes=3, spike_scale=spare_scale)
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

    # Snow drifts
    M.add_snow_drift(bm, (HS, HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=1.2)
    M.add_snow_drift(bm, (HS, -HS, POST_H + 0.01), 0.10, 0.10, 0.045, idx["snow"], seed=2.4)
    M.add_snow_drift(bm, (-HS, -HS, POST_H + 0.01), 0.09, 0.09, 0.04, idx["snow"], seed=3.1)
    M.add_snow_drift(bm, (HS + 0.01, 0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=4.5)
    M.add_snow_drift(bm, (HS + 0.01, -0.22, 0.27), 0.075, 0.14, 0.04, idx["snow"], seed=5.3)
    M.add_snow_drift(bm, (crate_c.x + 0.18, crate_c.y + cd * 0.46, 0.41),
                     0.09, 0.045, 0.032, idx["snow"], seed=6.1)

    # --- Tier-specific additive base upgrades ---
    if tier == 1:
        for cy in (-HS, HS):
            sgn = 1.0 if cy > 0 else -1.0
            C.add_torus_ring(bm, 0.115, 0.028, Matrix.Translation((HS, cy, 0.18)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
            M.add_curved_tusk(bm, (HS + 0.04, cy + sgn * 0.04, 0.22), (HS + 0.12, cy + sgn * 0.09, 0.15),
                              (HS + 0.14, cy + sgn * 0.10, 0.06), (HS + 0.11, cy + sgn * 0.08, 0.015),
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
                          (HS + 0.13, 0.0, 0.04), (HS + 0.11, 0.0, 0.015), 0.036, 0.007, idx["bone"])

    if tier >= 2:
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

        # Hanging crate icicles trimmed cleanly above z = 0.01!
        for ox, ln, rd, sd in [(-0.20, 0.10, 0.022, 81), (0.04, 0.11, 0.025, 82), (0.21, 0.09, 0.020, 83)]:
            M.add_icicle(bm, (crate_c.x + ox, crate_c.y + cd * 0.46, 0.14),
                         ln, rd, idx["ice_crystal"], seed=sd)

    if tier == 2:
        # T2 front-left iron strap + twin horizontal tusks + iron-cradled glacier crystal + 3 icicles
        C.add_rbox(bm, (0.06, 0.66, 0.16),
                   Matrix.Translation((HS + 0.065, 0.0, 0.06)), bevel=0.012, mat_idx=idx["iron"])
        for sgn in (-1.0, 1.0):
            M.add_curved_tusk(
                bm,
                (HS + 0.08, sgn * 0.07, 0.14),
                (HS + 0.16, sgn * 0.18, 0.13),
                (HS + 0.18, sgn * 0.28, 0.15),
                (HS + 0.13, sgn * 0.34, 0.19),
                0.046, 0.010, idx["bone"]
            )
            C.add_rbox(bm, (0.065, 0.055, 0.10),
                       Matrix.Translation((HS + 0.11, sgn * 0.11, 0.10)), bevel=0.008, mat_idx=idx["iron"])
        C.add_crystal_spike(bm, 0.085, 0.26,
                            Matrix.Translation((HS + 0.12, 0.0, 0.12)) @ Matrix.Rotation(math.radians(8), 4, 'Y'),
                            sides=6, mid_frac=0.45, mid_scale=0.86, seed=91, mat_idx=idx["ice_crystal"])
        for dy, ln, sd in [(-0.20, 0.10, 92), (0.0, 0.11, 93), (0.20, 0.10, 94)]:
            M.add_icicle(bm, (HS + 0.11, dy, 0.13), ln, 0.023, idx["ice_crystal"], seed=sd)

    if tier >= 3:
        # T3 Mortar-specific siege upgrade (replaces stock ram-skull & front crystal)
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
        for dy, ln, sd in [(-0.24, 0.08, 121), (-0.08, 0.09, 122), (0.08, 0.09, 123), (0.24, 0.08, 124)]:
            M.add_icicle(bm, (HS + 0.13, dy, 0.11), ln, 0.021, idx["ice_crystal"], seed=sd)

    ob_base = C.finalize_mesh(bm, "MortarBaseMesh", mats_list, parent=base_root, smooth=True, sharp_deg=36.0)

    # --- 2. Turret Carriage (`MortarTurret`) with Tiered Overhead Front Crossbar Stop ---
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
    UP_H = REL_PIV_Z + 0.18
    STOP_Z = REL_PIV_Z + 0.42   # z_local = 0.96 -> crisp overhead front stop crossbar
    STOP_Y = 0.21
    for sx in (-1.0, 1.0):
        px = sx * UP_X
        C.add_rbox(bm_car, (0.105, 0.115, STOP_Z + 0.03),
                   Matrix.Translation((px, STOP_Y, 0.04)), bevel=0.012, taper_x=0.92, taper_y=0.92,
                   mat_idx=idx["timber"])
        m_b = Matrix.Translation((px, -0.105, 0.05)) @ Matrix.Rotation(math.radians(-11.0), 4, 'X')
        C.add_rbox(bm_car, (0.110, 0.110, UP_H), m_b, bevel=0.012, taper_x=0.90, taper_y=0.90, mat_idx=idx["timber"])
        C.add_rbox(bm_car, (0.135, 0.28, 0.20),
                   Matrix.Translation((px, 0.04, REL_PIV_Z - 0.03)), bevel=0.014, mat_idx=idx["timber"])
        M.add_snow_drift(bm_car, (px, STOP_Y, STOP_Z + 0.08), 0.072, 0.078, 0.036, idx["snow"], seed=20.0 + sx * 3.0)

        if tier == 1:
            C.add_torus_ring(bm_car, 0.095, 0.022, Matrix.Translation((px, 0.04, REL_PIV_Z - 0.08)),
                             maj_segs=20, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
            C.add_torus_ring(bm_car, 0.078, 0.022, Matrix.Translation((px, STOP_Y, STOP_Z - 0.01)),
                             maj_segs=18, min_segs=10, twist_amp=0.14, twist_freq=10, mat_idx=idx["rope"])
        elif tier == 2:
            # T2: Riveted iron axle bearing cap + iron post collar strap around stop crossbar joint
            C.add_rbox(bm_car, (0.155, 0.30, 0.165),
                       Matrix.Translation((px, 0.04, REL_PIV_Z + 0.01)), bevel=0.014, mat_idx=idx["iron"])
            C.add_rbox(bm_car, (0.122, 0.132, 0.068),
                       Matrix.Translation((px, STOP_Y, STOP_Z - 0.015)), bevel=0.010, mat_idx=idx["iron"])
            C.add_rivets(bm_car, [
                ((px + sx * 0.078, 0.10, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px + sx * 0.078, -0.04, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px, STOP_Y + 0.068, STOP_Z + 0.02), (0, 1, 0)),
            ], r=0.019, mat_idx=idx["steel"])
        else:
            # T3: Heavy riveted iron axle hood + full iron post cap hoods
            C.add_rbox(bm_car, (0.155, 0.30, 0.165),
                       Matrix.Translation((px, 0.04, REL_PIV_Z + 0.01)), bevel=0.014, mat_idx=idx["iron"])
            C.add_rbox(bm_car, (0.125, 0.135, 0.105),
                       Matrix.Translation((px, STOP_Y, STOP_Z - 0.02)), bevel=0.012, mat_idx=idx["iron"])
            C.add_rivets(bm_car, [
                ((px + sx * 0.078, 0.10, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px + sx * 0.078, -0.04, REL_PIV_Z + 0.09), (sx, 0, 0)),
                ((px, STOP_Y + 0.07, STOP_Z + 0.03), (0, 1, 0)),
            ], r=0.020, mat_idx=idx["steel"])

    # Overhead front stop crossbar (T1 rope-padded, T2 iron-strapped over rope cushion, T3 full iron bumper!)
    C.add_rbox(bm_car, (0.56, 0.105, 0.105),
               Matrix.Translation((0.0, STOP_Y, STOP_Z - 0.03)), bevel=0.014, mat_idx=idx["timber"])
    if tier == 1:
        for bx in (-0.06, 0.0, 0.06):
            C.add_torus_ring(bm_car, 0.062, 0.024,
                             Matrix.Translation((bx, STOP_Y, STOP_Z + 0.02)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
                             maj_segs=18, min_segs=10, twist_amp=0.14, twist_freq=8, mat_idx=idx["rope"])
    elif tier == 2:
        # Fitting in-between: twin braided rope cushion coils flanked/clamped by a riveted iron center band
        for bx in (-0.075, 0.075):
            C.add_torus_ring(bm_car, 0.062, 0.023,
                             Matrix.Translation((bx, STOP_Y, STOP_Z + 0.02)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
                             maj_segs=18, min_segs=10, twist_amp=0.14, twist_freq=8, mat_idx=idx["rope"])
        C.add_rbox(bm_car, (0.11, 0.122, 0.120),
                   Matrix.Translation((0.0, STOP_Y, STOP_Z - 0.038)), bevel=0.011, mat_idx=idx["iron"])
        C.add_rivets(bm_car, [
            ((0.0, STOP_Y + 0.064, STOP_Z + 0.022), (0, 1, 0)),
            ((0.0, STOP_Y - 0.064, STOP_Z + 0.022), (0, -1, 0)),
        ], r=0.018, mat_idx=idx["steel"])
    else:
        C.add_rbox(bm_car, (0.22, 0.125, 0.125),
                   Matrix.Translation((0.0, STOP_Y, STOP_Z - 0.04)), bevel=0.012, mat_idx=idx["iron"])
        C.add_rivets(bm_car, [
            ((-0.07, STOP_Y + 0.065, STOP_Z + 0.02), (0, 1, 0)),
            ((0.07, STOP_Y + 0.065, STOP_Z + 0.02), (0, 1, 0)),
        ], r=0.018, mat_idx=idx["steel"])

    # Horizontal torsion pivot axle + torsion rope bundles + T3 ratchet winches
    axle_m = Matrix.Translation((0.0, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    C.add_cyl(bm_car, 0.056, 0.66, axle_m, segs=24, bevel=0.008, mat_idx=idx["iron"])
    for sx in (-1.0, 1.0):
        cap_m = Matrix.Translation((sx * 0.325, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.088, 0.05, cap_m, segs=20, bevel=0.008, mat_idx=idx["steel"] if tier >= 2 else idx["iron"])
        pin_m = Matrix.Translation((sx * 0.355, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        C.add_cyl(bm_car, 0.042, 0.035, pin_m, segs=16, bevel=0.005, mat_idx=idx["steel"])
    for sx in (-1.0, 1.0):
        for k in range(3):
            rx = sx * (0.112 + k * 0.034)
            rm = Matrix.Translation((rx, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_torus_ring(bm_car, 0.072, 0.026, rm, maj_segs=22, min_segs=10,
                             twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])

    if tier >= 3:
        for sx in (-1.0, 1.0):
            wx = sx * 0.345
            wm = Matrix.Translation((wx, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.125, 0.042, wm, segs=24, bevel=0.007, mat_idx=idx["iron"])
            for ti in range(10):
                ang = 2.0 * math.pi * ti / 10.0
                ty = 0.132 * math.cos(ang)
                tz = REL_PIV_Z + 0.132 * math.sin(ang)
                tm = Matrix.Translation((wx, ty, tz)) @ Matrix.Rotation(-ang, 4, 'X')
                C.add_rbox(bm_car, (0.040, 0.038, 0.042), tm, bevel=0.005, base_z0=False, mat_idx=idx["steel"])
            nm = Matrix.Translation((sx * 0.375, 0.0, REL_PIV_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
            C.add_cyl(bm_car, 0.052, 0.035, nm, segs=6, bevel=0.005, mat_idx=idx["steel"])

    ob_car = C.finalize_mesh(bm_car, "MortarCarriageMesh", mats_list, parent=tur_root, smooth=True, sharp_deg=36.0)

    # --- 3. Throwing Arm (`ArmPivot`) along +Z (default posed COCKED BACK +64 deg) ---
    arm_pivot = bpy.data.objects.new("ArmPivot", None)
    bpy.context.scene.collection.objects.link(arm_pivot)
    arm_pivot.parent = tur_root
    arm_pivot.location = Vector((0.0, 0.0, REL_PIV_Z))
    arm_pivot.rotation_euler = (math.radians(COCKED_DEG), 0.0, 0.0)

    bm_arm = bmesh.new()
    C.add_rbox(bm_arm, (0.175, 0.21, 0.22), Matrix.Translation((0.0, 0.0, -0.09)),
               bevel=0.016, mat_idx=idx["timber"])
    C.add_rbox(bm_arm, (0.12, 0.13, 0.22), Matrix.Translation((0.0, 0.0, -0.26)),
               bevel=0.012, mat_idx=idx["timber"])
    C.add_rbox(bm_arm, (0.135, 0.145, ARM_LEN), Matrix.Translation((0.0, 0.0, 0.04)),
               bevel=0.014, taper_x=0.92, taper_y=0.92, mat_idx=idx["timber"])

    if tier == 1:
        for dz in (0.44, 0.50):
            C.add_torus_ring(bm_arm, 0.088, 0.025, Matrix.Translation((0.0, 0.0, dz)),
                             maj_segs=22, min_segs=10, twist_amp=0.16, twist_freq=10, mat_idx=idx["rope"])
        C.add_rivets(bm_arm, [
            ((0.0, 0.105, 0.03), (0, 1, 0)),
            ((0.0, -0.105, 0.03), (0, -1, 0)),
        ], r=0.020, mat_idx=idx["iron"])
    else:
        # T2 & T3: Riveted forged-iron pivot yoke + riveted arm neck collar
        C.add_rbox(bm_arm, (0.195, 0.23, 0.23), Matrix.Translation((0.0, 0.0, -0.095)),
                   bevel=0.015, mat_idx=idx["iron"])
        yoke_rivs = []
        for sgn in (-1.0, 1.0):
            yoke_rivs.append(((0.0, sgn * 0.118, 0.04), (0, sgn, 0)))
            yoke_rivs.append(((0.0, sgn * 0.118, -0.04), (0, sgn, 0)))
            yoke_rivs.append(((sgn * 0.10, 0.0, 0.04), (sgn, 0, 0)))
        C.add_rivets(bm_arm, yoke_rivs, r=0.020, mat_idx=idx["steel"])

        C.add_rbox(bm_arm, (0.175, 0.185, 0.155), Matrix.Translation((0.0, 0.0, 0.41)),
                   bevel=0.014, mat_idx=idx["iron"])
        collar_rivs = []
        for sgn in (-1.0, 1.0):
            collar_rivs.append(((sgn * 0.090, 0.0, 0.485), (sgn, 0, 0)))
            collar_rivs.append(((0.0, sgn * 0.095, 0.485), (0, sgn, 0)))
        C.add_rivets(bm_arm, collar_rivs, r=0.019, mat_idx=idx["steel"])

        if tier >= 3:
            for sy in (-1.0, 1.0):
                p0 = Vector((0.0, sy * 0.08, 0.475))
                p1 = Vector((0.0, sy * 0.19, 0.495))
                p2 = Vector((0.0, sy * 0.27, 0.585))
                p3 = Vector((0.0, sy * 0.24, 0.720))
                M.add_curved_tusk(bm_arm, p0, p1, p2, p3, 0.052, 0.009, idx["bone"])
                sm = Matrix.Translation((0.0, sy * 0.11, 0.485)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
                C.add_cyl(bm_arm, 0.058, 0.045, sm, segs=16, bevel=0.006, mat_idx=idx["steel"])

    # Hollow woven wicker basket tilted -40 deg around X
    basket_m = Matrix.Translation((0.0, 0.0, ARM_LEN + 0.01)) @ Matrix.Rotation(-math.radians(40.0), 4, 'X')
    R2.add_hollow_wicker_basket(bm_arm, basket_m, tier, idx)

    ob_arm = C.finalize_mesh(bm_arm, "MortarArmMesh", mats_list, parent=arm_pivot, smooth=True, sharp_deg=36.0)

    # BasketSeat empty (exact snowball rest center)
    basket_seat = bpy.data.objects.new("BasketSeat", None)
    bpy.context.scene.collection.objects.link(basket_seat)
    basket_seat.parent = arm_pivot
    basket_seat.location = basket_m @ Vector((0.0, 0.0, 0.265))

    # Hero Snowball (snow + crystal spikes, sized progressively across T1/T2/T3)
    sb_r = 0.265 if tier == 1 else (0.280 if tier == 2 else 0.295)
    sb_spikes = 4 if tier == 1 else (5 if tier == 2 else 6)
    sb_spike_sc = 0.98 if tier == 1 else (1.11 if tier == 2 else 1.24)
    hero_sb, hero_snow, hero_ice = R2.build_snowball_obj("HeroSnowball", sb_r, 77, mats_list, idx,
                                                         n_spikes=sb_spikes, spike_scale=sb_spike_sc, hero=True)
    # Default rest pose: seated cleanly inside the cocked bucket
    bpy.context.view_layer.update()
    hero_sb.location = basket_seat.matrix_world.translation.copy()

    # Concept B Flash-Freeze Frost Vortex rig (only added when rendering animation, omitted from static GLB)
    vortex_root = None
    vortex_ring = None
    vortex_motes = []
    if include_vortex:
        vortex_root = bpy.data.objects.new("FrostVortex", None)
        bpy.context.scene.collection.objects.link(vortex_root)
        vortex_root.parent = basket_seat

        bm_v = bmesh.new()
        C.add_torus_ring(bm_v, 0.34, 0.068, Matrix(), maj_segs=28, min_segs=10,
                         twist_amp=0.25, twist_freq=8, mat_idx=idx["frost_vortex"])
        C.add_torus_ring(bm_v, 0.22, 0.052, Matrix.Translation((0, 0, 0.09)), maj_segs=24, min_segs=10,
                         twist_amp=0.22, twist_freq=6, mat_idx=idx["frost_vortex"])
        vortex_ring = C.finalize_mesh(bm_v, "FrostVortexRing", mats_list, parent=vortex_root, smooth=True)

        for k in range(8):
            bm_m = bmesh.new()
            C.add_crystal_spike(bm_m, 0.044, 0.135, Matrix.Translation((0, 0, -0.06)),
                                sides=5, mid_frac=0.5, mid_scale=0.8, seed=300 + k, mat_idx=idx["frost_glow"])
            ob_m = C.finalize_mesh(bm_m, f"FrostMote_{k}", mats_list, parent=vortex_root, smooth=False)
            vortex_motes.append(ob_m)
        R2.set_hide_tree(vortex_root, True)

    return dict(
        tier=tier,
        base_root=base_root,
        tur_root=tur_root,
        arm_pivot=arm_pivot,
        basket_seat=basket_seat,
        hero_sb=hero_sb,
        hero_snow=hero_snow,
        hero_ice=hero_ice,
        vortex_root=vortex_root,
        vortex_ring=vortex_ring,
        vortex_motes=vortex_motes,
        meshes=[ob_base, ob_car, ob_arm, hero_snow, hero_ice],
    )


# ======================================================================================
# CONCEPT B FLASH-FREEZE PRODUCTION ANIMATION EVALUATOR (FRAMES 0..59)
# ======================================================================================
def compute_launch_origin(rig, aim_heading):
    """World-space release origin at top of upswing (just before crossbar stop, alpha=-10 deg)."""
    tur = rig["tur_root"]
    arm = rig["arm_pivot"]
    seat = rig["basket_seat"]
    tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
    arm.rotation_euler = (math.radians(-10.0), 0.0, 0.0)
    bpy.context.view_layer.update()
    return seat.matrix_world.translation.copy()


def evaluate_prod_frame(rig, frame, aim_heading=HERO_HEADING, show_flight_ball=True, launch_origin=None):
    """Pose the production Mortar at frame in [0..59] for any aim_heading.
    When show_flight_ball=False (32-heading game sprites), HeroSnowball is hidden starting at
    RELEASE_FRAME (frame 12) because the game spawns its own flying projectile at that frame.
    """
    tur = rig["tur_root"]
    arm = rig["arm_pivot"]
    seat = rig["basket_seat"]
    hero_sb = rig["hero_sb"]
    hero_snow = rig["hero_snow"]
    hero_ice = rig["hero_ice"]

    R2.set_hide_tree(hero_sb, False)
    hero_sb.scale = (1.0, 1.0, 1.0)
    hero_snow.scale = (1.0, 1.0, 1.0)
    hero_ice.scale = (1.0, 1.0, 1.0)
    if rig["vortex_root"] is not None:
        R2.set_hide_tree(rig["vortex_root"], True)

    if launch_origin is None:
        launch_origin = compute_launch_origin(rig, aim_heading)
    fwd_dir = C.bear(aim_heading).normalized()

    # STEP 1 (f00..f07): Loaded & Cocked Back
    if frame <= 7:
        arm_deg = COCKED_DEG + 1.5 * math.sin(math.pi * frame / 7.0)
        tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        hero_sb.location = seat.matrix_world.translation.copy()
        hero_sb.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        return

    # STEP 2 (f08..f16): Explosive forward whip (+64 -> -14 deg), hard stop on front crossbar!
    if 8 <= frame <= 16:
        if frame == 8:
            arm_deg = COCKED_DEG + 4.0
        elif frame <= 12:
            u = R2.ease_out_cubic((frame - 8) / 4.0)
            arm_deg = R2.lerp(COCKED_DEG + 4.0, STOP_DEG, u)
        else:
            u = (frame - 12) / 4.0
            arm_deg = STOP_DEG + 4.0 * math.sin(u * math.pi * 2.0) * (1.0 - u)

        tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()

        if frame < RELEASE_FRAME:
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        elif show_flight_ball and frame < 16:
            dt = (frame - 11) / 4.0
            pos = launch_origin + fwd_dir * (1.65 * dt) + Vector((0.0, 0.0, 1.65 * dt - 0.35 * dt * dt))
            hero_sb.location = pos
            hero_sb.rotation_euler = (-dt * 3.2, dt * 1.4, -math.radians(aim_heading))
        else:
            R2.set_hide_tree(hero_sb, True)
        return

    # STEP 3 (f17..f23): Empty look resting forward against stop crossbar
    if 17 <= frame <= 23:
        R2.set_hide_tree(hero_sb, True)
        tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        arm.rotation_euler = (math.radians(STOP_DEG), 0.0, 0.0)
        bpy.context.view_layer.update()
        return

    # STEP 4a (f24..f31): Crank empty arm back down to cocked pose
    if frame <= 31:
        u = R2.ease_in_out((frame - 24) / 7.0)
        arm_deg = R2.lerp(STOP_DEG, COCKED_DEG, u)
        R2.set_hide_tree(hero_sb, True)
        tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        return

    # STEP 4b (f32..f50): Concept B Flash-Freeze reload inside cocked bucket
    if frame <= 50:
        u = (frame - 31) / 19.0
        arm_deg = COCKED_DEG + 1.8 * math.sin(u * math.pi * 2.0)
        tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
        arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
        bpy.context.view_layer.update()

        vr = rig["vortex_root"]
        v_ring = rig["vortex_ring"]
        if vr is not None:
            R2.set_hide_tree(vr, False)
            v_env = math.sin(min(1.0, u * 1.05) * math.pi)
            v_ring.rotation_euler = (0.0, 0.0, u * 9.0)
            v_sc = 0.55 + 0.65 * v_env
            v_ring.scale = (v_sc, v_sc, 0.6 + 0.5 * v_env)
            if v_env < 0.05:
                v_ring.hide_render = True

            for k, mote in enumerate(rig["vortex_motes"]):
                mu = max(0.0, min(1.0, (u - k * 0.03) / 0.68))
                if mu <= 0.01 or mu >= 0.99:
                    mote.hide_render = True
                else:
                    mote.hide_render = False
                    ang = k * (2.0 * math.pi / 8.0) + mu * 4.5
                    rad = R2.lerp(0.52, 0.04, R2.ease_in_cubic(mu))
                    zz = R2.lerp(0.32, 0.0, mu)
                    mote.location = Vector((rad * math.cos(ang), rad * math.sin(ang), zz))
                    mote.rotation_euler = (mu * 3.0, 0.6, ang)
                    ms = math.sin(mu * math.pi) * 1.15
                    mote.scale = (ms, ms, ms)

        if frame < 34:
            R2.set_hide_tree(hero_sb, True)
        else:
            R2.set_hide_tree(hero_sb, False)
            hero_sb.location = seat.matrix_world.translation.copy()
            hero_sb.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
            sn_u = R2.ease_out_cubic(min(1.0, (frame - 34) / 11.0))
            hero_snow.scale = (sn_u, sn_u, sn_u)
            if frame < 42:
                hero_ice.hide_render = True
            else:
                hero_ice.hide_render = False
                ic_u = R2.ease_out_cubic(min(1.0, (frame - 42) / 7.0))
                pop = ic_u + 0.14 * math.sin(ic_u * math.pi)
                hero_ice.scale = (pop, pop, pop)
        return

    # STEP 5 (f51..f59): Settle back to loaded & cocked rest
    u = (frame - 51) / 8.0
    arm_deg = COCKED_DEG + 1.5 * math.sin(u * math.pi) * (1.0 - u)
    tur.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))
    arm.rotation_euler = (math.radians(arm_deg), 0.0, 0.0)
    bpy.context.view_layer.update()
    hero_sb.location = seat.matrix_world.translation.copy()
    hero_sb.rotation_euler = (0.0, 0.0, -math.radians(aim_heading))


# ======================================================================================
# MODES
# ======================================================================================
def run_export(tier, samples):
    """Export watertight .blend, .glb, .audit.json (loaded & cocked), and hero 4x still."""
    # Build without hidden vortex meshes for clean watertight .blend/.glb export
    rig = build_prod_mortar(tier, include_vortex=False)
    # Parent HeroSnowball cleanly to BasketSeat for rigid .blend/.glb hierarchy at heading 0
    rig["tur_root"].rotation_euler = (0.0, 0.0, 0.0)
    rig["arm_pivot"].rotation_euler = (math.radians(COCKED_DEG), 0.0, 0.0)
    rig["hero_sb"].parent = rig["basket_seat"]
    rig["hero_sb"].location = Vector((0.0, 0.0, 0.0))
    bpy.context.view_layer.update()

    # Audit watertightness across all production meshes
    audit = C.audit_watertight(rig["meshes"])
    all_ok = audit["watertight"]
    z_min = audit["bbox_min"][2]
    summary = {
        "tier": tier,
        "round": 4,
        "reload": "B_flash_freeze",
        "watertight_all": all_ok,
        "z_min": round(z_min, 4),
        "audit": audit,
    }
    models_dir = ROOT / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    (models_dir / f"mortar-t{tier}.audit.json").write_text(json.dumps(summary, indent=2))
    print(f"[export] T{tier} watertight_all={all_ok} verts={audit['verts']} faces={audit['faces']} "
          f"nm={audit['non_manifold_edges']} bd={audit['boundary_edges']} z_min={z_min:.4f}")
    assert all_ok, f"Non-watertight mesh in Mortar T{tier}: {audit}"

    # Save .blend + .glb
    C.setup_cycles_cuda(samples=samples)
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, CANVAS_4X[0], CANVAS_4X[1], GROUND_4X[0], GROUND_4X[1])
    bpy.ops.wm.save_as_mainfile(filepath=str(models_dir / f"mortar-t{tier}.blend"))
    export_objs = [rig["base_root"], rig["tur_root"], rig["arm_pivot"], rig["basket_seat"], rig["hero_sb"]] + rig["meshes"]
    C.export_glb(export_objs, models_dir / f"mortar-t{tier}.glb")

    # Render hero 4x loaded+cocked still at HERO_HEADING (330 deg) for tier sheet
    rig["tur_root"].rotation_euler = (0.0, 0.0, -math.radians(HERO_HEADING))
    bpy.context.view_layer.update()
    out_dir = ROOT / "renders/mortar/prod"
    out_dir.mkdir(parents=True, exist_ok=True)
    C.render_to(out_dir / f"t{tier}-cocked-4x.png")
    print(f"[export] T{tier} saved .blend, .glb, and t{tier}-cocked-4x.png")


def run_throw8(tier, samples):
    """Render Step 2 throw (frame 13, ball flying toward aim) at 8 headings (0..315 step 45)."""
    rig = build_prod_mortar(tier, include_vortex=False)
    sc = C.setup_cycles_cuda(samples=samples)
    sc.render.use_persistent_data = True
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, 540, 580, 270, 460)

    out_dir = ROOT / f"renders/mortar/prod/t{tier}-throw8"
    out_dir.mkdir(parents=True, exist_ok=True)
    for h in (0, 45, 90, 135, 180, 225, 270, 315):
        evaluate_prod_frame(rig, 13, aim_heading=float(h), show_flight_ball=True)
        C.render_to(out_dir / f"step2-h{h:03d}.png")
    print(f"[throw8] T{tier} rendered 8 headings")


def run_h330(tier, samples):
    """Render 60-frame 4x loop at heading 330 (with ball in flight) for 1x+2x review MP4."""
    rig = build_prod_mortar(tier, include_vortex=True)
    sc = C.setup_cycles_cuda(samples=samples)
    sc.render.use_persistent_data = True
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, CANVAS_4X[0], CANVAS_4X[1], GROUND_4X[0], GROUND_4X[1])

    out_dir = ROOT / f"renders/mortar/prod/t{tier}-h330-frames"
    out_dir.mkdir(parents=True, exist_ok=True)
    lo = compute_launch_origin(rig, HERO_HEADING)
    t0 = time.time()
    for f in range(N_FRAMES):
        if 18 <= f <= 23:
            shutil.copyfile(out_dir / "frame_017.png", out_dir / f"frame_{f:03d}.png")
            continue
        evaluate_prod_frame(rig, f, aim_heading=HERO_HEADING, show_flight_ball=True, launch_origin=lo)
        C.render_to(out_dir / f"frame_{f:03d}.png")
    print(f"[h330] T{tier} rendered 60 frames in {time.time() - t0:.1f}s")


def run_prod32(tier, samples, h_start, h_end):
    """Render 32-heading fire-cycle sequences under renders/mortar/prod/t<T>/h<00..31>/
    at exact @2x game scale (PPU=75 px/BU, 220x240 px). Ball is hidden from RELEASE_FRAME (12)
    onward because the game spawns its own projectile at frame 12.
    Also records per-heading aim/launch coordinates into renders/mortar/prod/t<T>/aim.json.
    """
    rig = build_prod_mortar(tier, include_vortex=True)
    sc = C.setup_cycles_cuda(samples=samples, max_bounces=6)
    sc.cycles.adaptive_threshold = 0.03
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 3
    sc.cycles.transmission_bounces = 4
    sc.render.use_persistent_data = True
    cam = C.setup_camera_and_lights()
    C.frame_game(cam, CANVAS_PROD[0], CANVAS_PROD[1], GROUND_PROD[0], GROUND_PROD[1], ppu=PROD_PPU)

    tier_dir = ROOT / f"renders/mortar/prod/t{tier}"
    tier_dir.mkdir(parents=True, exist_ok=True)

    # Always write full 32-heading aim metadata for this tier
    headings_meta = []
    for k in range(32):
        ang = k * 11.25
        lo = compute_launch_origin(rig, ang)
        p_ndc = world_to_camera_view(sc, cam, lo)
        lx2 = round(p_ndc.x * CANVAS_PROD[0], 2)
        ly2 = round((1.0 - p_ndc.y) * CANVAS_PROD[1], 2)
        dx1 = round((lx2 - GROUND_PROD[0]) / 2.0, 2)
        dy1 = round((ly2 - GROUND_PROD[1]) / 2.0, 2)
        headings_meta.append({
            "index": k,
            "dir": f"h{k:02d}",
            "heading_deg": ang,
            "launch_px_2x": [lx2, ly2],
            "launch_offset_from_ground_1x": [dx1, dy1],
        })
    aim_data = {
        "tier": tier,
        "frames_per_heading": N_FRAMES,
        "fps": 24,
        "duration_s": round(N_FRAMES / 24.0, 3),
        "release_frame": RELEASE_FRAME,
        "scale": "@2x",
        "ppu": PROD_PPU,
        "canvas": list(CANVAS_PROD),
        "ground_px": list(GROUND_PROD),
        "headings": headings_meta,
    }
    (tier_dir / "aim.json").write_text(json.dumps(aim_data, indent=2))

    t0 = time.time()
    n_rendered = 0
    for k in range(h_start, h_end):
        ang = k * 11.25
        hdir = tier_dir / f"h{k:02d}"
        hdir.mkdir(parents=True, exist_ok=True)
        lo = compute_launch_origin(rig, ang)
        th = time.time()
        for f in range(N_FRAMES):
            # f18..f23 are exact static Empty-at-Stop pose identical to f17
            if 18 <= f <= 23:
                shutil.copyfile(hdir / "frame_017.png", hdir / f"frame_{f:03d}.png")
                continue
            evaluate_prod_frame(rig, f, aim_heading=ang, show_flight_ball=False, launch_origin=lo)
            C.render_to(hdir / f"frame_{f:03d}.png")
            n_rendered += 1
        print(f"[prod32] T{tier} h{k:02d} ({ang:6.2f} deg) done in {time.time() - th:.1f}s", flush=True)
    dt = time.time() - t0
    print(f"[prod32] T{tier} h{h_start:02d}..h{h_end-1:02d}: {n_rendered} unique renders in {dt:.1f}s "
          f"({dt / max(1, n_rendered):.3f} s/frame)")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--tier", type=int, required=True, choices=[1, 2, 3])
    ap.add_argument("--mode", required=True, choices=["export", "throw8", "h330", "prod32"])
    ap.add_argument("--samples", type=int, default=24)
    ap.add_argument("--h-start", type=int, default=0)
    ap.add_argument("--h-end", type=int, default=32)
    args = ap.parse_args(argv)

    if args.mode == "export":
        run_export(args.tier, args.samples)
    elif args.mode == "throw8":
        run_throw8(args.tier, args.samples)
    elif args.mode == "h330":
        run_h330(args.tier, args.samples)
    elif args.mode == "prod32":
        run_prod32(args.tier, args.samples, args.h_start, args.h_end)


if __name__ == "__main__":
    main()
