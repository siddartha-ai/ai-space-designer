"""Makes one photo-real picture with Blender Cycles.

Runs as a program of its own, never inside the API: `python picture.py job.json`. It needs the `bpy`
package (Blender as a Python module, GPL-3.0), which is installed apart from the API.

job.json holds the path of the GLB file and of the picture to write, the camera, the light, the size
and the number of samples. Lengths are metres in the axes of glTF: x right, y up, z towards you.
Progress is printed as lines `progress 0.42`.
"""

import json
import math
import os
import re
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import garden  # noqa: E402

UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # glTF axes to Blender axes


def vec(v):
    return UP @ Vector(v)


def temperature(kelvin):
    """The colour of light with this temperature, as linear RGB with green at 1."""
    t = kelvin / 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.12 if t <= 66 else 288.12 * (t - 60) ** -0.0755
    b = 255 if t >= 66 else 0 if t <= 19 else 138.52 * math.log(t - 10) - 305.04
    rgb = [(min(255, max(0, c)) / 255) ** 2.2 for c in (r, g, b)]
    return [c / max(rgb[1], 1e-3) for c in rgb]


def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="cycles")
    return bpy.context.scene


# ---------- materials ----------
def node(tree, kind, **inputs):
    n = tree.nodes.new(kind)
    for k, v in inputs.items():
        n.inputs[k].default_value = v
    return n


def shader_of(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def as_glass(mat):
    """Window glass: light passes straight through and a little is mirrored."""
    t = mat.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    mix = t.nodes.new("ShaderNodeMixShader")
    through = node(t, "ShaderNodeBsdfTransparent", Color=(0.97, 0.99, 0.98, 1))
    shine = node(t, "ShaderNodeBsdfGlossy", Roughness=0.0)
    fresnel = node(t, "ShaderNodeFresnel", IOR=1.45)
    path = t.nodes.new("ShaderNodeLightPath")
    only = t.nodes.new("ShaderNodeMath")
    only.operation = "MULTIPLY"
    t.links.new(fresnel.outputs[0], only.inputs[0])
    t.links.new(path.outputs["Is Camera Ray"], only.inputs[1])
    # only the outer face mirrors: from the inside of the pane everything would
    front = t.nodes.new("ShaderNodeMath")
    front.operation = "MULTIPLY_ADD"
    back = t.nodes.new("ShaderNodeNewGeometry")
    t.links.new(back.outputs["Backfacing"], front.inputs[0])
    front.inputs[1].default_value = -0.5  # coated glass mirrors half as much
    front.inputs[2].default_value = 0.5
    seen = t.nodes.new("ShaderNodeMath")
    seen.operation = "MULTIPLY"
    t.links.new(only.outputs[0], seen.inputs[0])
    t.links.new(front.outputs[0], seen.inputs[1])
    t.links.new(seen.outputs[0], mix.inputs[0])
    t.links.new(through.outputs[0], mix.inputs[1])
    t.links.new(shine.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])


def as_cloth(mat, bsdf, sheer, shade=False):
    """Curtains and lampshades: light shines through them."""
    t = mat.node_tree
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    glow = node(t, "ShaderNodeBsdfTranslucent")
    source = bsdf.inputs["Base Color"]
    if source.is_linked:
        t.links.new(source.links[0].from_socket, glow.inputs[0])
    else:
        glow.inputs[0].default_value = source.default_value
    mix = node(t, "ShaderNodeMixShader", Fac=0.5)
    t.links.new(bsdf.outputs[0], mix.inputs[1])
    t.links.new(glow.outputs[0], mix.inputs[2])
    if shade and source.is_linked:
        # one picture covers the whole lamp: only its pale parts are the shade
        pale = node(t, "ShaderNodeMapRange", **{"From Min": 0.35, "From Max": 0.6, "To Max": 0.6})
        grey = t.nodes.new("ShaderNodeRGBToBW")
        t.links.new(source.links[0].from_socket, grey.inputs[0])
        t.links.new(grey.outputs[0], pale.inputs[0])
        t.links.new(pale.outputs[0], mix.inputs[0])
    last = mix
    if sheer:
        holes = node(t, "ShaderNodeMixShader", Fac=0.42)
        t.links.new(mix.outputs[0], holes.inputs[1])
        t.links.new(node(t, "ShaderNodeBsdfTransparent").outputs[0], holes.inputs[2])
        last = holes
    t.links.new(last.outputs[0], out.inputs[0])


