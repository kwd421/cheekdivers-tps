# The feed truck's sharp and ragged bits, repaired once at the source
# (user 2026-12-13), before its retopology and its door
# (vehicle_split.py, vehicle_bake.py):
#   blender -b --python tools/props/porter2_clean.py -- in.glb out.glb work-dir
# - the glass sheets laid over the side windows go: their corners stood out
#   past the windscreen as horns and their rims cut the cab in zigzags; the
#   windows are painted on the cab with clean edges instead
# - the cone on the roof becomes the shark fin of the real truck's drawing
#   (REEDLINE-작업파일/models/PR_Porter2/spec-front.jpg: driver's side, rear)
# - the front bumper's lower lip and the column beside each fog lamp run
#   smooth; speckles of the wrong colour are painted over
# - the door handle moves from behind the drawn door line onto the door, as
#   on the real truck
# - mudguard scraps that a past split left on the front wheels return to the body
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vehicle_mesh import NORMAL, to_bmesh, to_object, islands, pixels, image_from, raster, signed_distance, rounded

WHITE, GLASS, SEAL, BLACK = (0.925, 0.933, 0.95), (0.18, 0.212, 0.25), (0.06, 0.063, 0.07), (0.045, 0.047, 0.052)
LINE, GREY = (0.40, 0.41, 0.44), (0.48, 0.49, 0.51)
PALETTE = dict(white=(0.1, 0.9), black=(0.06, 0.62), rubber=(0.3, 0.62))
# Outlines on the cab's side, (y, z) metres, both sides alike.
WINDOW = rounded([(-2.106, 1.187), (-1.915, 1.165), (-0.974, 1.232), (-0.962, 1.752), (-1.540, 1.744), (-1.60, 1.727),
                  (-1.675, 1.664), (-1.765, 1.593), (-1.862, 1.510), (-1.955, 1.412), (-2.04, 1.296)], 0.03)
QUARTER = rounded([(-0.818, 1.262), (-0.732, 1.262), (-0.657, 1.335), (-0.651, 1.748), (-0.818, 1.752)], 0.03)
# The windscreen's outer edge seen from the front, (|x|, z): its side and its top.
SCREEN_SIDE = [(1.18, 0.706), (1.237, 0.703), (1.322, 0.694), (1.415, 0.683), (1.524, 0.667), (1.632, 0.648), (1.745, 0.627)]  # z, x
SCREEN_TOP = [(0, 1.757), (0.22, 1.755), (0.452, 1.749), (0.627, 1.7395)]
# The rear edge of the drawn door, (y, z), and the fog lamp's opening from the front, (|x|, z).
DOOR_LINE = [(-0.842, 1.765), (-0.843, 1.1), (-0.862, 1.0065), (-0.884, 0.935), (-0.95, 0.858), (-1.1535, 0.662)]
FOG = rounded([(0.480, 0.568), (0.515, 0.592), (0.706, 0.600), (0.694, 0.524), (0.668, 0.506), (0.493, 0.485), (0.433, 0.466)], 0.014)
PLATE = [(0.123, 0.419), (0.197, 0.419), (0.204, 0.383), (0.117, 0.383)]
HANDLE = (-0.945, 1.012, 0.094, 0.145)  # y, z, width, height

def face_key(f):
    return tuple(sorted(tuple(round(c, 4) for c in v.co) for v in f.verts))

def reshade(bm, before, moved):
    """Corner normals of the faces that changed: smooth, split past 50 degrees.
    A corner that did not move keeps the one it had."""
    bm.normal_update()
    layer = bm.loops.layers.float_vector[NORMAL]
    for f in bm.faces:
        if face_key(f) in before:
            continue
        for l in f.loops:
            if l[layer].length > 0.5 and l.vert not in moved:
                continue
            total = Vector()
            for g in l.vert.link_faces:
                if g.normal.angle(f.normal, 0) < math.radians(50):
                    total += g.normal * g.calc_area()
            l[layer] = total.normalized() if total.length else f.normal

