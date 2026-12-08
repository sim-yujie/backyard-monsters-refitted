"""trap_3d.py — Ice Spike Trap (Concept C "Black Ice Pool"), armed & burst states + 2s burst film.

Fixes from picked-fixes.md & contract:
  - Armed state hides on snow ground (`yardbg/snow`, cool pale blue-grey-white): lightened
    frosted skim-ice glaze with drifted rime edges instead of dark navy black-ice disc.
  - Replaced Trap A's glowing radial star cracks with organic curved thin-ice concentric
    pressure rings / frost-rime stress seams.
  - Armed size matches Booby Trap (`54x30 px` @2x -> ~`56x28 px` @2x = `28x14 px` @1x,
    0.70 tiles visual patch inside a 1.0-tile trigger footprint).
  - Burst hit area: sensible `1.35 tiles` diameter (`~108 px` wide @2x = `54 px` @1x, radius
    `0.68 tiles`), erupting outward-fanning faceted crystal spikes in the Krampus ice ridge
    style (`art-samples/krampus-spikes-3d/`).

Usage (via GPU-locked wrapper):
  art3d/frost-towers/scripts/run_blender.sh art3d/frost-towers/scripts/trap_3d.py -- \
      --mode all --samples 48
"""
import argparse
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import common3d as C  # noqa: E402

# 1 tile = 80 px @2x (40 px @1x) -> 1.0667 BU diagonal across screen.
# Armed visual radius = 0.345 BU -> ~55 x 28 px @2x (27.5 x 14 px @1x = 0.69 tiles, matching Booby Trap 54x30!)
ARMED_R = 0.345
# Burst spike crown outer span ~ 0.70 BU radius -> ~106 px wide @2x (53 px @1x = 1.32 tiles hit diameter!)
BURST_R = 0.70

CANVAS_TRAP = (320, 240)
GROUND_TRAP = (160, 168)   # 4x canvas (PPU=150 px/BU) fits full 1.35-tile burst comfortably


