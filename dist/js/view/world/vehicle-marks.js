import * as THREE from "three";
import { GroundDecalBatch } from "../../engine/render/ground-projection.js";

const CAPACITY = 384, LIFE = 9, STEP = .46;
const UP = new THREE.Vector3(0, 1, 0), RUBBER = new THREE.Color(0x25201b);
const { smoothstep } = THREE.MathUtils;

// Soft shoulders, two grooves and finer strands of rubber along the tread.
// The ends meet at full strength. The projection pass caps overlapping ink.
function tread() {
  const size = 64, pixels = new Uint8Array(size * size * 4).fill(255);
  for (let x = 0; x < size; x++) {
    const u = Math.abs((x + .5) / size - .5);
    const strip = (1 - smoothstep(u, .32, .5)) * (.38 + .62 * smoothstep(Math.abs(u - .17), .01, .045));
    for (let y = 0; y < size; y++) {
      const ends = smoothstep(Math.min(y, size - 1 - y), 0, 5);
      const grain = .85 + .08 * Math.sin(4.7 * x) + .07 * Math.cos(x * 19 + y * 3.7);
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * strip * ends * grain);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export class TyreMarks extends GroundDecalBatch {
  constructor({ scene, movingRoots }, query, dust) {
    super(scene, new THREE.MeshBasicMaterial({ map: tread(), transparent: true, depthWrite: false,
      toneMapped: false }), CAPACITY, { fixed: true });
    this.mesh.name = "Tyre marks";
    this.query = query;
    // A tailgate occludes the tracks below it, just like a moving player.
    // Leave its entire branch out of the projector's receiver captures.
    this.movingRoots = movingRoots;
    this.roots = [];
    for (const [v, root] of query.vehicleViews) if (movingRoots && v.spec.wheels?.length && !movingRoots.has(root)) {
      movingRoots.add(root);
      this.roots.push(root);
    }
    this.dust = dust;
    this.scrub = new WeakMap();
    this.point = new THREE.Vector3();
    this.head = this.live = this.time = 0;
    this.marks = Array.from({ length: CAPACITY }, () => ({
      at: new THREE.Vector3(), from: new THREE.Vector3(), rotation: new THREE.Quaternion(),
      half: 0, strength: 0, time: 0, vehicle: null, left: false, previous: -1,
    }));
  }

  // Both axles lift soil. Only the rear spins up a black stripe and tyre
  // squeal. Sample the contact of each wheel on the displayed suspension.
  record(rig, state, dt) {
    const motion = state?.displayPose ?? state, speed = Math.abs(motion?.speed);
    const { along, across, turn, jumped, yaw } = rig.last;
    const rolling = motion?.lifts && !motion.carried && !state.stowed && !state.broken && !state.tipped &&
      !state.righting && speed > 1.6 && !jumped && dt < .18 && Math.abs(turn) < .25;
    // A second render of the same snapshot must not restart the tyre sound.
    if (rolling && !along && !across && !turn) return;
    let scrub = 0;
    for (const w of rig.wheels) {
      if (!rolling || !Number.isFinite(motion.lifts[w.index])) { w.marking = false; w.dustTravel = 0; continue; }
      const { at, radius, steer } = w.spec;
      const forward = along - at[0] * turn, cross = across + (at[2] + along * .5) * turn;
      const travel = Math.hypot(forward, cross);
      // Rolling in the direction of a steered tyre is not lateral scrub.
      const side = Math.abs(steer ? cross*Math.cos(rig.steer) - forward*Math.sin(rig.steer) : cross);
      const slip = side / Math.max(.001, Math.abs(along));
      const slide = smoothstep(slip, .09, .30) * smoothstep(speed, 3, 8);
      const strength = Math.max(slide, motion.braking ? .8 * smoothstep(speed, 1.6, 7) : 0);
      // Loose ground lifts even with full grip. Measure tread travel, not
      // frame count. A fast slide carries the spray across the axle too.
      w.dustTravel += travel;
      // Split the same emission budget between the leading edge of the
      // rut and the heavier, more frequent spray behind the powered axle.
      const spacing = Math.max(steer ? 1.28-.56*strength : .85-.44*strength,
        travel * (steer ? .1 : .07) / Math.max(dt,.001));
      if ((steer || strength < .04) && w.dustTravel < spacing) { w.marking = false; continue; }
      const p = this.point.set(at[0], at[1] + motion.lifts[w.index] - radius, at[2]).applyMatrix4(rig.group.matrixWorld);
      let dirt = false;
      if (w.dustTravel >= spacing || (!w.marking && strength > .4)) {
        w.dustTravel %= spacing;
        const surface = this.query.map?.stepAt?.(p.x, p.z);
        dirt = surface === "stepGrass" || surface === "stepEarth";
      }
      if ((steer || strength < .04) && !dirt) { w.marking = false; continue; }
      const a = w.track ?? p, dx = p.x - a.x, dz = p.z - a.z, distance = Math.hypot(dx, dz);
      const close = w.marking && distance < STEP && Math.abs(p.y - a.y) < .1;
      if (close && !dirt) {
        scrub = Math.max(scrub, strength);
        continue;
      }
      const y = this.query.surfaceHeightAt(p.x, p.z);
      if (Math.abs(p.y - y) > .10) { w.marking = false; continue; }
      if (dirt && travel > 0) {
        const sin = Math.sin(yaw), cos = Math.cos(yaw);
        p.y = y;
        // A sliding tread throws a fan out of the furrow. Keep the two
        // tracks clear instead of projecting a wall back at the camera.
        const fan = Math.sign(at[0]) * (1.79 * strength + (steer ? .65 : .15)) - cross / travel;
        this.dust?.(p, cos * fan - sin * forward / travel, -sin * fan - cos * forward / travel,
          steer ? strength*.72 : strength, smoothstep(speed, 1.6, 20) * (steer ? .75 : 1));
      }
      if (steer || strength < .04) { w.marking = false; continue; }
      scrub = Math.max(scrub, strength);
      if (close) continue;
      if (w.marking && distance >= STEP && distance < 2.2 && Math.abs(p.y - a.y) < .8) {
        const mark = this.marks[this.head++ % CAPACITY];
        this.live = Math.min(CAPACITY, this.live + 1);
        mark.at.lerpVectors(a, p, .5);
        mark.from.copy(a);
        mark.vehicle = state;
        mark.left = at[0] < 0;
        mark.previous = w.lastMark;
        w.lastMark = this.head - 1;
        mark.rotation.setFromAxisAngle(UP, Math.atan2(dx, dz));
        mark.half = distance * .60;
        mark.strength = .68 * strength;
        mark.time = this.time;
      } else w.lastMark = -1;
      a.copy(p);
      w.marking = true;
    }
    if (scrub) this.scrub.set(state, scrub);
    else this.scrub.delete(state);
  }

  // Reuse the most recent contact on each tyre and join only near-straight
  // stretches. Never cut a chord through a drift or across a gap in contact.
  bendGrass(bend, position, vehicle) {
    const oldest = this.head - this.live;
    let sides = 0;
    for (let i = this.head - 1; i >= oldest && sides !== 3; --i) {
      const mark = this.marks[i % CAPACITY], age = this.time - mark.time;
      if (age >= 3) break;
      const side = mark.left ? 1 : 2;
      if (sides & side || (vehicle && vehicle !== mark.vehicle) || mark.at.distanceToSquared(position) > 14 ** 2) continue;
      vehicle = mark.vehicle;
      sides |= side;
      const end = this.point.lerpVectors(mark.from, mark.at, 2);
      let start = mark;
      while (start.previous >= oldest) {
        const prev = this.marks[start.previous % CAPACITY];
        if (prev.from.distanceToSquared(end) > 7 ** 2 || Math.abs(prev.rotation.dot(mark.rotation)) < .999) break;
        start = prev;
      }
      bend.press(end, start.from, 1 - smoothstep(age, 1.8, 3));
    }
  }

  draw(dt) {
    this.time += dt;
    if (!this.live) return;
    let first = this.head - this.live;
    if (this.packed === this.head && (!dt || this.time - this.marks[first % CAPACITY].time < LIFE * .6)) return;
    while (first < this.head && this.time - this.marks[first % CAPACITY].time >= LIFE) first++;
    this.live = this.head - first;
    this.packed = this.head;
    this.clear();
    for (let i = first; i < this.head; i++) {
      const m = this.marks[i % CAPACITY], fade = 1 - smoothstep(this.time - m.time, LIFE * .6, LIFE);
      // Several sliding cars may fill the ring before the oldest ink dries.
      const room = smoothstep(i + CAPACITY - this.head, 0, 40);
      this.add(m.at, m.rotation, this.scale.set(.13, 1, m.half), RUBBER, m.strength * Math.min(fade, room), 1);
    }
    this.flush();
  }

  onDestroy() {
    for (const root of this.roots) this.movingRoots.delete(root);
    this.material.map.dispose();
    this.dispose();
  }
}
