# Simple low-poly field trees (pines and broadleaf), made by script in Blender.
#
#   blender -b --python tools/props/trees.py -- <out.js> [preview.png]
#
# Writes the crown variants as a JS module (dist/js/content/world/tree-models.js):
# per variant the crown mesh in metres, y up, origin at the tree's base, every
# facet with its own vertices and normal (flat shaded, toon lit like the other
# props). No leaf cards: plain shapes that don't draw the eye.
# - pine: 3-4 stacked faceted cones (6-8 sides), each closed underneath by a
#   shallow cone pointing up into it (fine from below);
# - broadleaf: one or two faceted blobs (an 80-triangle icosphere each).
# The trunk stays the shared one (view/world/geometry/landscape.js).
# With a preview path it also renders every variant side by side.
import base64
import json
import math
import random
import struct
import sys

import bpy
import bmesh
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGS[0] if ARGS else None
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
VARIANTS = 3


class Mesh:
    def __init__(self):
        self.p, self.n, self.i = [], [], []

    # One facet: its own three vertices, all with the facet's normal
    # (counter-clockwise seen from outside).
    def tri(self, a, b, c):
        a, b, c = Vector(a), Vector(b), Vector(c)
        n = (b - a).cross(c - a).normalized()
        for v in (a, b, c):
            self.i.append(len(self.p))
            self.p.append(tuple(v))
            self.n.append(tuple(n))


def pine(seed):
    rnd = random.Random(seed)
    m = Mesh()
    tiers = rnd.choice([3, 4])
    sides = rnd.choice([6, 7, 8])
    top = rnd.uniform(8.8, 9.8)
    low = 3.4  # the lowest rim: a bare trunk below (landscape.js MODEL_TRUNK 3.8 m)
    Rs = [(2.0 - 0.9 * t / (tiers - 1)) * rnd.uniform(0.92, 1.08) for t in range(tiers)]
    rims = [low + (top - low - 1.9) * t / (tiers - 1) for t in range(tiers)]
    for t in range(tiers):
        R, rim = Rs[t], rims[t]
        apex = top
        if t < tiers - 1:
            # Its tip stays under the tier above: below that tier's
            # underside and inside its rim (a tip through the underside
            # showed as a lit dot from below).
            apex = min(rim + R * 1.6, rims[t + 1] + 0.22 * Rs[t + 1] - 0.04)
            while apex - (apex - rim) * Rs[t + 1] / R > rims[t + 1] - 0.05:
                apex -= 0.02
        under = rim + 0.22 * R  # the underside: a shallow cone pointing up
        turn = rnd.uniform(0, math.tau)
        ring = [Vector((math.cos(turn + k / sides * math.tau) * R, rim, math.sin(turn + k / sides * math.tau) * R))
                for k in range(sides)]
        for k in range(sides):
            a, b = ring[k], ring[(k + 1) % sides]
            m.tri((0, apex, 0), b, a)
            m.tri((0, under, 0), a, b)
    return m


def broadleaf(seed):
    rnd = random.Random(seed)
    m = Mesh()
    r = rnd.uniform(1.8, 2.1)
    # Its foot 3.55 m up: over a bare trunk, whose top (3.75 m) stays inside.
    centre = Vector((0, 3.55 + r * 0.85, 0))
    blobs = [(centre, r)]
    if rnd.random() < 0.67:
        a = rnd.uniform(0, math.tau)
        blobs.append((centre + Vector((math.cos(a) * 1.1, rnd.uniform(0.5, 0.9), math.sin(a) * 1.1)), rnd.uniform(1.15, 1.35)))
    for c, r in blobs:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)  # 80 facets
        turn = rnd.uniform(0, math.tau)
        at = []
        for v in bm.verts:
            x, y, z = v.co.x, v.co.z, v.co.y
            x, z = x * math.cos(turn) - z * math.sin(turn), x * math.sin(turn) + z * math.cos(turn)
            at.append(c + Vector((x, y * 0.85, z)) * (1 + rnd.uniform(-0.07, 0.07)))
        for face in bm.faces:
            ids = [v.index for v in face.verts]
            # Blender's z-up winding, mirrored by the y/z swap.
            m.tri(at[ids[0]], at[ids[2]], at[ids[1]])
        bm.free()
    return m


def pack(m):
    def b64(fmt, values):
        return base64.b64encode(struct.pack("<%d%s" % (len(values), fmt), *values)).decode()
    flat = lambda rows: [x for row in rows for x in row]
    return {
        "position": b64("f", [round(x, 4) for x in flat(m.p)]),
        "normal": b64("b", [int(round(x * 127)) for x in flat(m.n)]),
        "index": b64("H", m.i),
        "triangles": len(m.i) // 3,
    }


def preview(sets, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    x = 0.0
    for kind, meshes in sets.items():
        for m in meshes:
            me = bpy.data.meshes.new(kind)
            # y up to Blender's z up.
            me.from_pydata([(p[0], -p[2], p[1]) for p in m.p], [], [m.i[t:t + 3] for t in range(0, len(m.i), 3)])
            ob = bpy.data.objects.new(kind, me)
            ob.location.x = x
            scene.collection.objects.link(ob)
            x += 5.5
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = x + 2
    cam.location = ((x - 5.5) / 2, -40, 4)
    cam.rotation_euler = (math.radians(88), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    for engine in ("BLENDER_WORKBENCH",):
        try:
            scene.render.engine = engine
        except TypeError:
            pass
    shading = scene.display.shading
    shading.light = "STUDIO"
    scene.render.resolution_x, scene.render.resolution_y = 1600, 400
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


sets = {
    "pine": [pine(100 + k) for k in range(VARIANTS)],
    "leaf": [broadleaf(200 + k) for k in range(VARIANTS)],
}
for kind, meshes in sets.items():
    print(kind, [len(m.i) // 3 for m in meshes], "triangles")
if OUT:
    data = {kind: [pack(m) for m in meshes] for kind, meshes in sets.items()}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by tools/props/trees.py (Blender): the field trees' crown\n")
        f.write("// variants, base64 little-endian arrays (view/world/geometry/tree-models.js).\n")
        f.write("export const TREE_MODELS = " + json.dumps(data, indent=1) + ";\n")
if PREVIEW:
    preview(sets, PREVIEW)
