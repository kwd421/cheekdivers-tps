import * as THREE from "three";
import { animeRealism, REALISM_STYLE } from "../../core/scene-look.js";
import { allowInstanceShader, supportsInstanceShader } from "../instance-shader.js";
import { toonRamp, toonRampRow } from "./toon-ramp.js";
import { FACE_LIT, FACE_OPEN_LIVE, TO_SUN, faceOpenUniforms } from "./face-light.js";
import { shadeWithClouds } from "../cloud-shadow.js";
import { fadeSunLight } from "../sun-shadow.js";
import { toonMetal, metalUniforms, METAL_PARS, METAL_SURFACE, METAL_ENVIRONMENT, PACKED_NORMAL } from "./toon-metal.js";

// The shared toon shader of every lit material (characters, weapons, props,
// world), on three's MeshToonMaterial (its gradient map unused). Started from
// the NiloToon tutorial shader (ColinLeung-NiloCat/UnityURPToonLitShaderExample,
// MIT; user 2026-11-06), reworked after ZZZ / Endfield / Wuthering Waves
// (user 2026-11-28; research: REEDLINE-작업파일/research/toon-shaders):
// - each direct light shades the albedo through a ramp row (toon-ramp.js):
//   lit, a tinted band, shallow and deep shadow, soft between them; the
//   coordinate is N.L * 0.5 + 0.5 times the shadow map at RECEIVE strength,
//   less painted occlusion when the model has an AO map;
// - indirect light shades the albedo at the lights' mean coordinate, so the
//   shade side keeps its ramp colour when the sky outshines the sun there;
// - the light total is the brighter of direct and indirect, not their sum
//   (NiloToon), plus metal highlights and reflections (toon-metal.js).
const RECEIVE = 0.65, AO_REACH = 0.6;
// A burst illuminates just the surfaces facing it. One fixed pair per
// frame shared by all materials, independent of the number of emitters.
// Changing the number of three.js scene lights would rebuild programs.
const flashLights = {
  flashCount: { value: 0 },
  flashSphere: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  flashColour: { value: [new THREE.Vector3(), new THREE.Vector3()] },
};
export function setFlashLights(flashes, eye) {
  let first, second, best = 0, next = 0;
  if (animeRealism.value && flashes) {
    for (const f of flashes) {
      const life = f.afterglow || .32;
      if (f.age >= life || !(f.radius > 0)) continue;
      const area = f.radius * f.radius, power = 1 - f.age / life;
      const score = power * power * area / (area + eye.distanceToSquared(f.at));
      if (score > best) {
        second = first; next = best;
        first = f; best = score;
      } else if (score > next) { second = f; next = score; }
    }
  }
  flashLights.flashCount.value = second ? 2 : first ? 1 : 0;
  for (let i = 0; i < flashLights.flashCount.value; i++) {
    const { at, color, radius, age, afterglow } = i ? second : first;
    const fall = 1 - THREE.MathUtils.smoothstep(age, .025, afterglow || .32);
    // A broad fireball lights the ground from higher up as its crown rises.
    const reach = afterglow ? radius * (1.11 - .18 * fall) : radius, lift = afterglow ? .31 + .24 * (1 - fall) : .38;
    flashLights.flashSphere.value[i].set(at.x, at.y + lift * radius, at.z, .29 / (reach * reach));
    flashLights.flashColour.value[i].set(color.r, color.g, color.b).multiplyScalar(3.7 * fall * (afterglow ? .58 + .17 * fall : fall));
  }
}
// A continuous sun lobe with a short cel transition over a diffuse sky.
// The old ramp takes the brighter light. These two terms are additive so
// the sky still colours the unlit side as the sun turns or goes behind a
// tree. Open leaves transmit some of that same light towards the viewer.
const SUN = `
#ifdef TOON_REALISM
  if (animeRealism) {
    float nl = dot(geometryNormal, directLight.direction);
    float wrap = saturate(.14 + .86 * nl);
    float power = wrap * 1.06 + .20 * smoothstep(.06, .38, nl);
    vec3 sun = material.diffuseColor * power;
    #ifdef TOON_FOLIAGE
      float back = saturate(-dot(geometryViewDir, directLight.direction));
      float through = back * back * smoothstep(-.12, .69, -nl);
      sun *= vec3(1.06, 1.05, .91);
      sun += material.diffuseColor * (.073 + .73 * through) * vec3(1.24, 1.10, .67);
    #elif defined(FIELD_RELIEF)
      niloShadow += (.53 * fieldLeafLight) * (1. - niloShadow);
    #else
      sun *= vec3(1.10, 1.01, .92);
    #endif
    reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * sun * niloShadow;
    niloShadow = 1.;
    return;
  }
#endif`;
const SKY = `
#ifdef TOON_REALISM
  if (animeRealism) {
    vec3 sky = irradiance * RECIPROCAL_PI;
    vec3 base = material.diffuseColor;
    #ifdef TOON_FOLIAGE
      // Scattered light inside a crown. Keep the bottom cool and open.
      base *= vec3(.62, .93, 1.10);
    #elif !defined(TOON_GROUND)
      // Earth bounce reaches upright objects. Keep local pigment visible
      // under the sky, particularly on painted machinery.
      sky += .13 * (1. - saturate(dot(geometryNormal,viewMatrix[1].xyz)));
    #endif
    reflectedLight.indirectDiffuse += sky * base * .87;
    return;
  }
#endif`;
const MESH_U = `float u = dot( geometryNormal, directLight.direction ) * 0.5 + 0.5;
  u *= mix( 1.0, niloShadow, ${RECEIVE.toFixed(3)} );
  u = clamp( u - ( 1.0 - toonAo ) * ${AO_REACH.toFixed(3)}, 0.0, 1.0 );`;
