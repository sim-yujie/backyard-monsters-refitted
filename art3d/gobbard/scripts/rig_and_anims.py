#!/usr/bin/env python3
"""Build Gobbard Level 1 complete rig, magma/shell/eye emission shader, separate magma blob
projectile (collection `g_blob`), and three seamless looping actions:
  - `g_idle`   (48 frames @ 20 fps = 2.40 s)
  - `g_walk`   (24 frames @ 20 fps = 1.20 s)
  - `g_attack` (36 frames @ 20 fps = 1.80 s)

Saves:
  - art3d/gobbard/models/gobbard-L1.blend
  - art3d/gobbard/models/gobbard-L1.glb

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/rig_and_anims.py -- work/gobbard-L1-fixed.glb models/gobbard-L1.blend models/gobbard-L1.glb
"""
import bpy
import bmesh
import math
import os
import sys
import numpy as np
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index("--") + 1:]
SRC = os.path.abspath(args[0])
OUT_BLEND = os.path.abspath(args[1])
OUT_GLB = os.path.abspath(args[2])

FPS = 20
IDLE_FRAMES = 48
WALK_FRAMES = 24
ATK_FRAMES = 36

D = math.radians
Z3 = (0.0, 0.0, 0.0)
LEGS = ["FL", "FR", "HL", "HR"]


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / np.maximum(edge1 - edge0, 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rot_m(rot):
    return Euler((D(-rot[0]), D(rot[1]), D(rot[2])), "XYZ").to_matrix()


def put_bone(PB, name, d=Z3, rot=Z3, scale=(1.0, 1.0, 1.0)):
    pb = PB[name]
    L = pb.bone.matrix_local.to_3x3()
    pb.location = L.inverted() @ Vector(d)
    pb.rotation_quaternion = (L.inverted() @ rot_m(rot) @ L).to_quaternion()
    pb.scale = Vector(scale)


def load_and_normalize(src_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    assert len(meshes) == 1, f"Expected 1 mesh, got {len(meshes)}"
    body = meshes[0]
    body.name = "gobbard_L1"
    body.data.name = "gobbard_L1_mesh"

    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Re-weld UV-seam duplicates in-place so .blend mesh has 0 boundary & 0 non-manifold edges
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bnd = sum(1 for e in bm.edges if e.is_boundary)
    nm_e = sum(1 for e in bm.edges if not e.is_manifold)
    nm_v = sum(1 for v in bm.verts if not v.is_manifold)
    vol = float(bm.calc_volume(signed=True))
    print(f"PRE-RIG WT CHECK: verts={len(bm.verts)} faces={len(bm.faces)} bnd={bnd} nm_e={nm_e} nm_v={nm_v} vol={vol:.5f}")
    assert bnd == 0 and nm_e == 0 and nm_v == 0 and vol > 0.0, f"Not watertight! bnd={bnd} nm_e={nm_e} nm_v={nm_v} vol={vol}"
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()

    # Normalize: grounded at Z=0, centered X & Y, Y-span = 1.0 (head/pouch at -Y, shell at +Y)
    co = np.array([tuple(v.co) for v in body.data.vertices], dtype=np.float64)
    lo, hi = co.min(0), co.max(0)
    span = hi - lo
    cx = float(0.5 * (lo[0] + hi[0]))
    cy = float(0.5 * (lo[1] + hi[1]))
    cz = float(lo[2])
    scale = 1.0 / max(span[1], 1e-6)
    co = (co - np.array([cx, cy, cz])) * scale
    for i, v in enumerate(body.data.vertices):
        v.co = Vector(co[i].tolist())
    body.data.update()
    print(f"NORMALIZED bbox: lo={co.min(0).round(4).tolist()} hi={co.max(0).round(4).tolist()}")
    return body, co


def sample_vertex_colors(body, co):
    nt = body.data.materials[0].node_tree
    img = next(
        n.image
        for n in nt.nodes
        if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"
    )
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)[..., :3]
    uv = body.data.uv_layers.active.data
    vcol = np.zeros((len(co), 3), dtype=np.float32)
    vcnt = np.zeros(len(co), dtype=np.int32)
    for poly in body.data.polygons:
        for li in poly.loop_indices:
            vi = body.data.loops[li].vertex_index
            u, v = uv[li].uv
            vcol[vi] += px[int(np.clip(v * (H - 1), 0, H - 1)), int(np.clip(u * (W - 1), 0, W - 1))]
            vcnt[vi] += 1
    vcol /= np.maximum(vcnt[:, None], 1)
    return vcol, img


def build_emission_and_shader(body, co, vcol):
    """Add smooth spatial vertex attributes (`zone_pouch`, `zone_shell`, `zone_eye`) and
    wire high-res 2048x2048 colour-driven Cycles emission into Principled BSDF:
      - Pouch: rich fiery translucent magma sac glow + super-bright incandescent yellow-orange veins
        controlled by Value node `pouch_emit_mult`.
      - Shell cracks: razor-sharp glowing lava fissures between dark obsidian plates
        controlled by Value node `crack_emit_mult`.
      - Eyes: subtle golden-yellow iris glow (keeping dark slit pupil dark)
        controlled by Value node `eye_emit_mult`.
    """
    r, g, b = vcol.T
    x, y, z = co.T

    # 1. Pouch zone: full bulging translucent magma throat sac (BELOW the fleshy lower lip rim at z~0.375
    # and excluding only the deep underside chest crease behind y=-0.30!)
    d_pouch = np.sqrt((x / 0.235) ** 2 + ((y + 0.365) / 0.190) ** 2 + ((z - 0.230) / 0.145) ** 2)
    not_under_crease = 1.0 - (1.0 - smoothstep(0.105, 0.145, z)) * smoothstep(-0.36, -0.26, y)
    zone_pouch = (
        (1.0 - smoothstep(0.70, 1.05, d_pouch))
        * (1.0 - smoothstep(0.335, 0.365, z))
        * smoothstep(0.075, 0.115, z)
        * smoothstep(0.20, 0.27, -y)
        * not_under_crease
    )
    # Warm ember glow strictly DEEP inside the open mouth cavity (gentle 0.22 weight -> rich orange-red, zero white!)
    mouth_glow = (
        (1.0 - smoothstep(0.08, 0.13, np.abs(x)))
        * smoothstep(-0.365, -0.325, y)
        * (1.0 - smoothstep(-0.20, -0.15, y))
        * smoothstep(0.385, 0.405, z)
        * (1.0 - smoothstep(0.435, 0.455, z))
    )
    zone_pouch = np.clip(np.maximum(zone_pouch, mouth_glow * 0.22), 0.0, 1.0)

    # 2. Armoured back shell zone: strictly the dark obsidian carapace plates (well above the ochre leg/neck skin!)
    zone_shell = smoothstep(-0.18, -0.04, y) * smoothstep(0.285, 0.345, z) * (1.0 - zone_pouch)
    # Include dorsal ridge behind brow (y in [-0.28, -0.04], z > 0.485)
    ridge_shell = smoothstep(-0.30, -0.20, y) * smoothstep(0.485, 0.520, z)
    zone_shell = np.clip(np.maximum(zone_shell, ridge_shell), 0.0, 1.0)

    # 3. Eye zone: tight spheres around left (+0.093, -0.297, 0.476) & right (-0.087, -0.307, 0.480) eyes
    d_el = np.sqrt(((x - 0.095) / 0.045) ** 2 + ((y + 0.300) / 0.055) ** 2 + ((z - 0.478) / 0.032) ** 2)
    d_er = np.sqrt(((x + 0.092) / 0.045) ** 2 + ((y + 0.302) / 0.055) ** 2 + ((z - 0.478) / 0.032) ** 2)
    zone_eye = np.clip(np.maximum(1.0 - smoothstep(0.55, 1.05, d_el), 1.0 - smoothstep(0.55, 1.05, d_er)), 0.0, 1.0)

    me = body.data
    for aname, arr in (("zone_pouch", zone_pouch), ("zone_shell", zone_shell), ("zone_eye", zone_eye)):
        if aname in me.attributes:
            me.attributes.remove(me.attributes[aname])
        at = me.attributes.new(aname, "FLOAT", "POINT")
        at.data.foreach_set("value", arr.astype(np.float32))

    print(
        f"ZONES: pouch={(zone_pouch > 0.5).sum()} shell={(zone_shell > 0.5).sum()} eye={(zone_eye > 0.5).sum()}"
    )

    # Wire high-res shader emission network
    mat = body.data.materials[0]
    mat.name = "gobbard_mat"
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex_node = next(
        n for n in nt.nodes if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"
    )
    tex_sock = tex_node.outputs["Color"]

    # Separate RGB of the 2048x2048 Base Color texture (linear in Cycles shader!)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-600, -350)
    nt.links.new(tex_sock, sep.inputs["Color"])

    # Helper math builder
    def math_node(op, a_in, b_in=None, clamp=False, loc=(0, 0), name=None):
        nd = nt.nodes.new("ShaderNodeMath")
        nd.operation = op
        nd.use_clamp = clamp
        nd.location = loc
        if name:
            nd.name = name
        if isinstance(a_in, (int, float)):
            nd.inputs[0].default_value = a_in
        else:
            nt.links.new(a_in, nd.inputs[0])
        if b_in is not None:
            if isinstance(b_in, (int, float)):
                nd.inputs[1].default_value = b_in
            else:
                nt.links.new(b_in, nd.inputs[1])
        return nd

    def map_range(val_sock, fmin, fmax, tmin=0.0, tmax=1.0, loc=(0, 0)):
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.clamp = True
        mr.location = loc
        mr.inputs["From Min"].default_value = fmin
        mr.inputs["From Max"].default_value = fmax
        mr.inputs["To Min"].default_value = tmin
        mr.inputs["To Max"].default_value = tmax
        nt.links.new(val_sock, mr.inputs["Value"])
        return mr

    # --- A. POUCH MAGMA GLOW (rich translucent crimson-orange sac + fiery orange-yellow veins, ZERO white blowout!) ---
    # Under Standard view transform, emission linear RGB > 1.0 clips toward white.
    # Keep sac body around 0.38..0.55 (deep glowing crimson-orange) and veins around 1.05..1.45 (bright fiery yellow-orange)!
    r_minus_b = math_node("SUBTRACT", sep.outputs["Red"], sep.outputs["Blue"], clamp=True, loc=(-400, -300))
    # Pouch redness gate (excludes ochre skin where R ~ 1.8*G; pouch has R > 2.2*G or bright hot magma veins!)
    g_x20 = math_node("MULTIPLY", sep.outputs["Green"], 2.05, loc=(-400, -420))
    red_dom = math_node("SUBTRACT", sep.outputs["Red"], g_x20.outputs[0], clamp=True, loc=(-220, -380))
    sac_red = map_range(red_dom.outputs[0], 0.018, 0.075, 0.0, 1.0, loc=(-40, -360))
    vein_hi = map_range(r_minus_b.outputs[0], 0.22, 0.50, 0.0, 1.0, loc=(-40, -520))
    pouch_col_mask = math_node("MAXIMUM", sac_red.outputs["Result"], vein_hi.outputs["Result"], clamp=True, loc=(140, -400))

    attr_pouch = nt.nodes.new("ShaderNodeAttribute")
    attr_pouch.attribute_name = "zone_pouch"
    attr_pouch.location = (-40, -220)
    pouch_mask = math_node("MULTIPLY", attr_pouch.outputs["Fac"], pouch_col_mask.outputs[0], clamp=True, loc=(300, -340))

    # Vein heat factor: isolate the brighter orange-yellow magma veins cleanly from the darker translucent crimson sac!
    g_x24 = math_node("MULTIPLY", sep.outputs["Green"], 2.4, loc=(-220, -640))
    heat_raw = math_node("ADD", sep.outputs["Red"], g_x24.outputs[0], loc=(-40, -640))
    vein_heat = map_range(heat_raw.outputs[0], 0.18, 0.56, 0.0, 1.0, loc=(140, -640))

    # Balanced Cycles emission strength: 0.36 on crimson sac walls -> 1.38 on hot golden-orange magma veins!
    pouch_base_str = map_range(vein_heat.outputs["Result"], 0.0, 1.0, 0.36, 1.38, loc=(320, -640))
    pouch_str_raw = math_node("MULTIPLY", pouch_mask.outputs[0], pouch_base_str.outputs["Result"], loc=(500, -480))

    val_pouch = nt.nodes.new("ShaderNodeValue")
    val_pouch.name = "pouch_emit_mult"
    val_pouch.label = "pouch_emit_mult"
    val_pouch.outputs[0].default_value = 1.0
    val_pouch.location = (500, -640)
    pouch_str = math_node("MULTIPLY", pouch_str_raw.outputs[0], val_pouch.outputs[0], loc=(680, -520))

    # Pouch fiery magma color ramp matching gobbard-t3-full.png: rich crimson-red -> deep orange -> glowing golden-yellow
    ramp_pouch = nt.nodes.new("ShaderNodeValToRGB")
    ramp_pouch.location = (320, -860)
    cr = ramp_pouch.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.72, 0.07, 0.008, 1.0)
    e1 = cr.elements.new(0.48)
    e1.color = (0.98, 0.24, 0.012, 1.0)
    cr.elements[1].position = 0.90
    cr.elements[1].color = (1.0, 0.64, 0.04, 1.0)
    nt.links.new(vein_heat.outputs["Result"], ramp_pouch.inputs["Fac"])

    # --- B. SHELL LAVA CRACKS (pixel-sharp fiery orange-red fissures strictly between dark obsidian plates!) ---
    crack_sel = map_range(r_minus_b.outputs[0], 0.075, 0.22, 0.0, 1.0, loc=(-40, -900))
    crack_red = map_range(red_dom.outputs[0], 0.022, 0.075, 0.0, 1.0, loc=(-40, -1060))
    crack_col = math_node("MULTIPLY", crack_sel.outputs["Result"], crack_red.outputs["Result"], clamp=True, loc=(140, -960))

    attr_shell = nt.nodes.new("ShaderNodeAttribute")
    attr_shell.attribute_name = "zone_shell"
    attr_shell.location = (-40, -1200)
    crack_mask = math_node("MULTIPLY", attr_shell.outputs["Fac"], crack_col.outputs[0], clamp=True, loc=(320, -1020))

    val_crack = nt.nodes.new("ShaderNodeValue")
    val_crack.name = "crack_emit_mult"
    val_crack.label = "crack_emit_mult"
    val_crack.outputs[0].default_value = 1.0
    val_crack.location = (320, -1160)
    # Controlled lava-crack glow (1.25 -> fiery red-orange, NEVER blown-out white!)
    crack_str0 = math_node("MULTIPLY", crack_mask.outputs[0], 1.25, loc=(500, -1020))
    crack_str = math_node("MULTIPLY", crack_str0.outputs[0], val_crack.outputs[0], loc=(680, -1060))

    # --- C. GOLDEN EYE GLOW (subtle golden-yellow iris emission inside zone_eye) ---
    rg_min = math_node("MINIMUM", sep.outputs["Red"], sep.outputs["Green"], loc=(-220, -1340))
    yel_raw = math_node("SUBTRACT", rg_min.outputs[0], sep.outputs["Blue"], clamp=True, loc=(-40, -1340))
    yel_mask = map_range(yel_raw.outputs[0], 0.08, 0.22, 0.0, 1.0, loc=(140, -1340))

    attr_eye = nt.nodes.new("ShaderNodeAttribute")
    attr_eye.attribute_name = "zone_eye"
    attr_eye.location = (140, -1500)
    eye_mask = math_node("MULTIPLY", attr_eye.outputs["Fac"], yel_mask.outputs["Result"], clamp=True, loc=(320, -1400))

    val_eye = nt.nodes.new("ShaderNodeValue")
    val_eye.name = "eye_emit_mult"
    val_eye.label = "eye_emit_mult"
    val_eye.outputs[0].default_value = 0.70
    val_eye.location = (320, -1540)
    eye_str = math_node("MULTIPLY", eye_mask.outputs[0], val_eye.outputs[0], loc=(680, -1420))

    # --- COMBINE EMISSION STRENGTH & COLOR ---
    s_pc = math_node("ADD", pouch_str.outputs[0], crack_str.outputs[0], loc=(860, -760))
    s_tot = math_node("ADD", s_pc.outputs[0], eye_str.outputs[0], loc=(1020, -860))

    # Blend emission color: fiery pouch ramp for pouch, deep fiery orange-red for shell cracks, warm gold for eyes
    mix_ec1 = nt.nodes.new("ShaderNodeMix")
    mix_ec1.data_type = "RGBA"
    mix_ec1.location = (860, -1100)
    mix_ec1.inputs["B"].default_value = (1.0, 0.24, 0.012, 1.0)  # deep fiery lava crack orange-red
    nt.links.new(crack_mask.outputs[0], mix_ec1.inputs["Factor"])
    nt.links.new(ramp_pouch.outputs["Color"], mix_ec1.inputs["A"])

    mix_ec2 = nt.nodes.new("ShaderNodeMix")
    mix_ec2.data_type = "RGBA"
    mix_ec2.location = (1040, -1180)
    mix_ec2.inputs["B"].default_value = (1.0, 0.72, 0.06, 1.0)  # rich golden-yellow eye
    nt.links.new(eye_mask.outputs[0], mix_ec2.inputs["Factor"])
    nt.links.new(mix_ec1.outputs["Result"], mix_ec2.inputs["A"])

    nt.links.new(mix_ec2.outputs["Result"], bsdf.inputs["Emission Color"])
    nt.links.new(s_tot.outputs[0], bsdf.inputs["Emission Strength"])

    # Slightly enrich pouch diffuse base color toward deep translucent red-orange (subtle 0.25 mix)
    mix_bc = nt.nodes.new("ShaderNodeMix")
    mix_bc.data_type = "RGBA"
    mix_bc.location = (680, 120)
    pouch_bc_fac = math_node("MULTIPLY", pouch_mask.outputs[0], 0.25, clamp=True, loc=(500, 120))
    nt.links.new(pouch_bc_fac.outputs[0], mix_bc.inputs["Factor"])
    nt.links.new(tex_sock, mix_bc.inputs["A"])
    nt.links.new(ramp_pouch.outputs["Color"], mix_bc.inputs["B"])
    nt.links.new(mix_bc.outputs["Result"], bsdf.inputs["Base Color"])

    # Glossy translucent sheen on the wet magma throat pouch
    if "Coat Weight" in bsdf.inputs:
        coat_fac = math_node("MULTIPLY", pouch_mask.outputs[0], 0.55, clamp=True, loc=(680, -120))
        nt.links.new(coat_fac.outputs[0], bsdf.inputs["Coat Weight"])
        bsdf.inputs["Coat Roughness"].default_value = 0.18

    return val_pouch, val_crack, val_eye


