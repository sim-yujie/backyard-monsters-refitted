#!/usr/bin/env python3
"""Inspect normalized Gobbard mesh anatomy: orientation, feet, pouch, jaw/mouth, eyes, shell, texture zones."""
import bpy
import os
import sys
import numpy as np
from mathutils import Vector

SRC = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
bpy.ops.object.select_all(action="DESELECT")
ob.select_set(True)
bpy.context.view_layer.objects.active = ob
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

co = np.array([tuple(v.co) for v in ob.data.vertices], dtype=np.float64)
lo, hi = co.min(0), co.max(0)
span = hi - lo
print(f"RAW bbox: lo={lo.round(4).tolist()} hi={hi.round(4).tolist()} span={span.round(4).tolist()}")

# Sample base color per vertex via UV to find where magma pouch, eyes, shell are!
nt = ob.data.materials[0].node_tree
img = next(n.image for n in nt.nodes if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color")
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[..., :3]

uv_layer = ob.data.uv_layers.active.data
vcol = np.zeros((len(ob.data.vertices), 3), dtype=np.float32)
vcnt = np.zeros(len(ob.data.vertices), dtype=np.int32)
for poly in ob.data.polygons:
    for li in poly.loop_indices:
        vi = ob.data.loops[li].vertex_index
        u, v = uv_layer[li].uv
        ix = int(np.clip(u * (W - 1), 0, W - 1))
        iy = int(np.clip(v * (H - 1), 0, H - 1))
        vcol[vi] += px[iy, ix]
        vcnt[vi] += 1
vcol /= np.maximum(vcnt[:, None], 1)

# Find fiery bright orange/yellow magma vertices (pouch + cracks)
r, g, b = vcol.T
magma = (r > 0.55) & (g > 0.15) & (r > b * 2.5)
print(f"Magma verts: {magma.sum()} / {len(co)}")
if magma.sum():
    mc = co[magma]
    print(f"  Magma centroid: {mc.mean(0).round(4).tolist()} min={mc.min(0).round(4).tolist()} max={mc.max(0).round(4).tolist()}")
    # Which axis end has more magma? (Pouch is at the front!)
    for ax, name in enumerate(("X", "Y", "Z")):
        print(f"  Magma {name} pcts (10,50,90): {np.percentile(mc[:, ax], [10, 50, 90]).round(4).tolist()}")

# Print slices near bottom (feet)
bot = co[co[:, 2] < lo[2] + 0.12 * span[2]]
print(f"Bottom 12% verts: {len(bot)} X=[{bot[:,0].min():.3f},{bot[:,0].max():.3f}] Y=[{bot[:,1].min():.3f},{bot[:,1].max():.3f}]")
