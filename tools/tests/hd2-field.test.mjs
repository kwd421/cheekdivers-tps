import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { Worker as MapWorker } from "node:worker_threads";
import { fieldSnapshot } from "../porting/export-maps.mjs";
import { fieldAppearances, fieldRoster } from "../../dist/js/view/ai/spawn-model-pool.js";
import { gridHeight } from "../../dist/js/engine/world/height-grid.js";
import { hd2FieldDocument, hd2Map } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { zeroHeight } from "../../dist/js/content/maps/mapgen/hd2-field-parts.js";
import { N, CX, DPARAMS } from "../../dist/js/content/maps/mapgen/hd2/gen.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { readMapDocument } from "../../dist/js/rules/editor/map-document.js";
import { extractionDrop } from "../../dist/js/rules/ai/patrol-alarm.js";
import { createContext } from "../../dist/js/rules/simulation/context.js";
import { patrolRegion } from "../../dist/js/rules/ai/spawn-placement.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { fieldReachable } from "../../dist/js/content/maps/mapgen/field-checks.js";
import { Field, fieldFromDocument, walkGrid, distances } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { outdoorLayout } from "../../dist/js/rules/world/outdoor-document.js";
import { createFieldData } from "../../dist/js/content/maps/map-field-rules.js";
import { ARCHETYPES } from "../../dist/js/content/ai/archetypes.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { SITE_SQUADS, HEAVIES_FROM } from "../../dist/js/content/maps/mapgen/site-squads.js";
import { encounterRoutes, enemyWeaponKind, mapEnemyProfile } from "../../dist/js/rules/ai/archetypes.js";
import { fieldWater, fieldHeight, fieldDeepWater } from "../../dist/js/content/maps/map-field-rules.js";
const points = (entities) => entities.map(({ x, z }) => [x, z]);
const docs = new Map(), docFor = (seed) => docs.get(seed) ?? docs.set(seed, hd2FieldDocument(seed)).get(seed);

test("the generated map reads as a field document with its drop zone, extraction and sites", () => {
  for (const seed of [1, 2]) {
    const doc = docFor(seed), layout = outdoorLayout(doc);
    assert.equal(doc.width, 600, `seed ${seed}: the generator's 600 m world`);
    assert.equal(doc.terrain.heights.step, 1, `seed ${seed}: its 1 m ground`);
    assert.ok(doc.generator.routeOk, `seed ${seed}: the generator's own route check`);
    assert.equal(layout.exits.length, 1, `seed ${seed}: one extraction`);
    assert.equal(layout.landmarks.filter(l => l.kind === "objective").length, 1, `seed ${seed}: one objective`);
    assert.ok(layout.landmarks.some(l => l.siteKind === "fort"), `seed ${seed}: the fortress`);
    assert.equal(doc.patrolWaves.posts.length, layout.landmarks.length, `seed ${seed}: patrols start from the sites`);
    const { missionArea: { x, z, radius }, patrolWaves: { ground } } = doc;
    assert.ok(ground.every(p => Math.abs(Math.hypot(p[0] - x, p[1] - z) - radius) < .1), `seed ${seed}: patrols keep inside the mission circle`);
    const woods = layout.blocks.filter(b => b.kind === "woods");
    assert.ok(woods.length && woods.every(b => b.parts.length));
    assert.deepEqual(new Set(woods.flatMap(b => b.parts.map(part => part[4]))), new Set([0, 1]));
    const { step, values } = doc.terrain.moisture;
    assert.equal(values.length, (N / step + 1) ** 2);
    assert.ok(values.every(v => Number.isInteger(v) && v >= 0 && v <= 100));
    const byLook = look => doc.entities.filter(b => b.look === look);
    assert.ok(byLook("rampart").length);
    assert.deepEqual(byLook("beacon").map(b => b.height).sort((a,b) => a-b), [1.12, 1.12, 1.12, 3.25]);
    const [relay] = byLook("relay");
    assert.equal(byLook("relay").length, 1);
    assert.deepEqual(doc.mission.objective, { x: relay.x, z: relay.z + relay.d / 2 + 1.5 });
    const floor = patrolRegion(rulesOf(doc).patrolWaves);
    assert.ok(floor(doc.mission.objective) && floor(layout.exits[0]));
    assert.deepEqual(doc.mission, { requireTransmit: true, seconds: 8, transmit: true, objective: doc.mission.objective });
    assert.ok(byLook("stones").every(b => !b.formation || b.parts.every(row => !row[5])));
    assert.ok(Number.isFinite(doc.cameraYaw));
    assert.equal(doc.spawn.rotation, doc.cameraYaw + Math.PI);
    for (let i = 1; i <= 6; i++)
      assert.ok(floor({ x: doc.spawn.x - Math.sin(doc.cameraYaw) * i, z: doc.spawn.z - Math.cos(doc.cameraYaw) * i }));
  }
});

