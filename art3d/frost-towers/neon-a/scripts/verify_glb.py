"""verify_glb.py : Re-import every exported .glb in art3d/frost-towers/models/
into a fresh Blender scene and verify manifold watertightness + 0 floating parts.

Usage:
  blender -b --factory-startup -P verify_glb.py
"""
import json
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
MODELS = HERE.parent / "models"


def check_glb(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']

    tris = verts = nonman = boundary = 0
    islands = []
    all_pts = []
    for o in meshes:
        mw = o.matrix_world
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.edges.ensure_lookup_table()
        bm.verts.ensure_lookup_table()
        tris += sum(len(f.verts) - 2 for f in bm.faces)
        verts += len(bm.verts)
        nonman += sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        boundary += sum(1 for e in bm.edges if e.is_boundary)

        seen = set()
        for v in bm.verts:
            if v.index in seen:
                continue
            comp_v = []
            st = [v]
            seen.add(v.index)
            while st:
                x = st.pop()
                comp_v.append(x)
                for e in x.link_edges:
                    y = e.other_vert(x)
                    if y.index not in seen:
                        seen.add(y.index)
                        st.append(y)
            vset = {x.index for x in comp_v}
            comp_f = [f for f in bm.faces if all(fv.index in vset for fv in f.verts)]
            if not comp_f:
                continue
            vmap = {x.index: i for i, x in enumerate(comp_v)}
            wverts = [mw @ x.co for x in comp_v]
            all_pts.extend(wverts)
            polys = [[vmap[fv.index] for fv in f.verts] for f in comp_f]
            lo = Vector((min(p.x for p in wverts), min(p.y for p in wverts), min(p.z for p in wverts)))
            hi = Vector((max(p.x for p in wverts), max(p.y for p in wverts), max(p.z for p in wverts)))
            islands.append((o.name, BVHTree.FromPolygons(wverts, polys), lo, hi))
        bm.free()

    n = len(islands)
    adj = [set() for _ in range(n)]
    pad = 0.012
    for i in range(n):
        _, bi, loi, hii = islands[i]
        for j in range(i + 1, n):
            _, bj, loj, hij = islands[j]
            if (hii.x + pad < loj.x or hij.x + pad < loi.x or
                hii.y + pad < loj.y or hij.y + pad < loi.y or
                hii.z + pad < loj.z or hij.z + pad < loi.z):
                continue
            if bi.overlap(bj):
                adj[i].add(j)
                adj[j].add(i)

    vis = set()
    comps = []
    for i in range(n):
        if i in vis:
            continue
        c = []
        st = [i]
        vis.add(i)
        while st:
            u = st.pop()
            c.append(u)
            for w in adj[u]:
                if w not in vis:
                    vis.add(w)
                    st.append(w)
        comps.append(c)
    comps.sort(key=len, reverse=True)
    floating = sum(len(c) for c in comps[1:])
    floating_names = [islands[idx][0] for c in comps[1:] for idx in c]

    lo = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
    hi = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
    return dict(
        file=path.name,
        triangles=tris,
        welded_verts=verts,
        non_manifold_edges=nonman,
        boundary_edges=boundary,
        mesh_islands=n,
        physical_assemblies=len(comps),
        floating_islands=floating,
        floating_names=floating_names[:8],
        watertight=(nonman == 0 and boundary == 0 and floating == 0),
        size_xyz=[round(hi[k] - lo[k], 3) for k in range(3)],
    )


def main():
    glbs = sorted(MODELS.glob("*.glb"))
    results = []
    ok = True
    for g in glbs:
        r = check_glb(g)
        results.append(r)
        print("GLB_CHECK", json.dumps(r))
        if not r["watertight"]:
            ok = False
    out = HERE.parent / "review" / "glb-watertight.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
