import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Matrix4, Texture, Triangle, Vector3 } from "three";
import { pressed, pressUniforms } from "../../dist/js/engine/render/actors/rig-skinning.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KEPT_FRAMES, MIXAMO_NAMES } from "../../dist/js/content/actors/mixamo-bones.js";
import { FACE_POSES, GLB_EYES, RIG_FACES } from "../../dist/js/content/actors/rig-faces.js";
import { installRigAssets } from "./asset-hooks.mjs";

// Inspect the exported skins, including any conversion by the GLB writer.
globalThis.self = globalThis;
const loader = new GLTFLoader().register(() => ({ name: "geometryOnly", loadTexture: () => Promise.resolve(new Texture()) }));
async function loadSkin(file) {
  const raw = await readFile(new URL("../../dist/assets/" + file + ".glb", import.meta.url));
  return (await loader.parseAsync(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), "")).scene;
}
const common = (await loadSkin("common-body")).getObjectByProperty("isSkinnedMesh", true).skeleton.bones;
const layout = bones => bones.map(b => [b.name, bones.indexOf(b.parent)]);
test("cheek contact follows a single actor across rigid and skinned face layers", () => {
  const frame = pressUniforms(), radius = [.044, .08, .025], bone = { value: new Matrix4() };
  const skin = { key: "face", uniforms: { bone }, pars: "vec3 placed(vec3 p,vec3 n){return p;}" };
  const face = pressed(skin, frame, radius), blush = pressed(null, frame, radius);
  assert.equal(face.uniforms.bone, bone);
  assert.equal(face.uniforms.contactPress.value.w, 0);
  assert.notEqual(face.key, blush.key);
  face.uniforms.contactPress.value.set(.12, .06, .13, 1);
  for (const name of Object.keys(frame)) assert.equal(face.uniforms[name], blush.uniforms[name]);
  assert.equal(blush.uniforms.contactPress.value.w, 1);
  assert.equal(pressUniforms().contactPress.value.w, 0);
  assert.equal(skin.uniforms.contactPress, undefined);
});


for (const [file, base, bones, depth, expressions] of [
  ["props/canoa", "Canoa", 87, .00135, 0],
]) test(file + " keeps pigment under the face and both layers on the same rig", async () => {
  const scene = await loadSkin(file);
  // Canoa appends extra joints. Keep the shared animation channels and their hierarchy intact.
  scene.traverse(m => {
    if (m.isSkinnedMesh) assert.deepEqual(layout(m.skeleton.bones.slice(0, common.length)), layout(common), m.name);
  });
  const surface = scene.getObjectByName(base + "CheekSkin"), inner = scene.getObjectByName(base + "Blush");
  assert.ok(surface.material.transparent && surface.material.opacity > 0 && surface.material.opacity < 1);
  assert.ok(!inner.material.transparent);
  assert.equal(surface.skeleton.bones.length, bones);
  assert.ok(surface.skeleton.bones.every((b,i) => b === inner.skeleton.bones[i]));
  const a = surface.geometry, b = inner.geometry;
  assert.deepEqual(a.index.array, b.index.array);
  for (const key of ["skinIndex", "skinWeight", "normal"]) assert.deepEqual(a.attributes[key].array, b.attributes[key].array);
  assert.equal(a.morphAttributes.position?.length ?? 0, expressions);
  for (let i = 0; i < expressions; ++i)
    assert.deepEqual(a.morphAttributes.position[i].array, b.morphAttributes.position[i].array);
  const delta = new Vector3(), p = new Vector3(), n = new Vector3();
  let deepest = 0;
  const edge = new Set();
  for (let i = 0; i < a.index.count; ++i) {
    const x = a.index.getX(i), y = a.index.getX(i % 3 === 2 ? i-2 : i+1);
    const key = Math.min(x,y) * a.attributes.position.count + Math.max(x,y);
    if (!edge.delete(key)) edge.add(key);
  }
  const count = a.attributes.position.count;
  for (let i = 0; i < count; ++i) {
    delta.fromBufferAttribute(a.attributes.position,i).sub(p.fromBufferAttribute(b.attributes.position,i));
    const d = delta.length();
    assert.ok(d <= depth + 1e-6);
    if (!surface.material.userData.toonFaceAt)
      assert.ok(delta.dot(n.fromBufferAttribute(a.attributes.normal, i)) >= -1e-6);
    deepest = Math.max(deepest, d);
  }
  // Toon lighting can use an ellipsoid. Check the actual skin triangles
  // facing out of the head, not their lighting normals.
  const tri = new Triangle();
  for (let i = 0; i < a.index.count; i += 3) {
    const ids = [a.index.getX(i), a.index.getX(i + 1), a.index.getX(i + 2)];
    tri.setFromAttributeAndIndices(a.attributes.position, ...ids).getNormal(n);
    if (n.z <= 0) continue;
    for (const j of ids) {
      delta.fromBufferAttribute(a.attributes.position, j).sub(p.fromBufferAttribute(b.attributes.position, j));
      assert.ok(delta.dot(n) >= -1e-6, "pigment crosses a cheek triangle");
    }
  }
  assert.ok(deepest > depth - 1e-6);
  assert.ok(edge.size);
  for (const key of edge) for (const i of [Math.floor(key/count), key%count])
    assert.ok(p.fromBufferAttribute(a.attributes.position,i).equals(delta.fromBufferAttribute(b.attributes.position,i)), "closed seam");
});

