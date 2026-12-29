import json
import math
import struct
import sys
from pathlib import Path
import bpy
import numpy as np

# Appends a decimated detail level to an elf GLB. Input with an "Elf" body
# names it Elf_LOD0 and adds Elf_LOD1; input with Elf_LOD0.. adds the next
# level, decimated from Elf_LOD0. Existing primitives, rig, images,
# materials, and clips stay byte-for-byte; new data is appended.
# Usage: blender -b --python add_lod.py -- <in> <out> [ratio | triangles] [weld-degrees]
# A target below 1 is a ratio of LOD0's triangles, otherwise a triangle count.
# weld-degrees: corners of one vertex with the same UV share a normal when
# within this angle (shared vertices skin once); omitted keeps every corner.
TYPES = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    data = path.read_bytes()
    length = struct.unpack_from("<I", data, 12)[0]
    manifest = json.loads(data[20:20 + length])
    return manifest, bytearray(data[28 + length:])


def write_glb(path, manifest, payload):
    manifest["buffers"][0]["byteLength"] = len(payload)
    encoded = json.dumps(manifest, separators=(",", ":")).encode("utf-8")
    encoded += b" " * (-len(encoded) % 4)
    payload += b"\0" * (-len(payload) % 4)
    header = struct.pack("<4sII", b"glTF", 2, 28 + len(encoded) + len(payload))
    path.write_bytes(header + struct.pack("<I4s", len(encoded), b"JSON") + encoded +
                     struct.pack("<I4s", len(payload), b"BIN\0") + payload)


def read_accessor(model, payload, accessor_id):
    accessor = model["accessors"][accessor_id]
    view = model["bufferViews"][accessor["bufferView"]]
    dtype = np.dtype(TYPES[accessor["componentType"]])
    width = WIDTHS[accessor["type"]]
    return np.ndarray((accessor["count"], width), dtype, payload,
                      view.get("byteOffset", 0) + accessor.get("byteOffset", 0),
                      (view.get("byteStride", width * dtype.itemsize), dtype.itemsize)).copy()


def append_accessor(model, payload, values, original):
    payload += b"\0" * (-len(payload) % 4)
    view = dict(buffer=0, byteOffset=len(payload), byteLength=values.nbytes)
    payload.extend(values.tobytes())
    accessor = {key: original[key] for key in ("componentType", "type", "normalized") if key in original}
    accessor.update(bufferView=len(model["bufferViews"]), count=len(values))
    if "min" in original:
        accessor.update(min=values.min(axis=0).tolist(), max=values.max(axis=0).tolist())
    model["bufferViews"].append(view)
    model["accessors"].append(accessor)
    return len(model["accessors"]) - 1


def weld_corners(loop_vertex, uv, normal, degrees):
    """Corners on one vertex and UV share an output vertex when their normals
    lie within `degrees` of the first corner of that group. Wider breaks
    (hard edges) and UV seams stay split. Returns each output vertex's first
    corner, each corner's output vertex, and the output normals."""
    limit = math.cos(math.radians(degrees))
    uv_key = np.round(uv * 1e5).astype(np.int64)
    groups, first, sums = {}, [], []
    index = np.empty(len(loop_vertex), np.int64)
    for corner, vertex in enumerate(loop_vertex):
        clusters = groups.setdefault((int(vertex), *uv_key[corner]), [])
        for seed, out in clusters:
            if float(np.dot(seed, normal[corner])) >= limit:
                break
        else:
            out = len(first)
            clusters.append((normal[corner], out))
            first.append(corner)
            sums.append(np.zeros(3))
        sums[out] += normal[corner]
        index[corner] = out
    sums = np.array(sums)
    sums /= np.maximum(np.linalg.norm(sums, axis=1, keepdims=True), 1e-6)
    return np.array(first), index, sums.astype(np.float32)


