"""Rebuild the existing clothing size keys and shared secondary-motion channels on the two R41 rigs.
Run from the repository root with Python, NumPy and SciPy. Updates the two local design GLBs.
"""
import json
import struct
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates


class Model:
    def __init__(self, path):
        self.path = 'design/r41/' + path
        raw = Path(self.path).read_bytes()
        length = struct.unpack_from('<I', raw, 12)[0]
        self.doc = json.loads(raw[20:20+length])
        self.buffer = bytearray(raw[28+length:])
        self.meshes = {m['name']: m for m in self.doc['meshes']}

    def read(self, index):
        a = self.doc['accessors'][index]
        view = self.doc['bufferViews'][a['bufferView']]
        dtype = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        width = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
        return np.frombuffer(self.buffer, dtype, a['count']*width,
                             view.get('byteOffset', 0)+a.get('byteOffset', 0)).reshape(-1, width).copy()

    def update(self, index, values):
        a = self.doc['accessors'][index]
        view = self.doc['bufferViews'][a['bufferView']]
        data = np.asarray(values, dtype='<f4')
        assert a['componentType'] == 5126 and a['type'] == 'VEC3' and data.shape == (a['count'], 3)
        assert view.get('byteStride', 12) == 12 and a.get('byteOffset', 0) + data.nbytes <= view['byteLength']
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        self.buffer[start:start+data.nbytes] = data.tobytes()
        if 'min' in a:
            # Preserve equivalent signed zeros across different NumPy reductions.
            bounds = dict(min=data.min(0).tolist(), max=data.max(0).tolist())
            if any(a[key] != value for key, value in bounds.items()):
                a.update(bounds)

    def save(self):
        self.doc['buffers'][0]['byteLength'] = len(self.buffer)
        raw = json.dumps(self.doc, separators=(',', ':')).encode()
        raw += b' ' * (-len(raw) % 4)
        Path(self.path).write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 28+len(raw)+len(self.buffer),
                                    len(raw), b'JSON') + raw + struct.pack('<I4s', len(self.buffer), b'BIN\0') + self.buffer)


def smooth(x):
    t = np.clip(x, 0, 1)
    return t*t*(3-2*t)


def grid(p):
    x, y, z = p.T
    return np.array([np.clip(y-710, 0, 300), np.degrees(np.arctan2(abs(x), z))])


def envelope(model, primitives, key=None):
    # Sample radial sections in the same bind space (mm). Exclude the upper arms.
    outer = np.zeros((301, 91))
    for pr in primitives:
        p = model.read(pr['attributes']['POSITION']).astype(float)
        if key is not None:
            p += model.read(pr['targets'][key]['POSITION'])
        f = model.read(pr['indices']).reshape(-1, 3)
        tri = p[f]*1000
        x, y, z = tri.mean(1).T
        a, b, c = tri[(y > 705) & (y < 1010) & (z > 0) & (abs(x) < 150)].transpose(1, 0, 2)
        for i in range(9):
            for j in range(9-i):
                sample = a+(b-a)*(i/8)+(c-a)*(j/8)
                sample = sample[(sample[:, 2] > 0) & (abs(sample[:, 0]) < 146)]
                np.maximum.at(outer, tuple(grid(sample).round().astype(int)), np.hypot(sample[:, 0], sample[:, 2]))
    near = distance_transform_edt(outer == 0, return_distances=False, return_indices=True)
    return gaussian_filter(outer[tuple(near)], (9, 5))


def support(p):
    x, y, z = p.T
    return smooth((y-735)/53)*smooth((993-y)/55)*smooth((z-8)/55)*smooth((181-abs(x))/35)


def fit_field(source, target, medium):
    # Preserve ease at the centre seam where cloth bridges the two sides.
    ease = 6 + (19 if medium else 3)*np.exp(-((np.arange(301)[:, None]-145)/56)**2
                                            -(np.arange(91)[None, :]/13)**2)
    ratio = gaussian_filter(np.clip((target+ease)/source-1, -.48, 0), (10, 5))

    def field(p):
        _, y, z = p.T
        # Keep the waist straps and upper-arm surface out of the fitting cage.
        active = smooth((y-785)/47)
        front = smooth((z-63)/42)
        scale = map_coordinates(ratio, grid(p), order=1, mode='nearest')*support(p)
        scale *= active+(1-active)*front
        scale *= 1-smooth((y-875)/46)*(1-smooth((z-38)/48))
        # Keep the side seam anchored on the rib cage as front depth changes.
        side = smooth((abs(p[:, 0])-45)/70)
        return np.column_stack((p[:, 0]*scale*(1-.78*side), np.zeros(len(p)), p[:, 2]*scale))
    return field