test("malformed ground, opening angle and packed patrol data are rejected on import", () => {
  const doc = docFor(1), waves = doc.patrolWaves;
  assert.throws(() => readMapDocument({ ...doc, mission: { requireTransmit: true } }), /임무/);
  assert.throws(() => readMapDocument({ ...doc, mission: { ...doc.mission, objective: { x: -2 } } }), /임무/);
  assert.throws(() => readMapDocument({ ...doc, cameraYaw: "0" }), /방향/);
  assert.throws(() => readMapDocument({ ...doc, terrain: { ...doc.terrain, moisture: { step: 6, values: [] } } }), /moisture/);
  const [shop] = doc.supplySites;
  for (const p of [null, { ...shop, kind: "truckDrop" }, { ...shop, x: 901 }, { ...shop, rotation: NaN }])
    assert.throws(() => readMapDocument({ ...doc, supplySites: [p] }), /보급/);
  const { sceneLook } = doc;
  assert.ok(sceneLook.light.rigHighlights > 0);
  for (const rigHighlights of [-.1, 1.01, "1", null]) {
    const light = { ...sceneLook.light, rigHighlights };
    assert.throws(() => readMapDocument({ ...doc, sceneLook: { ...sceneLook, light } }), /sceneLook/);
  }
  for (const delta of [{ sky: null }, { sky: { ...sceneLook.air.sky, tint: [1, .3, -1] } },
    { sky: { ...sceneLook.air.sky, glow: [0, 0] } }, { mist: [1, 0, .4] }, { heightFog: [0, -1, 0] }, { fog: [30, 19] }]) {
    const air = { ...sceneLook.air, ...delta };
    assert.throws(() => readMapDocument({ ...doc, sceneLook: { ...sceneLook, air } }), /sceneLook/);
  }
  for (const delta of [{ radius: -1 }, { x: NaN }, { bits: "" }]) {
    const walk = { ...waves.walk, approach: { ...waves.walk.approach, ...delta } };
    assert.throws(() => readMapDocument({ ...doc, patrolWaves: { ...waves, walk } }), /patrolWaves/);
  }
  for (const bits of [null, waves.walk.bits.slice(4), "!".repeat(waves.walk.bits.length)]) {
    const walk = { ...waves.walk, bits };
    assert.throws(() => readMapDocument({ ...doc, patrolWaves: { ...waves, walk } }), /patrolWaves/);
  }
});

// The generation time is the only machine-dependent field.
const fieldHash = doc => createHash("sha256").update(JSON.stringify({
  ...doc, generator: { ...doc.generator, ms: 0 },
})).digest("hex");

test("the same seed makes the same document", () => {
  assert.equal(fieldHash(hd2FieldDocument(1)), fieldHash(docFor(1)));
});

test("the field worker returns the same structured field as synchronous generation", { timeout:30000 }, async t => {
  const entry = new URL("../../dist/js/view/game/field-worker.js",import.meta.url).href;
  // Only translate the browser's Worker messaging to a Node port. Both
  // the generator and the structured clone run on the other thread.
  const worker = new MapWorker(`
    const { parentPort } = require("node:worker_threads");
    globalThis.postMessage = data => parentPort.postMessage(data);
    import(${JSON.stringify(entry)}).then(() => {
      parentPort.on("message", data => globalThis.onmessage({ data }));
    });
  `, { eval:true });
  t.after(() => worker.terminate());
  const expected = docFor(1);
  const reply = once(worker,"message");
  worker.postMessage({ seed:1, faction:expected.faction });
  const [result] = await reply;
  assert.equal(result.error,undefined);
  assert.equal(fieldHash(result.document),fieldHash(expected));
});

