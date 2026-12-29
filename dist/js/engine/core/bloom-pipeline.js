import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { animeRealism } from "./scene-look.js";
import { fogSkyUniforms } from "./fog.js";

// Bloom (graphics option) for the main view. The scene, effects included, is
// drawn as with bloom off. For the effects on FX_LAYER (toon fire):
// they are drawn again alone into a half-size buffer, testing against the
// scene's depth themselves (SCENE_DEPTH: that buffer has none), and the blur
// of it is added on top. The scene's depth is the frame target's own depth
// texture, read as it is (over; frame-passes.js, with SMAA on), or else a copy
// of the canvas depth (render). The effect pass draws the effects the scene
// draw listed, not the scene again: walking the whole scene a second time for
// a few glowing meshes was the pass's largest CPU cost (2026-12-07).
// Bloom values from the fire pack's FireScene_Volume (intensity 1, scatter
// 0.7), except the threshold: 1, not 0.8, so only overlapping light blooms.
export const FX_LAYER = 5;
export const SCENE_DEPTH = { map: { value: null }, size: { value: new THREE.Vector2(1, 1) }, on: { value: 0 } };
// Projected source artwork has no camera-space depth. Its final composite
// already performs the camera/projector visibility tests.
export const PROJECTING_GLOW = { value: 0 };
// FX materials, so the effect pass can turn their own depth test off.
export const fxMaterials = new Set();
const EMPTY = [];
// A plain three material (basic, sprite, points or shader) glowing as the
// toon fire does: in the effect pass it tests the canvas depth itself and
// its light is times gain, so a lone layer clears the threshold (user
// 2026-11-11: the beam effects read flat without it). One program for all
// (its key), gain a uniform. glowing: a mesh's, its layer as well.
export function glowMaterial(material, gain) {
  if (fxMaterials.has(material)) return material;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { sceneDepth: SCENE_DEPTH.map, sceneSize: SCENE_DEPTH.size, sceneDepthOn: SCENE_DEPTH.on,
      fxGain: { value: gain }, projectingGlow: PROJECTING_GLOW });
    shader.fragmentShader = "uniform sampler2D sceneDepth;\nuniform vec2 sceneSize;\nuniform float sceneDepthOn, fxGain, projectingGlow;\n" +
      shader.fragmentShader
        .replace("void main() {", "void main() {\n if (sceneDepthOn > 0.5 && projectingGlow < 0.5 && gl_FragCoord.z > texture2D(sceneDepth, gl_FragCoord.xy / sceneSize).r) discard;")
        .replace(/}\s*$/, " if (sceneDepthOn > 0.5) gl_FragColor.rgb *= fxGain;\n}");
  };
  material.customProgramCacheKey = () => "fx-glow";
  fxMaterials.add(material);
  material.addEventListener("dispose", () => fxMaterials.delete(material));
  return material;
}
export function glowing(object, gain) {
  // Ground artwork blooms through the projected result, never its flat source.
  if (object.userData.groundProjection) object.userData.groundProjectionBloom = true;
  else object.layers.enable(FX_LAYER);
  glowMaterial(object.material, gain);
  return object;
}

