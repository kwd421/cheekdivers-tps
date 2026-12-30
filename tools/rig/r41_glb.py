"""GLB accessors, shared texture packing and mesh reduction for pack-r41.py."""
import io
import json
from pathlib import Path
import struct
import sys

import meshoptimizer as mo
import numpy as np
from PIL import Image


def supplied(folder, name):
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("design/r41")
    if root.name == "characters":
        root = root.parent
    file = Path(folder) / (name + ".glb")
    return (root / file).read_bytes()


class FieldAsset:
    def __init__(self, name, folder="characters", raw=None, common_clips=False):
        self.name = name
        self.output = "elves/" + name + "-r41" if folder == "characters" else "weapons/r41-" + name
        raw = supplied(folder, name) if raw is None else raw
        size = struct.unpack_from("<I", raw, 12)[0]
        doc = self.doc = json.loads(raw[20:20 + size])
        self.data = raw[28 + size:]
        self.out = {k: doc[k] for k in ("asset", "scene", "scenes", "nodes", "skins") if k in doc}
        self.out["asset"]["generator"] = "R41 field pack"
        for key in ["meshes", "materials", "textures", "images", "accessors", "bufferViews"]:
            self.out[key] = []
        self.bin = bytearray()
        if "skins" in doc:
            self.out["skins"] = [dict(s) for s in doc["skins"]]
        for skin in self.out.get("skins", []):
            skin["inverseBindMatrices"] = self.emit(self.read(skin["inverseBindMatrices"]))
        if common_clips:
            # The source may interleave extra bones with the old mesh nodes.
            # Remap node references, leaving joint palette order (and weights) intact.
            ids = {i: j for j, i in enumerate(i for i, n in enumerate(doc["nodes"]) if "mesh" not in n)}
            self.out["nodes"] = [dict(doc["nodes"][i]) for i in ids]
            for n in self.out["nodes"]:
                if "children" in n:
                    n["children"] = [ids[i] for i in n["children"] if i in ids]
                    if not n["children"]:
                        del n["children"]
            self.out["scenes"] = [dict(nodes=[ids[i] for i in scene["nodes"] if i in ids]) for scene in doc["scenes"]]
            for skin in self.out["skins"]:
                skin["joints"] = [ids[i] for i in skin["joints"]]
                if "skeleton" in skin:
                    skin["skeleton"] = ids[skin["skeleton"]]
            self.accessory_tracks(ids)
        elif "animations" in doc:
            self.out["animations"] = doc["animations"]
            cache = {}
            for clip in doc["animations"]:
                for pair in clip["samplers"]:
                    for k in ("input", "output"):
                        index = pair[k]
                        if index not in cache:
                            cache[index] = self.emit(self.read(index), k == "input")
                        pair[k] = cache[index]

    def accessory_tracks(self, nodes):
        # Keep only accessory rotations. Body tracks come from the shared
        # skeleton, expressions and the clothes' secondary motion run live.
        raw = Path("dist/assets/common-body.glb").read_bytes()
        library = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])
        shared = {n["name"] for n in library["nodes"]}
        actions = {a["name"] for a in library["animations"]}
        cache = {}
        for clip in self.doc.get("animations", []):
            if clip["name"] not in actions:
                continue
            tracks, samplers = [], []
            for ch in clip["channels"]:
                i = ch["target"]["node"]
                if ch["target"]["path"] != "rotation" or self.doc["nodes"][i]["name"] in shared:
                    continue
                sampler = dict(clip["samplers"][ch["sampler"]])
                for k in ("input", "output"):
                    a = sampler[k]
                    if a not in cache:
                        cache[a] = self.emit(self.read(a), bounds=k == "input")
                    sampler[k] = cache[a]
                tracks.append(dict(sampler=len(samplers), target=dict(node=nodes[i], path="rotation")))
                samplers.append(sampler)
            if tracks:
                self.out.setdefault("animations", []).append(dict(name=clip["name"], channels=tracks, samplers=samplers))

    def read(self, index):
        a = self.doc["accessors"][index]
        width = {"VEC2": 2, "VEC3": 3, "VEC4": 4, "SCALAR": 1, "MAT4": 16}[a["type"]]
        types = {5126: "f", 5125: "I", 5123: "H", 5121: "B"}
        dtype = types[a["componentType"]]

        def array(part, count, size, kind):
            view = self.doc["bufferViews"][part["bufferView"]]
            return np.frombuffer(self.data, kind, count * size,
                                 view.get("byteOffset", 0) + part.get("byteOffset", 0)).reshape(-1, size)

        values = array(a, a["count"], width, dtype) if "bufferView" in a else np.zeros((a["count"], width), dtype)
        if "sparse" in a:
            s = a["sparse"]
            ids = array(s["indices"], s["count"], 1, types[s["indices"]["componentType"]])
            values[ids.ravel()] = array(s["values"], s["count"], width, dtype)
        return values.astype("f") / np.iinfo(dtype).max if a.get("normalized") else values

    def append(self, key, entry):
        index = len(self.out[key])
        self.out[key].append(entry)
        return index

    def view(self, data):
        index = self.append("bufferViews", dict(buffer=0, byteOffset=len(self.bin), byteLength=len(data)))
        self.bin.extend(data)
        self.bin.extend(bytes(-len(data) % 4))
        return index

    def emit(self, values, bounds=False, sparse=False):
        width = values.shape[-1]
        a = {"count": len(values),
             "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}[width],
             "componentType": {"f": 5126, "H": 5123, "B": 5121}[values.dtype.char]}
        ids = np.nonzero(np.any(values, axis=1))[0] if sparse else None
        if sparse and 0 < len(ids) < .72 * len(values):
            a["sparse"] = dict(count=len(ids), indices=dict(componentType=5123, bufferView=self.view(ids.astype("H").tobytes())),
                               values=dict(bufferView=self.view(values[ids].tobytes())))
        else:
            a["bufferView"] = self.view(values.tobytes())
        if bounds:
            a.update(min=values.min(0).tolist(), max=values.max(0).tolist())
        return self.append("accessors", a)

    def image(self, index):
        im = self.doc["images"][self.doc["textures"][index]["source"]]
        b = self.doc["bufferViews"][im["bufferView"]]
        return Image.open(io.BytesIO(self.data[b["byteOffset"]:b["byteOffset"] + b["byteLength"]]))

    def texture(self, image, png=False, quality=94):
        buf = io.BytesIO()
        if png:
            image.save(buf, "PNG", compress_level=9)
        else:
            image.convert("RGB").save(buf, "JPEG", quality=quality, subsampling=0)
        source = self.append("images", dict(mimeType="image/png" if png else "image/jpeg", bufferView=self.view(buf.getvalue())))
        return self.append("textures", dict(source=source))

    def material(self, name, tex=None, color=None, alpha=False, **surface):
        pbr = {"metallicFactor": 0}
        if tex is not None:
            pbr["baseColorTexture"] = dict(index=tex)
        if color is not None:
            pbr["baseColorFactor"] = color
        return self.append("materials", dict(name=name, pbrMetallicRoughness=pbr, alphaMode="BLEND" if alpha else "OPAQUE",
                                             extras={"rigSurface": surface}))

    def mesh(self, name, groups, material, skin=True, node=None):
        keys = list(dict.fromkeys(k for _, a in groups for k in a))
        values, indices, count = {}, [], 0
        for triangles, attrs in groups:
            indices.append(triangles + count)
            count += len(attrs["POSITION"])
            for k in keys:
                array = attrs.get(k)
                if array is None:
                    array = np.zeros_like(attrs["POSITION"]) if k.startswith(("pose.", "normal.")) else np.full((len(attrs["POSITION"]), 2), 8)
                values.setdefault(k, []).append(array)
        assert count < 65536
        ids = np.concatenate(indices).astype("H").reshape(-1, 1)
        prim = dict(indices=self.emit(ids), material=material, attributes={})
        targets = []
        for k in keys:
            if k.startswith("normal."):
                continue
            data = np.concatenate(values[k]).astype("B" if k == "JOINTS_0" else "f")
            if k.startswith("pose."):
                data[np.abs(data) < 1e-6] = 0
                if np.any(data):
                    target = dict(POSITION=self.emit(data, True, True))
                    if "normal." + k[5:] in values:
                        dn = np.concatenate(values["normal." + k[5:]]).astype("f")
                        dn[np.abs(dn) < 1e-6] = 0
                        target["NORMAL"] = self.emit(dn, sparse=True)
                    prim.setdefault("targets", []).append(target)
                    targets.append(k[5:])
            else:
                prim["attributes"][k] = self.emit(data, k == "POSITION")
        spec = dict(name=name, primitives=[prim])
        if targets:
            spec.update(extras=dict(targetNames=targets), weights=[0] * len(targets))
        if node is None:
            node = dict(name=name)
            self.out["scenes"][0]["nodes"].append(self.append("nodes", node))
        node["mesh"] = self.append("meshes", spec)
        if skin:
            node["skin"] = 0
        print(name, count, len(ids) // 3, ", ".join(targets))

    def source(self, primitive, mesh):
        keys = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"]
        attrs = {k: self.read(i) for k, i in primitive["attributes"].items() if k in keys}
        for name, t in zip(mesh.get("extras", {}).get("targetNames", []), primitive.get("targets", [])):
            if name not in ("idleHeight", "idleWidth", "smileWidth", "smileHeight"):
                attrs["pose." + name] = self.read(t["POSITION"])
        triangles = self.read(primitive["indices"]).astype("I").reshape(-1, 3)
        return triangles, attrs

    def save(self):
        self.out["buffers"] = [{"byteLength": len(self.bin)}]
        doc = json.dumps(self.out, separators=(",", ":")).encode()
        doc += b" " * (-len(doc) % 4)
        total = 28 + len(doc) + len(self.bin)
        file = Path("dist/assets/" + self.output + ".glb")
        file.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, total, len(doc), b"JSON") + doc +
                         struct.pack("<I4s", len(self.bin), b"BIN\0") + self.bin)
        print(file, total)


