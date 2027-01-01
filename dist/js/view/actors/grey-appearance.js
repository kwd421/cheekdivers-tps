import * as THREE from "three";
import { WreckPart } from "../world/wreck-part.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { derivedMaterial } from "../../engine/render/asset-registry.js";
import { mergePainted } from "../../engine/render/model-lod.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { material } from "../../engine/world/materials.js";
import { profileGeometry } from "./weapon-model-parts.js";
import { rigTracks } from "../world/vehicle-gait.js";
import { finishMaterial, finishUv } from "../world/machine-finish.js";
import { mesh, prepareCharredMetal, ramp } from "./sd-toon.js";
import { MELEE_CUE, shotResponse } from "./actor-animator.js";

// Skin for createCourier built from a grey placeholder model
// (content/actors/grey-models.js): cel-shaded and inked like the rest of the
// world. Geometries are shared per shape and size and never disposed;
// materials come from the shared toon cache.
const MAKE = {
  plane: ([width, height]) => new THREE.PlaneGeometry(width, height),
  box: ([w, h, d, bevel]) => bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new THREE.BoxGeometry(w, h, d),
  sphere: () => new THREE.SphereGeometry(1, 16, 12),
  cylinder: ([top, bottom, h]) => new THREE.CylinderGeometry(top, bottom, h, 12),
  cone: ([r, h]) => new THREE.ConeGeometry(r, h, 12),
  octahedron: ([r]) => new THREE.OctahedronGeometry(r),
  torus: ([ring, tube]) => new THREE.TorusGeometry(ring, tube, 8, 24),
};
const shapes = new Map();
function geometry(shape, size) {
  if (shape === "profile") return profileGeometry(...size);
  // A sphere is one unit shape scaled to its radii.
  const key = shape === "sphere" ? shape : shape + size.join(",");
  if (!shapes.has(key)) {
    const made = MAKE[shape](size);
    made.userData.shared = true;
    shapes.set(key, made);
  }
  return shapes.get(key);
}
export const machineGeometry = geometry;
function addPart(parent, { shape, size, at, color, rot }, outline = true) {
  return mesh(parent, geometry(shape, size), color,
    { pos: at, scale: shape === "sphere" ? size : undefined, rot, outline });
}

// A painted assembly only combines rigid parts on the same pivot. Compile
// once per look, sharing the vertex colours and the outline geometry between
// actors. No muzzle, hit volume or moving joint ever enters the merge.
export function paintedMetal(packed = false, charredMetal = false) {
  const source = packed ? finishMaterial(new THREE.MeshStandardMaterial()) : material(0xffffff,.67,.24);
  const paint = new THREE.MeshToonMaterial({ vertexColors:true, gradientMap:ramp, normalMap:source.normalMap });
  if (packed) paint.userData.toonRamp = source.userData.toonRamp;
  if (charredMetal) prepareCharredMetal(paint);
  niloToon(paint, source);
  paint.userData.shared = true;
  return paint;
}
// Keep the per-instance colour variant separate from the rigid skin.
const coat = paintedMetal();
let runningGear, plateFinish, trackFinish;
function paintedParts(parts, local = null, finishes) {
  if (!parts.length) return null;
  const root = new THREE.Group();
  for (const part of parts) {
    const value = addPart(root, local ? { ...part, at: local(part.at) } : part, false);
    value.name = String(root.children.length - 1);
  }
  mergePainted(root, coat);
  const shape = root.children[0].geometry;
  shape.userData.shared = true;
  if (finishes) {
    // The same piece ranges that drive paintPiece() on animated equipment.
    const spans = [...root.children[0].userData.pieces.values()];
    let part = 0;
    finishUv(shape, i => {
      if (i >= spans[part][0] + spans[part][1]) part++;
      return finishes[parts[part].color];
    });
  }
  // A rolling part has no permanent upper (sky-facing) side.
  if (!local) return shape;
  // Bake a little sky exposure and lower-edge occlusion separately for
  // the two assemblies. No screen-space effect or per-pixel work.
  shape.computeBoundingBox();
  const { min, max } = shape.boundingBox, span = Math.max(.001, max.y-min.y);
  const { position, normal, color } = shape.attributes;
  for (let i=0; i<position.count; i++) {
    const t = (position.getY(i)-min.y)/span;
    const light = finishes ? (.75 + .29*t) * (1 + .08*normal.getY(i)) :
      (.57 + .81*t) * (1 + .19*normal.getY(i));
    color.setXYZ(i, color.getX(i)*light, color.getY(i)*light*(1.032+.022*t),
      color.getZ(i)*(light + (finishes ? .13*(1-t) : .26+.32*(1-t))));
  }
  return shape;
}

