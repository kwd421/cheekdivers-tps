// node --import ./tools/tests/register-assets.mjs --test tools/tests/tracer-look.test.mjs
// A game's way to show its drawn bullet better (ballistics `tracer`,
// view/fx/tracer-look.js): length by speed, a least screen width, white and
// a halo. Without one the plain streak is drawn as before.
import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Object3D, PerspectiveCamera, Raycaster, Scene, ShaderLib, Vector3 } from "three";
import { LiveInstances } from "../../dist/js/engine/render/live-instances.js";
import { PlayerOcclusionReveal } from "../../dist/js/view/game/player-occlusion-reveal.js";
import { projectileEvent } from "../../dist/js/rules/simulation/projectile-events.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { TracerLook, tracerLength, tracerSpread } from "../../dist/js/view/fx/tracer-look.js";

const plain = { hitRadius: 0.03, drawnRadius: 0.03, drawnLength: 1.6 };
const look = tracer => ({ ...plain, tracer });

test("the streak is as long as the way it flies in `seconds`, between drawnLength and maxLength", () => {
  const size = look({ seconds: 1 / 60, maxLength: 12 }), far = { travelled: 100 };
  assert.equal(tracerLength(size, { ...far, speed: 900 }), 12, "capped");
  assert.ok(Math.abs(tracerLength(size, { ...far, speed: 320 }) - 320 / 60) < 1e-9, "a pistol round's frame");
  assert.equal(tracerLength(size, { ...far, speed: 60 }), 1.6, "never shorter than drawnLength");
  assert.equal(tracerLength(size, { travelled: 3, speed: 900 }), 3, "never behind the muzzle");
  assert.equal(tracerLength(size, far), 1.6, "no speed (the sky shot's round): drawnLength");
  assert.equal(tracerLength(plain, { ...far, speed: 900 }), 1.6, "a game without tracer: as before");
  assert.equal(tracerLength(size, { ...far, speed: 320 }, 2.2), 320 / 60, "a faster frame: never under `seconds`");
  assert.ok(Math.abs(tracerLength(size, { ...far, speed: 320 }, 320 / 30) - 320 / 30) < 1e-9, "a slower frame: the way it flew in it");
  assert.equal(tracerLength(size, { ...far, speed: 900 }, 30), 12, "capped");
});

test("only a look that changes the picture gets its own shader; the halo widens the mesh", () => {
  for (const tracer of [undefined, { seconds: 1 / 60 }, { glow: 0 }]) {
    const it = new TracerLook(look(tracer)), material = it.material(0xff0000);
    assert.equal(it.shaded, false); assert.equal(material.onBeforeCompile.toString().includes("tracer"), false);
  }
  for (const tracer of [{ pixels: 2 }, { white: 0.3 }, { head: 0.8 }, { glow: 3 }]) {
    const it = new TracerLook(look(tracer)), material = it.material(0xff0000);
    assert.equal(it.shaded, true); assert.equal(material.customProgramCacheKey(), "tracer-look");
    const shader = { uniforms: {}, vertexShader: "#include <begin_vertex>\n#include <project_vertex>", fragmentShader: "#include <color_fragment>" };
    material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /tracerPixel/); assert.match(shader.fragmentShader, /tracerGlowAlpha/);
  }
  assert.equal(tracerSpread(look({ glow: 3 })), 3); assert.equal(tracerSpread(plain), 1);
});

test("the least width is px of the frame drawn into", () => {
  const it = new TracerLook(look({ pixels: 3 })), mesh = {};
  it.watch(mesh);
  mesh.onBeforeRender({ getRenderTarget: () => null, getContext: () => ({ drawingBufferHeight: 1200 }) });
  assert.equal(it.uniforms.tracerPixel.value, 3 / 1200);
  mesh.onBeforeRender({ getRenderTarget: () => ({ height: 600 }) });
  assert.equal(it.uniforms.tracerPixel.value, 3 / 600);
});

async function streaks(tracer, withImpacts = false) {
  // Sprites painted at module load (fx): their canvases stubbed.
  globalThis.document = {
    createElement: () => createCanvas(1, 1),
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
  };
  try {
    const { TracerEffects } = await import("../../dist/js/view/combat/tracer-effects.js");
    const effects = new TracerEffects({ scene: new Scene() }, {}, { map: { id: "shoulder-random" } });
    effects.size = look(tracer); effects.look = new TracerLook(effects.size);
    if (withImpacts) effects.createTracerPool();
    else {
      effects.candy = { update() {}, dispose() {} }; effects.impacts = { spark: [] };
      effects.createStreaks();
    }
    return effects;
  } finally { delete globalThis.document; }
}

