# Puts a drivable car's GLB together for the vehicle rig
# (dist/js/view/world/vehicle-rig.js, content/world/vehicles.js): the body,
# the driver's door cut along its drawn line (vehicle_door.py) and the four
# wheels, each a node of its own with its pivot at the hinge or hub, and each
# holding a near and a far mesh, "<node>_LOD0" and "<node>_LOD1"
# (THREE.LOD, dist/js/engine/render/model-lod.js).
#   blender -b --python tools/props/vehicle_split.py -- <car> near.glb far.glb wheels.glb out.glb
# near.glb and far.glb hold the whole body: Tripo's retopology with the old
# look baked on (vehicle_bake.py), or for the truck's near level the repaired
# model itself (porter2_clean.py). wheels.glb is the model the wheel_* nodes
# come from; pieces of the body that lie wholly in a wheel go to it
# (hand_over). Blender frame: +x the driver's side, -y the front, z up.
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vehicle_mesh import NORMAL, STRIP, swatch_uv, to_bmesh, to_object, islands
from vehicle_door import build, swing_gap

# Door outlines, (y, z) from the driver's side, traced on enlarged pictures of
# each car along the door line drawn in its texture.
GRANDEUR = [(-0.864, 1.004), (-0.868, 0.944), (-0.8704, 0.80), (-0.8688, 0.672), (-0.8656, 0.616), (-0.8592, 0.544), (-0.856, 0.38),
            (0.2104, 0.38), (0.2112, 0.48), (0.2144, 0.64), (0.2168, 0.80), (0.22, 0.992), (0.228, 1.20), (0.2344, 1.40),
            (0.20, 1.404), (-0.332, 1.3904), (-0.3584, 1.3824), (-0.80, 1.0536), (-0.836, 1.024)]
GRANDEUR_INNER = [(-0.866, 0.98), (-0.870, 0.72), (-0.856, 0.38), (0.2104, 0.38), (0.2168, 0.80), (0.221, 1.02), (0.2344, 1.40), (-0.345, 1.388), (-0.80, 1.0536)]
# The truck's line is drawn along the roof, behind the door and over the wheel
# arch, and faintly in front; the stretch up the windscreen pillar and the last
# 12 cm down to the arch are not drawn and follow the real truck's door; over
# the wheel the arch's lip (2-3 cm) stays on the body
# (REEDLINE-작업파일/models/PR_Porter2/_door.png).
PORTER2 = [(-2.2205, 1.067), (-2.2315, 0.924), (-2.2458, 0.726), (-2.248, 0.605), (-2.2403, 0.484),
           (-1.9458, 0.4845), (-1.8816, 0.5882), (-1.7812, 0.6754), (-1.6588, 0.7274), (-1.5264, 0.739),
           (-1.3968, 0.7091), (-1.2943, 0.6499), (-1.2323, 0.5905), (-1.1535, 0.662), (-0.95, 0.858), (-0.884, 0.935), (-0.862, 1.0065),
           (-0.843, 1.10), (-0.842, 1.772), (-1.17, 1.783), (-1.39, 1.771), (-1.5165, 1.7556), (-1.64, 1.716), (-1.93, 1.465), (-2.16, 1.221)]
PORTER2_INNER = [(-2.2205, 1.067), (-2.2458, 0.726), (-2.2403, 0.484), (-1.9458, 0.4845), (-1.852, 0.6324), (-1.7044, 0.7228),
                 (-1.5333, 0.7484), (-1.3657, 0.7051), (-1.2323, 0.5905), (-0.95, 0.858), (-0.866, 0.99), (-0.843, 1.15), (-0.842, 1.772), (-1.39, 1.771), (-1.64, 1.716), (-2.16, 1.221)]

