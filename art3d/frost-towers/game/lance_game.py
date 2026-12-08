"""lance_game.py : the Icicle Lance's game layers, rendered from neon's own models (neon-lance/models/lance-t<n>.blend,
built by neon-lance/scripts/build_lance.py; owner OK on the desk, f3d-lance-r1: look ok, colours kept), with neon's
camera direction, lights, world and materials as saved. Only the framing is the game's: FRAME (stills) and the
cells' frame in 1x px from the building's origin, K render px a 1x px, the footprint (70) middle at (0, 35), neon's
37.5 1x px a Blender unit. The firing poses are neon's `apply_fire_frame` (48 frames at 20 a second).

    blender -b neon-lance/models/lance-t<n>.blend --python-exit-code 1 -P lance_game.py -- <tier> <out dir> stills|cells [frames]

  stills  whole.png (the tower at rest, armed, facing cell TOP_CELL), body.png (LanceBody alone, the turret taken off)
          and meta.json (pivot, the cells' frame, every cell's screen aim, barrel mouth and armed icicle tip)
  cells   cell-pPP-hKK.png: the turret alone (TurretStatic, TurretRecoilBarrel, TurretIcicle) at neon frame PP
          (POSES) and heading cell KK (0..31, cell k faces ground bearing 11.25 k, as the game's turrets), the body
          held out (what of the body stands in front of the turret is cut out of the cell, as export3d.py's turrets)
"""
import json
import math
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "neon-lance" / "scripts"))
import build_lance as B  # noqa: E402  (neon's: apply_fire_frame, heading_to_rot_z)

ARGS = sys.argv[sys.argv.index("--") + 1:]
TIER, OUT, MODE = int(ARGS[0]), Path(ARGS[1]), ARGS[2]
FRAME = (-50, -140, 50, 76)
K = 4
FOOT = 70
PPU_1X = 37.5
TOP_CELL = 8                       # 90 degrees: neon's concept heading (down-left), the saved .blend's
# neon's frames kept as the game's poses: 0 armed rest; 17 drawn back; 24 recoiled, empty (the icicle has left: the
# game draws it); 28 empty at rest; 34 and 39 the new icicle freezing back out of the breech
POSES = (0, 17, 24, 28, 34, 39)
MOUTH = Vector((0.47, 0.0, 0.365))  # the barrel's muzzle collar front, in the pivot's frame (build_turret)
TIP = Vector((1.12, 0.0, 0.365))    # the armed icicle's tip
OUT.mkdir(parents=True, exist_ok=True)

sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "CUDA"
assert any(d.use for d in prefs.devices), "no CUDA device"
sc.cycles.device = "GPU"
sc.cycles.adaptive_threshold = 0.03
sc.render.use_persistent_data = True
sc.render.film_transparent = True
sc.render.resolution_percentage = 100
cam = sc.camera
pivot = bpy.data.objects[f"TurretPivot_t{TIER}"]
turret = dict(static=bpy.data.objects[f"TurretStatic_t{TIER}"], barrel=bpy.data.objects[f"TurretRecoilBarrel_t{TIER}"],
              icicle=bpy.data.objects[f"TurretIcicle_t{TIER}"])
body = bpy.data.objects[f"LanceBody_t{TIER}"]


def frame(box):
    x0, y0, x1, y1 = box
    w, h = (x1 - x0) * K, (y1 - y0) * K
    gx, gy = (0 - x0) * K, (FOOT / 2 - y0) * K
    sc.render.resolution_x, sc.render.resolution_y = w, h
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.ortho_scale = w / (PPU_1X * K)
    cam.data.shift_x = cam.data.shift_y = 0.0
    for _ in range(5):
        bpy.context.view_layer.update()
        p = world_to_camera_view(sc, cam, Vector((0, 0, 0)))
        cam.data.shift_x += (p.x * w - gx) / w
        cam.data.shift_y -= ((1.0 - p.y) * h - gy) / w
    bpy.context.view_layer.update()
    p = world_to_camera_view(sc, cam, Vector((0, 0, 0)))
    print("CAMERA origin", round(p.x * w, 2), round((1 - p.y) * h, 2), "want", gx, gy, "canvas", w, h)

    def px(v):
        q = world_to_camera_view(sc, cam, v)
        return [round(q.x * w / K + x0, 2), round((1 - q.y) * h / K + y0, 2)]
    return px


def turn(cell):
    pivot.rotation_euler = (0.0, 0.0, B.heading_to_rot_z(cell * 11.25))
    bpy.context.view_layer.update()


def render(path, samples):
    sc.cycles.samples = samples
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


px = frame(FRAME)
piv = px(pivot.matrix_world.translation)
CELL_FRAME = (-56, int(math.floor(piv[1])) - 66, 56, int(math.ceil(piv[1])) + 44)
if MODE == "stills":
    B.apply_fire_frame(turret, 0)
    turn(TOP_CELL)
    render(OUT / "whole.png", 64)
    hidden = [(o, o.hide_render) for o in turret.values()]
    for o in turret.values():
        o.hide_render = True
    render(OUT / "body.png", 64)
    for o, was in hidden:
        o.hide_render = was
    cells = []
    for k in range(32):
        turn(k)
        m = pivot.matrix_world
        fwd = (m.to_3x3() @ Vector((1, 0, 0))).normalized()
        want = Vector((math.sin(math.radians(k * 11.25)), math.cos(math.radians(k * 11.25)), 0))
        assert (fwd - want).length < 1e-4, (k, fwd, want)
        ahead = px(m.translation + fwd)
        aim = math.degrees(math.atan2(ahead[1] - piv[1], ahead[0] - piv[0])) % 360
        mo, ti = px(m @ MOUTH), px(m @ TIP)
        cells.append(dict(cell=k, bearing=k * 11.25, aim_deg=round(aim, 1),
                          muzzle=[round(mo[0] - piv[0], 2), round(mo[1] - piv[1], 2)],
                          tip=[round(ti[0] - piv[0], 2), round(ti[1] - piv[1], 2)],
                          muzzle_height_px=round((m @ MOUTH).z * PPU_1X, 2)))
    meta = dict(tier=TIER, frame=FRAME, cell_frame=CELL_FRAME, k=K, pivot=piv, top_cell=TOP_CELL, poses=list(POSES),
                release_frame=B.RELEASE_FRAME, neon_fps=B.FIRE_FPS, neon_frames=B.FIRE_FRAMES, cells=cells)
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print("DONE stills", TIER, "pivot", piv, "cell frame", CELL_FRAME)
elif MODE == "cells":
    px = frame(CELL_FRAME)
    body.is_holdout = True
    only = [int(v) for v in ARGS[3].split(",")] if len(ARGS) > 3 else POSES
    for f in only:
        B.apply_fire_frame(turret, f)
        for k in range(32):
            turn(k)
            render(OUT / f"cell-p{f:02d}-h{k:02d}.png", 24)
        print("DONE pose", f, flush=True)
    print("DONE cells", TIER)