// The blur, added onto the frame in its output colour space (the canvas, or
// the frame target: a screenPrograms target, so the same program).
const addGlow = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0);
  #include <colorspace_fragment>
}`,
  blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
  blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});

// The frame is already display encoded. Gather the four 2×2 footprints
// into each 4×4 texel separately so a highlight narrower than a texel lives.
// With both style and bloom on we borrow the effect mip chain before FX.
// The tight fringe crosses silhouettes. The wider spill follows surfaces.
// Use the spare alpha channel of those same targets for sunlight filtering
// through gaps. Project the sky direction, not the shadow camera's position.
const { fogSunDir, fogSunGlow, fogSky } = fogSkyUniforms();
const toward = new THREE.Vector3(), sun = { value: new THREE.Vector4() };
const sunLight = { value: new THREE.Color() };
function projectSun(camera) {
  const uv = sun.value.set(0, 0, 0, 0);
  sunLight.value.setRGB(0, 0, 0);
  if (!camera.isPerspectiveCamera || !fogSky.value.x || fogSunGlow.value.r < .025) return;
  toward.copy(fogSunDir.value).transformDirection(camera.matrixWorldInverse);
  if (toward.z > -.18) return;
  const projection = camera.projectionMatrix;
  toward.applyMatrix4(projection);
  const edge = Math.max(Math.abs(toward.x), Math.abs(toward.y));
  if (edge >= 1) return;
  uv.set(.5 + toward.x * .5, .5 + toward.y * .5, 2 / projection.elements[0], 2 / projection.elements[5]);
  const { r, g, b } = fogSunGlow.value;
  // HorizonSky's noon halo is only .29 of its sky setting. Keep shafts
  // visible between leaves, cap the stronger dusk glow and fade at night.
  const scale = Math.min(3.3, .4 / Math.max(r, g, b)) * THREE.MathUtils.smoothstep(r, .025, .065)
    * THREE.MathUtils.smoothstep(1 - edge, 0, .236);
  sunLight.value.setRGB(r * scale, g * scale, b * scale);
}
const lightPass = (fragment, extra) => new THREE.ShaderMaterial({
  vertexShader: addGlow.vertexShader, depthTest: false, depthWrite: false, toneMapped: false,
  uniforms: { source: { value: null }, sun, ...extra },
  fragmentShader: `varying vec2 vUv;
    uniform sampler2D source;
    uniform vec4 sun;
    ${fragment}`,
});
const viewDepth = { depth: { value: null }, lens: { value: new THREE.Vector4() } };
const highlights = lightPass(`
  uniform sampler2D depth;
  uniform vec4 lens;
  // Opposite slopes cancel on a plane. A corner blocks the hemisphere
  // on one side. Reject jumps to a distant surface or a foreground actor.
  float corner(vec2 offset, float center, float scale) {
    vec2 z = vec2(texture2D(depth, vUv+offset).r, texture2D(depth, vUv-offset).r);
    vec2 slope = (center - z) * scale;
    vec2 elevation = slope * inversesqrt(1. + slope*slope);
    return max(0., elevation.x + elevation.y - .13) *
      (1. - smoothstep(.9,2.6,max(abs(slope.x),abs(slope.y))));
  }
  // A saturated light can be bright in only one channel. Exclude the
  // sky from that test and retain only a soft fringe around white clouds.
  vec3 threshold(vec2 uv, float z, float surface) {
    vec3 c = texture2D(source, uv).rgb;
    float l = dot(c, vec3(.25,.62,.13));
    float peak = max(c.r,max(c.g,c.b));
    float white = smoothstep(.75,.99,l);
    float chroma = peak - min(c.r,min(c.g,c.b));
    float colour = smoothstep(.90,.995,peak) * smoothstep(.16,.54,chroma);
    float emission = max(.86 * surface * white, (.68 + .32 * surface) * colour);
    return c * c * mix(emission, .21 * white, step(.9999999,z));
  }
  void main() {
    vec2 p = 1. / vec2(textureSize(source,0));
    vec2 q = vec2(p.x,-p.y);
    // Keep diffuse whites on a close face or sleeve below the bloom of
    // distant highlights. Fire and tracers still bloom in the FX pass.
    vec4 z = vec4(texture2D(depth,vUv+p).r, texture2D(depth,vUv-p).r,
                  texture2D(depth,vUv+q).r, texture2D(depth,vUv-q).r);
    float center = dot(z,vec4(.25));
    float dist = lens.x / (center + lens.y);
    float surface = .15 + .85 * smoothstep(2.7,7.,dist);
    vec3 c = threshold(vUv+p,z.x,surface) + threshold(vUv-p,z.y,surface)
           + threshold(vUv+q,z.z,surface) + threshold(vUv-q,z.w,surface);
    // Compress the shared white component over broad roofs. Keep coloured
    // signs and narrow glints strong even when the camera approaches them.
    c /= 1. + .42 * min(c.r,min(c.g,c.b));
    float light = 0.;
    // The temporary FP16 alpha is signed: open sky contributes shafts,
    // nearby geometry contributes contact shade. Neither affects HUD.
    if (dist < 40. && dist > 2.8 && lens.w > 0.) {
      float radius = min(.12, .016 * dist);
      vec2 du = lens.zw * (radius / dist);
      float k = -dist*dist / (lens.x * radius);
      // Three axes 60 degrees apart, the vertical pair closest to the feet.
      float shade = corner(vec2(0.,du.y),center,k)
                  + corner(du * vec2(1.299,.75),center,k/1.5) + corner(du * vec2(-1.299,.75),center,k/1.5);
      light = -.11 * min(shade, 1.8) * smoothstep(2.8,4.9,dist) * (1.-smoothstep(18.,40.,dist));
    } else if (sun.w > 0.) {
      vec2 delta = (vUv - sun.xy) * sun.zw;
      light = dot(step(vec4(.9999999), z),vec4(.25)) * exp2(-64. * dot(delta,delta));
    }
    gl_FragColor = vec4(.25 * c, light);
  }`, viewDepth);
const scatter = lightPass(`
  uniform sampler2D depth;
  uniform vec4 lens;
  uniform float reach;
  void main() {
    bool wide = reach > .5;
    vec2 p = 1.25 / vec2(textureSize(source,0));
    vec2 a = wide ? vec2(p.x,0.) : p;
    vec2 b = wide ? vec2(0.,p.y) : vec2(p.x,-p.y);
    vec4 w = vec4(1.);
    // At 1/16 width, spend part of the saved corner taps on depth.
    // Relative inverse depth rejects the sky behind a wall or actor.
    if (wide && lens.w > 0.) {
      float z = texture2D(depth,vUv).r;
      vec4 other = vec4(texture2D(depth,vUv+a).r, texture2D(depth,vUv-a).r,
                        texture2D(depth,vUv+b).r, texture2D(depth,vUv-b).r);
      vec4 gap = abs(other-z) / max(.000001,-z-lens.y);
      w -= .87 * smoothstep(vec4(.04),vec4(.20),gap);
    }
    vec4 here = texture2D(source,vUv);
    vec4 c = here * 4.;
    c += texture2D(source,vUv+a) * w.x + texture2D(source,vUv-a) * w.y;
    c += texture2D(source,vUv+b) * w.z + texture2D(source,vUv-b) * w.w;
    float light = 0.;
    if (sun.w > 0.) {
      vec2 stepUV = (sun.xy - vUv) * (reach * .125);
      light = max(0.,here.a);
      for (int i = 1; i < 8; ++i) light += max(0.,texture2D(source, vUv + stepUV * float(i)).a);
    }
    // Keep a softened contact sample where no shaft crosses the surface.
    gl_FragColor = .125 * vec4(c.rgb, light + min(0.,c.a));
  }`, { ...viewDepth, reach: { value: 0 } });
// Screen blend leaves headroom in lit whites and avoids clipping the
// coloured edges of the sky where the sun emerges behind a tree.
const halo = lightPass(`
  uniform sampler2D wide, contact;
  uniform vec3 sunLight;
  void main() {
    vec4 outer = texture2D(wide,vUv);
    vec4 local = texture2D(contact,vUv);
    vec4 tight = texture2D(source,vUv);
    // Keep the colour of the emitter around it without bleaching its core.
    float spill = .38 - .26 * max(local.r,max(local.g,local.b));
    vec3 radiance = .32 * tight.rgb + spill * outer.rgb;
    float shade = mix(max(0.,-local.a),max(0.,-tight.a),.4);
    gl_FragColor = vec4(radiance + sunLight * max(0.,outer.a), shade);
  }`, { wide: { value: null }, contact: { value: null }, sunLight });
Object.assign(halo, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });

export class BloomPipeline {
  constructor(renderer) {
    this.renderer = renderer;
    // The canvas depth copied for the canvas path (render; same depth-stencil
    // format, so it blits). Screen-size only while that path runs (hold).
    this.depthTarget = new THREE.WebGLRenderTarget(1, 1, { stencilBuffer: true });
    this.depthTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
    this.depthTarget.depthTexture.format = THREE.DepthStencilFormat;
    this.glow = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    // Pass names in the profilers (light-gpu-timer.js, render-probe.js).
    this.depthTarget.texture.name = "블룸 깊이";
    this.glow.texture.name = "블룸 광채";
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 1, 0.7, 1);
    // The screen-size buffers hold() sizes and allocates together.
    this.buffers = [this.glow, this.bloom.renderTargetBright, ...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical];
    this.quad = new FullScreenQuad(addGlow);
    // What warm adds the blur onto: a canvas-keyed scratch (screenPrograms),
    // so addGlow links the canvas's program without touching a frame.
    this.scratch = Object.assign(new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), { screenPrograms: true });
    this.size = new THREE.Vector2();
    this.width = this.height = 0;
    this.clear = new THREE.Color();
    // Keep the FX layer's light list out of the main scene's render state.
    // Otherwise its empty list invalidates every lit material next frame.
    this.effectsScene = new THREE.Scene();
    this.effectsScene.matrixWorldAutoUpdate = false;
    // This frame's effects (drawnEffects; seen: each once) and their
    // children held while the effect pass draws them as leaves.
    this.effects = [];
    this.seen = new Set();
    this.held = [];
    this.postWarm = false;
  }
  lightPass(material, texture, target) {
    material.uniforms.source.value = texture;
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }
  daylight(source, out, camera, depth) {
    const r = this.renderer, first = this.bloom.renderTargetBright, blur = this.bloom.renderTargetsVertical;
    const clear = r.autoClear;
    r.autoClear = false;
    try {
      projectSun(camera);
      const p = camera.projectionMatrix.elements;
      if (camera.isPerspectiveCamera) highlights.uniforms.lens.value.set(p[14]*.5,(p[10]-1)*.5,p[0]*.5,p[5]*.5);
      else highlights.uniforms.lens.value.set(20,1,0,0);
      highlights.uniforms.depth.value = depth;
      this.lightPass(highlights, source, first);
      scatter.uniforms.reach.value = .24;
      this.lightPass(scatter, first.texture, blur[1]);
      scatter.uniforms.reach.value = .94;
      this.lightPass(scatter, blur[1].texture, blur[2]);
      halo.uniforms.wide.value = blur[2].texture;
      halo.uniforms.contact.value = first.texture;
      this.lightPass(halo, blur[1].texture, out);
    } finally {
      highlights.uniforms.depth.value = null;
      this.quad.material = addGlow;
      r.autoClear = clear;
    }
  }
  // The glow buffers for a frame of width x height buffer pixels.
  setSize(width, height) {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1);
    this.glow.setSize(w, h);
    this.bloom.setSize(w, h);
    SCENE_DEPTH.size.value.set(w, h);
  }
  // With bloom on (frame-passes.js: every bloom frame, warm): the buffers for
  // a frame of width x height buffer pixels, allocated together when their
  // size changes (three makes a target's GPU storage at its first bind;
  // initRenderTarget is that bind).
  // canvasDepth: the canvas path's depth copy too (render), else back to 1x1.
  // used: this frame draws into them. If not, buffers already held keep their
  // old size: automatic resolution steps cost nothing until an effect glows.
  // Turning bloom on or switching paths still allocates in that frame.
  hold(width, height, canvasDepth, used = true) {
    const r = this.renderer, depth = this.depthTarget;
    if (!used && this.width > 1 && depth.width > 1 === canvasDepth) return;
    if (this.width !== width || this.height !== height) {
      this.setSize(width, height);
      for (const target of this.buffers) r.initRenderTarget(target);
    }
    if (!canvasDepth) {
      if (depth.width !== 1) depth.setSize(1, 1);
    } else if (depth.width !== width || depth.height !== height) {
      depth.setSize(width, height);
      r.initRenderTarget(depth);
    }
  }
  // Screen-size buffers back to 1x1 while bloom is off (frame-passes.js; a
  // width check a frame). Turning bloom on holds them again (hold).
  release() {
    if (this.width > 1 || this.height > 1) this.setSize(1, 1);
    if (this.depthTarget.width !== 1) this.depthTarget.setSize(1, 1);
  }
  // Every program linked once (core/raid-render-warmup.js through
  // frame-passes.js), bloom on or off, at the buffers' current size (held at
  // the canvas size by frame-passes.js warm with bloom on, else 1x1): the
  // FX layer drawn alone into the glow buffer, as
  // below, against the depth the frames will use; then the blur chain and
  // its addition (into a scratch target keyed as the canvas).
  warm(scene, camera, depth = this.depthTarget.depthTexture) {
    const r = this.renderer, mask = camera.layers.mask, target = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate,
      effects = this.effectsScene;
    effects.children = scene.children;
    effects.matrixWorld.copy(scene.matrixWorld);
    effects.fog = scene.fog;
    effects.environment = scene.environment;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.glow);
    camera.layers.set(FX_LAYER);
    SCENE_DEPTH.map.value = depth;
    SCENE_DEPTH.on.value = 1;
    const autoClear = r.autoClear;
    try {
      r.render(effects, camera);
      camera.layers.mask = mask;
      SCENE_DEPTH.on.value = 0;
      SCENE_DEPTH.map.value = null;
      this.bloom.render(r, null, this.glow, 0, false);
      addGlow.uniforms.tDiffuse.value = this.bloom.renderTargetsHorizontal[0].texture;
      r.setRenderTarget(this.scratch);
      r.autoClear = false;
      this.quad.render(r);
      this.daylight(this.glow.texture, this.scratch, camera, depth);
    } finally {
      effects.children = EMPTY;
      camera.layers.mask = mask;
      SCENE_DEPTH.on.value = 0;
      SCENE_DEPTH.map.value = null;
      r.autoClear = autoClear;
      r.shadowMap.autoUpdate = shadows;
      r.setRenderTarget(target);
    }
  }
  // The FX_LAYER objects the scene draw just made submitted (its render
  // list: visible, in view, not empty), each once: what the effect pass draws.
  drawnEffects(scene) {
    const list = this.renderer.renderLists.get(scene, 0), found = this.effects;
    found.length = 0;
    this.listEffects(list.opaque, found);
    this.listEffects(list.transmissive, found);
    this.listEffects(list.transparent, found);
    if (this.seen.size) this.seen.clear();
    return found;
  }
  listEffects(items, found) {
    const seen = this.seen;
    for (let i = 0; i < items.length; i++) {
      const { object, geometry } = items[i];
      if (!object.layers.isEnabled(FX_LAYER)) continue;
      if (geometry.isInstancedBufferGeometry && geometry.instanceCount === 0) continue;
      if (object.isInstancedMesh && object.count === 0) continue;
      if (seen.has(object)) continue;
      seen.add(object);
      found.push(object);
    }
  }
  // The listed effects become the effect scene's children, drawn as leaves
  // (their own children are listed themselves if they glow; releaseEffects
  // gives them back). Group render order does not apply in the effect pass:
  // three takes it from the nearest group on the camera's layers, and the
  // pass's camera sees FX_LAYER only (no group is on it, so it was 0 when the
  // pass walked the whole scene too).
  holdEffects(found) {
    const held = this.held;
    for (let i = 0; i < found.length; i++) {
      const object = found[i];
      held[i] = object.children;
      if (object.children.length) object.children = EMPTY;
    }
    return found;
  }
  releaseEffects(found) {
    const held = this.held;
    for (let i = 0; i < found.length; i++) {
      if (found[i].children === EMPTY) found[i].children = held[i];
      held[i] = null;
    }
    found.length = 0;
  }
  // The frame target path (frame-passes.js): the scene is already drawn
  // into `frame`; its depth texture is read as it is (no copy, no redraw),
  // and the blur is added onto its colour.
  over(scene, camera, frame) {
    // Nothing to glow: the frame is final. The first frame still runs it all
    // once, for its programs and buffers.
    const found = this.drawnEffects(scene), used = !this.postWarm || found.length > 0;
    this.hold(frame.width, frame.height, false, used || animeRealism.value);
    if (animeRealism.value) this.daylight(frame.texture, frame, camera, frame.depthTexture);
    if (used) this.glowOnto(scene, camera, found, frame.depthTexture, frame);
  }
  // The canvas path (SMAA off, or an MSAA canvas): the scene to the canvas, its depth
  // copied for the effects to test against, the blur added to the canvas.
  render(scene, camera) {
    const r = this.renderer, size = r.getDrawingBufferSize(this.size), depth = this.depthTarget;
    r.render(scene, camera);
    const found = this.drawnEffects(scene), used = !this.postWarm || found.length > 0;
    const light = animeRealism.value && r.getRenderTarget() === null;
    this.hold(size.x, size.y, true, used || light);
    if (!used && !light) return;
    const gl = r.getContext();
    r.setRenderTarget(depth);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const mask = gl.DEPTH_BUFFER_BIT | (light ? gl.COLOR_BUFFER_BIT : 0);
    gl.blitFramebuffer(0, 0, size.x, size.y, 0, 0, size.x, size.y, mask, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.properties.get(depth).__webglFramebuffer);
    if (light) this.daylight(depth.texture, null, camera, depth.depthTexture);
    if (used) this.glowOnto(scene, camera, found, depth.depthTexture, null);
  }
  // The effects alone over black (shadows not drawn again) testing `depth`,
  // blurred, the blur (not the effects again) added onto `out` (null: the canvas).
  // SCENE_DEPTH.map holds `depth` only for the effect pass: the scene draw
  // and the blur's addition write the frame target, whose depth texture must
  // not be bound to a sampler then (a WebGL feedback loop), and FX materials
  // carry that sampler in the scene draw too.
  glowOnto(scene, camera, found, depth, out) {
    const r = this.renderer, mask = camera.layers.mask;
    const autoClear = r.autoClear, shadows = r.shadowMap.autoUpdate;
    const clearAlpha = r.getClearAlpha();
    r.getClearColor(this.clear);
    r.setRenderTarget(this.glow);
    r.setClearColor(0x000000, 0);
    r.clear();
    const effects = this.effectsScene;
    effects.children = this.holdEffects(found);
    effects.matrixWorld.copy(scene.matrixWorld);
    effects.fog = scene.fog;
    effects.environment = scene.environment;
    effects.environmentIntensity = scene.environmentIntensity;
    effects.environmentRotation.copy(scene.environmentRotation);
    effects.overrideMaterial = scene.overrideMaterial;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    SCENE_DEPTH.map.value = depth;
    SCENE_DEPTH.on.value = 1;
    for (const m of fxMaterials) m.depthTest = false;
    camera.layers.set(FX_LAYER);
    const calls = r.info.autoReset ? 0 : r.info.render.calls;
    let hasEffects = false;
    try {
      r.render(effects, camera);
      hasEffects = r.info.render.calls > calls;
    } finally {
      effects.children = EMPTY;
      this.releaseEffects(found);
      camera.layers.mask = mask;
      for (const m of fxMaterials) m.depthTest = true;
      SCENE_DEPTH.on.value = 0;
      SCENE_DEPTH.map.value = null;
      r.shadowMap.autoUpdate = shadows;
    }
    // An empty FX draw leaves glow cleared to black: blur and additive
    // composition cannot change the frame. Still run once to retain the
    // existing first-frame shader/resource warmup before effects appear.
    if (hasEffects || !this.postWarm) {
      this.bloom.render(r, null, this.glow, 0, false);
      addGlow.uniforms.tDiffuse.value = this.bloom.renderTargetsHorizontal[0].texture;
      // The daytime pass has already lit this area. Screen the FX fringe
      // into the remaining headroom instead of clipping warm cores to white.
      addGlow.blending = animeRealism.value ? THREE.CustomBlending : THREE.AdditiveBlending;
      r.setRenderTarget(out);
      r.autoClear = false;
      this.quad.render(r);
      this.postWarm = true;
    } else r.setRenderTarget(out);
    r.autoClear = autoClear;
    r.setClearColor(this.clear, clearAlpha);
  }
}
