#!/usr/bin/env python3
"""Render GAME-READY 30-heading x 20-row sprite sheet cells (plus 8-frame magma blob strip)
for Gobbard Level 1 in the exact Modern Inferno monster layout (Grokus / Sabnox / King Wormzer),
with a real 3D Cycles baked soft lower-right ground shadow (max alpha ~0.38-0.44, < 128).

Re-runnable for both Modern and Classic looks:
  scripts/gpu_run.sh "blender -b -noaudio --python-exit-code 1 -P scripts/render_game_sheets.py -- --look modern"
  scripts/gpu_run.sh "blender -b -noaudio --python-exit-code 1 -P scripts/render_game_sheets.py -- --look classic"

Heading rule (30 columns, 12 deg/step, screen y-down, clockwise):
  turnDeg(col) = 135 - 12 * col
  (col 0 = facing right 0 deg, col 7-8 = facing viewer 90 deg, col 11 = front-left 132 deg,
   col 15 = facing left 180 deg, col 22-23 = facing away 270 deg).

Rows (20 total; row 12 == row 0 so 19 unique rows rendered, row 12 copied during packing):
  row  0     : idle stand = g_idle frame 0
  rows 1..6  : walk       = g_walk frames 0, 4, 8, 12, 16, 20
  rows 7..11 : attack     = g_attack frames 7, 12, 15 (STRIKE), 18, 22  (BODY ONLY, no g_blob)
  rows 12..19: idle loop  = g_idle frames 0, 6, 12, 18, 24, 30, 36, 42
"""
import bpy
import json
import math
import os
import sys
import time
import numpy as np
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
LOOK = args[args.index("--look") + 1].lower() if "--look" in args else "modern"
assert LOOK in ("modern", "classic"), f"Unsupported --look {LOOK!r}; expected modern or classic"
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else 128
SKIP_BLOB = "--skip-blob" in args

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
BLEND = os.path.join(BASE, "models", "gobbard-L1.blend")
WORK = os.path.join(BASE, "work")
CELLS_OUT = os.path.join(WORK, "game_cells_4x", LOOK)
os.makedirs(CELLS_OUT, exist_ok=True)

# Exact Backyard Monsters isometric camera
EL_G = math.radians(30.0)
AZ_G = math.radians(-45.0)
FWD_G = Vector((-math.cos(EL_G) * math.cos(AZ_G), -math.cos(EL_G) * math.sin(AZ_G), -math.sin(EL_G)))

# Round 3 calibrated scale & unified game sheet cell (whole 1x pixels, <= 68 x 64):
# Measured to match King Wormzer (~569 px mean body area, front-left <= 35.5x30, largest <= 38x33.5)
K_PX_1X = 31.1
CELL_W1 = 64
CELL_H1 = 56
ANCHOR_X1 = 28
ANCHOR_Y1 = 37
DIRECTIONS = 30

# Standalone projectile strip (square cells, centered, at same K_PX_1X)
BLOB_CELL_1X = 16
BLOB_FRAMES = 8

# Exact 20-row table: (row_idx, action_name, source_frame, label)
ROW_TABLE = [
    (0, "g_idle", 0, "idle_stand"),
    (1, "g_walk", 0, "walk_0"),
    (2, "g_walk", 4, "walk_1"),
    (3, "g_walk", 8, "walk_2"),
    (4, "g_walk", 12, "walk_3"),
    (5, "g_walk", 16, "walk_4"),
    (6, "g_walk", 20, "walk_5"),
    (7, "g_attack", 7, "attack_windup"),
    (8, "g_attack", 12, "attack_peak_swell"),
    (9, "g_attack", 15, "attack_strike"),
    (10, "g_attack", 18, "attack_followthrough"),
    (11, "g_attack", 22, "attack_recover"),
    (12, "g_idle", 0, "idle_loop_0"),
    (13, "g_idle", 6, "idle_loop_1"),
    (14, "g_idle", 12, "idle_loop_2"),
    (15, "g_idle", 18, "idle_loop_3"),
    (16, "g_idle", 24, "idle_loop_4"),
    (17, "g_idle", 30, "idle_loop_5"),
    (18, "g_idle", 36, "idle_loop_6"),
    (19, "g_idle", 42, "idle_loop_7"),
]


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


