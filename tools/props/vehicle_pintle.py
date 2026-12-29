"""Refit the stock sentry's elevation bearing on the debadged truck.

python vehicle_pintle.py original/sentry-turret.glb output/sentry-turret.glb
"""
from pathlib import Path
import sys

import numpy as np

from vehicle_passengers import read_glb, write_glb


def main(src, dest):
    if src.resolve() == dest.resolve():
        raise ValueError('Keep the source GLB.')
    g, buffers = read_glb(src)
    for name in ('Elevation_Pivot', 'Turret_Yoke'):
        node = next(n for n in g['nodes'] if n['name'] == name)
        prim = g['meshes'][node['mesh']]['primitives'][0]
        acc = g['accessors'][prim['attributes']['POSITION']]
        index = g['accessors'][prim['indices']]
        xyz = np.frombuffer(buffers[acc['bufferView']], '<f4').reshape(-1, 3).copy()
        faces = np.frombuffer(buffers[index['bufferView']], '<u4').reshape(-1, 3).copy()
        assert len(np.unique(faces)) == len(xyz)  # independent triangles, flat normals
        if name == 'Elevation_Pivot':
            # Terminate on the receiver, clear of the yoke cheeks.
            x = xyz[:, 0]
            inner = np.isclose(abs(x), .2)
            if not inner.any():
                raise ValueError('Expected the stock elevation caps.')
            x[inner] = np.sign(x[inner]) * .0975
            xyz[:, 1:] = (xyz[:, 1:] - [1.845, 0]) * .60 + [1.845, 0]
            sections = [0, 40, 80]
            hidden = inner[faces].all(1)
        else:
            # Spindle, crosspiece and two uprights. End both uprights on
            # the crosspiece, removing the duplicate faces along its sides.
            sections = [0, 48, 60, 88, 116]
            legs = faces[60:].ravel()
            hidden = np.isclose(xyz[faces, 1], 1.465).all(1) & (np.arange(len(faces)) >= 60)
            xyz[faces[50:52], 0] *= .115/.2
            xyz[legs[np.isclose(xyz[legs, 1], 1.465)], 1] = 1.53
        # The original bearing and the rims of both cheeks face inward.
        # Fix winding AND normals on each convex solid before removing end caps.
        assert len(faces) == sections[-1]
        normals = g['accessors'][prim['attributes']['NORMAL']]
        ref = np.frombuffer(buffers[normals['bufferView']], '<f4').reshape(-1, 3).copy()
        for start, end in zip(sections, sections[1:]):
            part = faces[start:end]
            tri = xyz[part]
            center = (tri.min((0, 1)) + tri.max((0, 1))) / 2
            inward = ((tri.mean(1)-center) * ref[part[:, 0]]).sum(1) < 0
            ref[part[inward]] *= -1
            part[inward] = part[inward, ::-1]
        faces = faces[~hidden]
        acc.update(min=xyz.min(0).tolist(), max=xyz.max(0).tolist())
        buffers[acc['bufferView']] = xyz.tobytes()
        buffers[normals['bufferView']] = ref.tobytes()
        buffers[index['bufferView']] = faces.tobytes()
        index.update(count=faces.size, min=[int(faces.min())], max=[int(faces.max())])
        a, b, c = xyz[faces].transpose(1, 0, 2)
        n = np.cross(b-a, c-a)
        n /= np.linalg.norm(n, axis=1)[:, None]
        assert np.min((ref[faces[:, 0]] * n).sum(axis=1)) > .999
    write_glb(dest, g, buffers)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
