"""
render_pieces.py — Render Variant A Krampus ice spikes as standalone game VFX pieces.

Run via GPU lock wrapper (Blender 5.2+ headless with Cycles CUDA):
    art-samples/krampus-spikes-3d/scripts/run_render.sh \
        art-samples/krampus-spikes-3d/scripts/render_pieces.py -- --groups all

Outputs:
    out/pieces/rgba/<name>_<frame>.png
    out/pieces/black/<name>_<frame>.png
    out/pieces/manifest.json
"""

import argparse
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# ======================================================================================
# CONSTANTS & CAMERA BASIS (MATCHING VARIANT A)
# ======================================================================================
EL_DEG = 23.0
BEARING_DEG = 45.0
RENDER_PX_PER_GAME_PX = 4
GAME_PX_PER_BU = 52.0
PX_PER_BU = GAME_PX_PER_BU * RENDER_PX_PER_GAME_PX  # 208.0 render px / BU


def bear(b_deg, d=1.0, z=0.0):
    r = math.radians(b_deg)
    return Vector((d * math.sin(r), d * math.cos(r), z))


# Ground-plane screen-aligned directions matching render_spikes.py
V_RIGHT = bear(315.0).normalized()   # (-0.7071, +0.7071, 0) -> screen right
V_LEFT = -V_RIGHT                    # (+0.7071, -0.7071, 0) -> screen left
V_AWAY = bear(225.0).normalized()    # (-0.7071, -0.7071, 0) -> screen up / away
V_TOWARD = -V_AWAY                   # (+0.7071, +0.7071, 0) -> screen down / toward camera
V_UP = Vector((0.0, 0.0, 1.0))

# Standard camera view vector (from origin toward camera)
_EL_RAD = math.radians(EL_DEG)
CAM_VIEW_STD = bear(BEARING_DEG, math.cos(_EL_RAD), math.sin(_EL_RAD)).normalized()


# ======================================================================================
# SCENE / CYCLES CUDA / COMPOSITOR SETUP
# ======================================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles_cuda(samples=24):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'GPU'

    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'CUDA'
    prefs.get_devices()
    cuda_found = False
    for d in prefs.devices:
        if d.type == 'CUDA':
            d.use = True
            cuda_found = True
        else:
            d.use = False
    if not cuda_found:
        raise RuntimeError("No CUDA GPU device found! Refusing to fall back to CPU.")

    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.025
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 4
    sc.cycles.transparent_max_bounces = 32
    sc.cycles.volume_bounces = 0
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False

    sc.render.resolution_percentage = 100
    sc.render.pixel_aspect_x = 1.0
    sc.render.pixel_aspect_y = 1.0
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_depth = '8'
    sc.render.image_settings.compression = 15

    # Standard view transform keeps electric cyan-blue vivid while high emission flares white-hot
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = -0.14

    world = bpy.data.worlds.new("World")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.0, 0.0, 0.0, 1.0)
        bg.inputs[1].default_value = 0.0


def setup_camera_and_lights():
    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new("Cam")
    cam_d.type = 'ORTHO'
    cam_d.sensor_fit = 'HORIZONTAL'  # ortho_scale == exact horizontal BU width!
    cam_d.clip_start = 0.1
    cam_d.clip_end = 80.0
    cam = bpy.data.objects.new("Cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    # Main cool sun light (same bearing/elevation as Variant A, slightly punchier for facet contrast)
    sun_d = bpy.data.lights.new("Sun", 'SUN')
    sun_d.energy = 2.4
    sun_d.color = (0.94, 0.98, 1.0)
    sun_d.angle = math.radians(8.0)
    sun = bpy.data.objects.new("Sun", sun_d)
    sc.collection.objects.link(sun)
    frm = bear(112.0, math.cos(math.radians(46.0)), math.sin(math.radians(46.0)))
    sun.rotation_euler = (-frm).to_track_quat('-Z', 'Y').to_euler()

    # Cool rim sun from back-right so beveled facets catch sparkling glints
    rim_d = bpy.data.lights.new("RimSun", 'SUN')
    rim_d.energy = 1.8
    rim_d.color = (0.58, 0.88, 1.0)
    rim_d.angle = math.radians(12.0)
    rim = bpy.data.objects.new("RimSun", rim_d)
    sc.collection.objects.link(rim)
    frm2 = bear(290.0, math.cos(math.radians(32.0)), math.sin(math.radians(32.0)))
    rim.rotation_euler = (-frm2).to_track_quat('-Z', 'Y').to_euler()

    return cam


def set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=128, res_y=128):
    sc = bpy.context.scene
    sc.render.resolution_x = int(res_x)
    sc.render.resolution_y = int(res_y)
    cam.data.ortho_scale = float(res_x) / PX_PER_BU

    if view_mode == 'top':
        cam.location = target + Vector((0.0, 0.0, 24.0))
        cam.rotation_euler = Euler((0.0, 0.0, 0.0), 'XYZ')
    else:
        cam.location = target + CAM_VIEW_STD * 24.0
        cam.rotation_euler = (-CAM_VIEW_STD).to_track_quat('-Z', 'Y').to_euler()

    bpy.context.view_layer.update()


def get_camera_axes(view_mode='std'):
    if view_mode == 'top':
        return Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0))
    rot = (-CAM_VIEW_STD).to_track_quat('-Z', 'Y').to_matrix()
    return (rot @ Vector((1.0, 0.0, 0.0))).normalized(), (rot @ Vector((0.0, 1.0, 0.0))).normalized()


def setup_compositor(copy_mode='rgba', glare_preset='std', res_x=128, res_y=128):
    """
    Configure compositor for either:
      - 'rgba': clean transparent PNG, NO glare
      - 'black': composited on pure black + Bloom + Fog Glow + smooth border fade to black
    """
    sc = bpy.context.scene
    if sc.compositing_node_group is not None:
        old = sc.compositing_node_group
        sc.compositing_node_group = None
        if old.users == 0:
            bpy.data.node_groups.remove(old)

    nt = bpy.data.node_groups.new('Comp', 'CompositorNodeTree')
    sc.compositing_node_group = nt
    nt.interface.new_socket(name='Image', in_out='OUTPUT', socket_type='NodeSocketColor')

    rl = nt.nodes.new('CompositorNodeRLayers')
    out = nt.nodes.new('NodeGroupOutput')

    if copy_mode == 'rgba':
        sc.render.image_settings.color_mode = 'RGBA'
        nt.links.new(rl.outputs['Image'], out.inputs['Image'])
        return

    # Black additive copy: AlphaOver onto pure black -> Bloom + Fog Glow -> pixel-safe edge fade mask
    sc.render.image_settings.color_mode = 'RGB'
    ao = nt.nodes.new('CompositorNodeAlphaOver')
    ao.inputs['Background'].default_value = (0.0, 0.0, 0.0, 1.0)
    ao.inputs['Factor'].default_value = 1.0
    nt.links.new(rl.outputs['Image'], ao.inputs['Foreground'])

    if glare_preset == 'small':
        b_thresh, b_str, b_size = 0.90, 0.62, 0.34
        f_thresh, f_str, f_size = 1.50, 0.45, 0.42
    elif glare_preset == 'halo':
        b_thresh, b_str, b_size = 0.40, 0.90, 0.58
        f_thresh, f_str, f_size = 0.80, 0.75, 0.68
    else:  # 'std' (charge, etc.)
        b_thresh, b_str, b_size = 0.90, 0.75, 0.54
        f_thresh, f_str, f_size = 1.50, 0.58, 0.66

    g1 = nt.nodes.new('CompositorNodeGlare')
    g1.inputs['Type'].default_value = 'Bloom'
    g1.inputs['Quality'].default_value = 'High'
    g1.inputs['Threshold'].default_value = b_thresh
    g1.inputs['Smoothness'].default_value = 0.25
    g1.inputs['Strength'].default_value = b_str
    g1.inputs['Size'].default_value = b_size
    g1.inputs['Tint'].default_value = (0.18, 0.78, 1.0, 1.0)

    g2 = nt.nodes.new('CompositorNodeGlare')
    g2.inputs['Type'].default_value = 'Fog Glow'
    g2.inputs['Quality'].default_value = 'High'
    g2.inputs['Threshold'].default_value = f_thresh
    g2.inputs['Smoothness'].default_value = 0.30
    g2.inputs['Strength'].default_value = f_str
    g2.inputs['Size'].default_value = f_size
    g2.inputs['Tint'].default_value = (0.08, 0.62, 1.0, 1.0)

    nt.links.new(ao.outputs['Image'], g1.inputs['Image'])
    nt.links.new(g1.outputs['Image'], g2.inputs['Image'])

    # BoxMask Size is normalized by res_x in BOTH X and Y in Blender's compositor!
    min_dim = float(min(res_x, res_y))
    margin_in = max(3.5, min_dim * 0.14)
    margin_out = max(2.5, min(4.0, min_dim * 0.12))
    in_w = max(0.05, (res_x - 2.0 * margin_in) / float(res_x))
    in_h = max(0.05, (res_y - 2.0 * margin_in) / float(res_x))
    out_w = max(0.05, (res_x - 2.0 * margin_out) / float(res_x))
    out_h = max(0.05, (res_y - 2.0 * margin_out) / float(res_x))
    blur_px = max(1.5, margin_in * 0.42)

    bm = nt.nodes.new('CompositorNodeBoxMask')
    bm.inputs['Position'].default_value = (0.5, 0.5)
    bm.inputs['Size'].default_value = (in_w, in_h)
    bm.inputs['Rotation'].default_value = 0.0

    blur = nt.nodes.new('CompositorNodeBlur')
    blur.inputs['Type'].default_value = 'Gaussian'
    blur.inputs['Size'].default_value = (blur_px, blur_px)
    blur.inputs['Extend Bounds'].default_value = False
    nt.links.new(bm.outputs['Mask'], blur.inputs['Image'])

    bm_outer = nt.nodes.new('CompositorNodeBoxMask')
    bm_outer.inputs['Position'].default_value = (0.5, 0.5)
    bm_outer.inputs['Size'].default_value = (out_w, out_h)
    bm_outer.inputs['Rotation'].default_value = 0.0

    mul_mask = nt.nodes.new('ShaderNodeMath')
    mul_mask.operation = 'MULTIPLY'
    nt.links.new(blur.outputs['Image'], mul_mask.inputs[0])
    nt.links.new(bm_outer.outputs['Mask'], mul_mask.inputs[1])

    mix_blk = nt.nodes.new('ShaderNodeMix')
    mix_blk.data_type = 'RGBA'
    mix_blk.inputs['A'].default_value = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(mul_mask.outputs['Value'], mix_blk.inputs['Factor'])
    nt.links.new(g2.outputs['Image'], mix_blk.inputs['B'])
    nt.links.new(mix_blk.outputs['Result'], out.inputs['Image'])


def set_only_visible(active_objs):
    active_set = set(active_objs)
    for obj in bpy.context.scene.objects:
        if obj.type in ('CAMERA', 'LIGHT'):
            continue
        vis = obj in active_set
        obj.hide_render = not vis
        obj.hide_viewport = not vis


def compute_tight_frame(objs, view_mode='std', pad_px=10, center_pivot=False, fixed_size=None):
    """
    Compute tight orthographic framing around `objs` relative to world origin (0,0,0).
    Returns (res_x, res_y, cam_target, pivot_px_x, pivot_px_y).
    """
    cam_r, cam_u = get_camera_axes(view_mode)
    if fixed_size is not None:
        w, h = fixed_size
        return w, h, Vector((0.0, 0.0, 0.0)), w // 2, h // 2

    xs, ys = [], []
    bpy.context.view_layer.update()
    for obj in objs:
        mw = obj.matrix_world
        for v in obj.data.vertices:
            pw = mw @ v.co
            xs.append(pw.dot(cam_r) * PX_PER_BU)
            ys.append(pw.dot(cam_u) * PX_PER_BU)

    if not xs:
        return 64, 64, Vector((0.0, 0.0, 0.0)), 32, 32

    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)

    if center_pivot:
        half_x = max(abs(x_min), abs(x_max)) + pad_px
        half_y = max(abs(y_min), abs(y_max)) + pad_px
        w = int(math.ceil((2.0 * half_x) / 4.0) * 4)
        h = int(math.ceil((2.0 * half_y) / 4.0) * 4)
        w = max(16, w)
        h = max(16, h)
        return w, h, Vector((0.0, 0.0, 0.0)), w // 2, h // 2

    w = int(math.ceil((x_max - x_min + 2.0 * pad_px) / 4.0) * 4)
    h = int(math.ceil((y_max - y_min + 2.0 * pad_px) / 4.0) * 4)
    w = max(16, w)
    h = max(16, h)

    cx_px = 0.5 * (x_min + x_max)
    cy_px = 0.5 * (y_min + y_max)
    cam_target = cam_r * (cx_px / PX_PER_BU) + cam_u * (cy_px / PX_PER_BU)

    px = int(round(w * 0.5 - cx_px))
    py = int(round(h * 0.5 + cy_px))
    return w, h, cam_target, px, py


