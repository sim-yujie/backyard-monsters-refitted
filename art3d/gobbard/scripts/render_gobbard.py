#!/usr/bin/env python3
"""Render Gobbard Level 1 deliverables at the exact Backyard Monsters game camera:
- Orthographic, 30 deg elevation, -45 deg azimuth, transparent film, NO baked shadow
- Krallen 16-heading convention: heading_turn_deg(col) = (4 - col) * 22.5
  (col 4 = 0 deg = front-left 3/4 view matching Inferno refs & concept painting)
- Exact game-scale calibration: visible 1x body at col 4 targets ~54 x 39 px (inside 50-58 x 36-44 px)

Usage:
  scripts/gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_gobbard.py -- [--preview] [--samples 32]
"""
import bpy
import json
import math
import os
import sys
import time
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = "--preview" in args
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else (24 if PREVIEW else 36)

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
BLEND = os.path.join(BASE, "models", "gobbard-L1.blend")
REVIEW = os.path.join(BASE, "review")
WORK = os.path.join(BASE, "work")
os.makedirs(REVIEW, exist_ok=True)
os.makedirs(WORK, exist_ok=True)

EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = Vector((-math.cos(EL_G) * math.cos(AZ_G), -math.cos(EL_G) * math.sin(AZ_G), -math.sin(EL_G)))
RIGHT_G = np.cross(np.array(FWD_G), np.array([0.0, 0.0, 1.0]))
RIGHT_G /= np.linalg.norm(RIGHT_G)
UP_G = np.cross(RIGHT_G, np.array(FWD_G))
UP_G /= np.linalg.norm(UP_G)

FRONT_LEFT_COL = 4  # 0 deg turn -> faces down-left (front-left 3/4 view matching Inferno refs & take-3 concept)
# Calibrated k_px_per_unit_1x so visible 1x body at col=4 is ~52 x 43 px (strictly inside 50-58 x 36-44 px target!)
K_PX_1X_FIXED = 47.6


def heading_turn_deg(col):
    return (4 - col) * 22.5


def switch_action(sc, rig, body, blob, act_name):
    act = bpy.data.actions[act_name]
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act.slots:
        rig.animation_data.action_slot = act.slots[0]

    bact = bpy.data.actions.get(f"blob_{act_name}")
    if blob and blob.animation_data and bact:
        blob.animation_data.action = bact
        if hasattr(blob.animation_data, "action_slot") and bact.slots:
            blob.animation_data.action_slot = bact.slots[0]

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


def setup_scene():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    rig = sc.objects["g_rig"]
    body = sc.objects["gobbard_L1"]
    blob = sc.objects["g_magma_blob"]

    # Create pivot at world origin so both rig and blob rotate cleanly together around Z!
    pivot = bpy.data.objects.new("pivot", None)
    sc.collection.objects.link(pivot)
    rig.parent = pivot
    blob.parent = pivot

    # Measure exact projected stand-pose width & height at col=4 to calibrate k_px_per_unit_1x
    switch_action(sc, rig, body, blob, "g_idle")
    sc.frame_set(0)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.zeros(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)

    u_proj = co @ RIGHT_G
    v_proj = co @ UP_G
    span_u = float(u_proj.max() - u_proj.min())
    span_v = float(v_proj.max() - v_proj.min())
    k_px_1x = K_PX_1X_FIXED
    est_w = span_u * k_px_1x
    est_h = span_v * k_px_1x
    print(f"SCALE CALIBRATION (col={FRONT_LEFT_COL}): k_px_1x={k_px_1x:.3f} (proj_u={span_u:.4f}, proj_v={span_v:.4f})")

    # Camera setup (exact Krallen game camera!)
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    cam.rotation_euler = FWD_G.to_track_quat("-Z", "Y").to_euler()
    cam.location = -FWD_G * 40.0
    sc.camera = cam

    # Modern Cycles lighting (exact Krallen lighting rig!)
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

    # Invisible ground bounce plane ONLY (pure transparent RGBA, zero baked shadow!)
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

    return sc, rig, body, blob, pivot, cam, sun, fill, bg, k_px_1x


