"""
render_spikes.py — Procedural 3D Krampus Ice Spikes VFX (8-step TikTok look test)
Run via Blender 5.2+ headless with CUDA:
    blender -b --python scripts/render_spikes.py -- --variant A --mode film --frames steps

Variants:
    A ("ground line"): dense jagged ridge grows along the ground to under the flyer,
                       cracks the floor, then a huge crown of spikes shoots UP from
                       the ground and closes round the hovering flyer.
    B ("slant"):       dense jagged ridge starts on the ground at the caster and climbs
                       in the air on a slant up to the flyer, cracks the floor beneath,
                       with a huge crystal cluster erupting around the flyer in the air.

Modes:
    film: renders over dark-green grass ground with caster & flying target stand-ins + bloom.
    vfx:  renders NO ground and NO stand-ins, outputting BOTH:
          - transparent RGBA PNGs to out/<V>/frames/
          - pure-black + full glow PNGs to out/<V>/frames-black/
          in a single Cycles CUDA pass via Compositor File Output.
"""

import argparse
import math
import os
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# ======================================================================================
# TIMELINE & STEP FRAME MAP (30 fps, 60 frames = 2.00 s)
# ======================================================================================
FPS = 30
TOTAL_FRAMES = 60

# Key frames chosen for the 8-step TikTok comparison sheet:
# Step 1: Charge up (gather & pulse at hand)      -> f8  (233 ms)  [burst at f11 = 333 ms]
# Step 2: Spikes popping along line               -> f15 (467 ms)
# Step 3: Grow (small near caster, big at enemy)  -> f20 (633 ms)
# Step 4: Fan out (side spikes tilted outward)    -> f24 (767 ms)
# Step 5: Crack floor + kicked-up chunks          -> f28 (900 ms)
# Step 6: Big finish (HUGE cluster around enemy)  -> f34 (1100 ms)
# Step 7: Shatter (melt from top + shards)        -> f41 (1333 ms, melt) & f45 (1467 ms, shatter)
# Step 8: Frost (snow, mist, tiny sparkles)       -> f52 (1700 ms)
STEP_FRAMES = [8, 15, 20, 24, 28, 34, 41, 45, 52]

# Camera parameters matching art-samples/tower-3d/look3d.py
EL_DEG = 23.0
BEARING_DEG = 45.0


def bear(b_deg, d=1.0, z=0.0):
    r = math.radians(b_deg)
    return Vector((d * math.sin(r), d * math.cos(r), z))


# Screen basis vectors on ground plane (matching look3d.py)
V_RIGHT = bear(315.0)  # (-0.7071, +0.7071, 0) -> screen right
V_AWAY = bear(225.0)   # (-0.7071, -0.7071, 0) -> screen up/away
V_UP = Vector((0.0, 0.0, 1.0))

# World layout: caster lower-left, target upper-right hovering at flyer height
P_CAST = -2.85 * V_RIGHT - 2.05 * V_AWAY
P_TGT_GND = 1.85 * V_RIGHT + 2.05 * V_AWAY
CASTER_H = 1.25
CASTER_R = 0.36
FLYER_H = 1.15
FLYER_R = 0.38
Z_FLY = 2.25  # Center height of hovering flyer (bottom at 1.675, ~1.35x caster height above ground)
P_TGT_FLY = P_TGT_GND + Vector((0.0, 0.0, Z_FLY))

DIR_GND = (P_TGT_GND - P_CAST).normalized()
SIDE_GND = V_UP.cross(DIR_GND).normalized()  # Left of cast line when looking from caster to target
DIST_GND = (P_TGT_GND - P_CAST).length


# ======================================================================================
# ANIMATION HELPERS
# ======================================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_key_scale(obj, frame, scale_vec, interp='BEZIER'):
    obj.scale = scale_vec
    obj.keyframe_insert(data_path="scale", frame=frame)


def set_key_loc(obj, frame, loc_vec):
    obj.location = loc_vec
    obj.keyframe_insert(data_path="location", frame=frame)


def set_key_rot(obj, frame, rot_euler):
    obj.rotation_euler = rot_euler
    obj.keyframe_insert(data_path="rotation_euler", frame=frame)


def set_key_color(obj, frame, rgba):
    obj.color = rgba
    obj.keyframe_insert(data_path="color", frame=frame)


def pop_scale_anim(obj, t_start, t_peak, target_scale, overshoot=1.18):
    """Pop object from 0 to target_scale with juicy overshoot bounce."""
    sx, sy, sz = target_scale
    set_key_scale(obj, max(1, t_start - 1), (0.0001, 0.0001, 0.0001))
    set_key_scale(obj, t_start, (0.0001, 0.0001, 0.0001))
    mid = t_start + max(1.0, (t_peak - t_start) * 0.65)
    set_key_scale(obj, mid, (sx * 1.06, sy * 1.06, sz * overshoot))
    set_key_scale(obj, t_peak, (sx, sy, sz))


def align_z_to_dir(direction, spin=0.0):
    """Return Euler rotation aligning local +Z to `direction`, rotated around local Z by `spin`."""
    d = direction.normalized()
    q = d.to_track_quat('Z', 'Y')
    m = q.to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, 'Z')
    return m.to_euler()


# ======================================================================================
# CYCLES CUDA + COMPOSITOR SETUP
# ======================================================================================
def setup_cycles_cuda(samples=32, res_x=960, res_y=540, transparent=False):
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
    sc.cycles.adaptive_threshold = 0.03
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    sc.cycles.max_bounces = 10
    sc.cycles.diffuse_bounces = 2
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 4
    sc.cycles.transparent_max_bounces = 32
    sc.cycles.volume_bounces = 0
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False

    sc.render.resolution_x = res_x
    sc.render.resolution_y = res_y
    sc.render.resolution_percentage = 100
    sc.render.fps = FPS
    sc.frame_start = 1
    sc.frame_end = TOTAL_FRAMES
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    sc.render.image_settings.compression = 15

    # Standard view transform keeps electric cyan-blue vivid while high-emission tips flare pure white!
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = -0.15

    world = bpy.data.worlds.new("World")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        if transparent:
            bg.inputs[0].default_value = (0.0, 0.0, 0.0, 1.0)
            bg.inputs[1].default_value = 0.0
        else:
            bg.inputs[0].default_value = (0.015, 0.035, 0.025, 1.0)
            bg.inputs[1].default_value = 0.35


def build_glare_chain(nt, src_socket):
    """Add dual Bloom + Fog Glow glare nodes for crisp electric-cyan ice glow."""
    g1 = nt.nodes.new('CompositorNodeGlare')
    g1.inputs['Type'].default_value = 'Bloom'
    g1.inputs['Quality'].default_value = 'High'
    g1.inputs['Threshold'].default_value = 1.05
    g1.inputs['Smoothness'].default_value = 0.25
    g1.inputs['Strength'].default_value = 0.58
    g1.inputs['Size'].default_value = 0.58
    g1.inputs['Tint'].default_value = (0.18, 0.72, 1.0, 1.0)

    g2 = nt.nodes.new('CompositorNodeGlare')
    g2.inputs['Type'].default_value = 'Fog Glow'
    g2.inputs['Quality'].default_value = 'High'
    g2.inputs['Threshold'].default_value = 1.85
    g2.inputs['Smoothness'].default_value = 0.30
    g2.inputs['Strength'].default_value = 0.45
    g2.inputs['Size'].default_value = 0.74
    g2.inputs['Tint'].default_value = (0.08, 0.58, 1.0, 1.0)

    nt.links.new(src_socket, g1.inputs['Image'])
    nt.links.new(g1.outputs['Image'], g2.inputs['Image'])
    return g2.outputs['Image']


def setup_compositor(mode, black_out_dir=None):
    sc = bpy.context.scene
    nt = bpy.data.node_groups.new('Comp', 'CompositorNodeTree')
    sc.compositing_node_group = nt
    nt.interface.new_socket(name='Image', in_out='OUTPUT', socket_type='NodeSocketColor')

    rl = nt.nodes.new('CompositorNodeRLayers')
    out = nt.nodes.new('NodeGroupOutput')

    if mode == 'film':
        glowed = build_glare_chain(nt, rl.outputs['Image'])
        nt.links.new(glowed, out.inputs['Image'])
    else:
        # VFX mode:
        # 1) Main output -> transparent RGBA (frames/)
        # Keep clean crisp alpha without black-fringe halo
        nt.links.new(rl.outputs['Image'], out.inputs['Image'])

        # 2) File Output -> pure black background + full Bloom/Fog Glow (frames-black/)
        ao = nt.nodes.new('CompositorNodeAlphaOver')
        ao.inputs['Background'].default_value = (0.0, 0.0, 0.0, 1.0)
        ao.inputs['Factor'].default_value = 1.0
        nt.links.new(rl.outputs['Image'], ao.inputs['Foreground'])

        glowed_black = build_glare_chain(nt, ao.outputs['Image'])

        fo = nt.nodes.new('CompositorNodeOutputFile')
        fo.name = "BlackFileOut"
        fo.directory = str(black_out_dir)
        fo.file_name = ""
        fo.format.media_type = 'IMAGE'
        fo.format.file_format = 'PNG'
        fo.format.color_mode = 'RGB'
        fo.format.compression = 15
        fo.file_output_items.clear()
        fo.file_output_items.new('RGBA', 'frame_0001')
        nt.links.new(glowed_black, fo.inputs[0])


