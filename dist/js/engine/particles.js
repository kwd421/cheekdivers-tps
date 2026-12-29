import * as THREE from "three";
import { FX_LAYER, SCENE_DEPTH, fxMaterials, glowing } from "./core/bloom-pipeline.js";
import { NEAR_FADE } from "./near-view.js";
import { MeshEffectBatch, prepareStreamingAttribute, uploadStreamingPrefix } from "./render/effect-batch.js";

// REEDLINE engine: flipbook particle effects, the subset of Unity's Shuriken
// modules the imported toon packs use (fx/*.js holds their settings). An
// effect is a list of emitters; each emitter draws its live particles as one
// instanced quad mesh, facing the camera or lying flat on the ground.
//
// Emitter fields (ranges are [min, max], picked per particle):
//   texture   image URL (a tiles[0] x tiles[1] flipbook, played once per life)
//   blend     "add" (light, black adds nothing) or "alpha"
//   rate      particles a second; perArea: rate is per m² of the shape's disc
//   life, size (m), speed (m/s, outward/up), gravity (Unity's modifier: -1
//   rises at 9.81 m/s²), spin (start rotation, rad)
//   color     [r, g, b, a]; colorLife { c: [[t, [r, g, b]]], a: [[t, a]] }
//             multiplies it over the life
//   gain      colour multiplier in linear light (a shader's tint)
//   soften    fade the sprite into solid surfaces over this many metres
//             where scene depth is already available (no depth prepass)
//   shape     { type: "point" | "sphere" | "disc" | "ring", radius }: a point
//             sends particles up, a sphere out in every direction; "flat" lays the
//             quads on the ground (Unity's horizontal billboard)
//   max       live particles at most
//   cone      burst() spread (rad) round its direction
//   bounce    a burst's particles land on its floor height, keeping this
//             share of their fall speed (and half their roll) each bounce
//   spinRate  turning while alive (rad/s, a range: either way)
//   drag      velocity lost a second (1/s, exponential): Unity's Limit
//             Velocity over Lifetime drag, pixelfx's drag
//   stretch   Unity's Stretched Billboard speed scale: a camera-facing quad
//             lengthens along its screen velocity by speed x stretch (s), for
//             shrapnel and spark streaks (start rotation is ignored then)
//   sizeLife  [[t, multiplier]]: Unity's Size over Lifetime
//   mesh      a small solid (a BufferGeometry about its origin, size 1) drawn
//             in place of the quad: tumbling about its own random axis at
//             spinRate, two-tone lit, opaque until its colorLife fades it
//             (a spent wrapper, view/fx/candy-burst.js). Its texture is
//             mapped by the mesh's uvs.
//   rest      how high over its floor a landed particle's centre lies, times
//             its size (0.5 without: a quad's half)
//   recycle   a burst with every particle flying takes the oldest one
//             (else the new ones are not made)
// burst(count, at, direction, floor, tint): tint [r, g, b] times the
// particles' colour (none: white).
// Billboards and tumbling debris thin out where they would cover the picture
// (near-view.js).
// The ground plane is the effect's local y = 0; `radius` handed to
// ParticleEffect scales disc and ring shapes.
const loader = new THREE.TextureLoader(), textures = new Map();
function texture(url) {
  if (!textures.has(url)) {
    const t = loader.load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    textures.set(url, t);
  }
  return textures.get(url);
}
const quad = new THREE.PlaneGeometry(1, 1);
const UP = new THREE.Vector3(0, 1, 0), basis = new THREE.Quaternion(), throwDir = new THREE.Vector3();
const scale = new THREE.Vector3();
const between = (range) => range[0] + Math.random() * (range[1] - range[0]);
const WHITE = [1, 1, 1];
// One particle is STRIDE numbers in its emitter's `state` (no object per particle).
const AGE = 0, LIFE = 1, SIZE = 2, SPIN = 3, SPIN_RATE = 4, X = 5, Y = 6, Z = 7, VX = 8, VY = 9, VZ = 10, G = 11, FLOOR = 12,
  AX = 13, AY = 14, AZ = 15, TR = 16, TG = 17, TB = 18, STRIDE = 19;
const range = (v) => (Array.isArray(v) ? v : [v, v]);
// Piecewise-linear key lookup: keys [[t, value]], value a number or array.
function sample(keys, t, rgb = null) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const t1 = keys[i][0], v1 = keys[i][1];
    if (t <= t1) {
      const t0 = keys[i - 1][0], v0 = keys[i - 1][1], k = (t - t0) / Math.max(1e-6, t1 - t0);
      if (!rgb) return v0 + (v1 - v0) * k;
      for (let j = 0; j < 3; j++) rgb[j] = v0[j] + (v1[j] - v0[j]) * k;
      return rgb;
    }
  }
  return keys[keys.length - 1][1];
}

