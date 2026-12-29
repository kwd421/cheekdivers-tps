"""Unbadge the passenger-door GLBs from 6cf42155 and sharpen their trim.
Use vehicle_passengers.py's Python environment and the same two arguments.
All swatches sample the existing atlases. No new textures, nodes or materials.
"""
import sys
from pathlib import Path

import numpy as np
from shapely import box

from vehicle_passengers import decode, encode, panel, read_glb, split_face, write_glb

PAINT, BLACK = (.125, .984375), (.375, .984375)


def patch(faces, axes, bounds, test, uv):
    """Reassign just the printed portion of a baked panel to matching paint."""
    region = box(*bounds)
    bounds = region.bounds
    plane = faces[:, :, axes]
    hit = test(faces[:, :, :3].mean(axis=1).T)
    hit &= (plane.max(axis=1) > bounds[:2]).all(axis=1)
    hit &= (plane.min(axis=1) < bounds[2:]).all(axis=1)
    out = list(faces[~hit])
    for tri, projected in zip(faces[hit], plane[hit]):
        keep, fill = split_face(tri, projected, region)
        out.extend(keep)
        for f in fill:
            f[:, 6:] = uv
            out.append(f)
    return np.asarray(out)


def truck(body, f, lod):
    # Near badges, letter outlines and their backing are separate islands.
    x, y, z = f[:, :, :3].transpose(2, 0, 1)
    if not body:
        if not lod:
            letters = (y > 1.09) & (y < 1.18) & (z > .88) & (z < 1.17)
            return f[~letters.all(axis=1)]
        return patch(f, (2, 1), (.87, 1.087, 1.17, 1.18),
                     lambda xyz: abs(xyz[0]) > .79, PAINT * 2)
    badges = ((abs(x) < .14) & (y > .77) & (y < .97)
              & (((z > 2.473) & (z < 2.481)) | ((z < -2.569) & (z > -2.576))))
    if not lod:
        letters = (abs(x) < .16) & ((abs(z - 2.5735) < .001) | (abs(z + 2.514) < .001))
        # The load rating is also raised lettering over an unmarked tailgate.
        rating = (x > -.7) & (x < -.4) & (y > .85) & (y < .94) & (z < -2.56)
        return f[~(badges | letters | rating).all(axis=1)]
    # Keep the physical blank plates at distance too.
    plates = (abs(z - 2.5704) < .0005) | (abs(z + 2.511) < .0005)
    f[plates.all(axis=1), :, 6:] = PAINT * 2
    f = patch(f[~badges.all(axis=1)], (0, 1), (-.12, .762, .12, .908),
              lambda xyz: xyz[2] > 2.4, (.7091, .3408) * 2)
    return patch(f, (0, 1), (-.71, .798, .16, .982), lambda xyz: xyz[2] < -2.5, (.1882, .5189) * 2)


def sedan(f, lod):
    x, y, z = f[:, :, :3].transpose(2, 0, 1)
    ornament = (abs(x) < .055) & (y > .925) & (z > 2.18) & (z < 2.22)
    f = f[~ornament.all(axis=1)]
    # Flat black trunk trim either side of the lock.
    for side in (-1, 1):
        f = patch(f, (0, 1), (.297 * side, .879, .665 * side, .926),
                  lambda xyz: xyz[2] < -2.22, (.9028, .4858) if lod else (.7024, .5730))
    # Replace the script on the centre slat with a recessed dark grille.
    f = patch(f, (0, 1), (-.33, .653, .33, .829), lambda xyz: xyz[2] > 2.19, BLACK)
    out = list(f)
    chrome = (.8091, .7183) if lod else (.6526, .8655)
    shade = (.0813, .7493)
    # Two horizontal chrome slats with turned-under lips and dark supports.
    for y in [.703, .765]:
        z = 2.285 - (y - .703) * .106
        strip(out, [(-.335, y, z-.007), (-.18, y, z), (.18, y, z), (.335, y, z-.007)],
              .012, chrome)
        if not lod:
            strip(out, [(-.33, y-.011, z-.007), (-.18, y-.011, z), (.18, y-.011, z),
                        (.33, y-.011, z-.007)], .01, shade)
    if not lod:
        for x in np.arange(-.28, .30, .08):
            dz = max(0, abs(x)-.18) * .042
            strip(out, [(x, .653, 2.285-dz), (x, .829, 2.266-dz)], .007, (.7024, .573))
        for s in (-1, 1):
            strip(out, [(s*.375, .654, 2.274), (s*.721, .654, 2.258),
                        (s*.721, .814, 2.248), (s*.375, .814, 2.263)], .007, chrome, loop=True)
            strip(out, [(s*.728, .658, 2.259), (s*.728, .817, 2.247)], .009, BLACK)
            strip(out, [(s*.796, .63, -2.308), (s*.73, .63, -2.335),
                        (s*.28, .63, -2.354), (0., .63, -2.354)], .008, chrome)
            strip(out, [(s*.46, .638, -2.344), (s*.46, .806, -2.334)], .007, BLACK)
    return out