test("portable fields reconstruct dry cells, the objective and the exit without a renderer", () => {
  const doc = docFor(3);
  const { requestedSeed, coordinates, map, resolved } = fieldSnapshot(3, doc);
  assert.equal(requestedSeed, 3);
  assert.ok("ms" in doc.generator && !("ms" in map.generator));
  assert.equal(coordinates.cols * coordinates.rows, doc.terrain.heights.values.length);
  assert.deepEqual(map.supplySites, doc.supplySites);
  assert.deepEqual(resolved.extraction, rulesOf(doc).extraction);
  const { routes } = resolved;
  assert.equal(routes.length, resolved.exits.length + 1);
  const nodes = [doc.spawn, doc.mission.objective, ...resolved.exits];
  for (const [i, route] of routes.entries()) {
    const first = route[0], last = route.at(-1);
    assert.equal(first[0], Math.floor(nodes[i].x) + .5);
    assert.equal(first[2], Math.floor(nodes[i].z) + .5);
    assert.equal(last[0], Math.floor(nodes[i + 1].x) + .5);
    assert.equal(last[2], Math.floor(nodes[i + 1].z) + .5);
    for (const [j, [x, y, z]] of route.entries()) {
      assert.equal(y, gridHeight(doc.terrain.heights, doc.width, doc.depth, x, z));
      if (j) assert.equal(Math.abs(x - route[j - 1][0]) + Math.abs(z - route[j - 1][2]), 1);
    }
  }
  const { walk } = map.patrolWaves;
  walk.bits = (walk.bits[0] === "A" ? "B" : "A") + walk.bits.slice(1);
  assert.throws(() => fieldSnapshot(3, map), /walk mask/);
  assert.throws(() => fieldSnapshot(3, { ...doc, x: NaN }), /Unserializable/);
});

test("from the drop zone the game's walk grid reaches the extraction, the objective and every site", () => {
  for (const seed of [1, 2]) {
    const doc = docFor(seed), field = fieldFromDocument(doc), grid = walkGrid(field);
    assert.ok(fieldReachable({ field, starts: points([doc.spawn]), goals: points(field.of("landmark")), exits: points(field.of("exit")) }, grid), `seed ${seed}`);
  }
});

test("the saved patrol floor matches a fresh flood inside the mission circle, including after JSON transfer", () => {
  const doc = docFor(1), grid = walkGrid(fieldFromDocument(doc));
  const { W, D, open } = grid, area = doc.missionArea;
  const centre = k => ({ x: k % W - W / 2 + .5, z: Math.floor(k / W) - D / 2 + .5 });
  for (let k = 0; k < open.length; k++) {
    const { x, z } = centre(k);
    if (Math.hypot(x - area.x, z - area.z) > area.radius) open[k] = 0;
  }
  const dist = distances(grid, doc.spawn.x, doc.spawn.z, null, { diagonal: false });
  const { patrolWaves } = rulesOf(doc), { oppositeCrossings } = patrolWaves;
  const copy = JSON.parse(JSON.stringify(patrolWaves));
  const walk = patrolRegion({ ...copy, ground: undefined });
  const fly = patrolRegion({ ...copy, ...oppositeCrossings }), drone = oppositeCrossings.members[0].profile;
  assert.equal(atob(copy.walk.bits).length, Math.ceil(W * D / 8));
  for (let k = 0; k < open.length; k++) assert.equal(walk(centre(k)), dist[k] >= 0);
  const island = centre(open.findIndex((v, k) => v && dist[k] < 0 && Math.hypot(centre(k).x, centre(k).z) < area.radius - 1));
  assert.equal(walk(island), false);
  assert.equal(fly(island, drone), true, "drones can cross a disconnected pocket");
  for (const p of [{ x: W / 2, z: 0 }, { x: 1, z: D / 2 }]) {
    assert.equal(fly(p, drone), false);
    assert.equal(walk(p), false);
  }
});

