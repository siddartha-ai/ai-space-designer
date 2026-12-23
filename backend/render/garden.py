"""What stands outside the windows: trees, bushes, a lawn and a house across the garden.

Everything is grown here from numbers, so nothing has to be downloaded and
it stays sharp at any size.
"""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector


def _mesh(name, points, faces, mat, loose=None):
    """A mesh of polygons that all have the same number of corners."""
    m = bpy.data.meshes.new(name)
    n = faces.shape[1]
    m.vertices.add(len(points))
    m.vertices.foreach_set("co", points.astype(np.float32).ravel())
    m.loops.add(faces.size)
    m.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
    m.polygons.add(len(faces))
    m.polygons.foreach_set("loop_start", np.arange(0, faces.size, n, dtype=np.int32))
    if loose is not None:
        a = m.attributes.new("shade", "FLOAT", "FACE")
        a.data.foreach_set("value", loose.astype(np.float32))
    m.materials.append(mat)
    m.update()
    return m


def _branches(rng, height, crown):
    """Grows a trunk that splits again and again. Gives pieces of wood and the twig ends."""
    pieces, tips = [], []
    todo = [(np.zeros(3), np.array([0.03, 0.02, 1.0]), height * 0.2, height * 0.022, 0)]
    while todo:
        at, way, length, r, depth = todo.pop()
        steps = 4
        for _ in range(steps):
            way = way + rng.normal(0, 0.09 + 0.05 * depth, 3) + np.array([0, 0, 0.05])
            way /= np.linalg.norm(way)
            to = at + way * length / steps
            r2 = r * (0.93 if depth else 0.95)
            pieces.append((at, to, r, r2))
            at, r = to, r2
            if depth >= 3:
                tips.append(at)
        if depth >= 5:
            continue
        for k in range(3 if depth < 3 else 2):
            turn = rng.uniform(0, 2 * math.pi) + k * 2.1
            side = np.cross(way, [math.cos(turn), math.sin(turn), 0.2])
            side /= np.linalg.norm(side)
            new = way * rng.uniform(0.55, 0.9) + side * rng.uniform(0.5, 0.95) * crown
            todo.append(
                (
                    at,
                    new / np.linalg.norm(new),
                    length * rng.uniform(0.62, 0.85),
                    r * 0.66,
                    depth + 1,
                )
            )
    return pieces, np.array(tips)


def _tubes(pieces, sides=6):
    ring = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    points, faces = [], []
    for a, b, ra, rb in pieces:
        z = (b - a) / (np.linalg.norm(b - a) + 1e-9)
        x = np.cross(z, [0.3, 0.9, 0.1])
        x /= np.linalg.norm(x)
        y = np.cross(z, x)
        o = np.cos(ring)[:, None] * x + np.sin(ring)[:, None] * y
        n = len(points) * sides
        points += [a + o * ra, b + o * rb]
        i = np.arange(sides)
        j = (i + 1) % sides
        faces.append(np.stack([n + i, n + j, n + sides + j, n + sides + i], 1))
    return np.concatenate(points), np.concatenate(faces)


def _leaves(rng, centres, each, spread, size):
    """Small pointed leaves, folded a little along the middle, in clusters."""
    at = np.repeat(centres, each, 0) + rng.normal(0, spread, (len(centres) * each, 3))
    n = len(at)
    way = rng.normal(0, 1, (n, 3)) + [0, 0, -0.35]
    way /= np.linalg.norm(way, axis=1)[:, None]
    side = np.cross(way, rng.normal(0, 0.5, (n, 3)) + [0, 0, 1])
    side /= np.linalg.norm(side, axis=1)[:, None]
    up = np.cross(side, way)
    s = (size * rng.uniform(0.65, 1.25, n))[:, None]
    fold = up * s * 0.09
    points = np.stack(
        [
            at,
            at + way * s * 0.45 + side * s * 0.27 + fold,
            at + way * s,
            at + way * s * 0.45 - side * s * 0.27 + fold,
        ],
        1,
    ).reshape(-1, 3)
    i = np.arange(n)[:, None] * 4
    faces = np.concatenate([i + [0, 1, 2], i + [0, 2, 3]], 1).reshape(-1, 3)
    # leaves of one twig look alike, and twigs differ
    shade = np.repeat(rng.uniform(0, 1, len(centres)), each) * 0.6 + rng.uniform(0, 0.4, n)
    return points, faces, np.repeat(shade, 2)


# ---------- materials ----------
def _node(t, kind, **inputs):
    n = t.nodes.new(kind)
    for k, v in inputs.items():
        n.inputs[k].default_value = v
    return n


def _plain(name, colour, rough=0.8, **more):
    m = bpy.data.materials.new(name)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    for k, v in more.items():
        b.inputs[k].default_value = v
    return m, m.node_tree, b


