import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { gouache, sunbreak } from "../../dist/js/engine/core/scene-look.js";
import { cloudSkyUniforms } from "../../dist/js/engine/render/cloud-shadow.js";
import { shaderSeconds, skipShaderTime } from "../../dist/js/engine/render/shader-basics.js";
import { bakeShoreHeights } from "../../dist/js/engine/render/water/shore-heights.js";
import { ACTOR_ROW } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { CoopSnapshot } from "../../dist/js/rules/simulation/coop-snapshot.js";
import { RiverLandscape } from "../../dist/js/view/world/river-landscape.js";
import { RiverWakes, WAKE_CAPACITY, CONTACT_CAPACITY } from "../../dist/js/view/world/river-wakes.js";
import { createRiverWater, createRiverWaves } from "../../dist/js/view/world/river-water.js";
import { animateMap } from "../../dist/js/view/world/map-animations.js";

function landscape() {
  const land = new RiverLandscape();
  const field = new THREE.PlaneGeometry(36, 24, 36, 24).rotateX(-Math.PI / 2);
  const p = field.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, .125 * p.getX(i) - .5 * p.getZ(i));
  land.grove([{ x: 5, y: 0, z: 3, s: 1 }], true);
  land.grove([{ x: 11, y: 1, z: 3, s: 1 }], false);
  land.rock(1, 1, 3, 2, 4);
  land.bridge(-7, 4, -1, 10, 4, Math.PI / 2, 2);
  land.bake(field);
  field.dispose();
  return land;
}

test("bank profile uses world texel centres, with a gap below crowns and the sloped deck", () => {
  const land = landscape(), grid = land.uniforms.riverGrid.value, texture = land.uniforms.riverLand.value;
  const { width, height, data } = texture.image;
  function sample(x, z) {
    const u = Math.floor((.5 + x * grid.x) * width), v = Math.floor((.5 + z * grid.y) * height);
    const i = 4 * (v * width + u);
    return Array.from(data.slice(i, i + 4), n => THREE.DataUtils.fromHalfFloat(n));
  }
  assert.deepEqual([width, height], [37, 25]);
  for (const [x, z] of [[-18, -12], [18, 12], [-3, 7], [2, -6]]) {
    const y = .125 * x - .5 * z;
    const [ground, floor, ceiling, cover] = sample(x, z);
    assert.deepEqual([ground, ceiling, cover], [y, y, 0]);
    assert.ok(floor <= ground);
  }
  assert.equal(sample(1, 3)[0], 5);
  const trunk = sample(5, 3), bough = sample(6, 3), leaf = sample(10, 3);
  assert.equal(trunk[1], 0);
  assert.ok(trunk[2] > bough[2] && bough[1] > 2 && bough[2] > bough[1]);
  assert.ok(bough[3] > 0 && bough[3] < leaf[3] && leaf[3] === 1);
  const low = sample(-7, 4), high = sample(-7, -6);
  assert.equal(low[3], -1);
  assert.ok(low[1] > low[0] && low[2] > low[1]);
  assert.ok(Math.abs(high[1] - low[1] - 2) < .01, "rise follows the actual span");
  assert.equal(sample(-10, 0)[3], 0);
  const clear = (x, z) => sample(x, z)[0] - sample(x, z)[1];
  assert.ok(clear(-18, -12) > 5 && clear(-18, -12) < Math.hypot(9, 6));
  assert.equal(clear(-10, 0), 0, "one step from the bridge, sample at full detail");
  assert.equal(land.shapes.length, 0);
  land.dispose();
});

const member = (x = 2) => {
  const root = new THREE.Object3D();
  root.position.set(x, .5, 0);
  return { root, phase: 0, moving: true, crouched: false };
};