const VERTEX = `
attribute vec3 iOffset;
attribute vec4 iColor;
attribute vec3 iData; // size, rotation, frame
attribute vec3 iVel;
#ifdef SOLID
attribute vec3 iAxis;
#endif
uniform vec2 tiles;
uniform float gain;
uniform float lying;
uniform float stretch;
uniform float soften;
varying float vDepthFalloff;
varying vec2 vUv;
varying vec4 vColor;
${NEAR_FADE}
void main() {
  float c = cos(iData.y), s = sin(iData.y);
  vec4 centre = modelViewMatrix * vec4(iOffset, 1.0);
  // Local window depth change for one metre along the view ray. Use the
  // same projection as the sprite, including cinematic near/far changes.
  vDepthFalloff = soften * .5 * (isOrthographic ? abs(projectionMatrix[2][2]) :
    abs(projectionMatrix[3][2]) / max(.0001, centre.z * centre.z));
#ifdef SOLID
  // A solid tumbling about its axis (Rodrigues), lit in two tones from above.
  vec3 k = iAxis, p = position, n = normal;
  p = p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
  n = n * c + cross(k, n) * s + k * dot(k, n) * (1.0 - c);
  vUv = uv;
  vColor = vec4(pow(iColor.rgb, vec3(2.2)) * gain * (dot(n, normalize(vec3(0.3, 1.0, 0.4))) > -0.1 ? 1.0 : 0.62), iColor.a);
  // Hard-edged fragments obscure the view much sooner than soft smoke.
  // Fade the entire instance together, including faces crossing the lens.
  float visible = nearFade(-centre.z, 5.0 * iData.x);
  vColor.a *= visible;
  gl_Position = visible > 0.0 ? projectionMatrix * (centre + modelViewMatrix * vec4(p * iData.x, 0.0)) : vec4(2.0, 2.0, 2.0, 1.0);
  return;
#endif
  vec2 corner = mat2(c, s, -s, c) * position.xy * iData.x;
  if (stretch > 0.0) {
    vec2 v = (modelViewMatrix * vec4(iVel, 0.0)).xy;
    float l = length(v);
    vec2 d = l > 1e-4 ? v / l : vec2(1.0, 0.0);
    corner = d * position.x * (iData.x + l * stretch) + vec2(-d.y, d.x) * position.y * iData.x;
  }
  float frame = floor(iData.z);
  vec2 cell = vec2(mod(frame, tiles.x), tiles.y - 1.0 - floor(frame / tiles.x));
  vUv = (cell + uv) / tiles;
  // Colours are authored in sRGB (Unity's picker); blend in linear, as
  // Unity's linear pipeline does.
  vColor = vec4(pow(iColor.rgb, vec3(2.2)) * gain, iColor.a);
  if (lying > 0.5) gl_Position = projectionMatrix * modelViewMatrix * vec4(iOffset + vec3(corner.x, 0.0, corner.y), 1.0);
  else {
    float near = nearFade(-centre.z, iData.x);
    vColor.a *= near;
    // Not seen: no pixels at all.
    gl_Position = near > 0.0 ? projectionMatrix * (centre + vec4(corner, 0.0, 0.0)) : vec4(2.0, 2.0, 2.0, 1.0);
  }
}`;
const FRAGMENT = `
uniform sampler2D map;
// Under bloom the effects draw into a buffer without depth: test against the
// scene's depth here (core/bloom-pipeline.js).
uniform sampler2D sceneDepth;
uniform vec2 sceneSize;
uniform float sceneDepthOn;
uniform float additive;
varying float vDepthFalloff;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  float coverage = 1.;
  if (sceneDepthOn > 0.5) {
    float gap = texture2D(sceneDepth, gl_FragCoord.xy / sceneSize).r - gl_FragCoord.z;
    if (gap < 0.) discard;
    if (vDepthFalloff > 0.) coverage = smoothstep(0., vDepthFalloff, gap);
  }
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a * coverage;
  if (a < 0.01) discard;
  gl_FragColor = additive > 0.5 ? vec4(vColor.rgb * t.rgb * a, 1.0) : vec4(vColor.rgb * t.rgb, a);
  #include <colorspace_fragment>
}`;

