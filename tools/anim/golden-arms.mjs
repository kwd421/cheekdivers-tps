// Arms of two animation golden recordings side by side (golden.mjs record,
// e.g. the shipped tools/anim/golden and one from a checkout trying another
// elbow rule): per scenario and arm, the forearm's largest turn between
// frames in each (model space, Hips down) and how far the hand's model
// rotation is from the first recording's, mean and largest.
//   node tools/anim/golden-arms.mjs <first dir> <second dir> [scenario,...]
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import * as THREE from "three";

const [first, second, only] = process.argv.slice(2);
if (!first || !second) { console.error("usage: golden-arms.mjs <first dir> <second dir> [scenario,...]"); process.exit(2); }
const index = JSON.parse(fs.readFileSync(path.join(first, "golden.json"), "utf8"));
const load = (dir, name) => new Float64Array(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${name}.f64.gz`))).buffer.slice(0));
const degrees = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI;
const names = only ? only.split(",") : Object.keys(index.scenarios);
for (const name of names) {
  const meta = index.scenarios[name];
  if (!meta || !fs.existsSync(path.join(second, `${name}.f64.gz`))) continue;
  const a = load(first, name), b = load(second, name), width = a.length / meta.frames, at = new Map();
  let offset = 0;
  for (const [label, n] of meta.labels) { at.set(label, offset); offset += n; }
  if (!at.has("bone:Forearm_R")) continue;
  const turn = (data, f, bone) => { const k = f * width + at.get("bone:" + bone); return new THREE.Quaternion(data[k], data[k + 1], data[k + 2], data[k + 3]); };
  const row = [];
  for (const side of ["R", "L"]) {
    const chain = ["Hips", "Spine", "Chest", `UpperArm_${side}`, `Forearm_${side}`], hand = [...chain, `Hand_${side}`];
    const model = (data, f, bones) => bones.reduce((q, bone) => q.multiply(turn(data, f, bone)), new THREE.Quaternion());
    let jumpA = 0, jumpAt = 0, jumpB = 0, mean = 0, most = 0;
    for (let f = 0; f < meta.frames; f++) {
      const d = degrees(model(a, f, hand), model(b, f, hand));
      mean += d / meta.frames; most = Math.max(most, d);
      if (!f) continue;
      const ja = degrees(model(a, f - 1, chain), model(a, f, chain)), jb = degrees(model(b, f - 1, chain), model(b, f, chain));
      if (ja > jumpA) { jumpA = ja; jumpAt = f; }
      jumpB = Math.max(jumpB, jb);
    }
    row.push(`${side}: forearm jump ${jumpA.toFixed(1)}@${jumpAt} -> ${jumpB.toFixed(1)} | hand off mean ${mean.toFixed(2)} max ${most.toFixed(1)}`);
  }
  console.log(name.padEnd(26), row.join("  ;  "));
}