test("wading starts at the waterline and alternates feet with the visible gait, even for a guest", () => {
  const actor = member(), guest = member(4), party = { players: [actor, guest] };
  const wakes = new RiverWakes(x => x > 0 ? 0 : undefined);
  const { riverWakes: rings, riverWakeCount: count, riverContactCount: contacts } = wakes.uniforms;
  guest.viewFrame = { moving: true, gaitPhase: 0, sprinting: true };
  guest.root.position.y = -.52;
  actor.root.rotation.y = Math.PI / 2;
  wakes.step(.01, party);
  assert.equal(count.value, 0, "no step on a newly loaded body");
  assert.equal(contacts.value, 1);
  actor.root.position.y = -.16;
  guest.viewFrame.gaitPhase = Math.PI;
  wakes.step(.05, party);
  assert.equal(count.value, 2);
  assert.equal(contacts.value, 2);
  const [first, next] = rings.value;
  assert.ok(first.y < 0 && first.x === 2 && next.x < 4 && next.w > first.w);
  actor.phase = Math.PI; actor.crouched = true;
  actor.root.position.x += 1;
  guest.viewFrame.moving = false;
  wakes.step(0, party);
  assert.equal(first.z, 0);
  assert.equal(count.value, 2);
  wakes.step(.6, party);
  assert.equal(count.value, 3);
  assert.equal(first.x, 2, "the old ring stayed at its plant");
  const tip = rings.value[2].clone();
  assert.ok(tip.x === 3 && tip.y > 0 && tip.w < first.w);
  wakes.step(.52, party);
  assert.equal(count.value, 1);
  assert.equal(first.x, tip.x);
  actor.moving = false;
  wakes.step(1.1, party);
  assert.equal(count.value, 0);
  assert.equal(contacts.value, 2);
  actor.vehicle = {}; guest.root.visible = false;
  wakes.step(.1, party);
  assert.equal(contacts.value, 0);
});

test("a guest resuming from a rounded half step does not plant the same foot twice", () => {
  const host = member(), guest = member(), friend = member(8);
  host.root.position.y = guest.root.position.y = -.25;
  const sides = [host, guest].map(actor => ({
    actor, raid: { players: [actor, friend] }, wakes: new RiverWakes(() => 0),
  }));
  const sender = new CoopSnapshot(), receiver = new CoopSnapshot();
  const row = new Float64Array(ACTOR_ROW.length), read = new Float64Array(row.length);
  let frame = 0;
  function advance(phase, moving, dt) {
    row[ACTOR_ROW.gaitPhase] = phase;
    const bytes = sender.encode(row, ++frame, 1, 0, frame === 1);
    assert.ok(receiver.decode(sender.bytes, bytes, read, 1));
    for (const { actor, raid, wakes } of sides) {
      actor.viewFrame = { moving, gaitPhase: actor === host ? phase : read[ACTOR_ROW.gaitPhase] };
      wakes.step(dt, raid);
    }
    return sides.map(s => s.wakes.uniforms.riverWakeCount.value);
  }
  for (let n = 1; n < 17; n++) {
    assert.deepEqual(advance(n * Math.PI, false, 1.1), [0, 0]);
    assert.deepEqual(advance(n * Math.PI + .024, true, .02), [0, 0]);
    assert.deepEqual(advance((n + 1) * Math.PI, true, .5), [1, 1]);
    assert.equal(sides[0].wakes.uniforms.riverWakes.value[0].x, sides[1].wakes.uniforms.riverWakes.value[0].x);
  }
});

