"""Cut working passenger doors in the game's Grandeur and Porter 2 GLBs.

Run outside the game with the 2026-12-13 vehicles (git 9606d2a4).
uv run --with numpy --with DracoPy==2.2.0 --with 'shapely>=2.1' tools/props/vehicle_passengers.py old/grandeur.glb new/grandeur.glb
The same command works for porter2.glb. Source and destination must differ.
"""
import json
import struct
import sys
from pathlib import Path

import DracoPy
import numpy as np
from shapely import Polygon, constrained_delaunay_triangles, get_parts

# As in vehicle_split.py, each outline follows the panel seam in the baked
# texture. Coordinates on the side elevation are (-z, height), in metres.
SEDAN = [(-.84, 1.003), (-.85, .82), (-.848, .67), (-.833, .38),
         (.221, .38), (.229, .95), (.245, 1.399), (-.31, 1.393), (-.37, 1.37)]
SEDAN_WINDOW = [(-.58, 1.043), (.16, 1.043), (.178, 1.335), (-.296, 1.335),
                (-.323, 1.326), (-.58, 1.128)]
BACK = [(.254, .38), (.912, .38), (.943, .50), (1.012, .595), (1.17, .725),
        (1.185, .76), (1.185, .94), (1.162, 1.023), (.862, 1.392), (.27, 1.398)]
BACK_WINDOW = [(.307, 1.043), (1.067, 1.043), (1.06, 1.07), (.844, 1.33), (.807, 1.335), (.307, 1.335)]
TRUCK = [(-2.22, 1.067), (-2.248, .605), (-2.24, .484), (-1.947, .484),
         (-1.882, .58), (-1.781, .666), (-1.658, .718), (-1.526, .729),
         (-1.397, .70), (-1.294, .641), (-1.232, .59), (-.95, .858), (-.884, .935),
         (-.862, 1.007), (-.844, 1.10), (-.844, 1.772), (-1.17, 1.783),
         (-1.39, 1.771), (-1.517, 1.756), (-1.64, 1.716), (-1.93, 1.465), (-2.16, 1.221)]
TRUCK_WINDOW = [(-1.955, 1.26), (-1.92, 1.19), (-1., 1.25), (-.986, 1.265),
                (-.98, 1.716), (-1.55, 1.714), (-1.613, 1.69), (-1.955, 1.40)]

# Hinge, skin, open window.
DOORS = {
    "grandeur": {
        "door_r": ((-.85, .8, .85), SEDAN, SEDAN_WINDOW),
        "door_rl": ((.85, .8, -.254), BACK, BACK_WINDOW),
        "door_rr": ((-.85, .8, -.254), BACK, BACK_WINDOW),
    },
    "porter2": {"door_r": ((-.81, .9, 2.248), TRUCK, TRUCK_WINDOW)},
}
EXT = "KHR_draco_mesh_compression"


def split_face(face, plane, region):
    """Clip a surface triangle in the side view and carry its UVs and normals."""
    original = Polygon(plane)
    if original.area < 1.e-11 or not original.intersects(region):
        return [face], []
    if region.covers(original):
        return [], [face]
    transform = np.c_[plane, np.ones(3)]

    def fragments(shape):
        out = []
        for tri in get_parts(constrained_delaunay_triangles(shape)):
            if tri.area < 1.e-11:
                continue
            coords = np.c_[np.asarray(tri.exterior.coords)[:3], np.ones(3)]
            weights = np.linalg.solve(transform.T, coords.T).T
            if np.linalg.det(weights) < 0:
                weights = weights[::-1]
            out.append(weights @ face)
        return out
    return fragments(original.difference(region)), fragments(original.intersection(region))


def panel(faces, corners, uv):
    for i in range(1, len(corners) - 1):
        xyz = np.array((corners[0], corners[i], corners[i + 1]))
        normal = np.cross(xyz[1] - xyz[0], xyz[2] - xyz[0])
        if np.linalg.norm(normal) > 1.e-10:
            normal /= np.linalg.norm(normal)
            faces.append(np.column_stack((xyz, np.tile(np.r_[normal, uv], (3, 1)))))


