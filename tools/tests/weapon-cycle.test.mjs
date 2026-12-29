import assert from "node:assert/strict";
import { WeaponCycle } from "../../dist/js/rules/simulation/weapon-cycle.js";
import { createWeaponInstance, DRY_SHAKE } from "../../dist/js/rules/simulation/weapon-rules.js";

// Test-only rules: the cycle's behaviour is checked against these, never a
// real gun's numbers, so adding or retuning guns leaves this file alone.
const MAG = { trigger: "semi", capacity: 13, cycle: 1 / 4.9, reload: 1.1, perShell: false };
const TUBE = { trigger: "semi", capacity: 5, cycle: 0.3, reload: 0.5, perShell: true };

function fixture(kind = "pistol", options = {}, rules = kind === "pistol" ? MAG : null) {
  const instance = createWeaponInstance(kind, 40), events = [];
  let draws = 0, cycle;
  cycle = new WeaponCycle(instance, {
    ...options,
    random: () => { draws++; events.push("random"); return 0.25; },
    onSound: event => events.push(event),
    onCancelReload: () => {
      assert.equal(cycle.reloading, false);
      assert.equal(cycle.reloadAmmoKind, null);
      assert.equal(cycle.reloadRemaining, 0);
      events.push("cancel");
    },
  });
  if (rules) { Object.assign(cycle.rules, rules); instance.rounds = rules.capacity; }
  return { instance, cycle, events, draws: () => draws };
}
// The shell-at-a-time reload path, on a five-shell tube.
const perShellFixture = () => fixture("shotgun", {}, TUBE);

// Map handling keeps the gain between rounds and allows a faster tactical reload.
{
  const { instance, cycle } = fixture("pistol", { weaponRules: { guns: {
    pistol: { tacticalReload: .4, scatter: { base: 0, max: 5, grow: 1 } },
  } } });
  cycle.resetHandling();
  for (let i = 0; i < 5; i++) {
    assert.equal(cycle.fire(), true);
    cycle.shotHandling(cycle.rules);
    cycle.updateHandling(cycle.rules.cycle, false);
    cycle.tick(cycle.rules.cycle);
  }
  assert.equal(cycle.handling.scatterDegrees, 5);
  cycle.updateHandling(cycle.rules.cycle * 3, false);
  assert.ok(cycle.handling.scatterDegrees < 5);
  assert.equal(cycle.reload(), true);
  assert.equal(cycle.reloadDuration, .4);
  assert.equal(cycle.reloadTo, MAG.capacity + 1);
  cycle.tick(.4);
  assert.equal(instance.rounds, MAG.capacity + 1);
}