test("preview and raid use identical heights, routes, scattering and gate locations", () => {
  const preview = hd2Map(3), raid = hd2Map(3, { preview: false });
  for (const key of ["H", "passable", "props", "tries"]) assert.deepEqual(raid[key], preview[key], key);
  assert.deepEqual(raid.nav.paths, preview.nav.paths);
  assert.deepEqual(raid.stamps, preview.stamps);
  assert.deepEqual(raid.terrain.crags, preview.terrain.crags);
  for (const s of raid.stamps.slice(1, 4)) {
    const centre = Math.floor(s.cy) * N + Math.floor(s.cx);
    const tolerance=s.grade ? .55*s.grade[0]+.01 : .01;
    assert.ok(Math.abs(raid.H[centre] - s.baseH) < tolerance, s.role + " centre");
    for (const { x, y, dx, dy } of s.gates) for (let run = 0; run <= 12; run++) {
      const k = (y + dy * run) * N + x + dx * run;
      assert.ok(raid.slope5[k] < .62 && !raid.blocked[k], s.role + " gate");
      if (run === 11 && ["objective", "extract"].includes(s.role)) assert.ok(s.baseH - raid.H[k] > 1);
    }
  }
  assert.ok(preview.flood && preview.nav.clearance && preview.tex);
  assert.ok(!raid.flood && !raid.nav.clearance && !raid.tex);
});

// canStand (rules/game/world-query-rules.js) stops a body on ground steeper
// than 0.95 over 0.4 m; the grid calls no such cell open.
test("no open cell of the walk grid is too steep for a body, anywhere in it", () => {
  const doc = docFor(1), field = fieldFromDocument(doc), grid = walkGrid(field), steep = [];
  for (let k = 0; k < grid.open.length; k++) {
    if (!grid.open[k]) continue;
    const x = k % grid.W - grid.W / 2 + 0.5, z = Math.floor(k / grid.W) - grid.D / 2 + 0.5;
    if ([[0, 0], [-0.4, -0.4], [0.4, 0.4]].some(([dx, dz]) => field.slope(x + dx, z + dz, 0.2) > 0.95)) steep.push([x, z]);
  }
  assert.deepEqual(steep.slice(0, 5), []);
});

// Sites are held as Helldivers 2 holds a base (site-squads.js): whole squads of
// the faction, each one group walking its round, no post roles or fixed leader;
// the tank at the objective, and at a fortress only from difficulty 7 (user 2026-12-18).
for (const difficulty of [5, 8]) test(`at difficulty ${difficulty} its objective, fortress and outposts hold squads of the faction, standing where the raid can reach, away from the drop zone`, () => {
  const doc = difficulty === 5 ? docFor(1) : hd2FieldDocument(1, { difficulty }), field = fieldFromDocument(doc), grid = walkGrid(field), reached = distances(grid, doc.spawn.x, doc.spawn.z, null, { diagonal: false });
  const guards = field.of("enemySpawn"), { squads } = doc.patrolWaves, heavy = new Set(squads.filter(s => s.heavy).flatMap(s => s.members.map(m => m.profile.unit)));
  assert.equal(doc.enemyRules.roles, undefined, "no site slots");
  const mobs = new Set(), outposts = [];
  for (const site of field.of("landmark")) {
    const own = guards.filter(e => e.patrolArea?.x === site.x && e.patrolArea.z === site.z), groups = new Set(own.map(e => e.group));
    assert.ok(own.length && own.every(e => e.group && e.profile?.unit), `${site.siteKind}: ${own.length} guards, each of a squad and its own unit`);
    const tank = difficulty >= (HEAVIES_FROM[site.siteKind] ?? Infinity);
    if (difficulty === 5) {
      const mob = own[0].mob;
      assert.ok(mob && !mobs.has(mob) && own.every(m => m.mob === mob), "one mob per site, including armour");
      mobs.add(mob);
      assert.equal(own.filter(m => m.profile.unit === "signaller").length, SITE_SQUADS[site.siteKind], "same callers");
      if (site.siteKind === "outpost") outposts.push(own.length);
      else assert.equal(own.length, site.siteKind === "fort" ? 28 : 14, site.siteKind);
    } else assert.equal(groups.size, SITE_SQUADS[site.siteKind] + (tank ? squads.filter(s => s.heavy).length : 0), site.siteKind);
    assert.equal(own.some(e => heavy.has(e.profile.unit)), tank, `${site.siteKind}: a tank ${tank ? "" : "not "}at difficulty ${difficulty}`);
    const beats=[...groups].map(id=>own.filter(e=>e.group===id && !heavy.has(e.profile.unit)).length).filter(Boolean);
    if (difficulty===5 && site.siteKind==="objective") assert.deepEqual(beats.sort(), [2,3,4,4]);
    else assert.ok(beats.every(n=>n>=3), `${site.siteKind}: a squad of 3 or more`);
  }
  const waves = rulesOf(doc).patrolWaves;
  assert.ok(!waves.squads.some(s => s.heavy));
  assert.ok(!waves.reinforcement.pool.some(m => heavy.has(m.profile.unit)));
  assert.ok(guards.filter(e => heavy.has(e.profile.unit)).every(e => e.patrolArea), "all tanks have a home site");
  if (difficulty === 5) assert.deepEqual(outposts.sort((a, b) => a - b), [5, 10, 20]);
  for (const [i, a] of guards.entries()) for (const b of guards.slice(i + 1))
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.2, `${a.id} and ${b.id} start separately`);
  for (const { patrol } of guards) for (const { x, z } of patrol) {
    assert.ok(reached[grid.cell(x, z)] >= 0, `(${x}, ${z}) is reached`);
    assert.ok(Math.hypot(x - doc.spawn.x, z - doc.spawn.z) > 36, `(${x}, ${z}) is away from the drop zone`);
  }
});

