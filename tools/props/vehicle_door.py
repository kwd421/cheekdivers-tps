# Cuts a car's driver's door along an outline drawn on its side and builds
# what an open door shows: the door's rim and plain inner side, the frame
# round the opening, and a dark cabin behind it. Used by vehicle_split.py.
# Outlines are (y, z) in metres, seen from the driver's side (+x).
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from vehicle_mesh import NORMAL, signed_distance

THICK, FRAME = 0.065, 0.032  # m: the door under and above the belt
GAP, SWING, STOP = 0.006, 0.018, 0.028  # m: clearance to the frame, at the edge that swings past it, width of the frame's inner lip
BARY = [(i / 6, j / 6, (6 - i - j) / 6) for i in range(7) for j in range(7 - i)]  # spots on a triangle

def skin_x(tree, y, z, below, belt):
    """x of the car's side at (y, z), under what stands on it: trim low down,
    the mirror's arm and back from the belt up (its housing lies past `below`)."""
    x, first, last = below, None, None
    reach = 0.26 if z > belt - 0.06 else 0.06
    while True:
        hit = tree.ray_cast(Vector((x, y, z)), Vector((-1, 0, 0)))
        if not hit[0] or hit[0].x < 0.4 or (first is not None and hit[0].x < first - reach):
            return last if last is not None else first
        first = hit[0].x if first is None else first
        if hit[1].x > 0.25:
            last = hit[0].x
        x = hit[0].x - 1e-4

def along(outline):
    """Cumulative length at each outline point, and the total."""
    q = np.array(outline + outline[:1])
    steps = np.hypot(*np.diff(q, axis=0).T)
    return np.concatenate([[0], np.cumsum(steps)])

def param(outline, total, p):
    """Where on the outline (0..1) a point lies, and how far off it is."""
    best = (1e9, 0)
    for i, a in enumerate(outline):
        b = outline[(i + 1) % len(outline)]
        dy, dz = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((p[0] - a[0]) * dy + (p[1] - a[1]) * dz) / (dy * dy + dz * dz)))
        d = math.hypot(p[0] - a[0] - t * dy, p[1] - a[1] - t * dz)
        if d < best[0] - 1e-9:
            best = (d, (total[i] + t * (total[i + 1] - total[i])) / total[-1])
    return best[1], best[0]

def inset(outline, d):
    """The outline moved inwards by d (negative: outwards); counter-clockwise or not."""
    n, out = len(outline), []
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1]))
    s = 1 if area > 0 else -1
    for i, p in enumerate(outline):
        a, b = outline[i - 1], outline[(i + 1) % n]
        u, v = Vector((p[0] - a[0], p[1] - a[1])).normalized(), Vector((b[0] - p[0], b[1] - p[1])).normalized()
        nu, nv = Vector((-u.y, u.x)) * s, Vector((-v.y, v.x)) * s
        m = nu + nv
        k = min(2.0, 2 / max(m.length_squared, 1e-6))
        out.append((p[0] + m.x * k * d, p[1] + m.y * k * d))
    return out

def cut(bm, outline, tree, mirror, belt):
    """New edges along the outline through the side's faces; returns the door's faces."""
    def outer(f):
        c = f.calc_center_median()
        x = skin_x(tree, c.y, c.z, mirror, belt)
        return x is not None and x > 0.4 and x - 0.03 < c.x < mirror + 0.01
    for i, a in enumerate(outline):
        b = outline[(i + 1) % len(outline)]
        lo = (min(a[0], b[0]) - 1e-4, min(a[1], b[1]) - 1e-4)
        hi = (max(a[0], b[0]) + 1e-4, max(a[1], b[1]) + 1e-4)
        faces = []
        for f in bm.faces:
            ys, zs = [v.co.y for v in f.verts], [v.co.z for v in f.verts]
            if max(ys) < lo[0] or min(ys) > hi[0] or max(zs) < lo[1] or min(zs) > hi[1] or max(v.co.x for v in f.verts) < 0.4:
                continue
            if outer(f):
                faces.append(f)
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        d = Vector((0, b[0] - a[0], b[1] - a[1])).normalized()
        bmesh.ops.bisect_plane(bm, geom=geom, dist=2e-4, plane_co=Vector((0, *a)), plane_no=Vector((0, -d.z, d.y)))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    inside = lambda c: signed_distance(np.array([[c.y, c.z]]), outline)[0] < 0
    out = []
    for f in bm.faces:
        c = f.calc_center_median()
        near = c.x > mirror - 0.005 and signed_distance(np.array([[c.y, c.z]]), outline)[0] < 0.25 and c.z > 0.75
        if near or (c.x > 0.4 and outer(f) and inside(c)):
            out.append(f)
    return out

