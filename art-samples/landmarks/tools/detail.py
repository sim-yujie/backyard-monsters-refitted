"""detail.py : the hand-modelled parts of the landmarks (round 2), built in Blender by landmark3d.py when a model's
opts carry `detail` (models.py). OSM gives each landmark's footprint, its parts' places and heights; the parts OSM
does not map (arcades, columns, roofs with gables, onion domes, lotus towers, balustrades) are modelled here from the
real buildings' proportions.

Everything is in metres in the model's frame (after models.py's turn), x east, y north, z up; `Geo` collects the
faces per material and makes one object per material (or per `group`, for materials whose pattern is centred on the
object, the domes' stripes), each vertex through landmark3d's fit (xf: metres -> world units, the lean's shear, vex).
"""
import math
from collections import defaultdict

import bmesh
import bpy

TAU = 2 * math.pi


class Geo:
    def __init__(self, G, xf, rot=0.0, ox=0.0, oy=0.0):
        self.G, self.xf = G, xf
        self.c, self.s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        self.ox, self.oy = ox, oy
        self.buf = defaultdict(lambda: ([], []))

    def P(self, x, y, z):
        x, y = x + self.ox, y + self.oy
        return self.xf(x * self.c - y * self.s, x * self.s + y * self.c, z)

    def add(self, key, verts, faces):
        vs, fs = self.buf[key]
        o = len(vs)
        vs.extend(verts)
        fs.extend([[i + o for i in f] for f in faces])

    # ------------------------------------------------------------------------------------------- primitives
    def lathe(self, key, prof, cx, cy, n=32, a0=0.0, sx=1.0, sy=1.0, wave=0.0, cap=(True, True)):
        """A solid of revolution: prof = [(r, z)] from the bottom up; wave ribs the surface (n/2 ribs)."""
        verts, faces = [], []
        for r, z in prof:
            for i in range(n):
                a = a0 + TAU * i / n
                rr = r * (1 + (wave if i % 2 else -wave) if r > 0.05 else 1)
                verts.append((cx + rr * math.cos(a) * sx, cy + rr * math.sin(a) * sy, z))
        m = len(prof)
        for j in range(m - 1):
            for i in range(n):
                k = (i + 1) % n
                faces.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
        if cap[0]:
            faces.append(list(range(n))[::-1])
        if cap[1]:
            faces.append([(m - 1) * n + i for i in range(n)])
        self.add(key, verts, faces)

    def cyl(self, key, cx, cy, r, z0, z1, n=12, r1=None):
        self.lathe(key, [(r, z0), (r if r1 is None else r1, z1)], cx, cy, n)

    def box(self, key, cx, cy, z0, sx, sy, sz, rot=0.0, top=1.0, topy=None, lift=0.0):
        """A box (sx along its own x, turned rot degrees); top scales its top face (a battered wall, a frustum);
        lift raises the top face's corners (the upturned eaves)."""
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        verts = []
        for k, z in ((1.0, z0), (top, z0 + sz)):
            ky = k if topy is None or z == z0 else topy
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                x, y = u * sx / 2 * k, v * sy / 2 * ky
                verts.append((cx + x * c - y * s, cy + x * s + y * c, z + (lift if z != z0 else 0.0)))
        faces = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
        self.add(key, verts, faces)

    def prism(self, key, ring, z0, z1):
        n = len(ring)
        verts = [(x, y, z0) for x, y in ring] + [(x, y, z1) for x, y in ring]
        faces = [list(range(n))[::-1], list(range(n, 2 * n))]
        faces += [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
        self.add(key, verts, faces)

    def quad(self, key, pts):
        self.add(key, list(pts), [list(range(len(pts)))])

    # ------------------------------------------------------------------------------------------- composites
    def arch_band(self, key, mapper, u0, u1, nb, z_sp, z_top, open_frac=0.62, nseg=8, ends=False):
        """A wall band from z_sp to z_top pierced by nb round arches (springing at z_sp), along u in metres.
        mapper(u, d, z) -> (x, y, z), d = 0 on the outer face, 1 on the inner."""
        for b in range(nb):
            ua, ub = u0 + (u1 - u0) * b / nb, u0 + (u1 - u0) * (b + 1) / nb
            uc, bw = (ua + ub) / 2, ub - ua
            rw = min(bw * open_frac / 2, (z_top - z_sp) * 0.92)
            pc = math.atan2(z_top - z_sp, bw / 2)
            phis = sorted(set([math.pi * k / nseg for k in range(nseg + 1)] + [pc, math.pi - pc]))
            arc = [(uc - rw * math.cos(p), z_sp + rw * math.sin(p)) for p in phis]
            frame = []
            for p in phis:
                dx, dz = -math.cos(p), math.sin(p)
                tx = (bw / 2) / abs(dx) if abs(dx) > 1e-6 else 1e9
                tz = (z_top - z_sp) / dz if dz > 1e-6 else 1e9
                t = min(tx, tz)
                frame.append((uc + dx * t, z_sp + dz * t))
            frame[0], frame[-1] = (ua, z_sp), (ub, z_sp)
            m = len(phis)
            verts = []
            for d in (0, 1):
                verts += [mapper(u, d, z) for u, z in arc] + [mapper(u, d, z) for u, z in frame]
            A0, F0, A1, F1 = 0, m, 2 * m, 3 * m
            faces = []
            for k in range(m - 1):
                faces.append([A0 + k, F0 + k, F0 + k + 1, A0 + k + 1])          # outer face
                faces.append([A1 + k, A1 + k + 1, F1 + k + 1, F1 + k])          # inner face
                faces.append([A0 + k, A0 + k + 1, A1 + k + 1, A1 + k])          # the arch's soffit
                fa, fb = frame[k], frame[k + 1]
                if abs(fa[1] - z_top) < 1e-6 and abs(fb[1] - z_top) < 1e-6:
                    faces.append([F0 + k, F1 + k, F1 + k + 1, F0 + k + 1])      # top
            faces.append([A0, A1, F1, F0])                                       # the piers' tops
            faces.append([A0 + m - 1, F0 + m - 1, F1 + m - 1, A1 + m - 1])
            if ends and b in (0, nb - 1):
                k = 0 if b == 0 else m - 1
                faces.append([F0 + k, F1 + k] + ([F1 + 1, F0 + 1] if False else []))
            self.add(key, verts, faces)

    def ring_mapper(self, cx, cy, ro, ri, a0=0.0):
        def f(u, d, z):
            a = a0 + u / ro
            r = ro - d * (ro - ri)
            return (cx + r * math.cos(a), cy + r * math.sin(a), z)
        return f

    def line_mapper(self, x0, y0, ang, thick):
        c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))

        def f(u, d, z):                     # outward normal is (s, -c): to the right of the direction
            return (x0 + c * u - s * (-thick * (0.5 - d)) * -1, y0 + s * u + c * (-thick * (0.5 - d)) * -1, z)
        return f

    def balustrade(self, key, cx, cy, r, z, h=1.1, step=2.0, post=0.32, gaps=(), n_ring=64):
        """Posts round a circle (radius r) with a top and a bottom rail; gaps = [(angle_deg, half_width_m)]."""
        def gap(a):
            for g, hw in gaps:
                d = (math.degrees(a) - g + 180) % 360 - 180
                if abs(math.radians(d)) * r < hw:
                    return True
            return False
        npost = max(8, int(TAU * r / step))
        for i in range(npost):
            a = TAU * i / npost
            if gap(a):
                continue
            self.box(key, cx + r * math.cos(a), cy + r * math.sin(a), z, post, post, h, rot=math.degrees(a))
            self.box(key, cx + r * math.cos(a), cy + r * math.sin(a), z + h, post * 1.3, post * 1.3, 0.22,
                     rot=math.degrees(a))
        for zz, th in ((z + h * 0.72, 0.2), (z + 0.05, 0.22)):
            for i in range(n_ring):
                a, b = TAU * i / n_ring, TAU * (i + 1) / n_ring
                if gap((a + b) / 2):
                    continue
                self.rail(key, cx, cy, r, a, b, zz, th)

    def rail(self, key, cx, cy, r, a, b, z, th, w=0.18):
        pts = []
        for rr in (r - w, r + w):
            for aa in (a, b):
                pts.append((cx + rr * math.cos(aa), cy + rr * math.sin(aa)))
        v = [(x, y, zz) for zz in (z, z + th) for x, y in (pts[0], pts[1], pts[3], pts[2])]
        f = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
        self.add(key, v, f)

    def hip_frustum(self, key, cx, cy, z0, w0, d0, z1, w1, d1, rot=0.0, lift=0.0, thick=0.35, under=None):
        """A skirt roof: the eave rectangle (w0 x d0) at z0 sloping in and up to (w1 x d1) at z1; the corners lifted
        (upturned eaves); a fascia of `thick` under the eave edge (material `under`, else the roof's)."""
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        R = lambda x, y: (cx + x * c - y * s, cy + x * s + y * c)
        corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
        lo = [R(u * w0 / 2, v * d0 / 2) + (z0 + lift,) for u, v in corners]
        mid = []
        for u, v in corners:          # mid-edge points of the eave, unlifted: the eave sags between its corners
            pass
        hi = [R(u * w1 / 2, v * d1 / 2) + (z1,) for u, v in corners]
        verts, faces = [], []
        # each side: eave corner a, eave middle m (not lifted), eave corner b; up to the wall corners
        for i in range(4):
            j = (i + 1) % 4
            a, b = lo[i], lo[j]
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0)
            o = len(verts)
            verts += [a, m, b, hi[j], hi[i], ((hi[i][0] + hi[j][0]) / 2, (hi[i][1] + hi[j][1]) / 2, z1)]
            faces += [[o, o + 1, o + 5, o + 4], [o + 1, o + 2, o + 3, o + 5]]
        self.add(key, verts, faces)
        uk = under or key
        verts, faces = [], []
        for i in range(4):
            j = (i + 1) % 4
            a, b = lo[i], lo[j]
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0)
            o = len(verts)
            verts += [a, m, b, (b[0], b[1], b[2] - thick), (m[0], m[1], m[2] - thick), (a[0], a[1], a[2] - thick)]
            faces += [[o, o + 5, o + 4, o + 1], [o + 1, o + 4, o + 3, o + 2]]
        self.add(uk, verts, faces)
        # the soffit: from the fascia's foot in to the wall (w1 x d1 at z0 - thick)
        verts, faces = [], []
        for i in range(4):
            j = (i + 1) % 4
            a, b = lo[i], lo[j]
            o = len(verts)
            wa = R(corners[i][0] * w1 / 2, corners[i][1] * d1 / 2) + (z0 - thick * 0.5,)
            wb = R(corners[j][0] * w1 / 2, corners[j][1] * d1 / 2) + (z0 - thick * 0.5,)
            verts += [(a[0], a[1], a[2] - thick), (b[0], b[1], b[2] - thick), wb, wa]
            faces.append([o, o + 1, o + 2, o + 3])
        self.add(uk, verts, faces)

    def gable_roof(self, key, wall, cx, cy, z0, w, d, h, rot=0.0, over=0.0, lift=0.0):
        """A gable roof: ridge along the local x (length w), slopes down to the long eaves (width d), the two
        triangular gable ends in `wall` (white plaster); over = how far the slopes overhang the gables."""
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        R = lambda x, y, z: (cx + x * c - y * s, cy + x * s + y * c, z)
        L = w / 2 + over
        v = [R(-L, -d / 2, z0 + lift), R(L, -d / 2, z0 + lift), R(L, 0, z0 + h), R(-L, 0, z0 + h),
             R(-L, d / 2, z0 + lift), R(L, d / 2, z0 + lift)]
        self.add(key, v, [[0, 1, 2, 3], [3, 2, 5, 4]])
        tk = 0.3
        v2 = [R(-L, -d / 2, z0 + lift - tk), R(L, -d / 2, z0 + lift - tk), R(L, 0, z0 + h - tk), R(-L, 0, z0 + h - tk),
              R(-L, d / 2, z0 + lift - tk), R(L, d / 2, z0 + lift - tk)]
        self.add(key, v2, [[3, 2, 1, 0], [4, 5, 2, 3]])
        for x in (-L, L):
            self.add(key, [R(x, -d / 2, z0 + lift), R(x, -d / 2, z0 + lift - tk), R(x, 0, z0 + h - tk),
                           R(x, 0, z0 + h)], [[0, 1, 2, 3]])
            self.add(key, [R(x, d / 2, z0 + lift), R(x, 0, z0 + h), R(x, 0, z0 + h - tk), R(x, d / 2, z0 + lift - tk)],
                     [[0, 1, 2, 3]])
        for x in (-w / 2, w / 2):
            self.add(wall, [R(x, -d / 2 + 0.25, z0), R(x, d / 2 - 0.25, z0), R(x, 0, z0 + h - 0.35)], [[0, 1, 2]])

    # ------------------------------------------------------------------------------------------- output
    def flush(self):
        objs = []
        G = self.G
        for key, (vs, fs) in self.buf.items():
            if not fs:
                continue
            name = key[0] if isinstance(key, tuple) else key
            smooth = isinstance(key, tuple) and len(key) > 2 and key[2]
            me = bpy.data.meshes.new(f"d-{name}")
            me.from_pydata([tuple(self.P(*v)) for v in vs], [], fs)
            me.validate(clean_customdata=False)
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(me)
            bm.free()
            for p in me.polygons:
                p.use_smooth = bool(smooth)
            ob = bpy.data.objects.new(f"d-{name}", me)
            ob.data.materials.append(mat(G, name))
            G.link(ob)
            if smooth:
                ob.modifiers.new("ws", "WEIGHTED_NORMAL")
            objs.append(ob)
        return objs