def add_solid(bm, rings, material, uv_at):
    """Closed solid through rings of the same length (first and last capped)."""
    uv, layer = bm.loops.layers.uv.active, bm.loops.layers.float_vector[NORMAL]
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    faces = [bm.faces.new((a[i], a[(i + 1) % len(a)], b[(i + 1) % len(a)], b[i])) for a, b in zip(vs, vs[1:]) for i in range(len(a))]
    faces += [bm.faces.new(vs[0][::-1]), bm.faces.new(vs[-1])]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.material_index, f.smooth = material, True
        for l in f.loops:
            l[uv].uv = uv_at
            l[layer] = (0, 0, 0)
    return faces

def fin(bm, at, material):
    # Low in front, tall at the back, leaning back: a shark fin 0.15 m long.
    x, y, z = at
    ring = lambda h, y0, y1, w: [(x + w * math.sin(a) * (0.35 + 0.65 * (math.cos(a) + 1) / 2 if math.cos(a) < 0 else 1),
                                  y + (y0 + y1) / 2 + (y1 - y0) / 2 * math.cos(a), z + h) for a in [math.tau * k / 8 for k in range(8)]]
    return add_solid(bm, [ring(-0.012, -0.085, 0.065, 0.026), ring(0.012, -0.07, 0.062, 0.021), ring(0.04, -0.01, 0.058, 0.011),
                          ring(0.062, 0.03, 0.056, 0.004)], material, PALETTE["black"])

def handle(bm, side, x, material):
    y, z, w, h = HANDLE
    ring = lambda dx, k: [(side * (x + dx), y + k * w / 2 * math.copysign(abs(math.cos(a)) ** 0.6, math.cos(a)),
                           z + k * h / 2 * math.copysign(abs(math.sin(a)) ** 0.75, math.sin(a))) for a in [math.tau * (i + .5) / 12 for i in range(12)]]
    return add_solid(bm, [ring(-0.02, 1), ring(0.008, 1), ring(0.018, 0.82)], material, PALETTE["black"])

