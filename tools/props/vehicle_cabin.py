"""Open the windows of the debadged vehicles and install the steering wheel.
Input: vehicle_trim.py outputs from 2608a6a0. Same Python environment / CLI.
"""
import sys
from pathlib import Path

import numpy as np
from shapely import Polygon

from vehicle_passengers import (SEDAN_WINDOW, TRUCK_WINDOW, decode, encode,
                                panel, read_glb, split_face, write_glb)


# Contours measured on the two bodies, in metres. The truck's quarter
# lights are just behind its doors. Keep the wipers and load guard intact.
def symmetric(half):
    return Polygon(half + [(-x, y) for x, y in half[::-1]])


FRONT = {
    'grandeur': symmetric([(.31, 1.035), (.628, 1.013), (.52, 1.343),
                           (.497, 1.365), (.307, 1.387)]),
    'porter2': symmetric([(.623, 1.261), (.676, 1.28), (.62, 1.684),
                           (.6, 1.701), (.385, 1.713)]),
}
REAR = {
    'grandeur': symmetric([(.293, 1.058), (.58, 1.038), (.459, 1.321),
                           (.436, 1.335), (.332, 1.353)]),
    'porter2': symmetric([(.488, 1.25), (.526, 1.277), (.526, 1.63),
                           (.5, 1.662)]),
}
QUARTER = Polygon([(-.795, 1.275), (-.74, 1.286), (-.678, 1.335),
                   (-.668, 1.668), (-.677, 1.7), (-.803, 1.694)])
SIDE = {'grandeur': Polygon(SEDAN_WINDOW), 'porter2': Polygon(TRUCK_WINDOW)}


def cut(faces, profile, axis, select, glass=None):
    """Separate the curved skin from its frame. Discard the old inner sheet."""
    uv = faces[:, :, [2, 1]] * [-1, 1] if axis == 0 else faces[:, :, :2]
    bounds = profile.bounds
    hit = select & (uv.max(axis=1) > bounds[:2]).all(1) & (uv.min(axis=1) < bounds[2:]).all(1)
    solid = list(faces[~hit])
    for tri, plane in zip(faces[hit], uv[hit]):
        rest, pane = split_face(tri, plane, profile)
        solid.extend(rest)
        if glass is not None:
            glass.extend(pane)
    return np.asarray(solid)


def open_windows(f, car, lod, mat, door, glass):
    truck = car == 'porter2'
    trim = truck and lod == 0 and mat == 1
    if door:
        # The mirror and the inner card have a different projection from the
        # pane. Cut its lining too, without a second layer of tinted glass.
        side = f[:, :, 0].mean(1)
        inner = (f[:, :, 7].min(1) > .977) if not trim else np.ones(len(f), bool)
        f = cut(f, SIDE[car], 0, (side < .83) & inner)
        if not trim:
            x, y, z = f[:, :, :3].mean(1).T
            # The truck mirror is confined to the forward corner. Farther
            # back the curved pane bulges past that mirror's mounting plane.
            pane = (z < 1.8) | (x < .805 - .211 * (y - 1.2)) if truck else x < .78
            f = cut(f, SIDE[car], 0, pane, glass)
        return f

    # The original doorway opened onto a closed recess the width of the
    # car. Retain the low footwell; remove the two walls and false ceiling.
    dark = [.125, .375] if trim else [.375, .984375]
    blind = np.max(np.abs(f[:, :, 6:8] - dark), axis=(1, 2)) < .001
    blind &= (np.ptp(f[:, :, 0], axis=1) > .83) & (f[:, :, 1].max(1) > (1.18 if truck else .99))
    f = f[~blind]
    if not trim:
        # Do not touch the inner jamb or the liner that meets it.
        front = f[:, :, 2].mean(1) > (1.54 if truck else .28)
        f = cut(f, FRONT[car], 2, front & (f[:, :, 7].min(1) < .977), glass)
    if not truck:
        return cut(f, REAR[car], 2, f[:, :, 2].mean(1) < -1.11, glass)

    if not trim:
        f = cut(f, QUARTER, 0, np.abs(f[:, :, 0].mean(1)) > .61, glass)
    # Three overlapping layers on the rear of the pickup. Remove the two
    # flat inserts, then use the rear skin as the single continuous pane.
    if lod:
        insert = np.max(np.abs(f[:, :, 2]-.468), 1) < .003
        f = cut(f, REAR[car], 2, insert)
    z = f[:, :, 2].mean(1)
    return cut(f, REAR[car], 2, (z > .43) & (z < .65), None if trim else glass)


