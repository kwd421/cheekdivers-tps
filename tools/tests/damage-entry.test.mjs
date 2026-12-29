// One damage entry (E6d). Two parts:
// 1. Static: calls that change character health from an attack appear only in
//    the listed files, with fixed counts. Regex over comment-stripped source,
//    not a parser: aliases, dynamic property access, code in strings and direct
//    health writes (health -= ...) are not seen. This is a guard, not proof.
// 2. Runtime: a real ShotResolution applies each pellet once, commits without
//    further damage, and credits a kill once; deal() applies once.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Vector3 } from "three";

const root = process.env.REEDLINE_JS || "../../dist/js";
const base = fileURLToPath(new URL(root + "/", import.meta.url));
const member = name => new RegExp(`(?:\\.|\\?\\.)\\s*${name}\\s*(?:\\?\\.)?\\s*\\(`, "g");
const CALLS = {
  // damage.js: the hit, and the rest of a body whose own-health part ran out (part-health.js).
  takeDamage: { pattern: member("takeDamage"), allowed: { "rules/combat/damage.js": 2, "tools/dev/dev-api.js": 1 } },
  "vitals.hurt": { pattern: /\bvitals\s*(?:\.|\?\.)\s*hurt\s*(?:\?\.)?\s*\(/g, allowed: { "rules/ai/enemy-state.js": 1, "rules/combat/damage.js": 1, "tools/dev/dev-api.js": 1 } },
  resolvePlayerHit: { pattern: /(?<![\w$.]|function\s+)resolvePlayerHit\s*(?:\?\.)?\s*\(/g, allowed: { "rules/combat/vitals.js": 1 } },
  resolveEnemyHit: { pattern: /(?<![\w$.]|function\s+)resolveEnemyHit\s*(?:\?\.)?\s*\(/g, allowed: { "rules/combat/vitals.js": 1 } },
  // enemy-fire.js: a wounded enemy bleeding out on its constitution (no attack, enemy-constitution.js).
  finishEnemyDeath: { pattern: member("finishEnemyDeath"), allowed: { "rules/combat/damage.js": 1, "rules/combat/shot-resolution.js": 1,
    "rules/combat/enemy-fire.js": 1, "tools/dev/dev-api.js": 1 } },
};
const strip = source => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, "");
const count = (source, pattern) => (strip(source).match(pattern) || []).length;
// { relative path: source } -> { call: { relative path: count } }
function scan(sources) {
  const found = Object.fromEntries(Object.keys(CALLS).map(name => [name, {}]));
  for (const [relative, source] of Object.entries(sources))
    for (const [name, { pattern }] of Object.entries(CALLS)) {
      const n = count(source, pattern);
      if (n) found[name][relative] = n;
    }
  return found;
}

// Fixtures: what the patterns must and must not count.
assert.equal(count("a.takeDamage(1); b?.takeDamage?.(2); c\n  .takeDamage (3)", CALLS.takeDamage.pattern), 3);
assert.equal(count("takeDamage(raw, head) { }\n// x.takeDamage(1)\n/* y.takeDamage(2) */", CALLS.takeDamage.pattern), 0);
assert.equal(count("combat.vitals.hurt(1); vitals?.hurt(2); feedback.hurt(3)", CALLS["vitals.hurt"].pattern), 2);
assert.equal(count("export function resolveEnemyHit(state, hit) {}\nimport { resolveEnemyHit } from 'x';", CALLS.resolveEnemyHit.pattern), 0);
assert.equal(count("const r = resolveEnemyHit({ health }, hit); x.resolveEnemyHit(1); resolveEnemyHit?.(2)", CALLS.resolveEnemyHit.pattern), 2);
assert.equal(count("resolvePlayerHit?.(state, hit)", CALLS.resolvePlayerHit.pattern), 1);
assert.equal(count("finishEnemyDeath(target) {\n  return this.finishEnemyDeath(t) || s.finishEnemyDeath(u); }", CALLS.finishEnemyDeath.pattern), 2);

// Fixtures: an allowed call passes, the same call in another file fails.
assert.deepEqual(scan({ "rules/combat/vitals.js": "resolveEnemyHit(s, h);" }).resolveEnemyHit, CALLS.resolveEnemyHit.allowed);
assert.notDeepEqual(scan({ "rules/combat/vitals.js": "resolveEnemyHit(s, h);", "ai/new.js": "resolveEnemyHit?.(s, h);" }).resolveEnemyHit,
  CALLS.resolveEnemyHit.allowed);

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== "lib") walk(full); }
    else if (entry.name.endsWith(".js")) files.push(full);
  }
})(base);
const found = scan(Object.fromEntries(files.map(file =>
  [path.relative(base, file).split(path.sep).join("/"), fs.readFileSync(file, "utf8")])));
