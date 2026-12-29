import { toonMatcap, MATCAP } from "./toon-matcap.js";

// Metal on the shared toon shader (nilo-toon.js), after Wuthering Waves'
// matcap metals and the ZZZ / Endfield energy split (research:
// REEDLINE-작업파일/research/toon-shaders):
// - only where the source PBR material says metal (metalness, times the B of
//   its glTF metal-roughness map), or an explicit packed surface. The latter
//   also carries a coat reflection for dielectric surfaces. No skin or hair.
// - diffuse keeps 1 - 0.96 * metal of the albedo, the specular colour runs
//   from 0.04 to the albedo (gold reflects gold, steel white), so metals no
//   longer go black;
// - a two-step cel highlight (metal colour, white core) from a light fixed
//   up-left of the camera, smaller and brighter the smoother the surface
//   (roughness x map G); black metal keeps black with a white highlight;
// - the surroundings come from a view-space matcap atlas (left: chrome,
//   right: gold; warm metals take the gold one's light and shade), dimmed
//   with the light the surface gets and in shade, blurred by roughness
//   (toon-matcap.js draws it at load).
// The toon program has UVs only for the maps it keeps: a metal map is read
// through the colour map's or the normal map's set when it shares one.
function mapUv(target, map) {
  if (!map) return null;
  if (target.map && map.channel === target.map.channel) return "vMapUv";
  if (target.normalMap && map.channel === target.normalMap.channel) return "vNormalMapUv";
  return null;
}

// The metal of a PBR source as the toon copy `target` can read it, or null.
// The cel highlight needs a normal or roughness map: under our narrow,
// distant camera a flat face without one lit all at once (the harbour's
// steel tops); such metal keeps its matcap reflection only.
export function toonMetal(source, target) {
  const packed = Boolean(source?.userData?.packedSurface && target.normalMap);
  if (!source?.isMeshStandardMaterial || (!packed && !(source.metalness > 0))) return null;
  if (packed) {
    const inlay = source.userData.toonInlay;
    const glaze = Boolean(source.userData.glazedInDark || inlay), key = glaze ? "packed-glaze" : "packed";
    return { packed, key, glaze, inlay, look: [key, target.normalMap.uuid, ...(inlay ?? [])].join(","),
      defines: "#define TOON_METAL\n#define TOON_SHINE\n#define TOON_PACKED\n" +
        (glaze ? "#define TOON_GLAZE\n" : "") };
  }
  const metalUv = mapUv(target, source.metalnessMap), roughUv = mapUv(target, source.roughnessMap),
    shine = Boolean(source.normalMap || source.roughnessMap);
  const metal = {
    metalness: source.metalness, roughness: source.roughness ?? 1,
    polish: metalUv && roughUv ? source.userData.toonPolish : null,
    metalnessMap: metalUv ? source.metalnessMap : null, roughnessMap: roughUv ? source.roughnessMap : null,
    // In the shader text: MeshToonMaterial.copy() resets defines, so a clone
    // (hit flash, room visibility) would lose them.
    defines: "#define TOON_METAL\n" + (shine ? "#define TOON_SHINE\n" : "") +
      (metalUv ? `#define TOON_METALMAP ${metalUv}\n` : "") + (roughUv ? `#define TOON_ROUGHMAP ${roughUv}\n` : ""),
    key: `m${shine ? "s" : ""}${metalUv || ""}${roughUv || ""}`,
  };
  // The values the program key leaves out (uniforms), for whatever groups
  // materials by look (static-batch.js): two metals never share a draw.
  metal.look = [metal.key, metal.metalness, metal.roughness, metal.metalnessMap?.uuid,
    metal.roughnessMap?.uuid, ...(metal.polish ?? [])].join(",");
  return metal;
}
export function metalUniforms(metal, uniforms) {
  if (metal.packed) {
    if (metal.glaze) uniforms.toonInlay = { value: metal.inlay ?? [0, 0, 0] };
    return;
  }
  uniforms.toonMatcap = { value: toonMatcap };
  uniforms.toonMetalness = { value: metal.metalness };
  uniforms.toonRoughness = { value: metal.roughness };
  uniforms.toonMetalMap = { value: metal.metalnessMap };
  uniforms.toonRoughMap = { value: metal.roughnessMap };
  if (metal.metalnessMap && metal.roughnessMap) uniforms.toonPolish = { value: metal.polish ?? NO_POLISH };
}
const NO_POLISH = [0, 0, 0, 0];

