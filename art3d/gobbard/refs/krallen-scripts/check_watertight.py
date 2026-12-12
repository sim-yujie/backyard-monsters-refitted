#!/usr/bin/env python3
"""Check watertightness of one or more .blend or .glb files using Blender bmesh.
Reports: vertices, faces, boundary edges, non-manifold edges, non-manifold verts, connected components,
signed volume, and bounding box extents.

Usage:
  blender -b -P scripts/check_watertight.py -- <file1> [file2 ...]
"""
import bpy
import bmesh
import json
import os
import sys
import numpy as np

files = sys.argv[sys.argv.index("--") + 1:]
results = {}
all_ok = True

for path in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if path.endswith(".blend"):
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(path))
    else:
        bpy.ops.import_scene.gltf(filepath=os.path.abspath(path))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.name != "ground"]
    file_stats = []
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
        st = {
            "object": ob.name,
            "verts": verts,
            "raw_verts": raw_verts,
            "faces": faces,
            "edges": edges,
            "boundary_edges": bnd,
            "non_manifold_edges": nm_e,
            "non_manifold_verts": nm_v,
            "components": len(comps),
            "component_sizes": comps[:5],
            "signed_volume": round(vol, 5),
            "bbox_min": [round(float(x), 4) for x in lo],
            "bbox_max": [round(float(x), 4) for x in hi],
            "watertight": watertight,
        }
        file_stats.append(st)
        print(
            f"{os.path.basename(path):24s} [{ob.name}] verts={verts} faces={faces} "
            f"bnd={bnd} nm_e={nm_e} nm_v={nm_v} comps={len(comps)} vol={vol:.5f} WT={watertight}"
        )
    results[os.path.basename(path)] = file_stats

if not all_ok:
    sys.exit(1)
