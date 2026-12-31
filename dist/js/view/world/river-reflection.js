import * as THREE from "three";
import { animeRealism, gouache } from "../../engine/core/scene-look.js";
import { fogSkyUniforms, SKY_COLOUR } from "../../engine/core/fog.js";
import { cloudShadowUniforms, cloudSkyUniforms, CLOUD_SKY_GLSL } from "../../engine/render/cloud-shadow.js";
import { riverLayer } from "./river-layer.js";

// Leave room for the distorted reflection even at the screen border.
const BORDER = .91;
const PAINT_WIDTH = 1024, PAINT_HEIGHT = 576;
// Above this density a second draw of the ribbons costs less than shading
// every visible fragment. Never scale the canvas, its depth or the scene.
const PAINT_THRESHOLD = PAINT_WIDTH * PAINT_HEIGHT * 2.5;
const vertexShader = /* glsl */ `
varying vec3 surface;
void main() {
  vec4 p = modelMatrix * vec4(position,1.);
  surface = p.xyz;
  gl_Position = projectionMatrix * (viewMatrix * p);
  gl_Position.xy *= ${BORDER};
}
`;
const fragmentShader = /* glsl */ `
${SKY_COLOUR}
${CLOUD_SKY_GLSL}
uniform bool uRiverDetail;
uniform sampler2D riverLand;
uniform vec2 riverGrid;
varying vec3 surface;

// Intersect the upward reflection with a coarse, two-layer representation
// of the opposite bank. A feathered hit fades first between distant trees.
// The empty part of the profile lets a ray skip open water without stepping
// past the narrow trunks at its far edge.
vec4 oppositeBank(vec3 eye, vec3 ray, float dusk, float day) {
  if (riverGrid.x <= 0. || ray.y > .81) return vec4(0.);
  float land = 0., cover = 0., timber = 0., rise = 0.;
  // Allocate samples where the trunks meet the water. Fade high crests
  // into the sky so a steep ray is finished after the first few steps.
  float dist = .64;
  float stepSize = uRiverDetail ? .78 : 1.4;
  for (int i = 0; i < 17; ++i) {
    vec3 q = eye + ray * dist;
    vec2 uv = q.xz * riverGrid + .5;
    if (dist * ray.y > 12. || any(greaterThan(abs(uv - .5), vec2(.499)))) break;
    vec4 heights = textureLod(riverLand, uv, 0.);
    float softness = .12 + .019 * dist;
    float near = (1. - smoothstep(24., 52., dist)) * (1. - smoothstep(8.,12.,dist * ray.y));
    float soil = smoothstep(-softness,softness,heights.r - q.y);
    float leaves = smoothstep(-softness,softness,min(q.y - heights.g, heights.b - q.y));
    float crown = smoothstep(.035,.42,abs(heights.a)) * leaves;
    float open = max(0.,1. - land - cover);
    cover += near * open * crown;
    timber += near * open * crown * clamp(heights.a, 0., 1.);
    rise += near * open * soil * (1. - crown) * smoothstep(.56,3.7,q.y - eye.y);
    land += near * open * soil * (1. - crown);
    if (land + cover > .995) break;
    // Never jump more than a few metres over the continuous ground.
    float clear = min(heights.r - heights.g,3.6 + .066 * dist);
    dist += max(stepSize + dist * .041,clear);
    if (dist > 52.) break;
  }
  vec3 bank = mix(vec3(.037,.118,.103),vec3(.181,.29,.157),rise);
  bank = mix(bank,vec3(.186,.088,.116),dusk);
  vec3 trees = mix(vec3(.014,.042,.073),vec3(.026,.105,.089),timber);
  trees = mix(trees,vec3(.049,.031,.093),dusk);
  float strength = 1. - smoothstep(.59,.81,ray.y);
  vec3 pigment = land * bank * (.08 + .92 * day) + cover * trees * (.12 + .88 * day);
  return vec4(pigment,land + cover) * strength;
}
layout(location = 1) out vec4 reflectedSky;
void main() {
  vec3 ray = normalize(surface - cameraPosition);
  ray.y = max(.008,-ray.y);
  vec3 sky = reedlineSky(ray);
  float cover = 0.;
  vec3 light = uRiverDetail ? skyClouds(sky,ray,cover) : sky;
  float day = skySunset.x;
  // Store the change to clear sky, with unattenuated cloud coverage.
  // Outside the ribbon a clear texel contributes neither cloud nor bank.
  reflectedSky = vec4(light - sky,cover);
  gl_FragColor = oppositeBank(surface,ray,4. * day * (1. - day),day);
}
`;

// Long sea triangles can reach from the coast to the far horizon. Test
// the large box first, then require at least one of its smaller regions
// to clear the ridges. All four bounds keep the full height of the parent.
function region(box) {
  const { min, max } = box;
  const x = (min.x + max.x) * .5, z = (min.z + max.z) * .5;
  const radius = Math.max(max.x - x, max.z - z);
  let children = null;
  if (radius > 24) {
    children = [];
    for (let i = 0; i < 4; i++) {
      const part = box.clone();
      if (i & 1) part.min.x = x;
      else part.max.x = x;
      if (i & 2) part.min.z = z;
      else part.max.z = z;
      children.push(region(part));
    }
  }
  return { box, x, z, radius, children };
}

// Coast rings wrap around the entire field. Bound short runs of the
// existing triangle list instead of testing the entire island as a box.
function patches(geometry, matrix) {
  const { index, attributes: { position } } = geometry;
  const point = new THREE.Vector3(), parts = [];
  const count = index?.count ?? position.count;
  const run = 32 * 3;
  for (let start = 0; start < count; start += run) {
    const box = new THREE.Box3();
    for (let i = start; i < Math.min(count, start + run); i++)
      box.expandByPoint(point.fromBufferAttribute(position, index ? index.getX(i) : i));
    box.applyMatrix4(matrix);
    parts.push(region(box));
  }
  return parts;
}

