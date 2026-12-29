import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { packWebRig } from "../rig/pack-rig.mjs";
import { RIG_FACES } from "../../dist/js/content/actors/rig-faces.js";
import { fitRigFace } from "../../dist/js/view/actors/rig-skin.js";
import { unpackPoints, batchRigParts, flat, widthOf, pointCount, unpackRig, trimRigPatch, relaxRigWeights } from "../../dist/js/engine/render/actors/rig-file.js";
import { RigActor, loadRigFile } from "../../dist/js/engine/render/actors/rig-actor.js";
import { trailStep } from "../../dist/js/engine/render/actors/rig-layers.js";
import { Group, Matrix4, Vector3, Vector4 } from "three";
import { contactShade } from "../../dist/js/engine/render/actors/rig-look.js";
import { surfaceShader } from "../../dist/js/engine/render/actors/rig-shaders.js";
import { dressFlash } from "../../dist/js/view/actors/rig-dress.js";

test("the light on a rig reads the live muzzle and clears for an empty hand or hidden gun", () => {
  const light = new Vector4();
  const barrel = x => {
    const root = new Group(), muzzle = new Group();
    root.position.set(x, 1, -5);
    muzzle.position.z = .75;
    root.add(muzzle);
    root.heldVisual = { flash: { root: new Group(), lastAge: 0, spec: { life: .082 } } };
    return { root, muzzle };
  };
  const right = barrel(2), left = barrel(1);
  dressFlash(light, right);
  assert.deepEqual(light.toArray(), [2, 1, -4.25, 1]);
  right.root.heldVisual.flash.lastAge = .05;
  dressFlash(light, right, left);
  assert.deepEqual(light.toArray(), [1, 1, -4.25, 1]);
  left.root.visible = false;
  right.root.position.x = 3;
  dressFlash(light, right, left);
  assert.ok(light.w > 0 && light.w < .5 && light.x === 3);
  right.root.heldVisual.flash.root.visible = false;
  dressFlash(light, right);
  assert.equal(light.w, 0);
  dressFlash(light, barrel(0));
  dressFlash(light);
  assert.equal(light.w, 0);
});

test("only marked iris layers move the gaze", () => {
  const layer = { flat: true, tex: "iris", pars: "" };
  assert.match(surfaceShader({ ...layer, gaze: true }).vertexShader, /U=uv-gaze\*vec2\(sign\(position.x\),1.\)/);
  assert.doesNotMatch(surfaceShader(layer).vertexShader, /gaze/);
});

test("loose cloth follows travel, frees its leading hem and rests at a stop or in a roll", () => {
  const up = new Vector3(0, 1, 0);
  const front = { b: [0, 1, 2, 3], hem: { from: 1, face: 1, side: -1, drag: 1, lift: 2, part: 3 } };
  const move = (x, z, n = 3, speed = 4, loose = 1, h = .08) => {
    const v = new Vector3();
    trailStep(v, front, n, h, new Vector3(x, 0, z), up, speed, 1 / 60, loose);
    return v;
  };
  const forward = move(0, 1), back = move(0, -1), side = move(1, 0);
  assert.ok(forward.z < 0 && back.z > 0 && side.x < 0 && side.z === 0);
  assert.ok(forward.x < 0 && back.x === 0 && forward.y > move(0, 1, 1).y);
  assert.ok(move(-1, 0, 3, 4, 1, .002).x > -side.x);
  assert.equal(move(0, 1, 0).length(), 0);
  assert.equal(move(0, 1, 3, 4, 0, 0).length(), 0);
  assert.equal(move(0, 1, 3, 0).length(), 0);
  assert.deepEqual(move(0, 1, 3, 55), forward);
});