// User 2026-12-13: no named characters in the third-person game. Every unit a
// raid can hold: the guards placed, the patrol squads, the alarm's drop, the crossings.
test("no faction's raid has a named enemy: guards, patrols, reinforcements and crossings are ordinary units", () => {
  for (const faction of Object.keys(FIELD_FACTIONS)) {
    const doc = hd2FieldDocument(1, { faction }), { patrols, landmarks } = outdoorLayout(doc);
    const map = createFieldData(doc, () => 0, { deepAt: () => false, deepLevelAt: () => undefined, slowZones: [] }, { patrols, loot: [], exits: [], landmarks });
    const { members, squads, reinforcement, oppositeCrossings } = map.patrolWaves;
    const units = [...encounterRoutes(map), ...members, ...squads.flatMap(s => s.members), ...reinforcement.pool, ...oppositeCrossings.members];
    const looks = fieldAppearances(map);
    assert.ok(looks instanceof Set);
    assert.equal(looks.has("groundDrone"), oppositeCrossings.members.some(m => m.role === "groundDrone"));
    assert.equal(fieldAppearances({ id: map.id }), null);
    assert.ok(units.length > 20, `${faction}: ${units.length}`);
    for (const { role, profile, weapon } of units) {
      const overrides = weapon ? { ...profile, weapon } : profile;
      const unit = { ...ARCHETYPES[role], ...mapEnemyProfile(map, role, overrides) };
      const kind = enemyWeaponKind(unit, { role });
      if (kind) assert.ok(fieldRoster(map).weapons.has(kind), "preload " + kind);
      assert.ok(looks.has(unit.appearance), "preload " + (unit.appearance ?? "default elf"));
      assert.ok(!unit.named, `${faction}: ${role} (${unit.name}) is named`);
      assert.ok(!["foreman", "signalChief", "boss"].includes(role), `${faction}: ${role}`);
    }
    // Count defenders who answer one alarm. The two-person interior beat
    // must belong to the main garrison; it cannot spawn as a light patrol.
    const sizes = new Map();
    for (const p of patrols) if (p.group) {
      const group=p.mob ?? p.group;
      sizes.set(group, (sizes.get(group) ?? 0) + 1);
    }
    if (faction === "machine") assert.ok([...sizes.values()].includes(14), "one objective garrison, including its tank");
    assert.ok([...sizes.values()].every(n => n >= 3 || n === 1), `${faction}: site squads ${[...sizes.values()]}`);
  }
});

