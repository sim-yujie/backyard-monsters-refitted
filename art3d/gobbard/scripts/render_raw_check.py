#!/usr/bin/env python3
"""Render a quick 4-angle inspection grid for one or more raw GLB files (using Cycles CUDA).

Usage:
  scripts/gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_raw_check.py -- <glb1> [glb2 ...]
"""
import bpy
import math
import os
import sys
import numpy as np
from mathutils import Vector

glbs = sys.argv[sys.argv.index("--") + 1:]
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
OUT_DIR = os.path.join(BASE, "work", "raw_check")
os.makedirs(OUT_DIR, exist_ok=True)

ANGLES = [
    ("FL", 25, -45),
    ("FR", 25, 45),
    ("BL", 25, -135),
    ("BR", 25, 135),
]

for glb in glbs:
    name = os.path.splitext(os.path.basename(glb))[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(glb))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    ob = meshes[0]
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    co = np.array([tuple(v.co) for v in ob.data.vertices], dtype=np.float64)
    lo, hi = co.min(0), co.max(0)
    center = 0.5 * (lo + hi)
    span = float(np.linalg.norm(hi - lo))
    print(f"RAW {name}: verts={len(ob.data.vertices)} faces={len(ob.data.polygons)} lo={lo.round(3).tolist()} hi={hi.round(3).tolist()} span={span:.3f}")

    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = span * 0.95
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    sun_d = bpy.data.lights.new("sun", "SUN")
    sun_d.energy = 4.0
    sun_d.angle = math.radians(15)
    sun = bpy.data.objects.new("sun", sun_d)
    sc.collection.objects.link(sun)
    sun.rotation_euler = (-Vector((-0.85, -0.62, 1.55)).normalized()).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("w")
    sc.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.75, 0.77, 0.80, 1.0)
    bg.inputs[1].default_value = 0.9

    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 16
    sc.cycles.use_denoising = True
    sc.render.use_persistent_data = True
    sc.render.resolution_x = 384
    sc.render.resolution_y = 384
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "Medium High Contrast"

    for tag, el_deg, az_deg in ANGLES:
        el, az = math.radians(el_deg), math.radians(az_deg)
        fwd = Vector((-math.cos(el) * math.cos(az), -math.cos(el) * math.sin(az), -math.sin(el)))
        cam.rotation_euler = fwd.to_track_quat("-Z", "Y").to_euler()
        cam.location = Vector(center.tolist()) - fwd * (span * 4.0)
        sc.render.filepath = os.path.join(OUT_DIR, f"{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)

print("RAW CHECK RENDERS DONE")
