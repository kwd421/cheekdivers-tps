import assert from "node:assert/strict";
import test from "node:test";
import { aimFromRay } from "../../dist/js/rules/simulation/aim-ray.js";
import { dt, raid, types } from "./lib/field-raid.mjs";
import { loadPhysics } from "../../dist/js/engine/physics.js";
// As raid launch and the worker do: the raid's physics world from its first frame.
await loadPhysics();

// The gameplay camera's 61 deg elevation, looking north; the cursor over (x, y, z).
const ELEVATION = 61 * Math.PI / 180;
function cursorOver(sim, input, x, y, z) {
  input.active = input.pointer.inside = true;
  const d = { x: 0, y: -Math.sin(ELEVATION), z: Math.cos(ELEVATION) };
  const o = { x: x - d.x * 30, y: y - d.y * 30, z: z - d.z * 30 };
  const aim = aimFromRay({ ...o, dx: d.x, dy: d.y, dz: d.z }, sim.player.position.y, input.aim);
  input.aim.hit = aim.hit;
  if (aim.hit) Object.assign(input.aim, aim.target);
  input.aimBeam = { perspective: false, origin: o, direction: d,
    dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: .02 * Math.cos(ELEVATION), z: .02 * Math.sin(ELEVATION) } };
}
const MAPS = { flat: (t, weapon) => raid(t, { weapon }), tps: (t, weapon) => raid(t, { id: "shoulder-random", weapon }) };

// A long gun's muzzle (The Exit: 1.31 m out) reaches past a body 0.9 m ahead;
// the pistol's (0.48 m) stops short of it. Both strike it, the cursor beyond it.
for (const [map, open] of Object.entries(MAPS)) for (const weapon of ["pistol", "theExit"])
  test(`point blank on ${map}: the ${weapon} strikes a body its barrel reaches into`, async t => {
    const sim = await open(t, weapon), input = sim.commands[0], p = sim.player.position;
    const enemy = sim.ai.spawn({ role: "scav", points: [[p.x, p.z + 0.9], [p.x, p.z + 1.9]] });
    sim.ai.freeze(enemy, true);
    enemy.profile.armor = { default:0 };
    // Repeated shots must have a live target even after two critical hits.
    enemy.profile.partHealth = null;
    sim.context.random = () => .5;
    const struck = [], resolver = sim.combat.shotResolution, contact = resolver.contact.bind(resolver);
    resolver.contact = (shot, hit) => {
      if (shot.shooter === sim.combat.player) struck.push(hit.target === enemy);
      contact(shot, hit);
    };
    let shots = 0;
    for (let frame = 0; frame < 160; frame++) {
      enemy.health = 1e6;
      enemy.place(p.x, p.y, p.z + .9);
      cursorOver(sim, input, p.x, p.y + 0.9, p.z + 6);
      input.singleFire = frame >= 40;
      shots += types(sim.step(dt), "weapon.fire").length;
    }
    input.singleFire = false;
    // Resolve the final buffered shot and any projectile still in flight.
    for (let tick=0; tick<4; tick++) shots += types(sim.step(dt), "weapon.fire").length;
    assert.equal(sim.combat.active.instance.kind, weapon);
    assert.ok(shots >= 2, `${shots} shots`);
    assert.deepEqual(struck, Array(shots).fill(true));
  });
