# A retopologised vehicle body takes the look of its source: one mesh, one
# material, one texture (colour baked from every material of the source,
# normals read from it). Then tools/props/vehicle_split.py cuts the door.
#   blender -b --python tools/props/vehicle_bake.py -- <job> source.glb low.glb out.glb work-dir
# low.glb is Tripo's retopology of the body (2026-12-13, triangle mode; its
# export stands on z = 0 and is set back over the source here). Wheels and
# doors of the source: doors are baked with the body, wheels are left out.
# The bottom strip of the texture holds the plain swatches for parts added
# later (vehicle_mesh.swatch_uv).
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vehicle_mesh import NORMAL, SWATCH, SWATCHES, STRIP, swatch_uv, to_bmesh, to_object, islands, pixels, image_from

ARCHES = {"grandeur": [(0.75, -1.335, 0.345, 0.34), (0.75, 1.34, 0.335, 0.335)]}  # hubs x, y, z, r (both sides)
JOBS = {
    # car, texture size, finer island sizes where details lie, places to mend()
    "grandeur-near": dict(car="grandeur", size=2048, detail=True, mend=[((0.74, -1.02, 0.49), (0.9, -0.88, 0.93), 0.0035, 0.05, 0.012, 0)]),
    "grandeur-far": dict(car="grandeur", size=1024, detail=True),
    "porter2-far": dict(car="porter2", size=1024, detail=False, mend=[((-0.75, -2.5, 0.90), (-0.12, -2.2, 1.12), 0, 0.12, 0.04, 0.3)],
                        keep_parts=True),
}