function visibleWater(parts, view, eye, blocked) {
  for (const part of parts) {
    const { box, x, z, radius, children } = part;
    if (!view.intersectsBox(box) || blocked?.(eye, x, box.max.y, z, radius)) continue;
    if (!children || visibleWater(children, view, eye, blocked)) return true;
  }
  return false;
}

// Only water geometry, borrowed after static partitioning. Its actual world
// height is the ray origin, even in fields with different or sloping levels.
// No second draw of actors, land, lights, shadows or post-processing.
export class RiverReflection {
  constructor(banks, detail) {
    this.target = new THREE.WebGLRenderTarget(320, 176, { type: THREE.HalfFloatType, count: 2 });
    this.target.texture.name = "강둑 반사";
    this.target.textures[1].name = "구름 반사";
    this.scene = new THREE.Scene();
    this.layers = new Map();
    this.strips = [];
    this.paint = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, count: 2 });
    this.paint.textures[1].format = THREE.RGFormat;
    this.paint.textures[1].name = "강바닥 가림";
    this.paint.texture.name = "물빛";
    this.color = new THREE.Color();
    this.size = new THREE.Vector2();
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, toneMapped: false,
      uniforms: { ...fogSkyUniforms(), ...cloudSkyUniforms, ...cloudShadowUniforms, ...banks.uniforms,
        uRiverDetail: detail, animeRealism, gouache },
    });
    this.uniforms = {
      riverBase: { value: this.paint.texture }, riverScreen: { value: new THREE.Vector2() },
      riverMirror: { value: this.target.texture }, riverClouds: { value: this.target.textures[1] },
      riverLens: { value: new THREE.Vector4(0, 0, 0, 0) },
    };
    // Same pass and depth test as the paint. Zero screen scale also
    // disables this hint when the capture was skipped or has no viewport.
    this.cover = { riverShield: { value: this.paint.textures[1] }, riverScreen: this.uniforms.riverScreen };
    this.prepare = warmup => this.draw(warmup);
  }
  register(material, uniforms, scroll) {
    this.layers.set(material, { surface: riverLayer(uniforms), scroll });
  }
  mount(render, root) {
    this.render = render;
    this.blocked = root.userData.behindRidge;
    root.traverse(source => {
      const layer = this.layers.get(source.material);
      if (!layer) return;
      const strip = new THREE.Mesh(source.geometry, this.material);
      source.updateWorldMatrix(true, false, true);
      strip.matrix.copy(source.matrixWorld);
      strip.matrixAutoUpdate = false;
      strip.frustumCulled = false;
      this.strips.push({ strip, layer, bounds: patches(source.geometry, strip.matrix) });
      this.scene.add(strip);
    });
    render.presentationPasses.add(this.prepare);
  }
  draw(warmup) {
    const { renderer: r, camera, actorView } = this.render;
    const { riverLens: { value: lens }, riverScreen: { value: screen } } = this.uniforms;
    lens.x = 0;
    screen.set(0, 0);
    if (!warmup && (!gouache.value || this.render.worldLook?.enabled ||
        !camera.isPerspectiveCamera || !this.material.uniforms.fogSky.value.x)) return;
    let visible = false;
    for (const { strip, bounds } of this.strips) {
      strip.material = this.material;
      strip.visible = warmup || visibleWater(bounds, actorView, camera.position, this.blocked);
      visible ||= strip.visible;
    }
    if (!visible) return;
    const p = camera.projectionMatrix.elements;
    lens.set(p[0] * BORDER * .5, p[5] * BORDER * .5, .5 - p[8] * BORDER * .5, .5 - p[9] * BORDER * .5);
    const target = r.getRenderTarget(), face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel();
    const alpha = r.getClearAlpha(), autoClear = r.autoClear, shadow = r.shadowMap.enabled;
    r.getClearColor(this.color);
    try {
      r.shadowMap.enabled = r.autoClear = false;
      r.setRenderTarget(this.target);
      r.setClearColor(0, 0);
      r.clear(true, true, false);
      r.render(this.scene, camera);
      // Link both programs on every preset, including invisible water at
      // load. A small screen needs no large intermediate colour allocation.
      const size = r.getDrawingBufferSize(this.size);
      const usePaint = target === null && size.x * size.y > PAINT_THRESHOLD;
      if (usePaint) {
        if (this.paint.width !== PAINT_WIDTH) this.paint.setSize(PAINT_WIDTH, PAINT_HEIGHT);
        screen.set(1 / size.x, 1 / size.y);
      }
      if (warmup || usePaint) {
        for (const { strip, layer } of this.strips) {
          if (!strip.visible) continue;
          layer.scroll();
          strip.material = layer.surface;
        }
        r.setRenderTarget(this.paint);
        r.clear(true, true, false);
        r.render(this.scene, camera);
      }
    } finally {
      r.setRenderTarget(target, face, level);
      r.setClearColor(this.color, alpha);
      r.shadowMap.enabled = shadow;
      r.autoClear = autoClear;
      this.render.resetPresentationStencil();
    }
  }
  dispose() {
    this.render?.presentationPasses.delete(this.prepare);
    this.scene.clear();
    this.material.dispose();
    this.target.dispose();
    this.paint.dispose();
    for (const layer of this.layers.values()) layer.surface.dispose();
    this.layers.clear();
    this.strips.length = 0;
    this.render = this.blocked = null;
  }
}
