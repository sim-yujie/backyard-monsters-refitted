#!/usr/bin/env python3
"""Render Gobbard Level 1 deliverables at the exact Backyard Monsters game camera:
- Orthographic, 30 deg elevation, -45 deg azimuth, transparent film, NO baked shadow
- Krallen 16-heading convention: heading_turn_deg(col) = (4 - col) * 22.5
  (col 4 = 0 deg = front-left 3/4 view matching Inferno refs & concept painting)
- Exact game-scale calibration: visible 1x body at col 4 targets 50-58 x 36-44 px
- Classic shading: genuine 3D Cycles shading matching 2009 Flash pre-rendered 3D
  (softer/flatter lighting, higher saturation, simplified surface detail, smooth Blinn sheen).

Usage:
  scripts/gpu_run.sh blender -b -noaudio --python-exit-code 1 -P scripts/render_gobbard.py -- [--preview] [--samples 36]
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
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else (32 if PREVIEW else 64)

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
# Exact game-scale calibration (Round 3): k_px_1x = 31.1 -> matches King Wormzer (~569 px mean body area)!
K_PX_1X_FIXED = 31.1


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


def setup_scene():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    rig = sc.objects["g_rig"]
    body = sc.objects["gobbard_L1"]
    blob_col = bpy.data.collections["g_blob"]

    # Create pivot at world origin so rig and all g_blob objects rotate cleanly together around Z!
    pivot = bpy.data.objects.new("pivot", None)
    sc.collection.objects.link(pivot)
    rig.parent = pivot
    for o in blob_col.objects:
        if o.parent is None:
            o.parent = pivot

    # Measure exact projected stand-pose width & height at col=4 to calibrate k_px_per_unit_1x
    switch_action(sc, rig, body, "g_idle")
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
    # Use exact Round 1 calibrated k_px_per_unit_1x = 47.6 -> ~51 x 43 px visible 1x body!
    k_px_1x = K_PX_1X_FIXED
    print(
        f"SCALE CALIBRATION (col={FRONT_LEFT_COL}): k_px_1x={k_px_1x:.2f} "
        f"(proj_u={span_u:.4f}, proj_v={span_v:.4f} -> est {span_u*k_px_1x:.1f}x{span_v*k_px_1x:.1f} px)"
    )

    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    cam.rotation_euler = FWD_G.to_track_quat("-Z", "Y").to_euler()
    cam.location = -FWD_G * 40.0
    sc.camera = cam

    # Modern Cycles lighting (exact Krallen / Round 1 lighting rig!)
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

    return sc, rig, body, pivot, cam, sun, fill, bg, k_px_1x


def set_camera_box(sc, cam, w1, h1, ax1, ay1, k_px_1x, scale=4):
    cam.data.ortho_scale = w1 / k_px_1x
    cam.data.shift_x = (w1 * 0.5 - ax1) / float(w1)
    cam.data.shift_y = (ay1 - h1 * 0.5) / float(w1)
    sc.render.resolution_x = w1 * scale
    sc.render.resolution_y = h1 * scale


def _build_classic_smoothed_image(src_img):
    """Create a simplified, lower-detail 3D diffuse texture map inside Blender
    (3-pass separable box blur + slight vibrant poster-clean lift) so fine micro-pores
    and rock grit melt away into smooth 2009 Flash pre-rendered 3D surfaces."""
    cname = src_img.name + "_classic"
    if cname in bpy.data.images:
        return bpy.data.images[cname]
    W, H = src_img.size
    arr = np.array(src_img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    rgb = arr[..., :3].copy()

    # Separable 3-pass box blur (radius=7 px on 2048px UV -> approximates Gaussian sigma~7 px,
    # removes high-frequency wart/rock grit while preserving macro anatomy & bright cracks!)
    def box_blur_1d(a, r, axis):
        pad = [(0, 0), (0, 0), (0, 0)]
        pad[axis] = (r, r)
        ap = np.pad(a, pad, mode="edge")
        cs = np.cumsum(ap, axis=axis)
        k = 2 * r + 1
        if axis == 0:
            top = cs[k - 1 :]
            bot = np.concatenate([np.zeros((1, a.shape[1], 3), dtype=np.float32), cs[: -k]], axis=0)
            return (top - bot) / k
        else:
            top = cs[:, k - 1 :]
            bot = np.concatenate([np.zeros((a.shape[0], 1, 3), dtype=np.float32), cs[:, : -k]], axis=1)
            return (top - bot) / k

    sm = rgb
    for _ in range(3):
        sm = box_blur_1d(sm, 7, 0)
        sm = box_blur_1d(sm, 7, 1)

    # Preserve strong fiery cracks & bright yellow eyes crisply while smoothing skin/shell micro-noise
    lum_diff = np.abs(rgb - sm).max(-1, keepdims=True)
    edge_keep = np.clip((lum_diff - 0.14) / 0.22, 0.0, 0.55)
    out_rgb = sm * (1.0 - edge_keep) + rgb * edge_keep

    # Subtle Flash-era palette push on the 3D diffuse map:
    # - Lift dark obsidian shell subtly toward rich dark charcoal-plum (like Classic grokus.v2.png, not bright lavender!)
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


def apply_classic_shading(sc, body, sun, fill, bg, enable=True):
    """Switch the 3D Cycles scene between Modern PBR and Classic 2009 Flash pre-rendered 3D shading
    (matching grokus.v2.png & sabnox.png: softer flatter lighting, higher saturation,
    less fine surface detail, clean smooth Blinn-style highlights). 100% pure 3D Cycles render!"""
    mat = body.data.materials[0]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nmap = next((n for n in nt.nodes if n.type == "NORMAL_MAP"), None)
    tex_bc = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB"), None)

    if enable:
        # 1. Softer, flatter 2009 Flash scanline-3D lighting:
        #    very broad soft key + strong front-top shadowless fill + lifted warm-neutral ambient world!
        sun.data.energy = 2.15
        sun.data.angle = math.radians(60)
        sun.data.color = (1.0, 0.98, 0.92)
        fill.data.energy = 2.45
        fill.data.color = (1.0, 0.97, 0.92)
        bg.inputs[0].default_value = (0.72, 0.68, 0.66, 1.0)
        bg.inputs[1].default_value = 1.25
        sc.view_settings.look = "None"
        sc.view_settings.exposure = 0.08

        # 2. Remove fine micro-normal bumps completely + swap in simplified smooth 3D diffuse map!
        if nmap:
            nmap.inputs["Strength"].default_value = 0.0
        if tex_bc and tex_bc.image:
            mat["_orig_bc_img"] = tex_bc.image.name
            tex_bc.image = _build_classic_smoothed_image(tex_bc.image)

        # 3. Bold, punchy Flash-era saturation & brighter midtones via Hue/Sat/Value node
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

        # 4. Uniform smooth Flash-3D Blinn-like plastic sheen (no gritty roughness/specular map!)
        if bsdf.inputs["Roughness"].is_linked:
            rlink = bsdf.inputs["Roughness"].links[0]
            mat["_orig_rough_from"] = rlink.from_node.name
            mat["_orig_rough_sock"] = rlink.from_socket.name
            nt.links.remove(rlink)
        bsdf.inputs["Roughness"].default_value = 0.36
        if bsdf.inputs["Metallic"].is_linked:
            mlink = bsdf.inputs["Metallic"].links[0]
            mat["_orig_metal_from"] = mlink.from_node.name
            mat["_orig_metal_sock"] = mlink.from_socket.name
            nt.links.remove(mlink)
        bsdf.inputs["Metallic"].default_value = 0.0
        if "Specular IOR Level" in bsdf.inputs:
            if bsdf.inputs["Specular IOR Level"].is_linked:
                slink = bsdf.inputs["Specular IOR Level"].links[0]
                mat["_orig_spec_from"] = slink.from_node.name
                mat["_orig_spec_sock"] = slink.from_socket.name
                nt.links.remove(slink)
            bsdf.inputs["Specular IOR Level"].default_value = 0.62
        # Punchy bright eyes like Classic Grokus!
        val_eye = nt.nodes.get("eye_emit_mult")
        if val_eye:
            mat["_orig_eye_emit"] = float(val_eye.outputs[0].default_value)
            val_eye.outputs[0].default_value = 1.35
    else:
        # Restore exact Modern PBR lighting & shader
        sun.data.energy = 4.4
        sun.data.angle = math.radians(14)
        sun.data.color = (1.0, 0.95, 0.86)
        fill.data.energy = 0.95
        fill.data.color = (0.90, 0.95, 1.0)
        bg.inputs[0].default_value = (0.62, 0.68, 0.78, 1.0)
        bg.inputs[1].default_value = 1.0
        sc.view_settings.look = "Medium High Contrast"
        sc.view_settings.exposure = 0.1

        if nmap:
            nmap.inputs["Strength"].default_value = 1.0
        if tex_bc and "_orig_bc_img" in mat:
            orig_im = bpy.data.images.get(mat["_orig_bc_img"])
            if orig_im:
                tex_bc.image = orig_im

        if "classic_hsv" in nt.nodes:
            hsv = nt.nodes["classic_hsv"]
            hsv.inputs["Saturation"].default_value = 1.0
            hsv.inputs["Value"].default_value = 1.0

        if "_orig_rough_from" in mat and not bsdf.inputs["Roughness"].is_linked:
            rnode = nt.nodes.get(mat["_orig_rough_from"])
            if rnode:
                nt.links.new(rnode.outputs[mat["_orig_rough_sock"]], bsdf.inputs["Roughness"])
        if "_orig_metal_from" in mat and not bsdf.inputs["Metallic"].is_linked:
            mnode = nt.nodes.get(mat["_orig_metal_from"])
            if mnode:
                nt.links.new(mnode.outputs[mat["_orig_metal_sock"]], bsdf.inputs["Metallic"])
        if "Specular IOR Level" in bsdf.inputs:
            if "_orig_spec_from" in mat and not bsdf.inputs["Specular IOR Level"].is_linked:
                snode = nt.nodes.get(mat["_orig_spec_from"])
                if snode:
                    nt.links.new(snode.outputs[mat["_orig_spec_sock"]], bsdf.inputs["Specular IOR Level"])
            elif not bsdf.inputs["Specular IOR Level"].is_linked:
                bsdf.inputs["Specular IOR Level"].default_value = 0.5
        val_eye = nt.nodes.get("eye_emit_mult")
        if val_eye and "_orig_eye_emit" in mat:
            val_eye.outputs[0].default_value = float(mat["_orig_eye_emit"])


def main():
    t0 = time.time()
    sc, rig, body, pivot, cam, sun, fill, bg, k_px_1x = setup_scene()

    # Canvas boxes at 1x (rendered natively at 4x) at Round 3 scale k = 31.1:
    # Standard review box (stills / turnaround / idle / walk): 52 x 44 @ 1x (anchor 26, 31)
    W1_STD, H1_STD, AX1_STD, AY1_STD = 52, 44, 26, 31
    # Attack review box (body + high mortar blob arc): 64 x 64 @ 1x (anchor 32, 48)
    W1_ATK, H1_ATK, AX1_ATK, AY1_ATK = 64, 64, 32, 48
    # Game sprite sheet box (30 headings x 20 rows, with baked shadow): 64 x 56 @ 1x (anchor 28, 37)
    W1_GAME, H1_GAME, AX1_GAME, AY1_GAME = 64, 56, 28, 37
    # Standalone magma blob spin box: 16 x 16 @ 1x (64 x 64 @ 4x), centered (8, 8)
    BW1, BH1, BAX1, BAY1 = 16, 16, 8, 8

    meta = dict(
        front_left_col=FRONT_LEFT_COL,
        k_px_per_unit_1x=round(k_px_1x, 4),
        std_box_1x=[W1_STD, H1_STD, AX1_STD, AY1_STD],
        atk_box_1x=[W1_ATK, H1_ATK, AX1_ATK, AY1_ATK],
        game_sheet_box_1x=[W1_GAME, H1_GAME, AX1_GAME, AY1_GAME],
        blob_box_1x=[BW1, BH1, BAX1, BAY1],
        fps=int(sc.render.fps),
        action_frames=dict(
            idle=int(rig["g_idle_frames"]),
            walk=int(rig["g_walk_frames"]),
            attack=int(rig["g_attack_frames"]),
        ),
        blob_frames=8,
        samples=SAMPLES,
    )
    with open(os.path.join(WORK, "render_layout.json"), "w") as f:
        json.dump(meta, f, indent=2)

    # 1. Modern still (col=4, g_idle frame 0, blob hidden)
    set_blob_visibility(False)
    switch_action(sc, rig, body, "g_idle")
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
        if not PREVIEW:
            for old in os.listdir(out_dir):
                if old.endswith(".png"):
                    os.remove(os.path.join(out_dir, old))
        set_blob_visibility(show_blob)
        switch_action(sc, rig, body, act_name)
        set_camera_box(sc, cam, *box, k_px_1x, scale=4)
        if PREVIEW:
            if folder == "attack":
                frame_list = [0, 6, 12, 13, 14, 15, 16, 17, 19, 21, 24, 30]
            elif folder == "walk":
                frame_list = [0, 3, 6, 9, 12, 15, 18, 21]
            else:
                frame_list = [0, 8, 12, 20, 30, 34, 40]
        else:
            frame_list = list(range(n_frames))
        t_a = time.time()
        for f in frame_list:
            sc.frame_set(f)
            sc.render.filepath = os.path.join(out_dir, f"f{f:04d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"RENDERED {folder} ({len(frame_list)} frames, {SAMPLES} spp) in {time.time() - t_a:.1f}s")

    print(f"ALL RENDERS DONE in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