const PARS = `varying vec3 vViewPosition;
struct ToonMaterial { vec3 diffuseColor; };
uniform sampler2D toonRamp;
uniform float toonRampRow;
${METAL_PARS}
// The directional shadow of the light being shaded (lights_fragment_begin
// leaves it out of the light's colour below).
float niloShadow = 1.0;
vec3 toonAlbedo = vec3( 1.0 ), toonF0 = vec3( 0.04 ), toonEnvF0 = vec3( 0.04 );
float toonM = 0.0, toonR = 1.0, toonAo = 1.0;
float toonToneSum = 0.0, toonLightSum = 0.0, toonKeyU = 1.0;
float toonLuma( const in vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 toonShade( const in vec3 albedo, const in float u ) {
  vec4 ramp = texture2D( toonRamp, vec2( u, toonRampRow ) );
  return max( mix( vec3( toonLuma( albedo ) ), albedo, ramp.a * 2.0 ), vec3( 0.0 ) ) * ramp.rgb;
}
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  ${MESH_U}
  float weight = toonLuma( directLight.color );
  toonToneSum += weight * u;
  toonLightSum += weight;
  ${SUN}
  niloShadow = 1.0;
  reflectedLight.directDiffuse += directLight.color * toonShade( material.diffuseColor, u ) * RECIPROCAL_PI;
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  toonKeyU = toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0;
  ${SKY}
  reflectedLight.indirectDiffuse += irradiance * toonShade( material.diffuseColor, toonKeyU ) * RECIPROCAL_PI;
}
#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon`;
const SURFACE = `#include <lights_toon_fragment>
  toonAlbedo = material.diffuseColor;
  #ifdef USE_AOMAP
    toonAo = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
  #endif
${METAL_SURFACE}`;
const OUTGOING = "vec3 outgoingLight = max( reflectedLight.directDiffuse, reflectedLight.indirectDiffuse ) + " +
  "reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;";
const SURFACE_LIGHT = OUTGOING + `
  if (animeRealism) {
    vec3 radiance = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
    #ifndef TOON_GROUND
      radiance *= mix(.36, 1., toonAo);
    #endif
    radiance += reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    for (int i = 0; i < flashCount; ++i) {
      vec4 flash = flashSphere[i];
      vec3 ray = (viewMatrix * vec4(flash.xyz, 1.)).xyz + vViewPosition;
      float d2 = dot(ray, ray);
      float reach = saturate(1. - d2 * flash.w);
      float facing = saturate(.12 + .88 * dot(normal, ray) * inversesqrt(d2 + .018));
      radiance += flashColour[i] * (reach * reach * facing) * (diffuseColor.rgb + .09);
    }
    // Roll off the sunlit channels before the display clamp. Preserve
    // the painted midtones and the independent emissive/impact overlays.
    vec3 high = max(radiance - .77, vec3(0.));
    outgoingLight = radiance - high * high / (.245 + high) + totalEmissiveRadiance;
  }`;

