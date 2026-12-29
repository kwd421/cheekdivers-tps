import * as THREE from "three";
import { FX_LAYER, SCENE_DEPTH } from "../core/bloom-pipeline.js";
import { MeshEffectBatch } from "./effect-batch.js";
import { FOG_AMOUNT, FOG_HEIGHT, SKY_COLOUR, fogHeightUniform, fogSkyUniforms } from "../core/fog.js";
import { LEVELS } from "./ground-projection-levels.js";

// Source artwork stays in its owner's scene graph (including animation,
// visibility and disposal), but is drawn only by GroundProjectionPass.
export const GROUND_PROJECTION_LAYER = 6;
export const PROJECTION_CHANGED = "groundprojectionchanged";
const projectionChanged = { type: PROJECTION_CHANGED };
const disposeProjection = mesh => () => {
  mesh.userData.groundProjection = false;
  mesh.dispatchEvent(projectionChanged);
};

export function projectGround(mesh) {
  mesh.userData.groundProjectionBloom ||= mesh.layers.isEnabled(FX_LAYER);
  if (!mesh.userData.groundProjection) {
    mesh.userData.groundProjection = true;
    const dispose = disposeProjection(mesh);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) material.addEventListener("dispose", dispose);
    mesh.dispatchEvent(projectionChanged);
  }
  mesh.layers.set(GROUND_PROJECTION_LAYER);
  mesh.castShadow = mesh.receiveShadow = false;
  // Drawn only into the projector's artwork, which has no fog. Turning fog
  // off there each frame and back after changed the program key twice a
  // frame (three rebuilt the material's parameters on every draw).
  for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.fog = false;
  return mesh;
}

// Flat source artwork, not a terrain approximation. UV rotation preserves
// the square's footprint. Geometry ownership belongs to the caller.
export function groundDecalGeometry(half, turn = 0) {
  const geometry = new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2);
  const uv = geometry.attributes.uv, c = Math.cos(turn), s = Math.sin(turn);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i) - 0.5, v = uv.getY(i) - 0.5;
    uv.setXY(i, 0.5 + u * c - v * s, 0.5 + u * s + v * c);
  }
  return geometry;
}

