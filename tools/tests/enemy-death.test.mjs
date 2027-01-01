import assert from "node:assert/strict";
import { Color, Vector3 } from "three";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = file => import(new URL(`${root}/${file}`, import.meta.url));
const { enemyDies } = await load("rules/simulation/enemy-death.js");
const { ShotResolution } = await load("rules/combat/shot-resolution.js");
const { DamagePipeline } = await load("rules/combat/damage.js");
const { DamagePresentation } = await load("view/combat/damage-presentation.js");
const { CombatFeedback } = await load("ui/combat/combat-feedback.js");
const { ViewEvents } = await load("rules/simulation/view-events.js");
const { applyViewEvent } = await load("view/game/view-events.js");
function drain(combat) {
  for (const event of combat.events.records) applyViewEvent({ combat, player: combat.player, ai: combat.ai }, event);
  combat.events.clear();
}

for (const alive of [false, true]) for (const health of [10, 0, -2, NaN]) {
  assert.equal(enemyDies({ alive, health }), alive && !(health > 0));
  assert.equal(typeof enemyDies({ alive, health }), "boolean");
}

// Exercise the real adapter, including every write/call in the death sequence.
for (const presented of [false, true]) {
  const log = [], state = { alive: true, visible: true, intent: {}, roll: 0, y: 9 };
  const target = { get position() { return this.motion.position; }, id: "down", health: 0,
    get alive() { return state.alive; },
    set alive(v) { log.push(["alive", v]); state.alive = v; },
    nameLabel: { get visible() { return state.visible; },
      set visible(v) { log.push(["visible", v]); state.visible = v; } },
    navigator: { stop() { log.push(["stop"]); } },
    signalAnimation(signal, values) { combat.events.emit("actor.animation", this.id, { signal, ...values }); },
    get attackIntent() { return state.intent; },
    set attackIntent(v) { log.push(["intent", v]); state.intent = v; },
    motion: { position: { x: 3, y: 9, z: -7 }, transform: { rotation: { x: 0, y: 0, z: 0 } } },
    place(x, y, z) {
      log.push(["place", x, y, z]);
      Object.assign(this.motion.position, { x, y, z });
      Object.assign(this.root.position, { x, y, z });
    },
    root: { rotation: { set z(v) { log.push(["roll", v]); state.roll = v; } },
      position: { x: 3, z: -7, clone() { return new Vector3(this.x, this.y, this.z); }, get y() { return state.y; },
        set y(v) { state.y = v; } } },
  };
  const combat = { events: new ViewEvents(), tracers: { pop() {} }, view: { hideName(target) { if (target.nameLabel) target.nameLabel.visible = false; } }, player: { get position() { return this.root.position; }, root: { position: new Vector3() } }, ai: { enemies: [target], world: {
    floorAt(x, z) { log.push(["floor", x, z]); return { y: 2 }; },
  } }, damage: { presentation: null } };
  if (presented) {
    const presentation = new DamagePresentation(combat);
    const downed = presentation.enemyDowned.bind(presentation);
    presentation.enemyDowned = id => { log.push(["downed", id]); downed(id); };
    combat.damage.presentation = presentation;
  }
  combat.ai.actorsById = new Map([[target.id, target]]);
  const resolution = new ShotResolution(combat);
  const alias = target.root.position, before = { x: alias.x, z: alias.z };
  assert.equal(resolution.finishEnemyDeath(target), true);
  assert.deepEqual(log, [["alive", false], ["stop"], ["intent", null],
    ["floor", 3, -7], ["place", 3, 2 + 0.43, -7]]);
  assert.deepEqual(combat.events.records.map(e => e.type), ["enemy.hideName", "actor.animation", "tracer.pop"]);
  assert.deepEqual(combat.events.records[1].values, { signal: "fall", roll: 1.48, animated: false });
  drain(combat);
  assert.deepEqual(log.slice(-2), [["visible", false], ["roll", 1.48]]);
  assert.equal(log.filter(e => e[0] === "floor").length, 1);
  assert.equal(log.filter(e => e[0] === "place").length, 1);
  assert(Object.is(alias.x, before.x) && Object.is(alias.z, before.z));
  assert.equal(alias, target.root.position);
  assert.equal(alias.y, 2 + 0.43);
  for (const key of ["x", "y", "z"])
    assert(Object.is(target.motion.position[key], alias[key]));
  assert.equal(state.visible, false);
  assert.equal(state.roll, 1.48);
  assert.equal(state.y, 2 + 0.43);
  log.length = 0;
  assert.equal(resolution.finishEnemyDeath(target), false);
  assert.deepEqual(log, []);
}