// Matte finishes retain their original colour and use the same noise
// sheet as the clouds. Local coordinates keep the grain on a moved prop.
const GRAIN = `
  #include <normal_fragment_begin>
  if (animeRealism) {
    vec2 p = vec2(vStock.x + .69 * vStock.z, vStock.y + .37 * vStock.z);
    vec4 grain = cloudShadowShape.x > .5 ? texture2D(cloudShadowMap, p * .74) - .5 : vec4(0.);
    vec2 yarn = p * 81.;
    vec2 fine = 1. - smoothstep(vec2(.18), vec2(.5), fwidth(yarn));
    float weave = dot(fine, cos(yarn * 6.283185)) * toonGrain;
    float wear = grain.r * .61 + grain.g * .39;
    float hem = 1. - smoothstep(.01,.22,vStock.y + wear * .09);
    diffuseColor.rgb *= 1. + .24 * wear + .17 * grain.b + .05 * weave;
    diffuseColor.rgb *= mix(vec3(1.),vec3(.59,.53,.47),hem);
    vec3 tilt = vec3(grain.b + .47 * weave, grain.a, grain.g - .23 * weave);
    normal = normalize(normal + (.086 + .095 * toonGrain) * (mat3(viewMatrix) * tilt));
  }`;

// A material of its own light (userData.toonFixedLight; a GLB material's
// extras): its colour as painted through the ramp at the lights' mean
// coordinate, whatever the lights' and the sky's colour and strength (the
// common body's skin; user 2026-12-11: the same colour under any ambient light).
const OUTGOING_FIXED = "vec3 outgoingLight = toonShade( toonAlbedo, toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0 ) + " +
  "reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;";
const OUTGOING_FIXED_FACE = OUTGOING_FIXED.replace("toonShade( toonAlbedo, toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0 )",
  "toonShadeFace( toonAlbedo, toonLightSum > 0.0 ? toonDarkSum / toonLightSum : 1.0, toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0 )");

// Optional milk-white skin and water-coloured hair on the same opaque mesh.
// The GLB supplies the warm inner layer. Only the skin highlight uses rest coordinates.
const SCATTER_LIGHT = `
  // Skin and hair occupy separate charts. Leave the clothes and hardware alone.
  if (max(vScatter.r,vScatter.g) > 0.) {
    float edge = 1. - saturate(dot(normal, geometryViewDir));
    float sky = smoothstep(.05, .81, toonKeyU);
    vec3 key = vec3(-.45,.77,.45);
    #if NUM_DIR_LIGHTS > 0
      key = directionalLights[0].direction;
    #endif
    // Warmth transmitted at a thin edge, cool bounce just inside the
    // silhouette. The existing light and shadow still set the fill.
    float thin = smoothstep(.16,.8,edge);
    float trans = thin * saturate(.44 - .56*dot(geometryViewDir,key));
    vec3 halfV = normalize(geometryViewDir + .68*key);
    float glint = saturate(dot(normal, halfV));
    if (vScatter.r > 0.) {
      // Only the face has cheek coordinates. Keep the brim's painted
      // shade without projecting its moving shadow across the skin.
      bool cheekChart = max(vScatter.z, vScatter.w) > -3.9;
      vec3 fill = mix(cheekChart ? vec3(.92,.83,.80) : vec3(.75,.77,.89), vec3(1.02,1.,.985),
        cheekChart ? smoothstep(-.72,.5,dot(normal,key)) : sky);
      vec3 skin = toonAlbedo * fill + thin*vec3(.077,.024,.037);
      skin += trans * vec3(.2,.08,.047);
      vec2 fleck = vec2(abs(vScatter.z), vScatter.w) - vec2(2.68,-.38) + vec2(abs(normal.x),normal.y)*.17;
      skin += vec3(.042,.054,.059)*smoothstep(.82,.998,glint)
        + vec3(.12,.18,.15)*(1. - smoothstep(.003,.019,dot(fleck,fleck)));
      outgoingLight = mix(outgoingLight, skin, vScatter.r);
    } else {
      vec3 lock = toonAlbedo * mix(vec3(.46,.62,.81),vec3(.98,1.,1.02),sky);
      lock += vec3(.05,.12,.16) * thin + vec3(.28,.26,.13) * trans;
      // A broad sky reflection and a broken ribbon of light. Keep the dark
      // markings in the pigment legible as they pass through the ribbon.
      float ribbon = 1. - smoothstep(.034,.11,abs(normal.y - halfV.y + .12*normal.x));
      float shine = .105*smoothstep(.8,.995,glint) + .30*ribbon*smoothstep(.84,.97,glint)
        + .33*smoothstep(.96,.99,glint);
      lock = mix(lock,vec3(1.07,1.12,1.16),shine*smoothstep(.23,.73,toonAlbedo.g));
      outgoingLight = mix(outgoingLight, lock, vScatter.g);
    }
  }
`;

