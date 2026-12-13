#!/usr/bin/env python3
"""Render full 16-heading game sprite sheets for Gobbard Level 1 at the exact
Backyard Monsters game camera (`work/render_layout.json`), transparent film,
no baked shadow, Cycles CUDA (`use_persistent_data = True`).

Renders 4x cells into `work/sheet_cells_4x/{idle,walk,attack,attack-noblob,blob}/`
using ONE unified frame size (`sheet_box_1x`) for all three actions, plus 8 spin
frames of the standalone magma blob (`blob_box_1x`).

Usage:
  scripts/gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_sheets.py -- [--samples 32] [--actions idle walk attack attack-noblob blob]
"""
import bpy
import json
import math
import os
import sys
import time
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else 32
if "--actions" in args:
    i0 = args.index("--actions") + 1
    ACTIONS = []
    for tok in args[i0:]:
        if tok.startswith("--"):
            break
        ACTIONS.append(tok)
else:
    ACTIONS = ["idle", "walk", "attack", "attack-noblob", "blob"]

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
BLEND = os.path.join(BASE, "models", "gobbard-L1.blend")
WORK = os.path.join(BASE, "work")
CELLS_DIR = os.path.join(WORK, "sheet_cells_4x")

EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = Vector((-math.cos(EL_G) * math.cos(AZ_G), -math.cos(EL_G) * math.sin(AZ_G), -math.sin(EL_G)))


def heading_turn_deg(col):
    return (4 - col) * 22.5


def set_blob_visibility(visible):
    col = bpy.data.collections.get("g_blob")
    if col:
        for o in col.objects:
            o.hide_render = not visible


def switch_action(sc, rig, body, act_name):
    act = bpy.data.actions[act_name]
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act.slots:
        rig.animation_data.action_slot = act.slots[0]

    col = bpy.data.collections.get("g_blob")
    if col:
        for o in col.objects:
            if o.animation_data:
                bact = bpy.data.actions.get(f"{o.name}_{act_name}") or bpy.data.actions.get(f"blob_{act_name}")
                if bact:
                    o.animation_data.action = bact
                    if hasattr(o.animation_data, "action_slot") and bact.slots:
                        o.animation_data.action_slot = bact.slots[0]

    sk_block = body.data.shape_keys
    sact = bpy.data.actions.get(f"sk_{act_name}")
    if sk_block and sk_block.animation_data and sact:
        sk_block.animation_data.action = sact
        if hasattr(sk_block.animation_data, "action_slot") and sact.slots:
            sk_block.animation_data.action_slot = sact.slots[0]

    nt = body.data.materials[0].node_tree
    mact = bpy.data.actions.get(f"mat_{act_name}")
    if nt and nt.animation_data and mact:
        nt.animation_data.action = mact
        if hasattr(nt.animation_data, "action_slot") and mact.slots:
            nt.animation_data.action_slot = mact.slots[0]


def set_camera_box(sc, cam, w1, h1, ax1, ay1, k_px_1x, scale=4):
    cam.data.ortho_scale = w1 / k_px_1x
    cam.data.shift_x = (w1 * 0.5 - ax1) / float(w1)
    cam.data.shift_y = (ay1 - h1 * 0.5) / float(w1)
    sc.render.resolution_x = w1 * scale
    sc.render.resolution_y = h1 * scale


def setup_scene():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    rig = sc.objects["g_rig"]
    body = sc.objects["gobbard_L1"]
    blob_col = bpy.data.collections["g_blob"]

    pivot = bpy.data.objects.new("pivot", None)
    sc.collection.objects.link(pivot)
    rig.parent = pivot
    for o in blob_col.objects:
        if o.parent is None:
            o.parent = pivot

    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    cam.rotation_euler = FWD_G.to_track_quat("-Z", "Y").to_euler()
    cam.location = -FWD_G * 40.0
    sc.camera = cam

    # Exact Round 1 / Modern Cycles lighting rig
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

    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = "ground"
    gm = bpy.data.materials.new("ground")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.10, 0.07, 1.0)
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
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.compression = 15
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "Medium High Contrast"
    sc.view_settings.exposure = 0.1

    return sc, rig, body, pivot, cam