test("a bounced shot borrows a wall spark, which loses both tint and shape on its next wall hit", async () => {
  const effects = await streaks(undefined, true), point = new Vector3(1, 3, 4);
  const camera = effects.render.camera = new PerspectiveCamera(42);
  camera.position.set(1, 3, 30);
  camera.updateMatrixWorld();
  const { spark } = effects.impacts;
  effects.size.ricochet = [0xfefefe, 0xa7e363];
  effects.size.friendlyFire = true;
  const shot = { direction: new Vector3(0, 0, -1), shot: { rules: {}, policy: {} } };
  let reads = 0, bursts = 0;
  effects.ai.world = { floorHeightAt() { reads++; return 0; } };
  effects.candy.burst = () => bursts++;
  const { fx } = spark[0], ink = fx.particles[0].mesh.material.uniforms.secondary.value;
  effects.endProjectileVisual(shot, { point, target: {}, ricochet: true }, true);
  const spot = fx.root.position.clone().project(camera);
  assert.ok(Math.abs(spot.x) > .03 && spot.y > .02, "deflected out of the reticle");
  assert.ok(fx.root.scale.x > 4 * fx.root.scale.y);
  assert.ok(fx.root.scale.x < 4);
  assert.equal(ink.getHex(), effects.size.ricochet[1]);
  effects.updateImpactSparks(fx.life / 2);
  assert.ok(fx.lastAge < fx.life / 2, "the spark stays bright a little longer");
  effects.updateImpactSparks(fx.life / 2);
  assert.equal(fx.root.visible, false, "same lifetime as a wall spark");
  effects.endProjectileVisual(shot, { point, target: {} }, true);
  assert.equal(effects.impacts.cursor, 1, "penetration gets the candy alone");
  assert.equal(bursts, 2); assert.equal(reads, 1);
  for (let i = 0; i < spark.length; i++) effects.endProjectileVisual(shot, { point }, true);
  assert.deepEqual(fx.root.scale.toArray(), [.36, .36, .36]);
  assert.deepEqual(fx.root.position, point);
  assert.equal(fx.root.quaternion.w, 1);
  effects.updateImpactSparks(fx.life / 2);
  assert.equal(fx.lastAge, fx.life / 2);
  assert.equal(ink.getHex(), 0xfc3947);
  effects.ai.playerVision = { contains: () => false };
  effects.endProjectileVisual(shot, { point, target: {}, ricochet: true }, true);
  assert.equal(effects.impacts.cursor, spark.length + 1);
  assert.equal(bursts, spark.length + 2); assert.equal(reads, spark.length + 1, "no ground sample off screen");
  effects.dispose();
});

test("a streak by speed is drawn in the frame it stops, up to where it stopped, then hidden", async () => {
  for (const [tracer, frames] of [[{ seconds: 1 / 60, maxLength: 16 }, 1], [undefined, 0]]) {
    const effects = await streaks(tracer);
    const at = (x, y, z) => ({ x, y, z, clone() { return at(x, y, z); } });
    const round = { position: { x: 0, y: 1, z: 15 }, direction: { x: 0, y: 0, z: 1 }, travelled: 15, speed: 900, lift: 0,
      shot: { rules: {}, policy: {} } };
    Object.assign(round.position, at(0, 1, 15)); Object.assign(round.direction, at(0, 0, 1));
    effects.beginProjectileVisual(round);
    const { line } = round.visual;
    effects.updateProjectileVisual(round);
    assert.equal(line.visible, true);
    assert.equal(line.scale.y, tracer ? 15 : 1.6, "from the muzzle to where it stopped");
    // Its frame: the flight ends it, then the frame's update, then the picture.
    effects.endProjectileVisual(round, null, false);
    let shown = 0;
    for (let frame = 0; frame < 3; frame++) { effects.updateImpactSparks(1 / 60); shown += line.visible ? 1 : 0; }
    assert.equal(shown, frames, tracer ? "seen in the frame it stops" : "hidden at once, as before");
  }
});

