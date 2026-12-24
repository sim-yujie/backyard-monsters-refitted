"""Ground step: how far the lowest point of the body is above the ground in every row (in 1x pixels).

blender -b -noaudio -P ground.py -- ../<monster> [--walk]"""
import importlib.util
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).parent))
from common import Monster  # noqa: E402

m = Monster(sys.argv[sys.argv.index("--") + 1])
sys.path.insert(0, str(m.folder))
bpy.ops.wm.read_factory_settings(use_empty=True)
spec = importlib.util.spec_from_file_location("creature", m.folder / "build.py")
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)
root = model.build()
pivot = bpy.data.objects.new("Turn", None)
bpy.context.scene.collection.objects.link(pivot)
root.parent = pivot


def lowest():
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    low = []
    for inst in dg.object_instances:
        o = inst.object
        if o.type != "MESH":
            continue
        mesh = o.data
        if len(mesh.vertices):
            low.append((min((inst.matrix_world @ v.co).z for v in mesh.vertices), o.name))
    return min(low)


ppu = m.config["ppu"]
for row in range(m.rows + 8):
    model.pose(*m.pose(row))
    z, name = lowest()
    print(f"GROUND {m.folder.name} row {row:2} lowest {z * ppu:6.2f} px  {name}")
