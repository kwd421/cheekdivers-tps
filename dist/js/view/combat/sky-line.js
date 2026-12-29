import * as THREE from "three";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";

// A line in the world drawn as wide on screen at any distance (Sion's aiming
// laser and her round's streak, sky-shot.js): a band from start to end that
// is width px across (px of a 1080 px tall view, so the same share of any
// screen), never thinner than world m across up close: a white core in a
// coloured glow. dot: a round glow of dot px at the end, drawn pulled toward
// the camera so the body it touches does not hide it. tail: the band fades
// toward its start (1: from nothing at the start). One mesh, its own
// material; made at load.
const SPAN = 540;
const vertex = /* glsl */`${SHADER_BASICS}
uniform vec3 uStart, uEnd; uniform float uAspect, uWidth, uWorld, uDot, uPull;
varying vec2 vCorner; varying float vDot, vAlong;
vec4 clip(vec3 p) { return projectionMatrix * viewMatrix * vec4(p, 1.0); }
void main() {
  // position: x, y the corner (across, and the dot's up), z 0 start, 1 end, 2 the dot.
  vec2 corner = position.xy; float along = min(position.z, 1.0), cap = step(1.5, position.z);
  vec4 a = clip(uStart), b = clip(uEnd);
  if (a.w < 0.05) a = mix(a, b, (0.05 - a.w) / (b.w - a.w));
  if (b.w < 0.05) b = mix(b, a, (0.05 - b.w) / (a.w - b.w));
  vec2 sa = a.xy / a.w * vec2(uAspect, 1.0), sb = b.xy / b.w * vec2(uAspect, 1.0);
  vec2 dir = reedSafeNormalize(sb - sa, vec2(0.0, 1.0));
  vec4 p; vec2 off;
  if (cap > 0.5) {
    p = clip(uEnd + normalize(cameraPosition - uEnd) * uPull);
    off = uDot > 0.0 ? corner * max(uDot * p.w, uWorld * 3.0 * projectionMatrix[1][1]) : vec2(0.0);
  } else {
    p = mix(a, b, along);
    off = vec2(-dir.y, dir.x) * corner.x * max(uWidth * p.w, uWorld * projectionMatrix[1][1]);
  }
  p.xy += off * vec2(1.0 / uAspect, 1.0);
  vCorner = corner; vDot = cap; vAlong = along;
  gl_Position = p;
}`;
const fragment = /* glsl */`
uniform vec3 uGlow, uHot; uniform float uCore, uOpacity, uTail;
varying vec2 vCorner; varying float vDot, vAlong;
void main() {
  float r = vDot > 0.5 ? length(vCorner) : abs(vCorner.x);
  if (r > 1.0) discard;
  float halo = exp(-r * r * 3.5) * (1.0 - r * r), heart = 1.0 - smoothstep(uCore * 0.5, uCore, r);
  float a = max(halo * 0.9, heart) * uOpacity * mix(1.0, vAlong, uTail);
  gl_FragColor = vec4(mix(uGlow, uHot, heart), a);
  #include <colorspace_fragment>
}`;

function lineGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0, 1, 1, 0, 1,
    -1, -1, 2, 1, -1, 2, -1, 1, 2, 1, 1, 2], 3));
  geometry.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
  return geometry;
}
let shared = null;

export class SkyLine {
  // look: { width, core, world, dot, pull, glow, hot, tail } (sky-shot.js).
  constructor(scene, look) {
    shared ??= { geometry: lineGeometry(), users: 0 };
    shared.users++;
    this.material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment,
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, uniforms: {
        uStart: { value: new THREE.Vector3() }, uEnd: { value: new THREE.Vector3() }, uAspect: { value: 1 },
        uWidth: { value: 0 }, uWorld: { value: 0 }, uDot: { value: 0 }, uPull: { value: 0 }, uCore: { value: 0 },
        uOpacity: { value: 1 }, uTail: { value: 0 }, uGlow: { value: new THREE.Color() }, uHot: { value: new THREE.Color() } } });
    this.mesh = new THREE.Mesh(shared.geometry, this.material);
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.look(look);
  }
  look({ width, core, world, dot = 0, pull = 0, glow, hot, tail = 0 }) {
    const u = this.material.uniforms;
    u.uWidth.value = width / SPAN; u.uCore.value = core; u.uWorld.value = world;
    u.uDot.value = dot / SPAN; u.uPull.value = pull; u.uTail.value = tail;
    u.uGlow.value.set(glow); u.uHot.value.set(hot);
    return this;
  }
  get start() { return this.material.uniforms.uStart.value; }
  get end() { return this.material.uniforms.uEnd.value; }
  // camera: the view's (its aspect).
  show(camera, opacity = 1) {
    this.material.uniforms.uAspect.value = camera.aspect;
    this.material.uniforms.uOpacity.value = opacity;
    this.mesh.visible = opacity > 0;
  }
  hide() { this.mesh.visible = false; }
  dispose() {
    this.mesh.removeFromParent();
    this.material.dispose();
    if (--shared.users === 0) { shared.geometry.dispose(); shared = null; }
  }
}