test("packed face patches keep winding, ghost prefix and every matching attribute", () => {
  const widths = { v: 3, j: 4, w: 4, uv: 2, on: 3, ow: 1 };
  const m = { i: Uint16Array.of(42, 0, 39, 39, 0, 8), contour: Uint16Array.of(42, 0, 8),
    gn: 3, widths, packed: { ...widths, i: 1, contour: 1 } };
  for (const [key, width] of Object.entries(widths)) {
    const T = key === "j" ? Uint16Array : Float32Array;
    m[key] = T.from({ length: width * 43 }, (_, i) => i);
  }
  const ids = [...m.i];
  trimRigPatch(m);
  assert.equal(pointCount(m), 4);
  assert.deepEqual([...m.i], [0, 1, 2, 2, 1, 3]);
  assert.deepEqual([...m.contour], [0, 1, 3]);
  assert.equal(m.gn, 3);
  for (const [key, width] of Object.entries(widths)) {
    assert.equal(m[key].length, width * 4);
    for (let i = 0; i < ids.length; i++) for (let k = 0; k < width; k++)
      assert.equal(m[key][m.i[i] * width + k], ids[i] * width + k);
  }
});

test("joint masks leave the other side of a seam fixed across multiple weight passes", () => {
  const panel = { k: "body", i: [0, 1, 2], widths: { v: 3, j: 4, w: 4 },
    v: Float32Array.of(0, 0, 0, 0, 1, 0, 1, 0, 0),
    j: Uint16Array.of(1, 0, 0, 0, 2, 0, 0, 0, 3, 1, 0, 0),
    w: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0) };
  const old = structuredClone(panel), options = { parts: ["body"], passes: 2, blend: .5 };
  relaxRigWeights([panel], options, new Set([9]));
  assert.deepEqual(panel, old);
  relaxRigWeights([panel], options, new Set([1]));
  for (const key of ["w", "j"]) assert.deepEqual(panel[key].slice(4), old[key].slice(4));
  const on = (joint) => panel.w[panel.j.slice(0, 4).indexOf(joint)];
  assert.deepEqual([on(1), on(2), on(3)], [.25, .375, .375]);
});

test("weight relaxation stitches only named panels and selected neighbours within one bind space", () => {
  const panel = (k, x, bone) => ({ k, i: [0, 1, 2], widths: { v: 3, j: 4, w: 4 },
    v: Float32Array.of(0, 0, 0, 0, 1, 0, x, 1, 0, .1, 0, 0),
    j: Uint16Array.from({ length: 16 }, (_, i) => i % 4 ? 0 : i === 12 ? 7 : bone),
    w: Float32Array.from({ length: 16 }, (_, i) => i % 4 ? 0 : 1) });
  const a = panel("a", 1, 1), b = panel("b", -1, 2), c = panel("c", -1, 3);
  const options = { parts: ["a", "b"], passes: 3, blend: .56 };
  const plain = structuredClone(a);
  b.bound = true;
  relaxRigWeights([a, b, c], options);
  assert.deepEqual(a, plain);
  b.bound = false;
  relaxRigWeights([a, b, c], options);
  for (const key of ["w", "j"]) assert.deepEqual(a[key].slice(0, 8), b[key].slice(0, 8));
  for (const m of [a, b]) {
    assert.ok(m.w[1] > 0 && m.w[9] > 0);
    assert.deepEqual([...m.j.slice(12)], [7, 0, 0, 0]);
    for (let i = 0; i < 16; i += 4) {
      const weights = m.w.slice(i, i + 4);
      assert.ok(Math.abs(weights.reduce((x, y) => x + y) - 1) < 1e-6);
      assert.deepEqual(weights, weights.slice().sort().reverse());
    }
  }
  assert.deepEqual(c, panel("c", -1, 3));
});