def setup_camera_and_lights(include_env_lights=True):
    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new("Cam")
    cam_d.type = 'ORTHO'
    cam_d.ortho_scale = 13.0
    cam_d.clip_start = 0.1
    cam_d.clip_end = 80.0
    cam = bpy.data.objects.new("Cam", cam_d)
    sc.collection.objects.link(cam)

    el_rad = math.radians(EL_DEG)
    view = bear(BEARING_DEG, math.cos(el_rad), math.sin(el_rad))
    # Generous framing so towering Step-6 spires & airborne frost never clip top edge
    center = 0.5 * (P_CAST + P_TGT_GND) + 0.25 * V_RIGHT + Vector((0.0, 0.0, 2.08))
    cam.location = center + view * 24.0
    cam.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam

    # Main cool-neutral sun light (same bearing/elevation spirit as look3d.py: 112 deg, 46 deg up)
    sun_d = bpy.data.lights.new("Sun", 'SUN')
    sun_d.energy = 2.6 if include_env_lights else 1.8
    sun_d.color = (0.92, 0.97, 1.0)
    sun_d.angle = math.radians(8.0)
    sun = bpy.data.objects.new("Sun", sun_d)
    sc.collection.objects.link(sun)
    frm = bear(112.0, math.cos(math.radians(46.0)), math.sin(math.radians(46.0)))
    sun.rotation_euler = (-frm).to_track_quat('-Z', 'Y').to_euler()

    # Subtle cool rim sun from back-right so ice crystal bevels catch sparkling specular glints
    rim_d = bpy.data.lights.new("RimSun", 'SUN')
    rim_d.energy = 1.4
    rim_d.color = (0.55, 0.85, 1.0)
    rim_d.angle = math.radians(12.0)
    rim = bpy.data.objects.new("RimSun", rim_d)
    sc.collection.objects.link(rim)
    frm2 = bear(290.0, math.cos(math.radians(32.0)), math.sin(math.radians(32.0)))
    rim.rotation_euler = (-frm2).to_track_quat('-Z', 'Y').to_euler()

    return cam


