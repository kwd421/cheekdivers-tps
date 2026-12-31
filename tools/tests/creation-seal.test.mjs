// node --import ./tools/tests/register-assets.mjs tools/tests/creation-seal.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { threeWebGL } from "../three-webgl.mjs";
import { CreationSeal } from "../../dist/js/engine/render/creation-seal.js";

test("clearing a world drops each vertex array once and a shared mesh can draw on the deck", async () => {
  const source = (await patchedThree())["three.module.js"];
  const code = source.slice(source.indexOf("function WebGLBindingStates("), source.indexOf("function WebGLBufferRenderer("));
  const init = source.match(/bindingStates = new WebGLBindingStates[^;]+;\s*_this\.releaseVertexArrays = bindingStates.dispose;/)[0];
  const renderer = {}, deleted = [];
  let serial = 0;
  const binding = new Function("_gl","_this",code + "let bindingStates, attributes; " + init + "return bindingStates;")({
    getParameter: () => 4, createVertexArray: () => ++serial,
    bindVertexArray() {}, deleteVertexArray: vao => deleted.push(vao),
  }, renderer);
  const instanced = { id:1, isInstancedMesh:true }, surface = { id:2, attributes:{} };
  const shader = { id:3, getAttributes: () => ({}) };
  const draw = mesh => binding.setup(mesh, {}, shader, surface, null);
  draw(instanced); draw(instanced); draw({});
  renderer.releaseVertexArrays();
  binding.releaseStatesOfObject(instanced);
  binding.releaseStatesOfProgram(shader);
  binding.releaseStatesOfGeometry(surface);
  assert.deepEqual(deleted.sort(),[1,2]);
  draw(instanced);
  assert.equal(serial,3);
  renderer.releaseVertexArrays();
  assert.equal(deleted.at(-1),3);
});

test("raid warmup shares uploads across materials and stops polling a cancelled scene", async t => {
  const { compileRaidPrograms } = await import("../../dist/js/view/core/raid-render-warmup.js");
  const previous = globalThis.document;
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const map = { isTexture: true, image: {} }, mask = { ...map };
  const materials = new Set([{ map, normalMap: { ...map, image: { complete: false } } },
    { map, depthMap: { ...map, isDepthTexture: true }, uniforms: {
      mask: { value: mask }, buffer: { value: { ...map, isRenderTargetTexture: true } },
    } }]);
  let polls = 0, linked = 0, parallel = true, target = "original";
  const uploads = [], object = { visible: false, frustumCulled: true };
  const program = { isReady: () => ++polls === 2, getUniforms() { linked++; } };
  const renderer = {
    getRenderTarget: () => target, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    setRenderTarget(value) { target = value; }, compile: () => materials,
    extensions: { has: () => parallel }, properties: { get: () => ({ currentProgram: program }) },
    getContext: () => ({ isContextLost: () => false }),
    initTexture(texture) { assert.equal(target, "original"); assert.equal(object.visible, false); uploads.push(texture); },
  };
  const render = { renderer, scene: { traverse: visit => visit(object) }, updateCamera() {} };
  await compileRaidPrograms(render, [], new AbortController().signal);
  assert.deepEqual(uploads, [mask, map]);
  assert.equal(polls, 2);
  assert.equal(linked, 1);
  const cancel = new AbortController();
  polls = 0;
  await compileRaidPrograms(render, [], cancel.signal, () => cancel.abort());
  assert.equal(polls, 1);
  assert.equal(linked, 1);
  parallel = false;
  uploads.length = 0;
  await compileRaidPrograms(render, [], new AbortController().signal);
  assert.equal(polls, 1);
  assert.deepEqual(uploads, [mask, map]);
});

// The build plugin's three sources (the hook calls and the fallback path).
async function patchedThree() {
  const loads = [];
  threeWebGL.setup({ onLoad: (options, load) => loads.push({ options, load }) });
  const out = {};
  for (const name of ["three.module.js", "three.core.js"]) {
    const path = `node_modules/three/build/${name}`, entry = loads.find(({ options }) => options.filter.test(path));
    out[name] = (await entry.load({ path })).contents;
  }
  return out;
}

