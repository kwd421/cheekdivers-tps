// The engine two-bone IK (dist/js/engine/anim/ik.js) on the real skins
// (the four R41 rigs) at every frame of their recorded animation scenarios
// (tools/anim/golden/): each frame's arm re-solved to its own wrist gives the
// same bones as the chibi rig space's reachArm (view/actors/chibi-rig-space.js)
// to the bit. And a rig from every skinned model the game ships. Node cannot
// load GLBs: the nodes are read from the GLB's JSON.
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import * as THREE from "three";
import { rigFromBones } from "../../dist/js/engine/anim/rig.js";
import { PoseBuffer } from "../../dist/js/engine/anim/pose-buffer.js";
import { createRigOps } from "../../dist/js/engine/anim/rig-ops.js";
import { createTwoBoneIK } from "../../dist/js/engine/anim/ik.js";
import { createRigSpace } from "../../dist/js/view/actors/chibi-rig-space.js";
import { posedSkeleton } from "../../dist/js/engine/render/crowd/posed-skeleton.js";
import { poseByQuaternion } from "../../dist/js/engine/core/scene-matrices.js";

const ROOT = new URL("../../", import.meta.url), golden = new URL("tools/anim/golden/", ROOT);
const index = JSON.parse(fs.readFileSync(new URL("golden.json", golden), "utf8"));
const POLE = { L: [0.6, -1, -0.3], R: [-0.6, -1, -0.3] };

function skin(file) {
  const buffer = fs.readFileSync(new URL(`dist/assets/${file}`, ROOT));
  const json = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
  const joints = new Set(json.skins[0].joints);
  const nodes = json.nodes.map((n, i) => {
    const o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = n.name || "";
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const top = new THREE.Group(), visual = new THREE.Group();
  top.add(visual);
  for (const i of json.scenes[0].nodes) visual.add(nodes[i]);
  const bones = json.skins[0].joints.map((j) => nodes[j]), byName = new Map(bones.map((b) => [b.name, b]));
  // The skin's mesh (a stand-in): the rig space reads joint positions from its flat skeleton, as in the game.
  for (const bone of bones) poseByQuaternion(bone);
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  visual.add(mesh);
  top.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  const space = createRigSpace(top);
  space.setBones(byName, visual);
  assert.ok(posedSkeleton(mesh.skeleton), `${file}: flat skeleton`);
  const rig = rigFromBones(bones, top), ops = createRigOps(rig);
  return { top, bones, byName, space, rig, ops, ik: createTwoBoneIK(ops) };
}

let frames = 0;
const expected = new Map([["common-body.glb", 65], ["elves/taida-r41.glb", 77],
  ["elves/taida-field-r41.glb", 17], ["elves/allet-r41.glb", 17], ["elves/layze-r41.glb", 17]]);
for (const [file, elf, total] of [
  ["elves/taida-field-r41.glb","taida",1000], ["elves/taida-r41.glb","taida",1000],
  ["elves/allet-r41.glb","allet",280], ["elves/layze-r41.glb","layze",80],
]) {
  const before = frames;
  const s = skin(file), { rig, ops, ik } = s, pose = new PoseBuffer(rig.count), solved = new PoseBuffer(rig.count);
  const arms = ["L", "R"].map((side) => ({ side, c: ik.chain({ upper: `UpperArm_${side}`, lower: `Forearm_${side}`, end: `Hand_${side}` }) }));
  const wrist = new THREE.Vector3(), goal = new Float64Array(6), hand = new Float64Array(3);
  for (const [name, meta] of Object.entries(index.scenarios)) {
    if (!name.startsWith(elf + "-") && !name.includes("-" + elf + "-")) continue;
    const data = new Float64Array(zlib.gunzipSync(fs.readFileSync(new URL(`${name}.f64.gz`, golden))).buffer.slice(0));
    const width = data.length / meta.frames, at = new Map();
    let offset = 0;
    for (const [label, n] of meta.labels) { at.set(label, offset); offset += n; }
    for (const { c } of arms) for (const joint of [c.upper, c.lower, c.end])
      assert.ok(at.has("bone:" + rig.names[joint]), file + " " + name + " " + rig.names[joint]);
    for (let f = 0; f < meta.frames; f++, frames++) {
      for (let i = 0; i < rig.count; i++) {
        const o = at.get("bone:" + rig.names[i]);
        if (o === undefined) continue;
        const b = f * width + o;
        pose.setRotation(i, data[b], data[b + 1], data[b + 2], data[b + 3]);
        pose.setPosition(i, data[b + 4], data[b + 5], data[b + 6]);
      }
      for (const { side, c } of arms) {
        pose.writeBones(s.bones);
        s.space.local(s.byName.get(`Hand_${side}`), wrist);
        s.space.reachArm(side, wrist.clone());
        ops.modelPosition(pose, c.end, hand, 0);
        goal.set([hand[0], hand[1], hand[2], ...POLE[side]]);
        solved.copy(pose);
        ik.reach(solved, c, goal, 0);
        for (const i of [c.upper, c.lower]) {
          const q = s.bones[i].quaternion;
          assert.deepEqual([...solved.q.subarray(i * 4, i * 4 + 4)], [q.x, q.y, q.z, q.w], `${name} frame ${f} ${rig.names[i]}`);
        }
      }
    }
  }
  assert.equal(frames-before, total, file);
}
console.log(`anim-ik-glb: ${frames} golden frames, both arms = reachArm to the bit`);

// 2. A rig from every skinned model the game ships (one per skin, sides _L/_R):
//    exported scales carry float noise (ceo.glb's Thigh_L z 1.0000135), within
//    the engine's and the chibi rig space's one rule (uniformScale, relative 1e-4).
{
  const files = [];
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = new URL(e.name + (e.isDirectory() ? "/" : ""), dir);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith(".glb")) files.push(p);
  } };
  walk(new URL("dist/assets/", ROOT));
  let rigs = 0;
  for (const file of files) {
    const buffer = fs.readFileSync(file), json = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
    const path = file.href.slice(new URL("dist/assets/", ROOT).href.length);
    if (expected.has(path)) {
      assert.deepEqual(json.skins?.map(s => s.joints.length), [expected.get(path)], path);
      expected.delete(path);
    }
    if (!json.skins) continue;
    const joints = new Set(json.skins.flatMap((k) => k.joints));
    const nodes = json.nodes.map((n, i) => {
      const o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
      o.name = n.name || "";
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
      return o;
    });
    json.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
    const top = new THREE.Group();
    for (const i of json.scenes[0].nodes) top.add(nodes[i]);
    for (const k of json.skins) { rigFromBones(k.joints.map((j) => nodes[j]), top, { sides: ["_L", "_R"] }); rigs++; }
  }
  console.log(`anim-ik-glb: a rig from each of ${rigs} skins in dist/assets`);
  assert.deepEqual([...expected.keys()], [], "missing TPS skin or shared animation base");
}
