"""build_beacon.py : Aurora Beacon (Concept A "Aurora Prism"), tiers 1/2/3.

Usage:
  blender -b --factory-startup -P build_beacon.py -- <tier 1|2|3> [still|export|turntable|idle] [--samples 64]

Fixes vs concept (picked-fixes.md):
  - Floating aurora halo ring removed from 3D mesh (documented as a code glow effect).
  - Footprint fitted cleanly to match Cannon/Tesla (~67-70 px @1x vs concept's 77 px).
  - Tier 3 iron crystal crown ring sits directly on top of the wooden basin rim (nothing floating).
  - Teal-green aurora color is strictly the ONLY green in the Frostmaw set (all rim & cluster crystals
    uniform aurora teal-green; no purple halo tint, no stray yellow front crystal).
  - Strict tier inheritance: t1 base -> t2 adds iron belt, leg greaves, & crystal growth -> t3 adds
    rim-mounted crenellated crystal crown ring, rune-etched shoulder shields, and taller central prism.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT_DIR = HERE.parent
sys.path.insert(0, str(HERE))
import frost_common as F  # noqa: E402


def _add_hoof(bm, base_pos, out_dir, mat_idx):
    """Chunky faceted carved bone hoof/claw cap at the foot of a splayed timber leg."""
    out_dir = Vector((out_dir.x, out_dir.y, 0.0)).normalized()
    tang = Vector((-out_dir.y, out_dir.x, 0.0))
    m_rot = Matrix((tang, out_dir, Vector((0, 0, 1)))).transposed().to_4x4()
    # Main hoof block grounded at z=0
    mw = Matrix.Translation(Vector((base_pos.x, base_pos.y, 0.0))) @ m_rot
    F.add_rbox(bm, (0.28, 0.24, 0.22), mw, bevel=0.028, segs=2, taper_x=0.82, taper_y=0.72, mat_idx=mat_idx)
    # 3 subtle toe ridges along the front bottom of the hoof
    for tu in (-0.085, 0.0, 0.085):
        tmw = Matrix.Translation(Vector((base_pos.x, base_pos.y, 0.0)) + tang * tu + out_dir * 0.065) @ m_rot
        F.add_rbox(bm, (0.075, 0.13, 0.15), tmw, bevel=0.018, segs=2, taper_x=0.75, taper_y=0.65, mat_idx=mat_idx)


def _add_spiral_rune(bm, center, normal, tang, radius=0.095, mat_idx=0):
    """Carved Frostmaw spiral-cross tribal rune on Beacon T3 iron shoulder shields."""
    up = Vector((0, 0, 1))
    # Outer partial circle / spiral arcs
    pts = []
    for i in range(10):
        a = math.radians(25 + i * 31.0)
        r = radius * (1.0 - 0.35 * (i / 9.0))
        pts.append(center + tang * (r * math.cos(a)) + up * (r * math.sin(a)))
    for i in range(len(pts) - 1):
        F.add_rune_stroke(bm, pts[i], pts[i + 1], normal, width=0.018, depth=0.018, mat_idx=mat_idx)
    # Vertical & diagonal piercing cross-strokes (matches beacon-a-t3 shield glyph)
    F.add_rune_stroke(bm, center - up * (radius * 1.15), center + up * (radius * 1.15), normal, width=0.018, depth=0.018, mat_idx=mat_idx)
    F.add_rune_stroke(bm, center - tang * (radius * 0.95) + up * (radius * 0.25),
                      center + tang * (radius * 0.95) - up * (radius * 0.25), normal, width=0.016, depth=0.018, mat_idx=mat_idx)


def build_beacon(tier):
    F.clear_scene()
    M = F.make_materials()
    mat_list = [
        M["timber"],         # 0
        M["dark_wood"],      # 1
        M["rope"],           # 2
        M["bone"],           # 3
        M["fur_warm"],       # 4
        M["iron"],           # 5
        M["steel_rivet"],    # 6
        M["aurora_crystal"], # 7
        M["slate_ice"],      # 8
        M["iron_etch"],      # 9
    ]

    root = F.make_empty(f"beacon_t{tier}")

    # ------------------------------------------------------------------
    # TIER 1 BASE (shared identically across t1, t2, t3 — zero shift!)
    # ------------------------------------------------------------------
    bm_base = bmesh.new()

    # 1. Solid inner dark-wood basin core (grounded cleanly, recessed dark well for crystals)
    core_rings = []
    for z, r in ((0.02, 0.56), (0.35, 0.58), (0.86, 0.52), (0.94, 0.44)):
        core_rings.append([Vector((r * math.cos(2 * math.pi * k / 24), r * math.sin(2 * math.pi * k / 24), z)) for k in range(24)])
    F.add_loft(bm_base, core_rings, mat_idx=1)

    # 2. 16 vertical rough-hewn wooden staves encircling the tapered cauldron drum
    n_staves = 16
    for k in range(n_staves):
        ang = 2.0 * math.pi * k / n_staves + math.radians(11.25)
        n_out = Vector((math.cos(ang), math.sin(ang), 0.0))
        tang = Vector((-n_out.y, n_out.x, 0.0))
        p_bot = n_out * 0.60 + Vector((0, 0, 0.05))
        p_top = n_out * 0.53 + Vector((0, 0, 0.92))
        axis = (p_top - p_bot).normalized()
        m_rot = Matrix((tang, n_out, axis)).transposed().to_4x4()
        F.add_rbox(bm_base, (0.20, 0.11, (p_top - p_bot).length), Matrix.Translation(p_bot) @ m_rot,
                   bevel=0.018, segs=2, taper_x=0.88, taper_y=0.92, mat_idx=0, rough=0.008, seed=10 + k)

    # 3. Thick segmented wooden basin rim ring at z=0.88..1.00 (sits atop the staves)
    F.add_iron_band(bm_base, 0.42, 0.585, 0.87, 1.00, sides=16, phase=0.0, rivets=False, mat_idx=0, bevel=0.020)
    # 8 rawhide wooden-rim lashings wrapping cleanly over the rim lip
    for k in range(8):
        b_deg = k * 45.0 + 22.5
        n_out = F.bear(b_deg, 1.0, 0.0).normalized()
        tang = Vector((-n_out.y, n_out.x, 0.0))
        m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
        mw_strap = Matrix.Translation(n_out * 0.51 + Vector((0, 0, 0.86))) @ m_rot
        F.add_rbox(bm_base, (0.065, 0.18, 0.165), mw_strap, bevel=0.014, segs=2, mat_idx=2)

    # 4. Sculpted Layered Beast Fur Pelts (dense dual-row upper ruff + lush lower skirt fringe)
    for row_z, row_r, count, f_len, f_w in ((0.88, 0.55, 36, 0.24, 0.14), (0.83, 0.58, 30, 0.20, 0.15)):
        for k in range(count):
            ang = 2.0 * math.pi * (k + 0.35 * (row_z < 0.85)) / count
            n_out = Vector((math.cos(ang), math.sin(ang), 0.0))
            len_f = f_len + 0.04 * ((k * 5) % 3 - 1) * 0.5
            dr = n_out * 0.62 - Vector((0, 0, 0.82))
            F.add_fur_tuft(bm_base, n_out * row_r + Vector((0, 0, row_z)), dr,
                           length=len_f, width=f_w, thickness=0.105, mat_idx=4, droop=0.22)
    for row_z, row_r, count, f_len in ((0.37, 0.58, 34, 0.25), (0.31, 0.60, 28, 0.21)):
        for k in range(count):
            ang = 2.0 * math.pi * (k + 0.4 * (row_z < 0.34)) / count
            n_out = Vector((math.cos(ang), math.sin(ang), 0.0))
            len_f = f_len + 0.035 * (k % 2)
            dr = n_out * 0.54 - Vector((0, 0, 0.86))
            F.add_fur_tuft(bm_base, n_out * row_r + Vector((0, 0, row_z)), dr,
                           length=len_f, width=0.145, thickness=0.105, mat_idx=4, droop=0.18)

    # 5. Four Splayed Timber Buttress Legs with Carved Bone Hooves & Rope Bindings
    # Tightened slightly to fit Cannon's footprint (~67-68 px @1x vs concept's 77 px!)
    leg_bearings = [45.0, 135.0, 225.0, 315.0]
    for li, b_deg in enumerate(leg_bearings):
        n_out = F.bear(b_deg, 1.0, 0.0).normalized()
        tang = Vector((-n_out.y, n_out.x, 0.0))
        p_foot = n_out * 0.74 + Vector((0, 0, 0.04))
        p_top = n_out * 0.53 + Vector((0, 0, 0.88))
        axis = (p_top - p_foot).normalized()
        m_rot = Matrix((tang, n_out, axis)).transposed().to_4x4()
        F.add_rbox(bm_base, (0.25, 0.21, (p_top - p_foot).length), Matrix.Translation(p_foot) @ m_rot,
                   bevel=0.026, segs=2, taper_x=0.88, taper_y=0.88, mat_idx=0, rough=0.010, seed=40 + li)
        _add_hoof(bm_base, n_out * 0.76, n_out, mat_idx=3)
        # Lower ankle crisscross braided rope bindings (cleanly BELOW the T2 leg greaves — zero clash!)
        for sign_tilt in (-15.0, 15.0):
            p_r = p_foot + axis * 0.21
            m_rope = (Matrix.Translation(p_r)
                      @ m_rot
                      @ Matrix.Rotation(math.radians(sign_tilt), 4, 'Y')
                      @ Matrix.Diagonal((1.16, 1.08, 1.0, 1.0)))
            F.add_torus_closed(bm_base, 0.130, 0.028, major_segs=22, minor_segs=8,
                               mat_world=m_rope, mat_idx=2, strands=2)

        # 6. Sweeping Mammoth Tusks (hero side tusks 135/315, crisp front tusk 45, lower rear tusk 225 so central crystal rules peak!)
        is_front = (abs(b_deg - 45.0) < 1.0)
        is_back = (abs(b_deg - 225.0) < 1.0)
        z_tip = 1.46 if is_front else (1.38 if is_back else 1.76)
        r_mid = 0.68 if is_front else (0.74 if is_back else 0.82)
        r_tip = 0.54 if is_front else (0.64 if is_back else 0.56)
        t_p0 = n_out * 0.54 + Vector((0, 0, 0.68))
        t_p1 = n_out * r_mid + Vector((0, 0, 0.96))
        t_p2 = n_out * (r_mid + 0.03) + Vector((0, 0, 1.30 if (is_front or is_back) else 1.46))
        t_p3 = n_out * r_tip + Vector((0, 0, z_tip))
        t_pts = F.bezier(t_p0, t_p1, t_p2, t_p3, n=16)
        r0 = 0.140 if (is_front or is_back) else 0.152
        t_rads = [r0 * ((1.0 - t) ** 0.76) + 0.005 for t in (i / 15.0 for i in range(16))]
        F.add_tube_closed(bm_base, t_pts, t_rads, sides=14, flat=0.90, mat_idx=3)

        t_tan = (t_pts[3] - t_pts[0]).normalized()
        q_t = Vector((0, 0, 1)).rotation_difference(t_tan)
        for ti in range(4):
            pc = t_pts[1] + t_tan * ((ti - 1.2) * 0.056)
            m_rc = Matrix.Translation(pc) @ q_t.to_matrix().to_4x4() @ Matrix.Diagonal((1.06, 1.10, 1.0, 1.0))
            F.add_torus_closed(bm_base, r0 * 1.02, 0.032, major_segs=22, minor_segs=8,
                               mat_world=m_rc, mat_idx=2, strands=2)

    # 7. Small frost-slate shard charm tucked neatly into the front-left fur/rope (clear of T3 shield!)
    ch_pos = F.bear(88.0, 0.67, 0.29)
    ch_mw = Matrix.Translation(ch_pos) @ Matrix.Rotation(math.radians(15), 4, 'Z') @ Matrix.Rotation(math.radians(12), 4, 'X')
    F.add_crystal(bm_base, height=0.25, radius=0.070, sides=6, mat_world=ch_mw, mat_idx=8, seed=88, double_tip=True)

    F.finish_mesh("beacon_base", bm_base, mat_list, parent=root, smooth=True, sharp_deg=44.0)

    # ------------------------------------------------------------------
    # AURORA PRISM CRYSTAL CLUSTER (bold 3-prism front silhouette matching beacon-a!)
    # ------------------------------------------------------------------
    bm_crys = bmesh.new()
    main_h = {1: 1.40, 2: 1.54, 3: 1.76}[tier]
    main_r = {1: 0.305, 2: 0.315, 3: 0.330}[tier]
    mw_main = Matrix.Translation((0, 0, 0.56)) @ Matrix.Rotation(math.radians(20.0), 4, 'Z')
    F.add_crystal(bm_crys, height=main_h, radius=main_r, sides=6, tip_frac=0.33, taper=0.88,
                  mat_world=mw_main, mat_idx=7, seed=301, asym=0.05)

    # Bold wide flanking aurora prisms filling the cauldron mouth (prominent left & right flanking peaks!)
    flank_specs = [
        (100.0, 0.27, 1.12, 0.235,  9.0, 311),  # hero front-left prism
        (350.0, 0.27, 1.15, 0.235,  9.0, 312),  # hero front-right prism
        (185.0, 0.25, 1.02, 0.200, 10.0, 313),  # back-left
        (265.0, 0.25, 1.02, 0.200, 10.0, 314),  # back-right
    ]
    for b_deg, dist, ch, cr, tilt, sd in flank_specs:
        n_out = F.bear(b_deg, 1.0, 0.0).normalized()
        tang = Vector((-n_out.y, n_out.x, 0.0))
        m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
        h_scaled = ch + (tier - 1) * 0.05
        mw_f = Matrix.Translation(n_out * dist + Vector((0, 0, 0.56))) @ m_rot @ Matrix.Rotation(math.radians(tilt), 4, 'X')
        F.add_crystal(bm_crys, height=h_scaled, radius=cr, sides=6, tip_frac=0.34, taper=0.88,
                      mat_world=mw_f, mat_idx=7, seed=sd, asym=0.05)

    # Tier 2+: Extra secondary aurora crystal buds growing inside the basin rim!
    if tier >= 2:
        for bi, b_deg in enumerate((112.0, 338.0, 205.0, 245.0)):
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
            mw_b = Matrix.Translation(n_out * 0.34 + Vector((0, 0, 0.68))) @ m_rot @ Matrix.Rotation(math.radians(16), 4, 'X')
            F.add_crystal(bm_crys, height=0.62, radius=0.115, sides=6, tip_frac=0.38, taper=0.80,
                          mat_world=mw_b, mat_idx=7, seed=340 + bi, asym=0.06)

    F.finish_mesh("beacon_crystals", bm_crys, mat_list, parent=root, smooth=False, sharp_deg=24.0)

    # ------------------------------------------------------------------
    # TIER 2 UPGRADES (kept identically in Tier 3!)
    # ------------------------------------------------------------------
    if tier >= 2:
        bm_t2 = bmesh.new()

        # 1. Forged riveted iron drum belt wrapping the mid-body (z=0.52..0.74)
        F.add_iron_band(bm_t2, 0.53, 0.635, 0.52, 0.74, sides=16, phase=0.0,
                        rivets=True, rivet_r=0.036, mat_idx=5, rivet_mat=6, bevel=0.014)

        # 2. Corner iron armor brackets bolted cleanly outside the upper fur on the 4 drum shoulders (0, 90, 180, 270)
        for k, b_deg in enumerate((0.0, 90.0, 180.0, 270.0)):
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
            mw_p = Matrix.Translation(n_out * 0.635 + Vector((0, 0, 0.48))) @ m_rot @ Matrix.Rotation(math.radians(-8), 4, 'X')
            F.add_rbox(bm_t2, (0.34, 0.125, 0.30), mw_p, bevel=0.015, segs=2, taper_x=0.92, mat_idx=5)
            n_p = (mw_p.to_3x3() @ Vector((0, 1, 0))).normalized()
            F.add_rivet(bm_t2, mw_p @ Vector((0.0, 0.060, 0.15)), n_p, r=0.042, mat_idx=6)

        # 3. Riveted iron shin-greave plates bolted cleanly ABOVE the lower ankle rope on all 4 splayed legs!
        for b_deg in leg_bearings:
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            p_foot = n_out * 0.74 + Vector((0, 0, 0.04))
            p_top = n_out * 0.53 + Vector((0, 0, 0.88))
            axis = (p_top - p_foot).normalized()
            m_rot = Matrix((tang, n_out, axis)).transposed().to_4x4()
            mw_g = Matrix.Translation(p_foot + axis * 0.36 + n_out * 0.025) @ m_rot
            F.add_rbox(bm_t2, (0.29, 0.23, 0.22), mw_g, bevel=0.016, segs=2, taper_x=0.92, mat_idx=5)
            n_g = (mw_g.to_3x3() @ Vector((0, 1, 0))).normalized()
            for su in (-0.08, 0.08):
                F.add_rivet(bm_t2, mw_g @ Vector((su, 0.112, 0.11)), n_g, r=0.032, mat_idx=6)

        F.finish_mesh("beacon_t2_armor", bm_t2, mat_list, parent=root, smooth=True, sharp_deg=38.0)

    # ------------------------------------------------------------------
    # TIER 3 UPGRADES (rim-mounted crenellated crystal crown ring + rune shields!)
    # ------------------------------------------------------------------
    if tier >= 3:
        bm_t3 = bmesh.new()

        # 1. Forged Riveted Iron Crown Ring seated FLUSH directly on top of the wooden rim (z=0.95..1.20)
        F.add_iron_band(bm_t3, 0.45, 0.585, 0.95, 1.20, sides=16, phase=0.0,
                        rivets=True, rivet_r=0.032, mat_idx=5, rivet_mat=6, bevel=0.014)

        # 2. Eight riveted crenellated iron crystal sockets around the crown ring (between the 4 tusks!)
        # Bearings: 22.5 + k*45 -> 22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5
        # Notice: back sockets (202.5, 247.5, 157.5, 292.5) rise slightly higher so the crown forms a majestic halo arc!
        for k in range(8):
            b_deg = 22.5 + k * 45.0
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
            # How far toward the back (225 deg) this socket sits: 0 at front, 1 at back
            back_fac = 0.5 * (1.0 - math.cos(math.radians(b_deg - 45.0)))
            sock_h = 0.16 + 0.22 * back_fac
            crys_h = 0.34 + 0.22 * back_fac
            crys_r = 0.072 + 0.022 * back_fac

            # Raised iron battlement/socket pier rising from the crown ring
            mw_sock = Matrix.Translation(n_out * 0.525 + Vector((0, 0, 1.10))) @ m_rot
            F.add_rbox(bm_t3, (0.175, 0.145, sock_h), mw_sock, bevel=0.014, segs=2, taper_x=0.85, mat_idx=5)
            # Side iron prong claws cradling the rim crystal
            for sgn in (-1.0, 1.0):
                mw_cl = Matrix.Translation(n_out * 0.525 + tang * (sgn * 0.072) + Vector((0, 0, 1.12 + sock_h * 0.72))) @ m_rot
                F.add_rbox(bm_t3, (0.048, 0.11, 0.14), mw_cl, bevel=0.008, segs=1, taper_x=0.70, mat_idx=5)
            # Rivet on front face of each socket
            F.add_rivet(bm_t3, n_out * 0.595 + Vector((0, 0, 1.12 + sock_h * 0.42)), n_out, r=0.028, mat_idx=6)

            # Upright uniform Aurora Teal-Green crystal seated solidly inside the iron socket!
            c_base = n_out * 0.525 + Vector((0, 0, 1.12 + sock_h * 0.62))
            F.add_crystal(bm_t3, height=crys_h, radius=crys_r, sides=6, tip_frac=0.40, taper=0.80,
                          mat_world=Matrix.Translation(c_base) @ m_rot, mat_idx=7, seed=700 + k, asym=0.04)

        # Raised back arch bar joining the taller rear sockets cleanly (matches beacon-a-t3 crown arc!)
        arc_pts = []
        for i in range(13):
            b_deg = 125.0 + i * (200.0 / 12.0)  # wraps from left (125) around back (225) to right (325)
            bf = 0.5 * (1.0 - math.cos(math.radians(b_deg - 45.0)))
            arc_pts.append(F.bear(b_deg, 0.525, 1.18 + 0.19 * bf))
        F.add_tube_closed(bm_t3, arc_pts, [0.048] * len(arc_pts), sides=8, mat_idx=5)

        # 3. Four heavy Rune-Etched Forged Iron Shoulder Shields bolted onto the T2 drum belt (0, 90, 180, 270)
        for b_deg in (0.0, 90.0, 180.0, 270.0):
            n_out = F.bear(b_deg, 1.0, 0.0).normalized()
            tang = Vector((-n_out.y, n_out.x, 0.0))
            m_rot = Matrix((tang, n_out, Vector((0, 0, 1)))).transposed().to_4x4()
            mw_sh = Matrix.Translation(n_out * 0.655 + Vector((0, 0, 0.45))) @ m_rot @ Matrix.Rotation(math.radians(-10), 4, 'X')
            F.add_rbox(bm_t3, (0.36, 0.11, 0.36), mw_sh, bevel=0.016, segs=2, taper_x=0.86, mat_idx=5)
            n_sh = (mw_sh.to_3x3() @ Vector((0, 1, 0))).normalized()
            t_sh = (mw_sh.to_3x3() @ Vector((1, 0, 0))).normalized()
            # Inlaid Frostmaw tribal spiral rune cleanly ON the tilted outer face of the shield (0 floating!)
            rune_c = mw_sh @ Vector((0.0, 0.052, 0.18))
            _add_spiral_rune(bm_t3, rune_c, n_sh, t_sh, radius=0.086, mat_idx=9)
            # Corner rivets embedded directly into the tilted shield face
            for su, sz in ((-0.125, 0.065), (0.125, 0.065), (-0.105, 0.30), (0.105, 0.30)):
                F.add_rivet(bm_t3, mw_sh @ Vector((su, 0.052, sz)), n_sh, r=0.026, mat_idx=6)

        F.finish_mesh("beacon_t3_crown", bm_t3, mat_list, parent=root, smooth=True, sharp_deg=34.0)

    return root


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["1", "still"]
    tier = int(args[0])
    mode = args[1] if len(args) > 1 else "still"
    samples = int(args[args.index("--samples") + 1]) if "--samples" in args else 64

    root = build_beacon(tier)
    F.setup_studio(samples=samples)
    stats = F.verify_watertight(root, f"beacon-t{tier}")

    models_dir = ROOT_DIR / "models"
    renders_dir = ROOT_DIR / "renders" / "beacon"
    renders_dir.mkdir(parents=True, exist_ok=True)
    (renders_dir / f"beacon-t{tier}-stats.json").write_text(json.dumps(stats, indent=2))

    if mode in ("still", "export", "all"):
        F.export_model(root, models_dir / f"beacon-t{tier}.blend", models_dir / f"beacon-t{tier}.glb")
        F.render_still(renders_dir / f"beacon-t{tier}.png")
    if mode in ("turntable", "all"):
        F.render_turntable(root, renders_dir / f"turntable-t{tier}", frames=36, size=480, samples=samples, ppu=112.0, ground_y=390)
    if mode in ("idle", "all"):
        F.setup_studio(samples=samples)
        F.render_idle_loop(renders_dir / f"idle-t{tier}", frames=24, samples=samples, amp=1.10)


if __name__ == "__main__":
    main()
