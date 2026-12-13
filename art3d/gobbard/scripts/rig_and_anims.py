#!/usr/bin/env python3
"""Build Gobbard Level 1 (Round 3) complete mesh polish, rig, organic lightning magma
veins/cracks, golden ochre skin, matte dark-brown warts, charred mouth interior,
enlarged throat pouch, separate molten magma bomb + trailing droplets (`g_blob`),
and three seamless looping actions:
  - `g_idle`   (48 frames @ 20 fps = 2.40 s)
  - `g_walk`   (24 frames @ 20 fps = 1.20 s)
  - `g_attack` (36 frames @ 20 fps = 1.80 s)

Round 3 look fixes built in from root cause (keeping all Round 2 fixes intact):
  1. Huge throat pouch: smoothly sculpted forward & down almost to the ground
     (~40-44% of body length, smooth/round, zero clipping into front legs/jaw/ground,
     zero UV stretch via 3D rest-space shading) with idle pulse & attack swell on top.
  2. Organic lightning-like branching pouch veins & magma-blob cracks (3-layer
     domain-warped ridged noise, varying thickness, uneven spacing, forking/tapering;
     ZERO Voronoi polygon cell grids anywhere on pouch or blob).
  3. Matte dark-brown shoulder & leg warts (#3a2418-#5a3a22, Metallic=0.0, high
     roughness, low specular; eliminates TRELLIS silver-grey/metallic wart bake).
  4. Golden ochre / mustard-brown warty skin (#d08a30 lit / #a8681e mid / #5a3415 shade)
     on head, brow, legs & flanks, preserving fleshy red-orange lip rim & orange-yellow pouch.
  5. Charred dark brown-black / deep dark red mouth interior across the full U-shaped
     tongue, floor, roof & walls (zero pink/pale flesh), with deep orange throat glow far back.

Usage:
  blender -b -noaudio --python-exit-code 1 -P scripts/rig_and_anims.py -- work/gobbard-L1-r3-fixed.glb models/gobbard-L1.blend models/gobbard-L1.glb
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

    # --- ROUND 3 FAULT 1: HUGE THROAT POUCH SCULPT ---
    # Concept pouch bulges way forward past the snout and hangs low almost to the ground
    # (~40-44% of body length, dominant round sac from front-left) without clipping front legs,
    # lower lip/jaw, or ground plane.
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    # Strict pouch sac mask: below lower lip (z < 0.348), above paws (z > 0.075), ahead of chest (-y > 0.215),
    # and smoothly clear of the inner front legs (which sit at |x| > 0.160 for y > -0.35)!
    leg_clear = 1.0 - smoothstep(0.150, 0.215, np.abs(x)) * (1.0 - smoothstep(0.320, 0.425, -y))
    w_pouch_inf = (
        (1.0 - smoothstep(0.285, 0.348, z))
        * smoothstep(0.070, 0.120, z)
        * smoothstep(0.215, 0.335, -y)
        * (1.0 - smoothstep(0.165, 0.245, np.abs(x)))
        * leg_clear
    )
    # Forward bulge (-Y): heavy round spherical hanging throat sac (less snout-like jut at top, fuller round belly!)
    front_prof = 0.62 + 0.38 * (1.0 - smoothstep(0.0, 0.175, np.abs(x)))
    z_belly_prof = smoothstep(0.070, 0.135, z) * (1.0 - smoothstep(0.215, 0.335, z))
    dy_inf = -0.108 * w_pouch_inf * front_prof * (0.35 + 0.65 * z_belly_prof)

    # Downward droop (-Z): brings lower sac belly from z=0.110 down to z~0.052 (almost to ground, heavy round drop!)
    droop_prof = (1.0 - smoothstep(0.185, 0.330, z)) * smoothstep(0.070, 0.115, z)
    dz_inf = -0.074 * w_pouch_inf * droop_prof * (0.76 + 0.24 * (1.0 - smoothstep(0.0, 0.16, np.abs(x))))

    # Broad rounded ±X fullness strictly in front of the front legs (y < -0.30)
    dx_inf = np.sign(x) * 0.056 * w_pouch_inf * smoothstep(0.020, 0.135, np.abs(x)) * smoothstep(0.295, 0.405, -y)

    co_sc = co.copy()
    co_sc[:, 0] += dx_inf
    co_sc[:, 1] += dy_inf
    co_sc[:, 2] += dz_inf
    # Smooth floor clamp on sculpted pouch so rest belly stays safely above Z=0.052
    pouch_low = (w_pouch_inf > 0.05) & (co_sc[:, 2] < 0.068)
    if np.any(pouch_low):
        excess = np.maximum(0.0, 0.068 - co_sc[pouch_low, 2])
        co_sc[pouch_low, 2] = 0.068 - 0.016 * np.tanh(excess / 0.016)

    # Volume-preserving Taubin smoothing (4 passes) weighted by w_pouch_inf so enlarged sac is silky-round!
    edges_np = np.array([(e.vertices[0], e.vertices[1]) for e in body.data.edges], dtype=np.int32)
    u_e, v_e = edges_np[:, 0], edges_np[:, 1]
    deg = np.bincount(u_e, minlength=len(co_sc)) + np.bincount(v_e, minlength=len(co_sc))
    deg = np.maximum(deg, 1).astype(np.float64)
    w_sm = np.clip(w_pouch_inf * 1.15, 0.0, 1.0)
    # Lock lip rim & ground feet completely during smoothing
    w_sm = w_sm * (1.0 - smoothstep(0.305, 0.345, co[:, 2])) * smoothstep(0.040, 0.075, co[:, 2])
    for _ in range(4):
        for lam in (0.42, -0.40):
            acc = np.zeros_like(co_sc)
            np.add.at(acc, u_e, co_sc[v_e])
            np.add.at(acc, v_e, co_sc[u_e])
            avg = acc / deg[:, None]
            co_sc = co_sc + (lam * w_sm[:, None]) * (avg - co_sc)
    co = co_sc

    for i, v in enumerate(body.data.vertices):
        v.co = Vector(co[i].tolist())
    body.data.update()
    mp_dbg = w_pouch_inf > 0.4
    print(
        f"NORMALIZED + SHELL-LOWERED + BIG-POUCH bbox: lo={co.min(0).round(4).tolist()} hi={co.max(0).round(4).tolist()} | "
        f"pouch_core y=[{co[mp_dbg,1].min():.3f},{co[mp_dbg,1].max():.3f}] z=[{co[mp_dbg,2].min():.3f},{co[mp_dbg,2].max():.3f}] "
        f"x=[{co[mp_dbg,0].min():.3f},{co[mp_dbg,0].max():.3f}]"
    )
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


def build_lightning_cracks(
    nt,
    coord_sock,
    scale_base,
    warp_amp_coarse,
    warp_amp_fine,
    w1_range=(0.026, 0.068),
    w2_range=(0.012, 0.036),
    sharpness=1.55,
    branch_reach=0.22,
    loc_x=-900,
    loc_y=-700,
):
    """Build a 100% Voronoi-free, SPECKLE-FREE 2-layer smooth domain-warped ridged lightning
    network. Uses low-Detail (2.0-2.3) Perlin noise so zero-crossing |Noise - 0.5| traces
    BOLD, CONTINUOUS, UNBROKEN branching veins/cracks of varying width that fork and taper
    organically (zero dotted speckles, zero regular Voronoi cells!).
    Returns (cracks_sock, pool_noise_sock, warped_coord_sock).
    """

    def vmath(op, a, b=None, scale=None, loc=(0, 0)):
        nd = nt.nodes.new("ShaderNodeVectorMath")
        nd.operation = op
        nd.location = loc
        if isinstance(a, (tuple, list)):
            nd.inputs[0].default_value = a
        else:
            nt.links.new(a, nd.inputs[0])
        if b is not None:
            if isinstance(b, (tuple, list)):
                nd.inputs[1].default_value = b
            else:
                nt.links.new(b, nd.inputs[1])
        if scale is not None:
            nd.inputs["Scale"].default_value = scale
        return nd

    def mnode(op, a, b=None, clamp=False, loc=(0, 0)):
        nd = nt.nodes.new("ShaderNodeMath")
        nd.operation = op
        nd.use_clamp = clamp
        nd.location = loc
        if isinstance(a, (int, float)):
            nd.inputs[0].default_value = a
        else:
            nt.links.new(a, nd.inputs[0])
        if b is not None:
            if isinstance(b, (int, float)):
                nd.inputs[1].default_value = b
            else:
                nt.links.new(b, nd.inputs[1])
        return nd

    def mrange(val_sock, fmin, fmax, tmin=0.0, tmax=1.0, clamp=True, loc=(0, 0)):
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.clamp = clamp
        mr.location = loc
        mr.inputs["From Min"].default_value = fmin
        mr.inputs["From Max"].default_value = fmax
        mr.inputs["To Min"].default_value = tmin
        mr.inputs["To Max"].default_value = tmax
        nt.links.new(val_sock, mr.inputs["Value"])
        return mr

    def ntex(vec_sock, scale, detail=2.2, rough=0.46, dist=0.25, loc=(0, 0)):
        nd = nt.nodes.new("ShaderNodeTexNoise")
        nd.location = loc
        nd.inputs["Scale"].default_value = scale
        nd.inputs["Detail"].default_value = detail
        nd.inputs["Roughness"].default_value = rough
        nd.inputs["Distortion"].default_value = dist
        nt.links.new(vec_sock, nd.inputs["Vector"])
        return nd

    # 1. Smooth sinuous domain warp (low Detail=2.0 -> bends lines into organic lightning without fragmenting!)
    wn1 = ntex(coord_sock, scale_base * 0.95, detail=2.0, rough=0.45, dist=0.20, loc=(loc_x, loc_y))
    wn1_c = vmath("SUBTRACT", wn1.outputs["Color"], (0.5, 0.5, 0.5), loc=(loc_x + 160, loc_y))
    wn1_s = vmath("SCALE", wn1_c.outputs["Vector"], scale=warp_amp_coarse, loc=(loc_x + 320, loc_y))

    wn2 = ntex(coord_sock, scale_base * 2.1, detail=2.0, rough=0.45, dist=0.10, loc=(loc_x, loc_y - 180))
    wn2_c = vmath("SUBTRACT", wn2.outputs["Color"], (0.5, 0.5, 0.5), loc=(loc_x + 160, loc_y - 180))
    wn2_s = vmath("SCALE", wn2_c.outputs["Vector"], scale=warp_amp_fine, loc=(loc_x + 320, loc_y - 180))

    pw0 = vmath("ADD", coord_sock, wn1_s.outputs["Vector"], loc=(loc_x + 480, loc_y))
    pw = vmath("ADD", pw0.outputs["Vector"], wn2_s.outputs["Vector"], loc=(loc_x + 640, loc_y))

    # Broad smooth molten pool variation on warped coords
    pool_n = ntex(pw.outputs["Vector"], scale_base * 0.85, detail=2.5, rough=0.50, dist=0.15, loc=(loc_x + 800, loc_y + 180))

    # 2. Layer 1: Primary BOLD continuous irregular lightning rivers (low Detail=2.2 -> ZERO dots/breaks!)
    n1 = ntex(pw.outputs["Vector"], scale_base, detail=2.2, rough=0.48, dist=0.22, loc=(loc_x + 800, loc_y))
    n1_sub = mnode("SUBTRACT", n1.outputs["Fac"], 0.5, loc=(loc_x + 960, loc_y))
    r1 = mnode("ABSOLUTE", n1_sub.outputs[0], loc=(loc_x + 1100, loc_y))

    # Smooth width variation along each river (swells & tapers naturally while ALWAYS staying unbroken!)
    p_off_w = vmath("ADD", coord_sock, (7.3, 2.1, 4.9), loc=(loc_x + 640, loc_y - 180))
    w1_n = ntex(p_off_w.outputs["Vector"], scale_base * 1.15, detail=1.5, rough=0.45, dist=0.0, loc=(loc_x + 800, loc_y - 180))
    w1_val = mrange(w1_n.outputs["Fac"], 0.25, 0.75, w1_range[0], w1_range[1], loc=(loc_x + 960, loc_y - 180))
    r1_norm = mnode("DIVIDE", r1.outputs[0], w1_val.outputs["Result"], clamp=True, loc=(loc_x + 1240, loc_y - 40))
    v1_raw = mnode("SUBTRACT", 1.0, r1_norm.outputs[0], clamp=True, loc=(loc_x + 1380, loc_y - 40))
    v1 = mnode("POWER", v1_raw.outputs[0], sharpness, clamp=True, loc=(loc_x + 1520, loc_y - 40))

    # 3. Layer 2: Secondary thinner CONTINUOUS branches forking off Layer 1 & tapering smoothly to tips!
    pw2 = vmath("ADD", pw.outputs["Vector"], (13.7, 5.3, 9.1), loc=(loc_x + 640, loc_y - 420))
    n2 = ntex(pw2.outputs["Vector"], scale_base * 1.85, detail=2.3, rough=0.48, dist=0.20, loc=(loc_x + 800, loc_y - 420))
    n2_sub = mnode("SUBTRACT", n2.outputs["Fac"], 0.5, loc=(loc_x + 960, loc_y - 420))
    r2 = mnode("ABSOLUTE", n2_sub.outputs[0], loc=(loc_x + 1100, loc_y - 420))

    # Fork proximity mask: thickest right where branch splits off Layer 1, tapers cleanly to a sharp tip!
    near1 = mrange(r1.outputs[0], 0.0, branch_reach, 1.0, 0.0, loc=(loc_x + 1100, loc_y - 260))
    w2_val = mrange(near1.outputs["Result"], 0.0, 1.0, w2_range[0], w2_range[1], loc=(loc_x + 1240, loc_y - 260))
    r2_norm = mnode("DIVIDE", r2.outputs[0], w2_val.outputs["Result"], clamp=True, loc=(loc_x + 1240, loc_y - 420))
    v2_raw = mnode("SUBTRACT", 1.0, r2_norm.outputs[0], clamp=True, loc=(loc_x + 1380, loc_y - 420))
    v2_pow = mnode("POWER", v2_raw.outputs[0], sharpness, clamp=True, loc=(loc_x + 1520, loc_y - 420))
    near1_str = mrange(near1.outputs["Result"], 0.0, 1.0, 0.0, 0.92, loc=(loc_x + 1520, loc_y - 260))
    v2 = mnode("MULTIPLY", v2_pow.outputs[0], near1_str.outputs["Result"], clamp=True, loc=(loc_x + 1660, loc_y - 360))

    # Combine primary bold rivers + secondary tapering forks (ZERO high-freq speckle layer!)
    cracks = mnode("MAXIMUM", v1.outputs[0], v2.outputs[0], clamp=True, loc=(loc_x + 1840, loc_y - 200))
    return cracks.outputs[0], pool_n.outputs["Fac"], pw.outputs["Vector"]


def build_emission_and_shader(body, co, vcol):
    """Build Round 3 Cycles shader with all 5 look fixes cleanly from root cause:
      1. Enlarged pouch zone (`zone_pouch`) + molten lower-front heart (`zone_pouch_heart`).
      2. 100% Voronoi-free 3-layer organic lightning pouch veins in undeformed rest 3D space
         (`TexCoord.Generated` scaled isotropically — zero cell grid, zero UV stretch!).
      3. Matte dark-brown shoulder & leg warts (`Metallic=0.0`, high roughness, low specular,
         full 2048px detection via low saturation + ORM metallic channel -> `#3a2418-#5a3a22`).
      4. Golden ochre / mustard-brown warty skin on head, brow, legs & flanks (`zone_skin`),
         keeping fleshy red-orange outer lip rim (`zone_lip_rim`) and orange-yellow pouch.
      5. Charred dark brown-black / deep dark red mouth interior across the full U-shaped
         tongue, floor, roof & walls (`zone_mouth_inner`), with deep orange glow only far back
         in the throat (`zone_throat_glow`).
    """
    x, y, z = co.T
    vn = np.array([tuple(v.normal) for v in body.data.vertices], dtype=np.float64)

    # 1. Enlarged pouch zone (matches sculpted big sac: y down to -0.62, z down to 0.036, |x| up to 0.24)
    d_pouch = np.sqrt((x / 0.275) ** 2 + ((y + 0.455) / 0.265) ** 2 + ((z - 0.195) / 0.195) ** 2)
    not_front_leg = 1.0 - smoothstep(0.185, 0.255, np.abs(x)) * (1.0 - smoothstep(0.30, 0.40, -y))
    zone_pouch = (
        (1.0 - smoothstep(0.76, 1.06, d_pouch))
        * (1.0 - smoothstep(0.328, 0.356, z))
        * smoothstep(0.020, 0.042, z)
        * smoothstep(0.200, 0.285, -y)
        * not_front_leg
    )
    # Molten glowing heart localized in lower-front center of the huge pouch (matches gobbard-t3-full.png!)
    d_heart = np.sqrt((x / 0.125) ** 2 + ((y + 0.525) / 0.125) ** 2 + ((z - 0.155) / 0.095) ** 2)
    zone_pouch_heart = np.clip((1.0 - smoothstep(0.15, 1.0, d_heart)) * zone_pouch, 0.0, 1.0)

    # 2. Mouth interior (Fault 5 + Vet fix: covers 100% of U-shaped tongue/floor, vaulted PALATE roof,
    #    upper inner side walls & back throat cavity inside the teeth line; ZERO pink/pale anywhere!)
    # Outer lip U-curve measured on r2-s77: y_outer(x) ≈ -0.500 + 3.8 * x^2
    y_outer = -0.500 + 3.8 * (x ** 2)
    dy_in = y - y_outer  # > 0 means behind the front lip edge
    in_u_depth = smoothstep(0.008, 0.022, dy_in) * (1.0 - smoothstep(-0.190, -0.150, y)) * (1.0 - smoothstep(0.168, 0.212, np.abs(x)))

    # Catch ALL 4 interior cavity surfaces strictly by surface normal + height (never touches outer snout/brow!):
    # (a) Vaulted palate / inside of upper jaw (points DOWN: nz < -0.10, z up to 0.500)
    is_palate = smoothstep(0.06, 0.24, -vn[:, 2]) * smoothstep(0.355, 0.375, z) * (1.0 - smoothstep(0.482, 0.508, z))
    # (b) Inner mouth side walls / inner cheeks (points INWARD toward x=0: nx*sign(x) < -0.10, z up to 0.490)
    is_inwall = smoothstep(0.06, 0.26, -(vn[:, 0] * np.sign(x))) * smoothstep(0.342, 0.362, z) * (1.0 - smoothstep(0.468, 0.495, z))
    # (c) Tongue & lower mouth floor (points UP: nz > +0.16, strictly below upper jaw z < 0.435)
    is_tongue_floor = smoothstep(0.16, 0.36, vn[:, 2]) * smoothstep(0.335, 0.352, z) * (1.0 - smoothstep(0.422, 0.442, z))
    # (d) Deep back throat walls (y > -0.36, z in [0.34, 0.475], excluding outward cheeks)
    not_outer_cheek = smoothstep(-0.48, -0.15, vn[:, 1]) * (1.0 - smoothstep(0.42, 0.72, vn[:, 0] * np.sign(x)))
    is_back_cavity = smoothstep(-0.36, -0.27, y) * smoothstep(0.338, 0.358, z) * (1.0 - smoothstep(0.460, 0.486, z)) * not_outer_cheek

    cavity_surf = np.clip(np.maximum.reduce([is_palate, is_inwall, is_tongue_floor, is_back_cavity]), 0.0, 1.0)
    zone_mouth_inner = np.clip(in_u_depth * cavity_surf * (1.0 - zone_pouch), 0.0, 1.0)

    # Deep fiery orange throat glow STRICTLY far back inside the throat (never on palate, walls, tongue, or lips!)
    zone_throat_glow = (
        (1.0 - smoothstep(0.048, 0.088, np.abs(x)))
        * smoothstep(-0.320, -0.275, y)
        * (1.0 - smoothstep(-0.200, -0.165, y))
        * smoothstep(0.362, 0.382, z)
        * (1.0 - smoothstep(0.408, 0.430, z))
    )

    # 3. Thin fleshy red-orange OUTER lip rim ONLY (strictly OUTSIDE the teeth line & zone_mouth_inner;
    #    explicitly excludes downward palate nz < -0.10 & inward side walls so interior stays 100% charred dark!)
    r_v, g_v, b_v = vcol.T
    lip_col = smoothstep(0.24, 0.38, r_v) * smoothstep(1.58, 1.92, r_v / np.maximum(g_v, 1e-4))
    lip_box = (
        smoothstep(0.18, 0.24, -y)
        * smoothstep(0.320, 0.342, z)
        * (1.0 - smoothstep(0.462, 0.492, z))
        * (1.0 - smoothstep(0.195, 0.245, np.abs(x)))
    )
    # Strictly outer rim band along the outside edge of the lips back to the mouth corners;
    # not_palate_or_inwall + (1 - zone_mouth_inner) keep 100% of palate & upper inner walls charred dark!
    outer_rim_edge = 1.0 - smoothstep(0.095, 0.155, dy_in)
    not_palate_or_inwall = (
        smoothstep(-0.16, 0.04, vn[:, 2])
        * smoothstep(-0.12, 0.10, vn[:, 0] * np.sign(x))
        * (1.0 - smoothstep(0.42, 0.68, vn[:, 2]))
    )
    outer_lip_normal = np.clip(
        (1.0 - smoothstep(-0.22, 0.10, vn[:, 1])) + smoothstep(0.30, 0.60, vn[:, 0] * np.sign(x)),
        0.0,
        1.0,
    ) * not_palate_or_inwall
    # zone_mouth_inner ALWAYS wins inside the mouth cavity!
    zone_lip_rim = np.clip(
        lip_col * lip_box * outer_rim_edge * outer_lip_normal * (1.0 - zone_mouth_inner) * (1.0 - zone_pouch),
        0.0,
        1.0,
    )

    # 4. Armoured back shell zone (strictly behind the ochre head y > -0.21 and above the legs!)
    zone_shell = smoothstep(-0.225, -0.135, y) * smoothstep(0.255, 0.320, z) * (1.0 - zone_pouch)

    # 5. Eye zone (tight spheres around left & right golden slit-pupil eyes)
    d_el = np.sqrt(((x - 0.095) / 0.044) ** 2 + ((y + 0.394) / 0.048) ** 2 + ((z - 0.510) / 0.036) ** 2)
    d_er = np.sqrt(((x + 0.094) / 0.044) ** 2 + ((y + 0.396) / 0.048) ** 2 + ((z - 0.510) / 0.036) ** 2)
    zone_eye = np.clip(np.maximum(1.0 - smoothstep(0.48, 1.0, d_el), 1.0 - smoothstep(0.48, 1.0, d_er)), 0.0, 1.0)

    # 6. Claws zone (keep dark curved keratin claws charcoal-obsidian, not tinted ochre or wart-brown)
    zone_claws = (1.0 - smoothstep(0.052, 0.078, z)) * smoothstep(0.125, 0.175, np.abs(x)) * (1.0 - zone_pouch)

    # 7. Skin zone (head, brow, cheeks, neck, shoulders, all 4 legs, flanks — strictly excludes pouch/shell/lip/mouth/eye/claws!)
    zone_skin = np.clip(
        (1.0 - zone_pouch)
        * (1.0 - zone_shell)
        * (1.0 - zone_mouth_inner)
        * (1.0 - zone_lip_rim)
        * (1.0 - zone_eye)
        * (1.0 - zone_claws),
        0.0,
        1.0,
    )

    me = body.data
    for aname, arr in (
        ("zone_pouch", zone_pouch),
        ("zone_pouch_heart", zone_pouch_heart),
        ("zone_mouth_inner", zone_mouth_inner),
        ("zone_throat_glow", zone_throat_glow),
        ("zone_lip_rim", zone_lip_rim),
        ("zone_shell", zone_shell),
        ("zone_eye", zone_eye),
        ("zone_skin", zone_skin),
    ):
        if aname in me.attributes:
            me.attributes.remove(me.attributes[aname])
        at = me.attributes.new(aname, "FLOAT", "POINT")
        at.data.foreach_set("value", arr.astype(np.float32))

    print(
        f"ZONES: pouch={(zone_pouch > 0.5).sum()} mouth_in={(zone_mouth_inner > 0.5).sum()} "
        f"throat={(zone_throat_glow > 0.5).sum()} lip={(zone_lip_rim > 0.5).sum()} "
        f"skin={(zone_skin > 0.5).sum()} shell={(zone_shell > 0.5).sum()} eye={(zone_eye > 0.5).sum()}"
    )

    mat = body.data.materials[0]
    mat.name = "gobbard_mat"
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex_node = next(
        n for n in nt.nodes if n.type == "TEX_IMAGE" and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == "Base Color"
    )
    tex_sock = tex_node.outputs["Color"]

    # Grab ORM Green (Roughness) & Blue (Metallic -> silver wart detector!) before rewiring BSDF!
    orm_rough_sock = bsdf.inputs["Roughness"].links[0].from_socket if bsdf.inputs["Roughness"].is_linked else None
    orm_metal_sock = bsdf.inputs["Metallic"].links[0].from_socket if bsdf.inputs["Metallic"].is_linked else None
    # Disconnect Metallic completely: organic lava toad has ZERO metallic surfaces (kills silver-grey metallic warts!)
    if bsdf.inputs["Metallic"].is_linked:
        nt.links.remove(bsdf.inputs["Metallic"].links[0])
    bsdf.inputs["Metallic"].default_value = 0.0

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

    # --- A. HUGE POUCH WITH NATURAL LIGHTNING-LIKE BRANCHING VEINS (Faults 1 & 2) ---
    # Use TexCoord.Generated (undeformed rest-pose ORCO) multiplied by mesh span so veins NEVER
    # stretch on the sculpted pouch and NEVER swim during armature animation!
    span_xyz = (co.max(0) - co.min(0)).tolist()
    tc_p = nt.nodes.new("ShaderNodeTexCoord")
    tc_p.location = (-1300, -760)
    p_iso = nt.nodes.new("ShaderNodeVectorMath")
    p_iso.operation = "MULTIPLY"
    p_iso.location = (-1120, -760)
    p_iso.inputs[1].default_value = (float(span_xyz[0]), float(span_xyz[1]), float(span_xyz[2]))
    nt.links.new(tc_p.outputs["Generated"], p_iso.inputs[0])

    # 2-layer smooth domain-warped BOLD continuous branching lightning veins (ZERO Voronoi, ZERO speckle!)
    # Scale 5.8 on ~0.42-unit pouch (~2.4 wavelengths across sac) + width 0.022..0.052 -> 3-4 BOLD continuous
    # branching yellow-gold main rivers (2-4 px wide at 4x) forking into thinner branches across the WHOLE pouch,
    # clearly readable as glowing streaks at both 4x and 2x!
    pouch_cracks, pouch_pools, _ = build_lightning_cracks(
        nt,
        p_iso.outputs["Vector"],
        scale_base=5.8,
        warp_amp_coarse=0.14,
        warp_amp_fine=0.030,
        w1_range=(0.022, 0.052),
        w2_range=(0.012, 0.028),
        sharpness=1.50,
        branch_reach=0.24,
        loc_x=-920,
        loc_y=-760,
    )

    attr_pouch = nt.nodes.new("ShaderNodeAttribute")
    attr_pouch.attribute_name = "zone_pouch"
    attr_pouch.location = (-40, -220)
    attr_heart = nt.nodes.new("ShaderNodeAttribute")
    attr_heart.attribute_name = "zone_pouch_heart"
    attr_heart.location = (-40, -340)

    # Translucent lava-lamp inner glow: deeper rich crimson-red toward grazing edges (LayerWeight Facing),
    # glowing hot fiery orange in the inner core & lower-front molten heart!
    lw_p = nt.nodes.new("ShaderNodeLayerWeight")
    lw_p.inputs["Blend"].default_value = 0.48
    lw_p.location = (960, -340)
    center_facing = math_node("SUBTRACT", 1.0, lw_p.outputs["Facing"], clamp=True, loc=(1100, -340))
    inner_glow = math_node("POWER", center_facing.outputs[0], 1.75, clamp=True, loc=(1240, -340))

    pool_c = map_range(pouch_pools, 0.30, 0.80, 0.0, 0.14, loc=(1100, -520))
    heart_c = math_node("MULTIPLY", attr_heart.outputs["Fac"], 0.28, clamp=True, loc=(1100, -420))
    core_c = math_node("MULTIPLY", inner_glow.outputs[0], 0.30, clamp=True, loc=(1240, -480))
    base_glow = math_node("ADD", core_c.outputs[0], heart_c.outputs[0], clamp=True, loc=(1380, -440))
    base_glow2 = math_node("ADD", base_glow.outputs[0], pool_c.outputs["Result"], clamp=True, loc=(1500, -480))
    # Keep base sac in [0.0..0.48] (deep crimson edges -> hot glowing orange core) so BOLD yellow-gold
    # lightning veins (0.55..1.00) blaze with high contrast like R2 & gobbard-t3-full.png!
    base_capped = map_range(base_glow2.outputs[0], 0.0, 0.72, 0.0, 0.48, loc=(1620, -480))
    vein_heat = math_node("MAXIMUM", base_capped.outputs["Result"], pouch_cracks, clamp=True, loc=(1760, -560))

    # Color ramp matching gobbard-t3-full.png & R2's vivid glow:
    # deep glowing ruby-crimson outer rim -> rich fiery orange translucent core -> BLAZING yellow-gold veins!
    ramp_pouch = nt.nodes.new("ShaderNodeValToRGB")
    ramp_pouch.location = (1900, -760)
    cr = ramp_pouch.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.36, 0.016, 0.002, 1.0)    # deep translucent ruby-crimson edges
    cr.elements[-1].position = 0.88
    cr.elements[-1].color = (1.0, 0.78, 0.028, 1.0)     # BLAZING bright yellow-gold lightning vein core
    e1 = cr.elements.new(0.24)
    e1.color = (0.82, 0.075, 0.003, 1.0)                # deep glowing magma red-orange
    e2 = cr.elements.new(0.46)
    e2.color = (1.0, 0.28, 0.006, 1.0)                  # hot glowing translucent orange inner core
    e3 = cr.elements.new(0.66)
    e3.color = (1.0, 0.56, 0.014, 1.0)                  # bright golden-yellow vein glow shoulder
    nt.links.new(vein_heat.outputs[0], ramp_pouch.inputs["Fac"])

    # Strong translucent inner emission (matches R2's glowing punch!):
    # 0.28 on deep crimson edges -> 0.82 on hot orange core -> 2.05 on bold blazing yellow-gold veins!
    pouch_base_str = map_range(vein_heat.outputs[0], 0.0, 1.0, 0.28, 2.05, loc=(1900, -540))
    pouch_str_raw = math_node("MULTIPLY", attr_pouch.outputs["Fac"], pouch_base_str.outputs["Result"], loc=(2060, -500))

    val_pouch = nt.nodes.new("ShaderNodeValue")
    val_pouch.name = "pouch_emit_mult"
    val_pouch.label = "pouch_emit_mult"
    val_pouch.outputs[0].default_value = 1.0
    val_pouch.location = (2060, -640)
    pouch_str = math_node("MULTIPLY", pouch_str_raw.outputs[0], val_pouch.outputs[0], loc=(2220, -540))

    # --- B. DEEP ORANGE THROAT GLOW FAR BACK IN MOUTH (Fault 5) ---
    attr_throat = nt.nodes.new("ShaderNodeAttribute")
    attr_throat.attribute_name = "zone_throat_glow"
    attr_throat.location = (1680, -1040)
    throat_str0 = math_node("MULTIPLY", attr_throat.outputs["Fac"], 0.58, loc=(1860, -1040))
    throat_str = math_node("MULTIPLY", throat_str0.outputs[0], val_pouch.outputs[0], loc=(2040, -1040))

    # --- C. SHELL LAVA CRACKS (keep Round 2's crisp glowing shell cracks!) ---
    r_minus_b = math_node("SUBTRACT", sep.outputs["Red"], sep.outputs["Blue"], clamp=True, loc=(-420, -300))
    g_x21 = math_node("MULTIPLY", sep.outputs["Green"], 2.15, loc=(-420, -420))
    red_dom = math_node("SUBTRACT", sep.outputs["Red"], g_x21.outputs[0], clamp=True, loc=(-240, -380))

    crack_sel = map_range(r_minus_b.outputs[0], 0.045, 0.16, 0.0, 1.0, loc=(-40, -1200))
    crack_red = map_range(red_dom.outputs[0], 0.012, 0.055, 0.0, 1.0, loc=(-40, -1340))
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
    crack_str0 = math_node("MULTIPLY", crack_mask.outputs[0], 1.55, loc=(500, -1320))
    crack_str = math_node("MULTIPLY", crack_str0.outputs[0], val_crack.outputs[0], loc=(680, -1360))

    # --- D. GOLDEN EYE GLOW (keep Round 2's crisp golden slit-pupil eye!) ---
    rg_min = math_node("MINIMUM", sep.outputs["Red"], sep.outputs["Green"], loc=(-220, -1620))
    yel_raw = math_node("SUBTRACT", rg_min.outputs[0], sep.outputs["Blue"], clamp=True, loc=(-40, -1620))
    yel_mask = map_range(yel_raw.outputs[0], 0.055, 0.16, 0.0, 1.0, loc=(140, -1620))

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

    # --- COMBINE EMISSION ---
    s_pt = math_node("ADD", pouch_str.outputs[0], throat_str.outputs[0], loc=(2220, -700))
    s_pc = math_node("ADD", s_pt.outputs[0], crack_str.outputs[0], loc=(2340, -860))
    s_tot = math_node("ADD", s_pc.outputs[0], eye_str.outputs[0], loc=(2460, -960))

    mix_ec0 = mix_rgba(attr_throat.outputs["Fac"], ramp_pouch.outputs["Color"], (1.0, 0.22, 0.006, 1.0), loc=(2220, -1040))
    mix_ec1 = mix_rgba(crack_mask.outputs[0], mix_ec0.outputs[2], (1.0, 0.24, 0.010, 1.0), loc=(2340, -1180))
    mix_ec2 = mix_rgba(eye_mask.outputs[0], mix_ec1.outputs[2], (1.0, 0.76, 0.035, 1.0), loc=(2480, -1300))

    nt.links.new(mix_ec2.outputs[2], bsdf.inputs["Emission Color"])
    nt.links.new(s_tot.outputs[0], bsdf.inputs["Emission Strength"])

    # --- BASE COLOR CALIBRATION (Faults 3, 4, 5 + Pouch) ---
    attr_skin = nt.nodes.new("ShaderNodeAttribute")
    attr_skin.attribute_name = "zone_skin"
    attr_skin.location = (-640, 420)

    # Full-2048px wart detector inside zone_skin:
    # Catches ALL silver-grey / desaturated pixels AND TRELLIS metallic-baked warts (orm_metal > 0.16)!
    c_mx0 = math_node("MAXIMUM", sep.outputs["Red"], sep.outputs["Green"], loc=(-420, 180))
    c_mx = math_node("MAXIMUM", c_mx0.outputs[0], sep.outputs["Blue"], loc=(-260, 180))
    c_mn0 = math_node("MINIMUM", sep.outputs["Red"], sep.outputs["Green"], loc=(-420, 60))
    c_mn = math_node("MINIMUM", c_mn0.outputs[0], sep.outputs["Blue"], loc=(-260, 60))
    c_diff = math_node("SUBTRACT", c_mx.outputs[0], c_mn.outputs[0], clamp=True, loc=(-100, 120))
    c_mx_safe = math_node("MAXIMUM", c_mx.outputs[0], 1e-4, loc=(-100, 240))
    c_sat = math_node("DIVIDE", c_diff.outputs[0], c_mx_safe.outputs[0], clamp=True, loc=(60, 160))

    # Low saturation (grey/silver warts) OR blue channel elevated relative to red (silvery bumps)
    low_sat = map_range(c_sat.outputs[0], 0.62, 0.30, 0.0, 1.0, loc=(220, 160))
    if orm_metal_sock is not None:
        orm_wart = map_range(orm_metal_sock, 0.12, 0.38, 0.0, 1.0, loc=(220, 320))
        wart_col_fac = math_node("MAXIMUM", low_sat.outputs["Result"], orm_wart.outputs["Result"], clamp=True, loc=(380, 240))
    else:
        wart_col_fac = low_sat
    wart_mask = math_node("MULTIPLY", attr_skin.outputs["Fac"], wart_col_fac.outputs[0], clamp=True, loc=(540, 280))
    skin_no_wart = math_node("SUBTRACT", 1.0, wart_mask.outputs[0], clamp=True, loc=(540, 420))
    ochre_mask = math_node("MULTIPLY", attr_skin.outputs["Fac"], skin_no_wart.outputs[0], clamp=True, loc=(700, 420))

    # 1) Golden ochre / mustard-brown skin color (Fault 4: lit #d08a30, mid #a8681e, shade #5a3415!)
    # Preserve raw fine wrinkle/pore brightness while shifting hue cleanly from reddish-brown to warm golden ochre!
    r_w = math_node("MULTIPLY", sep.outputs["Red"], 0.65, loc=(-240, 620))
    g_w = math_node("MULTIPLY", sep.outputs["Green"], 0.30, loc=(-240, 520))
    b_w = math_node("MULTIPLY", sep.outputs["Blue"], 0.05, loc=(-240, 420))
    rg_w = math_node("ADD", r_w.outputs[0], g_w.outputs[0], loc=(-60, 580))
    skin_lum = math_node("ADD", rg_w.outputs[0], b_w.outputs[0], clamp=True, loc=(100, 560))
    # Lift mid-value gently so Cycles Modern lighting hits #d08a30 lit / #a8681e mid / #5a3415 shade!
    lum_pow = math_node("POWER", skin_lum.outputs[0], 0.72, clamp=True, loc=(260, 560))
    ochre_val = math_node("MULTIPLY", lum_pow.outputs[0], 1.52, clamp=True, loc=(420, 560))
    # Warm golden ochre linear ratios matching concept (#d08a30 lit / #a8681e mid / #5a3415 shade):
    # R=1.00, G=0.390 (warm golden ochre, neither olive-green nor red-orange!), B=0.036
    och_r = math_node("MULTIPLY", ochre_val.outputs[0], 1.00, clamp=True, loc=(580, 660))
    och_g = math_node("MULTIPLY", ochre_val.outputs[0], 0.390, clamp=True, loc=(580, 560))
    och_b = math_node("MULTIPLY", ochre_val.outputs[0], 0.036, clamp=True, loc=(580, 460))
    comb_ochre = nt.nodes.new("ShaderNodeCombineColor")
    comb_ochre.location = (740, 560)
    nt.links.new(och_r.outputs[0], comb_ochre.inputs["Red"])
    nt.links.new(och_g.outputs[0], comb_ochre.inputs["Green"])
    nt.links.new(och_b.outputs[0], comb_ochre.inputs["Blue"])

    ochre_fac = math_node("MULTIPLY", ochre_mask.outputs[0], 0.88, clamp=True, loc=(880, 460))
    mix_bc0 = mix_rgba(ochre_fac.outputs[0], tex_sock, comb_ochre.outputs["Color"], loc=(1040, 380))

    # 2) Matte dark-brown shoulder & leg warts (Fault 3: #3a2418 - #5a3a22, zero grey/silver!)
    wart_lum_mod = map_range(c_mx.outputs[0], 0.05, 0.55, 0.65, 1.35, loc=(700, 200))
    wr = math_node("MULTIPLY", wart_lum_mod.outputs["Result"], 0.058, clamp=True, loc=(880, 260))
    wg = math_node("MULTIPLY", wart_lum_mod.outputs["Result"], 0.023, clamp=True, loc=(880, 160))
    wb = math_node("MULTIPLY", wart_lum_mod.outputs["Result"], 0.009, clamp=True, loc=(880, 60))
    comb_wart = nt.nodes.new("ShaderNodeCombineColor")
    comb_wart.location = (1040, 160)
    nt.links.new(wr.outputs[0], comb_wart.inputs["Red"])
    nt.links.new(wg.outputs[0], comb_wart.inputs["Green"])
    nt.links.new(wb.outputs[0], comb_wart.inputs["Blue"])

    wart_bc_fac = math_node("MULTIPLY", wart_mask.outputs[0], 0.96, clamp=True, loc=(1180, 260))
    mix_bc1 = mix_rgba(wart_bc_fac.outputs[0], mix_bc0.outputs[2], comb_wart.outputs["Color"], loc=(1340, 320))

    # 3) Keep fleshy red-orange outer lip rim vivid & distinct from golden ochre head (Fix C)!
    attr_lip = nt.nodes.new("ShaderNodeAttribute")
    attr_lip.attribute_name = "zone_lip_rim"
    attr_lip.location = (1180, 480)
    lip_fac = math_node("MULTIPLY", attr_lip.outputs["Fac"], 0.65, clamp=True, loc=(1340, 480))
    mix_bc_lip = mix_rgba(lip_fac.outputs[0], mix_bc1.outputs[2], (0.62, 0.095, 0.042, 1.0), loc=(1500, 360))

    # 4) Huge glowing pouch Base Color: deep saturated ruby-red diffuse (so direct sun NEVER washes out
    #    the translucent lava-lamp glow or turns it flat matte peach-orange!)
    pouch_bc_fac = math_node("MULTIPLY", attr_pouch.outputs["Fac"], 0.94, clamp=True, loc=(1500, 180))
    mix_bc2 = mix_rgba(pouch_bc_fac.outputs[0], mix_bc_lip.outputs[2], (0.22, 0.014, 0.002, 1.0), loc=(1680, 280))

    # 5) Charred dark brown-black / deep dark red mouth interior (Fault 5: ZERO pink/pale flesh!)
    attr_mouth = nt.nodes.new("ShaderNodeAttribute")
    attr_mouth.attribute_name = "zone_mouth_inner"
    attr_mouth.location = (1680, 460)
    mouth_bc_fac = math_node("MULTIPLY", attr_mouth.outputs["Fac"], 0.96, clamp=True, loc=(1840, 460))
    mix_bc3 = mix_rgba(mouth_bc_fac.outputs[0], mix_bc2.outputs[2], (0.014, 0.0032, 0.0020, 1.0), loc=(2000, 340))

    # 6) Bright golden eye iris pop
    eye_bc_fac = math_node("MULTIPLY", eye_mask.outputs[0], 0.45, clamp=True, loc=(2000, 500))
    mix_bc4 = mix_rgba(eye_bc_fac.outputs[0], mix_bc3.outputs[2], (1.0, 0.74, 0.035, 1.0), loc=(2180, 380))
    nt.links.new(mix_bc4.outputs[2], bsdf.inputs["Base Color"])

    # --- ROUGHNESS & SPECULAR: Matte warts, matte skin, matte charred mouth (Faults 3 & 5) ---
    if orm_rough_sock is not None:
        if bsdf.inputs["Roughness"].is_linked:
            nt.links.remove(bsdf.inputs["Roughness"].links[0])
        r_base = map_range(orm_rough_sock, 0.0, 1.0, 0.50, 0.88, loc=(1680, -40))
        # Skin is matte (min ~0.74), warts & mouth interior are very matte (~0.88-0.92)!
        r_skin_floor = map_range(attr_skin.outputs["Fac"], 0.0, 1.0, 0.50, 0.74, loc=(1680, -180))
        r_wm = math_node("MAXIMUM", wart_mask.outputs[0], attr_mouth.outputs["Fac"], clamp=True, loc=(1680, -320))
        r_wm_floor = map_range(r_wm.outputs[0], 0.0, 1.0, 0.50, 0.90, loc=(1840, -240))
        r_m1 = math_node("MAXIMUM", r_base.outputs["Result"], r_skin_floor.outputs["Result"], clamp=True, loc=(2000, -100))
        r_final = math_node("MAXIMUM", r_m1.outputs[0], r_wm_floor.outputs[0], clamp=True, loc=(2160, -140))
        nt.links.new(r_final.outputs[0], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = 0.78

    if "Specular IOR Level" in bsdf.inputs:
        # Keep subtle rocky specular on shell (0.42), suppress specular on skin (0.28), warts (0.14), mouth (0.12)!
        s_wm = math_node("MAXIMUM", wart_mask.outputs[0], attr_mouth.outputs["Fac"], clamp=True, loc=(1840, 20))
        spec_skin = map_range(attr_skin.outputs["Fac"], 0.0, 1.0, 0.42, 0.28, loc=(2000, 80))
        spec_wm = map_range(s_wm.outputs[0], 0.0, 1.0, 0.42, 0.14, loc=(2000, -10))
        spec_final = math_node("MINIMUM", spec_skin.outputs["Result"], spec_wm.outputs["Result"], clamp=True, loc=(2180, 40))
        nt.links.new(spec_final.outputs[0], bsdf.inputs["Specular IOR Level"])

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
    feet_only = co[(co[:, 2] < 0.055) & (np.abs(co[:, 0]) > 0.14) & (co[:, 1] > -0.44)]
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

    # Distinct wide toad head (upper jaw/brow/eyes above z=0.405), lower jaw rim, and HUGE glowing throat pouch
    add_bone("head", (0.0, -0.20, 0.435), (0.0, -0.45, 0.485), parent="chest", connect=False, deform=True)
    add_bone("lower_jaw", (0.0, -0.20, 0.390), (0.0, -0.46, 0.382), parent="chest", connect=False, deform=True)
    add_bone("pouch", (0.0, -0.25, 0.215), (0.0, -0.56, 0.185), parent="chest", connect=False, deform=True)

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
        not_pouch_front = 1.0 - (1.0 - smoothstep(0.205, 0.275, x_side)) * smoothstep(0.26, 0.36, -y) * smoothstep(0.030, 0.085, z) if is_front else 1.0
        z_gate = 1.0 - smoothstep(0.23, 0.33, z)
        leg_env = smoothstep(x_lo, x_hi, x_side) * y_gate * z_gate * not_pouch_front

        w_foot = 1.0 - smoothstep(0.045, 0.105, z)
        w_lo = smoothstep(0.045, 0.105, z) * (1.0 - smoothstep(0.155, 0.215, z))
        w_up = smoothstep(0.155, 0.215, z)

        # Lock ground-contact paw pads (z < 0.052) smoothly to foot bone for zero foot-slide & zero Z<0 dip!
        # Exclude the low-hanging center pouch (|x| < 0.22 & y < -0.35)!
        not_low_pouch = 1.0 - (1.0 - smoothstep(0.18, 0.24, x_side)) * smoothstep(0.32, 0.40, -y) if is_front else 1.0
        pad_blend = (1.0 - smoothstep(0.042, 0.064, z)) * smoothstep(0.115, 0.155, x_side) * y_gate * not_low_pouch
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

    # 2. Pouch bone: smooth broad falloff across the HUGE magma sac so swelling stays round & never pinches chest or legs!
    d_pouch = np.sqrt((x / 0.275) ** 2 + ((y + 0.455) / 0.270) ** 2 + ((z - 0.195) / 0.195) ** 2)
    w_pouch = (
        (1.0 - smoothstep(0.62, 1.15, d_pouch))
        * (1.0 - smoothstep(0.340, 0.382, z))
        * smoothstep(0.16, 0.29, -y)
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

    # Molten magma bomb material matching gobbard-t3-full.png (Round 3 Fault 2):
    # ~55-65% irregular dark charred volcanic basalt crust chunks split by organic forking
    # lightning-like glowing orange-red/gold cracks (ZERO Voronoi cell grid!).
    mat = bpy.data.materials.new("g_magma_blob_mat")
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1800, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (1460, 0)
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-1200, 0)

    # 2-layer smooth domain-warped BOLD continuous branching cracks on r=0.105 orb (Fix B):
    # Mostly (~65-70%) solid dark charred basalt crust plates split by a handful of BOLD glowing
    # orange-yellow continuous branching cracks (ZERO Voronoi cells, ZERO fine speckle!).
    blob_cracks, blob_pools, blob_pw = build_lightning_cracks(
        nt,
        tc.outputs["Object"],
        scale_base=8.0,
        warp_amp_coarse=0.036,
        warp_amp_fine=0.009,
        w1_range=(0.022, 0.048),
        w2_range=(0.010, 0.026),
        sharpness=1.55,
        branch_reach=0.24,
        loc_x=-980,
        loc_y=0,
    )

    # Color ramp: ~65-70% solid dark charred volcanic basalt crust plates (0.0..0.38)
    # separated by BOLD continuous fiery orange-red -> bright yellow-gold branching cracks!
    ramp_c = nt.nodes.new("ShaderNodeValToRGB")
    ramp_c.location = (1220, 320)
    cr = ramp_c.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.022, 0.005, 0.003, 1.0)    # solid dark charred volcanic basalt crust
    cr.elements[-1].position = 0.94
    cr.elements[-1].color = (1.0, 0.78, 0.035, 1.0)     # blazing bright yellow-gold crack core
    e1 = cr.elements.new(0.38)
    e1.color = (0.042, 0.007, 0.003, 1.0)               # dark basalt plate edge
    e2 = cr.elements.new(0.54)
    e2.color = (0.88, 0.08, 0.003, 1.0)                 # fiery crimson-orange fissure wall
    e3 = cr.elements.new(0.74)
    e3.color = (1.0, 0.38, 0.009, 1.0)                  # bright molten orange crack glow
    nt.links.new(blob_cracks, ramp_c.inputs["Fac"])

    # Strong emission STRICTLY inside the continuous cracks (0.0 on all dark basalt crust plates!)
    ramp_s = nt.nodes.new("ShaderNodeValToRGB")
    ramp_s.location = (1220, -140)
    sr = ramp_s.color_ramp
    sr.elements[0].position = 0.0
    sr.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    sr.elements[-1].position = 0.94
    sr.elements[-1].color = (1.0, 1.0, 1.0, 1.0)
    se1 = sr.elements.new(0.40)
    se1.color = (0.0, 0.0, 0.0, 1.0)                    # ZERO emission on dark basalt crust!
    se2 = sr.elements.new(0.62)
    se2.color = (0.52, 0.52, 0.52, 1.0)
    nt.links.new(blob_cracks, ramp_s.inputs["Fac"])

    m_str = nt.nodes.new("ShaderNodeMath")
    m_str.operation = "MULTIPLY"
    m_str.location = (1340, -180)
    m_str.inputs[1].default_value = 2.65
    nt.links.new(ramp_s.outputs["Color"], m_str.inputs[0])

    # Craggy volcanic crust bump (inverted cracks + fine rock roughness)
    inv_cr = nt.nodes.new("ShaderNodeMath")
    inv_cr.operation = "SUBTRACT"
    inv_cr.use_clamp = True
    inv_cr.location = (1160, -340)
    inv_cr.inputs[0].default_value = 1.0
    nt.links.new(blob_cracks, inv_cr.inputs[1])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (1320, -340)
    bump.inputs["Strength"].default_value = 0.50
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(inv_cr.outputs[0], bump.inputs["Height"])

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
            # Smooth lively pouch swell on top of the huge Round 3 rest size (keeps ground clearance on exhale!)
            "pouch_d": (0.005 * sway, -0.016 * pouch_pulse, +0.008 * pouch_pulse + 0.026 * max(0.0, -br_main)),
            "pouch_r": (2.2 * pouch_pulse, -1.8 * sway, 0.0),
            "pouch_s": (1.0 + 0.095 * pouch_pulse, 1.0 + 0.115 * pouch_pulse, 1.0 + 0.075 * pouch_pulse),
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

        # Pouch sloshes & jiggles with phase lag behind heavy footsteps (clears ground & front legs!)
        slosh_x = math.sin(a - 0.65)
        slosh_z = math.cos(2.0 * a - 1.1)
        squash = 0.050 * slosh_z
        p["pouch_d"] = (-0.012 * slosh_x, -0.006 - 0.008 * slosh_z, 0.018 + 0.009 * slosh_z)
        p["pouch_r"] = (3.0 * slosh_z, 4.5 * slosh_x, -2.5 * slosh_x)
        p["pouch_s"] = (1.02 - squash, 1.02 + 0.45 * squash, 1.0 + squash)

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

        # Smooth, dramatic pouch inflation on top of the huge rest size (stays clear of ground & front legs!)
        ps_x = 1.0 + 0.155 * pouch_swell - 0.10 * pouch_comp
        ps_y = 1.0 + 0.185 * pouch_swell - 0.11 * pouch_comp
        ps_z = 1.0 + 0.115 * pouch_swell - 0.06 * pouch_comp
        pd_y = -0.026 * pouch_swell + 0.014 * pouch_comp
        pd_z = +0.026 * pouch_swell + 0.012 * pouch_comp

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