def simplify(triangles, attrs, ratio, error, group):
    """Keep vertices on the source skin, including every morph and joint."""
    if ratio >= 1 or len(triangles) < 40:
        return triangles, attrs
    if group == "Mouth":
        # The teeth and the tongue sit on coincident rows in the closed
        # mouth. Sample the same columns on every row to keep the lips shut.
        strips = triangles.reshape(-1, 4 if ratio >= .25 else 8, 2, 3)
        a, b = strips[:, 0, 0, 0], strips[:, -1, 0, 1]
        c, d = strips[:, -1, 0, 2], strips[:, 0, 1, 2]
        ids, inverse = np.unique(np.stack([a, b, c, a, c, d], axis=1), return_inverse=True)
        return inverse.reshape(-1, 3).astype("I"), {k: values[ids] for k, values in attrs.items()}
    indices = triangles.ravel()
    result = np.empty_like(indices)
    points = attrs["POSITION"]
    target = 3 * max(8, int(len(triangles)*ratio))
    count = mo.simplify(result, indices, points, target_index_count=target, target_error=error,
                        options=mo.SIMPLIFY_PRUNE if error <= .1 else 0)
    if group in ("Kit", "Lens", "Beret") and (not count or count > target * 1.5):
        # Buckles, stitch holes, rivets and laces have many separate
        # borders. Keep whole UVs, snap only within this one paint.
        coarse = np.empty_like(indices)
        size = mo.simplify_sloppy(coarse, indices, points, target_index_count=target, target_error=error)
        if size and (not count or size < count):
            result, count = coarse, size
    if not count:
        return triangles, attrs
    ids, inverse = np.unique(result[:count], return_inverse=True)
    return inverse.reshape(-1, 3).astype("I"), {k: values[ids] for k, values in attrs.items()}