CARS = {
    "grandeur": dict(
        hubs=dict(fl=(0.75, -1.335, 0.345), fr=(-0.75, -1.335, 0.345), rl=(0.75, 1.34, 0.335), rr=(-0.75, 1.34, 0.335)),
        door=dict(outline=GRANDEUR, inner=GRANDEUR_INNER, belt=1.0, mirror=0.885, pivot_z=0.8,
                  window=[(-0.64, 1.05), (0.15, 1.05), (0.165, 1.335), (-0.30, 1.335)])),
    "porter2": dict(
        hubs=dict(fl=(0.715, -1.556, 0.315), fr=(-0.715, -1.556, 0.315), rl=(0.7, 1.348, 0.29), rr=(-0.7, 1.348, 0.29)),
        door=dict(outline=PORTER2, inner=PORTER2_INNER, belt=1.2, mirror=0.855, pivot_z=0.9,
                  window=[(-1.99, 1.31), (-1.78, 1.25), (-0.95, 1.27), (-0.95, 1.70), (-1.55, 1.70)])),
}
# The truck's near level keeps its palette texture: (column, row) of 16 px cells.
PALETTE = dict(paint=(0, 2), dark=(0, 1), panel=(0, 3), glass=(3, 2))

def load(path):
    have = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in have and o.type == "MESH"]

def swatch_for(materials):
    parts = next((i for i, m in enumerate(materials) if m.name.startswith("PorterParts")), None)
    if parts is None:
        return lambda name: (0, swatch_uv(name))
    return lambda name: (parts, ((PALETTE[name][0] * 16 + 8) / 64, 1 - (PALETTE[name][1] * 16 + 8) / 64))

def drop_hidden(bm, rays=180):
    """Faces no one outside the closed car can see go (its windows are opaque)."""
    tree = BVHTree.FromBMesh(bm)
    golden = math.pi * (3 - math.sqrt(5))
    ways = [Vector((math.sqrt(1 - z * z) * math.cos(golden * i), math.sqrt(1 - z * z) * math.sin(golden * i), z))
            for i, z in ((i, 1 - 2 * (i + 0.5) / rays) for i in range(rays))]
    gone = []
    for f in bm.faces:
        mid = f.calc_center_median()
        spots = [mid] + [v.co.lerp(mid, 0.1) for v in f.verts]
        n = f.normal
        if not any(tree.ray_cast(p + n * (1e-3 if w.dot(n) > 0 else -1e-3), w)[0] is None for p in spots for w in ways if abs(w.dot(n)) > 0.02):
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    return len(gone)

def thin_wheel(bm, hub, segments, rings):
    """A turned wheel with fewer segments round and fewer rings across: its
    corners slide together along the wheel's own round (no new shape), and the
    photo on its face follows."""
    uv, layer = bm.loops.layers.uv.active, bm.loops.layers.float_vector[NORMAL]
    c = Vector(hub)
    photo = {}
    for f in bm.faces:
        photo.setdefault(f.material_index, []).extend((l.vert.co.y, l.vert.co.z, *l[uv].uv) for l in f.loops)
    fits = {}
    for i, rows in photo.items():
        a = np.array(rows)
        fits[i] = np.linalg.lstsq(np.c_[a[:, :2], np.ones(len(a))], a[:, 2:], rcond=None)
    kept, turned, step = [], {}, math.tau / segments
    for v in sorted(bm.verts, key=lambda v: -math.hypot(v.co.y - c.y, v.co.z - c.z)):
        r, a = math.hypot(v.co.y - c.y, v.co.z - c.z), math.atan2(v.co.z - c.z, v.co.y - c.y)
        to = math.floor(a / step + 1e-4) * step if r > 1e-3 else a
        best = next((k for k in kept if math.hypot(k[0] - r, k[1] - v.co.x) < rings), None)
        if best is None:
            best = (r, v.co.x)
            kept.append(best)
        v.co = (best[1], c.y + best[0] * math.cos(to), c.z + best[0] * math.sin(to))
        turned[v] = Matrix.Rotation(to - a, 3, "X")
    for f in bm.faces:
        for l in f.loops:
            l[layer] = turned[l.vert] @ l[layer]
            if f.material_index in fits and bm.faces:
                l[uv].uv = np.array([l.vert.co.y, l.vert.co.z, 1]) @ fits[f.material_index][0]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    return bm

