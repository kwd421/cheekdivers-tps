import * as THREE from "three";
import { CinematicCamera } from "./cinematic-camera.js";

// Virtual cameras (the way Unity's Cinemachine shoots a scene): instead of a
// camera place every few tenths of a second, each shot says what it follows
// and what it looks at, and the brain films whatever those things really do.
// A shot (data, `spec.shots`, ordered by `t`):
//   t       s the shot goes live; it runs to the next shot's t (the last to spec.length)
//   blend   s it eases in from the shot before (0 or left out: a cut)
//   follow  a target's name the camera rides with ("anchor" or one set with
//           point()); left out: it stands at the anchor
//   at, to  [x,y,z] metres from the followed target (turned by the heading);
//           `to` (optional): where it has dollied by the shot's end (eased)
//   look    a target's name it aims at; lookAt [x,y,z] metres added to it
//   damping s the camera trails the followed target (0: locked to it)
//   aimDamping s the aim trails the look target (0: locked)
//   fov, fovTo  vertical degrees at the start and (optional) the end
//   noise   metres of hand-held drift (slow sines; the look moves 1.5 times it)
// spec.impulses: [{ t, amp, decay }]: a jolt at t (s), amp metres, dying at
// e^(-decay s): a landing's camera kick, felt by whichever shot is live.
// Targets are world points the scene keeps up to date (point(name) returns
// the vector to write into). Damped state needs time to run forward; a step
// back in time (scrubbing) puts every shot back on its target.
const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (u) => Math.min(1, Math.max(0, u));
const ease = (dt, damping) => damping > 0 ? 1 - Math.exp(-dt / damping) : 1;
export class VirtualCameraBrain extends CinematicCamera {
  constructor(spec, options) {
    super([{ t: 0, at: [0, 0, 0], look: [0, 0, 0], fov: 50 }], options);
    this.spec = spec;
    this.shots = spec.shots;
    this.targets = new Map([["anchor", this.anchor]]);
    this.state = this.shots.map(() => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, live: false }));
    this.last = -Infinity;
    this.live = -1;
    this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3();
    this.impulses = spec.impulses ?? [];
    this.motionScale = 1;
  }
  get length() { return this.spec.length; }
  // The point a scene moves each frame for target `name`.
  point(name) {
    if (!this.targets.has(name)) this.targets.set(name, new THREE.Vector3());
    return this.targets.get(name);
  }
  // Index of the shot live at `time`.
  shotAt(time) {
    let i = 0;
    while (i < this.shots.length - 1 && time >= this.shots[i + 1].t) i++;
    return i;
  }
  // Where shot i wants the camera at `time` (into out.pos, out.look, out.fov).
  ideal(i, time, out) {
    const shot = this.shots[i], end = this.shots[i + 1]?.t ?? this.length;
    const k = smooth(clamp01((time - shot.t) / Math.max(1e-3, end - shot.t)));
    const at = shot.to ? this.v.fromArray(shot.at).lerp(this.v2.fromArray(shot.to), k) : this.v.fromArray(shot.at);
    this.offset(out.pos, this.targets.get(shot.follow) ?? this.anchor, at);
    this.offset(out.look, this.targets.get(shot.look) ?? this.anchor, shot.lookAt ? this.v.fromArray(shot.lookAt) : this.v.set(0, 0, 0));
    out.fov = shot.fov + ((shot.fovTo ?? shot.fov) - shot.fov) * k;
  }
  offset(out, base, v) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    out.set(base.x + v.x * c + v.z * s, base.y + v.y, base.z - v.x * s + v.z * c);
  }
  // Advance shot i's damped camera to `time` (dt s since the last frame).
  run(i, time, dt, snap) {
    const shot = this.shots[i], s = this.state[i], want = this.want ??= { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50 };
    this.ideal(i, time, want);
    if (snap || !s.live) { s.pos.copy(want.pos); s.look.copy(want.look); s.fov = want.fov; s.live = true; return s; }
    s.pos.lerp(want.pos, ease(dt, shot.damping ?? 0));
    s.look.lerp(want.look, ease(dt, shot.aimDamping ?? 0));
    s.fov = want.fov;
    return s;
  }
  sample(time) {
    const dt = time - this.last, back = dt < 0 || dt > .5;
    this.last = time;
    const i = this.shotAt(time), shot = this.shots[i];
    if (i !== this.live) { for (let j = 0; j < this.state.length; j++) if (j !== i && j !== this.live) this.state[j].live = false; this.live = i; }
    const cur = this.run(i, time, dt, back);
    const blend = shot.blend > 0 && i > 0 ? smooth(clamp01((time - shot.t) / shot.blend)) : 1;
    if (blend < 1) {
      const prev = this.run(i - 1, time, dt, back);
      this.position.lerpVectors(prev.pos, cur.pos, blend);
      this.target.lerpVectors(prev.look, cur.look, blend);
      this.fov = prev.fov + (cur.fov - prev.fov) * blend;
    } else {
      this.position.copy(cur.pos); this.target.copy(cur.look); this.fov = cur.fov;
      if (i > 0) this.state[i - 1].live = false;
    }
    // Hand-held drift (slow) and the impulses' jolts (fast, dying).
    const n = blend < 1 ? (this.shots[i - 1].noise ?? 0) + ((shot.noise ?? 0) - (this.shots[i - 1].noise ?? 0)) * blend : shot.noise ?? 0;
    let jolt = 0;
    for (const { t, amp, decay } of this.impulses) if (time >= t) jolt += amp * Math.exp(-decay * (time - t));
    const hx = n * (Math.sin(time * 1.3) + .5 * Math.sin(time * 2.9 + 1.7)), hy = n * (Math.sin(time * 1.7 + .4) + .5 * Math.sin(time * 3.7));
    const jx = jolt * (Math.sin(time * 41) + .6 * Math.sin(time * 97 + 1.3)), jy = jolt * (Math.sin(time * 53 + .7) + .6 * Math.sin(time * 89));
    const scale = this.motionScale;
    this.position.x += scale * (hx + jx); this.position.y += scale * (hy + jy);
    this.target.x += scale * (1.5 * hx + 2 * jx); this.target.y += scale * (1.5 * hy + 2 * jy);
    this.shake = 0;
  }
  // The live shot's name (a preview's label).
  get shotName() { return this.shots[Math.max(0, this.live)]?.name ?? ""; }
}