test("a bright short shot fades by time at 60 and 144 Hz; a reused slot starts at full brightness", async () => {
  for (const hz of [60,144]) {
    const fx=await streaks({seconds:1/60, glow:4, pixels:3.6, fade:.042,
      profiles:{ stripedCandy:{ pixels:4.7, pitch:1 } } });
    const round={position:new Vector3(0,1,3),direction:new Vector3(0,0,1),shot:{rules:{}},travelled:3,speed:900};
    round.shot.rules.projectileLook = "stripedCandy";
    fx.beginProjectileVisual(round);
    const {line}=round.visual;
    const renderer = { getRenderTarget: () => ({ height: 720 }) };
    line.onBeforeRender(renderer);
    assert.equal(fx.look.uniforms.tracerPitch.value, 1);
    assert.equal(fx.look.uniforms.tracerPixel.value, 4.7/720);
    fx.updateProjectileVisual(round);
    fx.endProjectileVisual(round,null,false);
    fx.updateImpactSparks(1/hz);
    assert.ok(line.visible && line.material.opacity===1);
    let frames=0;
    while (line.visible && frames<10) {
      const prev=line.material.opacity;
      fx.updateImpactSparks(1/hz);
      assert.ok(line.material.opacity<prev);
      frames++;
    }
    assert.equal(frames,Math.ceil(.042*hz));
    fx.effectCursor=0;
    round.shot.rules.projectileLook = undefined;
    fx.beginProjectileVisual(round);
    line.onBeforeRender(renderer);
    assert.equal(fx.look.uniforms.tracerPitch.value, 0);
    assert.equal(fx.look.uniforms.tracerPixel.value, 3.6/720);
    assert.equal(round.visual.line.material.opacity,1);
  }
});

test("rocket exhaust stays in world space and samples metres, independent of frame rate and repeated snapshots", async () => {
  const fx = await streaks({ pixels: 3, shells: true });
  const emitter = fx.smoke.emitters[0], pool = emitter.state;
  const p = { position: new Vector3(), direction: new Vector3(0, 0, 1), shot: { rules: {} }, lift: 0, speed: 70 };
  const move = metres => {
    p.position.z = p.travelled = metres;
    fx.updateProjectileVisual(p);
  };
  fx.beginProjectileVisual(p);
  move(1.23);
  assert.equal(emitter.liveCount, 0);
  p.shot.rules.projectileLook = "cannaShell";
  fx.beginProjectileVisual(p);
  const length = p.visual.shell.length;
  move(length - .01);
  assert.equal(emitter.liveCount, 0);
  for (const d of [.07, .18, .41, .41, .42, 1.23, 1.23]) move(length + d);
  assert.equal(emitter.liveCount, 5);
  fx.updateImpactSparks(0);
  for (let i = 0; i < 5; ++i) assert.ok(emitter.offset.getZ(i) > 0 && emitter.offset.getZ(i) < 1.23);
  move(200);
  assert.equal(emitter.liveCount, 15, "bounded backlog");
  for (let i = 0; i < 800; ++i) move(201 + i);
  assert.equal(emitter.freeCount, 0);
  assert.equal(emitter.state, pool);
  fx.updateImpactSparks(0);
  assert.ok(emitter.offset.getZ(emitter.liveCount - 1) > 999 - length,
    "an overlapping salvo replaces the oldest smoke without a gap at the nozzle");
  fx.updateImpactSparks(1);
  assert.ok(fx.smoke.done);
  fx.dispose();
  assert.equal(fx.smoke.group.parent, null);
});

test("a shaped round keeps its nose on the trajectory and returns the entire slot to bullets", async () => {
  const effects = await streaks({ seconds:1/60, maxLength:36, pixels:3, shells:true },true);
  const p = { position:new Vector3(), direction:new Vector3(-3,.2,1).normalize(),
    shot:{ rules:{}, policy:{} }, lift:0 };
  const effect = effects.effects[0], { line, bodies } = effect;
  const ordinary = line.material;
  let candy = 0;
  effects.candy.burst = () => candy++;
  for (const [key, speed] of [["stubCrayon",25],["cannaShell",70]]) {
    p.speed = speed;
    p.shot.rules.projectileLook = key;
    effects.effectCursor = 0;
    effects.beginProjectileVisual(p);
    const skin = effects.shells[key];
    const body = bodies[key];
    assert.equal(effect.body,body);
    assert.equal(line.children.filter(m=>m.visible).length,1);
    assert.equal(body.geometry,skin.geometry);
    assert.ok(!line.material.visible,"no bullet streak behind a rocket");
    const { uv, position } = skin.geometry.attributes;
    let radius = 0, length = 0;
    for (let i=0; i<uv.count; i++) if (uv.getX(i)<0) {
      assert.ok(position.getY(i)<.04);
      radius = Math.max(radius,position.getX(i));
      length = Math.max(length,-position.getY(i));
    }
    assert.ok(radius>.09 && length>radius && length<3*radius,"short flared exhaust behind the nozzle");
    for (const travelled of [.15,2,38]) {
      p.travelled = travelled;
      p.position.copy(p.direction).multiplyScalar(travelled);
      effects.updateProjectileVisual(p);
      assert.ok(line.visible && body.visible && line.scale.y<2);
      const tip = body.localToWorld(new Vector3(0,skin.length,0));
      assert.ok(tip.distanceTo(p.position)<1e-6);
      if (travelled>1) assert.ok(body.getWorldScale(tip).distanceTo(new Vector3(1,1,1))<1e-6);
    }
    effects.endProjectileVisual(p,{ point:p.position, target:effects.player },true);
    effects.updateImpactSparks(1/60);
    assert.ok(line.visible);
    effects.updateImpactSparks(1/60);
    assert.ok(!line.visible);
  }
  assert.equal(candy,0);
  effects.effectCursor = 0;
  p.shot.rules.projectileLook = null;
  effects.beginProjectileVisual(p);
  effects.updateProjectileVisual(p);
  assert.ok(line.visible && line.material.visible && line.children.every(m=>!m.visible));
  assert.equal(line.material,ordinary);
  effects.dispose();
});