def strip(out, points, width, uv, side=0, loop=False):
    """Narrow fitted metal / rubber profiles with mitred bends, in metres."""
    p = np.array(points)
    axis = [side, 0, 0] if side else [0, 0, 1]
    direction = np.diff(p, axis=0, append=p[:1] if loop else p[-1:] * 2 - p[-2:-1])
    edge = np.cross(axis, direction)
    edge /= np.linalg.norm(edge, axis=1)[:, None]
    prev = np.roll(edge, 1, axis=0)
    if not loop:
        prev[0] = edge[0]
    offset = (edge + prev) * (.5 * width / (1 + (prev * edge).sum(axis=1)))[:, None]
    for i in range(0 if loop else 1, len(p)):
        panel(out, [p[i-1]-offset[i-1], p[i]-offset[i], p[i]+offset[i], p[i-1]+offset[i-1]], uv)


def door_trim(f, name, s, pickup):
    out = list(f)
    if pickup:
        strip(out, [(s*x, y, z) for x, y, z in [
            (.773, 1.191, 2.068), (.790, 1.174, 1.92), (.805, 1.199, 1.556),
            (.818, 1.228, 1.001), (.817, 1.25, .976), (.791, 1.4, .973),
            (.756, 1.55, .97), (.706, 1.732, .97), (.692, 1.74, 1.348),
            (.677, 1.727, 1.551), (.689, 1.69, 1.613), (.721, 1.578, 1.772),
            (.749, 1.429, 1.941)]], .017, (.875, .875), s, True)
        strip(out, [(s*x, y, z) for x, y, z in [
            (.795, .999, 2.212), (.817, 1.0, 1.924), (.837, 1.0, 1.568), (.838, 1., 1.045)
        ]], .012, (.375, .875), s)
        strip(out, [(s*x, y, z) for x, y, z in [
            (.695, 1.763, .845), (.761, 1.55, .845), (.806, 1.349, .845), (.832, 1.1, .845),
            (.832, 1.006, .863), (.839, .936, .887), (.839, .858, .954), (.852, .665, 1.156)
        ]], .008, (.875, .625), s)
    else:
        # Each strip follows its own hinge and leaves the window clear.
        frame = ([(.722, 1.019, -.283), (.722, 1.019, -1.091), (.712, 1.045, -1.115),
                  (.609, 1.337, -.871), (.601, 1.357, -.838), (.601, 1.357, -.29)]
                 if name in ('door_rr', 'door_rl') else
                 [(.717, 1.019, .739), (.719, 1.019, -.186), (.599, 1.357, -.21),
                  (.599, 1.357, .316), (.606, 1.344, .353), (.712, 1.044, .734)])
        strip(out, [(s*x, y, z) for x, y, z in frame], .014, (.6526, .8655), s, True)
    return out


def truck_trim(f):
    out = list(f)
    seal, silver = (.875, .875), (.375, .875)
    for s in (-1, 1):
        strip(out, [(x*s, y, z) for x, y, z in [
            (.503, .729, 2.446), (.511, .877, 2.44), (.53, .955, 2.429),
            (.588, 1.011, 2.397), (.69, 1.065, 2.311), (.717, 1.042, 2.314),
            (.731, .926, 2.367), (.734, .819, 2.386), (.732, .736, 2.39)]], .011, seal, loop=True)
        strip(out, [(s*.518, .879, 2.44), (s*.59, .878, 2.42), (s*.727, .881, 2.385)], .012, silver)
        strip(out, [(s*.704, 1.211, 2.216), (s*.683, 1.411, 2.055), (s*.652, 1.63, 1.809),
                    (s*.626, 1.74, 1.678), (s*.442, 1.748, 1.695), (0, 1.754, 1.73)], .014, seal)
    strip(out, [(-.529, .945, 2.428), (-.25, .945, 2.457), (0, .945, 2.462),
                (.25, .945, 2.457), (.529, .945, 2.428)], .008, (.875, .625))
    for y in (.493, .537):
        strip(out, [(-.335, y, 2.51), (0, y, 2.524), (.335, y, 2.51)], .012, seal)
    return out


def main(src, dest):
    if src.resolve() == dest.resolve():
        raise ValueError('Keep the source GLB.')
    g, buffers = read_glb(src)
    nodes = g['nodes']
    car = nodes[g['scenes'][0]['nodes'][0]]['name']
    if car not in ('porter2', 'grandeur') or not any(n['name'] == 'door_r' for n in nodes):
        raise ValueError('Expected a passenger-door vehicle.')
    for node in nodes:
        name = node['name']
        if name == car or 'children' not in node:
            continue
        body = name == car + '_body'
        wheel = name.startswith('wheel_')
        if wheel and car == 'porter2':
            continue
        pivot = np.asarray(node.get('translation', [0., 0., 0.]))
        for lod, index in enumerate(node['children']):
            mesh = g['meshes'][nodes[index]['mesh']]
            # Leave the tyre and the near truck's paint shell byte-for-byte intact.
            part = mesh['primitives'][0 if wheel else -1]
            mesh = dict(mesh, primitives=[part])
            mat = part['material']
            f = decode(buffers, mesh)[mat]
            f[:, :, :3] += pivot
            if wheel:
                cap = np.linalg.norm(f[:, :, 6:8] - .5, axis=-1).max(axis=1) < .064
                f[cap, :, 6:8] = (.65, .5)
            elif car == 'porter2':
                f = truck(body, f, lod)
                if not lod:
                    f = truck_trim(f) if body else door_trim(f, name, np.sign(pivot[0]), True)
            elif body:
                f = sedan(f, lod)
            elif not lod:
                f = door_trim(f, name, np.sign(pivot[0]), False)
            else:
                continue
            encode(g, buffers, mesh, {mat: f}, pivot)
    write_glb(dest, g, buffers)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
