// TPS support calls in the running field, using each simulation owner.
// For gunshots, retreat, cover and worker hits see scenarios and smoke-worker.
import assert from "node:assert/strict";
import { openGame } from "./harness.mjs";

async function replay() {
  const raid = window.__reedlineRaid, { ai, combat, query, input, player, worker } = raid;
  const { CALLS } = await import("/js/content/calls.js");
  const { configureWorkerScenario } = await import("/js/tools/dev/worker-scenario.js");
  const require = (value, detail) => { if (!value) throw new Error(detail); return value; };
  const frame = () => new Promise(requestAnimationFrame);
  async function wait(test, label, timeout = 15000) {
    const end = performance.now() + timeout;
    while (!test()) {
      if (performance.now() > end) throw new Error(label);
      await frame();
    }
  }
  const setup = async (at, enemies = 0) => {
    const options = { at, enemies, smoke: true };
    if (worker) await worker.configure(options);
    else raid.context.run(() => configureWorkerScenario({ ai, query, snapshot: raid.snapshot, playerStates: [raid] }, options));
    await frame();
  };
  const event = (type, code, ctrlKey = true) => document.body.dispatchEvent(new KeyboardEvent(type,
    { code, ctrlKey, bubbles: true, cancelable: true }));
  const observe = { pods: 0, mounted: false, aiming: false, shell: false, radius: 0 };
  const slots = combat.supportCalls.view.deliveries.slots.filter(o => !o.group.visible && o.call.restock);
  require(slots.length && slots.every(slot => slot.packs.length === 2), "Resupply pool not warmed");
  const view = combat.grenades.view, original = view.explode;
  view.explode = function (center, floor, blast) {
    if (blast?.innerDamage === 600 && blast?.radius === 6) observe.radius = blast.radius;
    return original.call(this, center, floor, blast);
  };

  async function call(id, yaw) {
    raid.aimFollowCamera.yaw = yaw;
    raid.aimFollowCamera.pitch = .57;
    input.active = true;
    event("keydown", "ControlLeft");
    const find = () => document.querySelector('.call-menu:not([hidden]) [data-kind="' + id + '"]:not([hidden])');
    await wait(() => find()?.offsetWidth, "No call row for " + id, 3500);
    const row = find();
    const directions = Array.from(row.querySelectorAll(".call-arrow:not([hidden])"), node => node.dataset.dir);
    require(directions.join() === CALLS[id].code.join() && row.textContent.includes(CALLS[id].label), "Incorrect support code or label for " + id);
    for (const dir of directions) {
      const code = "Arrow" + dir[0].toUpperCase() + dir.slice(1);
      event("keydown", code);
      event("keyup", code);
    }
    await frame(); await frame(); await frame();
    event("keyup", "ControlLeft", false);
    input.buttons.add(2);
    await frame(); await frame(); await frame();
    input.clicks.push({ button: 0 });
    await frame(); await frame();
    input.buttons.clear();
    await wait(() => !!document.querySelector('.call-cooldowns [data-kind="' + id + '"]:not([hidden])'),
      "No cooldown for " + id, 14000);
  }
  try {
    let lane;
    for (let x = -55; x <= 55 && !lane; x += 5)
      for (let z = -55; z <= 55 && !lane; z += 5) {
        const h = query.floorHeightAt(x, z);
        if (Array.from({ length: 31 }, (_, i) => i - 15).every(d =>
          query.canStand(x, z + d, .8) && Math.abs(query.floorHeightAt(x, z + d) - h) < .5)) lane = [x, z];
      }
    require(lane, "No clear support lane");
    await setup(lane);
    await call("resupply", Math.PI);
    const supplies = () => slots.find(slot => slot.group.visible && slot.packs.every(p => p.visible));
    await wait(supplies, "No supply packs");
    const delivered = supplies();
    observe.pods = delivered.packs.length;
    await setup(lane);
    await call("carrotMortar", 0);
    const turrets = [];
    raid.render.scene.traverse(o => {
      if (o.userData.deployLook === "carrotMortar" && o.aimPivot && o.elevationPivot) turrets.push(o);
    });
    require(turrets.length, "Mortar model not pooled");
    await wait(() => turrets.some(o => o.visible), "No mounted mortar");
    observe.mounted = true;
    await setup([lane[0], lane[1] + 7], 4);
    await wait(() => {
      const gun = turrets.find(o => o.visible);
      const angle = -gun?.elevationPivot.rotation.x * 180 / Math.PI;
      if (angle >= 35 && angle <= 89.01 && Number.isFinite(gun.aimPivot.rotation.y)) observe.aiming = true;
      for (const round of view.live.values()) {
        if (round.model?.getObjectByName("Mortar round")?.isMesh) observe.shell = true;
      }
      return observe.radius && observe.aiming && observe.shell;
    }, "No aimed mortar shot and impact", 24000);
    return observe;
  } catch (error) {
    throw new Error(error.message + " " + JSON.stringify({ observe, at: player.position }));
  } finally { view.explode = original; }
}

const game = await openGame({ width: 1104, height: 708 });
try {
  await game.setGraphics();
  for (const worker of [false, true]) {
    await game.openDeck({ flags: worker ? "simworker" : "mainthread" });
    await game.equipCalls(["carrotMortar"]);
    await game.deploy();
    assert.equal(await game.evaluate("Boolean(reedline.worker)"), worker);
    const result = await game.evaluate(`(${replay})()`);
    assert.deepEqual(game.errors, []);
    console.log(worker ? "worker" : "main", result);
  }
} finally { await game.close(); }