def rim_loop(bm, door, outline):
    """The cut's vertices in order round the outline: [(t, position)]."""
    total, door = along(outline), set(door)
    edges = []
    for f in door:
        if f.normal.x < 0.25:  # trim's ends and the skin's folds: bridged over
            continue
        for e in f.edges:
            if any(g not in door for g in e.link_faces) or e.is_boundary:
                if all(param(outline, total, (v.co.y, v.co.z))[1] < 0.004 for v in e.verts):
                    edges.append(e)
    links = {}
    for e in set(edges):
        for v in e.verts:
            links.setdefault(v, []).append(e.other_vert(v))
    t = {v: param(outline, total, (v.co.y, v.co.z))[0] for v in links}
    # Chains from end to end, put in order of where they lie; small cracks in
    # the skin are bridged that way.
    left, chains = set(links), []
    while left:
        ends = [v for v in left if len([w for w in links[v] if w in left]) < 2]
        v = min(ends or left, key=lambda q: t[q])
        chain = []
        while v is not None:
            chain.append(v)
            left.discard(v)
            step = [w for w in links[v] if w in left]
            v = min(step, key=lambda q: abs(((t[q] - t[v] + 0.5) % 1) - 0.5)) if step else None
        turn = sum(((t[b] - t[a] + 0.5) % 1) - 0.5 for a, b in zip(chain, chain[1:]))
        chains.append(chain if turn >= 0 else chain[::-1])
    chains.sort(key=lambda c: t[c[0]])
    out = []
    for c in chains:
        for v in c:
            if not out or (v.co - out[-1][1]).length > 1e-4:
                out.append((t[v], v.co.copy()))
    return out

class Builder:
    """Adds plain faces to a bmesh, one swatch each, shaded flat or (`lit`)
    all as if they faced one way, so a sheet of triangles looks like one."""
    def __init__(self, bm, swatch):
        self.bm, self.swatch = bm, swatch
        self.uv, self.normal = bm.loops.layers.uv.active, bm.loops.layers.float_vector[NORMAL]
        self.count = 0

    def tri(self, points, color, facing=None, lit=None):
        a, b, c = [Vector(p) for p in points]
        n = (b - a).cross(c - a)
        if n.length < 1e-9:
            return
        if facing is not None and n.dot(facing) < 0:
            b, c, n = c, b, -n
        f = self.bm.faces.new([self.bm.verts.new(p) for p in (a, b, c)])
        material, uv = self.swatch(color)
        f.material_index = material
        for l in f.loops:
            l[self.uv].uv, l[self.normal] = uv, lit or n.normalized()
        self.count += 1

    def band(self, one, two, color, towards, lit=None):
        """Triangles between two closed loops [(t, position)], facing the side
        `towards(middle)` points to."""
        one, two = sorted(one, key=lambda p: p[0]), sorted(two, key=lambda p: p[0])
        n, m, i, j = len(one), len(two), 0, 0
        at = lambda loop, k: loop[k % len(loop)][0] + k // len(loop)
        while i < n or j < m:
            if j >= m or (i < n and at(one, i + 1) <= at(two, j + 1)):
                tri = (one[i % n][1], one[(i + 1) % n][1], two[j % m][1])
                i += 1
            else:
                tri = (one[i % n][1], two[(j + 1) % m][1], two[j % m][1])
                j += 1
            mid = sum((Vector(p) for p in tri), Vector()) / 3
            self.tri(tri, color, towards(mid), lit)

    def sheet(self, loop, holes, x_at, color_at, facing):
        """A flat-ish sheet inside a (y, z) loop, its x given by x_at(y, z)."""
        points = [Vector(p) for p in loop] + [Vector(p) for h in holes for p in h]
        edges, base = [], 0
        for ring in [loop] + holes:
            edges += [(base + k, base + (k + 1) % len(ring)) for k in range(len(ring))]
            base += len(ring)
        verts, _, faces, *_ = delaunay_2d_cdt(points, edges, [], 1, 1e-6)
        for f in faces:
            c = sum((verts[k] for k in f), Vector((0, 0))) / len(f)
            for k in range(1, len(f) - 1):
                self.tri([(x_at(*verts[q]), *verts[q]) for q in (f[0], f[k], f[k + 1])], color_at(c), facing, facing)

def trim_inside(door, side):
    """What reaches in behind the door's skin goes: a mirror's foot, folds."""
    door.normal_update()
    deep = [f for f in door.faces if min(v.co.x - side(v.co.y, v.co.z) for v in f.verts) < -0.02]
    if deep:
        x = float(np.median([side(v.co.y, v.co.z) for f in deep for v in f.verts])) - 0.015
        geom = deep + list({e for f in deep for e in f.edges}) + list({v for f in deep for v in f.verts})
        bmesh.ops.bisect_plane(door, geom=geom, dist=1e-5, plane_co=(x, 0, 0), plane_no=(1, 0, 0))
        bmesh.ops.triangulate(door, faces=[f for f in door.faces if len(f.verts) > 3])
    gone = []
    for f in door.faces:
        c = f.calc_center_median()
        x = side(c.y, c.z)
        if c.x < x - 0.014 or (f.normal.x < -0.3 and c.x < x + 0.01):
            gone.append(f)
    bmesh.ops.delete(door, geom=gone, context="FACES")

