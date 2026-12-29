"""Pack supplied R41 soldiers, the field Taida and their held equipment.
Run from the game root. The supplied art sources are in design/r41.
uv run --with numpy --with pillow --with meshoptimizer==0.2.30a0 tools/rig/pack-r41.py
"""
from pathlib import Path

import numpy as np
from PIL import Image
from r41_glb import FieldAsset, atlas, rigid_level, simplify


def taida():
    f = FieldAsset("taida")
    old = f.doc["nodes"]
    # Retain the supplied 77 bone indices and inverse binds. All source
    # primitives share this skin. Keep the beret on the officer at every distance.
    assert all(n["skin"] == 0 for n in old if "mesh" in n)
    f.out["nodes"] = old[:77] + [dict(name="CommonRig", children=[76])]
    f.out["scenes"][0]["nodes"] = [77]
    paints = {2, 3, 4, 25, 26, 32, 33, 44}
    body, rgb = atlas(f, set(range(45)) - paints, 2048, False)
    sheet, rgba = atlas(f, paints, 1024, True)
    materials = {
        "Kit": f.material("Uniform", body),
        "Beret": f.material("Beret", body, brocade=True),
        "Head": f.material("Head", body, lit="face"),
        "Eye": f.material("Eye", sheet, alpha=True, lit="none", iris=True, order=2),
    }
    # Back to front in the same draw so another soldier cannot sort in
    # between the eyes and the glass. Non-pupil vertices stay outside
    # the spiral by construction. Keep the same beret on both field
    # levels. Its curved top barely clears the hair cap in profile.
    batches = {"Kit": ["Kit", "Hair"], "Head": ["Head", "Mouth"], "Beret": ["Beret"],
               "Eye": ["Blush", "Eye", "Lid", "Lens"]}
    for level in [0, 1, 2]:
        groups = {k: [] for batch in batches.values() for k in batch}
        for n in old:
            if "mesh" not in n:
                continue
            m, name = f.doc["meshes"][n["mesh"]], n["name"]
            for prim in m["primitives"]:
                mat = prim["material"]
                # Under forty pixels, lace tips, metal fasteners, narrow
                # webbing and piping fall inside the existing dark trim.
                if level == 2 and mat in {10, 18, 29, 30, 31, 35, 40, 41, 42, 43}:
                    continue
                ids, a = f.source(prim, m)
                p, uv = a["POSITION"], a.get("TEXCOORD_0", np.full((len(a["POSITION"]), 2), .5))
                group = "Kit"
                if name == "Beret":
                    group = name
                elif name.startswith("Hair"):
                    group = "Hair"
                elif name.startswith(("CommonHead", "Ear.", "wall", "socket")):
                    group = "Head"
                elif name.startswith("blush"):
                    group = "Blush"
                    # Clearance from the coarser cheek, including the rim
                    # of the paint as it rides the cheek in the wind.
                    a["POSITION"] = p + [0, 0, [.0015, .004, .009][level]]
                elif name.startswith("facedecal"):
                    group = "Mouth"
                elif name.startswith("iris"):
                    group = "Eye"
                    a["_IRIS"] = (uv - [.37, .59]) / [.28, .314]
                elif name.startswith(("brow", "lash")):
                    group = "Lid"
                elif name.startswith("Visor | lens"):
                    group = "Lens"
                start, size = (rgba if mat in paints else rgb)[mat]
                a["TEXCOORD_0"] = (start + size * uv) / (1024 if mat in paints else 2048)
                # The lashes descend to a narrow curve. Keep the original
                # gaze keys, expanding their travel only with the eyes open.
                if group == "Eye" or name.startswith("lash"):
                    x, y, z = p.T
                    close = np.zeros_like(p)
                    close[:, 1] = (1.066 - y) * (.994 if group == "Eye" else .81) + .012 * ((abs(x)-.14)/.12)**2
                    close[:, 2] = .009 if group == "Eye" else .004
                    a["pose.blinkL" if name.endswith("-1") else "pose.blinkR"] = close
                if name.startswith("brow"):
                    turn = np.zeros_like(p)
                    turn[:, 1] = (abs(p[:, 0]) - .095) * .17
                    a["pose.intent"] = turn
                ratio = {"Head": [.38, .077, .027], "Hair": [.27, .042, .023], "Mouth": [1, .25, .125],
                         "Lens": [.25, .04, .016], "Lid": [.30, .075, .022], "Blush": [.24, .06, .02],
                         "Eye": [.25, .045, .021], "Beret": [.35, .09, .09]}.get(group, [.27, .036, .014])[level]
                if name.startswith("Fingerless"):
                    ratio = [.86, .15, .045][level]
                elif name == "Hair | chignon":
                    # Keep the twisted rear knot continuous where it meets
                    # the cap, even in a ten-pixel overhead silhouette.
                    ratio = [.34, .098, .083][level]
                elif mat == 5:
                    ratio = [.72, .15, .052][level]
                detail = min(level, 1) if group == "Beret" else level
                groups[group].append(simplify(ids, a, ratio, [.024, .096, .17][detail], group))
        for key, names in batches.items():
            parts = [part for group in names for part in groups[group]]
            f.mesh(key + "_LOD" + str(level), parts, materials[key])
    f.save()


