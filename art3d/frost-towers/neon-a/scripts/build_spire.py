"""build_spire.py : Frost Spire (Concept A "Glacier Obelisk"), tiers 1/2/3.

Usage:
  blender -b --factory-startup -P build_spire.py -- <tier 1|2|3> [still|export|turntable|idle] [--samples 64]

Fixes vs concept (picked-fixes.md):
  - Rendered at exact 30-deg tower camera (plinth top & snowdrifts clearly visible).
  - Orbiting shards become a code effect (nothing floating; t3 collar crystal spurs are solidly socketed).
  - Tier 3 replaces the stock ram-skull cap with an obelisk-specific forged iron frost-crest shield & crystal buttress crown.
  - Desaturated glacial blue ice (in Modern 20-60% saturation range, not candy-neon blue).
  - Strict tier inheritance: t1 base -> t2 adds iron collars & icicles + taller spire -> t3 adds iron buttress crown,
    attached crystal spurs, frost-crest front medallion, and etched glowing frost rune.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT_DIR = HERE.parent
sys.path.insert(0, str(HERE))
import frost_common as F  # noqa: E402


def _add_femur_bone(bm, center, height, radius, mat_world, mat_idx):
    """Stylized chunky ritual femur bone (shaft + twin rounded condyles at both ends)."""
    pts = [Vector((0, 0, -height * 0.42)), Vector((0, 0, 0.0)), Vector((0, 0, height * 0.42))]
    rads = [radius * 1.15, radius * 0.72, radius * 1.15]
    sub = bmesh.new()
    F.add_tube_closed(sub, pts, rads, sides=12, flat=0.85, mat_idx=0)
    # Top and bottom paired condyle knuckles
    for z_sign in (-1.0, 1.0):
        for x_sign in (-1.0, 1.0):
            s = bmesh.new()
            bmesh.ops.create_uvsphere(s, u_segments=12, v_segments=8, radius=radius * 0.92)
            for v in s.verts:
                v.co.y *= 0.80
                v.co += Vector((x_sign * radius * 0.82, 0.0, z_sign * height * 0.44))
            F.add_sub(sub, s, None, 0)
    F.add_sub(bm, sub, mat_world @ Matrix.Translation(Vector(center)), mat_idx)


def build_spire(tier):
    F.clear_scene()
    M = F.make_materials()
    mat_list = [
        M["stone"],        # 0
        M["snow"],         # 1
        M["timber"],       # 2
        M["rope"],         # 3
        M["bone"],         # 4
        M["iron"],         # 5
        M["steel_rivet"],  # 6
        M["glacier_ice"],  # 7
        M["frost_rune"],   # 8
        M["fur_dark"],     # 9
    ]

    root = F.make_empty(f"spire_t{tier}")

    # ------------------------------------------------------------------
    # TIER 1 BASE (shared identically across t1, t2, t3 — zero shift!)
    # ------------------------------------------------------------------
    bm_base = bmesh.new()

    # 1. Central stone hearth pedestal (grounded solidly at z=0)
    F.add_carved_stone(bm_base, (0.98, 0.98, 0.46),
                       Matrix.Rotation(math.radians(45), 4, 'Z'), mat_idx=0, seed=10, disp=0.03)

    # 2. Four chunky faceted corner stone plinth blocks (at bearings 45, 135, 225, 315)
    # Trimmed slightly so Spire width sits ~68-70 px @1x (matching Cannon's 66 px!)
    corner_specs = [
        (45.0,  0.50, (0.44, 0.44, 0.40), 11, False),  # front (holds the ritual bone cleanly in front!)
        (135.0, 0.54, (0.50, 0.46, 0.39), 12, True),   # left (carries snowdrift + left tusk)
        (225.0, 0.52, (0.46, 0.46, 0.39), 13, True),   # back
        (315.0, 0.54, (0.50, 0.46, 0.39), 14, True),   # right (carries snowdrift + right tusk)
    ]
    for b_deg, dist, sz, sd, has_snow in corner_specs:
        pos = F.bear(b_deg, dist, 0.0)
        rot = Matrix.Rotation(-math.radians(b_deg - 45.0), 4, 'Z')
        F.add_carved_stone(bm_base, sz, Matrix.Translation(pos) @ rot, mat_idx=0, seed=sd, disp=0.038)
        if has_snow:
            s_pos = F.bear(b_deg, dist + 0.04, sz[2] - 0.03)
            F.add_snow_pillow(bm_base, sz[0] * 0.48, sz[1] * 0.44, 0.13,
                              Matrix.Translation(s_pos) @ rot, mat_idx=1, seed=sd + 20)

    # Front stone plinth stays clean and crisp so the carved ritual femur bone reads boldly without clutter

    # 3. Four pairs of leaning hewn timber posts (8 logs) flanking the 4 faces
    # Bearings centered around 0, 90, 180, 270 -> front-left (~90) and front-right (~0) pairs clearly frame the front bone!
    post_pairs = [
        (82.0, 102.0),   # front-left twin posts
        (348.0, 8.0),    # front-right twin posts
        (172.0, 192.0),  # back-left twin posts
        (258.0, 278.0),  # back-right twin posts
    ]
    for pi, (b1, b2) in enumerate(post_pairs):
        for j, b_deg in enumerate((b1, b2)):
            # Outer post of pair slightly shorter than inner post (matches concept's stepped twin logs)
            h_post = 1.06 if ((pi == 0 and j == 0) or (pi == 1 and j == 1) or j == 0) else 0.98
            r_foot = 0.62
            r_top = 0.43
            p_bot = F.bear(b_deg, r_foot, -0.02)
            p_top = F.bear(b_deg, r_top, h_post)
            axis = (p_top - p_bot).normalized()
            q = Vector((0, 0, 1)).rotation_difference(axis)
            mw = Matrix.Translation(p_bot) @ q.to_matrix().to_4x4() @ Matrix.Rotation(math.radians(b_deg), 4, 'Z')
            F.add_rbox(bm_base, (0.145, 0.145, (p_top - p_bot).length), mw,
                       bevel=0.025, segs=2, taper_x=0.90, taper_y=0.90, mat_idx=2, rough=0.012, seed=30 + pi * 2 + j)
            # Little snow cap on each cut timber log top
            F.add_snow_pillow(bm_base, 0.085, 0.085, 0.048,
                              Matrix.Translation(p_top + Vector((0, 0, 0.005))), mat_idx=1, seed=50 + pi * 2 + j)

        # Heavy braided rope lashings binding each pair of posts near base and upper-mid
        b_mid = 0.5 * (b1 + b2) if abs(b2 - b1) < 180 else (0.5 * (b1 + b2 + 360.0)) % 360.0
        for z_rope, rad_f, turns in ((0.24, 0.58, 2), (0.72, 0.49, 3)):
            p_c = F.bear(b_mid, rad_f, z_rope)
            # Local frame tangent to pair
            n_out = F.bear(b_mid, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            # Tilt slightly with post lean
            up_tilt = (F.bear(b_mid, 0.43, 1.02) - F.bear(b_mid, 0.62, 0.0)).normalized()
            m_rot = Matrix((tang, n_out, up_tilt)).transposed().to_4x4()
            for ti in range(turns):
                dz = (ti - (turns - 1) * 0.5) * 0.052
                # Elliptical rope band hugging both logs of the pair
                m_el = Matrix.Translation(p_c + up_tilt * dz) @ m_rot @ Matrix.Diagonal((1.42, 0.88, 1.0, 1.0))
                F.add_torus_closed(bm_base, 0.125, 0.032, major_segs=24, minor_segs=8,
                                   mat_world=m_el, mat_idx=3, strands=2)

    # 4. Timber cross-collar straps connecting the pairs around the base at z=0.68 (with front stud)
    F.add_iron_band(bm_base, 0.42, 0.52, 0.60, 0.74, sides=8, phase=0.5, rivets=True,
                    rivet_r=0.040, mat_idx=2, rivet_mat=2, bevel=0.015)
    # Thin frost snow resting on the front cross-collar
    F.add_snow_pillow(bm_base, 0.14, 0.09, 0.04, Matrix.Translation(F.bear(45.0, 0.48, 0.74)), mat_idx=1, seed=77)

    # 5. Sweeping Mammoth Tusks (hero left & right tusks at 135 & 315 + rear stabilizer tusks at 205 & 245)
    tusk_angles = [
        (135.0, 0.96,  1.0),   # Hero screen-left tusk
        (315.0, 0.96, -1.0),   # Hero screen-right tusk
        (208.0, 0.80,  0.5),   # Back-left tusk
        (242.0, 0.80, -0.5),   # Back-right tusk
    ]
    for b_deg, sc, side_s in tusk_angles:
        out_dir = F.bear(b_deg, 1.0, 0.0).normalized()
        p0 = out_dir * 0.52 + Vector((0, 0, 0.28))
        p1 = out_dir * (0.83 * sc) + Vector((0, 0, 0.46 * sc))
        p2 = out_dir * (0.88 * sc) + Vector((0, 0, 0.82 * sc))
        p3 = out_dir * (0.72 * sc) + Vector((0, 0, 1.14 * sc))
        pts = F.bezier(p0, p1, p2, p3, n=14)
        rads = [0.132 * sc * ((1.0 - t) ** 0.78) + 0.004 for t in (i / 13.0 for i in range(14))]
        F.add_tube_closed(bm_base, pts, rads, sides=14, flat=0.92, mat_idx=4)
        # Rope collar cradling the tusk root onto the stone plinth
        root_t = (p1 - p0).normalized()
        q_t = Vector((0, 0, 1)).rotation_difference(root_t)
        m_c = Matrix.Translation(p0 + root_t * 0.14) @ q_t.to_matrix().to_4x4()
        F.add_torus_closed(bm_base, 0.130 * sc, 0.028, major_segs=18, minor_segs=7, mat_world=m_c, mat_idx=3, strands=2)

    # 6. Front Ritual Femur Bone mounted boldly IN FRONT OF the front stone block (clearly readable top-to-bottom!)
    f_dir = F.bear(45.0, 1.0, 0.0).normalized()
    f_tang = Vector((-f_dir.y, f_dir.x, 0.0))
    f_rot = Matrix((f_tang, -f_dir, Vector((0, 0, 1)))).transposed().to_4x4()
    bone_mw = Matrix.Translation(F.bear(45.0, 0.77, 0.29)) @ f_rot @ Matrix.Rotation(math.radians(-14), 4, 'X')
    _add_femur_bone(bm_base, (0, 0, 0), height=0.48, radius=0.074, mat_world=bone_mw, mat_idx=4)
    # Crossed leather/rope cords lashing the top of the bone up to the twin front posts
    for side_b in (74.0, 16.0):
        c_pts = [F.bear(45.0, 0.72, 0.45), F.bear((45.0 + side_b) * 0.5, 0.61, 0.58), F.bear(side_b, 0.50, 0.72)]
        F.add_tube_closed(bm_base, c_pts, [0.024, 0.024, 0.024], sides=8, mat_idx=3)

    F.finish_mesh("spire_base", bm_base, mat_list, parent=root, smooth=True, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # CENTRAL GLACIER OBELISK CRYSTAL (grows taller per tier, same base)
    # ------------------------------------------------------------------
    bm_ice = bmesh.new()
    spire_h = {1: 2.08, 2: 2.58, 3: 3.08}[tier]
    spire_r = {1: 0.44, 2: 0.45, 3: 0.46}[tier]
    # Rotate crystal so a crisp faceted ridge faces the viewer at bearing 45
    ice_mw = Matrix.Translation((0, 0, 0.20)) @ Matrix.Rotation(math.radians(15.0), 4, 'Z')
    F.add_crystal(bm_ice, height=spire_h, radius=spire_r, sides=6, tip_frac=0.35, taper=0.82,
                  mat_world=ice_mw, mat_idx=7, seed=101, asym=0.07)

    # Basal fused glacier crystal buttress ribs around the lower obelisk (attached solidly)
    for k in range(6):
        ang = math.radians(k * 60.0 + 45.0)
        p_rib = Vector((math.cos(ang) * 0.25, math.sin(ang) * 0.25, 0.26))
        h_rib = 0.75 + 0.12 * (k % 2) + (tier - 1) * 0.14
        mw_rib = (Matrix.Translation(p_rib)
                  @ Matrix.Rotation(ang, 4, 'Z')
                  @ Matrix.Rotation(math.radians(8.0), 4, 'Y'))
        F.add_crystal(bm_ice, height=h_rib, radius=0.14, sides=5, tip_frac=0.38, taper=0.72,
                      mat_world=mw_rib, mat_idx=7, seed=200 + k, asym=0.08)

    # Tier 3: Etched glowing Frost Rune inlaid solidly INTO the front crystal face (zero floating!)
    if tier == 3:
        n_front = F.bear(45.0, 1.0, 0.0).normalized()
        t_right = Vector((-n_front.y, n_front.x, 0.0))
        def rpt(u, z):
            # Embedded cleanly into the tapered crystal surface so every stroke overlaps solidly
            dist = 0.345 - (z - 1.45) * 0.072
            return n_front * dist + t_right * u + Vector((0, 0, z))
        strokes = [
            ((-0.09, 1.62), (0.09, 2.02)),
            ((0.09, 1.62), (-0.09, 2.02)),
            ((-0.07, 1.98), (0.05, 2.15)),
            ((0.05, 2.15), (-0.06, 2.30)),
            ((0.05, 2.15), (0.11, 2.24)),
            ((-0.06, 2.30), (0.04, 2.42)),
            ((-0.09, 1.62), (-0.14, 1.48)),
            ((0.09, 1.62), (0.14, 1.48)),
            ((-0.09, 1.82), (-0.15, 1.90)),
            ((0.09, 1.82), (0.15, 1.90)),
        ]
        for (u0, z0), (u1, z1) in strokes:
            F.add_rune_stroke(bm_ice, rpt(u0, z0), rpt(u1, z1), n_front, width=0.026, depth=0.062, mat_idx=8)

    F.finish_mesh("spire_crystal", bm_ice, mat_list, parent=root, smooth=False, sharp_deg=25.0)

    # ------------------------------------------------------------------
    # TIER 2 UPGRADES (kept identically in Tier 3!)
    # ------------------------------------------------------------------
    if tier >= 2:
        bm_t2 = bmesh.new()
        # Lower riveted forged iron collar strapping the wooden post tops to the obelisk
        F.add_iron_band(bm_t2, 0.37, 0.51, 0.90, 1.12, sides=8, phase=0.5,
                        rivets=True, rivet_r=0.042, mat_idx=5, rivet_mat=6, bevel=0.015)
        # Raised iron corner clamp lugs on lower collar
        for k in range(4):
            b_lug = 45.0 + 90.0 * k + 45.0  # 90, 180, 270, 0
            p_lug = F.bear(b_lug, 0.48, 0.88)
            rot_l = Matrix.Rotation(-math.radians(b_lug - 45.0), 4, 'Z')
            F.add_rbox(bm_t2, (0.20, 0.14, 0.28), Matrix.Translation(p_lug) @ rot_l,
                       bevel=0.016, segs=2, mat_idx=5)
            F.add_rivet(bm_t2, F.bear(b_lug, 0.54, 1.02), F.bear(b_lug, 1.0, 0.0), r=0.044, mat_idx=6)

        # Upper riveted forged iron collar gripping the crystal mid-shaft
        F.add_iron_band(bm_t2, 0.33, 0.45, 1.44, 1.66, sides=8, phase=0.5,
                        rivets=True, rivet_r=0.040, mat_idx=5, rivet_mat=6, bevel=0.014)

        # Continuous sleek frosted snow ridge hugging the top bevel of the upper iron collar (no pill blobs!)
        frost_pts = [F.bear(k * 15.0, 0.39, 1.66 + 0.012 * math.sin(k * 1.4)) for k in range(25)]
        F.add_tube_closed(bm_t2, frost_pts, [0.032 + 0.008 * math.cos(k * 1.7) for k in range(25)], sides=8, mat_idx=1)

        # Hanging glacier icicles solidly attached underneath the upper iron collar
        icicle_specs = [
            (95.0,  0.41, 0.28, 0.036),
            (110.0, 0.41, 0.21, 0.028),
            (355.0, 0.41, 0.29, 0.036),
            (340.0, 0.41, 0.20, 0.028),
            (185.0, 0.41, 0.23, 0.030),
            (265.0, 0.41, 0.23, 0.030),
        ]
        for idx, (b_deg, dist, ilen, irad) in enumerate(icicle_specs):
            top_p = F.bear(b_deg, dist, 1.48)
            F.add_icicle(bm_t2, top_p, ilen, r=irad, mat_idx=7, seed=400 + idx)

        F.finish_mesh("spire_t2_collars", bm_t2, mat_list, parent=root, smooth=True, sharp_deg=38.0)

    # ------------------------------------------------------------------
    # TIER 3 UPGRADES (obelisk-specific frost-iron buttress crown & crest; NO ram skull!)
    # ------------------------------------------------------------------
    if tier >= 3:
        bm_t3 = bmesh.new()

        # 1. Four tall flared riveted iron armor buttress fins framing the obelisk
        # Positioned at bearings 95, 355 (flanking front clearly without blocking the carved frost rune!) and 185, 265
        buttress_angles = [95.0, 355.0, 185.0, 265.0]
        for bi, b_deg in enumerate(buttress_angles):
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
            # Main flared armor fin bolted from lower collar (z=0.92) up to z=1.96
            mw_fin = Matrix.Translation(n_out * 0.44 + Vector((0, 0, 0.90))) @ m_rot @ Matrix.Rotation(math.radians(-6), 4, 'X')
            F.add_rbox(bm_t3, (0.28, 0.15, 1.04), mw_fin, bevel=0.018, segs=2, taper_x=0.78, taper_y=0.72, mat_idx=5)
            # Rivets embedded directly on the tilted armor plate face (using mw_fin -> 0 floating!)
            n_fin = (mw_fin.to_3x3() @ Vector((0, 1, 0))).normalized()
            for rz in (0.26, 0.54, 0.80):
                F.add_rivet(bm_t3, mw_fin @ Vector((0.0, 0.068, rz)), n_fin, r=0.034, mat_idx=6)
            # Attached secondary Glacier Crystal Spur solidly socketed into the buttress iron claw (bolder outward flare!)
            c_base = n_out * 0.46 + Vector((0, 0, 1.54))
            mw_spur = (Matrix.Translation(c_base)
                       @ m_rot
                       @ Matrix.Rotation(math.radians(22.0), 4, 'X'))
            F.add_crystal(bm_t3, height=0.78, radius=0.125, sides=6, tip_frac=0.40, taper=0.78,
                          mat_world=mw_spur, mat_idx=7, seed=550 + bi, asym=0.06)
            # Heavy iron claw collar gripping the crystal spur base
            F.add_rbox(bm_t3, (0.24, 0.17, 0.20),
                       Matrix.Translation(c_base - Vector((0, 0, 0.06))) @ m_rot @ Matrix.Rotation(math.radians(16), 4, 'X'),
                       bevel=0.014, segs=2, mat_idx=5)

        # 2. Flared iron shoulder armor skirt plates around the lower mid-section (z=0.78..1.26)
        F.add_iron_band(bm_t3, 0.48, 0.59, 0.86, 1.20, sides=8, phase=0.0,
                        rivets=True, rivet_r=0.042, mat_idx=5, rivet_mat=6, bevel=0.016)

        # 3. Glacier Obelisk Front Frost-Crest Medallion (unique frost-iron shield crown, NO stock ram skull!)
        nf = F.bear(45.0, 1.0, 0.0).normalized()
        tf = Vector((-nf.y, nf.x, 0.0))
        mf = Matrix((tf, nf, Vector((0, 0, 1)))).transposed().to_4x4()
        shield_pos = nf * 0.56 + Vector((0, 0, 0.54))
        sh_mw = Matrix.Translation(shield_pos) @ mf @ Matrix.Rotation(math.radians(-12), 4, 'X')
        n_sh = (sh_mw.to_3x3() @ Vector((0, 1, 0))).normalized()
        # Layered dark winter fur ruff tucked organically beneath the iron crest shield (2 staggered rows!)
        for row_z, row_r, row_len in ((0.64, 0.54, 0.24), (0.58, 0.58, 0.20)):
            for fi in range(7):
                u = (fi - 3) * 0.085
                dr = nf * 0.78 + tf * (u * 0.7) - Vector((0, 0, 0.72))
                F.add_fur_tuft(bm_t3, nf * row_r + tf * u + Vector((0, 0, row_z - abs(u) * 0.22)),
                               dr, length=row_len - abs(u) * 0.12, width=0.14, thickness=0.095, mat_idx=9, droop=0.22)
        # Angular forged iron frost-crest shield plate bolted over front collar
        F.add_rbox(bm_t3, (0.48, 0.14, 0.52), sh_mw, bevel=0.020, segs=2, taper_x=0.72, taper_y=0.80, mat_idx=5)
        # Twin swept forged-iron frost-crown wing horns flaring cleanly from the shield shoulders
        for sgn in (-1.0, 1.0):
            p0 = nf * 0.52 + tf * (sgn * 0.14) + Vector((0, 0, 0.86))
            p1 = nf * 0.57 + tf * (sgn * 0.36) + Vector((0, 0, 1.02))
            p2 = nf * 0.49 + tf * (sgn * 0.44) + Vector((0, 0, 1.24))
            p3 = nf * 0.41 + tf * (sgn * 0.32) + Vector((0, 0, 1.38))
            F.add_tube_closed(bm_t3, F.bezier(p0, p1, p2, p3, n=12),
                              [0.080 * ((1.0 - t) ** 0.72) + 0.008 for t in (i / 11.0 for i in range(12))],
                              sides=8, flat=0.75, mat_idx=5)
            F.add_rivet(bm_t3, sh_mw @ Vector((sgn * 0.15, 0.062, 0.36)), n_sh, r=0.032, mat_idx=6)
        # Glowing Diamond Frost Keystone Crystal inlaid cleanly into the front iron shield (0 floating!)
        key_mw = sh_mw @ Matrix.Translation((0.0, 0.056, 0.26))
        F.add_crystal(bm_t3, height=0.32, radius=0.105, sides=4, mat_world=key_mw, mat_idx=8, seed=610, asym=0.0, double_tip=True)
        # Corner rivets embedded directly on the tilted shield face
        for su, sz in ((-0.15, 0.12), (0.15, 0.12), (-0.12, 0.42), (0.12, 0.42)):
            F.add_rivet(bm_t3, sh_mw @ Vector((su, 0.064, sz)), n_sh, r=0.028, mat_idx=6)

        F.finish_mesh("spire_t3_crown", bm_t3, mat_list, parent=root, smooth=True, sharp_deg=36.0)

    return root


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["1", "still"]
    tier = int(args[0])
    mode = args[1] if len(args) > 1 else "still"
    samples = int(args[args.index("--samples") + 1]) if "--samples" in args else 64

    root = build_spire(tier)
    F.setup_studio(samples=samples)
    stats = F.verify_watertight(root, f"spire-t{tier}")

    models_dir = ROOT_DIR / "models"
    renders_dir = ROOT_DIR / "renders" / "spire"
    renders_dir.mkdir(parents=True, exist_ok=True)
    (renders_dir / f"spire-t{tier}-stats.json").write_text(json.dumps(stats, indent=2))

    if mode in ("still", "export", "all"):
        F.export_model(root, models_dir / f"spire-t{tier}.blend", models_dir / f"spire-t{tier}.glb")
        F.render_still(renders_dir / f"spire-t{tier}.png")
    if mode in ("turntable", "all"):
        F.render_turntable(root, renders_dir / f"turntable-t{tier}", frames=36, size=480, samples=samples, ppu=102.0, ground_y=405)
    if mode in ("idle", "all"):
        F.setup_studio(samples=samples)
        F.render_idle_loop(renders_dir / f"idle-t{tier}", frames=24, samples=samples, amp=1.15)


if __name__ == "__main__":
    main()
