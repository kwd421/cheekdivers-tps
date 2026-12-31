import * as THREE from "three";
import { animeRealism, gouache } from "../../engine/core/scene-look.js";
import { cloudShadowUniforms, cloudSkyUniforms } from "../../engine/render/cloud-shadow.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { RiverWakes } from "./river-wakes.js";
import { RIVER_SURFACE } from "./river-layer.js";
import { RiverReflection } from "./river-reflection.js";
import { OceanSim, defaultOceanParams } from "../../engine/render/water/ocean-sim.js";
import { ramp } from "../actors/sd-toon.js";
import { shaderTimePhase } from "../../engine/render/shader-basics.js";

// Ripple maps repeat along the current every 12, 21 or 2.1 m. A scroll
// of 84 m (12 x 7, 21 x 4, 2.1 x 40) puts them back where they were, so it
// wraps there (a float never holds hours of metres; shader-basics.js).
const SCROLL_LOOP = 84;

const detail = { value: true };
// Standalone previews have no field profile. Zero lens and screen scales
// select direct sky shading without reading either render target.
const preview = {
  riverBase: { value: null }, riverScreen: { value: new THREE.Vector2() },
  riverClouds: { value: null }, riverMirror: { value: null }, riverLens: { value: new THREE.Vector4(0, 0, 0, 0) },
};

export function setRiverWaterQuality(quality) {
  const high = quality === "high";
  if (detail.value === high) return false;
  detail.value = high;
  return true;
}

// The field shares one bank profile and the squad's recent footsteps.
// A single spectrum serves the mill and the FFT styles at any strip width.
export function createRiverWaves(banks = null, surfaceAt = null) {
  const wakes = new RiverWakes(surfaceAt);
  const reflection = banks ? new RiverReflection(banks, detail) : null;
  const uniforms = {
    ...wakes.uniforms,
    uSlopeA: { value: null }, uSlopeB: { value: null }, uDispA: { value: null },
  };
  let sim = null, renderer = null, seen = false, wait = 0, users = 0;
  return {
    reflection, uniforms,
    retain() {
      users++;
      let live = true;
      return () => {
        if (!live) return;
        live = false;
        if (--users > 0) return;
        reflection?.dispose();
        banks?.dispose();
        sim?.dispose();
        sim = renderer = null;
      };
    },
    // Link the shared FFT under the loading screen even when the field
    // starts painted. A visible mill or a switch of style can use it later.
    seen(r, spectrum = true) { renderer ??= r; seen ||= spectrum || !sim; },
    step(dt, raid) {
      if (surfaceAt) wakes.step(dt, gouache.value ? raid : null);
      wait += dt;
      const visible = seen;
      seen = false;
      const interval = detail.value ? 1 / 30 : 1 / 12;
      if (!renderer || !visible || sim && wait < interval) return;
      const target = renderer.getRenderTarget();
      try {
        sim ??= new OceanSim(renderer, { ...defaultOceanParams(), windSpeed: 4, fetchKm: 3,
          waveScale: 0.7, swellScale: 0, choppiness: 0.7, foamRecovery: 1.4 }, 2);
        sim.update(wait);
      } finally { renderer.setRenderTarget(target); }
      wait = 0;
      uniforms.uSlopeA.value = sim.slope[2];
      uniforms.uSlopeB.value = sim.slope[3];
      uniforms.uDispA.value = sim.displacement[2];
    },
  };
}

