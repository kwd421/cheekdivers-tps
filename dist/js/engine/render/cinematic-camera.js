import * as THREE from "three";

// A scripted camera over the raid's own (Renderer.updateCamera calls apply()
// last). Data, not code: `keys` are shots at times `t` (s) with
//   at    [x, y, z]  where the camera stands, metres from the anchor
//   look  [x, y, z]  what it looks at, metres from the anchor
//   fov   vertical field of view (degrees)
//   shake metres of tremor (eased between keys, 0 if left out): a few sines of
//         the time, in both the stand and the look, so the frame jolts as a whole
// Between keys everything eases (smoothstep), so a shot holds as two equal
// keys. The anchor and heading are set each frame (aim): offsets are turned
// by `heading` about the vertical. `weight` (0..1) fades it over the game's
// own camera, in and out. Nothing is made after construction; off (weight 0,
// not driven) it costs nothing and the game camera is untouched.
const smooth = (u) => u * u * (3 - 2 * u);
export class CinematicCamera {
  // hideLayers: camera layers it turns off while it shows (world labels); hideMaterials: () => the materials it hides.
  constructor(keys, { near = .1, far = 400, ground, groundClearance = 0, hideLayers = [], hideMaterials = () => [] } = {}) {
    this.keys = keys;
    this.ground = ground;
    this.groundClearance = groundClearance;
    this.hideLayers = hideLayers;
    this.hideMaterials = hideMaterials;
    this.near = near;
    this.far = far;
    this.anchor = new THREE.Vector3();
    this.heading = 0;
    this.time = 0;
    this.weight = 0;
    this.active = false;
    this.saved = { fov: 0 };
    this.appliedFov = 0;
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.fov = 0;
    this.shake = 0;
    this.a = new THREE.Vector3();
    this.b = new THREE.Vector3();
    this.game = new THREE.Vector3();
  }
  // The key times t (s) bound the sequence.
  get length() { return this.keys[this.keys.length - 1].t; }
  // Where the shot is at `time`: fills position, target and fov.
  sample(time) {
    const keys = this.keys, last = keys.length - 1;
    let i = 0;
    while (i < last - 1 && time >= keys[i + 1].t) i++;
    const from = keys[i], to = keys[Math.min(last, i + 1)];
    const k = to.t > from.t ? smooth(Math.min(1, Math.max(0, (time - from.t) / (to.t - from.t)))) : 1;
    this.place(this.position, from.at, to.at, k);
    this.place(this.target, from.look, to.look, k);
    this.fov = from.fov + (to.fov - from.fov) * k;
    this.shake = (from.shake ?? 0) + ((to.shake ?? 0) - (from.shake ?? 0)) * k;
  }
  place(out, from, to, k) {
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    const x = from[0] + (to[0] - from[0]) * k, y = from[1] + (to[1] - from[1]) * k, z = from[2] + (to[2] - from[2]) * k;
    out.set(this.anchor.x + x * c + z * s, this.anchor.y + y, this.anchor.z - x * s + z * c);
  }
  // Drive it this frame: the anchor (the pod), the heading and the time in the
  // sequence; `weight` 0..1 is how much of the shot shows over the game's.
  aim(anchor, heading, time, weight) {
    this.anchor.copy(anchor);
    this.heading = heading;
    this.time = time;
    this.weight = weight;
  }
  // Called after the game camera is placed: lays the shot over it.
  apply(camera, render) {
    // Follow the rig's zoom changes without reading back our last blend.
    if (this.active && camera.fov !== this.appliedFov) this.saved.fov = camera.fov;
    if (this.weight <= 0) {
      if (this.active) this.release(camera, render);
      return;
    }
    if (!camera.isPerspectiveCamera) return;
    if (!this.active) { this.active = true; this.saved.fov = camera.fov; for (const layer of this.hideLayers) camera.layers.disable(layer); this.hidden = [...this.hideMaterials()]; for (const m of this.hidden) m.visible = false; }
    this.sample(this.time);
    const w = this.weight;
    this.game.copy(camera.position);
    if (this.shake > 0) {
      const t = this.time, a = this.shake;
      this.position.x += a * (Math.sin(t * 41) + .6 * Math.sin(t * 97 + 1.3));
      this.position.y += a * (Math.sin(t * 53 + .7) + .6 * Math.sin(t * 89));
      this.target.x += a * 2 * Math.sin(t * 47 + 2.1);
      this.target.y += a * 2 * Math.sin(t * 61 + .4);
    }
    camera.position.lerp(this.position, w);
    // The blended lens may cross a bank even when both end points are clear.
    if (this.ground) {
      const eye = camera.position, y = this.ground(eye.x, eye.z);
      if (Number.isFinite(y)) eye.y = Math.max(eye.y, y + this.groundClearance);
    }
    // The look point of the game's camera is its target; blend there too.
    this.b.copy(render.target).lerp(this.target, w);
    camera.lookAt(this.b);
    camera.fov = this.saved.fov + (this.fov - this.saved.fov) * w;
    this.appliedFov = camera.fov;
    camera.near = this.near;
    camera.far = this.far;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  release(camera, render) {
    this.active = false;
    camera.fov = this.saved.fov;
    for (const layer of this.hideLayers) camera.layers.enable(layer);
    for (const m of this.hidden ?? []) m.visible = true;
    render.resize();
  }
}
