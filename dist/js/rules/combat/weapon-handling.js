import { random as simulationRandom } from "../simulation/context.js";
import { weaponTable } from "../../content/weapons.js";
import { pelletFrame } from "../simulation/combat-math.js";
// Each gun's spread row (its definition's handling, content/weapons.js).
const HANDLING_REFERENCES = Object.freeze(weaponTable("handling"));

const clamp01 = value => Math.min(1, Math.max(0, value));
// A drawn weapon's circle opens from aimed to hip spread over this long (s,
// ours) after a shot or letting go; it closes with the draw itself.
const DRAW_OPEN_SECONDS = 0.05;
const lerp = (a, b, t) => a + (b - a) * t;
const moveTowards = (value, target, step) => value < target
  ? Math.min(target, value + step) : Math.max(target, value - step);

export function resolveWeaponHandling(kind, mods, scatter) {
  const reference = HANDLING_REFERENCES[kind];
  if (scatter) {
    // The field defaults to two cycles of hold, then .6 gains per cycle.
    const { recoverAfterCycles = 2, ...band } = scatter;
    band.recover ??= .6;
    band.scale = 1;
    return { basis: "hd1", adsSeconds: (reference?.adsSeconds ?? .5) / mods.aimSpeed,
      hip: band, ads: { ...band, scale: mods.adsSpread }, shotAngle: scatter.fan,
      fixedFan: Boolean(scatter.fan), recoverAfterCycles };
  }
  if (!reference) return null;
  // Existing REEDLINE modifiers, not the original conversion modules:
  // ADS accuracy multiplies the whole ADS angular scale exactly once.
  return Object.freeze({
    ...reference,
    adsSeconds: reference.adsSeconds / mods.aimSpeed,
    ads: Object.freeze({
      ...reference.ads,
      scale: reference.ads.scale * mods.adsSpread,
    }),
  });
}

// A shotgun's whole pellet fan (degrees); 0 for single-bullet guns.
export function pelletFanWidth(rules, ads) {
  return rules.pellets > 1 ? (rules.handling?.shotAngle || 0) * (ads > 0.5 && !rules.handling?.fixedFan ? 0.5 : 1) : 0;
}
// Pellet i's yaw offset (degrees) across the fan; 0 for single-bullet guns.
export function pelletFanDegrees(rules, ads, i) {
  const fan = pelletFanWidth(rules, ads);
  return fan > 0 ? -fan / 2 + i * fan / (rules.pellets - 1) : 0;
}

export function composeScatter(rules, ads) {
  const profile = rules.handling, a = clamp01(ads);
  const base = lerp(profile.hip.base * profile.hip.scale,
    profile.ads.base * profile.ads.scale, a);
  const max = lerp(profile.hip.max * profile.hip.scale,
    profile.ads.max * profile.ads.scale, a);
  const grow = lerp(profile.hip.grow * profile.hip.scale,
    profile.ads.grow * profile.ads.scale, a);
  return {
    base, max, grow,
    // Duckov ItemAgent_Gun.ScatterRecover: coefficient x grow x ShootSpeed.
    // The gun's reference ShootSpeed (equal to 1 / its cycle).
    recover: lerp(profile.hip.recover, profile.ads.recover, a) * grow * (profile.shootSpeed ?? 1 / rules.cycle),
  };
}

export function sampleScatterYaw(scatterDegrees, random = simulationRandom) {
  return (random() - 0.5) * scatterDegrees * Math.PI / 180;
}
// A shotgun's fixed pellet pattern, as most third-person shooters fire theirs
// (rules.pattern: { rings: [[count, degrees], ...], jitter }): rings of
// pellets evenly round the shot's axis, `degrees` off it, the whole turned by
// `turn` (rad, one draw a shot), each pellet moved by up to `jitter` degrees.
// Pellet i takes the rings in order. Turns `direction` (a unit Vec3) in place.
export function patternDirection(direction, pattern, i, turn, random = simulationRandom) {
  const rings = pattern.rings, total = rings.reduce((n, [count]) => n + count, 0), k = i % total;
  let ring = 0, first = 0;
  while (k >= first + rings[ring][0]) first += rings[ring++][0];
  const [count, degrees] = rings[ring], around = turn + (k - first) / count * Math.PI * 2;
  const jitter = Math.sqrt(random()) * (pattern.jitter ?? 0), way = random() * Math.PI * 2;
  const right = degrees * Math.cos(around) + jitter * Math.cos(way), up = degrees * Math.sin(around) + jitter * Math.sin(way);
  const { pelletRight, pelletUp } = pelletFrame(direction);
  return direction.addScaledVector(pelletRight, Math.tan(right * Math.PI / 180))
    .addScaledVector(pelletUp, Math.tan(up * Math.PI / 180)).normalize();
}
// The whole width (degrees) a pellet pattern covers; 0 without one.
export const patternWidth = pattern => pattern
  ? 2 * (Math.max(...pattern.rings.map(([, degrees]) => degrees)) + (pattern.jitter ?? 0)) : 0;

