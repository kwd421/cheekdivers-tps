import * as THREE from "three";
import { allowInstanceShader, supportsInstanceShader } from "../render/instance-shader.js";
import { MIST_CYCLE_SECONDS, mistDensityTexture } from "./mist-density.js";

const materialKey = "|scene-look:";
const looks = new WeakMap();
const LUMA = new THREE.Vector3(0.2126, 0.7152, 0.0722);
const MIST_ALONG = 78, MIST_ACROSS = 48; // repeat distances in world metres

// Shared across the scene's lighting, rig and sky. Keep one live value
// through material cloning, batching and warmup, including a paused frame.
export const animeRealism = { value: false };
export const gouache = { value: false };

// The river, grass and ground can each fill the screen. Specialize their
// painted path so neither FFT reads nor relief shading have to stay live
// in that program. The other looks keep their shared, switchable uniforms.
export const PAINT_STYLE = `
#ifdef REED_PAINT
const bool gouache = true;
#else
uniform bool gouache;
#endif
`;
export const REALISM_STYLE = `
#ifdef REED_PAINT
const bool animeRealism = false;
#else
uniform bool animeRealism;
#endif
`;
export function setFieldStyle(material, painted) {
  if (!material?.userData?.fieldStyle || !!material.defines?.REED_PAINT === painted) return;
  if (painted) (material.defines ??= {}).REED_PAINT = 1;
  else delete material.defines.REED_PAINT;
  material.needsUpdate = true;
}

const fragmentPars = `
uniform bool sceneLookActive;
uniform vec3 sceneLookMid, sceneLookShadows, sceneLookHighlights;
uniform float sceneLookSaturation;
uniform vec4 sceneLookCurve;
`;

const legacyPars = `
uniform vec4 sceneLookFog;
uniform vec2 sceneLookPixelToNdc;
uniform vec3 sceneLookHaze;
`;

const mistPars = `
uniform sampler2D sceneLookDensity;
uniform vec2 sceneLookPhase;
uniform vec3 sceneLookPlayer, sceneLookMistColor;
`;
const mistVarying = "varying vec2 vMistUv;\n";
const mistAxesPars = "uniform vec4 sceneLookMistU, sceneLookMistV;\n";

// Use Three's deformed, batched and instanced position without changing its
// clip-space calculation. The uniforms map it from view space to the
// world-space mist texture, including the wind translation, per vertex.
const mistVertex = `#include <project_vertex>
  vMistUv = vec2(dot(sceneLookMistU, mvPosition), dot(sceneLookMistV, mvPosition));
`;

const legacyHaze = `
  vec2 edge = gl_FragCoord.xy * sceneLookPixelToNdc - 1.0;
  float depth = clamp((vFogDepth - sceneLookFog.x) * sceneLookFog.y, 0.0, 1.0);
  float border = smoothstep(0.30, 1.20, dot(edge, edge));
  float haze = max(depth * depth * sceneLookFog.z, border * sceneLookFog.w);
  gl_FragColor.rgb = mix(graded, luma + headroom * sceneLookHaze, haze);
`;

const driftingMist = `
  vec2 shape = texture2D(sceneLookDensity, vMistUv).rg;
  float density = mix(shape.x, shape.y, sceneLookPhase.x);
  // Clamp the falloff between 2 m and 10 m in squared world distance.
  vec2 local = (vMistUv - sceneLookPlayer.xy) * vec2(${(MIST_ALONG / Math.sqrt(96)).toFixed(7)}, ${(MIST_ACROSS / Math.sqrt(96)).toFixed(7)});
  float shelter = clamp(100.0 / 96.0 - dot(local, local), 0.0, 1.0);
  float mist = density * (sceneLookPhase.y - shelter * sceneLookPlayer.z);
  gl_FragColor.rgb = mix(graded, sceneLookMistColor, mist);
`;

