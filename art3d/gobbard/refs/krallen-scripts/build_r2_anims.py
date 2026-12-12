#!/usr/bin/env python3
"""Build Krallen Round 2 — 10-frame Walk (`k_walk`, frames 0..9) and 6-frame Attack (`k_attack`, frames 10..15)
on all five approved models (`models/krallen-L1..L5.blend`), keeping geometry/materials/UVs/weights and `k_idle`
100% untouched!

Also computes and saves the exact mathematically clip-free 1x cell size `(frameWidth, frameHeight)` and
`(anchorX, anchorY)` for each level across ALL 256 cells (16 headings x 16 frames) into `work/r2_layout.json`.
"""
import bpy
import json
import math
import os
import shutil
import numpy as np
from mathutils import Euler, Vector

BASE = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/krallen-neon/art3d/krallen-neon"
BACKUP_DIR = os.path.join(BASE, "work/r1k_models_backup")
os.makedirs(BACKUP_DIR, exist_ok=True)

D = math.radians
Z3 = (0.0, 0.0, 0.0)
LEGS = ["FL", "FR", "HL", "HR"]
NECK = ["neck1", "neck2", "head"]
TAIL = ["tail1", "tail2", "tail3"]

# Exact 30-deg orthographic game camera basis (matching render_r1k_stand_L45.py & Flash sheets)
EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = -np.array([math.cos(EL_G) * math.cos(AZ_G), math.cos(EL_G) * math.sin(AZ_G), math.sin(EL_G)], dtype=np.float64)
RIGHT_G = np.cross(FWD_G, np.array([0.0, 0.0, 1.0], dtype=np.float64))
RIGHT_G /= np.linalg.norm(RIGHT_G)
UP_G = np.cross(RIGHT_G, FWD_G)
UP_G /= np.linalg.norm(UP_G)


def heading_turn_deg(col):
    """Exact 16-heading rotation matching Flash `krallen_{1,2,3}_rev_65.png` (`directions: 16, directionOffset: 45`).
    col 0 -> +90 deg (down-right), col 2 -> +45 deg (straight down), col 4 -> 0 deg (down-left = stand render),
    col 6 -> -45 deg (left), col 10 -> -135 deg (up/away), col 14 -> -225 deg (right).
    """
    return (4 - col) * 22.5


def rot_m(rot):
    return Euler((D(-rot[0]), D(rot[1]), D(rot[2])), "XYZ").to_matrix()


def put(PB, name, d=Z3, rot=Z3):
    pb = PB[name]
    L = pb.bone.matrix_local.to_3x3()
    pb.location = L.inverted() @ Vector(d)
    pb.rotation_quaternion = (L.inverted() @ rot_m(rot) @ L).to_quaternion()


def lerp_tuple(a, b, t):
    return tuple((1.0 - t) * x + t * y for x, y in zip(a, b))


def lerp_pose(p0, p1, t, has_arms):
    out = {}
    out["torso"] = lerp_tuple(p0["torso"], p1["torso"], t)
    out["torso_r"] = lerp_tuple(p0["torso_r"], p1["torso_r"], t)
    out["chest_r"] = lerp_tuple(p0["chest_r"], p1["chest_r"], t)
    out["hips_r"] = lerp_tuple(p0["hips_r"], p1["hips_r"], t)
    out["neck"] = [lerp_tuple(a, b, t) for a, b in zip(p0["neck"], p1["neck"])]
    out["tail"] = [lerp_tuple(a, b, t) for a, b in zip(p0["tail"], p1["tail"])]
    for k in LEGS:
        out[k] = lerp_tuple(p0[k], p1[k], t)
        out[k + "_r"] = lerp_tuple(p0[k + "_r"], p1[k + "_r"], t)
    if has_arms:
        for side in ("AL", "AR"):
            for seg in ("_up", "_mid", "_hand"):
                key = side + seg
                out[key] = lerp_tuple(p0[key], p1[key], t)
    return out


