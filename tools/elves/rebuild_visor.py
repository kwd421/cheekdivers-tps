"""Rebuild Allet's existing visor, preserving all other GLB payloads.

blender -b --python tools/elves/rebuild_visor.py -- before.glb after.glb report.json
The source is the cage4 version: 24-segment six-sided tubes and a 72-column
solid plate. Reuse its measured curves, tab ends, thickness and bar positions.
No scene import/export: nodes, transforms, materials, skin and clips stay exact.
"""
import collections
import copy
import hashlib
import json
import math
import struct
import sys
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
from mathutils.bvhtree import BVHTree


class GLB:
    def __init__(self, path):
        raw = Path(path).read_bytes()
        length = struct.unpack_from('<I', raw, 12)[0]
        self.j = json.loads(raw[20:20 + length])
        self.data = raw[28 + length:]

    def view(self, index):
        v = self.j['bufferViews'][index]
        start = v.get('byteOffset', 0)
        return self.data[start:start + v['byteLength']]

    def read(self, index):
        a = self.j['accessors'][index]
        assert 'sparse' not in a
        fmt = '<' + {'SCALAR': '', 'VEC2': '2', 'VEC3': '3', 'VEC4': '4'}[a['type']]
        fmt += {5126: 'f', 5123: 'H'}[a['componentType']]
        v = self.j['bufferViews'][a['bufferView']]
        stride = v.get('byteStride', struct.calcsize(fmt))
        data = self.view(a['bufferView'])
        return [struct.unpack_from(fmt, data, a.get('byteOffset', 0) + i * stride)
                for i in range(a['count'])]


def mean(points):
    return sum((Vector(p) for p in points), Vector()) / len(points)


class Geometry:
    def __init__(self):
        self.p, self.n, self.i = [], [], []

    def vertex(self, p, n):
        self.p.append(tuple(p))
        self.n.append(tuple(n))
        return len(self.p) - 1

    def face(self, indices):
        # Tessellate the concave stepped plate corners, too.
        polygon = [Vector(self.p[i]) for i in indices]
        lookup = {tuple(p): i for p, i in zip(polygon, indices)}
        for tri in tessellate_polygon([polygon]):
            a, b, c = [indices[v] if isinstance(v, int) else lookup[tuple(v)] for v in tri]
            normal = (Vector(self.p[b]) - Vector(self.p[a])).cross(Vector(self.p[c]) - Vector(self.p[a]))
            if normal.dot(mean([self.n[a], self.n[b], self.n[c]])) < 0:
                b, c = c, b
            assert normal.length > 1e-10, 'degenerate face'
            self.i.extend([a, b, c])

    def tube(self, source, start, segments, sides):
        # Recover exact rings from cage4's ordered six-sided tube vertices.
        rings = [source[start + k * 6:start + (k + 1) * 6] for k in range(segments + 1)]
        assert all(len(r) == 6 for r in rings)
        centers = [mean(r) for r in rings]
        base = len(self.p)
        chosen = list(range(0, segments + 1, 2)) if segments > 1 else [0, 1]
        for k in chosen:
            c = centers[k]
            u = Vector(rings[k][0]) - c
            v = (Vector(rings[k][1]) - c - u * .5) / math.sin(math.pi / 3)
            for s in range(sides):
                angle = s * math.tau / sides
                d = u * math.cos(angle) + v * math.sin(angle)
                self.vertex(c + d, d.normalized())
        for k in range(len(chosen) - 1):
            for s in range(sides):
                a = base + k * sides + s
                b = base + k * sides + (s + 1) % sides
                self.face([a, b, b + sides, a + sides])
        for end in [0, len(chosen) - 1]:
            n = (centers[0] - centers[1] if end == 0 else centers[-1] - centers[-2]).normalized()
            self.face([self.vertex(self.p[base + end * sides + s], n) for s in range(sides)])