// A face (userData.toonFace; a GLB material's extras): not lit from the shape
// of its surface (ZZZ vertex_face + shadow_area_face; research/toon-shaders
// README s4; first on the face test page, hand-view facelight.js, user
// 2026-12-09). Its normals are the model's own smooth head (an ellipsoid's,
// baked into the mesh: tools/common-body/build.py), light and normal are
// flattened to the horizontal plane (world up: the head upright), and the
// ramp is cut to two tones, so the eye dent, the cheek and the chin draw no
// shading of their own.
// The step itself and the shade the face takes from the world (a roof, a tree,
// a wall; never its own helmet, hair, arms or gun) are face-light.js's: one
// value for the whole face, worked out per vertex at the head's centre
// (userData.toonFaceAt, rest pose: faceCentre(geometry)). Its colour runs
// from lit to shade with that value (toonShadeFace), so nobody's face jumps
// at a shade's edge.
// toonFace "vertex": one mesh holds the face and the rest (the elf soldiers).
// Its vertex attribute _toonface (glTF _TOONFACE, 1 on the face) picks the rule
// in the one material, so the face costs no draw call; only a material with
// this flag gets the choice in its shader.
const facePars = (vertex) => {
  const swaps = [
    ["void RE_Direct_Toon(", `varying float vFaceOpen;
${vertex ? "varying float vToonFace;\n" : ""}${FACE_LIT}
// The face under the open sky (u) and in the world's shade (dark), mixed by
// how open it stands. Off the face, and for a light without a shadow, both
// are the same.
bool toonSun = false;
float toonFaceOpen = 1.0, toonDarkSum = 0.0;
vec3 toonShadeFace( const in vec3 albedo, const in float dark, const in float u ) {
  return mix( toonShade( albedo, dark ), toonShade( albedo, u ), toonFaceOpen );
}
void RE_Direct_Toon(`],
    [MESH_U, `// A light half-tone in side light. In full shade the whole face
  // takes the same ramp sample, including its cheek layers.
  float u = mix( ${vertex ? "0.62" : "0.48"}, 0.66, faceLit( geometryNormal, directLight.direction, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) );
  float dark = toonSun ? ${(1 - RECEIVE).toFixed(3)} : u;${vertex ? `
  if ( vToonFace < 0.5 ) u = dark = ( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 ) * mix( 1.0, niloShadow, ${RECEIVE.toFixed(3)} );` : ""}
  u = clamp( u - ( 1.0 - toonAo ) * ${AO_REACH.toFixed(3)}, 0.0, 1.0 );
  dark = clamp( dark - ( 1.0 - toonAo ) * ${AO_REACH.toFixed(3)}, 0.0, 1.0 );
  toonSun = false;`],
    ["toonToneSum += weight * u;", "toonToneSum += weight * u;\n  toonDarkSum += weight * dark;"],
    ["toonShade( material.diffuseColor, u )", "toonShadeFace( material.diffuseColor, dark, u )"],
    ["toonKeyU = toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0;", `float tone = toonLightSum > 0.0 ? toonToneSum / toonLightSum : 1.0, dark = toonLightSum > 0.0 ? toonDarkSum / toonLightSum : 1.0;
  toonKeyU = mix( dark, tone, toonFaceOpen );`],
    ["toonShade( material.diffuseColor, toonKeyU )", "toonShadeFace( material.diffuseColor, dark, tone )"],
  ];
  return swaps.reduce((text, [from, to]) => text.replace(from, to), PARS);
};
const FACE_PARS = facePars(false), VERTEX_FACE_PARS = facePars(true);

// The vertex stage of a face: its place (the head's centre through the same
// bones, instance and model as the vertex) and how open to the sun that is.
const FACE_VERTEX_PARS = `#include <shadowmap_pars_vertex>
uniform vec3 toonFaceAt;
varying float vFaceOpen;
${FACE_OPEN_LIVE}`;
const faceVertex = (vertex) => `#include <skinning_vertex>
  vFaceOpen = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  ${vertex ? "if ( _toonface > 0.5 )" : ""} {
    vec4 faceAt = vec4( toonFaceAt, 1.0 );
    #ifdef USE_SKINNING
      faceAt = skinMatrix * faceAt;
    #endif
    #ifdef USE_BATCHING
      faceAt = batchingMatrix * faceAt;
    #endif
    #ifdef USE_INSTANCING
      faceAt = instanceMatrix * faceAt;
    #endif
    vFaceOpen = faceOpen( ( modelMatrix * faceAt ).xyz, ${TO_SUN} );
  }
  #endif`;

