import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { installProjectedLods } from "../../engine/render/model-lod.js";
import { defineRuntimeWarmup } from "../core/raid-render-warmup.js";
import { preloadSkin, skins } from "./chibi-skins.js";
import { createCourier } from "./courier.js";
import { createRigidFall, rigidFallKind } from "./rigid-fall.js";
import { tellLightMaterial } from "../fx/tell-lights.js";
import { WINDUP_TELLS } from "../../content/combat/windup-tells.js";

// A model with its own skeleton, sampled by actor motion and animation signals.
// fall: its body's physics fall when downed (rigid-fall.js; a fall cue with
// `ragdoll`), the clip's `still` node held at rest while the body moves the model.
// windup(share, tell, lights): a windup's tell over it (content/combat/
// windup-tells.js; view/combat/windup-tell.js): lifted and its nose down by
// the share, its lights in the tell's colour, lit or dark (or its own: null).
// tells: the windup tells it shows (WINDUP_TELLS names), whose lit and dark
// lights are warmed with the raid's shaders.
export function riggedAppearance({ url, bodyProfile, poses = {}, triggers, muzzleBones = [], lodRange, fall: fallSpec, jump,
  tells = [], charredMetal = false }) {
  // Drawn whole: its same-material parts merge (chibi-skins.js mergeParts).
  const preload = () => preloadSkin(url, lodRange, { mergeParts: true, charredMetal });
  function appearanceFactory({ root, animator }) {
    const fixedMuzzles = bodyProfile.fixedWeapons?.map(() => new THREE.Object3D());
    const fixedFlashes = [];
    const skeletons = new Set(), clips = new Map();
    let model, mixer, action = null, disposed = false;
    let name = "idle", phase = 0, clock = 0, hadCue = false, restY = 0;
    let fall = null, still = null, lit = null, spring = null;
    const painted = [], tilt = new THREE.Quaternion(), pitchAxis = new THREE.Vector3(1, 0, 0);
    // A hit's sway (rules/combat/hit-sway.js) over the windup's tilt: the whole model about its origin.
    const swayTurn = new THREE.Quaternion(), swayAngles = new THREE.Euler(0, 0, 0, "YXZ");
    let windupPitch = 0, loadPitch = 0, loadDepth = 0;
    function place() {
      model.quaternion.copy(restQuaternion).multiply(tilt.setFromAxisAngle(pitchAxis, windupPitch)).multiply(swayTurn);
    }
    const restPosition = new THREE.Vector3(), restQuaternion = new THREE.Quaternion(),
      stillPosition = new THREE.Vector3(), stillQuaternion = new THREE.Quaternion();

    function sample(cue) {
      if (!mixer) return;
      // Let the stride run under the tuck. The feet resume at their live
      // phase instead of rewinding to step zero when the legs extend.
      const clip = clips.get(cue?.clip ?? poses[name] ?? poses.idle);
      const next = clip ? mixer.clipAction(clip) : null;
      if (action !== next) {
        action?.stop();
        action = next;
        action?.reset().play();
        if (action) {
          action.clampWhenFinished = !!cue?.hold;
          action.setLoop(cue?.hold ? THREE.LoopOnce : THREE.LoopRepeat, cue?.hold ? 1 : Infinity);
        }
      }
      if (action) {
        const loop = name === "walk" && poses.walk ? phase / (Math.PI * 2) * clip.duration : clock;
        action.time = cue?.clip ? Math.max(0, cue.time) : loop % clip.duration;
        mixer.update(0);
      }
      if (spring && !cue?.hold && (cue?.recover || loadDepth || hadCue && !action))
        spring(cue?.recover ? cue : null, loadDepth, loadPitch);
      // Its body falls in physics: the clip's own fall of the body node is not shown.
      if (fall?.active && still) { still.position.copy(stillPosition); still.quaternion.copy(stillQuaternion); }
      // The rules place the root on the floor immediately. Adjust the authored
      // drop for the actual height above that floor, keeping the landing pose.
      if (cue?.drop && cue.dropHeight !== undefined && !fall?.active) {
        const { height, landAt } = cue.drop;
        const landed = THREE.MathUtils.clamp(cue.time / landAt, 0, 1);
        model.position.y = THREE.MathUtils.lerp(cue.dropHeight, height, landed);
      }
      hadCue = Boolean(cue);
    }

    function attach(skin) {
      if (disposed) return;
      model = clone(skin.scene);
      if (jump) spring = jumpPose(model, jump);
      restY = model.position.y;
      restPosition.copy(model.position); restQuaternion.copy(model.quaternion);
      if (fallSpec) {
        rigidFallKind(url, fallSpec);
        fall = createRigidFall({ key: url, spec: fallSpec, model, root });
        still = model.getObjectByName(fallSpec.still) ?? null;
        if (still) { stillPosition.copy(still.position); stillQuaternion.copy(still.quaternion); }
      }
      if (lodRange) installProjectedLods(model);
      model.traverse(o => {
        if (!o.isMesh) return;
        if (!o.userData.outline) painted.push([o, o.material, o.material]);
        o.castShadow = o.receiveShadow = true;
        if (o.isSkinnedMesh) skeletons.add(o.skeleton);
      });
      mixer = new THREE.AnimationMixer(model);
      for (const clip of skin.clips) clips.set(clip.name, clip);
      fixedMuzzles?.forEach((muzzle, index) => {
        // Convert the authored actor-local point to the barrel's bind frame.
        // Recoil moves the flash with the barrel after the shot leaves.
        muzzle.position.fromArray(bodyProfile.fixedWeapons[index].muzzle);
        model.add(muzzle);
        const bone = model.getObjectByName(muzzleBones[index]);
        if (bone) bone.attach(muzzle);
      });
      root.add(model);
      sample(animator.sample());
    }

    const skin = skins.get(url);
    if (skin?.scene) attach(skin); else preload().then(attach);
    return {
      supportsVisualCulling: true,
      deferVisualMatrixFlush: true,
      fixedMuzzles,
      setFixedFlash(index, flash) { fixedMuzzles[index].add(flash.root); fixedFlashes.push(flash); },
      animationTriggers: triggers,
      clipDuration(clip) { return clips.get(clip)?.duration || 0; },
      setPose(next, step, motion) {
        // A guest can first see the persistent wreck after missing the fall event.
        if (next === "death" && name !== next && triggers.fall?.hold && !triggers.fall.drop) animator.trigger("fall");
        name = next; phase = step; clock = motion.time ?? 0;
        // The model's +x is its left (as the grey models'; grey-appearance.js).
        if (model && !fall?.active) {
          swayAngles.set(-((motion.swayPitch || 0) + (motion.swayNod || 0)), -(motion.swayTwist || 0), (motion.swayLean || 0) + (motion.swayTilt || 0));
          swayTurn.setFromEuler(swayAngles);
          place();
        }
        if (fall && !fall.active) fall.track(root.position.x, root.position.y, root.position.z, performance.now() / 1000);
        sample(animator.sample());
      },
      // Downed: its body into physics (rigid-fall.js); false keeps the fall clip.
      ragdoll(values) { return Boolean(fall?.start(values, restPosition)); },
      windup(share, tell, lights) {
        if (!model || fall?.active) return;
        if (spring) {
          // Crouch on the legs. Dropping the root drives the claws through
          // the ground. The jump takes over from the warning on takeoff.
          loadDepth = -tell.rise * share;
          loadPitch = tell.pitch * share * Math.PI / 180;
          const cue = animator.sample();
          if (!cue?.hold && (loadDepth || cue?.recover || !action)) spring(cue?.recover ? cue : null, loadDepth, loadPitch);
        } else {
          model.position.y = restPosition.y + tell.rise * share;
          windupPitch = tell.pitch * share * Math.PI / 180;
          place();
        }
        const next = lights === null ? null : `${lights}`;
        if (next === lit) return;
        // What each part wears when the tell starts (its occlusion copy,
        // player-occlusion-reveal.js) comes back after it, not the model's
        // first material: a fallen drone's body is then a blocker already.
        if (lit === null) for (const part of painted) part[2] = part[0].material;
        lit = next;
        for (const [mesh, own, rest] of painted) mesh.material = lit === null ? rest : tellLightMaterial(own, tell.lights.color, lights);
      },
      reset() {
        if (lit !== null) for (const [mesh, , rest] of painted) mesh.material = rest;
        lit = null;
        action?.stop();
        action = null;
        spring?.(null);
        fall?.reset();
        windupPitch = loadPitch = loadDepth = 0; swayTurn.identity();
        if (model) { model.position.copy(restPosition); model.quaternion.copy(restQuaternion); }
        hadCue = false;
      },
      onAnimation: sample,
      updateAnimation() {
        // The last pose still plays out after the simulation stops posing a fallen actor.
        const cue = animator.sample();
        if (cue || hadCue) sample(cue);
      },
      setEquipment() {},
      dispose() {
        disposed = true;
        for (const flash of fixedFlashes) flash.dispose();
        if (!model) return;
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
        for (const skeleton of skeletons) skeleton.dispose();
        model.traverse(o => { if (o.userData.outline && !o.material.userData.shared) o.material.dispose(); });
        model.removeFromParent();
      },
    };
  }

  // A rig that first appears via summoning still needs its shaders linked
  // under the raid loading screen, including the ordinary body fade.
  const warm = new WeakMap();
  const warmup = (tell, lights) => defineRuntimeWarmup(() => {
    if (!skins.get(url)?.scene) return new THREE.Group();
    const sample = createCourier({ appearanceFactory, bodyProfile });
    attachOutlines(sample.root);
    if (tell) sample.windup(1, tell, lights);
    warm.set(sample.root, sample);
    return sample.root;
  }, root => () => warm.get(root)?.dispose());
  warmup(null, null);
  for (const name of tells) for (const lights of [true, false]) warmup(WINDUP_TELLS[name], lights);
  return { preload: [preload], bodyProfile, appearanceFactory, spawnPoolKey: () => url };
}

