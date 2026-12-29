import { angleDelta } from "../../engine/lib/math/scalar.js";

// reedline.enemy.facing: a per-frame record of every walking enemy's body
// facing (its yaw) against where it actually went (its position step), for
// the rule that a soldier faces where it walks, or faces its target and
// steps with a strafe/back clip (rules/ai/enemy/facing.js). Flying bodies
// (a movement clearance: the air drones) are left out. Main-thread raids only
// (?mainthread or ?manual-clock): it reads the rule actors.
//   reedline.enemy.facing.start()   begin (clears)
//   reedline.enemy.facing.report()  { moving, backwards, steps, backSteps, byWhy, byUnit, examples }
//   reedline.enemy.facing.stop()
// Where it went is its step over the last WINDOW frames (a quarter second,
// what the eye follows; a tread back and forth in place nets nothing). A
// frame counts as moving at 0.5 m/s or more over it; as backwards when the
// facing and that step disagree by more than 90 degrees. steps / backSteps:
// frames of its own step (no push alone), and those that went back off its
// facing that frame. `why` is the
// enemy's own facing reason (enemy.faceWhy) with its state and mover.
const MOVING = 0.5, OFF = Math.PI / 2, EXAMPLES = 40, WINDOW = 15;

export function enemyFacingRecorder(raid) {
  let ai = null, original = null, cues = null, dt = 1 / 60, rows = null;
  const last = new Map();
  // What moved it this frame: its own step (the AI's motion), or a push from
  // outside it (bodies kept apart, a hit's knock) with no step of its own.
  const mover = (e) => !(e.actualMovementSpeed > MOVING / 2) ? (e.forced ? "knocked" : "pushed")
    : e.committedMotion ? "committed" : e.crowdYield || e.yieldedThisFrame ? "yield"
      : e.combatAdvance?.phase === "moving" ? "advance" : "route";
  function sample() {
    for (const e of ai.enemies) {
      if (!e.alive || (e.profile.movement ?? e.bodyProfile?.movement)?.clearance) { last.delete(e); continue; }
      const p = e.position;
      let track = last.get(e);
      if (!track) last.set(e, track = { xs: new Float64Array(WINDOW), zs: new Float64Array(WINDOW), n: 0 });
      const k = track.n % WINDOW, full = track.n >= WINDOW, ox = track.xs[k], oz = track.zs[k];
      const before = (track.n + WINDOW - 1) % WINDOW, sx = p.x - track.xs[before], sz = p.z - track.zs[before];
      track.xs[k] = p.x; track.zs[k] = p.z; track.n++;
      if (!full) continue;
      // A step of its own this frame that went back off its facing (its legs walk it backwards).
      if (e.actualMovementSpeed > MOVING && Math.hypot(sx, sz) / dt > MOVING) {
        rows.steps++;
        if (Math.abs(angleDelta(e.yaw, Math.atan2(sx, sz))) > OFF) rows.backSteps++;
      }
      const dx = p.x - ox, dz = p.z - oz, speed = Math.hypot(dx, dz) / (WINDOW * dt);
      if (speed < MOVING || e.arrival) continue;
      rows.moving++;
      const off = Math.abs(angleDelta(e.yaw, Math.atan2(dx, dz)));
      const unit = e.profile.unit ?? e.route.role;
      const u = rows.byUnit[unit] ||= { moving: 0, backwards: 0 };
      u.moving++;
      if (off <= OFF) continue;
      rows.backwards++; u.backwards++;
      const why = `${e.state}/${e.faceWhy ?? "?"}/${mover(e)}${e.canSee ? "/sees" : ""}`;
      rows.byWhy[why] = (rows.byWhy[why] ?? 0) + 1;
      if (rows.examples.length < EXAMPLES) rows.examples.push({ id: e.id, unit, why, off: Math.round(off * 57.3),
        speed: Math.round(speed * 100) / 100, at: { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 } });
    }
  }
  return {
    start() {
      ai = raid().ai;
      if (!original) {
        original = ai.update; cues = ai.updateCues;
        ai.update = function (step, ...rest) { dt = step || dt; return original.call(this, step, ...rest); };
        ai.updateCues = function (...args) { if (rows) sample(); return cues.apply(this, args); };
      }
      rows = { moving: 0, backwards: 0, steps: 0, backSteps: 0, byWhy: {}, byUnit: {}, examples: [] };
      last.clear();
      return true;
    },
    report() { return rows && JSON.parse(JSON.stringify(rows)); },
    stop() {
      if (original) { ai.update = original; ai.updateCues = cues; original = cues = null; }
      const out = this.report(); rows = null; return out;
    },
  };
}