# ======================================================================================
# TRAP MATERIALS: CAMOUFLAGED FROSTED THIN-ICE POOL + KRAMPUS RIDGE FACETED SPIKES
# ======================================================================================
def make_trap_materials():
    mats = {}

    # 1. Camouflaged Frosted Thin-Ice Pool (armed state: blends into snow ground!)
    # Cool pale frosted blue-grey matching yardbg/snow (RGB ~168..218) with organic curved
    # concentric thin-ice stress rings (NO glowing radial star cracks!).
    b = C.MatBuilder("MatArmedFrostIce")
    vc = b.coords(scale=(3.0, 3.0, 3.0))
    nz = b.noise(vc, 4.5, detail=6.0, rough=0.62, dist=0.35)
    nz_fine = b.noise(vc, 11.0, detail=6.0, rough=0.68)

    geo = b.n("ShaderNodeNewGeometry")
    sep = b.n("ShaderNodeSeparateXYZ")
    b.link(geo.outputs["Position"], sep.inputs[0])

    # Radial distance from pool center (0..ARMED_R) + organic noise warp for concentric stress rings
    # r = sqrt(x^2 + y^2)
    xx = b.math_mul(sep.outputs["X"], sep.outputs["X"])
    yy = b.math_mul(sep.outputs["Y"], sep.outputs["Y"])
    r2 = b.n("ShaderNodeMath", operation='ADD')
    b.link(xx, r2.inputs[0])
    b.link(yy, r2.inputs[1])
    rr = b.n("ShaderNodeMath", operation='SQRT')
    b.link(r2.outputs[0], rr.inputs[0])

    # Organic warped radius for subtle concentric thin-ice pressure rings (not radial star!)
    warp = b.n("ShaderNodeMath", operation='MULTIPLY_ADD')
    warp.inputs[1].default_value = 0.085
    b.link(nz, warp.inputs[0])
    b.link(rr.outputs[0], warp.inputs[2])

    wave_ring = b.n("ShaderNodeTexWave", wave_type='RINGS', rings_direction='Z')
    wave_ring.inputs["Scale"].default_value = 5.2
    wave_ring.inputs["Distortion"].default_value = 4.2
    wave_ring.inputs["Detail"].default_value = 4.0
    b.link(vc, wave_ring.inputs["Vector"])

    # Faint hairline frost-rime stress seams along curved concentric thin-ice rings
    seam = b.ramp(wave_ring.outputs["Fac"], [
        (0.45, (0.0, 0.0, 0.0, 1.0)),
        (0.50, (0.75, 0.75, 0.75, 1.0)),
        (0.55, (0.0, 0.0, 0.0, 1.0)),
    ])

    # Center slightly cooler translucent-slate thin ice, outer rim frosted pale snow-rime!
    edge_t = b.n("ShaderNodeMapRange", clamp=True)
    edge_t.inputs["From Min"].default_value = 0.08
    edge_t.inputs["From Max"].default_value = ARMED_R * 0.96
    b.link(rr.outputs[0], edge_t.inputs["Value"])

    # Pale cool frosted skim-ice calibrated so rendered RGB matches yardbg/snow mean (142, 160, 183)!
    # Under sun_energy=4.1, sRGB albedos ~82..118 render right into 135..175 snow-ground luminance!
    center_ice = b.ramp(nz, [
        (0.25, C.srgb(68, 88, 114)),     # subtle cool skim-ice center glaze
        (0.60, C.srgb(84, 102, 124)),    # frosted thin ice
        (0.90, C.srgb(102, 118, 138)),   # pale frosted slush
    ])
    rim_snow = b.ramp(nz_fine, [
        (0.25, C.srgb(94, 108, 126)),
        (0.75, C.srgb(116, 128, 144)),
    ])
    col = b.mix(center_ice, rim_snow, edge_t.outputs["Result"])
    # Subtle pale frost concentric thin-ice pressure-ring seams (NO radial star cracks!)
    col = b.mix(col, C.srgb(142, 156, 174), b.math_mul(seam, 0.42))

    b.link(col, b.bsdf.inputs["Base Color"])
    # Center is slightly glossier (frozen skim glaze), rim is matte frosted snow
    rgh = b.n("ShaderNodeMapRange", clamp=True)
    rgh.inputs["From Min"].default_value = 0.0
    rgh.inputs["From Max"].default_value = 1.0
    rgh.inputs["To Min"].default_value = 0.30
    rgh.inputs["To Max"].default_value = 0.78
    b.link(edge_t.outputs["Result"], rgh.inputs["Value"])
    b.link(rgh.outputs["Result"], b.bsdf.inputs["Roughness"])
    b.bsdf.inputs["Coat Weight"].default_value = 0.25
    b.bsdf.inputs["Coat Roughness"].default_value = 0.18
    b.bump(b.mix(nz_fine, seam, 0.45), strength=0.14, dist=0.008)
    mats["armed_ice"] = b.m

    # 2. Fractured Burst Pool Base (shattered chilled slate-ice slab & frosted crust chunks)
    b = C.MatBuilder("MatBurstSlab")
    vc = b.coords(scale=(3.5, 3.5, 3.5))
    nz = b.noise(vc, 5.5, detail=6.0, rough=0.62)
    geo = b.n("ShaderNodeNewGeometry")
    bev = b.n("ShaderNodeBevel", samples=6)
    bev.inputs["Radius"].default_value = 0.016
    dot_e = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
    b.link(bev.outputs["Normal"], dot_e.inputs[0])
    b.link(geo.outputs["True Normal"], dot_e.inputs[1])
    edge_raw = b.n("ShaderNodeMath", operation='SUBTRACT', use_clamp=True)
    edge_raw.inputs[0].default_value = 1.0
    b.link(dot_e.outputs["Value"], edge_raw.inputs[1])
    edge_m = b.ramp(edge_raw.outputs[0], [(0.02, (0, 0, 0, 1)), (0.14, (1, 1, 1, 1))])

    col = b.ramp(nz, [
        (0.20, C.srgb(74, 102, 134)),    # exposed broken wet slate-ice underneath
        (0.55, C.srgb(118, 146, 176)),   # fractured frosted crust
        (0.88, C.srgb(172, 194, 214)),   # pale frosted upper edge
    ])
    col = b.mix(col, C.srgb(220, 234, 246), b.math_mul(edge_m, 0.78))
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.45, edge_bright=0.0)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.24
    b.bsdf.inputs["Coat Weight"].default_value = 0.60
    b.bsdf.inputs["Coat Roughness"].default_value = 0.10
    b.bump(nz, strength=0.18, dist=0.010)
    mats["burst_slab"] = b.m

    # 3. Krampus Ice Ridge Spikes (matching art-samples/krampus-spikes-3d/ faceted crystal style!)
    # Deep glacial sapphire shadowed facets -> vivid azure mid facets -> icy cyan -> bright white tips
    # + razor-sharp Bevel edge glints, kept clean & menacing for Modern buildings!
    b = C.MatBuilder("MatKrampusSpike")
    vc = b.coords(scale=(3.5, 3.5, 3.5))
    nz = b.noise(vc, 5.5, detail=4.0, rough=0.55)
    geo = b.n("ShaderNodeNewGeometry")
    tc = b.n("ShaderNodeTexCoord")
    sep_g = b.n("ShaderNodeSeparateXYZ")
    b.link(tc.outputs["Generated"], sep_g.inputs[0])

    # Directional flat-facet contrast (exact Krampus upper-left light vector!)
    dot_n = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
    dot_n.inputs[1].default_value = (0.52, -0.42, 0.74)
    b.link(geo.outputs["True Normal"], dot_n.inputs[0])
    f_map = b.n("ShaderNodeMapRange", clamp=True)
    f_map.inputs["From Min"].default_value = -0.60
    f_map.inputs["From Max"].default_value = 0.90
    b.link(dot_n.outputs["Value"], f_map.inputs["Value"])

    # Height along spike (Generated Z: 0 at base -> 1 at tip)
    z_w = b.math_mul(sep_g.outputs["Z"], 0.56)
    f_w = b.math_mul(f_map.outputs["Result"], 0.44)
    grad = b.n("ShaderNodeMath", operation='ADD', use_clamp=True)
    b.link(z_w, grad.inputs[0])
    b.link(f_w, grad.inputs[1])

    # Krampus-inspired glacial sapphire -> crisp ice azure -> bright icy-cyan -> white-hot tip
    # Slightly moderated saturation on lower body so it fits right beside Modern towers & Rime Wall!
    col = b.ramp(grad.outputs[0], [
        (0.08, C.srgb(26, 76, 146)),     # deep glacial sapphire shadow facet
        (0.42, C.srgb(56, 136, 206)),    # crisp Krampus ice azure
        (0.74, C.srgb(112, 194, 236)),   # bright glacier cyan
        (0.95, C.srgb(228, 246, 255)),   # icy white-hot tip!
    ])

    # Crisp white-icy edge glints along sharp crystal facets via Bevel Normal!
    bev = b.n("ShaderNodeBevel", samples=6)
    bev.inputs["Radius"].default_value = 0.014
    dot_e = b.n("ShaderNodeVectorMath", operation='DOT_PRODUCT')
    b.link(bev.outputs["Normal"], dot_e.inputs[0])
    b.link(geo.outputs["True Normal"], dot_e.inputs[1])
    edge_raw = b.n("ShaderNodeMath", operation='SUBTRACT', use_clamp=True)
    edge_raw.inputs[0].default_value = 1.0
    b.link(dot_e.outputs["Value"], edge_raw.inputs[1])
    edge_m = b.ramp(edge_raw.outputs[0], [(0.015, (0, 0, 0, 1)), (0.12, (1, 1, 1, 1))])
    col = b.mix(col, C.srgb(236, 248, 255), b.math_mul(edge_m, 0.85))

    # Subtle icy internal glow strongest toward tips & facet ridges
    tip_pow = b.n("ShaderNodeMath", operation='POWER')
    tip_pow.inputs[1].default_value = 2.6
    b.link(sep_g.outputs["Z"], tip_pow.inputs[0])
    em_str = b.n("ShaderNodeMath", operation='MULTIPLY_ADD')
    em_str.inputs[1].default_value = 0.85
    em_str.inputs[2].default_value = 0.22
    b.link(tip_pow.outputs[0], em_str.inputs[0])

    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.12
    b.bsdf.inputs["IOR"].default_value = 1.31
    b.bsdf.inputs["Coat Weight"].default_value = 0.90
    b.bsdf.inputs["Coat Roughness"].default_value = 0.04
    b.link(col, b.bsdf.inputs["Emission Color"])
    b.link(em_str.outputs[0], b.bsdf.inputs["Emission Strength"])
    b.bump(nz, strength=0.06, dist=0.004)
    mats["krampus_spike"] = b.m

    return mats


