"""Materials in linear RGB. Procedural marks follow the mesh when posed."""
import bpy


def _brushes(tree):
    def node(kind, inputs, output=0, **props):
        n = tree.nodes.new("ShaderNode" + kind)
        for key, val in props.items():
            setattr(n, key, val)
        for key, val in inputs.items():
            if isinstance(val, bpy.types.NodeSocket):
                tree.links.new(val, n.inputs[key])
            else:
                n.inputs[key].default_value = val
        return n.outputs[output]

    def mix(a, b, fac, mode="MIX"):
        return node("MixRGB", {0: fac, 1: a, 2: b}, blend_type=mode)

    return node, mix


def paint(name, base, accent, *, streak=1, scale=4, wear=.15, roughness=.72, metal=0):
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Specular IOR Level"].default_value = .24

    node, mix = _brushes(tree)
    uvw = node("TexCoord", {}, "Generated")
    brush = node("VectorMath", {0: uvw, 1: (streak, streak, 1)}, operation="MULTIPLY")
    noise = node("TexNoise", {"Vector": brush, "Scale": scale, "Detail": 2, "Distortion": .3})
    mask = node("MapRange", {"Value": noise, "From Min": .47, "From Max": .65})
    albedo = mix((*base, 1), (*accent, 1), mask)
    z = node("SeparateXYZ", {0: uvw}, "Z")
    gradient = mix((.42, .34, .50, 1), (1.16, 1.10, 1.08, 1), z)
    albedo = mix(albedo, gradient, 1, "MULTIPLY")
    facing = node("LayerWeight", {"Blend": .36}, "Facing")
    edge = node("Math", {0: facing, 1: noise}, operation="MULTIPLY")
    worn = mix(albedo, (1, .88, .7, 1), node("Math", {0: wear, 1: edge}, operation="MULTIPLY"))
    ao = node("AmbientOcclusion", {"Distance": .18}, "AO", samples=3)
    tree.links.new(mix(worn, ao, .65, "MULTIPLY"), shader.inputs["Base Color"])
    return mat


def skin(name, lit, middle, shade, *, mottling=.16, crease=.85, crease_color=None):
    """Matte three-tone skin. Optional point float 'crease' deepens painted folds."""
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    mat.cycles.emission_sampling = "NONE"
    shader.inputs["Roughness"].default_value = .89
    shader.inputs["Specular IOR Level"].default_value = .025
    node, mix = _brushes(tree)

    def ramp(value, lo, hi):
        return node("MapRange", {"Value": value, "From Min": lo, "From Max": hi},
                    interpolation_type="SMOOTHSTEP")

    # Keep the key direction fixed through a turn. Break up the washes at two scales.
    normal = node("NewGeometry", {}, "Normal")
    light = node("VectorMath", {0: normal, 1: (-.48, -.65, .59)},
                 "Value", operation="DOT_PRODUCT")
    uvw = node("TexCoord", {}, "Generated")
    noise = node("TexNoise", {"Vector": uvw, "Scale": 8, "Detail": 3, "Distortion": .44})
    marks = node("MapRange", {"Value": noise, "From Min": .30, "From Max": .70,
                              "To Min": -mottling, "To Max": mottling})
    light = node("Math", {0: light, 1: marks}, operation="ADD")
    color = mix((*shade, 1), (*middle, 1), ramp(light, -.62, .30))
    color = mix(color, (*lit, 1), ramp(light, .48, 1.06))
    grain = node("TexNoise", {"Vector": uvw, "Scale": 33, "Detail": 2})
    stain = node("MapRange", {"Value": grain, "From Min": .31, "From Max": .69,
                              "To Min": 1-mottling, "To Max": 1+mottling})
    color = mix(color, stain, 1, "MULTIPLY")

    # Glaze the silhouette, contact shadows and any extra hand-painted creases.
    facing = node("LayerWeight", {"Blend": .5}, "Facing")
    color = mix(color, (*shade, 1), ramp(facing, .26, .96))
    ao = node("AmbientOcclusion", {"Distance": .16}, "AO", samples=4)
    field = node("Attribute", {}, "Fac", attribute_name="crease")
    recess = node("Math", {0: ao, 1: field}, operation="SUBTRACT", use_clamp=True)
    dark = (*crease_color, 1) if crease_color is not None else (0, 0, 0, 1)
    color = mix(color, mix(dark, color, recess), crease)
    # Retain some diffuse light without washing out the painted ramp.
    tree.links.new(mix(color, (.24, .24, .24, 1), 1, "MULTIPLY"), shader.inputs["Base Color"])
    tree.links.new(color, shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = .74
    return mat


def rust(name="Oxidised iron"):
    return paint(name, (.42, .38, .36), (.39, .075, .012), streak=3, scale=6,
                 wear=.55, roughness=.55, metal=.5)


def rivet(parent, position, normal, radius, material):
    from mathutils import Vector
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=radius)
    stud = bpy.context.object
    stud.parent = parent
    stud.location = position
    stud.rotation_euler = Vector(normal).to_track_quat("Z", "Y").to_euler()
    stud.scale.z = .52
    stud.data.materials.append(material)
    return stud