class Emitter {
  constructor(def, radius, name) {
    this.def = def;
    this.radius = ["point", "sphere"].includes(def.shape?.type) ? 0 : radius ?? def.shape?.radius ?? 0;
    this.rate = def.perArea ? def.rate * Math.PI * this.radius * this.radius : def.rate;
    this.max = def.perArea ? Math.ceil(this.rate * range(def.life)[1]) + 4 : def.max;
    this.carry = 0;
    // Particle numbers, and which of them are flying (live, in spawn order) or spare (free).
    this.state = new Float64Array(this.max * STRIDE);
    this.live = new Int32Array(this.max);
    this.liveCount = 0;
    this.free = Int32Array.from({ length: this.max }, (_, i) => i * STRIDE);
    this.freeCount = this.max;
    this.rgb = [1, 1, 1];
    this.ranges = {
      life: range(def.life), size: range(def.size), speed: range(def.speed ?? 0),
      spin: range(def.spin ?? 0), spinRate: range(def.spinRate ?? 0), gravity: range(def.gravity ?? 0),
    };
    const geometry = new THREE.InstancedBufferGeometry().copy(def.mesh ?? quad);
    geometry.instanceCount = 0;
    // Refitted to the live particles each update (culling by their reach).
    geometry.boundingSphere = new THREE.Sphere();
    this.offset = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.velocity = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    for (const a of [this.offset, this.color, this.data, this.velocity]) prepareStreamingAttribute(a);
    geometry.setAttribute("iOffset", this.offset);
    geometry.setAttribute("iColor", this.color);
    geometry.setAttribute("iData", this.data);
    geometry.setAttribute("iVel", this.velocity);
    if (def.mesh) {
      this.axis = prepareStreamingAttribute(new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3));
      geometry.setAttribute("iAxis", this.axis);
    }
    const additive = def.blend === "add";
    this.material = new THREE.ShaderMaterial({
      // Double-sided: a flat quad's front faces down.
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: Boolean(def.mesh),
      side: def.mesh ? THREE.FrontSide : THREE.DoubleSide, defines: def.mesh ? { SOLID: "" } : {},
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: texture(def.texture) }, tiles: { value: new THREE.Vector2(...def.tiles) },
        lying: { value: def.flat ? 1 : 0 }, additive: { value: additive ? 1 : 0 }, gain: { value: def.gain ?? 1 },
        stretch: { value: def.stretch ?? 0 }, soften: { value: def.soften ?? 0 },
        sceneDepth: SCENE_DEPTH.map, sceneSize: SCENE_DEPTH.size, sceneDepthOn: SCENE_DEPTH.on },
    });
    this.material.name = additive ? "Particles (add)" : "Particles (alpha)";
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = name;
    // No live particle: not drawn. The loading warmup shows and unculls
    // every object, so its program still links there.
    this.mesh.visible = false;
    this.mesh.layers.set(FX_LAYER);
    fxMaterials.add(this.material);
    this.mesh.renderOrder = def.blend === "add" ? 3 : 2;
  }
  // count particles at once from `at` (effect space), thrown within
  // def.cone of `direction` (a unit vector), as from a hit. Scale multiplies
  // launch speed and its square root multiplies size. Duration scales life.
  burst(count, at, direction, floor = -Infinity, tint = WHITE, scale = 1, duration = 1) {
    const r = this.ranges, spread = this.def.cone ?? Math.PI / 4;
    const size = Math.sqrt(scale);
    basis.setFromUnitVectors(UP, direction);
    const s = this.state;
    for (let i = 0; i < count && (this.freeCount || this.def.recycle && this.liveCount); i++) {
      if (!this.freeCount) this.dropOldest();
      const tilt = Math.acos(1 - Math.random() * (1 - Math.cos(spread))), turn = Math.random() * Math.PI * 2;
      throwDir.set(Math.sin(tilt) * Math.cos(turn), Math.cos(tilt), Math.sin(tilt) * Math.sin(turn)).applyQuaternion(basis)
        .multiplyScalar(between(r.speed) * scale);
      const p = this.take();
      s[p + SIZE] *= size;
      s[p + LIFE] *= duration;
      s[p + SPIN_RATE] = between(r.spinRate) * (Math.random() < 0.5 ? -1 : 1);
      s[p + X] = at.x; s[p + Y] = at.y; s[p + Z] = at.z;
      s[p + VX] = throwDir.x; s[p + VY] = throwDir.y; s[p + VZ] = throwDir.z;
      s[p + G] = between(r.gravity) * 9.81;
      s[p + FLOOR] = floor;
      s[p + TR] = tint[0]; s[p + TG] = tint[1]; s[p + TB] = tint[2];
      // A random axis (uniform over the sphere) a solid tumbles about.
      const ay = Math.random() * 2 - 1, ring = Math.sqrt(1 - ay * ay), aa = Math.random() * Math.PI * 2;
      s[p + AX] = ring * Math.cos(aa); s[p + AY] = ay; s[p + AZ] = ring * Math.sin(aa);
    }
  }
  // The longest-flying particle back to the spare ones (live is in spawn order).
  dropOldest() {
    this.free[this.freeCount++] = this.live[0];
    this.live.copyWithin(0, 1, this.liveCount--);
  }
  take() {
    const p = this.free[--this.freeCount], r = this.ranges, s = this.state;
    s[p + AGE] = 0;
    s[p + LIFE] = between(r.life);
    s[p + SIZE] = between(r.size);
    s[p + SPIN] = between(r.spin);
    this.live[this.liveCount++] = p;
    return p;
  }
  spawn() {
    const d = this.def, type = d.shape?.type, a = Math.random() * Math.PI * 2,
      r = type === "ring" ? this.radius : type === "disc" ? Math.sqrt(Math.random()) * this.radius : 0,
      speed = between(this.ranges.speed), up = type === "point";
    // A sphere's direction: uniform over the unit sphere.
    const cy = type === "sphere" ? Math.random() * 2 - 1 : 0, ring = Math.sqrt(1 - cy * cy);
    const p = this.take(), c = Math.cos(a), sin = Math.sin(a), s = this.state;
    s[p + X] = c * r; s[p + Y] = d.lift ?? 0; s[p + Z] = sin * r;
    s[p + VX] = up ? 0 : c * ring * speed; s[p + VY] = up ? speed : cy * speed; s[p + VZ] = up ? 0 : sin * ring * speed;
    s[p + G] = between(this.ranges.gravity) * 9.81;
    s[p + SPIN_RATE] = 0;
    s[p + FLOOR] = -Infinity;
    s[p + TR] = s[p + TG] = s[p + TB] = 1;
    s[p + AX] = 0; s[p + AY] = 0; s[p + AZ] = 1;
  }
  reset() {
    for (let i = 0; i < this.liveCount; i++) this.free[this.freeCount++] = this.live[i];
    this.carry = this.liveCount = this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }
  update(dt, emitting) {
    if (emitting) {
      this.carry += this.rate * dt;
      while (this.carry >= 1 && this.liveCount < this.max) { this.carry--; this.spawn(); }
      this.carry = Math.min(this.carry, 1);
    }
    if (!this.liveCount) return;
    const d = this.def, frames = d.tiles[0] * d.tiles[1], hold = d.drag ? Math.exp(-d.drag * dt) : 1;
    const rest = d.rest ?? 0.5;
    // Bounds: centres' box, padded by the largest quad's half diagonal. A
    // camera-facing quad (and its stretch) spans view-space metres, so its
    // reach is taken in the effect's local units (divided by the smallest scale).
    const e = this.mesh.matrixWorld.elements, sx = scale.set(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])),
      big = Math.max(sx.x, sx.y, sx.z), small = Math.min(sx.x, sx.y, sx.z), view = d.flat ? 1 : 1 / small, stretch = d.stretch ?? 0;
    let n = 0, x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, reach = 0;
    const s = this.state, live = this.live, count = this.liveCount;
    for (let i = 0; i < count; i++) {
      const p = live[i], age = s[p + AGE] += dt, life = s[p + LIFE];
      if (age >= life) { this.free[this.freeCount++] = p; continue; }
      let vx = s[p + VX], vy = s[p + VY] - s[p + G] * dt, vz = s[p + VZ];
      if (hold !== 1) { vx *= hold; vy *= hold; vz *= hold; }
      const x = s[p + X] += vx * dt, z = s[p + Z] += vz * dt;
      let y = s[p + Y] += vy * dt;
      if (s[p + SPIN_RATE]) s[p + SPIN] += s[p + SPIN_RATE] * dt;
      // Landed: resting on the floor (its bottom at floor height).
      if (d.bounce !== undefined && y < s[p + FLOOR] + s[p + SIZE] * rest) {
        y = s[p + Y] = s[p + FLOOR] + s[p + SIZE] * rest;
        vy = Math.abs(vy) > 0.8 ? -vy * d.bounce : 0;
        vx *= 0.6; vz *= 0.6; s[p + SPIN_RATE] *= 0.5;
      }
      s[p + VX] = vx; s[p + VY] = vy; s[p + VZ] = vz;
      const t = age / life, c = d.colorLife ? sample(d.colorLife.c, t, this.rgb) : WHITE,
        alpha = d.colorLife ? sample(d.colorLife.a, t) : 1;
      this.offset.setXYZ(n, x, y, z);
      this.color.setXYZW(n, d.color[0] * c[0] * s[p + TR], d.color[1] * c[1] * s[p + TG], d.color[2] * c[2] * s[p + TB], d.color[3] * alpha);
      if (this.axis) this.axis.setXYZ(n, s[p + AX], s[p + AY], s[p + AZ]);
      const size = s[p + SIZE] * (d.sizeLife ? sample(d.sizeLife, t) : 1);
      this.data.setXYZ(n, size, s[p + SPIN], Math.min(frames - 1, t * frames));
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
      const length = Math.abs(size) + (stretch ? Math.hypot(vx, vy, vz) * big * stretch : 0);
      reach = Math.max(reach, Math.hypot(length, size) * 0.5 * view);
      this.velocity.setXYZ(n, vx, vy, vz);
      live[n++] = p;
    }
    this.liveCount = n;
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) {
      const sphere = this.mesh.geometry.boundingSphere;
      sphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      sphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + reach;
      // A zero scale (or an unplaced effect) cannot bound its quads.
      this.mesh.frustumCulled = Number.isFinite(sphere.radius) && small > 0;
      uploadStreamingPrefix(this.offset, n);
      uploadStreamingPrefix(this.color, n);
      uploadStreamingPrefix(this.data, n);
      uploadStreamingPrefix(this.velocity, n);
      if (this.axis) uploadStreamingPrefix(this.axis, n);
    }
  }
  dispose() {
    this.mesh.geometry.dispose();
    fxMaterials.delete(this.material);
    this.material.dispose();
  }
}