test("a driven costume tracks a 144 Hz display without stepping its springs at 144 Hz", () => {
  let sim = 0, poses = 0, uploads = 0;
  const actor = { rest: 0, gather: 0, laid: 1, phase: 0, walk: 0, up: { y: 1 }, chains: [], drapes: [], folds: [],
    source() { poses++; }, follow() { this.source(); }, towards() {}, leaning() { return 0; },
    simulate() { sim++; }, fk() {}, skin() { uploads++; } };
  for (let i = 0; i < 144; i++) RigActor.prototype.update.call(actor, 1 / 144, 0);
  RigActor.prototype.update.call(actor, 0, 0);
  assert.deepEqual([sim, poses, uploads], [60, 144, 144]);
  // An explicit same-frame resample, e.g. the shot seen after the pose event.
  RigActor.prototype.update.call(actor, 0, 0, null, true);
  assert.deepEqual([sim, poses, uploads], [60, 145, 145]);
});

test("a thrown body carries its hair, loose clothes and folds between spring ticks without adding velocity", () => {
  const file = new URL("../../dist/assets/characters/uros/rig_fs.json", import.meta.url);
  const rig = JSON.parse(fs.readFileSync(file, "utf8"));
  rig.meshes = []; // Use all authored chains and drapes without loading textures or a renderer.
  const actor = new RigActor(rig, {}), hips = actor.bones[actor.id.Hips], offset = new Vector3();
  try {
    hips.driven = true;
    actor.drive(() => hips.w.copy(hips.o).add(offset));
    const loose = actor.bones.filter(b => b.chain || b.fold).map(b =>
      ({ b, position: b.w.clone(), velocity: b.w.clone().sub(b.prev) }));
    assert.ok(loose.some(({ b }) => b.chain) && loose.some(({ b }) => b.fold));
    function sample(dt) {
      actor.update(dt, 0, null, dt === 0);
      for (const { b, position, velocity } of loose) {
        assert.ok(b.w.clone().sub(offset).distanceTo(position) < 1e-8, b.n);
        if (b.chain) assert.ok(b.w.clone().sub(b.prev).distanceTo(velocity) < 1e-8, b.n);
      }
    }
    // A fixed loot origin, a rapidly sampled fall, then a respawn snap.
    for (let i = 1; i <= 24; i++) {
      offset.set(-8.35, .9, .12).multiplyScalar(i / 24 / 1.73);
      sample(.0003);
    }
    offset.set(0, 0, 0);
    sample(0);
  } finally { actor.dispose(); }
});

test("collar shade follows its bone, shared by the selected bent parts on one actor only", () => {
  const spec = { bone: "Test", parts: ["mantle", "collar"], at: [1, 0, 0],
    radius: [.2, .3, .2], tint: [.8, .7, .72] };
  const data = { bones: [{ n: "Test" }], contactShade: spec };
  const a = contactShade(data), b = contactShade(data), neck = { k: "collar", pars: "" };
  const cloth = { bendPalette: {} }, second = { bendPalette: {} }, other = { bendPalette: {} };
  assert.equal(a.apply(neck, {}), null);
  assert.equal(a.apply({ k: "cap" }, cloth), null);
  const shader = surfaceShader(neck, a.apply(neck, cloth));
  assert.match(shader.vertexShader, /at-rigShadeAt/);
  assert.match(shader.fragmentShader, /dot\(shadeDelta,shadeDelta\)/);
  assert.doesNotMatch(surfaceShader(neck).vertexShader, /shadeDelta/);
  a.apply({ k: "mantle" }, second);
  b.apply(neck, other);
  assert.equal(cloth.rigShadeAt, second.rigShadeAt);
  assert.notEqual(cloth.rigShadeAt, other.rigShadeAt);
  a.pose([new Matrix4().makeTranslation(0, 2, 3)]);
  assert.deepEqual(cloth.rigShadeAt.value.toArray(), [1, 2, 3]);
  assert.deepEqual(other.rigShadeAt.value.toArray(), [0, 0, 0]);
  assert.equal(contactShade({ ...data, bones: [] }), null);
});

