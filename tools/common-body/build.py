"""python -X utf8 tools/common-body/build.py [base2r.npz] [out.glb]
The common chibi body (REEDLINE-작업파일 models/user-chibi/base/rig2/base2rB.npz: body + hands + the common
head without eye holes (skull B: butter-v2/base2B.npz) on the 65-bone mixamo rig, re-proportioned by that
folder's rerest.py with base2B as its input) as a game skin on Butter's bones, so every pose, IK and
clip of the chibi appearance runs on it unchanged (view/actors/butter-appearance.js).
- Height 1.5 m (Butter's, the gameplay anchors' calibration).
- Bones: Butter's names and hierarchy without her tail and hair. Trunk bones keep her rest frames; limb bones
  take her frame turned the least so +Y lies along this body's own bone (her arms rest 47 deg down, these 57).
- Weights: every mixamo bone is kept (65: shoulders, upper spine, toes, end bones; none folded, user 2026-12-12).
- Fingers: thumb + three, three bones each (mixamo's; its ring is kept as Ring, its pinky is our Third), framed to
  curl about their own X.
- Clips: Butter's own, rotations copied as they are (every bone's frame in a clip is then hers in the world, so a
  limb points where hers does: these legs rest apart, and a clip's turn added on that rest spread the feet 0.46 m),
  the hips' travel by the hip height ratio.
Outside Blender; no mesh shape is changed.
Then `node tools/common-body/lod.mjs`: this file's one mesh (the head is an 86k-triangle shape source) becomes
the game meshes and their far level."""
import json, struct, sys
import numpy as np
from scipy.spatial.transform import Rotation as R

SRC = sys.argv[1] if len(sys.argv) > 1 else "C:/Users/Fleurdelys/Downloads/REEDLINE-작업파일/models/user-chibi/base/rig3/base3.npz"
OUT = sys.argv[2] if len(sys.argv) > 2 else "dist/assets/common-body.glb"
BUTTER = "dist/assets/butter.glb"
# The same body before rerest.py and where its head block sits (head-local -> body: x S + shift).
HEAD_BEFORE = "C:/Users/Fleurdelys/Downloads/REEDLINE-작업파일/models/user-chibi/base/rig3/base3.npz"
HEAD_INFO = "C:/Users/Fleurdelys/Downloads/REEDLINE-작업파일/models/user-chibi/base/rig3/base3.json"
HEIGHT = 1.5
SKIN = [0.62, 0.62, 0.64, 1.0]   # plain grey, no skin colour (user 2026-12-11)

def read_glb(path):
    b = open(path, "rb").read(); n = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20:20 + n]), b[20 + n + 8:]
bj, bbin = read_glb(BUTTER)
def accessor(i):
    a = bj["accessors"][i]; v = bj["bufferViews"][a["bufferView"]]
    size = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(bbin, "<f4", a["count"] * size, off).reshape(a["count"], size).copy()

# Butter's rest: world frames and joint points.
bn = bj["nodes"]; bname = [n.get("name", "") for n in bn]; bpar = {c: i for i, n in enumerate(bn) for c in n.get("children", [])}
def bworld(i):
    q = R.from_quat(bn[i].get("rotation", [0, 0, 0, 1])); p = np.array(bn[i].get("translation", [0, 0, 0]), float)
    if i in bpar:
        pq, pp = bworld(bpar[i]); return pq * q, pp + pq.apply(p)
    return q, p
BW = {bname[i]: bworld(i) for i in range(len(bn))}

d = np.load(SRC); V, T, I, W, H = d["V"], d["T"], d["I"], d["W"], d["H1"]; names = list(d["names"]); mp = d["parent"]
s = HEIGHT / (V[:, 1].max() - V[:, 1].min()); V = (V - [0, V[:, 1].min(), 0]) * s; H = H * s
mix = {n: i for i, n in enumerate(names)}
JOINT = {"Hips": "Hips", "Spine": "Spine", "Chest": "Spine2", "Neck": "Neck", "Head": "Head"}
for side, m in (("L", "Left"), ("R", "Right")):
    for ours, theirs in (("UpperArm", "Arm"), ("Forearm", "ForeArm"), ("Hand", "Hand"), ("Thigh", "UpLeg"), ("Calf", "Leg"), ("Foot", "Foot")):
        JOINT[f"{ours}_{side}"] = m + theirs
