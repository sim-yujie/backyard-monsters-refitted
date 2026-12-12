#!/usr/bin/env python3
"""Build a real jointed feline 4-leg IK armature + 3-bone curved feline tail +
3-bone articulated dorsal shoulder arms (L3-L5) + strict watertight skinning +
lively predatory 2.4s standing-pose loop (`k_idle`) for Krallen levels 1-5.

Saves both models/krallen-L<N>.blend and models/krallen-L<N>.glb.

Usage:
  blender -b -P scripts/rig_and_idle.py -- <level 1..5> <fixed.glb> <out.blend> <out.glb> [--frames 48]
"""
import bpy
import bmesh
import math
import os
import sys
import numpy as np
from mathutils import Euler, Vector, kdtree

a = sys.argv[sys.argv.index("--") + 1:]
LVL = int(a[0])
SRC = os.path.abspath(a[1])
OUT_BLEND = os.path.abspath(a[2])
OUT_GLB = os.path.abspath(a[3])
FRAMES = int(a[a.index("--frames") + 1]) if "--frames" in a else 48
HAS_ARMS = LVL >= 3

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
assert len(meshes) == 1, f"Expected 1 mesh, got {len(meshes)}"
body = meshes[0]
body.name = f"krallen_L{LVL}"

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 1. Re-weld glTF UV-seam duplicates in-place so the .blend mesh has 0 boundary & 0 non-manifold edges
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bnd = sum(1 for e in bm.edges if e.is_boundary)
nm_e = sum(1 for e in bm.edges if not e.is_manifold)
nm_v = sum(1 for v in bm.verts if not v.is_manifold)
print(f"L{LVL} PRE-RIG CHECK: verts={len(bm.verts)} faces={len(bm.faces)} bnd={bnd} nm_e={nm_e} nm_v={nm_v}")
assert bnd == 0 and nm_e == 0 and nm_v == 0, f"Input mesh not watertight! bnd={bnd} nm_e={nm_e} nm_v={nm_v}"
bm.to_mesh(body.data)
bm.free()
body.data.update()

# 2. Normalize coordinates: head at -Y, tail at +Y, paws grounded at Z=0, torso centered X, Y-span = 1.0
co = np.array([tuple(v.co) for v in body.data.vertices], dtype=np.float64)
lo, hi = co.min(0), co.max(0)
span = hi - lo

# Verify head is at -Y (front end has much more mass/width than thin tail tip at +Y)
c_lo = co[co[:, 1] < lo[1] + 0.14 * span[1]]
c_hi = co[co[:, 1] > hi[1] - 0.14 * span[1]]
if len(c_hi) > len(c_lo) * 1.5:
    print(f"L{LVL}: flipping 180 deg around Z so head is at -Y")
    co[:, 0] = -co[:, 0]
    co[:, 1] = -co[:, 1]
    lo, hi = co.min(0), co.max(0)
    span = hi - lo

# Center X using lower torso & paws (so asymmetric shoulder arms never skew torso center!)
paw_band_raw = co[co[:, 2] < lo[2] + 0.14 * span[2]]
cx = float(0.5 * (np.percentile(paw_band_raw[:, 0], 10) + np.percentile(paw_band_raw[:, 0], 90)))
cy = float((lo[1] + hi[1]) * 0.5)
cz = float(lo[2])
scale = 1.0 / max(span[1], 1e-6)
co = (co - np.array([cx, cy, cz])) * scale
for i, v in enumerate(body.data.vertices):
    v.co = Vector(co[i].tolist())
body.data.update()

lo, hi = co.min(0), co.max(0)
H = float(hi[2])
# Torso back height BH (excluding tall dorsal spikes on L4-L5): use 82nd pct Z of mid-back core |x|<0.12
core_torso = co[(co[:, 1] > -0.15) & (co[:, 1] < 0.22) & (np.abs(co[:, 0]) < 0.12)]
BH = float(np.clip(np.percentile(core_torso[:, 2], 82), 0.34, 0.41)) if len(core_torso) else 0.37
print(f"L{LVL} NORM: bbox=({lo.round(3)} .. {hi.round(3)}) total_H={H:.3f} torso_BH={BH:.3f}")