// A flowing river surface on a ribbon (uv: across 0..1, along = metres / width).
// Gouache on a baked shore uses the painted current in river-paint.js.
// The mill and the other looks use FFT normals and crest foam scrolled
// downstream. The spectrum links at the first draw and steps in map.animated.
// With `shore` (engine/render/water/shore-heights.js: the ground's height
// baked under the water) the colour and the foam follow the real depth:
// shallow by the banks and over bars, deep in the channel, foam where the
// water thins out at the shore. Without it they follow the ribbon's edges.
export function createRiverWater({ width, color = "#527f7b", flow = 0.9, waves = createRiverWaves(), shore = null, seaRadius = 0,
  deep = 0, cut = false, ford = false, crossing = false }) {
  const uniforms = {
    ...waves.uniforms, animeRealism, uRiverDetail: detail, uRiverScroll: { value: 0 }, uWidth: { value: width }, uSeaRadius: { value: seaRadius },
    uShallow: { value: new THREE.Color("#7fa89a") }, uSky: { value: new THREE.Color("#cfe3e6") },
    uFoam: { value: new THREE.Color("#eef5ef") }, uDeep: { value: new THREE.Color(color).multiplyScalar(0.72) },
    uShoreHeights: { value: shore?.texture ?? null }, uShoreOrigin: { value: shore?.origin ?? new THREE.Vector2() },
    uShoreSize: { value: shore?.size ?? new THREE.Vector2(1, 1) }, uShoreBase: { value: shore?.base ?? 0 },
  };
  if (shore) Object.assign(uniforms, cloudShadowUniforms, cloudSkyUniforms, waves.reflection?.uniforms ?? preview, {
    gouache, riverBrush: { value: cloudField().texture }, riverPhase: { value: 0 },
    riverBed: { value: new THREE.Vector3(deep, cut ? 1 : 0, ford ? 1 : 0) },
    riverCrossing: { value: crossing },
  });
  const material = new THREE.MeshToonMaterial({ color, gradientMap: ramp, transparent: true, opacity: 0.9, depthWrite: false });
  material.userData.fieldStyle = Boolean(shore);
  material.customProgramCacheKey = () => shore ? "river-water-shore" : "river-water";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const crossingPars = shore ? "uniform bool gouache, riverCrossing;\n" : "";
    shader.vertexShader = crossingPars + "varying vec2 vRiverUv;\nvarying vec3 vRiverWorld;\n" + shader.vertexShader.replace("#include <uv_vertex>",
      "#include <uv_vertex>\n  vRiverUv = uv;").replace("#include <project_vertex>",
      "#include <project_vertex>\n  vRiverWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;" +
      // A ford is a path across the water. Drawing a second flat sheet
      // would hang in the air above a sloping river and double its opacity.
      (shore ? "\n  if (gouache && riverCrossing) gl_Position = vec4(2.,2.,2.,1.);" : ""));
    // A define in the text, not material.defines: the view's material copies reset those.
    shader.fragmentShader = `${shore ? "#define RIVER_SHORE\n" : ""}varying vec2 vRiverUv;
varying vec3 vRiverWorld;
uniform sampler2D uShoreHeights;
uniform vec2 uShoreOrigin, uShoreSize;
uniform float uShoreBase;
uniform vec3 uDeep;
uniform sampler2D uSlopeA, uSlopeB, uDispA;
uniform bool uRiverDetail;
uniform float uRiverScroll, uWidth, uSeaRadius;
uniform vec3 uShallow, uSky, uFoam;
float riverFoam;
` + shader.fragmentShader
      .replace("#include <shadowmap_pars_fragment>", `#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${shore ? RIVER_SURFACE : "uniform bool animeRealism;"}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  vec2 riverP = vec2(vRiverUv.x * uWidth, vRiverUv.y * uWidth - uRiverScroll);
  // The current runs down v even on bends and sluices. In broad water
  // stretch the long waves across it, leaving the short ripples in metres.
  vec2 riverUV = riverP / 12.0;
  if (animeRealism) riverUV = riverP / vec2(mix(8., 28., smoothstep(2., 30., uWidth)), 21.);
  #ifndef RIVER_SHORE
    // Only the mill's free sheet uses U in 2..3. V is flight time along
    // the parabola. Its upper face falls ~1.45 m in .54 s (1.45 m/s scroll).
    bool riverPool = vRiverUv.x > 3.5;
    bool riverFall = vRiverUv.x > 1.5 && !riverPool;
    float riverU = vRiverUv.x - (riverPool ? 4. : riverFall ? 2. : 0.);
    if (riverFall) {
      riverP = vec2(riverU * uWidth, .79 * vRiverUv.y - uRiverScroll);
      riverUV = riverP / vec2(1.9, 4.2);
    }
    // Skew the small waves across the impact so the foam doesn't form
    // parallel teeth. Integer V factors preserve the 84 m scroll loop.
    if (riverFall) riverP = vec2(2.8, 5.) * riverP + vec2(.5, -1.9) * riverP.yx;
    if (riverPool) riverP = vec2(4.8, 4.) * riverP + vec2(-1., 1.7) * riverP.yx;
  #endif
  #ifdef RIVER_SHORE
    bool paintedRiver = gouache;
  #else
    const bool paintedRiver = false;
  #endif
  vec4 riverWave = vec4(0.), riverFine = vec4(0.), riverDisp = vec4(0.);
  if (!paintedRiver) riverWave = texture2D(uSlopeA, riverUV);
  if (!paintedRiver && uRiverDetail) {
    riverFine = texture2D(uSlopeB, riverP / 2.1);
    riverDisp = texture2D(uDispA, riverUV);
  }
  vec2 riverSlope = riverWave.xy * 1.4 + riverFine.xy * .7;
  float riverFar = 0., riverVariance = 0., riverOpen = 1.;
  #ifdef RIVER_SHORE
    // Depth (m) under this point, and the distance to the shore it gives
    // on the ground's slope there (a steep bank: a short way); the foam and
    // shallow bands in that distance, the shallows also in depth (bars),
    // the deep colour in depth.
    vec2 riverAt = (vRiverWorld.xz - uShoreOrigin) / uShoreSize;
    float riverGround = texture2D(uShoreHeights, riverAt).r;
    float riverDepth = vRiverWorld.y - uShoreBase - riverGround;
    float riverGrade = paintedRiver ? 1. : riverGradient(riverAt);
    float riverShore = stripShore(riverDepth,riverGrade);
    float riverEdge = 1.0 - smoothstep(0.05, 0.6, riverShore);
    float riverShallow = min(smoothstep(0.4, 2.2, riverShore), smoothstep(0.15, 1.2, riverDepth));
  #else
    float riverBank = min(riverU, 1.0 - riverU) * uWidth;
    // A canal shouldn't be all shoreline. Scale the bands down with its width.
    float band = min(1.0, uWidth * 0.23);
    float riverEdge = 1.0 - smoothstep(0.035 * band, 0.84 * band, riverBank);
    float riverShallow = smoothstep(0.18 * band, 1.92 * band, riverBank);
  #endif
  // Painted water takes its sunlight and shadows directly. Keep the
  // entire standard toon light loop inside the FFT branch.
  #ifdef RIVER_SHORE
  if (paintedRiver) {
    vec4 pool = riverSurface(riverAt,riverDepth);
    totalEmissiveRadiance = pool.rgb;
    diffuseColor.a = pool.a;
  } else
  #endif
  {
  if (animeRealism) {
    riverFar = smoothstep(5., 38., length(vViewPosition));
    #ifdef RIVER_SHORE
      // Broken shallows follow the gradient of the actual bed. Only the
      // wet side changes: the final dry-ground test uses the true depth.
      float wash = clamp(riverDisp.y / riverGrade, -.32, .32);
      float bank = max(0., riverShore + wash);
      riverOpen = smoothstep(.0, 5., bank) * smoothstep(.0, .8, riverDepth);
      riverShallow = min(smoothstep(.12, 2.9, bank), smoothstep(.03, 1.1, riverDepth));
      riverEdge = 1. - smoothstep(.02, .68, bank);
      diffuseColor.a *= mix(.58, 1., smoothstep(.0, .8, riverDepth));
    #endif
    // OceanSim already stores mean slopes and their second moments in
    // the same mip. Unresolved ripples broaden the glint instead of flashing.
    vec2 weight = mix(vec2(.81, .38), vec2(.35, .035), riverFar) * mix(.57, 1., riverShallow);
    riverSlope = riverWave.xy * weight.x + riverFine.xy * weight.y;
    vec2 variance = riverWave.zw - riverWave.xy * riverWave.xy;
    variance += .25 * (riverFine.zw - riverFine.xy * riverFine.xy);
    riverVariance = max(0., variance.x + variance.y);
    // Orient the FFT slopes in the ribbon's tangent frame, including
    // vertical drops. Use view derivatives to avoid large world offsets.
    vec3 dx = cross(normal, dFdy(vViewPosition)), dy = cross(dFdx(vViewPosition), normal);
    vec2 du = dFdx(vRiverUv), dv = dFdy(vRiverUv);
    vec3 across = dx * du.x + dy * dv.x, along = dx * du.y + dy * dv.y;
    float scale = inversesqrt(max(1e-18, max(dot(across, across), dot(along, along))));
    normal = normalize(normal - (across * riverSlope.x + along * riverSlope.y) * scale);
  } else {
    normal = normalize((viewMatrix * vec4(normalize(vec3(-riverSlope.x, 1.0, -riverSlope.y)), 0.0)).xyz);
  }
  if (uRiverDetail) {
    float riverCrest = 1.0 - riverDisp.w;
    #ifdef RIVER_SHORE
      // The shore's foam broken up by the small waves' crests: a thin line
      // at the shore thinning out into patches, not a solid strip.
      float riverBreak = 1.0 - texture2D(uDispA, riverP / (animeRealism ? 4.2 : 2.6) + 0.37).w;
      if (animeRealism) {
        riverFoam = smoothstep(.32, .64, riverEdge * (.21 + riverBreak) + riverCrest * .62);
        riverFoam *= .78 - .41 * riverFar;
      } else riverFoam = smoothstep(0.5, 0.71, riverEdge * (0.62 + riverBreak) + riverCrest * 0.8);
    #else
      float riverRipple = min(1.0, abs(riverSlope.x + riverSlope.y) * 3.4);
      riverFoam = smoothstep(0.52, 0.8, riverEdge * (0.58 + riverRipple) + riverCrest * 0.8);
    #endif
  }
  #ifndef RIVER_SHORE
    float froth = 0.;
    if (riverFall) {
      // Stretch the same ripples into streaks. Let air break up the two
      // margins and the plunge line while the core stays continuous.
      float rim = abs(2. * riverU - 1.), fall = vRiverUv.y;
      float air = clamp(21. * riverFine.x + 1.7 * riverWave.y, -1., 1.);
      float strand = clamp(2.6 * riverWave.x + 13. * riverFine.y + .22 * air, -1., 1.);
      float splash = smoothstep(.73, .92, fall + .16 * air);
      float veil = 1. - smoothstep(.77 - .36 * fall + .19 * air, 1., rim);
      float torn = smoothstep(.26,.91,fall) * (1. - smoothstep(-.46,.19,strand + .37 * air));
      veil *= (1. - .91 * torn) * (1. - smoothstep(.84 + .14 * strand, 1., fall));
      riverShallow = .64 - .33 * strand - .17 * rim;
      diffuseColor.a *= veil * (.87 + .18 * strand + .15 * splash);
      float glint = smoothstep(.28, .82, strand + .22 * rim * rim) * (.68 + .32 * air);
      riverFoam = veil * (.63 * glint + .13 * splash);
      froth = veil * splash * (.59 + .32 * air);
    } else if (riverPool && vRiverUv.y * uWidth > -.30 && vRiverUv.y * uWidth < 1.04) {
      // The aerated roller belongs to the bed, so it stays visible
      // where the falling sheet fades or a paddle enters the water.
      float run = vRiverUv.y * uWidth;
      float air = clamp(22. * riverFine.x + 2. * riverWave.y, -1., 1.);
      float bubbles = clamp(25. * riverFine.y - 2. * riverWave.x, -1., 1.);
      float rim = abs(2. * riverU - 1.);
      float core = 1. - smoothstep(.07, .34, abs(run + .11 * air) + .19 * rim * rim);
      float wake = smoothstep(-.3, -.08, run) * (1. - smoothstep(.13, 1.04, run));
      froth = min(.96, core * (.68 + .21 * air + .11 * bubbles) + wake * smoothstep(.06, .78, bubbles + .23 * air));
      froth *= smoothstep(-.30, -.19, run) * (1. - smoothstep(.44, .66, rim - .047 * air));
    }
  #endif
  diffuseColor.rgb = mix(uShallow, diffuseColor.rgb, riverShallow);
  #ifndef RIVER_SHORE
    diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, froth);
    diffuseColor.a = mix(diffuseColor.a, 1., froth);
  #endif
  #ifdef RIVER_SHORE
    diffuseColor.rgb = mix(diffuseColor.rgb, uDeep, smoothstep(1.4, 3.5, riverDepth));
  #endif
  if (!animeRealism) diffuseColor.rgb *= 0.84 + 0.32 * smoothstep(-0.17, 0.17, riverSlope.x + riverSlope.y);`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
  vec3 riverView = normalize(vViewPosition);
  float riverFresnel = pow(1.0 - clamp(dot(normal, riverView), 0.0, 1.0), 4.0);
  if (animeRealism) {
    // Share the dome's horizon, time of day and sun glow. The regular
    // scene fog still applies once, after lighting the water.
    vec3 sky = uSky;
    #ifdef USE_FOG
      if (fogSky.x > .5) {
        vec3 ray = transformDirectionByInverseViewMatrix(reflect(-riverView, normal), viewMatrix);
        sky = reedlineSky(ray) * mix(fogTint, vec3(1.), smoothstep(-.08, .32, ray.y));
      }
    #endif
    float reflection = (.062 + .49 * riverFresnel) * (.24 + .76 * riverOpen);
    reflectedLight.directDiffuse *= 1. - reflection;
    reflectedLight.indirectDiffuse *= 1. - reflection;
    totalEmissiveRadiance += sky * reflection;
  } else totalEmissiveRadiance += uSky * (0.038 + 0.32 * smoothstep(0.0, 0.8, riverFresnel));
  if (uRiverDetail) {
    vec3 riverGlint = vec3(0.0);
    #if NUM_DIR_LIGHTS > 0
      vec3 riverHalf = normalize(directionalLights[0].direction + riverView);
      float sunDot = dot(normal, riverHalf);
      if (animeRealism) {
        float spread = .0024 + min(.012, .42 * riverVariance);
        float peak = (.0024 / spread) * (.53 - .41 * riverFar);
        riverGlint = directionalLights[0].color * smoothstep(1. - spread, 1., sunDot) * peak;
      } else riverGlint = directionalLights[0].color * smoothstep(0.991, 0.9998, sunDot) * 0.48;
    #endif
    // The toon light loop already shadows diffuse water. Keep ambient light in the foam.
    float riverSun = riverFoam > 0.0 || any(greaterThan(riverGlint, vec3(0.0))) ? getShadowMask() : 1.0;
    totalEmissiveRadiance += riverGlint * riverSun;
    vec3 litFoam = uFoam * 1.25 * mix(0.55, 1.0, riverSun);
    if (animeRealism) litFoam = uFoam * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(.01));
    totalEmissiveRadiance = mix(totalEmissiveRadiance, litFoam, riverFoam);
    reflectedLight.directDiffuse *= 1.0 - riverFoam;
    reflectedLight.indirectDiffuse *= 1.0 - riverFoam;
    diffuseColor.a = mix(diffuseColor.a, 1.0, riverFoam);
  }
  }
  #ifdef RIVER_SHORE
    // None over dry ground (the sheet's corners past a line's round end).
    diffuseColor.a *= smoothstep(-0.03, 0.03, riverDepth);
  #endif`)
      .replace("#include <fog_fragment>", `#include <fog_fragment>
  #if defined(RIVER_SHORE) && defined(USE_FOG)
    // From above, the overlapping coast and open sea are one surface.
    // Lose the finite ocean in the same horizon colour as the distance fog.
    if (uSeaRadius > 0. && cameraPosition.y > 30.) {
      float high = smoothstep(30., 110., cameraPosition.y);
      float reach = length(vRiverWorld.xz) / uSeaRadius;
      vec3 horizon = reedlineFogColour(fogColor, vFogDir, 1.);
      vec3 water = mix(vec3(.57,.86,.85),vec3(.37,.67,.78),smoothstep(.85,1.06,reach));
      vec3 ocean = horizon * mix(water, vec3(1.),fogFactor);
      gl_FragColor.a = mix(gl_FragColor.a, 1., high * smoothstep(.0, .45, riverDepth));
      gl_FragColor.a *= 1. - high * smoothstep(1.05, 1.10, reach);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, ocean, high * smoothstep(.63, .96, reach));
    }
  #endif`);
  };
  return {
    material,
    attach(mesh) {
      mesh.userData.visionTerrain = true;
      mesh.receiveShadow = true;
      const scroll = () => {
        if (shore) uniforms.riverPhase.value = shaderTimePhase(120) / 120;
        uniforms.uRiverScroll.value = flow ? shaderTimePhase(SCROLL_LOOP / Math.abs(flow)) * flow : 0;
      };
      if (shore && waves.reflection && !crossing) waves.reflection.register(material, uniforms, scroll);
      mesh.onBeforeRender = (r) => {
        waves.seen(r, !shore || !gouache.value);
        scroll();
      };
    },
    step: waves.step,
    // The baked ground under it is this water's own.
    dispose: ((release) => () => { release(); shore?.texture.dispose(); })(waves.retain()),
  };
}
