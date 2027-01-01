import { CALLS } from "../../content/calls.js";
import { overlapShape } from "../../engine/areas.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { angleDelta, smooth } from "../../engine/lib/math/scalar.js";
import { mountedGunSeat, vehicleShake } from "../game/vehicle-drive.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { random } from "../simulation/context.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { sentryGunRules } from "../simulation/weapon-rules.js";
import { ballisticsOf } from "./ballistics.js";
import { actorAimHeight } from "./aim-rig.js";
import { emitGunshot } from "./gunshot-sound.js";
import { markBattle } from "../ai/system-players.js";
import { SHOT_POLICIES } from "./shot-resolution.js";
import { scatterInCone } from "./weapon-handling.js";

// Deployables search for the caller. A mounted gun follows its current
// gunner's crosshair and trigger, even when somebody else called the truck.
// Both use the same pivot, shot clock and ammunition on the mount.
// record.aimYaw (rad, about its mount) and aimElevation (degrees) are where it
// points: the view poses its model from them (cover.aim, or the vehicle's state).
const DEGREE = Math.PI / 180;
const pivot = new Vec3(), muzzle = new Vec3(), aim = new Vec3(), direction = new Vec3();

export function sentryShellSlots(map, sharedView = false) {
  let capacity = 0;
  for (const kind of rulesOf(map).supportCalls ?? []) {
    const cover = CALLS[kind]?.cover;
    if (!cover?.sentry?.shell) continue;
    const { fuse, interval, volley } = cover.sentry;
    const spacing = volley?.spacing ?? interval;
    capacity += (Math.ceil(fuse / spacing) + 1) * (sharedView ? cover.capacity : 1);
  }
  return capacity;
}

// The mount's frame: its place, the height its sentry stands on, its yaw.
const mountBase = slot => slot.y ?? slot.minY;
const mountYaw = slot => slot.yaw ?? slot.angle ?? 0;

// A sentry as it comes into use for owner (null: not in use), pointing yaw
// (rad, about its mount) at its rest elevation.
export function readySentry(slot, spec, owner, yaw = 0) {
  Object.assign(slot, { aimYaw: yaw, aimElevation: spec.rest ?? spec.elevation?.min ?? spec.angle,
    lifetimeLeft: spec.lifetime ?? Infinity, invulnerabilityLeft: spec.hpGrace ?? 0, nextShot: 0,
    shellsLeft: spec.ammo ?? Infinity, climb: 0, sentryOwner: owner, aimTime: 0, volleyLeft: 0 });
}

// The lowest elevation (rad) at yaw a (about its mount, 0: its front) whose
// line from the pivot stays `margin` m over every clear box it crosses, plus
// the scatter. The pivot stands over every box: a line going down is lowest
// at the far edge it leaves a box by (t1, m along the ground).
export function lowestElevation(spec, a) {
  const dx = Math.sin(a), dz = Math.cos(a), [px, py, pz] = spec.at;
  let low = (spec.elevation?.min ?? -90) * DEGREE;
  for (const box of spec.clear ?? []) {
    let t0 = 0, t1 = Infinity;
    for (let axis = 0; axis < 2; axis++) {
      const p = axis ? pz : px, d = axis ? dz : dx, [lo, hi] = axis ? box.z : box.x;
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) t1 = -1; continue; }
      const ta = (lo - p) / d, tb = (hi - p) / d;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    }
    if (t1 > 0 && t1 >= t0) low = Math.max(low, Math.atan2(box.top + spec.margin - py, t1));
  }
  return low + (spec.scatter ?? 0) * DEGREE;
}