# 3. Auto-measure the 4 walking legs from paw & knee/hock bands
paw_band = co[co[:, 2] < 0.16 * BH]
front_y_est = float(np.percentile(paw_band[:, 1], 20))
back_y_est = float(np.percentile(paw_band[:, 1], 80))
y_split = 0.5 * (front_y_est + back_y_est)

# In Blender: head at -Y, +Z up -> -X is beast's RIGHT (FR/HR), +X is beast's LEFT (FL/HL)!
# Keep consistent naming (FL = +X front-left, FR = -X front-right, HL = +X hind-left, HR = -X hind-right)
leg_pts = {}
paw_z_min = {}
for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
    m_y = (paw_band[:, 1] < y_split) if is_front else (paw_band[:, 1] >= y_split)
    m_x = (paw_band[:, 0] >= 0.0) if is_pos_x else (paw_band[:, 0] < 0.0)
    pts = paw_band[m_y & m_x]
    hx = float(pts[:, 0].mean())
    hy = float(pts[:, 1].mean())
    pz = float(pts[:, 2].min())
    paw_z_min[k] = pz

    knee_band = co[
        (co[:, 2] > 0.26 * BH)
        & (co[:, 2] < 0.44 * BH)
        & (np.hypot(co[:, 0] - hx, co[:, 1] - hy) < 0.14)
    ]
    kx = float(knee_band[:, 0].mean()) if len(knee_band) > 10 else hx
    ky = float(knee_band[:, 1].mean()) if len(knee_band) > 10 else hy

    # 3-segment feline leg with clear anatomical joint bend hints:
    # Foreleg: shoulder -> elbow (angled BACK +y) -> wrist (slightly FORWARD -y) -> ankle -> paw toe
    # Hindleg: hip -> stifle (angled FORWARD -y) -> hock (angled sharply BACK +y, feline digitigrade!) -> ankle -> paw toe
    top_z = 0.72 * BH
    mid1_z = 0.48 * BH
    mid2_z = 0.26 * BH
    ank_z = 0.10 * BH
    toe_z = 0.02 * BH
    if is_front:
        p_top = (hx * 0.72, hy + 0.095, top_z)
        p_m1 = (hx * 0.90, hy + 0.115, mid1_z)   # elbow sits back
        p_m2 = (kx, ky - 0.010, mid2_z)          # wrist sits slightly forward
    else:
        p_top = (hx * 0.72, hy - 0.075, top_z)
        p_m1 = (hx * 0.92, hy - 0.085, mid1_z)   # stifle sits forward
        p_m2 = (kx, ky + 0.048, mid2_z)          # feline hock sits back!
    p_ank = (hx, hy, ank_z)
    p_toe = (hx, hy - 0.075, toe_z)
    leg_pts[k] = [p_top, p_m1, p_m2, p_ank, p_toe]
    print(f"  LEG {k}: paw=({hx:+.3f},{hy:+.3f},z={pz:.4f}) knee=({kx:+.3f},{ky:+.3f})")

front_leg_y = 0.5 * (leg_pts["FL"][3][1] + leg_pts["FR"][3][1])
back_leg_y = 0.5 * (leg_pts["HL"][3][1] + leg_pts["HR"][3][1])
mid_y = 0.5 * (front_leg_y + back_leg_y)
snout_y = float(lo[1])
tail_tip_y = float(hi[1])

# Snout / head center
front_face = co[(co[:, 1] < snout_y + 0.11) & (co[:, 2] < 0.95 * BH)]
snout_z = float(np.median(front_face[:, 2])) if len(front_face) else 0.52 * BH

# 3-bone curved feline tail: trace along actual tail vertices behind the hips!
# Note: tail may curl back slightly at tip, so trace by arc/Y slices behind back_leg_y + 0.04
tail_mask = (co[:, 1] > back_leg_y + 0.04) & (co[:, 2] > 0.25 * BH)
tail_verts = co[tail_mask]
if len(tail_verts) > 30:
    ty_min = float(np.percentile(tail_verts[:, 1], 5))
    ty_max = float(np.percentile(tail_verts[:, 1], 98))
    knots = []
    for frac in (0.04, 0.36, 0.72, 0.97):
        y_t = ty_min + frac * (ty_max - ty_min)
        sl = tail_verts[np.abs(tail_verts[:, 1] - y_t) < 0.045]
        if len(sl) < 5:
            idx_near = np.argsort(np.abs(tail_verts[:, 1] - y_t))[:15]
            sl = tail_verts[idx_near]
        knots.append((float(np.median(sl[:, 0])), float(np.median(sl[:, 1])), float(np.median(sl[:, 2]))))
    # For the final tip, pick the highest-Z / farthest-Y point of the curled feline tail tip
    tip_band = tail_verts[tail_verts[:, 1] > ty_min + 0.80 * (ty_max - ty_min)]
    if len(tip_band) > 5:
        top_tip = tip_band[np.argmax(tip_band[:, 2])]
        knots[-1] = (float(top_tip[0]), float(top_tip[1]), float(top_tip[2]))
    P_TAIL = knots