// A map's own grade on top of the tone-mapped output (ACES with the game-wide
// grade, color-grade.js), in linear light before sRGB encoding.
const daylight = `
  float shade = 1.0 - smoothstep(0.0, 0.18, luma);
  float gain = 1.0 + sceneLookCurve.w * (1.0 - luma);
  #ifdef TOON_REALISM
    // The additive sky already fills the darks. Retain the occlusion at
    // roots and under overhangs, with room for reflected sun on metal.
    if (animeRealism) { shade *= .21; gain = 1.; }
  #endif
  gl_FragColor.rgb = clamp(graded * gain + sceneLookCurve.rgb * shade, 0.0, 1.0);
`;
const fragment = (haze, visibleOnly) => `
#if defined(USE_FOG) && defined(TONE_MAPPING)
if (sceneLookActive${visibleOnly ? " && gl_FragColor.a > 0.0" : ""}) {
  vec3 rgb = gl_FragColor.rgb;
  float luma = dot(rgb, vec3(${LUMA.toArray().join(", ")}));
  float headroom = min(luma, 1.0 - luma);
  float tone = 2.0 * luma - 1.0;
  vec3 tint = sceneLookMid + max(-tone, 0.0) * sceneLookShadows + max(tone, 0.0) * sceneLookHighlights;
  // The hue offsets have zero luminance and are bounded by headroom.
  // Mixing these colors therefore preserves luminance without channel clipping.
  vec3 graded = mix(vec3(luma), rgb, sceneLookSaturation) + headroom * tint;
  ${haze}
}
#endif
`;

function chroma(value, strength) {
  const { r, g, b } = new THREE.Color(value);
  const rgb = new THREE.Vector3(r, g, b);
  const luma = rgb.dot(LUMA);
  const extent = Math.max(luma, Math.max(r, g, b) - luma);
  return extent > 0 ? rgb.addScalar(-luma).multiplyScalar(strength / extent) : rgb;
}

function mistAxis(out, view, cameraPosition, x, z, drift) {
  out.set(x * view[0] + z * view[8], x * view[1] + z * view[9],
    x * view[2] + z * view[10], x * cameraPosition.x + z * cameraPosition.z - drift);
}

// A model slot can finish loading after the map preview was first drawn.
export function applyLateSceneLook(root) {
  for (let parent = root.parent; parent; parent = parent.parent) {
    const look = looks.get(parent);
    if (look) { look.apply(root); return; }
  }
}