export const METAL_PARS = `#ifdef TOON_METAL
#ifndef TOON_PACKED
uniform sampler2D toonMatcap;
uniform float toonMetalness, toonRoughness;
uniform sampler2D toonMetalMap, toonRoughMap;
#if defined(TOON_REALISM) && defined(TOON_METALMAP) && defined(TOON_ROUGHMAP)
uniform vec4 toonPolish;
#endif
#elif defined(TOON_GLAZE)
uniform vec3 toonInlay; // backing metal, pale trim metal, glass tint threshold
#endif
#endif`;
// Single linear RGBA sample. XY tangent normal, B roughness, A metalness.
// Reuse three's tangent frame, UV channel and map transform. The two
// surface channels survive the normal step without a second texture read.
export const PACKED_NORMAL = `vec4 coat = texture2D( normalMap, vNormalMapUv );
  vec2 slope = (coat.rg * 2.0 - 1.0) * normalScale;
  toonR = coat.b;
  toonM = coat.a;
  #if defined(TOON_GLAZE) && defined(USE_MAP)
    vec3 pigment = sampledDiffuseColor.rgb;
    if (toonInlay.x > 0.) {
      // The brush origin marks a join. Preserve the original colours and
      // use the same broad material regions even when the print mips out.
      vec2 at = fract(vNormalMapUv * vec2(4., 2.)) - .5;
      vec2 raised = smoothstep(vec2(-.045), vec2(.045), at);
      float lightness = toonLuma(pigment);
      float bright = smoothstep(.30, .65, lightness);
      float warm = smoothstep(.05, .18, pigment.r - max(pigment.g, pigment.b));
      float brass = warm * smoothstep(.045, .14, pigment.g - pigment.b);
      float recessed = 1. - smoothstep(.028, .094, lightness);
      float pad = (1. - raised.x) * (1. - raised.y);
      float matte = max(.78 * recessed, pad * mix(.57, 1., max(recessed, warm)));
      float steel = mix(toonInlay.x, toonM * .90, raised.x);
      toonM = mix(mix(steel, toonInlay.y, bright) * (1. - matte), .68, brass);
      toonR += (1. - raised.x) * (.62 - toonInlay.x) * .38;
      toonR = mix(mix(toonR, .84, matte), .29, brass);
      slope *= 1. - .48 * max(bright, brass);
    } else if (toonInlay.z > 0.) {
      // A curved shell can include its frame. Use the blue-green tint
      // only inside a glass tile so paint and lamps cannot turn to glass.
      float pane = 1. - smoothstep(.15, .24, toonR + toonM);
      float tint = (pigment.g - pigment.r) / max(.17, pigment.b);
      float clear = pane * smoothstep(toonInlay.z - .025, toonInlay.z + .025, tint);
      float lamp = smoothstep(.13, .38, pigment.g - pigment.r) * smoothstep(.46, .60, toonM);
      float paint = (1. - smoothstep(.09, .20, toonM)) * (1. - clear);
      float pale = paint * smoothstep(.24, .55, toonLuma(pigment));
      toonM = (toonM + .085 * pale) * (1. - lamp);
      toonR = mix(toonR, .60, pane - clear) + .038 * clear + .15 * pale;
      toonR = mix(toonR, .66, lamp);
    } else {
      // Cool dark inserts are glass. Neutral black seals stay rough.
      float inset = 1.0 - smoothstep(0.11, 0.17, toonLuma(pigment));
      float glazed = smoothstep(0.005, 0.018, pigment.b - pigment.r);
      slope *= 1. - inset * glazed;
      toonR = mix(toonR, mix(0.78, 0.14, glazed), inset);
      toonM *= 1. - inset;
    }
  #endif
  normal = normalize( tbn * vec3( slope, sqrt( max( 0.0, 1.0 - dot( slope, slope ) ) ) ) );`;