else:
    P_TAIL = [
        (0.0, back_leg_y + 0.05, 0.72 * BH),
        (0.0, back_leg_y + 0.15, 0.62 * BH),
        (0.0, tail_tip_y - 0.05, 0.68 * BH),
        (0.0, tail_tip_y, 0.85 * BH),
    ]
print("  TAIL:", [tuple(round(v, 3) for v in p) for p in P_TAIL])

# Auto-trace BOTH extra dorsal shoulder arms on L3-L5 (AL on +X, AR on -X)
# Each arm: 3 bones: _up (shoulder socket -> elbow), _mid (elbow -> wrist), _hand (wrist -> claws)
arm_pts = {}
arm_masks = {}
if HAS_ARMS:
    for side, sgn in (("AL", +1.0), ("AR", -1.0)):
        # Restrict to protruding upper arm vertices outside torso (|x| > 0.145, y < +0.05, z > 0.07)
        m_arm = (co[:, 0] * sgn > 0.145) & (co[:, 1] < 0.05) & (co[:, 2] > 0.075)
        pts = co[m_arm]
        assert len(pts) > 200, f"L{LVL} {side} arm detection failed (n={len(pts)})"
        ax = pts[:, 0] * sgn
        # Shoulder root on upper scapula (restrict z > 0.52*BH so lower foreleg never pulls root forward/down!)
        p_root_band = pts[(ax < 0.20) & (pts[:, 2] > 0.52 * BH)]
        if len(p_root_band) < 10:
            p_root_band = pts[ax < 0.20]
        p0 = (
            sgn * 0.115,
            float(np.median(p_root_band[:, 1])),
            float(np.clip(np.median(p_root_band[:, 2]), 0.72 * BH, 1.05 * BH)),
        )
        # Elbow sits at the peak/bend around 52-68% along |x| (highest Z region of arm!)
        q_elb = float(np.percentile(ax, 52))
        elb_band = pts[(ax >= q_elb - 0.035) & (ax <= q_elb + 0.035)]
        p1 = (float(np.median(elb_band[:, 0])), float(np.median(elb_band[:, 1])), float(np.percentile(elb_band[:, 2], 65)))
        # Wrist sits around 80% along |x|
        q_wri = float(np.percentile(ax, 82))
        wri_band = pts[(ax >= q_wri - 0.028) & (ax <= q_wri + 0.028)]
        p2 = (float(np.median(wri_band[:, 0])), float(np.median(wri_band[:, 1])), float(np.median(wri_band[:, 2])))
        # Claw tip at farthest outer/lower extreme
        outer = pts[ax > np.percentile(ax, 92)]
        p3 = (float(np.median(outer[:, 0])), float(np.median(outer[:, 1])), float(np.percentile(outer[:, 2], 25)))
        arm_pts[side] = [p0, p1, p2, p3]
        arm_masks[side] = m_arm
        print(f"  ARM {side}: {[tuple(round(v, 3) for v in p) for p in arm_pts[side]]}")

# Spine, chest, hips, neck, head landmarks
P_MID = (0.0, mid_y, 0.62 * BH)
P_CHEST = (0.0, front_leg_y + 0.12, 0.68 * BH)
P_HIPS = (0.0, back_leg_y - 0.04, 0.66 * BH)
P_NECK = [
    (0.0, front_leg_y + 0.10, 0.70 * BH),
    (0.0, front_leg_y - 0.01, 0.66 * BH),
    (0.0, snout_y + 0.14, max(0.55 * BH, snout_z + 0.02)),
    (0.0, snout_y + 0.01, snout_z),
]

