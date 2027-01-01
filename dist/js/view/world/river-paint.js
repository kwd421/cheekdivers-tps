import { glslValue, SHADER_BASICS } from "../../engine/render/shader-basics.js";
import { STREAM, CONTACT_CAPACITY, WAKE_CAPACITY } from "../../content/look/paint.js";

// The slope at the waterline and the bank silhouettes are in world metres.
// The only animated coordinates are the current, capillary ripples and sky.
export function riverPaint(reflectedLight = "") {
  return /* glsl */ `
${SHADER_BASICS}
uniform sampler2D riverBrush;
uniform vec3 riverBed;
uniform float riverPhase;
uniform vec4 riverWakes[${WAKE_CAPACITY}];
uniform int riverWakeCount;
uniform vec4 riverContact[${CONTACT_CAPACITY}];
uniform int riverContactCount;

#ifdef RIVER_LAYER
bool riverSharp = false;
#endif

// Look up the sky with the bent sight line. A nearer object shifts less:
// a point 9 m past the water moves by 9 / (9 + eye distance) of the bend.
// Smooth the filtered cloud edge again without changing its aerial fade.
uniform sampler2D riverMirror, riverClouds;
uniform vec4 riverLens;
vec3 riverReflection(vec3 ray, float reach, vec3 sky) {
  vec3 bent = mat3(viewMatrix) * vec3(ray.x,-ray.y,ray.z);
  vec2 center = riverLens.zw - riverLens.xy * vViewPosition.xy / vViewPosition.z;
  vec2 offset = riverLens.zw - riverLens.xy * bent.xy / min(-.01,bent.z);
  vec4 clouds = textureLod(riverClouds,offset,0.);
  vec4 bank = textureLod(riverMirror,mix(center,offset,${glslValue(STREAM.parallax)} / (${glslValue(STREAM.parallax)} + reach)),0.);
  float coverage = smoothstep(.24,.76,clouds.a);
  vec3 light = sky + clouds.rgb * (coverage / max(.001,clouds.a));
  #ifdef RIVER_LAYER
    riverSharp = riverSharp || (clouds.a > .11 && clouds.a < .89 && bank.a < .99);
  #endif
  return light * (1. - bank.a) + bank.rgb;
}

// Broken, expanding double arcs with a thicker leading lip. The displacement
// dies with the foam. Increasing time never drags a plant along with a foot.
vec3 surfaceRings(vec2 p, float curl, float width) {
  vec3 wake = vec3(0.);
  // A small noisy meniscus stays by the body when the last wave has passed.
  for (int i = 0; i < ${CONTACT_CAPACITY}; ++i) {
    if (i >= riverContactCount) break;
    vec4 body = riverContact[i];
    vec2 a = p - body.xy;
    if (dot(a,a) > .64) continue;
    float pressure = smoothstep(.01,.18,body.z);
    float eddy = sin(12. * a.x + 5. * a.y + 6.2831853 * 37. * riverPhase);
    float skim = length(a) - .285 - .1 * pressure + .091 * curl + .022 * eddy;
    float line = 1. - smoothstep(.006,.045 + width,abs(skim));
    float bead = smoothstep(-.12,.29,curl + .35 * eddy);
    wake.x = max(wake.x, (.42 + .32 * body.w) * line * (.09 + .91 * bead));
    wake.y += pressure * cos(27. * skim) * (1. - smoothstep(.03,.19,abs(skim)));
    wake.z = max(wake.z, pressure * (1. - smoothstep(-.03,.213,skim)));
  }
  for (int j = 0; j < ${WAKE_CAPACITY}; j++) {
    if (j >= riverWakeCount) break;
    vec4 stepAt = riverWakes[j];
    vec2 delta = p - stepAt.xy;
    if (dot(delta,delta) > 3.61) continue;
    float d = length(delta);
    float t = stepAt.z;
    float r = (.123 + (1.64 - .55 * t) * t) * stepAt.w;
    float gap = d - r + (.059 + .126 * t) * curl;
    float fade = (1. - smoothstep(.06,1.,t)) * (.86 + .24 * stepAt.w);
    float crest = 1. - smoothstep(.011,.05 + width,abs(gap));
    float tail = 1. - smoothstep(.003,.024 + width,abs(gap + .119 + .069 * t));
    float tooth = sin(13. * delta.y + 4. * delta.x) + .8 * cos(17. * delta.x - 9. * delta.y);
    float broken = smoothstep(-.17,.12,curl + .22 * tooth - t * .22);
    float lip = crest * mix(1.,broken,smoothstep(.01,.26,t)) + .52 * tail * (1. - .86 * broken);
    float fleck = smoothstep(.22,.39,curl + .12 * tooth) * (1. - smoothstep(.006,.055,abs(gap - .081)));
    wake.x = max(wake.x,fade * (lip + fleck));
    wake.y += fade * sin(gap * 27.) * (1.-smoothstep(.01,.21,abs(gap)));
  }
  return wake;
}

// Sunlight catches a few wavelets at a time. The centre belongs to the
// water, the long edge faces the eye. Each pulse closes on the 120 s loop.
float sunStroke(vec2 p, vec2 forward, float size, float width, float gleam) {
  vec2 cell = p / size;
  vec3 seed = reedHash3(floor(cell));
  float pulse = sin(6.2831853 * (seed.z + floor(44. + seed.x * 46.) * riverPhase));
  if (pulse <= .46 - .52 * gleam) return 0.;
  float lit = smoothstep(.46 - .52 * gleam,1.,pulse);
  vec2 a = fract(cell) - .5 - .41 * (seed.xy - .5);
  vec2 q = vec2(dot(a,vec2(-forward.y,forward.x)),dot(a,forward));
  float end = (.089 + .121 * seed.y) * (.5 + .5 * lit);
  float x = abs(q.x) / end;
  float y = abs(q.y + .085 * q.x - .138 * abs(q.x + .048 * seed.z));
  float broad = (.015 + .022 * seed.x) * (1. - x*x);
  float nick = abs(q.y - .064 - .04 * q.x) + .17 * abs(q.x - .04);
  #ifdef RIVER_LAYER
    // Keep a texel around narrow strokes for the native-resolution draw.
    float guard = 1.18 * width / size;
    riverSharp = riverSharp || y - broad < guard || nick < .023 + guard;
    return 0.;
  #else
    float aa = max(.002,.61 * width / size);
    float stroke = 1. - smoothstep(-aa,aa,y - broad);
    float tip = 1. - smoothstep(.008,.023 + aa,nick);
    return lit * (stroke + seed.y * tip) * (1. - smoothstep(.031,.103,aa));
  #endif
}

// The main draw only refines some pixels. Derivatives inside that branch
// are undefined, so measure the footprint once before branching. Each rate
// is the approximate number of brush texels per world metre for that band.
vec4 sampleRiver(vec2 uv, float rate, float footprint) {
  return textureLod(riverBrush,uv,max(0.,log2(rate * footprint)));
}

float riverAcross(float vertical) {
  return 1. - smoothstep(.06,.74,abs(vertical));
}

const float riverFullDepth = ${glslValue(STREAM.fullDepth)};
float riverOpacity(float depth, float across) {
  return mix(mix(${glslValue(STREAM.shallowsAlpha)},${glslValue(STREAM.fullAlpha)},smoothstep(0.,riverFullDepth,depth)), ${glslValue(STREAM.fullAlpha)}, across * .69);
}
vec4 paintRiver(vec3 p, float depth, float grade, float stripShore, float footprint, float sun) {
  float reach = length(vViewPosition);
  vec3 sight = reedSafeNormalize(p - cameraPosition,vec3(0.,-1.,0.));
  vec2 at = p.xz;
  float distant = smoothstep(14.,62.,reach);
  float width = clamp(.42 * footprint,.001,.16);
  float shore = max(depth,0.) / grade;
  if (riverBed.y > .5) shore = stripShore;
  float bank = smoothstep(.0,1.7,shore);
  // Noise winds across the whole field. Keep the small travelling eddies
  // in the actual river's tangent frame, including the 84 m scroll wrap.
  vec2 channel = vRiverUv * uWidth;
  channel.y -= uRiverScroll;
  vec2 swell = sampleRiver(at * ${glslValue(STREAM.swell)} + vec2(-1.,1.) * riverPhase,4.,footprint).rg - .5;
  vec2 sweep = sampleRiver(channel / ${glslValue(STREAM.current)} + .023 * swell,10.,footprint).rg - .5;
  vec2 broad = sampleRiver(at * ${glslValue(STREAM.broad)} + .024 * swell + vec2(1.,-3.) * riverPhase,23.,footprint).rg - .5;
  vec2 cut = sampleRiver(vec2(.147 * at.y, .221 * at.x + .048 * at.y)
                      + vec2(-2.,-5.) * riverPhase + .041 * broad + .03 * swell,43.,footprint).rg - .5;
  vec2 shortWave = sampleRiver(at * ${glslValue(STREAM.shortWave)} + .061 * broad + .032 * cut + vec2(4.,-7.) * riverPhase,77.,footprint).rg - .5;
  float curl = cut.r + .59 * shortWave.r + .57 * cut.g;
  vec3 rings = surfaceRings(at, curl, width);
  float bow = broad.r + .54 * cut.r + .28 * sweep.r + .17 * shortWave.r;
  float noise = clamp(.71 * bow + .21 * curl, -.56,.56);
  float ripple = noise + .038 * smoothstep(.096,.19,noise);
  float amplitude = (.55 + .45 * bank) * (1. - .69 * distant);
  vec2 slope = vec2(.059 * (cut.r + sweep.g), .146 * ripple + .051 * broad.g) * amplitude;
  slope.y += .136 * rings.y;
  vec3 ray = vec3(sight.x,-sight.y,sight.z);
  ray.xz += slope.x * vec2(-sight.z,sight.x);
  ray.y = max(.008,ray.y + slope.y);
  ray = normalize(ray);

  float day = skySunset.x;
  float dusk = 4. * day * (1. - day);
  if (cloudShadowShape.x > .5) {
    float cloud = cloudDensity(at,footprint);
    sun *= 1. - cloudShadowShape.w * smoothstep(cloudShadowShape.z - cloudShadowSpread.y,
      cloudShadowShape.z + cloudShadowSpread.y, cloud);
  }
  vec3 sky = uSky;
  vec3 toward = vec3(.0,1.,.0);
  #ifdef USE_FOG
    if (fogSky.x > .5) {
      toward = fogSunDir;
      sky = reedlineSky(ray);
      #ifndef RIVER_MIRRORED
      if (riverLens.x == 0. && uRiverDetail) sky = skyClouds(sky, ray);
      #endif
    }
  #endif
  vec3 mirrored = riverLens.x == 0. ? sky : riverReflection(ray,reach,sky);
  float across = riverAcross(sight.y);
  float reflection = (.131 + .62 * across) * (.55 + .45 * bank);
  float ford = riverBed.z;
  float deep = max(.08, riverBed.x);
  float shoal = smoothstep(.08, .88,depth);
  float channelDeep = smoothstep(deep - .29,deep + .08,depth) * (1. - ford);
  float pool = smoothstep(.16, .58, .42 + swell.x + .63 * swell.y + .39 * broad.y);
  vec3 sea = mix(${glslValue(STREAM.deep)}, ${glslValue(STREAM.pool)},pool);
  vec3 green = mix(${glslValue(STREAM.shallow)},${glslValue(STREAM.shoal)},shoal);
  vec3 water = mix(green,sea,channelDeep);
  water = mix(water,water * ${glslValue(STREAM.duskGain)} + ${glslValue(STREAM.duskLift)},dusk);
  float facets = smoothstep(-.133,-.115,ripple) + smoothstep(.124,.144,ripple);
  water *= .942 + .075 * facets + .112 * swell.r;
  water *= mix(${glslValue(STREAM.night)}, ${glslValue(STREAM.shade)} + ${glslValue(STREAM.sun)} * sun, day);
  // Light patches on the stream bed live below the current. They break
  // across the shallows but vanish in the shade or the deep channel.
  if (uRiverDetail && channelDeep < 1.) {
    vec2 bed = at + .172 * depth * toward.xz;
    float caustic = sampleRiver(bed * .142 + .026 * broad + .016 * cut,27.,footprint).g;
    float lace = 1. - smoothstep(.009,.036 + .36 * width,abs(caustic - .37));
    float flicker = smoothstep(.0,.19,sweep.r + shortWave.x * .54);
    water += ${glslValue(STREAM.caustic)} * lace * flicker * sun * day * (1. - channelDeep);
  }
${reflectedLight}  vec3 color = mix(water,mirrored * ${glslValue(STREAM.mirror)},reflection);
  float alpha = riverOpacity(depth,across);

  // A few short, bright strokes on a broad quiet pool, strongest on the
  // line from the sun to the eye. Unresolved facets merge in the distance.
  float forward = max(0.,dot(ray,toward));
  float path = pow(forward, ${glslValue(STREAM.streakPower)});
  float fire = pow(forward, ${glslValue(STREAM.glintPower)});
  vec3 pearl = mix(${glslValue(STREAM.pearl)},${glslValue(STREAM.gold)},dusk);
  vec2 bearing = reedSafeNormalize(sight.xz,vec2(0.,1.));
  float brush = sunStroke(at + .081 * broad,bearing,${glslValue(STREAM.largeStroke)},width,path);
  if (uRiverDetail) brush += .81 * sunStroke(at.yx + .059 * cut,bearing.yx,${glslValue(STREAM.smallStroke)},width,path);
  float shimmer = smoothstep(-.09,.22,swell.x + .48 * broad.r + .32 * sweep.x);
  float streak = brush * (.24 + 1.44 * shimmer) * (1. - .79 * distant);
  float gleam = path * (.126 + 3.17 * brush) + fire * (.23 + .84 * shimmer);
  color += pearl * (streak + gleam) * (.14 + .86 * day) * sun;
  color *= 1. - .31 * rings.z;
  // Thin broken edges on the true wet side; fords can overlay a broader
  // stream, so a ribbon boundary in open water must never catch a white rim.
  float foam = 0.;
  // Both traces are gone in open water. The separate wake can reach
  // any part of the channel, including the fully submerged bed.
  if (bank < 1.) {
    float tide = sin(6.2831853 * (riverPhase * 53. + .19 * swell.r + .32 * broad.y));
    float swash = ${glslValue(STREAM.foamRadius)} + .072 * tide + .116 * broad.r + .064 * curl;
    float trace = abs(shore - swash);
    float line = 1. - smoothstep(.012,.052 + width,trace);
    float breakUp = smoothstep(-.125,.22, .87 * cut.r + .69 * broad.g + .37 * shortWave.r);
    float trace2 = abs(shore - swash - .152 - .074 * curl);
    float lace = 1. - smoothstep(.002,.025 + width,trace2);
    foam = line * (.15 + .79 * breakUp) + .43 * (1. - smoothstep(.01,.092,shore))
               + .55 * lace * breakUp * smoothstep(-.15,.24,sweep.x + shortWave.x);
  }
  float edge = clamp(max(foam,rings.x),0.,1.);
  #ifdef RIVER_LAYER
    riverSharp = riverSharp || edge > .001 || abs(rings.y) > .001;
  #endif
  vec3 foamColor = mix(${glslValue(STREAM.darkFoam)},${glslValue(STREAM.foam)} + .66 * pearl * sun,day);
  color = mix(color,foamColor,edge);
  alpha = mix(alpha,1.,edge);
  return vec4(color,alpha);
}
`;
}

export const RIVER_PAINT = riverPaint();
