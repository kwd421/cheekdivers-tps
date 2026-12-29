import * as THREE from "three";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";
const clamp = (u) => Math.min(1, Math.max(0, u)), outCubic = (u) => 1 - (1 - u) ** 3;

//   a cylinder of fine dots runs out of it along the course, seen from
//     above (its columns round the ring, bunched at its walls, the far
//     side's dimmer), each column lit to its own length re-picked every few
//     frames like a sound visualiser's bars (TUBE), white at the gate and
//     rose red at its head; then settle over the ship's whole length and
//     stay over it as it comes out (the PV's rows of white dots over the
//     hull are the cylinder's), and go by shortening from the gate end
//     toward the head, its columns dropping out one by one (user
//     2026-11-10, the PV);
// The cylinder: its columns round the ring, dots per ring's width along
// them, out from..to (s), its columns' lengths re-picked rate (/s), their
// reach while flickering (ship lengths; its plane's length the most) and
// once settled, its opacity over the ship, its fade (s, ending as it goes black).
const TUBE = { columns: 22, dots: 30, from: -0.4, to: -0.05, rate: 20, reach: [0.35, 1.15], settled: 1.08, opacity: 1, over: 0.55, fade: 0.25,
  // its going: from (s after the beat), over seconds; its head's colour.
  vanish: [0.12, 0.4], head: [1.0, 0.42, 0.52] };
const TUBE_VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TUBE_FRAGMENT = `${SHADER_BASICS}
uniform float pick, settle, grow, opacity, seed, aspect, vanish;
varying vec2 vUv;
const float COLUMNS = ${TUBE.columns}.0, DOTS = ${TUBE.dots}.0;
float hash(float n) { return reedHash(vec2(n, seed)); }
void main() {
  float x = vUv.x * 2.0 - 1.0, rows = DOTS * aspect, y = vUv.y * rows, light = 0.0, head = 0.0;
  float dy = fract(y) - 0.5;
  for (float i = 0.0; i < COLUMNS; i++) {
    float a = (i + 0.5) / COLUMNS * 6.2832, cx = cos(a), far = step(3.1416, a);
    float dx = (x - cx) * DOTS * 0.5;
    if (abs(dx) > 0.5) continue;
    float reach = mix(mix(${TUBE.reach[0]}, ${TUBE.reach[1]}, hash(i + pick * 31.0)), ${TUBE.settled}, settle) / ${TUBE.reach[1]};
    float tip = reach * grow;
    if (vUv.y > tip || vUv.y < vanish * tip || hash(i * 3.7 + 11.0) < vanish) continue; // going: shortened from the gate, thinned
    head = max(head, smoothstep(0.25, 1.0, vUv.y / tip) * step(0.0, -abs(dx) + 0.5));
    float d = length(vec2(dx, dy)), bead = smoothstep(0.42, 0.16, d);
    float bright = (far > 0.5 ? 0.45 : 1.0) * (0.55 + 0.45 * smoothstep(tip - 0.06, tip, vUv.y)) * (0.6 + 0.4 * hash(i * 7.0 + floor(y)));
    light = max(light, bead * bright);
  }
  vec3 colour = mix(vec3(1.0), vec3(${TUBE.head.join(", ")}), head);
  gl_FragColor = vec4(colour, min(1.0, light * opacity * 1.4));
}`;
export class WarpTube {
  constructor() {
    // The cylinder's plane, its gate end at the origin, running along -z (the course; v 1 at its far end).
    this.tubeGeometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
  }
  tubeMaterial() {
    const uniforms = { pick: { value: 0 }, settle: { value: 0 }, grow: { value: 0 }, opacity: { value: 0 }, seed: { value: 0 }, aspect: { value: 3 }, vanish: { value: 0 } };
    return new THREE.ShaderMaterial({ uniforms, vertexShader: TUBE_VERTEX, fragmentShader: TUBE_FRAGMENT, transparent: true,
      depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  }
  build(w, add) {
    w.tube = add(this.tubeGeometry, this.tubeMaterial(), 2);
  }
  reset(w, s) {
    const L = s.size;
    w.tube.position.set(s.x, 0.01, s.z + L * 0.5);
    w.tube.material.uniforms.seed.value = Math.random() * 10;
    w.tube.scale.set(w.ring, 1, L * TUBE.reach[1]);
    w.tube.material.uniforms.aspect.value = (L * TUBE.reach[1]) / w.ring;
  }
  update(w, k, settleAt) {
    const lit = w.lit;
    // The cylinder runs out flickering, settles over the ship, and fades as it goes black.
    const grow = outCubic(clamp((k - TUBE.from) / (TUBE.to - TUBE.from))), fade = 1 - clamp((k - lit + TUBE.fade) / TUBE.fade),
      settle = clamp((k - TUBE.to) / (settleAt - TUBE.to)), tube = w.tube.material.uniforms;
    w.tube.visible = grow > 0.01 && fade > 0;
    tube.pick.value = Math.floor(k * TUBE.rate);
    tube.settle.value = settle;
    tube.grow.value = grow;
    tube.opacity.value = (TUBE.opacity + (TUBE.over - TUBE.opacity) * settle) * fade;
    tube.vanish.value = clamp((k - TUBE.vanish[0]) / TUBE.vanish[1]);
    w.tube.visible &&= tube.vanish.value < 1;
  }
  warmMeshes(flat) { return [new THREE.Mesh(flat, this.tubeMaterial())]; }
  dispose() { this.tubeGeometry.dispose(); }
}