# 4. Build Armature
arm = bpy.data.armatures.new(f"k_rig_L{LVL}")
rig = bpy.data.objects.new("k_rig", arm)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.edit_bones


def add_bone(name, head, tail, parent=None, deform=True, connect=False):
    b = eb.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if (b.tail - b.head).length < 1e-4:
        b.tail = b.head + Vector((0, 0, 0.05))
    b.use_deform = deform
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    return b


def add_chain(names, pts, parent, deform=True):
    for i, n in enumerate(names):
        add_bone(n, pts[i], pts[i + 1], parent if i == 0 else names[i - 1], deform, connect=(i > 0))


add_bone("root", (0, 0, 0), (0, 0.18, 0), deform=False)
add_bone("torso", P_MID, (P_MID[0], P_MID[1], P_MID[2] + 0.12), "root", deform=False)
add_bone("chest", P_MID, P_CHEST, "torso")
add_bone("hips", P_MID, P_HIPS, "torso")
add_chain(["tail1", "tail2", "tail3"], P_TAIL, "hips")
add_chain(["neck1", "neck2", "head"], P_NECK, "chest")

LEGS = ["FL", "FR", "HL", "HR"]
for k in LEGS:
    pts = leg_pts[k]
    add_chain([k + "_up", k + "_mid", k + "_low"], pts[:-1], "chest" if k[0] == "F" else "hips")
    ank, toe = pts[-2], pts[-1]
    add_bone(k + "_ik", ank, (ank[0], ank[1] + 0.07, ank[2]), "root", deform=False)
    add_bone(k + "_foot", ank, toe, k + "_ik")

ARMS = ["AL", "AR"] if HAS_ARMS else []
for side in ARMS:
    add_chain([side + "_up", side + "_mid", side + "_hand"], arm_pts[side], "chest")

bpy.ops.armature.select_all(action="SELECT")
bpy.ops.armature.calculate_roll(type="GLOBAL_POS_Z")
bpy.ops.object.mode_set(mode="POSE")
for k in LEGS:
    c = rig.pose.bones[k + "_low"].constraints.new("IK")
    c.target = rig
    c.subtarget = k + "_ik"
    c.chain_count = 3
    for seg in (k + "_up", k + "_mid", k + "_low"):
        rig.pose.bones[seg].ik_stretch = 0.05
    rig.pose.bones[k + "_up"].ik_stiffness_x = 0.22
    rig.pose.bones[k + "_up"].ik_stiffness_z = 0.22

for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"
bpy.ops.object.mode_set(mode="OBJECT")

# 5. Automatic heat weighting directly on the watertight mesh + surgical weight hygiene!
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type="ARMATURE_AUTO")

arm_mod = next(m for m in body.modifiers if m.type == "ARMATURE")
arm_mod.use_deform_preserve_volume = True

me = body.data
n_verts = len(me.vertices)
vg_names = [g.name for g in body.vertex_groups]
gi = {n: i for i, n in enumerate(vg_names)}
Wt = np.zeros((n_verts, len(vg_names)), dtype=np.float32)
for v in me.vertices:
    for g in v.groups:
        Wt[v.index, g.group] = g.weight

weighted = int((Wt.sum(1) > 0).sum())
print(f"L{LVL} HEAT WEIGHTED: {weighted}/{n_verts} verts, groups={len(vg_names)}")
assert weighted > 0, "Heat weighting failed!"
if weighted < n_verts:
    ok = np.nonzero(Wt.sum(1) > 0)[0]
    kd = kdtree.KDTree(len(ok))
    for i in ok:
        kd.insert(Vector(co[i].tolist()), int(i))
    kd.balance()
    for i in np.nonzero(Wt.sum(1) == 0)[0]:
        Wt[i] = Wt[kd.find(Vector(co[i].tolist()))[1]]

# Sample vertex Base Color for eye glow detection
nt = me.materials[0].node_tree
tex_img = next(
    n.image
    for n in nt.nodes
    if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"
)
TW, TH = tex_img.size
px = np.array(tex_img.pixels[:], dtype=np.float32).reshape(TH, TW, 4)
uv_data = me.uv_layers.active.data
vcol = np.zeros((n_verts, 3), dtype=np.float32)
for l in me.loops:
    u, v = uv_data[l.index].uv
    vcol[l.vertex_index] = px[min(max(int(v * TH), 0), TH - 1), min(max(int(u * TW), 0), TW - 1), :3]