// Rule position is identical with an animated/rolled presentation or no view.
for (const deathPose of [undefined, { animated: true, floorOffset: 0 }]) {
  const positions = [];
  for (const presented of [false, true]) {
    const target = { id: "down", alive: true, health: 0,
      motion: { transform: { rotation: { x: 0, y: 0, z: 0 } } },
      bodyProfile: { deathPose }, position: { x: 3, y: 9, z: -7 },
      navigator: { stop() {} },
      signalAnimation() {},
      place(x, y, z) { Object.assign(this.position, { x, y, z }); } };
    const combat = { player: { position: { x: 0, y: 0, z: 0 } }, ai: { enemies: [target], world: { floorAt() { return { y: 2 }; } } },
      damage: {}, view: presented ? { hideName() {}, enemyDeath() { return true; } } : null };
    new ShotResolution(combat).finishEnemyDeath(target);
    assert.equal(target.motion.transform.rotation.z, deathPose?.animated ? 0 : 1.48);
    positions.push({ ...target.position });
  }
  assert.deepEqual(positions[0], positions[1]);
  assert.equal(positions[0].y, 2 + (deathPose?.floorOffset ?? 0.43));
}

// Pipeline copies coordinates at the synchronous presentation call site.
{
  const point = new Vector3(1.25, -0, -3.75), from = new Vector3(-4.5, 8, 12);
  const enemy = { id: "enemy", alive: false, receiveHit() {} }, player = {};
  const combat = { events: new ViewEvents(), player, hitFrom() {}, playAction() {}, ai: { enemies: [enemy], notifyDamage() {} } };
  const calls = [];
  const presentation = {
    enemyHit(...args) { calls.push(structuredClone(args)); }, playerHurt(e) { calls.push(structuredClone(e)); },
  };
  const pipeline = combat.damage = new DamagePipeline(combat, presentation);
  pipeline.resolve({ target: enemy, damage: 3 }, { point });
  drain(combat);
  assert.equal(calls[0][0], enemy.id);
  assert.deepEqual(calls[0][1].point, { x: 1.25, y: -0, z: -3.75 });
  assert.equal(Object.getPrototypeOf(calls[0][1].point), Object.prototype);
  assert.notEqual(calls[0][1].point, point);
  pipeline.resolve({ target: player, damage: 3, from });
  drain(combat);
  assert.deepEqual(calls[1].from, { x: -4.5, y: 8, z: 12 });
  assert.notEqual(calls[1].from, from);
  point.x = from.x = 99;
  assert.equal(calls[0][1].point.x, 1.25);
  assert.equal(calls[1].from.x, -4.5);
  pipeline.resolve({ target: enemy, damage: 0 });
  drain(combat);
  assert.equal(calls[2][1].point, null);
  pipeline.resolve({ target: player, damage: 0, from: null });
  drain(combat);
  assert.equal(calls[3].from, null);
}