def frame(skin, body, inside, contour, sign, uv, opening=False):
    """Close the cut rim and recess the jamb. Both paints are double-sided."""
    edges = np.concatenate(skin)[:, :3]
    side = edges * np.array([sign, 1, 1])
    side = side[(side[:, 0] > .42) & (side[:, 0] < .882)]
    rim, back, jamb = [], [], []
    for z, h in contour:
        d = (side[:, 2] + z) ** 2 + (side[:, 1] - h) ** 2
        x = np.min(side[d < d.min() + .00003, 0])
        rim.append((sign * (x - .001), h, -z))
        back.append((sign * (x - .031), h, -z))
        jamb.append((sign * (x - .096), h, -z))
    for j in range(len(rim)):
        i = j - 1
        panel(inside, [rim[i], rim[j], back[j], back[i]], uv)
        if not opening:
            panel(body, [back[j], back[i], jamb[i], jamb[j]], uv)
    return back


def shape(body, name, car, lod):
    pivot, outline, window = DOORS[car][name]
    sign = np.sign(pivot[0])
    outer, glass = Polygon(outline), Polygon(window)
    door = {m: [] for m in body}
    palette = car == 'porter2' and not lod
    # Reuse the same jamb, dark cabin and lining swatches as vehicle_door.py.
    lining = max(body) if palette else min(body)
    dark = (.125, .375) if palette else (.375, .984375)
    border = (.125, .875) if palette else (.625, .984375)
    x0, y0, x1, y1 = outer.bounds
    for material in body:
        fixed, free = [], door[material]
        triangles = np.array(body[material])
        side = sign * triangles[:, :, 0].mean(axis=1)
        planes = triangles[:, :, [2, 1]] * [-1, 1]
        for f, plane, x in zip(triangles, planes, side):
            if (x < .4 or plane[:, 0].min() > x1 or plane[:, 0].max() < x0
                    or plane[:, 1].min() > y1 or plane[:, 1].max() < y0):
                fixed.append(f)
                continue
            # The original cabin extends from the driver's opening to a blind
            # panel at the other side. Its end wall must go with the window.
            if (name == 'door_r' and material == lining and np.max(f[:, 0]) < -.4
                    and np.max(np.abs(f[:, 6:8] - dark)) < .001):
                continue
            # Keep the wing mirror (including its stalk) on the moving frame.
            if name == 'door_r' and x > (.851 if palette else .882) and f[:, 1].mean() > .88:
                free.append(f)
                continue
            remaining, moving = split_face(f, plane, outer)
            fixed.extend(remaining)
            for piece in moving:
                if x > .835 or not glass.intersects(Polygon(piece[:, [2, 1]] * [-1, 1])):
                    free.append(piece)
                else:
                    free.extend(split_face(piece, piece[:, [2, 1]] * [-1, 1], glass)[0])
        body[material] = fixed
    skin = [f for part in door.values() for f in part]
    # The distant pickup also has TEXCOORD_1. Carry it through the new faces.
    if lod and car == 'porter2':
        border += border
    rim = frame(skin, body[lining], door[lining], outline, sign, border)
    sill = frame(skin, body[lining], door[lining], window, sign, border, True)
    inside = dict(zip(outline + window, rim + sill))
    for tri in get_parts(constrained_delaunay_triangles(Polygon(outline, [window]))):
        corners = [inside[q] for q in list(tri.exterior.coords)[:3]]
        panel(door[lining], corners if sign > 0 else corners[::-1], border)
    return door


def seats(body, truck, lod):
    """Small cushions and headrests visible through the rolled-down windows."""
    palette = truck and not lod
    fabric = (.125, .875) if palette else (.625, .984375)
    vinyl = (.875, .625) if palette else (.875, .984375)
    floor = (.125, .375) if palette else (.375, .984375)
    shell = body[max(body)]
    if truck and lod:
        fabric, vinyl, floor = fabric * 2, vinyl * 2, floor * 2

    def pad(x, y, z, w, h, d, lean, color):
        def corners(a):
            return [(x + b * w / 2, y + a * h, z - a * lean + c * d / 2)
                    for b, c in ((-1, -1), (-1, 1), (1, 1), (1, -1))]
        low, high = corners(0), corners(1)
        panel(shell, high, color)
        for i in range(4):
            panel(shell, [low[i-1], low[i], high[i], high[i-1]], color)

    if not truck:
        pad(0, .315, -.7, 1.46, .08, .92, 0, floor)
    for z in ([1.44] if truck else [.16, -.655]):
        y = .885 if truck else .58
        for x in [-.337, .337]:
            pad(x, y - .17, z, .567, .17, .53, 0, fabric)
            pad(x, y, z - .195, .55, .445, .11, .068, fabric)
            pad(x, y + .445, z - .27, .298, .176, .116, .021, vinyl)


def decode(buffers, mesh):
    body = {}
    for part in mesh['primitives']:
        ext = part['extensions'][EXT]
        payload = DracoPy.decode(buffers[ext['bufferView']])
        arrays = [payload.get_attribute_by_unique_id(ext['attributes'][key])['data'] for key in part['attributes']]
        body[part['material']] = np.column_stack(arrays).astype(float)[payload.faces]
    return body