// Frame overshoot retains 4.9 shots/s rather than rounding up to thirteen frames.
{
  const { instance, cycle, events, draws } = fixture();
  assert.equal(instance.rounds, 13);
  const fired = [];
  for (let frame = 0; frame < 60; frame++) {
    cycle.tick(1 / 60);
    if (cycle.fire()) fired.push(frame);
  }
  // Carried cooldown keeps 12-frame gaps (12.24 frames a shot) inside a second.
  assert.deepEqual(fired, [0, 12, 24, 36, 48]);
  const shots = fired.length;
  assert.equal(instance.rounds, 8);
  assert.equal(draws(), shots);
  assert.deepEqual(events, Array.from({ length: shots }, () => ["random", "shot"]).flat());
  assert.equal(cycle.shake.x, Math.cos(Math.PI / 2));
  assert.equal(cycle.shake.y, Math.sin(Math.PI / 2));
}
// Empty with nothing to load: clicks are edge-triggered; shake repeats at its
// own interval.
{
  const { instance, cycle, events, draws } = fixture();
  Object.assign(instance, { rounds: 0, reserve: 0 });
  cycle.triggerPressed = true;
  assert.equal(cycle.fire(), false);
  assert.equal(cycle.triggerPressed, false);
  assert.equal(cycle.dryAge, 0);
  cycle.tick(0.2);
  cycle.fire();
  assert.equal(cycle.dryAge, 0.2);
  cycle.tick(DRY_SHAKE.every - 0.2);
  cycle.fire();
  assert.equal(cycle.dryAge, 0);
  cycle.triggerPressed = true;
  cycle.fire();
  assert.deepEqual(events, ["empty", "empty"]);
  assert.equal(draws(), 0);
}
// Chambered, empty and supply-limited magazine reloads; blocked shots draw nothing.
for (const [rounds, reserve, target, result] of [[1, 40, 14, 14], [0, 40, 13, 13], [1, 2, 14, 3]]) {
  const { instance, cycle, events, draws } = fixture();
  Object.assign(instance, { rounds, reserve });
  assert.equal(cycle.reloadTarget(), target);
  assert.equal(cycle.reload(), true);
  assert.equal(cycle.reload(), false);
  assert.equal(cycle.fire(), false);
  assert.equal(draws(), 0);
  assert.equal(cycle.reloadProgress().remaining, MAG.reload);
  assert.equal(cycle.tick(cycle.reloadDuration), true);
  assert.equal(instance.rounds, result);
  assert.equal(instance.reserve, reserve - (result - rounds));
  assert.deepEqual(events, ["reload-start", "reload-seat", "cancel"]);
  assert.equal(cycle.reloading, false);
}
// Every per-shell seat, the first included, takes the authored reload seconds.
{
  const { instance, cycle, events } = perShellFixture();
  Object.assign(instance, { rounds: 0, reserve: 3 });
  cycle.reload();
  assert.equal(cycle.reloadDuration, TUBE.reload);
  assert.equal(cycle.reloadProgress().remaining, 3 * TUBE.reload);
  const shell = TUBE.reload;
  cycle.tick(shell * 0.6);
  assert.equal(instance.rounds, 0);
  cycle.tick(shell * 0.6);
  assert.equal(instance.rounds, 1);
  assert.equal(cycle.reloadDuration, TUBE.reload);
  cycle.tick(shell);
  assert.equal(instance.rounds, 2);
  cycle.tick(shell);
  assert.equal(instance.rounds, 3);
  assert.equal(instance.reserve, 0);
  assert.deepEqual(events, ["reload-start", "reload-seat", "reload-seat", "reload-seat", "cancel"]);
}
// Cancel path 1: a pull during a per-shell reload fires nothing mid-shell; the
// A held or buffered trigger (no new press) does not stop a shell reload; a
// new press drops the shell going in and fires what is loaded.
{
  const { instance, cycle } = perShellFixture();
  Object.assign(instance, { rounds: 1, reserve: 5 });
  cycle.reload();
  cycle.triggerPressed = false;
  assert.equal(cycle.fire(), false);
  cycle.tick(TUBE.reload + 0.01);
  assert.equal(cycle.reloading, true);
}
{
  const { instance, cycle, events } = perShellFixture();
  Object.assign(instance, { rounds: 1, reserve: 5 });
  cycle.reload();
  cycle.tick(TUBE.reload / 2);
  cycle.triggerPressed = true;
  assert.equal(cycle.fire(), true);
  assert.equal(instance.rounds, 0);
  assert.equal(cycle.reloading, false);
  assert.deepEqual(events, ["reload-start", "cancel", "random", "shot"]);
}
{
  // Nothing loaded: the pull leaves the reload running.
  const { instance, cycle } = perShellFixture();
  Object.assign(instance, { rounds: 0, reserve: 5 });
  cycle.reload();
  cycle.triggerPressed = true;
  assert.equal(cycle.fire(), false);
  assert.equal(cycle.reloading, true);
}
// Cancel path 2: ammo switch exits before kick decay; clocks still age.
{
  const { instance, cycle, events } = fixture();
  instance.rounds = 1;
  cycle.reload();
  cycle.kick = 1;
  instance.ammoKind = "ammo9AP";
  assert.equal(cycle.tick(0.2), false);
  assert.equal(cycle.kick, 1);
  assert.equal(cycle.shotAge, 10.2);
  assert.equal(cycle.dryAge, 10.2);
  assert.deepEqual(events, ["reload-start", "cancel"]);
}
// Cancel path 3: completion seats ammo and emits its sound before cancellation.
{
  const { instance, cycle, events } = fixture();
  instance.rounds = 1;
  cycle.reloadScale = 1.25;
  cycle.reload();
  assert.equal(cycle.reloadDuration, MAG.reload * 1.25);
  cycle.kick = 1;
  assert.equal(cycle.tick(cycle.reloadDuration), true);
  assert.equal(cycle.kick, Math.exp(-cycle.reloadDuration * 13));
  assert.deepEqual(events, ["reload-start", "reload-seat", "cancel"]);
}
for (const actorMode of ["player", "npc"]) {
  for (const free of [false, true]) {
    const { instance, cycle, draws } = fixture("pistol", { actorMode, free: () => free });
    cycle.fire();
    assert.equal(instance.rounds, 12);
    assert.equal(draws(), 1);
    assert.equal(cycle.fire(), false); // cooldown
    assert.equal(draws(), 1);
    // Practice reloads without spending the reserve.
    const reserve = instance.reserve;
    cycle.reload();
    cycle.tick(cycle.reloadDuration);
    assert.equal(instance.rounds, 14);
    assert.equal(instance.reserve, free ? reserve : reserve - 2);
  }
}
{
  const { instance, cycle } = perShellFixture();
  cycle.fire();
  instance.rounds = 1;
  cycle.reloadScale = 1.25;
  cycle.reload();
  assert.equal(cycle.reloadDuration, TUBE.reload * 1.25);
  cycle.tick(cycle.reloadDuration);
  assert.equal(cycle.reloadDuration, TUBE.reload);
}
// A gun's last round out leaves it empty: a click, then the next pull reloads.
{
  const { instance, cycle, events } = fixture();
  Object.assign(instance, { rounds: 1, reserve: 5 });
  assert.equal(cycle.fire(), true);
  cycle.tick(0.01);
  assert.equal(cycle.reloading, false);
  assert.equal(cycle.dry, true);
  // The hammer falls on empty once the shot's cycle ends.
  cycle.tick(cycle.rules.cycle);
  assert.equal(events.at(-1), "empty");
  assert.equal(cycle.dryAge, 0);
  cycle.triggerPressed = true;
  assert.equal(cycle.fire(), false);
  assert.equal(cycle.reloading, true);
  assert.equal(events.at(-1), "reload-start");
}
// The slingshot's last stone out starts the reload at once (autoReload).
{
  const { instance, cycle } = fixture("slingshot");
  instance.reserve = 5;
  assert.equal(cycle.fire(), true);
  assert.equal(instance.rounds, 0);
  cycle.tick(0.01);
  assert.equal(cycle.reloading, true);
  cycle.tick(cycle.reloadDuration);
  assert.equal(instance.rounds, 1);
}
// Handling and rule caches remain mechanical and restore without a model.
{
  const { instance, cycle } = fixture();
  cycle.resetHandling();
  cycle.updateHandling(0.1, true);
  cycle.shotHandling(cycle.rules);
  const saved = cycle.snapshotHandling();
  cycle.resetHandling();
  assert.equal(cycle.restoreHandling(saved), true);
  assert.deepEqual(cycle.snapshotHandling(), saved);
  const oldRules = cycle.rules;
  instance.ammoKind = "ammo9AP";
  assert.notEqual(cycle.rules, oldRules);
  assert.equal(cycle.syncHandling().ammoKind, "ammo9AP");
}
console.log("weapon-cycle ok");
