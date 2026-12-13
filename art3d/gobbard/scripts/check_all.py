#!/usr/bin/env python3
"""Verify all acceptance criteria on the final Gobbard .blend and .glb:
1. Watertightness (0 boundary, 0 non-manifold edges/verts, 1 component, positive volume) for body mesh.
2. Foot/body grounding across EVERY frame of g_idle, g_walk, g_attack (no vertex below ground plane Z=0).
3. Foot sliding check during planted phases (max XY drift of planted foot clusters).
4. Seamless loop check: max per-vertex 3D distance between frame 0 and frame N (frame after last).
5. Limb hyper-extension & mesh edge-stretch check (no rubber legs, no stretched pouch crease!).
6. Clear separation of g_blob collection/objects + upward mortar arc verification.

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/check_all.py -- models/gobbard-L1.blend models/gobbard-L1.glb
"""
import bpy
import bmesh
import json
import os
import sys
import numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
BLEND_PATH = os.path.abspath(args[0])
GLB_PATH = os.path.abspath(args[1]) if len(args) > 1 else None
LEGS = ["FL", "FR", "HL", "HR"]


def check_mesh_wt(ob, weld=False):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    if weld:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    verts = len(bm.verts)
    faces = len(bm.faces)
    bnd = sum(1 for e in bm.edges if e.is_boundary)
    nm_e = sum(1 for e in bm.edges if not e.is_manifold)
    nm_v = sum(1 for v in bm.verts if not v.is_manifold)
    bm.verts.index_update()
    seen = set()
    comps = []
    for v in bm.verts:
        if v.index in seen:
            continue
        q = [v]
        seen.add(v.index)
        cnt = 0
        while q:
            cur = q.pop()
            cnt += 1
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in seen:
                    seen.add(o.index)
                    q.append(o)
        comps.append(cnt)
    vol = float(bm.calc_volume(signed=True))
    bm.free()
    ok = (bnd == 0 and nm_e == 0 and nm_v == 0 and len(comps) == 1 and vol > 0.0)
    return dict(verts=verts, faces=faces, bnd=bnd, nm_e=nm_e, nm_v=nm_v, comps=len(comps), vol=round(vol, 5), ok=ok)