# ======================================================================================
# MATERIALS (VARIANT A LOOK, PUSHED FOR WHITE-HOT READABILITY OVER MID-BROWN GROUND)
# ======================================================================================
def make_ice_crystal_material():
    """
    Variant A faceted crystal shader tuned for standalone RGBA readability over mid-brown ground:
    - Uses UV.y (0 at ground base -> 1 at spike tip) so both upright and 45-deg fan spikes
      get crisp white-hot tips and clean top-down melt dissolve toward the base pivot.
    - Object.color:
        R = cut threshold directly (1.25 = whole, 0.65 = ~35% gone, 0.50 = ~50% gone,
            0.35 = ~65% gone, 0.18 = ~85% gone, 0.14 = ~90% gone)
        G = melt_active flag (0.0 = whole, 1.0 = melting rim active)
        B = noise seed offset (0..10)
    """
    mat = bpy.data.materials.new("MatIceCrystalPiece")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep_uv = nt.nodes.new('ShaderNodeSeparateXYZ')
    geom = nt.nodes.new('ShaderNodeNewGeometry')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.36

    L(uv.outputs['UV'], sep_uv.inputs['Vector'])
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    # Facet directional contrast (flat normals dotted with upper-left key light)
    dot_n = nt.nodes.new('ShaderNodeVectorMath')
    dot_n.operation = 'DOT_PRODUCT'
    dot_n.inputs[1].default_value = (-0.42, 0.52, 0.74)
    L(geom.outputs['Normal'], dot_n.inputs[0])

    facet_map = nt.nodes.new('ShaderNodeMapRange')
    facet_map.clamp = True
    facet_map.inputs['From Min'].default_value = -0.65
    facet_map.inputs['From Max'].default_value = 0.88
    facet_map.inputs['To Min'].default_value = 0.0
    facet_map.inputs['To Max'].default_value = 1.0
    L(dot_n.outputs['Value'], facet_map.inputs['Value'])

    # Internal crystal fracture vein noise
    noise_vein = nt.nodes.new('ShaderNodeTexNoise')
    noise_vein.inputs['Scale'].default_value = 5.5
    noise_vein.inputs['Detail'].default_value = 4.0
    noise_vein.inputs['Roughness'].default_value = 0.55
    L(tc.outputs['Object'], noise_vein.inputs['Vector'])

    # Combine shaft height UV.y (52%) + facet lighting (48%) for rich cobalt -> electric cyan -> white-cyan
    z_w = nt.nodes.new('ShaderNodeMath')
    z_w.operation = 'MULTIPLY'
    z_w.inputs[1].default_value = 0.52
    L(sep_uv.outputs['Y'], z_w.inputs[0])

    f_w = nt.nodes.new('ShaderNodeMath')
    f_w.operation = 'MULTIPLY'
    f_w.inputs[1].default_value = 0.48
    L(facet_map.outputs['Result'], f_w.inputs[0])

    grad_fac = nt.nodes.new('ShaderNodeMath')
    grad_fac.operation = 'ADD'
    L(z_w.outputs['Value'], grad_fac.inputs[0])
    L(f_w.outputs['Value'], grad_fac.inputs[1])

    col_ramp = nt.nodes.new('ShaderNodeValToRGB')
    cr = col_ramp.color_ramp
    cr.elements[0].position = 0.06
    cr.elements[0].color = (0.008, 0.16, 0.76, 1.0)    # rich glacial sapphire shadow facet
    e1 = cr.elements.new(0.42)
    e1.color = (0.025, 0.46, 0.98, 1.0)               # vibrant ice azure
    e2 = cr.elements.new(0.76)
    e2.color = (0.14, 0.80, 1.0, 1.0)                 # electric glacier cyan
    cr.elements[-1].position = 0.96
    cr.elements[-1].color = (0.86, 0.98, 1.0, 1.0)    # near-white icy peak
    L(grad_fac.outputs['Value'], col_ramp.inputs['Fac'])

    # Grazing Fresnel edge flare (crisp white-hot crystal edges without washing out flat facets!)
    fres_pow = nt.nodes.new('ShaderNodeMath')
    fres_pow.operation = 'POWER'
    fres_pow.inputs[1].default_value = 2.65
    L(lw.outputs['Facing'], fres_pow.inputs[0])

    # White-hot tip glow (top ~20-25% flares crisp white-hot while mid-body keeps blue-cyan facets!)
    tip_pow = nt.nodes.new('ShaderNodeMath')
    tip_pow.operation = 'POWER'
    tip_pow.inputs[1].default_value = 3.6
    L(sep_uv.outputs['Y'], tip_pow.inputs[0])

    hi_add = nt.nodes.new('ShaderNodeMath')
    hi_add.operation = 'ADD'
    hi_add.use_clamp = True
    L(fres_pow.outputs['Value'], hi_add.inputs[0])
    L(tip_pow.outputs['Value'], hi_add.inputs[1])

    edge_col_mix = nt.nodes.new('ShaderNodeMix')
    edge_col_mix.data_type = 'RGBA'
    edge_col_mix.inputs['B'].default_value = (0.94, 0.995, 1.0, 1.0)
    L(hi_add.outputs['Value'], edge_col_mix.inputs['Factor'])
    L(col_ramp.outputs['Color'], edge_col_mix.inputs['A'])

    # Balanced emission: rich 3D faceted sapphire-cyan bodies + white-hot tips & edges over mid-brown!
    # em = 0.36 + 0.72*facet + 0.36*vein + 2.8*fres_pow + 3.6*tip_pow
    f_em = nt.nodes.new('ShaderNodeMath')
    f_em.operation = 'MULTIPLY'
    f_em.inputs[1].default_value = 0.72
    L(facet_map.outputs['Result'], f_em.inputs[0])

    v_em = nt.nodes.new('ShaderNodeMath')
    v_em.operation = 'MULTIPLY'
    v_em.inputs[1].default_value = 0.36
    L(noise_vein.outputs['Fac'], v_em.inputs[0])

    fr_em = nt.nodes.new('ShaderNodeMath')
    fr_em.operation = 'MULTIPLY'
    fr_em.inputs[1].default_value = 2.8
    L(fres_pow.outputs['Value'], fr_em.inputs[0])

    tp_em = nt.nodes.new('ShaderNodeMath')
    tp_em.operation = 'MULTIPLY'
    tp_em.inputs[1].default_value = 3.6
    L(tip_pow.outputs['Value'], tp_em.inputs[0])

    s1 = nt.nodes.new('ShaderNodeMath')
    s1.operation = 'ADD'
    s1.inputs[0].default_value = 0.36
    L(f_em.outputs['Value'], s1.inputs[1])

    s2 = nt.nodes.new('ShaderNodeMath')
    s2.operation = 'ADD'
    L(s1.outputs['Value'], s2.inputs[0])
    L(v_em.outputs['Value'], s2.inputs[1])

    s3 = nt.nodes.new('ShaderNodeMath')
    s3.operation = 'ADD'
    L(s2.outputs['Value'], s3.inputs[0])
    L(fr_em.outputs['Value'], s3.inputs[1])

    em_base = nt.nodes.new('ShaderNodeMath')
    em_base.operation = 'ADD'
    L(s3.outputs['Value'], em_base.inputs[0])
    L(tp_em.outputs['Value'], em_base.inputs[1])

    # ---- Top-Down Melt Dissolve (dissolve_thresh in R, active flag in G, seed offset in B) ----
    # Uses MeltUV.y (1.0 at jagged eroded tooth tips, 0.90 at valley edges, <=0.0 on untouched body)
    # so the dissolving rim stays razor-thin, slightly translucent, and organically eroded while
    # the faceted crystal body below stays 100% identical to Frame 0.
    uv.uv_map = "UVMap"
    uv_melt = nt.nodes.new('ShaderNodeUVMap')
    uv_melt.uv_map = "MeltUV"
    sep_muv = nt.nodes.new('ShaderNodeSeparateXYZ')
    L(uv_melt.outputs['UV'], sep_muv.inputs['Vector'])

    seed_y = nt.nodes.new('ShaderNodeMath')
    seed_y.operation = 'MULTIPLY'
    seed_y.inputs[1].default_value = 1.37
    L(sep_col.outputs['Blue'], seed_y.inputs[0])

    seed_z = nt.nodes.new('ShaderNodeMath')
    seed_z.operation = 'MULTIPLY'
    seed_z.inputs[1].default_value = 0.73
    L(sep_col.outputs['Blue'], seed_z.inputs[0])

    seed_vec = nt.nodes.new('ShaderNodeCombineXYZ')
    L(sep_col.outputs['Blue'], seed_vec.inputs['X'])
    L(seed_y.outputs['Value'], seed_vec.inputs['Y'])
    L(seed_z.outputs['Value'], seed_vec.inputs['Z'])

    melt_coord = nt.nodes.new('ShaderNodeVectorMath')
    melt_coord.operation = 'ADD'
    L(tc.outputs['Object'], melt_coord.inputs[0])
    L(seed_vec.outputs['Vector'], melt_coord.inputs[1])

    noise_melt = nt.nodes.new('ShaderNodeTexNoise')
    noise_melt.inputs['Scale'].default_value = 9.0
    noise_melt.inputs['Detail'].default_value = 5.0
    noise_melt.inputs['Roughness'].default_value = 0.60
    L(melt_coord.outputs['Vector'], noise_melt.inputs['Vector'])

    n_sub = nt.nodes.new('ShaderNodeMath')
    n_sub.operation = 'SUBTRACT'
    n_sub.inputs[1].default_value = 0.5
    L(noise_melt.outputs['Fac'], n_sub.inputs[0])

    # Only apply fine edge-dissolve noise near the jagged crown (MeltUV.y > 0.15)
    muv_guard = nt.nodes.new('ShaderNodeMapRange')
    muv_guard.clamp = True
    muv_guard.inputs['From Min'].default_value = 0.15
    muv_guard.inputs['From Max'].default_value = 0.70
    muv_guard.inputs['To Min'].default_value = 0.0
    muv_guard.inputs['To Max'].default_value = 0.68
    L(sep_muv.outputs['Y'], muv_guard.inputs['Value'])

    n_amp = nt.nodes.new('ShaderNodeMath')
    n_amp.operation = 'MULTIPLY'
    L(n_sub.outputs['Value'], n_amp.inputs[0])
    L(muv_guard.outputs['Result'], n_amp.inputs[1])

    m_eff = nt.nodes.new('ShaderNodeMath')
    m_eff.operation = 'ADD'
    L(sep_muv.outputs['Y'], m_eff.inputs[0])
    L(n_amp.outputs['Value'], m_eff.inputs[1])

    # R = dissolve threshold (~2.0 for whole Frame 0, ~0.92 for melt frames)
    diff = nt.nodes.new('ShaderNodeMath')
    diff.operation = 'SUBTRACT'
    L(sep_col.outputs['Red'], diff.inputs[0])
    L(m_eff.outputs['Value'], diff.inputs[1])

    # Thin translucent dissolve edge: 0 at eroded boundary -> 1.0 solid body just below
    alpha_raw = nt.nodes.new('ShaderNodeMapRange')
    alpha_raw.interpolation_type = 'SMOOTHSTEP'
    alpha_raw.clamp = True
    alpha_raw.inputs['From Min'].default_value = 0.0
    alpha_raw.inputs['From Max'].default_value = 0.28
    alpha_raw.inputs['To Min'].default_value = 0.0
    alpha_raw.inputs['To Max'].default_value = 1.0
    L(diff.outputs['Value'], alpha_raw.inputs['Value'])

    # On melt frames, make interior backfaces transparent ONLY inside the upper dissolving rim
    # zone (MeltUV.y > 0.20) so the translucent rim stays genuinely semi-transparent without
    # ever punching brown background pinholes through the solid lower crystal body!
    bf_zone = nt.nodes.new('ShaderNodeMapRange')
    bf_zone.clamp = True
    bf_zone.inputs['From Min'].default_value = 0.20
    bf_zone.inputs['From Max'].default_value = 0.55
    bf_zone.inputs['To Min'].default_value = 0.0
    bf_zone.inputs['To Max'].default_value = 1.0
    L(sep_muv.outputs['Y'], bf_zone.inputs['Value'])

    bf_melt0 = nt.nodes.new('ShaderNodeMath')
    bf_melt0.operation = 'MULTIPLY'
    L(geom.outputs['Backfacing'], bf_melt0.inputs[0])
    L(sep_col.outputs['Green'], bf_melt0.inputs[1])

    bf_melt = nt.nodes.new('ShaderNodeMath')
    bf_melt.operation = 'MULTIPLY'
    L(bf_melt0.outputs['Value'], bf_melt.inputs[0])
    L(bf_zone.outputs['Result'], bf_melt.inputs[1])

    front_mask = nt.nodes.new('ShaderNodeMath')
    front_mask.operation = 'SUBTRACT'
    front_mask.inputs[0].default_value = 1.0
    L(bf_melt.outputs['Value'], front_mask.inputs[1])

    # When melt_active == 0 (Frame 0), force alpha_remain = 1.0 unconditionally
    not_melt = nt.nodes.new('ShaderNodeMath')
    not_melt.operation = 'SUBTRACT'
    not_melt.inputs[0].default_value = 1.0
    L(sep_col.outputs['Green'], not_melt.inputs[1])

    alpha_masked = nt.nodes.new('ShaderNodeMath')
    alpha_masked.operation = 'MULTIPLY'
    L(alpha_raw.outputs['Result'], alpha_masked.inputs[0])
    L(front_mask.outputs['Value'], alpha_masked.inputs[1])

    alpha_remain = nt.nodes.new('ShaderNodeMath')
    alpha_remain.operation = 'MAXIMUM'
    L(alpha_masked.outputs['Value'], alpha_remain.inputs[0])
    L(not_melt.outputs['Value'], alpha_remain.inputs[1])

    transp_fac = nt.nodes.new('ShaderNodeMath')
    transp_fac.operation = 'SUBTRACT'
    transp_fac.inputs[0].default_value = 1.0
    L(alpha_remain.outputs['Value'], transp_fac.inputs[1])

    # Thin glowing rim concentrated sharply right along the dissolving edge (NOT a thick white cap!)
    # Slightly wider than alpha fade-out so the luminous frost rim reads clearly over mid-brown ground.
    rim_map = nt.nodes.new('ShaderNodeMapRange')
    rim_map.clamp = True
    rim_map.inputs['From Min'].default_value = 0.0
    rim_map.inputs['From Max'].default_value = 0.44
    rim_map.inputs['To Min'].default_value = 1.0
    rim_map.inputs['To Max'].default_value = 0.0
    L(diff.outputs['Value'], rim_map.inputs['Value'])

    rim_pow = nt.nodes.new('ShaderNodeMath')
    rim_pow.operation = 'POWER'
    rim_pow.inputs[1].default_value = 1.45
    L(rim_map.outputs['Result'], rim_pow.inputs[0])

    melt_rim = nt.nodes.new('ShaderNodeMath')
    melt_rim.operation = 'MULTIPLY'
    L(rim_pow.outputs['Value'], melt_rim.inputs[0])
    L(sep_col.outputs['Green'], melt_rim.inputs[1])

    melt_rim_em = nt.nodes.new('ShaderNodeMath')
    melt_rim_em.operation = 'MULTIPLY'
    melt_rim_em.inputs[1].default_value = 4.0
    L(melt_rim.outputs['Value'], melt_rim_em.inputs[0])

    em_total = nt.nodes.new('ShaderNodeMath')
    em_total.operation = 'ADD'
    L(em_base.outputs['Value'], em_total.inputs[0])
    L(melt_rim_em.outputs['Value'], em_total.inputs[1])

    em_col_final = nt.nodes.new('ShaderNodeMix')
    em_col_final.data_type = 'RGBA'
    em_col_final.inputs['B'].default_value = (0.84, 0.98, 1.0, 1.0)
    L(melt_rim.outputs['Value'], em_col_final.inputs['Factor'])
    L(edge_col_mix.outputs['Result'], em_col_final.inputs['A'])

    # Opaque glossy crystalline surface + emission (clean solid alpha over mid-brown yard!)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = 0.07
    bsdf.inputs['IOR'].default_value = 1.31
    bsdf.inputs['Specular IOR Level'].default_value = 0.95
    bsdf.inputs['Coat Weight'].default_value = 0.90
    bsdf.inputs['Coat Roughness'].default_value = 0.03
    L(col_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    emission = nt.nodes.new('ShaderNodeEmission')
    L(em_col_final.outputs['Result'], emission.inputs['Color'])
    L(em_total.outputs['Value'], emission.inputs['Strength'])

    add_em = nt.nodes.new('ShaderNodeAddShader')
    L(bsdf.outputs['BSDF'], add_em.inputs[0])
    L(emission.outputs['Emission'], add_em.inputs[1])

    transp_gone = nt.nodes.new('ShaderNodeBsdfTransparent')
    transp_gone.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)

    mix_melt = nt.nodes.new('ShaderNodeMixShader')
    L(transp_fac.outputs['Value'], mix_melt.inputs['Fac'])
    L(add_em.outputs['Shader'], mix_melt.inputs[1])
    L(transp_gone.outputs['BSDF'], mix_melt.inputs[2])

    L(mix_melt.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_crack_material():
    """
    Glowing cyan lines inside dark fissures, transparent elsewhere.
    UV.x = distance along branch (0..1), UV.y = across ribbon width (0..1, center at 0.5).
    Object.color.R = reveal progress (0..1).
    """
    mat = bpy.data.materials.new("MatFloorCrackPiece")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    uv = nt.nodes.new('ShaderNodeUVMap')
    sep_uv = nt.nodes.new('ShaderNodeSeparateXYZ')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')

    L(uv.outputs['UV'], sep_uv.inputs['Vector'])
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    # Reveal mask: UV.x <= R
    vis = nt.nodes.new('ShaderNodeMath')
    vis.operation = 'LESS_THAN'
    L(sep_uv.outputs['X'], vis.inputs[0])
    L(sep_col.outputs['Red'], vis.inputs[1])

    # Cross-ribbon distance from center: d = abs(UV.y - 0.5) * 2.0  (0 at center, 1 at ribbon edge)
    sub_c = nt.nodes.new('ShaderNodeMath')
    sub_c.operation = 'SUBTRACT'
    sub_c.inputs[1].default_value = 0.5
    L(sep_uv.outputs['Y'], sub_c.inputs[0])

    abs_c = nt.nodes.new('ShaderNodeMath')
    abs_c.operation = 'ABSOLUTE'
    L(sub_c.outputs['Value'], abs_c.inputs[0])

    dist_edge = nt.nodes.new('ShaderNodeMath')
    dist_edge.operation = 'MULTIPLY'
    dist_edge.inputs[1].default_value = 2.0
    L(abs_c.outputs['Value'], dist_edge.inputs[0])

    # Outer fissure alpha: solid dark fissure up to d=0.82, soft AA falloff to 0 at d=1.0
    fissure_alpha = nt.nodes.new('ShaderNodeMapRange')
    fissure_alpha.clamp = True
    fissure_alpha.inputs['From Min'].default_value = 0.78
    fissure_alpha.inputs['From Max'].default_value = 1.00
    fissure_alpha.inputs['To Min'].default_value = 0.94
    fissure_alpha.inputs['To Max'].default_value = 0.0
    L(dist_edge.outputs['Value'], fissure_alpha.inputs['Value'])

    total_alpha = nt.nodes.new('ShaderNodeMath')
    total_alpha.operation = 'MULTIPLY'
    L(vis.outputs['Value'], total_alpha.inputs[0])
    L(fissure_alpha.outputs['Result'], total_alpha.inputs[1])

    # Inner glowing cyan core profile: bright hot core for d < 0.48, tapering into dark fissure wall
    core_fac = nt.nodes.new('ShaderNodeMapRange')
    core_fac.clamp = True
    core_fac.interpolation_type = 'SMOOTHSTEP'
    core_fac.inputs['From Min'].default_value = 0.16
    core_fac.inputs['From Max'].default_value = 0.58
    core_fac.inputs['To Min'].default_value = 1.0
    core_fac.inputs['To Max'].default_value = 0.0
    L(dist_edge.outputs['Value'], core_fac.inputs['Value'])

    # Color along branch: hot white-cyan near impact center -> electric cyan at branch tips
    col_branch = nt.nodes.new('ShaderNodeValToRGB')
    col_branch.color_ramp.elements[0].position = 0.0
    col_branch.color_ramp.elements[0].color = (0.72, 0.96, 1.0, 1.0)
    e_mid = col_branch.color_ramp.elements.new(0.45)
    e_mid.color = (0.16, 0.84, 1.0, 1.0)
    col_branch.color_ramp.elements[-1].position = 0.95
    col_branch.color_ramp.elements[-1].color = (0.04, 0.58, 1.0, 1.0)
    L(sep_uv.outputs['X'], col_branch.inputs['Fac'])

    # Strength along branch
    str_branch = nt.nodes.new('ShaderNodeMapRange')
    str_branch.clamp = True
    str_branch.inputs['From Min'].default_value = 0.0
    str_branch.inputs['From Max'].default_value = 1.0
    str_branch.inputs['To Min'].default_value = 5.5
    str_branch.inputs['To Max'].default_value = 2.6
    L(sep_uv.outputs['X'], str_branch.inputs['Value'])

    em_core = nt.nodes.new('ShaderNodeEmission')
    L(col_branch.outputs['Color'], em_core.inputs['Color'])
    L(str_branch.outputs['Result'], em_core.inputs['Strength'])

    # Dark fissure crack bed (deep icy charcoal-brown-indigo so it cuts sharply into mid-brown ground)
    dark_fissure = nt.nodes.new('ShaderNodeEmission')
    dark_fissure.inputs['Color'].default_value = (0.008, 0.018, 0.045, 1.0)
    dark_fissure.inputs['Strength'].default_value = 1.0

    mix_core = nt.nodes.new('ShaderNodeMixShader')
    L(core_fac.outputs['Result'], mix_core.inputs['Fac'])
    L(dark_fissure.outputs['Emission'], mix_core.inputs[1])
    L(em_core.outputs['Emission'], mix_core.inputs[2])

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix_vis = nt.nodes.new('ShaderNodeMixShader')
    L(total_alpha.outputs['Value'], mix_vis.inputs['Fac'])
    L(transp.outputs['BSDF'], mix_vis.inputs[1])
    L(mix_core.outputs['Shader'], mix_vis.inputs[2])

    L(mix_vis.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_chunk_material(kind='ice'):
    """Frosted debris chunks: 'ice' (pale glowing ice chunk) or 'ground' (dark broken ground bit with frost rim)."""
    mat = bpy.data.materials.new(f"MatChunk_{kind}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.40
    em = nt.nodes.new('ShaderNodeEmission')

    if kind == 'ice':
        bsdf.inputs['Base Color'].default_value = (0.28, 0.78, 1.0, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.16
        bsdf.inputs['Coat Weight'].default_value = 0.6
        em.inputs['Color'].default_value = (0.58, 0.92, 1.0, 1.0)
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = 2.6
        L(lw.outputs['Facing'], mul.inputs[0])
        add_b = nt.nodes.new('ShaderNodeMath')
        add_b.operation = 'ADD'
        add_b.inputs[1].default_value = 0.85
        L(mul.outputs['Value'], add_b.inputs[0])
        L(add_b.outputs['Value'], em.inputs['Strength'])
    else:
        # Dark broken earthy ground bit with a light icy frost rim
        bsdf.inputs['Base Color'].default_value = (0.09, 0.065, 0.045, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.65
        em.inputs['Color'].default_value = (0.22, 0.72, 1.0, 1.0)
        pw = nt.nodes.new('ShaderNodeMath')
        pw.operation = 'POWER'
        pw.inputs[1].default_value = 2.4
        L(lw.outputs['Facing'], pw.inputs[0])
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = 1.6
        L(pw.outputs['Value'], mul.inputs[0])
        L(mul.outputs['Value'], em.inputs['Strength'])

    add = nt.nodes.new('ShaderNodeAddShader')
    L(bsdf.outputs['BSDF'], add.inputs[0])
    L(em.outputs['Emission'], add.inputs[1])
    L(add.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_shard_material():
    """Bright faceted shatter shard sliver (reads white-cyan in rgba AND blooms nicely on black)."""
    mat = bpy.data.materials.new("MatShatterShardPiece")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    geom = nt.nodes.new('ShaderNodeNewGeometry')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.35

    dot_n = nt.nodes.new('ShaderNodeVectorMath')
    dot_n.operation = 'DOT_PRODUCT'
    dot_n.inputs[1].default_value = (-0.42, 0.52, 0.74)
    L(geom.outputs['Normal'], dot_n.inputs[0])

    fmap = nt.nodes.new('ShaderNodeMapRange')
    fmap.clamp = True
    fmap.inputs['From Min'].default_value = -0.6
    fmap.inputs['From Max'].default_value = 0.9
    fmap.inputs['To Min'].default_value = 0.0
    fmap.inputs['To Max'].default_value = 1.0
    L(dot_n.outputs['Value'], fmap.inputs['Value'])

    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.05
    ramp.color_ramp.elements[0].color = (0.06, 0.56, 1.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (0.85, 0.98, 1.0, 1.0)
    L(fmap.outputs['Result'], ramp.inputs['Fac'])

    mix_col = nt.nodes.new('ShaderNodeMix')
    mix_col.data_type = 'RGBA'
    mix_col.inputs['B'].default_value = (0.96, 0.995, 1.0, 1.0)
    L(lw.outputs['Facing'], mix_col.inputs['Factor'])
    L(ramp.outputs['Color'], mix_col.inputs['A'])

    em = nt.nodes.new('ShaderNodeEmission')
    L(mix_col.outputs['Result'], em.inputs['Color'])
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = 2.6
    L(lw.outputs['Facing'], mul.inputs[0])
    add = nt.nodes.new('ShaderNodeMath')
    add.operation = 'ADD'
    add.inputs[1].default_value = 1.65
    L(mul.outputs['Value'], add.inputs[0])
    L(add.outputs['Value'], em.inputs['Strength'])

    L(em.outputs['Emission'], out.inputs['Surface'])
    return mat


def make_emissive_fx_material(name, color_rgba, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = color_rgba
    em.inputs['Strength'].default_value = strength

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(sep_col.outputs['Red'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_charge_halo_material():
    mat = bpy.data.materials.new("MatChargeHaloPiece")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.5
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    inv = nt.nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    L(lw.outputs['Facing'], inv.inputs[1])

    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 3.4
    L(inv.outputs['Value'], pw.inputs[0])

    alpha = nt.nodes.new('ShaderNodeMath')
    alpha.operation = 'MULTIPLY'
    L(pw.outputs['Value'], alpha.inputs[0])
    L(sep_col.outputs['Red'], alpha.inputs[1])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.10, 0.70, 1.0, 1.0)
    em.inputs['Strength'].default_value = 3.8

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(alpha.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_light_mist_material(seed_offset=0.0, peak_opacity=0.34):
    """
    LIGHT frost mist wisps: thin, mostly transparent, soft cyan-white wispy vapor.
    Designed for camera-aligned unit quad [-1, 1] x [-1, 1].
    """
    mat = bpy.data.materials.new(f"MatLightMist_{seed_offset:.1f}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')

    # Radial elliptical falloff to pure 0 well before quad border (r >= 0.86 -> 0)
    vlen = nt.nodes.new('ShaderNodeVectorMath')
    vlen.operation = 'LENGTH'
    L(tc.outputs['Object'], vlen.inputs[0])

    rad_map = nt.nodes.new('ShaderNodeMapRange')
    rad_map.interpolation_type = 'SMOOTHERSTEP'
    rad_map.clamp = True
    rad_map.inputs['From Min'].default_value = 0.08
    rad_map.inputs['From Max'].default_value = 0.84
    rad_map.inputs['To Min'].default_value = 1.0
    rad_map.inputs['To Max'].default_value = 0.0
    L(vlen.outputs['Value'], rad_map.inputs['Value'])

    # Stretched wispy curl noise (elongated horizontally)
    mapping = nt.nodes.new('ShaderNodeMapping')
    mapping.inputs['Location'].default_value = (seed_offset, seed_offset * 1.7, 0.0)
    mapping.inputs['Scale'].default_value = (1.15, 2.35, 1.0)
    L(tc.outputs['Object'], mapping.inputs['Vector'])

    noise1 = nt.nodes.new('ShaderNodeTexNoise')
    noise1.inputs['Scale'].default_value = 2.4
    noise1.inputs['Detail'].default_value = 5.0
    noise1.inputs['Roughness'].default_value = 0.58
    noise1.inputs['Distortion'].default_value = 0.85
    L(mapping.outputs['Vector'], noise1.inputs['Vector'])

    # High-threshold wispy band so most of the quad is transparent air with thin silky tendrils
    n_map = nt.nodes.new('ShaderNodeMapRange')
    n_map.interpolation_type = 'SMOOTHSTEP'
    n_map.clamp = True
    n_map.inputs['From Min'].default_value = 0.42
    n_map.inputs['From Max'].default_value = 0.84
    n_map.inputs['To Min'].default_value = 0.0
    n_map.inputs['To Max'].default_value = 1.0
    L(noise1.outputs['Fac'], n_map.inputs['Value'])

    m1 = nt.nodes.new('ShaderNodeMath')
    m1.operation = 'MULTIPLY'
    L(rad_map.outputs['Result'], m1.inputs[0])
    L(n_map.outputs['Result'], m1.inputs[1])

    m2 = nt.nodes.new('ShaderNodeMath')
    m2.operation = 'MULTIPLY'
    m2.inputs[1].default_value = peak_opacity
    L(m1.outputs['Value'], m2.inputs[0])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.66, 0.94, 1.0, 1.0)
    em.inputs['Strength'].default_value = 1.25

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(m2.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_glow_halo_material(name):
    """
    Soft cyan-white bloom halo gradient on unit quad [-1, 1] x [-1, 1]:
    Hot white-cyan core fading smoothly through electric cyan to pure black before r=0.84.
    """
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')

    vlen = nt.nodes.new('ShaderNodeVectorMath')
    vlen.operation = 'LENGTH'
    L(tc.outputs['Object'], vlen.inputs[0])

    # Smooth radial falloff: 1 at center -> 0 at r=0.80
    fall = nt.nodes.new('ShaderNodeMapRange')
    fall.interpolation_type = 'SMOOTHERSTEP'
    fall.clamp = True
    fall.inputs['From Min'].default_value = 0.0
    fall.inputs['From Max'].default_value = 0.78
    fall.inputs['To Min'].default_value = 1.0
    fall.inputs['To Max'].default_value = 0.0
    L(vlen.outputs['Value'], fall.inputs['Value'])

    # Power curve for rich bright hot center + wide soft cyan skirt
    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 2.1
    L(fall.outputs['Result'], pw.inputs[0])

    # Color ramp from outer deep electric cyan -> mid vibrant cyan -> bright white-cyan center
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    cr = ramp.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.02, 0.36, 0.95, 1.0)
    e1 = cr.elements.new(0.42)
    e1.color = (0.08, 0.72, 1.0, 1.0)
    cr.elements[-1].position = 0.92
    cr.elements[-1].color = (0.85, 0.98, 1.0, 1.0)
    L(pw.outputs['Value'], ramp.inputs['Fac'])

    strength = nt.nodes.new('ShaderNodeMath')
    strength.operation = 'MULTIPLY'
    strength.inputs[1].default_value = 2.4
    L(pw.outputs['Value'], strength.inputs[0])

    em = nt.nodes.new('ShaderNodeEmission')
    L(ramp.outputs['Color'], em.inputs['Color'])
    L(strength.outputs['Value'], em.inputs['Strength'])

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(pw.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


# ======================================================================================
# PROCEDURAL MESH BUILDERS (SEEDED, GROUND-SEATED AT Z=0, WITH UV.y = SHAFT HEIGHT)
# ======================================================================================
def _interp_orig_r_scale(t):
    """Exact piecewise-linear radius profile matching Frame 0 spike shafts."""
    pts = ((0.0, 0.88), (0.12, 1.0), (0.40, 0.78), (0.74, 0.35), (1.0, 0.0))
    if t <= 0.0:
        return pts[0][1]
    if t >= 1.0:
        return 0.0
    for (t0, r0), (t1, r1) in zip(pts[:-1], pts[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            return r0 + (r1 - r0) * u
    return 0.0


def build_seated_spike_mesh(
    name,
    rng,
    height=1.0,
    base_r=0.20,
    sides=5,
    kink=0.05,
    lean_dir=None,
    twist_amt=None,
    spurs=None,
    tip_offset_xy=(0.0, 0.0),
    melt_cut=None,
    melt_seed=0,
    shaft_params_out=None,
    shaft_params_in=None,
):
    """
    Faceted asymmetric 3D ice crystal spike with base seated FLAT at z=0 around (0,0,0)
    (no buried root below z=0!), razor-sharp tip, and UV.y = exact shaft progress [0..1]
    for clean tip glow and top-down melt dissolve.

    When `melt_cut` is None (Frame 0), builds the exact unmodified intact spike and optionally
    records each shaft's random parameters into `shaft_params_out` so melt frames share the
    exact same lower-body geometry and facet creases.

    When `melt_cut` is provided (e.g. 0.65, 0.50, 0.35, 0.18, 0.14), keeps the lower body
    identical and sculpts a closed, tapering, multi-tooth jagged eroded crystal crown with
    uneven facet heights and a `MeltUV` layer driving the thin translucent dissolving rim.
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    melt_uv_layer = bm.loops.layers.uv.new("MeltUV")

    if lean_dir is None:
        axis = Vector((0.0, 0.0, 1.0))
    else:
        axis = lean_dir.normalized()

    # Build orthonormal frame (u_ax, v_ax, axis)
    ref = Vector((0.0, 1.0, 0.0)) if abs(axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(axis).normalized()
    v_ax = axis.cross(u_ax).normalized()

    shaft_counter = [0]

    def get_shaft_randoms(s_base_r, s_sides):
        idx = shaft_counter[0]
        shaft_counter[0] += 1
        if shaft_params_in is not None:
            return shaft_params_in[idx]
        side_r = [s_base_r * rng.uniform(0.78, 1.22) for _ in range(s_sides)]
        kink_dir_u = rng.uniform(-1.0, 1.0)
        kink_dir_v = rng.uniform(-1.0, 1.0)
        prm = (side_r, kink_dir_u, kink_dir_v)
        if shaft_params_out is not None:
            shaft_params_out.append(prm)
        return prm

    def add_shaft(s_base_r, s_height, s_offset_xy, s_axis, s_sides, s_kink, s_twist, s_tip_xy, uv_y_scale=1.0):
        s_idx = shaft_counter[0]
        side_r, kink_dir_u, kink_dir_v = get_shaft_randoms(s_base_r, s_sides)

        ax = s_axis.normalized()
        rf = Vector((0.0, 1.0, 0.0)) if abs(ax.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        ua = rf.cross(ax).normalized()
        va = ax.cross(ua).normalized()

        def shaft_center(t):
            k_amt = s_kink * s_height * math.sin(t * math.pi)
            return (
                Vector((s_offset_xy[0], s_offset_xy[1], 0.0))
                + ax * (t * s_height)
                + ua * (k_amt * kink_dir_u + s_tip_xy[0] * t)
                + va * (k_amt * kink_dir_v + s_tip_xy[1] * t)
            )

        def make_point(t, ang, rr):
            if t <= 1e-6:
                return Vector((s_offset_xy[0] + rr * math.cos(ang), s_offset_xy[1] + rr * math.sin(ang), 0.0))
            c = shaft_center(t)
            a_eff = ang + s_twist * t
            pt = c + ua * (rr * math.cos(a_eff)) + va * (rr * math.sin(a_eff))
            if pt.z < 0.0:
                pt.z = 0.0
            return pt

        t_levels = [0.0, 0.12, 0.40, 0.74]
        r_scales = [0.88, 1.0, 0.78, 0.35]

        # Decide if this shaft is intact (Frame 0, or short spur below melt level)
        t_cut = None
        if melt_cut is not None:
            t_cut_cand = melt_cut / max(1e-4, uv_y_scale)
            if t_cut_cand < 0.96:
                t_cut = t_cut_cand

        if t_cut is None:
            # Exact intact Frame 0 shaft
            ring_verts = []
            ring_uvs = []
            for lvl_i, (t, rs) in enumerate(zip(t_levels, r_scales)):
                verts = []
                for s in range(s_sides):
                    ang = 2.0 * math.pi * s / s_sides
                    rr = side_r[s] * rs
                    verts.append(bm.verts.new(make_point(t, ang, rr)))
                ring_verts.append(verts)
                ring_uvs.append(t * uv_y_scale)

            f_bot = bm.faces.new(list(reversed(ring_verts[0])))
            for loop in f_bot.loops:
                loop[uv_layer].uv = (0.5, 0.0)
                loop[melt_uv_layer].uv = (0.5, -1.0)

            for r_i in range(len(ring_verts) - 1):
                r0 = ring_verts[r_i]
                r1 = ring_verts[r_i + 1]
                y0 = ring_uvs[r_i]
                y1 = ring_uvs[r_i + 1]
                for s in range(s_sides):
                    sn = (s + 1) % s_sides
                    f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                    u0 = s / s_sides
                    u1 = (s + 1) / s_sides
                    for loop, uv_co in zip(f.loops, [(u0, y0), (u1, y0), (u1, y1), (u0, y1)]):
                        loop[uv_layer].uv = uv_co
                        loop[melt_uv_layer].uv = (uv_co[0], -1.0)

            tip_pt = (
                Vector((s_offset_xy[0], s_offset_xy[1], 0.0))
                + ax * s_height
                + ua * s_tip_xy[0]
                + va * s_tip_xy[1]
            )
            tip = bm.verts.new(tip_pt)
            top_ring = ring_verts[-1]
            y_top = ring_uvs[-1]
            y_tip = uv_y_scale
            for s in range(s_sides):
                sn = (s + 1) % s_sides
                f = bm.faces.new((top_ring[s], top_ring[sn], tip))
                u0 = s / s_sides
                u1 = (s + 1) / s_sides
                for loop, uv_co in zip(f.loops, [(u0, y_top), (u1, y_top), (0.5 * (u0 + u1), y_tip)]):
                    loop[uv_layer].uv = uv_co
                    loop[melt_uv_layer].uv = (uv_co[0], -1.0)
            return

        # ---- Eroded, Jagged, Tapering Melt Shaft ----
        # Deterministic per-piece/per-shaft melt profile so frames 1->2->3 erode smoothly downward!
        mrng = random.Random(int(melt_seed * 1009) + s_idx * 97 + s_sides * 13)

        # Asymmetric high-low jagged corner multipliers so EVERY viewing angle sees sharp uneven facets
        # while keeping visual height tightly aligned with the nominal melt cut (~35/65/90% or ~50/85% gone)
        if s_sides == 6:
            base_pat = [1.14, 0.78, 1.06, 0.74, 0.98, 0.82]
        elif s_sides == 5:
            base_pat = [1.14, 0.78, 1.04, 0.74, 0.94]
        else:
            base_pat = [1.12, 0.76, 1.02, 0.74]
        rot_k = mrng.randrange(s_sides)
        pat = base_pat[rot_k:] + base_pat[:rot_k]
        if mrng.random() < 0.5:
            pat = list(reversed(pat))

        t_peak = []
        for s in range(s_sides):
            j = pat[s] * mrng.uniform(0.95, 1.05)
            tp = max(0.055, min(0.95, t_cut * j))
            t_peak.append(tp)

        # Eroded V-valleys between adjacent jagged teeth
        t_val = []
        for s in range(s_sides):
            sn = (s + 1) % s_sides
            v_drop = mrng.uniform(0.76, 0.88)
            tv = max(0.036, min(t_peak[s], t_peak[sn]) * v_drop)
            t_val.append(tv)

        # Taper ring strictly below both adjacent valleys so no face ever folds downward,
        # while keeping the intact crystal body fuller below the eroded melt zone
        t_tap = []
        t_sh = []
        for s in range(s_sides):
            t_adj = min(t_val[s], t_val[(s - 1) % s_sides])
            tt = max(0.026, t_adj * 0.88)
            ts = max(0.014, min(tt * 0.72, t_cut * 0.56))
            t_tap.append(tt)
            t_sh.append(ts)

        # Physical rim band thickness in shaft-t units so thin glowing rim looks consistent
        # across 1.0 BU ridge/fan pieces AND 3.0 BU towering spires!
        rim_band_t = min(0.32 * t_cut, 0.12 / max(1.0, s_height * 0.58))
        rim_band_t = max(0.024, rim_band_t)

        def calc_melt_uv_y(t_here, t_crown):
            return 1.0 - (t_crown - t_here) / rim_band_t

        # Base ring (stay anchored on z=0; subtle 0.92x trim only at very lowest 90%-gone stub)
        base_r_mult = 1.0 if t_cut >= 0.24 else (0.90 + 0.10 * (t_cut / 0.24))

        ring_verts = []
        ring_uv_y = []   # per-ring list of len s_sides
        ring_muv_y = []  # per-ring list of len s_sides

        # Ring 0: ground base
        v0 = []
        u0_list = []
        m0_list = []
        for s in range(s_sides):
            ang = 2.0 * math.pi * s / s_sides
            rr = side_r[s] * r_scales[0] * base_r_mult
            v0.append(bm.verts.new(make_point(0.0, ang, rr)))
            u0_list.append(0.0)
            m0_list.append(min(-0.25, calc_melt_uv_y(0.0, t_peak[s])))
        ring_verts.append(v0)
        ring_uv_y.append(u0_list)
        ring_muv_y.append(m0_list)

        # Intact Frame 0 lower-body rings strictly below the shoulder ring
        min_sh = min(t_sh)
        for t_lvl, r_sc in zip(t_levels[1:], r_scales[1:]):
            if t_lvl < min_sh - 0.025:
                vl, ul, ml = [], [], []
                for s in range(s_sides):
                    ang = 2.0 * math.pi * s / s_sides
                    rr = side_r[s] * r_sc
                    vl.append(bm.verts.new(make_point(t_lvl, ang, rr)))
                    ul.append(t_lvl * uv_y_scale)
                    ml.append(min(-0.20, calc_melt_uv_y(t_lvl, t_peak[s])))
                ring_verts.append(vl)
                ring_uv_y.append(ul)
                ring_muv_y.append(ml)

        # Shoulder ring (gentle start of erosion taper)
        v_sh, u_sh, m_sh = [], [], []
        for s in range(s_sides):
            ang = 2.0 * math.pi * s / s_sides
            ts = t_sh[s]
            rr = side_r[s] * _interp_orig_r_scale(ts) * 0.96
            v_sh.append(bm.verts.new(make_point(ts, ang, rr)))
            u_sh.append(ts * uv_y_scale)
            m_sh.append(calc_melt_uv_y(ts, t_peak[s]))
        ring_verts.append(v_sh)
        ring_uv_y.append(u_sh)
        ring_muv_y.append(m_sh)

        # Erosion taper ring (noticeable inward narrowing so silhouette tapers instead of blocky cylinder)
        v_tap, u_tap, m_tap = [], [], []
        for s in range(s_sides):
            ang = 2.0 * math.pi * s / s_sides + mrng.uniform(-0.06, 0.06)
            tt = t_tap[s]
            tap_mul = mrng.uniform(0.74, 0.84)
            rr = side_r[s] * _interp_orig_r_scale(tt) * tap_mul
            v_tap.append(bm.verts.new(make_point(tt, ang, rr)))
            u_tap.append(tt * uv_y_scale)
            m_tap.append(calc_melt_uv_y(tt, t_peak[s]))
        ring_verts.append(v_tap)
        ring_uv_y.append(u_tap)
        ring_muv_y.append(m_tap)

        # Bottom cap at z=0
        f_bot = bm.faces.new(list(reversed(ring_verts[0])))
        for loop in f_bot.loops:
            loop[uv_layer].uv = (0.5, 0.0)
            loop[melt_uv_layer].uv = (0.5, -1.0)

        # Side quads up to taper ring
        for r_i in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[r_i], ring_verts[r_i + 1]
            uy0, uy1 = ring_uv_y[r_i], ring_uv_y[r_i + 1]
            my0, my1 = ring_muv_y[r_i], ring_muv_y[r_i + 1]
            for s in range(s_sides):
                sn = (s + 1) % s_sides
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                u0 = s / s_sides
                u1 = (s + 1) / s_sides
                uvs = [(u0, uy0[s]), (u1, uy0[sn]), (u1, uy1[sn]), (u0, uy1[s])]
                muvs = [(u0, my0[s]), (u1, my0[sn]), (u1, my1[sn]), (u0, my1[s])]
                for loop, uv_co, muv_co in zip(f.loops, uvs, muvs):
                    loop[uv_layer].uv = uv_co
                    loop[melt_uv_layer].uv = muv_co

        # Jagged crown: sharp inward-tapered tooth peaks P[s], eroded V-valleys V[s], and recessed inner cleft C_inner
        p_verts = []
        p_uv_y = []
        p_muv_y = []
        max_tp = max(t_peak)
        min_tp = min(t_peak)
        for s in range(s_sides):
            ang = 2.0 * math.pi * s / s_sides + mrng.uniform(-0.09, 0.09)
            tp = t_peak[s]
            # Taller teeth pinch sharper toward the center axis; shorter teeth stay slightly wider
            rel_h = (tp - min_tp) / max(1e-4, max_tp - min_tp)
            peak_r_mul = (0.46 - 0.20 * rel_h) * mrng.uniform(0.88, 1.12)
            rr = side_r[s] * _interp_orig_r_scale(tp) * peak_r_mul
            p_verts.append(bm.verts.new(make_point(tp, ang, rr)))
            p_uv_y.append(tp * uv_y_scale)
            p_muv_y.append(1.0)

        v_verts = []
        v_uv_y = []
        v_muv_y = []
        for s in range(s_sides):
            sn = (s + 1) % s_sides
            ang = 2.0 * math.pi * (s + 0.5) / s_sides + mrng.uniform(-0.07, 0.07)
            tv = t_val[s]
            avg_sr = 0.5 * (side_r[s] + side_r[sn])
            rr = avg_sr * _interp_orig_r_scale(tv) * mrng.uniform(0.46, 0.56)
            v_verts.append(bm.verts.new(make_point(tv, ang, rr)))
            v_uv_y.append(tv * uv_y_scale)
            v_muv_y.append(0.80)

        # Recessed inner eroded cleft (solid blue-cyan facets sloping down from the jagged teeth, NO flat white cap!)
        sorted_tv = sorted(t_val)
        t_core = max(0.025, 0.35 * sorted_tv[0] + 0.65 * sorted_tv[len(sorted_tv) // 2])
        # Slightly offset core away from tallest tooth so the inner cleft reads organically asymmetric
        core_off_ang = mrng.uniform(0.0, 2.0 * math.pi)
        core_off_r = s_base_r * _interp_orig_r_scale(t_core) * 0.10
        c_inner = bm.verts.new(make_point(t_core, core_off_ang, core_off_r))
        c_uv_y = t_core * uv_y_scale
        c_muv_y = -0.35

        # Outer jagged teeth & valley triangles + inner bevel triangles closing to C_inner
        for s in range(s_sides):
            sn = (s + 1) % s_sides
            u0 = s / s_sides
            u1 = (s + 1) / s_sides
            um = 0.5 * (u0 + u1)

            tris = [
                # Outer left tooth flank
                (
                    (v_tap[s], v_verts[s], p_verts[s]),
                    [(u0, u_tap[s]), (um, v_uv_y[s]), (u0, p_uv_y[s])],
                    [(u0, m_tap[s]), (um, v_muv_y[s]), (u0, p_muv_y[s])],
                ),
                # Outer lower valley facet
                (
                    (v_tap[s], v_tap[sn], v_verts[s]),
                    [(u0, u_tap[s]), (u1, u_tap[sn]), (um, v_uv_y[s])],
                    [(u0, m_tap[s]), (u1, m_tap[sn]), (um, v_muv_y[s])],
                ),
                # Outer right tooth flank
                (
                    (v_tap[sn], p_verts[sn], v_verts[s]),
                    [(u1, u_tap[sn]), (u1, p_uv_y[sn]), (um, v_uv_y[s])],
                    [(u1, m_tap[sn]), (u1, p_muv_y[sn]), (um, v_muv_y[s])],
                ),
                # Inner bevel from tooth s & valley s down to core
                (
                    (p_verts[s], v_verts[s], c_inner),
                    [(u0, p_uv_y[s]), (um, v_uv_y[s]), (0.5, c_uv_y)],
                    [(u0, p_muv_y[s]), (um, v_muv_y[s]), (0.5, c_muv_y)],
                ),
                # Inner bevel from valley s & tooth sn down to core
                (
                    (v_verts[s], p_verts[sn], c_inner),
                    [(um, v_uv_y[s]), (u1, p_uv_y[sn]), (0.5, c_uv_y)],
                    [(um, v_muv_y[s]), (u1, p_muv_y[sn]), (0.5, c_muv_y)],
                ),
            ]
            for f_verts, f_uvs, f_muvs in tris:
                f = bm.faces.new(f_verts)
                for loop, uv_co, muv_co in zip(f.loops, f_uvs, f_muvs):
                    loop[uv_layer].uv = uv_co
                    loop[melt_uv_layer].uv = muv_co

    tw = twist_amt if twist_amt is not None else rng.uniform(-0.24, 0.24)
    add_shaft(base_r, height, (0.0, 0.0), axis, sides, kink, tw, tip_offset_xy, uv_y_scale=1.0)

    if spurs:
        for sp in spurs:
            sp_h = sp['h_frac'] * height
            sp_r = sp['r_frac'] * base_r
            sp_ang = sp['angle']
            sp_off = (sp['offset'] * base_r * math.cos(sp_ang), sp['offset'] * base_r * math.sin(sp_ang))
            sp_splay = sp.get('splay', 0.28)
            sp_dir = (axis + u_ax * (sp_splay * math.cos(sp_ang)) + v_ax * (sp_splay * math.sin(sp_ang))).normalized()
            add_shaft(
                sp_r, sp_h, sp_off, sp_dir,
                sp.get('sides', 4),
                sp.get('kink', 0.04),
                sp.get('twist', 0.12),
                (0.0, 0.0),
                uv_y_scale=min(0.95, sp['h_frac'] * 1.05),
            )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_crack_network_mesh(name, rng, n_branches=15, max_radius=1.22):
    """
    Branching radial floor crack network + 2 jagged concentric rings at z=0,
    sized to fit ~140x140 game px (~560x560 render px).
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    def add_ribbon(points, widths, u_vals):
        prev_l = None
        prev_r = None
        prev_u = 0.0
        for i, (pt, w, u) in enumerate(zip(points, widths, u_vals)):
            if i < len(points) - 1:
                tng = points[i + 1] - pt
            else:
                tng = pt - points[i - 1]
            if tng.length < 1e-5:
                tng = Vector((1.0, 0.0, 0.0))
            tng.normalize()
            perp = Vector((-tng.y, tng.x, 0.0)) * (w * 0.5)
            vl = bm.verts.new(pt + perp)
            vr = bm.verts.new(pt - perp)
            if prev_l is not None:
                try:
                    f = bm.faces.new((prev_l, prev_r, vr, vl))
                    uvs = [(prev_u, 0.0), (prev_u, 1.0), (u, 1.0), (u, 0.0)]
                    for loop, uv_co in zip(f.loops, uvs):
                        loop[uv_layer].uv = uv_co
                except ValueError:
                    pass
            prev_l, prev_r, prev_u = vl, vr, u

    for b in range(n_branches):
        base_ang = (2.0 * math.pi * b / n_branches) + rng.uniform(-0.16, 0.16)
        r_end = max_radius * rng.uniform(0.72, 1.04)
        n_seg = rng.randint(6, 9)
        pts, ws, us = [], [], []
        ang = base_ang
        for s in range(n_seg + 1):
            frac = s / n_seg
            r_curr = 0.04 + (r_end - 0.04) * frac
            ang += rng.uniform(-0.22, 0.22) * (0.45 + 0.55 * frac)
            pts.append(Vector((r_curr * math.cos(ang), r_curr * math.sin(ang), 0.0)))
            # Wider near impact center for readable dark fissure + bright cyan core at 100% zoom
            ws.append(0.118 * (1.0 - 0.70 * frac))
            us.append(frac)
        add_ribbon(pts, ws, us)

        # Secondary forked sub-branch
        fork_idx = rng.randint(2, n_seg - 2)
        f_start = pts[fork_idx]
        f_u0 = us[fork_idx]
        f_ang = ang + rng.choice([-1, 1]) * rng.uniform(0.35, 0.75)
        f_len = r_end * rng.uniform(0.30, 0.48)
        f_pts = [f_start]
        f_ws = [ws[fork_idx] * 0.80]
        f_us = [f_u0]
        p_c = f_start.copy()
        for fs in range(1, 5):
            ff = fs / 4.0
            f_ang += rng.uniform(-0.22, 0.22)
            p_c = p_c + Vector((math.cos(f_ang), math.sin(f_ang), 0.0)) * (f_len / 4.0)
            if p_c.length > max_radius * 1.04:
                p_c = p_c.normalized() * (max_radius * 1.04)
            f_pts.append(p_c.copy())
            f_ws.append(ws[fork_idx] * 0.80 * (1.0 - 0.76 * ff))
            f_us.append(min(1.0, f_u0 + (1.0 - f_u0) * ff))
        add_ribbon(f_pts, f_ws, f_us)

    # Two jagged concentric fracture rings
    for ring_rad, ring_u in [(max_radius * 0.44, 0.42), (max_radius * 0.74, 0.72)]:
        n_ring = 32
        r_pts, r_ws, r_us = [], [], []
        for i in range(n_ring + 1):
            a = 2.0 * math.pi * i / n_ring
            rr = ring_rad + rng.uniform(-0.08, 0.08)
            r_pts.append(Vector((rr * math.cos(a), rr * math.sin(a), 0.002)))
            r_ws.append(rng.uniform(0.048, 0.074))
            r_us.append(ring_u)
        add_ribbon(r_pts, r_ws, r_us)

    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_chunk_mesh(name, rng, radius=0.095):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius)
    for v in bm.verts:
        v.co.x *= rng.uniform(0.65, 1.32)
        v.co.y *= rng.uniform(0.65, 1.32)
        v.co.z *= rng.uniform(0.55, 1.15)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_shard_mesh(name, rng, radius=0.062):
    """Thin sharp faceted crystal sliver."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius)
    sx = rng.uniform(0.32, 0.62)
    sy = rng.uniform(0.24, 0.48)
    sz = rng.uniform(1.45, 2.05)
    for v in bm.verts:
        v.co.x *= sx * rng.uniform(0.75, 1.25)
        v.co.y *= sy * rng.uniform(0.75, 1.25)
        v.co.z *= sz * rng.uniform(0.80, 1.20)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_sparkle_3d_mesh(name):
    """3D 6-tip star octahedron (used for charge core & sparks)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    pts = [
        (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0),
        (0.0, 1.0, 0.0), (0.0, -1.0, 0.0),
        (0.0, 0.0, 1.0), (0.0, 0.0, -1.0),
    ]
    c = 0.20
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=c)
    for px, py, pz in pts:
        tip = bm.verts.new((px, py, pz))
        u = Vector((py, pz, px))
        if u.length < 0.1:
            u = Vector((0, 1, 0))
        u = (u - u.dot(Vector((px, py, pz))) * Vector((px, py, pz))).normalized() * c
        v = Vector((px, py, pz)).cross(u).normalized() * c
        b0 = bm.verts.new(u)
        b1 = bm.verts.new(v)
        b2 = bm.verts.new(-u)
        b3 = bm.verts.new(-v)
        bm.faces.new((b0, b1, tip))
        bm.faces.new((b1, b2, tip))
        bm.faces.new((b2, b3, tip))
        bm.faces.new((b3, b0, tip))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_star_2d_mesh(name, outer_r=1.0, inner_r=0.14, diag_r=0.0):
    """Crisp camera-facing 4-point star (optional tiny diagonal flare points) in XY plane."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    center = bm.verts.new((0.0, 0.0, 0.0))

    if diag_r > 0.0:
        # 8-point star: 4 long cardinal spikes + 4 short crisp diagonal glints
        radii = [outer_r, inner_r, diag_r, inner_r] * 4
        n = len(radii)
        ring = []
        for i, r in enumerate(radii):
            a = 2.0 * math.pi * i / n
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), 0.0)))
    else:
        radii = [outer_r, inner_r] * 4
        n = len(radii)
        ring = []
        for i, r in enumerate(radii):
            a = 2.0 * math.pi * i / n
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), 0.0)))

    for i in range(n):
        bm.faces.new((center, ring[i], ring[(i + 1) % n]))
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_unit_quad_mesh(name):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    v0 = bm.verts.new((-1.0, -1.0, 0.0))
    v1 = bm.verts.new((1.0, -1.0, 0.0))
    v2 = bm.verts.new((1.0, 1.0, 0.0))
    v3 = bm.verts.new((-1.0, 1.0, 0.0))
    bm.faces.new((v0, v1, v2, v3))
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def align_z_to_dir(direction, spin=0.0):
    d = direction.normalized()
    q = d.to_track_quat('Z', 'Y')
    m = q.to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, 'Z')
    return m.to_euler()


# ======================================================================================
# PIECE GROUP RENDERERS
# ======================================================================================
def render_to_file(filepath):
    sc = bpy.context.scene
    Path(filepath).parent.mkdir(parents=True, exist_ok=True)
    sc.render.filepath = str(filepath)
    bpy.ops.render.render(write_still=True)


def _render_spike_piece_frames(
    cam, out_root, manifest_pieces, mat_ice, name,
    base_mesh, build_melt_fn, melt_steps, seed_off,
    melt_only=False, piece_filter=None,
):
    col = bpy.context.scene.collection
    base_mesh.materials.append(mat_ice)
    ob = bpy.data.objects.new(name, base_mesh)
    col.objects.link(ob)
    set_only_visible([ob])

    w, h, target, px, py = compute_tight_frame([ob], view_mode='std', pad_px=10, center_pivot=False)

    if piece_filter is not None and name not in piece_filter:
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(base_mesh)
        return

    if melt_only and name in manifest_pieces:
        exp_sz = manifest_pieces[name]["size"]
        exp_pv = manifest_pieces[name]["pivot"]
        if [w, h] != exp_sz or [px, py] != exp_pv:
            raise RuntimeError(
                f"{name}: framing mismatch vs manifest! computed ({w}x{h}, pivot={px},{py}) "
                f"!= manifest ({exp_sz}, pivot={exp_pv})"
            )

    set_camera_pose(cam, view_mode='std', target=target, res_x=w, res_y=h)

    for f_i, (cut, active) in enumerate(melt_steps):
        if melt_only and f_i == 0:
            continue
        if f_i == 0:
            ob.data = base_mesh
            ob.color = (2.0, 0.0, seed_off, 1.0)
            render_to_file(out_root / "rgba" / f"{name}_{f_i}.png")
        else:
            m_mesh = build_melt_fn(f_i, cut)
            m_mesh.materials.append(mat_ice)
            ob.data = m_mesh
            # R = dissolve threshold on MeltUV.y (~0.92), G = melt_active (1.0), B = noise seed
            ob.color = (0.92, active, seed_off + f_i * 0.23, 1.0)
            render_to_file(out_root / "rgba" / f"{name}_{f_i}.png")
            ob.data = base_mesh
            bpy.data.meshes.remove(m_mesh)

    if not melt_only:
        manifest_pieces[name] = {
            "frames": len(melt_steps),
            "copies": ["rgba"],
            "size": [w, h],
            "pivot": [px, py],
        }
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(base_mesh)
    mode_tag = " [melt-only]" if melt_only else ""
    print(f"[pieces] {name}{mode_tag}: {w}x{h}, pivot=({px},{py})")


def render_ridge_group(cam, out_root, manifest_pieces, mat_ice, seed=101, melt_only=False, piece_filter=None):
    """8 upright faceted ice spike shapes x 4 melt frames (rgba)."""
    rng = random.Random(seed)
    setup_compositor('rgba')

    specs = [
        # (name, base_r, sides, kink, twist, tip_xy, spurs)
        ("ridge_v1", 0.19, 5, 0.04, 0.14, (0.03, -0.02), None),
        ("ridge_v2", 0.24, 6, 0.03, -0.16, (-0.02, 0.02), None),
        ("ridge_v3", 0.18, 5, 0.05, 0.10, (0.02, 0.01), [
            {'h_frac': 0.78, 'r_frac': 0.68, 'angle': 0.85, 'offset': 0.52, 'splay': 0.16, 'sides': 5},
        ]),
        ("ridge_v4", 0.20, 5, 0.05, -0.18, (-0.03, 0.01), [
            {'h_frac': 0.54, 'r_frac': 0.58, 'angle': 2.65, 'offset': 0.58, 'splay': 0.34, 'sides': 4},
        ]),
        ("ridge_v5", 0.19, 5, 0.11, 0.22, (0.05, -0.04), None),
        ("ridge_v6", 0.15, 5, 0.04, -0.12, (0.04, 0.02), None),
        ("ridge_v7", 0.22, 6, 0.06, 0.18, (-0.04, -0.02), [
            {'h_frac': 0.46, 'r_frac': 0.56, 'angle': -0.75, 'offset': 0.60, 'splay': 0.28, 'sides': 4},
        ]),
        ("ridge_v8", 0.20, 6, 0.06, -0.14, (0.02, 0.03), [
            {'h_frac': 0.50, 'r_frac': 0.52, 'angle': 0.6, 'offset': 0.56, 'splay': 0.32, 'sides': 4},
            {'h_frac': 0.38, 'r_frac': 0.48, 'angle': 3.5, 'offset': 0.56, 'splay': 0.30, 'sides': 4},
        ]),
    ]

    # Melt cuts: frame 0 whole, frame 1 ~35% gone, frame 2 ~65% gone, frame 3 ~90% gone
    melt_steps = [(1.30, 0.0), (0.65, 1.0), (0.35, 1.0), (0.14, 1.0)]

    for idx, (name, base_r, sides, kink, twist, tip_xy, spurs) in enumerate(specs):
        shaft_params = []
        base_mesh = build_seated_spike_mesh(
            f"{name}_mesh", rng, height=1.0, base_r=base_r, sides=sides,
            kink=kink, twist_amt=twist, tip_offset_xy=tip_xy, spurs=spurs,
            shaft_params_out=shaft_params,
        )
        seed_off = (idx + 1) * 1.37

        def make_melt(f_i, cut, _name=name, _br=base_r, _s=sides, _k=kink, _tw=twist,
                      _txy=tip_xy, _sp=spurs, _sp_in=shaft_params, _ms=100 + idx):
            return build_seated_spike_mesh(
                f"{_name}_m{f_i}_mesh", None, height=1.0, base_r=_br, sides=_s,
                kink=_k, twist_amt=_tw, tip_offset_xy=_txy, spurs=_sp,
                melt_cut=cut, melt_seed=_ms, shaft_params_in=_sp_in,
            )

        _render_spike_piece_frames(
            cam, out_root, manifest_pieces, mat_ice, name,
            base_mesh, make_melt, melt_steps, seed_off,
            melt_only=melt_only, piece_filter=piece_filter,
        )


def render_fan_group(cam, out_root, manifest_pieces, mat_ice, seed=202, melt_only=False, piece_filter=None):
    """2 shapes x 5 azimuths (45 deg outward lean) x 3 melt frames (rgba)."""
    rng = random.Random(seed)
    setup_compositor('rgba')

    azimuths = [
        ("a0", V_LEFT),                             # screen-left
        ("a1", (V_LEFT + V_AWAY).normalized()),     # left-and-away (up-left)
        ("a2", (V_LEFT + V_TOWARD).normalized()),   # left-and-toward (down-left)
        ("a3", V_AWAY),                             # straight away (up)
        ("a4", V_TOWARD),                           # straight toward camera (down)
    ]

    shapes = [
        ("v1", 0.19, 5, 0.05, 0.15, None),
        ("v2", 0.22, 6, 0.06, -0.18, [
            {'h_frac': 0.48, 'r_frac': 0.56, 'angle': 1.2, 'offset': 0.54, 'splay': 0.30, 'sides': 4},
        ]),
    ]

    # Melt cuts: whole, ~50% gone, ~85% gone
    melt_steps = [(1.30, 0.0), (0.50, 1.0), (0.18, 1.0)]

    counter = 0
    for s_tag, base_r, sides, kink, twist, spurs in shapes:
        for a_tag, h_dir in azimuths:
            counter += 1
            name = f"fan_{s_tag}_{a_tag}"
            lean_dir = (V_UP + h_dir).normalized()  # exact 45 deg outward from vertical
            eff_r = base_r * (0.78 if a_tag == "a4" else 1.0)

            shaft_params = []
            base_mesh = build_seated_spike_mesh(
                f"{name}_mesh", rng, height=1.0, base_r=eff_r, sides=sides,
                kink=kink, lean_dir=lean_dir, twist_amt=twist, spurs=spurs,
                shaft_params_out=shaft_params,
            )
            seed_off = counter * 1.73

            def make_melt(f_i, cut, _name=name, _er=eff_r, _s=sides, _k=kink, _ld=lean_dir,
                          _tw=twist, _sp=spurs, _sp_in=shaft_params, _ms=200 + counter):
                return build_seated_spike_mesh(
                    f"{_name}_m{f_i}_mesh", None, height=1.0, base_r=_er, sides=_s,
                    kink=_k, lean_dir=_ld, twist_amt=_tw, spurs=_sp,
                    melt_cut=cut, melt_seed=_ms, shaft_params_in=_sp_in,
                )

            _render_spike_piece_frames(
                cam, out_root, manifest_pieces, mat_ice, name,
                base_mesh, make_melt, melt_steps, seed_off,
                melt_only=melt_only, piece_filter=piece_filter,
            )


def render_spire_group(cam, out_root, manifest_pieces, mat_ice, seed=303, melt_only=False, piece_filter=None):
    """3 towering hero spires (3.0 BU tall, base ~0.6 BU wide) x 4 melt frames (rgba)."""
    rng = random.Random(seed)
    setup_compositor('rgba')

    specs = [
        ("spire_v1", 0.27, 6, 0.03, 0.20, (0.04, -0.02), None),
        ("spire_v2", 0.26, 5, 0.05, -0.22, (-0.05, 0.03), [
            {'h_frac': 0.42, 'r_frac': 0.56, 'angle': 2.2, 'offset': 0.52, 'splay': 0.14, 'sides': 5},
        ]),
        ("spire_v3", 0.25, 6, 0.04, 0.16, (0.03, 0.02), [
            {'h_frac': 0.68, 'r_frac': 0.62, 'angle': -0.65, 'offset': 0.48, 'splay': 0.09, 'sides': 5},
        ]),
    ]

    melt_steps = [(1.30, 0.0), (0.65, 1.0), (0.35, 1.0), (0.14, 1.0)]

    for idx, (name, base_r, sides, kink, twist, tip_xy, spurs) in enumerate(specs):
        shaft_params = []
        base_mesh = build_seated_spike_mesh(
            f"{name}_mesh", rng, height=3.0, base_r=base_r, sides=sides,
            kink=kink, twist_amt=twist, tip_offset_xy=tip_xy, spurs=spurs,
            shaft_params_out=shaft_params,
        )
        seed_off = (idx + 10) * 1.91

        def make_melt(f_i, cut, _name=name, _br=base_r, _s=sides, _k=kink, _tw=twist,
                      _txy=tip_xy, _sp=spurs, _sp_in=shaft_params, _ms=300 + idx):
            return build_seated_spike_mesh(
                f"{_name}_m{f_i}_mesh", None, height=3.0, base_r=_br, sides=_s,
                kink=_k, twist_amt=_tw, tip_offset_xy=_txy, spurs=_sp,
                melt_cut=cut, melt_seed=_ms, shaft_params_in=_sp_in,
            )

        _render_spike_piece_frames(
            cam, out_root, manifest_pieces, mat_ice, name,
            base_mesh, make_melt, melt_steps, seed_off,
            melt_only=melt_only, piece_filter=piece_filter,
        )


def render_crack_group(cam, out_root, manifest_pieces, seed=404):
    """4 frames of top-down branching crack network + jagged rings (rgba)."""
    rng = random.Random(seed)
    col = bpy.context.scene.collection
    setup_compositor('rgba')

    mat_crack = make_crack_material()
    mesh = build_crack_network_mesh("CrackNetMesh", rng, n_branches=15, max_radius=1.22)
    mesh.materials.append(mat_crack)
    ob = bpy.data.objects.new("FloorCracks", mesh)
    col.objects.link(ob)
    set_only_visible([ob])

    w, h, target, px, py = compute_tight_frame([ob], view_mode='top', pad_px=12, center_pivot=True)
    # Keep square around ~560x560 (~140x140 game px)
    sz = max(w, h)
    set_camera_pose(cam, view_mode='top', target=Vector((0.0, 0.0, 0.0)), res_x=sz, res_y=sz)

    reveals = [0.28, 0.55, 0.80, 1.02]
    for f_i, rev in enumerate(reveals):
        ob.color = (rev, 1.0, 0.0, 1.0)
        render_to_file(out_root / "rgba" / f"crack_{f_i}.png")

    manifest_pieces["crack"] = {
        "frames": len(reveals),
        "copies": ["rgba"],
        "size": [sz, sz],
        "pivot": [sz // 2, sz // 2],
    }
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    print(f"[pieces] crack: {sz}x{sz}, pivot=({sz//2},{sz//2})")


def render_chunk_group(cam, out_root, manifest_pieces, seed=505):
    """4 frosted debris chunks (2 pale ice, 2 dark broken ground bits) (rgba)."""
    rng = random.Random(seed)
    col = bpy.context.scene.collection
    setup_compositor('rgba')

    mat_ice_ch = make_chunk_material('ice')
    mat_gnd_ch = make_chunk_material('ground')

    kinds = [('chunk_v1', mat_ice_ch), ('chunk_v2', mat_ice_ch), ('chunk_v3', mat_gnd_ch), ('chunk_v4', mat_gnd_ch)]
    for name, mat in kinds:
        mesh = build_chunk_mesh(f"{name}_mesh", rng, radius=0.088)
        mesh.materials.append(mat)
        ob = bpy.data.objects.new(name, mesh)
        ob.rotation_euler = Euler((rng.uniform(0, 6), rng.uniform(0, 6), rng.uniform(0, 6)))
        col.objects.link(ob)
        set_only_visible([ob])

        w, h, target, px, py = compute_tight_frame([ob], view_mode='std', pad_px=8, center_pivot=True)
        set_camera_pose(cam, view_mode='std', target=target, res_x=w, res_y=h)
        render_to_file(out_root / "rgba" / f"{name}_0.png")

        manifest_pieces[name] = {
            "frames": 1,
            "copies": ["rgba"],
            "size": [w, h],
            "pivot": [px, py],
        }
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        print(f"[pieces] {name}: {w}x{h}, pivot=({px},{py})")


def render_shard_group(cam, out_root, manifest_pieces, seed=606):
    """6 tumbling shatter shards (thin bright faceted slivers), BOTH rgba + black."""
    rng = random.Random(seed)
    col = bpy.context.scene.collection
    mat_shard = make_shard_material()

    for idx in range(1, 7):
        name = f"shard_v{idx}"
        mesh = build_shard_mesh(f"{name}_mesh", rng, radius=0.056)
        mesh.materials.append(mat_shard)
        ob = bpy.data.objects.new(name, mesh)
        ob.rotation_euler = Euler((
            rng.uniform(0.3, 2.8),
            rng.uniform(0.3, 2.8),
            rng.uniform(0.0, 6.28),
        ))
        col.objects.link(ob)
        set_only_visible([ob])

        # Fixed clean 64x64 frame (~16x16 game px) so bloom on black copy has generous margin
        w, h, target, px, py = compute_tight_frame([ob], view_mode='std', pad_px=14, center_pivot=True)
        sz = max(60, min(68, max(w, h)))
        sz = int(math.ceil(sz / 4.0) * 4)
        set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=sz, res_y=sz)

        # 1) RGBA copy (no glare)
        setup_compositor('rgba')
        render_to_file(out_root / "rgba" / f"{name}_0.png")

        # 2) Black copy (with Bloom + Fog Glow)
        setup_compositor('black', glare_preset='small', res_x=sz, res_y=sz)
        render_to_file(out_root / "black" / f"{name}_0.png")

        manifest_pieces[name] = {
            "frames": 1,
            "copies": ["rgba", "black"],
            "size": [sz, sz],
            "pivot": [sz // 2, sz // 2],
        }
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        print(f"[pieces] {name}: {sz}x{sz}, pivot=({sz//2},{sz//2})")


def render_charge_group(cam, out_root, manifest_pieces, seed=707):
    """6 frames of Step-1 charge strip (star core + cyan aura + converging sparks, burst on frames 4-5) (black)."""
    rng = random.Random(seed)
    col = bpy.context.scene.collection
    sz = 224  # 56 x 56 game px
    setup_compositor('black', glare_preset='std', res_x=sz, res_y=sz)

    mat_white = make_emissive_fx_material("MatChargeWhite", (0.85, 0.98, 1.0, 1.0), 6.5)
    mat_cyan = make_emissive_fx_material("MatChargeCyan", (0.10, 0.78, 1.0, 1.0), 4.8)
    mat_halo = make_charge_halo_material()

    spark_mesh = build_sparkle_3d_mesh("ChargeSparkMesh")
    halo_mesh = bpy.data.meshes.new("ChargeHaloSphere")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0)
    bm.to_mesh(halo_mesh)
    bm.free()
    for p in halo_mesh.polygons:
        p.use_smooth = True

    core = bpy.data.objects.new("ChargeCore", spark_mesh)
    core.data.materials.append(mat_white)
    col.objects.link(core)

    halo = bpy.data.objects.new("ChargeHalo", halo_mesh)
    halo.data.materials.append(mat_halo)
    col.objects.link(halo)

    # 56 converging -> bursting fine sparks
    n_sparks = 56
    sparks = []
    spark_params = []
    for i in range(n_sparks):
        sp = bpy.data.objects.new(f"ChargeSpark_{i:02d}", spark_mesh)
        sp.data.materials.append(mat_white if i % 4 == 0 else mat_cyan)
        sp.color = (1.0, 0.0, 0.0, 1.0)
        col.objects.link(sp)
        sparks.append(sp)
        spark_params.append({
            'theta': rng.uniform(0.0, 2.0 * math.pi),
            'phi': rng.uniform(-0.55, 0.65),
            'r0': rng.uniform(0.24, 0.44),
            'sz': rng.uniform(0.014, 0.028),
            'swirl': rng.uniform(1.1, 2.2),
            'burst_r': rng.uniform(0.28, 0.44),
            'burst_z': rng.uniform(-0.22, 0.38),
        })

    all_objs = [core, halo] + sparks
    set_only_visible(all_objs)

    sz = 224  # 56 x 56 game px
    set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=sz, res_y=sz)

    # Frame states: 0..3 gather & tighten, 4 burst flash peak, 5 burst expand & fade
    frame_cfg = [
        # (core_s, core_op, halo_s, halo_op, rot_z, phase)
        (0.06, 0.75, 0.14, 0.28, 0.00, ('gather', 0.15)),
        (0.10, 0.90, 0.20, 0.38, 0.35, ('gather', 0.45)),
        (0.14, 1.00, 0.25, 0.50, 0.75, ('gather', 0.75)),
        (0.19, 1.00, 0.30, 0.62, 1.15, ('gather', 0.96)),
        (0.32, 1.00, 0.42, 0.85, 1.55, ('burst', 0.35)),  # frame 5 (idx 4): burst!
        (0.14, 0.50, 0.46, 0.38, 1.95, ('burst', 0.88)),  # frame 6 (idx 5): burst dissipation
    ]

    for f_i, (cs, cop, hs, hop, rz, (mode, u)) in enumerate(frame_cfg):
        core.scale = (cs, cs, cs)
        core.rotation_euler = Euler((0.25 * f_i, 0.35 * f_i, rz))
        core.color = (cop, 0.0, 0.0, 1.0)

        halo.scale = (hs, hs, hs)
        halo.color = (hop, 0.0, 0.0, 1.0)

        for sp, prm in zip(sparks, spark_params):
            if mode == 'gather':
                r = prm['r0'] * (1.0 - 0.80 * u) + 0.05
                ang = prm['theta'] + u * prm['swirl']
                z_off = r * math.sin(prm['phi']) * (1.0 - 0.35 * u)
                pos = Vector((r * math.cos(ang), r * math.sin(ang), z_off))
                sp.location = pos
                sc_s = prm['sz'] * (0.65 + 0.55 * math.sin(u * math.pi))
                sp.scale = (sc_s, sc_s, sc_s * 2.2)
                sp.rotation_euler = align_z_to_dir((-pos).normalized())
                sp.color = (0.95, 0.0, 0.0, 1.0)
            else:
                b_dir = Vector((math.cos(prm['theta']), math.sin(prm['theta']), prm['burst_z'])).normalized()
                r = 0.08 + prm['burst_r'] * u
                sp.location = b_dir * r
                sc_s = prm['sz'] * (1.35 if u < 0.5 else 0.75)
                sp.scale = (sc_s, sc_s, sc_s * (2.6 if u < 0.5 else 1.8))
                sp.rotation_euler = align_z_to_dir(b_dir)
                sp.color = (1.0 if u < 0.5 else 0.55, 0.0, 0.0, 1.0)

        render_to_file(out_root / "black" / f"charge_{f_i}.png")

    manifest_pieces["charge"] = {
        "frames": len(frame_cfg),
        "copies": ["black"],
        "size": [sz, sz],
        "pivot": [sz // 2, sz // 2],
    }
    for ob in all_objs:
        bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(spark_mesh)
    bpy.data.meshes.remove(halo_mesh)
    print(f"[pieces] charge: {sz}x{sz}, pivot=({sz//2},{sz//2})")


def render_mist_group(cam, out_root, manifest_pieces):
    """2 LIGHT frost mist wisp sprites (rgba), ~80 x 44 game px (~320 x 176 render px)."""
    col = bpy.context.scene.collection
    setup_compositor('rgba')

    quad = build_unit_quad_mesh("MistQuad")
    w, h = 320, 176
    set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=w, res_y=h)

    specs = [
        ("mist_v1", 1.2, 0.46),
        ("mist_v2", 7.8, 0.42),
    ]
    for name, seed_off, peak_op in specs:
        mat = make_light_mist_material(seed_offset=seed_off, peak_opacity=peak_op)
        ob = bpy.data.objects.new(name, quad)
        ob.data.materials.clear()
        ob.data.materials.append(mat)
        ob.rotation_euler = cam.rotation_euler.copy()
        # Size quad cleanly inside frame (leaves guaranteed transparent border)
        ob.scale = ((w * 0.46) / PX_PER_BU, (h * 0.46) / PX_PER_BU, 1.0)
        col.objects.link(ob)
        set_only_visible([ob])

        render_to_file(out_root / "rgba" / f"{name}_0.png")

        manifest_pieces[name] = {
            "frames": 1,
            "copies": ["rgba"],
            "size": [w, h],
            "pivot": [w // 2, h // 2],
        }
        bpy.data.objects.remove(ob, do_unlink=True)
        print(f"[pieces] {name}: {w}x{h}, pivot=({w//2},{h//2})")

    bpy.data.meshes.remove(quad)


def render_sparkle_group(cam, out_root, manifest_pieces):
    """3 frames of crisp 4-point star twinkle (small, medium, large flare) (black), 64x64."""
    col = bpy.context.scene.collection
    sz = 64  # 16 x 16 game px
    setup_compositor('black', glare_preset='small', res_x=sz, res_y=sz)
    mat_star = make_emissive_fx_material("MatSparkleStar", (0.88, 0.98, 1.0, 1.0), 6.5)
    set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=sz, res_y=sz)

    # Frame 0: small crisp 4-pt; Frame 1: medium bright 4-pt; Frame 2: large flare with tiny diagonals
    configs = [
        (0.055, 0.012, 0.0),
        (0.088, 0.016, 0.0),
        (0.118, 0.020, 0.042),
    ]
    for f_i, (r_out, r_in, r_diag) in enumerate(configs):
        mesh = build_star_2d_mesh(f"SparkleStar_{f_i}", outer_r=r_out, inner_r=r_in, diag_r=r_diag)
        mesh.materials.append(mat_star)
        ob = bpy.data.objects.new(f"Sparkle_{f_i}", mesh)
        ob.rotation_euler = cam.rotation_euler.copy()
        ob.color = (1.0, 0.0, 0.0, 1.0)
        col.objects.link(ob)
        set_only_visible([ob])

        render_to_file(out_root / "black" / f"sparkle_{f_i}.png")

        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)

    manifest_pieces["sparkle"] = {
        "frames": len(configs),
        "copies": ["black"],
        "size": [sz, sz],
        "pivot": [sz // 2, sz // 2],
    }
    print(f"[pieces] sparkle: {sz}x{sz}, pivot=({sz//2},{sz//2})")


def render_snow_group(cam, out_root, manifest_pieces):
    """2 tiny snow flecks (black), 20x20 render px (5x5 game px)."""
    col = bpy.context.scene.collection
    sz = 20  # 5 x 5 game px
    setup_compositor('black', glare_preset='small', res_x=sz, res_y=sz)
    mat_snow = make_emissive_fx_material("MatSnowFleck", (0.78, 0.96, 1.0, 1.0), 4.0)
    set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=sz, res_y=sz)

    # snow_v1: soft small round crystal fleck
    m1 = bpy.data.meshes.new("Snow1Mesh")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.022)
    bm.to_mesh(m1)
    bm.free()
    m1.materials.append(mat_snow)

    # snow_v2: tiny crisp 6-pointed diamond/hex flake
    m2 = build_star_2d_mesh("Snow2Mesh", outer_r=0.026, inner_r=0.011, diag_r=0.016)
    m2.materials.append(mat_snow)

    for name, mesh in [("snow_v1", m1), ("snow_v2", m2)]:
        ob = bpy.data.objects.new(name, mesh)
        ob.rotation_euler = cam.rotation_euler.copy()
        ob.color = (1.0, 0.0, 0.0, 1.0)
        col.objects.link(ob)
        set_only_visible([ob])

        render_to_file(out_root / "black" / f"{name}_0.png")

        manifest_pieces[name] = {
            "frames": 1,
            "copies": ["black"],
            "size": [sz, sz],
            "pivot": [sz // 2, sz // 2],
        }
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        print(f"[pieces] {name}: {sz}x{sz}, pivot=({sz//2},{sz//2})")


def render_glow_group(cam, out_root, manifest_pieces):
    """Soft cyan-white bloom halos: glow_round (256x256) and glow_long (512x160) (black)."""
    col = bpy.context.scene.collection

    quad = build_unit_quad_mesh("GlowQuad")
    mat_glow = make_glow_halo_material("MatGlowHalo")
    quad.materials.append(mat_glow)

    specs = [
        ("glow_round", 256, 256),  # 64 x 64 game px
        ("glow_long", 512, 160),   # 128 x 40 game px
    ]
    for name, w, h in specs:
        setup_compositor('black', glare_preset='halo', res_x=w, res_y=h)
        set_camera_pose(cam, view_mode='std', target=Vector((0.0, 0.0, 0.0)), res_x=w, res_y=h)
        ob = bpy.data.objects.new(name, quad)
        ob.rotation_euler = cam.rotation_euler.copy()
        ob.scale = ((w * 0.42) / PX_PER_BU, (h * 0.40) / PX_PER_BU, 1.0)
        col.objects.link(ob)
        set_only_visible([ob])

        render_to_file(out_root / "black" / f"{name}_0.png")

        manifest_pieces[name] = {
            "frames": 1,
            "copies": ["black"],
            "size": [w, h],
            "pivot": [w // 2, h // 2],
        }
        bpy.data.objects.remove(ob, do_unlink=True)
        print(f"[pieces] {name}: {w}x{h}, pivot=({w//2},{h//2})")

    bpy.data.meshes.remove(quad)


# ======================================================================================
# MAIN CLI
# ======================================================================================
ALL_GROUPS = ["ridge", "fan", "spire", "crack", "chunk", "shard", "charge", "mist", "sparkle", "snow", "glow"]


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--groups", default="all", help="'all' or comma-separated group names")
    p.add_argument("--samples", type=int, default=24)
    p.add_argument("--out-root", default=None)
    p.add_argument("--melt-only", action="store_true", help="Render only melt frames (f_i >= 1), skip frame 0 and keep manifest unchanged")
    p.add_argument("--pieces", default=None, help="Optional comma-separated piece names to render (for quick test renders)")
    return p.parse_args(argv)


def main():
    args = parse_args()
    out_root = Path(args.out_root) if args.out_root else (Path(__file__).resolve().parents[1] / "out" / "pieces")
    (out_root / "rgba").mkdir(parents=True, exist_ok=True)
    (out_root / "black").mkdir(parents=True, exist_ok=True)

    if args.groups == "all":
        groups = ALL_GROUPS
    else:
        groups = [g.strip() for g in args.groups.split(",") if g.strip()]

    piece_filter = None
    if args.pieces:
        piece_filter = {p.strip() for p in args.pieces.split(",") if p.strip()}

    manifest_path = out_root / "manifest.json"
    if manifest_path.exists() and (args.groups != "all" or args.melt_only):
        manifest = json.loads(manifest_path.read_text())
        manifest_pieces = manifest.get("pieces", {})
    else:
        manifest_pieces = {}

    clear_scene()
    setup_cycles_cuda(samples=args.samples)
    cam = setup_camera_and_lights()
    mat_ice = make_ice_crystal_material()

    print(f"[render_pieces] Groups={groups} Samples={args.samples} MeltOnly={args.melt_only} Filter={piece_filter} Out={out_root}")
    for g in groups:
        if g == "ridge":
            render_ridge_group(cam, out_root, manifest_pieces, mat_ice, melt_only=args.melt_only, piece_filter=piece_filter)
        elif g == "fan":
            render_fan_group(cam, out_root, manifest_pieces, mat_ice, melt_only=args.melt_only, piece_filter=piece_filter)
        elif g == "spire":
            render_spire_group(cam, out_root, manifest_pieces, mat_ice, melt_only=args.melt_only, piece_filter=piece_filter)
        elif g == "crack":
            render_crack_group(cam, out_root, manifest_pieces)
        elif g == "chunk":
            render_chunk_group(cam, out_root, manifest_pieces)
        elif g == "shard":
            render_shard_group(cam, out_root, manifest_pieces)
        elif g == "charge":
            render_charge_group(cam, out_root, manifest_pieces)
        elif g == "mist":
            render_mist_group(cam, out_root, manifest_pieces)
        elif g == "sparkle":
            render_sparkle_group(cam, out_root, manifest_pieces)
        elif g == "snow":
            render_snow_group(cam, out_root, manifest_pieces)
        elif g == "glow":
            render_glow_group(cam, out_root, manifest_pieces)
        else:
            raise ValueError(f"Unknown group: {g}")

    if not args.melt_only and piece_filter is None:
        manifest_data = {
            "render_px_per_game_px": RENDER_PX_PER_GAME_PX,
            "pieces": manifest_pieces,
        }
        manifest_path.write_text(json.dumps(manifest_data, indent=2) + "\n")
        print(f"[render_pieces] Wrote manifest with {len(manifest_pieces)} pieces -> {manifest_path}")
    else:
        print(f"[render_pieces] Manifest left unchanged ({manifest_path})")


if __name__ == "__main__":
    main()