// Intermediate depth and reveal passes need the same vertex positions
// as the main pass. Check both GPU placement and GLB morph targets.
async function checkProxies(body, face) {
  const { PlayerBodyDepth, createBodyProxy } = await import("../../dist/js/view/game/player-body-depth.js");
  const { PlayerOcclusionReveal } = await import("../../dist/js/view/game/player-occlusion-reveal.js");
  for (const factory of [PlayerBodyDepth.prototype.material, PlayerOcclusionReveal.prototype.proxyMaterial]) {
    const cache = { materials: new Map(), bodyDepth: { uniforms: {} } };
    const skin = factory.call(cache, body, false), paint = factory.call(cache, face, false);
    assert.notEqual(skin, paint);
    assert.equal(paint, factory.call(cache, face, false));
    const proxy = createBodyProxy(face, paint);
    assert.equal(proxy.geometry, face.geometry);
    if (face.isSkinnedMesh) {
      assert.equal(proxy.skeleton, face.skeleton);
      assert.equal(proxy.morphTargetInfluences, face.morphTargetInfluences);
    } else {
      const shader = { uniforms: {}, vertexShader: "#include <begin_vertex>", fragmentShader: "" };
      paint.onBeforeCompile(shader);
      assert.ok(shader.vertexShader.includes("transformed = placed("));
      assert.equal(shader.uniforms.contactPress, face.material.uniforms.contactPress);
    }
    skin.dispose(); paint.dispose();
  }
}