def _leaf(name, dark, light, dim):
    m, t, b = _plain(name, light, 0.5)
    shade = t.nodes.new("ShaderNodeAttribute")
    shade.attribute_name = "shade"
    ramp = t.nodes.new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = (*[c * dim for c in dark], 1), (*[c * dim for c in light], 1)
    t.links.new(shade.outputs["Fac"], ramp.inputs[0])
    t.links.new(ramp.outputs[0], b.inputs["Base Color"])
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    through = t.nodes.new("ShaderNodeBsdfTranslucent")
    bright = _node(t, "ShaderNodeMixRGB", Fac=1.0, Color2=(1.0, 1.0, 0.45, 1))
    bright.blend_type = "MULTIPLY"
    t.links.new(ramp.outputs[0], bright.inputs["Color1"])
    t.links.new(bright.outputs[0], through.inputs[0])
    mix = _node(t, "ShaderNodeMixShader", Fac=0.45)
    t.links.new(b.outputs[0], mix.inputs[1])
    t.links.new(through.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])
    return m


def _lawn(dim):
    m, t, b = _plain("lawn", (0.1, 0.16, 0.04), 0.95, **{"Specular IOR Level": 0.0})
    at = t.nodes.new("ShaderNodeTexCoord")
    mix = t.nodes.new("ShaderNodeValToRGB")
    e = mix.color_ramp.elements
    e[0].color = (0.045 * dim, 0.06 * dim, 0.02 * dim, 1)
    e[1].color = (0.13 * dim, 0.142 * dim, 0.055 * dim, 1)
    noise = _node(t, "ShaderNodeTexNoise", Scale=9, Detail=12, Roughness=0.75)
    t.links.new(at.outputs["Object"], noise.inputs[0])
    t.links.new(noise.outputs[0], mix.inputs[0])
    t.links.new(mix.outputs[0], b.inputs["Base Color"])
    # blades of grass, too small to be shapes of their own
    blades = _node(t, "ShaderNodeTexNoise", Scale=70, Detail=6, Roughness=0.8)
    t.links.new(at.outputs["Object"], blades.inputs[0])
    bump = _node(t, "ShaderNodeBump", Strength=0.9, Distance=0.05)
    t.links.new(blades.outputs[0], bump.inputs["Height"])
    t.links.new(bump.outputs[0], b.inputs["Normal"])
    return m


def _brick(dim):
    m, t, b = _plain("brick", (0.4, 0.15, 0.1), 0.9)
    at = t.nodes.new("ShaderNodeTexCoord")
    split = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(at.outputs["Object"], split.inputs[0])
    add = t.nodes.new("ShaderNodeMath")
    t.links.new(split.outputs[0], add.inputs[0])
    t.links.new(split.outputs[1], add.inputs[1])
    flat = t.nodes.new("ShaderNodeCombineXYZ")
    t.links.new(add.outputs[0], flat.inputs[0])
    t.links.new(split.outputs[2], flat.inputs[1])
    wall = _node(
        t,
        "ShaderNodeTexBrick",
        Scale=1,
        Color1=(0.55 * dim, 0.16 * dim, 0.09 * dim, 1),
        Color2=(0.38 * dim, 0.1 * dim, 0.06 * dim, 1),
        Mortar=(0.38 * dim, 0.33 * dim, 0.29 * dim, 1),
    )
    wall.inputs["Mortar Size"].default_value = 0.008
    wall.inputs["Brick Width"].default_value = 0.24
    wall.inputs["Row Height"].default_value = 0.075
    t.links.new(flat.outputs[0], wall.inputs["Vector"])
    t.links.new(wall.outputs[0], b.inputs["Base Color"])
    return m