# ----------------------------------------------------------------------------------------------- materials
def mat(G, key):
    """Round 2's own materials, else landmark3d's palette."""
    P, C, B, F = G.painted, G.courses, G.bands, G.flat
    E = {
        "pisa_marble": lambda: C("pisa_marble", (234, 226, 206), (208, 198, 176), rows=9.0, wear=(246, 241, 228),
                                 top=(248, 244, 232), dirt=0.2, high=9.0, streaks=0.3),
        "pisa_col": lambda: P("pisa_col", (242, 238, 226), wear=(250, 248, 242), top=(252, 250, 244), dirt=0.12,
                              high=9.0, bump=0.03),
        "pisa_core": lambda: C("pisa_core", (222, 214, 196), (196, 188, 170), rows=9.0, wear=(232, 226, 212),
                               dirt=0.25, high=9.0),
        "bronze": lambda: P("bronze", (120, 92, 52), rough=0.45, wear=(150, 120, 70), spec=0.6, dirt=0.1, bump=0.0),
        "dark": lambda: F("dark", (40, 36, 34), rough=0.9),
        "th_marble": lambda: C("th_marble", (232, 230, 224), (200, 198, 192), rows=4.0, wear=(244, 244, 240),
                               top=(246, 246, 242), dirt=0.2, high=4.0),
        "th_rail": lambda: P("th_rail", (244, 243, 238), wear=(252, 252, 250), top=(252, 252, 250), dirt=0.12,
                             high=6.0, bump=0.02),
        "th_red": lambda: P("th_red", (168, 34, 28), rough=0.5, wear=(190, 50, 40), wear_k=0.4, dirt=0.15, high=8.0,
                            bump=0.02),
        "th_lattice": lambda: lattice(G, "th_lattice", (156, 28, 24), (196, 120, 50)),
        "th_blue": lambda: P("th_blue", (22, 42, 112), rough=0.4, wear=(36, 66, 146), wear_k=0.5, spec=0.45,
                             top=(40, 72, 150), dirt=0.08, high=12.0, bump=0.04),
        "th_bracket": lambda: B("th_bracket", (34, 128, 120), (214, 172, 60), 0.0, spiral=14.0),
        "th_bracket2": lambda: B("th_bracket2", (40, 86, 160), (30, 140, 110), 0.0, spiral=10.0),
        "pm": lambda: C("pm", (216, 194, 154), (172, 150, 116), rows=6.5, wear=(236, 222, 192), top=(238, 226, 200),
                        dirt=0.35, high=3.0, streaks=0.7),
        "pm_col": lambda: C("pm_col", (222, 200, 160), (180, 158, 124), rows=5.0, wear=(238, 226, 198),
                            top=(240, 228, 204), dirt=0.35, high=3.0, streaks=0.65),
        "pm_dark": lambda: P("pm_dark", (204, 184, 150), wear=(222, 206, 176), dirt=0.3, high=3.0, streaks=0.4),
        "pm_tri": lambda: P("pm_tri", (178, 160, 130), wear=(200, 184, 154), dirt=0.2, high=3.0),
        "pm_fig": lambda: P("pm_fig", (214, 198, 168), wear=(232, 220, 196), dirt=0.25, high=3.0, bump=0.3),
        "hm_stone": lambda: C("hm_stone", (156, 148, 132), (98, 92, 82), rows=7.0, wear=(186, 178, 160),
                              top=(176, 170, 156), dirt=0.35, high=3.0, streaks=0.45),
        "hm_roof": lambda: C("hm_roof", (84, 90, 100), (186, 188, 190), rows=10.0, wear=(104, 110, 120),
                             top=(100, 106, 116), dirt=0.05, high=8.0),
        "hm_win": lambda: F("hm_win", (46, 44, 44), rough=0.8),
        "hm_shachi": lambda: P("hm_shachi", (70, 72, 78), rough=0.4, wear=(150, 140, 100), dirt=0.0, bump=0.0),
        "ak_stone": lambda: C("ak_stone", (138, 128, 108), (100, 92, 76), rows=5.0, wear=(168, 158, 136),
                              top=(160, 152, 132), dirt=0.35, high=4.0, streaks=0.6),
        "gold": lambda: P("gold", (232, 176, 40), rough=0.28, wear=(255, 214, 90), spec=0.85, dirt=0.05, bump=0.0,
                          high=12.0),
    }
    if key in E:
        return E[key]()
    if key in DOME_PAINT:
        a, b, kind, freq, sp = DOME_PAINT[key]
        return pattern(G, key, a, b, kind, freq, sp)
    return G.palette(key)