def plain_wheel(bm, hub, uvs, material):
    """The truck's far wheel: a 14-sided tyre, the rim's disc, its dark holes."""
    side = 1 if hub[0] > 0 else -1
    lo, hi = min(abs(v.co.x) for v in bm.verts), max(abs(v.co.x) for v in bm.verts)
    r = max(math.hypot(v.co.y - hub[1], v.co.z - hub[2]) for v in bm.verts)
    out = bmesh.new()
    uv, layer = out.loops.layers.uv.new("UVMap"), out.loops.layers.float_vector.new(NORMAL)
    n = 14
    at = lambda x, q, a: Vector((side * x, hub[1] + q * math.cos(a), hub[2] + q * math.sin(a)))
    def face(points, color, normals):
        vs = [out.verts.new(p) for p in points]
        f = out.faces.new(vs)
        f.normal_update()
        if f.normal.dot(normals[0]) < 0:
            f.normal_flip()
        f.material_index = material
        for l in f.loops:
            l[uv].uv, l[layer] = uvs[color], normals[vs.index(l.vert)]
    axis = Vector((side, 0, 0))
    profile = [(lo, r * 0.6), (lo + 0.02, r * 0.96), (lo + 0.06, r), (hi - 0.06, r), (hi - 0.02, r * 0.96), (hi - 0.005, r * 0.66)]
    angles = [math.tau * k / n for k in range(n + 1)]
    for (x0, r0), (x1, r1) in zip(profile, profile[1:]):
        tilt = math.atan2(r0 - r1, x1 - x0)
        for a, b in zip(angles, angles[1:]):
            ns = [(at(0, 1, q) - at(0, 0, 0)) * math.cos(tilt) + axis * math.sin(tilt) for q in (a, b, b, a)]
            face([at(x0, r0, a), at(x0, r0, b), at(x1, r1, b), at(x1, r1, a)], "dark", ns)
    face([at(lo, r * 0.6, a) for a in angles[:-1]], "dark", [-axis] * n)  # seen past the chassis
    face([at(hi - 0.02, r * 0.68, a) for a in angles[:-1]], "rim", [axis] * n)
    for k in range(6):
        a = math.tau * k / 6 + spoke_turn(bm, hub, side)
        face([at(hi - 0.017, r * q, a + d) for q, d in ((0.32, -0.16), (0.32, 0.16), (0.54, 0.2), (0.54, -0.2))], "dark", [axis] * 4)
    return out

def spoke_turn(bm, hub, side):
    # The first dark hole's angle on the near wheel, so the far one's match.
    uv = bm.loops.layers.uv.active
    dark = [f for f in bm.faces if 0.3 < math.hypot(f.calc_center_median().y - hub[1], f.calc_center_median().z - hub[2]) / 0.3 < 0.55 and f.normal.x * side > 0.5]
    by = {}
    for f in dark:
        c = f.calc_center_median()
        key = tuple(round(q, 1) for q in f.loops[0][uv].uv)
        a = math.atan2(c.z - hub[2], c.y - hub[1])
        z = by.setdefault(key, [0, 0j])
        z[0] += f.calc_area()
        z[1] += f.calc_area() * complex(math.cos(6 * a), math.sin(6 * a))
    z = max((v[1] for v in by.values()), key=abs, default=0j)
    return math.atan2(z.imag, z.real) / 6