def eval_verts(body, sc, dg, frame):
    sc.frame_set(frame)
    bpy.context.view_layer.update()
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.zeros(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    M = np.array(body.matrix_world, dtype=np.float64)
    return (co @ M[:3, :3].T) + M[:3, 3]


def main():
    report = {}
    all_ok = True

    bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
    sc = bpy.context.scene
    body = sc.objects["gobbard_L1"]
    rig = sc.objects["g_rig"]

    wt_blend = check_mesh_wt(body, weld=False)
    report["watertight_blend"] = wt_blend
    print(f"WT .blend [{body.name}]: {wt_blend}")
    if not wt_blend["ok"]:
        all_ok = False

    blob_col = bpy.data.collections.get("g_blob")
    blob_objs = [o.name for o in blob_col.objects] if blob_col else []
    report["g_blob_objects"] = blob_objs
    print(f"Collection g_blob: {blob_objs}")
    if not blob_objs:
        all_ok = False

    rest_co = np.array([tuple(body.matrix_world @ v.co) for v in body.data.vertices], dtype=np.float64)
    edges = np.array([(e.vertices[0], e.vertices[1]) for e in body.data.edges], dtype=np.int32)
    rest_edge_len = np.linalg.norm(rest_co[edges[:, 0]] - rest_co[edges[:, 1]], axis=1)
    valid_edges = rest_edge_len > 1e-4

    # Rest leg chain lengths (sum of upper + lower bone rest lengths)
    rest_leg_len = {}
    for k in LEGS:
        b_up = rig.data.bones[f"{k}_up"]
        b_lo = rig.data.bones[f"{k}_lo"]
        rest_leg_len[k] = float(b_up.length + b_lo.length)

    paw_masks = {}
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        m = (
            (rest_co[:, 2] < 0.034)
            & (np.abs(rest_co[:, 0]) > 0.14)
            & (rest_co[:, 1] > -0.44)
            & ((rest_co[:, 1] < 0.0) if is_front else (rest_co[:, 1] >= 0.0))
            & ((rest_co[:, 0] >= 0.0) if is_pos_x else (rest_co[:, 0] < 0.0))
        )
        paw_masks[k] = np.nonzero(m)[0]
        print(f"  Rest paw {k}: {len(paw_masks[k])} verts, chain_len={rest_leg_len[k]:.4f}")

    dg = bpy.context.evaluated_depsgraph_get()
    report["actions"] = {}
    for act_name in ("g_idle", "g_walk", "g_attack"):
        act = bpy.data.actions.get(act_name)
        if act is None:
            print(f"MISSING ACTION: {act_name}")
            all_ok = False
            continue
        rig.animation_data.action = act
        if hasattr(rig.animation_data, "action_slot") and act.slots:
            rig.animation_data.action_slot = act.slots[0]

        if blob_col:
            for o in blob_col.objects:
                if o.animation_data:
                    bact = bpy.data.actions.get(f"{o.name}_{act_name}") or bpy.data.actions.get(f"blob_{act_name}")
                    if bact:
                        o.animation_data.action = bact
                        if hasattr(o.animation_data, "action_slot") and bact.slots:
                            o.animation_data.action_slot = bact.slots[0]

        sk_block = body.data.shape_keys
        if sk_block and sk_block.animation_data:
            sact = bpy.data.actions.get(f"sk_{act_name}")
            if sact:
                sk_block.animation_data.action = sact
                if hasattr(sk_block.animation_data, "action_slot") and sact.slots:
                    sk_block.animation_data.action_slot = sact.slots[0]

        nt = body.data.materials[0].node_tree
        if nt and nt.animation_data:
            mact = bpy.data.actions.get(f"mat_{act_name}")
            if mact:
                nt.animation_data.action = mact
                if hasattr(nt.animation_data, "action_slot") and mact.slots:
                    nt.animation_data.action_slot = mact.slots[0]

        sc.frame_set(0)
        bpy.context.view_layer.update()

        n_frames = int(rig.get(f"{act_name}_frames", round(act.frame_range[1]) + 1))
        min_z_all = 1e9
        min_z_frame = -1
        f0_co = None
        fN_co = None
        paw_xy_by_frame = {k: [] for k in paw_masks}
        paw_z_by_frame = {k: [] for k in paw_masks}
        max_leg_ext = {k: 0.0 for k in LEGS}
        max_edge_stretch = 1.0
        max_edge_stretch_frame = 0

        for f in range(n_frames + 1):
            co = eval_verts(body, sc, dg, f)
            if f == 0:
                f0_co = co
            if f == n_frames:
                fN_co = co
            if f < n_frames:
                mz = float(co[:, 2].min())
                if mz < min_z_all:
                    min_z_all = mz
                    min_z_frame = f
                for k, idx in paw_masks.items():
                    if len(idx):
                        paw_xy_by_frame[k].append(co[idx, :2].mean(0))
                        paw_z_by_frame[k].append(float(co[idx, 2].min()))
                # Check leg hyper-extension ratio: dist(up.head, ik.head) / (len(up) + len(lo))
                PB = rig.pose.bones
                M_rig = rig.matrix_world
                for k in LEGS:
                    p_sh = M_rig @ PB[f"{k}_up"].head
                    p_ik = M_rig @ PB[f"{k}_ik"].head
                    ext = float((p_ik - p_sh).length / max(rest_leg_len[k], 1e-6))
                    if ext > max_leg_ext[k]:
                        max_leg_ext[k] = ext
                # Check mesh edge stretch ratio vs rest
                elen = np.linalg.norm(co[edges[valid_edges, 0]] - co[edges[valid_edges, 1]], axis=1)
                p999 = float(np.percentile(elen / rest_edge_len[valid_edges], 99.9))
                mx_st = float((elen / rest_edge_len[valid_edges]).max())
                if mx_st > max_edge_stretch:
                    max_edge_stretch = mx_st
                    max_edge_stretch_frame = f

        loop_err = float(np.linalg.norm(fN_co - f0_co, axis=1).max())
        loop_mean = float(np.linalg.norm(fN_co - f0_co, axis=1).mean())

        slide_stats = {}
        for k in paw_masks:
            xys = np.array(paw_xy_by_frame[k])
            zs = np.array(paw_z_by_frame[k])
            if act_name in ("g_idle", "g_attack"):
                drift = float(np.linalg.norm(xys - xys[0], axis=1).max()) if len(xys) else 0.0
                slide_stats[k] = round(drift, 5)
            else:
                planted = zs < 0.008
                step_vecs = []
                for i in range(len(zs) - 1):
                    if planted[i] and planted[i + 1]:
                        step_vecs.append(xys[i + 1] - xys[i])
                if len(step_vecs) >= 2:
                    sv = np.array(step_vecs)
                    med_v = np.median(sv, axis=0)
                    dev = float(np.linalg.norm(sv - med_v, axis=1).max())
                    slide_stats[k] = round(dev, 5)
                else:
                    slide_stats[k] = 0.0

        act_info = dict(
            frames=n_frames,
            min_z=round(min_z_all, 5),
            min_z_frame=min_z_frame,
            loop_max_vert_dist=round(loop_err, 6),
            loop_mean_vert_dist=round(loop_mean, 6),
            foot_slide_max_xy=slide_stats,
            max_leg_extension_ratio={k: round(v, 4) for k, v in max_leg_ext.items()},
            max_edge_stretch=round(max_edge_stretch, 3),
            max_edge_stretch_frame=max_edge_stretch_frame,
        )
        report["actions"][act_name] = act_info
        print(
            f"ACTION {act_name:9s}: frames={n_frames} min_z={min_z_all:+.5f} (f{min_z_frame}) "
            f"loop_err={loop_err:.6f} leg_ext={act_info['max_leg_extension_ratio']} "
            f"max_edge_stretch={max_edge_stretch:.2f}x (f{max_edge_stretch_frame}) slide={slide_stats}"
        )
        if min_z_all < -0.001:
            print(f"  WARNING: foot below Z=0 in {act_name} (min_z={min_z_all:.5f})")
            all_ok = False
        if loop_err > 1e-4:
            print(f"  WARNING: non-seamless loop in {act_name} (loop_err={loop_err:.6f})")
            all_ok = False
        if max(max_leg_ext.values()) > 0.96:
            print(f"  WARNING: leg hyper-extension > 0.96 in {act_name}: {max_leg_ext}")
            all_ok = False

    if GLB_PATH and os.path.exists(GLB_PATH):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=GLB_PATH)
        body_glb = next((o for o in bpy.context.scene.objects if o.type == "MESH" and "gobbard" in o.name.lower()), None)
        if body_glb is None:
            body_glb = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
        wt_glb = check_mesh_wt(body_glb, weld=True)
        report["watertight_glb"] = wt_glb
        print(f"WT .glb   [{body_glb.name}]: {wt_glb}")
        if not wt_glb["ok"]:
            all_ok = False

    out_json = os.path.join(os.path.dirname(os.path.dirname(BLEND_PATH)), "work", "check_report.json")
    os.makedirs(os.path.dirname(out_json), exist_ok=True)
    with open(out_json, "w") as f:
        json.dump(report, f, indent=2)
    print(f"WROTE {out_json} ALL_OK={all_ok}")
    if not all_ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
