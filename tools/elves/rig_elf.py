# blender -b --factory-startup --python rig_elf.py -- src.glb out.glb [tex]
# Rig for the Hunyuan elf soldiers (Taida, Layze, Allet: one 2-head template,
# A-pose, feet on z = 0, 1.13 m). Same bones and region-limited weights as
# Butter (tools/butter/rig_butter.py) minus her tail and hair, so her clips
# and procedural poses drive them. Joints were read off Taida's grid renders
# (tools/butter/views.py) in the model's own metres; the mesh and rig are then
# scaled to Butter's 1.5 m. Separate parts parented to an empty (Allet's
# visor_pivot) follow the Head bone.
import bpy, sys, numpy as np, mathutils
argv = sys.argv[sys.argv.index("--") + 1:]
src, out = argv[0], argv[1]
tex = int(argv[2]) if len(argv) > 2 else 1024
HEIGHT = 1.5
# Shoulder weight blend radius (model metres).
SHOULDER = .13
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
body = max((o for o in bpy.context.scene.objects if o.type == "MESH" and o.parent is None),
           key=lambda o: len(o.data.vertices))
attached = [o for o in bpy.context.scene.objects if o.type == "EMPTY" and o.parent is None]
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
V0 = np.array([v.co[:] for v in body.data.vertices])
top = V0[:, 2].max()
s = HEIGHT / top
# Body axis on x = 0, y = 0 (the side view's torso line sits 0.038 m in -y);
# character faces -Y, its left is +X.
shift = mathutils.Vector((-(V0[:, 0].max() + V0[:, 0].min()) / 2, 0.038, 0))
M = mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation(shift)
body.data.transform(M)
for e in attached:
    e.matrix_world = M @ e.matrix_world
body.name = "Elf"

J = {  # name: (head, tail, parent), model metres before scaling
    "Hips":  ((0, 0, .40), (0, 0, .48), None),
    "Spine": ((0, 0, .48), (0, 0, .53), "Hips"),
    "Chest": ((0, 0, .53), (0, 0, .60), "Spine"),
    "Neck":  ((0, 0, .60), (0, 0, .63), "Chest"),
    "Head":  ((0, 0, .63), (0, 0, 1.0), "Neck"),
}
for side, k in (("L", 1), ("R", -1)):
    J[f"UpperArm_{side}"] = ((k*.10, .03, .585), (k*.21, .03, .47), "Chest")
    J[f"Forearm_{side}"] = ((k*.21, .03, .47), (k*.25, .03, .41), f"UpperArm_{side}")
    J[f"Hand_{side}"] = ((k*.25, .03, .41), (k*.287, .03, .357), f"Forearm_{side}")
    J[f"Thigh_{side}"] = ((k*.092, 0, .34), (k*.092, 0, .206), "Hips")
    J[f"Calf_{side}"] = ((k*.092, 0, .206), (k*.092, 0, .065), f"Thigh_{side}")
    J[f"Foot_{side}"] = ((k*.092, 0, .065), (k*.092, -.07, .0), f"Calf_{side}")
J = {n: (tuple(c * s for c in h), tuple(c * s for c in t), p) for n, (h, t, p) in J.items()}

arm_data = bpy.data.armatures.new("ElfRig")
arm = bpy.data.objects.new("ElfRig", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, p) in J.items():
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = h, t
    b.roll = 0
for name, (h, t, p) in J.items():
    if p:
        arm_data.edit_bones[name].parent = arm_data.edit_bones[p]
        arm_data.edit_bones[name].use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ---- weights (zones in model metres, times s)
V = np.array([v.co[:] for v in body.data.vertices])
x, y, z = V[:, 0], V[:, 1], V[:, 2]
names = list(J)
def seg_dist(P, a, b):
    a, b = np.array(a), np.array(b); ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)
D = np.stack([seg_dist(V, J[n][0], J[n][1]) for n in names], axis=1)
allow = np.zeros_like(D, dtype=bool)
col = {n: i for i, n in enumerate(names)}
def let(mask, bones):
    for n in bones:
        allow[mask, col[n]] = True
torso_d = np.min(np.stack([seg_dist(V, J[n][0], J[n][1]) for n in ("Hips", "Spine", "Chest")], 1), 1)
def chain_d(side):
    return np.min(np.stack([seg_dist(V, J[n][0], J[n][1]) for n in (f"UpperArm_{side}", f"Forearm_{side}", f"Hand_{side}")], 1), 1)