def block(out, center, size, color, pitch=0):
    box = np.array([[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1],
                    [-1, -1, 1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]]) * (.5 * np.array(size))
    if pitch:
        c, s = np.cos(pitch), np.sin(pitch)
        box[:, 1:] = box[:, 1:] @ [[c, s], [-s, c]]
    box += center
    for face in [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]]:
        panel(out, box[face], color)


def controls(parts, truck, lod, wheel):
    """A shallow dash on the body; the rim, hub and spokes move together."""
    dark, trim = ((.125, .375), (.125, .875)) if truck and not lod else ((.375, .984375), (.625, .984375))
    if lod and truck:
        dark, trim = dark * 2, trim * 2
    x, height, z = wheel
    y = 1.155 if truck else .855
    body = parts[max(parts)]
    block(body, (0, y-.062, z+.255), (1.37, .143, .291), trim)
    block(body, (0, y+.011, z+.25), (1.38, .028, .31), dark)
    block(body, (x, (y+height)/2-.012, z+.077), (.071, .08, np.hypot(.145, height-y)),
          dark, np.arctan2(height-y, .145))
    block(body, (x, y+.043, z+.158), (.352, .053, .103), dark)
    if lod:
        return
    for side in [-1, 1]:
        block(body, (.582 * side, y-.045, z+.106), (.121, .045, .015), dark)


def handwheel(truck):
    out = []
    rubber, spoke = ((.125, .375), (.125, .875)) if truck else ((.375, .984375), (.625, .984375))
    def ring(a):
        return [(np.cos(a) * (.147 + .016*np.cos(b)), np.sin(a) * (.147 + .016*np.cos(b)), .016*np.sin(b))
                for b in np.arange(6) * np.pi / 3]
    prev = ring(0)
    for a in np.arange(1, 21) * np.pi / 10:
        at = ring(a)
        for j in range(6):
            panel(out, [prev[j-1], at[j-1], at[j], prev[j]], rubber)
        prev = at
    block(out, (0, 0, 0), (.29, .03, .025), spoke)
    block(out, (0, -.076, 0), (.03, .143, .025), spoke)
    block(out, (0, 0, 0), (.114, .075, .048), rubber)
    return out


def main(src, dest):
    if src.resolve() == dest.resolve():
        raise ValueError('Keep the debadged source GLB.')
    g, buffers = read_glb(src)
    nodes = g['nodes']
    car = nodes[g['scenes'][0]['nodes'][0]]['name']
    truck = car == 'porter2'
    if car not in FRONT or any(n['name'] == 'steering' for n in nodes):
        raise ValueError('Expected an unconverted truck or saloon.')
    wheel = [.295, 1.23, 1.777] if truck else [.255, .954, .497]
    pane = len(g['materials'])
    g['materials'].append(dict(name='CabGlass', alphaMode='BLEND', pbrMetallicRoughness=dict(
        baseColorFactor=[.055, .091, .126, .27], roughnessFactor=.12, metallicFactor=0)))
    body = next(n for n in nodes if n['name'] == car + '_body')
    for node in [body, next(n for n in nodes if n['name'] == 'door_l')]:
        door = node is not body
        pivot = np.asarray(node.get('translation', [0., 0., 0.]))
        for lod, index in enumerate(node['children']):
            mesh = g['meshes'][nodes[index]['mesh']]
            parts, glass = decode(buffers, mesh), []
            for mat, f in parts.items():
                f[:, :, :3] += pivot
                parts[mat] = open_windows(f, car, lod, mat, door, glass)
            if not door:
                parts = {m: list(f) for m, f in parts.items()}
                controls(parts, truck, lod, wheel)
                if not lod:
                    steering = dict(primitives=[mesh['primitives'][-1]])
            encode(g, buffers, mesh, parts, pivot)
            template = dict(primitives=[dict(mesh['primitives'][0], material=pane)])
            added = encode(g, buffers, template, {pane: glass}, pivot, 'CabGlass')
            mesh['primitives'].extend(added['primitives'])
    # The column leans towards the windscreen. Its child turns in the XY
    # plane, carrying two palm targets in exactly the rim's frame.
    mat = steering['primitives'][0]['material']
    body['children'].append(len(nodes))
    nodes.append(dict(name='column', translation=wheel, rotation=[np.sin(.13), 0, 0, np.cos(.13)],
                      children=[len(nodes)+1]))
    # The common head must clear the headliner at full steering lock.
    driver = [wheel[0], .408, 1.46] if truck else [wheel[0], .108, .18]
    nodes.append(dict(name='steering', mesh=len(g['meshes']), extras=dict(
        driver=driver, driverScale=.84, headScale=.96 if truck else .84,
        grips=[[.137, .053, 0], [-.137, .053, 0]])))
    g['meshes'].append(encode(g, buffers, steering, {mat: handwheel(truck)}, name='steering'))
    write_glb(dest, g, buffers)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