# ---- A. Rigid Planted Paws (bottom 0.095*BH of each walking leg -> 100% foot bone so claws stay locked flat!)
paw_count = 0
for k in LEGS:
    ank = leg_pts[k][-2]
    m = (co[:, 2] < 0.095 * BH) & (np.hypot(co[:, 0] - ank[0], co[:, 1] - ank[1]) < 0.145)
    Wt[m] = 0.0
    Wt[m, gi[k + "_foot"]] = 1.0
    paw_count += int(m.sum())

# ---- B. Rigid Head + Jaw Tusks + Brow Spikes (front of snout/head stays clean & unwarped!)
head_core = (co[:, 1] < snout_y + 0.145) & (co[:, 2] > 0.22 * BH) & (np.abs(co[:, 0]) < 0.15)
leg_arm_ids = [
    i for i, n in enumerate(vg_names)
    if n[:2] in ("FL", "FR", "HL", "HR", "AL", "AR")
]
if head_core.any():
    idx_h = np.nonzero(head_core)[0]
    Wt[idx_h[:, None], leg_arm_ids] = 0.0
    hsum = Wt[idx_h].sum(1)
    for zi in idx_h[hsum < 1e-4]:
        Wt[zi, gi["head"]] = 1.0

# ---- C. Clean Isolation Between Dorsal Shoulder Arms and Walking Legs / Torso (L3-L5)!
arm_iso_count = 0
if HAS_ARMS:
    leg_ids = [i for i, n in enumerate(vg_names) if n[:2] in ("FL", "FR", "HL", "HR")]
    arm_ids = [i for i, n in enumerate(vg_names) if n[:2] in ("AL", "AR")]
    # 1. Outer arm vertices (|x| > 0.175, y < 0.05, z > 0.075): NEVER influenced by legs or tail or head!
    for side, sgn in (("AL", +1.0), ("AR", -1.0)):
        outer_arm = (co[:, 0] * sgn > 0.170) & (co[:, 1] < 0.05) & (co[:, 2] > 0.075)
        other_side = "AR" if side == "AL" else "AL"
        forbid = [i for i, n in enumerate(vg_names) if not (n.startswith(side + "_") or n == "chest")]
        idx_a = np.nonzero(outer_arm)[0]
        if len(idx_a):
            Wt[idx_a[:, None], forbid] = 0.0
            # Re-assign any zeroed outer-arm vertices smoothly to nearest bone in this arm chain
            s_a = Wt[idx_a].sum(1)
            for zi in idx_a[s_a < 1e-4]:
                dists = [
                    (np.linalg.norm(co[zi] - 0.5 * (np.array(arm_pts[side][j]) + np.array(arm_pts[side][j + 1]))), j)
                    for j in range(3)
                ]
                best_j = min(dists)[1]
                bname = (side + "_up", side + "_mid", side + "_hand")[best_j]
                Wt[zi, gi[bname]] = 1.0
            arm_iso_count += len(idx_a)

    # 2. Walking legs & lower belly (z < 0.45*BH and |x| < 0.165): NEVER pulled by upper shoulder arms!
    legs_zone = (co[:, 2] < 0.52 * BH) & (np.abs(co[:, 0]) < 0.165)
    idx_lz = np.nonzero(legs_zone)[0]
    if len(idx_lz):
        Wt[idx_lz[:, None], arm_ids] = 0.0
        s_l = Wt[idx_lz].sum(1)
        for zi in idx_lz[s_l < 1e-4]:
            Wt[zi, gi["chest"] if co[zi, 1] < mid_y else gi["hips"]] = 1.0

    # 3. Dorsal spine spikes (high center ridge |x| < 0.10, z > 0.88*BH): keep on trunk, never pulled by arms!
    ridge = (np.abs(co[:, 0]) < 0.10) & (co[:, 2] > 0.88 * BH)
    idx_r = np.nonzero(ridge)[0]
    if len(idx_r):
        Wt[idx_r[:, None], arm_ids + leg_ids] = 0.0
        s_r = Wt[idx_r].sum(1)
        for zi in idx_r[s_r < 1e-4]:
            Wt[zi, gi["chest"] if co[zi, 1] < mid_y else gi["hips"]] = 1.0