def lattice(G, name, red, gold):
    """Red lacquered doors with a gold-brown lattice: a checker of thin lines on object coordinates."""
    if name in G.MATS:
        return G.MATS[name]
    t = G.NT(name)
    v = t.coords()
    ck = t.n("ShaderNodeTexBrick")
    t.link(v, ck.inputs["Vector"])
    ck.inputs["Scale"].default_value = 40.0
    ck.inputs["Mortar Size"].default_value = 0.08
    ck.inputs["Color1"].default_value = G.srgb(*red)
    ck.inputs["Color2"].default_value = G.srgb(*[int(c * 0.85) for c in red])
    ck.inputs["Mortar"].default_value = G.srgb(*gold)
    out = t.grime(ck.outputs["Color"], G.GROUND, 8.0, 0.2, 0.6)
    t.set(**{"Base Color": out, "rough": 0.55, "spec": 0.3})
    G.MATS[name] = t.m
    return t.m


# ----------------------------------------------------------------------------------------------- the landmarks
def pisa(g, opts):
    """The Leaning Tower (Pisa, 1173-1372): R 7.74 m at the base, 56 m tall. The ground storey a blind arcade on
    15 half columns; six galleries, each an open arcade (here 20 bays, fewer than the real 30 so they read at game
    size) on columns before the recessed core wall; the bell chamber on top, narrower, with its own arches and
    bells. Cream-white marble throughout. The lean is landmark3d's shear (opts.shear)."""
    cx, cy = 0.0, 0.0
    M, Mc, Mk = "pisa_marble", ("pisa_col", 0, True), "pisa_core"
    g.lathe(M, [(9.0, 0.0), (9.0, 0.35), (8.55, 0.35), (8.55, 0.7), (0.01, 0.7)], cx, cy, 48)
    # ground storey: core, 15 half columns, blind arches, the cornice
    g.cyl(M, cx, cy, 7.35, 0.7, 11.6, 48)
    nb = 15
    for i in range(nb):
        a = TAU * i / nb
        x, y = cx + 7.5 * math.cos(a), cy + 7.5 * math.sin(a)
        g.cyl(Mc, x, y, 0.42, 0.7, 8.4, 10)
        g.box(Mc, x, y, 8.4, 1.0, 1.0, 0.35, rot=math.degrees(a))
    g.arch_band(M, g.ring_mapper(cx, cy, 7.85, 7.3), 0, TAU * 7.85, nb, 8.75, 11.0, open_frac=0.7)
    g.lathe(M, [(7.3, 11.0), (8.25, 11.05), (8.3, 11.45), (8.05, 11.65), (7.3, 11.65)], cx, cy, 48)
    # six galleries
    z, H = 11.65, 6.1
    nb = 20
    for k in range(6):
        g.cyl(Mk, cx, cy, 6.35, z + 0.03, z + H - 0.06, 40)
        for i in range(nb):
            a = TAU * (i + 0.5 * (k % 2)) / nb
            x, y = cx + 7.55 * math.cos(a), cy + 7.55 * math.sin(a)
            g.cyl(Mc, x, y, 0.27, z, z + 3.8, 8)
            g.box(Mc, x, y, z + 3.8, 0.75, 0.75, 0.25, rot=math.degrees(a))
        a0 = TAU * (0.5 * (k % 2) - 0.0) / nb
        g.arch_band(M, g.ring_mapper(cx, cy, 7.95, 7.2, a0=a0), 0, TAU * 7.95, nb, z + 4.05, z + 5.55, open_frac=0.8)
        g.lathe(M, [(6.35, z + 5.55), (8.2, z + 5.55), (8.3, z + 5.9), (8.1, z + H), (6.35, z + H)], cx, cy, 48)
        z += H
    # the bell chamber: narrower core, 12 arches on columns, bells inside, cornice and parapet
    zb = z
    g.cyl(Mk, cx, cy, 3.7, zb + 0.04, zb + 5.95, 24)
    nb = 12
    for i in range(nb):
        a = TAU * i / nb
        x, y = cx + 4.95 * math.cos(a), cy + 4.95 * math.sin(a)
        g.cyl(Mc, x, y, 0.3, zb, zb + 3.8, 8)
    g.arch_band(M, g.ring_mapper(cx, cy, 5.3, 4.6), 0, TAU * 5.3, nb, zb + 3.8, zb + 5.6, open_frac=0.78)
    for i in range(0, nb, 2):
        a = TAU * (i + 0.5) / nb
        x, y = cx + 4.1 * math.cos(a), cy + 4.1 * math.sin(a)
        g.lathe(("bronze", 0, True), [(0.05, zb + 1.6), (0.9, zb + 1.7), (0.75, zb + 2.3), (0.55, zb + 3.1),
                                       (0.2, zb + 3.4), (0.01, zb + 3.45)], x, y, 12)
    g.lathe(M, [(3.7, zb + 5.6), (5.6, zb + 5.6), (5.7, zb + 6.1), (3.7, zb + 6.1)], cx, cy, 36)
    g.lathe(M, [(5.5, zb + 6.1), (5.6, zb + 6.1), (5.6, zb + 6.9), (5.3, zb + 6.9), (5.3, zb + 6.4),
                (3.0, zb + 6.4)], cx, cy, 36, cap=(False, True))