def set_camera_box(sc, cam, w1, h1, ax1, ay1, k_px_1x, scale=4):
    cam.data.ortho_scale = w1 / k_px_1x
    cam.data.shift_x = (w1 * 0.5 - ax1) / float(w1)
    cam.data.shift_y = (ay1 - h1 * 0.5) / float(w1)
    sc.render.resolution_x = w1 * scale
    sc.render.resolution_y = h1 * scale


def _build_classic_smoothed_image(src_img):
    """3-pass separable edge-preserving box blur on 2048px 3D diffuse map for 2009 Flash pre-rendered 3D look."""
    cname = src_img.name + "_classic"
    if cname in bpy.data.images:
        return bpy.data.images[cname]
    W, H = src_img.size
    arr = np.array(src_img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    rgb = arr[..., :3].copy()

    def box_blur_1d(a, r, axis):
        pad = [(0, 0), (0, 0), (0, 0)]
        pad[axis] = (r, r)
        ap = np.pad(a, pad, mode="edge")
        cs = np.cumsum(ap, axis=axis)
        k = 2 * r + 1
        if axis == 0:
            top = cs[k - 1:]
            bot = np.concatenate([np.zeros((1, a.shape[1], 3), dtype=np.float32), cs[:-k]], axis=0)
            return (top - bot) / k
        top = cs[:, k - 1:]
        bot = np.concatenate([np.zeros((a.shape[0], 1, 3), dtype=np.float32), cs[:, :-k]], axis=1)
        return (top - bot) / k

    sm = rgb
    for _ in range(3):
        sm = box_blur_1d(sm, 7, 0)
        sm = box_blur_1d(sm, 7, 1)

    lum_diff = np.abs(rgb - sm).max(-1, keepdims=True)
    edge_keep = np.clip((lum_diff - 0.14) / 0.22, 0.0, 0.55)
    out_rgb = sm * (1.0 - edge_keep) + rgb * edge_keep

    # Subtle dark charcoal-plum lift on obsidian plates like Classic grokus.v2.png
    r, g, b = out_rgb[..., 0], out_rgb[..., 1], out_rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = np.where(mx > 1e-5, (mx - mn) / np.maximum(mx, 1e-5), 0.0)
    dark_shell = (mx < 0.25) & (sat < 0.35)
    out_rgb[..., 0] = np.where(dark_shell, np.clip(r * 1.18 + 0.016, 0.0, 1.0), r)
    out_rgb[..., 1] = np.where(dark_shell, np.clip(g * 1.06 + 0.008, 0.0, 1.0), g)
    out_rgb[..., 2] = np.where(dark_shell, np.clip(b * 1.28 + 0.024, 0.0, 1.0), b)

    out_arr = np.concatenate([np.clip(out_rgb, 0.0, 1.0), arr[..., 3:4]], axis=-1)
    cimg = bpy.data.images.new(cname, width=W, height=H, alpha=True)
    cimg.colorspace_settings.name = src_img.colorspace_settings.name
    cimg.pixels[:] = out_arr.ravel()
    cimg.update()
    cimg.pack()
    return cimg


def apply_classic_shading(sc, body, blob, sun, fill, bg, enable=True):
    """Switch 3D Cycles scene between Modern PBR and Classic 2009 Flash pre-rendered 3D shading."""
    mat = body.data.materials[0]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nmap = next((n for n in nt.nodes if n.type == "NORMAL_MAP"), None)
    tex_bc = next(
        (n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB"),
        None,
    )

    if enable:
        sun.data.energy = 2.15
        sun.data.angle = math.radians(60)
        sun.data.color = (1.0, 0.98, 0.92)
        fill.data.energy = 2.45
        fill.data.color = (1.0, 0.97, 0.92)
        bg.inputs[0].default_value = (0.72, 0.68, 0.66, 1.0)
        bg.inputs[1].default_value = 1.25
        sc.view_settings.look = "None"
        sc.view_settings.exposure = 0.08

        if nmap:
            nmap.inputs["Strength"].default_value = 0.0
        if tex_bc and tex_bc.image:
            mat["_orig_bc_img"] = tex_bc.image.name
            tex_bc.image = _build_classic_smoothed_image(tex_bc.image)

        if "classic_hsv" not in nt.nodes:
            bc_link = bsdf.inputs["Base Color"].links[0]
            src_sock = bc_link.from_socket
            nt.links.remove(bc_link)
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.name = "classic_hsv"
            hsv.inputs["Saturation"].default_value = 1.48
            hsv.inputs["Value"].default_value = 1.28
            nt.links.new(src_sock, hsv.inputs["Color"])
            nt.links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            hsv = nt.nodes["classic_hsv"]
            hsv.inputs["Saturation"].default_value = 1.48
            hsv.inputs["Value"].default_value = 1.28

        if bsdf.inputs["Roughness"].is_linked:
            rlink = bsdf.inputs["Roughness"].links[0]
            mat["_orig_rough_from"] = rlink.from_node.name
            mat["_orig_rough_sock"] = rlink.from_socket.name
            nt.links.remove(rlink)
        bsdf.inputs["Roughness"].default_value = 0.36

        if "Specular IOR Level" in bsdf.inputs:
            if bsdf.inputs["Specular IOR Level"].is_linked:
                slink = bsdf.inputs["Specular IOR Level"].links[0]
                mat["_orig_spec_from"] = slink.from_node.name
                mat["_orig_spec_sock"] = slink.from_socket.name
                nt.links.remove(slink)
            bsdf.inputs["Specular IOR Level"].default_value = 0.62

        bsdf.inputs["Metallic"].default_value = 0.0

        val_eye = nt.nodes.get("eye_emit_mult")
        if val_eye:
            mat["_orig_eye_emit"] = float(val_eye.outputs[0].default_value)
            val_eye.outputs[0].default_value = 1.35

        # Also smooth blob material slightly for Classic projectile look
        if blob and blob.data.materials:
            bnt = blob.data.materials[0].node_tree
            bbsdf = next((n for n in bnt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            bbump = next((n for n in bnt.nodes if n.type == "BUMP"), None)
            if bbsdf:
                bbsdf.inputs["Roughness"].default_value = 0.42
            if bbump:
                bbump.inputs["Strength"].default_value = 0.15


def setup_scene():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    rig = sc.objects["g_rig"]
    body = sc.objects["gobbard_L1"]
    blob_col = bpy.data.collections["g_blob"]
    main_blob = sc.objects["g_magma_blob"]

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

    # Body lighting (exact Modern rig; switched to Classic if LOOK == "classic")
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

    # Invisible ground bounce plane ONLY for body's warm indirect bounce (exact same body look as before!)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    ground_bounce = bpy.context.active_object
    ground_bounce.name = "ground_bounce"
    gm = bpy.data.materials.new("ground_bounce")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.10, 0.07, 1.0)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    ground_bounce.data.materials.append(gm)
    ground_bounce.visible_camera = False

    # Real 3D Cycles shadow catcher plane for baked soft lower-right ground shadow (max alpha ~0.38-0.44 < 128).
    # Feathered smoothly to Transparent BSDF beyond r=0.58..0.84 around the lower-right shadow centroid (0.16, 0.06, 0)
    # so long-range world-sky hemisphere occlusion (alpha 5..8) fades to exact 0 well inside the cell margin!
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=0.86, fill_type="NGON", location=(0.16, 0.06, 0.0001))
    ground_sh = bpy.context.active_object
    ground_sh.name = "ground_shadow"
    ground_sh.is_shadow_catcher = True
    ground_sh.visible_diffuse = False
    ground_sh.visible_glossy = False
    ground_sh.visible_transmission = False
    ground_sh.visible_shadow = False
    ground_sh.visible_camera = True

    sh_mat = bpy.data.materials.new("ground_shadow_mat")
    snt = sh_mat.node_tree
    snt.nodes.clear()
    s_out = snt.nodes.new("ShaderNodeOutputMaterial")
    s_mix = snt.nodes.new("ShaderNodeMixShader")
    s_bsdf = snt.nodes.new("ShaderNodeBsdfPrincipled")
    s_bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    s_bsdf.inputs["Roughness"].default_value = 1.0
    s_trans = snt.nodes.new("ShaderNodeBsdfTransparent")
    s_tc = snt.nodes.new("ShaderNodeTexCoord")
    s_len = snt.nodes.new("ShaderNodeVectorMath")
    s_len.operation = "LENGTH"
    s_mr = snt.nodes.new("ShaderNodeMapRange")
    s_mr.interpolation_type = "SMOOTHSTEP"
    s_mr.clamp = True
    s_mr.inputs["From Min"].default_value = 0.56
    s_mr.inputs["From Max"].default_value = 0.84
    s_mr.inputs["To Min"].default_value = 0.0
    s_mr.inputs["To Max"].default_value = 1.0
    snt.links.new(s_tc.outputs["Object"], s_len.inputs[0])
    snt.links.new(s_len.outputs["Value"], s_mr.inputs["Value"])
    snt.links.new(s_mr.outputs["Result"], s_mix.inputs["Fac"])
    snt.links.new(s_bsdf.outputs["BSDF"], s_mix.inputs[1])
    snt.links.new(s_trans.outputs["BSDF"], s_mix.inputs[2])
    snt.links.new(s_mix.outputs["Shader"], s_out.inputs["Surface"])
    ground_sh.data.materials.append(sh_mat)

    # Cycles Light Linking: body receives ONLY Modern/Classic lights; ground_shadow receives ONLY
    # soft lower-right shadow_sun + shadowless shadow_fill so body lighting is 100% unchanged
    # AND shadow softness/alpha (~0.40) matches the Inferno sheets consistently across Modern & Classic!
    col_body_only = bpy.data.collections.new("ll_body_only")
    col_body_only.objects.link(body)
    col_body_only.objects.link(ground_bounce)
    for o in blob_col.objects:
        col_body_only.objects.link(o)
    sun.light_linking.receiver_collection = col_body_only
    fill.light_linking.receiver_collection = col_body_only

    sh_sun_d = bpy.data.lights.new("sh_sun", "SUN")
    sh_sun_d.energy = 1.78
    sh_sun_d.angle = math.radians(36)
    sh_sun = bpy.data.objects.new("sh_sun", sh_sun_d)
    sc.collection.objects.link(sh_sun)
    # Cast shadow softly toward screen lower-right (+RIGHT_G, +0.42*DOWN_G)
    sh_sun.rotation_euler = (-Vector((-0.96, -0.38, 1.42)).normalized()).to_track_quat("-Z", "Y").to_euler()

    sh_fill_d = bpy.data.lights.new("sh_fill", "SUN")
    sh_fill_d.energy = 1.55
    sh_fill_d.angle = math.radians(60)
    sh_fill_d.use_shadow = False
    sh_fill = bpy.data.objects.new("sh_fill", sh_fill_d)
    sc.collection.objects.link(sh_fill)
    sh_fill.rotation_euler = (0.0, 0.0, 0.0)

    col_sh_only = bpy.data.collections.new("ll_shadow_only")
    col_sh_only.objects.link(ground_sh)
    sh_sun.light_linking.receiver_collection = col_sh_only
    sh_fill.light_linking.receiver_collection = col_sh_only

    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    sc.cycles.device = "GPU"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = False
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

    if LOOK == "classic":
        apply_classic_shading(sc, body, main_blob, sun, fill, bg, enable=True)

    return sc, rig, body, main_blob, ground_bounce, ground_sh, pivot, cam


def main():
    t0 = time.time()
    sc, rig, body, main_blob, ground_bounce, ground_sh, pivot, cam = setup_scene()

    # Body-only sprite sheet rows (g_blob ALWAYS hidden for rows 0..19!)
    body.hide_render = False
    ground_bounce.hide_render = False
    ground_sh.hide_render = False
    set_blob_visibility(False)
    set_camera_box(sc, cam, CELL_W1, CELL_H1, ANCHOR_X1, ANCHOR_Y1, K_PX_1X, scale=4)

    body_dir = os.path.join(CELLS_OUT, "body")
    os.makedirs(body_dir, exist_ok=True)

    cur_act = None
    rendered = 0
    for row_idx, act_name, src_frame, label in ROW_TABLE:
        # Row 12 is g_idle frame 0 == Row 0; packed byte-identical from row 0!
        if row_idx == 12:
            continue
        if act_name != cur_act:
            switch_action(sc, rig, body, act_name)
            cur_act = act_name
        sc.frame_set(src_frame)
        tr = time.time()
        for col in range(DIRECTIONS):
            pivot.rotation_euler = (0.0, 0.0, math.radians(turn_deg_30(col)))
            sc.render.filepath = os.path.join(body_dir, f"r{row_idx:02d}_c{col:02d}.png")
            bpy.ops.render.render(write_still=True)
            rendered += 1
        print(f"  [{LOOK}] row {row_idx:2d} ({label:20s} = {act_name} f{src_frame:2d}): 30 cols in {time.time() - tr:.1f}s", flush=True)

    # Render 8-frame standalone magma blob spin strip (no shadow, centered square cells)
    if not SKIP_BLOB:
        blob_dir = os.path.join(CELLS_OUT, "blob")
        os.makedirs(blob_dir, exist_ok=True)
        body.hide_render = True
        ground_bounce.hide_render = True
        ground_sh.hide_render = True
        set_blob_visibility(False)
        main_blob.hide_render = False
        if main_blob.animation_data:
            main_blob.animation_data.action = None
        main_blob.parent = None
        main_blob.location = Vector((0.0, 0.0, 0.0))
        main_blob.scale = Vector((1.0, 1.0, 1.0))
        set_camera_box(sc, cam, BLOB_CELL_1X, BLOB_CELL_1X, BLOB_CELL_1X // 2, BLOB_CELL_1X // 2, K_PX_1X, scale=4)
        tb = time.time()
        for i in range(BLOB_FRAMES):
            ang = 2.0 * math.pi * (i / float(BLOB_FRAMES))
            main_blob.rotation_euler = Euler((ang, 0.0, ang), "XYZ")
            sc.render.filepath = os.path.join(blob_dir, f"b{i:02d}.png")
            bpy.ops.render.render(write_still=True)
            rendered += 1
        print(f"  [{LOOK}] blob spin: {BLOB_FRAMES} frames @ {BLOB_CELL_1X*4}x{BLOB_CELL_1X*4} in {time.time() - tb:.1f}s", flush=True)

    # Write render config metadata for packer
    meta = dict(
        look=LOOK,
        k_px_per_unit_1x=K_PX_1X,
        frameWidth=CELL_W1,
        frameHeight=CELL_H1,
        anchorX=ANCHOR_X1,
        anchorY=ANCHOR_Y1,
        columns=DIRECTIONS,
        rows=len(ROW_TABLE),
        directions=DIRECTIONS,
        directionOffset=0,
        headingRule="column c faces screen angle 12*c deg (y down, clockwise; col 0 right, col 7-8 down, col 11 front-left 132 deg, col 15 left, col 22-23 up); 3D rig turnDeg(c) = 135 - 12*c",
        strikeRow=9,
        strikeFrameInAttack=2,
        rowTable=[
            dict(row=r, action=a, sourceFrame=f, label=lbl)
            for r, a, f, lbl in ROW_TABLE
        ],
        blobCellSize1x=BLOB_CELL_1X,
        blobCenter1x=[BLOB_CELL_1X // 2, BLOB_CELL_1X // 2],
        blobFrames=BLOB_FRAMES,
        samples=SAMPLES,
    )
    with open(os.path.join(CELLS_OUT, "meta.json"), "w") as f:
        json.dump(meta, f, indent=2)

    print(f"GAME SHEET CELLS [{LOOK}] DONE: {rendered} cells in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