def main():
    src, out, work = sys.argv[sys.argv.index("--") + 1:][:3]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    bm, materials = to_bmesh([o for o in bpy.data.objects if o.type == "MESH"])
    cab = next(i for i, m in enumerate(materials) if m.name == "Material.001")
    parts = next(i for i, m in enumerate(materials) if m.name == "PorterParts")
    before = {face_key(f) for f in bm.faces}

    # The glass sheets over the side windows.
    sheets = [isl for isl in islands(bm) if len(isl) in (128, 104) and
              all(f.material_index == parts and 0.45 < abs(v.co.x) < 0.8 and 1.15 < v.co.z < 1.78 for f in isl for v in f.verts)]
    assert len(sheets) == 4, [len(s) for s in sheets]
    bmesh.ops.delete(bm, geom=[f for s in sheets for f in s], context="FACES")

    # The roof cone: cut out, the roof closed flat, the fin in its place.
    cone = [v for v in bm.verts if 0.43 < v.co.x < 0.56 and -0.925 < v.co.y < -0.8 and v.co.z > 1.859 and
            all(f.material_index == cab for f in v.link_faces)]
    open_before = {e for e in bm.edges if e.is_boundary}
    bmesh.ops.delete(bm, geom=cone, context="VERTS")
    rim = [e for e in bm.edges if e.is_boundary and e not in open_before]
    filled = bmesh.ops.holes_fill(bm, edges=rim, sides=0)["faces"]
    filled = bmesh.ops.triangulate(bm, faces=filled)["faces"]
    uv = bm.loops.layers.uv.active
    for f in filled:
        if f.normal.z < 0:
            f.normal_flip()
        f.material_index = cab
        for l in f.loops:  # each corner as its neighbour across the old roof has it
            l[uv].uv = next((k[uv].uv for k in l.vert.link_loops if k.face not in filled), l[uv].uv)
    fin(bm, (0.489, -0.855, 1.866), parts)

    # The bumper's lower lip: one height per row, no notches, the fog lamp
    # columns flush with it.
    lip = lambda x: float(np.interp(abs(x), [0, 0.24, 0.325, 0.41, 0.49], [-2.553, -2.553, -2.541, -2.514, -2.478]))
    moved = set()
    for v in bm.verts:
        x, y, z = abs(v.co.x), v.co.y, v.co.z
        if y > -2.42 or not 0.35 < z < 0.43 or x > 0.5 or any(f.material_index != cab for f in v.link_faces):
            continue
        if 0.41 < x < 0.44:  # the gap between the column and the lamp's panel, closed
            v.co.y, v.co.z = lip(x) + 0.03, 0.384
        elif z > 0.405:
            v.co.y, v.co.z = lip(x), 0.419
        elif y < -2.475:
            v.co.y, v.co.z = lip(x) + 0.037, 0.387
        else:
            v.co.z = 0.380
        moved.add(v)

    # The old handle's bump, pressed flat; the new one on the door.
    for v in bm.verts:
        if abs(v.co.x) > 0.82 and -0.842 < v.co.y < -0.77 and 0.95 < v.co.z < 1.12:
            v.co.x = math.copysign(0.826, v.co.x)
            moved.add(v)
    for side in (1, -1):
        handle(bm, side, 0.826, parts)
    reshade(bm, before, moved)
    # Wipers: plain black rubber.
    for isl in islands(bm):
        if isl[0].material_index == cab and len(isl) < 400 and all(v.co.y < -2.1 and v.co.z > 1.1 for f in isl for v in f.verts):
            for f in isl:
                f.material_index = parts
                for l in f.loops:
                    l[uv].uv = PALETTE["black"]

    texture = next(n.image for n in materials[cab].node_tree.nodes if n.type == "TEX_IMAGE")
    a = pixels(texture)
    paint(bm, a, [f for f in bm.faces if f.material_index == cab])
    image = image_from("porter2-body", a, f"{work}/porter2-body.jpg")
    next(n for n in materials[cab].node_tree.nodes if n.type == "TEX_IMAGE").image = image

    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for name, sx, sy, x in (("fl", 1, -1, 0.715), ("fr", -1, -1, 0.715), ("rl", 1, 1, 0.7), ("rr", -1, 1, 0.7)):
        tyres = [isl for isl in islands(bm) if len(isl) == 728 and all(v.co.x * sx > 0 and v.co.y * sy > 0 for v in isl[0].verts)]
        faces = [f for isl in tyres for f in isl]
        at = [(min(v.co[i] for f in faces for v in f.verts) + max(v.co[i] for f in faces for v in f.verts)) / 2 for i in (1, 2)]
        one = bm.copy()
        one.faces.ensure_lookup_table()
        bm.faces.index_update()
        mine = {f.index for f in faces}
        bmesh.ops.delete(one, geom=[f for f in one.faces if f.index not in mine], context="FACES")
        to_object(one, f"wheel_{name}", materials, pivot=(sx * x, *at))
        bmesh.ops.delete(bm, geom=faces, context="FACES")
    to_object(bm, "porter2_body", materials)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_draco_mesh_compression_enable=False)

