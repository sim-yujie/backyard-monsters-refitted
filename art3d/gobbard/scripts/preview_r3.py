#!/usr/bin/env python3
"""Fast GPU preview of all 5 Round 3 look fixes + scale calibration + heading check + shadow catcher test."""
import bpy
import math
import os
import sys
import time
import numpy as np
from mathutils import Euler, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
BLEND = os.path.join(BASE, "models", "gobbard-L1.blend")
OUT = os.path.join(BASE, "work", "r3_preview")
os.makedirs(OUT, exist_ok=True)

EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = Vector((-math.cos(EL_G) * math.cos(AZ_G), -math.cos(EL_G) * math.sin(AZ_G), -math.sin(EL_G)))


def turn_deg_30(col):
    return 135.0 - 12.0 * col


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


def set_cam(sc, cam, w1, h1, ax1, ay1, k_px_1x, scale=4):
    cam.data.ortho_scale = w1 / k_px_1x
    cam.data.shift_x = (w1 * 0.5 - ax1) / float(w1)
    cam.data.shift_y = (ay1 - h1 * 0.5) / float(w1)
    sc.render.resolution_x = w1 * scale
    sc.render.resolution_y = h1 * scale


def main():
    t0 = time.time()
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

    # Exact Modern lighting rig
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

    # Invisible ground bounce plane for exact GI bounce on body
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground_bounce = bpy.context.active_object
    ground_bounce.name = "ground_bounce"
    gm = bpy.data.materials.new("ground_bounce")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.10, 0.07, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    ground_bounce.data.materials.append(gm)
    ground_bounce.visible_camera = False

    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 24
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

    # 1. Close-up look inspection renders (at Round 2 k=47.6 so we can inspect details clearly at 4x!)
    set_blob_visibility(False)
    switch_action(sc, rig, body, "g_idle")
    pivot.rotation_euler = (0.0, 0.0, 0.0)  # front-left 135 deg
    set_cam(sc, cam, 72, 60, 36, 44, 47.6, scale=4)
    for f, tag in ((0, "idle_f00"), (12, "idle_f12"), (39, "idle_f39")):
        sc.frame_set(f)
        sc.render.filepath = os.path.join(OUT, f"{tag}.png")
        bpy.ops.render.render(write_still=True)

    # Also render front-right & side-left to check pouch vs front legs from multiple angles!
    sc.frame_set(12)
    for deg, tag in ((45, "idle_f12_front"), (-45, "idle_f12_left")):
        pivot.rotation_euler = (0.0, 0.0, math.radians(deg))
        sc.render.filepath = os.path.join(OUT, f"{tag}.png")
        bpy.ops.render.render(write_still=True)

    # Attack frames (with blob & without blob) at front-left
    pivot.rotation_euler = (0.0, 0.0, 0.0)
    switch_action(sc, rig, body, "g_attack")
    set_cam(sc, cam, 88, 88, 44, 68, 47.6, scale=4)
    set_blob_visibility(True)
    for f in (12, 14, 15, 16):
        sc.frame_set(f)
        sc.render.filepath = os.path.join(OUT, f"atk_f{f:02d}.png")
        bpy.ops.render.render(write_still=True)

    # 2. Test baked shadow catcher + 30-heading test (cols 0, 8, 11, 15, 23) at candidate k=34.0!
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0.0001))
    ground_sh = bpy.context.active_object
    ground_sh.name = "ground_shadow"
    ground_sh.is_shadow_catcher = True
    ground_sh.visible_diffuse = False
    ground_sh.visible_glossy = False
    ground_sh.visible_transmission = False
    ground_sh.visible_shadow = False
    ground_sh.visible_camera = True
    # Use Light Linking so shadow catcher gets its own soft lower-right shadow sun + shadowless fill
    # while body lighting stays 100% IDENTICAL!
    # Exclude main sun & fill from ground_shadow; include dedicated shadow_sun & shadow_fill ONLY on ground_shadow!
    col_body_only = bpy.data.collections.new("ll_body_only")
    col_body_only.objects.link(body)
    col_body_only.objects.link(ground_bounce)
    for o in blob_col.objects:
        col_body_only.objects.link(o)
    sun.light_linking.receiver_collection = col_body_only
    fill.light_linking.receiver_collection = col_body_only

    # Dedicated shadow-catcher lights linked ONLY to ground_shadow:
    # Lower-right shadow direction: sun comes from upper-left (-RIGHT_G + UP_G -> world (-0.95, -0.35, 1.35))
    sh_sun_d = bpy.data.lights.new("sh_sun", "SUN")
    sh_sun_d.energy = 2.15
    sh_sun_d.angle = math.radians(38)
    sh_sun = bpy.data.objects.new("sh_sun", sh_sun_d)
    sc.collection.objects.link(sh_sun)
    # Cast shadow softly toward screen lower-right (+RIGHT_G, +0.42*DOWN_G)
    sh_sun.rotation_euler = (-Vector((-0.96, -0.38, 1.42)).normalized()).to_track_quat("-Z", "Y").to_euler()

    sh_fill_d = bpy.data.lights.new("sh_fill", "SUN")
    sh_fill_d.energy = 1.25
    sh_fill_d.angle = math.radians(60)
    sh_fill_d.use_shadow = False
    sh_fill = bpy.data.objects.new("sh_fill", sh_fill_d)
    sc.collection.objects.link(sh_fill)
    sh_fill.rotation_euler = (0.0, 0.0, 0.0)

    col_sh_only = bpy.data.collections.new("ll_shadow_only")
    col_sh_only.objects.link(ground_sh)
    sh_sun.light_linking.receiver_collection = col_sh_only
    sh_fill.light_linking.receiver_collection = col_sh_only

    # Render test headings 0, 8, 11, 15, 23 at candidate k=32.0, cell 64x56 anchor (31, 36)
    set_blob_visibility(False)
    switch_action(sc, rig, body, "g_idle")
    sc.frame_set(0)
    set_cam(sc, cam, 64, 56, 31, 36, 32.0, scale=4)
    for col in (0, 8, 11, 15, 23):
        pivot.rotation_euler = (0.0, 0.0, math.radians(turn_deg_30(col)))
        sc.render.filepath = os.path.join(OUT, f"head30_c{col:02d}.png")
        bpy.ops.render.render(write_still=True)

    print(f"PREVIEW DONE in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