for (const [name, { allowed }] of Object.entries(CALLS))
  assert.deepEqual(found[name], allowed, `${name} calls changed: review the damage entry (engine-migration-status.md §22)`);

// Runtime: one application per contact, none at commit, one kill credit.
const load = file => import(new URL(`${root}/${file}`, import.meta.url));
const { DamagePipeline } = await load("rules/combat/damage.js");
const { ShotResolution } = await load("rules/combat/shot-resolution.js");
function fixture() {
  const log = [], record = name => (...args) => log.push(name);
  const player = { get position() { return this.root.position; }, root: { position: new Vector3() } };
  const enemy = {
    get position() { return this.root.position; },
    id: "enemy", health: 20, alive: true, profile: {},
    motion: { transform: { rotation: { x: 0, y: 0, z: 0 } } },
    root: { position: new Vector3(), rotation: {} }, navigator: { stop() {} },
    place(x, y, z) { Object.assign(this.root.position, { x, y, z }); },
    signalAnimation() {},
    takeDamage(raw) { log.push("takeDamage"); const d = Math.min(this.health, raw); this.health -= d; return d; },
    recordSourceHurt(e) { return e; }, receiveHit() {},
  };
  const combat = {
    view: { hideName(target) { if (target.nameLabel) target.nameLabel.visible = false; }, enemyDeath(target, pose) { target.root.rotation.z = pose.roll; } },
    player, vitals: { hurt(raw) { log.push("hurt"); return raw; } },
    ai: { enemies: [enemy], sounds: { time: 0 }, sight: {}, world: { floorAt: () => ({ y: 0 }) }, notifyDamage() {} },
    creditKill: record("creditKill"), shield: { absorb: () => false },
  };
  combat.damage = new DamagePipeline(combat, null);
  combat.shotResolution = new ShotResolution(combat);
  return { combat, enemy, log };
}
{
  const f = fixture(), r = f.combat.shotResolution;
  const s = { id: 1, shooter: f.combat.player, sourceId: "player", origin: new Vector3(), weakPointAimed: false,
    damageFactor: 1, rules: { damage: 8, range: 100, penetration: null, projectileSpeed: 100, pellets: 3 },
    feedbackHits: new Map(), killCuePlayed: false, aimRadius: 9, aimRoll: 0 };
  for (let i = 0; i < 3; i++)
    r.applyImpact(s, { target: f.enemy, point: new Vector3(), direction: new Vector3(1, 0, 0), travelledDistance: 0 });
  assert.equal(f.log.filter(e => e === "takeDamage").length, 3);
  const health = f.enemy.health, applied = f.log.filter(e => e === "takeDamage" || e === "hurt").length;
  r.commitContacts([s]);
  assert.equal(f.log.filter(e => e === "takeDamage" || e === "hurt").length, applied);
  assert.equal(f.enemy.health, health);
  assert.equal(f.log.filter(e => e === "creditKill").length, 1, "one kill credit over the whole shot");
}
{
  const f = fixture();
  f.combat.damage.deal({ target: f.enemy, raw: 5, source: f.combat.player, sourceId: "player" });
  assert.equal(f.log.filter(e => e === "takeDamage").length, 1);
}
console.log("damage-entry ok: fixed call sites, one application per contact, none at commit");