def create_eyelid_shape_key(body, co):
    """Create a clean, subtle `eye_blink` shape key that closes the upper eyelids down over the golden eyes."""
    body.shape_key_add(name="Basis", from_mix=False)
    sk = body.shape_key_add(name="eye_blink", from_mix=False)
    sk.value = 0.0

    x, y, z = co.T
    # Upper eyelid hood right above each golden eye: L (+0.095, -0.30, 0.495), R (-0.092, -0.30, 0.495)
    d_l = np.sqrt(((x - 0.095) / 0.042) ** 2 + ((y + 0.305) / 0.052) ** 2 + ((z - 0.492) / 0.022) ** 2)
    d_r = np.sqrt(((x + 0.092) / 0.042) ** 2 + ((y + 0.305) / 0.052) ** 2 + ((z - 0.492) / 0.022) ** 2)
    w_lid = np.clip(np.maximum(1.0 - smoothstep(0.35, 1.0, d_l), 1.0 - smoothstep(0.35, 1.0, d_r)), 0.0, 1.0)
    # Push upper lid slightly down (-Z) and forward (-Y) so it covers the golden iris cleanly without clipping
    for i in np.nonzero(w_lid > 1e-4)[0]:
        w = float(w_lid[i])
        sk.data[i].co = Vector((
            co[i, 0],
            co[i, 1] - 0.008 * w,
            co[i, 2] - 0.022 * w,
        ))
    print(f"SHAPE KEY eye_blink: affected={(w_lid > 0.1).sum()} verts")
    return sk