# ---------- the garden ----------
def grow(scene, windows, ground, eye, dim=0.5, seed=4):
    """Plants a garden in front of every side of the room that has a window. Returns its collection.

    `eye` is where the camera stands: the garden is laid out along its line of sight. `dim` makes it
    darker than daylight really is, as photographers do when they blend two exposures.
    """
    rng = np.random.default_rng(seed)
    place = bpy.data.collections.new("garden")
    scene.collection.children.link(place)

    def put(mesh, at, turn=0.0, size=1.0):
        o = bpy.data.objects.new(mesh.name, mesh)
        o.matrix_world = (
            Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4)
        )
        place.objects.link(o)
        # it is seen and mirrored, but does not take daylight away from the room
        o.visible_diffuse = False
        return o

    bark = _plain("bark", (0.13 * dim, 0.09 * dim, 0.065 * dim), 0.95)[0]
    greens = [
        _leaf("leaf1", (0.05, 0.11, 0.015), (0.27, 0.36, 0.05), dim),
        _leaf("leaf2", (0.06, 0.12, 0.02), (0.38, 0.38, 0.06), dim),
        _leaf("leaf3", (0.03, 0.08, 0.018), (0.14, 0.25, 0.045), dim),
    ]
    trees = []
    for i, (height, crown) in enumerate([(5.6, 1.0), (6.8, 0.85), (4.6, 1.15)]):
        pieces, tips = _branches(rng, height, crown)
        wood = _mesh(f"wood{i}", *_tubes(pieces), bark)
        some = tips[rng.permutation(len(tips))[:3400]]
        p, f, shade = _leaves(rng, some, 30, 0.19, 0.115)
        trees.append((wood, _mesh(f"crown{i}", p, f, greens[i], shade)))
    ball = rng.normal(0, 1, (900, 3))
    ball = (
        ball
        / np.linalg.norm(ball, axis=1)[:, None]
        * rng.uniform(0.8, 1, (900, 1))
        * [1, 0.8, 0.72]
    )
    p, f, shade = _leaves(rng, ball, 26, 0.06, 0.07)
    bush = _mesh("bush", p, f, greens[2], shade)

    s = 150
    square = np.array([[-s, -s, 0], [s, -s, 0], [s, s, 0], [-s, s, 0]], float)
    put(_mesh("lawn", square, np.array([[0, 1, 2, 3]]), _lawn(dim)), Vector((0, 0, ground)))

    sides = []
    for w in sorted(windows, key=lambda w: -w["size"][0] * w["size"][1]):
        out = -Vector((w["in"][0], -w["in"][2], 0)).normalized()
        if all(out.dot(o) < 0.7 for _, o in sides):
            sides.append((Vector((w["at"][0], -w["at"][2], ground)), out))
    for k, (c, out) in enumerate(sides[:4]):
        right = Vector((out.y, -out.x, 0))
        line = c - eye
        slant = max(-1.2, min(1.2, line.dot(right) / max(0.5, line.dot(out))))

        def spot(far, across, c=c, out=out, side=right, slant=slant):
            return c + out * far + side * (across + slant * far)

        # near trees leave some sky between them; smaller ones and bushes stand behind
        for far, across, kind, size in [
            (6.5, -1.4, 0, 1.0),
            (9.5, 2.2, 2, 1.05),
            (8.0, 6.6, 1, 0.95),
            (10, -5.2, 1, 1.0),
            (16, -1.6, 2, 1.0),
            (17, 9.5, 0, 1.05),
            (25, -13, 1, 1.2),
            (30, -5, 0, 1.3),
            (27, 18, 2, 1.4),
            (38, 3, 1, 1.5),
        ]:
            turn = float(rng.uniform(0, 6.28))
            for part in trees[kind]:
                put(part, spot(far, across), turn, size)
        # a loose border of shrubs near the glass, with the lawn showing between them
        for i in range(9):
            across = -7 + i * 1.7 + rng.uniform(-0.7, 0.7)
            put(
                bush,
                spot(rng.uniform(4.2, 6.2), across) + Vector((0, 0, 0.2)),
                float(rng.uniform(0, 6)),
                rng.uniform(0.45, 0.85),
            )
        for i in range(13):
            across = -11 + i * 1.8 + rng.uniform(-0.4, 0.4)
            put(
                bush,
                spot(10.5 + rng.uniform(-0.5, 0.5), across) + Vector((0, 0, 0.35)),
                float(rng.uniform(0, 6)),
                rng.uniform(0.65, 1.0),
            )
        if k == 0:
            _house(put, spot(21, 3.8), out, dim)
    return place


def _house(put, at, out, dim):
    """A modern house of brick, glass and concrete, facing the windows."""
    brick = _brick(dim)
    pale = _plain("concrete", (0.5 * dim, 0.48 * dim, 0.45 * dim), 0.8)[0]
    dark = _plain("frame", (0.02, 0.02, 0.022), 0.4)[0]
    pane = _plain(
        "pane", (0.03 * dim, 0.045 * dim, 0.055 * dim), 0.12, **{"Specular IOR Level": 0.25}
    )[0]
    turn = math.atan2(out.y, out.x) - math.pi / 2 + 0.35

    def box(x0, x1, y0, y1, z0, z1, mat):
        p = np.array([[x, y, z] for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)], float)
        f = np.array(
            [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
        )
        put(_mesh("house", p, f, mat), at, turn)

    for floor in range(2):
        z = floor * 3.1
        shift = 1.2 * floor
        box(-6 + shift, 6 + shift, 0.4, 9, z, z + 2.8, brick)
        box(-6.6 + shift, 6.6 + shift, -0.7, 9.4, z + 2.8, z + 3.1, pale)
        for i in range(4):  # tall windows
            x = -5.3 + shift + i * 2.8
            box(x, x + 2.1, 0.3, 0.42, z + 0.15, z + 2.55, dark)
            box(x + 0.06, x + 1.02, 0.26, 0.4, z + 0.21, z + 2.49, pane)
            box(x + 1.08, x + 2.04, 0.26, 0.4, z + 0.21, z + 2.49, pane)
    box(-5.4, 7.8, -0.7, -0.66, 3.1, 4.1, pane)  # a balcony of glass
    box(-3, 5, 2, 8, 6.2, 8.4, brick)
    box(-3.3, 5.3, 1.7, 8.3, 8.4, 8.65, pale)
