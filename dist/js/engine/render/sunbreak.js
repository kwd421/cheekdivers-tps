// sRGB swatches. The adapters decode them once. Shader math is linear RGB,
// in world metres, +Y up. The dome and river use the same sun and wind.
export const AFTER_RAIN = Object.freeze({
  zenith: "#083ea3", horizon: "#c0f0ff", sunset: "#ffb965", evening: "#60449c",
  tint: "#487ad0", night: "#101e48", mist: "#344978",
  zenithMix: 1, horizonMix: .95, eveningMix: .98, glow: [.08, .69, .64], haze: .27, rise: 1.07,
});

// The indoor palette, actors, effects and interface keep their own light.
export const WET_LIGHT = Object.freeze({
  midtones: "#21b5a8", shadows: "#417fff", highlights: "#ffdb94",
  mid: .12, shade: .295, light: .13, saturation: 1.13, contrast: .082,
});

// Low-cost colour shared by the dome, the river and small puddles.
// Pass a unit ray and a world-space light. The host supplies the clear
// horizon colour so low rays and the edge of the fog join smoothly.
const AIR = /* glsl */ `
vec3 clearAir(vec3 sky, float h, float day, float dusk, float toward, float glow) {
  vec3 azure = mix(vec3(.01,.349,.829),vec3(.003,.046,.263),smoothstep(.12,.79,h));
  vec3 evening = mix(vec3(.86,.169,.245),vec3(.037,.019,.189),smoothstep(.044,.53,h));
  evening += vec3(.42,.135,.025) * glow;
  vec3 clear = mix(sky, mix(azure, evening, dusk), smoothstep(.0,.23,h) * (day + dusk*(1.-day)));
  clear += vec3(1.,.86,.55) * (.23*glow + .63*pow(toward,81.)) * (day + .65*dusk) * smoothstep(.0,.19,h);
  return clear;
}`;

