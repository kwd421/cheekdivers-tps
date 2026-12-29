import * as THREE from "three";
import { SHADER_BASICS } from "./render/shader-basics.js";

// REEDLINE engine: a flash along an axis (+Z of root), the structure of the
// Godot muzzle-flash packs (fx/muzzle-flashes.js holds their settings). A
// flash is layers of quads and a glow, all played by its age:
//   along  quads holding the axis, spun round it (the flame and its sides)
//   front  a quad across the axis (the star at the muzzle), cupped forward
//   glow   a soft hemisphere a little ahead, fading out
// Quads dissolve over their life (the pack's shader: the texture's value,
// eaten from the base by the life curve, a two-colour ramp). Options per
// flash: scale (m per pack unit), colors [primary, secondary] (sRGB hex),
// emission (0: unlit, never blooms), opacity, glow (false: none),
// faceCamera (the star turned to the camera: seen from above, a star across
// a level axis stands on its edge).
const loader = new THREE.TextureLoader(), textures = new Map();
function texture(url) {
  if (!textures.has(url)) {
    const t = loader.load(url);
    t.colorSpace = THREE.NoColorSpace; // a value, not a colour
    textures.set(url, t);
  }
  return textures.get(url);
}
// Godot curve: two points [x, y, out/in tangent], cubic Hermite between.
function curve([[x0, y0, m0], [x1, y1, m1]], x) {
  if (x <= x0) return y0;
  if (x >= x1) return y1;
  const d = x1 - x0, t = (x - x0) / d, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * d * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * d * m1;
}

const INSTANCE_VERTEX = `
#ifdef REED_INSTANCE_DATA
attribute vec4 reedInstanceTint, reedInstanceUv, reedInstanceData;
varying vec4 reedFlashTint, reedFlashSecondary, reedFlashData;
#endif`;
const INSTANCE_POSITION = `
#ifdef REED_INSTANCE_DATA
reedFlashTint = reedInstanceTint;
reedFlashSecondary = reedInstanceUv;
reedFlashData = reedInstanceData;
local = instanceMatrix * local;
#endif
gl_Position = projectionMatrix * modelViewMatrix * local;`;
const INSTANCE_FRAGMENT = `
#ifdef REED_INSTANCE_DATA
varying vec4 reedFlashTint, reedFlashSecondary, reedFlashData;
#define primary reedFlashTint.rgb
#define secondary reedFlashSecondary.rgb
#define emission reedFlashData.y
#endif`;

const QUAD_VERTEX = `
uniform float cupDistance;
uniform float cupExponent;
varying vec2 vUv;
${INSTANCE_VERTEX}
void main() {
  vUv = vec2(uv.x, 1.0 - uv.y); // Godot's: y down from the top
  vec3 p = position;
  float r = clamp(length(uv - 0.5) / 0.5, 0.0, 1.0);
  p.z += pow(r, cupExponent) * cupDistance;
  vec4 local = vec4(p, 1.0);
  ${INSTANCE_POSITION}
}`;
const QUAD_FRAGMENT = `${SHADER_BASICS}
uniform sampler2D map;
uniform float progress, fadeBasic, fadeDirection, noiseStrength, edge, colorSmooth, cutoff, emission, opacity, time;
uniform vec3 primary, secondary;
varying vec2 vUv;
${INSTANCE_FRAGMENT}
#ifdef REED_INSTANCE_DATA
#define opacity reedFlashTint.a
#define progress reedFlashData.x
#define time reedFlashSecondary.a
#endif
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(reedHash(i), reedHash(i + vec2(1, 0)), u.x), mix(reedHash(i + vec2(0, 1)), reedHash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  // The textures run base -> tip left to right; the quad's tip is its top.
  float v = texture2D(map, vec2(1.0 - vUv.y, 1.0 - vUv.x)).r;
  v = clamp(v - clamp(vUv.y - 1.0 + progress * fadeDirection * 1.3, 0.0, 1.0), 0.0, 1.0);
  v = mix(v, v * (1.0 - progress), fadeBasic);
  vec2 n = vUv * 4.0 + vec2(0.0, time);
  v *= 1.0 - (1.0 - (0.6 * noise(n) + 0.4 * noise(n * 2.3))) * noiseStrength;
  float border = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float a = smoothstep(0.0, edge, v) * smoothstep(cutoff, cutoff + .04, border);
  if (a * opacity < 0.004) discard;
  vec3 c = mix(secondary, primary, smoothstep(0.0, colorSmooth, v)) * (1.0 + emission);
  gl_FragColor = vec4(c, a * opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const GLOW_VERTEX = `