def templeheaven(g, opts):
    """The Hall of Prayer for Good Harvests (Temple of Heaven, Beijing; 1420, rebuilt 1889-96): OSM's round hall
    (R ~14.3 m, 38 m tall) on its three white marble terraces with carved balustrades and stairs on four sides; red
    columns and lattice doors, painted bracket bands under three blue glazed round roofs, the gilded finial."""
    cx, cy = 0.0, 0.0
    R = float(opts.get("hall_r", 14.3))
    tiers = ((2.25, 0.0), (1.9, 2.0), (1.55, 4.0))
    stairs = (0, 90, 180, 270)
    for k, (f, z0) in enumerate(tiers):
        r = R * f
        g.lathe("th_marble", [(r, z0), (r, z0 + 1.55), (r + 0.35, z0 + 1.6), (r + 0.35, z0 + 2.0), (0.01, z0 + 2.0)],
                cx, cy, 96)
        g.balustrade("th_rail", cx, cy, r + 0.05, z0 + 2.0, h=1.0, step=1.9, post=0.36,
                     gaps=[(a, 4.2) for a in stairs])
        r_in = R * tiers[k + 1][0] if k < 2 else R * 1.12
        for a in stairs:                        # the stairs: steps from this tier's top down to the one below
            ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
            nst = 7
            for j in range(nst):
                d = r + 0.3 + (j + 1) * 0.55
                g.box("th_marble", cx + ca * (d - 0.55 * (j + 1) / 2 - 0.2), cy + sa * (d - 0.55 * (j + 1) / 2 - 0.2),
                      z0, 0.55 * (j + 1) + 0.4, 7.6, 2.0 * (nst - j) / nst, rot=a)
            for side in (-1, 1):                # the stair's side walls (cheeks)
                px, py = -sa * side * 4.0, ca * side * 4.0
                g.box("th_rail", cx + ca * (r + 2.2) + px, cy + sa * (r + 2.2) + py, z0, 4.6, 0.45, 1.2, rot=a,
                      top=1.0)
    zt = 6.0
    g.lathe("th_marble", [(R * 1.18, zt), (R * 1.18, zt + 0.7), (0.01, zt + 0.7)], cx, cy, 64)
    z = zt + 0.7
    # first storey: 12 red columns outside, lattice doors behind, the beam band
    g.cyl("th_lattice", cx, cy, R * 0.92, z, z + 6.2, 48)
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        g.cyl(("th_red", 0, True), cx + R * 0.99 * math.cos(a), cy + R * 0.99 * math.sin(a), 0.55, z, z + 6.4, 10)
    g.lathe("th_bracket", [(R * 1.03, z + 6.0), (R * 1.1, z + 7.6), (0.01, z + 7.6)], cx, cy, 64)
    z += 7.6

    def roof(re, z0, rt, h, n=96):
        prof = [(rt, z0 - 0.9), (re * 0.97, z0 - 0.55), (re + 0.25, z0 - 0.05)]
        for j in range(1, 9):
            t = j / 8
            prof.append((re - (re - rt) * t, z0 + 0.25 + h * t ** 1.7))
        g.lathe(("th_blue", int(z0), True), prof, cx, cy, n, wave=0.012, cap=(False, False))
        g.lathe(("th_bracket2", int(z0), False), [(rt, z0 - 1.6), (rt, z0 - 0.9), (re * 0.97, z0 - 0.55)], cx, cy, n,
                cap=(False, False))
        g.lathe("gold", [(rt + 0.05, z0 + 0.15 + h), (rt + 0.3, z0 + 0.25 + h), (rt + 0.3, z0 + 0.55 + h),
                         (rt + 0.05, z0 + 0.6 + h)], cx, cy, 48, cap=(False, False))

    roof(R * 1.32, z, R * 0.78, 3.6)
    z += 3.6 + 0.4
    g.cyl("th_red", cx, cy, R * 0.78, z - 0.6, z + 1.4, 48)
    g.lathe("th_lattice", [(R * 0.79, z + 1.4), (R * 0.79, z + 2.9)], cx, cy, 48, cap=(False, False))
    g.lathe("th_bracket", [(R * 0.8, z + 2.9), (R * 0.86, z + 4.4), (0.01, z + 4.4)], cx, cy, 48)
    z += 4.4
    roof(R * 1.05, z, R * 0.54, 3.4)
    z += 3.4 + 0.4
    g.cyl("th_red", cx, cy, R * 0.54, z - 0.6, z + 1.2, 40)
    g.lathe("th_lattice", [(R * 0.55, z + 1.2), (R * 0.55, z + 2.6)], cx, cy, 40, cap=(False, False))
    g.lathe("th_bracket", [(R * 0.56, z + 2.6), (R * 0.62, z + 4.0), (0.01, z + 4.0)], cx, cy, 40)
    z += 4.0
    # the top roof: a steep cone to the finial
    prof = [(R * 0.4, z - 0.9), (R * 0.75, z - 0.55), (R * 0.79, z - 0.05)]
    for j in range(1, 11):
        t = j / 10
        prof.append((R * 0.76 * (1 - t) + 0.5 * t, z + 0.25 + 6.6 * t ** 1.35))
    g.lathe(("th_blue", 99, True), prof, cx, cy, 72, wave=0.012, cap=(False, True))
    g.lathe(("th_bracket2", 99, False), [(R * 0.4, z - 1.4), (R * 0.4, z - 0.9), (R * 0.75, z - 0.55)], cx, cy, 72,
            cap=(False, False))
    zt = z + 6.6
    g.lathe(("gold", 1, True), [(0.9, zt - 0.4), (1.0, zt + 0.2), (0.6, zt + 0.6), (1.35, zt + 1.4), (1.5, zt + 2.0),
                                (1.3, zt + 2.6), (0.5, zt + 3.0), (0.25, zt + 3.6), (0.01, zt + 4.6)], cx, cy, 24)


