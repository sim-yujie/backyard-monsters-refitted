"""Run through gpu_run.sh and headless Blender. See README.md."""
import argparse
import importlib.util
import math
import os
from pathlib import Path
import sys
import time

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common
from common import IDLES, Monster, signature


def setup(m, mode):
    card = os.environ.get("CUDA_VISIBLE_DEVICES")
    lock = f"/home/yujiesim/Coding/backyard-monsters-refitted/blender-lock-{card}"
    if card not in ("0", "1") or os.getenv("MONSTER_GPU_LOCK") != lock or not Path(lock).is_dir():
        raise RuntimeError("Run through gpu_run.sh")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "CUDA"
    devices = [d.name for d in prefs.devices if d.use]
    if len(devices) != 1:
        raise RuntimeError(f"Expected one visible CUDA card, got {devices}")
    print(f"GPU {card} {devices[0]}", flush=True)
    sc.cycles.device = "GPU"
    sc.cycles.samples = {"draft": 5, "hero": m.config.get("heroSamples", 48), "final": 48}[mode]
    sc.cycles.use_denoising = False
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.seed = 7
    sc.cycles.max_bounces = 2
    sc.cycles.sample_clamp_indirect = 2
    sc.cycles.filter_width = 1.2
    sc.render.use_persistent_data = True
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.compression = 15
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.dither_intensity = 0
    return sc


def stage(sc, m, hero):
    def link(data):
        obj = bpy.data.objects.new(data.name, data)
        sc.collection.objects.link(obj)
        return obj

    cam = link(bpy.data.cameras.new("Camera"))
    sc.camera = cam
    angle = math.radians(m.elevation)
    cam.location = Vector((0, -math.cos(angle), math.sin(angle))) * 40
    cam.rotation_euler = (math.pi/2 - angle, 0, 0)
    cam.data.type = "ORTHO"
    cam.data.sensor_fit = "HORIZONTAL"
    ppu = m.config["ppu"]
    w, h = m.w, m.h
    x, y = m.ground
    if hero:
        w = h = ppu * m.config.get("heroWidth", 3)
        x, y = w*.5, h*.82
        sc.render.resolution_x = sc.render.resolution_y = m.config.get("heroPixels", 1200)
    else:
        sc.render.resolution_x, sc.render.resolution_y = 4*w, 4*h
    cam.data.ortho_scale = w / ppu
    cam.data.shift_x = (.5*w - x) / w
    cam.data.shift_y = (y - .5*h) / w

    lights = m.config.get("lights", {})
    sc.world = bpy.data.worlds.new("Sky")
    bg = sc.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (.64, .73, 1, 1)
    bg.inputs["Strength"].default_value = .43
    for name, energy, source, color, softness in [
        ("key", 4.1, (-1, -.85, 1.4), (1, .89, .72), 18),
        ("fill", 1.05, (.4, -1, .2), (.86, .93, 1), 60),
        ("rim", 4.2, (.55, 1, .68), (.44, .80, 1), 25),
    ]:
        sun = link(bpy.data.lights.new(name, "SUN"))
        sun.data.energy = energy * lights.get(name, 1)
        sun.data.color = color
        sun.data.angle = math.radians(softness)
        sun.data.use_shadow = name != "fill"
        sun.rotation_euler = (-Vector(source)).to_track_quat("-Z", "Y").to_euler()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("monster")
    modes = parser.add_mutually_exclusive_group(required=True)
    for name in ("draft", "hero", "final"):
        modes.add_argument("--"+name, dest="mode", action="store_const", const=name)
    parser.add_argument("--cols", type=int, nargs="+")
    parser.add_argument("--rows", type=int, nargs="+")
    parser.add_argument("--clean", action="store_true", help="draft cells with the samples of the final sheet")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    m = Monster(args.monster)
    if args.mode == "final" and (args.cols or args.rows):
        parser.error("--final always renders the entire sheet")
    final = args.mode == "final"
    rows = range(m.rows + IDLES) if final else args.rows or [0]
    cols = range(m.dirs) if final else args.cols or [m.config.get("portraitCol", round(m.dirs*3/8))]
    if min(cols) < 0 or max(cols) >= m.dirs or min(rows) < 0 or max(rows) >= m.rows + IDLES:
        parser.error("Invalid row or heading")
    directory = m.cells if final else m.work / args.mode
    directory.mkdir(parents=True, exist_ok=True)
    stamp = directory / "signature"
    key = signature(m)
    if not stamp.exists() or stamp.read_text() != key:
        for path in directory.glob("r??-c??.png"):
            path.unlink()
        stamp.write_text(key)
    sc = setup(m, "final" if args.clean and not final else args.mode)
    if args.mode != "hero":
        common._battle.update(m.config.get("battle", {}))
    sys.path.insert(0, str(m.folder))
    spec = importlib.util.spec_from_file_location("creature", m.folder / "build.py")
    model = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(model)
    root = model.build()
    pivot = bpy.data.objects.new("Turn", None)
    sc.collection.objects.link(pivot)
    root.parent = pivot
    stage(sc, m, args.mode == "hero")
    if not final and args.mode != "hero":
        print("Draft body cells, shadow added at pack time", flush=True)
    if args.mode != "hero":
        from bpy_extras.object_utils import world_to_camera_view
        bpy.context.view_layer.update()
        origin = world_to_camera_view(sc, sc.camera, Vector((0, 0, 0)))
        if math.dist((origin.x*m.w, (1-origin.y)*m.h), m.ground) > .001:
            raise RuntimeError("Camera missed registration")
    start = time.monotonic()
    rendered = 0
    for row in rows:
        if final and row == m.rows and not m.perched_idle:
            continue  # pack copies stand exactly
        model.pose(*m.pose(row))
        for col in cols:
            out = directory / m.cell(row, col).name
            if final and out.exists():
                continue
            theta = math.tau * col / m.dirs
            pivot.rotation_euler.z = -theta - math.radians(m.bias)*math.cos(theta)
            tmp = out.with_suffix(".partial.png")
            sc.render.filepath = str(tmp)
            bpy.ops.render.render(write_still=True)
            tmp.replace(out)
            rendered += 1
        print(f"row {row} done, {rendered} cells in {time.monotonic()-start:.1f}s", flush=True)


if __name__ == "__main__":
    main()
