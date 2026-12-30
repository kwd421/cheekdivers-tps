import { loadTier } from "../../rules/inventory/items.js";
import { readMoveCommand, breaksSprint } from "../../rules/game/move-command.js";
import { movementSpeed, paceStep, limitPace } from "../../rules/simulation/player-stamina.js";
import { weaponMovement } from "../../rules/simulation/weapon-rules.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { angleDelta, clamp, lerp } from "../../engine/lib/math/scalar.js";
import { ACTOR_ROW } from "../../rules/simulation/actor-snapshot.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { chassisContact, chassisPose } from "../../rules/ai/body-separation.js";

const HISTORY = 128;
const row = ACTOR_ROW;

// Keep the host's sample spacing through small variations in network delay.
// A long pause is a new timeline, not a backlog to play in slow motion.
export function sampleTime(last, time, elapsed) {
  if (!(elapsed > last.elapsed)) return time;
  const expected = last.time + (elapsed - last.elapsed) * 1000;
  return Math.max(last.time, Math.abs(time - expected) < 50 ? lerp(expected, time, .08) : time);
}

// Actor and vehicle packets arrive independently. Reuse each history's
// own pair and stop at its last sample when the next packet is late.
export function sampleAt(history, at) {
  const { samples, head } = history, n = samples.length;
  while (history.first + 1 < head && samples[(history.first + 1) % n].time <= at) history.first++;
  const pair = history.pair ??= {};
  const a = pair.a = samples[history.first % n];
  const b = pair.b = samples[Math.min(history.first + 1, head - 1) % n];
  pair.t = clamp((at - a.time) / Math.max(1, b.time - a.time), 0, 1);
  return pair;
}

// Vehicles arrive on the reliable state stream, independently from actor
// deltas. Keep copies: the next decode reuses the same vehicle records.
export class VehicleMotion {
  constructor(vehicle, capacity) {
    this.vehicle = vehicle;
    const parts = () => ({ lifts: new Float32Array(vehicle.spec.wheels?.length ?? 0),
      doors: new Float32Array(vehicle.spec.doors?.length ?? 0) });
    this.samples = Array.from({ length: capacity }, parts);
    this.draw = { spec: vehicle.spec, ...parts() };
    this.first = this.head = 0;
  }
  push(v, time, elapsed) {
    const size = this.samples.length;
    const last = this.samples[(this.head + size - 1) % size];
    // Start a deployment immediately. Keep the last part of the fall
    // in the same history as wheel contact and the following rebound.
    if (v.stowed || last.stowed || (v.carried && !last.carried) || last.occupied !== v.occupied ||
      last.broken !== v.broken || time - last.time > 250 ||
      (v.x - last.x) ** 2 + (v.z - last.z) ** 2 + (v.y - last.y) ** 2 > 36) this.first = this.head;
    else if (v.occupied) time = sampleTime(last, time, elapsed);
    const s = this.samples[this.head++ % size];
    s.elapsed = elapsed;
    s.time = time; s.stowed = v.stowed; s.carried = v.carried; s.occupied = v.occupied; s.broken = v.broken;
    s.x = v.x; s.y = v.y; s.z = v.z; s.yaw = v.yaw;
    for (let i = 0; i < s.lifts.length; i++) s.lifts[i] = v.lifts?.[i] ?? 0;
    for (let i = 0; i < s.doors.length; i++) s.doors[i] = v.doors?.[i] ?? 0;
    s.pitch = v.pitch; s.roll = v.roll; s.steer = v.steer; s.speed = v.speed; s.braking = v.braking;
    s.impact = v.impact ?? 0; s.shakeTime = v.shakeTime; s.starting = v.starting; s.engineOn = v.engineOn;
    s.aimYaw = v.aimYaw ?? 0; s.aimElevation = v.aimElevation ?? this.draw.spec.sentry?.rest ?? 0;
    this.first = Math.max(this.first, this.head - size);
  }
  display(query, at) {
    if (!this.head || this.vehicle.stowed) return;
    const { a, b, t } = sampleAt(this, at), d = this.draw;
    this.vehicle.displayPose = d;
    d.carried = a.carried; d.braking = a.braking;
    // The latest packet can already contain the landing impulse while
    // this guest is still drawing the descent.
    d.impact = a.carried ? 0 : lerp(a.impact, b.impact, t);
    d.shakeTime = a.shakeTime == null ? undefined : lerp(a.shakeTime, b.shakeTime ?? a.shakeTime, t);
    d.starting = a.starting; d.engineOn = a.engineOn;
    for (let i = 0; i < d.lifts.length; i++) d.lifts[i] = lerp(a.lifts[i], b.lifts[i], t);
    for (let i = 0; i < d.doors.length; i++) d.doors[i] = lerp(a.doors[i], b.doors[i], t);
    d.speed = lerp(a.speed, b.speed, t);
    d.steer = lerp(a.steer, b.steer, t);
    d.aimYaw = a.aimYaw + angleDelta(a.aimYaw, b.aimYaw) * t;
    d.aimElevation = lerp(a.aimElevation, b.aimElevation, t);
    const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t);
    const yaw = a.yaw + angleDelta(a.yaw, b.yaw) * t;
    const pitch = a.pitch + angleDelta(a.pitch, b.pitch) * t, roll = a.roll + angleDelta(a.roll, b.roll) * t;
    if (x === d.x && y === d.y && z === d.z && yaw === d.yaw && pitch === d.pitch && roll === d.roll) return;
    d.x = x; d.y = y; d.z = z; d.yaw = yaw; d.pitch = pitch; d.roll = roll;
    query.poseVehicleView(this.vehicle, d);
  }
}