def parthenon(g, opts):
    """The Parthenon (Athens, 447-432 BC) as it stands: stylobate 69.5 x 30.9 m on three steps, 8 x 17 fluted Doric
    columns (10.4 m, entasis, echinus and abacus), the architrave, the triglyph frieze and cornice all round, both
    pediments (apex 19.96 m, OSM) with a few figures left, no roof; inside the ruined cella walls and the west porch
    (opisthodomos) still standing; fallen drums and blocks on the rock. Warm weathered marble."""
    L, W = 69.5, 30.9
    M, D = "pm", "pm_dark"
    for k in range(3):
        e = (2 - k) * 0.75
        g.box(M, 0, 0, 0.5 * k, L + 2 * e + 0.3, W + 2 * e + 0.3, 0.5)
    z0 = 1.5
    inset = 1.25
    xs = [-L / 2 + inset + (L - 2 * inset) * i / 16 for i in range(17)]
    ys = [-W / 2 + inset + (W - 2 * inset) * i / 7 for i in range(8)]
    cols = {(x, ys[0]) for x in xs} | {(x, ys[-1]) for x in xs} | {(xs[0], y) for y in ys} | {(xs[-1], y) for y in ys}
    gone = set()
    for i in (6, 7, 8):                 # the gap in the north colonnade (1687), its entablature gone above
        gone.add((xs[i], ys[-1]))

    def column(x, y, ztop=None):
        top = z0 + 10.4
        prof = [(0.96, z0), (0.97, z0 + 3.0), (0.9, z0 + 7.0), (0.8, top - 0.6)]
        if ztop is not None:
            prof = [(r, min(z, ztop)) for r, z in prof if z <= ztop] + [(0.9, ztop)]
            g.lathe(("pm_col", 0, True), prof, x, y, 32, wave=0.04)
            return
        g.lathe(("pm_col", 0, True), prof, x, y, 32, wave=0.04)
        g.lathe(("pm_col", 0, True), [(0.8, top - 0.6), (1.05, top - 0.3), (1.22, top - 0.05)], x, y, 24,
                cap=(False, True))
        g.box(M, x, y, top - 0.05, 2.5, 2.5, 0.45)

    for (x, y) in sorted(cols):
        if (x, y) in gone:
            if x == xs[7]:
                column(x, y, ztop=z0 + 3.2)
            continue
        column(x, y)
    za = z0 + 10.4 + 0.4
    # entablature: architrave, frieze with triglyphs, cornice; along each side, broken where the columns are gone
    def run(axis, fixed, a, b):
        L2 = b - a
        c = (a + b) / 2
        if axis == "x":
            g.box(M, c, fixed, za, L2, 2.0, 1.4)
            g.box(D, c, fixed, za + 1.4, L2, 1.75, 1.35)
            g.box(M, c, fixed, za + 2.75, L2 + 0.6, 2.7, 0.7)
        else:
            g.box(M, fixed, c, za, 2.0, L2, 1.4)
            g.box(D, fixed, c, za + 1.4, 1.75, L2, 1.35)
            g.box(M, fixed, c, za + 2.75, 2.7, L2 + 0.6, 0.7)
    gx0, gx1 = xs[5] + 2.1, xs[9] - 2.1
    run("x", ys[0], xs[0] - 1.25, xs[-1] + 1.25)
    run("x", ys[-1], xs[0] - 1.25, gx0)
    run("x", ys[-1], gx1, xs[-1] + 1.25)
    run("y", xs[0], ys[0] + 1.0, ys[-1] - 1.0)
    run("y", xs[-1], ys[0] + 1.0, ys[-1] - 1.0)
    # triglyphs: over each column and between, on the outer faces (all four sides)
    tri = "pm_tri"
    for i in range(33):
        x = xs[0] + (xs[-1] - xs[0]) * i / 32
        g.box(tri, x, ys[0] - 0.9, za + 1.4, 0.8, 0.22, 1.35)
        if not (gx0 < x < gx1):
            g.box(tri, x, ys[-1] + 0.9, za + 1.4, 0.8, 0.22, 1.35)
    for i in range(15):
        y = ys[0] + (ys[-1] - ys[0]) * i / 14
        for x in (xs[0] - 0.9, xs[-1] + 0.9):
            g.box(tri, x, y, za + 1.4, 0.22, 0.8, 1.35)
    # the pediments at both ends: tympanum set back, raking cornices
    zp = za + 3.45
    hp = 19.96 - zp
    for sx in (-1, 1):
        xe = sx * (L / 2 - inset)
        for x0, x1, k in ((xe - 0.9, xe + 0.6 * sx, 0.96),):
            tri_pts = [(-W / 2 * k + 0.6, 0.0), (W / 2 * k - 0.6, 0.0), (0.0, hp * 0.92)]
            v = [(xe - sx * 0.9, y, zp + z) for y, z in tri_pts] + [(xe + sx * 0.5, y, zp + z) for y, z in tri_pts]
            g.add(M, v, [[0, 1, 2], [5, 4, 3], [0, 3, 4, 1], [1, 4, 5, 2], [2, 5, 3, 0]])
        for side in (-1, 1):            # the raking cornice: a sloped beam along each rake
            yA, yB = side * (W / 2 + 0.3), 0.0
            zA, zB = zp - 0.1, zp + hp
            v = []
            for xx in (xe - sx * 1.0, xe + sx * 1.35):
                for (yy, zz) in ((yA, zA), (yB, zB)):
                    v += [(xx, yy, zz), (xx, yy, zz + 0.75)]
            # v: 0..3 back (A lo, A hi, B lo, B hi), 4..7 front
            g.add(M, v, [[0, 2, 3, 1], [4, 5, 7, 6], [1, 3, 7, 5], [0, 4, 6, 2], [0, 1, 5, 4], [2, 6, 7, 3]])
        for j, (yy, hh) in enumerate(((-9.0, 1.8), (-5.5, 2.4), (-2.0, 3.0), (4.0, 2.6), (8.0, 1.6))):
            if sx > 0 and j in (1, 3):
                continue
            g.box("pm_fig", xe + sx * 0.3, yy, zp + 0.05, 0.9, 1.5, hh, top=0.7)
    # the cella's ruined walls and the west porch
    cxw, cyw = 29.0, 9.6
    walls = [((-cxw, -cyw), (cxw, -cyw), (2.4, 4.0, 1.6, 3.2, 1.0, 2.2)), ((-cxw, cyw), (cxw, cyw), (3.4, 1.4, 2.6, 1.2, 3.0, 1.8)),
             ((-cxw + 6, -cyw), (-cxw + 6, cyw), (9.5, 9.5, 9.5)), ((cxw - 6, -cyw), (cxw - 6, cyw), (1.2, 2.0, 0.8))]
    for (x0, y0), (x1, y1), hs in walls:
        n = len(hs)
        for k, h in enumerate(hs):
            a, b = k / n, (k + 1) / n
            xa, ya, xb, yb = x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b
            ln = math.hypot(xb - xa, yb - ya)
            g.box(M, (xa + xb) / 2, (ya + yb) / 2, z0, ln * 0.94, 1.3, h,
                  rot=math.degrees(math.atan2(yb - ya, xb - xa)))
    xw = -cxw + 1.0
    for y in [-cyw + 1.2 + (2 * cyw - 2.4) * i / 5 for i in range(6)]:
        column(xw - 2.5, y)
    g.box(M, xw - 2.5, 0, za, 2.0, 2 * cyw, 1.4)
    g.box(D, xw - 2.5, 0, za + 1.4, 1.7, 2 * cyw, 1.3)
    for y, h in ((-6.0, 6.0), (-2.0, 2.5), (3.0, 4.5), (6.5, 1.5)):
        column(cxw + 2.5, y, ztop=z0 + h)
    # fallen drums and blocks on the rock, in front
    rnd = __import__("random").Random(5)
    for k in range(9):
        x, y = rnd.uniform(-34, 34), rnd.choice((-1, 1)) * rnd.uniform(18.5, 21.5)
        if rnd.random() < 0.5:
            g.box(M, x, y, 0.0, 1.9, 1.9, 0.9, rot=rnd.uniform(0, 90))
        else:
            g.box(M, x, y, 0.0, rnd.uniform(1.6, 3.0), rnd.uniform(1.0, 1.5), rnd.uniform(0.6, 1.0), rot=rnd.uniform(0, 90))