def face_patch(ids, attrs, mask, far, lips, pupil, compact):
    """The older elves' eyes and lips are printed on their heads. Split
    only their original triangles so the paint follows the new keys.
    Interpolate their original UVs and keep the original skin seam."""
    mx, my, rx, ry = pupil
    p = attrs["POSITION"]
    front = (mask[ids, 0].max(1) > .5) & (p[ids, 2].max(1) > .1)
    surface = [tuple(map(int, tri)) for tri in ids[front]]
    xyz = list(map(tuple, p))
    split, added, triangles = {}, [], []

    def size(i, j):
        x, y, z = xyz[i]
        a, b, c = xyz[j]
        if min(z, c) < .09:
            return 0
        # Smallest sampling interval along the very thin mouth, wider at
        # the eye. Keep the helmet, jaw and cheeks coarse.
        w = max(abs(x), abs(a))
        if min(abs(x), abs(a)) < .038 and min(y, b) < lips + .0195 and max(y, b) > lips - .0195:
            limit = (.010 if compact else .0035) if far else (.003 if compact else .0019)
        elif w > .039 and min(abs(x), abs(a)) < mx + .079 and max(y, b) > my-.065 and min(y, b) < my+.069:
            limit = (.046 if compact else .025) if far else .013
        else:
            return 0
        return max(abs(x-a) * .52, abs(y-b)) / limit

    while surface:
        i, j, k = surface.pop()
        length, a, b, c = max((size(a, b), a, b, c) for a, b, c in [(i, j, k), (j, k, i), (k, i, j)])
        if length <= 1:
            triangles.append((i, j, k))
            continue
        key = min(a, b), max(a, b)
        if key not in split:
            split[key] = len(xyz)
            added.append(key)
            xyz.append(tuple((v+w)*.5 for v, w in zip(xyz[a], xyz[b])))
        v = split[key]
        surface.extend([(a, v, c), (v, b, c)])
    # These facial elements ride the Head bone; keep the original edge
    # weights at the boundary of the mask, including neck transitions.
    keys = ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")
    fields = {k: np.vstack([attrs[k], np.zeros((len(added), attrs[k].shape[1]), attrs[k].dtype)]) for k in keys}
    for h, (a, b) in enumerate(added, len(p)):
        for k, values in fields.items():
            values[h] = values[a] if k in ("JOINTS_0", "WEIGHTS_0") else (values[a] + values[b]) / 2
    unique, index = np.unique(np.array(triangles), return_inverse=True)
    face = {k: v[unique] for k, v in fields.items()}
    xyz = face["POSITION"]
    x, y, z = xyz.T
    u, forward = abs(x), (z > .113)
    def fade(t):
        t = np.clip(t, 0, 1)
        return t*t*(3-2*t)
    jaw = fade((.082-u)/.054) * fade((.047-abs(y-lips))/.038) * forward
    arc = np.minimum(1, (x/.017)**2)
    lip = np.clip((y-lips)/.0035, -1, 1)
    def pose(key, dx, dy, dz):
        face["pose." + key] = np.stack(np.broadcast_arrays(dx, dy, dz), axis=-1)
    for name, width, rise, size_y in [("grin", .4, .007, .001), ("laugh", .7, .01, .009),
                                      ("shout", 1.02, .001, .022), ("hurt", .26, -.008, .002), ("relief", -.21, .004, 0)]:
        dx = np.clip(x, -.018, .018) * jaw * width
        dy = jaw * (rise * (arc-.36) + lip * size_y * (1-.51*arc))
        pose(name, dx, dy, -dx * x * 3.1 + dy * .11)
    y = y - (my - 1.038)
    eyes = fade((mx+.085-u)/.035) * fade((u-.016)/.036) * forward
    band = eyes * fade((y-.97)/.022) * fade((1.1-y)/.02)
    pose("intent", 0, eyes * fade((y-1.052)/.04) * fade((1.14-y)/.024) * (u-.11)*.22, 0)
    face["_IRIS"] = np.stack(((u-mx)/rx, (y-1.038)/ry), axis=-1)
    for side, sign in [("L", -1), ("R", 1)]:
        on = sign * x > 0
        pose("cheek" + side, 0, on*forward*fade((.082-abs(y-.965))/.058)*fade((u-.052)/.08)*.013, 0)
        lid = np.interp(y, [.945, .985, 1.08, 1.104], [0, .069, -.024, 0], left=0, right=0)
        pose("blink" + side, 0, eyes * on * lid, 0)
    for name, dx, dy in [("Left", -.009, 0), ("Right", .009, 0), ("Up", 0, .005), ("Down", 0, -.005)]:
        pose("gaze" + name, dx * band, dy * band, -.45 * np.sign(x) * dx * band)
    return ids[~front], (index.reshape(-1, 3).astype("I"), face)