def build_rig_and_skin(body, co, vcol):
    """Build toad 4-leg IK armature + torso/chest/hips + head(upper jaw) + lower_jaw + pouch bones,
    with clean anatomical dual-quaternion skinning.
    """
    # Measure actual paw ground contacts
    feet_only = co[(co[:, 2] < 0.055) & (np.abs(co[:, 0]) > 0.14)]
    paw_z_min = {}
    paw_xy = {}
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        m = ((feet_only[:, 1] < 0.0) if is_front else (feet_only[:, 1] >= 0.0)) & (
            (feet_only[:, 0] >= 0.0) if is_pos_x else (feet_only[:, 0] < 0.0)
        )
        pts = feet_only[m]
        paw_xy[k] = (float(pts[:, 0].mean()), float(pts[:, 1].mean()))
        paw_z_min[k] = float(pts[:, 2].min())
        print(f"  PAW {k}: center=({paw_xy[k][0]:+.3f},{paw_xy[k][1]:+.3f}) zmin={paw_z_min[k]:.4f}")

    # Create armature
    arm_data = bpy.data.armatures.new("g_arm")
    rig = bpy.data.objects.new("g_rig", arm_data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False, deform=True):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.use_deform = deform
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Spine & shell
    add_bone("torso", (0.0, 0.04, 0.25), (0.0, -0.06, 0.27), deform=True)
    add_bone("chest", (0.0, -0.06, 0.27), (0.0, -0.20, 0.34), parent="torso", connect=True, deform=True)
    add_bone("hips", (0.0, 0.04, 0.25), (0.0, 0.30, 0.27), parent="torso", connect=False, deform=True)

    # Head (upper jaw/brow/eyes), lower jaw rim, and glowing throat pouch
    add_bone("head", (0.0, -0.17, 0.440), (0.0, -0.39, 0.475), parent="chest", connect=False, deform=True)
    add_bone("lower_jaw", (0.0, -0.17, 0.395), (0.0, -0.42, 0.390), parent="chest", connect=False, deform=True)
    add_bone("pouch", (0.0, -0.24, 0.240), (0.0, -0.47, 0.235), parent="chest", connect=False, deform=True)

    # 4 short thick bowed toad legs with 2-bone IK + foot
    leg_joints = {}
    ik_rest = {}
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        s = 1.0 if is_pos_x else -1.0
        px, py = paw_xy[k]
        if is_front:
            p_top = (s * 0.195, -0.155, 0.275)
            p_mid = (s * 0.285, -0.205, 0.185)   # bowed outward elbow
            p_ank = (px, py + 0.035, 0.065)
            p_toe = (px, py - 0.080, 0.015)
            par = "torso"
        else:
            p_top = (s * 0.205, 0.210, 0.265)
            p_mid = (s * 0.308, 0.235, 0.185)    # bowed outward knee
            p_ank = (px, py + 0.010, 0.065)
            p_toe = (px, py - 0.085, 0.015)
            par = "hips"
        leg_joints[k] = (p_top, p_mid, p_ank, p_toe)
        ik_rest[k] = p_ank
        add_bone(f"{k}_up", p_top, p_mid, parent=par, connect=False, deform=True)
        add_bone(f"{k}_lo", p_mid, p_ank, parent=f"{k}_up", connect=True, deform=True)
        add_bone(f"{k}_foot", p_ank, p_toe, parent=f"{k}_lo", connect=True, deform=True)
        # Match {k}_ik orientation identically to {k}_foot so COPY_ROTATION (WORLD->WORLD) is pure identity at rest!
        add_bone(f"{k}_ik", p_ank, p_toe, parent=None, connect=False, deform=False)

    bpy.ops.object.mode_set(mode="POSE")
    PB = rig.pose.bones
    for k in LEGS:
        c_ik = PB[f"{k}_lo"].constraints.new("IK")
        c_ik.target = rig
        c_ik.subtarget = f"{k}_ik"
        c_ik.chain_count = 2
        c_ik.use_tail = True

        c_rot = PB[f"{k}_foot"].constraints.new("COPY_ROTATION")
        c_rot.target = rig
        c_rot.subtarget = f"{k}_ik"
        c_rot.target_space = "WORLD"
        c_rot.owner_space = "WORLD"

    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent body to rig with Armature modifier (Dual Quaternion preserve volume!)
    body.parent = rig
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    mod.use_deform_preserve_volume = True

    # Build clean surgical analytical vertex weights (smooth, zero cross-bleed, zero tearing!)
    deform_bones = [b.name for b in rig.data.bones if b.use_deform]
    vg_idx = {}
    for bn in deform_bones:
        vg = body.vertex_groups.new(name=bn)
        vg_idx[bn] = vg.index

    N = len(co)
    W = np.zeros((N, len(deform_bones)), dtype=np.float64)
    x, y, z = co.T
    r, g, b = vcol.T

    # 1. Assign 4 legs strictly inside their lateral/Z envelopes (zero bleed into pouch or shell!)
    leg_total = np.zeros(N, dtype=np.float64)
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        s = 1.0 if is_pos_x else -1.0
        p_top, p_mid, p_ank, p_toe = [np.array(pt) for pt in leg_joints[k]]
        # Lateral + Y + Z gate for this leg
        x_side = x * s
        # Keep front leg away from pouch (|x| > 0.165 at z > 0.10, or |x| > 0.140 at foot z < 0.10)
        x_min_gate = np.where(z < 0.085, 0.135, 0.175) if is_front else np.where(z < 0.085, 0.160, 0.185)
        y_gate = (1.0 - smoothstep(-0.07, 0.02, y)) if is_front else smoothstep(0.01, 0.09, y)
        # Keep legs below the armoured shell rim (z < 0.31)
        z_gate = 1.0 - smoothstep(0.25, 0.33, z)
        # Exclude red pouch vertices from front legs
        not_pouch = 1.0 - smoothstep(0.18, 0.30, (r - 1.5 * g)) * smoothstep(-0.20, -0.28, y) * (1.0 - smoothstep(0.20, 0.25, x_side)) if is_front else 1.0
        leg_env = smoothstep(x_min_gate - 0.03, x_min_gate + 0.04, x_side) * y_gate * z_gate * not_pouch

        # Foot vs lower leg vs upper leg split by Z along leg chain
        w_foot = 1.0 - smoothstep(0.055, 0.095, z)
        w_lo = smoothstep(0.055, 0.095, z) * (1.0 - smoothstep(0.165, 0.215, z))
        w_up = smoothstep(0.165, 0.215, z)

        # Ensure full bottom foot vertices (z < 0.065 inside foot footprint) are 100% locked to foot bone!
        hard_foot = (z < 0.062) & (x_side > (0.145 if is_front else 0.175)) & ((y < -0.14) if is_front else (y > 0.08))
        leg_env = np.where(hard_foot, 1.0, leg_env)
        w_foot = np.where(hard_foot, 1.0, w_foot)
        w_lo = np.where(hard_foot, 0.0, w_lo)
        w_up = np.where(hard_foot, 0.0, w_up)

        W[:, vg_idx[f"{k}_foot"]] += leg_env * w_foot
        W[:, vg_idx[f"{k}_lo"]] += leg_env * w_lo
        W[:, vg_idx[f"{k}_up"]] += leg_env * w_up
        leg_total += leg_env

    trunk_rem = np.clip(1.0 - leg_total, 0.0, 1.0)

    # 2. Pouch bone weight: wide smooth ellipsoid covering the ENTIRE glowing front throat sac
    # Center of sac is approx (0, -0.36, 0.23), reaching out to y=-0.50, |x|=0.24, z in [0.07, 0.385]
    d_pouch = np.sqrt((x / 0.255) ** 2 + ((y + 0.37) / 0.225) ** 2 + ((z - 0.235) / 0.165) ** 2)
    w_pouch = (
        (1.0 - smoothstep(0.70, 1.15, d_pouch))
        * (1.0 - smoothstep(0.365, 0.405, z))
        * smoothstep(0.16, 0.26, -y)
        * trunk_rem
    )

    # 3. Head (upper jaw, snout, eyes, brow) strictly ABOVE the open mouth split (z > 0.432) and forward of shell
    # Remember our sagittal profile: open mouth gap is at Z=[0.425, 0.450]!
    # Split cleanly at Z=0.435 so upper jaw opens UP cleanly while lower lip stays on lower_jaw!
    w_head = smoothstep(0.425, 0.450, z) * smoothstep(0.15, 0.26, -y) * (1.0 - smoothstep(0.22, 0.30, np.abs(x))) * trunk_rem

    # 4. Lower jaw (fleshy lower lip rim between pouch and mouth gap: z in [0.375, 0.432], y < -0.20)
    w_ljaw = (
        smoothstep(0.365, 0.392, z)
        * (1.0 - smoothstep(0.425, 0.442, z))
        * smoothstep(0.18, 0.28, -y)
        * (1.0 - smoothstep(0.21, 0.28, np.abs(x)))
        * trunk_rem
    )

    # Combine front facial/pouch weights cleanly without exceeding trunk_rem
    front_sum = w_pouch + w_head + w_ljaw
    scale_f = np.where(front_sum > trunk_rem, trunk_rem / np.maximum(front_sum, 1e-9), 1.0)
    w_pouch *= scale_f
    w_head *= scale_f
    w_ljaw *= scale_f

    W[:, vg_idx["pouch"]] = w_pouch
    W[:, vg_idx["head"]] = w_head
    W[:, vg_idx["lower_jaw"]] = w_ljaw

    # 5. Remaining trunk weight distributed smoothly across chest / torso / hips along Y!
    spine_rem = np.clip(trunk_rem - (w_pouch + w_head + w_ljaw), 0.0, 1.0)
    w_chest = smoothstep(-0.02, 0.16, -y)          # front half (y < -0.08)
    w_hips = smoothstep(0.02, 0.20, y)             # back half (y > +0.08)
    w_torso = np.clip(1.0 - 0.85 * w_chest - 0.85 * w_hips, 0.15, 1.0)
    sp_norm = np.maximum(w_chest + w_hips + w_torso, 1e-9)
    W[:, vg_idx["chest"]] = spine_rem * (w_chest / sp_norm)
    W[:, vg_idx["hips"]] = spine_rem * (w_hips / sp_norm)
    W[:, vg_idx["torso"]] = spine_rem * (w_torso / sp_norm)

    # Keep at most top 4 influences per vertex (glTF 2.0 standard, zero export truncation!) and normalize
    if W.shape[1] > 4:
        top4 = np.argpartition(W, -4, axis=1)[:, :-4]
        rows = np.arange(N)[:, None]
        W[rows, top4] = 0.0
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

    for vi in range(N):
        row = W[vi]
        for j in np.nonzero(row > 0.002)[0]:
            body.vertex_groups[int(j)].add([vi], float(row[j]), "REPLACE")

    print(
        f"WEIGHTS: pouch={(W[:, vg_idx['pouch']] > 0.3).sum()} head={(W[:, vg_idx['head']] > 0.3).sum()} "
        f"ljaw={(W[:, vg_idx['lower_jaw']] > 0.3).sum()} feet_locked={sum((W[:, vg_idx[k + '_foot']] > 0.9).sum() for k in LEGS)}"
    )
    return rig, paw_z_min, ik_rest