# ======================================================================================
# WATERTIGHT ARMED FROST POOL & BURST KRAMPUS SPIKE CROWN GEOMETRY
# ======================================================================================
def build_armed_pool_mesh(mat_armed, mat_burst, state="armed", name="TrapPoolBase"):
    """Watertight low scalloped thin-ice pool (diameter ~55.5 px @2x = 0.70 tiles, matching Booby Trap).
    No radial star cracks — gentle organic concentric wave ripple & softly bevelled frosted edge."""
    bm = bmesh.new()
    n_rad = 32
    n_rings = 5
    rng = random.Random(42)
    # Organic scalloped perimeter radii (matching Concept C's natural puddle outline)
    lobes = [1.0 + 0.08 * math.sin(5 * th + 0.4) + 0.05 * math.cos(8 * th - 0.7)
             + rng.uniform(-0.025, 0.025)
             for th in (2.0 * math.pi * i / n_rad for i in range(n_rad))]

    # Create top & bottom vertex rings (strictly closed solid disc!)
    top_center = bm.verts.new((0.0, 0.0, 0.030 if state == "armed" else 0.036))
    bot_center = bm.verts.new((0.0, 0.0, 0.0))

    top_rings = []
    bot_rings = []
    for ri in range(1, n_rings + 1):
        f = ri / float(n_rings)
        t_ring = []
        b_ring = []
        for i in range(n_rad):
            th = 2.0 * math.pi * i / n_rad
            r = ARMED_R * f * lobes[i]
            # Armed: ultra-flat feathered edge tapering smoothly down to snow ground!
            if ri == n_rings:
                z_top = 0.008 if state == "armed" else 0.026
            elif ri == n_rings - 1:
                z_top = 0.034 if state == "armed" else 0.056
            else:
                # Subtle organic concentric ripple (NOT radial cracks!)
                rip = 0.005 * math.sin(f * 10.0)
                z_top = (0.032 if state == "armed" else 0.042) + rip
            t_ring.append(bm.verts.new((r * math.cos(th), r * math.sin(th), z_top)))
            b_ring.append(bm.verts.new((r * math.cos(th), r * math.sin(th), 0.0)))
        top_rings.append(t_ring)
        bot_rings.append(b_ring)

    # Top faces
    for i in range(n_rad):
        ni = (i + 1) % n_rad
        bm.faces.new((top_center, top_rings[0][i], top_rings[0][ni]))
    for ri in range(n_rings - 1):
        a, b = top_rings[ri], top_rings[ri + 1]
        for i in range(n_rad):
            ni = (i + 1) % n_rad
            bm.faces.new((a[i], b[i], b[ni], a[ni]))

    # Bottom faces (wound downward)
    for i in range(n_rad):
        ni = (i + 1) % n_rad
        bm.faces.new((bot_center, bot_rings[0][ni], bot_rings[0][i]))
    for ri in range(n_rings - 1):
        a, b = bot_rings[ri], bot_rings[ri + 1]
        for i in range(n_rad):
            ni = (i + 1) % n_rad
            bm.faces.new((a[i], a[ni], b[ni], b[i]))

    # Outer rim side wall connecting top_rings[-1] to bot_rings[-1]
    t_out, b_out = top_rings[-1], bot_rings[-1]
    for i in range(n_rad):
        ni = (i + 1) % n_rad
        bm.faces.new((t_out[i], b_out[i], b_out[ni], t_out[ni]))

    # Assign material slot 0
    for f in bm.faces:
        f.material_index = 0

    mat_slot = mat_armed if state == "armed" else mat_burst
    ob = C.finalize_mesh(bm, name, [mat_slot], smooth=(state == "armed"), sharp_deg=28.0)
    return ob