def main():
    t0 = time.time()
    meta = json.load(open(os.path.join(WORK, "render_layout.json")))
    k_px_1x = float(meta["k_px_per_unit_1x"])
    W1, H1, AX1, AY1 = meta["sheet_box_1x"]
    BW1, BH1, BAX1, BAY1 = meta["blob_box_1x"]
    blob_frames = int(meta.get("blob_frames", 8))

    sc, rig, body, pivot, cam = setup_scene()
    main_blob = sc.objects["g_magma_blob"]

    action_specs = {
        "idle": ("g_idle", int(rig["g_idle_frames"]), False),
        "walk": ("g_walk", int(rig["g_walk_frames"]), False),
        "attack": ("g_attack", int(rig["g_attack_frames"]), True),
        "attack-noblob": ("g_attack", int(rig["g_attack_frames"]), False),
    }

    total_cells = 0
    for tag in ACTIONS:
        if tag == "blob":
            continue
        act_name, n_frames, show_blob = action_specs[tag]
        out_dir = os.path.join(CELLS_DIR, tag)
        os.makedirs(out_dir, exist_ok=True)

        body.hide_render = False
        set_blob_visibility(show_blob)
        switch_action(sc, rig, body, act_name)
        set_camera_box(sc, cam, W1, H1, AX1, AY1, k_px_1x, scale=4)

        ta = time.time()
        rendered = 0
        for f in range(n_frames):
            sc.frame_set(f)
            # For attack-noblob, skip frames where blob is parked hidden (identical to `attack`!)
            if tag == "attack-noblob" and main_blob.scale.x <= 0.02:
                continue
            for col in range(16):
                pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(col)))
                sc.render.filepath = os.path.join(out_dir, f"r{f:02d}_c{col:02d}.png")
                bpy.ops.render.render(write_still=True)
                rendered += 1
                total_cells += 1
            if (f + 1) % 8 == 0 or (f + 1) == n_frames:
                print(f"  [{tag}] frame {f + 1}/{n_frames} ({rendered} cells, {time.time() - ta:.1f}s)", flush=True)
        print(f"SHEET CELLS {tag}: {rendered} cells @ {W1*4}x{H1*4} ({SAMPLES} spp) in {time.time() - ta:.1f}s", flush=True)

    if "blob" in ACTIONS:
        out_dir = os.path.join(CELLS_DIR, "blob")
        os.makedirs(out_dir, exist_ok=True)
        body.hide_render = True
        if "ground" in sc.objects:
            sc.objects["ground"].hide_render = True
        set_blob_visibility(False)
        main_blob.hide_render = False
        # Clear animation on main_blob temporarily for clean centered seamless 360-deg spin frames
        if main_blob.animation_data:
            main_blob.animation_data.action = None
        main_blob.parent = None
        main_blob.location = Vector((0.0, 0.0, 0.0))
        main_blob.scale = Vector((1.0, 1.0, 1.0))
        set_camera_box(sc, cam, BW1, BH1, BAX1, BAY1, k_px_1x, scale=4)
        tb = time.time()
        for i in range(blob_frames):
            ang = 2.0 * math.pi * (i / float(blob_frames))
            main_blob.rotation_euler = Euler((ang, 0.0, ang), "XYZ")
            sc.render.filepath = os.path.join(out_dir, f"b{i:02d}.png")
            bpy.ops.render.render(write_still=True)
            total_cells += 1
        print(f"BLOB SPIN CELLS: {blob_frames} frames @ {BW1*4}x{BH1*4} in {time.time() - tb:.1f}s", flush=True)

    print(f"ALL SHEET RENDERS DONE ({total_cells} cells) in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