def materials():
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        bsdf = shader_of(mat)
        if not bsdf:
            continue
        name = mat.name.lower()
        if name.startswith("glass"):
            as_glass(mat)
            continue
        if name.startswith("sheer") or name.startswith("shade"):
            as_cloth(mat, bsdf, name.startswith("sheer"), name.startswith("shade"))
        if name.startswith(("cloth", "tint", "fabric")):
            bsdf.inputs["Sheen Weight"].default_value = 0.25
            bsdf.inputs["Sheen Roughness"].default_value = 0.4
        # real edges are never perfectly sharp: they catch a thin line of light
        if name.startswith("edge"):
            t = mat.node_tree
            bevel = node(t, "ShaderNodeBevel", Radius=0.004)
            bevel.samples = 4
            normal = bsdf.inputs["Normal"]
            if normal.is_linked:
                source = normal.links[0].from_node
                if "Normal" in source.inputs:
                    t.links.new(bevel.outputs[0], source.inputs["Normal"])
            else:
                t.links.new(bevel.outputs[0], normal)


LOOSE = re.compile(r"^(duvet|cover|throw|blanket|sheet|mattress|p\d)")


def creases(scene):
    """Loose bedding gets the small creases and uneven weave that the models lack."""
    done = {}
    for o in scene.objects:
        if o.type != "MESH" or not LOOSE.match(o.name):
            continue
        for slot in o.material_slots:
            mat = slot.material
            if not mat or not shader_of(mat):
                continue
            if mat.name not in done:
                done[mat.name] = _creased(mat.copy())
            slot.material = done[mat.name]


def _creased(mat):
    t, bsdf = mat.node_tree, shader_of(mat)
    at = t.nodes.new("ShaderNodeNewGeometry").outputs["Position"]

    def noise(kind, scale, detail, bend, stretch=None):
        n = node(t, "ShaderNodeTexNoise", Scale=scale, Detail=detail, Distortion=bend)
        n.noise_type = kind
        if stretch:
            m = node(t, "ShaderNodeMapping", Scale=stretch, Rotation=(0.2, 0.1, 0.7))
            t.links.new(at, m.inputs[0])
            t.links.new(m.outputs[0], n.inputs["Vector"])
        else:
            t.links.new(at, n.inputs["Vector"])
        return n.outputs[0]

    def bump(height, strength, deep, below=None):
        b = node(t, "ShaderNodeBump", Strength=strength, Distance=deep)
        t.links.new(height, b.inputs["Height"])
        if below:
            t.links.new(below, b.inputs["Normal"])
        return b.outputs[0]

    normal = bsdf.inputs["Normal"]
    was = normal.links[0].from_socket if normal.is_linked else None
    folds = bump(noise("FBM", 5.5, 3, 1.6, (1, 1.9, 1)), 0.75, 0.05, was)
    sharp = bump(noise("RIDGED_MULTIFRACTAL", 5, 3, 0.9), 0.3, 0.012, folds)
    weave = bump(noise("FBM", 420, 2, 0), 0.25, 0.0015, sharp)
    t.links.new(weave, normal)
    # threads differ a little in colour
    colour = bsdf.inputs["Base Color"]
    mix = node(t, "ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    socket = {s.identifier: s for s in mix.inputs}
    if colour.is_linked:
        t.links.new(colour.links[0].from_socket, socket["A_Color"])
    else:
        socket["A_Color"].default_value = colour.default_value
    tone = node(t, "ShaderNodeMapRange", **{"To Min": 0.78, "To Max": 1.18})
    t.links.new(noise("FBM", 160, 4, 0, (1, 6, 1)), tone.inputs[0])
    t.links.new(tone.outputs[0], socket["B_Color"])
    t.links.new(next(s for s in mix.outputs if s.identifier == "Result_Color"), colour)
    bsdf.inputs["Sheen Weight"].default_value = 0.2
    bsdf.inputs["Sheen Roughness"].default_value = 0.4
    return mat


# ---------- light ----------
def world(scene, light):
    """A plain sky gives the light. The camera sees a brighter or darker one behind the garden."""
    w = scene.world = bpy.data.worlds.new("sky")
    t = w.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputWorld")
    at = t.nodes.new("ShaderNodeTexCoord")
    split = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(at.outputs["Generated"], split.inputs[0])
    height = node(t, "ShaderNodeMapRange", **{"From Min": -1, "From Max": 1})
    t.links.new(split.outputs[2], height.inputs[0])

    def sky(strength, *stops):
        ramp = t.nodes.new("ShaderNodeValToRGB")
        e = ramp.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for spot, (where, colour) in zip(e, stops, strict=True):
            spot.position, spot.color = where, (*colour, 1)
        t.links.new(height.outputs[0], ramp.inputs[0])
        plain = node(t, "ShaderNodeBackground", Strength=strength)
        t.links.new(ramp.outputs[0], plain.inputs[0])
        return plain

    r, g, b = light.get("sky_color", (0.8, 0.9, 1))
    ground = (0.2 * r, 0.2 * g, 0.17 * b)
    pale = ((1 + r) / 2, (1 + g) / 2, (1 + b) / 2)
    plain = sky(light.get("sky", 1), (0.47, ground), (0.53, pale), (1, (r, g, b)))
    seen = sky(
        light.get("view", 1),
        (0.47, ground),
        (0.5, (0.86, 0.93, 1)),
        (0.7, (0.42, 0.68, 1)),
        (1, (0.2, 0.42, 0.9)),
    )
    ray = t.nodes.new("ShaderNodeLightPath")
    either = t.nodes.new("ShaderNodeMath")
    either.operation = "MAXIMUM"
    t.links.new(ray.outputs["Is Camera Ray"], either.inputs[0])
    t.links.new(ray.outputs["Is Glossy Ray"], either.inputs[1])
    mix = t.nodes.new("ShaderNodeMixShader")
    t.links.new(either.outputs[0], mix.inputs[0])
    t.links.new(plain.outputs[0], mix.inputs[1])
    t.links.new(seen.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])


