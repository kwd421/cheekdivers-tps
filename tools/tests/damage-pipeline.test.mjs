import assert from "node:assert/strict";
import { Vector3 } from "three";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = file => import(new URL(`${root}/${file}`, import.meta.url));
const { DamagePipeline } = await load("rules/combat/damage.js");
const { DamagePresentation } = await load("view/combat/damage-presentation.js");
const { ShotResolution } = await load("rules/combat/shot-resolution.js");
const { ViewEvents } = await load("rules/simulation/view-events.js");
const { applyCombatEvent } = await load("view/combat/view-events.js");
function drain(combat) {
  for (const event of combat.events?.records || []) applyCombatEvent(combat, event);
  combat.events?.clear();
}

function fixture(present = false) {
  const log = [], record = name => (...args) => log.push([name, ...args]);
  const player = { get position() { return this.root.position; }, root: { position: new Vector3() } };
  const enemy = {
    get position() { return this.root.position; },
    id: "enemy", health: 20, alive: true, profile: {},
    motion: { transform: { rotation: { x: 0, y: 0, z: 0 } } },
    root: { position: new Vector3(), rotation: {} }, navigator: { stop() {} },
    place(x, y, z) { Object.assign(this.root.position, { x, y, z }); },
    signalAnimation(signal, values) { combat.events?.emit("actor.animation", this.id, { signal, ...values }); },
    takeDamage(...args) {
      record("takeDamage")(...args);
      const damage = Math.min(this.health, args[0]);
      this.health -= damage;
      return damage;
    },
    recordSourceHurt(e) { record("recordSourceHurt")(e); return e; },
    receiveHit: record("receiveHit"),
  };
  const combat = {
    events: present ? new ViewEvents() : null, tracers: { pop() {} },
    hitFrom: record("hitFrom"), playAction: record("playAction"),
    view: { hideName(target) { if (target.nameLabel) target.nameLabel.visible = false; }, enemyDeath(target, pose) { target.root.rotation.z = pose.roll; } },
    player, vitals: { hurt(...args) { record("hurt")(...args); return args[0]; } },
    ai: { enemies: [enemy], actorsById: new Map([[enemy.id, enemy]]), sounds: { time: 7 }, sight: {},
      world: { floorAt: () => ({ y: 0 }) }, notifyDamage: record("notifyDamage") },
    creditKill: record("creditKill"),
    shield: { absorb(hit) { record("absorb")(hit); return false; } },
  };
  const presentation = { playerHurt: record("playerHurt"),
    enemyDowned: record("enemyDowned"), enemyHit: (id, e) => record("enemyHit")(id, structuredClone(e)), confirm: e => record("confirm")(structuredClone(e)) };
  combat.damage = new DamagePipeline(combat, present ? presentation : null);
  combat.shotResolution = new ShotResolution(combat);
  const finish = combat.shotResolution.finishEnemyDeath.bind(combat.shotResolution);
  combat.shotResolution.finishEnemyDeath = target => {
    record("finishEnemyDeath")(target);
    return finish(target);
  };
  return { combat, enemy, log };
}
const names = log => log.map(e => e[0]);
const entries = (log, name) => log.filter(e => e[0] === name);
function deal(f) {
  const hit = f.combat.damage.deal({ target: f.enemy, raw: 30, weakPoint: true, head: true,
    source: f.combat.player, sourceId: "player", normal: { x: 1, y: 0, z: 0 } });
  drain(f.combat);
  return hit;
}
{
  const f = fixture();
  for (const key of ["feedback", "hud"])
    assert.equal(Object.hasOwn(f.combat, key), false);
  const hit = deal(f);
  assert.deepEqual(names(f.log), ["absorb", "takeDamage", "recordSourceHurt",
    "finishEnemyDeath", "creditKill", "notifyDamage", "receiveHit"]);
  assert.equal(hit.damage, 20);
  assert.deepEqual(entries(f.log, "receiveHit")[0].slice(1),
    [hit.hurtNotice, f.combat.ai.sight, f.combat.ai.sounds, 20, null]);
  f.combat.damage.deal({ target: f.combat.player, raw: 3 });
  assert.equal(names(f.log).at(-1), "playAction");
}
{
  const f = fixture(true);
  deal(f);
  assert.deepEqual(names(f.log), ["absorb", "takeDamage", "recordSourceHurt",
    "finishEnemyDeath", "creditKill", "notifyDamage", "receiveHit", "enemyHit", "confirm"]);
  deal(f);
  assert.equal(entries(f.log, "creditKill").length, 1);
  assert.deepEqual(entries(f.log, "confirm").map(e => e[1]),
    [{ downed: true, killCue: true }, { downed: false, killCue: false }]);
}
// Actual presentation: construction must not read dependencies before assembly.
{
  const combat = { player: {}, events: new ViewEvents() }, p = new DamagePresentation(combat), log = [];
  combat.damage = new DamagePipeline(combat, p);
  const record = name => (...args) => log.push([name, ...args]);
  Object.assign(combat, { hitFrom: record("hitFrom"), playAction: record("playAction"),
    feedback: { hurt: record("hurt"), hit: record("hit"), kill: record("kill") },
    hudView: { showHit(text) { node.textContent = text; } } });
  const node = { textContent: "" }, from = { x: 1, y: 2, z: 3 };
  for (const damage of [0, 3]) for (const weakPoint of [false, true]) for (const head of [false, true])
    for (const armorless of [false, true]) for (const origin of [null, from]) {
      log.length = 0;
      const e = { damage, weakPoint, head, pellets: 4, tone: "burn", from: origin, armorless };
      combat.damage.resolve({ ...e, target: combat.player }, { pellets: 4, tone: "burn" });
      drain(combat);
      assert.deepEqual(log, [
        ...(damage > 0 && origin ? [["hitFrom", origin]] : []),
        ...(damage > 0 && !armorless ? [["playAction", head ? "hitHead" : "hitBody", 0.35]] : []),
        ...(damage > 0 ? [["hurt", damage, weakPoint, 4, "burn", origin]] : []),
      ]);
  }
  log.length = 0;
  const target = { get position() { return this.motion.position; }, id: "enemy" }, point = { x: 0, y: 0, z: 0 }, options = { marker: false, aimRadius: 9,
    aimRoll: 0.5, killed: true, tone: "burn", sound: "punch" };
  combat.ai = { enemies: [target] };
  p.enemyHit(target.id, { damage: 3, weakPoint: true, pellets: 4, point, ...options });
  assert.deepEqual(log, [["hit", target, 3, true, 4, point, options]]);
  for (const downed of [false, true]) for (const killCue of [false, true]) {
    log.length = 0;
    combat.damage.confirm(downed, killCue);
    drain(combat);
    assert.equal(combat.hitTime, 0.3);
    assert.equal(node.textContent, downed ? "제압" : "명중");
    assert.deepEqual(log, killCue ? [["kill", { marker: false }]] : []);
  }
}
function shot(f, id, damage = 8) {
  return { id, shooter: f.combat.player, sourceId: "player", origin: new Vector3(),
    weakPointAimed: false, damageFactor: 1, rules: { damage, range: 100,
      penetration: null, projectileSpeed: 100, pellets: 3 },
    feedbackHits: new Map(), killCuePlayed: false, aimRadius: 9, aimRoll: 0.5 };
}
function impact(f, s) {
  f.combat.shotResolution.applyImpact(s, { target: f.enemy, point: new Vector3(1, 0, 0),
    direction: new Vector3(1, 0, 0), travelledDistance: 0 });
}
// Real applyImpact builds both feedbackHits and deathCredits; no injected aggregates.
{
  const f = fixture(true), s = shot(f, 1);
  for (let i = 0; i < 3; i++) impact(f, s);
  assert.equal(s.feedbackHits.get(f.enemy.id).pellets, 3);
  assert.equal(f.combat.shotResolution.deathCredits.get(f.enemy), 1);
  f.combat.shotResolution.commitContacts([s]);
  drain(f.combat);
  assert.equal(entries(f.log, "creditKill").length, 1);
  const hits = entries(f.log, "enemyHit");
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0][2], { damage: 20, weakPoint: false, pellets: 3,
    point: { x: 1, y: 0, z: 0 }, marker: true, aimRadius: 9, aimRoll: 0.5,
    killed: true, tone: null, sound: undefined });
  assert.deepEqual(entries(f.log, "confirm").map(e => e[1]), [{ downed: true, killCue: true }]);
  assert.equal(s.feedbackHits.size, 0);
  assert.equal(f.combat.shotResolution.deathCredits.size, 0);
}
// Nonlethal sibling resolves first, but only the lethal shot owns the kill.
{
  const f = fixture(true), a = shot(f, 1, 8), b = shot(f, 2, 12);
  impact(f, a); impact(f, b);
  assert.equal(f.combat.shotResolution.deathCredits.get(f.enemy), b.id);
  f.combat.shotResolution.commitContacts([a, b]);
  drain(f.combat);
  assert.equal(entries(f.log, "creditKill").length, 1);
  assert.deepEqual(entries(f.log, "enemyHit").map(e => e[2].killed), [false, true]);
  assert.deepEqual(entries(f.log, "confirm").map(e => e[1]),
    [{ downed: false, killCue: false }, { downed: true, killCue: true }]);
  f.log.length = 0;
  const c = shot(f, 3);
  impact(f, c);
  assert.equal(f.combat.shotResolution.deathCredits.size, 0);
  f.combat.shotResolution.commitContacts([c]);
  drain(f.combat);
  assert.equal(entries(f.log, "creditKill").length, 0);
  assert.equal(entries(f.log, "enemyHit")[0][2].killed, false);
  assert.deepEqual(entries(f.log, "confirm")[0][1], { downed: false, killCue: false });
}
// Weak point credit goes only to the enemy whose weak point was aimed at: a
// shot aimed at one that strays into another enemy is a body hit there. The
// helmet's armour takes it only where that weak point is the head.
for (const [aimed, part, weakPoint, head] of [["other", "head", false, false], [null, "head", true, true], [null, null, true, false]]) {
  const f = fixture(true), s = { ...shot(f, 1), policy: { weakPointMultiplier: 1.65 }, weakPointAimed: true, weakTargets: new Map([[aimed ?? f.enemy.id, part]]) },
    hit = { target: f.enemy, point: new Vector3(1, 0, 0), direction: new Vector3(1, 0, 0), travelledDistance: 0 };
  f.combat.shotResolution.applyImpact(s, hit);
  assert.equal(hit.weakPoint, weakPoint);
  assert.equal(hit.raw, weakPoint ? 8 * 1.65 : 8);
  assert.equal(entries(f.log, "takeDamage")[0][2], head);
}
console.log("damage-pipeline ok: rule-only, ordered presentation, player conditions, duplicate deaths, applyImpact multi-hit, weak point credit per aimed enemy");
