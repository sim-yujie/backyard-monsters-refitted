# iblock45.py : Inferno Block levels 4 and 5 (beta 12), exec'd by walls.py after LOOKS. Each level is level 3
# (`spiked`) plus parts, made in level 3's own (ungrown) coordinates and grown with it (`grow`).
# Concept directions: A forge (black iron bands, lava seams, grille, hooked horns), B bone (fangs, maw, bone horns),
# C obsidian (obsidian body, lava cracks, shard crown).
S3, H3, LIP = 2.83, 2.62, 0.34
F = S3 / 2 - 0.03                      # the body's side face (half side)


def emissive(name, col, strength, base=None):
    if name in MATS:
        return MATS[name]
    mt = bpy.data.materials.new(name)
    mt.use_nodes = True
    b = mt.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(*(base or col))
    b.inputs["Emission Color"].default_value = srgb(*col)
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Roughness"].default_value = 0.6
    MATS[name] = mt
    return mt


def xmats(M):
    M["hot"] = emissive("hot-lava", (255, 84, 12), 3.2, (200, 60, 10))
    M["hot2"] = emissive("hot-lava2", (255, 104, 18), 4.5, (220, 80, 14))
    M["deep"] = emissive("deep-lava", (230, 60, 8), 3.0, (120, 30, 6))
    M["band"] = face_tint(steel("band-steel", (30, 26, 26), worn=0.6), 1.1, 1.3)
    M["ivory"] = painted("ivory", (228, 216, 188), rough=0.45, wear=(186, 166, 132), scale=7.0, dirt=0.35, spec=0.45, top=(240, 232, 212))
    M["maw"] = flat("maw-dark", (20, 8, 6), rough=0.9)
    return M


def ring(name, z, hgt, out, mat, half=F):
    o = box(name, (2 * (half + out), 2 * (half + out), hgt), (0, 0, z), mat, bevel=0.02)
    return bite(o, [box(name + "c", (2 * half - 0.02, 2 * half - 0.02, hgt + 0.4), (0, 0, z - 0.2), mat, bevel=0.0)])


FACES = (((0, -1), (90, 0, 0)), ((1, 0), (0, 90, 0)), ((0, 1), (-90, 0, 0)), ((-1, 0), (0, -90, 0)))


def on_face(face, u, z, out=0.0):
    """A point on body face (nx, ny) at u along the face (left to right) and height z, `out` past the surface."""
    (nx, ny), _ = FACES[face]
    tx, ty = -ny, nx
    return (nx * (F + out) + tx * u, ny * (F + out) + ty * u, z)


def rivets(name, z, M, n=5):
    out = []
    for f in range(4):
        for i in range(n):
            u = -1.1 + 2.2 * i / (n - 1)
            out.append(cyl(f"{name}{f}{i}", 0.055, 0.05, on_face(f, u, z, 0.03), M["rivet"], rot=FACES[f][1], verts=10, bevel=0.015))
    return out


def strip(name, face, u, z0, z1, w, mat, out=0.004):
    (nx, ny), _ = FACES[face]
    c = on_face(face, u, z0, out - 0.02)
    size = (w if nx == 0 else 0.05, w if ny == 0 else 0.05, z1 - z0)
    return box(name, size, c, mat, bevel=0.005)