def settle(low, tree, rounds=12):
    """Set the low mesh over the source: its floor offset, then small shifts."""
    co = np.array([v.co[:] for v in low.verts])
    for _ in range(rounds):
        delta = []
        for p in co[:: max(1, len(co) // 1500)]:
            hit, n, _, d = tree.find_nearest(Vector(p))
            if hit is not None and d < 0.12:
                delta.append((hit - Vector(p))[:])
        shift = np.median(np.array(delta), 0) if _ < 4 else np.mean(np.array(delta), 0)
        co += shift
    for v, p in zip(low.verts, co):
        v.co = p

GRID = [(0.02 + 0.94 * i / 6, 0.02 + 0.94 * j / 6) for i in range(7) for j in range(7 - i)]

def spots(t):
    a, b, c = t
    return [a * i + b * j + c * (1 - i - j) for i, j in GRID]

def mend(low, src, lo, hi, off, piece, reach, share, inset=0.0006):
    """Repair one place of the retopology, the box lo..hi. Low faces, hole
    fills too, that do not lie on the source's surface within `off` m go (flaps
    across a step, end caps; off 0 keeps all). Then the source's own surface
    goes in a touch below the skin, in pieces of `piece` m, where more than
    `share` of a piece has no low skin within `reach` m."""
    def inside(p):
        return all(a <= q <= b for a, q, b in zip(lo, p, hi))
    tree = BVHTree.FromBMesh(src)
    low.normal_update()
    def lies(p, n):
        return any(m.dot(n) > 0.5 for _, m, _, _ in tree.find_nearest_range(p, off))
    def outside(p, n):
        u = n.orthogonal().normalized()
        ways = [n] + [n + Matrix.Rotation(math.radians(60 * k), 3, n) @ u for k in range(6)]
        return any(tree.ray_cast(p + n * 0.004, way)[0] is None for way in ways)
    bad = [f for f in low.faces if off and f.calc_area() > 1e-8 and inside(f.calc_center_median())
           and not all(lies(p, f.normal) for p in spots([v.co for v in f.verts]))]
    gone = BVHTree.FromPolygons([v.co[:] for f in bad for v in f.verts] or [(0, 0, -9)] * 3, [(3 * k, 3 * k + 1, 3 * k + 2) for k in range(len(bad) or 1)])
    bmesh.ops.delete(low, geom=bad, context="FACES_ONLY")
    skin = BVHTree.FromBMesh(low)
    def open_at(p, n):
        hits = (skin.ray_cast(p - way * 1e-4, way, reach) for way in (n, -n))
        return not any(h[0] is not None and h[1].dot(n) > 0.3 for h in hits)
    made, put = {}, 0
    for f in src.faces:
        if any(max(v.co[k] for v in f.verts) < lo[k] - 1 or min(v.co[k] for v in f.verts) > hi[k] + 1 for k in range(3)):
            continue
        todo = [[v.co - v.normal * inset for v in f.verts]] if f.calc_area() > 1e-7 else []
        while todo:
            t = todo.pop()
            a, b, c = t
            mid = (a + b + c) / 3
            if max((a - b).length, (b - c).length, (c - a).length) > piece:
                k, l, m = (a + b) / 2, (b + c) / 2, (c + a) / 2
                todo += [[a, k, m], [k, b, l], [m, l, c], [k, l, m]]
                continue
            at = spots(t)
            if not (inside(mid) or gone.find_nearest(mid, 0.015)[0]) or not outside(mid, f.normal) or sum(open_at(p, f.normal) for p in at) <= share * len(at):
                continue
            ring = []
            for p in t:
                key = tuple(round(q, 5) for q in p)
                if key not in made:
                    made[key] = low.verts.new(p)
                ring.append(made[key])
            if len(set(ring)) == 3 and not low.faces.get(ring):
                low.faces.new(ring)
                put += 1
    low.verts.index_update()
    low.faces.index_update()
    low.normal_update()
    return len(bad), put

def transfer_normals(low, src, tree):
    """Corner normals from the source surface a corner lies on and faces."""
    sl, layer = src.loops.layers.float_vector[NORMAL], low.loops.layers.float_vector[NORMAL]
    src.faces.ensure_lookup_table()
    low.normal_update()
    raw = {}
    for f in low.faces:
        mid = f.calc_center_median()
        for l in f.loops:
            p, best = l.vert.co.lerp(mid, 0.12), None
            for hit, n, i, d in tree.find_nearest_range(p, 0.05):
                if n.dot(f.normal) < 0.5:
                    continue
                score = d + 0.02 * (1 - n.dot(f.normal))
                if best is None or score < best[0]:
                    best = (score, hit, i)
            n = f.normal
            if best:
                g = src.faces[best[2]]
                a, b, c = [k.vert.co for k in g.loops]
                w = barycentric(best[1], a, b, c)
                m = sum((k[sl] * t for k, t in zip(g.loops, w)), Vector())
                if m.length > 1e-3 and m.normalized().dot(f.normal) > 0.3:
                    n = m.normalized()
            raw[l] = n.copy()
    for v in low.verts:
        for l in v.link_loops:
            near = [raw[k] for k in v.link_loops if raw[k].dot(raw[l]) > math.cos(math.radians(28))]
            l[layer] = sum(near, Vector()).normalized()

def barycentric(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
    det = d00 * d11 - d01 * d01
    if abs(det) < 1e-14:
        return (1 / 3, 1 / 3, 1 / 3)
    v, w = (d11 * d20 - d01 * d21) / det, (d00 * d21 - d01 * d20) / det
    v, w = min(max(v, 0), 1), min(max(w, 0), 1)
    return (1 - v - w, v, w)

def unwrap(o, detail):
    """Smart-projected islands, the unseen ones small, above the swatch strip."""
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    o.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.3)
    bm = bmesh.from_edit_mesh(o.data)
    uv = bm.loops.layers.uv.active
    for isl in uv_islands(bm, uv):
        area = sum(f.calc_area() for f in isl) or 1e-9
        c = sum((f.calc_center_median() * f.calc_area() for f in isl), Vector()) / area
        n = sum((f.normal * f.calc_area() for f in isl), Vector()) / area
        k = 0.3 if n.z < -0.6 else 1.0
        if detail and abs(c.y) > 2.0 and c.z > 0.3 and abs(n.y) > 0.5:
            k = 1.5  # lamps, grille, badges
        for f in isl:
            for l in f.loops:
                l[uv].uv *= k
    bmesh.update_edit_mesh(o.data)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True, scale=True)
    bm = bmesh.from_edit_mesh(o.data)
    uv = bm.loops.layers.uv.active
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv.y = STRIP + l[uv].uv.y * (1 - STRIP)
    bmesh.update_edit_mesh(o.data)
    bpy.ops.object.mode_set(mode="OBJECT")

def uv_islands(bm, uv):
    seen = set()
    for f0 in bm.faces:
        if f0 in seen:
            continue
        found, stack = [], [f0]
        seen.add(f0)
        while stack:
            f = stack.pop()
            found.append(f)
            for l in f.loops:
                a, b = l[uv].uv, l.link_loop_next[uv].uv
                for k in l.edge.link_loops:
                    if k.face in seen:
                        continue
                    ends = (k[uv].uv, k.link_loop_next[uv].uv)
                    if min((a - ends[0]).length + (b - ends[1]).length, (a - ends[1]).length + (b - ends[0]).length) < 1e-5:
                        seen.add(k.face)
                        stack.append(k.face)
        yield found

def glow(material):
    """The material as plain emission of its base colour."""
    nt = material.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    e = nt.nodes.new("ShaderNodeEmission")
    socket = bsdf.inputs["Base Color"]
    if socket.is_linked:
        nt.links.new(socket.links[0].from_socket, e.inputs[0])
    else:
        e.inputs[0].default_value = socket.default_value
    nt.links.new(e.outputs[0], out.inputs["Surface"])

def bake(low, sources, size, over=2):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device, scene.cycles.samples = "CPU", 4
    image = bpy.data.images.new("bake", size * over, size * over)
    image.generated_color = (0, 0, 0, 0)
    m = bpy.data.materials.new("body")
    m.use_nodes = True
    node = m.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    m.node_tree.nodes.active = node
    low.data.materials.clear()
    low.data.materials.append(m)
    for o in sources:
        for s in o.data.materials:
            if s and not any(n.type == "EMISSION" for n in s.node_tree.nodes):
                glow(s)
    bpy.ops.object.select_all(action="DESELECT")
    for o in sources:
        o.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=0.014, max_ray_distance=0.045, margin=12 * over, use_clear=True)
    a = pixels(image)
    return a.reshape(size, over, size, over, 3).mean((1, 3)), m