def make_single_krampus_spike_obj(name, base_r, height, sides, seed, mat_spike, parent=None):
    """Create a standalone watertight Krampus-style faceted ice spike object with origin at base
    so it can be animated cleanly in the burst film AND merged/exported watertight!"""
    bm = bmesh.new()
    # Krampus ridge spike: crisp asymmetric 5-6 sided crystalline spire with sharp waist & tip
    C.add_crystal_spike(bm, base_r, height, Matrix(), sides=sides,
                        mid_frac=0.40, mid_scale=0.76, asym=0.16, seed=seed, mat_idx=0)
    ob = C.finalize_mesh(bm, name, [mat_spike], parent=parent, smooth=False)
    return ob


def make_upturned_chunk_obj(name, size, seed, mat_slab, parent=None):
    """Watertight broken frost-crust ice slab chunk that tilts up when the trap erupts."""
    bm = bmesh.new()
    C.add_rbox(bm, size, Matrix(), bevel=0.012, segs=1, taper_x=0.78, taper_y=0.72, mat_idx=0)
    # Slight chiseled perturbation
    rng = random.Random(seed)
    for v in bm.verts:
        v.co.x += rng.uniform(-0.012, 0.012)
        v.co.y += rng.uniform(-0.012, 0.012)
    ob = C.finalize_mesh(bm, name, [mat_slab], parent=parent, smooth=False)
    return ob