def field_colours(image):
    """Retain the field model's UV seams, buckle, piping, hair, eyes and cheeks.
    Anchor the old cloth and headset to the supplied R41 paint samples.
    RGB medians in the original UV charts, before any lighting or grading.
    """
    pixels = np.asarray(image.convert("RGB")).astype("f")
    r, g, b = np.moveaxis(pixels, -1, 0)
    # Helmet, armour and trouser swatches from Allet, Layze and the officer.
    # Piecewise translation keeps the contrast inside each paint.
    value = np.array([0, 55, 93, 140, 184, 223, 255])
    colors = np.array([[0, 0, 0], [49, 40, 50], [69, 62, 69], [128, 114, 121],
                       [179, 168, 164], [212, 201, 197], [255, 255, 255]])
    cloth = np.stack([np.interp(g, value, c) for c in colors.T], axis=-1).astype("f")
    weight = np.clip((25 - (r - g)) / 8, 0, 1) * np.clip((233 - g) / 14, 0, 1)
    # Old cyan earpiece strip -> the anodised amber of the R41 comms.
    amber = np.clip((b - r - 13) / 24, 0, 1)[..., None]
    dye = np.array([232, 157, 49], "f") * (g[..., None] / 248)
    pixels += (cloth - pixels) * weight[..., None]
    pixels += (dye - pixels) * amber
    return Image.fromarray(np.clip(np.rint(pixels), 0, 255).astype("B"))


