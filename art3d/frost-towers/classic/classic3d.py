"""classic3d.py : the Classic look for neon's Frostmaw 3D rigs (owner, desk frost-classic-r1, 9 Dec 2026: Classic
style B "Refreshed Flash"; the Mortar and the Lance turn by a re-render, not by painting).

`apply()` turns a scene lit and shaded by neon's common3d (key "Sun", cool "RimSun", the "StudioSky" world, Principled
materials with emission on ice and runes) into the Classic one, matched to the painted take B stills: a warmer, harder
key from the upper left, almost no cool rim, a dimmer sky (deep Flash shadow sides), duller, rougher surfaces, no
clear-coat gloss and almost no glow. The 2D grade that follows (`grade.py`) does the rest. Idempotent: it marks what
it has changed, so calling it before every render is safe.

Used through `classic_run.py`, which runs the Modern render scripts unchanged with `apply()` before each render.
"""
import os

import bpy

KEY = dict(energy=1.0, color=(1.0, 0.90, 0.78))
RIM = 0.25
SKY = 0.70
SPEC = 0.5
COAT = 0.3
ROUGH = 0.12
GLOW = 0.3
BUMP = 1.3
# per tower overrides, e.g. CLASSIC3D="SKY=0.8,GLOW=0.5" (the Lance's saved scene is lit a little darker)
for _kv in filter(None, os.environ.get("CLASSIC3D", "").split(",")):
    _k, _v = _kv.split("=")
    globals()[_k.strip().upper()] = float(_v)


def apply():
    sc = bpy.context.scene
    if sc.get("classic3d"):
        _materials()            # parts made after the first render (a damaged look's soot) still get it
        return
    sc["classic3d"] = 1
    for o in bpy.data.objects:
        if o.type != "LIGHT":
            continue
        if o.name.startswith("RimSun"):
            o.data.energy *= RIM
        elif o.name.startswith("Sun"):
            o.data.energy *= KEY["energy"]
            o.data.color = KEY["color"]
    if sc.world and sc.world.use_nodes:
        bg = sc.world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Strength"].default_value *= SKY
    _materials()
    print("CLASSIC3D applied")


def _materials():
    for m in bpy.data.materials:
        if not m.use_nodes or m.get("classic3d"):
            continue
        m["classic3d"] = 1
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                i = n.inputs
                if not i["Specular IOR Level"].is_linked:
                    i["Specular IOR Level"].default_value *= SPEC
                if not i["Coat Weight"].is_linked:
                    i["Coat Weight"].default_value *= COAT
                if not i["Roughness"].is_linked:
                    i["Roughness"].default_value = min(1.0, i["Roughness"].default_value + ROUGH)
                if not i["Emission Strength"].is_linked:
                    i["Emission Strength"].default_value *= GLOW
            elif n.type == "EMISSION" and not n.inputs["Strength"].is_linked:
                n.inputs["Strength"].default_value *= GLOW
            elif n.type == "BUMP" and not n.inputs["Strength"].is_linked:
                n.inputs["Strength"].default_value = min(1.0, n.inputs["Strength"].default_value * BUMP)