// The chassis axes in the same YXZ order as physics-vehicle and WorldQuery.
// One orthonormal frame per active mount, shared by its scan and its shot.
function mountFrame() {
  return { right: new Vec3(), up: new Vec3(), forward: new Vec3() };
}
const sample = mountFrame(), local = new Vec3(), shake = { x: 0, z: 0 };
function tilt(a, b, radians) {
  const c = Math.cos(radians), s = Math.sin(radians);
  local.copy(a);
  a.multiplyScalar(c).addScaledVector(b, s);
  b.multiplyScalar(c).addScaledVector(local, -s);
}
function mountPoint(slot, spec, out, { right, up, forward }) {
  const [x, y, z] = spec.at;
  return out.set(slot.x, mountBase(slot), slot.z).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(forward, z);
}
export function sentryPivot(slot, spec, out, frame = sample) {
  const yaw = mountYaw(slot), pitch = slot.pitch || 0, roll = slot.roll || 0;
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  frame.right.set(c * cr + s * sp * sr, cp * sr, -s * cr + c * sp * sr);
  frame.up.set(-c * sr + s * sp * cr, cp * cr, s * sr + c * sp * cr);
  frame.forward.set(s * cp, -sp, c * cp);
  return mountPoint(slot, spec, out, frame);
}

export class SupportSentries {
  constructor(combat) {
    this.combat = combat;
    this.frame = mountFrame();
    this.scan = { shape: "round", x: 0, z: 0, radius: 0, inclusive: true };
    const world = combat.ai?.world, map = combat.ai?.map;
    // Cover slots tell the view where they point (cover.aim) and are taken
    // away when spent; a vehicle's state carries it, and it stays when spent.
    this.slots = [
      ...(world?.dynamic ?? []).flatMap(slot => {
        const spec = CALLS[slot.deployCall]?.cover?.sentry;
        return spec ? [{ slot, body: slot, attack: { spec }, cover: true,
          mark: spec.volley && new Vec3(), next: spec.volley && new Vec3() }] : [];
      }),
      ...(world?.vehicles ?? []).flatMap((slot, vehicleIndex) => slot.spec.sentry
        ? [{ slot, vehicleIndex, body: slot.collider, attack: { spec: slot.spec.sentry }, cover: false }] : []),
    ];
    for (const entry of this.slots) if (entry.attack.spec.gun) {
      entry.rounds = sentryRounds(entry.attack.spec, map);
      if (entry.cover) entry.trace = { skip: record => record === entry.body };
    }
  }