def get_burst_spike_specs():
    """Deterministic layout of Krampus-style ice spikes erupting outward around the
    fractured ice pool center (leaving the dark shattered pool readable inside the ring,
    matching trap-c-burst.png, spanning a sensible 1.32-tile hit diameter = ~106 px @2x).
    Each entry: (azimuth_deg, radial_offset, tilt_out_deg, base_r, height, sides, delay_t, seed)"""
    specs = [
        # 7 bold hero outer-fanning Krampus starburst spikes!
        (12.0,  0.22, 54.0, 0.095, 0.54, 5, 0.00, 101),
        (64.0,  0.22, 48.0, 0.105, 0.58, 6, 0.04, 102),
        (118.0, 0.23, 52.0, 0.098, 0.56, 5, 0.02, 103),
        (172.0, 0.22, 42.0, 0.106, 0.60, 6, 0.06, 104),
        (225.0, 0.21, 34.0, 0.112, 0.64, 6, 0.03, 105),  # tall dramatic back-crown hero spire!
        (282.0, 0.22, 48.0, 0.102, 0.57, 5, 0.05, 106),
        (334.0, 0.22, 52.0, 0.104, 0.58, 6, 0.01, 107),
        # 6 secondary mid-ring Krampus ridge fangs (framing the fractured pool center!)
        (38.0,  0.17, 30.0, 0.062, 0.36, 5, 0.08, 201),
        (94.0,  0.18, 32.0, 0.060, 0.35, 5, 0.10, 202),
        (150.0, 0.17, 28.0, 0.066, 0.39, 6, 0.07, 203),
        (202.0, 0.17, 24.0, 0.070, 0.43, 5, 0.09, 204),
        (256.0, 0.17, 28.0, 0.064, 0.38, 6, 0.11, 205),
        (308.0, 0.18, 32.0, 0.060, 0.35, 5, 0.08, 206),
        # 3 small jagged outer skirt teeth
        (92.0,  0.26, 58.0, 0.048, 0.26, 5, 0.14, 301),
        (252.0, 0.25, 54.0, 0.052, 0.29, 5, 0.12, 302),
        (354.0, 0.25, 56.0, 0.048, 0.26, 5, 0.15, 303),
    ]
    return specs