test("the target sees the bandage, eye and cheek on the leading cap", async () => {
  const effects = await streaks({ shells:true });
  const p = { position:new Vector3(0,0,8), direction:new Vector3(0,0,1), travelled:8, speed:70,
    lift:0, shot:{ rules:{ projectileLook:"cannaShell" } } };
  effects.beginProjectileVisual(p);
  effects.updateProjectileVisual(p);
  p.visual.line.updateMatrixWorld();
  const map = p.visual.shell.map.image;
  const sample = (x,y) => {
    const ray = new Raycaster(new Vector3(x,y,9),new Vector3(0,0,-1));
    const [hit] = ray.intersectObject(p.visual.body);
    assert.ok(hit.point.z>7.8);
    return [...map.getContext("2d").getImageData(hit.uv.x*map.width,(1-hit.uv.y)*map.height,1,1).data].slice(0,3);
  };
  assert.deepEqual(sample(-.085,.092),[150,242,249]);
  assert.deepEqual(sample(.077,-.018),[255,255,255]);
  assert.deepEqual(sample(.149,-.077),[255,173,173]);
  effects.dispose();
});

test("occlusion-prepared rounds fill every slot without new live batches in flight", async () => {
  const effects = await streaks({ seconds:1/60, pixels:3, shells:true });
  const { scene } = effects.render, live = new LiveInstances(scene), camera = new PerspectiveCamera();
  const reveal = Object.assign(Object.create(PlayerOcclusionReveal.prototype), { materials:new Map(), originals:[] });
  reveal.registerBlockers(scene);
  live.prepare();
  const prepared = new Set();
  for (const {mesh} of live.batches) {
    const key=Object.keys(effects.effects[0].bodies).find(k=>effects.effects[0].bodies[k].geometry===mesh.geometry.userData.shellOf);
    prepared.add(key);
    if (key==="apple") {
      assert.ok(mesh.material.vertexColors && mesh.geometry.hasAttribute("color"), "keep the fruit skin in the live batch");
      continue;
    }
    if (key==="candy" || key==="star") {
      assert.ok(mesh.material.map, "the lit sugar coat must keep its UV artwork");
      continue;
    }
    const shader = { ...ShaderLib.lambert, uniforms:{} };
    mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.shellBurn,effects.burn);
    assert.ok(shader.vertexShader.includes("transformed.y *= shellBurn"));
  }
  assert.deepEqual(prepared,new Set(["candy","star","apple","stubCrayon","cannaShell"]));
  live.end();
  live.reserve = () => assert.fail("a shell batch was missing or too small after warmup");
  const slots = effects.effects.length;
  for (const [count, key] of [[2,"stubCrayon"],[slots,"stubCrayon"],[slots,"cannaShell"],[slots,"mixed"],[slots,"apple"],[slots,"candy"],[slots,"star"]]) {
    for (let i=0; i<count; i++) {
      const projectileLook = key==="mixed" ? (i%2 ? "stubCrayon" : "cannaShell") : key;
      const rules=key==="star" ? {ammoKind:"ammoRifleAP"} : key==="candy" ? {ammoKind:"ammoRifle"} : {projectileLook};
      const p = { position:new Vector3(i,1,-4), direction:new Vector3(0,0,-1), speed:25,
        travelled:4, lift:0, shot:{rules} };
      effects.beginProjectileVisual(p);
      effects.updateProjectileVisual(p);
      assert.ok(p.visual.body.material.stencilWrite);
    }
    scene.updateMatrixWorld();
    live.begin(camera);
    const draws = live.batches.filter(b=>b.mesh.visible);
    assert.equal(draws.length,key==="mixed" ? 2 : 1);
    assert.equal(draws.reduce((n,b)=>n+b.mesh.count,0),count);
    live.end();
  }
  live.dispose();
  reveal.unregisterBlockers(scene);
  for (const m of reveal.materials.values()) m.dispose();
  effects.dispose();
});

