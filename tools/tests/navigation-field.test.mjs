import assert from "node:assert/strict";
import { test } from "node:test";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { NavigationField, NAV_DX, NAV_DZ } from "../../dist/js/engine/game/navigation-field.js";
import { Navigation } from "../../dist/js/engine/game/navigation.js";

// A hilly yard with walls, a breakable crate, a moving prop and a door.
function yard() {
  const space = {
    width: 60, depth: 60,
    height: (x, z) => Math.sin(x / 3) * 0.6 + Math.cos(z / 4) * 0.5 + (Math.hypot(x - 8, z + 6) < 3 ? 1.2 : 0),
    walkable: (x, z) => Math.hypot(x + 10, z - 10) > 2.5,
  };
  const world = new WorldQueryRules(space);
  world.addCollider({ x: 0, z: 0, w: 8, d: 0.4, height: 2.5, kind: "wall" });
  world.addCollider({ x: -4, z: 4, w: 0.4, d: 6, height: 2.5, kind: "wall", angle: 0.4 });
  const crate = { x: 5, z: 5, w: 1.2, d: 1.2, height: 1, kind: "furniture", breakable: { hp: 1 } };
  world.addCollider(crate);
  const prop = { x: -6, z: -6, w: 2, d: 1, minY: -3, maxY: 3, angle: 0, kind: "furniture" };
  world.dynamic.push(prop);
  world.registerDoorState({ id: "gate", w: 1.6, d: 0.18 }, false, {});
  Object.assign(world.doors[0].record, { x: 4.8, z: 0, minY: -3, maxY: 3 });
  return { world, crate: world.records.find(r => r.kind === "furniture"), prop };
}

// The navigation edge rule of a fresh, request-local search (before sharing).
function referenceEdge(world, profile, ix, iz, k) {
  const { cell, radius, height, canOpenDoors, phaseX = 0, phaseZ = 0 } = profile;
  ix += phaseX; iz += phaseZ;
  const stand = (x, z) => {
    const floor = world.floorAt(x, z);
    return [world.canStand(x, z, radius, height, { canOpenDoors, floorSample: floor }), floor.y];
  };
  const [bw, by] = stand((ix + NAV_DX[k]) * cell, (iz + NAV_DZ[k]) * cell);
  if (!bw) return false;
  const count = Math.max(1, Math.ceil(Math.hypot(NAV_DX[k] * cell, NAV_DZ[k] * cell) / 0.18));
  let previous = stand(ix * cell, iz * cell)[1];
  for (let i = 1; i <= count; i++) {
    const [w, y] = i === count ? [bw, by]
      : stand((ix + (NAV_DX[k] * i) / count) * cell, (iz + (NAV_DZ[k] * i) / count) * cell);
    if (!w || y - previous > 0.42 || previous - y > 0.62) return false;
    previous = y;
  }
  return true;
}

function compare(field, world, profile, label) {
  field.sync();
  let edges = 0;
  for (let iz = -30; iz <= 30; iz++)
    for (let ix = -30; ix <= 30; ix++) {
      const x = (ix + (profile.phaseX ?? 0)) * profile.cell, z = (iz + (profile.phaseZ ?? 0)) * profile.cell;
      const floor = world.floorAt(x, z);
      assert.equal(field.walkable(ix, iz), world.canStand(x, z, profile.radius, profile.height,
        { canOpenDoors: profile.canOpenDoors, floorSample: floor }), `${label}: node ${ix},${iz}`);
      for (let k = 0; k < 8; k++, edges++)
        assert.equal(field.edge(ix, iz, k), referenceEdge(world, profile, ix, iz, k), `${label}: edge ${ix},${iz},${k}`);
    }
  return edges;
}

test("the shared field answers exactly as canStand, before and after the world changes", () => {
  for (const [canOpenDoors, phaseX, phaseZ] of [[false, 0, 0], [true, 0, 0], [true, 1 / 3, 2 / 3]]) {
    const { world, crate, prop } = yard();
    const profile = { radius: 0.43, height: 1.91, cell: 0.45, canOpenDoors, phaseX, phaseZ };
    const field = NavigationField.shared(world, profile);
    assert.equal(NavigationField.shared(world, { ...profile }), field, "one field per world and profile");
    assert.ok(field.bake(0, 0, 14, 10000) > 0);
    compare(field, world, profile, "baked");
    crate.disabled = true; world.staticRevision++; // broken
    prop.x = 6; prop.z = -2; prop.angle = 1; // moved
    world.dynamic.push({ x: -2, z: 8, w: 1.5, d: 0.6, minY: -3, maxY: 3, kind: "cover" }); // deployed
    world.doors[0].open = true;
    compare(field, world, profile, "changed");
    world.dynamic.splice(world.dynamic.indexOf(prop), 1); // removed
    world.addCollider({ x: 2, z: -8, w: 3, d: 0.4, height: 2, kind: "wall" }); // added
    compare(field, world, profile, "removed and added");
  }
});

test("paths on the shared field reach the goal round walls", () => {
  const { world } = yard();
  const nav = new Navigation(world, { radius: 0.43, cell: 0.45, canOpenDoors: true, now: () => performance.now() });
  const request = nav.request({ x: 0.3, z: -3.1 }, nav.destination(0.2, 3.3));
  for (let i = 0; i < 1000 && request.status === "searching"; i++) request.step(5);
  assert.equal(request.status, "ready");
  let previous = request.start;
  for (const point of request.path) {
    assert.ok(nav.segment(previous, point), "every leg stands");
    previous = point;
  }
});

test("a gap the first lattice misses is crossed on another lattice phase", () => {
  const world = new WorldQueryRules({ width: 40, depth: 40, height: () => 0 });
  // A wall across z = 0 with a gap 8 cm wider than a body. Only a straight
  // step along z crosses it, and phase-0 nodes stand 15 cm off its centre.
  const gap = 0.43 * 2 + 0.08, centre = 0.15;
  world.addCollider({ x: centre - gap / 2 - 20, z: 0, w: 40, d: 0.3, height: 2.5, kind: "wall" });
  world.addCollider({ x: centre + gap / 2 + 20, z: 0, w: 40, d: 0.3, height: 2.5, kind: "wall" });
  const nav = new Navigation(world, { radius: 0.43, cell: 0.45, now: () => performance.now() });
  const request = nav.request({ x: -3.1, z: -4.2 }, { x: 2.9, z: 4.4 });
  for (let i = 0; i < 1000 && request.status === "searching"; i++) request.step(5);
  assert.equal(request.status, "ready");
  assert.ok(request.phase > 0, "phase 0 cannot cross the gap");
  let previous = request.start;
  for (const point of request.path) {
    assert.ok(nav.segment(previous, point), "every leg stands");
    previous = point;
  }
});