test("shadow warmup keeps the selected program for a skinned body and its morphing face", async () => {
  const source = (await patchedThree())["three.module.js"];
  // Exercise the patched shadow pass directly, without a canvas or GPU.
  const start = source.indexOf("function getDepthMaterial(");
  const end = source.indexOf("function renderObject(", start);
  const depths = source.match(/_depthMaterials = .*?(?=,\n)/)[0];
  let created = 0;
  const choose = new Function("MeshDepthMaterial", "renderer", "shadowSide", "VSMShadowMap",
    `const ${depths}; ${source.slice(start, end)} return getDepthMaterial;`)(
    class { constructor() { created++; } }, {}, [1, 0, 2], 3);
  const surface = { side: 0, shadowSide: null }, sun = {};
  const body = { isSkinnedMesh: true }, face = { ...body, morphTargetInfluences: Array(7).fill(0) };
  const plain = choose(body, surface, sun, 1), animated = choose(face, surface, sun, 1);
  assert.notEqual(plain, animated);
  assert.notEqual(animated, choose({ ...face, morphTargetInfluences: [0] }, surface, sun, 1));
  const warm = created;
  for (let frame = 0; frame < 10; frame++) {
    face.morphTargetInfluences[0] = frame / 10;
    assert.equal(choose(body, surface, sun, 1), plain);
    assert.equal(choose(face, surface, sun, 1), animated);
  }
  assert.equal(created, warm);
});

test("three reports each Object3D, Material, BufferGeometry, Texture and program it makes", async () => {
  const three = await patchedThree();
  for (const kind of ["Object3D", "Material", "BufferGeometry", "Texture"])
    assert.ok(three["three.core.js"].includes(`CreationWatch.onCreate( '${kind}', this );`), kind);
  assert.ok(three["three.module.js"].includes("CreationWatch.onCreate( 'Program', this );"));
  // A program still linking is not waited on while a fallback is set.
  assert.ok(three["three.module.js"].includes("if ( _this.programFallback && program.isReady() === false ) {"));
  assert.ok(three["three.module.js"].includes("if ( program === null ) return;"));
});

test("a sealed frame throws in development and records in production; open frames and allow() do not", () => {
  const strict = new CreationSeal({ strict: true }), mesh = { constructor: { name: "Mesh" } };
  strict.onCreate("Object3D", mesh);
  strict.open("raid");
  assert.throws(() => strict.onCreate("Object3D", mesh), /MID-RAID CREATE\] new Mesh/);
  assert.doesNotThrow(() => strict.allow(() => strict.onCreate("Material", { constructor: { name: "MeshBasicMaterial" } })));
  // Programs are made inside the renderer: recorded, never thrown.
  assert.doesNotThrow(() => strict.onCreate("Program", { constructor: { name: "WebGLProgram" }, name: "MeshToonMaterial" }));
  strict.close();
  strict.onCreate("Object3D", mesh);
  assert.deepEqual(strict.created, { Object3D: 3, Material: 1, BufferGeometry: 0, Texture: 0, Program: 1 });
  assert.deepEqual(strict.report().misses.map(({ kind, type }) => kind + " " + type), ["Object3D Mesh", "Program WebGLProgram"]);

  const production = new CreationSeal({ strict: false });
  production.open("raid");
  for (let i = 0; i < 3; i++) production.onCreate("Texture", { constructor: { name: "CanvasTexture" } });
  assert.equal(production.report().missed, 3);
  assert.equal(production.report().misses[0].count, 3);
});

test("the program fallback stands in for built-in mesh materials only", () => {
  const seal = new CreationSeal({ strict: true });
  seal.open("raid");
  const color = { r: 0.2, g: 0.4, b: 0.6, isColor: true };
  const fallback = seal.fallbackFor({ transparent: true, opacity: 0.5, color, userData: {} }, { isMesh: true });
  assert.equal(fallback.transparent, true);
  assert.equal(fallback.opacity, 0.5);
  assert.deepEqual([fallback.color.r, fallback.color.g, fallback.color.b], [0.2, 0.4, 0.6]);
  assert.equal(seal.fallbackFor(fallback, { isMesh: true }), null, "a stand-in never stands in for itself");
  assert.equal(seal.fallbackFor({ isShaderMaterial: true, userData: {} }, { isMesh: true }), null);
  assert.equal(seal.fallbackFor({ userData: {} }, { isPoints: true }), null);
  assert.equal(seal.fallbackFor({ transparent: true, opacity: 1, userData: {} }, { isMesh: true }), fallback);
});