# ======================================================================================
# MATERIALS
# ======================================================================================
def make_ground_material():
    mat = bpy.data.materials.new("MatGround")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    tex_c = nt.nodes.new('ShaderNodeTexCoord')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.8
    noise.inputs['Detail'].default_value = 5.0
    noise.inputs['Roughness'].default_value = 0.6

    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.022, 0.055, 0.018, 1.0)  # deep yard green
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.042, 0.095, 0.030, 1.0)  # rich dark grass green

    bsdf.inputs['Roughness'].default_value = 0.88
    bsdf.inputs['Specular IOR Level'].default_value = 0.15

    L = nt.links.new
    L(tex_c.outputs['Object'], noise.inputs['Vector'])
    L(noise.outputs['Fac'], ramp.inputs['Fac'])
    L(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    L(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def make_standin_material(name, base_rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (*base_rgb, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.35
    bsdf.inputs['Specular IOR Level'].default_value = 0.45
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def make_shadow_disc_material():
    mat = bpy.data.materials.new("MatShadowDisc")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    dark = nt.nodes.new('ShaderNodeBsdfDiffuse')
    dark.inputs['Color'].default_value = (0.005, 0.012, 0.006, 1.0)
    mix = nt.nodes.new('ShaderNodeMixShader')

    tc = nt.nodes.new('ShaderNodeTexCoord')
    grad = nt.nodes.new('ShaderNodeTexGradient')
    grad.gradient_type = 'QUADRATIC_SPHERE'
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1.0)

    L = nt.links.new
    L(tc.outputs['Object'], grad.inputs['Vector'])
    L(grad.outputs['Fac'], ramp.inputs['Fac'])
    L(ramp.outputs['Color'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(dark.outputs['BSDF'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_ice_crystal_material():
    """
    Glowing translucent faceted ice crystal shader with rich cobalt-to-cyan facet contrast,
    crisp white-cyan Fresnel edges & tips, and per-object top-down melt dissolve!
    Object.color channels:
        R = melt progress (0.0 = solid, 1.0 = fully dissolved from tip down)
        G = emission boost (0.0 = normal, >0 = pop flash)
        B = random seed offset
    """
    mat = bpy.data.materials.new("MatIceCrystal")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    geom = nt.nodes.new('ShaderNodeNewGeometry')
    sep_xyz = nt.nodes.new('ShaderNodeSeparateXYZ')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.34

    L(tc.outputs['Generated'], sep_xyz.inputs['Vector'])
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    # Facet directional contrast: Normal dot upper-left light vector so every flat face reads distinctly!
    dot_n = nt.nodes.new('ShaderNodeVectorMath')
    dot_n.operation = 'DOT_PRODUCT'
    dot_n.inputs[1].default_value = (-0.42, 0.52, 0.74)
    L(geom.outputs['Normal'], dot_n.inputs[0])

    facet_map = nt.nodes.new('ShaderNodeMapRange')
    facet_map.clamp = True
    facet_map.inputs['From Min'].default_value = -0.65
    facet_map.inputs['From Max'].default_value = 0.90
    facet_map.inputs['To Min'].default_value = 0.0
    facet_map.inputs['To Max'].default_value = 1.0
    L(dot_n.outputs['Value'], facet_map.inputs['Value'])

    # Internal crystal fracture noise
    noise_vein = nt.nodes.new('ShaderNodeTexNoise')
    noise_vein.inputs['Scale'].default_value = 6.0
    noise_vein.inputs['Detail'].default_value = 4.0
    noise_vein.inputs['Roughness'].default_value = 0.55
    L(tc.outputs['Object'], noise_vein.inputs['Vector'])

    # Combine height Z (55%) + facet lighting (45%) to drive rich glacial blue -> cyan color ramp
    z_w = nt.nodes.new('ShaderNodeMath')
    z_w.operation = 'MULTIPLY'
    z_w.inputs[1].default_value = 0.55
    L(sep_xyz.outputs['Z'], z_w.inputs[0])

    f_w = nt.nodes.new('ShaderNodeMath')
    f_w.operation = 'MULTIPLY'
    f_w.inputs[1].default_value = 0.45
    L(facet_map.outputs['Result'], f_w.inputs[0])

    grad_fac = nt.nodes.new('ShaderNodeMath')
    grad_fac.operation = 'ADD'
    L(z_w.outputs['Value'], grad_fac.inputs[0])
    L(f_w.outputs['Value'], grad_fac.inputs[1])

    col_ramp = nt.nodes.new('ShaderNodeValToRGB')
    cr = col_ramp.color_ramp
    cr.elements[0].position = 0.08
    cr.elements[0].color = (0.004, 0.09, 0.52, 1.0)    # deep glacial sapphire shadow facet
    e1 = cr.elements.new(0.42)
    e1.color = (0.015, 0.36, 0.92, 1.0)                # vibrant ice azure
    e2 = cr.elements.new(0.76)
    e2.color = (0.10, 0.72, 1.0, 1.0)                  # electric glacier cyan
    cr.elements[-1].position = 0.97
    cr.elements[-1].color = (0.68, 0.95, 1.0, 1.0)     # bright icy white-cyan peak
    L(grad_fac.outputs['Value'], col_ramp.inputs['Fac'])

    # Sharp Fresnel rim power (ONLY grazing edges flare bright cyan-white!)
    fres_pow = nt.nodes.new('ShaderNodeMath')
    fres_pow.operation = 'POWER'
    fres_pow.inputs[1].default_value = 2.6
    L(lw.outputs['Facing'], fres_pow.inputs[0])

    # Sharp tip glow (ONLY top 18% of crystal flares white-hot!)
    tip_pow = nt.nodes.new('ShaderNodeMath')
    tip_pow.operation = 'POWER'
    tip_pow.inputs[1].default_value = 4.5
    L(sep_xyz.outputs['Z'], tip_pow.inputs[0])

    # Edge/tip highlight factor = clamp(fres_pow * 0.85 + tip_pow * 0.9)
    hi_add = nt.nodes.new('ShaderNodeMath')
    hi_add.operation = 'ADD'
    hi_add.use_clamp = True
    L(fres_pow.outputs['Value'], hi_add.inputs[0])
    L(tip_pow.outputs['Value'], hi_add.inputs[1])

    edge_col_mix = nt.nodes.new('ShaderNodeMix')
    edge_col_mix.data_type = 'RGBA'
    edge_col_mix.inputs['B'].default_value = (0.78, 0.97, 1.0, 1.0)
    L(hi_add.outputs['Value'], edge_col_mix.inputs['Factor'])
    L(col_ramp.outputs['Color'], edge_col_mix.inputs['A'])

    # Controlled emission so bodies stay RICH BLUE-CYAN while edges & tips blaze for Bloom!
    # em = 0.42 + 0.55*facet + 0.45*vein + 2.4*fres_pow + 2.8*tip_pow
    f_em = nt.nodes.new('ShaderNodeMath')
    f_em.operation = 'MULTIPLY'
    f_em.inputs[1].default_value = 0.55
    L(facet_map.outputs['Result'], f_em.inputs[0])

    v_em = nt.nodes.new('ShaderNodeMath')
    v_em.operation = 'MULTIPLY'
    v_em.inputs[1].default_value = 0.42
    L(noise_vein.outputs['Fac'], v_em.inputs[0])

    fr_em = nt.nodes.new('ShaderNodeMath')
    fr_em.operation = 'MULTIPLY'
    fr_em.inputs[1].default_value = 2.35
    L(fres_pow.outputs['Value'], fr_em.inputs[0])

    tp_em = nt.nodes.new('ShaderNodeMath')
    tp_em.operation = 'MULTIPLY'
    tp_em.inputs[1].default_value = 2.95
    L(tip_pow.outputs['Value'], tp_em.inputs[0])

    s1 = nt.nodes.new('ShaderNodeMath')
    s1.operation = 'ADD'
    s1.inputs[0].default_value = 0.42
    L(f_em.outputs['Value'], s1.inputs[1])

    s2 = nt.nodes.new('ShaderNodeMath')
    s2.operation = 'ADD'
    L(s1.outputs['Value'], s2.inputs[0])
    L(v_em.outputs['Value'], s2.inputs[1])

    s3 = nt.nodes.new('ShaderNodeMath')
    s3.operation = 'ADD'
    L(s2.outputs['Value'], s3.inputs[0])
    L(fr_em.outputs['Value'], s3.inputs[1])

    s4 = nt.nodes.new('ShaderNodeMath')
    s4.operation = 'ADD'
    L(s3.outputs['Value'], s4.inputs[0])
    L(tp_em.outputs['Value'], s4.inputs[1])

    # Apply per-object boost (G channel): strength * (1 + 0.5 * G)
    g_half = nt.nodes.new('ShaderNodeMath')
    g_half.operation = 'MULTIPLY'
    g_half.inputs[1].default_value = 0.45
    L(sep_col.outputs['Green'], g_half.inputs[0])

    boost_add = nt.nodes.new('ShaderNodeMath')
    boost_add.operation = 'ADD'
    boost_add.inputs[0].default_value = 1.0
    L(g_half.outputs['Value'], boost_add.inputs[1])

    em_base = nt.nodes.new('ShaderNodeMath')
    em_base.operation = 'MULTIPLY'
    L(s4.outputs['Value'], em_base.inputs[0])
    L(boost_add.outputs['Value'], em_base.inputs[1])

    # ---- Step 7 Top-Down Melt / Dissolve (driven by R channel = melt 0..1) ----
    noise_melt = nt.nodes.new('ShaderNodeTexNoise')
    noise_melt.inputs['Scale'].default_value = 6.5
    noise_melt.inputs['Detail'].default_value = 4.0
    L(tc.outputs['Generated'], noise_melt.inputs['Vector'])

    n_sub = nt.nodes.new('ShaderNodeMath')
    n_sub.operation = 'SUBTRACT'
    n_sub.inputs[1].default_value = 0.5
    L(noise_melt.outputs['Fac'], n_sub.inputs[0])

    n_amp = nt.nodes.new('ShaderNodeMath')
    n_amp.operation = 'MULTIPLY'
    n_amp.inputs[1].default_value = 0.30
    L(n_sub.outputs['Value'], n_amp.inputs[0])

    h_eff = nt.nodes.new('ShaderNodeMath')
    h_eff.operation = 'ADD'
    L(sep_xyz.outputs['Z'], h_eff.inputs[0])
    L(n_amp.outputs['Value'], h_eff.inputs[1])

    m_mul = nt.nodes.new('ShaderNodeMath')
    m_mul.operation = 'MULTIPLY'
    m_mul.inputs[1].default_value = 1.54
    L(sep_col.outputs['Red'], m_mul.inputs[0])

    cut = nt.nodes.new('ShaderNodeMath')
    cut.operation = 'SUBTRACT'
    cut.inputs[0].default_value = 1.24
    L(m_mul.outputs['Value'], cut.inputs[1])

    is_melted = nt.nodes.new('ShaderNodeMath')
    is_melted.operation = 'GREATER_THAN'
    L(h_eff.outputs['Value'], is_melted.inputs[0])
    L(cut.outputs['Value'], is_melted.inputs[1])

    diff = nt.nodes.new('ShaderNodeMath')
    diff.operation = 'SUBTRACT'
    L(cut.outputs['Value'], diff.inputs[0])
    L(h_eff.outputs['Value'], diff.inputs[1])

    rim_map = nt.nodes.new('ShaderNodeMapRange')
    rim_map.clamp = True
    rim_map.inputs['From Min'].default_value = 0.0
    rim_map.inputs['From Max'].default_value = 0.16
    rim_map.inputs['To Min'].default_value = 1.0
    rim_map.inputs['To Max'].default_value = 0.0
    L(diff.outputs['Value'], rim_map.inputs['Value'])

    melt_active = nt.nodes.new('ShaderNodeMath')
    melt_active.operation = 'GREATER_THAN'
    melt_active.inputs[1].default_value = 0.01
    L(sep_col.outputs['Red'], melt_active.inputs[0])

    melt_rim = nt.nodes.new('ShaderNodeMath')
    melt_rim.operation = 'MULTIPLY'
    L(rim_map.outputs['Result'], melt_rim.inputs[0])
    L(melt_active.outputs['Value'], melt_rim.inputs[1])

    melt_rim_em = nt.nodes.new('ShaderNodeMath')
    melt_rim_em.operation = 'MULTIPLY'
    melt_rim_em.inputs[1].default_value = 6.5
    L(melt_rim.outputs['Value'], melt_rim_em.inputs[0])

    em_total = nt.nodes.new('ShaderNodeMath')
    em_total.operation = 'ADD'
    L(em_base.outputs['Value'], em_total.inputs[0])
    L(melt_rim_em.outputs['Value'], em_total.inputs[1])

    em_col_final = nt.nodes.new('ShaderNodeMix')
    em_col_final.data_type = 'RGBA'
    em_col_final.inputs['B'].default_value = (0.82, 0.98, 1.0, 1.0)
    L(melt_rim.outputs['Value'], em_col_final.inputs['Factor'])
    L(edge_col_mix.outputs['Result'], em_col_final.inputs['A'])

    # Surface: glossy crystalline Principled mixed subtly with blue Transparent + Emission
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = 0.08
    bsdf.inputs['IOR'].default_value = 1.31
    bsdf.inputs['Specular IOR Level'].default_value = 0.90
    bsdf.inputs['Coat Weight'].default_value = 0.80
    bsdf.inputs['Coat Roughness'].default_value = 0.04
    L(col_ramp.outputs['Color'], bsdf.inputs['Base Color'])

    transp_ice = nt.nodes.new('ShaderNodeBsdfTransparent')
    transp_ice.inputs['Color'].default_value = (0.18, 0.62, 0.98, 1.0)

    mix_translucent = nt.nodes.new('ShaderNodeMixShader')
    mix_translucent.inputs['Fac'].default_value = 0.22
    L(bsdf.outputs['BSDF'], mix_translucent.inputs[1])
    L(transp_ice.outputs['BSDF'], mix_translucent.inputs[2])

    emission = nt.nodes.new('ShaderNodeEmission')
    L(em_col_final.outputs['Result'], emission.inputs['Color'])
    L(em_total.outputs['Value'], emission.inputs['Strength'])

    add_em = nt.nodes.new('ShaderNodeAddShader')
    L(mix_translucent.outputs['Shader'], add_em.inputs[0])
    L(emission.outputs['Emission'], add_em.inputs[1])

    transp_gone = nt.nodes.new('ShaderNodeBsdfTransparent')
    transp_gone.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)

    mix_melt = nt.nodes.new('ShaderNodeMixShader')
    L(is_melted.outputs['Value'], mix_melt.inputs['Fac'])
    L(add_em.outputs['Shader'], mix_melt.inputs[1])
    L(transp_gone.outputs['BSDF'], mix_melt.inputs[2])

    L(mix_melt.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_crack_material():
    """
    Glowing floor crack fissure material.
    UV.x = distance along branch from center (0..1)
    Object.color.R = reveal progress (0..1)
    Object.color.G = brightness / fade (0..1)
    """
    mat = bpy.data.materials.new("MatFloorCrack")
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

    # Reveal mask: UV.x <= reveal_progress (R)
    vis = nt.nodes.new('ShaderNodeMath')
    vis.operation = 'LESS_THAN'
    L(sep_uv.outputs['X'], vis.inputs[0])
    L(sep_col.outputs['Red'], vis.inputs[1])

    # Multiply by fade (G)
    alpha = nt.nodes.new('ShaderNodeMath')
    alpha.operation = 'MULTIPLY'
    L(vis.outputs['Value'], alpha.inputs[0])
    L(sep_col.outputs['Green'], alpha.inputs[1])

    # Color & strength taper from center (electric white-cyan) to tip (deep electric ice blue)
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.35, 0.88, 1.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (0.02, 0.45, 1.0, 1.0)
    L(sep_uv.outputs['X'], ramp.inputs['Fac'])

    strength_map = nt.nodes.new('ShaderNodeMapRange')
    strength_map.inputs['From Min'].default_value = 0.0
    strength_map.inputs['From Max'].default_value = 1.0
    strength_map.inputs['To Min'].default_value = 4.2
    strength_map.inputs['To Max'].default_value = 2.0
    L(sep_uv.outputs['X'], strength_map.inputs['Value'])

    str_fade = nt.nodes.new('ShaderNodeMath')
    str_fade.operation = 'MULTIPLY'
    L(strength_map.outputs['Result'], str_fade.inputs[0])
    L(sep_col.outputs['Green'], str_fade.inputs[1])

    em = nt.nodes.new('ShaderNodeEmission')
    L(ramp.outputs['Color'], em.inputs['Color'])
    L(str_fade.outputs['Value'], em.inputs['Strength'])

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(alpha.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_frost_ring_material():
    """Glowing fractured ice shockwave ring on the ground around target."""
    mat = bpy.data.materials.new("MatFrostRing")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    # Radial distance from center of disc (Object coords in [-1, 1])
    vlen = nt.nodes.new('ShaderNodeVectorMath')
    vlen.operation = 'LENGTH'
    L(tc.outputs['Object'], vlen.inputs[0])

    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 5.0
    noise.inputs['Detail'].default_value = 5.0
    L(tc.outputs['Object'], noise.inputs['Vector'])

    # Ring profile: bright ring around r=0.55..0.85 plus soft inner icy glow
    ring_ramp = nt.nodes.new('ShaderNodeValToRGB')
    cr = ring_ramp.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.35, 0.35, 0.35, 1.0)
    e1 = cr.elements.new(0.45)
    e1.color = (0.20, 0.20, 0.20, 1.0)
    e2 = cr.elements.new(0.72)
    e2.color = (0.90, 0.90, 0.90, 1.0)
    cr.elements[-1].position = 0.98
    cr.elements[-1].color = (0.0, 0.0, 0.0, 1.0)
    L(vlen.outputs['Value'], ring_ramp.inputs['Fac'])

    mod = nt.nodes.new('ShaderNodeMath')
    mod.operation = 'MULTIPLY'
    L(ring_ramp.outputs['Color'], mod.inputs[0])
    L(noise.outputs['Fac'], mod.inputs[1])

    alpha = nt.nodes.new('ShaderNodeMath')
    alpha.operation = 'MULTIPLY'
    L(mod.outputs['Value'], alpha.inputs[0])
    L(sep_col.outputs['Red'], alpha.inputs[1])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.22, 0.78, 1.0, 1.0)
    em.inputs['Strength'].default_value = 5.5

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(alpha.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_emissive_fx_material(name, color_rgba, strength):
    """Simple bright emissive material driven by Object.color.R for opacity/fade."""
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


def make_debris_material():
    """Frosted icy-blue rock/ice chunks kicked up in Step 5."""
    mat = bpy.data.materials.new("MatDebrisChunk")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (0.02, 0.25, 0.68, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.22

    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.42

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.10, 0.72, 1.0, 1.0)
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = 2.4
    L(lw.outputs['Facing'], mul.inputs[0])
    L(mul.outputs['Value'], em.inputs['Strength'])

    add = nt.nodes.new('ShaderNodeAddShader')
    L(bsdf.outputs['BSDF'], add.inputs[0])
    L(em.outputs['Emission'], add.inputs[1])
    L(add.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_mist_material():
    """Soft feathery frosted mist cloud puff (no hard edges!). Object.color.R = opacity."""
    mat = bpy.data.materials.new("MatFrostMist")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    obj_info = nt.nodes.new('ShaderNodeObjectInfo')
    sep_col = nt.nodes.new('ShaderNodeSeparateColor')
    L(obj_info.outputs['Color'], sep_col.inputs['Color'])

    # Soft radial sphere falloff from center of billboard quad (Object coords [-1, 1])
    vlen = nt.nodes.new('ShaderNodeVectorMath')
    vlen.operation = 'LENGTH'
    L(tc.outputs['Object'], vlen.inputs[0])

    rad_map = nt.nodes.new('ShaderNodeMapRange')
    rad_map.interpolation_type = 'SMOOTHERSTEP'
    rad_map.clamp = True
    rad_map.inputs['From Min'].default_value = 0.1
    rad_map.inputs['From Max'].default_value = 0.95
    rad_map.inputs['To Min'].default_value = 1.0
    rad_map.inputs['To Max'].default_value = 0.0
    L(vlen.outputs['Value'], rad_map.inputs['Value'])

    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 2.6
    noise.inputs['Detail'].default_value = 4.0
    noise.inputs['Roughness'].default_value = 0.55
    L(tc.outputs['Object'], noise.inputs['Vector'])

    n_map = nt.nodes.new('ShaderNodeMapRange')
    n_map.clamp = True
    n_map.inputs['From Min'].default_value = 0.28
    n_map.inputs['From Max'].default_value = 0.80
    n_map.inputs['To Min'].default_value = 0.0
    n_map.inputs['To Max'].default_value = 1.0
    L(noise.outputs['Fac'], n_map.inputs['Value'])

    m1 = nt.nodes.new('ShaderNodeMath')
    m1.operation = 'MULTIPLY'
    L(rad_map.outputs['Result'], m1.inputs[0])
    L(n_map.outputs['Result'], m1.inputs[1])

    m2 = nt.nodes.new('ShaderNodeMath')
    m2.operation = 'MULTIPLY'
    L(m1.outputs['Value'], m2.inputs[0])
    L(sep_col.outputs['Red'], m2.inputs[1])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.10, 0.62, 1.0, 1.0)
    em.inputs['Strength'].default_value = 1.05

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(m2.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


def make_charge_halo_material():
    """Soft glowing radial halo sphere for Step 1 charge-up core."""
    mat = bpy.data.materials.new("MatChargeHalo")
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

    # Center-bright, edge-soft falloff: (1 - Facing)^2.2
    inv = nt.nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    L(lw.outputs['Facing'], inv.inputs[1])

    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 2.4
    L(inv.outputs['Value'], pw.inputs[0])

    alpha = nt.nodes.new('ShaderNodeMath')
    alpha.operation = 'MULTIPLY'
    L(pw.outputs['Value'], alpha.inputs[0])
    L(sep_col.outputs['Red'], alpha.inputs[1])

    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (0.06, 0.62, 1.0, 1.0)
    em.inputs['Strength'].default_value = 3.2

    transp = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    L(alpha.outputs['Value'], mix.inputs['Fac'])
    L(transp.outputs['BSDF'], mix.inputs[1])
    L(em.outputs['Emission'], mix.inputs[2])
    L(mix.outputs['Shader'], out.inputs['Surface'])
    return mat


# ======================================================================================
# PROCEDURAL MESH BUILDERS
# ======================================================================================
def build_capsule_mesh(name, radius, height, segs=24, rings=10):
    """Smooth standing capsule from z=0 to z=height."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    cyl_h = max(0.05, height - 2.0 * radius)
    # Create UV sphere and stretch top/bottom hemispheres apart
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings * 2, radius=radius)
    for v in bm.verts:
        if v.co.z > 0.0001:
            v.co.z += cyl_h * 0.5
        elif v.co.z < -0.0001:
            v.co.z -= cyl_h * 0.5
        v.co.z += height * 0.5
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def build_spike_mesh(name, rng, sides=5, kink=0.06, add_spur=False):
    """
    Faceted asymmetric 3D ice crystal spike with origin at base (z=0), buried root (z=-0.16),
    and razor-sharp tip at z=1.0. Flat-shaded for crisp crystal facets.
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    def add_crystal_shaft(bm_target, base_r, h_scale, offset_xy, tilt_vec, n_sides, twist_amt):
        # Rings: root, base, lower-mid, upper-mid, tip
        z_levels = [-0.16 * h_scale, 0.06 * h_scale, 0.38 * h_scale, 0.74 * h_scale]
        r_scales = [0.78, 1.0, 0.80, 0.36]
        # Asymmetric irregular radii per side for chiseled crystal look
        side_r = [base_r * rng.uniform(0.76, 1.24) for _ in range(n_sides)]
        ring_verts = []
        for lvl_i, (z, rs) in enumerate(zip(z_levels, r_scales)):
            t = max(0.0, z / h_scale)
            cx = offset_xy[0] + tilt_vec[0] * t + kink * math.sin(t * math.pi) * rng.uniform(-1, 1)
            cy = offset_xy[1] + tilt_vec[1] * t + kink * math.sin(t * math.pi) * rng.uniform(-1, 1)
            ang_off = twist_amt * t
            verts = []
            for s in range(n_sides):
                ang = (2.0 * math.pi * s / n_sides) + ang_off
                rr = side_r[s] * rs
                v = bm_target.verts.new((cx + rr * math.cos(ang), cy + rr * math.sin(ang), z))
                verts.append(v)
            ring_verts.append(verts)

        # Cap bottom
        bm_target.faces.new(list(reversed(ring_verts[0])))
        # Connect side rings
        for r_i in range(len(ring_verts) - 1):
            r0 = ring_verts[r_i]
            r1 = ring_verts[r_i + 1]
            for s in range(n_sides):
                s_next = (s + 1) % n_sides
                bm_target.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
        # Tip vertex
        tip = bm_target.verts.new((
            offset_xy[0] + tilt_vec[0] + rng.uniform(-0.02, 0.02),
            offset_xy[1] + tilt_vec[1] + rng.uniform(-0.02, 0.02),
            1.0 * h_scale,
        ))
        top_ring = ring_verts[-1]
        for s in range(n_sides):
            s_next = (s + 1) % n_sides
            bm_target.faces.new((top_ring[s], top_ring[s_next], tip))

    add_crystal_shaft(
        bm,
        base_r=0.22,
        h_scale=1.0,
        offset_xy=(0.0, 0.0),
        tilt_vec=(rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05)),
        n_sides=sides,
        twist_amt=rng.uniform(-0.22, 0.22),
    )

    if add_spur:
        ang = rng.uniform(0, 2 * math.pi)
        add_crystal_shaft(
            bm,
            base_r=0.13,
            h_scale=rng.uniform(0.45, 0.65),
            offset_xy=(0.08 * math.cos(ang), 0.08 * math.sin(ang)),
            tilt_vec=(0.24 * math.cos(ang), 0.24 * math.sin(ang)),
            n_sides=4,
            twist_amt=0.1,
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_shard_mesh(name, rng):
    """Sharp irregular faceted crystal shard for Step 7 shatter."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    sx = rng.uniform(0.45, 0.85)
    sy = rng.uniform(0.35, 0.70)
    sz = rng.uniform(1.3, 2.2)
    for v in bm.verts:
        v.co.x *= sx * rng.uniform(0.7, 1.3)
        v.co.y *= sy * rng.uniform(0.7, 1.3)
        v.co.z *= sz * rng.uniform(0.75, 1.25)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_chunk_mesh(name, rng):
    """Angular faceted ice/ground debris chunk for Step 5."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in bm.verts:
        v.co.x *= rng.uniform(0.6, 1.35)
        v.co.y *= rng.uniform(0.6, 1.35)
        v.co.z *= rng.uniform(0.45, 1.05)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    return mesh


def build_sparkle_mesh(name):
    """Crisp 3D 4-point star glint (two crossed thin octahedra) so it reads from any camera angle."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    pts = [
        (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0),
        (0.0, 1.0, 0.0), (0.0, -1.0, 0.0),
        (0.0, 0.0, 1.0), (0.0, 0.0, -1.0),
    ]
    c = 0.22
    # Create an elongated star-octahedron by pulling 6 axis tips out
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=c)
    for px, py, pz in pts:
        # Add small sharp pyramid along each axis
        tip = bm.verts.new((px, py, pz))
        # Find 4 nearest base verts or just build clean 4-face pyramid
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


def build_crack_network_mesh(name, rng, n_branches=14, max_radius=2.35):
    """
    Build a jagged branching radial floor crack network at z=0 with UV.x = radial progress (0..1).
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
                tng = (points[i + 1] - pt)
            else:
                tng = (pt - points[i - 1])
            if tng.length < 1e-5:
                tng = Vector((1, 0, 0))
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
        base_ang = (2.0 * math.pi * b / n_branches) + rng.uniform(-0.18, 0.18)
        r_end = max_radius * rng.uniform(0.68, 1.14)
        n_seg = rng.randint(6, 9)
        pts = []
        ws = []
        us = []
        ang = base_ang
        r_curr = 0.12
        for s in range(n_seg + 1):
            frac = s / n_seg
            r_curr = 0.12 + (r_end - 0.12) * frac
            ang += rng.uniform(-0.24, 0.24) * (0.5 + 0.5 * frac)
            pts.append(Vector((r_curr * math.cos(ang), r_curr * math.sin(ang), 0.0)))
            ws.append(0.115 * (1.0 - 0.80 * frac))
            us.append(frac)
        add_ribbon(pts, ws, us)

        # Forked secondary sub-branch(es)
        for fork_idx in [rng.randint(2, n_seg - 2)]:
            f_start = pts[fork_idx]
            f_u0 = us[fork_idx]
            f_ang = ang + rng.choice([-1, 1]) * rng.uniform(0.35, 0.78)
            f_len = r_end * rng.uniform(0.32, 0.55)
            f_pts = [f_start]
            f_ws = [ws[fork_idx] * 0.78]
            f_us = [f_u0]
            p_c = f_start.copy()
            for fs in range(1, 5):
                ff = fs / 4.0
                f_ang += rng.uniform(-0.24, 0.24)
                p_c = p_c + Vector((math.cos(f_ang), math.sin(f_ang), 0.0)) * (f_len / 4.0)
                f_pts.append(p_c.copy())
                f_ws.append(ws[fork_idx] * 0.78 * (1.0 - 0.82 * ff))
                f_us.append(min(1.0, f_u0 + (1.0 - f_u0) * ff))
            add_ribbon(f_pts, f_ws, f_us)

    # Jagged concentric fracture ring connecting cracks around r ~ 1.05 & r ~ 1.65
    for ring_rad, ring_u in [(1.05, 0.40), (1.68, 0.72)]:
        n_ring = 30
        r_pts, r_ws, r_us = [], [], []
        for i in range(n_ring + 1):
            a = 2.0 * math.pi * i / n_ring
            rr = ring_rad + rng.uniform(-0.18, 0.18)
            r_pts.append(Vector((rr * math.cos(a), rr * math.sin(a), 0.002)))
            r_ws.append(rng.uniform(0.032, 0.062))
            r_us.append(ring_u)
        add_ribbon(r_pts, r_ws, r_us)

    bm.to_mesh(mesh)
    bm.free()
    return mesh


def build_unit_quad_mesh(name):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    v0 = bm.verts.new((-1, -1, 0))
    v1 = bm.verts.new((1, -1, 0))
    v2 = bm.verts.new((1, 1, 0))
    v3 = bm.verts.new((-1, 1, 0))
    bm.faces.new((v0, v1, v2, v3))
    bm.to_mesh(mesh)
    bm.free()
    return mesh


# ======================================================================================
# SCENE BUILDER (ALL 8 STEPS)
# ======================================================================================
def build_scene(variant, mode, seed=42):
    rng = random.Random(seed)
    sc = bpy.context.scene
    col = sc.collection

    # Shared materials
    mat_ice = make_ice_crystal_material()
    mat_crack = make_crack_material()
    mat_frost_ring = make_frost_ring_material()
    mat_debris = make_debris_material()
    mat_mist = make_mist_material()
    mat_charge_halo = make_charge_halo_material()
    mat_spark_cyan = make_emissive_fx_material("MatSparkCyan", (0.06, 0.72, 1.0, 1.0), 4.2)
    mat_spark_white = make_emissive_fx_material("MatSparkWhite", (0.72, 0.96, 1.0, 1.0), 5.5)
    mat_snow = make_emissive_fx_material("MatSnowflake", (0.55, 0.90, 1.0, 1.0), 2.2)
    mat_shard = make_emissive_fx_material("MatShatterShard", (0.08, 0.68, 1.0, 1.0), 3.4)

    # ------------------------------------------------------------------
    # ENVIRONMENT & STAND-INS (film mode only)
    # ------------------------------------------------------------------
    if mode == 'film':
        # Dark-green grass ground plane
        bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0))
        gnd = bpy.context.active_object
        gnd.name = "Ground"
        gnd.data.materials.append(make_ground_material())

        # Caster stand-in (warm orange capsule on lower-left)
        cast_mesh = build_capsule_mesh("CasterMesh", CASTER_R, CASTER_H)
        caster = bpy.data.objects.new("Caster", cast_mesh)
        caster.location = P_CAST
        caster.data.materials.append(make_standin_material("MatCaster", (0.85, 0.36, 0.08)))
        col.objects.link(caster)

        # Flying target stand-in (purple capsule hovering at flyer height)
        fly_mesh = build_capsule_mesh("FlyerMesh", FLYER_R, FLYER_H)
        flyer = bpy.data.objects.new("Flyer", fly_mesh)
        flyer.location = P_TGT_GND + Vector((0.0, 0.0, Z_FLY - FLYER_H * 0.5))
        flyer.data.materials.append(make_standin_material("MatFlyer", (0.30, 0.14, 0.78)))
        col.objects.link(flyer)
        # Subtle hovering bob + hit recoil at Step 6
        base_z = Z_FLY - FLYER_H * 0.5
        for f in range(1, TOTAL_FRAMES + 1, 3):
            bob = 0.07 * math.sin(2.0 * math.pi * f / 36.0)
            recoil = Vector((0, 0, 0))
            if 30 <= f <= 40:
                p = math.sin(math.pi * (f - 30) / 10.0)
                recoil = DIR_GND * (0.14 * p) + Vector((0, 0, 0.12 * p))
            set_key_loc(flyer, f, P_TGT_GND + Vector((0.0, 0.0, base_z + bob)) + recoil)

        # Soft ground shadow under flyer so altitude is unmistakable
        sh_quad = build_unit_quad_mesh("ShadowQuad")
        sh_obj = bpy.data.objects.new("FlyerShadow", sh_quad)
        sh_obj.location = P_TGT_GND + Vector((0.0, 0.0, 0.004))
        sh_obj.scale = (0.68, 0.68, 1.0)
        sh_obj.data.materials.append(make_shadow_disc_material())
        col.objects.link(sh_obj)

        # Subtle ground shadow under caster
        sh_cast = bpy.data.objects.new("CasterShadow", sh_quad)
        sh_cast.location = P_CAST + Vector((0.0, 0.0, 0.004))
        sh_cast.scale = (0.58, 0.58, 1.0)
        sh_cast.data.materials.append(make_shadow_disc_material())
        col.objects.link(sh_cast)

    # ------------------------------------------------------------------
    # STEP 1: CHARGE UP AT CASTER'S HAND (frames 1..13, peak f8..f10, burst f11)
    # ------------------------------------------------------------------
    p_hand = P_CAST + DIR_GND * 0.62 + Vector((0.0, 0.0, 0.78))
    sparkle_mesh = build_sparkle_mesh("SparkleMesh")

    # Crisp glowing star core at caster's hand
    core = bpy.data.objects.new("ChargeCore", sparkle_mesh)
    core.location = p_hand
    core.data.materials.append(mat_spark_white)
    col.objects.link(core)
    set_key_scale(core, 1, (0.02, 0.02, 0.02))
    set_key_scale(core, 5, (0.12, 0.12, 0.12))
    set_key_scale(core, 8, (0.19, 0.19, 0.19))
    set_key_scale(core, 10, (0.25, 0.25, 0.25))
    set_key_scale(core, 11, (0.48, 0.48, 0.48))  # burst star flash!
    set_key_scale(core, 13, (0.0001, 0.0001, 0.0001))
    set_key_rot(core, 1, Euler((0.0, 0.0, 0.0)))
    set_key_rot(core, 12, Euler((0.6, 1.2, 2.2)))
    set_key_color(core, 1, (0.0, 0.0, 0.0, 1.0))
    set_key_color(core, 3, (0.95, 0.0, 0.0, 1.0))
    set_key_color(core, 11, (1.0, 0.0, 0.0, 1.0))
    set_key_color(core, 13, (0.0, 0.0, 0.0, 1.0))

    # Rich translucent electric-cyan magic aura around caster's hand
    halo_mesh = bpy.data.meshes.new("ChargeHaloMesh")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0)
    bm.to_mesh(halo_mesh)
    bm.free()
    for p in halo_mesh.polygons:
        p.use_smooth = True

    halo = bpy.data.objects.new("ChargeHalo", halo_mesh)
    halo.location = p_hand
    halo.data.materials.append(mat_charge_halo)
    col.objects.link(halo)
    set_key_scale(halo, 1, (0.05, 0.05, 0.05))
    set_key_scale(halo, 8, (0.44, 0.44, 0.44))
    set_key_scale(halo, 10, (0.52, 0.52, 0.52))
    set_key_scale(halo, 11, (0.88, 0.88, 0.88))  # burst halo!
    set_key_scale(halo, 14, (0.0001, 0.0001, 0.0001))
    set_key_color(halo, 1, (0.0, 0.0, 0.0, 1.0))
    set_key_color(halo, 4, (0.36, 0.0, 0.0, 1.0))
    set_key_color(halo, 8, (0.48, 0.0, 0.0, 1.0))
    set_key_color(halo, 11, (0.80, 0.0, 0.0, 1.0))
    set_key_color(halo, 14, (0.0, 0.0, 0.0, 1.0))

    # Dynamic icy point light at caster hand during charge (illuminates caster & grass in film mode)
    if mode == 'film':
        pl_d = bpy.data.lights.new("ChargeLight", 'POINT')
        pl_d.color = (0.15, 0.72, 1.0)
        pl_d.shadow_soft_size = 0.25
        pl = bpy.data.objects.new("ChargeLight", pl_d)
        pl.location = p_hand
        col.objects.link(pl)
        for f, e in [(1, 0.0), (5, 18.0), (8, 45.0), (11, 110.0), (15, 0.0)]:
            pl_d.energy = e
            pl_d.keyframe_insert(data_path="energy", frame=f)

    # Swirling inward-converging fine magic sparks (64 crisp electric-cyan & white glints!)
    for i in range(64):
        sp = bpy.data.objects.new(f"ChargeSpark_{i:02d}", sparkle_mesh)
        sp.data.materials.append(mat_spark_white if i % 5 == 0 else mat_spark_cyan)
        col.objects.link(sp)

        theta = rng.uniform(0.0, 2.0 * math.pi)
        phi = rng.uniform(-0.60, 0.85)
        r_init = rng.uniform(0.62, 1.38)
        sz = rng.uniform(0.026, 0.062)

        t0 = rng.randint(1, 3)
        for f in range(t0, 11):
            u = (f - t0) / max(1.0, (10.5 - t0))
            r = r_init * ((1.0 - 0.84 * u) ** 1.05) + 0.12
            ang = theta + u * rng.uniform(1.4, 2.5)
            z_off = r * math.sin(phi) * (1.0 - 0.35 * u)
            pos = p_hand + Vector((r * math.cos(ang), r * math.sin(ang), z_off))
            set_key_loc(sp, f, pos)
            s_cur = sz * (0.55 + 0.65 * math.sin(u * math.pi))
            set_key_scale(sp, f, (s_cur, s_cur, s_cur * 1.9))
            set_key_rot(sp, f, align_z_to_dir((p_hand - pos).normalized()))
        # Burst outward at f11 -> f14
        b_dir = Vector((math.cos(theta), math.sin(theta), rng.uniform(-0.25, 0.75))).normalized()
        set_key_loc(sp, 11, p_hand + b_dir * 0.28)
        set_key_loc(sp, 13, p_hand + b_dir * rng.uniform(0.90, 1.45))
        set_key_scale(sp, 11, (sz * 1.15, sz * 1.15, sz * 2.4))
        set_key_scale(sp, 14, (0.0001, 0.0001, 0.0001))
        set_key_scale(sp, max(1, t0 - 1), (0.0001, 0.0001, 0.0001))
        set_key_color(sp, 1, (1.0, 0.0, 0.0, 1.0))

    # ------------------------------------------------------------------
    # PRE-BUILD 5 PROCEDURAL CRYSTAL SPIKE ARCHETYPES
    # ------------------------------------------------------------------
    spike_meshes = [
        build_spike_mesh("SpikeArchetype_0", rng, sides=5, kink=0.05, add_spur=False),
        build_spike_mesh("SpikeArchetype_1", rng, sides=6, kink=0.07, add_spur=False),
        build_spike_mesh("SpikeArchetype_2", rng, sides=5, kink=0.06, add_spur=True),
        build_spike_mesh("SpikeArchetype_3", rng, sides=4, kink=0.04, add_spur=False),
        build_spike_mesh("SpikeArchetype_4", rng, sides=6, kink=0.08, add_spur=True),
    ]

    # Store spike anchor info so Step 7 shatter shards spawn right from the spikes!
    spike_records = []  # list of (pos_world, height, t_melt_start, is_finish)

    # Path function for Variant A vs Variant B
    p_ridge_start = P_CAST + DIR_GND * 0.55 + Vector((0.0, 0.0, 0.0 if variant == 'A' else 0.14))
    if variant == 'A':
        p_ridge_end = P_TGT_GND - DIR_GND * 0.35
    else:
        # End just before flyer's front-lower rim so purple flyer stays visibly perched at the crest!
        p_ridge_end = P_TGT_FLY - DIR_GND * 0.72 - Vector((0.0, 0.0, 0.38))

    ridge_vec = p_ridge_end - p_ridge_start
    ridge_dir = ridge_vec.normalized()
    # Local "up" perpendicular to the ridge path (vertical for A, tilted perp for B)
    ridge_side = V_UP.cross(ridge_dir).normalized()
    ridge_up = ridge_dir.cross(ridge_side).normalized()

    def add_spike(name, pos, direction, radius_scale, height, t_pop_start, t_pop_dur, t_melt_start, t_melt_dur, is_finish=False):
        mesh = rng.choice(spike_meshes)
        ob = bpy.data.objects.new(name, mesh)
        ob.data = mesh
        if not ob.data.materials:
            ob.data.materials.append(mat_ice)
        ob.location = pos
        ob.rotation_euler = align_z_to_dir(direction, spin=rng.uniform(0, 2 * math.pi))
        col.objects.link(ob)

        # Pop-out animation (overshoot!)
        pop_scale_anim(
            ob,
            t_start=t_pop_start,
            t_peak=t_pop_start + t_pop_dur,
            target_scale=(radius_scale, radius_scale, height),
            overshoot=1.18 if not is_finish else 1.22,
        )

        # Color animation: R = top-down melt (0 -> 1), G = pop flash boost, B = seed
        seed_val = rng.random()
        set_key_color(ob, 1, (0.0, 0.0, seed_val, 1.0))
        set_key_color(ob, t_pop_start, (0.0, 0.65, seed_val, 1.0))
        set_key_color(ob, t_pop_start + t_pop_dur + 2, (0.0, 0.0, seed_val, 1.0))
        set_key_color(ob, t_melt_start, (0.0, 0.0, seed_val, 1.0))
        set_key_color(ob, t_melt_start + t_melt_dur * 0.35, (0.35, 0.45, seed_val, 1.0))
        set_key_color(ob, t_melt_start + t_melt_dur, (1.0, 0.2, seed_val, 1.0))
        # Hide after completely melted to speed up ray tracing
        set_key_scale(ob, t_melt_start + t_melt_dur, (radius_scale, radius_scale, height))
        set_key_scale(ob, t_melt_start + t_melt_dur + 1, (0.0001, 0.0001, 0.0001))

        spike_records.append((pos + direction.normalized() * (height * 0.55), height, t_melt_start, is_finish))
        return ob

    # Ensure all archetypes have mat_ice assigned
    for m in spike_meshes:
        m.materials.append(mat_ice)

    # ------------------------------------------------------------------
    # STEP 2 (SPIKES) & STEP 3 (GROW): DENSE CENTRAL RIDGE SPINE
    # Timeline: pops sequentially from f11 (t=0) to f19 (t=1).
    # At f15 (Step 2 still): ~55% of spine has popped out along the line!
    # At f20 (Step 3 still): 100% of escalating spine has popped out, big near enemy!
    # ------------------------------------------------------------------
    n_spine = 32
    for i in range(n_spine):
        t = i / (n_spine - 1)
        base_pos = p_ridge_start.lerp(p_ridge_end, t)
        jitter_s = rng.uniform(-0.11, 0.11) * (0.4 + 0.8 * t)
        pos = base_pos + ridge_side * jitter_s
        if variant == 'A':
            pos.z = -0.02

        # Step 3 Grow: small near caster (0.28), dramatically big near enemy
        max_h = 1.95 if variant == 'A' else 1.55
        h_base = 0.28 + max_h * (t ** 1.32)
        h = h_base * rng.uniform(0.84, 1.20)
        r_sc = (0.32 + 0.86 * (t ** 1.1)) * rng.uniform(0.85, 1.18)

        # Forward lean along cast direction (~20-34 deg forward, slight lateral jag)
        fwd_lean = rng.uniform(0.36, 0.62)
        lat_lean = rng.uniform(-0.14, 0.14)
        direction = (ridge_up + ridge_dir * fwd_lean + ridge_side * lat_lean).normalized()

        t_pop = 10.6 + t * 6.8 + rng.uniform(-0.25, 0.25)
        t_melt = 35.4 + t * 2.8 + rng.uniform(-0.4, 0.4)
        add_spike(f"Spine_{i:02d}", pos, direction, r_sc, h, t_pop, 2.4, t_melt, 6.8)

    # Inner filler spikes nestled densely along the ridge so it reads as ONE continuous craggy wall
    n_filler = 24
    for i in range(n_filler):
        t = (i + 0.5) / n_filler
        base_pos = p_ridge_start.lerp(p_ridge_end, t)
        side_sign = -1.0 if i % 2 == 0 else 1.0
        pos = base_pos + ridge_side * (side_sign * (0.06 + 0.14 * t))
        if variant == 'A':
            pos.z = -0.02
        else:
            pos -= ridge_up * rng.uniform(0.05, 0.16)

        max_fh = 1.35 if variant == 'A' else 1.10
        h = (0.22 + max_fh * (t ** 1.3)) * rng.uniform(0.8, 1.2)
        r_sc = (0.26 + 0.68 * t) * rng.uniform(0.85, 1.15)
        direction = (ridge_up + ridge_dir * rng.uniform(0.28, 0.55) + ridge_side * (side_sign * rng.uniform(0.15, 0.30))).normalized()
        t_pop = 11.0 + t * 6.8
        t_melt = 35.0 + t * 2.8
        add_spike(f"Filler_{i:02d}", pos, direction, r_sc, h, t_pop, 2.4, t_melt, 6.4)

    # For Variant B ("slant"), add underside jagged crystal teeth along the slanted bottom
    if variant == 'B':
        for i in range(18):
            t = (i + 0.4) / 18.0
            pos = p_ridge_start.lerp(p_ridge_end, t) + ridge_side * rng.uniform(-0.14, 0.14) - ridge_up * 0.04
            h = (0.20 + 0.64 * (t ** 1.2)) * rng.uniform(0.8, 1.15)
            r_sc = (0.24 + 0.50 * t) * rng.uniform(0.85, 1.15)
            direction = (-ridge_up * 0.55 + ridge_dir * 0.65 + ridge_side * rng.uniform(-0.35, 0.35)).normalized()
            t_pop = 12.0 + t * 7.2
            t_melt = 36.0 + t * 3.0
            add_spike(f"UnderSlant_{i:02d}", pos, direction, r_sc, h, t_pop, 2.4, t_melt, 6.2)

    # ------------------------------------------------------------------
    # STEP 4: FAN OUT — SMALLER SIDE SPIKES ON BOTH SIDES, TILTED OUTWARD!
    # Timeline: starts cleanly AFTER f20 (Step 3) at f20.6..f23.2 -> full wide fan at f24!
    # ------------------------------------------------------------------
    n_fan_per_side = 24
    for side_sign, tag in [(-1.0, "L"), (1.0, "R")]:
        for i in range(n_fan_per_side):
            t = 0.04 + 0.94 * (i / (n_fan_per_side - 1))
            base_pos = p_ridge_start.lerp(p_ridge_end, t)
            lat_off = 0.14 + 0.44 * (t ** 1.05) + rng.uniform(-0.04, 0.05)
            pos = base_pos + ridge_side * (side_sign * lat_off)
            if variant == 'A':
                pos.z = -0.02

            max_h = 1.95 if variant == 'A' else 1.55
            h_spine = 0.28 + max_h * (t ** 1.32)
            h = h_spine * rng.uniform(0.55, 0.80)
            r_sc = (0.32 + 0.88 * (t ** 1.05)) * rng.uniform(0.88, 1.16)

            # Crisp balanced outward flare (~42-56 deg outward) — lush bristling wings, no stray horizontal needles!
            out_tilt = rng.uniform(0.85, 1.32)
            fwd_tilt = rng.uniform(0.28, 0.50)
            direction = (ridge_up * 0.92 + ridge_side * (side_sign * out_tilt) + ridge_dir * fwd_tilt).normalized()

            t_pop = 20.6 + t * 2.4 + rng.uniform(-0.2, 0.2)
            t_melt = 34.8 + t * 3.0 + rng.uniform(-0.4, 0.4)
            add_spike(f"Fan_{tag}_{i:02d}", pos, direction, r_sc, h, t_pop, 2.0, t_melt, 6.2)

    # ------------------------------------------------------------------
    # STEP 5: CRACK THE FLOOR + KICK UP CHUNKS (starts cleanly f25 -> peak f28!)
    # ------------------------------------------------------------------
    crack_mesh = build_crack_network_mesh("FloorCracksMesh", rng, n_branches=15, max_radius=2.75)
    cracks = bpy.data.objects.new("FloorCracks", crack_mesh)
    cracks.location = P_TGT_GND + Vector((0.0, 0.0, 0.014))
    cracks.data.materials.append(mat_crack)
    col.objects.link(cracks)
    # R = reveal progress (0 -> 1 rapidly f25..f28), G = brightness/fade
    set_key_color(cracks, 1, (0.0, 0.0, 0.0, 1.0))
    set_key_color(cracks, 24, (0.0, 0.0, 0.0, 1.0))
    set_key_color(cracks, 25, (0.20, 1.0, 0.0, 1.0))
    set_key_color(cracks, 28, (1.0, 1.25, 0.0, 1.0))
    set_key_color(cracks, 36, (1.0, 1.10, 0.0, 1.0))
    set_key_color(cracks, 46, (1.0, 0.55, 0.0, 1.0))
    set_key_color(cracks, 55, (1.0, 0.0, 0.0, 1.0))

    # Kicked-up ice/ground debris chunks (40 angular chunks bursting up & out from cracked floor!)
    chunk_meshes = [build_chunk_mesh(f"ChunkMesh_{k}", rng) for k in range(4)]
    for cm in chunk_meshes:
        cm.materials.append(mat_debris)

    n_chunks = 40
    for i in range(n_chunks):
        ch = bpy.data.objects.new(f"DebrisChunk_{i:02d}", rng.choice(chunk_meshes))
        col.objects.link(ch)

        ang = rng.uniform(0.0, 2.0 * math.pi)
        r0 = rng.uniform(0.45, 1.75)
        p0 = P_TGT_GND + Vector((r0 * math.cos(ang), r0 * math.sin(ang), 0.05))
        if variant == 'B' and i >= 28:
            p0 = P_TGT_FLY + Vector((r0 * 0.55 * math.cos(ang), r0 * 0.55 * math.sin(ang), rng.uniform(-0.4, 0.4)))

        v_out = rng.uniform(2.2, 5.0)
        v_up = rng.uniform(4.2, 7.2)
        vel = Vector((math.cos(ang) * v_out, math.sin(ang) * v_out, v_up))
        grav = -15.0
        sz = rng.uniform(0.095, 0.22)
        t_launch = 25.0 + rng.uniform(0.0, 1.8)
        rot0 = Vector((rng.uniform(0, 6), rng.uniform(0, 6), rng.uniform(0, 6)))
        rot_vel = Vector((rng.uniform(-10, 10), rng.uniform(-10, 10), rng.uniform(-10, 10)))

        set_key_scale(ch, int(t_launch) - 1, (0.0001, 0.0001, 0.0001))
        set_key_scale(ch, int(t_launch), (sz, sz, sz))
        set_key_scale(ch, 36, (sz * 0.9, sz * 0.9, sz * 0.9))
        set_key_scale(ch, 43, (0.0001, 0.0001, 0.0001))

        for f in range(int(t_launch), 44, 2):
            dt = max(0.0, (f - t_launch) / FPS)
            pos = p0 + vel * dt + Vector((0.0, 0.0, 0.5 * grav * dt * dt))
            if pos.z < 0.06:
                pos.z = 0.06
            set_key_loc(ch, f, pos)
            set_key_rot(ch, f, Euler(rot0 + rot_vel * dt))

    # ------------------------------------------------------------------
    # STEP 6: BIG FINISH — HUGE CLUSTER OF SPIKES AROUND THE ENEMY!
    # Timeline: erupts explosively f28.8..f32.5, holds dramatic silhouette through f38!
    # ------------------------------------------------------------------
    cam_hor = bear(BEARING_DEG, 1.0, 0.0).normalized()

    if variant == 'A':
        # Variant A ("ground line"): HUGE sculptural jagged crystal crown shooting UP from P_TGT_GND
        # and closing round the hovering flyer at Z_FLY = 2.25!
        n_crown = 16
        for i in range(n_crown):
            ang = (2.0 * math.pi * i / n_crown) + rng.uniform(-0.10, 0.10)
            rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            frontness = rad_dir.dot(cam_hor)

            ring_r = rng.uniform(0.88, 1.35)
            pos = P_TGT_GND + rad_dir * ring_r
            pos.z = -0.05

            if frontness > 0.35:
                # Front window spikes: shorter & fanned outward so purple flyer shines cleanly inside!
                h = rng.uniform(1.40, 2.00)
                r_sc = rng.uniform(1.05, 1.38)
                direction = (V_UP * 0.98 + rad_dir * rng.uniform(0.45, 0.72)).normalized()
            else:
                # Sculptural alternating peaks: dominant huge jagged spires + shorter flanking prongs
                # splayed dramatically like TikTok 3.1 (NOT uniform vertical fence posts!)
                is_hero_peak = (i % 3 == 0)
                h = rng.uniform(3.75, 4.35) if is_hero_peak else rng.uniform(2.65, 3.35)
                r_sc = rng.uniform(1.55, 2.05) if is_hero_peak else rng.uniform(1.15, 1.55)
                # Hero peaks flare boldly outward; inner peaks claw slightly inward around flyer!
                splay = rng.uniform(0.28, 0.52) if is_hero_peak else rng.uniform(-0.14, 0.18)
                direction = (V_UP * 1.15 + rad_dir * splay).normalized()

            t_pop = 28.8 + rng.uniform(0.0, 2.0)
            t_melt = 37.8 + rng.uniform(0.0, 1.8)
            add_spike(f"BigCrown_{i:02d}", pos, direction, r_sc, h, t_pop, 2.8, t_melt, 7.4, is_finish=True)

        # Secondary outer bristling skirt spikes flaring outward from the cluster base
        n_skirt = 14
        for i in range(n_skirt):
            ang = (2.0 * math.pi * i / n_skirt) + rng.uniform(-0.15, 0.15)
            rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            ring_r = rng.uniform(0.85, 1.48)
            pos = P_TGT_GND + rad_dir * ring_r
            pos.z = -0.03
            h = rng.uniform(1.50, 2.55)
            r_sc = rng.uniform(0.92, 1.35)
            direction = (V_UP * 0.82 + rad_dir * rng.uniform(0.58, 1.02)).normalized()
            t_pop = 29.2 + rng.uniform(0.0, 2.2)
            t_melt = 38.0 + rng.uniform(0.0, 1.8)
            add_spike(f"BigSkirt_{i:02d}", pos, direction, r_sc, h, t_pop, 2.6, t_melt, 7.2, is_finish=True)

    else:
        # Variant B ("slant"): HUGE airborne crystal crown/cage erupting AROUND the flyer in mid-air!
        n_air_crown = 16
        for i in range(n_air_crown):
            ang = (2.0 * math.pi * i / n_air_crown) + rng.uniform(-0.10, 0.10)
            rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            frontness = rad_dir.dot(cam_hor)

            ring_r = rng.uniform(0.76, 1.12)
            z_off = rng.uniform(-0.72, -0.22)
            pos = P_TGT_FLY + rad_dir * ring_r + Vector((0.0, 0.0, z_off))

            if frontness > 0.20:
                # Open front window cradling below/beside the flyer so the purple capsule is 100% readable!
                h = rng.uniform(0.95, 1.45)
                r_sc = rng.uniform(0.85, 1.15)
                direction = (V_UP * 0.35 + rad_dir * rng.uniform(0.75, 1.10)).normalized()
            else:
                # Massive jagged crown spires rising & fanning dramatically behind/around the flyer!
                h = rng.uniform(1.95, 2.75)
                r_sc = rng.uniform(1.22, 1.72)
                direction = (V_UP * 1.10 + rad_dir * rng.uniform(0.22, 0.58)).normalized()

            t_pop = 28.8 + rng.uniform(0.0, 2.0)
            t_melt = 37.8 + rng.uniform(0.0, 1.8)
            add_spike(f"AirCrown_{i:02d}", pos, direction, r_sc, h, t_pop, 2.8, t_melt, 7.4, is_finish=True)

        # Lower & radial airborne burst spikes completing the 3D crystal prison in mid-air
        n_air_low = 14
        for i in range(n_air_low):
            ang = (2.0 * math.pi * i / n_air_low) + rng.uniform(-0.15, 0.15)
            rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            frontness = rad_dir.dot(cam_hor)
            ring_r = rng.uniform(0.62, 1.02)
            z_off = rng.uniform(-0.65, -0.15) if frontness > 0.2 else rng.uniform(-0.55, 0.20)
            pos = P_TGT_FLY + rad_dir * ring_r + Vector((0.0, 0.0, z_off))
            h = rng.uniform(1.15, 1.95)
            r_sc = rng.uniform(0.82, 1.25)
            z_dir = rng.uniform(-0.85, -0.15) if frontness > 0.2 else rng.uniform(-0.75, 0.35)
            direction = (rad_dir * rng.uniform(0.80, 1.15) + Vector((0.0, 0.0, z_dir))).normalized()
            t_pop = 29.2 + rng.uniform(0.0, 2.2)
            t_melt = 38.0 + rng.uniform(0.0, 1.8)
            add_spike(f"AirBurst_{i:02d}", pos, direction, r_sc, h, t_pop, 2.6, t_melt, 7.2, is_finish=True)

    # Dynamic icy burst light at Big Finish (film mode only)
    if mode == 'film':
        bl_d = bpy.data.lights.new("BurstLight", 'POINT')
        bl_d.color = (0.14, 0.70, 1.0)
        bl_d.shadow_soft_size = 0.6
        bl = bpy.data.objects.new("BurstLight", bl_d)
        bl.location = P_TGT_GND + Vector((0.0, 0.0, 1.8 if variant == 'A' else Z_FLY))
        col.objects.link(bl)
        for f, e in [(24, 0.0), (28, 100.0), (33, 220.0), (41, 140.0), (48, 35.0), (56, 0.0)]:
            bl_d.energy = e
            bl_d.keyframe_insert(data_path="energy", frame=f)

    # ------------------------------------------------------------------
    # STEP 7: SHATTER — BREAK SPIKES INTO TUMBLING GLOWING SHARDS!
    # ------------------------------------------------------------------
    shard_meshes = [build_shard_mesh(f"ShatterShardMesh_{k}", rng) for k in range(5)]
    for sm in shard_meshes:
        sm.materials.append(mat_shard)

    n_shards = 185
    for i in range(n_shards):
        rec_pos, rec_h, rec_melt, rec_is_fin = rng.choice(spike_records)
        sh = bpy.data.objects.new(f"ShatterShard_{i:03d}", rng.choice(shard_meshes))
        col.objects.link(sh)

        p0 = rec_pos + Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(-0.15, 0.50)))
        t_spawn = rec_melt + rng.uniform(1.0, 4.5)
        t_die = min(TOTAL_FRAMES - 4, t_spawn + rng.uniform(7.0, 12.0))

        out_ang = rng.uniform(0.0, 2.0 * math.pi)
        spd_h = rng.uniform(0.8, 3.2) * (1.3 if rec_is_fin else 0.85)
        spd_z = rng.uniform(0.6, 3.2)
        vel = Vector((math.cos(out_ang) * spd_h, math.sin(out_ang) * spd_h, spd_z))
        grav = -9.0

        sz = rng.uniform(0.04, 0.115) * (1.2 if rec_is_fin else 0.88)
        rot0 = Vector((rng.uniform(0, 6), rng.uniform(0, 6), rng.uniform(0, 6)))
        rot_v = Vector((rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(-12, 12)))

        f0 = int(round(t_spawn))
        f1 = int(round(t_die))
        set_key_scale(sh, max(1, f0 - 1), (0.0001, 0.0001, 0.0001))
        set_key_scale(sh, f0, (sz, sz, sz))
        set_key_scale(sh, max(f0 + 2, f1 - 3), (sz * 0.75, sz * 0.75, sz * 0.75))
        set_key_scale(sh, f1, (0.0001, 0.0001, 0.0001))

        set_key_color(sh, f0, (1.0, 0.0, 0.0, 1.0))
        set_key_color(sh, f1, (0.0, 0.0, 0.0, 1.0))

        for f in range(f0, f1 + 1, 2):
            dt = max(0.0, (f - t_spawn) / FPS)
            pos = p0 + vel * dt + Vector((0.0, 0.0, 0.5 * grav * dt * dt))
            if pos.z < 0.04:
                pos.z = 0.04
            set_key_loc(sh, f, pos)
            set_key_rot(sh, f, Euler(rot0 + rot_v * dt))

    # ------------------------------------------------------------------
    # STEP 8: FROST — DELICATE ICY SNOW, SOFT CYAN MIST, & TINY SPARKLES!
    # ------------------------------------------------------------------
    cam_rot_euler = sc.camera.rotation_euler.copy()
    mist_quad = build_unit_quad_mesh("MistQuad")

    # 8a) Soft frosty icy-cyan mist puffs along the cast path & wreathing the target (34 puffs)
    n_mist = 34
    for i in range(n_mist):
        mf = bpy.data.objects.new(f"FrostMist_{i:02d}", mist_quad)
        mf.data.materials.append(mat_mist)
        col.objects.link(mf)

        if i < 16:
            t = rng.uniform(0.05, 0.95)
            p0 = p_ridge_start.lerp(p_ridge_end, t) + ridge_side * rng.uniform(-0.65, 0.65) + Vector((0, 0, rng.uniform(0.25, 1.05)))
            sz = rng.uniform(0.65, 1.15)
        else:
            ang = rng.uniform(0, 2 * math.pi)
            rr = rng.uniform(0.2, 1.65)
            z_base = rng.uniform(0.35, 3.0)
            p0 = P_TGT_GND + Vector((rr * math.cos(ang), rr * math.sin(ang), z_base))
            sz = rng.uniform(0.85, 1.45)

        mf.rotation_euler = cam_rot_euler
        mf.rotation_euler.rotate_axis('Z', rng.uniform(0, 2 * math.pi))

        drift = Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(0.35, 0.85)))
        t_in = rng.randint(42, 46)
        t_pk = rng.randint(50, 54)
        t_out = TOTAL_FRAMES

        set_key_loc(mf, t_in, p0)
        set_key_loc(mf, t_out, p0 + drift)
        set_key_scale(mf, t_in, (sz * 0.65, sz * 0.65, 1.0))
        set_key_scale(mf, t_out, (sz * 1.35, sz * 1.35, 1.0))

        peak_op = rng.uniform(0.22, 0.38)
        set_key_color(mf, 1, (0.0, 0.0, 0.0, 1.0))
        set_key_color(mf, t_in - 1, (0.0, 0.0, 0.0, 1.0))
        set_key_color(mf, t_pk, (peak_op, 0.0, 0.0, 1.0))
        set_key_color(mf, t_out, (0.0, 0.0, 0.0, 1.0))

    # 8b) Delicate drifting snowflakes (120 small crisp flakes floating gently)
    snow_mesh = bpy.data.meshes.new("SnowMesh")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    bm.to_mesh(snow_mesh)
    bm.free()
    snow_mesh.materials.append(mat_snow)

    for i in range(120):
        sn = bpy.data.objects.new(f"Snowflake_{i:03d}", snow_mesh)
        col.objects.link(sn)

        if i < 60:
            t = rng.uniform(0.0, 1.0)
            p0 = p_ridge_start.lerp(p_ridge_end, t) + ridge_side * rng.uniform(-1.35, 1.35) + Vector((0, 0, rng.uniform(0.4, 2.2)))
        else:
            ang = rng.uniform(0, 2 * math.pi)
            rr = rng.uniform(0.1, 2.4)
            p0 = P_TGT_GND + Vector((rr * math.cos(ang), rr * math.sin(ang), rng.uniform(0.5, 3.6)))

        sz = rng.uniform(0.018, 0.044)
        t_in = rng.randint(43, 48)
        t_out = rng.randint(56, TOTAL_FRAMES)
        sway_x = rng.uniform(-0.45, 0.45)
        sway_y = rng.uniform(-0.45, 0.45)
        fall = rng.uniform(-0.65, -0.20)

        set_key_scale(sn, max(1, t_in - 1), (0.0001, 0.0001, 0.0001))
        set_key_scale(sn, t_in + 2, (sz, sz, sz))
        set_key_scale(sn, t_out, (0.0001, 0.0001, 0.0001))
        set_key_color(sn, 1, (0.0, 0.0, 0.0, 1.0))
        set_key_color(sn, t_in + 2, (0.95, 0.0, 0.0, 1.0))
        set_key_color(sn, t_out, (0.0, 0.0, 0.0, 1.0))

        for f in range(t_in, t_out + 1, 3):
            u = (f - t_in) / max(1.0, (t_out - t_in))
            pos = p0 + Vector((
                sway_x * u + 0.14 * math.sin(u * 5.0 + i),
                sway_y * u + 0.14 * math.cos(u * 4.5 + i),
                fall * u,
            ))
            set_key_loc(sn, f, pos)

    # 8c) Tiny bright twinkling frost sparkles hanging in the air (145 crisp cyan/white star glints!)
    for i in range(145):
        sp = bpy.data.objects.new(f"FrostSparkle_{i:03d}", sparkle_mesh)
        sp.data.materials.append(mat_spark_white if i % 3 == 0 else mat_spark_cyan)
        col.objects.link(sp)

        if i < 72:
            t = rng.uniform(0.0, 1.0)
            p0 = p_ridge_start.lerp(p_ridge_end, t) + ridge_side * rng.uniform(-1.30, 1.30) + Vector((0, 0, rng.uniform(0.15, 2.2)))
        else:
            ang = rng.uniform(0, 2 * math.pi)
            rr = rng.uniform(0.15, 2.35)
            p0 = P_TGT_GND + Vector((rr * math.cos(ang), rr * math.sin(ang), rng.uniform(0.25, 3.65)))

        sz = rng.uniform(0.032, 0.088) if (i % 5 == 0) else rng.uniform(0.022, 0.055)
        t_in = rng.randint(43, 50)
        t_out = rng.randint(56, TOTAL_FRAMES)
        drift = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(-0.15, 0.35)))
        phase = rng.uniform(0.0, 2.0 * math.pi)

        set_key_loc(sp, t_in, p0)
        set_key_loc(sp, t_out, p0 + drift)
        set_key_scale(sp, max(1, t_in - 1), (0.0001, 0.0001, 0.0001))
        set_key_color(sp, 1, (1.0, 0.0, 0.0, 1.0))

        for f in range(t_in, t_out + 1, 2):
            u = (f - t_in) / max(1.0, (t_out - t_in))
            env = math.sin(u * math.pi)
            twinkle = 0.45 + 0.55 * (0.5 + 0.5 * math.sin(f * 1.15 + phase))
            s = max(0.0001, sz * env * twinkle)
            set_key_scale(sp, f, (s, s, s))
        set_key_scale(sp, t_out, (0.0001, 0.0001, 0.0001))


