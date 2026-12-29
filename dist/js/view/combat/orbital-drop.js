import { Color, Group, Vector3 } from "three";
import { MODEL_PROPS } from "../../content/world/model-props.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";

const up = new Vector3(0, 1, 0);
const wake = [new Vector3(), new Vector3(), new Vector3()];
const beam = new Vector3(), span = new Vector3();
const amber = new Color(0xff981e), white = new Color(0xfff6d2);

// One standing, feet-first payload per caller, sharing the static prop.
export class OrbitalDrop {
  constructor(scene, { model, size, height }) {
    const group = this.group = new Group(), spec = MODEL_PROPS[model];
    this.height = height;
    this.size = size;
    this.vents = spec.vents ?? [];
    group.visible = false;
    group.scale.setScalar(size / spec.height);
    group.userData.modelSlot = { id: model };
    scene.add(group);
    fillModelSlots(group);
  }

  update(cast, eye, particles, batch, audio, glow) {
    const group = this.group, shell = cast.shells?.[0], age = cast.age;
    const id = cast.id ?? cast, previous = this.lastAge;
    this.lastAge = age;
    if (shell?.fired) {
      // The flash batch updates before the cast. Bridge that one frame only
      // when we saw the preceding pose, never on a late network sample.
      group.visible = this.id === id && previous < shell.time && age - previous <= 1 / 30 + 1e-8;
      if (group.visible && batch && glow) this.leak(0, eye, batch, glow);
      return;
    }
    group.visible = Boolean(shell && age >= 0 && age < shell.time);
    if (!group.visible) return;
    const { at, hit } = shell;
    const fresh = this.id !== id;
    if (fresh) {
      this.id = id;
      // Face the viewer on release, then stay put even if they walk around it.
      this.yaw = Math.atan2(eye.x - at.x, eye.z - at.z);
      this.landed = false;
    }
    const since = age - hit;
    if (since < 0 && since >= -.35 && (fresh || previous < hit - .35)) audio?.cue("hellpod:rush", { at });
    if (since < 0 && since >= -.085 && (fresh || previous < hit - .085)) particles?.gust?.(at);
    if (!this.landed && since >= 0) {
      this.landed = true;
      if (since < .25) {
        if (shell.attached) particles?.impact?.(at, up, at.y, false);
        else { particles?.dust(at); particles?.slam?.(at); }
      }
    }
    // The calf mesh ends at 19.5% of the height. Leave both knees above the ground through the tilt.
    const fall = Math.min(1, age / hit);
    const buried = since > 0 ? 1 - Math.max(0, 1 - since / .04) ** 3 : 0;
    const ring = since > 0 && since < .58 ? Math.exp(-9 * since) * Math.sin(46 * since) : 0;
    group.position.copy(at);
    group.position.y += this.height * (1 - fall * fall) - this.size * .19 * buried;
    group.rotation.set(-.05 - .08 * ring, this.yaw, .14 * ring, "YXZ");
    if (batch && since > .14 && glow) this.leak(shell.time - age, eye, batch, glow);
    // A short wake, as long as the last 80 ms of travel. Recede up
    // from the impact and dissolve within a few frames.
    if (!batch || fall < .32 || since >= .14) return;
    const fade = fall * (1 - Math.max(0, since) / .14);
    const length = this.height * (fall ** 2 - (fall - .08 / hit) ** 2);
    for (let lane = -1; lane <= 1; lane++) {
      const side = lane * this.size * .29;
      const y = group.position.y + this.size * .64 + Math.max(0, since) * 20;
      for (let i = 0; i < wake.length; i++) {
        const dx = side * (1 + i * .13);
        wake[i].set(at.x + dx * Math.cos(this.yaw), y + length * i * (.5 + .08 * lane), at.z - dx * Math.sin(this.yaw));
      }
      batch.addFacing(wake, eye, lane ? .07 : this.size * .36, fade * (lane ? .5 : .21));
    }
  }
  // Sparks under the skin, then tapering shafts on the stressed syllables.
  // Both the hot point and beam stay on the moving model in the host and guest views.
  leak(left, eye, batch, glow) {
    const { quaternion: turn, scale, position } = this.group;
    const flash = Math.max(0, 1 - left / .21) ** 2;
    // Keep the tiny openings fixed. Fan the shafts farther apart while
    // the face is only a few pixels across beyond the lethal radius.
    const spread = Math.min(1, eye.distanceTo(position) / 36);
    for (const [x, y, z, degrees, lead, aperture = 1] of this.vents) {
      if (left > lead) continue;
      // Each opening snaps wide, catches briefly and vents again. Let the
      // tips flare independently. A large halo at the roots erases the face.
      const t = lead - left, open = Math.min(1, 16*t), surge = Math.exp(-7*t);
      const spark = open * (.63 + .15*Math.sin(33*t) + .22*surge);
      const length = open * (.63 + .81*spark + 1.33*surge + 2.87*(t/lead)**2 + 5*flash) * (1 + .82*spread);
      const a = degrees * Math.PI / 180 + .063*Math.sin(19*t);
      const source = wake[0].set(x, y, z).multiply(scale).applyQuaternion(turn).add(position);
      beam.set(Math.cos(a), Math.sin(a), .59).applyQuaternion(turn).multiplyScalar(length);
      wake[1].copy(source).addScaledVector(beam, .36);
      wake[2].copy(source).add(beam);
      const w = open * ((.052 + .055*spark) * aperture + .12*flash) * (1 + .67*spread);
      batch.addFacing(wake, eye, w, spark);
      // A narrow bent core splits away from its fan. Keep all twelve ribbons
      // in the existing batch; the black band between the eyes remains dark.
      const bend = a + (x < 0 ? -1 : 1) * (.31 - .14*flash);
      beam.set(Math.cos(bend), Math.sin(bend), .45).applyQuaternion(turn);
      wake[1].lerpVectors(source, wake[1], .49);
      wake[2].copy(wake[1]).addScaledVector(beam, length * .82);
      batch.addFacing(wake, eye, w * .32, open);
      const radius = open * ((.135 + .055*spark) * aperture + .35*flash);
      glow.add(source, turn, span.setScalar(radius), amber, spark);
      glow.add(wake[1], turn, span.setScalar(w*2.6), white, open);
    }
  }
  dispose() {
    this.group.removeFromParent();
  }
}