def build_magma_blob():
    """Create the separate glowing volcanic magma blob object in its own collection `g_blob`."""
    col = bpy.data.collections.new("g_blob")
    bpy.context.scene.collection.children.link(col)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.102)
    # Organic volcanic lumpiness (deterministic pseudo-noise)
    for v in bm.verts:
        p = v.co
        n = (
            0.10 * math.sin(p.x * 26.0 + 0.5) * math.cos(p.y * 23.0 - 0.3)
            + 0.07 * math.sin(p.z * 31.0 + p.x * 17.0)
            + 0.04 * math.cos(p.y * 37.0 - p.z * 29.0)
        )
        v.co = p * (1.0 + n)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("g_magma_blob_mesh")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True

    blob = bpy.data.objects.new("g_magma_blob", me)
    col.objects.link(blob)

    # Procedural volcanic magma-orb shader matching gobbard-t3-full.png:
    # Dark charred red-brown volcanic chunks separated by bright fiery orange-yellow lava cracks (ZERO white blowout!)
    mat = bpy.data.materials.new("g_magma_blob_mat")
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (300, 0)
    bsdf.inputs["Roughness"].default_value = 0.42
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-700, 0)

    noi = nt.nodes.new("ShaderNodeTexNoise")
    noi.location = (-500, -180)
    noi.inputs["Scale"].default_value = 22.0
    noi.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], noi.inputs["Vector"])

    vmix = nt.nodes.new("ShaderNodeMix")
    vmix.data_type = "VECTOR"
    vmix.location = (-320, 0)
    vmix.inputs["Factor"].default_value = 0.06
    nt.links.new(tc.outputs["Object"], vmix.inputs["A"])
    nt.links.new(noi.outputs["Color"], vmix.inputs["B"])

    # Blob diameter is ~0.204 units -> Scale 26 gives ~5 crisp volcanic crust plates across the orb diameter!
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.location = (-140, 0)
    vor.inputs["Scale"].default_value = 26.0
    nt.links.new(vmix.outputs["Result"], vor.inputs["Vector"])

    # Color ramp: Voronoi DISTANCE_TO_EDGE at Scale=26 lives mostly in [0, 0.22].
    # Keep cracks crisp & narrow so dark volcanic magma crust islands + fiery orange-yellow veins match gobbard-t3-full.png!
    ramp_c = nt.nodes.new("ShaderNodeValToRGB")
    ramp_c.location = (60, 120)
    cr = ramp_c.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (1.0, 0.74, 0.06, 1.0)
    e1 = cr.elements.new(0.028)
    e1.color = (0.98, 0.24, 0.010, 1.0)
    e2 = cr.elements.new(0.070)
    e2.color = (0.42, 0.045, 0.006, 1.0)
    cr.elements[1].position = 0.145
    cr.elements[1].color = (0.12, 0.020, 0.008, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_c.inputs["Fac"])

    # Controlled emission strength: 1.45 along narrow glowing veins, 0.35 on molten red-orange margins, 0.06 on dark basalt chunks!
    ramp_s = nt.nodes.new("ShaderNodeValToRGB")
    ramp_s.location = (60, -140)
    sr = ramp_s.color_ramp
    sr.elements[0].position = 0.0
    sr.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    se1 = sr.elements.new(0.035)
    se1.color = (0.50, 0.50, 0.50, 1.0)
    se2 = sr.elements.new(0.085)
    se2.color = (0.14, 0.14, 0.14, 1.0)
    sr.elements[1].position = 0.15
    sr.elements[1].color = (0.04, 0.04, 0.04, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_s.inputs["Fac"])

    m_str = nt.nodes.new("ShaderNodeMath")
    m_str.operation = "MULTIPLY"
    m_str.location = (200, -180)
    m_str.inputs[1].default_value = 1.45
    nt.links.new(ramp_s.outputs["Color"], m_str.inputs[0])

    nt.links.new(ramp_c.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(ramp_c.outputs["Color"], bsdf.inputs["Emission Color"])
    nt.links.new(m_str.outputs[0], bsdf.inputs["Emission Strength"])

    blob.data.materials.append(mat)
    # Default parked hidden inside mouth
    blob.location = Vector((0.0, -0.32, 0.41))
    blob.scale = Vector((0.001, 0.001, 0.001))
    return blob


def build_actions(rig, body, blob, paw_z_min, val_pouch, val_crack, sk_blink):
    PB = rig.pose.bones
    CONTROLS = ["torso", "chest", "hips", "head", "lower_jaw", "pouch"] + [f"{k}_ik" for k in LEGS]

    if not rig.animation_data:
        rig.animation_data_create()
    if not blob.animation_data:
        blob.animation_data_create()
    mat = body.data.materials[0]
    nt = mat.node_tree
    if not nt.animation_data:
        nt.animation_data_create()
    sk_block = body.data.shape_keys
    if not sk_block.animation_data:
        sk_block.animation_data_create()

    def set_linear_or_bezier(action):
        # Leave smooth bezier on standard poses, handle exact periodic keyframes 0..N
        pass

    def make_action(name, obj_anim_data):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        obj_anim_data.action = act
        if hasattr(obj_anim_data, "action_slot") and act.slots:
            obj_anim_data.action_slot = act.slots[0]
        return act

    def apply_rig_pose(p):
        put_bone(PB, "torso", p["torso"], p["torso_r"])
        put_bone(PB, "chest", rot=p["chest_r"])
        put_bone(PB, "hips", rot=p["hips_r"])
        put_bone(PB, "head", rot=p["head_r"])
        put_bone(PB, "lower_jaw", rot=p["ljaw_r"])
        put_bone(PB, "pouch", p["pouch_d"], p["pouch_r"], p["pouch_s"])
        for k in LEGS:
            put_bone(PB, f"{k}_ik", p[k], p[k + "_r"])

    def key_rig(f):
        for n in CONTROLS:
            PB[n].keyframe_insert("location", frame=f)
            PB[n].keyframe_insert("rotation_quaternion", frame=f)
            if n == "pouch":
                PB[n].keyframe_insert("scale", frame=f)

    # =========================================================================
    # 1. G_IDLE (48 frames @ 20 fps = 2.40 s) — LIVELY BREATHING MAGMA TOAD!
    # =========================================================================
    act_idle = make_action("g_idle", rig.animation_data)
    act_idle_mat = make_action("mat_g_idle", nt.animation_data)
    act_idle_sk = make_action("sk_g_idle", sk_block.animation_data)
    act_idle_blob = make_action("blob_g_idle", blob.animation_data)
    rig["g_idle_frames"] = IDLE_FRAMES

    for f in range(IDLE_FRAMES + 1):
        ph = (f % IDLE_FRAMES) / float(IDLE_FRAMES)
        a = 2.0 * math.pi * ph
        # Double-breath toad gulping throat rhythm + main slow heavy breath
        br_main = math.sin(a) + 0.25 * math.sin(2.0 * a - 0.4)
        pouch_pulse = 0.5 * (1.0 + math.sin(2.0 * a - 0.3)) * 0.7 + 0.3 * (0.5 * (1.0 + math.sin(a)))
        sway = math.sin(a - 0.5)
        head_scan = math.sin(a + 0.35) + 0.3 * math.sin(2.0 * a - 0.9)

        # Keep body bobbing clearly without ever compressing legs or dropping pouch below Z=0.02
        bob_z = 0.014 * (br_main + 0.35)
        p = {
            "torso": (0.016 * sway, 0.008 * math.cos(a), bob_z),
            "torso_r": (-1.5 + 2.8 * br_main, -3.0 * sway, 1.8 * sway),
            "chest_r": (1.5 + 4.8 * br_main, -2.5 * sway, 3.2 * sway),
            "hips_r": (-1.0 - 2.6 * br_main, 2.2 * sway, -2.0 * sway),
            # Expressive toad head tilt, slight proud lift on inhale, alert look left/right
            "head_r": (2.5 + 5.5 * math.sin(a - 0.4) + 2.0 * math.sin(2.0 * a), -4.5 * sway, 7.5 * head_scan),
            # Subtle mouth breathing motion (slightly opens on gulp)
            "ljaw_r": (-2.5 * pouch_pulse, 0.0, 0.0),
            # Big lively throat pouch breathing swell (bulges forward -Y and outward X/Z!)
            "pouch_d": (0.008 * sway, -0.026 * pouch_pulse, -0.006 * pouch_pulse),
            "pouch_r": (3.0 * pouch_pulse, -2.5 * sway, 0.0),
            "pouch_s": (1.0 + 0.14 * pouch_pulse, 1.0 + 0.16 * pouch_pulse, 1.0 + 0.11 * pouch_pulse),
        }
        # All 4 feet locked solidly on Z=0
        for k in LEGS:
            p[k] = (0.0, 0.0, -paw_z_min[k] + 0.0003)
            p[k + "_r"] = Z3

        apply_rig_pose(p)
        key_rig(f)

        # Synced magma pouch glow pulse + organic lava-crack flicker (balanced to stay fiery orange-gold, never white!)
        val_pouch.outputs[0].default_value = 0.78 + 0.56 * pouch_pulse
        val_pouch.outputs[0].keyframe_insert("default_value", frame=f)
        val_crack.outputs[0].default_value = 0.95 + 0.22 * math.sin(3.0 * a + 0.6) + 0.12 * math.cos(5.0 * a)
        val_crack.outputs[0].keyframe_insert("default_value", frame=f)

        # Natural quick toad blink around frame 32..36 (strictly 0 at frame 0 & 48!)
        if 31 <= f <= 37:
            t_b = (f - 31) / 6.0
            sk_blink.value = math.sin(math.pi * t_b) ** 1.4
        else:
            sk_blink.value = 0.0
        sk_blink.keyframe_insert("value", frame=f)

        # Blob parked hidden inside mouth during idle
        blob.location = Vector((0.0, -0.32, 0.41))
        blob.scale = Vector((0.001, 0.001, 0.001))
        blob.keyframe_insert("location", frame=f)
        blob.keyframe_insert("scale", frame=f)

    # =========================================================================
    # 2. G_WALK (24 frames @ 20 fps = 1.20 s) — HEAVY TOAD HOP / WADDLE!
    # =========================================================================
    act_walk = make_action("g_walk", rig.animation_data)
    act_walk_mat = make_action("mat_g_walk", nt.animation_data)
    act_walk_sk = make_action("sk_g_walk", sk_block.animation_data)
    act_walk_blob = make_action("blob_g_walk", blob.animation_data)
    rig["g_walk_frames"] = WALK_FRAMES

    # Heavy lumbering diagonal-waddle gait:
    # Pair A (FL + HR) vs Pair B (FR + HL) slightly staggered (heavy toad 4-beat lumber: FR=0.0, HL=0.08, FL=0.50, HR=0.58)
    leg_phase = {"FR": 0.00, "HL": 0.08, "FL": 0.50, "HR": 0.58}
    stance_frac = 0.60
    half_stride = 0.068  # sturdy heavy toad stride

    for f in range(WALK_FRAMES + 1):
        ph = (f % WALK_FRAMES) / float(WALK_FRAMES)
        a = 2.0 * math.pi * ph

        p = {}
        for k in LEGS:
            is_front = k in ("FL", "FR")
            is_left = k in ("FL", "HL")
            u = (ph + leg_phase[k]) % 1.0
            if u <= stance_frac:
                # Planted stance phase: strictly constant treadmill speed on Z=0 (zero sliding when translating!)
                # Keep foot flat (ank_pitch = 0) during stance so claws & heel stay flush on Z=0 without dipping!
                ts = u / stance_frac
                sy = -half_stride + 2.0 * half_stride * ts
                sz = -paw_z_min[k] + 0.0003
                sx = 0.0
                ank_pitch = 0.0
            else:
                # Heavy toad swing/hop step: clear vertical lift + outward bowed swing clearance!
                tw = (u - stance_frac) / (1.0 - stance_frac)
                s = 0.5 - 0.5 * math.cos(math.pi * tw)
                sy = half_stride - 2.0 * half_stride * s
                lift_h = 0.062 if is_front else 0.056
                sz = -paw_z_min[k] + 0.0003 + lift_h * (math.sin(math.pi * tw) ** 0.85)
                sx = (0.018 if is_left else -0.018) * math.sin(math.pi * tw)
                ank_pitch = -14.0 * math.sin(math.pi * tw)
            p[k] = (sx, sy, sz)
            p[k + "_r"] = (ank_pitch, 0.0, 0.0)

        # Heavy side-to-side waddle rock & squat/heave bounce (2x vertical thump, 1x heavy lateral waddle roll!)
        waddle_x = math.sin(a)
        twist_z = math.cos(a)
        hop_bob = math.cos(2.0 * a - 0.35)
        # Keep torso slightly lifted on average (+0.014) so heavy waddle never presses belly/pouch near Z=0!
        p["torso"] = (
            0.032 * waddle_x,
            0.012 * math.sin(2.0 * a),
            0.018 + 0.024 * hop_bob,
        )
        p["torso_r"] = (-2.0 + 4.2 * math.sin(2.0 * a - 0.3), -8.5 * waddle_x, 5.5 * twist_z)
        p["chest_r"] = (1.0 + 4.5 * hop_bob, -5.5 * waddle_x, 6.5 * twist_z)
        p["hips_r"] = (-1.0 - 4.0 * hop_bob, 6.0 * waddle_x, -6.5 * twist_z)
        # Head stabilizes slightly against the heavy waddle while bobbing
        p["head_r"] = (2.0 - 3.5 * hop_bob, 4.0 * waddle_x, -4.5 * twist_z)
        p["ljaw_r"] = (-2.0 * max(0.0, -hop_bob), 0.0, 0.0)

        # Pouch SLOSHES & JIGGLES with phase lag behind the heavy toad footsteps!
        slosh_x = math.sin(a - 0.75)
        slosh_z = math.cos(2.0 * a - 1.15)
        squash = 0.08 * slosh_z
        p["pouch_d"] = (0.022 * slosh_x, -0.012 - 0.014 * slosh_z, 0.008 + 0.014 * slosh_z)
        p["pouch_r"] = (4.5 * slosh_z, -7.5 * slosh_x, 4.0 * slosh_x)
        p["pouch_s"] = (1.05 - squash, 1.04 + 0.6 * squash, 1.0 + squash)

        apply_rig_pose(p)
        key_rig(f)

        # Magma slosh glow shimmer during walk
        val_pouch.outputs[0].default_value = 1.12 + 0.22 * math.sin(2.0 * a - 0.9)
        val_pouch.outputs[0].keyframe_insert("default_value", frame=f)
        val_crack.outputs[0].default_value = 1.05 + 0.15 * math.cos(2.0 * a)
        val_crack.outputs[0].keyframe_insert("default_value", frame=f)

        sk_blink.value = 0.0
        sk_blink.keyframe_insert("value", frame=f)

        blob.location = Vector((0.0, -0.32, 0.41))
        blob.scale = Vector((0.001, 0.001, 0.001))
        blob.keyframe_insert("location", frame=f)
        blob.keyframe_insert("scale", frame=f)

    # =========================================================================
    # 3. G_ATTACK (36 frames @ 20 fps = 1.80 s) — MORTAR MAGMA LOB!
    # =========================================================================
    act_atk = make_action("g_attack", rig.animation_data)
    act_atk_mat = make_action("mat_g_attack", nt.animation_data)
    act_atk_sk = make_action("sk_g_attack", sk_block.animation_data)
    act_atk_blob = make_action("blob_g_attack", blob.animation_data)
    rig["g_attack_frames"] = ATK_FRAMES

    def ease_io(t):
        t = max(0.0, min(1.0, t))
        return t * t * (3.0 - 2.0 * t)

    for f in range(ATK_FRAMES + 1):
        fr = f % ATK_FRAMES

        # Phases:
        # 0..12  : Anticipation — crouch back, aim mortar up, pouch SWELLS BIG + glows intensely!
        # 13..17 : Fire heave — sharp surge forward & up, jaw snaps WIDE open, pouch contracts to expel magma!
        # 18..25 : Recoil & magma pouch jiggle follow-through as blob flies high in arc!
        # 26..35 : Smooth recovery back to exact frame 0 stand pose (seamless loop!)

        if fr <= 12:
            t = ease_io(fr / 12.0)
            crouch_z = -0.016 * t
            lean_y = +0.026 * t            # leans back (+Y) within comfortable leg IK reach
            torso_pitch = 7.5 * t          # pitches front UP aiming skyward!
            chest_pitch = 9.0 * t
            head_pitch = 10.0 * t
            ljaw_open = -3.5 * t
            pouch_swell = t                # 0 -> 1.0 BIG SWELL
            pouch_comp = 0.0
            glow_mult = 0.95 + 1.10 * (t ** 1.3)
            crack_mult = 0.95 + 0.55 * t
        elif fr <= 17:
            t = ease_io((fr - 12) / 5.0)
            # Explosive heave forward (-Y) & upward (+Z), jaw snaps open wide!
            crouch_z = -0.016 * (1.0 - t) + 0.022 * math.sin(math.pi * min(1.0, t * 1.1))
            lean_y = 0.026 * (1.0 - t) - 0.034 * t
            torso_pitch = 7.5 + 4.5 * math.sin(math.pi * t)
            chest_pitch = 9.0 + 8.0 * math.sin(math.pi * t)
            head_pitch = 10.0 + 26.0 * (math.sin(math.pi * min(1.0, t * 1.15)) ** 0.7)  # upper jaw snaps UP wide!
            ljaw_open = -3.5 - 11.5 * math.sin(math.pi * min(1.0, t * 1.1))             # lower lip drops!
            pouch_swell = 1.0 - t          # rapidly compresses during spit!
            pouch_comp = t
            glow_mult = 2.05 - 0.85 * t
            crack_mult = 1.50 - 0.30 * t
        elif fr <= 25:
            t = (fr - 17) / 8.0
            e = ease_io(t)
            # Recoil settle + wet magma pouch jiggle rebound!
            jiggle = math.sin(2.0 * math.pi * t) * (1.0 - t)
            crouch_z = -0.010 * math.sin(math.pi * t)
            lean_y = -0.034 * (1.0 - e) + 0.008 * math.sin(math.pi * t)
            torso_pitch = 7.5 * (1.0 - e) - 1.5 * math.sin(math.pi * t)
            chest_pitch = 9.0 * (1.0 - e) - 2.0 * math.sin(math.pi * t)
            head_pitch = 14.0 * (1.0 - e)
            ljaw_open = -7.0 * (1.0 - e)
            pouch_swell = 0.22 * jiggle
            pouch_comp = (1.0 - e) * 0.65
            glow_mult = 1.20 - 0.20 * e
            crack_mult = 1.20 - 0.18 * e
        else:
            t = ease_io((fr - 25) / 11.0)
            crouch_z = 0.0
            lean_y = 0.0
            torso_pitch = 0.0
            chest_pitch = 0.0
            head_pitch = 0.0
            ljaw_open = 0.0
            pouch_swell = 0.0
            pouch_comp = 0.0
            glow_mult = 1.00 - 0.05 * t
            crack_mult = 1.02 - 0.07 * t

        # Pouch transform: BIG noticeable forward/sideways inflation during anticipation, sharp compression on fire!
        ps_x = 1.0 + 0.26 * pouch_swell - 0.12 * pouch_comp
        ps_y = 1.0 + 0.30 * pouch_swell - 0.14 * pouch_comp
        ps_z = 1.0 + 0.18 * pouch_swell - 0.08 * pouch_comp
        # Lift pouch slightly as it swells so its lower belly stays well above Z=0.02!
        pd_y = -0.044 * pouch_swell + 0.020 * pouch_comp
        pd_z = +0.020 * pouch_swell + 0.008 * pouch_comp

        p = {
            "torso": (0.0, lean_y, 0.006 + crouch_z),
            "torso_r": (torso_pitch, 0.0, 0.0),
            "chest_r": (chest_pitch, 0.0, 0.0),
            "hips_r": (-0.45 * torso_pitch, 0.0, 0.0),
            "head_r": (head_pitch, 0.0, 0.0),
            "ljaw_r": (ljaw_open, 0.0, 0.0),
            "pouch_d": (0.0, pd_y, pd_z),
            "pouch_r": (5.0 * pouch_swell - 4.0 * pouch_comp, 0.0, 0.0),
            "pouch_s": (ps_x, ps_y, ps_z),
        }
        # All 4 feet planted firmly with zero slide during the entire mortar shot!
        for k in LEGS:
            p[k] = (0.0, 0.0, -paw_z_min[k] + 0.0003)
            p[k + "_r"] = Z3

        apply_rig_pose(p)
        key_rig(f)

        val_pouch.outputs[0].default_value = glow_mult
        val_pouch.outputs[0].keyframe_insert("default_value", frame=f)
        val_crack.outputs[0].default_value = crack_mult
        val_crack.outputs[0].keyframe_insert("default_value", frame=f)

        sk_blink.value = 0.0
        sk_blink.keyframe_insert("value", frame=f)

        # Separate Magma Blob ballistic mortar trajectory (launches frame 14 -> high arc -> exits frame 27!)
        if 14 <= fr <= 27:
            u = (fr - 14) / 13.0  # 0.0 at mouth exit -> 1.0 at end of arc
            # Start right inside/at the open mouth during peak heave
            y0, z0 = -0.36, 0.48
            # High mortar arc flying forward (-Y) and high UP (+Z), peaking around u=0.58 then curving over walls!
            by = y0 - 0.62 * u
            bz = z0 + 1.18 * u - 0.88 * (u ** 2)
            # Grow rapidly out of mouth (u=0..0.15), full size in flight, shrink smoothly at end of arc (u=0.88..1.0)
            if u < 0.15:
                bs = 0.35 + 0.65 * (u / 0.15)
            elif u > 0.85:
                bs = max(0.001, 1.0 - (u - 0.85) / 0.15)
            else:
                bs = 1.0 + 0.08 * math.sin(u * math.pi * 4.0)
            blob.location = Vector((0.0, by, bz))
            blob.scale = Vector((bs, bs, bs))
            blob.rotation_euler = Euler((u * 5.2, u * 3.1, u * 2.4), "XYZ")
        else:
            blob.location = Vector((0.0, -0.32, 0.41))
            blob.scale = Vector((0.001, 0.001, 0.001))
            blob.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        blob.keyframe_insert("location", frame=f)
        blob.keyframe_insert("scale", frame=f)
        blob.keyframe_insert("rotation_euler", frame=f)

    # Set default active action to g_idle at frame 0
    rig.animation_data.action = act_idle
    if hasattr(rig.animation_data, "action_slot") and act_idle.slots:
        rig.animation_data.action_slot = act_idle.slots[0]
    nt.animation_data.action = act_idle_mat
    if hasattr(nt.animation_data, "action_slot") and act_idle_mat.slots:
        nt.animation_data.action_slot = act_idle_mat.slots[0]
    sk_block.animation_data.action = act_idle_sk
    if hasattr(sk_block.animation_data, "action_slot") and act_idle_sk.slots:
        sk_block.animation_data.action_slot = act_idle_sk.slots[0]
    blob.animation_data.action = act_idle_blob
    if hasattr(blob.animation_data, "action_slot") and act_idle_blob.slots:
        blob.animation_data.action_slot = act_idle_blob.slots[0]

    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.frame_start = 0
    sc.frame_end = IDLE_FRAMES - 1
    sc.frame_set(0)
    bpy.context.view_layer.update()


def main():
    body, co = load_and_normalize(SRC)
    vcol, _ = sample_vertex_colors(body, co)
    val_pouch, val_crack, _ = build_emission_and_shader(body, co, vcol)
    sk_blink = create_eyelid_shape_key(body, co)
    rig, paw_z_min, _ = build_rig_and_skin(body, co, vcol)
    blob = build_magma_blob()
    build_actions(rig, body, blob, paw_z_min, val_pouch, val_crack, sk_blink)

    # Save .blend (with packed images)
    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("WROTE", OUT_BLEND)

    # Export .glb (including armature, body, blob, and all 3 actions)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
    )
    print("WROTE", OUT_GLB)


if __name__ == "__main__":
    main()
