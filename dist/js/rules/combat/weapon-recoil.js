import { random as simulationRandom } from "../simulation/context.js";
import { WEAPONS } from "../../content/weapons.js";
// Cursor recoil mapping; the later core/ADS/spread slice is in weapon-handling.js.
// Each gun's recoil row is its definition's (content/weapons.js); pixel/time
// interpretation: pinned duckovsrc 31af938, InputManager.cs 828–903.
export function recoilProfile(kind, mods) {
  const base = { referenceHeight: 1440, adsMultiplier: 1, ...(WEAPONS[kind] || WEAPONS.pistol).recoil };
  return Object.freeze({
    ...base,
    verticalScale: base.verticalScale * mods.recoil,
    horizontalScale: base.horizontalScale * mods.recoil,
  });
}

export function sampleRecoil(profile, ads, viewportHeight, random = simulationRandom) {
  const viewportScale = profile.referenceHeight
    ? Math.max(1, viewportHeight) / profile.referenceHeight : 1;
  const stanceScale = 1 + (profile.adsMultiplier - 1) * ads;
  return {
    vertical: (profile.verticalMin + random() * (profile.verticalMax - profile.verticalMin)) *
      profile.verticalScale * viewportScale * stanceScale,
    horizontal: (profile.horizontalMin + random() * (profile.horizontalMax - profile.horizontalMin)) *
      profile.horizontalScale * viewportScale * stanceScale,
    recoverySpeed: profile.recoveryPixelsPerSecond * viewportScale,
  };
}