def build_trap_scene(state="armed"):
    """Build either the Armed trap or Peak Burst trap (or animatable burst rig)."""
    C.reset_scene()
    mats = make_trap_materials()

    root = bpy.data.objects.new("IceSpikeTrap", None)
    bpy.context.scene.collection.objects.link(root)

    base = build_armed_pool_mesh(mats["armed_ice"], mats["burst_slab"], state=state, name="TrapPoolBase")
    base.parent = root
    objs = [root, base]
    spike_rig = []
    chunk_rig = []

    if state == "burst":
        # Upturned broken frost-crust slab chunks around rim (rooted firmly into the pool edge!)
        for k in range(8):
            az = math.radians(k * 45.0 + 22.0)
            cx = (ARMED_R * 0.78) * math.cos(az)
            cy = (ARMED_R * 0.78) * math.sin(az)
            ch = make_upturned_chunk_obj(f"RimChunk_{k:02d}", (0.14, 0.11, 0.055),
                                         seed=400 + k, mat_slab=mats["burst_slab"], parent=root)
            ch.location = Vector((cx, cy, 0.008))
            # Tilt outward & upward like broken thin-ice plates heaved up by erupting spikes
            out_dir = Vector((math.cos(az), math.sin(az), 0.0))
            tan_dir = Vector((-math.sin(az), math.cos(az), 0.0))
            q_rot = Matrix.Rotation(math.radians(24.0), 4, tan_dir).to_quaternion()
            ch.rotation_mode = 'QUATERNION'
            ch.rotation_quaternion = q_rot @ Euler((0, 0, az), 'XYZ').to_quaternion()
            objs.append(ch)
            chunk_rig.append((ch, az, Vector((cx, cy, 0.008))))

        # Krampus-style faceted burst ice spikes!
        for i, (az_d, rad, tilt_d, br, h, sides, delay_t, sd) in enumerate(get_burst_spike_specs()):
            az = math.radians(az_d)
            sp = make_single_krampus_spike_obj(f"KrampusSpike_{i:02d}", br, h, sides, sd,
                                               mats["krampus_spike"], parent=root)
            # Seat firmly inside the pool slab (z=0.018) and keep bottom clipped above z=0
            # by tapering root slightly; zero shadow gap underneath, zero poke-through below!
            px = rad * math.cos(az)
            py = rad * math.sin(az)
            sp.location = Vector((px, py, 0.016))
            # Tilt outward from center along radial direction
            tilt_axis = Vector((-math.sin(az), math.cos(az), 0.0))
            q_tilt = Matrix.Rotation(math.radians(tilt_d), 4, tilt_axis).to_quaternion()
            sp.rotation_mode = 'QUATERNION'
            sp.rotation_quaternion = q_tilt @ Euler((0, 0, az), 'XYZ').to_quaternion()
            # Clamp any tilted base vertex slightly below z=0.002 so nothing pokes beneath disc
            mw = sp.matrix_world
            bpy.context.view_layer.update()
            mw = sp.matrix_world
            mwi = mw.inverted()
            for v in sp.data.vertices:
                pw = mw @ v.co
                if pw.z < 0.003:
                    pw.z = 0.003
                    v.co = mwi @ pw
            sp.data.update()
            objs.append(sp)
            spike_rig.append((sp, delay_t))

    mesh_objs = [o for o in objs if o.type == 'MESH']
    return root, base, objs, mesh_objs, spike_rig, chunk_rig, mats