# ======================================================================================
# MAIN CLI
# ======================================================================================
def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--variant", choices=["A", "B"], required=True)
    p.add_argument("--mode", choices=["film", "vfx"], required=True)
    p.add_argument("--frames", default="steps", help="'steps', 'all', or comma-separated frame numbers")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--res", default="960x540")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--out-root", default=None)
    return p.parse_args(argv)


def main():
    args = parse_args()
    w, h = [int(x) for x in args.res.lower().split("x")]

    if args.out_root:
        out_root = Path(args.out_root)
    else:
        out_root = Path(__file__).resolve().parents[1] / "out" / args.variant

    if args.mode == "film":
        out_dir = out_root / "film-frames"
        black_dir = None
    else:
        out_dir = out_root / "frames"
        black_dir = out_root / "frames-black"
        black_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    clear_scene()
    setup_cycles_cuda(samples=args.samples, res_x=w, res_y=h, transparent=(args.mode == "vfx"))
    setup_camera_and_lights(include_env_lights=(args.mode == "film"))
    setup_compositor(mode=args.mode, black_out_dir=black_dir)
    build_scene(variant=args.variant, mode=args.mode, seed=args.seed)

    sc = bpy.context.scene
    if args.frames == "all":
        frame_list = list(range(1, TOTAL_FRAMES + 1))
    elif args.frames == "steps":
        frame_list = STEP_FRAMES
    else:
        frame_list = [int(x.strip()) for x in args.frames.split(",") if x.strip()]

    black_fo = sc.compositing_node_group.nodes.get("BlackFileOut") if args.mode == "vfx" else None
    print(f"[render_spikes] Variant={args.variant} Mode={args.mode} Res={w}x{h} Samples={args.samples} Frames={len(frame_list)}")
    for f in frame_list:
        sc.frame_set(f)
        sc.render.filepath = str(out_dir / f"frame_{f:04d}.png")
        if black_fo is not None:
            black_fo.file_output_items[0].name = f"frame_{f:04d}"
        bpy.ops.render.render(write_still=True)

    print(f"[render_spikes] Done rendering {len(frame_list)} frames to {out_dir}")


if __name__ == "__main__":
    main()