export const CLEARING = {
  // The mirror stores a delta from clear fog. It also carries the fan
  // and azure between the clouds, so coverage is one across the sky.
  resolve: "if (sunbreak) { cover = 1.; return afterRain(sky, dir); }\n  ",
  declarations: /* glsl */ `
uniform bool sunbreak;
${AIR}

// Project the gaps across the vertical plane through the sun. Using the
// angle around that axis keeps the fan fixed in the world during a turn.
float sunRays(vec3 dir, vec3 sun, float facing) {
  float r = max(.001, length(sun.xz));
  vec2 axis = sun.xz / r;
  float side = dot(dir.xz, vec2(-axis.y,axis.x));
  float down = sun.y * dot(dir.xz,axis) - dir.y * r;
  float a = side * inversesqrt(.003 + side*side + down*down);
  vec2 gaps = texture2D(cloudShadowMap, vec2(a*.62,.21) + cloudShadowSlide.zw).gr;
  float fan = smoothstep(.41,.69,gaps.x + .19 * gaps.y);
  float slit = smoothstep(.66,.8,gaps.y);
  return (.59 * fan + .7 * slit) * smoothstep(-.016,.17,down)
    * smoothstep(.48,.95,facing) * smoothstep(.0,.132,dir.y);
}

vec3 afterRain(vec3 sky, vec3 dir) {
  float day = skySunset.x;
  float dusk = 4. * day * (1. - day);
  float h = max(dir.y,0.);
  vec3 sun = cloudSkySun * inversesqrt(max(.00001,dot(cloudSkySun,cloudSkySun)));
  float toward = clamp(dot(dir,sun),0.,1.);
  float glow = pow(toward, 13.);
  vec3 clear = clearAir(sky, h, day, dusk, toward, glow);
  if (cloudShadowShape.x < .5) return clear;
  float rise = max(.025,cloudRise(h) + .105*(1.-smoothstep(.04,.65,h)));
  float dist = (cloudSkyLayer.x - cameraPosition.y) / rise;
  vec2 ground = cameraPosition.xz + dir.xz * dist - sun.xz * cloudSkyLayer.x / max(sun.y,.18);
  vec2 uv = ground * cloudShadowShape.y + cloudShadowSlide.xy;
  float cut = cloudShadowShape.z;
  float body = cloudDensity(ground) - cut;
  float crown = cloudDensity(ground + dir.xz * min(80.,11./rise)) - cut;
  float front = cloudDensity(ground + sun.xz * cloudSkyLayer.y) - cut;
  vec2 fold = texture2D(cloudShadowMap,uv*3.).gr - .5;
  vec2 tuft = texture2D(cloudShadowMap,uv*7. + .079*fold).gr - .5;
  vec2 flake = texture2D(cloudShadowMap,uv * 16. + .14 * tuft + .31 * fold).gr - .5;
  float roll = crown + .24*fold.x + .062*tuft.x - .027;
  float edge = max(body + .071*fold.x,roll) + .058*tuft.y + .028*flake.x;
  float relief = .58*(body-front) + .54*(roll-body) + .087*fold.y + .061*tuft.y + .046*flake.x;
  float backlit = 1. - smoothstep(.0,.039,abs(edge));
  float rim = backlit * (.35 + .65*smoothstep(-.08,.02,relief));
  float scatter = .58*smoothstep(-.15,.125,relief) + .26*smoothstep(-.027,.018,relief)
    + .16*smoothstep(.034,.051,relief + .063*tuft.x);
  // Gaps and inner folds stay cool. White is reserved for the rims.
  vec3 shade = mix(vec3(.063,.199,.593),vec3(.177,.074,.285),dusk);
  vec3 white = mix(vec3(.957,.98,1.02),vec3(1.34,.45,.186),dusk);
  vec3 cloud = mix(shade,white,scatter);
  cloud *= .944 + .075*tuft.y + .066*flake.y + .07*fold.x;
  cloud += vec3(.16,.111,.058) * smoothstep(.07,.22,relief) * (.26 + .54*fold.x);
  cloud += vec3(1.,.87,.62) * (rim*(.63+.34*glow) + .21*glow);
  cloud *= mix(vec3(.025,.059,.157),vec3(1.),day + dusk*(1.-day));
  float mask = smoothstep(-.012,.008,edge) * smoothstep(.025,.127,h);
  mask *= (1. - .87*smoothstep(.965,1.,toward));
  // A thin shelf of high cloud catches the sun over the low deck.
  vec2 deck = dir.xz / (.17+h) + cameraPosition.xz / 720.;
  vec2 sweep = mat2(.80,-.60,.60,.80) * deck;
  vec2 crest = texture2D(cloudShadowMap,sweep*vec2(.092,.71) + .024*fold + cloudShadowSlide.zw).rg;
  float veil = smoothstep(.745,1.09,crest.x + .28*crest.y + .052*tuft.y) * smoothstep(.09,.5,h);
  clear += vec3(.108,.086,.071) * veil * (day+.16*dusk);
  vec3 skyLight = mix(clear,cloud,mask);
  float shaft = sunRays(dir,sun,toward) * (1.-.77*mask);
  return skyLight + vec3(1.,.88,.56) * (.43*day+.22*dusk) * shaft;
}
`,
};

// Use the established reflection buffer, depth, strokes, foam and wakes.
// Only the tint below the surface and the mix with the sky change.
export const RAIN_WATER = /* glsl */ `
  if (sunbreak) {
    reflection = min(.91,reflection*1.18 + .035);
    water *= vec3(.56,.84,1.08);
  }
`;

// The bank, trail and compacted yards collect water in depressions. Reuse
// the soil textures so highlights stay on the underlying marks in a pan.
export const RAIN_GROUND = /* glsl */ `
uniform bool sunbreak;
uniform vec2 skySunset;
vec2 wetSoil = vec2(0.);
${AIR}
vec2 rainMask(vec4 zones, float up, float contact, float height) {
  float soil = min(1.,zones.a + zones.b + zones.g + .4*zones.r);
  float damp = soil * (1.-.74*contact) * smoothstep(.893,.984,up);
  float pool = smoothstep(.015,.068,height) * smoothstep(.942,.995,up);
  return damp * vec2(1.,pool);
}
vec3 rainLight(vec3 light, vec3 sky, vec3 ray, vec3 sun, vec3 glow, float exposure) {
  float day = skySunset.x;
  float dusk = 4. * day * (1.-day);
  float h = clamp(ray.y,0.,1.);
  float spot = clamp(dot(sun,ray),0.,1.);
  float rim = 1. - h;
  vec3 sheen = clearAir(sky,h,day,dusk,spot,pow(spot,13.));
  float shine = .41*pow(spot,40.)*wetSoil.x + 2.85*pow(spot,148.)*wetSoil.y;
  light *= 1. - .36*wetSoil.x;
  light = mix(light,sheen,(.16+.47*rim*rim)*wetSoil.y);
  return light + glow * shine * exposure;
}`;