def atlas(f, ids, size, alpha, layer="color", repeats=None):
    """Texture atlas with eight duplicated border texels for filtering."""
    images = {}
    for i in sorted(ids):
        p = f.doc["materials"][i].get("pbrMetallicRoughness", {})
        mat = f.doc["materials"][i]
        tex = {"color": p.get("baseColorTexture"), "mr": p.get("metallicRoughnessTexture"),
               "normal": mat.get("normalTexture")}.get(layer)
        if tex:
            im = f.image(tex["index"])
            if repeats and i in repeats:
                # Bake the used UV window, not fract(uv) at vertices. A triangle
                # spanning an original tile boundary must still interpolate across it.
                lo, hi = repeats[i]
                a, b = np.floor(lo * im.size).astype(int), np.ceil(hi * im.size).astype(int)
                b = np.maximum(b, a+1)
                pixels = np.array(im.convert("RGBA" if alpha else "RGB"))
                im = Image.fromarray(pixels[np.arange(a[1], b[1])[:, None] % im.height,
                                            np.arange(a[0], b[0]) % im.width])
                repeats[i] = a / pixels.shape[1::-1], (b-a) / pixels.shape[1::-1]
            images[i] = im
            continue
        if layer == "normal":
            rgb = (128, 128, 255)
        elif layer == "mr":
            rgb = (255, round(255 * p.get("roughnessFactor", 1)), round(255 * p.get("metallicFactor", 0)))
        else:
            c = np.array(mat.get("emissiveFactor", [0, 0, 0]) if layer == "glow" else p["baseColorFactor"][:3])
            rgb = tuple(np.rint(255 * np.clip(1.055 * c ** (1/2.4) - .055, 0, 1)).astype(int))
        w, h = f.image(p["baseColorTexture"]["index"]).size if layer == "glow" and "baseColorTexture" in p else (4, 4)
        images[i] = Image.new("RGB", (w, h), rgb)
    factor = min(1, (size ** 2 / sum(im.width * im.height for im in images.values())) ** .5)
    while True:
        result, positions = Image.new("RGBA" if alpha else "RGB", (size, size)), {}
        x = y = bottom = 0
        for i in sorted(images, key=lambda k: -images[k].height):
            im = images[i]
            w, h = max(4, round(im.width * factor)), max(4, round(im.height * factor))
            if x + 16 + w > size:
                x, y = 0, bottom
            bottom = max(bottom, y + h + 16)
            if bottom > size:
                break
            positions[i] = (np.array([x+8, y+8]), np.array([w, h]))
            tile = im.convert(result.mode).resize((w, h), Image.Resampling.LANCZOS)
            result.paste(Image.fromarray(np.pad(np.asarray(tile), [(8, 8), (8, 8), (0, 0)], mode="edge")), (x, y))
            x += w + 16
        else:
            return f.texture(result, alpha), positions
        factor *= .94



