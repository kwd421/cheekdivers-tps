import * as THREE from "three";
import { VISION_DEPTH_SHADER } from "./vision-depth-shader.js";
import { VISION_FLOOR_SHADER } from "./vision-floor.js";

// Sight shadow as a soft mask around the eye. The ground's sight occlusion
// depends only on x/z (the receiver stands on the walkable floor), so it is
// computed once per depth capture in polar cells: angle across, distance
// down (sqrt spacing, finer near the eye). A blocked edge always runs
// straight out from the eye, so the blur follows the angular grid. Ground
// pixels read the resolved mask once (bilinear).
const ANGLES = 1024, RINGS = 192;
export const VISION_MASK_RADIUS = 32;
const LEVELS = 8, TAU = (2 * Math.PI).toFixed(8);
const PENUMBRA = { eye: 0.4, minimum: 0.09, maximum: 2.0 };

const PASS_VERTEX = `varying vec2 vUv;
void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

// Integrate over two rings and stagger angles so a thin silhouette or floor
// break cannot cross all the depth taps in one step.
const SUBSAMPLES = 8;
const OCCLUSION_FRAGMENT = `varying vec2 vUv;
uniform vec2 maskCenter;
uniform float maskRadius;
${VISION_DEPTH_SHADER}
${VISION_FLOOR_SHADER}
void main(){
 float angleCenter = (vUv.x - .5) * ${TAU};
 // The floor's slope once per cell (its centre), shared by the subsamples:
 // four height reads instead of four per subsample.
 float centerDistance = maskRadius * vUv.y * vUv.y, e = .25;
 vec2 centerXz = maskCenter + centerDistance * vec2(cos(angleCenter), sin(angleCenter));
 float hx = viewFloorHeight(centerXz + vec2(e, 0.)) - viewFloorHeight(centerXz - vec2(e, 0.));
 float hz = viewFloorHeight(centerXz + vec2(0., e)) - viewFloorHeight(centerXz - vec2(0., e));
 vec3 normal = normalize(vec3(-hx / (2. * e), 1., -hz / (2. * e)));
 vec2 shade = vec2(0.);
 for (int s = 0; s < ${SUBSAMPLES}; s++) {
  float sampleIndex = float(s) + .5;
  float v = clamp(vUv.y + (sampleIndex / ${SUBSAMPLES}. - .5) * 2. / ${RINGS}., 0., 1.);
  float distance = maskRadius * v * v;
  // Cover every angular stratum once without following a diagonal.
  // A wider far footprint suppresses aliasing on distant silhouettes.
  float footprint = mix(2., 3.5, smoothstep(8., 15., distance));
  float angleSample = (mod(float(s) * 3. + 2., ${SUBSAMPLES}.) + .5) / ${SUBSAMPLES}.;
  float angle = angleCenter + (angleSample - .5) * footprint * ${TAU} / ${ANGLES}.;
  vec2 xz = maskCenter + distance * vec2(cos(angle), sin(angle));
  float h = viewFloorHeight(xz);
  shade += viewOcclusion(vec3(xz.x, h + viewEyeOffset, xz.y), normal);
 }
 gl_FragColor = vec4(shade / ${SUBSAMPLES}., 0., 1.);
}`;

// Applying 1:2:1 at steps of 1, 2, 4, ... cells gives a dense triangular
// kernel with radius 2^k - 1 at level k. Each angle keeps its own filter
// centre at every level, so a change of width cannot expose a coarser grid.
const FILTER_FRAGMENT = `varying vec2 vUv;
uniform sampler2D maskSource;
uniform float angleStep;
void main(){
 vec2 h = vec2(angleStep, 0.);
 vec2 filtered = .25 * (texture2D(maskSource, vUv - h).rg + texture2D(maskSource, vUv + h).rg)
   + .5 * texture2D(maskSource, vUv).rg;
 gl_FragColor = vec4(filtered, 0., 1.);
}`;
const levelNames = Array.from({ length: LEVELS }, (_, k) => `maskLevel${k}`);
const BLUR_FRAGMENT = `varying vec2 vUv;
${levelNames.map(n => `uniform sampler2D ${n};`).join("\n")}
uniform float maskRadius;
vec2 ringSample(sampler2D level){
 // Combine the two adjacent two-ring footprints into a four-ring average.
 vec2 h = vec2(0., 1. / ${RINGS}.);
 return .5 * (texture2D(level, vUv - h).rg + texture2D(level, vUv + h).rg);
}
vec2 maskLevel(int k){
${levelNames.slice(0, -1).map((n, k) => ` if (k == ${k}) return ringSample(${n});`).join("\n")}
 return ringSample(${levelNames.at(-1)});
}
vec2 maskWidth(float cells){
 float level = floor(log2(1. + cells)), width = exp2(level);
 return mix(maskLevel(int(level)), maskLevel(int(level) + 1), (1. + cells - width) / width);
}
void main(){
 float distance = max(maskRadius * vUv.y * vUv.y, .05);
 float cellsPerMetre = ${ANGLES}. / (${TAU} * distance);
 float maxCells = min(${PENUMBRA.maximum.toFixed(2)} * cellsPerMetre, ${2 ** (LEVELS - 1) - 1}.);
 // Search both sides over the largest available support. Coverage and its
 // moment use the same smooth kernel, including on the lit side of an edge.
 vec2 search = maskWidth(maxCells);
 float inverseDepth = search.g / max(search.r, .000001);
 float radius = ${PENUMBRA.eye.toFixed(2)} * (distance * inverseDepth - 1.);
 float cells = clamp(max(radius, ${PENUMBRA.minimum.toFixed(2)}) * cellsPerMetre, 1., maxCells);
 gl_FragColor = vec4(maskWidth(cells).r, 0., 0., 1.);
}`;

export class VisionMask {
  constructor(render, depthUniforms, floorUniforms) {
    this.render = render;
    // Angle wraps around; distance clamps at the eye and the outer ring.
    const options = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, generateMipmaps: false, depthBuffer: false, stencilBuffer: false };
    const moments = { ...options, format: THREE.RGFormat, type: THREE.HalfFloatType };
    this.levels = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(ANGLES, RINGS, moments));
    this.resolved = new THREE.WebGLRenderTarget(ANGLES, RINGS, options);
    this.center = new THREE.Vector2();
    const shared = { maskCenter: { value: this.center }, maskRadius: { value: VISION_MASK_RADIUS } };
    this.occlusion = new THREE.ShaderMaterial({ vertexShader: PASS_VERTEX, fragmentShader: OCCLUSION_FRAGMENT,
      uniforms: { ...depthUniforms, ...floorUniforms, ...shared }, depthTest: false, depthWrite: false });
    this.filter = new THREE.ShaderMaterial({ vertexShader: PASS_VERTEX, fragmentShader: FILTER_FRAGMENT,
      uniforms: { maskSource: { value: null }, angleStep: { value: 0 } }, depthTest: false, depthWrite: false });
    this.blur = new THREE.ShaderMaterial({ vertexShader: PASS_VERTEX, fragmentShader: BLUR_FRAGMENT,
      uniforms: { ...shared, ...Object.fromEntries(levelNames.map((n, k) => [n, { value: this.levels[k].texture }])) },
      depthTest: false, depthWrite: false });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.occlusion);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uniforms = {
      viewMask: { value: this.resolved.texture },
      viewMaskCenter: { value: this.center },
      viewMaskRadius: { value: VISION_MASK_RADIUS },
    };
  }
  // After each depth capture, build angular filter levels and resolve a
  // blocker-dependent width using only the current capture.
  update(eye) {
    this.center.set(eye.x, eye.z);
    const renderer = this.render.renderer, target = renderer.getRenderTarget(),
      shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    try {
      this.quad.material = this.occlusion;
      renderer.setRenderTarget(this.levels[0]);
      renderer.render(this.scene, this.camera);
      this.quad.material = this.filter;
      for (let k = 1; k < LEVELS; k++) {
        this.filter.uniforms.maskSource.value = this.levels[k - 1].texture;
        this.filter.uniforms.angleStep.value = (1 << (k - 1)) / ANGLES;
        renderer.setRenderTarget(this.levels[k]);
        renderer.render(this.scene, this.camera);
      }
      this.quad.material = this.blur;
      renderer.setRenderTarget(this.resolved);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(target);
      renderer.shadowMap.enabled = shadows;
    }
  }
  dispose() {
    for (const t of this.levels) t.dispose();
    this.resolved.dispose();
    this.occlusion.dispose();
    this.filter.dispose();
    this.blur.dispose();
    this.quad.geometry.dispose();
  }
}

export const VISION_MASK_SHADER = `
uniform sampler2D viewMask;
uniform vec2 viewMaskCenter;
uniform float viewMaskRadius;
float viewMaskAt(vec2 xz){
 vec2 delta = xz - viewMaskCenter;
 float distance = length(delta);
 if (distance > viewMaskRadius) return 0.;
 vec2 uv = vec2(atan(delta.y, delta.x) / ${TAU} + .5, sqrt(distance / viewMaskRadius));
 return smoothstep(0., 1., texture2D(viewMask, uv).r);
}
`;