test("a woven finish only runs on opted-in opaque costume layers, with one shadow read", () => {
  const cloth = { k: "sleeve", tex: "paint", brocade: true, pars: "" };
  const shader = surfaceShader(cloth).fragmentShader;
  assert.match(shader, /vec3 woven/);
  assert.equal(shader.split("void main()").at(-1).match(/sunOpen\(\)/g)?.length, 1);
  for (const mode of [{ lit: "face" }, { lit: "none" }, { alpha: 1 }, { flat: 1 }, { tex: null }, { brocade: false }]) {
    const part = { ...cloth, ...mode };
    assert.equal(surfaceShader(part).fragmentShader, surfaceShader({ ...part, brocade: false }).fragmentShader);
  }
});

// A rig file packed by tools/rig/pack-rig.mjs reads back as the same numbers (rig-file.js).
test("packed rig arrays read back as made", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rig-pack-"));
  const mesh = { k: "body", tex: "robe", gn: 3, v: [[0, 1, 2], [3.5, 4, 5], [6, 7, -8.25]], n: [[0, 1, 0], [0, 1, 0], [1, 0, 0]],
    uv: [[0, 0], [1, 0], [0.5, 1]], j: [[1, 70000 % 300, 0, 0], [2, 0, 0, 0], [368, 1, 0, 0]], w: [[1, 0, 0, 0], [0.5, 0.5, 0, 0], [0.75, 0.25, 0, 0]],
    ow: [0.1, 0.2, 0.3], i: [0, 1, 2, 2, 1, 0], col: [1, 0.5, 0.25] };
  const source = { bones: [{ n: "root" }], meshes: [structuredClone(mesh)] };
  fs.writeFileSync(path.join(dir, "in.json"), JSON.stringify(source));
  execFileSync(process.execPath, ["tools/rig/pack-rig.mjs", path.join(dir, "in.json"), path.join(dir, "rig.json")]);
  const packed = JSON.parse(fs.readFileSync(path.join(dir, "rig.json"), "utf8"));
  assert.equal(packed.buffers, "rig.bin");
  assert.equal(packed.meshes[0].v, undefined);
  const bytes = fs.readFileSync(path.join(dir, "rig.bin"));
  const fetched = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url) => { fetched.push(String(url)); return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }; };
  try {
    const data = await unpackRig(packed, null, "bundle/rig-HASH.bin");
    const m = data.meshes[0];
    assert.deepEqual(fetched, ["bundle/rig-HASH.bin"]);
    assert.equal(pointCount(m), 3);
    assert.equal(widthOf(m, "w"), 4);
    for (const key of ["v", "n", "uv", "j", "w", "ow", "i"]) assert.deepEqual([...flat(m[key])], mesh[key].flat().map(Math.fround), key);
    assert.ok(m.i instanceof Uint16Array && m.j instanceof Uint16Array && m.v instanceof Float32Array);
    assert.deepEqual(m.col, mesh.col);
    assert.equal(m.gn, 3);
    // the made form still reads (nested arrays)
    assert.equal(pointCount(mesh), 3);
    assert.equal(widthOf(mesh, "uv"), 2);
  } finally {
    globalThis.fetch = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("delivery rig keeps the animated face, indexed paint, joints and cloth intact", async () => {
  const id = "uros/rig_fs", file = "dist/assets/characters/" + id, profile = RIG_FACES[id];
  const layout = JSON.parse(fs.readFileSync(file + ".json")), source = fs.readFileSync(file + ".bin");
  const surfaces = JSON.parse(fs.readFileSync("tools/rig/" + profile.topology));
  const { data, bin } = await packWebRig(layout, source, profile, surfaces);
  const read = (json, bytes) => unpackPoints(json, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const old = read(layout, source), copy = read(data, bin);
  assert.ok(bin.length < source.length * .5);
  for (const key of ["bones", "chains"]) assert.deepEqual(copy[key], old[key]);
  assert.ok(copy.meshes.reduce((n, m) => n + m.i.length / 3, 0) < 39000);
  for (const [k, a] of old.meshes.entries()) {
    const b = copy.meshes[k];
    assert.equal(b.k, a.k);
    if (!surfaces[a.k]) {
      trimRigPatch(a);
      for (const field of Object.keys(a.packed)) assert.deepEqual(b[field], a[field], a.k + " " + field);
      continue;
    }
    assert.equal(b.tex, a.tex);
    const { anchors, skin, quads, patch } = surfaces[a.k];
    if (anchors) {
      const indices = [...a.i];
      if (patch) indices.splice(3 * patch.first, 3 * patch.count, ...patch.indices);
      assert.deepEqual([...b.i], indices);
      assert.deepEqual(b.uv, a.uv);
      for (const [ids, p] of anchors) for (const id of ids)
        assert.deepEqual(b.v.subarray(id * 3, id * 3 + 3), Float32Array.from(p));
    } else {
      assert.equal(b.i.length, quads.length * 1.5);
      if (skin) assert.ok(b.widths.j === 4 && b.widths.w === 4 && b.i.length <= a.i.length);
      else assert.ok(b.j.every(id => id === a.j[0]) && b.w.every(w => w === 1));
    }
    const rows = anchors ? anchors.flatMap(([ids, , row]) => ids.map(id => [id, row])) : skin?.entries() ?? [];
    for (const [id, row] of rows) for (let k = 0; k < b.widths.j; k++) {
      const i = id * b.widths.j + k;
      assert.equal(b.j[i], row[2 * k] ?? 0);
      assert.equal(b.w[i], Math.fround(row[2 * k + 1] ?? 0));
    }
    if (a.k.startsWith("sleeve")) {
      const arm = a.k === "sleeveL" ? "Left" : "Right";
      assert.ok(b.j.some(id => copy.bones[id].n === arm + "Arm"));
      assert.ok(b.j.some(id => copy.bones[id].n.startsWith("Sleeve")));
      assert.ok(b.j.filter((id, i) => copy.bones[id].n === arm + "ForeArm" && b.w[i] === 1).length >= 12);
    }
    assert.ok(b.i.every(v => v < pointCount(b)));
    if (b.shut) assert.ok(b.shut.length === b.v.length && b.shut.every(Number.isFinite));
  }
  const mesh = Object.fromEntries(copy.meshes.map(m => [m.k, m])), face = mesh.head, { quads } = surfaces.head;
  assert.ok(face.i.length / 3 < 5400 && face.contour.length / 3 < 1900);
  assert.ok(face.contour.length > 0 && face.contour.length % 3 === 0 && face.contour.every(i => i < pointCount(face)));
  // Both lids and the mouth meet a complete skin boundary in every pose.
  const edges = new Set(), pt = (v, i) => new Vector3().fromArray(v, 3 * i);
  quads.forEach((a, i) => {
    const b = quads[i % 4 === 3 ? i - 3 : i + 1];
    if (!edges.delete(b + "/" + a)) edges.add(a + "/" + b);
  });
  const points = Array.from({ length: pointCount(face) }, (_, i) => pt(face.v, i));
  for (const [m, count] of [[mesh.wall1, 44], [mesh["wall-1"], 44], [mesh.facedecal, 20]]) {
    const rim = Array.from({ length: count }, (_, i) => points.findIndex(p => p.equals(pt(m.v, i))));
    rim.forEach((v, i) => {
      assert.ok(edges.delete(v + "/" + rim[(i + 1) % count]));
      assert.deepEqual(pt(face.shut, v), pt(m.shut ?? m.v, i));
      for (const name of Object.keys(surfaces.head.poses)) {
        const key = "pose." + name;
        assert.deepEqual(pt(face[key], v), m[key] ? pt(m[key], i) : new Vector3());
      }
    });
  }
  assert.equal(edges.size, 64);
  // Cheek paint keeps the same diagonals and normal offset at full blink.
  const triangles = (m, ids) => Array.from({ length: m.i.length / 3 }, (_, i) =>
    Array.from(m.i.subarray(i * 3, i * 3 + 3), j => ids ? ids[j] : j).join());
  const skinTris = new Set(triangles(face));
  for (const paint of [mesh.blush1, mesh["blush-1"]]) {
    const ids = Array.from({ length: pointCount(paint) }, (_, i) => {
      const at = v => pt(v, i).addScaledVector(pt(paint.n, i), -.000425);
      const rest = at(paint.v), id = points.findIndex(v => rest.distanceTo(v) < 2e-7);
      assert.ok(id >= 0 && at(paint.shut).distanceTo(pt(face.shut, id)) < 2e-7);
      return id;
    });
    assert.ok(triangles(paint, ids).every(t => skinTris.has(t)));
  }
  fitRigFace(face, profile.headFit);
  // The last open loop is the jaw. Its counterpart must wind the other
  // way and follow the same joint, even when the head turns or blinks.
  const { body } = mesh, rim = new Map();
  for (let i = 0; i < pointCount(body); i++) {
    const j = i * body.widths.j;
    if (body.j[j] === face.j[0] && body.w[j] === 1) rim.set(pt(body.v, i).toArray().join(), i);
  }
  for (const edge of edges) {
    const [a, b] = edge.split("/").map(id => {
      assert.equal(pt(face.blink, +id).lengthSq(), 0);
      return rim.get(pt(face.v, +id).toArray().join());
    });
    assert.ok(body.i.some((v, j, tri) => v === b && tri[j % 3 === 2 ? j - 2 : j + 1] === a), "neck " + edge);
  }
  // Check winding through the stroke. The ink proxy can fold through
  // the opening even when the full lip rings are fine.
  const centre = new Vector3(0, .182, .039);
  for (const key of ["blink", ...Object.keys(surfaces.head.poses).map(k => "pose." + k)]) {
    for (let step = 0; step <= 10; step++) {
      const pose = points.map((_, i) => pt(face.v, i).addScaledVector(pt(face[key], i), step / 10));
      for (const list of [face.i, face.contour]) for (let j = 0; j < list.length; j += 3) {
        const a = pose[list[j]], b = pose[list[j + 1]], c = pose[list[j + 2]];
        const normal = b.clone().sub(a).cross(c.clone().sub(a));
        assert.ok(normal.dot(a.clone().sub(centre)) > 0, key + " at " + step + ", triangle " + j / 3);
      }
    }
  }
  face.press = profile.press.radius;
  copy.meshes = [face];
  const actor = new RigActor(copy, {});
  let freed = 0;
  try {
    const [skin, shadow] = actor.parts[0].meshes;
    const ink = skin.children.find(c => c.userData.outline);
    assert.ok(shadow.userData.shadowProxy);
    assert.equal(ink.geometry, shadow.geometry);
    assert.equal(ink.geometry.index.array, face.contour);
    assert.equal(skin.geometry.index.array, face.i);
    for (const k of ["position", "outlineScale", "lidDelta"]) {
      assert.ok(skin.geometry.attributes[k]);
      assert.equal(ink.geometry.attributes[k], skin.geometry.attributes[k]);
    }
    ink.geometry.addEventListener("dispose", () => freed++);
  } finally { actor.dispose(); }
  assert.equal(freed, 1);
});

test("pack-rig zeroes the line width of covered sheet edges", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rig-pack-"));
  const sheet = (z) => ({ k: "hair", v: [[0, 0, z], [0.1, 0, z], [0, 0.1, z], [0.1, 0.1, z]], n: Array(4).fill([0, 0, 1]),
    ow: [1, 1, 1, 1], i: [0, 1, 2, 2, 1, 3] });
  const small = { ...sheet(0.01), v: [[0.03, 0.03, 0.01], [0.07, 0.03, 0.01], [0.03, 0.07, 0.01], [0.07, 0.07, 0.01]] };
  fs.writeFileSync(path.join(dir, "in.json"), JSON.stringify({ bones: [], meshes: [sheet(0), small] }));
  try {
    execFileSync(process.execPath, ["tools/rig/pack-rig.mjs", path.join(dir, "in.json"), path.join(dir, "rig.json")]);
    const packed = JSON.parse(fs.readFileSync(path.join(dir, "rig.json"), "utf8")), bytes = fs.readFileSync(path.join(dir, "rig.bin"));
    const ow = (m) => { const [, at, length] = m.packed.ow; return [...new Float32Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + length * 4))]; };
    assert.deepEqual(ow(packed.meshes[0]), [1, 1, 1, 1]); // nothing of its kind behind it
    assert.deepEqual(ow(packed.meshes[1]), [0, 0, 0, 0]); // 1 cm over the big sheet
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("costume draw groups preserve every bone and the through-fringe index ranges", () => {
  const mesh = (k, j) => ({
    k, tex: "ink", flat: 1, packed: { v: ["f32"], j: ["u16"], w: ["f32"], i: ["u16"] },
    widths: { v: 3, j: 1, w: 1 }, v: Float32Array.of(0, 0, 0, j, 1, 0, 0, 0, 1),
    j: Uint16Array.of(j, j, j), w: Float32Array.of(1, 1, 1), i: Uint16Array.of(0, 1, 2, 2, 0, 1),
  });
  const a = { ...mesh("a", 12), gn: 3 }, b = { flat: 1, ...mesh("b", 30) }, c = { ...mesh("c", 17), gn: 3 };
  const [both] = batchRigParts([a, b, c], [["a", "b", "c"]]);
  assert.deepEqual([...both.j], [12, 12, 12, 30, 30, 30, 17, 17, 17]);
  assert.equal(pointCount(both), 9);
  assert.equal(both.gn, 12);
  assert.deepEqual([...both.i], [0, 1, 2, 3, 4, 5, 5, 3, 4, 6, 7, 8, 2, 0, 1, 8, 6, 7]);
  assert.equal(both.packed, undefined);
  assert.deepEqual([...a.i], [0, 1, 2, 2, 0, 1]);
  // A stationary socket, a movable lid and an unmoving brow can share
  // one draw without leaking the shape displacement across a boundary.
  b.blink = Float32Array.of(0, -.02, 0, 0, -.01, 0, 0, -.02, 0);
  b["pose.intent"] = b.blink;
  const [eye] = batchRigParts([a, b, c], [["a", "b", "c"]]);
  assert.deepEqual([...eye.blink], [...new Float32Array(9), ...b.blink, ...new Float32Array(9)]);
  assert.deepEqual(eye["pose.intent"], eye.blink);
  assert.deepEqual(eye.i, both.i);
  assert.match(surfaceShader({ ...eye, pars: "" }).vertexShader, /max\(blink,wink\*sign\(position.x\)\)\*lidDelta/);
  assert.doesNotMatch(surfaceShader({ ...both, pars: "" }).vertexShader, /lidDelta/);
  b.tex = "other";
  for (const names of [["a", "b"], ["a", "a"], ["a", "absent"]])
    assert.deepEqual(batchRigParts([a, b], [names]), [a, b]);
});

test("maps decoded for the GPU keep the rig atlas upright and release the bitmap with its texture", async t => {
  const { ImageBitmapLoader, TextureLoader, Texture, NoColorSpace } = await import("three");
  const { loadRawMap } = await import("../../dist/js/engine/render/staged-prepare.js");
  const prior = globalThis.createImageBitmap, close = t.mock.fn();
  globalThis.createImageBitmap = t.mock.fn();
  t.after(() => {
    if (prior) globalThis.createImageBitmap = prior;
    else delete globalThis.createImageBitmap;
  });
  t.mock.method(TextureLoader.prototype, "loadAsync", async url => new Texture({ url }));
  t.mock.method(ImageBitmapLoader.prototype, "loadAsync", async function (url) {
    return { url, ...this.options, close };
  });
  const rig = { meshes: [{ tex: "hair", hp: true }, { tex: "brow" }] };
  const { maps } = await loadRigFile({ rig, textures: "look/", atlas: ["brow"] });
  assert.equal(maps.brow.image.url, "look/brow_t.png");
  assert.equal(maps.brow.image.imageOrientation, undefined);
  assert.equal(maps.hair.image.imageOrientation, "flipY");
  assert.equal(maps.hair.image.premultiplyAlpha, "none");
  assert.equal(maps.hair.colorSpace, NoColorSpace);
  assert.equal(maps.hair.generateMipmaps, false);
  const baked = await loadRawMap("baked.webp", { flipY: false });
  assert.equal(baked.image.imageOrientation, "none");
  assert.equal(close.mock.callCount(), 0);
  for (const map of [maps.hair, maps.brow, baked]) map.dispose();
  assert.equal(close.mock.callCount(), 2);
  delete globalThis.createImageBitmap;
  const fallback = await loadRawMap("baked.webp", { flipY: false });
  assert.equal(fallback.flipY, false);
  fallback.dispose();
});

test("rig atlas maps the original texel centres, orientation and colour space", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { Texture, NoColorSpace } = await import("three");
  const { packFlatLayers } = await import("../../dist/js/view/actors/rig-skin.js");
  const old = globalThis.document;
  try {
    globalThis.document = { createElement: () => createCanvas(1, 1) };
    const layer = (name, x, y) => ({ tex: name, flat: 1, packed: { uv: ["f32"] },
      uv: Float32Array.of((x + .5) / 512, 1 - (y + .5) / 512) });
    const maps = {}, meshes = [layer("one", 200, 234), layer("two", 390, 121), layer("cutout", 47, 57)];
    meshes[2].acut = true;
    for (const [i, m] of meshes.entries()) {
      const image = createCanvas(512, 512), ctx = image.getContext("2d");
      ctx.fillStyle = i === 0 ? "#ff0000" : "#00ff00";
      ctx.fillRect(Math.floor(m.uv[0] * 512), Math.floor((1 - m.uv[1]) * 512), 1, 1);
      maps[m.tex] = new Texture(image);
    }
    packFlatLayers({ data: { meshes }, maps }, ["one", "two", "cutout"]);
    assert.equal(meshes[0].tex, meshes[1].tex);
    assert.equal(meshes[2].tex, "cutout");
    assert.equal(maps.one, undefined);
    const sheet = maps[meshes[0].tex];
    assert.equal(sheet.colorSpace, NoColorSpace);
    const pixel = ({ uv }) => [...sheet.image.getContext("2d").getImageData(
      Math.floor(uv[0] * sheet.image.width), Math.floor((1 - uv[1]) * sheet.image.height), 1, 1).data];
    assert.deepEqual(pixel(meshes[0]), [255, 0, 0, 255]);
    assert.deepEqual(pixel(meshes[1]), [0, 255, 0, 255]);
  } finally {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  }
});

test("bundled rig points survive static gzip delivery and servers that decode before fetch", async () => {
  const { gzipSync } = await import("node:zlib");
  const raw = new Float32Array([.25, -.5, 0, 1, -1, .125]);
  const bytes = new Uint8Array(raw.buffer), gzip = gzipSync(bytes);
  const original = globalThis.fetch, decoder = globalThis.DecompressionStream;
  try {
    for (const encoded of [true, false]) for (const native of [true, false]) {
      globalThis.DecompressionStream = native ? decoder : undefined;
      globalThis.fetch = async () => new Response(encoded ? gzip : bytes);
      const file = { buffers: "points.bin", meshes: [{ packed: { v: ["f32", 0, raw.length] } }] };
      await unpackRig(file, null, "bundle/points.bin-TEST.gz?v=2");
      assert.deepEqual(file.meshes[0].v, raw);
    }
    globalThis.fetch = async () => new Response(null, { status: 404 });
    await assert.rejects(unpackRig({ buffers: "points.bin" }, null, "missing.gz"), /404/);
  } finally {
    globalThis.fetch = original;
    globalThis.DecompressionStream = decoder;
  }
});
