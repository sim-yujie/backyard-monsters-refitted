#!/usr/bin/env python3
"""Repair a raw TRELLIS.2 Gobbard GLB into a strictly watertight manifold mesh
(0 boundary edges, 0 non-manifold edges, 0 non-manifold vertices, 1 single closed component,
consistent outward normals, positive signed volume) preserving baked PBR UVs/textures,
with colour calibration toward the take-3 concept palette (gobbard-t3-full.png).

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/watertight_fix.py -- <src.glb> <dst.glb> [--no-tint]
"""
import bpy
import bmesh
import os
import sys
import numpy as np
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
SRC = os.path.abspath(a[0])
DST = os.path.abspath(a[1])
NO_TINT = "--no-tint" in a


def count_topology(bm):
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
        comp = []
        while q:
            cur = q.pop()
            comp.append(cur)
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in seen:
                    seen.add(o.index)
                    q.append(o)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    return bnd, nm_e, nm_v, comps


def cap_boundary_loops_manifold(bm, uv_layer):
    """Trace every simple boundary loop and cap it with a centroid triangle fan."""
    bm.edges.ensure_lookup_table()
    bnd_edges = {e for e in bm.edges if e.is_boundary}
    if not bnd_edges:
        return 0
    adj = {}
    for e in bnd_edges:
        f = e.link_faces[0]
        v0, v1 = e.verts[0], e.verts[1]
        for loop in f.loops:
            if loop.edge == e:
                a_v, b_v = (v1, v0) if loop.vert == v0 else (v0, v1)
                adj.setdefault(a_v, []).append((b_v, e))
                break

    visited_edges = set()
    capped = 0
    for e in list(bnd_edges):
        if e in visited_edges:
            continue
        f = e.link_faces[0]
        v0, v1 = e.verts[0], e.verts[1]
        start_a, start_b = v1, v0
        for loop in f.loops:
            if loop.edge == e:
                start_a, start_b = (v1, v0) if loop.vert == v0 else (v0, v1)
                break
        ring = [start_a]
        cur = start_b
        visited_edges.add(e)
        steps = 0
        closed = False
        while steps < 2000:
            steps += 1
            if cur == start_a:
                closed = True
                break
            ring.append(cur)
            nxts = [pair for pair in adj.get(cur, []) if pair[1] not in visited_edges]
            if not nxts:
                break
            nxt_v, nxt_e = nxts[0]
            visited_edges.add(nxt_e)
            cur = nxt_v
        if not closed or len(ring) < 3:
            continue
        new_faces = []
        if len(ring) == 3:
            try:
                nf = bm.faces.new(tuple(ring))
                new_faces.append(nf)
                capped += 1
            except ValueError:
                pass
        else:
            center_co = sum((v.co for v in ring), Vector()) / len(ring)
            cv = bm.verts.new(center_co)
            for i in range(len(ring)):
                va = ring[i]
                vb = ring[(i + 1) % len(ring)]
                try:
                    nf = bm.faces.new((va, vb, cv))
                    new_faces.append(nf)
                except ValueError:
                    pass
            capped += 1
        if uv_layer and new_faces:
            new_set = set(new_faces)
            rim_uvs = []
            for v in ring:
                for l in v.link_loops:
                    if l.face not in new_set:
                        rim_uvs.append(l[uv_layer].uv.copy())
                        break
            c_uv = sum(rim_uvs, rim_uvs[0] * 0.0) / len(rim_uvs) if rim_uvs else None
            for nf in new_faces:
                for l in nf.loops:
                    uvs = [ol[uv_layer].uv.copy() for ol in l.vert.link_loops if ol.face not in new_set]
                    if uvs:
                        l[uv_layer].uv = sum(uvs, uvs[0] * 0.0) / len(uvs)
                    elif c_uv is not None:
                        l[uv_layer].uv = c_uv
    return capped


def make_watertight(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    uv_layer = bm.loops.layers.uv.active

    # 1. Weld glTF UV-seam duplicate vertices (loop UVs remain split per-loop!)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)

    # 2. Iteratively remove non-manifold pinches & cap simple boundary loops
    for _ in range(15):
        loose_e = [e for e in bm.edges if len(e.link_faces) == 0]
        if loose_e:
            bmesh.ops.delete(bm, geom=loose_e, context="EDGES_FACES")
        loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
        if loose_v:
            bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

        bnd, nm_e, nm_v, comps = count_topology(bm)
        if len(comps) > 1:
            drop_verts = [v for c in comps[1:] for v in c]
            bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")
            bnd, nm_e, nm_v, comps = count_topology(bm)

        if bnd == 0 and nm_e == 0 and nm_v == 0 and len(comps) == 1:
            break

        bad_faces = set()
        for e in bm.edges:
            if len(e.link_faces) > 2:
                for f in e.link_faces:
                    bad_faces.add(f)
        for v in bm.verts:
            if not v.is_manifold:
                for f in v.link_faces:
                    bad_faces.add(f)
        if bad_faces:
            bmesh.ops.delete(bm, geom=list(bad_faces), context="FACES")
            loose_e = [e for e in bm.edges if len(e.link_faces) == 0]
            if loose_e:
                bmesh.ops.delete(bm, geom=loose_e, context="EDGES_FACES")
            loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
            if loose_v:
                bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
            _, _, _, comps = count_topology(bm)
            if len(comps) > 1:
                drop_verts = [v for c in comps[1:] for v in c]
                bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")

        for _ in range(5):
            bowtie_bnd = [v for v in bm.verts if sum(1 for e in v.link_edges if e.is_boundary) > 2]
            if not bowtie_bnd:
                break
            bf = {f for v in bowtie_bnd for f in v.link_faces}
            bmesh.ops.delete(bm, geom=list(bf), context="FACES")
            loose_e = [e for e in bm.edges if len(e.link_faces) == 0]
            if loose_e:
                bmesh.ops.delete(bm, geom=loose_e, context="EDGES_FACES")
            loose_v = [v for v in bm.verts if len(v.link_faces) == 0]
            if loose_v:
                bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
            _, _, _, comps = count_topology(bm)
            if len(comps) > 1:
                drop_verts = [v for c in comps[1:] for v in c]
                bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")

        cap_boundary_loops_manifold(bm, uv_layer)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)

    bnd, nm_e, nm_v, comps = count_topology(bm)
    vol = float(bm.calc_volume(signed=True))
    verts, faces = len(bm.verts), len(bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    print(f"REPAIRED gobbard_L1: verts={verts} faces={faces} bnd={bnd} nm_e={nm_e} nm_v={nm_v} comps={len(comps)} vol={vol:.5f}")
    assert bnd == 0 and nm_e == 0 and nm_v == 0 and len(comps) == 1 and vol > 0.0, (
        f"Not watertight! bnd={bnd} nm_e={nm_e} nm_v={nm_v} comps={len(comps)} vol={vol}"
    )


def _lin_to_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-12), 1.0 / 2.4) - 0.055)


