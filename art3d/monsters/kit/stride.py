"""Stride step: how far standing feet move back per walk frame (1x pixels), to compare with the walking speed.

blender -b -noaudio -P stride.py -- ../<monster>"""
import runpy
import sys
from pathlib import Path

import bpy

sys.argv.append("--quiet")
g = runpy.run_path(str(Path(__file__).parent / "ground.py"))
m, model = g["m"], g["model"]
ppu = m.config["ppu"]


def feet():
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    found = {}
    for inst in dg.object_instances:
        o = inst.object
        if o.type == "MESH" and len(o.data.vertices):
            pts = [inst.matrix_world @ v.co for v in o.data.vertices]
            k = min(range(len(pts)), key=lambda i: pts[i].z)
            found[o.name] = (k, pts, pts[k].z * ppu)
    return found


frames = []
for row in range(1, 7):
    model.pose(*m.pose(row))
    frames.append(feet())
base = min(z for f in frames for _, _, z in f.values())
steps = []
for i in range(6):
    a, b = frames[i], frames[(i + 1) % 6]
    for name, (k, pts, z) in a.items():
        if name in b and z < base + .6 and b[name][2] < base + .6 and k < len(b[name][1]):
            steps.append((pts[k].x - b[name][1][k].x) * ppu)
steps.sort()
mid = steps[len(steps) // 2] if steps else float("nan")
print(f"STRIDE {m.layout['id']} {m.folder.name} standing feet move back {mid:.2f} px a frame "
      f"(range {steps[0]:.2f}..{steps[-1]:.2f}, {len(steps)} feet)" if steps else f"STRIDE {m.layout['id']} {m.folder.name} no feet")
