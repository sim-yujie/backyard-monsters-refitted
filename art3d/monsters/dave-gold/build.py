"""Gold D.A.V.E.: the same model and poses as ../dave, every material turned to old gold."""
import importlib.util
from pathlib import Path
import bpy

spec = importlib.util.spec_from_file_location("dave", Path(__file__).parent.parent / "dave" / "build.py")
dave = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dave)

# Brightness of the plain colour -> gold: brown in the cavities, pale yellow on worn edges.
GOLD = [(0, (.03, .009, .001)), (.035, (.16, .06, .004)), (.12, (.56, .30, .012)),
        (.28, (1, .66, .05)), (.55, (1, .90, .28))]


def gild(mat):
    tree = mat.node_tree
    shader = tree.nodes.get("Principled BSDF") if tree else None
    if not shader or mat.name.startswith("Recess"):
        return
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    stops = ramp.color_ramp.elements
    while len(stops) < len(GOLD):
        stops.new(.5)
    for stop, (at, colour) in zip(stops, GOLD):
        stop.position = at
        stop.color = (*colour, 1)
    grey = tree.nodes.new("ShaderNodeRGBToBW")
    lift = tree.nodes.new("ShaderNodeMath")
    lift.operation = "MULTIPLY_ADD"
    lift.inputs[1].default_value, lift.inputs[2].default_value = .85, .05
    base = shader.inputs["Base Color"]
    if base.links:
        tree.links.new(base.links[0].from_socket, grey.inputs[0])
    else:
        grey.inputs[0].default_value = base.default_value
    tree.links.new(grey.outputs[0], lift.inputs[0])
    tree.links.new(lift.outputs[0], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], base)
    glow = shader.inputs["Emission Color"]
    if shader.inputs["Emission Strength"].default_value > .1 and not glow.links:
        glow.default_value = (1, .68, .08, 1)
        shader.inputs["Emission Strength"].default_value *= 1.5


def build():
    root = dave.build()
    for mat in list(bpy.data.materials):
        gild(mat)
    return root


pose = dave.pose
