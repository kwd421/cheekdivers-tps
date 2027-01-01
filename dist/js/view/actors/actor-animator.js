import { settleNumbers } from "../../engine/lib/object-shape.js";
// Copy a pose before applying presentation overrides without retaining a
// pooled event or leaving fields from a previous pose on the scratch object.
export function copyPoseMotion(out, motion) {
  if (out === motion) return out;
  for (const key in out) if (!Object.hasOwn(motion, key)) delete out[key];
  for (const key in motion) if (Object.hasOwn(motion, key)) out[key] = motion[key];
  return out;
}

const EMPTY = Object.freeze({});
// NPC contact is timed by the windup signal. The drive is shared by the
// weapon's support socket, the holder's stance and unrigged lunges.
export const MELEE_CUE = Object.freeze({ recover: .42 });
const smooth = t => t * t * (3 - 2 * t);
// The guard loads her weight, briefly holds, then accelerates right up
// to contact. On impact the shield checks back first, with a smaller
// counter-swing as the stance settles. x=1 is the actual hit tick.
function strike(x) {
  if (x < .52) return -.52 * smooth(x / .52);
  if (x < .715) return -.52;
  if (x < 1) return -.52 + 1.52 * ((x-.715)/.285) ** 2;
  if (x < 1.055) return 1;
  if (x < 1.22) return .53 + .47 * ((1.22-x)/.165) ** 2;
  if (x < 1.385) return .53 + .24 * smooth((x-1.22)/.165);
  if (x < 1.756) return .77 - .90 * smooth((x-1.385)/.371);
  return -.13 * (1-smooth(Math.min(1,(x-1.756)/.244)));
}
// Keep the firing frame at the rules' muzzle. The next two ticks catch
// the impulse, followed by a slower return and a little overshoot.
export function shotResponse(age) {
  if (!(age > 0 && age < .264)) return 0;
  if (age < .026) return 1 - (1-age/.026) ** 3;
  if (age < .05) return 1 - .08*smooth((age-.026)/.024);
  if (age < .143) return .92 - 1.14*smooth((age-.05)/.093);
  if (age < .215) return -.22 + .278*smooth((age-.143)/.072);
  return .058*(1-smooth((age-.215)/.049));
}

// The mag and palm leave together, linger at the belt, then seat quickly.
// This is the weapon's existing reload clock, including per-round reloads.
export function magTravel(t) {
  if (t < .19 || t >= .637) return 0;
  if (t < .254) return .1*smooth((t-.19)/.064);
  if (t < .355) return .1+.9*smooth((t-.254)/.101);
  if (t < .463) return 1;
  if (t < .557) return 1-.66*smooth((t-.463)/.094);
  if (t < .587) return .34;
  return .34*(1-smooth((t-.587)/.05));
}
// One player for appearance-authored triggers, shared by skeletons and
// sprites. Sample time is absolute so repeated draws never advance a clip.
export class ActorAnimator {
  constructor() {
    this.appearance = null;
    // The model's own refresh after the appearance posed itself between pose events (courier.js).
    this.posed = null;
    this.firedAt = 0;
    this.once = null;
    this.cue = {};
    this.motion = {};
    settleNumbers(this, ["firedAt"]);
  }

  pose(motion, held = null, offhand = null) {
    if (!motion.action) return motion;
    const clip = this.appearance.animationClips?.[motion.action];
    const out = copyPoseMotion(this.motion, motion);
    out.clip = clip;
    // The two-handed gun stays in its ordinary hold on an armed flinch.
    // Feeding the upper clip to the carry layer would drag the gun with
    // just one hand, overriding aim, and release the support hand.
    const response = motion.clipUpper && this.appearance.heldReactions?.[motion.action];
    if (response?.reload) {
      if ((motion.hand === "L" ? offhand : held)?.reloadPose?.active) out.clip = null;
      return out;
    }
    const duration = response && this.appearance.clipDuration?.(clip);
    if (duration > 0) {
      const t = Math.min(1, Math.max(0, (motion.clipTime || 0) / duration));
      const high = motion.action === "hitHead";
      const lag = pulse(Math.max(0, (t - .083)/.917)), snap = pulse(t);
      const body = high ? lag : snap, head = high ? snap : lag;
      out.clip = null;
      // The first contact dents the cheek. Release it before the spine
      // comes back, without tugging the sights away from the hit pose.
      out.hitFlex = (high ? -.152 : -.115) * snap + .069 * lag;
      out.swayPitch = (motion.swayPitch || 0) + body * response.pitch;
      out.swayLean = (motion.swayLean || 0) + body * response.lean;
      out.swayTwist = (motion.swayTwist || 0) + body * response.twist;
      out.swayNod = (motion.swayNod || 0) + head * response.nod;
      out.swayTilt = (motion.swayTilt || 0) + head * response.tilt;
    }
    return out;
  }

  // values: the signal's (variant, dropHeight; a fall's or knock's push and
  // seconds down, rules/simulation/fall-push.js). A cue with `ragdoll` asks
  // the appearance's ragdoll first (chibi-ragdoll.js); a held cue (the fall)
  // is still kept, its clip the fallback.
  trigger(signal, lead = 0, values = EMPTY) {
    const { variant = 0, dropHeight } = values;
    const trigger = this.appearance.animationTriggers?.[signal];
    const cue = Array.isArray(trigger) ? trigger[variant] : trigger;
    if (!cue || this.once?.hold) return;
    if (cue.ragdoll && this.once?.recover) this.once = null;
    if (cue.ragdoll && this.appearance.ragdoll?.(values, cue.hold ? undefined : values.seconds) && !cue.hold) return;
    const now = performance.now() / 1000;
    if (cue.recoil) {
      this.firedAt = now;
      return;
    }
    const duration = cue.recover ? lead + cue.recover : this.appearance.clipDuration?.(cue.clip);
    if (!duration) return;
    const start = cue.impactAt === undefined ? now : now - (cue.impactAt - lead);
    const out = this.once = copyPoseMotion(this.cue, cue);
    out.duration = duration; out.start = start; out.time = 0; out.dropHeight = dropHeight;
    if (cue.recover) out.impactAt = lead;
    this.appearance.onAnimation?.(this.once, values);
  }

  sample(now = performance.now() / 1000) {
    const cue = this.once;
    if (!cue) return null;
    const time = now - cue.start;
    if (!cue.hold && (cue.endExclusive ? time >= cue.duration : time > cue.duration))
      return this.once = null;
    cue.time = Math.min(time, cue.duration);
    if (cue.recover) {
      // Draw back first, accelerate into contact, then ease off more slowly.
      const x = time < cue.impactAt ? Math.max(0, time) / cue.impactAt : 1 + (time - cue.impactAt) / cue.recover;
      cue.phase = x;
      if (!cue.toss) cue.drive = strike(x);
    }
    return cue;
  }
}

// Brief check at full displacement, then travel past rest and settle.
function pulse(t) {
  if (t < .14) return 1 - (1-t/.14) ** 3;
  if (t < .21) return 1 - .06*smooth((t-.14)/.07);
  if (t < .62) return .94 - 1.18*smooth((t-.21)/.41);
  return -.24 * (1-smooth((t-.62)/.38));
}
