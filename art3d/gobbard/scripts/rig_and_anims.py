#!/usr/bin/env python3
"""Build Gobbard Level 1 (Round 2) complete mesh polish, rig, magma/mouth/shell/eye
emission shader, molten magma bomb + trailing droplets (collection `g_blob`),
and three seamless looping actions:
  - `g_idle`   (48 frames @ 20 fps = 2.40 s)
  - `g_walk`   (24 frames @ 20 fps = 1.20 s)
  - `g_attack` (36 frames @ 20 fps = 1.80 s)

Round 2 fixes built in:
  1. Distinct wide ochre head standing clear of shell + prominent golden slit-pupil eyes.
  2. Lowered compact back shell (~14% dome compression) with sharp bold dorsal spikes.
  3. Dark charred red mouth interior with deep glowing orange throat (zero pale pink/white).
  4. Root-cause fix of pouch-body white blowout wedge (zero grazing white Coat, strict
     ochre exclusion, smooth stretch-free pouch-chest skinning).
  5. Bright luminous orange-yellow translucent pouch across entire surface with glowing veins.
  6. Walk cycle with constant limb lengths (max leg extension < 0.90, zero rubber stretching).
  7. Molten volcanic magma bomb (dark basalt crust + fiery cracks + 3 trailing droplets in
     `g_blob`), spawning strictly inside the open mouth cavity and launching steeply UP in
     a high mortar arc.

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/rig_and_anims.py -- work/gobbard-L1-r2-fixed.glb models/gobbard-L1.blend models/gobbard-L1.glb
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

    # Smoothly lower ONLY the back shell carapace dome (~15%) behind the neck (y > -0.21, z > 0.28)
    # so body + huge glowing pouch + distinct ochre head dominate (matching gobbard-t3-full.png!),
    # while preserving & subtly crisping the sharp dorsal ridge spikes!
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    w_shell_dome = smoothstep(-0.22, -0.06, y) * smoothstep(0.28, 0.36, z)
    spike_tip = smoothstep(0.565, 0.598, z) * (1.0 - smoothstep(0.04, 0.14, np.abs(x))) * smoothstep(-0.22, -0.10, y)
    comp = 0.155 * w_shell_dome * (1.0 - 0.35 * spike_tip)
    z_new = np.where(z > 0.28, 0.28 + (z - 0.28) * (1.0 - comp), z)

    # Gently clear the inner underbelly AND the mid-flank arch between front & hind feet off Z=0
    # so ONLY the 4 actual clawed feet plant at Z=0 and the belly never scrapes below ground!
    belly_center = (
        (1.0 - smoothstep(0.115, 0.175, np.abs(x)))
        * (1.0 - smoothstep(0.025, 0.070, z_new))
        * smoothstep(-0.26, -0.18, y)
        * (1.0 - smoothstep(0.14, 0.24, y))
    )
    mid_flank_arch = (
        (1.0 - smoothstep(0.20, 0.26, np.abs(x)))
        * (1.0 - smoothstep(0.020, 0.065, z_new))
        * smoothstep(-0.085, -0.045, y)
        * (1.0 - smoothstep(0.045, 0.085, y))
    )
    belly_clear = np.maximum(belly_center, mid_flank_arch)
    z_new = z_new + 0.035 * belly_clear
    co[:, 2] = z_new

    for i, v in enumerate(body.data.vertices):
        v.co = Vector(co[i].tolist())
    body.data.update()
    print(f"NORMALIZED + SHELL-LOWERED bbox: lo={co.min(0).round(4).tolist()} hi={co.max(0).round(4).tolist()}")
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
    """Add smooth spatial vertex attributes (`zone_pouch`, `zone_shell`, `zone_eye`,
    `zone_mouth_inner`, `zone_throat_glow`) and wire high-res 2048x2048 Cycles emission
    and base-color calibration into Principled BSDF:
      - Pouch: bright luminous orange-yellow translucent magma sac across its WHOLE surface
        with bright golden-orange veins, ZERO maroon top half and ZERO white blown-out wedge.
      - Mouth interior: dark charred crimson flesh with deep fiery orange throat glow (zero pale pink/white).
      - Shell cracks: crisp glowing orange-red fissures strictly inside the obsidian back shell.
      - Eyes: prominent bright golden-yellow iris with subtle emission (leaving dark vertical slit pupil crisp).
    """
    r, g, b = vcol.T
    x, y, z = co.T

    # 1. Pouch zone: full bulging translucent magma throat sac (smooth organic feather up to lower lip z=0.365!)
    d_pouch = np.sqrt((x / 0.295) ** 2 + ((y + 0.395) / 0.225) ** 2 + ((z - 0.230) / 0.175) ** 2)
    not_under_crease = 1.0 - (1.0 - smoothstep(0.090, 0.135, z)) * smoothstep(-0.34, -0.24, y)
    zone_pouch = (
        (1.0 - smoothstep(0.76, 1.08, d_pouch))
        * (1.0 - smoothstep(0.335, 0.372, z))
        * smoothstep(0.055, 0.095, z)
        * smoothstep(0.195, 0.270, -y)
        * not_under_crease
    )

    # 2. Mouth interior & deep fiery throat glow (Fault 3: dark charred crimson + deep orange throat!)
    # Open mouth cavity behind the front lip/teeth rim (y > -0.450, z in [0.358, 0.448])
    zone_mouth_inner = (
        (1.0 - smoothstep(0.115, 0.165, np.abs(x)))
        * smoothstep(-0.455, -0.415, y)
        * (1.0 - smoothstep(-0.200, -0.155, y))
        * smoothstep(0.355, 0.378, z)
        * (1.0 - smoothstep(0.428, 0.452, z))
    )
    # Deep glowing orange throat strictly deep inside the back-floor of the mouth cavity (never on teeth/lips!)
    zone_throat_glow = (
        (1.0 - smoothstep(0.055, 0.100, np.abs(x)))
        * smoothstep(-0.365, -0.320, y)
        * (1.0 - smoothstep(-0.205, -0.165, y))
        * smoothstep(0.365, 0.384, z)
        * (1.0 - smoothstep(0.410, 0.432, z))
    )

    # 3. Armoured back shell zone: strictly behind the ochre head (y > -0.21) and above the legs!
    zone_shell = smoothstep(-0.225, -0.135, y) * smoothstep(0.255, 0.320, z) * (1.0 - zone_pouch)

    # 4. Eye zone: tight spheres around left (+0.095, -0.394, 0.512) & right (-0.094, -0.396, 0.512) eyes
    d_el = np.sqrt(((x - 0.095) / 0.044) ** 2 + ((y + 0.394) / 0.048) ** 2 + ((z - 0.510) / 0.036) ** 2)
    d_er = np.sqrt(((x + 0.094) / 0.044) ** 2 + ((y + 0.396) / 0.048) ** 2 + ((z - 0.510) / 0.036) ** 2)
    zone_eye = np.clip(np.maximum(1.0 - smoothstep(0.48, 1.0, d_el), 1.0 - smoothstep(0.48, 1.0, d_er)), 0.0, 1.0)

    me = body.data
    for aname, arr in (
        ("zone_pouch", zone_pouch),
        ("zone_mouth_inner", zone_mouth_inner),
        ("zone_throat_glow", zone_throat_glow),
        ("zone_shell", zone_shell),
        ("zone_eye", zone_eye),
    ):
        if aname in me.attributes:
            me.attributes.remove(me.attributes[aname])
        at = me.attributes.new(aname, "FLOAT", "POINT")
        at.data.foreach_set("value", arr.astype(np.float32))

    print(
        f"ZONES: pouch={(zone_pouch > 0.5).sum()} mouth_in={(zone_mouth_inner > 0.5).sum()} "
        f"throat={(zone_throat_glow > 0.5).sum()} shell={(zone_shell > 0.5).sum()} eye={(zone_eye > 0.5).sum()}"
    )

    mat = body.data.materials[0]
    mat.name = "gobbard_mat"
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex_node = next(
        n for n in nt.nodes if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"
    )
    tex_sock = tex_node.outputs["Color"]

    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-640, -350)
    nt.links.new(tex_sock, sep.inputs["Color"])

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

    # --- A. POUCH MAGMA GLOW (Faults 4 & 5: bright translucent orange-yellow across WHOLE pouch, ZERO white blowout!) ---
    # Strict colour gate: pouch magma has strongly red-orange dominant RGB (excludes ochre skin where G is high!)
    r_minus_b = math_node("SUBTRACT", sep.outputs["Red"], sep.outputs["Blue"], clamp=True, loc=(-420, -300))
    g_x21 = math_node("MULTIPLY", sep.outputs["Green"], 2.15, loc=(-420, -420))
    red_dom = math_node("SUBTRACT", sep.outputs["Red"], g_x21.outputs[0], clamp=True, loc=(-240, -380))
    # Also allow hot glowing orange-yellow veins inside the pouch where R > 0.35 and R > 1.3*G and B < 0.04
    g_x13 = math_node("MULTIPLY", sep.outputs["Green"], 1.35, loc=(-420, -520))
    r_gt_g = math_node("SUBTRACT", sep.outputs["Red"], g_x13.outputs[0], clamp=True, loc=(-240, -520))
    sac_red = map_range(red_dom.outputs[0], 0.025, 0.085, 0.0, 1.0, loc=(-40, -360))
    vein_hi = map_range(r_gt_g.outputs[0], 0.06, 0.20, 0.0, 1.0, loc=(-40, -520))
    pouch_col_mask = math_node("MAXIMUM", sac_red.outputs["Result"], vein_hi.outputs["Result"], clamp=True, loc=(140, -420))

    attr_pouch = nt.nodes.new("ShaderNodeAttribute")
    attr_pouch.attribute_name = "zone_pouch"
    attr_pouch.location = (-40, -220)
    pouch_mask = math_node("MULTIPLY", attr_pouch.outputs["Fac"], pouch_col_mask.outputs[0], clamp=True, loc=(300, -340))

    # Vein heat factor: driven directly by s77's linear Green channel (p25=0.012 sac wall -> p98=0.165 hot veins!)
    # PLUS a subtle 22% procedural glowing magma-vein filament boost in 3D Object space so veins wrap vividly across the entire pouch!
    vein_tex = map_range(sep.outputs["Green"], 0.014, 0.145, 0.0, 1.0, loc=(40, -640))

    tc_p = nt.nodes.new("ShaderNodeTexCoord")
    tc_p.location = (-640, -760)
    noi_p = nt.nodes.new("ShaderNodeTexNoise")
    noi_p.location = (-440, -820)
    noi_p.inputs["Scale"].default_value = 9.0
    noi_p.inputs["Detail"].default_value = 5.0
    nt.links.new(tc_p.outputs["Object"], noi_p.inputs["Vector"])
    vmix_p = nt.nodes.new("ShaderNodeMix")
    vmix_p.data_type = "VECTOR"
    vmix_p.location = (-260, -760)
    vmix_p.inputs[0].default_value = 0.10
    nt.links.new(tc_p.outputs["Object"], vmix_p.inputs[4])
    nt.links.new(noi_p.outputs["Color"], vmix_p.inputs[5])
    vor_p = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_p.feature = "DISTANCE_TO_EDGE"
    vor_p.location = (-80, -760)
    vor_p.inputs["Scale"].default_value = 11.0
    nt.links.new(vmix_p.outputs[1], vor_p.inputs["Vector"])
    proc_vein = map_range(vor_p.outputs["Distance"], 0.0, 0.085, 0.65, 0.0, loc=(100, -760))
    vein_heat = math_node("MAXIMUM", vein_tex.outputs["Result"], proc_vein.outputs["Result"], clamp=True, loc=(260, -680))

    # Translucent luminous inner glow across WHOLE pouch:
    # 0.34 on fiery orange-red sac walls -> 1.32 on blazing golden-yellow veins (ZERO washout, ZERO maroon!)
    pouch_base_str = map_range(vein_heat.outputs[0], 0.0, 1.0, 0.34, 1.32, loc=(400, -640))
    pouch_str_raw = math_node("MULTIPLY", pouch_mask.outputs[0], pouch_base_str.outputs["Result"], loc=(540, -500))

    val_pouch = nt.nodes.new("ShaderNodeValue")
    val_pouch.name = "pouch_emit_mult"
    val_pouch.label = "pouch_emit_mult"
    val_pouch.outputs[0].default_value = 1.0
    val_pouch.location = (540, -660)
    pouch_str = math_node("MULTIPLY", pouch_str_raw.outputs[0], val_pouch.outputs[0], loc=(700, -540))

    # Bright fiery orange-yellow concept ramp (NO dark maroon, ZERO white stop at 1.0!)
    # ALWAYS configure elements[0] and elements[-1] BEFORE calling elements.new()!
    ramp_pouch = nt.nodes.new("ShaderNodeValToRGB")
    ramp_pouch.location = (360, -880)
    cr = ramp_pouch.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.88, 0.13, 0.005, 1.0)    # vibrant translucent fiery red-orange sac wall
    cr.elements[-1].position = 0.92
    cr.elements[-1].color = (1.0, 0.68, 0.022, 1.0)    # blazing golden-yellow magma veins
    e1 = cr.elements.new(0.45)
    e1.color = (1.0, 0.34, 0.010, 1.0)                 # luminous bright molten orange mid-flesh
    nt.links.new(vein_heat.outputs[0], ramp_pouch.inputs["Fac"])

    # --- B. DEEP ORANGE THROAT GLOW (Fault 3) ---
    attr_throat = nt.nodes.new("ShaderNodeAttribute")
    attr_throat.attribute_name = "zone_throat_glow"
    attr_throat.location = (320, -1040)
    throat_str0 = math_node("MULTIPLY", attr_throat.outputs["Fac"], 0.85, loc=(500, -1040))
    throat_str = math_node("MULTIPLY", throat_str0.outputs[0], val_pouch.outputs[0], loc=(680, -1040))

    # --- C. SHELL LAVA CRACKS (pixel-sharp fiery orange-red fissures between obsidian plates!) ---
    crack_sel = map_range(r_minus_b.outputs[0], 0.055, 0.18, 0.0, 1.0, loc=(-40, -1200))
    crack_red = map_range(red_dom.outputs[0], 0.016, 0.065, 0.0, 1.0, loc=(-40, -1340))
    crack_col = math_node("MULTIPLY", crack_sel.outputs["Result"], crack_red.outputs["Result"], clamp=True, loc=(140, -1260))

    attr_shell = nt.nodes.new("ShaderNodeAttribute")
    attr_shell.attribute_name = "zone_shell"
    attr_shell.location = (-40, -1480)
    crack_mask = math_node("MULTIPLY", attr_shell.outputs["Fac"], crack_col.outputs[0], clamp=True, loc=(320, -1320))

    val_crack = nt.nodes.new("ShaderNodeValue")
    val_crack.name = "crack_emit_mult"
    val_crack.label = "crack_emit_mult"
    val_crack.outputs[0].default_value = 1.0
    val_crack.location = (320, -1460)
    crack_str0 = math_node("MULTIPLY", crack_mask.outputs[0], 1.45, loc=(500, -1320))
    crack_str = math_node("MULTIPLY", crack_str0.outputs[0], val_crack.outputs[0], loc=(680, -1360))

    # --- D. GOLDEN EYE GLOW (Fault 1: readable ~3x3 px gold dot at 1x, crisp dark slit pupil at 4x!) ---
    rg_min = math_node("MINIMUM", sep.outputs["Red"], sep.outputs["Green"], loc=(-220, -1620))
    yel_raw = math_node("SUBTRACT", rg_min.outputs[0], sep.outputs["Blue"], clamp=True, loc=(-40, -1620))
    # Gate excludes dark vertical slit pupil (where G < 0.05) while capturing the full bright golden iris!
    yel_mask = map_range(yel_raw.outputs[0], 0.06, 0.18, 0.0, 1.0, loc=(140, -1620))

    attr_eye = nt.nodes.new("ShaderNodeAttribute")
    attr_eye.attribute_name = "zone_eye"
    attr_eye.location = (140, -1780)
    eye_mask = math_node("MULTIPLY", attr_eye.outputs["Fac"], yel_mask.outputs["Result"], clamp=True, loc=(320, -1680))

    val_eye = nt.nodes.new("ShaderNodeValue")
    val_eye.name = "eye_emit_mult"
    val_eye.label = "eye_emit_mult"
    val_eye.outputs[0].default_value = 0.95
    val_eye.location = (320, -1820)
    eye_str = math_node("MULTIPLY", eye_mask.outputs[0], val_eye.outputs[0], loc=(680, -1700))

    def mix_rgba(fac_in, a_in, b_in, loc=(0, 0)):
        """Blender 4+/5+ safe RGBA Mix: Factor=inputs[0], A=inputs[6], B=inputs[7], Result=outputs[2]."""
        nd = nt.nodes.new("ShaderNodeMix")
        nd.data_type = "RGBA"
        nd.clamp_factor = True
        nd.location = loc
        if isinstance(fac_in, (int, float)):
            nd.inputs[0].default_value = fac_in
        else:
            nt.links.new(fac_in, nd.inputs[0])
        if isinstance(a_in, (tuple, list)):
            nd.inputs[6].default_value = a_in
        else:
            nt.links.new(a_in, nd.inputs[6])
        if isinstance(b_in, (tuple, list)):
            nd.inputs[7].default_value = b_in
        else:
            nt.links.new(b_in, nd.inputs[7])
        return nd

    # --- COMBINE EMISSION STRENGTH & COLOR (exact RGBA socket indices 6, 7 -> output 2!) ---
    s_pt = math_node("ADD", pouch_str.outputs[0], throat_str.outputs[0], loc=(860, -700))
    s_pc = math_node("ADD", s_pt.outputs[0], crack_str.outputs[0], loc=(960, -860))
    s_tot = math_node("ADD", s_pc.outputs[0], eye_str.outputs[0], loc=(1080, -960))

    mix_ec0 = mix_rgba(attr_throat.outputs["Fac"], ramp_pouch.outputs["Color"], (1.0, 0.28, 0.010, 1.0), loc=(860, -1040))
    mix_ec1 = mix_rgba(crack_mask.outputs[0], mix_ec0.outputs[2], (1.0, 0.24, 0.010, 1.0), loc=(980, -1180))
    mix_ec2 = mix_rgba(eye_mask.outputs[0], mix_ec1.outputs[2], (1.0, 0.76, 0.035, 1.0), loc=(1120, -1300))

    nt.links.new(mix_ec2.outputs[2], bsdf.inputs["Emission Color"])
    nt.links.new(s_tot.outputs[0], bsdf.inputs["Emission Strength"])

    # --- BASE COLOR ENRICHMENT (exact RGBA socket indices 6, 7 -> output 2!) ---
    # 1) Lift pouch diffuse toward bright fiery orange-yellow (38% blend -> rich translucent veins!)
    pouch_bc_fac = math_node("MULTIPLY", pouch_mask.outputs[0], 0.38, clamp=True, loc=(440, 160))
    mix_bc1 = mix_rgba(pouch_bc_fac.outputs[0], tex_sock, ramp_pouch.outputs["Color"], loc=(620, 160))

    # 2) Darken mouth interior to dark charred crimson flesh (Fault 3: zero pale pink/white inside mouth!)
    attr_mouth = nt.nodes.new("ShaderNodeAttribute")
    attr_mouth.attribute_name = "zone_mouth_inner"
    attr_mouth.location = (440, 320)
    mouth_bc_fac = math_node("MULTIPLY", attr_mouth.outputs["Fac"], 0.92, clamp=True, loc=(620, 320))
    mix_bc2 = mix_rgba(mouth_bc_fac.outputs[0], mix_bc1.outputs[2], (0.055, 0.005, 0.003, 1.0), loc=(800, 220))

    # 3) Slightly brighten golden eye iris base color so it pops even in shadow
    eye_bc_fac = math_node("MULTIPLY", eye_mask.outputs[0], 0.45, clamp=True, loc=(800, 380))
    mix_bc3 = mix_rgba(eye_bc_fac.outputs[0], mix_bc2.outputs[2], (1.0, 0.72, 0.035, 1.0), loc=(960, 260))
    nt.links.new(mix_bc3.outputs[2], bsdf.inputs["Base Color"])

    # Keep Coat Weight = 0.0 (Fault 4: eliminates grazing white Fresnel rim blowout on pouch-body junction!)
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0

    return val_pouch, val_crack, val_eye


def create_eyelid_shape_key(body, co):
    """Create a clean, subtle `eye_blink` shape key that closes the upper eyelids down over the golden eyes."""
    body.shape_key_add(name="Basis", from_mix=False)
    sk = body.shape_key_add(name="eye_blink", from_mix=False)
    sk.value = 0.0

    x, y, z = co.T
    # Upper eyelid brow right above each golden eye: L (+0.095, -0.394, 0.526), R (-0.094, -0.396, 0.526)
    d_l = np.sqrt(((x - 0.095) / 0.042) ** 2 + ((y + 0.394) / 0.048) ** 2 + ((z - 0.525) / 0.022) ** 2)
    d_r = np.sqrt(((x + 0.094) / 0.042) ** 2 + ((y + 0.396) / 0.048) ** 2 + ((z - 0.525) / 0.022) ** 2)
    w_lid = np.clip(np.maximum(1.0 - smoothstep(0.35, 1.0, d_l), 1.0 - smoothstep(0.35, 1.0, d_r)), 0.0, 1.0)
    for i in np.nonzero(w_lid > 1e-4)[0]:
        w = float(w_lid[i])
        sk.data[i].co = Vector((
            co[i, 0],
            co[i, 1] - 0.008 * w,
            co[i, 2] - 0.026 * w,
        ))
    print(f"SHAPE KEY eye_blink: affected={(w_lid > 0.1).sum()} verts")
    return sk


def build_rig_and_skin(body, co, vcol):
    """Build toad 4-leg IK armature + torso/chest/hips + head(upper jaw) + lower_jaw + pouch bones,
    with smooth, stretch-free dual-quaternion skinning (zero rubber limbs, zero crease tearing!).
    """
    feet_only = co[(co[:, 2] < 0.055) & (np.abs(co[:, 0]) > 0.12)]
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
    add_bone("chest", (0.0, -0.06, 0.27), (0.0, -0.22, 0.34), parent="torso", connect=True, deform=True)
    add_bone("hips", (0.0, 0.04, 0.25), (0.0, 0.30, 0.27), parent="torso", connect=False, deform=True)

    # Distinct wide toad head (upper jaw/brow/eyes above z=0.405), lower jaw rim, and glowing throat pouch
    add_bone("head", (0.0, -0.20, 0.435), (0.0, -0.45, 0.485), parent="chest", connect=False, deform=True)
    add_bone("lower_jaw", (0.0, -0.20, 0.390), (0.0, -0.46, 0.382), parent="chest", connect=False, deform=True)
    add_bone("pouch", (0.0, -0.26, 0.230), (0.0, -0.48, 0.225), parent="chest", connect=False, deform=True)

    # 4 short thick bowed toad legs with generous bend headroom so IK NEVER hyper-extends!
    leg_joints = {}
    ik_rest = {}
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        s = 1.0 if is_pos_x else -1.0
        px, py = paw_xy[k]
        if is_front:
            p_top = (s * 0.185, -0.145, 0.265)
            p_mid = (s * 0.305, -0.195, 0.172)   # generous outward elbow bend (rest ext ratio ~0.79)
            p_ank = (px, py + 0.025, 0.062)
            p_toe = (px, py - 0.085, 0.015)
            par = "torso"
        else:
            p_top = (s * 0.195, 0.180, 0.255)
            p_mid = (s * 0.325, 0.215, 0.172)    # generous outward knee bend (rest ext ratio ~0.79)
            p_ank = (px, py + 0.010, 0.062)
            p_toe = (px, py - 0.085, 0.015)
            par = "hips"
        leg_joints[k] = (p_top, p_mid, p_ank, p_toe)
        ik_rest[k] = p_ank
        add_bone(f"{k}_up", p_top, p_mid, parent=par, connect=False, deform=True)
        add_bone(f"{k}_lo", p_mid, p_ank, parent=f"{k}_up", connect=True, deform=True)
        add_bone(f"{k}_foot", p_ank, p_toe, parent=f"{k}_lo", connect=True, deform=True)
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

    body.parent = rig
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    mod.use_deform_preserve_volume = True

    deform_bones = [b.name for b in rig.data.bones if b.use_deform]
    vg_idx = {}
    for bn in deform_bones:
        vg = body.vertex_groups.new(name=bn)
        vg_idx[bn] = vg.index

    N = len(co)
    W = np.zeros((N, len(deform_bones)), dtype=np.float64)
    x, y, z = co.T

    # 1. Assign 4 legs with smooth C1 spatial envelopes (NO color cliff, NO harsh hard-foot cliff near shoulder!)
    leg_total = np.zeros(N, dtype=np.float64)
    for k, is_front, is_pos_x in (("FL", True, True), ("FR", True, False), ("HL", False, True), ("HR", False, False)):
        s = 1.0 if is_pos_x else -1.0
        x_side = x * s
        # Smooth lateral transition well away from the front pouch (|x| > 0.16 at z > 0.08)
        x_lo = np.where(z < 0.075, 0.125, 0.165) if is_front else np.where(z < 0.075, 0.145, 0.175)
        x_hi = x_lo + 0.075
        y_gate = (1.0 - smoothstep(-0.07, 0.04, y)) if is_front else smoothstep(-0.02, 0.09, y)
        # Keep front leg away from frontmost bulging pouch cleanly via smooth spatial ramp (NOT color threshold!)
        not_pouch_front = 1.0 - (1.0 - smoothstep(0.18, 0.25, x_side)) * smoothstep(0.24, 0.34, -y) * smoothstep(0.08, 0.14, z) if is_front else 1.0
        z_gate = 1.0 - smoothstep(0.23, 0.33, z)
        leg_env = smoothstep(x_lo, x_hi, x_side) * y_gate * z_gate * not_pouch_front

        w_foot = 1.0 - smoothstep(0.045, 0.105, z)
        w_lo = smoothstep(0.045, 0.105, z) * (1.0 - smoothstep(0.155, 0.215, z))
        w_up = smoothstep(0.155, 0.215, z)

        # Lock ground-contact paw pads (z < 0.052) smoothly to foot bone for zero foot-slide & zero Z<0 dip!
        pad_blend = (1.0 - smoothstep(0.042, 0.064, z)) * smoothstep(0.115, 0.155, x_side) * y_gate
        leg_env = np.maximum(leg_env, pad_blend)
        w_foot = w_foot * (1.0 - pad_blend) + pad_blend
        w_lo = w_lo * (1.0 - pad_blend)
        w_up = w_up * (1.0 - pad_blend)

        W[:, vg_idx[f"{k}_foot"]] += leg_env * w_foot
        W[:, vg_idx[f"{k}_lo"]] += leg_env * w_lo
        W[:, vg_idx[f"{k}_up"]] += leg_env * w_up
        leg_total += leg_env

    leg_scale = np.where(leg_total > 1.0, 1.0 / np.maximum(leg_total, 1e-9), 1.0)
    W *= leg_scale[:, None]
    trunk_rem = np.clip(1.0 - np.minimum(leg_total, 1.0), 0.0, 1.0)

    # 2. Pouch bone: smooth broad falloff across the magma sac so swelling never pinches or stretches the chest crease!
    d_pouch = np.sqrt((x / 0.245) ** 2 + ((y + 0.38) / 0.220) ** 2 + ((z - 0.225) / 0.165) ** 2)
    w_pouch = (
        (1.0 - smoothstep(0.62, 1.15, d_pouch))
        * (1.0 - smoothstep(0.350, 0.395, z))
        * smoothstep(0.15, 0.28, -y)
        * trunk_rem
    )

    # 3. Head (distinct wide ochre skull, brow, golden eyes, upper teeth/lip strictly ABOVE mouth split z=0.405!)
    w_head = (
        smoothstep(0.394, 0.436, z)
        * smoothstep(0.17, 0.29, -y)
        * (1.0 - smoothstep(0.24, 0.32, np.abs(x)))
        * trunk_rem
    )

    # 4. Lower jaw (fleshy lower lip rim between pouch and mouth gap: z in [0.355, 0.405], y < -0.22)
    w_ljaw = (
        smoothstep(0.348, 0.378, z)
        * (1.0 - smoothstep(0.394, 0.426, z))
        * smoothstep(0.19, 0.30, -y)
        * (1.0 - smoothstep(0.22, 0.29, np.abs(x)))
        * trunk_rem
    )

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
    w_chest = smoothstep(-0.02, 0.18, -y)
    w_hips = smoothstep(0.02, 0.22, y)
    w_torso = np.clip(1.0 - 0.85 * w_chest - 0.85 * w_hips, 0.15, 1.0)
    sp_norm = np.maximum(w_chest + w_hips + w_torso, 1e-9)
    W[:, vg_idx["chest"]] = spine_rem * (w_chest / sp_norm)
    W[:, vg_idx["hips"]] = spine_rem * (w_hips / sp_norm)
    W[:, vg_idx["torso"]] = spine_rem * (w_torso / sp_norm)

    # Keep top 4 influences per vertex (glTF 2.0 standard, zero export truncation!) and normalize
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
    """Create the separate molten volcanic magma bomb + 3 small trailing magma droplets
    in their own collection `g_blob` (Fault 7a: dark charred basalt crust + glowing
    fiery orange-red cracks, strong emission — NOT pale yellow sponge!)."""
    col = bpy.data.collections.new("g_blob")
    bpy.context.scene.collection.children.link(col)

    def make_lump(name, radius, subdivs=4, seed_off=0.0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=radius)
        for v in bm.verts:
            p = v.co
            f1 = 22.0 / max(radius / 0.105, 0.35)
            n = (
                0.11 * math.sin(p.x * f1 + 0.5 + seed_off) * math.cos(p.y * (f1 * 0.9) - 0.3 + seed_off)
                + 0.08 * math.sin(p.z * (f1 * 1.15) + p.x * (f1 * 0.7))
                + 0.04 * math.cos(p.y * (f1 * 1.35) - p.z * (f1 * 1.1) + seed_off)
            )
            v.co = p * (1.0 + n)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name + "_mesh")
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        ob = bpy.data.objects.new(name, me)
        col.objects.link(ob)
        return ob

    blob = make_lump("g_magma_blob", radius=0.105, subdivs=4, seed_off=0.0)

    # Molten magma bomb material matching gobbard-t3-full.png:
    # ~60% dark charred volcanic crust chunks separated by vivid glowing fiery orange-red/gold cracks!
    mat = bpy.data.materials.new("g_magma_blob_mat")
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (680, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (360, 0)
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-760, 0)

    noi = nt.nodes.new("ShaderNodeTexNoise")
    noi.location = (-560, -180)
    noi.inputs["Scale"].default_value = 14.0
    noi.inputs["Detail"].default_value = 6.0
    noi.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], noi.inputs["Vector"])

    # Exact VECTOR socket indices for Blender 4+/5+: Factor=0, A=4, B=5, Result=1!
    vmix = nt.nodes.new("ShaderNodeMix")
    vmix.data_type = "VECTOR"
    vmix.location = (-360, 0)
    vmix.inputs[0].default_value = 0.055
    nt.links.new(tc.outputs["Object"], vmix.inputs[4])
    nt.links.new(noi.outputs["Color"], vmix.inputs[5])

    # Scale=12 on r=0.105 orb -> bold tectonic dark basalt crust chunks with fiery glowing magma cracks!
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.location = (-160, 0)
    vor.inputs["Scale"].default_value = 12.0
    nt.links.new(vmix.outputs[1], vor.inputs["Vector"])

    # Color ramp: configure [0] and [-1] FIRST so NO default white stop remains at 1.0!
    ramp_c = nt.nodes.new("ShaderNodeValToRGB")
    ramp_c.location = (60, 150)
    cr = ramp_c.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (1.0, 0.46, 0.012, 1.0)       # molten fiery orange-gold crack core
    cr.elements[-1].position = 0.165
    cr.elements[-1].color = (0.028, 0.006, 0.004, 1.0)   # dark charred volcanic crust (stays dark all the way to 1.0!)
    e1 = cr.elements.new(0.055)
    e1.color = (1.0, 0.14, 0.004, 1.0)                   # vivid fiery orange-red fissure
    e2 = cr.elements.new(0.112)
    e2.color = (0.20, 0.018, 0.004, 1.0)                 # dark crimson scorched rim
    nt.links.new(vor.outputs["Distance"], ramp_c.inputs["Fac"])

    # Strong fiery emission strictly in the cracks (2.50 at core, 0.0 on ALL dark basalt chunks up to 1.0!)
    ramp_s = nt.nodes.new("ShaderNodeValToRGB")
    ramp_s.location = (60, -140)
    sr = ramp_s.color_ramp
    sr.elements[0].position = 0.0
    sr.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    sr.elements[-1].position = 0.165
    sr.elements[-1].color = (0.0, 0.0, 0.0, 1.0)         # ZERO emission on dark volcanic crust!
    se1 = sr.elements.new(0.062)
    se1.color = (0.72, 0.72, 0.72, 1.0)
    se2 = sr.elements.new(0.118)
    se2.color = (0.14, 0.14, 0.14, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_s.inputs["Fac"])

    m_str = nt.nodes.new("ShaderNodeMath")
    m_str.operation = "MULTIPLY"
    m_str.location = (220, -180)
    m_str.inputs[1].default_value = 2.50
    nt.links.new(ramp_s.outputs["Color"], m_str.inputs[0])

    # Subtle craggy bump on crust plates
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (220, -340)
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(vor.outputs["Distance"], bump.inputs["Height"])

    nt.links.new(ramp_c.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(ramp_c.outputs["Color"], bsdf.inputs["Emission Color"])
    nt.links.new(m_str.outputs[0], bsdf.inputs["Emission Strength"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    blob.data.materials.append(mat)
    blob.location = Vector((0.0, -0.34, 0.40))
    blob.scale = Vector((0.0005, 0.0005, 0.0005))

    # Fiery trailing magma droplets (smaller wet molten globules trailing behind the main bomb!)
    dmat = bpy.data.materials.new("g_magma_drop_mat")
    dnt = dmat.node_tree
    dbsdf = next(n for n in dnt.nodes if n.type == "BSDF_PRINCIPLED")
    dbsdf.inputs["Base Color"].default_value = (0.65, 0.10, 0.008, 1.0)
    dbsdf.inputs["Emission Color"].default_value = (1.0, 0.24, 0.008, 1.0)
    dbsdf.inputs["Emission Strength"].default_value = 1.65
    dbsdf.inputs["Roughness"].default_value = 0.50

    drops = []
    for idx, (rad, soff) in enumerate(((0.030, 1.7), (0.023, 3.1), (0.017, 4.9)), start=1):
        d = make_lump(f"g_magma_drop_{idx}", radius=rad, subdivs=2, seed_off=soff)
        d.data.materials.append(dmat)
        d.location = Vector((0.0, -0.34, 0.40))
        d.scale = Vector((0.0005, 0.0005, 0.0005))
        drops.append(d)

    return blob, drops


def build_actions(rig, body, blob, drops, paw_z_min, val_pouch, val_crack, sk_blink):
    PB = rig.pose.bones
    CONTROLS = ["torso", "chest", "hips", "head", "lower_jaw", "pouch"] + [f"{k}_ik" for k in LEGS]

    if not rig.animation_data:
        rig.animation_data_create()
    for o in [blob] + drops:
        if not o.animation_data:
            o.animation_data_create()
    mat = body.data.materials[0]
    nt = mat.node_tree
    if not nt.animation_data:
        nt.animation_data_create()
    sk_block = body.data.shape_keys
    if not sk_block.animation_data:
        sk_block.animation_data_create()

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

    def park_blob_all(f):
        for o in [blob] + drops:
            o.location = Vector((0.0, -0.34, 0.40))
            o.scale = Vector((0.0005, 0.0005, 0.0005))
            o.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
            o.keyframe_insert("location", frame=f)
            o.keyframe_insert("scale", frame=f)
            o.keyframe_insert("rotation_euler", frame=f)

    # =========================================================================
    # 1. G_IDLE (48 frames @ 20 fps = 2.40 s) — LIVELY BREATHING MAGMA TOAD!
    # =========================================================================
    act_idle = make_action("g_idle", rig.animation_data)
    act_idle_mat = make_action("mat_g_idle", nt.animation_data)
    act_idle_sk = make_action("sk_g_idle", sk_block.animation_data)
    for o in [blob] + drops:
        make_action(f"{o.name}_g_idle", o.animation_data)
    rig["g_idle_frames"] = IDLE_FRAMES

    for f in range(IDLE_FRAMES + 1):
        ph = (f % IDLE_FRAMES) / float(IDLE_FRAMES)
        a = 2.0 * math.pi * ph
        br_main = math.sin(a) + 0.25 * math.sin(2.0 * a - 0.4)
        pouch_pulse = 0.5 * (1.0 + math.sin(2.0 * a - 0.3)) * 0.7 + 0.3 * (0.5 * (1.0 + math.sin(a)))
        sway = math.sin(a - 0.5)
        head_scan = math.sin(a + 0.35) + 0.3 * math.sin(2.0 * a - 0.9)

        bob_z = 0.011 * (br_main + 0.65)
        p = {
            "torso": (0.013 * sway, 0.006 * math.cos(a), bob_z),
            "torso_r": (-1.2 + 2.4 * br_main, -2.5 * sway, 1.6 * sway),
            "chest_r": (1.2 + 4.2 * br_main, -2.0 * sway, 2.8 * sway),
            "hips_r": (-1.0 - 2.2 * br_main, 2.0 * sway, -1.8 * sway),
            "head_r": (2.0 + 4.8 * math.sin(a - 0.4) + 1.8 * math.sin(2.0 * a), -3.8 * sway, 6.8 * head_scan),
            "ljaw_r": (-2.4 * pouch_pulse, 0.0, 0.0),
            # Smooth lively pouch swell (no crease tearing!)
            "pouch_d": (0.006 * sway, -0.020 * pouch_pulse, -0.004 * pouch_pulse),
            "pouch_r": (2.5 * pouch_pulse, -2.0 * sway, 0.0),
            "pouch_s": (1.0 + 0.12 * pouch_pulse, 1.0 + 0.14 * pouch_pulse, 1.0 + 0.10 * pouch_pulse),
        }
        for k in LEGS:
            p[k] = (0.0, 0.0, -paw_z_min[k] + 0.0003)
            p[k + "_r"] = Z3

        apply_rig_pose(p)
        key_rig(f)

        val_pouch.outputs[0].default_value = 0.84 + 0.38 * pouch_pulse
        val_pouch.outputs[0].keyframe_insert("default_value", frame=f)
        val_crack.outputs[0].default_value = 0.96 + 0.20 * math.sin(3.0 * a + 0.6) + 0.10 * math.cos(5.0 * a)
        val_crack.outputs[0].keyframe_insert("default_value", frame=f)

        if 31 <= f <= 37:
            t_b = (f - 31) / 6.0
            sk_blink.value = math.sin(math.pi * t_b) ** 1.4
        else:
            sk_blink.value = 0.0
        sk_blink.keyframe_insert("value", frame=f)
        park_blob_all(f)

    # =========================================================================
    # 2. G_WALK (24 frames @ 20 fps = 1.20 s) — HEAVY TOAD WADDLE, CONSTANT LIMB LENGTHS!
    # =========================================================================
    act_walk = make_action("g_walk", rig.animation_data)
    act_walk_mat = make_action("mat_g_walk", nt.animation_data)
    act_walk_sk = make_action("sk_g_walk", sk_block.animation_data)
    for o in [blob] + drops:
        make_action(f"{o.name}_g_walk", o.animation_data)
    rig["g_walk_frames"] = WALK_FRAMES

    # Heavy diagonal-waddle gait:
    # FR starts stance at ph=0.0, FL starts stance at ph=0.50!
    leg_phase = {"FR": 0.00, "HL": 0.08, "FL": 0.50, "HR": 0.58}
    stance_frac = 0.60
    half_stride = 0.048  # sturdy heavy toad stride — keeps legs thick, bowed, and NEVER hyper-extended!

    for f in range(WALK_FRAMES + 1):
        ph = (f % WALK_FRAMES) / float(WALK_FRAMES)
        a = 2.0 * math.pi * ph

        p = {}
        for k in LEGS:
            is_front = k in ("FL", "FR")
            is_left = k in ("FL", "HL")
            u = (ph + leg_phase[k]) % 1.0
            if u <= stance_frac:
                ts = u / stance_frac
                sy = -half_stride + 2.0 * half_stride * ts
                sz = -paw_z_min[k] + 0.0003
                sx = 0.0
                ank_pitch = 0.0
            else:
                tw = (u - stance_frac) / (1.0 - stance_frac)
                s = 0.5 - 0.5 * math.cos(math.pi * tw)
                sy = half_stride - 2.0 * half_stride * s
                lift_h = 0.052 if is_front else 0.048
                sz = -paw_z_min[k] + 0.0003 + lift_h * (math.sin(math.pi * tw) ** 0.85)
                sx = (0.016 if is_left else -0.016) * math.sin(math.pi * tw)
                ank_pitch = -11.0 * math.sin(math.pi * tw)
            p[k] = (sx, sy, sz)
            p[k + "_r"] = (ank_pitch, 0.0, 0.0)

        # CRITICAL (Fault 6 fix!): Weight shifts OVER the planted leg (never lifting shoulder away from planted foot!).
        # At ph=0.25 (FR mid-stance on -X), shift slightly toward -X; at ph=0.75 (FL mid-stance on +X), shift toward +X!
        # That is waddle_x = -sin(a) (so at ph=0.25 -> -1.0 (-X, over FR); at ph=0.75 -> +1.0 (+X, over FL))!
        # And when a front leg plants (ph=0.0 FR, ph=0.5 FL), torso dips slightly LOW (-cos(2a) is lowest at ph=0.0, 0.5)!
        waddle_x = -math.sin(a)
        twist_z = -math.cos(a)  # turns shoulder slightly FORWARD toward whichever front leg just planted!
        hop_bob = -math.cos(2.0 * a)  # LOW at footstrike (ph=0.0, 0.5), rises gently at mid-stance (ph=0.25, 0.75)!

        p["torso"] = (
            0.018 * waddle_x,
            0.008 * math.sin(2.0 * a),
            0.005 + 0.013 * hop_bob,
        )
        # Positive Y roll drops +X shoulder slightly when weight is over +X (FL) -> keeps FL thick & bent!
        p["torso_r"] = (-1.5 + 3.0 * math.sin(2.0 * a - 0.3), 5.2 * waddle_x, 3.8 * twist_z)
        p["chest_r"] = (0.8 + 3.2 * hop_bob, 3.5 * waddle_x, 4.2 * twist_z)
        p["hips_r"] = (-0.8 - 3.0 * hop_bob, -3.8 * waddle_x, -4.2 * twist_z)
        p["head_r"] = (1.5 - 2.5 * hop_bob, -2.5 * waddle_x, -3.5 * twist_z)
        p["ljaw_r"] = (-1.8 * max(0.0, -hop_bob), 0.0, 0.0)

        # Pouch sloshes & jiggles with phase lag behind heavy footsteps
        slosh_x = math.sin(a - 0.65)
        slosh_z = math.cos(2.0 * a - 1.1)
        squash = 0.065 * slosh_z
        p["pouch_d"] = (-0.016 * slosh_x, -0.008 - 0.010 * slosh_z, 0.006 + 0.010 * slosh_z)
        p["pouch_r"] = (3.5 * slosh_z, 5.5 * slosh_x, -3.0 * slosh_x)
        p["pouch_s"] = (1.04 - squash, 1.03 + 0.5 * squash, 1.0 + squash)

        apply_rig_pose(p)
        key_rig(f)

        val_pouch.outputs[0].default_value = 1.02 + 0.18 * math.sin(2.0 * a - 0.9)
        val_pouch.outputs[0].keyframe_insert("default_value", frame=f)
        val_crack.outputs[0].default_value = 1.04 + 0.14 * math.cos(2.0 * a)
        val_crack.outputs[0].keyframe_insert("default_value", frame=f)

        sk_blink.value = 0.0
        sk_blink.keyframe_insert("value", frame=f)
        park_blob_all(f)

    # =========================================================================
    # 3. G_ATTACK (36 frames @ 20 fps = 1.80 s) — MORTAR MAGMA LOB!
    # =========================================================================
    act_atk = make_action("g_attack", rig.animation_data)
    act_atk_mat = make_action("mat_g_attack", nt.animation_data)
    act_atk_sk = make_action("sk_g_attack", sk_block.animation_data)
    for o in [blob] + drops:
        make_action(f"{o.name}_g_attack", o.animation_data)
    rig["g_attack_frames"] = ATK_FRAMES

    def ease_io(t):
        t = max(0.0, min(1.0, t))
        return t * t * (3.0 - 2.0 * t)

    # First pass: key the rig, material, and blink for all frames 0..ATK_FRAMES
    for f in range(ATK_FRAMES + 1):
        fr = f % ATK_FRAMES
        if fr <= 12:
            t = ease_io(fr / 12.0)
            crouch_z = -0.014 * t
            lean_y = +0.022 * t
            torso_pitch = 6.5 * t
            chest_pitch = 8.0 * t
            head_pitch = 9.0 * t
            ljaw_open = -3.0 * t
            pouch_swell = t
            pouch_comp = 0.0
            glow_mult = 0.92 + 0.58 * (t ** 1.3)
            crack_mult = 0.96 + 0.45 * t
        elif fr <= 17:
            t = ease_io((fr - 12) / 5.0)
            crouch_z = -0.014 * (1.0 - t) + 0.016 * math.sin(math.pi * min(1.0, t * 1.1))
            lean_y = 0.022 * (1.0 - t) - 0.026 * t
            torso_pitch = 6.5 + 4.0 * math.sin(math.pi * t)
            chest_pitch = 8.0 + 7.5 * math.sin(math.pi * t)
            head_pitch = 9.0 + 26.0 * (math.sin(math.pi * min(1.0, t * 1.15)) ** 0.7)
            ljaw_open = -3.0 - 11.5 * math.sin(math.pi * min(1.0, t * 1.1))
            pouch_swell = 1.0 - t
            pouch_comp = t
            glow_mult = 1.50 - 0.50 * t
            crack_mult = 1.41 - 0.26 * t
        elif fr <= 25:
            t = (fr - 17) / 8.0
            e = ease_io(t)
            jiggle = math.sin(2.0 * math.pi * t) * (1.0 - t)
            crouch_z = -0.008 * math.sin(math.pi * t)
            lean_y = -0.026 * (1.0 - e) + 0.006 * math.sin(math.pi * t)
            torso_pitch = 6.5 * (1.0 - e) - 1.2 * math.sin(math.pi * t)
            chest_pitch = 8.0 * (1.0 - e) - 1.6 * math.sin(math.pi * t)
            head_pitch = 13.0 * (1.0 - e)
            ljaw_open = -6.5 * (1.0 - e)
            pouch_swell = 0.18 * jiggle
            pouch_comp = (1.0 - e) * 0.58
            glow_mult = 1.00 - 0.06 * e
            crack_mult = 1.15 - 0.15 * e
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
            glow_mult = 0.94 - 0.02 * t
            crack_mult = 1.00 - 0.04 * t

        # Smooth, dramatic pouch inflation without tearing the pouch-chest junction!
        ps_x = 1.0 + 0.21 * pouch_swell - 0.11 * pouch_comp
        ps_y = 1.0 + 0.24 * pouch_swell - 0.12 * pouch_comp
        ps_z = 1.0 + 0.15 * pouch_swell - 0.07 * pouch_comp
        pd_y = -0.032 * pouch_swell + 0.015 * pouch_comp
        pd_z = +0.016 * pouch_swell + 0.006 * pouch_comp

        p = {
            "torso": (0.0, lean_y, 0.005 + crouch_z),
            "torso_r": (torso_pitch, 0.0, 0.0),
            "chest_r": (chest_pitch, 0.0, 0.0),
            "hips_r": (-0.45 * torso_pitch, 0.0, 0.0),
            "head_r": (head_pitch, 0.0, 0.0),
            "ljaw_r": (ljaw_open, 0.0, 0.0),
            "pouch_d": (0.0, pd_y, pd_z),
            "pouch_r": (4.0 * pouch_swell - 3.5 * pouch_comp, 0.0, 0.0),
            "pouch_s": (ps_x, ps_y, ps_z),
        }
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

    # Measure EXACT world-space open-mouth exit point at frame 15 directly from evaluated rig!
    sc = bpy.context.scene
    sc.frame_set(15)
    bpy.context.view_layer.update()
    p_head_tail = rig.matrix_world @ PB["head"].tail
    p_ljaw_tail = rig.matrix_world @ PB["lower_jaw"].tail
    p_head_head = rig.matrix_world @ PB["head"].head
    # Deep inside the open mouth cavity (halfway between jaw hinge and lips, centered between upper & lower jaw!)
    mouth_inner = 0.5 * (p_head_tail + p_ljaw_tail) * 0.65 + p_head_head * 0.35
    # Right at the open mouth lips (clearly ABOVE the lower lip & pouch, emerging directly between open teeth!)
    mouth_exit = 0.55 * p_head_tail + 0.45 * p_ljaw_tail
    print(
        f"ATTACK MOUTH EVAL (f15): head_tail={tuple(round(v,3) for v in p_head_tail)} "
        f"ljaw_tail={tuple(round(v,3) for v in p_ljaw_tail)} "
        f"inner={tuple(round(v,3) for v in mouth_inner)} exit={tuple(round(v,3) for v in mouth_exit)}"
    )

    # Second pass: key magma bomb & 3 trailing droplets launching OUT OF THE OPEN MOUTH steeply UP in a high mortar arc!
    # Trajectory helper: t_air = 0 at frame 14 (deep inside open mouth), t_air = 1 at frame 15 (exiting open lips),
    # then steeply UP (+Z dominant) and forward (-Y) so it arcs dramatically skyward like a real siege mortar!
    def arc_pos(t_f):
        # t_f in [0.0, 12.0] where 0 = frame 14 (inside mouth), 1 = frame 15 (emerging from lips)
        if t_f <= 1.0:
            s = max(0.0, t_f)
            return mouth_inner.lerp(mouth_exit, s)
        dt = (t_f - 1.0) / 10.0  # 0.0 at f15 -> 1.0 at f25
        # Steep high mortar launch (~72 deg elevation): flies strongly UP (+Z) and forward (-Y)!
        y = mouth_exit.y - 0.56 * dt
        z = mouth_exit.z + 2.30 * dt - 0.42 * (dt ** 2)
        return Vector((0.0, y, z))

    drop_offsets = [
        (0.55, Vector((0.018, 0.015, -0.020))),
        (1.05, Vector((-0.022, 0.025, -0.032))),
        (1.55, Vector((0.012, 0.032, -0.045))),
    ]

    for f in range(ATK_FRAMES + 1):
        fr = f % ATK_FRAMES
        # Main magma bomb: invisible through f13, emerges INSIDE open mouth at f14..15, rockets steeply UP f15..25!
        if 14 <= fr <= 25:
            tf = float(fr - 14)
            pos = arc_pos(tf)
            if fr == 14:
                # Deep inside open mouth, tucked behind teeth/lips (not sticking out over pouch!)
                bs = 0.52
            elif fr == 15:
                # Emerging cleanly out of the open lips!
                bs = 0.88
            else:
                # Full size soaring high upward out of the top of the frame!
                bs = 1.0 + 0.05 * math.sin(tf * 1.2)
            blob.location = pos
            blob.scale = Vector((bs, bs, bs))
            blob.rotation_euler = Euler((tf * 0.55, tf * 0.34, tf * 0.25), "XYZ")
        else:
            blob.location = mouth_inner
            blob.scale = Vector((0.0005, 0.0005, 0.0005))
            blob.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        blob.keyframe_insert("location", frame=f)
        blob.keyframe_insert("scale", frame=f)
        blob.keyframe_insert("rotation_euler", frame=f)

        # 3 small molten droplets trailing behind the magma bomb along the mortar arc (frames 15..24)
        for d_ob, (lag, off) in zip(drops, drop_offsets):
            tf_d = float(fr - 14) - lag
            if 15 <= fr <= 24 and tf_d >= 0.45:
                pos_d = arc_pos(tf_d) + off
                # Fade droplets smoothly once they trail far behind
                fade = min(1.0, (tf_d - 0.35) / 0.8) * max(0.0, 1.0 - max(0.0, (fr - 20) / 5.0))
                ds = max(0.0005, fade)
                d_ob.location = pos_d
                d_ob.scale = Vector((ds, ds, ds))
                d_ob.rotation_euler = Euler((tf_d * 0.9, tf_d * 0.6, tf_d * 0.4), "XYZ")
            else:
                d_ob.location = mouth_inner
                d_ob.scale = Vector((0.0005, 0.0005, 0.0005))
                d_ob.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
            d_ob.keyframe_insert("location", frame=f)
            d_ob.keyframe_insert("scale", frame=f)
            d_ob.keyframe_insert("rotation_euler", frame=f)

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
    for o in [blob] + drops:
        bact = bpy.data.actions[f"{o.name}_g_idle"]
        o.animation_data.action = bact
        if hasattr(o.animation_data, "action_slot") and bact.slots:
            o.animation_data.action_slot = bact.slots[0]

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
    blob, drops = build_magma_blob()
    build_actions(rig, body, blob, drops, paw_z_min, val_pouch, val_crack, sk_blink)

    os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("WROTE", OUT_BLEND)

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