test("three reports full program re-selections; the seal flags a material re-selected frame after frame", async () => {
  const three = await patchedThree();
  assert.ok(three["three.module.js"].includes("if ( needsProgramChange === true && _this.programReselect ) _this.programReselect( material, object,"));
  const seal = new CreationSeal({ strict: true }), renderer = { extensions: { has: () => false } };
  seal.install(renderer);
  const errors = [], error = console.error;
  console.error = (message) => errors.push(message);
  try {
    const churning = { name: "", type: "MeshToonMaterial" }, once = { name: "door", type: "MeshStandardMaterial" };
    renderer.programReselect(churning, { name: "x" }, true); // outside a live frame: ignored
    for (let frame = 0; frame < 5; frame++) {
      seal.open("raid");
      renderer.programReselect(churning, { name: "log" }, true);
      renderer.programReselect(churning, { name: "log" }, true); // twice in one frame counts one frame
      if (frame === 0 || frame === 2) renderer.programReselect(once, { name: "door" }, false);
      seal.close();
    }
    assert.equal(errors.length, 1, "one report per material");
    assert.match(errors[0], /SHADER RESELECT\] MeshToonMaterial on "log".*renderThrough/);
    assert.deepEqual(seal.report().reselects, [{ material: "MeshToonMaterial", object: "log", reason: "lights", label: "raid" }]);
    assert.equal(seal.report().reselected, 12);
  } finally { console.error = error; }
});

test("raid warmup links both field looks without moving hidden meshes or leaving the wrong style", async t => {
  const THREE = await import("three");
  const { compileRaidPrograms } = await import("../../dist/js/view/core/raid-render-warmup.js");
  const { setFieldStyle, gouache } = await import("../../dist/js/engine/core/scene-look.js");
  const scene = new THREE.Scene(), parent = new THREE.Group(), mat = new THREE.MeshToonMaterial();
  mat.userData.fieldStyle = true;
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(), mat), sibling = new THREE.Mesh();
  parent.visible = false;
  scene.add(parent);
  parent.add(grass, sibling);
  const old = gouache.value;
  t.after(() => { gouache.value = old; });
  let target = {}, fail = false;
  const properties = new Map(), initial = target, linked = [];
  const renderer = {
    getRenderTarget: () => target, setRenderTarget(v) { target = v; },
    getActiveCubeFace() {}, getActiveMipmapLevel() {}, extensions: { has: () => true },
    getContext: () => ({ isContextLost: () => false }), properties,
    compile(root, camera, lights = root) {
      assert.equal(lights, scene);
      assert.equal(grass.parent, parent);
      assert.equal(target, null);
      const seen = new Set();
      root.traverseVisible(mesh => {
        const m = mesh.material;
        if (!m) return;
        const style = m === mat ? !!m.defines.REED_PAINT : "other";
        seen.add(m);
        properties.set(m, { currentProgram: { isReady: () => true, getUniforms() { linked.push(style); } } });
      });
      if (fail) throw Error("link interrupted");
      return seen;
    },
  };
  const load = () => compileRaidPrograms({ renderer, scene, updateCamera() {} }, [], new AbortController().signal);
  for (const first of [true, false]) {
    linked.length = 0;
    gouache.value = first;
    setFieldStyle(mat, first);
    await load();
    assert.deepEqual(new Set(linked), new Set([true, false, "other"]));
    assert.equal(!!mat.defines.REED_PAINT, first);
    assert.equal(parent.visible, false);
    assert.equal(target, initial);
  }
  fail = true;
  await assert.rejects(load, /link interrupted/);
  assert.equal(!!mat.defines.REED_PAINT, gouache.value);
  assert.equal(grass.parent, parent);
  assert.equal(parent.visible, false);
  assert.equal(target, initial);
});

test("releasing one held model keeps the ink of other copies resident", async () => {
  const THREE = await import("three");
  const { attachOutlines } = await import("../../dist/js/engine/render/actors/outline.js");
  const { WeaponEquipmentView } = await import("../../dist/js/view/combat/weapon-equipment-view.js");
  const scene = new THREE.Scene();
  const equipment = new WeaponEquipmentView({ player: { model: {} }, view: { render: { scene } } });
  const hold = geometry => {
    const root = new THREE.Group(), mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    mesh.castShadow = true;
    root.add(mesh);
    scene.add(root);
    attachOutlines(root);
    const ink = mesh.children.find(o => o.userData.outline).geometry;
    assert.notEqual(ink, geometry);
    return { model: { root }, ink };
  };
  for (const merged of [false, true]) {
    const shared = new THREE.BoxGeometry();
    shared.userData.shared = true;
    if (merged) shared.userData.parts = [{ geometry: new THREE.BoxGeometry(), matrix: new THREE.Matrix4() }];
    const held = hold(shared), other = hold(shared), own = hold(new THREE.BoxGeometry());
    assert.equal(other.ink, held.ink);
    const disposed = new Set();
    for (const part of [shared, other.ink, own.ink]) part.addEventListener("dispose", () => disposed.add(part));
    equipment.release(held);
    equipment.release(own);
    assert.equal(other.model.root.parent, scene);
    assert.ok(!disposed.has(shared) && !disposed.has(other.ink), "the remaining holder still draws the shared hull");
    assert.ok(disposed.has(own.ink), "private ink leaves with its sole holder");
    equipment.release(other);
  }
});