def infantry(name, lips, pupil, base=None):
    f = FieldAsset(name, raw=Path(base).read_bytes() if base else None)
    textures = []
    for i in range(min(3, len(f.doc["textures"]))):
        pic = f.image(i)
        if base:
            pic = field_colours(pic)
        textures.append(f.texture(pic, i == 2))
    materials = []
    for i, m in enumerate(f.doc["materials"]):
        source = m["pbrMetallicRoughness"]
        tex = source.get("baseColorTexture", {}).get("index")
        materials.append(f.material(m["name"], None if tex is None else textures[tex], source.get("baseColorFactor"),
                                    m.get("alphaMode") == "BLEND", brocade=bool(base) or m["name"] == "Monatium_Field_Kit"))
    for node in f.doc["nodes"][:]:
        if "mesh" not in node:
            continue
        m = f.doc["meshes"][node["mesh"]]
        primitive = m["primitives"][0]
        ids, a = f.source(primitive, m)
        mat = primitive["material"]
        if node["name"].startswith("Elf_LOD"):
            mask = f.read(primitive["attributes"]["_TOONFACE"])
            ids, patch = face_patch(ids, a, mask, mat == 1, lips, pupil, name != "allet")
            face = f.material("Face", textures[mat], lit="face", iris=True, open=True)
            f.mesh("Face_LOD" + str(mat), [patch], face)
        f.mesh(node["name"], [(ids, a)], materials[mat], "skin" in node, node)
    f.save()


def characters():
    taida()
    # Lip line and iris centres sampled in metres on each of the three
    # original textured faces. Only the officer has a separate hair cap.
    infantry("allet", .9535, (.101, 1.038, .044, .048))
    infantry("layze", .960, (.132, 1.062, .062, .065))
    infantry("taida-field", .9295, (.119, 1.046, .050, .048), "design/r41/characters/taida-field.glb")


def armoury(name):
    f = FieldAsset(name, "equipment")
    node, = f.doc["nodes"]
    mesh = f.doc["meshes"][node["mesh"]]
    # Retain the creator's grip, trigger, scope, muzzle and panel geometry.
    # Bake the Blender-axis conversion for Helios into all three levels.
    multi = len(mesh["primitives"]) > 1
    if multi:
        ids = {p["material"] for p in mesh["primitives"]}
        textures = {}
        for layer in ("color", "mr", "normal", "glow"):
            textures[layer], positions = atlas(f, ids, 1024, False, layer)
        m = {"name": node["name"] + "_Finish", "emissiveTexture": {"index": textures["glow"]},
             "emissiveFactor": [1, 1, 1], "normalTexture": {"index": textures["normal"], "scale": .64},
             "pbrMetallicRoughness": {"baseColorTexture": {"index": textures["color"]},
                                     "metallicRoughnessTexture": {"index": textures["mr"]}}}
    else:
        m, = f.doc["materials"]
        for i, size in enumerate((1024, 512, 512, 512)[:len(f.doc["textures"])]):
            image = f.image(i).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
            f.texture(image, quality=92 if i == 0 else 88)
    material = f.append("materials", m)
    parts = []
    for prim in mesh["primitives"]:
        idx, a = f.source(prim, mesh)
        if multi:
            for channel in ("POSITION", "NORMAL"):
                x, y, z = a[channel].T
                a[channel] = np.stack((z, -x, -y), axis=-1)
            start, size = positions[prim["material"]]
            a["TEXCOORD_0"] = (start + size*a["TEXCOORD_0"]) / 1024
        parts.append((idx, a))
    f.out["nodes"] = []
    f.out["scenes"][0]["nodes"] = []
    for i, lod in enumerate([(0, 1, 0), (.030, .26, .005), (.042, .10, .014)]):
        reduced = [part for idx, a in parts if (part := rigid_level(idx, a, *lod))]
        f.mesh(node["name"] + "_LOD" + str(i), reduced, material, skin=False)
        if "extras" in node:
            f.out["nodes"][-1]["extras"] = node["extras"]
    f.save()


if __name__ == "__main__":
    characters()
    for item in ("aegis-trim", "bell", "helios", "kite-original", "kite-nova"):
        armoury(item)