PARENT = {"Hips": None, "Spine": "Hips", "Chest": "Spine", "Neck": "Chest", "Head": "Neck"}
CHILD = {}
for side in "LR":
    PARENT.update({f"UpperArm_{side}": "Chest", f"Forearm_{side}": f"UpperArm_{side}", f"Hand_{side}": f"Forearm_{side}",
                   f"Thigh_{side}": "Hips", f"Calf_{side}": f"Thigh_{side}", f"Foot_{side}": f"Calf_{side}"})
    CHILD.update({f"UpperArm_{side}": f"Forearm_{side}", f"Forearm_{side}": f"Hand_{side}", f"Thigh_{side}": f"Calf_{side}", f"Calf_{side}": f"Foot_{side}"})
# Fingers (the hand is thumb + three: mixamo's index, middle and pinky carry them, its ring a strip beside
# the pinky; every one of its bones is kept, none folded): three bones each under the hand, none of them
# Butter's (her clips leave them at rest; the game curls them, content/anim/chibi-humanoid.js FINGERS).
FINGERS = (("Thumb", "Thumb"), ("Index", "Index"), ("Middle", "Middle"), ("Ring", "Ring"), ("Third", "Pinky"))
FINGER_BONES = []
for side, m in (("L", "Left"), ("R", "Right")):
    for ours, theirs in FINGERS:
        for k in (1, 2, 3):
            b = f"{ours}{k}_{side}"; JOINT[b] = f"{m}Hand{theirs}{k}"; FINGER_BONES.append(b)
            PARENT[b] = f"Hand_{side}" if k == 1 else f"{ours}{k - 1}_{side}"
# Shoulders (mixamo's, between the chest and the upper arm; not Butter's): the chest's own frame at the shoulder
# joint, so her clips' upper-arm turns are the same under it (the game leaves them at rest).
SHOULDERS = []
for side, m in (("L", "Left"), ("R", "Right")):
    b = f"Shoulder_{side}"; JOINT[b] = m + "Shoulder"; PARENT[b] = "Chest"; PARENT[f"UpperArm_{side}"] = b; SHOULDERS.append(b)
# The upper waist and the toes (mixamo's Spine1 and ToeBase; not Butter's), each in its parent's frame the same way.
EXTRA = {"Spine1": ("Spine1", "Spine")}
for side, m in (("L", "Left"), ("R", "Right")): EXTRA[f"Toe_{side}"] = (m + "ToeBase", f"Foot_{side}")
# The rig's end bones too (no weight; finger tips, toe ends, the head's top): all 65 of the source rig stay.
for side, m in (("L", "Left"), ("R", "Right")):
    EXTRA[f"ToeEnd_{side}"] = (m + "Toe_End", f"Toe_{side}")
    for ours, theirs in FINGERS: EXTRA[f"{ours}4_{side}"] = (f"{m}Hand{theirs}4", f"{ours}3_{side}")
EXTRA["HeadEnd"] = ("HeadTop_End", "Head")
for b, (theirs, parent) in EXTRA.items(): JOINT[b] = theirs; PARENT[b] = parent
PARENT["Chest"] = "Spine1"
BONES = list(PARENT)
assert len(BONES) == len(names) and {JOINT[b] for b in BONES} == set(names), sorted(set(names) - {JOINT[b] for b in BONES})
P = {b: H[mix[JOINT[b]]] for b in BONES}

def least(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); c = np.cross(a, b); n = np.linalg.norm(c)
    return R.identity() if n < 1e-9 else R.from_rotvec(c / n * np.arctan2(n, a @ b))
Q = {}
for b in BONES:
    if b in FINGER_BONES or b in SHOULDERS or b in EXTRA: continue
    q = BW[b][0]
    if b in CHILD:
        q = least(BW[CHILD[b]][1] - BW[b][1], P[CHILD[b]] - P[b]) * q
    elif b.startswith("Hand"):
        q = least(BW[b][1] - BW[PARENT[b]][1], P[b] - P[PARENT[b]]) * q   # the hand turns with its forearm
    Q[b] = q