test("stocked stops each have a mast facing the reachable aisle at a different site", () => {
  for (const seed of [1, 2, 3, 9, 38, 45, 63]) {
    const doc = docFor(seed), rules = rulesOf(doc), floor = patrolRegion(rules.patrolWaves);
    assert.equal(rules.supplySites.length, 2, "seed " + seed);
    const depots = doc.entities.filter(e => e.look === "depot");
    assert.equal(depots.length, rules.supplySites.length);
    const [a, b] = rules.supplySites;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 10);
    for (const p of rules.supplySites) {
      assert.equal(p.kind, "resupply");
      const dx = Math.sin(p.rotation), dz = Math.cos(p.rotation);
      const depot = depots.find(e => e.rotation === p.rotation && e.w === e.d &&
        Math.hypot(p.x - e.x - dx * (e.w / 2 + 1.5), p.z - e.z - dz * (e.d / 2 + 1.5)) < .001);
      assert.ok(depot, "packs on the clear side of the mast for seed " + seed);
      assert.ok(Math.hypot(p.x - doc.mission.objective.x, p.z - doc.mission.objective.z) > 10);
      for (const side of [-.8, 0, .8]) for (const ahead of [0, 1])
        assert.ok(floor({ x: p.x + dx * ahead - dz * side, z: p.z + dz * ahead + dx * side }), "seed " + seed);
    }
  }
});

test("its round map spans the whole world and it uses atmospheric fog without a screen veil", () => {
  const doc = docFor(1);
  assert.equal(doc.minimap.span, doc.width);
  assert.equal(doc.sceneLook.haze.opacity, 0);
});

test("the repaired approach lets the old fallback seed reach extraction on its own map", () => {
  const doc = docFor(9), field = fieldFromDocument(doc);
  assert.equal(doc.generator.seed, 9);
  assert.ok(fieldReachable({ field, starts: points([doc.spawn]), goals: points(field.of("exit")), exits: [] }));
});

test("neighbouring foundations leave the relay, outposts and extraction reachable", () => {
  for (const seed of [38, 45, 63]) {
    const doc = hd2FieldDocument(seed), field = fieldFromDocument(doc);
    assert.equal(doc.generator.seed, seed);
    assert.ok(fieldReachable({ field, starts: points([doc.spawn]), goals: points(field.of("landmark")), exits: points(field.of("exit")) }));
  }
});

test("the old mountain seed stays low and the height origin still handles larger ranges", () => {
  const doc = docFor(964193037), { values } = doc.terrain.heights, low = values.reduce((a, v) => Math.min(a, v)), high = values.reduce((a, v) => Math.max(a, v));
  assert.equal(zeroHeight({ H: [-11, 77, 6] }), 33);
  assert.ok(high - low < 50, `${high - low} m from its lowest to its highest ground`);
  assert.ok(outdoorLayout(doc));
});

test("the relay and extraction sit in the surrounding landscape without a rim of cliffs", () => {
  for (const seed of [1, 3, 6, 9]) {
    const doc = docFor(seed), field = fieldFromDocument(doc);
    const world = new WorldQueryRules({ width: doc.width, depth: doc.depth, height: (x, z) => field.h(x, z) });
    for (const site of [doc.entities.find(e => e.look === "relay"), field.of("exit")[0]]) {
      let clear = 0;
      for (let i = 0; i < 36; i++) {
        const a = i * Math.PI / 18;
        let d = 18;
        for (; d <= 43; d++) if (!world.canStand(site.x + d * Math.cos(a), site.z + d * Math.sin(a))) break;
        if (d > 43) clear++;
      }
      assert.ok(clear >= 24, `seed ${seed}: ${clear}/36 traversable terrain profiles`);
    }
    const cliffs = doc.entities.filter(e => e.look === "cliff");
    assert.ok(cliffs.length < 45 && cliffs.every(e => e.height < 10));
  }
});

test("grading reaches the foot of a cliff with no second step on its lake side", () => {
  const field = fieldFromDocument(docFor(12));
  for (let z = -42.5; z < -31; z++) assert.ok(!field.steep(47.5, z), String(z));
  assert.ok(field.steep(47.5, -29.5));
});