def build(bm, spec, swatch):
    """Splits the door off bm. Returns the door's bmesh and the pivot."""
    outline, belt, mirror = spec["outline"], spec["belt"], spec["mirror"]
    tree = BVHTree.FromBMesh(bm)
    faces = cut(bm, outline, tree, mirror, belt)
    loop = rim_loop(bm, faces, outline)
    total = along(outline)
    door = bm.copy()
    bm.faces.index_update()
    mine = {f.index for f in faces}
    door.faces.ensure_lookup_table()
    bmesh.ops.delete(door, geom=[f for k, f in enumerate(door.faces) if k not in mine], context="FACES")
    bmesh.ops.delete(bm, geom=faces, context="FACES")
    # x of the cut edge at a height, for the parts behind it: the skin itself.
    def side(y, z):
        x = skin_x(tree, y, z, mirror, belt)
        return x if x is not None and x > 0.4 else 0.75
    depth = lambda z: THICK if z < belt - 0.02 else FRAME if z > belt + 0.03 else THICK + (FRAME - THICK) * (z - belt + 0.02) / 0.05
    centre = (sum(p[0] for p in outline) / len(outline), sum(p[1] for p in outline) / len(outline))
    outwards = lambda m: Vector((0, m.y - centre[0], m.z - centre[1]))
    inwards = lambda m: -outwards(m)
    coarse = spec["inner"]  # the outline with fewer points, for what lies behind
    def ring(d, dx, swing=None):
        pts = inset(coarse, d)
        if swing:  # the edge away from the hinge first moves back as it comes out
            pts = [q if c[0] - q[0] > 0.6 * d else p for c, p, q in zip(coarse, pts, inset(coarse, swing))]
        return [(param(outline, total, p)[0], Vector((side(*inset(coarse, max(d, 0.004))[k]) - dx(p[1]), *p))) for k, p in enumerate(pts)]

    # The door: its rim, and the inner side with the window in it.
    trim_inside(door, side)
    b = Builder(door, swatch)
    back = ring(GAP, depth, SWING)
    b.band(loop, back, "paint", outwards)
    flat = [tuple(p[1].yz) for p in back]
    x_of = {tuple(round(q, 5) for q in p[1].yz): p[1].x for p in back}
    def inner_x(y, z):
        return x_of.get((round(y, 5), round(z, 5)), side(y, z) - depth(z))
    window = spec["window"]
    in_window = lambda c: signed_distance(np.array([[c.x, c.y]]), window)[0] < 0
    b.sheet(flat, [window], inner_x, lambda c: "glass" if in_window(c) else "panel", Vector((-1, 0, 0)))
    # The frame: straight in from the cut, then a lip the door closes against.
    old = list(bm.faces)
    c = Builder(bm, swatch)
    deep = lambda z: depth(z) + 0.012
    jamb = ring(0.0, deep)
    lip = ring(STOP, deep)
    c.band(loop, jamb, "paint", inwards)
    c.band(jamb, lip, "paint", lambda m: Vector((1, 0, 0)))
    # The cabin: a dark hollow from the lip across to the far side.
    far = [(t, Vector((-(p.x - 0.10), p.y, p.z))) for t, p in lip]
    c.band(lip, far, "dark", inwards, Vector((1, 0, 0)))
    at = {tuple(round(q, 5) for q in p.yz): p.x for _, p in far}
    c.sheet([tuple(p.yz) for _, p in far], [], lambda y, z: at.get((round(y, 5), round(z, 5)), -0.5), lambda _: "dark", Vector((1, 0, 0)))
    # Nothing of the old car stands in the hollow (a wheel arch's top).
    lip_shape = [tuple(p.yz) for _, p in lip]
    inside = []
    for f in old:
        corners = [v.co for v in f.verts]
        spots = [sum((c * w for c, w in zip(corners, ws)), Vector()) for ws in BARY]
        within = signed_distance(np.array([q.yz[:] for q in spots]), lip_shape) < -0.004
        if any(k and -(side(q.y, q.z) - 0.095) < q.x for k, q in zip(within, spots)):
            inside.append(f)
    cleared = f"{len(inside)} ({sum(f.calc_area() for f in inside):.2f} m2)"
    bmesh.ops.delete(bm, geom=inside, context="FACES")
    front = [p for _, p in loop if p.y < min(q.y for _, q in loop) + spec.get("edge", 0.03)]
    pivot = Vector((max(p.x for p in front), min(p.y for p in front), spec["pivot_z"]))
    print("DOOR skin", len(mine), "built", b.count, "frame and cabin", c.count, "cut points", len(loop), "cleared", cleared, "pivot", [round(q, 3) for q in pivot])
    return door, pivot

def swing_gap(body, door, pivot, angles):
    """Door triangles that pass through the body at each opening angle."""
    tree = BVHTree.FromBMesh(body)
    out = []
    for a in angles:
        turned = door.copy()
        bmesh.ops.rotate(turned, verts=turned.verts, cent=pivot, matrix=Matrix.Rotation(-a, 3, "Z"))
        pairs = BVHTree.FromBMesh(turned).overlap(tree)
        turned.faces.ensure_lookup_table()
        where = [turned.faces[i].calc_center_median() for i, _ in pairs]
        out.append((round(a, 2), len(pairs), [tuple(round(q, 2) for q in p) for p in where[:3]]))
        turned.free()
    return out