def keep(g, cx, cy, zb, floors, front_gables=(), roof="hm_roof", wall="plaster", win="hm_win", top_gable=True):
    """A Japanese castle keep (tenshu): storeys of white plaster, each under an upturned grey skirt roof, the top one
    under a hip-and-gable (irimoya) roof with white gables and two shachihoko; front_gables = per storey, the
    triangular gables (chidori-hafu) on the front (-y) and side (+x) faces: [(face, offset, width), ...]."""
    z = zb
    for i, (w, d, h) in enumerate(floors):
        g.box(wall, cx, cy, z, w, d, h)
        nwx, nwy = max(2, int(w / 2.8)), max(2, int(d / 2.8))
        for face, nn, ln in (("y", nwx, w), ("x", nwy, d)):
            for k in range(nn):
                u = -ln / 2 + ln * (k + 0.5) / nn
                for sgn in (-1, 1):
                    if face == "y":
                        g.box(win, cx + u, cy + sgn * (d / 2 + 0.06), z + h * 0.42, 1.0, 0.16, h * 0.28)
                    else:
                        g.box(win, cx + sgn * (w / 2 + 0.06), cy + u, z + h * 0.42, 0.16, 1.0, h * 0.28)
        last = i == len(floors) - 1
        ze = z + h - 0.15
        ov = 3.4 if i == 0 else 3.0
        if not last:
            nw, nd = floors[i + 1][0], floors[i + 1][1]
            zn = z + h + 1.3
            g.hip_frustum(roof, cx, cy, ze, w + ov, d + ov, zn + 0.5, nw, nd, lift=0.7, thick=0.45, under=wall)
            for face, off, gw in (front_gables[i] if i < len(front_gables) else ()):
                depth = ov / 2 + (w - nw) / 2 + 0.6 if face == "y" else ov / 2 + (d - nd) / 2 + 0.6
                gh = gw * 0.48
                if face == "y":
                    g.gable_roof(roof, wall, cx + off, cy - d / 2 - ov / 2 + depth / 2 - 0.15, ze - 0.05, depth, gw, gh,
                                 rot=90, over=0.4, lift=0.0)
                else:
                    g.gable_roof(roof, wall, cx + w / 2 + ov / 2 - depth / 2 + 0.15, cy + off, ze - 0.05, depth, gw, gh,
                                 rot=0, over=0.4, lift=0.0)
            z = zn
        else:
            bw, bd = w * 0.78, d * 0.46
            g.hip_frustum(roof, cx, cy, ze, w + ov, d + ov, ze + 2.2, bw, bd, lift=0.8, thick=0.45, under=wall)
            if top_gable:
                g.gable_roof(roof, wall, cx, cy, ze + 2.2, bw, bd + 0.2, 2.6, over=0.5)
            g.box(roof, cx, cy, ze + 4.7, bw + 0.6, 0.5, 0.35)
            for sx in (-1, 1):
                g.box("hm_shachi", cx + sx * (bw / 2 + 0.1), cy, ze + 4.9, 0.45, 0.35, 1.3, top=0.6)


