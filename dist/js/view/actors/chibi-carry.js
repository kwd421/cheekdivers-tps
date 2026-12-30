// The moving hold precedes IK. Apply one transform to the model and to
// both grips so a wrist never has to chase an independently moving mesh.
import { BLEND_SECONDS, CARRY, STRIKE } from "../../content/anim/chibi-humanoid.js";
import { carryHold, holdPose } from "./weapon-hold-poses.js";
import { shotResponse, magTravel } from "./actor-animator.js";

const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);

export function createChibiCarry({rig, ops}, copy, pose, f) {
  const bone = rig.index("Chest"), scale = copy.look.scale ?? 1;
  const chest = new Float64Array(7), a = new Float64Array(18);
  let mode = -1, start = -Infinity;
  // A compact pull in, separation of the support wrist, palm strike
  // under the receiver, then an overrun on the way back to ready.
  function service(loading, single, mirror) {
    f.tap = f.pull = f.rack = f.exchange = f.reload = 0;
    if (!loading) return;
    if (!loading.active && !loading.returning) {
      loading.insert?.setScalar(0);
      return;
    }
    const phase = loading.returning ? loading.from : loading.phase, strength = loading.returning || 1;
    const sign = mirror ? -1 : 1;
    const grip = f.reload = strength * ease(phase/.17) * (1-ease((phase-.745)/.255));
    const tap = f.tap = strength * (ease((phase-.587)/.055) - ease((phase-.642)/.093));
    const pull = f.pull = magTravel(phase)*strength;
    // Clear the well straight down, then carry it toward the belt.
    // The palm samples this very offset under the same moving gun.
    if (loading.insert) {
      const loose = ease((pull-.46)/.54);
      loading.insert.set(.155*loose, -.22*pull, -.044*loose);
    }
    f.exchange = strength * ease((phase-.045)/.143) * (1-ease((phase-.723)/.178));
    if (!loading.perShell) f.rack = strength * (ease((phase-.698)/.067) - ease((phase-.765)/.09));
    f.lean += .104*grip + .081*f.pull - .136*tap;
    f.bodyTurn += sign * ((single ? -.18 : .28)*grip - .19*f.pull + .11*tap);
    f.swayNod -= .146*grip + .08*f.pull - .09*tap;
    f.swayLean += sign*(.127*f.pull - .079*tap);
    f.swaying = true;
  }

  function apply(weapon, h, drive, motion, age, kick, offhand, dt, aim) {
    const { reload, tap, pull, rack } = f;
    const left = offhand && motion.hand === "L";
    const right = left ? 0 : reload;
    // Match the active magazine only. The opposite pistol stays ready.
    const reach = -.048*reload + .057*pull;
    const lift = .099*reload + .033*tap - .006*pull;
    const withdraw = .042*reload + .038*rack;
    const cant = .412*reload + .093*tap + .082*pull - .099*rack;
    ops.modelPosition(pose, bone, chest, 3);
    const fresh = !chest[6], k = fresh ? 1 : 1 - Math.exp(-dt / CARRY.settle);
    chest[6] = 1;
    for (let i = 0; i < 3; i++) chest[i] += (chest[3 + i] - chest[i]) * k;
    const x = (chest[3] - chest[0]) * scale * CARRY.share, y = (chest[4] - chest[1]) * scale * CARRY.share;
    const z = (chest[5] - chest[2]) * scale * CARRY.share, far = Math.hypot(x,y,z);
    const steady = 1 - aim, gun = motion.gunPose;
    const behind = f.stepping ? f.lag : f.s, landing = f.stepping ? f.bounce : f.c*f.c - f.s*f.s;
    const sway = f.walk ? (f.low ? .58 : .92 + .6*f.run) * (1-reload) * (1-f.prone) * h.drawGrip : 0;
    const stride = sway * (steady + aim * (gun ? .21 : .47));
    const weight = (steady + aim * (gun ? .13 : .38) * sway) * (far > CARRY.most ? CARRY.most/far : 1);
    const twist = stride * (behind*f.swing + f.dx*f.c);
    // Steer a carbine across the chest instead of levelling it at a
    // target. Account for low-ready poses that already point across.
    const plate = weapon.shove;
    const running = f.stepping && !plate && !f.low && !motion.clip && !reload
      ? f.run * h.drawGrip * (gun ? (1-f.ads)*ease(age/.2) : steady) : 0;
    const long = (offhand ? 0 : h.support) * running, single = running - long;
    const axis = h.matrix.elements;
    const yaw = running ? Math.atan2(axis[8],axis[10]) : 0;
    // The previous hold may already bank the muzzle upwards or down.
    // Pitch the fore-end across the ribs, including the rise from banking it.
    const lower = long ? (.39 + axis[9] + .18*axis[8]) / Math.max(.68,axis[10]) : 0;
    const brake = f.stop, breath = !offhand && f.quiet > .002 ? f.quiet*Math.sin(2.2*f.t-.68) : 0;
    a[0] = x*weight + CARRY.side*twist - .051*long - .063*single;
    a[1] = y*weight + CARRY.rise*stride*landing + .009*breath + .016*long - .056*single;
    a[2] = z*weight - .016*stride*landing - .036*long - .061*single + .033*brake;
    a[3] = CARRY.nod*stride*landing + lower*long + .73*single + .16*brake - .016*breath;
    a[4] = -CARRY.yaw*twist + (1.12-yaw)*long + (.48-yaw)*single;
    a[5] = CARRY.roll*twist + .178*long + .2*single;
    // Six components share the pose's start / stop crossfade. Shot
    // impulse and releases are independent of gait transitions.
    if (copy.thirdPerson) {
      const next = f.low ? 3 : f.stepping ? f.run > .5 ? 2 : 1 : 0;
      if (fresh || dt > BLEND_SECONDS) start = -Infinity;
      else if (next !== mode) {
        a.copyWithin(12,6,12);
        start = f.t;
      }
      mode = next;
      const mix = ease((f.t-start)/BLEND_SECONDS);
      for (let c = 0; c < 6; c++) a[c+6] = a[c] = a[c+12] + (a[c]-a[c+12])*mix;
    }
    const free = f.free, shot = ease(age/.135);
    const recoil = kick * (gun ? .87 - .35*f.brace : plate ? 1.21 : 1) * (weapon.kick && !offhand ? .28 : 1);
    const press = plate ? 0 : drive;
    // Pull the dominant hand in as the shield shoulder passes it.
    const bash = plate ? drive : 0, sink = plate && motion.strikePhase != null
      ? ease(motion.strikePhase/.48) * (1-ease((motion.strikePhase-1.35)/.62)) : 0;
    if (plate) plate.position.set(.075*sink, STRIKE.shield.lift*bash + .122*sink, STRIKE.shield.reach*bash);
    const returning = !offhand && !reload ? h.drawSupport*(1-h.drawSupport)*4 : 0;
    carryHold(weapon,h,
      a[0]*shot - .085*sink - .052*free + (left ? 0 : reach) - .036*returning,
      a[1]*shot - .134*sink + (left ? 0 : lift) - .042*returning + STRIKE.lift*press + .024*recoil - .095*free,
      a[2]*shot - .11*bash - (left ? 0 : withdraw) + STRIKE.thrust*press - CARRY.recoil*recoil,
      a[3]*shot + .066*sink - CARRY.lift*recoil + .43*free - (left ? 0 : cant) + .31*returning,
      a[4]*shot - .112*bash - .32*free + (offhand ? .864 : -.767)*right - .21*returning - .024*recoil,
      a[5]*shot - .101*bash - .438*right - .084*recoil - .136*returning);
    if (offhand) {
      const ageL = gun?.offShot ?? Infinity, back = shotResponse(ageL), mix = ease(ageL/.135);
      const arms = left ? reload : 0;
      carryHold(offhand, holdPose(offhand, motion, f.walk, ageL), -a[0]*mix - (left ? reach : 0),
        a[1]*mix + .024*back + (left ? lift : 0), a[2]*mix - CARRY.recoil*back - (left ? withdraw : 0),
        a[3]*mix - CARRY.lift*back - (left ? cant : 0), -a[4]*mix - .864*arms, -a[5]*mix + .438*arms);
    }
  }
  return { apply, service, reset() { chest[6] = 0; } };
}