// Ground layers (terrain, roads laid on it: userData.celGround) keep the
// NiloToon step: they take the shadow map whole and go to their indirect
// light in shade, as the grass on them (its own shader, not cel) does.
const GROUND_PARS = `varying vec3 vViewPosition;
struct ToonMaterial { vec3 diffuseColor; };
float niloShadow = 1.0;
#ifdef FIELD_RELIEF
float fieldLeafLight = 0.;
#endif
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  ${SUN}
  #ifdef FIELD_RELIEF
    // Wrap some sunlight around the terminator without flattening a
    // whole hillside. Only the outdoor ground opts into this response.
    float facing = dot( geometryNormal, directLight.direction );
    float lit = (0.19 + 0.48 * smoothstep( -0.52, 0.55, facing )
      + 0.32 * smoothstep( 0.27, 0.40, facing ) + 0.17 * smoothstep( 0.71, 0.88, facing )) * niloShadow;
  #else
    float lit = smoothstep( -0.55, -0.45, dot( geometryNormal, directLight.direction ) ) * niloShadow;
  #endif
  niloShadow = 1.0;
  reflectedLight.directDiffuse += directLight.color * lit * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  ${SKY}
  vec3 bounce = material.diffuseColor;
  #ifdef FIELD_RELIEF
    // Sky fill cools the sand and foliage in shadow. Sunlit markings keep
    // their local colour in the direct term.
    bounce = mix(bounce, vec3(luminance(bounce)), .18);
  #endif
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( bounce );
}
#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon`;
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  "directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]",
  "niloShadow = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]");
// A face reads the sun's shadow as one value (vFaceOpen), not per pixel.
const SUN_SHADOW = /niloShadow = \( directLight\.visible && receiveShadow \) \? (getShadow\(.*\)) : 1\.0;/;
const faceLights = (vertex) => LIGHTS_BEGIN.replace(SUN_SHADOW, (line, read) => `toonSun = directLight.visible && receiveShadow;
    toonFaceOpen = toonSun${vertex ? " && vToonFace > 0.5" : ""} ? mix( 1.0, vFaceOpen, directionalLightShadow.shadowIntensity ) : 1.0;${vertex ? `
    if ( toonSun && vToonFace < 0.5 ) niloShadow = ${read};` : ""}`);
const FACE_LIGHTS = faceLights(false), VERTEX_FACE_LIGHTS = faceLights(true);
// The sun's shadow line, which the cloud shadow multiplies (cloud-shadow.js).
const SUN_SHADOW_LINE = LIGHTS_BEGIN.match(SUN_SHADOW)[0];
// Share the first directional shadow with the terrain, cover and bark
// before RE_Direct resets niloShadow for the next light. shadeWithClouds
// inserts its attenuation immediately after SUN_SHADOW_LINE.
const SURFACE_LIGHTS = "float toonSunVisibility = 1.0;\n" + LIGHTS_BEGIN.replace(SUN_SHADOW_LINE,
  `${SUN_SHADOW_LINE}
    #if UNROLLED_LOOP_INDEX == 0
      toonSunVisibility = niloShadow;
    #endif`);