def components(indices, values):
    """Faces on a common shell, by shared positions or by position and UV."""
    _, src, remap = np.unique(np.rint(values * 1e5).astype(int), axis=0, return_index=True, return_inverse=True)
    triangles = remap.reshape(-1)[indices]
    roots = np.arange(len(src))
    while True:
        before = roots.copy()
        low = roots[triangles].min(1)
        for row in triangles.T:
            np.minimum.at(roots, row, low)
        roots = roots[roots]
        if np.array_equal(roots, before):
            break
    return src, triangles, roots[triangles[:, 0]]


def transfer(coarse, attributes, original):
    """Project each simplified triangle back onto one painted UV island.
    The nearest point at each corner chosen independently could bridge a
    bevel, printing a different object's paint across the sight or lens.
    """
    points, uv = attributes["POSITION"], attributes["TEXCOORD_0"]
    charts = components(original, np.column_stack((points, uv)))[2]
    a, b, c = points[original].transpose(1, 0, 2)
    bc = np.stack([b-a, c-a], 1)
    # For each source plane evaluate the projection and barycentric weights.
    to_plane = np.linalg.pinv(bc)
    def project(q):
        ij = np.einsum("tni,nik->tnk", q[:, None] - a, to_plane)
        weight = np.maximum(0, np.concatenate([1 - ij.sum(2, keepdims=True), ij], 2))
        weight /= weight.sum(2, keepdims=True)
        closest = np.einsum("tni,nik->tnk", weight, points[original])
        return ((q[:, None] - closest)**2).sum(2), weight
    def normals(xyz):
        a, b, c = xyz.transpose(1, 0, 2)
        n = np.cross(b-a, c-a)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    # An angled bevel at the front must not pick up the rear face.
    alignment = normals(coarse) @ normals(points[original]).T
    dist, _ = project(coarse.mean(1))
    best = (dist + .0004 * (1 - alignment)).argmin(1)
    out = {"POSITION": coarse, "TEXCOORD_0": np.empty((*coarse.shape[:2], 2)), "NORMAL": np.empty_like(coarse)}
    for i in range(3):
        dist, weights = project(coarse[:, i])
        dist[charts[None, :] != charts[best, None]] = np.inf
        face = dist.argmin(1)
        w = weights[np.arange(len(best)), face]
        for k in ("TEXCOORD_0", "NORMAL"):
            out[k][:, i] = (attributes[k][original[face]] * w[..., None]).sum(1)
    return out


def rigid_level(indices, attrs, minimum, fraction, error):
    """Preserve disconnected parts, eliminating only whole tiny fasteners."""
    if not minimum:
        return indices, attrs
    original = attrs["POSITION"]
    src, triangles, labels = components(indices, original)
    positions = original[src]
    batches = []
    for label in np.unique(labels):
        mask = labels == label
        tri = triangles[mask]
        width = np.ptp(positions[tri].reshape(-1, 3), axis=0).max()
        if width < minimum:
            continue
        raw = tri.astype("I").ravel()
        result = np.empty_like(raw)
        n = mo.simplify(result, raw, positions, target_index_count=3 * max(8, int(len(tri)*fraction)),
                        target_error=error, options=mo.SIMPLIFY_ERROR_ABSOLUTE)
        if n == 0 or n == raw.size:
            batches.append({k: a[indices[mask]] for k, a in attrs.items()})
        else:
            batches.append(transfer(positions[result[:n]].reshape(-1, 3, 3), attrs, indices[mask]))
    if not batches:
        return None
    values = [np.concatenate([b[k] for b in batches]).reshape(-1, a.shape[1]) for k, a in attrs.items()]
    _, ids, inv = np.unique(np.column_stack(values).round(6), axis=0, return_index=True, return_inverse=True)
    return inv.reshape(-1, 3).astype("I"), {k: a[ids] for k, a in zip(attrs, values)}
