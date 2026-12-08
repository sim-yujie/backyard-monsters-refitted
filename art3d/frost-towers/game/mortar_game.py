"""mortar_game.py : the Snowball Mortar's game layers, rendered from neon's own production rig and poses
(neon-b/scripts/mortar_prod.py: build_prod_mortar, evaluate_prod_frame; owner OK on the desk, f3d-mortar-r4), with
neon's camera, lights and materials. Only the framing is the game's: FRAME in 1x px from the building's origin, K
render px a 1x px, the footprint (70) middle at (0, 35), neon's 37.5 1x px a Blender unit.

    blender -b --factory-startup --python-exit-code 1 -P mortar_game.py -- <tier> <out dir> stills|cells|state <..>

  stills          whole.png (the tower at rest, loaded and cocked, facing cell TOP_CELL, no ground), body.png (the
                  same with its turret taken off) and meta.json (pivot, every cell's aim and launch point)
  cells           cell-pPP-hKK.png: the turret alone at neon frame PP (POSES) and heading cell KK (0..31, cell k
                  faces ground bearing 11.25 k, as the game's turrets), the base held out (what of the base stands in
                  front of the turret is cut out of the cell, as export3d.py's turrets)
"""
import json
import math
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "neon-b" / "scripts"))
import common3d as C  # noqa: E402
import mortar_prod as P  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:]
TIER, OUT, MODE = int(ARGS[0]), Path(ARGS[1]), ARGS[2]
FRAME = (-56, -60, 56, 64)
K = 4
FOOT = 70
PPU_1X = 37.5
TOP_CELL = 29                      # 326.25 degrees: about neon's hero view (330), the arm side-on
# neon's frames (24 a second, 60 a loop) kept as the game's poses: 0 the loaded idle, then the throw and the reload
POSES = (0, 9, 11, 12, 28, 36, 40, 45)
OUT.mkdir(parents=True, exist_ok=True)


def tree(o):
    out = [o]
    for c in o.children:
        out += tree(c)
    return out


rig = P.build_prod_mortar(TIER, include_vortex=True)
sc = C.setup_cycles_cuda(samples=24, max_bounces=6)
sc.cycles.adaptive_threshold = 0.03
sc.cycles.diffuse_bounces = 2
sc.cycles.glossy_bounces = 3
sc.cycles.transmission_bounces = 4
sc.render.use_persistent_data = True
cam = C.setup_camera_and_lights()
w, h = (FRAME[2] - FRAME[0]) * K, (FRAME[3] - FRAME[1]) * K
gx, gy = (0 - FRAME[0]) * K, (FOOT / 2 - FRAME[1]) * K
print("CAMERA origin", C.frame_game(cam, w, h, gx, gy, ppu=PPU_1X * K), "want", gx, gy)
sc.render.film_transparent = True


def px(v):
    """A world point as 1x game px from the building's origin."""
    p = world_to_camera_view(sc, cam, v)
    return [round(p.x * w / K + FRAME[0], 2), round((1 - p.y) * h / K + FRAME[1], 2)]


def render(path, samples):
    sc.cycles.samples = samples
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


base = tree(rig["base_root"])
turret = tree(rig["tur_root"]) + tree(rig["hero_sb"])     # the snowball is posed in the world, not parented
if MODE == "stills":
    P.evaluate_prod_frame(rig, 0, aim_heading=TOP_CELL * 11.25, show_flight_ball=False)
    render(OUT / "whole.png", 64)
    hidden = [(o, o.hide_render) for o in turret]
    for o in turret:
        o.hide_render = True
    render(OUT / "body.png", 64)
    for o, was in hidden:
        o.hide_render = was
    pivot_w = rig["tur_root"].matrix_world.translation.copy()
    pivot = px(pivot_w)
    cells = []
    for k in range(32):
        hd = k * 11.25
        launch = P.compute_launch_origin(rig, hd)
        ahead = px(pivot_w + C.bear(hd, 1.0))
        aim = math.degrees(math.atan2(ahead[1] - pivot[1], ahead[0] - pivot[0])) % 360
        lp = px(launch)
        cells.append(dict(cell=k, bearing=hd, aim_deg=round(aim, 1),
                          muzzle=[round(lp[0] - pivot[0], 2), round(lp[1] - pivot[1], 2)],
                          launch_height_px=round((launch.z) * PPU_1X, 2)))
    meta = dict(tier=TIER, frame=FRAME, k=K, pivot=pivot, top_cell=TOP_CELL, poses=list(POSES),
                release_frame=P.RELEASE_FRAME, neon_fps=24, neon_frames=P.N_FRAMES, cells=cells)
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print("DONE stills", TIER)
elif MODE == "cells":
    for o in base:
        o.is_holdout = True
    only = [int(v) for v in ARGS[3].split(",")] if len(ARGS) > 3 else POSES
    for f in only:
        for k in range(32):
            hd = k * 11.25
            P.evaluate_prod_frame(rig, f, aim_heading=hd, show_flight_ball=False,
                                  launch_origin=P.compute_launch_origin(rig, hd))
            render(OUT / f"cell-p{f:02d}-h{k:02d}.png", 24)
        print("DONE pose", f, flush=True)
    print("DONE cells", TIER)