// The root and bullet volume are carried by the simulation's arc. Turn
// around the housing centre, drawing the feet up before the nose dips.
function jumpPose(model, spec) {
  const body = model.getObjectByName(spec.body), origin = body.position.clone(), rest = body.quaternion.clone();
  const legs = [...spec.front, ...spec.rear].map((name, index) => {
    const joint = model.getObjectByName(name);
    const front = index < spec.front.length;
    return { joint, bind: joint.quaternion.clone(), sign: front ? -1 : 1, pitch: front ? -.86 : .93,
      reach: origin.y + joint.position.y };
  });
  const axis = new THREE.Vector3(1, 0, 0), tilt = new THREE.Quaternion();
  const smooth = THREE.MathUtils.smoothstep;
  return (cue, depth = 0, warning = 0) => {
    const t = cue?.phase ?? 2, drive = cue?.drive ?? 0;
    const load = smooth(t, 0, .28) * (1 - smooth(t, .28, .44));
    const rise = smooth(t, .35, .64) * (1 - smooth(t, .66, .95));
    const tuck = smooth(t, .38, .6) * (1 - smooth(t, 1.18, 1.59));
    const land = smooth(t, 1.49, 1.65) * (1 - smooth(t, 1.65, 2));
    const wind = cue ? 1 - smooth(t, .08, .35) : 1;
    const angle = warning * wind - .39 * rise + .32 * drive * (1 - smooth(t, 1.28, 1.61)) + .094 * land;
    body.position.copy(origin);
    body.position.y -= Math.max(depth * wind, .079 * load) + .056 * land;
    body.position.z += .12 * drive;
    body.quaternion.copy(rest).multiply(tilt.setFromAxisAngle(axis, angle));
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (const { joint, bind, pitch, reach, sign } of legs) {
      const hip = body.position.y + joint.position.y * cos - joint.position.z * sin;
      const plant = sign * Math.acos(THREE.MathUtils.clamp(hip / reach, 0, 1)) - angle;
      joint.quaternion.copy(bind).premultiply(tilt.setFromAxisAngle(axis, plant + (pitch - plant) * tuck));
    }
  };
}