# ---- D. Clean Tail Isolation (tail behind back legs never pulls hind legs & vice versa)
tail_ids = [gi[n] for n in ("tail1", "tail2", "tail3")]
tail_only = (co[:, 1] > back_leg_y + 0.10) & (co[:, 2] > 0.30 * BH)
idx_t = np.nonzero(tail_only)[0]
if len(idx_t):
    non_tail = [i for i, n in enumerate(vg_names) if n not in ("tail1", "tail2", "tail3", "hips")]
    Wt[idx_t[:, None], non_tail] = 0.0
    st = Wt[idx_t].sum(1)
    for zi in idx_t[st < 1e-4]:
        Wt[zi, gi["tail2"]] = 1.0

# Normalize all vertex weights
Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
for v in me.vertices:
    for j in range(len(vg_names)):
        w_val = float(Wt[v.index, j])
        if w_val > 0.002:
            body.vertex_groups[j].add([v.index], w_val, "REPLACE")
        else:
            body.vertex_groups[j].remove([v.index])

# ---- E. Glowing Amber Eye Shader Polish (tight eye-socket bounds so only glowing irises emit!)
r_, g_, b_ = vcol.T
eye_mask = (
    (r_ > 0.58)
    & (g_ > 0.22)
    & (b_ < 0.08)
    & (r_ > g_ * 1.45)
    & (co[:, 1] < snout_y + 0.105)
    & (co[:, 1] > snout_y + 0.040)
    & (co[:, 2] > snout_z + 0.025)
    & (co[:, 2] < snout_z + 0.085)
    & (np.abs(co[:, 0]) > 0.022)
    & (np.abs(co[:, 0]) < 0.068)
)
at_e = me.attributes.new("eye_glow", "FLOAT", "POINT")
at_e.data.foreach_set("value", eye_mask.astype(np.float32))
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
tex_sock = bsdf.inputs["Base Color"].links[0].from_socket
n_ae = nt.nodes.new("ShaderNodeAttribute")
n_ae.attribute_name = "eye_glow"
m_e = nt.nodes.new("ShaderNodeMath")
m_e.operation = "MULTIPLY"
m_e.inputs[1].default_value = 0.38
nt.links.new(n_ae.outputs["Fac"], m_e.inputs[0])
nt.links.new(tex_sock, bsdf.inputs["Emission Color"])
nt.links.new(m_e.outputs[0], bsdf.inputs["Emission Strength"])

print(f"L{LVL} RIGGED: paws={paw_count} arm_iso={arm_iso_count} eyes={int(eye_mask.sum())} bones={len(rig.pose.bones)}")

# 6. Lively, Predatory, Non-Stiff Feline Standing-Pose Loop (`k_idle`, 48 frames @ 20 fps = 2.4 s)
# Incorporates the owner's Round 2c Krampus ruling: L1-L2 get bolder motion so they read vividly even at 1x zoom!
PB = rig.pose.bones
D = math.radians
Z3 = (0.0, 0.0, 0.0)
TAIL = ["tail1", "tail2", "tail3"]
NECK = ["neck1", "neck2", "head"]
CONTROLS = ["torso", "chest", "hips"] + TAIL + NECK + [k + "_ik" for k in LEGS]
for side in ARMS:
    CONTROLS += [side + "_up", side + "_mid", side + "_hand"]

