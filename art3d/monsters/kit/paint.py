"""Materials in linear RGB. Procedural marks follow the mesh when posed."""
import bpy


def paint(name, base, accent, *, streak=1, scale=4, wear=.15, roughness=.72, metal=0):
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Specular IOR Level"].default_value = .24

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
