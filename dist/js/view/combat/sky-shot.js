import { Vector3 } from "three";
import { CALLS } from "../../content/calls.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { skyFire, skyFlight } from "../../rules/combat/call-casts.js";
import { SkyLine } from "./sky-line.js";

// A call's shot from the sky (content/calls.js sky: Sion's snipe; user
// 2026-12-12: from high above a laser aims, then it shoots; no sniper HUD),
// in a game whose calls happen in the world (rules callsInWorld). Until she
// fires (skyFire) her laser from a point in the sky comes onto the target
// (its aim height, cast.aim) and stays on it, a glowing dot where it touches;
// then it is off and her round comes down the same line: the game's own
// tracer and impact (tracer-effects.js), landing at castSeconds, drawn as a
// streak along the line, and the line it came down glows on for
// TRAIL.seconds after. Laser and streak keep their width on screen at any
// distance (sky-line.js), seen through fog, in the sky and on the beacon's
// pillar (a white core in a deep red glow). One laser and one streak per call
// with a sky shot, made at load, never in a raid.
const LASER = { width: 9, core: 0.4, world: 0.03, dot: 18, pull: 0.7, glow: 0xd8002a, hot: 0xfff2f4 };
// streak: length m of the round's streak behind it (the whole way it came, at most).
const STREAK = { width: 8, core: 0.4, world: 0.03, glow: 0xffa040, hot: 0xffffff, tail: 1, length: 24 };
const TRAIL = { width: 5, core: 0.3, world: 0.02, glow: 0xffb0bc, hot: 0xffffff, seconds: 0.5 };
const NONE = { point: null };
const clamp = (v) => Math.min(1, Math.max(0, v));
const easeOut = (u) => 1 - (1 - u) ** 3;

export class SkyShots {
  // tracers: the combat's (tracer-effects.js).
  constructor(scene, tracers, players = 1) {
    this.tracers = tracers;
    this.shots = new Map();
    this.fading = new Set();
    this.pool = new EffectPool(() => this.build(scene), players * Object.values(CALLS).filter(call => call.sky).length, { fixed: true });
    this.built = [...this.pool.free];
  }
  build(scene) {
    // round: a projectile as the tracers take one, its impact the one on an actor.
    return { laser: new SkyLine(scene, LASER), streak: new SkyLine(scene, STREAK), side: { x: 0, z: 0 },
      flying: false, seen: false, trail: 0, hit: { point: new Vector3(), target: true },
      round: { position: new Vector3(), direction: new Vector3(), travelled: 0, visual: null,
        shot: { rules: { ammoKind: null }, policy: { tracerHitMode: "any-actor" } } } };
  }
  // casts: the support state's (support-calls.js); camera: the view's.
  update(dt, casts, camera) {
    for (const shot of this.shots.values()) shot.seen = false;
    for (const c of casts) {
      if (!c.call.sky) continue;
      let shot = this.shots.get(c.id);
      if (!shot) {
        shot = this.pool.take() ?? this.reclaim();
        if (!shot) continue;
        this.shots.set(c.id, shot);
        this.start(shot, c, camera);
      }
      shot.seen = true;
      const fire = skyFire(c.call);
      if (c.age < fire) this.aim(shot, c, camera);
      else if (!c.fired) this.fly(shot, c, (c.age - fire) / skyFlight(c.call), camera);
      else this.land(shot, c, camera);
    }
    for (const [id, shot] of this.shots) if (!shot.seen) {
      shot.laser.hide();
      if (shot.flying) this.end(shot, NONE, false);
      this.shots.delete(id);
      if (shot.trail > 0) this.fading.add(shot);
      else this.release(shot);
    }
    for (const shot of this.fading) if (!this.glow(shot, dt, camera)) {
      this.fading.delete(shot);
      this.release(shot);
    }
    for (const shot of this.shots.values()) if (shot.trail > 0) this.glow(shot, dt, camera);
  }
  // The sky point: above the target, leaning away from the camera and to
  // the side; the laser comes on from that side.
  start(shot, c, camera) {
    const { height, lean, slant = 0, sweep } = c.call.sky, from = camera.position;
    let x = c.at.x - from.x, z = c.at.z - from.z;
    const d = Math.hypot(x, z) || 1;
    x /= d; z /= d;
    shot.laser.start.set(c.at.x + (x * lean + z * slant) * height, c.at.y + height, c.at.z + (z * lean - x * slant) * height);
    shot.side.x = z * sweep; shot.side.z = -x * sweep;
    shot.trail = 0;
    shot.streak.hide();
  }
  aim(shot, c, camera) {
    const slide = 1 - easeOut(clamp(c.age / c.call.sky.settle));
    shot.laser.end.set(c.at.x + shot.side.x * slide, c.at.y + c.aim, c.at.z + shot.side.z * slide);
    shot.laser.show(camera);
  }
  // The round u of the way down, its target followed as it moves.
  fly(shot, c, u, camera) {
    const { round, laser, streak } = shot, origin = laser.start;
    laser.hide();
    if (!shot.flying) {
      shot.flying = true;
      this.tracers.beginProjectileVisual(round);
    }
    round.direction.set(c.at.x, c.at.y + c.aim, c.at.z).sub(origin);
    const length = round.direction.length();
    round.travelled = length * clamp(u);
    round.direction.normalize();
    round.position.copy(origin).addScaledVector(round.direction, round.travelled);
    this.tracers.updateProjectileVisual(round);
    streak.look(STREAK);
    streak.end.copy(round.position);
    streak.start.copy(round.position).addScaledVector(round.direction, -Math.min(STREAK.length, round.travelled));
    streak.show(camera);
  }
  land(shot, c, camera) {
    if (!shot.flying) return;
    shot.hit.point.set(c.at.x, c.at.y + c.aim, c.at.z);
    this.end(shot, shot.hit, true);
    shot.streak.look(TRAIL);
    shot.streak.start.copy(shot.laser.start);
    shot.streak.end.copy(shot.hit.point);
    shot.trail = TRAIL.seconds;
    shot.streak.show(camera);
  }
  end(shot, hit, impact) {
    shot.flying = false;
    this.tracers.endProjectileVisual(shot.round, hit, impact);
  }
  // The line the round came down glows on and fades; false once gone.
  glow(shot, dt, camera) {
    shot.trail = Math.max(0, shot.trail - dt);
    shot.streak.show(camera, (shot.trail / TRAIL.seconds) ** 2);
    return shot.trail > 0;
  }
  // A shot whose line still fades, taken for a new call.
  reclaim() {
    for (const shot of this.fading) {
      this.fading.delete(shot);
      this.release(shot);
      return this.pool.take();
    }
    return null;
  }
  release(shot) {
    shot.streak.hide();
    this.pool.release(shot);
  }
  dispose() {
    for (const shot of this.built) { shot.laser.dispose(); shot.streak.dispose(); }
  }
}