# A finger bone's frame: +Y along the bone, +X the axis it curls about (a turn by a positive angle about its
# own X closes it into the palm; the thumb's toward the middle of the palm), the same on both hands.
unit = lambda v: v / np.linalg.norm(v)
for side, m in (("L", "Left"), ("R", "Right")):
    hand = P[f"Hand_{side}"]
    palm = unit(np.cross(P[f"Index1_{side}"] - hand, P[f"Third1_{side}"] - hand)) * (-1 if side == "L" else 1)   # out of the palm
    centre = (hand + P[f"Index1_{side}"] + P[f"Third1_{side}"]) / 3
    for ours, theirs in FINGERS:
        for k in (1, 2, 3):
            b = f"{ours}{k}_{side}"; tip = H[mix[f"{m}Hand{theirs}{k + 1}"]]
            y = unit(tip - P[b]); to = centre - P[b] if ours == "Thumb" else palm
            x = unit(np.cross(y, to)); Q[b] = R.from_matrix(np.column_stack([x, y, np.cross(x, y)]))
for b in SHOULDERS: Q[b] = Q["Chest"]
for b, (_, parent) in EXTRA.items(): Q[b] = Q[parent]
LOCAL = {}
for b in BONES:
    p = PARENT[b]
    LOCAL[b] = (Q[b].as_quat(), P[b]) if p is None else ((Q[p].inv() * Q[b]).as_quat(), Q[p].inv().apply(P[b] - P[p]))

# Fold the mixamo weights into those bones: each mixamo bone to its nearest mapped ancestor.
back = {v: k for k, v in JOINT.items()}
def fold(i):
    while names[i] not in back:
        if names[i].endswith("Shoulder"): return "Chest"
        i = mp[i]
    return back[names[i]]
to = np.array([BONES.index(fold(i)) for i in range(len(names))])
dense = np.zeros((len(V), len(BONES)), np.float32)
np.add.at(dense, (np.repeat(np.arange(len(V)), 4), to[I].ravel()), W.ravel())
order = np.argsort(-dense, 1)[:, :4]; JI = order.astype(np.uint8); JW = np.take_along_axis(dense, order, 1)
JW = (JW / JW.sum(1, keepdims=True)).astype(np.float32)

# Smooth normals.
N = np.zeros_like(V); fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
for k in range(3): np.add.at(N, T[:, k], fn)
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
# The head's normals: an ellipsoid's round the head centre (head-local centre and radii of the face test page's
# facelight.js), so the face is lit as one smooth head (nilo-toon.js toonFace); the neck below keeps its own,
# blended over the chin's underside. The head block is rigid, so head-local = (body point - its move - shift) / S.
info = json.load(open(HEAD_INFO, encoding="utf-8"))["head"]; HB = info["base"]
before = np.load(HEAD_BEFORE)["V"]; move = (d["V"][HB:] - before[HB:]).mean(0)
local = (d["V"][HB:] - move - np.array(info["shift"])) / info["S"]
en = (local - [0, .07, -.006]) / np.square([.363, .305, .339]); en /= np.linalg.norm(en, axis=1, keepdims=True)
k = np.clip((local[:, 1] + .24) / .08, 0, 1)[:, None]; k = k * k * (3 - 2 * k)
N[HB:] = N[HB:] * (1 - k) + en * k; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
print("head-local box", local.min(0).round(3), local.max(0).round(3), "move", move.round(4))

chunks, views, accessors, length = [], [], [], 0
def add(array, kind, target=None, minmax=False):
    global length
    array = np.ascontiguousarray(array); data = array.tobytes(); pad = (4 - length % 4) % 4
    if pad: chunks.append(b"\0" * pad); length += pad
    view = {"buffer": 0, "byteOffset": length, "byteLength": len(data)}
    if target: view["target"] = target
    views.append(view); chunks.append(data); length += len(data)
    a = {"bufferView": len(views) - 1, "componentType": {"float32": 5126, "uint8": 5121, "uint32": 5125}[str(array.dtype)],
         "count": len(array), "type": kind}
    if minmax: a["min"] = array.min(0).tolist() if array.ndim > 1 else [float(array.min())]; a["max"] = array.max(0).tolist() if array.ndim > 1 else [float(array.max())]
    accessors.append(a); return len(accessors) - 1

nodes = []
for b in BONES:
    q, p = LOCAL[b]
    nodes.append({"name": b, "rotation": [float(x) for x in q], "translation": [float(x) for x in p],
                  "children": [BONES.index(c) for c in BONES if PARENT[c] == b]})
    if not nodes[-1]["children"]: del nodes[-1]["children"]