// A hit's sway (the rules' angles, rules/combat/hit-sway.js) turns all but
// the legs about a pivot over the middle at the hips' height (the legs'
// swing pivots, or the ground for a body without legs: a tank rocks on its
// tracks), the head's angles too by `head` (grey parts have no head of their
// own). The model's +x is its left: back is minus about X, to its right
// plus about Z, its turn to the right minus about Y. model.sway { at, head }
// changes them (at: the pivot's height, m).
const SWAY_HEAD = 0.5;
// Suspension samples and travel use world metres. Scale its dimensions
// once with the skin, keeping the shoe's longitudinal unit for the rig.
function trackSize(spec, scale) {
  if (!spec || scale === 1) return spec;
  const m = n => n * scale;
  return { ...spec, path: spec.path.map(p => p.map(m)), wheels: spec.wheels.map(m),
    offset: m(spec.offset), wheelY: m(spec.wheelY), radius: m(spec.radius),
    compression: m(spec.compression), droop: m(spec.droop) };
}
export function greyAppearance(id, model, bodyProfile, skin, flagMaterial) {
  let assemblies;
  const scale = bodyProfile.modelScale ?? 1, running = trackSize(skin?.tracks, scale);
  const hips = model.sway?.at ?? Math.max(0, ...model.parts.filter(part => part.swing).map(part => part.swing.pivot[1])),
    headShare = model.sway?.head ?? SWAY_HEAD;
  function appearanceFactory({ root, animator }) {
    const frame = new THREE.Group(), body = new THREE.Group(), swingers = [], flashes = [], strikes = [], rings = [];
    // The swayed parts hang from the hips (body), the legs from the frame.
    body.position.y = hips;
    body.scale.setScalar(scale);
    frame.add(body);
    const above = ([x, y, z]) => [x, y - hips, z];
    // The skin's rotating shell and muzzle effects share its bearing. The
    // simulation retains the weapon mounts and pivot in the body profile.
    const bearing = skin?.turret ?? model.turret;
    const turret = bearing && new THREE.Group(), [turretX, turretZ] = bearing ?? [0, 0];
    let flag;
    if (turret) { turret.position.set(turretX, -hips, turretZ); body.add(turret); }
    const onTurret = ([x, y, z]) => [x - turretX, y, z - turretZ];
    const barrel = turret && bodyProfile.gunHinge && skin?.hinge ? new THREE.Group() : null;
    if (barrel) {
      barrel.position.fromArray(onTurret(skin.hinge));
      turret.add(barrel);
    }
    const onBarrel = at => at.map((v, i) => v - skin.hinge[i]);
    const parts = skin?.parts ?? model.parts;
    if (skin) {
      assemblies ??= {
        body: paintedParts(parts.filter(p => !p.turret && !p.swing && !p.arm), above, skin.finishes),
        arms: skin.arms?.map(({ side, pivot }) => paintedParts(parts.filter(p => p.arm === side),
          ([x,y,z]) => [x-pivot[0], y-pivot[1], z-pivot[2]], skin.finishes)),
        turret: paintedParts(parts.filter(p => p.turret && !(barrel && p.barrel)), onTurret, skin.finishes),
        barrel: barrel && paintedParts(parts.filter(p => p.barrel), onBarrel, skin.finishes),
        wheel: running && paintedParts(running.wheel, null, skin.finishes).scale(scale, scale, scale),
        shoe: running && paintedParts(running.shoe, null, skin.finishes).scale(scale, scale, 1),
      };
      const paint = !skin.finishes ? coat : skin.wreck ?
        (plateFinish ??= paintedMetal(true, true)) : (trackFinish ??= paintedMetal(true));
      if (assemblies.body) mesh(body, assemblies.body, skin.ink, { material: paint });
      skin.arms?.forEach(({ side, pivot: at }, index) => {
        const pivot = new THREE.Group();
        pivot.position.fromArray(above(at));
        body.add(pivot);
        mesh(pivot, assemblies.arms[index], skin.ink, { material: paint });
        strikes.push({ pivot, side, pitch: -.32, yaw: -.24*side, roll: .09*side });
      });
      if (assemblies.turret) mesh(turret, assemblies.turret, skin.ink, { material: paint });
      if (assemblies.barrel) mesh(barrel, assemblies.barrel, skin.ink, { material: paint });
      if (skin.flag && flagMaterial) {
        const { at, size, rot, stencil } = skin.flag;
        // Use the flag's white print as a cutout over the painted plate.
        // The original cloth and its sRGB texture remain shared and intact.
        const mark = stencil && flagMaterial.map ? derivedMaterial(flagMaterial, "stencil:" + stencil, source => {
          const copy = source.clone();
          copy.alphaMap = source.map;
          copy.map = null;
          copy.alphaTest = stencil;
          return copy;
        }) : flagMaterial;
        flag = mesh(body, geometry("plane", size), skin.ink,
          { pos: above(at), rot, outline: false, material: mark });
        flag.castShadow = false;
      }
    }
    for (const part of parts) {
      if (skin && !part.swing) continue;
      if (part.turret) { addPart(turret, { ...part, at: onTurret(part.at) }); continue; }
      if (part.strike) {
        const pivot = new THREE.Group(), [x, y, z, pitch, yaw, roll] = part.strike;
        pivot.position.set(x, y - hips, z);
        body.add(pivot);
        addPart(pivot, { ...part, at: part.at.map((v, i) => v - part.strike[i]) });
        strikes.push({ pivot, pitch, yaw, roll });
        continue;
      }
      if (part.shape === "torus") {
        rings.push(addPart(body, { ...part, at: above(part.at) }));
        continue;
      }
      if (!part.swing) { addPart(body, { ...part, at: above(part.at) }); continue; }
      const pivot = new THREE.Group();
      pivot.position.fromArray(part.swing.pivot);
      frame.add(pivot);
      addPart(pivot, { ...part, at: part.at.map((v, i) => v - part.swing.pivot[i]) });
      swingers.push({ pivot, amp: part.swing.amp });
    }
    const tracks = running && rigTracks(frame, root, running, assemblies,
      skin.finishes ? (trackFinish ??= paintedMetal(true)) : (runningGear ??= paintedMetal()));
    if (tracks) frame.userData.contactRadii = model.volume.radii.map(r => r * scale);
    const mounts = scale === 1 ? bodyProfile.fixedWeapons : model.fixedWeapons;
    const fixedMuzzles = mounts?.map(({ muzzle }) => {
      const point = new THREE.Object3D();
      point.position.fromArray(barrel ? onBarrel(muzzle) : turret ? onTurret(muzzle) : above(muzzle));
      (barrel ?? turret ?? body).add(point);
      return point;
    });
    const wreckPart = skin?.wreck && turret ? new WreckPart(turret, {
      // The casing lands on its roof hatches, the muzzle on the turf.
      pivot: skin.wreck.ring, at: [3.48, .704, -2.28].map(n => n * scale),
      rotation: [.087, 2.14, Math.PI], reach: 2.9 * scale, flight: 1.62,
    }) : null;
    const fall = skin?.fall && cutterFall(root, frame, body, hips, swingers, strikes, skin.fall);
    root.add(frame);
    return {
      animationTriggers: { melee: MELEE_CUE, fire: { recoil: true },
        fall: fall && { clip: "death", hold: true },
        toss: { recover: .46, cast: true }, pulse: { recover: .49, pulse: true }, lunge: { recover: .29, lunge: true } },
      clipDuration: name => name === "death" && fall ? fall.duration : 0,
      onAnimation(cue, values) { if (cue.hold) fall?.start(values.push); },
      reset: fall?.reset,
      settleFall: fall?.sample,
      wreckPart,
      fixedMuzzles,
      setFixedFlash(index, flash) { fixedMuzzles[index].add(flash.root); flashes.push(flash); },
      setPose(name, phase = 0, motion) {
        if (fall?.active) return;
        const step = Math.sin(phase);
        const wreck = name === "death" ? skin?.wreck : null;
        const recoil = name !== "death" && animator?.firedAt ? shotResponse(performance.now() / 1000 - animator.firedAt) : 0;
        if (!tracks) frame.position.y = name === "walk" ? Math.abs(step) * (model.bob ?? 0) : 0;
        if (wreckPart?.active && !wreck) wreckPart.restore();
        if (turret && !wreckPart?.active) {
          // A frozen or sparsely posed hull may not have shown the latest aim.
          // Keep the angle on screen when it breaks, even on later snapshots.
          const yaw = wreck ? turret.rotation.y : motion?.gunYaw ?? 0;
          if (barrel && !wreck) barrel.rotation.x = motion?.gunPitch ?? 0;
          turret.rotation.set(wreck?.pitch ?? 0, yaw, wreck?.roll ?? 0, "YXZ");
          turret.position.set(turretX, -hips, turretZ);
          if (recoil) {
            turret.position.x -= .115 * Math.sin(yaw) * recoil;
            turret.position.z -= .115 * Math.cos(yaw) * recoil;
            turret.rotation.x -= recoil * .028;
          }
          if (wreck) {
            // Roll the turret about its bearing, not the ground below it.
            turret.position.set(wreck.shift, -wreck.ring, 0).applyQuaternion(turret.quaternion);
            turret.position.x += turretX;
            turret.position.y += wreck.ring - hips - wreck.drop;
            turret.position.z += turretZ;
          }
          body.position.y = hips - (wreck?.settle ?? 0);
          if (flag) flag.visible = !wreck;
          if (wreck) for (const flash of flashes) if (flash.root.visible) flash.show(Infinity);
        }
        if (wreck || barrel) body.rotation.set(0,0,0,"YXZ");
        else body.rotation.set(-((motion?.swayPitch || 0) + (motion?.swayNod || 0) * headShare),
          -(motion?.swayTwist || 0), (motion?.swayLean || 0) + (motion?.swayTilt || 0) * headShare, "YXZ");
        const cue = name !== "death" && animator?.once ? animator.sample() : null;
        const drive = cue?.drive ?? 0;
        body.position.z = .18 * drive;
        body.rotation.x += .28 * drive;
        const call = motion?.signalWindup ? Math.sin(Math.PI * motion.signalWindup) : 0;
        // On a leap, fold in the blades before spreading them on landing.
        // Heavy bodies charge low. Each stomp lifts the forequarters before
        // compression. The ring casters wind in and fan out on release.
        const arc = cue?.lunge && cue.phase < 1 ? 4 * cue.phase * (1 - cue.phase) : 0;
        const cast = cue?.cast || cue?.pulse && rings.length;
        if (!turret) {
          body.position.y = hips + .11 * call;
          if (arc && model.height < 1.4) {
            frame.position.y += .31 * arc;
            body.rotation.x += (.42 * cue.phase - .26) * arc;
          } else if (arc) body.rotation.x += .14 * arc;
          if (cast) {
            body.position.y += .13 * drive;
            body.rotation.x -= .21 * drive;
            body.rotation.y += .22 * drive;
          } else if (cue?.pulse) {
            body.position.y -= .27 * drive;
            body.rotation.x -= .15 * drive;
          }
          body.rotation.x -= .14 * call;
        }
        for (const ring of rings) ring.scale.setScalar(1 + (cast ? .65 * drive : .31 * call));
        for (const { pivot, pitch, yaw, roll } of strikes) {
          const sweep = drive - .67 * arc;
          pivot.rotation.set(pitch * sweep, yaw * sweep, roll * sweep, "YXZ");
        }
        if (!turret && recoil) {
          body.position.z -= .042 * recoil;
          body.rotation.x -= .055 * recoil;
        }
        const gait = Math.min(1, (motion?.moveSpeed ?? 0) / 2) * step;
        for (const { pivot, amp } of swingers) pivot.rotation.x = gait * amp;
      },
      setEquipment() {},
      dispose() {
        tracks?.dispose();
        for (const flash of flashes) flash.dispose();
        frame.removeFromParent();
      },
    };
  }
  return { appearanceFactory, bodyProfile, spawnPoolKey: () => id };
}
export const greyAppearances = (models, bodies, skins = {}, flagMaterial) => Object.fromEntries(
  Object.entries(models).map(([id, model]) => [id, greyAppearance(id, model, bodies[id], skins[id], flagMaterial)]));