def backdrop(scene, b):
    """A studio floor in one colour, for pictures of a room from outside."""
    bpy.ops.mesh.primitive_plane_add(size=400, location=vec((0, b["y"], 0)))
    m = bpy.data.materials.new("backdrop")
    bsdf = shader_of(m)
    bsdf.inputs["Base Color"].default_value = (*b["color"], 1)
    bsdf.inputs["Roughness"].default_value = 0.8
    bpy.context.object.data.materials.append(m)


def lamp(scene, kind, name, power, colour, at=None, **more):
    data = bpy.data.lights.new(name, kind)
    data.energy = power
    data.color = colour
    for k, v in more.items():
        setattr(data, k, v)
    o = bpy.data.objects.new(name, data)
    if at is not None:
        o.location = vec(at)
    scene.collection.objects.link(o)
    return o


def lights(scene, light, room=None, outside=None):
    sun = light.get("sun")
    # the garden has a sun of its own, so that trees keep their shadows but do
    # not darken the room
    for part in [room, outside] if outside else [None]:
        if not (sun and sun["power"] > 0):
            break
        o = lamp(
            scene,
            "SUN",
            "sun",
            sun["power"],
            temperature(sun.get("kelvin", 5200)),
            angle=math.radians(sun.get("softness", 0.6)),
        )
        o.rotation_euler = (-vec(sun["from"])).to_track_quat("-Z", "Y").to_euler()
        if part:
            o.light_linking.receiver_collection = part
            o.light_linking.blocker_collection = part
    for i, w in enumerate(light.get("windows", [])):
        # tells Cycles where daylight comes in, which makes the picture cleaner
        o = lamp(
            scene,
            "AREA",
            f"window{i}",
            1,
            (1, 1, 1),
            w["at"],
            shape="RECTANGLE",
            size=w["size"][0],
            size_y=w["size"][1],
        )
        o.data.cycles.is_portal = True
        o.rotation_euler = (vec(w["in"])).to_track_quat("-Z", "Y").to_euler()
    warm = temperature(light.get("lamp_kelvin", 2900))
    for i, p in enumerate(light.get("lamps", [])):
        lamp(
            scene,
            "POINT",
            f"lamp{i}",
            p["power"],
            temperature(p["kelvin"]) if p.get("kelvin") else warm,
            p["at"],
            shadow_soft_size=p.get("size", 0.035),
        )
    for i, s in enumerate(light.get("strips", [])):
        o = lamp(
            scene,
            "AREA",
            f"strip{i}",
            s["power"],
            temperature(s["kelvin"]) if s.get("kelvin") else warm,
            s["at"],
            shape="RECTANGLE",
            size=s["size"][0],
            size_y=s["size"][1],
        )
        z = -vec(s["to"]).normalized()  # lamps shine along their own -z
        x = vec(s["along"]).normalized()
        y = z.cross(x).normalized()
        o.matrix_world = Matrix.Translation(vec(s["at"])) @ Matrix((x, y, z)).transposed().to_4x4()
    for i, s in enumerate(light.get("spots", [])):
        o = lamp(
            scene,
            "SPOT",
            f"spot{i}",
            s["power"],
            temperature(s["kelvin"]) if s.get("kelvin") else warm,
            s["at"],
            shadow_soft_size=0.025,
            spot_size=math.radians(75),
            spot_blend=0.8,
        )
        o.rotation_euler = vec(s.get("to", (0, -1, 0))).to_track_quat("-Z", "Y").to_euler()