// Shades a MeshToonMaterial so, after its own shader hook. `source`: the PBR
// material it was made from, whose metalness and roughness (and their maps)
// drive the metal (toon-metal.js). `material.userData.toonRamp` names its
// ramp row (toon-ramp.js; default "surface"); `userData.toonFixedLight`
// keeps its colour off the lights' (OUTGOING_FIXED); `userData.toonFace`
// lights it as a face, "vertex" only where the mesh's _toonface is 1;
// `userData.toonFaceAt` (Vector3) is that face's centre in the rest pose.
export function niloToon(material, source = null) {
  const instanceCompatible = supportsInstanceShader(material);
  const prior = material.onBeforeCompile, priorKey = material.customProgramCacheKey.bind(material),
    ground = Boolean(material.userData?.celGround), metal = ground ? null : toonMetal(source, material),
    row = toonRampRow(material.userData?.toonRamp), fixed = !ground && Boolean(material.userData?.toonFixedLight),
    face = ground ? "" : material.userData?.toonFace === "vertex" ? "vface" : material.userData?.toonFace ? "face" : "",
    faceAt = face ? material.userData.toonFaceAt ?? new THREE.Vector3() : null;
  const shaded = !face && !fixed && row !== toonRampRow("skin");
  const scatter = fixed && !face && material.userData.toonScatter;
  const foliage = Boolean(material.userData?.toonFoliage);
  const grain = shaded && !ground && material.userData?.toonGrain;
  const style = shaded ? REALISM_STYLE + "#define TOON_REALISM\n" +
    "uniform int flashCount; uniform vec4 flashSphere[2]; uniform vec3 flashColour[2];\n" +
    (ground ? "#define TOON_GROUND\n" : "") + (foliage ? "#define TOON_FOLIAGE\n" : "") : "";
  if (face && !material.userData.toonFaceAt && globalThis.__REEDLINE_DEV_API__) console.warn("toonFace without toonFaceAt: its shade is read at the mesh's origin");
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    let fragment = shader.fragmentShader
      .replace("#include <lights_toon_pars_fragment>", ground ? GROUND_PARS : face === "vface" ? VERTEX_FACE_PARS : face ? FACE_PARS : PARS)
      .replace("#include <lights_fragment_begin>", face === "vface" ? VERTEX_FACE_LIGHTS : face ? FACE_LIGHTS : SURFACE_LIGHTS)
      .replace("vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        fixed ? face ? OUTGOING_FIXED_FACE : OUTGOING_FIXED : shaded ? SURFACE_LIGHT : OUTGOING);
    if (!ground) {
      shader.uniforms.toonRamp = { value: toonRamp };
      shader.uniforms.toonRampRow = { value: row };
      if (metal) metalUniforms(metal, shader.uniforms);
      if (metal?.packed) fragment = fragment.replace("#include <normal_fragment_maps>", PACKED_NORMAL);
      fragment = (metal?.defines || "") + fragment
        .replace("#include <lights_toon_fragment>", SURFACE)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${METAL_ENVIRONMENT}`)
        // Painted AO already lowered the ramp (direct, and indirect through
        // the lights' mean): three's own AO step would apply it twice.
        .replace("#include <aomap_fragment>", "");
    }
    if (scatter) {
      const varying = "varying vec4 vScatter;\n";
      shader.vertexShader = varying + "attribute vec4 _scatter;\n" +
        shader.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vScatter = vec4(_scatter.rg, (_scatter.ba - .5) * 8.);");
      fragment = varying + fragment.replace(OUTGOING_FIXED, OUTGOING_FIXED + SCATTER_LIGHT);
    }
    if (grain) {
      const varying = "varying vec3 vStock;\n";
      shader.uniforms.toonGrain = { value: grain };
      shader.vertexShader = varying + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvStock = position;");
      fragment = varying + "uniform float toonGrain;\n" + fragment.replace("#include <normal_fragment_begin>", GRAIN);
    }
    if (shaded) Object.assign(shader.uniforms, flashLights, { animeRealism });
    shader.fragmentShader = style + fragment;
    if (!face) shadeWithClouds(shader, SUN_SHADOW_LINE);
    shader.fragmentShader = fadeSunLight(shader.fragmentShader);
    if (!face) return;
    Object.assign(shader.uniforms, faceOpenUniforms, { toonFaceAt: { value: faceAt } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <shadowmap_pars_vertex>", FACE_VERTEX_PARS)
      .replace("#include <skinning_vertex>", faceVertex(face === "vface"));
    if (face === "vface") shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _toonface;\nvarying float vToonFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vToonFace = _toonface;");
  };
  const key = `${priorKey()}-toon-v4${ground ? "-ground" : ""}${fixed ? "-fixed" : ""}${face && `-${face}`}${metal ? `-${metal.key}` : ""}` +
    (scatter ? "-scatter" : foliage ? "-foliage" : grain ? "-grain" : shaded ? "-surface" : "");
  // Values the hook bakes in that the program key leaves out (uniforms): what
  // groups materials by look (static-batch.js, skinned-merge.js) keys on it.
  material.userData.lookKey = ground ? "ground" : `${row}|${metal?.look ?? ""}${fixed ? "|fixed" : ""}${face && `|${face}|${faceAt.toArray().map((n) => n.toFixed(3))}`}`;
  if (grain) material.userData.lookKey += "|grain" + grain;
  if (scatter) material.userData.lookKey += "|scatter";
  material.customProgramCacheKey = () => key;
  if (instanceCompatible) allowInstanceShader(material);
  return material;
}
