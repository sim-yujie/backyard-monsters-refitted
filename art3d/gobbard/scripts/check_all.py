#!/usr/bin/env python3
"""Verify all acceptance criteria on the final Gobbard .blend and .glb:
1. Watertightness (0 boundary, 0 non-manifold edges/verts, 1 component, positive volume) for body mesh.
2. Foot/body grounding across EVERY frame of g_idle, g_walk, g_attack (no vertex below ground plane Z=0).
3. Foot sliding check during planted phases (max XY drift of planted foot clusters).
4. Seamless loop check: max per-vertex 3D distance between frame 0 and frame N (frame after last)
   for g_idle, g_walk, g_attack!
5. Clear separation of g_blob collection/object.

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
    # Transform by body.matrix_world
    M = np.array(body.matrix_world, dtype=np.float64)
    co_w = (co @ M[:3, :3].T) + M[:3, 3]
    return co_w


def main():
    report = {}
    all_ok = True

    # 1. Check .blend
    bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
    sc = bpy.context.scene
    body = sc.objects["gobbard_L1"]
    rig = sc.objects["g_rig"]

    wt_blend = check_mesh_wt(body, weld=False)
    report["watertight_blend"] = wt_blend
    print(f"WT .blend [{body.name}]: {wt_blend}")
    if not wt_blend["ok"]:
        all_ok = False

    # Check g_blob separate collection
    blob_col = bpy.data.collections.get("g_blob")
    blob_objs = [o.name for o in blob_col.objects] if blob_col else []
    report["g_blob_objects"] = blob_objs
    print(f"Collection g_blob: {blob_objs}")
    if not blob_objs:
        all_ok = False

    # Identify rest paw vertex subsets (bottom 5% of each quadrant) for foot-slide tracking
    rest_co = np.array([tuple(body.matrix_world @ v.co) for v in body.data.vertices], dtype=np.float64)
    paw_masks = {}
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        m = (rest_co[:, 2] < 0.045) & ((rest_co[:, 1] < 0.0) if is_front else (rest_co[:, 1] >= 0.0)) & ((rest_co[:, 0] >= 0.0) if is_pos_x else (rest_co[:, 0] < 0.0))
        paw_masks[k] = np.nonzero(m)[0]
        print(f"  Rest paw {k}: {len(paw_masks[k])} verts")

    # Action frame counts stored on rig custom props (or inferred from action frame_range)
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

        n_frames = int(rig.get(f"{act_name}_frames", round(act.frame_range[1]) + 1))
        # Also switch blob, shape-key, and material actions if present
        blob_ob = bpy.data.objects.get("g_magma_blob")
        if blob_ob and blob_ob.animation_data:
            bact = bpy.data.actions.get(f"blob_{act_name}")
            if bact:
                blob_ob.animation_data.action = bact
                if hasattr(blob_ob.animation_data, "action_slot") and bact.slots:
                    blob_ob.animation_data.action_slot = bact.slots[0]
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

        # Settle IK at frame 0 before measuring
        sc.frame_set(0)
        bpy.context.view_layer.update()

        # Evaluate frames 0..n_frames (where frame n_frames is the exact frame after last, testing seamless loop!)
        min_z_all = 1e9
        min_z_frame = -1
        f0_co = None
        fN_co = None
        paw_xy_by_frame = {k: [] for k in paw_masks}
        paw_z_by_frame = {k: [] for k in paw_masks}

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

        loop_err = float(np.linalg.norm(fN_co - f0_co, axis=1).max())
        loop_mean = float(np.linalg.norm(fN_co - f0_co, axis=1).mean())

        # Foot slide check:
        # For g_idle and g_attack, all 4 feet are planted throughout -> check max XY drift from frame 0!
        # For g_walk (in-place treadmill walk), check deviation from constant ground-speed vector during planted stance!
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
        )
        report["actions"][act_name] = act_info
        print(f"ACTION {act_name:9s}: frames={n_frames} min_z={min_z_all:+.5f} (f{min_z_frame}) loop_max_err={loop_err:.6f} slide={slide_stats}")
        if min_z_all < -0.001:
            print(f"  WARNING: foot below Z=0 in {act_name} (min_z={min_z_all:.5f})")
            all_ok = False
        if loop_err > 1e-4:
            print(f"  WARNING: non-seamless loop in {act_name} (loop_err={loop_err:.6f})")
            all_ok = False

    # 2. Check .glb if supplied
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