def plate(positions, normals):
    inner, outer = collections.defaultdict(list), set()
    for p, n in zip(positions, normals):
        radial = n[0] * p[0] + n[2] * (p[2] + .025)
        if radial < -.1:
            inner[p].append(n)
        if radial > .1:
            outer.add(p)

    def row(y):
        # z+.04 keeps both slightly leaning tab ends on the same angular branch.
        result = sorted((p for p in inner if abs(p[1] - y) < 1e-6),
                        key=lambda p: math.atan2(p[2] + .04, p[0]))
        return result

    top, tab, bottom = row(.8915), row(.8165), row(.6415)
    assert (len(top), len(tab), len(bottom)) == (97, 97, 73)
    points, point_ids, faces = [], {}, []

    def add_face(poly):
        ids = []
        for p in poly:
            if p not in point_ids:
                point_ids[p] = len(points)
                points.append(p)
            ids.append(point_ids[p])
        faces.append(ids)

    # 18 full-height panels. Only the end edges split at the two short tabs.
    for k in range(0, 72, 4):
        poly = [bottom[k], bottom[k + 4]]
        if k == 68:
            poly.append(tab[84])
        poly.extend([top[12 + k + 4], top[12 + k]])
        if k == 0:
            poly.append(tab[12])
        add_face(poly)
    for k in [0, 6, 84, 90]:
        add_face([tab[k], tab[k + 6], top[k + 6], top[k]])
    for side, k in [(1, 0), (-1, 96)]:
        arc = sorted((p for p in inner if p[0] * side > 0 and p[2] < -.03), key=lambda p: p[1])
        assert len(arc) == 11
        add_face([tab[k]] + arc[1::2] + [top[k]])

    g = Geometry()
    for p in points:
        g.vertex(p, mean(inner[p]).normalized())
    for p in points:
        n = -mean(inner[p]).normalized()
        target = Vector(p) + n * .005
        match = min(outer, key=lambda q: (Vector(q) - target).length_squared)
        assert (Vector(match) - target).length < .001, 'plate layer mismatch'
        g.vertex(match, n)
    size = len(points)
    edges = collections.Counter()
    for f in faces:
        g.face(f)
        g.face([i + size for i in f])
        for a, b in zip(f, f[1:] + f[:1]):
            edges[tuple(sorted((a, b)))] += 1
    for (a, b), count in edges.items():
        assert count in (1, 2), 'non-manifold sheet'
        if count != 1:
            continue
        # Thickness walls get independent normals; the main sheet stays smooth.
        c = (Vector(g.p[a]) + Vector(g.p[b])) / 2
        adjacent = next(f for f in faces if a in f and b in f)
        inside = mean([g.p[i] for i in adjacent])
        n = (Vector(g.p[b]) - Vector(g.p[a])).cross(Vector(g.p[a + size]) - Vector(g.p[a])).normalized()
        if n.dot(c - inside) < 0:
            n.negate()
        g.face([g.vertex(g.p[i], n) for i in [a, b, b + size, a + size]])
    return g


def bolt(positions):
    # Eight meridians and four latitude intervals; same squashed sphere bounds.
    radii = [max(abs(p[k]) for p in positions) for k in range(3)]
    g = Geometry()
    for latitude in range(1, 4):
        phi = math.pi * latitude / 4
        for k in range(8):
            theta = math.tau * k / 8
            unit = (math.sin(phi) * math.cos(theta), math.cos(phi), math.sin(phi) * math.sin(theta))
            p = [unit[i] * radii[i] for i in range(3)]
            n = Vector([unit[i] / radii[i] for i in range(3)]).normalized()
            g.vertex(p, n)
    north = g.vertex((0, radii[1], 0), (0, 1, 0))
    south = g.vertex((0, -radii[1], 0), (0, -1, 0))
    for k in range(8):
        next_k = (k + 1) % 8
        g.face([north, k, next_k])
        g.face([south, 16 + k, 16 + next_k])
        for row in range(2):
            g.face([row * 8 + k, row * 8 + next_k, (row + 1) * 8 + next_k, (row + 1) * 8 + k])
    return g


def audit_geometry(g, positions, indices):
    # Count edges after welding duplicated shading/cap vertices. Each tube is
    # independently closed; intersections deliberately remain separate pieces.
    keys = [tuple(round(x, 6) for x in p) for p in g.p]
    edges = collections.Counter()
    for k in range(0, len(g.i), 3):
        tri = [keys[i] for i in g.i[k:k + 3]]
        assert len(set(tri)) == 3
        for a, b in zip(tri, tri[1:] + tri[:1]):
            edges[tuple(sorted((a, b)))] += 1
    assert all(n == 2 for n in edges.values()), 'open/non-manifold rebuilt surface'
    assert all(math.isfinite(x) for p in g.p + g.n for x in p)
    assert all(abs(Vector(n).length - 1) < 1e-5 for n in g.n)
    old_faces = [indices[k:k + 3] for k in range(0, len(indices), 3)]
    new_faces = [g.i[k:k + 3] for k in range(0, len(g.i), 3)]
    old_tree = BVHTree.FromPolygons(positions, old_faces, all_triangles=True)
    new_tree = BVHTree.FromPolygons(g.p, new_faces, all_triangles=True)
    # Vertex + triangle-centroid samples, in the mesh's unchanged local units.
    def distance(points, faces, tree):
        samples = list(points) + [mean([points[i] for i in f]) for f in faces]
        return max(tree.find_nearest(Vector(p))[3] for p in samples)
    return {'closedManifold': True,
            'maxSampleDeviationLocal': max(distance(positions, old_faces, new_tree),
                                           distance(g.p, new_faces, old_tree))}