export class MovementPrediction {
  constructor() {
    this.history = Array.from({ length: HISTORY }, () => ({ seq: -1 }));
    this.position = new Vec3(); this.correction = new Vec3();
    this.feet = new Vec3(); this.chassis = {};
    this.command = {}; this.rateState = {};
    // The run's velocity under the game's pace (rules pace), as the host's PlayerController keeps it.
    this.velocity = { x: 0, z: 0 };
    this.head = 0; this.tail = 0; this.ack = 0;
  }
  enabled(player) {
    return !player.dead && !player.inventoryOpen && !player.vehicle && !player.rolling && !player.remoteForced && !player.operating;
  }
  advance(mode, input, seq, dt) {
    // Integrate every draw. Only the accumulated displacement since the
    // previous command goes into the replay window for this sequence.
    let move = this.history[(this.head + HISTORY - 1) % HISTORY];
    if (this.head === this.tail || move.seq !== seq) {
      if (this.head - this.tail === HISTORY) this.tail++;
      move = this.history[this.head++ % HISTORY];
      move.seq = seq; move.dx = move.dz = 0;
    }
    const player = mode.player;
    const command = readMoveCommand(input, this.command, input.movement?.yaw ?? mode.render.yaw), length = Math.hypot(command.x, command.z);
    move.height = player.crouched ? 1.79 : 1.91;
    const pace = rulesOf(mode.map).pace, v = this.velocity;
    // Subframes still carry the physical WASD keys. On release the next
    // capture drops the old held directions before walking can resume.
    if (mode.paused || mode.mission?.view?.tool || input.working ||
        !this.enabled(player) || input.pressed.has("Space") || input.pressed.has("KeyF")) { v.x = v.z = 0; return; }
    if (!length && !(pace && (v.x || v.z))) return;
    const aiming = input.buttons.has(2), active = mode.combat.active;
    const sprint = (player.sprintToggle || command.sprint && !rulesOf(mode.map).movement?.sprintToggle) && !breaksSprint(input) && !player.crouched && !player.healing && !aiming &&
      !player.exhausted && player.stamina > 3;
    const tier = loadTier(mode.session.weight, mode.session.carryLimit);
    this.rateState.sprinting = sprint; this.rateState.painTime = player.painTime; this.rateState.movement = rulesOf(mode.map).movement ?? null;
    const rate = movementSpeed(this.rateState, tier, player.crouched, player.healing,
      aiming, weaponMovement(active), this.position, mode.map.slowZones) / (length || 1);
    const tx = command.x * rate, tz = command.z * rate;
    if (pace) paceStep(v, tx, tz, pace, dt);
    const dx = (pace ? v.x : tx) * dt, dz = (pace ? v.z : tz) * dt;
    move.dx += dx; move.dz += dz;
    const { x, z } = this.position;
    this.move(mode.query, dx, dz, move.height);
    if (pace) limitPace(v, Math.hypot(this.position.x - x, this.position.z - z), Math.hypot(dx, dz));
  }
  move(query, dx, dz, height) {
    if (dx || dz) this.position.copy(query.resolveMove(this.position, dx, dz, 0.46, height));
  }
  reconcile(mode, data, ack) {
    const offset = mode.player.snapshotRow, current = this.position;
    const oldX = current.x + this.correction.x, oldY = current.y + this.correction.y, oldZ = current.z + this.correction.z;
    current.set(data[offset], data[offset + 1], data[offset + 2]);
    while (this.tail < this.head && this.history[this.tail % HISTORY].seq <= ack) this.tail++;
    const enabled = this.enabled(mode.player) && data[offset + row.pose] !== 3 && data[offset + row.alive];
    if (enabled) for (let i = this.tail; i < this.head; i++) {
      const move = this.history[i % HISTORY];
      this.move(mode.query, move.dx, move.dz, move.height);
    }
    // A door transition isn't walking error. Carrying it into prediction
    // pushes the driver through the chassis a second time on exit.
    if (!this.initialized || !this.walking || !enabled || Math.hypot(oldX - current.x, oldZ - current.z) > 1.5) this.correction.set(0, 0, 0);
    else this.correction.set(oldX - current.x, oldY - current.y, oldZ - current.z);
    this.walking = enabled;
    this.initialized = true; this.ack = ack;
  }
  display(target, offset, dt, mode) {
    // An acknowledgement rounds movement to the host tick and to centimetres.
    // Correct small clock/rounding differences gently, contacts promptly.
    const error = this.correction.length();
    const fade = Math.exp(-dt * (4 + 12 * clamp((error - .06) / .18, 0, 1))), p = this.position;
    this.correction.x *= fade; this.correction.y *= fade; this.correction.z *= fade;
    // Correct the local walk against the same hull the guest sees. Replaying
    // unacknowledged inputs otherwise walks through it on every host update.
    const feet = this.feet.copy(p).add(this.correction), height = mode.player.crouched ? 1.79 : 1.91;
    for (const enemy of mode.ai.enemies) {
      const spec = enemy.profile?.chassis, i = enemy.snapshotRow;
      if (!spec || mode.snapshot.header.ids[i / row.length] !== enemy.id || !target[i + row.alive] || !target[i + row.visible]) continue;
      const box = chassisPose(this.chassis, spec, target[i], target[i + 1], target[i + 2], target[i + row.yaw]);
      const hit = chassisContact(box, feet, .46, height);
      if (!hit || hit.depth < 1e-6) continue;
      feet.copy(mode.query.resolveMove(feet, hit.x * hit.depth, hit.z * hit.depth, .46, height));
      p.copy(feet).sub(this.correction);
    }
    target[offset] = feet.x; target[offset + 1] = feet.y; target[offset + 2] = feet.z;
  }
}
