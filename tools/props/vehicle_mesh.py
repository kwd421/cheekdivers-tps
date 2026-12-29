# Shared by the vehicle tools (vehicle_split.py, vehicle_bake.py,
# porter2_clean.py), run inside Blender: meshes as bmesh with each corner's
# normal in a float layer (so a cut interpolates it), textures as float
# arrays, and painting a texture by where its texels lie on the car.
# Blender frame: +x the driver's side, -y the front, z up.
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix

NORMAL = "corner_normal"
# Plain colours for added parts (door rims, inner side, cabin): a strip along
# the bottom of a baked texture, sRGB 0..1.
STRIP = 1 / 32
SWATCHES = ("paint", "dark", "panel", "glass")
SWATCH = {
    "grandeur": dict(paint=(0.075, 0.078, 0.086), dark=(0.05, 0.05, 0.055), panel=(0.11, 0.11, 0.12), glass=(0.22, 0.25, 0.29)),
    "porter2": dict(paint=(0.925, 0.933, 0.95), dark=(0.05, 0.05, 0.055), panel=(0.118, 0.118, 0.125), glass=(0.224, 0.227, 0.247)),
}

def swatch_uv(name):
    return ((SWATCHES.index(name) + 0.5) / len(SWATCHES), STRIP / 2)

def to_bmesh(objects, weld=1e-5):
    """Objects in world space as one welded bmesh; its material list."""
    bm, materials = bmesh.new(), []
    for o in objects:
        me = o.data.copy()
        me.transform(o.matrix_world)
        normals = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", normals)
        slots = []
        for m in me.materials:
            if m not in materials:
                materials.append(m)
            slots.append(materials.index(m))
        first = len(bm.faces)
        bm.from_mesh(me)
        layer = bm.loops.layers.float_vector.get(NORMAL) or bm.loops.layers.float_vector.new(NORMAL)
        bm.faces.ensure_lookup_table()
        i = 0
        for f in bm.faces[first:]:
            f.material_index = slots[f.material_index] if slots else 0
            for l in f.loops:
                l[layer] = Vector(normals[i:i + 3])
                i += 3
        bpy.data.meshes.remove(me)
    if weld:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
    return bm, materials

def to_object(bm, name, materials, parent=None, pivot=(0, 0, 0)):
    """A bmesh as an object whose origin is the pivot, its corner normals kept."""
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    layer = bm.loops.layers.float_vector.get(NORMAL)
    normals = [tuple(l[layer].normalized() if l[layer].length > 1e-6 else f.normal) for f in bm.faces for l in f.loops]
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name)
    for m in materials:
        me.materials.append(m)
    bm.to_mesh(me)
    me.attributes.remove(me.attributes[NORMAL])
    me.normals_split_custom_set(normals)
    me.transform(Matrix.Translation(-Vector(pivot)))
    o = bpy.data.objects.new(name, me)
    o.location = pivot
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    return o

def islands(bm):
    seen = set()
    for f0 in bm.faces:
        if f0 in seen:
            continue
        found, stack = [], [f0]
        seen.add(f0)
        while stack:
            f = stack.pop()
            found.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen:
                        seen.add(g)
                        stack.append(g)
        yield found

# --- textures -------------------------------------------------------------

def pixels(image):
    """(h, w, 3) sRGB values 0..1, row 0 at v = 0."""
    a = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(a)
    return a.reshape(image.size[1], image.size[0], 4)[..., :3].copy()

def image_from(name, a, path, quality=93):
    """A new sRGB image of the array, saved as JPEG at path."""
    h, w = a.shape[:2]
    im = bpy.data.images.new(name, w, h)
    im.pixels.foreach_set(np.concatenate([np.clip(a, 0, 1), np.ones((h, w, 1))], 2).astype(np.float32).ravel())
    im.file_format = "JPEG"
    im.filepath_raw = path
    im.save(quality=quality)
    loaded = bpy.data.images.load(path)
    loaded.name = name
    return loaded

def raster(bm, size, faces=None, grow=1.0):
    """Where each texel lies on the mesh: (covered, position, normal)."""
    uv, layer = bm.loops.layers.uv.active, bm.loops.layers.float_vector.get(NORMAL)
    hit, pos, nor = np.zeros((size, size), bool), np.zeros((size, size, 3)), np.zeros((size, size, 3))
    for f in faces if faces is not None else bm.faces:
        ls = f.loops
        for k in range(1, len(ls) - 1):
            tri = (ls[0], ls[k], ls[k + 1])
            t = np.array([l[uv].uv[:] for l in tri]) * size - 0.5
            p, n = np.array([l.vert.co[:] for l in tri]), np.array([l[layer][:] for l in tri])
            lo = np.maximum(np.floor(t.min(0) - grow).astype(int), 0)
            hi = np.minimum(np.ceil(t.max(0) + grow).astype(int), size - 1)
            e1, e2 = t[1] - t[0], t[2] - t[0]
            det = e1[0] * e2[1] - e1[1] * e2[0]
            if abs(det) < 1e-9 or (hi < lo).any():
                continue
            X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
            dx, dy = X - t[0, 0], Y - t[0, 1]
            b, c = (dx * e2[1] - dy * e2[0]) / det, (e1[0] * dy - e1[1] * dx) / det
            edge = grow * max(np.linalg.norm(e1), np.linalg.norm(e2), np.linalg.norm(e2 - e1)) / abs(det)
            within = (b >= -edge) & (c >= -edge) & (b + c <= 1 + edge)
            inside = (b >= 0) & (c >= 0) & (b + c <= 1)
            take = within & (inside | ~hit[Y, X])
            w = np.stack([1 - b - c, b, c], -1)[take]
            pos[Y[take], X[take]], nor[Y[take], X[take]] = w @ p, w @ n
            hit[Y[take], X[take]] = True
    return hit, pos, nor

def signed_distance(p, polygon):
    """Distance of points (n, 2) to a closed outline, negative inside."""
    q = np.asarray(polygon, float)
    a, b = q, np.roll(q, -1, 0)
    best, inside = np.full(len(p), 1e9), np.zeros(len(p), bool)
    for (ax, ay), (bx, by) in zip(a, b):
        dx, dy = bx - ax, by - ay
        s = np.clip(((p[:, 0] - ax) * dx + (p[:, 1] - ay) * dy) / max(dx * dx + dy * dy, 1e-12), 0, 1)
        best = np.minimum(best, np.hypot(p[:, 0] - ax - s * dx, p[:, 1] - ay - s * dy))
        crosses = (ay > p[:, 1]) != (by > p[:, 1])
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= crosses & (p[:, 0] < (bx - ax) * (p[:, 1] - ay) / (by - ay) + ax)
    return np.where(inside, -best, best)

def rounded(polygon, radius, steps=5):
    """The outline with each corner an arc of (up to) the radius."""
    q, out = [np.array(p, float) for p in polygon], []
    for i, p in enumerate(q):
        a, b = q[i - 1] - p, q[(i + 1) % len(q)] - p
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = a / la, b / lb
        half = math.acos(max(-1, min(1, float(a @ b)))) / 2
        if half > math.radians(82):
            out.append(tuple(p))
            continue
        cut = min(radius / math.tan(half), la * 0.45, lb * 0.45)
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple((1 - t) ** 2 * (p + a * cut) + 2 * t * (1 - t) * p + t * t * (p + b * cut)))
    return out