{
  const log = [], record = name => (...args) => log.push([name, ...args]);
  const enemy = { id: "dead", alive: false, nameLabel: { visible: true }, root: {} };
  const combat = { ai: { enemies: [enemy] },
    feedback: { hit: record("hit"), mark: record("mark"), flash: record("flash"),
      hurt: record("hurt") }, playAction: record("action"), hitFrom: record("from") };
  const presentation = new DamagePresentation(combat);
  const point = { x: 1, y: 2, z: 3 }, event = { damage: 7, weakPoint: true,
    pellets: 2, point, marker: true, aimRadius: 9, aimRoll: 0.2,
    killed: true, tone: null, sound: "hit" };
  presentation.enemyHit(enemy.id, event);
  assert.equal(log[0][1], enemy);
  assert.equal(log[0][5], point);
  assert.deepEqual(log[0], ["hit", enemy, 7, true, 2, point,
    { marker: true, aimRadius: 9, aimRoll: 0.2, killed: true, tone: null, sound: "hit" }]);
  presentation.enemyDowned(enemy.id);
  assert.equal(enemy.nameLabel.visible, false);
  log.length = 0;
  presentation.enemyHit("missing", event);
  presentation.enemyDowned("missing");
  presentation.friendlyFlash("missing");
  assert.deepEqual(log, []);
  const cover = { object: {} };
  presentation.coverHit({ point, aimRadius: 9, aimRoll: 0.2, fell: false, cover });
  presentation.friendlyFlash(enemy.id);
  assert.deepEqual(log, [["mark", point, 9, { killed: false, roll: 0.2 }],
    ["flash", cover.object], ["flash", enemy.root]]);
  for (const [fell, blocker] of [[true, cover], [false, {}]]) {
    log.length = 0;
    presentation.coverHit({ point, aimRadius: 9, aimRoll: 0.2, fell, cover: blocker });
    assert.deepEqual(log, [["mark", point, 9, { killed: fell, roll: 0.2 }]]);
  }
  combat.feedback.compactHit = true;
  log.length = 0;
  presentation.coverHit({ point, fell: false, cover });
  presentation.coverHit({ point, fell: true, cover });
  presentation.ricochet(point);
  enemy.profile = { wreck: true };
  presentation.enemyHit(enemy.id, event);
  assert.deepEqual(log[0], ["flash", cover.object]);
  assert.equal(log.length, 2, "only the lethal hit on the machine registers");
  assert.ok(log[1][6].marker && log[1][6].killed);
  log.length = 0;
  enemy.alive = true;
  presentation.enemyHit(enemy.id, { ...event, killed: false });
  assert.equal(log[0][0], "hit", "a penetrating hit on a live tank still registers");
  assert.equal(log[0][6].marker, true);
  for (const original of [new Vector3(-0, 0, 1.25), new Vector3(7.5, -2, -9.25)]) {
    log.length = 0;
    presentation.playerHurt({ damage: 3, from: { x: original.x, y: original.y, z: original.z } });
    assert.deepEqual(log.map(e => e[0]), ["hurt"], "gameplay flinch and hurt direction now belong to rules");
  }
}

