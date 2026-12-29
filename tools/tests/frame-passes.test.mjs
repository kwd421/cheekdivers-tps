import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";

// The main view's passes with only the GPU replaced: which target each draw
// goes to, and which screen-size buffers are held, as options and size change.
globalThis.Image ??= class { decode() { return Promise.resolve(); } }; // SMAA's lookup pictures
const { FramePasses } = await import("../../dist/js/engine/core/frame-passes.js");
const { FX_LAYER, SCENE_DEPTH } = await import("../../dist/js/engine/core/bloom-pipeline.js");
const { animeRealism } = await import("../../dist/js/engine/core/scene-look.js");
const { setFogSky } = await import("../../dist/js/engine/core/fog.js");

class Renderer {
  constructor() {
    this.autoClear = true;
    this.shadowMap = { autoUpdate: true };
    this.info = { autoReset: false, render: { calls: 0 } };
    this.width = 800; this.height = 600;
    this.target = null;
    this.clearColor = new THREE.Color(0x123456); this.alpha = 1;
    this.draws = []; this.made = []; this.blits = 0;
    this.lists = { opaque: [], transmissive: [], transparent: [] };
    this.renderLists = { get: () => this.lists };
    this.properties = { get: () => ({ __webglFramebuffer: {} }) };
    this.gl = { bindFramebuffer() {}, blitFramebuffer: () => { this.blits++; } };
  }
  getContext() { return this.gl; }
  getRenderTarget() { return this.target; }
  setRenderTarget(v) { this.target = v; }
  initRenderTarget(v) { this.made.push(v); }
  getClearColor(v) { return v.copy(this.clearColor); }
  getClearAlpha() { return this.alpha; }
  setClearColor(v, a) { this.clearColor.set(v); this.alpha = a; }
  clear() {}
  getPixelRatio() { return 1; }
  getDrawingBufferSize(v) { return v.set(this.width, this.height); }
  getViewport(v) { return v.set(0, 0, this.width, this.height); }
  getScissor(v) { return v.set(0, 0, this.width, this.height); }
  getScissorTest() { return false; }
  render(object, camera) {
    this.info.render.calls++;
    const uniforms = object.material?.uniforms;
    this.draws.push({ object, target: this.target, layers: camera.layers.mask, depth: SCENE_DEPTH.map.value,
      lens: uniforms?.lens?.value?.clone(), sun: uniforms?.sun?.value?.clone(), map: uniforms?.depth?.value });
    // As three: a scene's render list is what it submitted.
    if (object === this.scene) this.lists.transparent = object.children.map(child => ({ object: child, geometry: child.geometry }));
  }
}