# An arm: near its own chain, nearer it than the torso axis, out of the torso
# and below the head (the bob and Allet's shoulder pads stay on the body).
arm_zone = {side: (k * x > .07 * s) & (chain_d(side) < .08 * s) & (chain_d(side) < torso_d * .9) & (z < .6 * s)
            for side, k in (("L", 1), ("R", -1))}
leg_zone = {side: (z < .38 * s) & (k * x > -.02 * s) for side, k in (("L", 1), ("R", -1))}
head_zone = z > .61 * s
rest = ~(arm_zone["L"] | arm_zone["R"] | leg_zone["L"] | leg_zone["R"] | head_zone)
for side in ("L", "R"):
    let(arm_zone[side], ["Chest", f"UpperArm_{side}", f"Forearm_{side}", f"Hand_{side}"])
    let(leg_zone[side] & ~arm_zone["L"] & ~arm_zone["R"], ["Hips", f"Thigh_{side}", f"Calf_{side}", f"Foot_{side}"])
let(head_zone, ["Head"])
let(rest, ["Hips", "Spine", "Chest", "Neck", "Head"])
let(rest & (z < .44 * s) & (x > -.02 * s), ["Thigh_L"]); let(rest & (z < .44 * s) & (x < .02 * s), ["Thigh_R"])
W = np.where(allow, 1.0 / (D + 0.01) ** 4, 0)
W /= W.sum(axis=1, keepdims=True)
# The generated mesh joins each arm to the torso, and its shoulder pads and
# sleeves are separate shells: the arm zone's edge was a hard step that tore
# and stretched the shoulder as the arm swung. Around each shoulder joint
# (not the head) a vertex is shared between Chest and UpperArm by where it
# sits - how far out along the upper arm, and how much nearer the arm than
# the torso axis - so overlapping shells move together and the joint fades.
def ramp(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)
for side, k in (("L", 1), ("R", -1)):
    h, t = (np.array(c) for c in J[f"UpperArm_{side}"][:2])
    along = ((V - h) @ (t - h)) / ((t - h) @ (t - h))
    near = torso_d / (torso_d + chain_d(side) + 1e-9)
    band = (np.linalg.norm(V - h, axis=1) < SHOULDER * s) & (k * x > 0) & ~head_zone
    share = (ramp(along, -.2, .45) * ramp(near, .4, .62))[band]
    row = np.zeros((band.sum(), len(names)))
    row[:, col["UpperArm_" + side]] = share
    row[:, col["Chest"]] = 1 - share
    W[band] = row
order = np.argsort(-W, axis=1)
keep = np.zeros_like(W, dtype=bool)
np.put_along_axis(keep, order[:, :3], True, axis=1)
W = np.where(keep, W, 0)
W /= W.sum(axis=1, keepdims=True)
for n in names:
    g = body.vertex_groups.new(name=n)
    i = col[n]
    for vi in np.nonzero(W[:, i] > 0.01)[0]:
        g.add([int(vi)], float(W[vi, i]), "REPLACE")
mod = body.modifiers.new("rig", "ARMATURE"); mod.object = arm
body.parent = arm
for e in attached:   # rigid parts on the head
    mw = e.matrix_world.copy()
    e.parent = arm; e.parent_type = "BONE"; e.parent_bone = "Head"
    e.matrix_world = mw
print("ZONES arm", int(arm_zone["L"].sum()), int(arm_zone["R"].sum()), "leg", int(leg_zone["L"].sum()), int(leg_zone["R"].sum()),
      "head", int(head_zone.sum()), "verts", len(V), "scale %.3f" % s, "attached", [e.name for e in attached])

# ---- material: base colour only, matte, small texture (as Butter)
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf or mat.name.startswith("visor"):
        continue
    for nm in ("Normal", "Metallic", "Roughness"):
        for l in list(bsdf.inputs[nm].links):
            mat.node_tree.links.remove(l)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.85
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.3
for img in list(bpy.data.images):
    if img.users == 0 or not any(n.type == "TEX_IMAGE" and n.image == img and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links)
                                  for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes):
        continue
    if img.size[0] > tex:
        img.scale(tex, tex)
bpy.ops.object.select_all(action="DESELECT")
arm.select_set(True)
for o in arm.children_recursive: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True,
                          export_image_format="JPEG", export_jpeg_quality=90,
                          export_animations=False)
bpy.ops.wm.save_as_mainfile(filepath=out.replace(".glb", ".blend"))
print("EXPORTED", out)