def liners(bm, hubs):
    """Plain dark half-drums over the wheels (the retopology has none)."""
    layer = bm.loops.layers.float_vector[NORMAL]
    for x, y, z, r in hubs:
        for side in (1, -1):
            R, n = r + 0.045, 10
            arc = [(y + R * math.cos(a), z + R * math.sin(a)) for a in [math.radians(-12 + 204 * k / n) for k in range(n + 1)]]
            rings = [[bm.verts.new((side * q, *p)) for p in arc] for q in (0.80, 0.50)]
            made = [bm.faces.new((rings[0][k], rings[0][k + 1], rings[1][k + 1], rings[1][k])) for k in range(n)]
            made.append(bm.faces.new(rings[1]))
            mid = Vector((side * 0.65, y, z))
            for f in made:
                f.normal_update()
                if f.normal.dot(mid - f.calc_center_median()) < 0:
                    f.normal_flip()
                for l in f.loops:
                    l[layer] = f.normal
            yield from made

def plain_parts(source, limit=0.028):
    """The truck bed's plain boxes, as they are; letters, lamps' rims and
    other small things are only painted on the far body."""
    bm, materials = to_bmesh(source)
    cab = max(islands(bm), key=len)
    drop = set(cab)
    for isl in islands(bm):
        p = np.array([v.co[:] for f in isl for v in f.verts])
        size = np.sort(p.max(0) - p.min(0))
        if size[1] < limit or len(isl) > 160 or (size[0] < 0.012 and size[1] < 0.10):
            drop |= set(isl)
    bmesh.ops.delete(bm, geom=list(drop), context="FACES")
    return bm

def main():
    job, src, lowfile, out, work = sys.argv[sys.argv.index("--") + 1:][:5]
    spec = JOBS[job]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    sources = [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("wheel")]
    s, _ = to_bmesh(sources, weld=0)
    bmesh.ops.triangulate(s, faces=[f for f in s.faces if len(f.verts) > 3])
    tree = BVHTree.FromBMesh(s)
    have = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=lowfile)
    fresh = [o for o in bpy.data.objects if o not in have]
    low, _ = to_bmesh([o for o in fresh if o.type == "MESH"], weld=1e-4)
    for o in fresh:
        bpy.data.objects.remove(o)
    for l in list(low.loops.layers.uv):
        low.loops.layers.uv.remove(l)
    for v in low.verts:
        v.co.z += min(v.co.z for v in s.verts) - 0.0
    settle(low, tree)
    stray = [f for f in low.faces if tree.find_nearest(f.calc_center_median())[3] > 0.03]
    bmesh.ops.delete(low, geom=stray, context="FACES")
    skin = set(low.faces)
    fills = bmesh.ops.holes_fill(low, edges=[e for e in low.edges if e.is_boundary], sides=6)["faces"]
    bmesh.ops.triangulate(low, faces=fills)
    closed = [f for f in low.faces if f not in skin]
    low.normal_update()
    for f in closed:
        around = sum((g.normal for v in f.verts for g in v.link_faces if g is not f), Vector())
        if f.normal.dot(around) < 0:
            f.normal_flip()
    mended = [mend(low, s, *place) for place in spec.get("mend", [])]
    transfer_normals(low, s, tree)
    if spec.get("keep_parts"):
        parts = plain_parts(sources)
        me = bpy.data.meshes.new("parts")
        o = to_object(parts, "parts", [])
        extra, _ = to_bmesh([o], weld=0)
        extra.to_mesh(me)
        low.from_mesh(me)
        bpy.data.objects.remove(o)
    for f in low.faces:
        f.material_index = 0
    body = to_object(low, "body", [])
    unwrap(body, spec["detail"])
    a, material = bake(body, sources, spec["size"])
    h = int(round(STRIP * spec["size"]))
    for i, name in enumerate(SWATCHES):
        w = spec["size"] // len(SWATCHES)
        a[:h, i * w:(i + 1) * w] = SWATCH[spec["car"]][name]
    image = image_from(job, a, f"{work}/{job}.jpg")
    for n in list(material.node_tree.nodes):
        if n.type == "TEX_IMAGE":
            n.image = image
            material.node_tree.links.new(n.outputs[0], next(b for b in material.node_tree.nodes if b.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    bsdf = next(b for b in material.node_tree.nodes if b.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value, bsdf.inputs["Metallic"].default_value = 0.8, 0
    material.name = job
    # Liners take the swatch after the unwrap, so they cost no texture.
    bm, mats = to_bmesh([body], weld=1e-5)
    uv = bm.loops.layers.uv.active
    for f in liners(bm, ARCHES.get(spec["car"], [])):
        for l in f.loops:
            l[uv].uv = swatch_uv("dark")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    to_object(bm, "body", mats)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB")
    print("BAKED", job, "faces", len(bm.faces), "stray", len(stray), "holes closed", len(closed), "mended (faces out, in)", mended)

main()