// Preserve the running pose on the killing frame. Let the knees buckle
// under the hips, then the case hits and the two axles slap down in turn.
// Use the grave's simulation clock so culling or a skipped pose cannot
// suspend a body mid-fall. Only the picture moves, never the dead collider.
function cutterFall(root, frame, body, hips, legs, arms, spec) {
  const duration = .92, startAngles = new THREE.Euler();
  const clamp = x => Math.min(1, Math.max(0, x));
  const smooth = x => { x = clamp(x); return x*x*(3-2*x); };
  let active = false, side, dir, forward, across, gait, blade, reach, lift;
  function start(push) {
    if (active) return;
    active = true;
    startAngles.copy(body.rotation);
    gait = legs[0].pivot.rotation.x;
    blade = arms[0].pivot.rotation.x;
    reach = body.position.z;
    lift = frame.position.y;
    const s = Math.sin(root.rotation.y), c = Math.cos(root.rotation.y);
    const x = push?.x || 0, z = push?.z || 0, m = Math.max(1,Math.hypot(x,z));
    across = (c*x-s*z)/m;
    forward = (s*x+c*z)/m;
    side = Math.abs(across) > .16 ? -Math.sign(across) : gait < 0 ? -1 : 1;
    dir = forward > .1 ? 1 : -1;
  }
  function sample(age) {
    if (!active) start();
    const t = (duration + age) * spec.rate;
    const recoil = smooth(t/.084)*(1-smooth((t-.083)/.158));
    const buckle = smooth((t-.06)/.26), contact = clamp((t-.085)/.356);
    const slam = contact*contact*(1.65-.65*contact);
    const up = clamp((t-.441)/.173), bounce = 4*up*(1-up);
    const run = 1-(1-clamp(t/.50))**2;
    const faceDown = dir > 0;
    const { pitch, drop, knee, fold, spread } = faceDown ? spec.front : spec.back;
    const down = hips*drop;
    frame.position.set(.32*across*run, lift*(1-buckle)-down*(.45*buckle+.55*slam)+.068*bounce,
      (.36*forward + .22*gait)*run);
    body.position.z = reach*(1-buckle);
    body.rotation.set(startAngles.x*(1-buckle)+.39*forward*recoil-dir*.16*buckle*(1-slam)
      + pitch*slam - dir*.176*bounce, startAngles.y*(1-buckle) + (.27*side + .41*across)*run,
      startAngles.z*(1-buckle)+side*(.32*buckle-.25*slam+.071*bounce), "YXZ");
    for (let i=0; i<2; i++) {
      const foot = i ? 1 : -1, sign = arms[i].side;
      const leg = smooth((t-.018-(foot === side ? .046 : 0))/.32);
      const theta = -foot*gait*(1-leg)+dir*(knee*leg+.04*foot*side*slam-.15*bounce);
      legs[i].pivot.rotation.x = theta;
      // Lower the hips only as far as the planted heel or toe allows.
      const sole = Math.sin(theta)*(theta > 0 ? spec.toe : spec.heel);
      frame.position.y = Math.max(frame.position.y, sole-hips*(1-Math.cos(theta))-.014*hips);
      const arm = arms[i].pivot, hit = sign === side ? .579 : .517, a = clamp((t-.13)/(hit-.13));
      const tap = Math.sin(Math.PI*clamp((t-hit)/.151));
      arm.rotation.set(blade*(1-buckle) - dir*(.34*recoil+fold*(faceDown ? 1-(1-a)**1.4 : a*a)+(faceDown ? .14 : -.23)*tap),
        sign*(.65*recoil+.95*buckle+(spread-.95)*a), sign*.18*(buckle-a), "YXZ");
    }
  }
  function reset() {
    active = false;
    frame.position.set(0,0,0);
  }
  return { duration, start, sample, reset, get active() { return active; } };
}