test("the generator's inland water is the field's: deep where it is deep, nowhere else", () => {
  let deep = 0, kept = 0, dry = 0, flooded = 0;
  for (const seed of [1, 79, 153]) {
  const doc = docFor(seed), map = hd2Map(doc.generator.seed), layout = outdoorLayout(doc), zero = zeroHeight(map);
  const water = fieldWater(layout.rivers.map(r => ({ p: r.points.map(q => [q.x, q.z, q.y]), w: r.water, shallow: r.shallow, deep: r.deep })));
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {
    const x = i + 0.5, y = j + 0.5, k = j * N + i, low = water.deepLevelAt(x - CX, y - CX), stops = low !== undefined && map.H[k] - zero < low;
    if (Math.hypot(x - CX, y - CX) > map.coastR(x, y) - 2) continue;
    if (map.Wl[k] - map.H[k] > DPARAMS.deepWaterM + 0.1) { deep++; kept += stops; } else if (!(map.Wl[k] > -9000)) { dry++; flooded += stops; }
  }
  }
  assert.ok(deep > 300 && kept === deep, `${kept} of ${deep} deep cells stop a body`);
  assert.ok(flooded / dry < 0.001, `${flooded} of ${dry} dry cells stop a body`);
});

test("the walk grid leaves room for both feet where a ford meets deep water", () => {
  // Centre at z=1.5 is in the ford, its outer foot at z=1.96 is not.
  const bank = new Field({ width: 20, depth: 20, step: 1 });
  bank.water([[0, -8, 2], [0, 8, 2]], 6, false, { deep: 1.3 });
  bank.water([[-6, 0, 2], [6, 0, 2]], 3.6, true);
  const { cell, open } = walkGrid(bank);
  assert.equal(open[cell(.5, .5)], 1);
  assert.equal(open[cell(.5, 1.5)], 0);
  const doc = docFor(63), field = fieldFromDocument(doc), grid = walkGrid(field);
  const lines = outdoorLayout(doc).rivers.map(r => ({
    p: r.points.map(q => [q.x, q.z, q.y]), w: r.water, shallow: r.shallow, deep: r.deep,
  }));
  const water = fieldWater(lines), h = (x, z) => field.h(x, z);
  const deep = fieldDeepWater(water.deepLevelAt, h, doc.width, doc.depth, doc.terrain.resolution, doc.terrain.outskirts);
  for (const route of fieldSnapshot(63, doc).resolved.routes) for (const [x, , z] of route) {
    assert.ok(grid.open[grid.cell(x, z)]);
    assert.ok(!deep(x - .46, z) && !deep(x + .46, z) && !deep(x, z - .46) && !deep(x, z + .46), `${x}, ${z}`);
  }
});

test("formations stand at the generator's foot height, not over the slope they are on", () => {
  const doc = docFor(1), { step, values } = doc.terrain.heights, cols = doc.width / step + 1;
  const rocks = outdoorLayout(doc).blocks.filter(b => b.kind === "cliff");
  assert.ok(rocks.length > 10);
  for (const r of rocks) {
    const ground = values[Math.round((r.z + doc.depth / 2) / step) * cols + Math.round((r.x + doc.width / 2) / step)];
    assert.ok(r.y <= ground, `(${r.x}, ${r.z}): foot ${r.y}, ground ${ground}`);
  }
  assert.ok(doc.entities.some(b => b.look === "stones" && b.parts.some(part => part.length === 7)), "cliff stones carry theirs");
});

test("a levelled water line blocks where the ground lies deeper than its `deep` under its surface, and cuts no bed", () => {
  const lake = { p: [[0, 0, 2], [0.0001, 0, 2]], w: 20, shallow: false, deep: 1.3 };
  const water = fieldWater([lake]), ground = (x) => Math.abs(x) * 0.5; // a bowl: 0 m in the middle, 5 m at the rim
  const h = fieldHeight({ step: 1, values: Array.from({ length: 41 * 41 }, (_, k) => ground((k % 41) - 20)) }, 40, 40, water.bed);
  assert.equal(h(3, 0), ground(3), "no bed cut into the shaped ground");
  const deepAt = fieldDeepWater(water.deepLevelAt, h, 40, 40, 1);
  assert.equal(deepAt(0, 0), true, "2 m of water");
  assert.equal(deepAt(2, 0), false, "1 m of water: waded");
  assert.equal(deepAt(8, 0), false, "dry bank inside the footprint");
});