def _srgb_to_lin(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def calibrate_texture(ob):
    """Colour-grade raw TRELLIS texture in sRGB space toward Gobbard take-3 concept:
    - Vivid fiery orange-yellow glowing magma pouch & shell lava cracks
    - Warm ochre/mustard-brown warty skin with rich dark brown warts
    - Crisp dark charcoal/obsidian armoured back shell plates & claws (readable, not crushed black)
    """
    if not ob.data.materials:
        return
    nt = ob.data.materials[0].node_tree
    img = next(
        (n.image for n in nt.nodes if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"),
        None,
    )
    if img is None:
        return
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    is_srgb_buf = (img.colorspace_settings.name == "sRGB")
    rgb = np.clip(px[..., :3].copy(), 0.0, 1.0) if is_srgb_buf else _lin_to_srgb(px[..., :3])

    mx, mn = rgb.max(-1), rgb.min(-1)
    v = mx
    d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6.0, np.where(mx == g, (b - r) / dd + 2.0, (r - g) / dd + 4.0)) / 6.0

    # 1. Fiery magma pouch & lava cracks (hot red-orange to glowing yellow-orange, including deeper red pouch edges)
    magma = ((h <= 0.135) | (h >= 0.960)) & (s > 0.52) & (v > 0.30) & (r > 0.36)
    # 2. Ochre / mustard-brown warty skin (warm yellow-brown, moderate-high sat, mid brightness)
    ochre = (~magma) & (h >= 0.055) & (h <= 0.145) & (s > 0.25) & (v > 0.16) & (v <= 0.78)
    # 3. Dark charcoal / obsidian shell & dark claws (low value, low-mid sat)
    obsidian = (~magma) & (~ochre) & (v <= 0.28) & (v > 0.02)

    # Boost magma vibrancy & lift any darker maroon pouch tones toward bright fiery orange-yellow (never white!)
    h_wrapped = np.where(h >= 0.960, h - 1.0, h)
    h_mag = np.clip(h_wrapped + (0.065 - h_wrapped) * 0.22, 0.0, 0.135)
    h = np.where(magma, h_mag, h)
    s = np.where(magma, np.minimum(1.0, np.maximum(s * 1.12 + 0.05, 0.82)), s)
    v = np.where(magma, np.minimum(0.95, np.power(np.maximum(v, 1e-6), 0.78) * 1.12), v)

    # Enrich ochre warty skin slightly toward warm mustard-ochre so it pops at 1x on dark lava yard
    h = np.where(ochre, h + (0.095 - h) * 0.16, h)
    s = np.where(ochre, np.minimum(1.0, s * 1.12 + 0.02), s)
    v = np.where(ochre, np.minimum(0.88, np.power(np.maximum(v, 1e-6), 0.88) * 1.08), v)

    # Lift dark obsidian plates very slightly so plate bevels & spikes read clearly at 1x on dark lava ground
    v = np.where(obsidian, np.minimum(0.42, np.power(np.maximum(v, 1e-6), 0.92) * 1.08), v)

    s = np.clip(s, 0.0, 1.0)
    v = np.clip(v, 0.0, 1.0)
    i = np.floor(h * 6.0).astype(int) % 6
    f = h * 6.0 - np.floor(h * 6.0)
    p = v * (1.0 - s)
    q = v * (1.0 - f * s)
    t = v * (1.0 - (1.0 - f) * s)
    out = np.choose(
        i[..., None],
        [np.stack(c, -1) for c in ((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))],
    )
    px[..., :3] = out if is_srgb_buf else _srgb_to_lin(out)
    img.pixels[:] = px.ravel()
    img.update()
    img.pack()
    print(f"TINTED gobbard_L1 (srgb={is_srgb_buf}): magma={magma.mean():.3f} ochre={ochre.mean():.3f} obsidian={obsidian.mean():.3f}")


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
assert len(meshes) == 1, f"Expected 1 mesh, got {len(meshes)}"
ob = meshes[0]
ob.name = "gobbard_L1"
bpy.ops.object.select_all(action="DESELECT")
ob.select_set(True)
bpy.context.view_layer.objects.active = ob
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

make_watertight(ob)
if not NO_TINT:
    calibrate_texture(ob)

os.makedirs(os.path.dirname(DST), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=DST, export_format="GLB")
print("WROTE", DST)