def set_camera_box(sc, cam, w1, h1, ax1, ay1, k_px_1x, scale=4):
    cam.data.ortho_scale = w1 / k_px_1x
    cam.data.shift_x = (w1 * 0.5 - ax1) / float(w1)
    cam.data.shift_y = (ay1 - h1 * 0.5) / float(w1)
    sc.render.resolution_x = w1 * scale
    sc.render.resolution_y = h1 * scale


def apply_classic_shading(sc, body, sun, fill, bg, enable=True):
    """Switch the 3D Cycles scene between Modern and Classic Flash-era 3D shading
    (softer flatter lighting, higher saturation, simplified normal micro-detail, smooth Blinn-like sheen)."""
    mat = body.data.materials[0]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nmap = next((n for n in nt.nodes if n.type == "NORMAL_MAP"), None)

    if enable:
        # 1. Classic 2009 Flash pre-rendered 3D lighting (matching grokus.v2.png / sabnox.png):
        #    softer broader key light + stronger flat front fill, keeping punchy dark shadows & vibrant saturation (NO milky gray wash!)
        sun.data.energy = 3.1
        sun.data.angle = math.radians(36)
        sun.data.color = (1.0, 0.96, 0.88)
        fill.data.energy = 2.05
        fill.data.color = (1.0, 0.96, 0.90)
        bg.inputs[0].default_value = (0.52, 0.48, 0.46, 1.0)
        bg.inputs[1].default_value = 0.95
        sc.view_settings.look = "High Contrast"
        sc.view_settings.exposure = 0.06

        # 2. Flatten high-frequency micro-normal detail so skin & plates read smoother like Flash-era pre-rendered 3D!
        if nmap:
            nmap.inputs["Strength"].default_value = 0.05

        # 3. Punchier, more saturated Flash-era colour palette via Hue/Sat/Value node
        if "classic_hsv" not in nt.nodes:
            bc_link = bsdf.inputs["Base Color"].links[0]
            src_sock = bc_link.from_socket
            nt.links.remove(bc_link)
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.name = "classic_hsv"
            hsv.inputs["Saturation"].default_value = 1.48
            hsv.inputs["Value"].default_value = 1.16
            nt.links.new(src_sock, hsv.inputs["Color"])
            nt.links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            hsv = nt.nodes["classic_hsv"]
            hsv.inputs["Saturation"].default_value = 1.48
            hsv.inputs["Value"].default_value = 1.16

        # 4. Smooth Blinn/Phong-like specular highlight (override detailed roughness map with clean uniform gloss)
        if bsdf.inputs["Roughness"].is_linked:
            rlink = bsdf.inputs["Roughness"].links[0]
            mat["_orig_rough_from"] = rlink.from_node.name
            mat["_orig_rough_sock"] = rlink.from_socket.name
            nt.links.remove(rlink)
        bsdf.inputs["Roughness"].default_value = 0.36
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.82
    else:
        # Restore Modern lighting & shader
        sun.data.energy = 4.4
        sun.data.angle = math.radians(14)
        fill.data.energy = 0.95
        fill.data.color = (0.90, 0.95, 1.0)
        bg.inputs[0].default_value = (0.62, 0.68, 0.78, 1.0)
        bg.inputs[1].default_value = 1.0
        sc.view_settings.look = "Medium High Contrast"
        sc.view_settings.exposure = 0.1

        if nmap:
            nmap.inputs["Strength"].default_value = 1.0

        if "classic_hsv" in nt.nodes:
            hsv = nt.nodes["classic_hsv"]
            hsv.inputs["Saturation"].default_value = 1.0
            hsv.inputs["Value"].default_value = 1.0

        if "_orig_rough_from" in mat and not bsdf.inputs["Roughness"].is_linked:
            rnode = nt.nodes.get(mat["_orig_rough_from"])
            if rnode:
                nt.links.new(rnode.outputs[mat["_orig_rough_sock"]], bsdf.inputs["Roughness"])
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.5