def himeji(g, opts):
    """Himeji Castle (1609): the main keep (OSM's castle outline, 46.4 m) on its battered stone base, five storeys
    of white plaster under upturned grey roofs with white-mortared tiles, triangular and stacked gables on the front
    faces, small dark windows; the three small keeps and their linking turrets (OSM's outline of the west keeps'
    ring) on their own lower base round a courtyard."""
    S, W, R = "hm_stone", "plaster", "hm_roof"
    # the small keeps' ring: its stone base (an L-shaped wing), corridors (watari-yagura), three small keeps
    ring = [(-37, -2), (-12, -2), (-12, 8), (-29, 8), (-29, 22), (-8, 22), (-8, 12), (2, 12), (2, 31), (-37, 31)]
    g.prism(S, ring, 0.0, 7.0)
    for (x, y, w, d) in ((-20.5, 3.0, 16, 6.5), (-33, 15, 6.5, 12), (-16.5, 26.5, 14, 6.5)):
        g.box(W, x, y, 7.0, w, d, 3.6)
        g.hip_frustum(R, x, y, 10.4, w + 2.4, d + 2.4, 12.9, w - 1.0, max(1.0, d - 5.0), lift=0.4, thick=0.35, under=W)
        nn = int(max(w, d) / 2.6)
        for k in range(nn):
            u = -max(w, d) / 2 + max(w, d) * (k + 0.5) / nn
            if w > d:
                g.box("hm_win", x + u, y - d / 2 - 0.06, 8.4, 0.9, 0.16, 1.0)
            else:
                g.box("hm_win", x + w / 2 + 0.06, y + u, 8.4, 0.16, 0.9, 1.0)
    for (x, y) in ((-33, 2.5), (-33, 27), (-3, 27)):
        keep(g, x, y, 7.0, [(9.5, 8.5, 3.8), (8.0, 7.0, 3.2), (6.4, 5.6, 3.0)],
             front_gables=[[("y", 0.0, 4.6)], [("x", 0.0, 3.6)]])
    # the main keep
    for (za, zb, ka, kb) in ((0.0, 5.2, 1.0, 0.925), (5.2, 9.2, 0.925, 0.88), (9.2, 11.5, 0.88, 0.865)):
        g.box(S, 0, 0, za, 27 * ka, 23 * ka, zb - za, top=kb / ka)
    keep(g, 0, 0, 11.5, [(22.5, 19.0, 5.2), (20.0, 16.6, 4.6), (17.4, 14.4, 4.4), (14.8, 12.2, 4.2), (12.4, 10.0, 4.4)],
         front_gables=[[("y", -5.5, 7.5), ("y", 5.5, 7.5), ("x", 0.0, 8.0)], [("y", 0.0, 10.0), ("x", -3.5, 6.0),
                                                                              ("x", 3.5, 6.0)],
                       [("y", -3.5, 5.6), ("y", 3.5, 5.6), ("x", 0.0, 7.0)], [("y", 0.0, 6.4), ("x", 0.0, 5.0)]])