export class SceneLook {
  constructor() {
    this.seconds = 0;
    this.size = new THREE.Vector2();
    this.mistAxes = new THREE.Vector4();
    this.sharedMaterials = new WeakMap();
    this.ownedMaterials = new Set();
    this.uniforms = {
      sceneLookActive: { value: false },
      sceneLookFog: { value: new THREE.Vector4() },
      sceneLookPixelToNdc: { value: new THREE.Vector2() },
      sceneLookHaze: { value: new THREE.Vector3() },
      sceneLookMid: { value: new THREE.Vector3() },
      sceneLookShadows: { value: new THREE.Vector3() },
      sceneLookHighlights: { value: new THREE.Vector3() },
      sceneLookSaturation: { value: 1 },
      sceneLookCurve: { value: new THREE.Vector4() },
      sceneLookDensity: { value: null },
      sceneLookMistU: { value: new THREE.Vector4() },
      sceneLookMistV: { value: new THREE.Vector4() },
      sceneLookPhase: { value: new THREE.Vector2() },
      sceneLookPlayer: { value: new THREE.Vector3() },
      sceneLookMistColor: { value: new THREE.Color() },
    };
  }
  configure(look, root) {
    if (!look || root !== this.root) {
      if (this.root) looks.delete(this.root);
      // Includes clones detached when the raid combined the static meshes.
      for (const material of this.ownedMaterials) material.dispose();
      this.sharedMaterials = new WeakMap();
      this.root = look ? root : null;
      this.seconds = 0;
    }
    this.look = look;
    this.clearAir = look?.haze?.opacity === 0 && !look.haze.edge;
    if (!look) return;
    const u = this.uniforms;
    // An optional gentle curve in linear light. Its shoulder rolls off
    // toward white and the tint of the indirect sky opens just the shadows.
    const curve = look.light;
    if (curve) {
      const { r, g, b } = new THREE.Color(curve.sky);
      u.sceneLookCurve.value.set(r * curve.lift, g * curve.lift, b * curve.lift, curve.contrast);
    } else u.sceneLookCurve.value.set(0, 0, 0, 0);
    const tintStrength = look.strength * (1 - look.saturation);
    const mid = u.sceneLookMid.value.copy(chroma(look.midtones, tintStrength));
    u.sceneLookShadows.value.copy(chroma(look.shadows, tintStrength)).sub(mid);
    u.sceneLookHighlights.value.copy(chroma(look.highlights, tintStrength)).sub(mid);
    const { color, wind, light = 1, opacity = 0.4, coverage = 0 } = look.haze;
    if (!this.clearAir && wind) {
      const [x, z] = wind;
      const speed = Math.hypot(x, z);
      if (this.mistCoverage !== coverage) {
        u.sceneLookDensity.value?.dispose();
        u.sceneLookDensity.value = mistDensityTexture(coverage);
        this.mistCoverage = coverage;
      }
      this.mistAxes.set(x / speed / MIST_ALONG, z / speed / MIST_ALONG, -z / speed / MIST_ACROSS, x / speed / MIST_ACROSS);
      u.sceneLookMistColor.value.set(color).multiplyScalar(light);
      u.sceneLookPhase.value.y = opacity;
      this.drift = speed / MIST_ALONG;
    } else u.sceneLookHaze.value.copy(chroma(color, 1));
    u.sceneLookSaturation.value = look.saturation;
    if (root) {
      looks.set(root, this);
      this.apply(root);
    }
  }
  material(source) {
    if (!source?.fog) return source;
    const key = source.customProgramCacheKey();
    if (key.includes(materialKey)) return source;
    let mat = source;
    if (source.userData.shared) {
      const cached = this.sharedMaterials.get(source);
      if (cached) return cached;
      mat = source.clone();
      // Owned by this scene, still shared by every placement of the asset.
      mat.userData.shared = false;
      mat.userData.sharedLook = true;
      this.sharedMaterials.set(source, mat);
      this.ownedMaterials.add(mat);
      mat.addEventListener("dispose", () => this.ownedMaterials.delete(mat));
    }
    const compile = source.onBeforeCompile, canInstance = supportsInstanceShader(source);
    const clear = this.clearAir, mist = !clear && Boolean(this.look.haze.wind);
    mat.onBeforeCompile = (shader, renderer) => {
      compile.call(source, shader, renderer);
      if (!shader.fragmentShader.includes("#include <fog_fragment>") ||
          !shader.fragmentShader.includes("#include <colorspace_fragment>") ||
          (mist && !shader.vertexShader.includes("#include <project_vertex>"))) return;
      Object.assign(shader.uniforms, this.uniforms);
      if (mist) shader.vertexShader = mistVarying + mistAxesPars +
        shader.vertexShader.replace("#include <project_vertex>", mistVertex);
      const pars = clear ? "" : mist ? mistPars + mistVarying : legacyPars;
      const haze = clear ? daylight : mist ? driftingMist : legacyHaze;
      // Painted ground layers cover the map but are transparent off their
      // tiles. Skip the look where ordinary alpha blending adds nothing.
      const visibleOnly = mist && mat.blending === THREE.NormalBlending;
      shader.fragmentShader = fragmentPars + pars +
        shader.fragmentShader.replace("#include <colorspace_fragment>",
          fragment(haze, visibleOnly) + "#include <colorspace_fragment>");
    };
    mat.customProgramCacheKey = () => key + materialKey + (clear ? "dry" : mist ? "mist" : "legacy");
    if (canInstance) allowInstanceShader(mat);
    mat.needsUpdate = true;
    return mat;
  }
  apply(root) {
    root.traverse(object => {
      if (object.userData.outline) return;
      const material = object.material;
      if (Array.isArray(material)) object.material = material.map(m => this.material(m));
      else if (material) object.material = this.material(material);
    });
  }
  advance(dt) {
    if (!this.clearAir && this.look?.haze.wind) this.seconds += dt;
  }
  begin(renderer, camera, target, playerAt) {
    const u = this.uniforms, { wind, opacity = 0.4 } = this.look.haze;
    const view = camera.matrixWorldInverse.elements;
    u.sceneLookActive.value = true;
    if (this.clearAir) return;
    if (wind) {
      const { x, y, z, w } = this.mistAxes, drift = (this.seconds * this.drift) % 1;
      mistAxis(u.sceneLookMistU.value, view, camera.position, x, y, drift);
      mistAxis(u.sceneLookMistV.value, view, camera.position, z, w, 0);
      u.sceneLookPhase.value.x = 0.5 - 0.5 * Math.cos(this.seconds * 2 * Math.PI / MIST_CYCLE_SECONDS);
      if (playerAt) u.sceneLookPlayer.value.set(x * playerAt.x + y * playerAt.z - drift,
        z * playerAt.x + w * playerAt.z, opacity * 0.78);
      else u.sceneLookPlayer.value.set(0, 0, 0);
      return;
    }
    const focus = -(view[2] * target.x + view[6] * target.y + view[10] * target.z + view[14]);
    const { depth: [onset, full], edge } = this.look.haze;
    const size = renderer.getDrawingBufferSize(this.size);
    u.sceneLookFog.value.set(focus + onset, 1 / (full - onset), opacity, edge);
    u.sceneLookPixelToNdc.value.set(2 / size.x, 2 / size.y);
  }
  end() { this.uniforms.sceneLookActive.value = false; }
}