// Real feedback accepts plain points: hit forwards to mark, which retains a copy.
{
  const point = { x: 2, y: 4, z: 6 }, flashes = [], enemy = { id: "enemy", health: 9,
    root: { position: new Vector3() } };
  const feedback = { markers: [], numbers: [], bars: new Map(), flashes: new Map(), markerOptions: {},
    markerPool: { take: () => ({ spot: {}, point: {} }) },
    numberPool: { take: () => ({ position: new Vector3() }) },
    combat: { aim: { displayedRadius: 9, roll: 0 }, ai: { audioView: { hit() {} } } },
    mark: CombatFeedback.prototype.mark, number: CombatFeedback.prototype.number, flash(root) { flashes.push(root); } };
  CombatFeedback.prototype.hit.call(feedback, enemy, 3, false, 0, point);
  assert.deepEqual(feedback.markers[0].contactPosition, point);
  assert.notEqual(feedback.markers[0].contactPosition, point);
  point.x = 100;
  assert.equal(feedback.markers[0].contactPosition.x, 2);
  assert.deepEqual(flashes, [enemy.root]);
  feedback.compactHit = feedback.killMarks = true;
  feedback.markers.length = 0;
  CombatFeedback.prototype.hit.call(feedback, enemy, 0, false, 0, point);
  CombatFeedback.prototype.hit.call(feedback, enemy, 5, false, 0, point, { marker: false });
  assert.equal(feedback.markers.length, 0);
  CombatFeedback.prototype.hit.call(feedback, enemy, 9, true, 0, point, { killed: true });
  assert.equal(feedback.markers[0].killed, true);
  enemy.alive = false;
  enemy.profile = { wreck: {} };
  feedback.markers.length = flashes.length = 0;
  CombatFeedback.prototype.hit.call(feedback, enemy, 9, false, 0, point, { killed: true });
  CombatFeedback.prototype.hit.call(feedback, enemy, 0, false, 0, point);
  CombatFeedback.prototype.hit.call(feedback, enemy, 8, false, 0, point);
  assert.deepEqual(feedback.markers.map(m => m.killed), [true]);
  assert.equal(flashes.length, 0, "do not paint over the wreck effect");
}

// A squadmate's stray round and a scratched vehicle have no personal X.
// Their old white flash obscured a whole face or shield through the sight.
{
  const root = {}, target = { id: "crossfire", root };
  const record = { age: 1, duration: 0, strength: 0, tint: new Color(), materials: [] };
  const combat = { vitals: { health: 0 }, ai: { enemies: [target] } };
  const feedback = Object.assign(Object.create(CombatFeedback.prototype), {
    combat, compactHit: true, flashes: new Map([[root, record]]),
  });
  combat.feedback = feedback;
  const presentation = new DamagePresentation(combat);
  presentation.friendlyFlash(target.id);
  assert.ok(record.strength > 0 && record.strength < .48 && record.tint.r < .5);
  const strength = record.strength;
  record.age = 1;
  presentation.coverHit({ cover: { object: root } });
  assert.equal(record.strength, strength);
  feedback.flash(root, "#e0a24b", .117, .63);
  record.age = .04;
  presentation.friendlyFlash(target.id);
  assert.equal(record.age, .04, "crossfire cannot restart a personal hit");
  assert.equal(record.strength, .63);
  feedback.compactHit = false;
  presentation.friendlyFlash(target.id);
  assert.equal(record.strength, 2, "top-down feedback keeps its own flash");

  Object.assign(feedback, { compactHit: true, lastHealth: 0, pendingPlayerImpact: null, pendingBleedHealth: null,
    playerBar: { age: 1 }, shieldBar: { value: 0, age: 1 }, bars: new Map(), markers: [], numbers: [],
    drawHealthHud() {}, drawStaminaHud() {} });
  const original = {}, mesh = { material: original }, material = { emissive: new Color() };
  record.materials.push({ original, material, meshes: [mesh], color: new Color(0), intensity: 1 });
  record.age = 1;
  presentation.friendlyFlash(target.id);
  assert.equal(mesh.material, material);
  combat.vitals.dead = true;
  feedback.update(.01);
  assert.equal(mesh.material, original, "no frozen flash during the fall camera");
  presentation.friendlyFlash(target.id);
  assert.equal(mesh.material, original);
}

