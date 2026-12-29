// Gun kick in angles, for a camera that turns with the mouse (rules
// angleRecoil; content/combat/tps-recoil.js): a gun family's spray pattern is
// a sequence of per-shot (up, right) degrees, with a little jitter on top.
// The gun leads: each shot moves the aim at once (lead), and the camera eases
// after it (follow), so the view reads as the gun climbing, not snapping.
// Pulling the mouse against the kick pays it off; once the trigger has been
// let go for `recoveryDelay` s, what is still owed eases back to where the
// player held (and the camera with it).
const DEG = Math.PI / 180;

export class AngleRecoil {
  constructor() {
    // kick: owed since the player last held (rad, up and right positive);
    // taken: the camera's share of it so far; step: this frame's camera turn.
    this.kick = { pitch: 0, yaw: 0 };
    this.taken = { pitch: 0, yaw: 0 };
    this.step = { pitch: 0, yaw: 0 };
    this.lead = { pitch: 0, yaw: 0 };
    this.shots = 0;
    this.since = Infinity;
    this.row = null;
  }
  reset() {
    this.kick.pitch = this.kick.yaw = this.taken.pitch = this.taken.yaw = 0;
    this.step.pitch = this.step.yaw = this.lead.pitch = this.lead.yaw = 0;
    this.shots = 0;
    this.since = Infinity;
  }
  // scale: the stance's share (ADS, crouch, pain); random() in [0, 1).
  shot(row, scale, random) {
    if (this.since > row.reset) this.shots = 0;
    const pattern = row.pattern, n = pattern.length, loop = Math.min(row.loop ?? n, n);
    // Past its end the pattern repeats its last `loop` shots.
    const [up, right] = pattern[this.shots < n ? this.shots : n - loop + (this.shots - n) % loop];
    this.kick.pitch += (up + (random() * 2 - 1) * row.jitter) * DEG * scale;
    this.kick.yaw += (right + (random() * 2 - 1) * row.jitter) * DEG * scale;
    this.lead.pitch = this.kick.pitch - this.taken.pitch;
    this.lead.yaw = this.kick.yaw - this.taken.yaw;
    this.shots++;
    this.since = 0;
    this.row = row;
  }
  // movedPitch, movedYaw: the player's own turn this frame (rad). Returns
  // this frame's camera turn (step); lead is the gun's angle past the camera.
  update(dt, movedPitch = 0, movedYaw = 0) {
    const row = this.row, step = this.step;
    step.pitch = step.yaw = 0;
    if (!row) return step;
    this.since += dt;
    this.pay("pitch", movedPitch);
    this.pay("yaw", movedYaw);
    if (this.since > row.recoveryDelay) {
      const owed = Math.hypot(this.kick.pitch, this.kick.yaw);
      if (owed > 0) {
        const k = Math.max(0, owed - row.recovery * DEG * dt) / owed;
        this.kick.pitch *= k;
        this.kick.yaw *= k;
      }
    } else if (row.settle) {
      const k = Math.exp(-dt / row.settle);
      this.kick.pitch *= k;
      this.kick.yaw *= k;
    }
    const k = 1 - Math.exp(-dt / row.follow);
    step.pitch = (this.kick.pitch - this.taken.pitch) * k;
    step.yaw = (this.kick.yaw - this.taken.yaw) * k;
    this.taken.pitch += step.pitch;
    this.taken.yaw += step.yaw;
    this.lead.pitch = this.kick.pitch - this.taken.pitch;
    this.lead.yaw = this.kick.yaw - this.taken.yaw;
    return step;
  }
  // The player turning against the kick: the camera has moved already, so
  // the owed kick and the camera's share both drop by it (never past zero).
  pay(axis, moved) {
    const owed = this.kick[axis];
    if (!moved || !owed || Math.sign(moved) === Math.sign(owed)) return;
    const paid = Math.sign(owed) * Math.min(Math.abs(owed), Math.abs(moved));
    this.kick[axis] -= paid;
    this.taken[axis] -= paid;
  }
}
