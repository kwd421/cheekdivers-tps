import { Triggers, bodyOverlaps } from "../../engine/collision.js";
import { circleContact } from "../../engine/lib/geometry/rotated-rect.js";
import { KNOCK_SECONDS, runOverHeading } from "../simulation/knock.js";
import { GRAVITY } from "../simulation/grenade-rules.js";
import { FALL_PUSH } from "../../content/combat/fall-push.js";
import { recordFallPush } from "../simulation/fall-push.js";
import { chassisPoint, shoveVehicle } from "./vehicle-drive.js";

// The chassis is solid at a crawl. Once it becomes a trigger it bumps a
// walker on entry, or throws them at spec.runOver.from. Only riders are
// excluded: an unattended car can roll into its former driver too.
const ACTOR_RADIUS = 0.42, ACTOR_HEIGHT = 1.91;
const ACTOR_MASS = 80; // kg for an infantry profile of mass 1
export const VEHICLE_TRIGGER_FROM = 2;

export const vehicleTouchMethods = {
  touch(v, dt = 1 / 60) {
    const box = v.collider;
    if (v.body && v.velocity && this.combat?.cover && this.query.nearbyCells)
      this.breakThrough(v, dt);
    box.trigger = !v.spec.walker && Math.abs(v.speed) >= VEHICLE_TRIGGER_FROM;
    // Kinematic chassis already meet the wheels and hull in physics.
    const bodies = this.ai.enemies.filter(e => e.alive && !e.chassis);
    for (const player of this.ai.activePlayers ?? []) if (!player.vehicle) bodies.push(player);
    const { enter, stay } = (this.vehicleTriggers ||= new Triggers())
      .update(box, bodies, { radius: ACTOR_RADIUS, height: ACTOR_HEIGHT });
    for (const actor of box.trigger ? enter : [...enter, ...stay]) {
      if (actor.combat ? actor.combat.vitals.dead : !actor.alive) continue;
      // A committed ram ends on the hull. Let its attack resolve once,
      // before a bumper hit or walking correction can displace the attacker.
      if (actor.rangeAttack?.spec.selfDestruct && actor.committedMotion) {
        actor.committedMotion.done = true;
        continue;
      }
      if (box.trigger) {
        if (actor.forced?.down) continue;
        const c = circleContact(box, actor.position.x, actor.position.z, ACTOR_RADIUS);
        if (c) this.runOver(v, actor, c);
      } else {
        const spot = this.query.findStandable(actor.position.x, actor.position.z, ACTOR_RADIUS);
        actor.place(spot.x, spot.y, spot.z);
      }
    }
  },
  // Jolt resolves the very next step against every solid panel. Sweep the
  // moving chassis to that contact before stepping so it can shear a light
  // fitting without a one-frame stop. Walkers still see a solid fence.
  breakThrough(v, dt) {
    const { x: vx, z: vz } = v.velocity;
    if (vx*vx + vz*vz < .25 || v.collider.disabled) return;
    const span = Math.min(.1, dt) + 1/60, dx = vx * span, dz = vz * span;
    const body = this.ramBox ||= {};
    const records = this.ramCells ||= new Set();
    records.clear();
    const { minY, maxY, angle, w, d } = v.collider;
    // The model origin is on the road. On a downhill run the bumper
    // projects past that footprint and Jolt can stop it a step early.
    // Sweep the union of the two horizontal footprints from the road
    // to the top of the bumper. Include the bed when reversing uphill.
    const reach=Math.min(1.1,maxY-minY);
    const { x, z } = chassisPoint(v, 0, reach*.5, 0, this.ramCenter ||= {});
    Object.assign(body, { minY, maxY, angle, w:w+reach*Math.abs(Math.sin(v.roll||0)),
      d:d+reach*Math.abs(Math.sin(v.pitch||0)) });
    this.query.nearbyCells(x, z, (w + d) / 2 + Math.abs(dx) + Math.abs(dz), records);
    let hit = 0;
    for (const r of records) {
      if (!r.breakable?.ram || r.disabled) continue;
      const speed = Math.abs(vx * Math.sin(r.angle) + vz * Math.cos(r.angle));
      const steps = Math.max(1, Math.ceil((Math.abs(dx) + Math.abs(dz)) / .6));
      for (let i = 0; i <= steps; i++) {
        body.x = x + dx*i/steps;
        body.z = z + dz*i/steps;
        if (!bodyOverlaps(r, body)) continue;
        if (this.combat.cover.damage(r, r.hp, "ram", null, v, speed))
          hit = Math.max(hit, Math.min(1, .16 + .052 * speed));
        break;
      }
    }
    if (hit) {
      v.impact = Math.max(v.impact, hit);
      shoveVehicle(v, -vx * v.spec.mass * .035, -vz * v.spec.mass * .035);
    }
  },
  // Without a contact normal this is a rider jumping out at speed. As before,
  // the moving exit causes a fall but is not a second, damaging bumper hit.
  runOver(v, body, contact) {
    const { runOver, ram, mass } = v.spec;
    if (!runOver || (!contact && Math.abs(v.speed) < runOver.from)) return false;
    const vx = v.velocity?.x ?? Math.sin(v.yaw) * v.speed, vz = v.velocity?.z ?? Math.cos(v.yaw) * v.speed;
    const speed = Math.hypot(vx, vz);
    if (!speed) return false;
    const dir = { x: vx / speed, z: vz / speed };
    let closing = speed;
    if (contact) {
      const x = body.velocity?.x ?? (body.moveHeading?.x ?? 0) * (body.actualMovementSpeed ?? 0);
      const z = body.velocity?.z ?? (body.moveHeading?.z ?? 0) * (body.actualMovementSpeed ?? 0);
      closing = (vx - x) * contact.x + (vz - z) * contact.z;
      if (closing <= 0) return false;
    }
    // Relative kinetic energy ½ μ v², μ = reduced mass. Only the normal
    // component transfers. The same impulse slows the vehicle in Jolt.
    const kg = ACTOR_MASS * (body.profile?.mass ?? 1), reduced = mass * kg / (mass + kg);
    const scale = closing * Math.sqrt(reduced / kg), launchSpeed = scale * FALL_PUSH.ram.speed;
    const heading = runOverHeading(v, dir, body.position);
    const blast = this.combat.damage.staggerRule?.blast;
    const falls = closing >= runOver.from;
    const flight = 2 * launchSpeed * FALL_PUSH.ram.lift / GRAVITY;
    const launch = { down: falls ? runOver.down : 0, maxMass: blast?.maxMass ?? Infinity,
      push: Math.max(KNOCK_SECONDS, Math.min(blast?.push ?? 1, flight)) };
    const hit = { target: body, push: FALL_PUSH.ram, pushScale: scale, pushDir: heading, launch };
    const hurt = contact && ram && closing > ram.from;
    if (hurt) {
      const driver = v.lastDriver ?? this.player;
      (driver.combat ?? this.combat).damage.deal({ ...hit,
        raw: (closing - ram.from) * ram.damage, tier: ram.tier, source: driver,
        sourceId: driver.eventActor ?? "player", from: { x: v.x, y: v.y, z: v.z },
        normal: { x: -contact.x, y: 0, z: -contact.z },
      });
    } else recordFallPush(body, hit);
    if (!falls && !hurt) return false;
    const impulse = reduced * closing;
    const normal = contact ?? dir;
    shoveVehicle(v, -normal.x * impulse, -normal.z * impulse);
    v.events.push("ram");
    v.impact = Math.max(v.impact, Math.min(1, closing / 10));
    return true;
  },
};