def make_walk_pose(f, ik0, paw_z_min, BH, has_arms):
    """10-frame looping predatory feline walk cycle (`f = 0..9`, exact period 10 -> frame 9 flows seamlessly into 0).
    Uses balanced front/hind stride midpoints so L/R strides are symmetric with zero limp, 60% ground stance
    and 40% high arched swing, rolling big-cat shoulders/hips, lashing S-curve tail, and lively opposite-phase
    upper arm swing on L3-L5!
    """
    ph = (f % 10) / 10.0
    a = 2.0 * math.pi * ph

    y_front_mid = 0.5 * (ik0["FL"][1] + ik0["FR"][1])
    y_hind_mid = 0.5 * (ik0["HL"][1] + ik0["HR"][1])

    # 4-beat predatory feline prowl: FR=0.00, HL=0.15, FL=0.50, HR=0.65
    leg_phase = {"FR": 0.00, "HL": 0.15, "FL": 0.50, "HR": 0.65}
    half_stride = 0.090
    stance_frac = 0.60

    p = {}
    for k in LEGS:
        is_front = k in ("FL", "FR")
        y_mid = y_front_mid if is_front else y_hind_mid
        # Rest IK bone sits at ik0[k][1]; compute offset relative to ik0[k][1] so final Y = y_mid + stride_y
        base_dy = y_mid - ik0[k][1]
        u = (ph + leg_phase[k]) % 1.0
        if u <= stance_frac:
            # Grounded stance: smooth linear sweep from forward plant (-half_stride) to rear push-off (+half_stride)
            ts = u / stance_frac
            sy = -half_stride + 2.0 * half_stride * ts
            sz = -paw_z_min[k]
            # Subtle natural heel-to-toe ankle pitch during stance
            ank_pitch = 8.0 * (1.0 - 2.0 * ts)
        else:
            # Swing phase: cosine-eased reach forward + crisp arched feline paw lift!
            tw = (u - stance_frac) / (1.0 - stance_frac)
            s = 0.5 - 0.5 * math.cos(math.pi * tw)
            sy = half_stride - 2.0 * half_stride * s
            lift_h = (0.072 if is_front else 0.064) * (BH / 0.38)
            sz = -paw_z_min[k] + lift_h * (math.sin(math.pi * tw) ** 0.85)
            ank_pitch = -22.0 * math.sin(math.pi * tw)

        # Slight outward clearance on swing so front/hind paws never clip flanks
        sx = (0.008 if k in ("FL", "HL") else -0.008) * (1.0 if u > stance_frac else 0.0)
        p[k] = (sx, base_dy + sy, sz)
        p[k + "_r"] = (ank_pitch, 0.0, 0.0)

    # Full-body feline prowling motion (2x vertical stride bob + 1x lateral weight shift & shoulder/hip roll!)
    bob = math.cos(2.0 * a - 0.45)
    sway = math.sin(a)
    twst = math.cos(a)

    p["torso"] = (
        0.020 * sway,
        0.012 * math.sin(2.0 * a),
        (-0.018 + 0.020 * bob) * (BH / 0.38),
    )
    p["torso_r"] = (-1.8 + 3.4 * math.sin(2.0 * a), -4.2 * sway, 3.6 * twst)
    p["chest_r"] = (-1.5 + 4.5 * bob, -5.8 * sway, 7.2 * twst)
    p["hips_r"] = (2.0 - 4.2 * bob, 5.4 * sway, -7.2 * twst)

    # Predatory forward-locked head tracking + prowl bob
    p["neck"] = [
        (2.5 - 3.5 * math.cos(2.0 * a - 0.8), 1.5 * sway, -3.5 * twst),
        (2.5 + 3.0 * math.cos(2.0 * a - 1.1), 1.8 * sway, -2.8 * twst),
        (2.0 + 3.8 * math.sin(2.0 * a - 0.5), -3.2 * sway, -2.5 * twst),
    ]

    # Sinuous traveling big-cat tail lash (S-wave!)
    p["tail"] = [
        (4.0 + 7.5 * math.sin(a - 0.2), 0.0, 15.0 * math.sin(a - 0.1) + 4.0 * math.sin(2.0 * a)),
        (-2.0 + 9.5 * math.sin(a - 1.0), 0.0, 22.0 * math.sin(a - 0.9) - 5.0 * math.cos(2.0 * a)),
        (3.0 + 11.0 * math.sin(a - 1.8), 0.0, 28.0 * math.sin(a - 1.7) + 6.0 * math.sin(2.0 * a - 0.8)),
    ]

    # Lively opposite-phase upper dorsal arm swing on L3-L5 (never stiff!)
    # Recall: AL (+X): -ry lifts UP, -rz swings FORWARD (-Y); AR (-X): +ry lifts UP, +rz swings FORWARD (-Y)
    if has_arms:
        sw_l = math.cos(a)           # +1 when AL swings forward (opposite FR plant!)
        sw_l_lag = math.cos(a - 0.6)
        sw_r = -math.cos(a)          # +1 when AR swings forward (opposite FL plant!)
        sw_r_lag = -math.cos(a - 0.6)
        p["AL_up"] = (4.0 + 7.0 * sw_l, -14.0 - 11.0 * sw_l, -18.0 * sw_l)
        p["AL_mid"] = (-4.0 + 11.0 * sw_l_lag, -4.0 - 7.0 * sw_l_lag, -14.0 * sw_l_lag)
        p["AL_hand"] = (12.0 * math.sin(a - 0.8), -5.0 * sw_l_lag, -8.0 * sw_l_lag)

        p["AR_up"] = (3.0 + 7.0 * sw_r, +8.0 + 11.0 * sw_r, +18.0 * sw_r)
        p["AR_mid"] = (-4.0 + 11.0 * sw_r_lag, +4.0 + 7.0 * sw_r_lag, +14.0 * sw_r_lag)
        p["AR_hand"] = (12.0 * math.sin(a + 2.3), +5.0 * sw_r_lag, +8.0 * sw_r_lag)
    return p