def rebuild(src, dst, report_path):
    original = GLB(src)
    j = copy.deepcopy(original.j)
    replacements, changed_accessors, counts, geometry_audit = {}, set(), {}, {}

    def replace(index, rows, fmt):
        a = j['accessors'][index]
        assert not a.get('byteOffset', 0)
        changed_accessors.add(index)
        a['count'] = len(rows)
        if 'min' in a:
            a['min'] = [min(r[k] for r in rows) for k in range(len(rows[0]))]
            a['max'] = [max(r[k] for r in rows) for k in range(len(rows[0]))]
        replacements[a['bufferView']] = b''.join(struct.pack(fmt, *r) for r in rows)

    for m in j['meshes']:
        name = m['name']
        if name not in ['cage_frame', 'visor_rim', 'visor_plate.001', 'Sphere', 'Sphere.001']:
            continue
        assert len(m['primitives']) == 1
        p = m['primitives'][0]
        positions = original.read(p['attributes']['POSITION'])
        before = original.j['accessors'][p['indices']]['count'] // 3
        if name == 'cage_frame':
            assert len(positions) == 816
            g = Geometry()
            for k in range(4):
                g.tube(positions, k * 162, 24, 4)
            for k in range(7):
                g.tube(positions, 648 + k * 24, 1, 4)
        elif name == 'visor_rim':
            assert len(positions) == 162
            g = Geometry()
            g.tube(positions, 0, 24, 6)
        elif name == 'visor_plate.001':
            g = plate(positions, original.read(p['attributes']['NORMAL']))
        else:
            g = bolt(positions)
        indices = [r[0] for r in original.read(p['indices'])]
        geometry_audit[name] = audit_geometry(g, positions, indices)
        replace(p['attributes']['POSITION'], g.p, '<3f')
        replace(p['attributes']['NORMAL'], g.n, '<3f')
        if 'TEXCOORD_0' in p['attributes']:
            replace(p['attributes']['TEXCOORD_0'], [(0, 0)] * len(g.p), '<2f')
        replace(p['indices'], [(i,) for i in g.i], '<H')
        counts[name] = {'before': before, 'after': len(g.i) // 3}

    data = bytearray()
    for index, view in enumerate(j['bufferViews']):
        data.extend(b'\0' * (-len(data) % 4))
        payload = replacements.get(index, original.view(index))
        view['byteOffset'], view['byteLength'] = len(data), len(payload)
        data.extend(payload)
    data.extend(b'\0' * (-len(data) % 4))
    j['buffers'][0]['byteLength'] = len(data)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    raw = struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(data))
    raw += struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(data), b'BIN\0') + data
    Path(dst).write_bytes(raw)

    # Structural and byte-for-byte audit, including every untouched accessor,
    # animation, inverse bind matrix and embedded image.
    result = GLB(dst)
    for key in original.j:
        if key not in ['buffers', 'bufferViews', 'accessors']:
            assert original.j[key] == result.j[key], key
    for i, a in enumerate(original.j['accessors']):
        if i not in changed_accessors:
            assert a == result.j['accessors'][i]
    preserved = 0
    for i in range(len(j['bufferViews'])):
        if i not in replacements:
            assert original.view(i) == result.view(i), i
            preserved += 1
    totals = {k: sum(c[k] for c in counts.values()) for k in ['before', 'after']}
    assert totals['after'] <= 1000
    report = {'parts': counts, 'total': totals, 'geometryAudit': geometry_audit,
              'unchangedBufferViews': preserved,
              'preserved': ['nodes and hierarchy', 'all node rest transforms', 'mesh names and material bindings',
                            'materials', 'body geometry and weights', 'skins and inverse bind matrices', 'animations', 'textures'],
              'sourceSha256': hashlib.sha256(Path(src).read_bytes()).hexdigest(),
              'resultSha256': hashlib.sha256(raw).hexdigest(),
              'bytes': {'before': Path(src).stat().st_size, 'after': len(raw)}}
    Path(report_path).write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    rebuild(*sys.argv[sys.argv.index('--') + 1:])
