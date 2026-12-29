import assert from "node:assert/strict";
import { test } from "node:test";
import { ARCHETYPES } from "../../dist/js/content/ai/archetypes.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { Enemy } from "../../dist/js/rules/ai/enemy.js";
import { SourceNotice, registerSourceReceiver } from "../../dist/js/rules/ai/source-notice.js";
import { ThreatResponse } from "../../dist/js/rules/ai/threat-response.js";
import { AiFireWindow } from "../../dist/js/rules/combat/ai-fire-window.js";
import { EnemyFire } from "../../dist/js/rules/combat/enemy-fire.js";

test("built-in enemy sight data", () => {
  for (const [role, profile] of Object.entries(ARCHETYPES)) {
    assert.equal(profile.fov, 60, role);
    assert.equal(profile.vision, 12, role);
    assert.equal(profile.combatVision ?? profile.vision, 16, role);
  }
});

function encounter() {
  const enemy = new Enemy({ role: "marksman" }, {});
  Object.assign(enemy, {
    clock: 0, state: "patrol", lastSeenTime: -100, visualSamples: {},
    navigator: { stop() {} }, threat: new ThreatResponse(enemy),
  });
  const player = { position: new Vec3() };
  const sight = { exposure: () => 1 };
  const sounds = { time: 0, nextId: 1, emit() {}, heard() {} };
  const observe = (x, z) => {
    player.position.set(x, 0, z);
    enemy.observe(player, sight, sounds, 0);
    return enemy.canSee;
  };
  return { enemy, player, sight, sounds, observe };
}

test("contact and a sourced hit both grant 16 m sight within the same cone", () => {
  const { enemy, observe } = encounter();
  assert.equal(observe(0, 12.01), false);
  assert.equal(observe(6, 8), false);
  assert.equal(observe(0, 12), true);
  assert.equal(enemy.state, "combat");
  assert.equal(observe(0, 16), true);
  assert.equal(observe(0, 16.01), false);
  assert.equal(observe(8, 10), false);

  const hit = encounter();
  hit.player.position.set(0, 0, 17);
  registerSourceReceiver(hit.player, "player");
  hit.enemy.sourceNotice = new SourceNotice(hit.enemy);
  const hurt = hit.enemy.recordSourceHurt({
    finalDamage: 5, source: hit.player, time: 0, normal: { x: 0, y: 0, z: 1 },
  });
  hit.enemy.receiveHit(hurt, hit.sight, hit.sounds, 5);
  assert.equal(hit.enemy.state, "combat");
  assert.equal(hit.observe(0, 17), false);
  assert.equal(hit.observe(0, 15), true);
});

test("a firing window stops on range, angle or occlusion loss between observations", () => {
  for (const loss of ["range", "angle", "occlusion"]) {
    const { enemy, player, sight, observe } = encounter();
    assert.equal(observe(0, 10), true);
    assert.equal(observe(0, 15), true);
    enemy.attackIntent = { type: "ranged" };
    let shots = 0;
    const instance = { rounds: 30, reserve: 30 };
    const runtime = {
      instance, rules: { range: 42, trigger: "auto" },
      update() {}, updateHandling() {}, fire() { shots++; return true; },
    };
    const weapon = enemy.character.weapon = { instance, runtime };
    const record = {
      enemy, runtime, weapons: [weapon], barrelIndex: 0, cooldown: 0, abilities: [],
      selection: { current: new Vec3(), aim: new Vec3() }, target: new Vec3(),
      fireWindow: AiFireWindow.forEnemy(enemy, false),
    };
    const fire = Object.assign(Object.create(EnemyFire.prototype), {
      combat: { player, ai: { sight, enemies: [] } }, records: [record], vitals: {},
    });
    fire.update(record.fireWindow.delay);
    assert.equal(shots, 1, loss);
    assert.equal(record.fireWindow.phase, "fire", loss);

    if (loss === "range") player.position.z = 16.01;
    if (loss === "angle") player.position.x = 10, player.position.z = 10;
    if (loss === "occlusion") sight.exposure = () => 0;
    assert.equal(enemy.canSee, true, "the previous observation is still cached");
    fire.update(1 / 60);
    assert.equal(shots, 1, loss);
    assert.equal(record.fireWindow.phase, "interval", loss);
    assert.equal(enemy.attackIntent, null, loss);
  }
});