// No input/camera/global viewport dependency: one applied displacement, with
// each shot's remaining impulse distributed over a finite application period.
// Recovery returns only the kick the player has not taken back (debt): mouse
// movement against the kick while firing pays it off, and mouse movement past
// a small dead zone (quietDeadZone px, summed since the gun went quiet)
// cancels what is left, so the aim never drifts past where the player holds it.
export class RecoilDisplacement {
  constructor() {
    this.offset = { x: 0, y: 0 };
    this.debt = { x: 0, y: 0 };
    this.lastRaw = null;
    this.quietMoved = 0;
    this.quietDeadZone = 0;
    this.pending = [];
    this.age = Infinity;
    this.recoveryStart = 0;
    this.recoverySpeed = 0;
  }
  reset() {
    this.offset.x = this.offset.y = 0;
    this.debt.x = this.debt.y = 0;
    this.lastRaw = null;
    this.quietMoved = 0;
    this.pending.length = 0;
    this.age = Infinity;
    this.recoveryStart = 0;
    this.recoverySpeed = 0;
  }
  shot(x, y, profile, recoverySpeed, cycleSeconds) {
    // The legacy cap belongs to the finite queued endpoint, not a per-frame
    // radial projection that bends the applied kick differently at each FPS.
    let goalX = this.offset.x, goalY = this.offset.y;
    for (const impulse of this.pending) {
      goalX += impulse.x;
      goalY += impulse.y;
    }
    const endX = goalX + x, endY = goalY + y;
    const length = Math.hypot(endX, endY);
    const maximum = profile.maximumOffset ?? Infinity;
    if (length > maximum) {
      x = endX * maximum / length - goalX;
      y = endY * maximum / length - goalY;
    }
    // Use the actual runtime interval. A source fire-rate constant would make
    // this a hidden hybrid if the effective weapon cadence changes.
    const cycle = Number.isFinite(cycleSeconds) && cycleSeconds > 0
      ? cycleSeconds : profile.applicationSeconds;
    const seconds = Math.max(0, Math.min(profile.applicationSeconds, cycle));
    this.debt.x += x;
    this.debt.y += y;
    this.quietMoved = 0;
    if (seconds > 0) this.pending.push({ x, y, seconds });
    else {
      this.offset.x += x;
      this.offset.y += y;
    }
    this.age = 0;
    this.recoveryStart = profile.recoveryStartSeconds;
    this.recoverySpeed = recoverySpeed;
  }
  update(dt, rawX, rawY, width, height, screen) {
    let remaining = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const moveX = this.lastRaw ? rawX - this.lastRaw.x : 0,
      moveY = this.lastRaw ? rawY - this.lastRaw.y : 0;
    this.lastRaw = { x: rawX, y: rawY };
    const debtLength = Math.hypot(this.debt.x, this.debt.y);
    if (debtLength > 0 && (moveX || moveY)) {
      // Movement against the kick pays that much of it back, at any size
      // (holding the gun down, firing or between shots), on each axis: a
      // sideways correction of the sideways kick counts too.
      this.forgive("x", -moveX);
      this.forgive("y", -moveY);
      // Once the gun is quiet, the mouse really moving (past the dead zone)
      // means the player has taken over: nothing more returns. A slight
      // drift does not count.
      if (!this.pending.length && this.age >= this.recoveryStart) {
        this.quietMoved += Math.hypot(moveX, moveY);
        if (this.quietMoved > this.quietDeadZone) this.debt.x = this.debt.y = 0;
      }
    }
    this.clip(rawX, rawY, width, height, screen);
    // Clip at each application boundary BEFORE any same-frame recovery. A
    // long frame must not recover from kick that was never visibly applied.
    while (remaining > 0 && this.pending.length) {
      let phase = remaining;
      for (const impulse of this.pending) phase = Math.min(phase, impulse.seconds);
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const impulse = this.pending[i];
        const fraction = Math.min(1, phase / impulse.seconds);
        const x = impulse.x * fraction, y = impulse.y * fraction;
        this.offset.x += x;
        this.offset.y += y;
        impulse.x -= x;
        impulse.y -= y;
        impulse.seconds -= phase;
        if (impulse.seconds <= 0) this.pending.splice(i, 1);
      }
      this.age += phase;
      remaining -= phase;
      this.clip(rawX, rawY, width, height, screen);
    }
    const previousAge = this.age;
    this.age += remaining;
    const recoveryStep = Math.max(0,
      remaining - Math.max(this.recoveryStart - previousAge, 0));
    if (this.pending.length || recoveryStep <= 0) return;
    const owed = Math.hypot(this.debt.x, this.debt.y);
    if (owed <= 0) return;
    const step = Math.min(owed, this.recoverySpeed * recoveryStep),
      ux = this.debt.x / owed, uy = this.debt.y / owed;
    this.offset.x -= ux * step;
    this.offset.y -= uy * step;
    this.debt.x -= ux * step;
    this.debt.y -= uy * step;
    this.clip(rawX, rawY, width, height, screen);
  }
  clip(rawX, rawY, width, height, screen) {
    const marginX = Math.min(5, width / 2), marginY = Math.min(5, height / 2);
    const maxX = width - marginX, maxY = height - marginY;
    const anchorX = Math.min(maxX, Math.max(marginX, rawX));
    const anchorY = Math.min(maxY, Math.max(marginY, rawY));
    const x = anchorX + this.offset.x, y = anchorY + this.offset.y;
    screen.x = Math.min(maxX, Math.max(marginX, x));
    screen.y = Math.min(maxY, Math.max(marginY, y));
    this.offset.x = screen.x - anchorX;
    this.offset.y = screen.y - anchorY;
    // Kick the screen edge stopped never happened: it is not owed back
    // either, so recovery returns only the real displacement.
    this.forgive("x", x - screen.x);
    this.forgive("y", y - screen.y);
    // Clipped kick never remains as invisible debt. Cancel only pending
    // components pushing into this edge; an inward/lateral impulse still applies.
    for (const impulse of this.pending) {
      if ((x >= maxX && impulse.x > 0) || (x <= marginX && impulse.x < 0)) {
        this.forgive("x", impulse.x);
        impulse.x = 0;
      }
      if ((y >= maxY && impulse.y > 0) || (y <= marginY && impulse.y < 0)) {
        this.forgive("y", impulse.y);
        impulse.y = 0;
      }
    }
  }
  // Drop kick that was owed back but never applied (never past zero).
  forgive(axis, amount) {
    const owed = this.debt[axis];
    if (!amount || Math.sign(amount) !== Math.sign(owed)) return;
    this.debt[axis] = Math.sign(owed) * Math.max(0, Math.abs(owed) - Math.abs(amount));
  }
}