// A shared flat stamp per appearance. Terrain conformance comes from the
// receiver depth in GroundProjectionPass, so a stamp only needs a transform.
export class GroundDecalBatch extends MeshEffectBatch {
  constructor(scene, material, capacity, { order = 0, fixed = false } = {}) {
    material.vertexColors = true;
    super(scene, groundDecalGeometry(1), material, capacity, { order, data: true, fixed });
    const light = material.blending === THREE.AdditiveBlending, exposure = { value: 1 };
    this.mesh.userData.groundProjectionLight = light;
    this.mesh.userData.groundProjectionStamp = true;
    // Ink (a scorch): drawn premultiplied, so that its stamps meet in the
    // atlas by their darkest (GroundProjectionPass.artMaterial `inkCap`):
    // where stamps overlap the ground is no darker than under the darkest
    // one alone; a lone stamp looks as before.
    if (!light) material.premultipliedAlpha = material.userData.inkCap = true;
    const toneMapped = material.toneMapped;
    material.onBeforeCompile = (shader, renderer) => {
      shader.vertexShader = "attribute vec4 fxData;\n" + shader.vertexShader.replace("#include <uv_vertex>", `
        #include <uv_vertex>
        #ifdef USE_MAP
          vec2 decalUv = vMapUv - 0.5;
          vMapUv = 0.5 + mat2(fxData.x, fxData.y, -fxData.y, fxData.x) * decalUv;
        #endif
      `);
      if (!light) return;
      // Match the canvas blend: encode the light's colour before multiplying
      // by its coverage. Encoding afterwards makes faint additive marks flare.
      // ACES with the game's grade (core/color-grade.js: CustomToneMapping).
      const aces = toneMapped && renderer.toneMapping === THREE.CustomToneMapping;
      if (aces) {
        shader.uniforms.toneMappingExposure = exposure;
        shader.fragmentShader = "#ifndef TONE_MAPPING\n#include <tonemapping_pars_fragment>\n#endif\n" + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader.replace("#include <colorspace_fragment>", `
        ${aces ? "#ifndef TONE_MAPPING\n gl_FragColor.rgb = CustomToneMapping(gl_FragColor.rgb);\n#endif" : ""}
        gl_FragColor = sRGBTransferOETF(gl_FragColor);
      `);
    };
    material.customProgramCacheKey = () => `ground-decal-batch-${light}-${toneMapped}`;
    if (light && toneMapped) this.mesh.onBeforeRender = renderer => { exposure.value = renderer.toneMappingExposure; };
    projectGround(this.mesh);
    this.rotation = new THREE.Quaternion();
    this.scale = new THREE.Vector3();
  }

  stamp(at, half, color, opacity, turn = 0) {
    this.scale.set(half, 1, half);
    this.add(at, this.rotation, this.scale, color, opacity, Math.cos(turn), Math.sin(turn));
  }
}

const projectionVertex = `
uniform vec4 clipBounds;
varying vec2 vUv;
void main() {
  vec2 p = mix(clipBounds.xy, clipBounds.zw, position.xy * 0.5 + 0.5);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0., 1.);
}
`;
// The finest level that holds the point, blending into the next over its
// outer share (the reach's end fades out). Each level of an atlas is read
// only inside its own crop (artBounds, lightBounds, glowBounds: outside it
// the atlas holds older frames), and the slope taps and the scene-depth test
// run only where there is ink: lookups name their level so the branches stay
// branches (most of a wide crop has no ink; the four slope taps were the
// composite's largest cost, 780M 2026-12-07).
const projectionFragment = `
#define LEVELS ${LEVELS}
uniform sampler2D viewDepth, artwork, glowArtwork, lightArtwork, sceneDepth;
uniform float sceneDepthOn, lightOn, glowOn;
uniform int levelCount;
uniform mat4 inverseViewProjection, projector;
uniform vec4 levelFrames[LEVELS], levelCells[LEVELS], artBounds[LEVELS], lightBounds[LEVELS], glowBounds[LEVELS];
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear, fogFar;
  uniform vec3 fogHeight, fogBasin;
  ${FOG_HEIGHT}
  ${FOG_AMOUNT}
  ${SKY_COLOUR}
#endif
varying vec2 vUv;
bool within(vec2 p, vec4 b) { return !(any(lessThan(p, b.xy)) || any(greaterThan(p, b.zw))); }
// A point's place in level k, -1..1 (m: metres in the projector's plane).
vec2 inLevel(vec2 m, int k) { return (m - levelFrames[k].xy) * levelFrames[k].z; }
void addLevel(vec2 at, int k, float share, inout vec4 ink, inout vec3 light) {
  vec2 p = levelCells[k].xy + (at * 0.5 + 0.5) * levelCells[k].zw;
  if (sceneDepthOn > 0.5) {
    if (glowOn > 0.5 && within(p, glowBounds[k])) ink += share * textureLod(glowArtwork, p, 0.);
  } else {
    if (within(p, artBounds[k])) ink += share * textureLod(artwork, p, 0.);
    if (lightOn > 0.5 && within(p, lightBounds[k])) light += share * textureLod(lightArtwork, p, 0.).rgb;
  }
}
void main() {
  float depth = textureLod(viewDepth, vUv, 0.).r;
  // The far plane: sky, or an opted-out surface (GroundProjectionPass marks
  // those there), which hides the ink.
  if (depth >= 1.) discard;
  vec4 world = inverseViewProjection * vec4(vUv * 2. - 1., depth * 2. - 1., 1.);
  world /= world.w;
  vec3 p = (projector * world).xyz;
  vec4 ink = vec4(0.);
  vec3 light = vec3(0.);
  if (abs(p.z) <= 1.) {
    int k = 0;
    vec2 at = inLevel(p.xy, 0);
    float edge = max(abs(at.x), abs(at.y));
    while (edge > 1. && k < levelCount - 1) { at = inLevel(p.xy, ++k); edge = max(abs(at.x), abs(at.y)); }
    if (edge <= 1.) {
      float fade = levelFrames[k].w, share = fade > 0. ? min((1. - edge) / fade, 1.) : 1.;
      addLevel(at, k, share, ink, light);
      if (share < 1. && k < levelCount - 1) addLevel(inLevel(p.xy, k + 1), k + 1, 1. - share, ink, light);
    }
  }
  if (max(max(ink.r + light.r, ink.g + light.g), max(ink.b + light.b, ink.a)) < 0.0001) { discard; } else {
    // Moving things (actors, live instances) are not in the capture: the ink
    // takes the receiver's depth and tests it against the scene's own depth,
    // so whatever stands in front of a mark hides it. The slope allowance is
    // the smaller neighbour step (a silhouette edge does not widen it).
    float sx = min(abs(depth - textureLodOffset(viewDepth, vUv, 0., ivec2(-1, 0)).r), abs(textureLodOffset(viewDepth, vUv, 0., ivec2(1, 0)).r - depth));
    float sy = min(abs(depth - textureLodOffset(viewDepth, vUv, 0., ivec2(0, -1)).r), abs(textureLodOffset(viewDepth, vUv, 0., ivec2(0, 1)).r - depth));
    float surface = max(0., depth - 1.5 * (sx + sy) - 1e-6);
    if (sceneDepthOn > 0.5 && textureLod(sceneDepth, vUv, 0.).r < surface) discard;
    gl_FragDepth = surface;
    // The atlas stores premultiplied coverage. Additive sources contribute
    // light without increasing coverage (alpha), including black shadows.
    float coverage = clamp(ink.a, 0., 1.);
    gl_FragColor = vec4(ink.rgb / (coverage > 0.0001 ? coverage : 1.), coverage);
    #include <colorspace_fragment>
    gl_FragColor.rgb *= coverage > 0.0001 ? coverage : 1.;
    gl_FragColor.rgb += light;
    // The ink is on the ground, so the ground's fog lies over it; light only dims (and no fog glows).
    #ifdef USE_FOG
      float airDepth = reedlineFogDepth(distance(world.xyz, cameraPosition), world.y - cameraPosition.y);
      float fog = reedlineFog(airDepth, fogNear, fogFar, fogSky.w);
      gl_FragColor.rgb = gl_FragColor.rgb * (1. - fog) + reedlineFogColour(fogColor, world.xyz - cameraPosition, fog) * (fog * coverage * (1. - sceneDepthOn));
    #endif
  }
}
`;
// The composite: one quad over the sources' camera crop (clip; in the bloom's
// effect pass, where it draws the glow atlas alone, the glowing sources').
export function projectionComposite({ view, art, lightArt, glowArt, clip, glowClip, levels }) {
  const bounds = () => ({ value: Array.from({ length: LEVELS }, () => new THREE.Vector4(0, 0, 1, 1)) }), clipBounds = { value: clip };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { viewDepth: { value: view.depthTexture }, clipBounds, artBounds: bounds(), lightBounds: bounds(), glowBounds: bounds(),
      levelCount: { value: levels.count }, levelFrames: { value: levels.frames }, levelCells: { value: levels.cells },
      artwork: { value: art.texture }, glowArtwork: { value: glowArt.texture }, sceneDepthOn: SCENE_DEPTH.on,
      sceneDepth: SCENE_DEPTH.map,
      lightArtwork: { value: lightArt.texture }, lightOn: { value: 0 }, glowOn: { value: 0 },
      fogColor: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 1 }, fogHeight: fogHeightUniform(), ...fogSkyUniforms(),
      inverseViewProjection: { value: new THREE.Matrix4() },
      projector: { value: levels.projector } },
    fog: true,
    vertexShader: projectionVertex, fragmentShader: projectionFragment,
    transparent: true, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.name = "Ground projections";
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => { clipBounds.value = SCENE_DEPTH.on.value > 0.5 ? glowClip : clip; };
  // Transparent effects draw after the ink has been laid onto opaque surfaces.
  mesh.renderOrder = -10000;
  mesh.userData.groundProjectionOverlay = true;
  return mesh;
}