def pattern(G, name, a, b, kind, freq, spiral):
    """An onion dome's paint, on the dome's own generated coordinates: 'spiral' stripes, 'facet' (diamonds: two
    crossed spirals), 'zig' (zigzag bands)."""
    if name in G.MATS:
        return G.MATS[name]
    t = G.NT(name)
    geo = t.n("ShaderNodeTexCoord")
    sep = t.n("ShaderNodeSeparateXYZ")
    t.link(geo.outputs["Generated"], sep.inputs[0])

    def op(o, x, y=None):
        n = t.n("ShaderNodeMath", operation=o)
        for i, v in enumerate((x, y)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                t.link(v, n.inputs[i])
        return n.outputs[0]
    ang = op("ARCTAN2", op("SUBTRACT", sep.outputs["Y"], 0.5), op("SUBTRACT", sep.outputs["X"], 0.5))
    z = sep.outputs["Z"]
    if kind == "spiral":
        v = op("SINE", op("MULTIPLY", op("ADD", op("MULTIPLY", z, freq), op("MULTIPLY", ang, spiral)), TAU))
    elif kind == "facet":
        s1 = op("SINE", op("MULTIPLY", op("ADD", op("MULTIPLY", z, freq), op("MULTIPLY", ang, spiral)), TAU))
        s2 = op("SINE", op("MULTIPLY", op("SUBTRACT", op("MULTIPLY", z, freq), op("MULTIPLY", ang, spiral)), TAU))
        v = op("MULTIPLY", s1, s2)
    else:                                   # zig: horizontal bands bent by a triangle wave round the dome
        tri = op("ABSOLUTE", op("SUBTRACT", op("FRACT", op("MULTIPLY", ang, spiral)), 0.5))
        v = op("SINE", op("MULTIPLY", op("ADD", op("MULTIPLY", z, freq), op("MULTIPLY", tri, 1.2)), TAU))
    fac = t.ramp(v, [(0.46, (0, 0, 0, 1)), (0.54, (1, 1, 1, 1))])
    out = t.mix(G.srgb(*a), G.srgb(*b), fac)
    out = t.grime(out, G.GROUND, 12.0, 0.15, 0.65)
    t.set(**{"Base Color": out, "rough": 0.38, "spec": 0.5})
    G.MATS[name] = t.m
    return t.m


DOME_PAINT = {
    "sb_greenyellow": ((40, 138, 74), (236, 196, 52), "spiral", 3.0, 1.0),
    "sb_redwhite": ((196, 40, 34), (240, 234, 220), "zig", 4.0, 1.4),
    "sb_bluewhite": ((34, 92, 178), (238, 238, 232), "spiral", 3.0, -1.0),
    "sb_pineapple": ((236, 186, 46), (40, 128, 70), "facet", 3.0, 1.2),
    "sb_redgreen": ((190, 44, 38), (52, 146, 82), "spiral", 3.0, -1.0),
    "sb_greenwhite": ((46, 140, 88), (236, 232, 214), "facet", 2.5, 1.0),
    "sb_orange": ((232, 124, 34), (36, 112, 66), "zig", 3.5, 1.4),
    "sb_bluegold": ((40, 110, 190), (234, 190, 60), "spiral", 3.0, 1.0),
}


def onion(g, key, cx, cy, z0, R, hb, ztop, gid):
    """An onion dome: neck, bulge low on the bulb, the ogee point; a gold cross on a short spire up to ztop."""
    prof = [(R * 0.7, z0), (R * 0.88, z0 + hb * 0.08), (R * 1.0, z0 + hb * 0.25), (R * 0.98, z0 + hb * 0.38),
            (R * 0.86, z0 + hb * 0.52), (R * 0.62, z0 + hb * 0.66), (R * 0.36, z0 + hb * 0.79),
            (R * 0.17, z0 + hb * 0.9), (R * 0.07, z0 + hb)]
    g.lathe((key, gid, True), prof, cx, cy, 40, cap=(True, True))
    g.lathe(("brick_red2", 0, False), [(R * 0.74, z0 - 1.6), (R * 0.74, z0 + 0.1)], cx, cy, 16)
    zs = z0 + hb
    g.lathe(("gold", gid, True), [(0.22, zs - 0.2), (0.45, zs + 0.3), (0.42, zs + 0.8), (0.15, zs + 1.1),
                                 (0.12, ztop - 0.2)], cx, cy, 12)
    h = ztop - zs
    g.box("gold", cx, cy, zs + 1.1, 0.16, 0.16, h)
    for zz, w in ((zs + 1.1 + h * 0.72, 1.5), (zs + 1.1 + h * 0.5, 1.0)):
        g.box("gold", cx, cy, zz, w, 0.16, 0.16, rot=45)


def stbasil(g, opts):
    """St Basil's Cathedral (Moscow, 1555-61): OSM's red brick body, chapels, drums and central tent as they are;
    the onion domes, which OSM maps as stacks of thin rings, are modelled here at OSM's places and heights, each
    with its own pattern (spirals, zigzags, diamond facets) and a gold cross."""
    for k, (cx, cy, z0, R, hb, ztop, paint) in enumerate(opts["domes"]):
        onion(g, paint, cx, cy, z0, R, hb, ztop, k)


def lotus(g, key, cx, cy, z0, b, H, n_tiers=9, porch=True):
    """An Angkor tower (prasat): the square-ish cella (octagon in plan), then the lotus bud of stepped tiers,
    bulging and closing to a point; small porches on its four sides."""
    prof = [(b * 1.12, z0), (b * 1.12, z0 + 0.04 * H), (b, z0 + 0.05 * H), (b, z0 + 0.26 * H), (b * 1.1, z0 + 0.27 * H),
            (b * 1.1, z0 + 0.3 * H)]
    t0, t1 = 0.3, 0.96
    for k in range(n_tiers):
        ta = t0 + (t1 - t0) * k / n_tiers
        tb = t0 + (t1 - t0) * (k + 1) / n_tiers
        f = lambda t: 1.06 * max(0.04, 1 - ((t - t0) / (1.0 - t0)) ** 2.0) ** 0.7
        ra, rb = b * f(ta), b * f(tb)
        prof += [(ra * 0.9, z0 + ta * H + 0.002), (ra * 0.96, z0 + (ta + 0.25 * (tb - ta)) * H),
                 (rb * 0.98, z0 + (ta + 0.8 * (tb - ta)) * H), (rb * 0.86, z0 + tb * H)]
    prof += [(b * 0.05, z0 + H)]
    g.lathe(key, prof, cx, cy, 8, a0=math.radians(22.5))
    if porch:
        for a in (0, 90, 180, 270):
            ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
            g.box(key, cx + ca * b * 1.15, cy + sa * b * 1.15, z0, b * 0.7 if a % 180 == 0 else b * 0.9,
                  b * 0.9 if a % 180 == 0 else b * 0.7, 0.24 * H, top=0.9)
            g.box(key, cx + ca * b * 1.15, cy + sa * b * 1.15, z0 + 0.24 * H, b * 0.55 if a % 180 == 0 else b * 0.85,
                  b * 0.85 if a % 180 == 0 else b * 0.55, 0.08 * H, top=0.35, topy=1.0 if a % 180 else 0.35)


def angkor(g, opts):
    """Angkor Wat (early 1100s): OSM's second and central galleries as they are (models.py); the five lotus-bud
    towers on the central terrace at OSM's places, taller than OSM's stepped blocks (the central one to 73 m, the
    corners to 53 m) so they lead at game size; smaller towers on the second gallery's corners; a steep stair up
    the middle of each side of the central terrace."""
    K = "sandstone"
    cx, cy = opts["centre"]
    for (x, y) in opts["corners"]:
        lotus(g, K, x, y, 23.0, 6.6, 30.0)
    lotus(g, K, cx, cy, 23.0, 7.8, 50.0, n_tiers=11)
    for (x, y) in opts["gallery_corners"]:
        lotus(g, K, x, y, 11.0, 4.6, 17.0, n_tiers=6)
    x0, x1, y0, y1 = opts["terrace"]
    for (x, y, a) in (((x0 + x1) / 2, y0, -90), ((x0 + x1) / 2, y1, 90), (x0, (y0 + y1) / 2, 180), (x1, (y0 + y1) / 2, 0)):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        n = 10
        for j in range(n):
            d = (j + 0.5) * 0.9
            g.box(K, x + ca * d / 2, y + sa * d / 2, 11.0, d + 0.01, 5.5, 12.0 * (n - j) / n, rot=a)


BUILDERS = dict(stbasil=stbasil, angkor=angkor, pisa=pisa, templeheaven=templeheaven, parthenon=parthenon, himeji=himeji)


def build(name, G, xf, s, opts):
    d = opts.get("detail") or {}
    g = Geo(G, xf, rot=d.get("rot", 0.0) if isinstance(d, dict) else 0.0)
    BUILDERS[name](g, opts)
    return g.flush()
