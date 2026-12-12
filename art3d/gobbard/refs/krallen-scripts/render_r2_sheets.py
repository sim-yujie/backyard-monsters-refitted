#!/usr/bin/env python3
"""Render Krallen Round 2 — 16 headings x 16 frames (0..9 walk/idle, 10..15 attack) at 4x scale
using Cycles CUDA (`use_persistent_data = True`), transparent background, NO baked shadow,
exact `k_px_per_unit_1x` and exact `(anchorX, anchorY)` camera shift from `work/r2_layout.json`.

Usage:
  # Preview mode (fast visual check of all 16 frames at col=4 + all 16 headings at row=0 for one level):
  gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_r2_sheets.py -- --level 3 --preview

  # Full 16x16 sheet render for one level (256 cells at 4x -> stitches 4x, 2x, 1x PNGs in `sheets/`!):
  gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_r2_sheets.py -- --level 3 --samples 32
"""
import bpy
import json
import math
import os
import sys
import time
import numpy as np
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
LVL = int(a[a.index("--level") + 1])
SAMPLES = int(a[a.index("--samples") + 1]) if "--samples" in a else 32
PREVIEW = "--preview" in a

BASE = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/krallen-neon/art3d/krallen-neon"
LAYOUT = json.load(open(os.path.join(BASE, "work/r2_layout.json")))[f"L{LVL}"]

W1 = int(LAYOUT["frameWidth"])
H1 = int(LAYOUT["frameHeight"])
AX1 = int(LAYOUT["anchorX"])
AY1 = int(LAYOUT["anchorY"])
K_PX_1X = float(LAYOUT["k_px_per_unit_1x"])
GC = np.array(LAYOUT["ground_center"], dtype=np.float64)

# Render natively at 4x supersampled resolution (downsampled cleanly to 2x and 1x during sheet packing!)
SCALE = 4
W4 = W1 * SCALE
H4 = H1 * SCALE

# Exact 30-deg orthographic game camera (matching Flash & approved stand renders)
EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = Vector((-math.cos(EL_G) * math.cos(AZ_G), -math.cos(EL_G) * math.sin(AZ_G), -math.sin(EL_G)))


def heading_turn_deg(col):
    """Exact 16-heading mapping matching `krallen_{1,2,3}_rev_65.png` (`directions: 16, directionOffset: 45`)."""
    return (4 - col) * 22.5


def setup_scene(lvl):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(BASE, f"models/krallen-L{lvl}.blend"))
    sc = bpy.context.scene
    rig = sc.objects["k_rig"]

    pivot = bpy.data.objects.new("pivot", None)
    sc.collection.objects.link(pivot)
    root = bpy.data.objects.new("root_norm", None)
    sc.collection.objects.link(root)
    root.parent = pivot
    root.location = (-GC[0], -GC[1], -GC[2])
    rig.parent = root

    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "HORIZONTAL"
    # Horizontal ortho span = W1 / K_PX_1X -> exact K_PX_1X * 4 pixels per world unit at 4x!
    cam_d.ortho_scale = W1 / K_PX_1X
    # Exact anchor placement: world (0,0,0) projects to pixel (AX1, AY1) at 1x -> (4*AX1, 4*AY1) at 4x!
    # With sensor_fit='HORIZONTAL', BOTH shift_x and shift_y are normalized by image width W1!
    cam_d.shift_x = (W1 * 0.5 - AX1) / float(W1)
    cam_d.shift_y = (AY1 - H1 * 0.5) / float(W1)

    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    cam.rotation_euler = FWD_G.to_track_quat("-Z", "Y").to_euler()
    cam.location = -FWD_G * 40.0
    sc.camera = cam

    # Approved Krallen Cycles lighting (matching stand renders — NO shadow plane visible to camera!)
    sun_d = bpy.data.lights.new("sun", "SUN")
    sun_d.energy = 4.4
    sun_d.angle = math.radians(14)
    sun_d.color = (1.0, 0.95, 0.86)
    sun = bpy.data.objects.new("sun", sun_d)
    sc.collection.objects.link(sun)
    sun.rotation_euler = (-Vector((-0.85, -0.62, 1.55)).normalized()).to_track_quat("-Z", "Y").to_euler()

    f_d = bpy.data.lights.new("fill", "SUN")
    f_d.energy = 0.95
    f_d.angle = math.radians(60)
    f_d.color = (0.90, 0.95, 1.0)
    f_d.use_shadow = False
    fill = bpy.data.objects.new("fill", f_d)
    sc.collection.objects.link(fill)
    fill.rotation_euler = cam.rotation_euler

    world = bpy.data.worlds.new("w")
    sc.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.62, 0.68, 0.78, 1.0)
    bg.inputs[1].default_value = 1.0

    # Invisible ground bounce plane ONLY (not visible to camera -> pure transparent RGBA, zero baked shadow!)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground = bpy.context.active_object
    gm = bpy.data.materials.new("ground")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.20, 0.27, 0.10, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(gm)
    ground.visible_camera = False

    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    sc.cycles.device = "GPU"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.cycles.seed = 7
    sc.cycles.max_bounces = 6
    sc.cycles.sample_clamp_indirect = 4.0
    sc.render.use_persistent_data = True
    sc.render.resolution_x = W4
    sc.render.resolution_y = H4
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.compression = 15
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "Medium High Contrast"
    sc.view_settings.exposure = 0.1

    act_walk = bpy.data.actions["k_walk"]
    act_atk = bpy.data.actions["k_attack"]
    return sc, rig, pivot, act_walk, act_atk


def set_frame(sc, rig, act_walk, act_atk, row):
    act = act_walk if row < 10 else act_atk
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act.slots:
        rig.animation_data.action_slot = act.slots[0]
    sc.frame_set(row)


def main():
    t0 = time.time()
    sc, rig, pivot, act_walk, act_atk = setup_scene(LVL)

    if PREVIEW:
        out_dir = os.path.join(BASE, f"work/r2_preview/L{LVL}")
        os.makedirs(out_dir, exist_ok=True)
        # 1. All 16 frames (0..9 walk, 10..15 attack) at col=4
        pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(4)))
        for row in range(16):
            set_frame(sc, rig, act_walk, act_atk, row)
            sc.render.filepath = os.path.join(out_dir, f"c04_r{row:02d}.png")
            bpy.ops.render.render(write_still=True)
        # 2. All 16 headings (col=0..15) at row=0
        set_frame(sc, rig, act_walk, act_atk, 0)
        for col in range(16):
            pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(col)))
            sc.render.filepath = os.path.join(out_dir, f"c{col:02d}_r00.png")
            bpy.ops.render.render(write_still=True)
        print(f"PREVIEW L{LVL} DONE (32 cells @ {W4}x{H4}) in {time.time() - t0:.1f}s")
    else:
        cell_dir = os.path.join(BASE, f"work/r2_cells_4x/L{LVL}")
        os.makedirs(cell_dir, exist_ok=True)
        # Loop outer by row (frame) so mesh skinning evaluates only 16 times; inner by col (pure rigid pivot turn!)
        done = 0
        for row in range(16):
            set_frame(sc, rig, act_walk, act_atk, row)
            for col in range(16):
                pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(col)))
                sc.render.filepath = os.path.join(cell_dir, f"r{row:02d}_c{col:02d}.png")
                bpy.ops.render.render(write_still=True)
                done += 1
            if (row + 1) % 4 == 0:
                print(f"  L{LVL} progress: {done}/256 cells ({time.time() - t0:.1f}s)")
        print(f"FULL L{LVL} DONE (256 cells @ {W4}x{H4}, {SAMPLES} spp) in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