def hand_over(body, body_materials, wheel, wheel_materials, hub):
    """Pieces of the body lying wholly in a wheel's round (the truck's dark
    rim holes, left on the body by its model) go to that wheel, so they turn
    with it (user 2026-12-19: the holes stood still as the rim turned)."""
    uv_b, uv_w = body.loops.layers.uv.active, wheel.loops.layers.uv.active
    names = [m.name.split(".")[0] for m in wheel_materials]
    moved = 0
    for found in list(islands(body)):
        if not all(f.is_valid for f in found):
            continue
        verts = {v for f in found for v in f.verts}
        if not all(math.hypot(v.co.y - hub[1], v.co.z - hub[2]) < 0.32 and abs(v.co.x - hub[0]) < 0.25 for v in verts):
            continue
        made = {v: wheel.verts.new(v.co) for v in verts}
        for f in found:
            g = wheel.faces.new([made[v] for v in f.verts])
            name = body_materials[f.material_index].name.split(".")[0]
            if name not in names:
                wheel_materials.append(body_materials[f.material_index]); names.append(name)
            g.material_index = names.index(name)
            for a, b in zip(f.loops, g.loops):
                b[uv_w].uv = a[uv_b].uv
        # Its faces only (an island touching another at a corner keeps that one's), then its loose corners.
        bmesh.ops.delete(body, geom=found, context="FACES")
        bmesh.ops.delete(body, geom=[v for v in verts if v.is_valid and not v.link_faces], context="VERTS")
        moved += 1
    return moved

def main():
    car, near, far, wheels, out = sys.argv[sys.argv.index("--") + 1:][:5]
    spec = CARS[car]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result, pivot = [], None
    for lod, path in enumerate((near, far)):
        objects = load(path)
        bm, materials = to_bmesh([o for o in objects if not o.name.startswith("wheel")], weld=1e-4)
        before = len(bm.faces)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        hidden = drop_hidden(bm)
        door, hinge = build(bm, spec["door"], swatch_for(materials))
        pivot = pivot or hinge
        for a, count, where in swing_gap(bm, door, pivot, [k * 1.1 / 40 for k in range(1, 41)]):
            if count:
                print("TOUCH lod", lod, "angle", a, "pairs", count, where)
        print("BODY lod", lod, "from", before, "hidden", hidden, "left", len(bm.faces), "door", len(door.faces))
        result += [(f"{car}_body", lod, bm, materials, (0, 0, 0)), ("door_l", lod, door, materials, tuple(pivot))]
    objects = load(wheels)
    for key, hub in spec["hubs"].items():
        source = [o for o in objects if o.name.split(".")[0] == f"wheel_{key}"]
        for lod in (0, 1):
            bm, materials = to_bmesh(source)
            if car == "grandeur":
                thin_wheel(bm, hub, *((32, 0.002) if lod == 0 else (16, 0.03)))
            elif lod:
                mi = next(i for i, m in enumerate(materials) if m.name.startswith("PorterParts"))
                uvs = {k: ((x * 16 + 8) / 64, 1 - (y * 16 + 8) / 64) for k, (x, y) in dict(dark=(0, 1), rim=(1, 3)).items()}
                bm = plain_wheel(bm, hub, uvs, mi)
            body, body_materials = result[lod * 2][2], result[lod * 2][3]
            print("HANDED", key, "lod", lod, hand_over(body, body_materials, bm, materials, hub), "pieces")
            result.append((f"wheel_{key}", lod, bm, materials, hub))
            print("WHEEL", key, "lod", lod, len(bm.faces))
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    root = bpy.data.objects.new(car, None)
    bpy.context.scene.collection.objects.link(root)
    nodes, seen = {}, {}
    for name, lod, bm, materials, at in result:
        if name not in nodes:
            nodes[name] = bpy.data.objects.new(name, None)
            bpy.context.scene.collection.objects.link(nodes[name])
            nodes[name].parent, nodes[name].location = root, at
        used = sorted({f.material_index for f in bm.faces})
        for f in bm.faces:
            f.material_index = used.index(f.material_index)
        # The same material read from two files is one material.
        one = [seen.setdefault(materials[i].name.split(".")[0] if car == "porter2" and not materials[i].name.startswith("Material") else materials[i].name, materials[i]) for i in used]
        o = to_object(bm, f"{name}_LOD{lod}", one, parent=nodes[name], pivot=at)
        o.location = (0, 0, 0)
    for m in seen.values():
        if not m.name.startswith(("Wheel", "Tyre", "Porter")):
            m["lineColor"] = [0.005, 0.005, 0.006]  # the old models' line, the same near and far (outline.js)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=False, export_extras=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    for o in bpy.data.objects:
        if o.type == "MESH":
            print("PART", o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), [m.name for m in o.data.materials])

main()
