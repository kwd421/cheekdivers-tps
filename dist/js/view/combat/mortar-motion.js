import * as THREE from "three";
import { trackSampler } from "../../engine/anim/track-sampler.js";
import { SHOT_SECONDS } from "../../content/combat/mortar.js";
import { BORE_HEIGHT, MUZZLE, TRUNNION } from "./mortar-model.js";

// Retargeted 50 Hz landmarks from Canoa clips 4, 1/6 and 2. The source
// tracks are in field-review/tps-2026-12-22/capture/mount. All copies
// read the same samplers and consume each result before the next sample.
const track = rows => trackSampler(new THREE.VectorKeyframeTrack("mount",
  rows.map(r => r[0]), rows.flatMap(r => r.slice(1)), THREE.InterpolateSmooth));
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const CLOCK = 0, SINCE = 1, FALL = 2, PHASE = 3, SWAY = 4;

// Seconds, carriage heave (m), spotter lift (m), pitch change (rad).
const idle = track([
  [0,0,0,0], [.10,-.033,.009,.048], [.18,-.018,.006,.012], [.30,0,.004,-.038],
  [.60,0,.005,0], [.70,-.034,.014,.045], [.78,-.02,.009,.01], [.90,0,0,-.036], [1.2,0,0,0],
]);

// Shot phase from full compression to rearming. Carriage heave, lift
// clear of the tube, sideways drift, pitch and squash. Only the real
// projectile leaves the gun. The next ball arrives near frame 114/120.
const shot = track([
  [0,0,0,0,0,0], [.035,-.028,.025,.002,.112,.16], [.08,-.036,.069,.008,.23,.071], [.16,.021,.177,.04,.35,-.09],
  [.24,.087,.284,.078,.22,-.14], [.34,.056,.389,.11,.09,-.05],
  [.41,.041,.403,.117,-.05,0], [.5,.036,.365,.106,-.15,0],
  [.64,.03,.186,.073,-.21,0], [.76,.022,.041,.034,-.14,.03],
  [.84,.01,-.015,.018,-.03,.15], [.93,0,.01,.004,.04,.04], [1,0,0,0,0,0],
]);

// Clip 2. Time in seconds, fork height ratio and tip angle, barrel
// pitch from the star pins (degrees), lift before the breech lands.
const mountFall = track([
  [0,1,0,45,0], [.1,.81,0,39,-.115], [.2,1.07,0,50,.054], [.3,1.04,0,50,.128],
  [.4,1,0,53,.163], [.5,.99,0,59,.162], [.6,.91,0,63,.096], [.7,.7,0,67,.018],
  [.8,.36,0,70,0], [.9,.3,.18,73,0], [1,.36,.52,74,0], [1.1,.32,.8,76,0],
  [1.2,.22,1.15,76,0], [1.3,.2,1.29,77,0], [1.4,.21,1.36,74,0],
  [1.5,.22,1.43,68,0], [1.6,.21,1.36,55,0], [1.7,.2,1.22,35,0],
  [1.8,.2,1.22,3,0], [1.9,.2,1.22,0,0], [2,.2,1.22,-1,0],
]);
// Time, lift from the perch, distance to ground (fraction), spin
// (turns) and squash. The two ground contacts precede the tube landing.
const tumble = track([
  [0,0,0,0,0], [.1,-.104,0,0,.13], [.2,.134,0,.1,0], [.3,.419,0,.25,0],
  [.4,.59,0,.43,0], [.5,.641,0,.55,0], [.6,.51,0,.64,0], [.7,.233,0,.76,0],
  [.8,0,.12,.88,0], [.9,0,.71,1.09,0], [.96,0,.95,1.22,.08],
  [1,.08,1,1.25,.23], [1.08,.166,1,1.46,0], [1.16,.208,1,1.67,0],
  [1.26,.105,1,1.86,0], [1.36,0,1,2,.26], [1.48,.01,1,2,.05], [1.58,0,1,2,.12],
]);