// A random direction inside the round cone `coneDegrees` wide about a unit
// direction (a Vec3, turned in place), even over the cone's disc: the same
// spread up and down as sideways.
export function scatterInCone(direction, coneDegrees, random = simulationRandom) {
  return coneSample(direction, coneDegrees, random(), random());
}
// Reapply a pending shot's draw to a new bearing after a friendly
// crosses the sight line. Waiting must not roll a better shot.
export function coneSample(direction, coneDegrees, radial, turn) {
  const tilt = Math.sqrt(radial) * coneDegrees / 2 * Math.PI / 180, around = turn * Math.PI * 2,
    { pelletRight, pelletUp } = pelletFrame(direction), side = Math.sin(tilt);
  return direction.multiplyScalar(Math.cos(tilt))
    .addScaledVector(pelletRight, Math.cos(around) * side)
    .addScaledVector(pelletUp, Math.sin(around) * side).normalize();
}

// Shared mutable weapon spread/ADS state; no input, camera or actor dependency.
export class AngularSpreadState {
  constructor() {
    this.ads = 0;
    // A drawn weapon's (rules.drawDamage) draw: fills with aiming like ads
    // but alone starts over each shot, so the sight and zoom hold still.
    // Its effect (drawn) follows it linearly (user 2026-11-04).
    this.draw = 0;
    this.scatterDegrees = 0;
  }
  get drawn() { return this.draw; }
  reset(rules, ads = 0) {
    this.ads = clamp01(ads);
    this.draw = 0;
    this.scatterDegrees = composeScatter(rules, this.ads).base;
  }
  update(dt, aiming, rules, loaded = true, shotAge = Infinity) {
    const seconds = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    // UpdateGun in pinned ItemAgent_Gun.cs 641–652 uses the entering ADS
    // value for the upper clamp/recovery, then advances ADS.
    const composed = composeScatter(rules, this.ads);
    // Hold the authored spread gain between consecutive rounds.
    const delay = (rules.handling.recoverAfterCycles ?? 0) * (rules.cycle ?? 0);
    const recovery = Math.max(0, Math.min(seconds, shotAge + seconds - delay));
    this.scatterDegrees = Math.min(this.scatterDegrees, composed.max);
    this.scatterDegrees = moveTowards(this.scatterDegrees, composed.base,
      recovery * composed.recover * (this.scatterDegrees < composed.base ? 6 : 1));
    const entryRate = 1 / rules.handling.adsSeconds;
    this.ads = moveTowards(this.ads, aiming ? 1 : 0,
      seconds * (aiming ? entryRate : Math.max(entryRate, 4)));
    this.draw = aiming && loaded ? moveTowards(this.draw, 1, seconds * entryRate) : 0;
    // A drawn weapon's spread is its draw: slack it is the hip spread, fully
    // drawn the aimed one, so the closing circle shows the damage too. It
    // spreads open over DRAW_OPEN_SECONDS rather than jumping.
    if (rules.drawDamage) {
      const target = composeScatter(rules, this.drawn).base,
        span = composeScatter(rules, 0).base - composeScatter(rules, 1).base;
      this.scatterDegrees = target < this.scatterDegrees ? target
        : moveTowards(this.scatterDegrees, target, seconds * span / DRAW_OPEN_SECONDS);
    }
  }
  shot(rules) {
    this.draw = 0;
    if (rules.drawDamage) return; // its circle opens with the draw (update)
    const composed = composeScatter(rules, this.ads);
    this.scatterDegrees = Math.min(composed.max,
      Math.max(composed.base, this.scatterDegrees + composed.grow));
  }
  snapshot(rules) {
    return { version: 1, basis: rules.handling.basis,
      ads: this.ads, scatterDegrees: this.scatterDegrees };
  }
  restore(data, rules) {
    this.reset(rules);
    if (!data || data.version !== 1 || data.basis !== rules.handling.basis ||
        !Number.isFinite(data.ads) || data.ads < 0 || data.ads > 1 ||
        !Number.isFinite(data.scatterDegrees) || data.scatterDegrees < 0) return false;
    this.ads = data.ads;
    // Below-base state is legitimate during ADS release; never snap it upward.
    this.scatterDegrees = Math.min(data.scatterDegrees, composeScatter(rules, this.ads).max);
    return true;
  }
}
