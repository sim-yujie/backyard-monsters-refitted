"""Pokey: the sculpt with the Locker portrait painted on the front of its hide and a tile of that hide on the sides and back."""
from pathlib import Path
import bpy
import numpy as np
import flesh
import sculpt
from paint import _brushes

art = Path(__file__).parent/"paint"
pose = sculpt.pose


def tex(tree, name, vector, raw=False, **props):
    n = tree.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(str(art/(name+".png")), check_existing=True)
    n.image.alpha_mode = "CHANNEL_PACKED"
    if raw:
        n.image.colorspace_settings.name = "Non-Color"
    for k, v in props.items():
        setattr(n, k, v)
    tree.links.new(vector, n.inputs["Vector"])
    return n.outputs["Color"]


def cover(mat, name, bump, gain):
    tree = mat.node_tree
    node, mix = _brushes(tree)
    shader = tree.nodes["Principled BSDF"].inputs
    own = shader["Base Color"].links[0].from_socket
    uv = node("Attribute", {}, "Vector", attribute_name="flat")
    unit = node("Attribute", {}, "Vector", attribute_name="round")
    front = node("MapRange", {"Value": node("SeparateXYZ", {0: unit}, "X"), "From Min": .22, "From Max": .5},
                 interpolation_type="SMOOTHSTEP")
    paint = mix(tex(tree, "paint-"+name, uv), (gain,)*3+(1,), 1, "MULTIPLY")
    height = tex(tree, "height-"+name, uv, True)
    side = own
    if name == "hide":
        box = node("VectorMath", {0: unit, 1: (.8, .8, .8)}, operation="MULTIPLY")
        tile = tex(tree, "tile", box, True, projection="BOX", projection_blend=.35)
        side = mix(own, mix(tile, (2, 2, 2, 1), 1, "MULTIPLY"), 1, "MULTIPLY")
        height = mix(tile, height, front)
    # Where the picture gives no hide of its own, the sculpt's creases and sockets draw the shadow.
    field = lambda key: node("Attribute", {}, "Fac", attribute_name=key)
    blank = mix((1, 1, 1, 1), tex(tree, "alpha-"+name, uv, True), 1, "SUBTRACT")
    paint = mix(paint, (.251, .011, .072, 1), node("Math", {0: field("furrow"), 1: .55}, operation="MULTIPLY"))
    paint = mix(paint, (.04, .001, .021, 1), node("Math", {0: field("crease"), 1: node("Math", {0: blank, 1: .25}, operation="MAXIMUM")},
                                                  operation="MULTIPLY"))
    paint = mix(paint, (*flesh.SOCKET_COLOR, 1), field("liner"))
    tree.links.new(mix(side, paint, front), shader["Base Color"])
    n = node("Bump", {"Height": height, "Strength": 1, "Distance": bump}, "Normal")
    if shader["Normal"].links:                                  # keep the sculpt's own fine bump under it
        old = shader["Normal"].links[0].from_node
        if old.type == "BUMP":
            tree.links.new(old.outputs[0], n.node.inputs["Normal"])
    tree.links.new(n, shader["Normal"])


def build():
    root = sculpt.build()
    for name, mesh in sculpt.surface.parts.items():
        if name.startswith("Eye"):
            continue
        p = np.empty(len(mesh.vertices)*3, "f")
        mesh.vertices.foreach_get("co", p)
        p = p.reshape(-1, 3)
        flat = np.stack([(590+300*p[:, 1])/1080, 1-(365-300*p[:, 2])/720, 0*p[:, 0]], 1)
        for key, value in (("flat", flat), ("round", p)):
            at = mesh.attributes.new(key, "FLOAT_VECTOR", "POINT")
            at.data.foreach_set("vector", np.ascontiguousarray(value, "f").ravel())
    c = sculpt.colors
    cover(c["hide"], "hide", .03, 1.0)
    return root