export function animateMortar(root, { stand, mount, cradle, team, gunner, octopus, stack, aimSeconds, volley }) {
  const barrel = root.elevationPivot, rest = barrel.rotation.x;
  const perch = new THREE.Vector3();
  const grip = stack[0].position.clone(), axis = new THREE.Vector3(), inverse = new THREE.Quaternion();
  // Pass fractional times directly to the samplers without boxing them.
  const time = new Float64Array([0, Infinity, -1, 0, 0]);
  let pitch = rest, loading = -1, count = 0, fired = 0;
  // The simulation owns target acquisition, cancellation and every release.
  root.load = rounds => {
    count = rounds;
    fired = 0;
    loading = rounds ? 0 : -1;
    time[SINCE] = Infinity;
  };
  root.fire = () => {
    loading = -1;
    fired++;
    time[SINCE] = 0;
    for (const ball of stack) ball.visible = false;
  };
  root.recoilAmount = 0;
  root.recoil = amount => {
    const k = time[FALL] >= 0 ? 0 : clamp(amount, 0, 1);
    if (k === root.recoilAmount) return;
    root.recoilAmount = k;
    slide();
  };
  function slide() {
    const travel = -.055*root.recoilAmount;
    for (const { object } of barrel.levels) {
      object.position.z = travel;
      object.updateMatrix();
    }
    root.muzzle.position.z = MUZZLE + travel;
    root.muzzle.updateMatrix();
  }
  function squeeze(k) {
    octopus.scale.set(.6+.3*k,.6-.6*k,.6+.3*k);
  }
  function ready(prep) {
    time[SWAY] = time[CLOCK] % 1.2;
    const sway = idle.sample(time,SWAY), kick = shot.sample(time,PHASE);
    const blend = smoothstep(time[PHASE],.78,1);
    // The spotter heaves the stack up during the hop, then ducks clear.
    const hop = count > 1 ? smoothstep(prep,.06,.31)*(1-smoothstep(prep,.4,.61)) : 0;
    const feed = smoothstep(prep,.08,.33)*(1-smoothstep(prep,.54,.8));
    mount.position.y = kick[0] + blend*sway[0] + .105*hop;
    stand.scale.y = 1 + mount.position.y/.6;
    const k = Math.max(0, 1-time[SINCE]/.31);
    root.recoil(k*k);
    // Aim with the bore, then bounce in the vertical direction even
    // when the mortar has elevated almost to the zenith.
    const side = .205 + .022*smoothstep(-barrel.rotation.x,.6,1.55) - .076*feed;
    octopus.position.set(-side-kick[2],BORE_HEIGHT+.275,root.muzzle.position.z-.168)
      .applyQuaternion(barrel.quaternion).add(barrel.position).add(mount.position);
    octopus.position.y += kick[1] + blend*sway[1] + .105*feed + .29*hop;
    octopus.rotation.set(.55*barrel.rotation.x+kick[3]+blend*sway[2]+.32*feed,.94,-.06+3.2*kick[2]-.19*feed);
    squeeze(kick[4]);
  }
  function placeRounds(prep) {
    const loadingStack = loading >= 0 && count > 1;
    const visible = time[FALL] < 0 && (loading >= 0 || (fired >= count && time[PHASE] >= .78));
    if (loading >= 0) inverse.copy(octopus.quaternion).invert();
    for (let i = 0; i < stack.length; i++) {
      const ball = stack[i], end = loadingStack ? .57 + i*.08 : .42;
      ball.visible = visible && (i === 0 || (loadingStack && i < count && prep > .1)) && prep < end;
      if (!ball.visible) continue;
      // Work in the spotter's frame. Aim may change as the ball clears the lip.
      const lift = loadingStack ? smoothstep(prep,.1,.32) : 0;
      ball.position.copy(grip);
      if (loading >= 0) {
        const u = smoothstep(prep, end - .32, end);
        axis.set(0,BORE_HEIGHT,MUZZLE + .16 - .33*smoothstep(u,.58,1))
          .applyQuaternion(barrel.quaternion).add(barrel.position).add(mount.position);
        axis.sub(octopus.position).applyQuaternion(inverse).divide(octopus.scale);
        ball.position.lerp(axis,smoothstep(u,0,.6));
        axis.set(0,(.21*lift + i*.232)*lift*(1-smoothstep(u,.1,.66)) + .08*Math.sin(Math.PI*u),0);
        ball.position.add(axis.applyQuaternion(inverse).divide(octopus.scale));
      }
      const scale = i ? smoothstep(prep,.1,.26) : 1;
      ball.scale.setScalar(scale).divide(octopus.scale);
      ball.updateMatrix();
    }
  }
  function fallen() {
    const death = time[FALL], rig = mountFall.sample(time,FALL), twist = tumble.sample(time,FALL);
    const loose = smoothstep(death,.18,.84), tip = rig[1];
    const slip = smoothstep(death,0,.74);
    stand.scale.set(1+.16*loose,rig[0],1+.08*loose);
    stand.rotation.z = -.08*loose;
    stand.position.y = .0424*loose;
    cradle.rotation.x = tip;
    cradle.position.set(0,.6*(rig[0]-Math.cos(tip)), -.25*Math.sin(tip));
    cradle.updateMatrix();
    // Let the breech hit first, then pivot on the rear rim.
    const angle = rig[2]*Math.PI/180 - (pitch + Math.PI/4)*(1-smoothstep(death,0,.4));
    const z = .45*Math.cos(angle)-BORE_HEIGHT*Math.sin(angle);
    const floor = .45*Math.sin(angle)+(.091-.094*Math.sin(angle))*Math.cos(angle);
    barrel.position.set(-1.18*slip,lerp(TRUNNION[1]+rig[3],floor,smoothstep(death,.52,.8)),
      lerp(TRUNNION[2],z-.39,loose));
    barrel.rotation.set(-angle,-.81*slip,-.1*loose,"YXZ");
    barrel.updateMatrix();
    const roll = smoothstep(death,0,1.36), squash = Math.max(0,twist[3]);
    const lift = death < .8 ? twist[0] : Math.max(0,twist[0]);
    octopus.position.set(lerp(perch.x,-.435,roll),lift+lerp(perch.y,.157-.12*squash,clamp(twist[1],0,1)),
      lerp(perch.z,-.42,roll));
    octopus.rotation.set(lerp(.55*pitch,-.12,loose),lerp(.94,-.31,loose),-.06-2*Math.PI*twist[2]);
    squeeze(squash);
  }
  root.animate = dt => {
    time[CLOCK] += dt;
    time[SINCE] += dt;
    if (loading >= 0) loading = Math.min(aimSeconds,loading+dt);
    const prep = loading >= 0 ? loading/aimSeconds : 0;
    const burst = count > 1;
    time[PHASE] = Math.min(1, time[SINCE]/(burst ? volley.spacing : SHOT_SECONDS));
    if (time[FALL] < 0) ready(prep);
    else {
      time[FALL] = Math.min(2, time[FALL]+dt);
      fallen();
    }
    placeRounds(prep);
    // The single take seats the ball at frame 35 and recoils at frame 86.
    // Clip 6 ends with the hand resting against the hat through the last shot.
    let phase = time[PHASE], take = "Idle";
    if (burst) {
      if (loading >= 0) { phase = prep; take = "Salute"; }
      else if (fired === count - 1) { phase = (65/126)*phase; take = "Finish"; }
      else if (fired < count) take = fired % 2 ? "Fire" : "Burst";
      else if (time[SINCE] < 61/50) { phase = (65 + 50*time[SINCE])/126; take = "Finish"; }
    } else if (loading >= 0 || phase < 1) {
      take = "Single";
      phase = (loading >= 0 ? 86*prep : 86 + 33*phase) / 119;
    }
    gunner.userData.pose(phase,time[CLOCK],time[FALL],take);
    stand.updateMatrix();
    mount.updateMatrix();
    octopus.updateMatrix();
  };
  root.collapse = broken => {
    time[FALL] = broken ? 0 : -1;
    // Wrecks draw their own prewarmed fade materials directly.
    stand.userData.renderPipeline = mount.userData.renderPipeline = team.userData.renderPipeline = !broken;
    root.recoil(0);
    mount.position.y = 0;
    if (broken) {
      for (const ball of stack) ball.visible = false;
      pitch = barrel.rotation.x;
      perch.copy(octopus.position);
    } else {
      time[CLOCK] = 0;
      time[SINCE] = Infinity;
      root.load(0);
      stand.scale.setScalar(1);
      stand.rotation.z = stand.position.y = 0;
      cradle.position.set(0,0,0);
      cradle.rotation.x = 0;
      cradle.updateMatrix();
      barrel.position.fromArray(TRUNNION);
      barrel.rotation.set(rest,0,0,"XYZ");
      barrel.updateMatrix();
      root.animate(0);
    }
  };
  root.animate(0);
}