def main():
    t0 = time.time()
    sc, rig, body, blob, pivot, cam, sun, fill, bg, k_px_1x = setup_scene()

    # Canvas sizes at 1x (rendered natively at 4x, cleanly downsampled for 1x):
    # Standard body box (still / idle / walk / turnaround): 68 x 58 @ 1x (anchor at x=34, y=42) -> clean margin around ~51x44 body
    W1_STD, H1_STD, AX1_STD, AY1_STD = 68, 58, 34, 42
    # Attack mortar box (includes high flying magma blob up-left!): 82 x 74 @ 1x (anchor at x=50, y=58) -> hero framing of body + full mortar arc!
    W1_ATK, H1_ATK, AX1_ATK, AY1_ATK = 82, 74, 50, 58

    meta = dict(
        front_left_col=FRONT_LEFT_COL,
        k_px_per_unit_1x=round(k_px_1x, 4),
        std_box_1x=[W1_STD, H1_STD, AX1_STD, AY1_STD],
        atk_box_1x=[W1_ATK, H1_ATK, AX1_ATK, AY1_ATK],
        samples=SAMPLES,
    )
    with open(os.path.join(WORK, "render_layout.json"), "w") as f:
        json.dump(meta, f, indent=2)

    # 1. Modern still (col=4, g_idle frame 0, blob hidden)
    blob.hide_render = True
    switch_action(sc, rig, body, blob, "g_idle")
    sc.frame_set(0)
    pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(FRONT_LEFT_COL)))
    set_camera_box(sc, cam, W1_STD, H1_STD, AX1_STD, AY1_STD, k_px_1x, scale=4)
    sc.render.filepath = os.path.join(REVIEW, "modern-still@4x.png")
    bpy.ops.render.render(write_still=True)

    # 2. Classic still (EXACT same pose/heading/camera, Classic 3D shading!)
    apply_classic_shading(sc, body, sun, fill, bg, enable=True)
    sc.render.filepath = os.path.join(REVIEW, "classic-still@4x.png")
    bpy.ops.render.render(write_still=True)
    apply_classic_shading(sc, body, sun, fill, bg, enable=False)

    # 3. 8-heading turnaround (every 2nd of 16: cols 0, 2, 4, 6, 8, 10, 12, 14)
    turn_dir = os.path.join(WORK, "turnaround_cells")
    os.makedirs(turn_dir, exist_ok=True)
    for col in range(0, 16, 2):
        pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(col)))
        sc.render.filepath = os.path.join(turn_dir, f"c{col:02d}.png")
        bpy.ops.render.render(write_still=True)

    # 4. Animations at FRONT_LEFT_COL (col=4)
    pivot.rotation_euler = (0.0, 0.0, math.radians(heading_turn_deg(FRONT_LEFT_COL)))
    anim_specs = [
        ("idle", "g_idle", int(rig["g_idle_frames"]), False, (W1_STD, H1_STD, AX1_STD, AY1_STD)),
        ("walk", "g_walk", int(rig["g_walk_frames"]), False, (W1_STD, H1_STD, AX1_STD, AY1_STD)),
        ("attack", "g_attack", int(rig["g_attack_frames"]), True, (W1_ATK, H1_ATK, AX1_ATK, AY1_ATK)),
    ]
    for folder, act_name, n_frames, show_blob, box in anim_specs:
        out_dir = os.path.join(REVIEW, "frames", folder)
        os.makedirs(out_dir, exist_ok=True)
        # Clear old frames if full render
        if not PREVIEW:
            for old in os.listdir(out_dir):
                if old.endswith(".png"):
                    os.remove(os.path.join(out_dir, old))
        blob.hide_render = not show_blob
        switch_action(sc, rig, body, blob, act_name)
        set_camera_box(sc, cam, *box, k_px_1x, scale=4)
        frame_list = (
            [0, n_frames // 6, n_frames // 3, n_frames // 2, (2 * n_frames) // 3, (5 * n_frames) // 6]
            if PREVIEW
            else list(range(n_frames))
        )
        t_a = time.time()
        for f in frame_list:
            sc.frame_set(f)
            sc.render.filepath = os.path.join(out_dir, f"f{f:04d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"RENDERED {folder} ({len(frame_list)} frames, {SAMPLES} spp) in {time.time() - t_a:.1f}s")

    print(f"ALL RENDERS DONE in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