export class ParticleEffect {
  // emitters: the effect's emitter defs; radius scales disc and ring shapes;
  // name: what the profiler calls its draws.
  constructor(emitters, { radius = null, name = "Particles" } = {}) {
    this.group = new THREE.Group();
    this.emitters = emitters.map((def) => new Emitter(def, radius, name));
    for (const e of this.emitters) this.group.add(e.mesh);
    this.emitting = true;
  }
  // Stop emitting; the live particles play out.
  stop() {
    this.emitting = false;
  }
  reset() {
    this.emitting = true;
    for (const emitter of this.emitters) emitter.reset();
  }
  get done() {
    if (this.emitting) return false;
    for (const emitter of this.emitters) if (emitter.liveCount) return false;
    return true;
  }
  update(dt) {
    for (const e of this.emitters) e.update(dt, this.emitting);
  }
  // count particles from `at` along `direction`, each from an emitter
  // picked at random (floor: where bouncing ones land).
  burst(count, at, direction, floor) {
    for (let i = 0; i < count; i++)
      this.emitters[Math.floor(Math.random() * this.emitters.length)].burst(1, at, direction, floor);
  }
  dispose() {
    this.group.removeFromParent();
    for (const e of this.emitters) e.dispose();
  }
}

// Explicitly driven emitter for effects with their own timing curves. Like
// the flipbook emitter, it draws one batch of quads per appearance. A flat
// emitter uses the instance rotation; a billboard faces the active camera.
// near: billboards thin out where they would cover the picture (near-view.js).
export class ParticleBatch extends MeshEffectBatch {
  constructor(scene, material, capacity, { flat = false, pointSize = false, gain = 0, order = 0, fixed = false, near = false } = {}) {
    material.vertexColors = true;
    material.forceSinglePass = true;
    const geometry = quad.clone();
    if (flat) geometry.rotateX(-Math.PI / 2);
    super(scene, geometry, material, capacity, { order, fixed });
    if (gain) glowing(this.mesh, gain);
    if (flat) return;
    const beforeCompile = material.onBeforeCompile;
    const key = gain ? "fx-glow" : "plain";
    material.onBeforeCompile = function (shader, renderer) {
      beforeCompile.call(this, shader, renderer);
      if (near) shader.vertexShader = shader.vertexShader.replace("void main() {", `${NEAR_FADE}\nvoid main() {`);
      shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
        vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        ${pointSize ? "size.x /= projectionMatrix[0][0]; size.y /= projectionMatrix[1][1];" : ""}
        ${near ? "vColor.a *= nearFade(-mvPosition.z, size.y);" : ""}
        mvPosition.xy += transformed.xy * size;
        gl_Position = projectionMatrix * mvPosition;
      `);
    };
    material.customProgramCacheKey = () => `particle-billboard-${key}-${pointSize}-${near}`;
  }
}