// The rules still own visibility and cover confirmation remains after presentation.
{
  const log = [], player = { get position() { return this.root.position; }, root: { position: new Vector3() } }, cover = { hp: 10 }, point = new Vector3(2, 3, 4);
  const combat = { events: new ViewEvents(), player, vitals: {}, ai: { enemies: [], diagnostics: false, notifyDamage() {} },
    cover: { damage(record) { assert.equal(record, cover); if (!record.disabled) record.hp--; return false; } },
    damage: { presentation: {
      coverHit(e) { log.push(["cover", e]); }, friendlyFlash(id) { log.push(["flash", id]); },
    }, confirm(...args) { log.push(["confirm", ...args]); } } };
  const resolution = new ShotResolution(combat);
  resolution.contact({ shooter: player, rules: { damage: 1, range: 100 },
    damageFactor: 1, aimRadius: 9, aimRoll: 0.2 },
  { wall: { record: cover }, point, travelledDistance: 0 });
  drain(combat);
  assert.deepEqual(log, [["confirm", false, false], ["cover", { point: { x: 2, y: 3, z: 4 },
    aimRadius: 9, aimRoll: 0.2, fell: false, cover }]]);
  assert.notEqual(log[1][1].point, point);
  // The wreck still blocks shots. No flash, sound or X unless health changed.
  for (const hp of [0, -3, 10]) {
    log.length = 0;
    Object.assign(cover, { hp, disabled: hp > 0 });
    resolution.contact({ shooter: player, rules: { damage: 1, range: 100 }, damageFactor: 1 },
      { wall: { record: cover }, point, travelledDistance: 0 });
    drain(combat);
    assert.equal(cover.hp, hp);
    assert.deepEqual(log, []);
  }
  for (const visibleToPlayer of [false, true]) {
    log.length = 0;
    const target = { id: "friend", clock: 0, hitAge: 2, visibleToPlayer };
    resolution.finishFriendlyImpact({}, { target, damage: 0, ricochet: true }, false);
    drain(combat);
    assert.equal(target.hitAge, 2);
    assert.deepEqual(log, []);
    resolution.finishFriendlyImpact({}, { target, damage: 1 }, false);
    drain(combat);
    assert.equal(target.hitAge, 0);
    assert.deepEqual(log, visibleToPlayer ? [["flash", "friend"]] : []);
  }
}
console.log("enemy-death ok: gate, ordered death, fallback, IDs, value coordinates, feedback, cover/friendly order");