test("dry land, a bridge and a change of style leave no new rings, four runners reuse the same slots", () => {
  let calls = 0;
  const wakes = new RiverWakes(x => { calls++; return x < 0 ? undefined : 0; });
  const { riverWakes: rings, riverWakeCount: count, riverContactCount: contacts } = wakes.uniforms;
  const group = { players: [member(-1), member(2), member(3), member(4)] };
  const slots = rings.value.slice();
  for (let i = 0; i < 4; i++) wakes.step(.02, group);
  assert.equal(calls, CONTACT_CAPACITY);
  assert.equal(contacts.value, 0);
  assert.equal(count.value, 0);
  for (const actor of group.players) actor.root.position.y = -.55;
  wakes.step(.02, group);
  assert.equal(contacts.value, 3, "no sheet below the first player");
  group.players[0].root.position.x = 1;
  for (let i = 1; i <= 8; ++i) {
    for (const actor of group.players) actor.phase = i * Math.PI;
    wakes.step(.15, group);
  }
  assert.equal(contacts.value, CONTACT_CAPACITY);
  assert.equal(count.value, WAKE_CAPACITY);
  assert.ok(slots.every((slot, i) => slot === rings.value[i]));
  assert.ok(slots[0].z > 0 && slots.at(-1).z === 0);
  wakes.step(.03, null);
  assert.equal(count.value, 0);
  assert.equal(contacts.value, 0);
  for (const actor of group.players) actor.phase = 9 * Math.PI;
  wakes.step(.02, group);
  assert.equal(count.value, 0, "resuming the look did not replay four plants");
});

function compile(water) {
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
  water.material.onBeforeCompile(shader);
  return shader;
}

test("paint and the mill share a warm spectrum, step once and release the bank with the last strip", () => {
  const start = shaderSeconds(), original = gouache.value, clearing = sunbreak.value;
  const land = landscape(), waves = createRiverWaves(land, () => 0);
  const shore = bakeShoreHeights(() => -1, [-1, 1, -1, 1]);
  const river = createRiverWater({ width: 10, shore, waves, deep: 1.3 });
  const fall = createRiverWater({ width: 1, waves, flow: 1.45 });
  const sheet = new THREE.Mesh(), mill = new THREE.Mesh();
  const target = {};
  let bound = target, renders = 0, habitats = 0, beds = 0;
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 1 },
    getRenderTarget: () => bound, setRenderTarget(t) { bound = t; },
    getClearColor: c => c, getClearAlpha: () => 1, setClearColor() {}, clear() {},
    render() { renders++; },
  };
  land.uniforms.riverLand.value.addEventListener("dispose", () => habitats++);
  shore.texture.addEventListener("dispose", () => beds++);
  try {
    gouache.value = true;
    river.attach(sheet); fall.attach(mill);
    const painted = compile(river), plain = compile(fall), u = painted.uniforms;
    assert.ok(painted.fragmentShader.includes("vec4 paintRiver("));
    assert.ok(!plain.fragmentShader.includes("vec4 paintRiver("));
    assert.equal(u.uSlopeA, plain.uniforms.uSlopeA);
    assert.equal(u.skySunset, cloudSkyUniforms.skySunset);
    assert.equal(u.sunbreak, sunbreak);
    assert.equal(waves.reflection.material.uniforms.sunbreak, u.sunbreak);
    assert.equal(waves.reflection.layers.get(river.material).surface.uniforms.sunbreak, u.sunbreak);
    assert.equal(waves.reflection.material.uniforms.riverLand, land.uniforms.riverLand);
    assert.equal(u.riverLand, undefined);
    assert.equal(u.gouache, gouache);
    const key = river.material.customProgramCacheKey();
    const map = { animated: [river, fall].map(({ step }) => ({ type: "water", step })) };
    const actor = member(), group = { players: [actor] };
    sheet.onBeforeRender(renderer);
    animateMap(map, 0);
    assert.ok(u.uSlopeA.value && renders > 0, "FFT linked under loading shield");
    assert.equal(bound, target);
    const warm = renders;
    sheet.onBeforeRender(renderer);
    animateMap(map, .2, group);
    actor.root.position.y = -.42;
    sunbreak.value = true;
    sheet.onBeforeRender(renderer);
    animateMap(map, .2, group);
    assert.equal(key, river.material.customProgramCacheKey());
    sunbreak.value = false;
    assert.equal(renders, warm, "the painted surface ran without a second FFT");
    assert.equal(u.riverWakeCount.value, 1);
    assert.equal(u.riverWakes.value[0].z, 0, "one shared step");
    // The 0.9 m/s current goes round nine times in seven sky loops.
    skipShaderTime(840 * 104 - shaderSeconds());
    sheet.onBeforeRender(renderer);
    assert.equal(u.riverPhase.value, 0);
    const scroll = u.uRiverScroll.value;
    assert.ok(Math.min(Math.abs(scroll), Math.abs(84 - scroll)) < 1e-7);
    skipShaderTime(.25);
    sheet.onBeforeRender(renderer);
    assert.ok(Math.abs(u.uRiverScroll.value - .225) < 1e-7);
    assert.ok(Math.abs(u.riverPhase.value - .25 / 120) < 1e-7);
    mill.onBeforeRender(renderer);
    animateMap(map, .1, group);
    assert.ok(renders > warm);
    assert.equal(bound, target);
    const withMill = renders;
    gouache.value = false;
    sheet.onBeforeRender(renderer);
    animateMap(map, .1, group);
    assert.ok(renders > withMill);
    assert.equal(key, river.material.customProgramCacheKey());
    assert.equal(u.riverWakeCount.value, 0);
    river.dispose();
    assert.equal(habitats, 0);
    assert.equal(beds, 1);
    fall.dispose();
    assert.equal(habitats, 1);
  } finally {
    skipShaderTime(start - shaderSeconds());
    gouache.value = original;
    sunbreak.value = clearing;
    river.material.dispose(); fall.material.dispose();
  }
});