# Per-level feline idle tuning:
# - L1-L2: agile young/mutating hunting jaguar — bold chest breathing heave, prowling shoulder roll, alert head scan, whippy feline tail swish
# - L3-L5: menacing six-limbed apex predator — deep powerful ribcage breath, coiled leg flex, predatory weaving upper shoulder arms & claw curl, heavy lashing tail
LEVEL_STYLE = {
    1: dict(crouch=0.014, breath=0.044, sway=0.022, chest_p=7.2, hips_p=4.5, head_up=(3.5, 4.0, 3.0), head_yaw=9.0, head_roll=5.5, tail_amp=1.35, arm_lift_l=0.0, arm_amp=0.0),
    2: dict(crouch=0.014, breath=0.042, sway=0.020, chest_p=6.5, hips_p=4.2, head_up=(3.0, 3.5, 2.5), head_yaw=8.2, head_roll=5.0, tail_amp=1.25, arm_lift_l=0.0, arm_amp=0.0),
    3: dict(crouch=0.014, breath=0.036, sway=0.018, chest_p=5.8, hips_p=3.8, head_up=(3.0, 3.5, 2.5), head_yaw=7.5, head_roll=4.5, tail_amp=1.18, arm_lift_l=8.0, arm_amp=1.15),
    4: dict(crouch=0.014, breath=0.034, sway=0.017, chest_p=5.5, hips_p=3.6, head_up=(2.5, 3.0, 2.5), head_yaw=7.0, head_roll=4.2, tail_amp=1.12, arm_lift_l=12.0, arm_amp=1.10),
    5: dict(crouch=0.014, breath=0.032, sway=0.016, chest_p=5.2, hips_p=3.4, head_up=(2.5, 3.0, 2.5), head_yaw=6.5, head_roll=4.0, tail_amp=1.05, arm_lift_l=12.0, arm_amp=1.05),
}
ST = LEVEL_STYLE[LVL]


def rot_m(rot):
    return Euler((D(-rot[0]), D(rot[1]), D(rot[2])), "XYZ").to_matrix()


def put(name, d=Z3, rot=Z3):
    pb = PB[name]
    L = pb.bone.matrix_local.to_3x3()
    pb.location = L.inverted() @ Vector(d)
    pb.rotation_quaternion = (L.inverted() @ rot_m(rot) @ L).to_quaternion()


def idle_pose(f):
    ph = f / float(FRAMES)
    a = 2.0 * math.pi * ph
    # Organic feline breathing (deep coiled inhale, smooth predatory exhale)
    br = math.sin(a) + 0.16 * math.sin(2.0 * a - 0.35)
    sway = math.sin(a - 0.55)
    h2 = math.sin(2.0 * a - 0.6)
    br_lag = math.sin(a - 0.65) + 0.14 * math.sin(2.0 * a - 0.95)
    sway_lag = math.sin(a - 1.15)

    crouch = ST["crouch"] * BH
    # Center breathing slightly upward so exhale crouches deeply without jamming lower ankles below Z=0!
    breath_z = ST["breath"] * BH * (br + 0.25)
    sway_x = ST["sway"] * sway

    p = {}
    p["torso"] = (sway_x, 0.010 * math.cos(a), -crouch + breath_z)
    p["torso_r"] = (-2.0 + 3.4 * br, -3.2 * sway, 2.0 * sway)

    cp, hp = ST["chest_p"], ST["hips_p"]
    p["chest_r"] = (-1.2 + cp * br, -2.4 * sway, -2.5 + 3.8 * sway)
    p["hips_r"] = (2.0 - hp * br, 2.4 * sway, 2.2 - 3.0 * sway)

    # Alert snarling feline head scan, tilt & breath bob
    hu, hy, hr = ST["head_up"], ST["head_yaw"], ST["head_roll"]
    p["neck"] = [
        (hu[0] - 3.2 * br_lag, 0.8 * sway, 1.5 + 0.40 * hy * sway),
        (hu[1] + 2.2 * br_lag, 1.0 * sway_lag, 1.2 + 0.35 * hy * sway_lag),
        (hu[2] + 4.0 * math.sin(a - 0.85) + 1.5 * h2, -1.8 + hr * math.sin(a - 0.4), 1.0 + 0.40 * hy * math.sin(a + 0.3)),
    ]

    # Sinuous 3-segment big-cat tail S-curve lash (traveling wave down tail1 -> tail2 -> tail3!)
    ta = ST["tail_amp"]
    p["tail"] = [
        (3.0 + 6.5 * ta * math.sin(a - 0.3), 0.0, 12.0 * ta * math.sin(a - 0.2) + 4.0 * ta * h2),
        (-2.0 + 8.5 * ta * math.sin(a - 0.9), 0.0, 17.0 * ta * math.sin(a - 0.85) - 6.0 * ta * math.cos(2.0 * a - 0.4)),
        (4.0 + 10.0 * ta * math.sin(a - 1.5), 0.0, 22.0 * ta * math.sin(a - 1.55) + 8.0 * ta * math.sin(2.0 * a - 1.1)),
    ]

    # Planted paws locked flat at ground plane (compensate any tiny raw paw_z_min offset so all 4 sit flush on Z=0!)
    for k in LEGS:
        p[k] = (0.0, 0.0, -paw_z_min[k])
        p[k + "_r"] = Z3

    # Articulated dorsal shoulder arms (L3-L5): predatory breathing rise/spread + elbow & claw weave!
    if HAS_ARMS:
        aa = ST["arm_amp"]
        lift_l = ST["arm_lift_l"]
        # Notice: around Y axis, positive roll tilts +X arm UP and -X arm DOWN (or vice versa via rot_m: rot[1] is +Y roll)
        # Let's check: Euler((D(-rx), D(ry), D(rz))): +ry rotates +X toward -Z (down) and -X toward +Z (up)!
        # So to lift +X arm (AL) UP, use NEGATIVE ry! To lift -X arm (AR) UP, use POSITIVE ry!
        # Inhale (br > 0): both arms lift & spread menacingly; alternating subtle predatory weave via sway!
        p["AL_up"] = (3.0 + 5.0 * aa * br, -lift_l - 8.5 * aa * br - 4.0 * aa * sway, 3.0 + 6.5 * aa * sway)
        p["AL_mid"] = (-4.0 + 7.5 * aa * br_lag, -3.0 - 6.0 * aa * br_lag, -4.0 + 7.0 * aa * sway_lag)
        p["AL_hand"] = (8.0 * aa * math.sin(a - 1.15), -4.0 * aa * math.sin(a - 1.15), 5.0 * aa * math.sin(2.0 * a - 0.9))

        p["AR_up"] = (2.0 + 5.0 * aa * math.sin(a - 0.35), +7.5 * aa * br - 4.0 * aa * sway, -3.0 + 6.5 * aa * sway)
        p["AR_mid"] = (-3.0 + 7.5 * aa * math.sin(a - 0.95), +5.5 * aa * br_lag, 4.0 + 7.0 * aa * sway_lag)
        p["AR_hand"] = (8.0 * aa * math.sin(a - 1.45), +4.0 * aa * math.sin(a - 1.45), -5.0 * aa * math.sin(2.0 * a - 1.2))
    return p