def simplify(attributes, indices, ratio, weld=None):
    positions = attributes["POSITION"]
    # Weld the glTF UV/normal splits so the geometric surface stays connected.
    # Keep different skin influences separate even at equal positions.
    vertex_keys = np.column_stack((positions, attributes["JOINTS_0"], attributes["WEIGHTS_0"]))
    _, representatives, welded = np.unique(vertex_keys, axis=0, return_index=True, return_inverse=True)
    mesh = bpy.data.meshes.new("Source")
    mesh.from_pydata(positions[representatives].tolist(), [], welded[indices].tolist(), shade_flat=False)
    mesh.update()
    # Store original loop data on Blender's corner domain through decimation.
    mesh.uv_layers.new().uv.foreach_set("vector", attributes["TEXCOORD_0"][indices.ravel()].ravel())
    mesh.attributes.new("source_normal", "FLOAT_VECTOR", "CORNER").data.foreach_set(
        "vector", attributes["NORMAL"][indices.ravel()].ravel())
    obj = bpy.data.objects.new("Decimate", mesh)
    bpy.context.collection.objects.link(obj)
    joints, weights = attributes["JOINTS_0"][representatives], attributes["WEIGHTS_0"][representatives]
    groups = [obj.vertex_groups.new(name=str(i)) for i in range(int(joints.max()) + 1)]
    for vertex, (skin_joints, skin_weights) in enumerate(zip(joints, weights)):
        for joint, weight in zip(skin_joints, skin_weights):
            if weight > 0:
                groups[joint].add([vertex], float(weight), "REPLACE")
    decimate = obj.modifiers.new("Decimate", "DECIMATE")
    decimate.ratio = ratio
    decimate.use_collapse_triangulate = True
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    result = evaluated.to_mesh(preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
    try:
        loop_vertex = np.empty(len(result.loops), np.int32)
        result.loops.foreach_get("vertex_index", loop_vertex)
        position = np.empty((len(result.vertices), 3), np.float32)
        result.vertices.foreach_get("co", position.ravel())
        uv = np.empty((len(result.loops), 2), np.float32)
        result.uv_layers[0].uv.foreach_get("vector", uv.ravel())
        normal = np.empty((len(result.loops), 3), np.float32)
        result.attributes["source_normal"].data.foreach_get("vector", normal.ravel())
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-6)
        if weld is None:
            # Index identical corners again, preserving UV and normal seams.
            _, first, index = np.unique(np.column_stack((loop_vertex, uv, normal)),
                                       axis=0, return_index=True, return_inverse=True)
            normal = normal[first]
        else:
            first, index, normal = weld_corners(loop_vertex, uv, normal, weld)
        skin_joints = np.zeros((len(result.vertices), 4), joints.dtype)
        skin_weights = np.zeros((len(result.vertices), 4), weights.dtype)
        for vertex in result.vertices:
            blend = sorted((g for g in vertex.groups if g.weight > 0), key=lambda g: -g.weight)[:4]
            total = sum(g.weight for g in blend)
            for slot, group in enumerate(blend):
                skin_joints[vertex.index, slot] = group.group
                skin_weights[vertex.index, slot] = group.weight / total
        vertices = loop_vertex[first]
        reduced = dict(POSITION=position[vertices], NORMAL=normal, TEXCOORD_0=uv[first],
                       JOINTS_0=skin_joints[vertices], WEIGHTS_0=skin_weights[vertices])
        return reduced, index
    finally:
        evaluated.to_mesh_clear()
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)


def add_level(source, destination, target, weld=None):
    model, payload = read_glb(source)
    levels = {node.get("name"): i for i, node in enumerate(model["nodes"])}
    if "Elf" in levels:
        model["nodes"][levels["Elf"]]["name"] = "Elf_LOD0"
        after, level = levels["Elf"], 1
    else:
        level = next(n for n in range(1, 64) if f"Elf_LOD{n}" not in levels)
        after = levels[f"Elf_LOD{level - 1}"]
    body = model["nodes"][levels.get("Elf", levels.get("Elf_LOD0"))]
    original = model["meshes"][body["mesh"]]["primitives"][0]
    attributes = {name: read_accessor(model, payload, i) for name, i in original["attributes"].items()}
    index_accessor = original["indices"]
    indices = read_accessor(model, payload, index_accessor).reshape(-1, 3)
    ratio = target if target < 1 else min(1.0, target / len(indices))
    reduced, index = simplify(attributes, indices, ratio, weld)
    if len(index) % 3 or not len(index):
        raise ValueError("Decimation must produce triangles")
    low = dict(original)
    low["attributes"] = {
        name: append_accessor(model, payload, reduced[name], model["accessors"][i])
        for name, i in original["attributes"].items()
    }
    low["indices"] = append_accessor(model, payload, index.astype(indices.dtype), model["accessors"][index_accessor])
    node = dict(body, mesh=len(model["meshes"]), name=f"Elf_LOD{level}")
    for parent in model["nodes"] + model["scenes"]:
        children = parent.get("children", parent.get("nodes", []))
        if after in children:
            children.insert(children.index(after) + 1, len(model["nodes"]))
    model["nodes"].append(node)
    model["meshes"].append(dict(name=node["name"], primitives=[low]))
    write_glb(destination, model, payload)
    print(f"{source.name}: {len(indices):,} -> {node['name']} {len(index) // 3:,} triangles, "
          f"{len(reduced['POSITION']):,} vertices")


if __name__ == "__main__":
    source, destination, *options = sys.argv[sys.argv.index("--") + 1:]
    add_level(Path(source), Path(destination), float(options[0]) if options else 0.5,
              float(options[1]) if len(options) > 1 else None)