MESH, RIG = len(BONES), len(BONES) + 1
nodes.append({"name": "CommonBody", "mesh": 0, "skin": 0})
nodes.append({"name": "CommonRig", "children": [BONES.index("Hips"), MESH]})
ibm = np.zeros((len(BONES), 16), np.float32)
for k, b in enumerate(BONES):
    m = np.eye(4); m[:3, :3] = Q[b].as_matrix(); m[:3, 3] = P[b]
    ibm[k] = np.linalg.inv(m).T.ravel()   # column-major
prim = {"attributes": {"POSITION": add(V.astype(np.float32), "VEC3", 34962, True), "NORMAL": add(N.astype(np.float32), "VEC3", 34962),
                       "TEXCOORD_0": add(np.zeros((len(V), 2), np.float32), "VEC2", 34962),
                       "JOINTS_0": add(JI, "VEC4", 34962), "WEIGHTS_0": add(JW, "VEC4", 34962)},
        "indices": add(T[~(T >= HB).all(1)].astype(np.uint32).ravel(), "SCALAR", 34963), "material": 0}
face_prim = {"attributes": prim["attributes"], "indices": add(T[(T >= HB).all(1)].astype(np.uint32).ravel(), "SCALAR", 34963), "material": 1}

# Butter's clips: rotations as they are, the hips' travel by the hip height ratio.
hips_rest = np.array(bn[bname.index("Hips")]["translation"]); ratio = P["Hips"][1] / hips_rest[1]
animations = []
for anim in bj["animations"]:
    out = {"name": anim["name"], "channels": [], "samplers": []}; inputs = {}
    for c in anim["channels"]:
        name = bname[c["target"]["node"]]; path = c["target"]["path"]
        if name not in BONES or path == "scale" or (path == "translation" and name != "Hips"): continue
        smp = anim["samplers"][c["sampler"]]
        if smp["input"] not in inputs: inputs[smp["input"]] = add(accessor(smp["input"]).ravel().astype(np.float32), "SCALAR", None, True)
        data = accessor(smp["output"])
        if path == "translation": data = (LOCAL["Hips"][1] + (data - hips_rest) * ratio).astype(np.float32)
        out["channels"].append({"sampler": len(out["samplers"]), "target": {"node": BONES.index(name), "path": path}})
        out["samplers"].append({"input": inputs[smp["input"]], "output": add(data, "VEC3" if path == "translation" else "VEC4"),
                                "interpolation": smp.get("interpolation", "LINEAR")})
    animations.append(out)

gltf = {"asset": {"version": "2.0", "generator": "tools/common-body/build.py"}, "scene": 0, "scenes": [{"nodes": [RIG]}], "nodes": nodes,
        "meshes": [{"name": "CommonBody", "primitives": [prim, face_prim]}],
        "materials": [{"name": "Skin", "pbrMetallicRoughness": {"baseColorFactor": SKIN, "metallicFactor": 0, "roughnessFactor": 1},
                       # The plain ramp row (the skin row's soft steps, uncoloured) and its own light: the same colour under any ambient light.
                       "extras": {"toonRamp": "plain", "toonFixedLight": True}},
                      {"name": "Face", "pbrMetallicRoughness": {"baseColorFactor": SKIN, "metallicFactor": 0, "roughnessFactor": 1},
                       "extras": {"toonRamp": "plain", "toonFixedLight": True, "toonFace": True}}],
        "skins": [{"joints": list(range(len(BONES))), "skeleton": BONES.index("Hips"), "inverseBindMatrices": add(ibm, "MAT4")}],
        "animations": animations, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": length}],
        "extras": {"commonBody": {"source": "base2rB.npz", "height": HEIGHT}}}
js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * ((4 - len(js) % 4) % 4)
bn_ = b"".join(chunks); bn_ += b"\0" * ((4 - len(bn_) % 4) % 4)
open(OUT, "wb").write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(bn_)) + struct.pack("<II", len(js), 0x4E4F534A) + js
                      + struct.pack("<II", len(bn_), 0x004E4942) + bn_)
arm = np.linalg.norm(P["Forearm_L"] - P["UpperArm_L"]) + np.linalg.norm(P["Hand_L"] - P["Forearm_L"])
print(f"{OUT}: {len(V)} verts, {len(T)} tris, {len(BONES)} bones, {len(animations)} clips, scale {s:.3f}, arm {arm:.3f} m, shoulders {P['UpperArm_L'][0] - P['UpperArm_R'][0]:.3f} m, hips y {P['Hips'][1]:.3f}")