varying float vMask;
${INSTANCE_VERTEX}
void main() {
  vMask = clamp((uv.y - 0.5) * 2.0, 0.0, 1.0); // pole 1, rim 0
  vec4 local = vec4(position, 1.0);
  ${INSTANCE_POSITION}
}`;
const GLOW_FRAGMENT = `
uniform vec3 primary, secondary;
uniform float emission, alpha;
varying float vMask;
${INSTANCE_FRAGMENT}
#ifdef REED_INSTANCE_DATA
#define alpha reedFlashTint.a
#endif
void main() {
  float m = vMask * vMask;
  gl_FragColor = vec4(mix(secondary, primary, m) * (1.0 + emission), m * alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const linear = (hex) => new THREE.Color(hex);
function setFlashColors(material, colors) {
  material.uniforms.primary.value.set(colors[0]);
  material.uniforms.secondary.value.set(colors[1]);
}
const quadGeometries = new Map();
const glowGeometries = new WeakMap();
const instancedMaterials = new WeakMap();

function flashInstance(mesh, look, primary, secondary, emission, opacity) {
  if (!instancedMaterials.has(look)) {
    const material = mesh.material.clone();
    // ShaderMaterial.clone copies texture uniforms. The artwork is immutable.
    if (material.uniforms.map) material.uniforms.map.value = mesh.material.uniforms.map.value;
    material.name = "Flash effect";
    instancedMaterials.set(look, material);
  }
  const state = { material: instancedMaterials.get(look), color: primary, opacity,
    uv: new THREE.Vector4(secondary.r, secondary.g, secondary.b, 0), data: new THREE.Vector4(0, emission, 0, 0) };
  mesh.material.instanceAppearance = state;
  return state;
}

function glowGeometry(look) {
  if (!glowGeometries.has(look)) {
    const { radius, height } = look;
    const geometry = new THREE.SphereGeometry(radius, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    geometry.scale(1, height / 2 / radius, 1).rotateX(-Math.PI / 2);
    geometry.userData.shared = true;
    glowGeometries.set(look, { geometry, count: 0 });
  }
  const entry = glowGeometries.get(look);
  entry.count++;
  return entry.geometry;
}

function releaseGlowGeometry(look) {
  const entry = glowGeometries.get(look);
  if (--entry.count) return;
  entry.geometry.dispose();
  glowGeometries.delete(look);
}

function quadGeometry(w, h, center, front) {
  const key = [w, h, center, front].join();
  if (!quadGeometries.has(key)) {
    const g = new THREE.PlaneGeometry(w, h, front ? 8 : 1, front ? 8 : 1);
    // Along: the quad's height (its top the tip) runs up the axis, +Z.
    if (!front) g.rotateX(Math.PI / 2).translate(0, 0, center);
    g.userData.shared = true;
    quadGeometries.set(key, g);
  }
  return quadGeometries.get(key);
}

// onBeforeRender: the quad to the camera, keeping its spin (userData.spin).
const parentTurn = new THREE.Quaternion(), spinTurn = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
function faceTo(renderer, scene, camera) {
  this.parent.getWorldQuaternion(parentTurn).invert();
  this.quaternion.copy(parentTurn).multiply(camera.quaternion).multiply(spinTurn.setFromAxisAngle(Z, this.userData.spin || 0));
  this.updateMatrixWorld();
}

// Its meshes are unlit and stay out of an actor's indoor shadow switch
// (userData.noReceiveShadow, view/game/player-vision.js): a switched mesh
// would leave the instance batch made for it at load (live-instances.js).
export class FlashEffect {
  constructor(spec, { scale = 1, colors = spec.colors, emission = 2, opacity = 1, glow = true, faceCamera = false } = {}) {
    this.spec = spec;
    this.root = new THREE.Group();
    this.root.scale.setScalar(scale);
    this.root.visible = false;
    this.lastAge = Infinity;
    this.particles = [];
    const [primary, secondary] = colors.map(linear);
    for (const layer of spec.layers) {
      for (let i = 0; i < layer.count; i++) {
        const material = new THREE.ShaderMaterial({
          uniforms: {
            map: { value: texture(layer.texture) }, progress: { value: 0 }, time: { value: 0 },
            fadeBasic: { value: layer.fadeBasic }, fadeDirection: { value: layer.fadeDirection },
            noiseStrength: { value: layer.noise || 0 }, edge: { value: layer.edge }, colorSmooth: { value: layer.colorSmooth },
            cutoff: { value: layer.cutoff }, emission: { value: emission }, opacity: { value: opacity },
            primary: { value: primary }, secondary: { value: secondary },
            cupDistance: { value: layer.cup?.[0] || 0 }, cupExponent: { value: layer.cup?.[1] || 1 },
          },
          vertexShader: QUAD_VERTEX, fragmentShader: QUAD_FRAGMENT,
          transparent: true, depthWrite: false, side: THREE.DoubleSide,
        });
        const front = layer.type === "front";
        const mesh = new THREE.Mesh(quadGeometry(layer.size[0], layer.size[1], layer.center || 0, front), material);
        mesh.position.z = layer.at || 0;
        mesh.frustumCulled = false;
        if (front && faceCamera) mesh.onBeforeRender = faceTo;
        const instance = front && faceCamera ? null : flashInstance(mesh, layer, primary, secondary, emission, opacity);
        mesh.userData.noReceiveShadow = true;
        this.root.add(mesh);
        this.particles.push({ mesh, layer, instance, index: i, delay: i * (1 - (layer.explosiveness ?? 1)) * spec.life / layer.count });
      }
    }
    if (glow && spec.glow) {
      const { at } = spec.glow;
      const geometry = glowGeometry(spec.glow);
      this.glow = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: { primary: { value: primary }, secondary: { value: secondary }, emission: { value: emission * 2 }, alpha: { value: opacity } },
        vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, transparent: true, depthWrite: false,
      }));
      this.glow.position.z = at;
      this.glow.frustumCulled = false;
      this.glow.userData.alpha = opacity;
      this.glowInstance = flashInstance(this.glow, spec.glow, primary, secondary, emission * 2, opacity);
      this.glow.userData.noReceiveShadow = true;
      this.root.add(this.glow);
    }
  }
  // Off the scene, its own materials and glow freed (quads are shared).
  dispose() {
    this.root.removeFromParent();
    for (const p of this.particles) p.mesh.material.dispose();
    if (this.glow && !this.glowDisposed) {
      this.glowDisposed = true;
      releaseGlowGeometry(this.spec.glow);
      this.glow.material.dispose();
    }
  }
  get life() {
    return this.spec.life;
  }
  // New [primary, secondary] colours (sRGB hex) for every layer and the glow.
  setColors(colors) {
    for (const particle of this.particles) setFlashColors(particle.mesh.material, colors);
    if (this.glow) setFlashColors(this.glow.material, colors);
  }
  // New random spin and size for each particle (a new shot).
  reroll() {
    let spin = 0;
    for (const p of this.particles) {
      const [lo, hi] = p.layer.scale;
      if (!p.layer.crossed || p.index === 0) spin = Math.random() * Math.PI * 2;
      else spin += Math.PI / p.layer.count;
      p.mesh.rotation.z = p.mesh.userData.spin = spin;
      p.size = lo + Math.random() * (hi - lo);
    }
  }
  // Show the flash at this age (s since it fired); past its life, or
  // without one, it hides. A younger age than last time restarts it.
  show(age) {
    if (!(age >= 0 && age < this.spec.life)) {
      if (this.lastAge === Infinity) return;
      this.root.visible = false;
      this.lastAge = Infinity;
      return;
    }
    if (age < this.lastAge) this.reroll();
    this.lastAge = age;
    this.root.visible = true;
    for (const p of this.particles) {
      const t = (age - p.delay) / this.spec.life;
      p.mesh.visible = t >= 0 && t < 1;
      if (!p.mesh.visible) continue;
      const u = p.mesh.material.uniforms;
      u.progress.value = curve(p.layer.curve, t);
      u.time.value = age;
      if (p.instance) {
        const { r, g, b } = u.secondary.value;
        p.instance.uv.set(r, g, b, age);
        p.instance.data.x = u.progress.value;
      }
      p.mesh.scale.setScalar(p.size * (p.layer.grow ? curve(p.layer.grow, t) : 1));
    }
    if (this.glow) {
      const k = Math.min(1, age / this.spec.glow.fade);
      this.glow.visible = k < 1;
      const u = this.glow.material.uniforms, { r, g, b } = u.secondary.value;
      this.glowInstance.opacity = u.alpha.value = this.glow.userData.alpha * (1 - k * k);
      this.glowInstance.uv.set(r, g, b, 0);
    }
  }
}