test("the pack can use just the main site or a free extraction without changing the land", () => {
  const original = docFor(1);
  const single = hd2FieldDocument(1, { operation: { requireTransmit: false, seconds: 3 } });
  assert.equal(single.mission.seconds, 3);
  assert.equal(single.mission.requireTransmit, false);
  assert.deepEqual(single.supplySites, original.supplySites);
  assert.deepEqual(single.mission.objective, original.mission.objective);
  assert.throws(() => readMapDocument({ ...single, mission: { ...single.mission, seconds: 0 } }), /임무/);
  const open = hd2FieldDocument(1, { operation: null });
  assert.equal(open.mission, undefined);
  assert.deepEqual(open.supplySites, original.supplySites);
  assert.deepEqual(open.terrain.heights, original.terrain.heights);
  assert.deepEqual(open.spawn, original.spawn);
});

test("the extraction has multiple short approaches for arriving waves", () => {
  for (const seed of [1, 2, 3, 9]) {
    const doc = docFor(seed);
    const { patrolWaves: config } = rulesOf(doc);
    const grid = walkGrid(fieldFromDocument(doc)), exit = outdoorLayout(doc).exits[0];
    const cost = distances(grid, exit.x, exit.z, null, { diagonal: false });
    const region = patrolRegion(config), approaches = [];
    const waves = { config, region, reachable: region, drops: [], ai: { enemies: [], players:[], world: { floorAt: () => ({ y: 0 }) } },
      drop(p, target, player, pad) {
        assert.equal(pad, exit);
        const d = Math.hypot(p.x - exit.x, p.z - exit.z);
        const steps = cost[grid.cell(p.x, p.z)];
        assert.ok(Math.abs(d - 30) < 1e-6 && steps >= 0 && steps <= 50, `seed ${seed}: ${steps} steps`);
        approaches.push(Math.atan2(p.z - exit.z, p.x - exit.x));
      } };
    const clock = { interval: 0 };
    createContext(17).run(() => {
      for (let i = 0; i < 80; i++) extractionDrop(waves, i ? 30 : 0, clock, exit);
    });
    assert.equal(approaches.length, 80);
    assert.ok(approaches.some(a => Math.cos(a - approaches[0]) < .6));
  }
});

test("background map preparation closes its worker on completion, refusal, failure and cancellation", async t => {
  const { prepareFieldDocument } = await import("../../dist/js/view/core/raid-render-warmup.js");
  const original = { Worker: globalThis.Worker, location: globalThis.location };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.location = { href: "https://example.test/game/index.html" };
  let posted, handled, terminated = 0;
  const start = (signal = new AbortController().signal) =>
    prepareFieldDocument("bundle/field.js", 7, "machine", signal);
  globalThis.Worker = class {
    constructor(url, options) {
      if (handled === "blocked") throw new Error("worker unavailable");
      assert.equal(url.href, "https://example.test/game/bundle/field.js");
      assert.equal(options.type, "module");
    }
    postMessage(packet) { posted = packet; handled?.(this); }
    terminate() { terminated++; }
  };
  const sample = { id: "generated", spawn: { x: 7, z: -3 } };
  handled = w => w.onmessage({ data: { document: sample } });
  assert.deepEqual(await start(), sample);
  assert.deepEqual(posted, { seed: 7, faction: "machine" });
  handled = w => w.onerror({ preventDefault() {} });
  assert.equal(await start(), null);
  handled = w => w.onmessageerror();
  assert.equal(await start(), null);
  handled = w => w.onmessage({ data: { error: "no viable route" } });
  await assert.rejects(start(), /no viable route/);
  handled = null;
  const controller = new AbortController(), waiting = start(controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  await assert.rejects(start(controller.signal), { name: "AbortError" });
  handled = "blocked";
  assert.equal(await start(), null);
  assert.equal(terminated, 5);
});