# ---------- camera and picture ----------
def camera(scene, cam, size):
    data = bpy.data.cameras.new("camera")
    o = bpy.data.objects.new("camera", data)
    scene.collection.objects.link(o)
    scene.camera = o
    m = cam["matrix"]  # three.js keeps columns one after another
    o.matrix_world = UP @ Matrix([[m[c * 4 + r] for c in range(4)] for r in range(4)])
    data.clip_start, data.clip_end = cam.get("near", 0.05), 500
    data.sensor_fit = "VERTICAL"
    if cam.get("height"):
        data.type = "ORTHO"
        data.ortho_scale = cam["height"]
    else:
        data.angle = math.radians(cam["fov"])
    if cam.get("focus"):
        data.dof.use_dof = True
        data.dof.focus_distance = cam["focus"]
        data.dof.aperture_fstop = cam.get("fstop", 4)
    data.shift_y = cam.get("shift", 0)
    scene.render.resolution_x, scene.render.resolution_y = size


def settings(scene, job):
    scene.render.engine = "CYCLES"
    c = scene.cycles
    c.device = "CPU"
    scene.render.threads_mode = "FIXED" if job.get("threads") else "AUTO"
    if job.get("threads"):
        scene.render.threads = job["threads"]
    if job.get("gpu", True):
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
                try:
                    prefs.compute_device_type = kind
                except TypeError:
                    continue
                prefs.get_devices()
                if any(d.type == kind for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = d.type == kind
                    c.device = "GPU"
                    break
        except KeyError:
            pass
    c.samples = job["samples"]
    c.use_adaptive_sampling = True
    c.adaptive_threshold = job.get("threshold", 0.02)
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces = 12, 8, 6
    c.transparent_max_bounces, c.transmission_bounces = 24, 8
    c.sample_clamp_indirect = 6
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 0.5
    scene.render.use_persistent_data = False
    if job.get("transparent"):
        scene.render.film_transparent = True
    view = scene.view_settings
    view.view_transform = "AgX"
    view.look = job.get("look", "AgX - Base Contrast")
    if job["light"].get("white"):
        view.use_white_balance = True
        view.white_balance_temperature = job["light"]["white"]
        view.white_balance_tint = job["light"].get("tint", 10)
    view.exposure = job.get("exposure", 0)


def meter(scene, job):
    """Sets the exposure like a camera does: from a small quick picture of the same view."""
    r, c, keep = scene.render, scene.cycles, job["size"]
    k = 128 / max(keep)
    r.resolution_x, r.resolution_y = max(8, int(keep[0] * k)), max(8, int(keep[1] * k))
    c.samples = 24
    path = job["out"] + ".meter.exr"
    r.image_settings.file_format = "OPEN_EXR"
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    px = np.array(image.pixels[:], np.float32).reshape(-1, 4)
    os.remove(path)
    light = px[px[:, 3] > 0.5][:, :3] @ np.array([0.2126, 0.7152, 0.0722])
    light = np.sort(light)[int(len(light) * 0.05) : int(len(light) * 0.92)]
    middle = float(np.exp(np.log(light + 1e-4).mean())) if len(light) else 0.2
    scene.view_settings.exposure = math.log2(0.23 / middle) + job.get("exposure", 0)
    r.resolution_x, r.resolution_y = keep
    c.samples = job["samples"]


def report(scene):
    began = time.time()

    def stats(text, *_):
        m = re.search(r"Sample (\d+)/(\d+)", str(text))
        if m:
            print(f"progress {int(m[1]) / int(m[2]):.3f} {time.time() - began:.0f}", flush=True)

    bpy.app.handlers.render_stats.append(stats)


def main(path):
    with open(path) as f:
        job = json.load(f)
    scene = start()
    bpy.ops.import_scene.gltf(filepath=job["glb"])
    materials()
    creases(scene)
    light, room, outside = job["light"], None, None
    world(scene, light)
    if light.get("windows"):
        room = bpy.data.collections.new("room")
        scene.collection.children.link(room)
        for o in scene.objects:
            if o.type == "MESH":
                room.objects.link(o)
        eye = vec(job["camera"]["matrix"][12:15])
        ground, dim = job.get("ground", -0.15), job.get("dim", 0.42)
        outside = garden.grow(scene, light["windows"], ground, eye, dim)
    lights(scene, light, room, outside)
    if job.get("backdrop"):
        backdrop(scene, job["backdrop"])
    camera(scene, job["camera"], job["size"])
    settings(scene, job)
    print("progress 0", flush=True)
    meter(scene, job)
    report(scene)
    out = scene.render.image_settings
    out.file_format = "PNG" if job["out"].endswith(".png") else "JPEG"
    out.quality = 93
    scene.render.filepath = job["out"]
    bpy.ops.render.render(write_still=True)
    print("progress 1", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