test("Uros keeps the common animation channels, fitted bind and four weights per point", async t => {
  const { UROS_FILES } = await import("../../dist/js/view/actors/uros-files.js");
  const { skins } = await import("../../dist/js/view/actors/chibi-skins.js");
  await installRigAssets(t, UROS_FILES);
  t.after(() => skins.clear());
  const { PLAYER_APPEARANCE } = await import("../../dist/js/view/actors/appearances.js");
  const { PlayerView } = await import("../../dist/js/view/actors/player-view.js");
  const { COMMON } = await import("../../dist/js/view/actors/butter-appearance.js");
  const skin = await PLAYER_APPEARANCE.preload[0](), library = skins.get(COMMON.url);
  const profile = RIG_FACES["uros/rig_fs"], at = new Map(skin.rig.data.bones.map(b => [b.n, b.o]));
  const envelope = skin.scene.getObjectByProperty("isSkinnedMesh", true);
  assert.ok(envelope.userData.bodyShape && !envelope.visible);
  const { bones, boneInverses } = envelope.skeleton;
  assert.deepEqual(bones.map(b => b.name).sort(), common.map(b => b.name).sort());
  const weights = envelope.geometry.attributes.skinWeight;
  assert.equal(weights.itemSize, 4);
  const head = bones.findIndex(b => b.name === "Head");
  let rigid = 0;
  for (let i = 0; i < weights.count; i++) {
    const row = weights.array.subarray(4*i, 4*i+4);
    assert.ok(row.every(v => v >= 0 && v <= 1) && Math.abs(row.reduce((a,b) => a+b) - 1) < 1e-6, "weight " + i);
    if (envelope.geometry.attributes.skinIndex.getX(i) === head && row[0] === 1) rigid++;
  }
  assert.ok(rigid >= skin.rig.data.meshes.find(m => m.k === "head").v.length / 3);
  skin.scene.updateMatrixWorld(true);
  for (const [i,b] of bones.entries()) {
    const base = common.find(j => j.name === b.name);
    assert.equal(b.parent.name, base.parent.name);
    const [x,y,z] = at.get(MIXAMO_NAMES[b.name]);
    const rest = new Vector3(x,y+.514,z).multiplyScalar(profile.scale);
    const inverse = boneInverses[i].clone().invert();
    assert.ok(new Vector3().setFromMatrixPosition(inverse).distanceTo(rest) < 1e-5, b.name + " inverse bind");
    if (b.name === "Head" || b.name === "HeadEnd") rest.z -= profile.headFit.setback * profile.scale;
    const posed = inverse.setPosition(rest);
    assert.ok(posed.elements.every((value, k) => Math.abs(value - b.matrixWorld.elements[k]) < 1e-5), b.name);
    if (KEPT_FRAMES.has(b.name)) assert.ok(b.quaternion.clone().normalize().angleTo(base.quaternion.clone().normalize()) < 1e-5);
  }
  const from = library.scene.getObjectByName("Hips").position, to = skin.scene.getObjectByName("Hips").position;
  assert.ok(skin.clips.length && skin.clips.length === library.clips.length);
  for (const [i,clip] of skin.clips.entries()) {
    const source = library.clips[i];
    assert.equal(clip.name, source.name);
    assert.equal(clip.tracks.length, source.tracks.length);
    for (const [j,track] of clip.tracks.entries()) {
      const raw = source.tracks[j];
      assert.equal(track.name, raw.name);
      assert.deepEqual(track.times, raw.times);
      if (track.name !== "Hips.position") assert.deepEqual(track.values, raw.values);
      else assert.deepEqual(track.values, raw.values.map((v,k) =>
        to.getComponent(k%3) + (v - from.getComponent(k%3)) * (to.y / from.y)));
    }
  }
  const view = new PlayerView({}, () => 0, PLAYER_APPEARANCE);
  t.after(() => view.dispose());
  const layers = view.root.getObjectByName("Rig actor").getObjectsByProperty("isMesh", true);
  const cheeks = layers.filter(m => m.userData.placed?.uniforms?.contactPress && m.material.uniforms?.blink);
  assert.equal(cheeks.length, 2);
  assert.equal(cheeks[0].material.uniforms.contactPress, cheeks[1].material.uniforms.contactPress);
  await checkProxies(layers.find(m => m.geometry.attributes.bendBones0), cheeks[0]);
});

for (const [file, count, levels] of [["taida",77,3], ["taida-field",17,2], ["allet",17,2], ["layze",17,2]])
  test(file + " R41 shares one skeleton and keeps the complete expression set at every range", async () => {
    const scene = await loadSkin("elves/" + file + "-r41");
    const meshes = scene.getObjectsByProperty("isSkinnedMesh", true);
    const bones = meshes[0].skeleton.bones;
    assert.equal(bones.length, count);
    for (const mesh of meshes) assert.ok(mesh.skeleton.bones.every((b,i) => b === bones[i]));
    for (let i = 0; i < levels; i++) {
      const parts = meshes.filter(m => m.name.endsWith("_LOD" + i));
      const face = parts.find(m => m.morphTargetDictionary?.cheekL !== undefined);
      const body = parts.find(m => !m.morphTargetInfluences);
      assert.ok(face && body, file + " LOD" + i);
      for (const key of [...FACE_POSES, ...GLB_EYES.blink, ...GLB_EYES.x, ...GLB_EYES.y]) {
        assert.ok(parts.some(m => {
          const target = m.morphTargetDictionary?.[key];
          return target !== undefined && m.geometry.morphAttributes.position[target].array.some(v => v);
        }), file + " LOD" + i + " " + key);
      }
      await checkProxies(body, face);
    }
  });