// After the albedo is known: metal, roughness and the specular colour; the
// diffuse keeps its dielectric share.
export const METAL_SURFACE = `#ifdef TOON_METAL
  #ifndef TOON_PACKED
  toonM = toonMetalness;
  #ifdef TOON_METALMAP
    toonM *= texture2D( toonMetalMap, TOON_METALMAP ).b;
  #endif
  toonR = toonRoughness;
  #ifdef TOON_ROUGHMAP
    toonR *= texture2D( toonRoughMap, TOON_ROUGHMAP ).g;
  #endif
  #if defined(TOON_REALISM) && defined(TOON_METALMAP) && defined(TOON_ROUGHMAP)
    if (animeRealism && toonPolish.x > 0.) {
      // Read the filtered metal/roughness pair, not the cell index:
      // simplified triangles and distant mips can span several swatches.
      float hardware = smoothstep(.385, .42, toonM) * (1. - smoothstep(.49, .54, toonR));
      float lens = 1. - smoothstep(.18, .23, toonR);
      vec2 response = mix(vec2(toonR, toonM), toonPolish.xy, hardware);
      response = mix(response, toonPolish.zw, lens);
      toonR = response.x;
      toonM = response.y;
    }
  #endif
  #endif
  toonR = clamp( toonR, 0.08, 1.0 );
  toonF0 = mix( vec3( 0.04 ), toonAlbedo, toonM );
  // Highlights on black metal (gun grips) still show: the highlight colour
  // has a floor, the reflection does not (black stays black).
  toonEnvF0 = max( toonF0, vec3( 0.35 ) );
  material.diffuseColor *= 1.0 - 0.96 * toonM;
#endif`;
export const SURFACE_REFLECTION = `
    // Replace the camera-fixed glint with the reflected sun and a broad
    // horizon. Use the same packed sample as the normal and the cel coat.
    vec3 ray = reflect(-geometryViewDir, normal);
    vec3 worldRay = ray * mat3(viewMatrix);
    float height = worldRay.y;
    float rough = toonR * toonR;
    float blur = .04 + .43 * rough;
    float sky = smoothstep(-blur, blur, height);
    float edge = 1. - saturate(dot(normal,geometryViewDir));
    float fresnel = edge * edge * edge;
    vec3 f = mix(toonF0, vec3(1. - .49 * toonR), fresnel);
    vec3 ambient = irradiance * RECIPROCAL_PI;
    // Large warm ground and cool sky shapes separated by a thin, bright
    // horizon. The width follows roughness, broad on a painted cylinder,
    // short on a machined edge. Remain stable at glancing angles.
    float ridge = height + .14 * worldRay.x - .21 * worldRay.z;
    float band = 1. - smoothstep(.027, .085 + blur, abs(ridge - .22));
    vec3 ground = vec3(.45,.364,.274);
    vec3 dome = vec3(.93,1.08,1.23) * (1.59 - .63 * abs(height));
    vec3 env = ambient * mix(ground, dome, sky);
    env += ambient * band * (.49 + .76 * toonM) * (1. - rough);
    float pane = 1. - smoothstep(.15, .23, toonR + toonM);
    vec3 glass = mix(vec3(.027,.055,.062),vec3(.145,.251,.356),sky);
    glass *= (.88 - .57 * max(height,0.) + .62*fresnel);
    #if defined(TOON_PACKED) && NUM_DIR_LIGHTS > 0
      // Project the sky's moving cloud bank from the surface. Only clear
      // coats need this extra lookup. The shadow texture is already bound.
      float clearcoat = 1. - smoothstep(.33,.52,toonR);
      if (cloudShadowShape.x > .5 && height > .04 && clearcoat > 0.) {
        vec3 sun = directionalLights[0].direction * mat3(viewMatrix);
        float y = cameraPosition.y - dot(vViewPosition,viewMatrix[1].xyz);
        float d = (cloudSkyLayer.x-y) / cloudRise(height);
        vec2 at = vCloudShadowXZ + worldRay.xz * d;
        if (cloudSkyLayer.w > 0.) at -= sun.xz*cloudSkyLayer.x / max(sun.y,.18);
        float air = 1. - smoothstep(.15*cloudSkyLayer.z,cloudSkyLayer.z,d);
        float cloud = cloudDensity(at) - cloudShadowShape.z;
        float softness = .036 + .42 * rough;
        float reflection = smoothstep(-softness,softness,cloud) * air * clearcoat
                         * smoothstep(.04,.17,height);
        glass += vec3(.21,.218,.225) * reflection;
        env += ambient * reflection * (1.25 + .34 * toonM);
      }
    #endif
    vec3 polish = f + (.081 * toonM + .023) * (1. - rough);
    reflectedLight.indirectSpecular += polish * env * (1. - .39 * rough) + pane * glass;
    #if NUM_DIR_LIGHTS > 0
      // Widen the reflected solar disk on rough paint. Bound the peak so
      // large, flat vehicle panels never flash white in a single frame.
      float cosine = saturate(dot(ray,directionalLights[0].direction));
      float width = .016 + .35 * rough * rough;
      float lobe = width / (width + 1. - cosine);
      float energy = smoothstep(.37,.68,toonKeyU) * (1. - .89 * rough);
      reflectedLight.directSpecular += directionalLights[0].color * RECIPROCAL_PI *
          (f + .14) * (lobe * lobe * energy);
    #endif`;