def apply_pose(p):
    put("torso", p["torso"], p["torso_r"])
    put("chest", rot=p["chest_r"])
    put("hips", rot=p["hips_r"])
    for i, n in enumerate(NECK):
        put(n, rot=p["neck"][i])
    for i, n in enumerate(TAIL):
        put(n, rot=p["tail"][i])
    for k in LEGS:
        put(k + "_ik", p[k], p[k + "_r"])
    for side in ARMS:
        for seg in ("_up", "_mid", "_hand"):
            put(side + seg, rot=p[side + seg])


act = bpy.data.actions.new("k_idle")
act.use_fake_user = True
if not rig.animation_data:
    rig.animation_data_create()
rig.animation_data.action = act

bpy.context.scene.frame_start = 0
bpy.context.scene.frame_end = FRAMES - 1
bpy.context.scene.render.fps = 20

for f in range(FRAMES):
    apply_pose(idle_pose(f))
    for n in CONTROLS:
        PB[n].keyframe_insert("location", frame=f)
        PB[n].keyframe_insert("rotation_quaternion", frame=f)

bpy.context.scene.frame_set(0)
apply_pose(idle_pose(0))
bpy.context.view_layer.update()

# Sanity-check deformed paw grounding across frames 0, 12, 24, 36
dg = bpy.context.evaluated_depsgraph_get()
min_zs = []
for fr in (0, 12, 24, 36):
    bpy.context.scene.frame_set(fr)
    bpy.context.view_layer.update()
    ev = body.evaluated_get(dg)
    me_ev = ev.to_mesh()
    c_ev = np.zeros(len(me_ev.vertices) * 3, dtype=np.float32)
    me_ev.vertices.foreach_get("co", c_ev)
    ev.to_mesh_clear()
    c_ev = c_ev.reshape(-1, 3)
    min_zs.append(round(float(c_ev[:, 2].min()), 4))
print(f"L{LVL} DEFORMED min_z (f0,12,24,36): {min_zs}")

bpy.context.scene.frame_set(0)
bpy.context.view_layer.update()

os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    export_animations=True,
    export_frame_range=True,
    export_force_sampling=True,
)
print(f"WROTE {OUT_BLEND} & {OUT_GLB}")