function view({ smaa = false, bloom = false, canvasMsaa = false } = {}) {
  const renderer = new Renderer(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  renderer.scene = scene;
  const options = { smaa, bloom }, passes = new FramePasses({ renderer, scene, canvasMsaa,
    bloomEnabled: () => options.bloom, postAntialias: () => options.smaa });
  const effect = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  effect.layers.enable(FX_LAYER);
  return { renderer, scene, camera, options, passes, effect,
    frame(drawn = scene) { // One frame: its draws, buffers made and depth copies.
      renderer.draws = []; renderer.made = []; renderer.blits = 0;
      passes.draw(drawn, camera);
      assert.equal(renderer.target, null, "the canvas is bound again");
      assert.equal(renderer.clearColor.getHex(), 0x123456, "the clear colour is given back");
      assert.equal(SCENE_DEPTH.map.value, null, "no depth texture is left on the effects");
      return renderer.draws;
    } };
}
const size = (target) => [target.width, target.height];

for (const smaa of [true, false]) test(`daylight reuses effect targets and one scene draw, SMAA ${smaa}`, () => {
  const v = view({ smaa, bloom: true });
  v.frame();
  const normal = v.frame().length, saved = animeRealism.value;
  try {
    animeRealism.value = true;
    const white = new THREE.Color(1, 1, 1);
    setFogSky({ horizon: white, zenith: white, sunDir: new THREE.Vector3(0,0,-1), sunColour: white, glow: [1,8] });
    const draws = v.frame();
    assert.equal(draws.length, normal + 4);
    assert.equal(draws.filter(d => d.object === v.scene).length, 1);
    assert.deepEqual(draws.slice(1, 4).map(d => size(d.target)), [[200,150],[100,75],[50,38]]);
    assert.equal(v.renderer.blits, smaa ? 0 : 1);
    assert.equal(v.renderer.made.length, 0);
    const { lens, sun, map } = draws[1];
    assert.equal(map, (smaa ? v.passes.target : v.passes.bloom.depthTarget).depthTexture);
    assert.deepEqual([sun.x, sun.y], [.5, .5]);
    assert.ok(sun.w > 0);
    for (const distance of [3, 12, 40]) {
      const depth = .5 + .5 * new THREE.Vector3(0, 0, -distance).project(v.camera).z;
      assert.ok(Math.abs(lens.x / (depth + lens.y) - distance) < 1e-8);
    }
    v.camera.rotateY(Math.PI);
    v.camera.updateMatrixWorld();
    assert.equal(v.frame()[1].sun.w, 0, "turning away clears the previous shaft origin");
    v.scene.add(v.effect);
    assert.ok(v.frame().some(d => d.target === v.passes.bloom.glow));
    assert.equal(v.renderer.blits, smaa ? 0 : 1);
    v.options.bloom = false;
    assert.equal(v.frame().length, normal);
    assert.equal(v.renderer.blits, 0);
  } finally { setFogSky(null); animeRealism.value = saved; }
});

test("with no option on, the scene goes straight to the canvas and nothing is held", () => {
  const v = view(), draws = v.frame();
  assert.deepEqual(draws.map(d => [d.object, d.target]), [[v.scene, null]]);
  assert.deepEqual(size(v.passes.target), [1, 1]);
  assert.equal(v.passes.bloom, null);
  assert.equal(v.passes.antialias, null);
});

test("SMAA draws the scene into the frame target and out to the canvas, at each size", () => {
  const v = view({ smaa: true });
  for (const [w, h] of [[800, 600], [640, 480]]) {
    v.renderer.width = w; v.renderer.height = h;
    const draws = v.frame(), smaa = v.passes.antialias.smaa;
    assert.equal(draws[0].object, v.scene);
    assert.deepEqual(draws.map(d => d.target), [v.passes.target, smaa._edgesRT, smaa._weightsRT, null]);
    for (const target of [v.passes.target, smaa._edgesRT, smaa._weightsRT]) assert.deepEqual(size(target), [w, h]);
    assert.deepEqual(v.passes.target.viewport.toArray(), [0, 0, w, h]);
  }
  v.options.smaa = false;
  assert.deepEqual(v.frame().map(d => d.target), [null], "off: straight to the canvas");
  for (const target of [v.passes.target, v.passes.antialias.smaa._edgesRT]) assert.deepEqual(size(target), [1, 1], "and its buffers given back");
});

test("an MSAA canvas, another scene or another target never takes the frame target", () => {
  const msaa = view({ smaa: true, canvasMsaa: true });
  assert.deepEqual(msaa.frame().map(d => d.target), [null]);
  const v = view({ smaa: true, bloom: true }), other = new THREE.Scene();
  assert.deepEqual(v.frame(other).map(d => [d.object, d.target]), [[other, null]]);
  const picture = new THREE.WebGLRenderTarget(4, 4);
  v.options.bloom = false;
  v.renderer.draws = []; v.renderer.target = picture;
  v.passes.draw(v.scene, v.camera);
  assert.deepEqual(v.renderer.draws.map(d => d.target), [picture]);
});

test("bloom reads the frame target's depth with SMAA on and copies the canvas depth with it off", () => {
  const v = view({ smaa: true, bloom: true });
  v.scene.add(v.effect);
  const fx = () => v.renderer.draws.find(d => d.target === v.passes.bloom.glow);
  v.frame();
  assert.equal(fx().depth, v.passes.target.depthTexture);
  assert.equal(fx().layers, 1 << FX_LAYER);
  assert.equal(v.renderer.blits, 0);
  assert.deepEqual(size(v.passes.bloom.glow), [400, 300]);
  assert.equal(v.passes.bloom.depthTarget.width, 1, "no canvas depth copy is held");
  v.options.smaa = false;
  v.frame();
  assert.equal(fx().depth, v.passes.bloom.depthTarget.depthTexture);
  assert.equal(v.renderer.blits, 1);
  assert.deepEqual(size(v.passes.bloom.depthTarget), [800, 600]);
  assert.equal(v.renderer.draws.at(-1).target, null, "the blur goes onto the canvas");
  v.options.bloom = false;
  v.frame();
  for (const target of [...v.passes.bloom.buffers, v.passes.bloom.depthTarget]) assert.deepEqual(size(target), [1, 1]);
});

for (const smaa of [true, false]) test(`bloom's buffers follow a new size at the next glowing effect (SMAA ${smaa ? "on" : "off"})`, () => {
  const v = view({ smaa, bloom: true }), buffers = () => v.renderer.made.length;
  v.frame();
  const { bloom } = v.passes, all = bloom.buffers.length + (smaa ? 0 : 1);
  assert.equal(buffers(), all, "turned on: allocated at once, effects or not");
  v.frame();
  assert.equal(buffers(), 0);
  for (const width of [760, 720, 680]) {
    v.renderer.width = width;
    const draws = v.frame();
    assert.equal(buffers(), 0, "a size step with nothing glowing allocates nothing");
    assert.ok(!draws.some(d => d.target === bloom.glow), "and draws no effect pass");
  }
  v.scene.add(v.effect);
  v.frame();
  assert.equal(buffers(), all, "the first glowing effect: once, at the size of now");
  assert.deepEqual(size(bloom.glow), [340, 300]);
  assert.deepEqual(SCENE_DEPTH.size.value.toArray(), [340, 300]);
  if (!smaa) assert.deepEqual(size(bloom.depthTarget), [680, 600]);
  v.frame();
  assert.equal(buffers(), 0);
  // Turned off and on, and a switch of path: at once, though nothing glows.
  v.scene.remove(v.effect);
  v.options.bloom = false; v.frame();
  v.options.bloom = true; v.frame();
  assert.equal(buffers(), all);
  v.options.smaa = !smaa; v.frame();
  assert.equal(buffers(), smaa ? 1 : 0, "the canvas depth copy is made, or given back");
  assert.equal(bloom.depthTarget.width, smaa ? 680 : 1);
});