def response(p):
    _, y, z = p.T
    # The armhole and the short diagonal faces along the piping stay anchored.
    return support(p)*smooth((z-70)/91)*smooth((972-y)/90)*smooth((y-742)/73)


def update_targets(model, mesh, fields):
    m = model.meshes[mesh]
    for pr in m['primitives']:
        p = model.read(pr['attributes']['POSITION']).astype(float)*1000
        normal = model.read(pr['attributes']['NORMAL']).astype(float)
        for name, field in fields.items():
            delta = field(p)
            # Transform split normals by inverse transpose, preserving hard edges and UV seams.
            jac = np.eye(3)+np.stack([(field(p+h)-field(p-h))/.1 for h in np.eye(3)*.05], axis=2)
            assert np.linalg.det(jac).min() > .02, (mesh, name, np.linalg.det(jac).min())
            n = np.einsum('ni,nij->nj', normal, np.linalg.inv(jac))
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-10)
            dn = n-normal
            dn[np.max(abs(dn), axis=1)<1e-6] = 0
            target = pr['targets'][m['extras']['targetNames'].index(name)]
            model.update(target['POSITION'], delta/1000)
            model.update(target['NORMAL'], dn)


def check_motion(model, mesh):
    # Each vertex adds the same XYZ displacement times its own scalar mask.
    # Thus the two moving edge terms are parallel, and the face cross product
    # is affine in XYZ. Its minimum projection over the displacement ball is
    # the rest projection minus the radius times the gradient norm.
    m = model.meshes[mesh]
    for pr in m['primitives']:
        def field(name):
            target = pr['targets'][m['extras']['targetNames'].index(name)]
            return model.read(target['POSITION']).astype(float)

        triangles = model.read(pr['indices']).reshape(-1, 3)

        def area(vertices):
            a, b, c = vertices[triangles].transpose(1, 0, 2)
            return np.cross(b-a, c-a)

        p = model.read(pr['attributes']['POSITION']).astype(float)
        flat, medium = field('CommonFlat'), field('ChestMedium')
        axes = [field('FitAxis'+axis) for axis in 'XYZ']
        for size in np.linspace(0, 1, 41):
            q = p + max(0, 1-2*size)*flat + (1-abs(2*size-1))*medium
            n = area(q)
            grad = np.stack([np.sum((area(q+v)-n)*n, axis=1) for v in axes])
            projection = np.sum(n*n, axis=1)-1.5*size*np.linalg.norm(grad, axis=0)
            assert np.all(projection > 0), (mesh, size, projection.argmin())


body = Model('common/common-body-armfit.glb')
outfit = Model('characters/renewa.glb')
base = body.meshes['CommonBody_LOD0']['primitives']
surface = [p for p in outfit.meshes['CommonBody_Fitted']['primitives']
           if outfit.doc['materials'][p['material']]['name'] in ('R41_skin', 'R41_suit')]
shell = envelope(outfit, surface)
size = {name: fit_field(shell, envelope(body, base, i), i == 0)
        for i, name in enumerate(['ChestMedium', 'CommonFlat'])}
live = {'FitAxis'+axis: (lambda p, a=a: response(p)[:, None]*a*10) for axis, a in zip('XYZ', np.eye(3))}
update_targets(body, 'CommonBody_LOD0', live)
check_motion(body, 'CommonBody_LOD0')
# Unused lanes must use joint zero. Keep every nonzero skin contribution intact.
for pr in (p for m in body.meshes.values() for p in m['primitives']):
    a = pr['attributes']
    j = body.read(a['JOINTS_0'])
    j[body.read(a['WEIGHTS_0']) == 0] = 0
    acc = body.doc['accessors'][a['JOINTS_0']]
    start = body.doc['bufferViews'][acc['bufferView']].get('byteOffset', 0)+acc.get('byteOffset', 0)
    body.buffer[start:start+j.nbytes] = j.tobytes()

for mesh in ('CommonBody_Fitted', 'Armor_Fine_black', 'Armor_Fine_edge'):
    update_targets(outfit, mesh, {**size, **live})
    check_motion(outfit, mesh)
body.save()
outfit.save()