  update(dt) {
    if (dt <= 0) return;
    const { combat } = this, { player } = combat;
    for (const entry of this.slots) {
      const { slot, attack: { spec } } = entry;
      if (slot.disabled || slot.broken || !slot.sentryOwner) continue;
      if (entry.cover) {
        if (slot.sentryOwner !== player) continue;
      } else if (player.vehicle !== slot || !mountedGunSeat(player) || slot.transfer || slot.occupants[player.vehicleSeat] !== player ||
        combat.dead || player.dead || player.extracted || slot.carried || slot.stowed) continue;
      slot.invulnerabilityLeft -= dt;
      slot.lifetimeLeft -= dt;
      if (slot.lifetimeLeft <= 1e-8) {
        this.spend(entry);
        continue;
      }
      const waiting = slot.nextShot > 0;
      slot.nextShot -= dt;
      // The gun follows the crosshair even between rounds. The mortar can
      // start lining up the next shot during the last part of its reload.
      if (spec.shell && slot.nextShot > (spec.aimSeconds ?? 0) + 1e-8) continue;
      sentryPivot(slot, spec, pivot, this.frame);
      if (this.frame.up.y <= 0) { slot.climb = 0; continue; }
      const fired = spec.shell ? this.fireShell(entry, dt)
        : (entry.cover ? this.trackGun(entry, dt) : this.aimGun(slot, spec, dt)) && this.fireGun(entry);
      if (!fired) {
        slot.nextShot = Math.max(0, slot.nextShot);
        if (spec.idle && !entry.target && !slot.volleyLeft) this.sweep(entry, dt);
        continue;
      }
      // Preserve the phase of sustained fire across fixed-step rounding.
      const delay = slot.volleyLeft ? spec.volley.spacing : spec.interval;
      slot.nextShot = waiting ? Math.max(0, slot.nextShot + delay) : delay;
      if (entry.cover) combatEvent(combat, "cover.aim", combatId(combat, slot), slot.aimYaw, slot.aimElevation, true);
      if (--slot.shellsLeft <= 0) this.spend(entry);
    }
  }
  // Out of time or ammo: a cover slot is taken away, a vehicle keeps going without it.
  spend({ slot, cover }) {
    if (cover) this.combat.cover.disable(slot, 1, true);
    else slot.sentryOwner = null;
  }
  targets(spec) {
    const scan = this.scan;
    scan.x = pivot.x; scan.z = pivot.z; scan.radius = Math.min(spec.search ?? spec.range, spec.range);
    return overlapShape(scan, this.combat.ai.enemies, enemyPosition);
  }
  // Track one enemy through the wind-up. The projectile and the barrel
  // use the very same solution on release, even against a moving target.
  shellPlan(item, spec, distance = Math.hypot(item.position.x - pivot.x, item.position.z - pivot.z)) {
    if (!item.alive || distance < (spec.minRange ?? 0) || distance > (spec.search ?? spec.range)) return null;
    aim.copy(item.position);
    aim.y = this.combat.grenades.floorHeight(aim.x, aim.z);
    return this.combat.grenades.planArc(pivot, aim, distance, spec);
  }
  fireShell(entry, dt) {
    const { combat } = this, { slot, attack } = entry, { spec } = attack;
    const follow = slot.volleyLeft > 0;
    let plan = slot.aimTime && entry.target && this.shellPlan(entry.target, spec);
    if (follow) {
      aim.copy(entry.next);
      plan = combat.grenades.planArc(pivot, aim, Math.hypot(aim.x - pivot.x, aim.z - pivot.z), spec);
      if (!plan) { slot.volleyLeft = slot.aimTime = 0; return false; }
    } else if (!plan) {
      entry.target = null;
      for (const { item, distance } of this.targets(spec)) {
        plan = this.shellPlan(item, spec, distance);
        if (!plan) continue;
        entry.target = item;
        break;
      }
      if (!plan) {
        if (slot.aimTime) combatEvent(combat, "cover.load", combatId(combat, slot), 0);
        slot.aimTime = 0;
        return false;
      }
      const v = spec.volley;
      const volley = v && (spec.ammo - slot.shellsLeft) % (v.singles + v.rounds) === v.singles;
      entry.rounds = volley ? Math.min(slot.shellsLeft, v.rounds) : 1;
      combatEvent(combat, "cover.load", combatId(combat, slot), entry.rounds);
      slot.aimTime = 0;
    }
    // Only a live lock with a viable arc counts. Scanning and manual
    // trigger pulls alone never start an encounter.
    markBattle(combat.ai, pivot);
    if (!slot.aimTime) {
      entry.toYaw = entry.fromYaw = slot.aimYaw;
      entry.fromPitch = slot.aimElevation;
    }
    local.copy(aim).sub(pivot);
    const yaw = Math.atan2(local.dot(this.frame.right), local.dot(this.frame.forward));
    entry.toYaw += angleDelta(entry.toYaw, yaw);
    slot.aimTime += dt;
    const duration = follow ? spec.volley.spacing : spec.aimSeconds;
    const t = duration ? smooth(0, duration, slot.aimTime) : 1;
    slot.aimYaw = entry.fromYaw + (entry.toYaw - entry.fromYaw) * t;
    slot.aimElevation = entry.fromPitch + (plan.elevation - entry.fromPitch) * t;
    if (t < 1 - 1e-8 || slot.nextShot > 1e-8) {
      combatEvent(combat, "cover.aim", combatId(combat, slot), slot.aimYaw, slot.aimElevation);
      return false;
    }
    if (!combat.grenades.launchArc(plan, aim, attack)) return false;
    entry.target = null;
    slot.aimTime = 0;
    slot.volleyLeft = (follow ? slot.volleyLeft : entry.rounds) - 1;
    if (slot.volleyLeft) {
      // Draw once per release, uniformly over the disc around the first shot.
      const { next, mark } = entry;
      if (!follow) mark.copy(aim);
      const a = random() * 2 * Math.PI, r = Math.sqrt(random()) * spec.volley.radius;
      next.set(mark.x + Math.cos(a) * r, 0, mark.z + Math.sin(a) * r);
      next.y = combat.grenades.floorHeight(next.x, next.z);
    }
    return true;
  }
  // Keep the current target until it is lost. Test cover on acquisition
  // and again at the actual shot. Allies can still cross the firing line.
  trackGun(entry, dt) {
    const { combat } = this, { slot, attack: { spec } } = entry;
    if (entry.deployment !== slot.deployedAt) {
      entry.deployment = slot.deployedAt;
      entry.target = null;
      entry.searchIn = 0;
    }
    entry.searchIn -= dt;
    if (!entry.target && entry.searchIn > 0) return false;
    if (!entry.target?.alive || !this.lineUp(entry, entry.target, slot.nextShot <= 1e-8)) {
      entry.target = null;
      entry.searchIn = spec.interval;
      for (const { item } of this.targets(spec)) {
        if (!this.lineUp(entry, item, true)) continue;
        entry.target = item;
        break;
      }
      if (!entry.target) return false;
    }
    const yaw = angleDelta(slot.aimYaw, entry.toYaw), pitch = entry.toPitch - slot.aimElevation;
    const k = Math.min(1, spec.turn * dt / Math.max(.001, Math.abs(yaw)/DEGREE, Math.abs(pitch)));
    slot.aimYaw += k*yaw;
    slot.aimElevation += k*pitch;
    if (k === 1 && slot.nextShot <= 1e-8) {
      markBattle(combat.ai,pivot);
      return true;
    }
    if (Math.abs(yaw)+Math.abs(pitch) > 1e-6)
      combatEvent(combat, "cover.aim", combatId(combat,slot),slot.aimYaw,slot.aimElevation);
    return false;
  }
  lineUp(entry, target, trace) {
    const { attack: { spec } } = entry;
    aim.copy(target.position);
    aim.y += actorAimHeight(target);
    local.copy(aim).sub(pivot);
    const d = Math.hypot(local.x, local.z);
    if (d > spec.range || d <= spec.barrel) return false;
    const pitch = Math.atan2(local.y,d) / DEGREE;
    if (pitch < spec.elevation.min || pitch > spec.elevation.max ||
        trace && this.combat.ai.sight.traceSolid(pivot, aim, entry.trace)) return false;
    entry.toYaw = Math.atan2(local.x,local.z)-mountYaw(entry.slot);
    entry.toPitch = pitch;
    return true;
  }
  aimGun(slot, spec, dt) {
    const { player, input } = this.combat, { camera } = input;
    if (!input.active || input.uiBlocked || player.inventoryOpen) {
      if (spec.draw) slot.pendingShot = 0;
      return false;
    }
    // Use the same centre ray as the handheld gun. A world pick on its own
    // can be behind a nearby soldier and miss because of the camera offset.
    if (input.pointer.inside && input.aimBeam?.perspective && this.combat.frameInput.thirdPerson)
      this.combat.aim.sampleTarget(false, false, local).sub(pivot);
    else if (input.aim.hit) local.copy(input.aim).sub(pivot);
    else if (camera) {
      const c = Math.cos(camera.elevation);
      local.set(-Math.sin(camera.yaw) * c, -Math.sin(camera.elevation), -Math.cos(camera.yaw) * c);
    } else return false;
    const dx = local.dot(this.frame.right), dz = local.dot(this.frame.forward);
    slot.aimYaw = Math.atan2(dx, dz);
    slot.climb *= Math.exp(-dt / spec.recoil.settle);
    const pitch = Math.atan2(local.dot(this.frame.up), Math.hypot(dx, dz)) + slot.climb;
    slot.aimElevation = Math.min(spec.elevation.max, Math.max(pitch, lowestElevation(spec, slot.aimYaw)) / DEGREE);
    // Show the actual line at the picked range when the cab stops the
    // barrel. The operator can still look down over the edge of the bed.
    const landing = this.combat.aim.landing;
    if (landing && Math.abs(slot.aimElevation * DEGREE - pitch) > .002) {
      const point = this.gunDirection(slot).multiplyScalar(local.length()).add(pivot);
      landing.x = point.x; landing.y = point.y; landing.z = point.z; landing.shown = true;
    }
    const trigger = input.buttons.has(0) || input.singleFire || input.clicks.some(click => click.button === 0);
    if (!spec.draw) return slot.nextShot <= 1e-8 && trigger;
    // Buffer a tap through the hatch opening. A held burst stops on release,
    // with a short ready period before the arms and muzzle fold away.
    slot.pendingShot = trigger && slot.draw < 1 ? spec.draw+spec.linger : Math.max(0,slot.pendingShot-dt);
    if (trigger || slot.pendingShot || input.buttons.has(2)) slot.hold = spec.linger;
    if (slot.draw < 1 || slot.nextShot > 1e-8 || Math.abs(slot.aimYaw) > spec.arc) return false;
    if (!trigger && !slot.pendingShot) return false;
    slot.pendingShot = 0;
    return true;
  }
  // No target: it turns clockwise seen from above (yaw going down: a yaw up
  // turns +z toward +x, counter-clockwise) and its barrel goes back to level.
  sweep({ slot, cover, attack: { spec } }, dt) {
    const { idle } = spec;
    slot.aimYaw = angleDelta(0, slot.aimYaw - idle.yaw * DEGREE * dt);
    const level = (idle.elevation ?? spec.rest ?? spec.elevation.min) * DEGREE, pitchStep = (idle.pitch ?? 0) * DEGREE * dt;
    let elevation = slot.aimElevation * DEGREE;
    elevation += Math.max(-pitchStep, Math.min(pitchStep, level - elevation));
    slot.aimElevation = Math.min(spec.elevation.max * DEGREE, Math.max(elevation, lowestElevation(spec, slot.aimYaw))) / DEGREE;
    if (cover) combatEvent(this.combat, "cover.aim", combatId(this.combat, slot), slot.aimYaw, slot.aimElevation);
  }
  gunDirection(slot) {
    const heading = slot.aimYaw, elevation = slot.aimElevation * DEGREE, level = Math.cos(elevation);
    return direction.copy(this.frame.forward).multiplyScalar(Math.cos(heading) * level)
      .addScaledVector(this.frame.right, Math.sin(heading) * level).addScaledVector(this.frame.up, Math.sin(elevation));
  }
  fireGun(entry) {
    const { combat } = this, { slot, attack } = entry, { spec } = attack, owner = combat.player;
    // Apply the bed's local pitch and roll to the muzzle and the shot
    // after aiming, in the same order as the gun model.
    if (!entry.cover && !spec.draw && vehicleShake(slot, shake)) {
      tilt(this.frame.up, this.frame.forward, shake.x);
      tilt(this.frame.right, this.frame.up, shake.z);
      mountPoint(slot, spec, pivot, this.frame);
    }
    muzzle.copy(pivot).addScaledVector(this.gunDirection(slot), spec.barrel);
    const rules = entry.rounds, resolver = combat.shotResolution;
    const shot = resolver.prepareShot({ shooter: owner, muzzle, breechAt: pivot, ignore: entry.body, rules,
      policy: ballisticsOf(combat.ai.map).exact ? SHOT_POLICIES.playerExact : SHOT_POLICIES.player, weaponKind: spec.gun });
    // Fixed support ranges are in world metres, independent of camera zoom.
    if (spec.range) shot.reach = spec.range;
    resolver.resolvePellet(shot, scatterInCone(direction, spec.scatter), 0);
    resolver.finishShot(shot);
    if (!entry.cover) {
      // Only a gunner feels the climb in the camera.
      const kick = combat.aim.anglesKick && rulesOf(combat.ai.map).angleRecoil?.mounted;
      if (kick) combat.aim.angle.shot(kick, 1, random);
      else slot.climb += spec.recoil.kick * DEGREE;
      combatEvent(combat, "weapon.sentryShot", entry.vehicleIndex, rules.ammoKind);
    }
    emitGunshot(combat.ai.sounds, muzzle, rules, owner, spec.gun);
    combat.ai.audio.weapon?.("shot", spec.launchSound ?? spec.gun, 1, muzzle);
    return true;
  }
}

export const sentryRounds = (spec, map) => sentryGunRules(spec, rulesOf(map).weaponRules);

const enemyPosition = enemy => enemy.alive ? enemy.position : OUTSIDE;
const OUTSIDE = Object.freeze({ x: Infinity, z: Infinity });
