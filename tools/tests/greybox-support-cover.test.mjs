import { loadoutWith } from "./lib/field-raid.mjs";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import assert from "node:assert/strict";
import test from "node:test";
import { Group, Scene } from "three";
import { CALLS, EXTRACTION_CODE } from "../../dist/js/content/calls.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { requiredRoutes } from "../../dist/js/content/maps/mapgen/field-checks.js";
import { fieldFromDocument, walkGrid } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { WorldLook } from "../../dist/js/engine/core/world-look.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { GameSession } from "../../dist/js/rules/inventory/session.js";
import { COVER_HP } from "../../dist/js/rules/combat/cover.js";
import { mountGreybox } from "../../dist/js/view/world/greybox.js";

test("the yellow route follows open cells and switching world looks preserves the map", () => {
  const doc = hd2FieldDocument(77), field = fieldFromDocument(doc);
  const xz = p => [p.x, p.z], targets = field.of("landmark").filter(p => p.type === "objective");
  const grid = walkGrid(field);
  const paths = requiredRoutes(grid, xz(doc.spawn), xz(targets[0]), field.of("exit").map(xz));
  assert.equal(paths.length, 1 + field.of("exit").length);
  for (const [i, path] of paths.entries()) {
    assert.ok(path.length > 1);
    assert.deepEqual(i ? path[0] : path.at(-1), paths[0].at(-1));
    for (const [j, [x, z]] of path.entries()) {
      assert.equal(grid.open[grid.cell(x, z)], 1);
      if (j) assert.equal(Math.abs(path[j - 1][0] - x) + Math.abs(path[j - 1][1] - z), 1);
    }
  }
  const scene = new Scene(), art = new Group(), alternate = new Group(), door = new Group();
  scene.add(art); art.add(door); door.visible = false;
  const look = new WorldLook(scene, art, alternate, { update() {} });
  look.begin();
  assert.equal(art.visible, false);
  assert.equal(alternate.visible, true);
  look.end();
  assert.equal(art.visible, true);
  assert.equal(alternate.visible, false);
  assert.equal(door.visible, false);
  look.dispose();
  assert.equal(alternate.parent, null);
  // A generated field opens in its real look (user 2026-12-17); the greybox keeps the same walk grid.
  assert.equal(field.settings.greybox, false);
  field.settings.greybox = true;
  const artGrid = walkGrid(field);
  for (const key of ["open", "tall", "low"]) assert.deepEqual(artGrid[key], grid[key]);
});

test("the frozen greybox stand and merged head follow the same pooled mortar", () => {
  const scene = new Scene(), root = new Group();
  scene.add(root);
  const render = { scene, size: 40, applyWorldLook() {} };
  const map = { root, width: 24, depth: 24, height: () => 0, greybox: true };
  const mortar = { x: 0, z: 0, minY: 0, maxY: 1.4, w: 1.25, d: 1.25,
    disabled: true, deployCall: "carrotMortar", deployLook: "carrotMortar", aimYaw: 0, kind: "furniture" };
  const world = { dynamic: [mortar], records: [], doors: [], surfaces: [], floorHeightAt: map.height };
  mountGreybox(render, map, world);
  const look = render.worldLook;
  let model;
  look.alternate.traverse(object => { if (object.aimPivot) model = object; });
  assert.equal(model.visible, false);
  assert.equal(model.aimPivot.children.length, 2, "one fill and one set of edges rotate together");
  Object.assign(mortar, { x: 3, z: 7, disabled: false, aimYaw: Math.PI / 2 });
  look.begin();
  assert.equal(model.visible, true);
  assert.deepEqual(model.matrixWorld.elements.slice(12, 15), [3, 0, 7]);
  assert.equal(model.aimPivot.matrixWorld.elements[8], 1);
  look.end();
  mortar.disabled = true;
  look.begin();
  assert.equal(model.visible, false);
  look.end();
  look.dispose();
});

test("the sandbag beacon deploys existing 200 HP cover and uses the 60 s timer when limited", async t => {
  const call = CALLS.sandbag, codes = [...Object.values(CALLS).filter(row => row !== call && !row.automatic).map(row => row.code), EXTRACTION_CODE];
  assert.ok(codes.every(code => !code.join().startsWith(call.code.join()) && !call.code.join().startsWith(code.join())));
  const map = { id: "fixture", width: 80, depth: 80, height: () => 0, spawn: { x: 0, z: 0 },
    supportCalls: ["sandbag"], unlimitedSupport: false };
  const world = new WorldQueryRules(map), session = new GameSession({ ephemeral: true });
  assert.equal(session.startRaid(map.id), "");
  const sim = createSimulation({ map, world, session });
  t.after(() => sim.dispose());
  await sim.ready;
  const { combat, commands: [input] } = sim, support = combat.supportCalls;
  const slots = world.dynamic.slice(), dt = 1 / 60;
  assert.equal(slots.length, call.cover.capacity);
  assert.ok(slots.every(r => r.disabled && r.hp === COVER_HP));
  input.callHeld = true;
  input.callKeys.push(...call.code);
  sim.step(dt);
  assert.equal(combat.grenades.held, "sandbag");
  input.callHeld = false;
  input.active = input.pointer.inside = true;
  input.aim = { x: 0, y: 0, z: 8, hit: true };
  input.aimBeam = { perspective: false, origin: { x: 0, y: 30, z: 8 }, direction: { x: 0, y: -1, z: 0 },
    dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: 0, z: .02 } };
  input.buttons.add(2);
  input.clicks.push({ button: 0 });
  assert.ok(sim.step(dt).events.some(e => e.type === "grenade.create" && e.values.b === "sandbag"));
  input.buttons.clear();
  let landing;
  for (let i = 0; i < 420 && !landing; i++) {
    const { events } = sim.step(dt);
    if (events.some(e => e.type === "cover.place")) landing = events.find(e => e.type === "grenade.capture").values.b;
  }
  assert.ok(landing);
  const wall = slots[0];
  assert.deepEqual([wall.x, wall.z, wall.hp, wall.disabled], [landing.x, landing.z, 200, false]);
  assert.equal(world.canStand(wall.x, wall.z, .46), false);
  assert.equal(combat.cover.enemyShotBlock({ x: wall.x, z: wall.z - 6 },
    { x: wall.x, y: 2, z: wall.z - 6 }, { x: wall.x, y: 2, z: wall.z + 2 }).record, wall);
  assert.equal(combat.cover.damage(wall, 199), false);
  assert.equal(combat.cover.damage(wall, 1), true);
  assert.equal(world.canStand(wall.x, wall.z, .46), true);
  assert.ok(support.cooldowns.get("sandbag") >= 60 - dt);
  support.update(59);
  assert.equal(support.ready("sandbag"), false);
  support.update(1);
  assert.equal(support.ready("sandbag"), true);

  sim.map.unlimitedSupport = true;
  for (let i = 0; i <= slots.length; i++) assert.equal(support.cast("sandbag", { x: i, z: 10 }), 0);
  assert.deepEqual(world.dynamic, slots);
  assert.equal(wall.x, slots.length);
  assert.equal(wall.hp, COVER_HP);
  assert.equal(support.ready("sandbag"), true);
});