test("the shared river passes follow the active view and restore the renderer after each capture", () => {
  const land = landscape(), waves = createRiverWaves(land, () => 0), capture = waves.reflection;
  const original = gouache.value, sky = capture.material.uniforms.fogSky.value, before = sky.x;
  const root = new THREE.Group(), geom = new THREE.PlaneGeometry(6, 24, 3, 12).rotateX(-Math.PI / 2);
  let hidden = false, outside = false, borrowed = 0, resets = 0, disposed = 0;
  // The whole coast box can straddle a ridge even when all its parts are hidden.
  root.userData.behindRidge = (eye, x, top, z, radius) => hidden && radius <= 24;
  geom.addEventListener("dispose", () => borrowed++);
  const strip = (crossing = false) => {
    const shore = bakeShoreHeights(() => -1, [-4, 4, -12, 12]);
    const water = createRiverWater({ width: 6, waves, shore, crossing });
    const mesh = new THREE.Mesh(geom, water.material);
    water.attach(mesh);
    root.add(mesh);
    return water;
  };
  const river = strip(), other = strip(), ford = strip(true);
  const coast = root.children[0].clone(false);
  coast.scale.set(32, 1, 4);
  root.add(coast);
  let initial = {};
  const color = new THREE.Color(0x654321), state = { target: initial, alpha: .4, color: color.clone() };
  const calls = [], layers = new Set();
  let width = 3200, height = 1800;
  const renderer = {
    getRenderTarget() { return state.target; }, getActiveCubeFace() { return 3; }, getActiveMipmapLevel() { return 2; },
    getClearColor(out) { return out.copy(state.color); }, getClearAlpha() { return state.alpha; },
    setClearColor(rgb, alpha) { state.color.set(rgb); state.alpha = alpha; },
    setRenderTarget(t, face, mip) {
      if (t === initial) { assert.equal(face, 3); assert.equal(mip, 2); }
      state.target = t;
    },
    getDrawingBufferSize(out) { return out.set(width, height); },
    shadowMap: { enabled: true }, autoClear: true,
    clear(rgb, depth, stencil) { assert.ok(rgb && depth && !stencil); assert.equal(state.alpha, 0); },
    render(scene, camera) {
      assert.equal(camera, render.camera);
      assert.equal(this.shadowMap.enabled, false);
      assert.equal(this.autoClear, false);
      const visible = scene.children.filter(s => s.visible);
      assert.equal(visible.length, 3, "the crossing has no extra image");
      assert.ok(visible.every(s => s.geometry === geom && s.material !== river.material));
      if (state.target === capture.paint) for (const strip of visible) layers.add(strip.material);
      calls.push(state.target);
    },
  };
  const render = { renderer, camera: new THREE.PerspectiveCamera(60, 16/9, .1, 1000),
    actorView: { intersectsBox: () => !outside }, presentationPasses: new Set(), resetPresentationStencil() { resets++; } };
  const assertRestored = () => {
    assert.equal(state.target, initial); assert.equal(state.alpha, .4); assert.ok(state.color.equals(color));
    assert.equal(renderer.shadowMap.enabled, true); assert.equal(renderer.autoClear, true);
  };
  try {
    const a = compile(river), b = compile(other);
    assert.equal(a.uniforms.riverMirror, b.uniforms.riverMirror);
    assert.equal(a.uniforms.riverBase, b.uniforms.riverBase);
    assert.ok(!a.fragmentShader.includes("oppositeBank("), "the main full-resolution program cannot march riverLand");
    assert.ok(capture.material.fragmentShader.includes("oppositeBank("));
    assert.equal(capture.material.uniforms.riverLand, land.uniforms.riverLand);
    assert.ok(capture.target.width * capture.target.height <= 60000);
    capture.mount(render, root);
    assert.deepEqual([...render.presentationPasses], [capture.prepare]);
    gouache.value = false; sky.x = 1; outside = true;
    capture.prepare(true);
    assert.deepEqual(calls, [capture.target, capture.paint], "link both passes while out of view and in another style");
    assertRestored();
    assert.equal(layers.size, 2, "chunks reuse the same layer material");
    assert.ok([...layers].every(m => m.uniforms.riverWakes === a.uniforms.riverWakes));
    assert.equal(capture.paint.width, 1, "an offscreen draw keeps the small target");
    initial = state.target = null;
    capture.prepare(true);
    assert.equal(capture.paint.width, 1024, "prepare even if a different look is selected at load");
    assertRestored();
    calls.length = 0;
    outside = false;
    capture.prepare(false);
    gouache.value = true;
    render.worldLook = { enabled: true };
    capture.prepare(false);
    render.worldLook.enabled = false;
    sky.x = 0;
    capture.prepare(false);
    sky.x = 1; outside = true;
    capture.prepare(false);
    outside = false; hidden = true;
    capture.prepare(false);
    assert.equal(calls.length, 0);
    assert.equal(a.uniforms.riverLens.value.x, 0);
    hidden = false;
    capture.prepare(false);
    assert.deepEqual(calls, [capture.target, capture.paint]);
    assert.equal(a.uniforms.riverScreen.value.x, 1 / width);
    assertRestored();
    width = 960; height = 540;
    calls.length = 0;
    capture.prepare(false);
    assert.deepEqual(calls, [capture.target]);
    assert.ok(a.uniforms.riverLens.value.x > 0);
    assert.equal(a.uniforms.riverScreen.value.x, 0);
    renderer.render = () => { throw new Error("capture aborted"); };
    assert.throws(() => capture.prepare(false), /capture aborted/);
    assertRestored();
    assert.equal(resets, 5);
    outside = true;
    capture.prepare(false);
    assert.equal(a.uniforms.riverLens.value.x, 0, "never reuse the previous camera after culling");
    for (const owner of [capture.material, capture.target, capture.paint, ...layers])
      owner.addEventListener("dispose", () => disposed++);
    river.dispose(); ford.dispose();
    assert.equal(disposed, 0);
    other.dispose(); other.dispose();
    assert.equal(disposed, 5);
    assert.equal(render.presentationPasses.size, 0);
    assert.equal(borrowed, 0);
  } finally {
    gouache.value = original; sky.x = before;
    for (const part of [river, other, ford]) { part.dispose(); part.material.dispose(); }
    geom.dispose();
  }
});