def paint(bm, a, faces):
    size = a.shape[0]
    hit, pos, nor = raster(bm, size, faces)
    ys, xs = np.nonzero(hit)
    p, n, c = pos[ys, xs], nor[ys, xs], a[ys, xs].copy()
    soft = 0.006  # m: half the width of an edge's blend, about one texel
    def put(mask, color, distance=None):
        k = np.where(mask, 1.0 if distance is None else np.clip(0.5 - distance / (2 * soft), 0, 1), 0)[:, None]
        c[:] = c * (1 - k) + np.array(color) * k
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    side, face = p[:, 1:3], np.stack([x, z], 1)
    housing = (x > 0.80) & (y < -1.8) & (z > 1.17)
    skin = (x > 0.5) & (n[:, 0] * np.sign(p[:, 0]) > 0.3) & ~housing

    # The windscreen's pillar, and the windscreen's own black edge.
    window = signed_distance(side, WINDOW)
    edge = np.interp(z, *zip(*SCREEN_SIDE)) - x  # > 0 on the glass
    front = (y < -1.5) & (y > -2.3) & (z > 1.19) & ~housing
    put(front & (z < 1.757) & (window > 0) & (edge < soft), WHITE, edge)
    top = np.interp(x, *zip(*SCREEN_TOP)) - z
    band = front & (n[:, 1] < -0.2) & (x < 0.63)
    put(band & (np.abs(top) < 0.016), WHITE)
    put(band & (top > -soft) & (top < 0.016), SEAL, -top)
    put(front & (x > 0.6) & (z < 1.742) & (edge > -soft) & (edge < 0.012), SEAL, -edge)
    # Smudges on the sides: round the old handle, under the quarter window, a
    # half-drawn flap, the lower corners. (y from, to, z from, to)
    for y0, y1, z0, z1 in ((-0.88, -0.75, 0.92, 1.145), (-0.841, -0.50, 1.205, 1.285), (-0.75, -0.59, 0.85, 0.96),
                           (-2.22, -1.95, 0.40, 0.47), (-0.64, -0.48, 0.43, 0.50)):
        put((x > 0.7) & ~housing & (y > y0) & (y < y1) & (z > z0) & (z < z1) & (n[:, 2] > -0.6), WHITE)
    # Side windows: white round them, then the seal, then the glass.
    gutter = z > np.where(y > -1.3, 1.778, 1.757)
    for shape, margin, keep in ((WINDOW, 0.022, y < -0.87), (QUARTER, 0.045, y > -0.841)):
        d = signed_distance(side, shape)
        put(skin & keep & (d > 0) & (d < margin) & ~gutter, WHITE)
        put(skin & keep & (d < soft), SEAL, d)
        put(skin & keep & (d < soft), GLASS, d + 0.013)
    # The door's rear line, one even stroke.
    line = np.full(len(p), 1e9)
    for (ay, az), (by, bz) in zip(DOOR_LINE, DOOR_LINE[1:]):
        t = np.clip(((y - ay) * (by - ay) + (z - az) * (bz - az)) / ((by - ay) ** 2 + (bz - az) ** 2), 0, 1)
        line = np.minimum(line, np.hypot(y - ay - t * (by - ay), z - az - t * (bz - az)))
    clear = skin & (signed_distance(side, QUARTER) > 0) & (window > 0) & ~gutter
    put(clear & (line < 0.014), WHITE)
    put(clear & (line < 0.01), LINE, line - 0.002)
    put((n[:, 2] > 0.6) & (z > 1.78) & (y < -0.6), WHITE)  # the roof, its wavering strokes too
    # Mirrors: white housing, black arm, dark glass to the rear.
    put(housing, WHITE)
    put(housing & (x < 0.828), BLACK)
    put(housing & (x > 0.828) & (n[:, 1] > 0.35), GLASS)

    # The bumper: the column, the fog lamp's opening, the lip.
    bumper = (y < -2.15) & (z < 0.66)
    fog, column = signed_distance(face, FOG), y < -2.50
    opening = np.maximum(fog, -2.50 - y)
    put(bumper & (fog > 0) & (fog < 0.03) & (x > 0.42), WHITE)
    put(bumper & column & (x > 0.39) & (x < 0.56) & (z > 0.42), WHITE)
    put(bumper & (opening < soft), BLACK, opening)
    low = np.interp(x, [0.30, 0.45, 0.68], [0.403, 0.389, 0.380])
    put(bumper & (z > low) & (z < np.where(x < 0.34, 0.448, 0.455)) & (n[:, 2] > -0.9), WHITE)
    put(bumper & (z > 0.3) & (z < low + soft), BLACK, z - low)
    plate = signed_distance(face, PLATE)
    put(bumper & (y < -2.47) & (plate < soft), GREY, plate)
    # Red that strayed into the wheel wells.
    put((c[:, 0] - c[:, 1] > 0.12) & (y > -2.2) & (z < 0.9), BLACK)
    a[ys, xs] = c
    despeckle(a)

def despeckle(a):
    """White paint loses its specks of grey; lines and everything dark stay."""
    white = (a.min(2) > 0.80).astype(np.float32)
    def blur(m):
        for axis in (0, 1):
            m = sum(np.roll(m, k, axis) for k in range(-4, 5)) / 9
        return m
    share = blur(white)
    mean = np.stack([blur(a[..., i] * white) for i in range(3)], -1) / np.maximum(share, 1e-6)[..., None]
    take = (white > 0) & (share > 0.5)
    a[take] = mean[take]

main()