def horn(name, at, base_r, length, out_dir, up=0.75, bend=0.9, mat=None, n=12, verts=12):
    """A curved horn from `at`, rising and curling outward toward out_dir (x, y), tapering to a point."""
    bm = bmesh.new()
    d = Vector((out_dir[0], out_dir[1], 0)).normalized()
    rows = []
    prev = None
    pts = []
    for i in range(n + 1):
        t = i / n
        ang = math.radians(90 * up) * (1 - t) + math.radians(90 * up - 90 * bend) * t   # angle above horizontal
        pts.append((t, ang))
    p = Vector(at)
    for i, (t, ang) in enumerate(pts):
        if i:
            step = length / n
            p = p + (d * math.cos(ang) + Vector((0, 0, 1)) * math.sin(ang)) * step
        r = base_r * (1 - t) ** 0.9 + 0.004
        tan = (d * math.cos(ang) + Vector((0, 0, 1)) * math.sin(ang)).normalized()
        a1 = tan.cross(Vector((0, 0, 1)) if abs(tan.z) < 0.95 else Vector((1, 0, 0))).normalized()
        a2 = tan.cross(a1).normalized()
        rows.append([bm.verts.new(p + (a1 * math.cos(2 * math.pi * k / verts) + a2 * math.sin(2 * math.pi * k / verts)) * r)
                     for k in range(verts)])
    for r0, r1 in zip(rows, rows[1:]):
        for k in range(verts):
            bm.faces.new((r0[k], r0[(k + 1) % verts], r1[(k + 1) % verts], r1[k]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_ob(name, bm, [mat], smooth=True)


CORN = ((-1, -1), (1, -1), (1, 1), (-1, 1))


DENTS = (((1.3, 0.8, 1.2), (0.3, -S3 / 2 - 0.1, 0.9), 72), ((0.8, 1.2, 1.1), (S3 / 2 + 0.1, 0.5, 1.4), 73))   # spiked()'s


def dented(o, M):
    """o with level 3's two damage dents bitten out of it too (so bands and plates follow the battered body)."""
    return bite(o, [cutter(f"dd{i}", sz, at, M["iron_in"], seed=sd, rough=0.3) for i, (sz, at, sd) in enumerate(DENTS)])


def in_dent(p):
    return any(abs(p[0] - at[0]) < sz[0] / 2 and abs(p[1] - at[1]) < sz[1] / 2 and abs(p[2] - at[2]) < sz[2] / 2
               for sz, at, _ in DENTS)


def forge(M, level, state):
    """Direction A "Rising Forge" (Codex sol's pick, with its fixes): level 4 = level 3 plus two riveted black iron bands,
    thin lava seams between its plates, a raised black iron collar round the top with riveted corner uprights that rise
    into spikes; level 5 = level 4 plus a deep-framed lava grille in each side and two hooked horns turned up and in."""
    if state == "destroyed":
        return forge_rubble(M, level)
    dmg = state == "damaged"
    hot = M["deep"] if dmg else M["hot"]
    out = []
    bands = [ring("bandlo", 0.5, 0.17, 0.05, M["band"]), ring("bandhi", 1.42, 0.17, 0.05, M["band"])]
    # the raised collar: a thick iron ring standing proud of the lip's outer face, a little above its top
    collar = ring("collar", H3 - 0.62, 0.72, 0.05, M["band"], half=F + 0.02)
    bands.append(collar)
    if dmg:
        bands = [dented(o, M) for o in bands]
    out += bands
    for r in rivets("rvl", 0.585, M) + rivets("rvh", 1.505, M) + rivets("rvc", H3 - 0.25, M, n=6):
        if dmg and in_dent(r.location):
            bpy.data.objects.remove(r, do_unlink=True)          # knocked off with the dent
        else:
            out.append(r)
    for f in range(4):
        win = level >= 5 and f in (0, 1)
        for u in ((-0.55, 0.55) if not win else (-0.95, 0.95)):
            for nm, z0, z1 in (("seam", 0.7, 1.39), ("seamb", 1.62, H3 - 0.66)):
                o = strip(f"{nm}{f}{u}", f, u, z0, z1, 0.05, hot)
                if dmg and in_dent(o.location + Vector((0, 0, (z1 - z0) / 2))):
                    bpy.data.objects.remove(o, do_unlink=True)
                    continue
                out.append(o)
        out.append(strip(f"seamc{f}", f, 0.0, 0.0, 0.48, 0.05, hot))
        if win:
            # a lava grille set deep in a thick riveted frame, three black iron bars across it
            panel = strip(f"win{f}", f, 0.0, 0.74, 1.34, 0.96, M["deep"] if dmg else M["hot2"], out=0.012)
            frame = strip(f"winframe{f}", f, 0.0, 0.66, 1.42, 1.16, M["band"], out=0.09)
            (nx, ny), _ = FACES[f]
            cx_, cy_, _ = on_face(f, 0.0, 0.0, 0.0)
            cut = box(f"wincut{f}", (0.96 if nx == 0 else 0.6, 0.96 if ny == 0 else 0.6, 0.6), (cx_, cy_, 0.74), M["band"], bevel=0.0)
            frame = bite(frame, [cut])
            out += [panel, frame]
            for k, u in enumerate((-0.3, 0.0, 0.3)):
                if dmg and f == 0 and k == 2:
                    continue                      # one bar torn out
                out.append(cyl(f"bar{f}{k}", 0.05, 0.68, on_face(f, u, 0.7, 0.05), M["band"], verts=10, bevel=0.01))
    for i, (cx, cy) in enumerate(CORN):
        # riveted corner uprights on the four vertical edges, rising past the collar into a spike
        up = box(f"upright{i}", (0.2, 0.2, H3 - 0.15), (cx * (F - 0.04), cy * (F - 0.04), 0.0), M["band"], bevel=0.03,
                 rot=(0, 0, 45))
        out.append(up)
        at = (cx * (F - 0.04), cy * (F - 0.04), H3 - 0.17)
        if level >= 5 and cx == cy:
            if not (dmg and i == 0):
                out.append(horn(f"horn{i}", at, 0.25, 1.35, (-cx, -cy), up=1.0, bend=0.5, mat=M["iron_dark"]))
        elif not (dmg and i == 1):
            out.append(cyl(f"cspike{i}", 0.15, 0.62, at, M["iron_dark"], verts=4, r2=0.0, bevel=0.01, rot=(0, 0, 45)))
    if dmg:
        # a snapped spike (or horn) lying at the foot
        bit = cyl("fallen", 0.13, 0.55, (0.5, -0.95, 0.12), M["iron_dark"], verts=4, r2=0.0, bevel=0.01, rot=(90, 0, 30))
        out.append(bit)
    return out


def forge_rubble(M, level):
    """Destroyed: level 3's stub and fallen spikes (spiked()) plus torn iron bands, a collar piece, a horn or spike and a
    few dull lava lumps lying round it, all inside the block's own square."""
    r = random.Random(40 + level)
    out = []
    for i, (x, y, rz) in enumerate(((-0.6, -0.9, 20), (0.85, 0.3, 75), (-0.9, 0.5, -30))):
        o = box(f"bandbit{i}", (1.1, 0.12, 0.17), (x, y, 0.0), M["band"], rot=(0, 0, rz), bevel=0.02)
        out.append(keep_in(o))
    out.append(keep_in(box("collarbit", (0.9, 0.18, 0.5), (0.5, -0.8, 0.0), M["band"], rot=(0, 0, 40), bevel=0.03)))
    if level >= 5:
        h = horn("hornbit", (-0.4, 0.75, 0.1), 0.18, 0.9, (1, -0.3), up=0.25, bend=0.4, mat=M["iron_dark"])
        out.append(h)
    for i in range(4):
        out.append(lump(f"lava{i}", (0.32, 0.28, 0.16), (r.uniform(-0.9, 0.9), r.uniform(-0.9, 0.9), 0.0), M["lava_dim"],
                        seed=80 + i, sub=1, flat_shade=True))
    return out


def bone(M, level, state):
    out = []
    for f in range(4):
        (nx, ny), _ = FACES[f]
        for k in range(4):
            u = -0.9 + 0.6 * k
            x, y, z = on_face(f, u, H3 - 0.1, 0.0)
            tilt = 22
            rot = (-tilt * ny, tilt * nx, 0)
            out.append(cyl(f"fang{f}{k}", 0.1, 0.42 + 0.08 * (k % 2), (x, y, z), M["ivory"], verts=10, r2=0.0, bevel=0.01, rot=rot))
        if level >= 5 and f in (0, 1):
            out.append(strip(f"maw{f}", f, 0.0, 0.55, 1.55, 1.3, M["hot"], out=0.006))
            out.append(strip(f"mawrim{f}", f, 0.0, 0.48, 1.62, 1.46, M["band"], out=-0.002))
            for k in range(5):
                u = -0.5 + 0.25 * k
                tx, ty, tz = on_face(f, u, 1.57, 0.03)
                out.append(cyl(f"tt{f}{k}", 0.07, 0.38 - 0.1 * (k % 2), (tx, ty, tz), M["ivory"], verts=8, r2=0.0, bevel=0.0, rot=(180, 0, 0)))
                bx, by, bz = on_face(f, u + 0.12, 0.5, 0.03)
                if k < 4:
                    out.append(cyl(f"bt{f}{k}", 0.07, 0.3 - 0.08 * (k % 2), (bx, by, bz), M["ivory"], verts=8, r2=0.0, bevel=0.0))
    if level >= 5:
        for i, (cx, cy) in enumerate(((-1, -1), (1, 1))):
            at = (cx * 0.95, cy * 0.95, H3 - 0.25)
            out.append(horn(f"bhorn{i}", at, 0.22, 1.5, (cx, cy), up=0.95, bend=1.35, mat=M["ivory"]))
    return out


def obsid_ext(M, level, state, body_objs):
    for o in body_objs:
        if o.name.startswith(("body", "lip")):
            o.data.materials.clear()
            o.data.materials.append(M["obsidian"])
    out = []
    mat = M["hot2"] if level >= 5 else M["hot"]
    r = random.Random(5)
    for f in range(4):
        (nx, ny), _ = FACES[f]
        for k in range(5 if level >= 5 else 3):
            u0, z0 = r.uniform(-1.0, 1.0), r.uniform(0.3, 2.0)
            u1, z1 = u0 + r.uniform(-0.5, 0.5), z0 + r.uniform(-0.8, 0.8)
            a, b = on_face(f, u0, z0, -0.095), on_face(f, u1, z1, -0.095)
            out.append(crack(f"crk{f}{k}", a, b, 0.05, 0.07, mat, seed=f * 10 + k, normal=(nx, ny, 0)))
    if level >= 5:
        for i, (x, y, hh, tl, rz) in enumerate(((-0.4, 0.4, 1.3, 12, 20), (0.45, -0.35, 1.05, -16, 70), (0.1, 0.75, 0.95, 18, -40),
                                                (-0.75, -0.3, 0.85, -10, 10), (0.6, 0.55, 0.8, 14, 50), (0.0, -0.8, 0.75, -20, 0))):
            out.append(cyl(f"shard{i}", 0.38, hh * 1.35, (x, y, H3 - 0.5), M["obsidian"], rot=(tl, tl * 0.5, rz), verts=5, r2=0.0, bevel=0.0))
    return out


def l45(kind, level):
    def make(M, state):
        xmats(M)
        base = spiked(M, state)          # already grown
        if kind == "C" and level >= 5:
            for o in list(base):
                if o.name.startswith("spike"):
                    bpy.data.objects.remove(o, do_unlink=True)
            base = alive(base)
        extra = {"A": forge, "B": bone}.get(kind)
        parts = grow(extra(M, level, state) if extra else obsid_ext(M, level, state, base))
        if state == "destroyed":
            for o in parts:
                settle(o, base)                  # the bits lie on the stub, not inside it
        return base + parts
    return make


LOOKS["inferno4"] = l45("A", 4)          # the finals: direction A
LOOKS["inferno5"] = l45("A", 5)
for _k in "ABC":
    for _lv in (4, 5):
        LOOKS[f"inferno{_lv}{_k}"] = l45(_k, _lv)