// One centred confirmation even when several pellets or actors register
// together. An occluded hit must not replace the latest visible one.
{
  const { Canvas } = await import("@napi-rs/canvas");
  const { SHOULDER_GAME } = await load("content/games/shoulder.js");
  const { sightContact, sightWeight } = await load("ui/combat/combat-hits-draw.js");
  const prev = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = Canvas;
  try {
    const aim = { displayedRadius: 11, screen: { x: 97, y: 66 } };
    {
      const { DrawRecorder } = await load("engine/ui/draw-recorder.js");
      const frame = { world: { elements: [1, 0, 0] }, width: 320, height: 280 };
      const player = { position: { x: 5, z: 3 } };
      let clear = true;
      const combat = { player, aim, vitals: { maxHealth: 100 },
        view: { render: { worldUI: { current: () => frame } } }, ai: { marks: { clear: () => clear } } };
      const state = combat.feedback = Object.assign(Object.create(CombatFeedback.prototype), {
        compactHit: true, hitText: false, combat, drawScale: 1, markers: [], numbers: [],
        incoming: Array.from({ length: 3 }, () => ({ age: Infinity })),
        bounce: { target: null, point: new Vector3() },
        point(p) { return { x: p.x, y: p.y, ndcX: 0, ndcY: 0, visible: true }; },
      });
      const presentation = new DamagePresentation(combat);
      const ink = new Canvas(frame.width, frame.height).getContext("2d"), draw = new DrawRecorder(ink);
      function paint() {
        ink.reset(); draw.reset(); draw.begin();
        state.drawHits(draw);
        assert.equal(draw.paths, 0);
        draw.end();
        if (draw.painted) draw.replay(ink);
        return draw.painted;
      }
      function lit(x, y) {
        const data = ink.getImageData(x - 7, y - 7, 14, 14).data;
        return data.some((n, i) => i % 4 === 3 && n > 100);
      }
      const source = { x: 5, z: 12 };
      presentation.playerHurt({ damage: 0, from: source });
      presentation.playerHurt({ damage: 2, from: source, tone: "burn" });
      presentation.playerHurt({ damage: 5, from: player.position });
      presentation.playerHurt({ damage: 5, from: null });
      assert.equal(paint(), false, "no invented direction");
      presentation.playerHurt({ damage: 8, from: source });
      state.ageContacts(.12);
      source.z = -20; player.position.x += 5;
      assert.ok(paint() && lit(160, 228) && !lit(160, 52) && !lit(160, 140), "rear contact, not mirrored");
      frame.world.elements = [0, 0, 1];
      assert.ok(paint() && lit(248, 140) && !lit(160, 228), "turning leaves the impact bearing fixed in the world");
      presentation.playerHurt({ damage: 6, from: { x: 11, z: 13 } });
      assert.equal(state.incoming.filter(a => a.age === 0).length, 1, "collapse a burst");
      for (const [x, z] of [[3, 3], [17, 3], [10, -6]]) {
        state.ageContacts(.08);
        presentation.playerHurt({ damage: 6, from: { x, z } });
      }
      assert.equal(state.incoming.length, 3);
      assert.ok(paint() && lit(160, 228) && lit(160, 52) && lit(65, 140) && !lit(248, 140));
      state.ageContacts(1);
      assert.equal(paint(), false);
      const target = { alive: true, visibleToPlayer: true };
      const impact = { x: 97, y: 66, z: 7 };
      presentation.ricochet(impact, target);
      impact.x = 700;
      assert.ok(paint() && lit(125, 56) && !lit(97, 66), "bounce is offset from the point of aim");
      clear = false;
      assert.equal(paint(), false, "no mark through cover");
      clear = true;
      presentation.ricochet({ x: 27, y: 279, z: 6 }, target);
      assert.ok(paint() && lit(17, 241) && !lit(17, 269), "a near impact stays above the HUD");
      presentation.ricochet({ x: 97, y: 66, z: 7 }, target);
      state.markers.push({ age: 0 });
      assert.ok(paint() && !lit(125, 56), "the hit wins over a mixed pellet bounce");
      state.markers.length = 0;
      target.alive = false;
      assert.equal(paint(), false);
      state.ageContacts(.3);
      assert.equal(state.bounce.target, null);

      // Sweep across both ends of the reload cue with a full-strength
      // direction stamp. At 720p the diagonals used to cover the cancel key.
      const { stampMagazine, MAGAZINE_Y, MAGAZINE_HALF } = await load("ui/combat/overlay-stamps.js");
      const screen = new Canvas(1280, 720).getContext("2d");
      const region = () => screen.getImageData(640 - MAGAZINE_HALF, 360 + MAGAZINE_Y - 12, MAGAZINE_HALF * 2, 24).data;
      Object.assign(frame, { width: 1280, height: 720, world: { elements: [1, 0, 0] } });
      stampMagazine(screen, 1, 640, 360 + MAGAZINE_Y, "Num Enter", .5);
      const strip = region();
      assert.ok(strip.some(v => v));
      for (let degrees = -75; degrees <= 75; degrees += 5) {
        const phi = degrees * Math.PI / 180;
        state.ageContacts(1);
        state.noteIncoming({ x: player.position.x + Math.sin(phi), z: player.position.z + Math.cos(phi) }, 45);
        state.ageContacts(.2);
        state.drawHits(screen);
        assert.deepEqual(region(), strip, `clear reload cue at ${degrees} degrees from behind`);
      }
    }
    const playerVision = { visibility: { isRoomVisible: point => point.x > 0 } };
    const feedback = { compactHit: true, killMarks: SHOULDER_GAME.rules.crosshair.killMark, markers: [], numbers: [],
      combat: { aim, ai: { playerVision } },
      markerPool: { take: () => ({ spot: {}, point: {} }) } };
    for (let i = 0; i < 6; i++) CombatFeedback.prototype.mark.call(feedback, { x: i === 5 ? -1 : 2, y: 0, z: 3 });
    const stamps = [];
    assert.equal(sightContact(feedback), feedback.markers[4]);
    assert.equal(sightWeight(sightContact(feedback)), 1);
    const ctx = { globalAlpha: 1, save() {}, restore() {}, rotate() {}, translate(x, y) { stamps.push([x, y]); }, drawImage() {} };
    CombatFeedback.prototype.drawHits.call(feedback, ctx);
    assert.equal(stamps.length, 4);
    assert.ok(feedback.markers.every(m => m.spot.x === 0 && m.spot.y === 0));
    for (const m of feedback.markers) m.age = .18;
    feedback.markers.at(-1).age = .01;
    feedback.markers.at(-1).killed = true;
    assert.equal(sightContact(feedback), feedback.markers[4]);
    for (const m of feedback.markers.slice(0, 5)) m.age = .28;
    assert.equal(sightWeight(sightContact(feedback)), 0);
    assert.ok(sightWeight({age: .1}) > 0 && sightWeight({age: .1}) < 1);
    CombatFeedback.prototype.drawHits.call(feedback, ctx);
    assert.equal(stamps.length, 4);

    const mark = options => CombatFeedback.prototype.mark.call(feedback, null, 11, options);
    feedback.markers.length = 0;
    mark({ weakPoint: true });
    mark({});
    assert.ok(sightContact(feedback).weakPoint);
    mark({ killed: true });
    mark({});
    assert.ok(sightContact(feedback).killed);
    feedback.markers.length = 0;
    mark({ killed: true });
    const kill = feedback.markers[0];
    kill.age = .08;
    mark({});
    assert.equal(sightContact(feedback), kill);
    kill.age = .16;
    feedback.markers[1].age = .08;
    assert.equal(sightContact(feedback), feedback.markers[1]);
    kill.age = .37;
    feedback.markers[1].age = .29;
    assert.equal(sightContact(feedback), null, "a previous kill must not reappear");

    feedback.markers.length = 0;
    mark({});
    feedback.markers[0].age = .1;
    mark({});
    mark({ weakPoint: true });
    assert.equal(sightContact(feedback), feedback.markers[2], "pellets share the strongest accent");
    feedback.markers[0].age = .24;
    feedback.markers[1].age = feedback.markers[2].age = .14;
    assert.equal(sightContact(feedback), null, "a gap in a burst must not expose the first X again");

    // Read back real stamps at normal and doubled scale. Leave the centre
    // clear and keep the colour legible over both dark and bright surfaces.
    for (const scale of [1, 2]) {
      const canvas = new Canvas(192 * scale, 132 * scale), ink = canvas.getContext("2d");
      ink.scale(scale, scale);
      feedback.drawScale = scale;
      for (const [options, life, green] of [[{}, .28, 253], [{ weakPoint: true }, .30, 209],
        [{ killed: true, weakPoint: true }, .38, 59]]) {
        feedback.markers.length = 0;
        mark(options);
        const m = feedback.markers[0];
        m.age = .12;
        ink.clearRect(0, 0, 192, 132);
        CombatFeedback.prototype.drawHits.call(feedback, ink);
        assert.equal(ink.getImageData(97 * scale, 66 * scale, 1, 1).data[3], 0);
        const { data } = ink.getImageData(0, 0, canvas.width, canvas.height);
        let lit = 0, dark = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > 230 && data[i] > 235 && Math.abs(data[i + 1] - green) < 20) lit++;
          if (data[i + 3] > 100 && data[i] < 80) dark++;
        }
        assert.ok(lit >= 60 * scale ** 2 && dark >= 30 * scale ** 2);
        m.age = life - .03;
        assert.ok(sightWeight(sightContact(feedback)) > 0);
        m.age = life;
        assert.equal(sightContact(feedback), null);
      }
    }
  } finally {
    if (prev) globalThis.OffscreenCanvas = prev;
    else delete globalThis.OffscreenCanvas;
  }
}
