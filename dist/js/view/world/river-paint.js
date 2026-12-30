import { SHADER_BASICS } from "../../engine/render/shader-basics.js";
import { CONTACT_CAPACITY, WAKE_CAPACITY } from "./river-wakes.js";

// The slope at the waterline and the bank silhouettes are in world metres.
// The only animated coordinates are the current, capillary ripples and sky.
export const RIVER_PAINT = /* glsl */ `
${SHADER_BASICS}
uniform sampler2D riverBrush, riverLand;
uniform vec2 riverGrid;
uniform vec3 riverBed;
uniform float riverPhase;
uniform vec4 riverWakes[${WAKE_CAPACITY}];
uniform int riverWakeCount;
uniform vec4 riverContact[${CONTACT_CAPACITY}];
uniform int riverContactCount;

// Intersect the upward reflection with a coarse, two-layer representation
// of the opposite bank. A feathered hit fades first between distant trees.
// The empty part of the profile lets a ray skip open water without stepping
// past the narrow trunks at its far edge.
vec3 oppositeBank(vec3 eye, vec3 ray, vec3 sky, float dusk, float day) {
  if (riverGrid.x <= 0. || ray.y > .81) return sky;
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
  return sky * (1. - (land + cover) * strength) + pigment * strength;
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
  float lit = smoothstep(.46 - .52 * gleam,1.,pulse);
  vec2 a = fract(cell) - .5 - .41 * (seed.xy - .5);
  vec2 q = vec2(dot(a,vec2(-forward.y,forward.x)),dot(a,forward));
  float end = (.089 + .121 * seed.y) * (.5 + .5 * lit);
  float x = abs(q.x) / end;
  float y = abs(q.y + .085 * q.x - .138 * abs(q.x + .048 * seed.z));
  float broad = (.015 + .022 * seed.x) * (1. - x*x);
  float aa = max(.002,.61 * width / size);
  float stroke = 1. - smoothstep(-aa,aa,y - broad);
  float nick = abs(q.y - .064 - .04 * q.x) + .17 * abs(q.x - .04);
  float tip = 1. - smoothstep(.008,.023 + aa,nick);
  return lit * (stroke + seed.y * tip) * (1. - smoothstep(.031,.103,aa));
}

vec4 paintRiver(vec3 p, float depth, float grade, float stripShore) {
  vec3 sight = reedSafeNormalize(p - cameraPosition,vec3(0.,-1.,0.));
  vec2 at = p.xz;
  float reach = length(vViewPosition);
  float distant = smoothstep(14.,62.,reach);
  float width = clamp(.42 * length(fwidth(at)),.001,.16);
  float shore = max(depth,0.) / grade;
  if (riverBed.y > .5) shore = stripShore;
  float bank = smoothstep(.0,1.7,shore);
  // Noise winds across the whole field. Keep the small travelling eddies
  // in the actual river's tangent frame, including the 84 m scroll wrap.
  vec2 channel = vRiverUv * uWidth;
  channel.y -= uRiverScroll;
  vec2 swell = texture2D(riverBrush,at * .021 + vec2(-1.,1.) * riverPhase).rg - .5;
  vec2 sweep = texture2D(riverBrush,channel / vec2(18.,21.) + .023 * swell).rg - .5;
  vec2 broad = texture2D(riverBrush,at * vec2(.055,.128) + .024 * swell + vec2(1.,-3.) * riverPhase).rg - .5;
  vec2 cut = texture2D(riverBrush,vec2(.147 * at.y, .221 * at.x + .048 * at.y)
                      + vec2(-2.,-5.) * riverPhase + .041 * broad + .03 * swell).rg - .5;
  vec2 shortWave = texture2D(riverBrush,at * vec2(.19,.42) + .061 * broad + .032 * cut + vec2(4.,-7.) * riverPhase).rg - .5;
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
  float sun = getShadowMask();
  if (cloudShadowShape.x > .5) {
    float cloud = cloudDensity(at);
    sun *= 1. - cloudShadowShape.w * smoothstep(cloudShadowShape.z - cloudShadowSpread.y,
      cloudShadowShape.z + cloudShadowSpread.y, cloud);
  }
  vec3 sky = uSky;
  vec3 toward = vec3(.0,1.,.0);
  #ifdef USE_FOG
    if (fogSky.x > .5) {
      toward = fogSunDir;
      sky = reedlineSky(ray);
      if (uRiverDetail) sky = skyClouds(sky, ray);
    }
  #endif
  vec3 mirrored = oppositeBank(p,ray,sky,dusk,day);
  float across = 1. - smoothstep(.06,.74,abs(sight.y));
  float reflection = (.131 + .62 * across) * (.55 + .45 * bank);
  float ford = riverBed.z;
  float deep = max(.08, riverBed.x);
  float shoal = smoothstep(.08, .88,depth);
  float channelDeep = smoothstep(deep - .29,deep + .08,depth) * (1. - ford);
  float pool = smoothstep(.16, .58, .42 + swell.x + .63 * swell.y + .39 * broad.y);
  vec3 sea = mix(vec3(.012,.192,.294), vec3(.007,.099,.251),pool);
  vec3 green = mix(vec3(.159,.616,.461),vec3(.017,.395,.393),shoal);
  vec3 water = mix(green,sea,channelDeep);
  water = mix(water,water * vec3(1.06,.48,.74) + vec3(.083,.014,.095),dusk);
  water *= mix(vec3(.041,.066,.142), vec3(.38,.56,.81) + vec3(.62,.44,.19) * sun, day);
  float facets = smoothstep(-.133,-.115,ripple) + smoothstep(.124,.144,ripple);
  water *= .942 + .075 * facets + .112 * swell.r;
  // Light patches on the stream bed live below the current. They break
  // across the shallows but vanish in the shade or the deep channel.
  if (uRiverDetail) {
    vec2 bed = at + .172 * depth * toward.xz;
    float caustic = texture2D(riverBrush,bed * .142 + .026 * broad + .016 * cut).g;
    float lace = 1. - smoothstep(.009,.036 + .36 * width,abs(caustic - .37));
    float flicker = smoothstep(.0,.19,sweep.r + shortWave.x * .54);
    water += vec3(.138,.159,.083) * lace * flicker * sun * day * (1. - channelDeep);
  }
  vec3 color = mix(water,mirrored * vec3(.75,.882,.982),reflection);
  float alpha = mix(.376,.98,smoothstep(0.,1.24,depth));
  alpha = mix(alpha, .98, across * .69);

  // A few short, bright strokes on a broad quiet pool, strongest on the
  // line from the sun to the eye. Unresolved facets merge in the distance.
  float forward = max(0.,dot(ray,toward));
  float path = pow(forward, 19.);
  float fire = pow(forward, 125.);
  vec3 pearl = mix(vec3(.87,1.,1.),vec3(1.,.624,.276),dusk);
  vec2 bearing = reedSafeNormalize(sight.xz,vec2(0.,1.));
  float brush = sunStroke(at + .081 * broad,bearing,1.64,width,path);
  if (uRiverDetail) brush += .81 * sunStroke(at.yx + .059 * cut,bearing.yx,.72,width,path);
  float shimmer = smoothstep(-.09,.22,swell.x + .48 * broad.r + .32 * sweep.x);
  float streak = brush * (.24 + 1.44 * shimmer) * (1. - .79 * distant);
  float gleam = path * (.126 + 3.17 * brush) + fire * (.23 + .84 * shimmer);
  color += pearl * (streak + gleam) * (.14 + .86 * day) * sun;
  color *= 1. - .31 * rings.z;
  // Thin broken edges on the true wet side; fords can overlay a broader
  // stream, so a ribbon boundary in open water must never catch a white rim.
  float tide = sin(6.2831853 * (riverPhase * 53. + .19 * swell.r + .32 * broad.y));
  float swash = .115 + .072 * tide + .116 * broad.r + .064 * curl;
  float trace = abs(shore - swash);
  float line = 1. - smoothstep(.012,.052 + width,trace);
  float breakUp = smoothstep(-.125,.22, .87 * cut.r + .69 * broad.g + .37 * shortWave.r);
  float trace2 = abs(shore - swash - .152 - .074 * curl);
  float lace = 1. - smoothstep(.002,.025 + width,trace2);
  float foam = line * (.15 + .79 * breakUp) + .43 * (1. - smoothstep(.01,.092,shore))
             + .55 * lace * breakUp * smoothstep(-.15,.24,sweep.x + shortWave.x);
  float edge = clamp(max(foam,rings.x),0.,1.);
  vec3 foamColor = mix(vec3(.022,.063,.148),vec3(.46,.728,.816) + .66 * pearl * sun,day);
  color = mix(color,foamColor,edge);
  alpha = mix(alpha,1.,edge);
  return vec4(color,alpha);
}
`;
