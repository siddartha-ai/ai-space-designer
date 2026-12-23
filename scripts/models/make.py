"""Models made for this project: beds with real folds, curtains, a pendant, shelves and panels.

    python scripts/models/make.py OUTPUT_FOLDER [name ...]

Needs the `bpy` package (Blender as a Python module). Cloth is draped with Blender's cloth
simulation. Each model becomes one GLB file: y up, front towards +z, standing on the floor.
scripts/models/pack.mjs makes them small and puts them in frontend/public/products.
"""

import math
import os
import random
import sys

import bpy  # first: it brings the modules below
import bmesh  # isort: skip
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

OUT = sys.argv[1]


def clear():
    random.seed(1)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


MATS = {}


def mat(name, colour, rough=0.6, metal=0.0, alpha=1.0):
    """`name` before the first dot says how it behaves in a render: cloth, sheer, shade, glass, edge, wood."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    rgb = [int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    b.inputs["Base Color"].default_value = (*lin, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = alpha
    MATS[name] = m
    return m


def obj(name, me, material, smooth=True):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(material)
    if smooth:
        me.shade_smooth()
    return o


def metres(bm, along=None):
    """Lays the texture on in metres, from the side each face looks to. The grain runs along the longest side."""
    uv = bm.loops.layers.uv.new("UVMap")
    size = [max(v.co[i] for v in bm.verts) - min(v.co[i] for v in bm.verts) for i in range(3)]
    shift = random.random() * 3
    for f in bm.faces:
        n = max(range(3), key=lambda i: abs(f.normal[i]))
        a, b = (i for i in range(3) if i != n)
        if size[a] < size[b]:
            a, b = b, a  # a: along the grain
        for lp in f.loops:
            lp[uv].uv = (lp.vert.co[a] + shift, lp.vert.co[b] + shift * 1.7)


def modify(o, kind, **values):
    m = o.modifiers.new(kind, kind)
    for k, v in values.items():
        setattr(m, k, v)
    return m


def box(name, size, at, material, r=0.004, seg=3, puff=0.0):
    """A box with rounded edges. puff makes the big sides swell, like upholstery."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if puff:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=14, use_grid_fill=True)
        for v in bm.verts:
            f = [1 - (2 * v.co[i] / size[i]) ** 2 for i in range(3)]
            for i in range(3):
                j, k = (i + 1) % 3, (i + 2) % 3
                v.co[i] += math.copysign(puff, v.co[i]) * max(0, f[j]) ** 0.5 * max(0, f[k]) ** 0.5 * abs(2 * v.co[i] / size[i]) ** 6
    bm.normal_update()
    metres(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = obj(name, me, material)
    o.location = at
    modify(o, "BEVEL", width=r, segments=seg, limit_method="ANGLE", angle_limit=0.9)
    modify(o, "WEIGHTED_NORMAL", keep_sharp=True)
    return o


def lathe(name, profile, at, material, steps=40):
    """Turns a profile of (radius, height) around the upright axis."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        rings.append(
            [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * math.pi * i / steps for i in range(steps))]
            if r > 1e-5
            else [bm.verts.new((0, 0, z))]
        )
    for a, b in zip(rings, rings[1:]):
        for i in range(steps):
            j = (i + 1) % steps
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new("UVMap")
    wide = max(r for r, _ in profile)
    for f in bm.faces:
        turns = [math.atan2(lp.vert.co.y, lp.vert.co.x) / (2 * math.pi) for lp in f.loops]
        if max(turns) - min(turns) > 0.5:
            turns = [t + 1 if t < 0 else t for t in turns]
        for lp, t in zip(f.loops, turns):
            lp[uv].uv = (lp.vert.co.z, t * 2 * math.pi * wide)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = obj(name, me, material)
    o.location = at
    modify(o, "EDGE_SPLIT", split_angle=0.7)
    return o


def grid(name, w, d, nx, ny, at, material):
    """A flat cloth with its texture in metres."""
    bm = bmesh.new()
    vs = [[bm.verts.new((w * (i / nx - 0.5), d * (j / ny - 0.5), 0)) for i in range(nx + 1)] for j in range(ny + 1)]
    uv = bm.loops.layers.uv.new("UVMap")
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
            for lp, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                lp[uv].uv = (w * a / nx, d * b / ny)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = obj(name, me, material)
    o.location = at
    return o


def solid(o, friction=25, gap=0.006):
    m = modify(o, "COLLISION")
    o.collision.thickness_outer = gap
    o.collision.cloth_friction = friction
    return m


def drape(o, stiff, frames, gap, folds, seed, over=(), run=0.0):
    """Lets a cloth fall on everything that is solid, then gives it soft folds.

    folds is their height in metres, run the direction they lie in. over: what the cloth lies on and must stay above.
    """
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    m = modify(o, "CLOTH")
    s, c = m.settings, m.collision_settings
    s.quality, s.mass, s.air_damping = 7, 0.35, 1.2
    s.tension_stiffness = s.compression_stiffness = 18
    s.shear_stiffness, s.bending_stiffness = 3, stiff
    c.collision_quality, c.distance_min = 4, gap
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    flat = [(v.co.x, v.co.y) for v in o.data.vertices]
    for f in range(1, frames + 1):
        scene.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
    o.modifiers.clear()
    o.data = me
    n = noise.noise
    ups = [Vector(v.normal) for v in me.vertices]
    for v, up, (x, y) in zip(me.vertices, ups, flat):
        u, w = x * math.cos(run) + y * math.sin(run), y * math.cos(run) - x * math.sin(run)
        bend = n(Vector((u * 1.3, w * 1.3, seed))) * 0.35 + n(Vector((u * 3.1, w * 3.1, seed + 5))) * 0.08
        # long folds that come and go, sharper at the crest than in the valley
        a = 1 - abs(n(Vector((u * 0.9 + bend, w * 4.2 + bend * 3, seed * 1.3))))
        b = 1 - abs(n(Vector((u * 2.2 - bend * 2, w * 6.5 + u * 2.5 + bend * 3, seed * 2.1))))
        here = max(0.0, min(1.0, 0.55 + 1.1 * n(Vector((x * 1.6, y * 1.6, seed * 3.7)))))
        v.co += up * folds * (a**5 * (0.35 + here) + b**6 * 0.55 * here + 0.4 * n(Vector((x * 2, y * 2, seed * 0.7))))
    lift(o, over, gap)
    me.shade_smooth()


def lift(o, over, gap):
    """Raises what sank into the cloths below."""
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [(BVHTree.FromObject(q, dg), q.matrix_world) for q in over]
    back = o.matrix_world.inverted()
    for v in o.data.vertices:
        p = o.matrix_world @ v.co
        for tree, world in trees:
            hit = tree.ray_cast(world.inverted() @ Vector((p.x, p.y, 5)), Vector((0, 0, -1)))[0]
            hit = hit and world @ hit
            if hit and hit.z > 0.3 and p.z < hit.z + gap and p.z > hit.z - 0.12:
                p.z = hit.z + gap
        v.co = back @ p


def sew(o, thick, levels=1, relax=2):
    """Gives a draped cloth thickness and finer folds."""
    if relax:
        modify(o, "SMOOTH", iterations=relax, factor=0.4)
    modify(o, "SOLIDIFY", thickness=thick, offset=1)
    if levels:
        modify(o, "SUBSURF", levels=levels, render_levels=levels)


def pillow(name, w, h, puff, material, at, lean, turn=0.0, seed=0, flange=0.0):
    """A filled pillow with pinched corners and soft creases. lean is the angle from lying flat."""
    n = 36
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    sides = []
    for up in (1, -1):
        rows = []
        for j in range(n + 1):
            row = []
            for i in range(n + 1):
                x, y = 2 * i / n - 1, 2 * j / n - 1
                edge = max(0.0, (1 - abs(x) ** 2.6) * (1 - abs(y) ** 2.6))
                t = puff * edge**0.46
                # the sides pull in where the filling pushes out
                pull = 1 - 0.075 * (1 - abs(y) ** 2) * abs(x) ** 3
                pull2 = 1 - 0.075 * (1 - abs(x) ** 2) * abs(y) ** 3
                p = Vector((x * 2.2 + seed * 7.3, y * 2.2, up * 3.0))
                # creases run from the corners towards the middle
                a = math.atan2(abs(y), abs(x)) + 0.35 * noise.noise(p * 0.5)
                far = math.hypot(x, y)
                crease = (
                    0.011 * math.sin(a * 13 + seed) * max(0, far - 0.35) * edge**0.35
                    + 0.012 * noise.noise(p * 0.55)
                    - 0.007 * (1 - abs(noise.noise(p * 0.9))) ** 7
                )
                rim = noise.noise(Vector((x * 9 + seed, y * 9, 0))) * 0.012 * (1 - edge) ** 4
                row.append(bm.verts.new((x * w / 2 * pull, y * h / 2 * pull2 + rim, up * (t + crease * edge**0.3))))
            rows.append(row)
        sides.append(rows)
        for j in range(n):
            for i in range(n):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                f = bm.faces.new([rows[b][a] for a, b in (q if up > 0 else q[::-1])])
                for lp, (a, b) in zip(f.loops, q if up > 0 else q[::-1]):
                    lp[uv].uv = (w * a / n, h * b / n)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = obj(name, me, material)
    o.rotation_mode = "ZYX"
    o.rotation_euler = (lean, 0, turn)
    o.location = at
    modify(o, "SUBSURF", levels=1, render_levels=1)
    return o


def save(name):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=f"{OUT}/{name}.glb",
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_texcoords=True,
    )
    lo = [min((o.matrix_world @ Vector(c))[i] for o in bpy.data.objects if o.type == "MESH" for c in o.bound_box) for i in range(3)]
    hi = [max((o.matrix_world @ Vector(c))[i] for o in bpy.data.objects if o.type == "MESH" for c in o.bound_box) for i in range(3)]
    print("MADE", name, [round(b - a, 3) for a, b in zip(lo, hi)], "lowest", round(lo[2], 3), flush=True)


# ---------- beds. The head is at +y here, which is the back (-z) in the app ----------
def mattress(w, d, h, z, y=0.0, material=None):
    return box("mattress", (w, d, h), (0, y, z + h / 2), material or mat("cloth.sheet", "#eeebe5", 0.9), 0.05, 5, 0.012)


def channelbed():
    """A platform bed with a channel-tufted headboard, duvet, folded sheet, throw and pillows."""
    clear()
    W, D, H = 2.06, 2.28, 0.3
    base = mat("tint.upholstery", "#a9a49b", 0.85)
    # the frame stands on a hidden foot, so that it seems to float
    box("foot", (W - 0.3, D - 0.36, 0.07), (0, -0.02, 0.035), mat("dark", "#1c1a19", 0.7), 0.004)
    frame = box("frame", (W, D, H - 0.07), (0, 0, 0.07 + (H - 0.07) / 2), base, 0.035, 5, 0.004)
    top = 1.12
    n, wide = 17, W + 0.36
    step = wide / n
    for i in range(n):
        # each channel is a tall tube, a little flattened, rounded at the top
        bm = bmesh.new()
        ring, rows = 14, [0.0, 0.03, 0.1, 0.4, 0.8, 1.0, 1.06, 1.1, top]
        prev = None
        for z in rows:
            k = 1.0
            if z > top - 0.07:
                k = max(0.02, math.sqrt(max(0, 1 - ((z - (top - 0.07)) / 0.07) ** 2)))
            loop = []
            for a in range(ring + 1):
                t = math.pi * a / ring
                x = -math.cos(t) * step / 2
                bulge = math.sin(t) ** 0.62
                loop.append(bm.verts.new((x * (0.35 + 0.65 * k) if k < 1 else x, -(0.055 + 0.055 * bulge) * k, z)))
            if prev:
                for a in range(ring):
                    bm.faces.new((prev[a], prev[a + 1], loop[a + 1], loop[a]))
            prev = loop
        bm.normal_update()
        metres(bm)
        me = bpy.data.meshes.new("channel")
        bm.to_mesh(me)
        o = obj("channel", me, base)
        o.location = (-wide / 2 + step * (i + 0.5), D / 2 + 0.16, 0)
        modify(o, "SUBSURF", levels=1, render_levels=1)
    box("back", (wide - 0.01, 0.07, top - 0.03), (0, D / 2 + 0.125, (top - 0.03) / 2), base, 0.02)
    mw, md, mh, mz = W - 0.12, D - 0.14, 0.24, H - 0.03
    m = mattress(mw, md, mh, mz, 0.02)
    linen, rust, wool = mat("cloth.linen", "#bcb4a8", 0.92), mat("cloth.rust", "#8c6a4c", 0.9), mat("cloth.wool", "#6d6862", 0.95)
    for s in (m, frame):
        solid(s)
    ground = grid("ground", 6, 6, 1, 1, (0, 0, 0.004), linen)
    solid(ground, 40)
    ztop = mz + mh
    duvet = grid("duvet", W + 0.7, 1.7, 104, 64, (0, -0.42, ztop + 0.07), linen)
    drape(duvet, 1.6, 50, 0.012, 0.022, 4, run=1.2)
    sew(duvet, 0.03, 0, 1)
    solid(duvet, 40, 0.008)
    cover = grid("cover", 1.6, 1.25, 74, 58, (-0.42, -0.62, ztop + 0.2), rust)
    cover.rotation_euler = (0, 0, 0.12)
    drape(cover, 1.2, 46, 0.012, 0.018, 9, [duvet], 0.5)
    sew(cover, 0.01, 0, 0)
    # the throw falls on the duvet and is then laid over the cover: two loose cloths catch on each other
    throw = grid("throw", 0.98, 2.4, 56, 116, (0.2, -0.4, ztop + 0.3), wool)
    throw.rotation_euler = (0, 0, 1.18)
    drape(throw, 0.9, 56, 0.014, 0.02, 14, [duvet, cover], 1.57)
    tassels(throw, 56, 116, wool)
    sew(throw, 0.007, 1, 0)
    bpy.data.objects.remove(ground)
    # pillows lean on the headboard
    white, grey = mat("cloth.pillow", "#d6d0c7", 0.93), mat("cloth.pillowgrey", "#a8a299", 0.93)
    y0 = D / 2 - 0.05
    pillow("p1", 0.72, 0.5, 0.1, grey, (-0.52, y0 - 0.13, ztop + 0.22), 1.12, 0.03, 1)
    pillow("p2", 0.72, 0.5, 0.1, grey, (0.5, y0 - 0.12, ztop + 0.22), 1.14, -0.05, 2)
    pillow("p3", 0.68, 0.46, 0.1, white, (-0.42, y0 - 0.36, ztop + 0.17), 0.82, 0.1, 3)
    pillow("p4", 0.68, 0.46, 0.1, white, (0.56, y0 - 0.35, ztop + 0.17), 0.8, -0.09, 4)
    save("channelbed")


def tassels(o, nx, ny, material):
    """Loose threads on both short ends of a throw."""
    bm = bmesh.new()
    vs = o.data.vertices
    random.seed(5)
    mw = o.matrix_world
    for j, inner in ((0, 1), (ny, ny - 1)):
        for i in range(nx):
            for part in range(2):
                f = (i + part / 2) / 1
                a = min(nx, int(f))
                t = f - a
                p = vs[j * (nx + 1) + a].co.lerp(vs[j * (nx + 1) + min(nx, a + 1)].co, t)
                q = vs[inner * (nx + 1) + a].co
                d = (p - q).normalized()
                p = mw @ p
                d = (mw.to_3x3() @ d + Vector((random.uniform(-0.25, 0.25), random.uniform(-0.25, 0.25), -0.25))).normalized()
                side = d.cross(Vector((0, 0, 1)))
                side = side.normalized() * 0.0028 if side.length > 0.01 else Vector((0.0028, 0, 0))
                up = d.cross(side).normalized() * 0.0028
                last = None
                for k in range(4):
                    c = p + d * 0.021 * k + Vector((0, 0, -0.004 * k * k * abs(d.z + 0.3)))
                    wide = 1 - k * 0.12
                    ring = [bm.verts.new(c + side * wide), bm.verts.new(c + up * wide), bm.verts.new(c - side * wide)]
                    if last:
                        for s in range(3):
                            bm.faces.new((last[s], last[(s + 1) % 3], ring[(s + 1) % 3], ring[s]))
                    last = ring
    metres(bm)
    me = bpy.data.meshes.new("tassels")
    bm.to_mesh(me)
    obj("tassels", me, material)


def postbed():
    """A single bed of solid wood with turned posts, curved ends and a soft blanket."""
    clear()
    W, D = 1.12, 2.14
    wood = mat("wood.oak", "#b98a55", 0.45)
    post = lambda h: [
        (0.0, 0), (0.028, 0), (0.034, 0.03), (0.04, 0.1), (0.042, 0.16), (0.042, 0.5), (0.03, 0.53), (0.038, 0.56),
        (0.046, 0.62), (0.046, h - 0.21), (0.036, h - 0.17), (0.026, h - 0.145), (0.034, h - 0.125), (0.026, h - 0.11),
        (0.022, h - 0.1), (0.041, h - 0.075), (0.049, h - 0.045), (0.041, h - 0.013), (0.02, h - 0.002), (0, h),
    ]  # fmt: skip
    for x in (-1, 1):
        lathe("post", post(1.12), (x * W / 2, D / 2, 0), wood)
        lathe("post", post(0.86), (x * W / 2, -D / 2, 0), wood)
        box("rail", (0.03, D, 0.15), (x * W / 2, 0, 0.33), wood, 0.006)
    for y, low, high, arch in ((D / 2, 0.3, 0.74, 0.17), (-D / 2, 0.25, 0.5, 0.12)):
        bm = bmesh.new()
        n = 28
        for side in (-1, 1):
            pts = [(-W / 2, low), (W / 2, low)]
            pts += [(W / 2 - W * i / n, high + arch * math.sin(math.pi * i / n) ** 1.3) for i in range(n + 1)]
            f = bm.faces.new([bm.verts.new((x, y + side * 0.014, z)) for x, z in pts])
            if side > 0:
                f.normal_flip()
        a, b = bm.faces[:] if hasattr(bm.faces, "ensure_lookup_table") and not bm.faces.ensure_lookup_table() else (None, None)
        va, vb = list(a.verts), list(b.verts)
        key = lambda v: (round(v.co.x, 5), round(v.co.z, 5))
        other = {key(v): v for v in vb}
        for i in range(len(va)):
            p, q = va[i], va[(i + 1) % len(va)]
            bm.faces.new((p, q, other[key(q)], other[key(p)]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        metres(bm)
        me = bpy.data.meshes.new("end")
        bm.to_mesh(me)
        o = obj("end", me, wood)
        modify(o, "BEVEL", width=0.008, segments=3, limit_method="ANGLE", angle_limit=0.8)
        modify(o, "WEIGHTED_NORMAL", keep_sharp=True)
    m = mattress(W - 0.1, D - 0.1, 0.2, 0.36)
    solid(m)
    ztop = 0.56
    rails = [o for o in bpy.data.objects if o.name.startswith("rail")]
    for r in rails:
        solid(r)
    blanket = grid("blanket", W + 0.62, 1.55, 78, 70, (0, -0.24, ztop + 0.1), mat("tint.blanket", "#8fa9c4", 0.92))
    drape(blanket, 1.6, 54, 0.012, 0.022, 6, run=0.5)
    sew(blanket, 0.022, 1, 1)
    pillow("p1", 0.72, 0.46, 0.095, mat("cloth.pillow", "#efece7", 0.93), (0.02, D / 2 - 0.34, ztop + 0.12), 0.32, 0.06, 5)
    save("postbed")


def cover(o, w, h):
    """Lays one picture over the front of a flat piece."""
    for lp in o.data.loops:
        c = o.data.vertices[lp.vertex_index].co
        o.data.uv_layers[0].data[lp.index].uv = (c.x / w + 0.5, c.z / h + 0.5)


def curtain(name, material, w=1.1, h=2.6, folds=9, depth=0.055):
    """A curtain in soft pleats on a slim rail. It hangs just above the floor, with its back at y = 0."""
    clear()
    m = mat(*material)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    nx, nz = folds * 14, 34
    rows, full = [], 1.9
    for j in range(nz + 1):
        z = j / nz
        row = []
        for i in range(nx + 1):
            t = i / nx
            # pleats are even at the top and wander on the way down
            free = (1 - z) ** 0.8
            wander = noise.noise(Vector((t * 5.5, z * 1.3, 2.7))) * 0.6 * free
            a = 2 * math.pi * folds * t + wander * 2.4
            amp = depth * (0.62 + 0.38 * free) * (1 + 0.45 * noise.noise(Vector((t * 9, z * 1.1, 8.1))) * free)
            y = -depth - 0.012 - amp * math.sin(a) - 0.25 * amp * math.sin(2 * a + 1)
            x = w * (t - 0.5) + 0.012 * math.cos(a) * free + 0.02 * noise.noise(Vector((t * 4, z * 2, 5))) * free
            row.append(bm.verts.new((x, y, 0.012 + z * (h - 0.05))))
        rows.append(row)
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
            for lp, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                lp[uv].uv = (w * full * a / nx, h * b / nz)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    obj(name, me, m)
    box("rail", (w + 0.02, 0.022, 0.026), (0, -depth - 0.012, h - 0.018), mat("edge.rail", "#d8d4cd", 0.4, 0.6), 0.004)
    save(name)


def brassglobe():
    """A pendant with a milk-glass globe in a brass cap, on a long thin rod. Hangs from z = 0."""
    clear()
    brass, milk = mat("metal.brass", "#b7985c", 0.2, 1), mat("shade.milk", "#fbf6ec", 0.25)
    r, z = 0.125, -1.52
    ball = [(r * math.sin(a), r * math.cos(a)) for a in (math.pi * i / 28 for i in range(29))]
    lathe("globe", [(max(0, x), y) for x, y in ball], (0, 0, z), milk, 56)
    cap = [(0, r + 0.02), (0.02, r + 0.018)]
    cap += [((r + 0.004) * math.sin(a), (r + 0.004) * math.cos(a)) for a in (0.25 + 1.12 * i / 14 for i in range(15))]
    cap += [((r - 0.002) * math.sin(1.37), (r - 0.002) * math.cos(1.37))]
    lathe("cap", cap, (0, 0, z), brass, 56)
    lathe("neck", [(0, 0.1), (0.012, 0.1), (0.014, 0.05), (0.02, 0.0), (0, 0)], (0, 0, z + r + 0.012), brass, 24)
    lathe("rod", [(0.0032, 0), (0.0032, -z - r - 0.1)], (0, 0, z + r + 0.1), brass, 12)
    lathe("rose", [(0, -0.024), (0.045, -0.022), (0.05, -0.016), (0.05, 0), (0, 0)], (0, 0, 0), brass, 40)
    save("brassglobe")


def floatnight():
    """A bedside cabinet with two drawers that hangs on the wall. Middle at z = 0, back at y = 0."""
    clear()
    w, d, h, t = 0.62, 0.4, 0.34, 0.022
    oak, dark = mat("wood.lightoak", "#c9a377", 0.5), mat("dark", "#161311", 0.8)
    box("top", (w, d, t), (0, -d / 2, h / 2 - t / 2), oak, 0.003)
    box("bottom", (w, d, t), (0, -d / 2, -h / 2 + t / 2), oak, 0.003)
    for x in (-1, 1):
        box("side", (t, d, h - 2 * t), (x * (w - t) / 2, -d / 2, 0), oak, 0.002)
    box("inside", (w - 2 * t, d - 0.05, h - 2 * t), (0, -d / 2 + 0.024, 0), dark, 0.001)
    fh = (h - 2 * t - 0.028) / 2
    for k in (-1, 1):
        box("drawer", (w - 2 * t - 0.006, 0.02, fh), (0, -d + 0.012, k * (fh / 2 + 0.008)), oak, 0.003)
    box("pull", (0.17, 0.008, 0.018), (0.0, -d + 0.001, 0.002), dark, 0.002)
    save("floatnight")


def turnlamp():
    """A table lamp with a round turned base of oiled wood and a cloth shade."""
    clear()
    wood, cloth, brass = mat("wood.oak", "#b98a55", 0.42), mat("shade.blue", "#9db8d6", 0.9), mat("metal.brass", "#b98d45", 0.3, 1)
    base = [(0, 0), (0.05, 0), (0.056, 0.006)]
    base += [(0.034 + 0.066 * math.sin(a) ** 0.9, 0.008 + 0.066 * (1 - math.cos(a))) for a in (math.pi * i / 22 for i in range(1, 22))]
    base += [(0.026, 0.142), (0.016, 0.15), (0.016, 0.17), (0, 0.17)]
    lathe("base", base, (0, 0, 0), wood, 48)
    lathe("stem", [(0, 0.17), (0.007, 0.17), (0.007, 0.36), (0, 0.36)], (0, 0, 0), brass, 16)
    n = 96
    # the shade is a cone with a narrow hem at both ends, open above and below
    ring = [(0.16, 0.215), (0.1615, 0.213), (0.1615, 0.226), (0.16, 0.228), (0.087, 0.405), (0.0875, 0.416), (0.086, 0.417), (0.0845, 0.405), (0.1575, 0.228), (0.16, 0.215)]
    lathe("shade", ring, (0, 0, 0), cloth, n)
    for a in range(3):
        t = a * 2 * math.pi / 3
        box("spoke", (0.086, 0.003, 0.003), (0.043 * math.cos(t), 0.043 * math.sin(t), 0.405), brass, 0.001).rotation_euler = (0, 0, t)
    save("turnlamp")


def pinenight():
    """A bedside table of solid wood with two drawers, the lower one pulled out a little."""
    clear()
    w, d, h, t = 0.5, 0.46, 0.55, 0.036
    wood, side, brass = mat("wood.oak", "#b98a55", 0.45), mat("edge.white", "#ece8e1", 0.5), mat("metal.brass", "#a8823f", 0.32, 1)
    box("top", (w + 0.04, d + 0.03, 0.034), (0, 0, h - 0.017), wood, 0.006)
    leg = 0.046
    for x in (-1, 1):
        for y in (-1, 1):
            box("leg", (leg, leg, h - 0.034), (x * (w - leg) / 2, y * (d - leg) / 2, (h - 0.034) / 2), wood, 0.004)
        box("side", (0.018, d - 2 * leg, 0.36), (x * (w / 2 - 0.02), 0, h - 0.034 - 0.18), side, 0.002)
    box("back", (w - 2 * leg, 0.014, 0.36), (0, d / 2 - 0.016, h - 0.034 - 0.18), side, 0.002)
    for z in (h - 0.044, h - 0.221, h - 0.394):
        box("rail", (w - 2 * leg, 0.03, 0.02), (0, -d / 2 + 0.024, z), wood, 0.002)
    box("floor", (w - 2 * leg, d - 0.07, 0.012), (0, 0.01, h - 0.39), side, 0.001)
    dw, dh = w - 2 * leg - 0.006, 0.15
    for z, out in ((h - 0.132, 0.0), (h - 0.307, 0.13)):
        y = -d / 2 + 0.014 - out
        box("front", (dw, 0.02, dh), (0, y, z), wood, 0.004)
        for x in (-1, 1):
            box("wall", (0.012, d - 0.1, dh - 0.035), (x * (dw / 2 - 0.012), y + (d - 0.1) / 2, z - 0.01), wood, 0.001)
        box("rear", (dw - 0.03, 0.012, dh - 0.035), (0, y + d - 0.11, z - 0.01), wood, 0.001)
        box("base", (dw - 0.02, d - 0.11, 0.008), (0, y + (d - 0.1) / 2, z - dh / 2 + 0.014), wood, 0.001)
        knob = lathe("knob", [(0, 0), (0.007, 0), (0.007, 0.012), (0.014, 0.018), (0.015, 0.024), (0.01, 0.029), (0, 0.03)], (0, y - 0.01, z), brass, 24)
        knob.rotation_euler = (math.pi / 2, 0, 0)
    save("pinenight")


def floatshelf():
    """A thick wall shelf. Middle at z = 0, back at y = 0."""
    clear()
    box("shelf", (1.1, 0.24, 0.05), (0, -0.12, 0), mat("edge.white", "#f1eee9", 0.42), 0.004)
    save("floatshelf")


def frames():
    """Three framed prints: a tall one and two small ones. Middle at z = 0, back at y = 0."""
    clear()
    white, paper = mat("edge.frame", "#f3f0eb", 0.4), mat("paper", "#faf7f2", 0.9)
    art = [mat("print.one", "#6f6a99", 0.9), mat("print.two", "#8c86b3", 0.9), mat("print.three", "#5d6d9b", 0.9)]
    for (x, z, w, h), a in zip(((-0.25, 0, 0.42, 0.94), (0.24, 0.24, 0.42, 0.44), (0.24, -0.25, 0.42, 0.44)), art):
        b, d = 0.022, 0.03
        for s in (-1, 1):
            box("frame", (b, d, h), (x + s * (w - b) / 2, -d / 2, z), white, 0.002)
            box("frame", (w - 2 * b, d, b), (x, -d / 2, z + s * (h - b) / 2), white, 0.002)
        box("mount", (w - 2 * b, 0.004, h - 2 * b), (x, -0.012, z), paper, 0.0005)
        cover(box("print", (w - 0.15, 0.002, h - 0.17), (x, -0.0152, z), a, 0.0002), w - 0.15, h - 0.17)
        box("glass", (w - 2 * b, 0.002, h - 2 * b), (x, -0.021, z), mat("glass.frame", "#ffffff", 0.05, 0, 0.1), 0.0002)
    save("frames")


def slab():
    """A large slab of polished stone for a wall. Middle at z = 0, back at y = 0."""
    clear()
    w, h = 2.4, 2.6
    o = box("slab", (w, 0.02, h), (0, -0.01, 0), mat("marble.slab", "#f2f0ed", 0.12), 0.0015)
    cover(o, w, h)
    save("slab")


MODELS = {
    "slab": slab,
    "turnlamp": turnlamp,
    "pinenight": pinenight,
    "channelbed": channelbed,
    "postbed": postbed,
    "curtain": lambda: curtain("curtain", ("tint.curtain", "#a79b8e", 0.9)),
    "sheer": lambda: curtain("sheer", ("sheer.curtain", "#f4f1ec", 0.9), 1.1, 2.6, 13, 0.035),
    "brassglobe": brassglobe,
    "floatnight": floatnight,
    "floatshelf": floatshelf,
    "frames": frames,
}

if __name__ == "__main__":
    for n in sys.argv[2:] or MODELS:
        MODELS[n]()