def encode(g, buffers, template, parts, pivot=(0, 0, 0), name=None):
    mesh = dict(name=name, primitives=[]) if name else template
    for model in template['primitives']:
        mat = model['material']
        values = np.concatenate(parts[mat])
        values[:, :3] -= pivot
        values[:, 3:6] /= np.linalg.norm(values[:, 3:6], axis=1, keepdims=True).clip(min=1.e-8)
        points, indices = np.unique(values.round(7), axis=0, return_inverse=True)
        stream = DracoPy.encode(points[:, :3].copy(), indices.reshape(-1, 3).astype(np.uint32),
                               normals=points[:, 3:6].copy(), tex_coord=points[:, 6:8].copy(),
                               generic_attributes={3: points[:, 8:].astype('f')} if points.shape[1] > 8 else None,
                               compression_level=7, quantization_bits=16,
                               normal_quantization_bits=11, tex_coord_quantization_bits=14)
        result = DracoPy.decode(stream)
        if name:
            part = dict(material=mat, attributes={}, extensions={EXT: {'bufferView': len(buffers)}}, mode=4)
            for key, index in model['attributes'].items():
                part['attributes'][key] = len(g['accessors'])
                g['accessors'].append(g['accessors'][index].copy())
            part['indices'] = len(g['accessors'])
            g['accessors'].append(g['accessors'][model['indices']].copy())
            mesh['primitives'].append(part)
            buffers.append(stream)
        else:
            part = model
            buffers[part['extensions'][EXT]['bufferView']] = stream
        ids = {x['attribute_type']: x['unique_id'] for x in result.attributes}
        kind = {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 3, 'TEXCOORD_1': 4}
        part['extensions'][EXT]['attributes'] = {key: ids[kind[key]] for key in part['attributes']}
        for key, index in part['attributes'].items():
            acc = g['accessors'][index]
            acc['count'] = len(result.points)
            if key == 'POSITION':
                acc.update(min=result.points.min(axis=0).tolist(), max=result.points.max(axis=0).tolist())
        g['accessors'][part['indices']]['count'] = int(result.faces.size)
        print(mesh['name'], mat, len(result.faces), 'triangles')
    return mesh


def align(block, pad=b'\0'):
    return block + pad * (-len(block) % 4)


def read_glb(src):
    data = src.read_bytes()
    length = struct.unpack_from('<I', data, 12)[0]
    g = json.loads(data[20:20 + length])
    base = 28 + length
    binary = data[base:]
    buffers = [binary[v['byteOffset']:v['byteOffset'] + v['byteLength']] for v in g['bufferViews']]
    return g, buffers


def write_glb(dest, g, buffers):
    binary = bytearray()
    g['bufferViews'] = []
    for block in buffers:
        g['bufferViews'].append(dict(buffer=0, byteLength=len(block), byteOffset=len(binary)))
        binary += align(block)
    g['buffers'][0]['byteLength'] = len(binary)
    desc = align(json.dumps(g, separators=(',', ':')).encode(), b' ')
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(desc) + len(binary), len(desc), b'JSON')
    dest.write_bytes(header + desc + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def main(src, dest):
    if src.resolve() == dest.resolve():
        raise ValueError('Keep the source GLB.')
    g, buffers = read_glb(src)
    nodes = g['nodes']
    root = nodes[g['scenes'][0]['nodes'][0]]
    car = root['name']
    if any(n['name'] == 'door_r' for n in nodes):
        raise ValueError('Already split.')
    hinges = {name: dict(name=name, children=[], translation=pivot)
              for name, (pivot, _, _) in DOORS[car].items()}
    body = next(n for n in nodes if n['name'] == car + '_body')
    for lod, index in enumerate(body['children']):
        mesh = g['meshes'][nodes[index]['mesh']]
        parts = decode(buffers, mesh)
        for name, hinge in hinges.items():
            moved = shape(parts, name, car, lod)
            label = f'{name}_LOD{lod}'
            hinge['children'].append(len(nodes))
            nodes.append(dict(name=label, mesh=len(g['meshes'])))
            g['meshes'].append(encode(g, buffers, mesh, moved, hinge['translation'], label))
        seats(parts, car == 'porter2', lod)
        encode(g, buffers, mesh, parts)
    for hinge in hinges.values():
        root['children'].append(len(nodes))
        nodes.append(hinge)
    write_glb(dest, g, buffers)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