def make_attack_pose(step_idx, ik0, paw_z_min, BH, has_arms):
    """6-frame punchy predatory lunge & claw/bite attack (`step_idx = 0..5`, mapped to rows 10..15).
      0 (row 10): Coil back / anticipation
      1 (row 11): Peak wind-up / rear high, front-right paw & upper arms cocked back
      2 (row 12): Explosive forward lunge — head bites forward, FR swipes, upper arms double-slash forward!
      3 (row 13): Peak impact / deep claw-rake & tearing bite follow-through
      4 (row 14): Recoil / snap back off target
      5 (row 15): 78% settled directly into walk_pose(0) -> zero snap looping back to row 0!
    """
    w0 = make_walk_pose(0, ik0, paw_z_min, BH, has_arms)
    y_front_mid = 0.5 * (ik0["FL"][1] + ik0["FR"][1])
    y_hind_mid = 0.5 * (ik0["HL"][1] + ik0["HR"][1])
    bh_s = BH / 0.38

    def leg_at(k, dy_from_mid, dz, pitch=0.0, dx=0.0):
        ym = y_front_mid if k in ("FL", "FR") else y_hind_mid
        return (dx, (ym - ik0[k][1]) + dy_from_mid, -paw_z_min[k] + dz), (pitch, 0.0, 0.0)

    p = {}
    if step_idx == 0:
        # Row 10: Coil back / predatory anticipation
        p["torso"] = (0.008, +0.068, -0.044 * bh_s)
        p["torso_r"] = (+13.0, -3.0, -5.0)
        p["chest_r"] = (+12.0, -3.5, -8.0)
        p["hips_r"] = (-8.0, +3.0, +4.0)
        p["neck"] = [(+8.0, 0.0, +4.0), (+8.0, -2.0, +4.0), (+10.0, -4.0, +5.0)]
        p["tail"] = [(+14.0, 0.0, -14.0), (+16.0, 0.0, -22.0), (+18.0, 0.0, -26.0)]
        p["FR"], p["FR_r"] = leg_at("FR", -0.015, +0.046 * bh_s, -18.0, -0.012)
        p["FL"], p["FL_r"] = leg_at("FL", +0.025, 0.0, +4.0, +0.006)
        p["HL"], p["HL_r"] = leg_at("HL", +0.025, 0.0, +6.0)
        p["HR"], p["HR_r"] = leg_at("HR", +0.015, 0.0, +6.0)
        if has_arms:
            p["AL_up"] = (+10.0, -34.0, +26.0)
            p["AL_mid"] = (-16.0, -14.0, +18.0)
            p["AL_hand"] = (-12.0, -8.0, +12.0)
            p["AR_up"] = (+10.0, +30.0, -26.0)
            p["AR_mid"] = (-16.0, +14.0, -18.0)
            p["AR_hand"] = (-12.0, +8.0, -12.0)

    elif step_idx == 1:
        # Row 11: Peak wind-up / high rear, arms cocked wide back, FR paw raised to slash!
        p["torso"] = (0.012, +0.088, +0.012 * bh_s)
        p["torso_r"] = (+21.0, -5.0, -9.0)
        p["chest_r"] = (+16.0, -4.0, -11.0)
        p["hips_r"] = (-12.0, +4.0, +6.0)
        p["neck"] = [(+12.0, 0.0, +6.0), (+10.0, -3.0, +6.0), (+13.0, -6.0, +8.0)]
        p["tail"] = [(+20.0, 0.0, -18.0), (+22.0, 0.0, -28.0), (+24.0, 0.0, -34.0)]
        p["FR"], p["FR_r"] = leg_at("FR", +0.025, +0.118 * bh_s, -38.0, -0.022)
        p["FL"], p["FL_r"] = leg_at("FL", +0.025, +0.020 * bh_s, -10.0, +0.012)
        p["HL"], p["HL_r"] = leg_at("HL", +0.032, 0.0, +8.0)
        p["HR"], p["HR_r"] = leg_at("HR", +0.022, 0.0, +8.0)
        if has_arms:
            p["AL_up"] = (+14.0, -44.0, +34.0)
            p["AL_mid"] = (-22.0, -18.0, +22.0)
            p["AL_hand"] = (-16.0, -10.0, +16.0)
            p["AR_up"] = (+14.0, +40.0, -34.0)
            p["AR_mid"] = (-22.0, +18.0, -22.0)
            p["AR_hand"] = (-16.0, +10.0, -16.0)

    elif step_idx == 2:
        # Row 12: EXPLOSIVE HORIZONTAL LUNGE / FORWARD BITE & DOUBLE CLAW SLASH! (Zero nose-dive into ground!)
        p["torso"] = (-0.012, -0.095, -0.008 * bh_s)
        p["torso_r"] = (-3.5, +4.0, +9.0)
        p["chest_r"] = (-4.5, +5.0, +13.0)
        p["hips_r"] = (+6.0, -4.0, -8.0)
        p["neck"] = [(+2.0, +2.0, -4.0), (+4.0, +3.0, -5.0), (+6.0, +6.0, -6.0)]
        p["tail"] = [(-4.0, 0.0, +16.0), (-6.0, 0.0, +24.0), (-4.0, 0.0, +30.0)]
        p["FR"], p["FR_r"] = leg_at("FR", -0.105, +0.052 * bh_s, -10.0, -0.018)
        p["FL"], p["FL_r"] = leg_at("FL", -0.062, 0.0, +6.0, +0.014)
        p["HL"], p["HL_r"] = leg_at("HL", -0.032, 0.0, -8.0)
        p["HR"], p["HR_r"] = leg_at("HR", -0.042, 0.0, -8.0)
        if has_arms:
            p["AL_up"] = (-4.0, -4.0, -44.0)
            p["AL_mid"] = (+10.0, +4.0, -24.0)
            p["AL_hand"] = (+18.0, +6.0, -18.0)
            p["AR_up"] = (-4.0, +4.0, +44.0)
            p["AR_mid"] = (+10.0, -4.0, +24.0)
            p["AR_hand"] = (+18.0, -6.0, +18.0)

    elif step_idx == 3:
        # Row 13: PEAK IMPACT / DEEP CLAW-RAKE & TEARING BITE FOLLOW-THROUGH!
        p["torso"] = (-0.015, -0.108, -0.022 * bh_s)
        p["torso_r"] = (-2.5, +5.0, +11.0)
        p["chest_r"] = (-3.5, +6.0, +15.0)
        p["hips_r"] = (+5.0, -5.0, -9.0)
        p["neck"] = [(+1.0, +3.0, -7.0), (+2.0, +5.0, -8.0), (+5.0, +10.0, -11.0)]
        p["tail"] = [(+0.0, 0.0, +20.0), (-2.0, 0.0, +30.0), (+4.0, 0.0, +36.0)]
        p["FR"], p["FR_r"] = leg_at("FR", -0.100, 0.0, +6.0, -0.014)
        p["FL"], p["FL_r"] = leg_at("FL", -0.055, 0.0, +5.0, +0.012)
        p["HL"], p["HL_r"] = leg_at("HL", -0.038, 0.0, -8.0)
        p["HR"], p["HR_r"] = leg_at("HR", -0.046, 0.0, -8.0)
        if has_arms:
            p["AL_up"] = (-6.0, +4.0, -50.0)
            p["AL_mid"] = (+14.0, +8.0, -28.0)
            p["AL_hand"] = (+22.0, +8.0, -20.0)
            p["AR_up"] = (-6.0, -4.0, +48.0)
            p["AR_mid"] = (+14.0, -8.0, +26.0)
            p["AR_hand"] = (+22.0, -8.0, +18.0)

    elif step_idx == 4:
        # Row 14: Recoil / snap back off strike
        p["torso"] = (-0.004, -0.036, -0.014 * bh_s)
        p["torso_r"] = (+3.0, +2.0, +5.0)
        p["chest_r"] = (+4.0, +2.5, +6.0)
        p["hips_r"] = (-2.0, -2.0, -4.0)
        p["neck"] = [(+2.0, +1.0, -2.0), (+2.0, +2.0, -2.0), (+4.0, +3.0, -3.0)]
        p["tail"] = [(+4.0, 0.0, +10.0), (+4.0, 0.0, +16.0), (+6.0, 0.0, +20.0)]
        p["FR"], p["FR_r"] = leg_at("FR", -0.088, +0.034 * bh_s, -10.0, -0.008)
        p["FL"], p["FL_r"] = leg_at("FL", -0.010, 0.0, +4.0, +0.005)
        p["HL"], p["HL_r"] = leg_at("HL", -0.012, 0.0, -4.0)
        p["HR"], p["HR_r"] = leg_at("HR", -0.018, 0.0, -4.0)
        if has_arms:
            p["AL_up"] = (+2.0, -18.0, -14.0)
            p["AL_mid"] = (-4.0, -6.0, -10.0)
            p["AL_hand"] = (+6.0, -4.0, -6.0)
            p["AR_up"] = (+2.0, +16.0, +14.0)
            p["AR_mid"] = (-4.0, +6.0, +10.0)
            p["AR_hand"] = (+6.0, +4.0, +6.0)

    else:
        # Row 15: 78% settled smoothly back into Walk Frame 0 so 15 -> 0 is seamless!
        p_recoil = make_attack_pose(4, ik0, paw_z_min, BH, has_arms)
        p = lerp_pose(p_recoil, w0, 0.78, has_arms)

    return p