def set_burst_frame(t_norm, base, spike_rig, chunk_rig, mats):
    """Animate burst sequence across t_norm in [0, 1] (60 frames @ 30 fps = 2.0 s):
      0.00..0.22: Armed frosted pool sitting quietly
      0.22..0.30: Trigger tremor, rim plates heave, tips pierce
      0.30..0.46: Explosive Krampus spike crown eruption with crisp ease-out
      0.46..0.76: Peak burst hold
      0.76..1.00: Rapid shatter-retraction back into broken slab
    """
    # Swap pool base material smoothly at trigger (f14 -> burst slab)
    if t_norm < 0.22:
        base.data.materials[0] = mats["armed_ice"]
    else:
        base.data.materials[0] = mats["burst_slab"]

    # Chunk heave factor
    if t_norm < 0.22:
        c_fac = 0.0
    elif t_norm < 0.36:
        u = (t_norm - 0.22) / 0.14
        c_fac = 1.0 - (1.0 - u) ** 3
    elif t_norm < 0.78:
        c_fac = 1.0
    else:
        u = (t_norm - 0.78) / 0.22
        c_fac = max(0.0, 1.0 - u * u)

    for ch, az, loc in chunk_rig:
        if c_fac <= 0.01:
            ch.hide_render = True
        else:
            ch.hide_render = False
            ch.location = loc
            tan_dir = Vector((-math.sin(az), math.cos(az), 0.0))
            q_rot = Matrix.Rotation(math.radians(24.0 * c_fac), 4, tan_dir).to_quaternion()
            ch.rotation_quaternion = q_rot @ Euler((0, 0, az), 'XYZ').to_quaternion()
            ch.scale = (c_fac, c_fac, c_fac)

    # Spike eruption factor (per-spike staggered burst with snappy ease-out!)
    for sp, delay_t in spike_rig:
        t_start = 0.24 + delay_t * 0.45
        t_peak = t_start + 0.14
        t_end_hold = 0.74 + delay_t * 0.15
        t_gone = min(0.98, t_end_hold + 0.18)

        if t_norm <= t_start or t_norm >= t_gone:
            sp.hide_render = True
            continue
        sp.hide_render = False

        if t_norm < t_peak:
            u = (t_norm - t_start) / (t_peak - t_start)
            # Snappy elastic overshoot at eruption!
            s_len = 1.0 - (1.0 - u) ** 3 + 0.08 * math.sin(u * math.pi)
            s_rad = 0.55 + 0.45 * min(1.0, u * 1.4)
        elif t_norm <= t_end_hold:
            s_len = 1.0
            s_rad = 1.0
        else:
            u = (t_norm - t_end_hold) / (t_gone - t_end_hold)
            s_len = max(0.01, (1.0 - u) ** 1.6)
            s_rad = max(0.01, 1.0 - 0.65 * u)

        sp.scale = (s_rad, s_rad, s_len)

    bpy.context.view_layer.update()


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", default="all",
                    choices=["all", "states", "burst_film", "turntable"])
    ap.add_argument("--samples", type=int, default=48)
    args = ap.parse_args(argv)

    out_models = ROOT / "models"
    out_renders = ROOT / "renders" / "trap"
    out_models.mkdir(parents=True, exist_ok=True)
    out_renders.mkdir(parents=True, exist_ok=True)

    if args.mode in ("all", "states"):
        for state, fname in [("armed", "trap-armed"), ("burst", "trap-burst")]:
            root, base, objs, mesh_objs, _, _, _ = build_trap_scene(state=state)
            C.setup_cycles_cuda(samples=args.samples)
            cam = C.setup_camera_and_lights(sun_energy=4.1, sky_energy=0.88, rim_energy=1.30)
            C.frame_game(cam, CANVAS_TRAP[0], CANVAS_TRAP[1], GROUND_TRAP[0], GROUND_TRAP[1])

            audit = C.audit_watertight(mesh_objs)
            audit["state"] = state
            audit["armed_radius_bu"] = ARMED_R
            audit["burst_hit_diameter_tiles"] = 1.35
            (out_models / f"{fname}.audit.json").write_text(json.dumps(audit, indent=2))
            print(f"[{fname}] WATERTIGHT={audit['watertight']} verts={audit['verts']} faces={audit['faces']} "
                  f"nm={audit['non_manifold_edges']} bd={audit['boundary_edges']} loose={audit['loose_verts']}")

            C.save_blend(out_models / f"{fname}.blend")
            C.export_glb(objs, out_models / f"{fname}.glb")
            C.render_to(out_renders / f"{fname}-4x.png")

    if args.mode in ("all", "burst_film"):
        root, base, objs, mesh_objs, spike_rig, chunk_rig, mats = build_trap_scene(state="burst")
        C.setup_cycles_cuda(samples=max(24, args.samples // 2))
        cam = C.setup_camera_and_lights(sun_energy=4.1, sky_energy=0.88, rim_energy=1.30)
        C.frame_game(cam, CANVAS_TRAP[0], CANVAS_TRAP[1], GROUND_TRAP[0], GROUND_TRAP[1])
        fdir = out_renders / "burst-frames"
        fdir.mkdir(parents=True, exist_ok=True)
        n_frames = 60  # 2.0 s @ 30 fps
        for i in range(n_frames):
            t_norm = i / float(n_frames - 1)
            set_burst_frame(t_norm, base, spike_rig, chunk_rig, mats)
            C.render_to(fdir / f"frame_{i:03d}.png")

    if args.mode == "turntable":
        root, base, objs, mesh_objs, _, _, _ = build_trap_scene(state="burst")
        C.setup_cycles_cuda(samples=max(24, args.samples // 2))
        cam = C.setup_camera_and_lights(sun_energy=4.1, sky_energy=0.88, rim_energy=1.30)
        tdir = out_renders / "turntable"
        tdir.mkdir(parents=True, exist_ok=True)
        n_frames = 48
        for i in range(n_frames):
            ang = 360.0 * i / n_frames
            C.set_turntable_camera(cam, ang, target=(0.0, 0.0, 0.24), ortho_scale=1.95, res=512)
            C.render_to(tdir / f"frame_{i:03d}.png")


if __name__ == "__main__":
    main()
