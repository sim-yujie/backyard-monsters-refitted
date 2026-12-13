#!/usr/bin/env python3
"""Check watertightness of one or more .blend or .glb files using Blender bmesh.
Checks the Gobbard body mesh (excluding ground and g_blob / projectile meshes if requested or checks all).

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/check_watertight.py -- <file1> [file2 ...]
"""
import bpy
import bmesh
import os
import sys
import numpy as np

files = sys.argv[sys.argv.index("--") + 1:]
all_ok = True

for path in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if path.endswith(".blend"):
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(path))
    else:
        bpy.ops.import_scene.gltf(filepath=os.path.abspath(path))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.name != "ground"]
    for ob in meshes:
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        raw_verts = len(bm.verts)
        if path.endswith(".glb"):
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        verts = len(bm.verts)
        faces = len(bm.faces)
        edges = len(bm.edges)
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
        comps.sort(reverse=True)
        co = np.array([tuple(ob.matrix_world @ v.co) for v in bm.verts])
        lo, hi = co.min(0), co.max(0)
        vol = float(bm.calc_volume(signed=True))
        watertight = (bnd == 0 and nm_e == 0 and nm_v == 0 and len(comps) == 1 and vol > 0.0)
        if not watertight:
            all_ok = False
        bm.free()
        print(
            f"{os.path.basename(path):28s} [{ob.name}] verts={verts} faces={faces} "
            f"bnd={bnd} nm_e={nm_e} nm_v={nm_v} comps={len(comps)} vol={vol:.5f} "
            f"bbox=({lo.round(3).tolist()}..{hi.round(3).tolist()}) WT={watertight}"
        )

if not all_ok:
    sys.exit(1)