def apply_pose(PB, p, has_arms):
    put(PB, "torso", p["torso"], p["torso_r"])
    put(PB, "chest", rot=p["chest_r"])
    put(PB, "hips", rot=p["hips_r"])
    for i, n in enumerate(NECK):
        put(PB, n, rot=p["neck"][i])
    for i, n in enumerate(TAIL):
        put(PB, n, rot=p["tail"][i])
    for k in LEGS:
        put(PB, k + "_ik", p[k], p[k + "_r"])
    if has_arms:
        for side in ("AL", "AR"):
            for seg in ("_up", "_mid", "_hand"):
                put(PB, side + seg, rot=p[side + seg])


def main():
    layout = {}

    for lvl in (1, 2, 3, 4, 5):
        blend_path = os.path.join(BASE, f"models/krallen-L{lvl}.blend")
        bak_path = os.path.join(BACKUP_DIR, f"krallen-L{lvl}.blend")
        if not os.path.exists(bak_path):
            shutil.copy2(blend_path, bak_path)

        scale_json = json.load(open(os.path.join(BASE, f"work/r1b_stand_frames/L{lvl}/scale.json")))
        k_px = float(scale_json["k_px_per_unit_1x"])

        bpy.ops.wm.open_mainfile(filepath=blend_path)
        sc = bpy.context.scene
        rig = bpy.data.objects["k_rig"]
        body = bpy.data.objects[f"krallen_L{lvl}"]
        PB = rig.pose.bones
        has_arms = "AL_up" in PB

        # Measure exact rest geometry invariants (zero mesh modification!)
        co_rest = np.array([tuple(v.co) for v in body.data.vertices], dtype=np.float64)
        core_torso = co_rest[(co_rest[:, 1] > -0.15) & (co_rest[:, 1] < 0.22) & (np.abs(co_rest[:, 0]) < 0.12)]
        BH = float(np.clip(np.percentile(core_torso[:, 2], 82), 0.34, 0.41))

        # Exact ground center from actual planted paw vertices of this model (L3/L4/L5 share L3's exact feet!)
        paw_band = co_rest[co_rest[:, 2] < 0.05]
        gc = np.array([float(paw_band[:, 0].mean()), float(paw_band[:, 1].mean()), 0.0], dtype=np.float64)

        ik0 = {k: np.array(rig.data.bones[f"{k}_ik"].head_local, dtype=np.float64) for k in LEGS}
        paw_z_min = {}
        y_split = 0.5 * (0.5 * (ik0["FL"][1] + ik0["FR"][1]) + 0.5 * (ik0["HL"][1] + ik0["HR"][1]))
        for k in LEGS:
            m_y = (paw_band[:, 1] < y_split) if k in ("FL", "FR") else (paw_band[:, 1] >= y_split)
            m_x = (paw_band[:, 0] >= 0.0) if k in ("FL", "HL") else (paw_band[:, 0] < 0.0)
            pts_p = paw_band[m_y & m_x]
            paw_z_min[k] = float(pts_p[:, 2].min()) if len(pts_p) else 0.0

        # Ensure existing `k_idle` is untouched and protected with fake_user!
        act_idle = bpy.data.actions["k_idle"]
        act_idle.use_fake_user = True
        idle_slot = act_idle.slots[0] if (hasattr(act_idle, "slots") and act_idle.slots) else None

        controls = ["torso", "chest", "hips"] + TAIL + NECK + [k + "_ik" for k in LEGS]
        if has_arms:
            for side in ("AL", "AR"):
                controls += [side + "_up", side + "_mid", side + "_hand"]

        # Remove previous k_walk / k_attack if rebuilding
        for aname in ("k_walk", "k_attack"):
            if aname in bpy.data.actions:
                bpy.data.actions.remove(bpy.data.actions[aname])

        if not rig.animation_data:
            rig.animation_data_create()

        # 1. Build `k_walk` (frames 0..9)
        act_walk = bpy.data.actions.new("k_walk")
        act_walk.use_fake_user = True
        rig.animation_data.action = act_walk
        if hasattr(rig.animation_data, "action_slot") and act_walk.slots:
            rig.animation_data.action_slot = act_walk.slots[0]

        for f in range(10):
            apply_pose(PB, make_walk_pose(f, ik0, paw_z_min, BH, has_arms), has_arms)
            for cname in controls:
                PB[cname].keyframe_insert("location", frame=f)
                PB[cname].keyframe_insert("rotation_quaternion", frame=f)

        # 2. Build `k_attack` (frames 10..15)
        act_atk = bpy.data.actions.new("k_attack")
        act_atk.use_fake_user = True
        rig.animation_data.action = act_atk
        if hasattr(rig.animation_data, "action_slot") and act_atk.slots:
            rig.animation_data.action_slot = act_atk.slots[0]

        for s_idx in range(6):
            f = 10 + s_idx
            apply_pose(PB, make_attack_pose(s_idx, ik0, paw_z_min, BH, has_arms), has_arms)
            for cname in controls:
                PB[cname].keyframe_insert("location", frame=f)
                PB[cname].keyframe_insert("rotation_quaternion", frame=f)

        # 3. Evaluate ALL 16 frames (0..9 walk, 10..15 attack) & project across ALL 16 headings to compute
        #    EXACT clip-free 1x cell size `(frameWidth, frameHeight)` and `(anchorX, anchorY)`!
        dx_min, dx_max = +1e9, -1e9
        dy_min, dy_max = +1e9, -1e9  # dy in screen-DOWN px relative to anchor (negative = above anchor, positive = below)
        z_mins = []

        for f in range(16):
            act_cur = act_walk if f < 10 else act_atk
            rig.animation_data.action = act_cur
            if hasattr(rig.animation_data, "action_slot") and act_cur.slots:
                rig.animation_data.action_slot = act_cur.slots[0]
            sc.frame_set(f)
            bpy.context.view_layer.update()

            dg = bpy.context.evaluated_depsgraph_get()
            ev = body.evaluated_get(dg)
            me_ev = ev.to_mesh()
            eco = np.zeros(len(me_ev.vertices) * 3, dtype=np.float32)
            me_ev.vertices.foreach_get("co", eco)
            ev.to_mesh_clear()
            eco = eco.reshape(-1, 3).astype(np.float64)
            M = np.array(ev.matrix_world)
            eco = eco @ M[:3, :3].T + M[:3, 3]
            z_mins.append(float(eco[:, 2].min()))

            pts = eco - gc[None, :]
            for col in range(16):
                th = math.radians(heading_turn_deg(col))
                ct, st = math.cos(th), math.sin(th)
                rx = pts[:, 0] * ct - pts[:, 1] * st
                ry = pts[:, 0] * st + pts[:, 1] * ct
                rz = pts[:, 2]
                w = np.stack([rx, ry, rz], axis=1)
                # Screen-right (+X) and screen-down (+Y = -UP_G) in 1x game pixels!
                px_r = (w @ RIGHT_G) * k_px
                px_d = -(w @ UP_G) * k_px
                dx_min = min(dx_min, float(px_r.min()))
                dx_max = max(dx_max, float(px_r.max()))
                dy_min = min(dy_min, float(px_d.min()))
                dy_max = max(dy_max, float(px_d.max()))

        # Add clean 4 px safety margin at 1x (= 16 px at 4x!) on all 4 sides, round to clean even integers!
        PAD = 4.0
        left_px = int(math.ceil(-dx_min + PAD))
        right_px = int(math.ceil(dx_max + PAD))
        top_px = int(math.ceil(-dy_min + PAD))
        bot_px = int(math.ceil(dy_max + PAD))

        # Keep anchor nicely centered horizontally (symmetric X) and clean even cell width/height
        half_w = max(left_px, right_px)
        W1 = 2 * half_w
        AX1 = half_w
        H1 = top_px + bot_px
        if H1 % 2 != 0:
            top_px += 1
            H1 += 1
        AY1 = top_px

        layout[f"L{lvl}"] = dict(
            level=lvl,
            k_px_per_unit_1x=round(k_px, 4),
            ground_center=[round(float(x), 5) for x in gc],
            frameWidth=W1,
            frameHeight=H1,
            anchorX=AX1,
            anchorY=AY1,
            sheetWidth_1x=W1 * 16,
            sheetHeight_1x=H1 * 16,
            raw_1x_bounds_rel_anchor=[round(dx_min, 2), round(dx_max, 2), round(dy_min, 2), round(dy_max, 2)],
            deformed_min_z_range=[round(min(z_mins), 4), round(max(z_mins), 4)],
        )

        # Restore `k_idle` as active action at frame 0 before saving so `k_idle` stays 100% untouched!
        rig.animation_data.action = act_idle
        if hasattr(rig.animation_data, "action_slot") and idle_slot is not None:
            rig.animation_data.action_slot = idle_slot
        sc.frame_set(0)
        bpy.context.view_layer.update()
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)
        print(
            f"L{lvl}: cell={W1}x{H1} anchor=({AX1},{AY1}) sheet1x={W1*16}x{H1*16} "
            f"raw_rel=[{dx_min:+.1f},{dx_max:+.1f},{dy_min:+.1f},{dy_max:+.1f}] "
            f"z_min=[{min(z_mins):+.4f}..{max(z_mins):+.4f}]"
        )

    out_json = os.path.join(BASE, "work/r2_layout.json")
    with open(out_json, "w") as fp:
        json.dump(layout, fp, indent=2)
    print(f"WROTE {out_json}")


if __name__ == "__main__":
    main()