test("a broadside leaves the rotating socket and reaches the original impact, even after a turn", async () => {
  const tracers = await streaks({ seconds: 1 / 60, maxLength: 16 });
  const { applyCombatEvent } = await import("../../dist/js/view/combat/view-events.js");
  const muzzle = new Object3D(), start = new Vector3(2.933,1.4,-.833);
  muzzle.position.copy(start);
  const events = new ViewEvents(), combat = { events, tracers,
    enemyFire: { byId: new Map([[0, { visual: { muzzle } }]]) } };
  const shot = { shooter: { bodyProfile: { turret: [0,.2] } }, sourceId: 0,
    rules: { projectileSpeed: 900 }, policy: {}, lift: 0 };
  const flight = { eventId:0, shot, position:new Vector3(1.9,1.445,.2), direction:new Vector3(1,0,0), travelled:0 };
  function send(type) {
    events.clear();
    projectileEvent(combat, type, flight);
    applyCombatEvent(combat, structuredClone(events.records[0]));
  }
  send("tracer.begin");
  const effect = tracers.eventFlights[0].visual, { line } = effect;
  muzzle.position.set(0,1.4,-3.766);
  flight.travelled = 10;
  flight.position.x += flight.travelled;
  send("tracer.move");
  assert.equal(line.visible,true);
  const end = sign => new Vector3(0,sign*line.scale.y/2,0).applyQuaternion(line.quaternion).add(line.position);
  assert.ok(end(-1).distanceTo(start) < 1e-6);
  assert.ok(end(1).distanceTo(flight.position) < 1e-6);
  assert.equal(flight.travelled,10);
  const previous = end(1);
  flight.position.x += 10;
  flight.travelled += 10;
  send("tracer.move");
  // A 15 m streak after moving 20 m begins halfway down the first 10 m.
  assert.ok(end(-1).distanceTo(start.clone().lerp(previous,.5)) < 1e-6);
  assert.ok(end(1).distanceTo(flight.position) < 1e-6);
  tracers.effectCursor = 0;
  muzzle.position.copy(flight.position).x += 2;
  send("tracer.begin");
  flight.travelled = 1;
  flight.position.x += 1;
  send("tracer.move");
  assert.equal(line.visible,false,"a hit behind the visible muzzle draws no backwards streak");
  // Neither the reused event record nor the effect can keep the last turret.
  tracers.effectCursor = 0;
  shot.shooter = {};
  send("tracer.begin");
  assert.equal(events.records[0].values.mount,null);
  assert.equal(effect.mounted,false);
});

test("an exact round stays on its physical line even when the rig has moved or the shooter raised a gun", async t => {
  const effects = await streaks({ seconds: 1/60, maxLength: 36 });
  t.after(() => effects.dispose());
  effects.size.exact = true;
  const origin = new Vector3(.42, 2, -.3), direction = new Vector3(1, -.2, .5).normalize();
  const muzzle = new Object3D();
  muzzle.position.copy(origin).y -= .75;
  for (const lifted of [false, true]) {
    const projectile = { shot: { rules: {} }, position: origin.clone(), direction, speed: 34, travelled: 0,
      lift: lifted ? .75 : 0, liftReach: lifted ? 10 : 0 };
    effects.beginProjectileVisual(projectile, lifted ? null : muzzle);
    const { line } = projectile.visual;
    for (const travelled of [.01, .5, 1.5, 5, 8, 12]) {
      projectile.travelled = travelled;
      projectile.position.copy(origin).addScaledVector(direction, travelled);
      effects.updateProjectileVisual(projectile);
      assert.ok(line.visible);
      const tip = new Vector3(0, line.scale.y/2, 0).applyQuaternion(line.quaternion).add(line.position);
      const tail = new Vector3(0, -line.scale.y/2, 0).applyQuaternion(line.quaternion).add(line.position);
      assert.ok(tip.distanceTo(projectile.position) < 1e-6);
      assert.ok(tail.distanceTo(projectile.position.clone().addScaledVector(direction, -line.scale.y)) < 1e-6);
    }
  }
});