// After the lights: the matcap and the cel highlight, as bright as the light
// the surface gets. The highlight's light is fixed up and left of the camera:
// the sun sits beyond the view, so its highlight fell on faces the camera
// never sees.
export const METAL_ENVIRONMENT = `#ifdef TOON_METAL
  #ifdef TOON_REALISM
  if (animeRealism) {
${SURFACE_REFLECTION}
  } else
  #endif
  {
    vec3 viewDir = geometryViewDir; // toward the camera (orthographic too)
    #ifndef TOON_PACKED
    vec3 mx = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) ), my = cross( viewDir, mx );
    vec2 muv = clamp( vec2( dot( mx, normal ), dot( my, normal ) ) * 0.495 + 0.5, 0.004, 0.996 );
    vec3 silver = texture2D( toonMatcap, vec2( muv.x * 0.5, muv.y ) ).rgb;
    vec3 gold = texture2D( toonMatcap, vec2( 0.5 + muv.x * 0.5, muv.y ) ).rgb;
    float blur = toonR * 0.7;
    silver = mix( silver, ${MATCAP.chromeMean}, blur );
    gold = mix( gold, ${MATCAP.goldMean}, blur );
    float warm = smoothstep( 0.08, 0.3, ( toonF0.r - toonF0.b ) / max( toonF0.r, 1e-3 ) );
    // Gold: the gold matcap's light and shade, contrast raised (ochre shade,
    // pale highlight), mostly its own hue over the painted gold; capped
    // so the highlight stays gold, not white.
    float goldShape = min( pow( toonLuma( gold ) / ${MATCAP.goldLuma}, 2.2 ), 1.7 );
    vec3 goldEnv = mix( toonF0, gold * ( toonLuma( toonF0 ) / ${MATCAP.goldLuma} ), 0.7 ) * goldShape * 0.85;
    // Chrome scaled so its mean reflects 0.43 of the specular colour.
    vec3 env = mix( silver * toonF0 * ( 0.43 / ${MATCAP.chromeLuma} ) * mix( 1.0, 0.58, toonR ), goldEnv, warm );
    // Fresnel rim: edges catch the sky, so flat or dark metal still reads.
    env += toonF0 * pow( 1.0 - clamp( dot( normal, viewDir ), 0.0, 1.0 ), 3.0 ) * 0.35;
    #endif
    float level = min( ( toonLightSum + toonLuma( irradiance ) ) / 6.5, 1.3 );
    // In shade the reflection darkens warm (ochre gold, not grey).
    float lit = smoothstep( 0.2, 0.5, toonKeyU );
    #ifndef TOON_PACKED
      env = mix( max( mix( vec3( toonLuma( env ) ), env, 1.3 ), vec3( 0.0 ) ) * vec3( 0.78, 0.64, 0.5 ), env, lit );
    #endif
    vec3 shine = vec3( 0.0 );
    #ifdef TOON_SHINE
    // Cel highlight: two hard steps (metal colour, white core) from the fixed
    // light, smaller and brighter the smoother the metal; normal maps bend it.
    float nh = dot( normal, normalize( vec3( - 0.35, 0.55, 0.75 ) + viewDir ) );
    float size = 0.045 + 0.15 * toonR * toonR;
    float outer = smoothstep( 1.0 - size, 1.0 - size * 0.7, nh ) * ( 1.0 - toonR );
    float core = smoothstep( 1.0 - size * 0.45, 1.0 - size * 0.25, nh ) * ( 1.0 - toonR ) * ( 1.0 - toonR );
    shine = mix( mix( toonEnvF0, vec3( 1.0 ), 0.5 ), vec3( 1.0 ), core ) * max( outer * 0.55, core ) * ( 1.0 - 0.6 * toonR );
    #endif
    #ifdef TOON_PACKED
    // A world-space horizon, with a strip of bright sky reflected in the
    // windows. Broaden it on rough paint. Same surface sample and light
    // as the hull, including when the sun disappears behind a cloud.
    float rim = 1.0 - saturate( dot( normal, viewDir ) );
    float polish = 1.0 - toonR;
    vec3 reflected = reflect( -viewDir, normal ) * mat3( viewMatrix );
    float up = reflected.y;
    vec3 tint = vec3(1.);
    #ifdef USE_FOG
      tint = mix(tint, fogColor, .85);
    #endif
    float blur = .025 + .43*toonR*toonR;
    float band = smoothstep(-blur, blur, up);
    vec3 sky = tint * mix(.08, .82, band) * (1. - .55 * up);
    // A polished patch on steel still reflects steel.
    float pane = 1. - smoothstep(.15, .22, toonR + toonM);
    float skim = rim * rim;
    float streak = abs(up - .41 + .31*reflected.x - .17*reflected.z);
    float glint = 1. - smoothstep(.025, .058 + blur, streak);
    // ELF 22, blue observation glass (#9adbfe), in linear light.
    // Coloured lenses keep their filter under the white glint.
    vec3 glass = mix(vec3(.323, .708, .991), toonAlbedo, saturate((toonAlbedo.r - .09)*3.));
    glass *= .07 + .26*band + .3*skim;
    vec3 coatLight = mix(sky * (.105 + .54*skim), glass, pane);
    coatLight += tint * glint * (.085 + .30*pane);
    vec3 steel = (toonF0 + .08 + .3*skim) * (sky + .26 + .44*glint);
    vec3 env = mix(coatLight * polish, steel, toonM);
    reflectedLight.indirectSpecular += (env * polish +
      shine * mix(.28, .91, toonM) + tint * skim * .16 * polish) * level * mix(.75, 1., lit);
    #else
    reflectedLight.indirectSpecular += ( env + shine * mix( 0.5, 1.0, lit ) * 2.0 ) * ( level * toonM );
    #endif
  }
#endif`;
