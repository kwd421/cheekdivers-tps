// Portable entry points. Bind material and frame inputs, leaving the
// algorithms in the modules compiled by the live renderer.
import { SKY_RADIANCE, FOG_HEIGHT, FOG_AMOUNT, cloudSky, cloudOcclusion, SUN_DISC, SUN_LIGHT } from "../../../dist/js/engine/render/sky-paint.js";
import { LINEAR_LUMA, GROUND_WRAP, GROUND_BOUNCE, lookTint, skyLift } from "../../../dist/js/engine/render/surface-light.js";
import { rampCoordinate, RAMP_SHADE } from "../../../dist/js/engine/render/actors/toon-tints.js";
import { GRASS_WIND } from "../../../dist/js/engine/render/grass-wind.js";
import { FIELD_PREP, FIELD_STONE, FIELD_TRACK, screenedBed } from "../../../dist/js/view/world/ground-wash.js";
import { MEADOW_PAINT, groundTint, PAINTED_TURF, FLOWER_PAINT, SPRAY_INK, SPRAY_SWEEP, SPRAY_TILE, sprayLeaf, meadowLight,
  woodGrain, barkFacing, barkPaint, trunkShade, stonePaint } from "../../../dist/js/view/world/gouache.js";
import { oakSample, crownLobe, canopyWind, sprayWarp, crownWash } from "../../../dist/js/view/world/geometry/canopy-ink.js";
import { RIVER_PAINT } from "../../../dist/js/view/world/river-paint.js";
import { BANK, MIRROR, captureMirror, captureLayer, surfaceDetail, riverEdgeFade } from "../../../dist/js/view/world/river-passes.js";

// ES 300 and desktop 450 share the texture intrinsic. No host-specific
// includes, patched materials or post-compilation shader dumps.
function glsl(source) {
  return source.trim().replaceAll("texture2D(", "texture(") + "\n";
}

const style = `const bool animeRealism = false;
const bool gouache = true;`;

function withClouds(mode) {
  return glsl(`
uniform vec3 cameraPosition;
${SKY_RADIANCE}
${cloudSky(mode)}
float paintSun(vec2 xz) {
${cloudOcclusion("xz")}
}
`);
}

// The sky dome and its reflection are shared by all presets in the game.
// Folding these flags changes derivative rounding at narrow cloud edges.
const mirrorSky = withClouds("uniform bool animeRealism, gouache;");
const shared = withClouds(style);

// Interpolate the optical distance as in the live terrain and river
// draws. Long triangles can cross the fog boundary and a whole basin.
const airVertex = glsl(`
uniform vec3 cameraPosition, fogHeight, fogBasin;
uniform float fogNear;
${FOG_HEIGHT}
vec4 paintFogCoord(mat4 toEye,vec3 eye) {
  vec3 dir = transpose(mat3(toEye)) * eye;
  return vec4(dir,reedlineFogDepth(length(eye),dir.y));
}
`);

const air = glsl(`
uniform float fogNear, fogFar, exposure;
uniform vec3 fogHeight, fogBasin;
uniform vec3 sceneLookMid, sceneLookShadows, sceneLookHighlights;
uniform vec4 sceneLookCurve;
uniform float sceneLookSaturation;
${FOG_HEIGHT}
${FOG_AMOUNT}
${SUN_DISC}
vec3 paintDome(vec3 dir) {
${SUN_LIGHT}
  return sky;
}

// The shipped original-tint profile clamps after exposure. Grade in
// linear RGB. The native fog pass blends encoded output colours.
vec3 paintGrade(vec3 radiance) {
  vec3 rgb = clamp(radiance * exposure, 0., 1.);
${lookTint}
${skyLift("rgb")}
  return rgb;
}
vec3 paintSRGB(vec3 linearRGB) {
  vec3 x = max(vec3(0.), linearRGB);
  // Match the precision of the display transfer used at runtime.
  return mix(pow(x,vec3(.41666)) * 1.055 - .055, 12.92 * x, lessThanEqual(x,vec3(.0031308)));
}
vec3 paintAtDepth(vec3 radiance, vec3 toPoint, float depth) {
  vec3 encoded = paintSRGB(paintGrade(radiance));
  if (depth <= fogNear || fogSky.x < .5) return encoded;
  float t = reedlineFog(depth,fogNear,fogFar,fogSky.w);
  vec3 sky = mix(fogHorizon * fogTint,reedlineSky(normalize(toPoint)),t);
  return mix(encoded,paintSRGB(sky),t);
}
vec3 paintOutput(vec3 radiance, vec3 toPoint) {
  return paintAtDepth(radiance,toPoint,reedlineFogDepth(length(toPoint),toPoint.y));
}
`);

const lighting = glsl(`
// normals and sun in the same frame. Visibility includes cloud shadow.
// Sun and hemisphere are incident irradiances (pre-Lambert).
uniform vec3 bounceIrradiance;
vec3 fieldHemisphere(vec3 normal, vec3 upper) {
  return mix(bounceIrradiance,upper,.5 * normal.y + .5);
}
float luminance(vec3 rgb) { return dot(rgb,vec3(${LINEAR_LUMA.join(",")})); }
vec3 shadeMeadow(vec3 outgoingLight, vec3 indirectDiffuse, vec3 pigment, vec3 normal,
                 vec3 sunDirection, vec3 sunLambert, float toonSunVisibility, float amount) {
${meadowLight({ beam: "sunLambert", albedo: "pigment", indirect: "indirectDiffuse", sun: "sunDirection", amount: "" })}
  return outgoingLight;
}
vec3 shadeGround(vec3 pigment, vec3 normal, vec3 sunDirection, vec3 sunIrradiance,
                 vec3 hemisphere, float niloShadow, float grassAmount) {
  float facing = dot(normal,sunDirection);
${GROUND_WRAP}
  vec3 bounce = pigment;
${GROUND_BOUNCE}
  const float invPi = .3183098861837907;
  vec3 beam = sunIrradiance * invPi;
  vec3 fill = fieldHemisphere(normal,hemisphere) * (bounce * invPi);
  vec3 direct = sunIrradiance * lit * (pigment * invPi);
  return shadeMeadow(max(direct,fill), fill, pigment, normal,
                     sunDirection, beam, niloShadow, grassAmount);
}
// Upright grass cards take the terrain's response without slope wrap.
vec3 shadeSpray(vec3 pigment, vec3 normal, vec3 sunDirection, vec3 sunIrradiance,
                vec3 hemisphere, float visibility) {
  const float invPi = .3183098861837907;
  float lit = smoothstep(-.55,-.45,dot(normal,sunDirection)) * visibility;
  vec3 fill = fieldHemisphere(normal,hemisphere) * (pigment * invPi);
  vec3 direct = sunIrradiance * lit * (pigment * invPi);
  return shadeMeadow(max(direct,fill), fill, pigment, normal,
                     sunDirection, sunIrradiance * invPi, visibility, 1.);
}
`);

// The field has one active sun and no metal or baked AO on the grove.
// The indirect ramp uses that sun's tone, or the lit stop at zero energy.
const tints = glsl(`
uniform sampler2D toonRamp;
const float toonRampRow = .5;
${RAMP_SHADE}
vec3 shadeProp(vec3 pigment, vec3 normal, vec3 sunDirection, vec3 sunIrradiance,
               vec3 hemisphere, float visibility) {
  const float invPi = .3183098861837907;
  ${rampCoordinate("normal","sunDirection","visibility","1.0")}
  float weight = toonLuma(sunIrradiance);
  float key = weight > 0. ? (weight * u) / weight : 1.;
  vec3 direct = sunIrradiance * toonShade(pigment,u) * invPi;
  vec3 fill = fieldHemisphere(normal,hemisphere) * toonShade(pigment,key) * invPi;
  return max(direct,fill);
}
`);

const meadow = `#ifndef PAINT_MEADOW
#define PAINT_MEADOW
${MEADOW_PAINT}
#endif`;

const ground = glsl(`
#define FIELD_PALETTE
uniform sampler2D groundNoise, groundMask, tileRock, tileBank, fieldMarks;
uniform vec2 inverseField;
uniform vec3 fieldMeadow, fieldStone, fieldEarth, fieldGrit;
${meadow}
vec3 paintGround(vec3 vEarth, vec4 vTerrain, vec4 vContact, vec3 vViewPosition, out float grassAmount) {
  float fieldHeight = 0.;
${FIELD_PREP}
  {
  ${PAINTED_TURF}
  }
${FIELD_STONE}
${FIELD_TRACK}
}
#undef FIELD_PALETTE
vec3 tintGround(vec3 color, float grassAmount) {
  return ${groundTint("color")};
}
`);

const bed = glsl(`
uniform sampler2D riverShield;
// This optional early exit returns linear RGB before encoding, without
// the second grade or atmospheric pass. Supply zero screen scale to skip.
bool paintBed(vec3 vEarth, vec3 vViewPosition, vec2 pixel, vec3 vColor, vec3 sunlight, vec3 skylight, out vec3 result) {
  if (riverScreen.x <= 0.) return false;
${screenedBed("pixel", { sun: "sunlight", sky: "skylight" })}
  result = bed;
  return true;
}
`);

const stems = glsl(`
${meadow}
${SPRAY_INK}
${GRASS_WIND}
vec3 sprayMotion(vec3 patchAt,float seed,float delay,out float curlOut,out float bandOut) {
${SPRAY_SWEEP}
  curlOut = curl;
  bandOut = band;
  return grassFront(patchAt.xz,curl,seed,delay);
}
vec2 sprayTile(bool turf,float seed,float curl,float band) {
${SPRAY_TILE}
  return vec2(tile,tint);
}
`);
const petals = glsl(`
${FLOWER_PAINT}
vec3 leafPaint(vec3 grass, vec3 ink) {
  vec4 pigment = vec4(grass,1.);
${sprayLeaf("pigment")}
  return pigment.rgb;
}
`);

const sprays = stems + petals;

function crown(oak, far) {
  const name = oak ? "Oak" : "Pine";
  return `vec3 paint${far ? "Far" : ""}${name}(vec4 vBough, vec3 up, vec3 sun, vec3 normal,
                          vec2 sprayUv, float heat, float top, float leafGreen) {
  vec3 pigmentOut;
  vec2 vCrown = vec2(0.,heat);
  vec3 vCardTop = vec3(0.,0.,top);
${crownWash(oak, far, "pigmentOut", "leafGreen")}
  return pigmentOut;
}`;
}

const woods = glsl(`
uniform sampler2D barkNoise, stoneNoise;
vec3 paintBark(vec3 vBark, vec3 pigment, vec3 normal, vec3 sunDirection) {
${woodGrain("pigment")}
${barkPaint("pigment", barkFacing("sunDirection"))}
  return pigment;
}
vec3 shadeBark(vec3 outgoingLight, float sunRed, float toonSunVisibility) {
${trunkShade("sunRed")}
  return outgoingLight;
}
vec3 paintStone(vec3 vStone, vec3 axis, vec3 stoneGrowth) {
  vec3 pigment = vec3(1.);
${stonePaint("pigment")}
  return pigment;
}
vec4 paintSprig(vec4 texel, vec2 sprayUv) {
  vec4 result = vec4(1.);
${oakSample("texel", "result")}
  return result;
}
#define USE_MAP
${[crown(true,false), crown(true,true), crown(false,false), crown(false,true)].join("\n")}
#undef USE_MAP
`);

const wind = glsl(`
float paintWind(vec3 anchor, vec3 position, vec3 cameraPosition, float foliageTime) {
  float offset;
${canopyWind("offset")}
  return offset;
}
vec3 oakLobe(vec3 at, vec3 position, vec3 crownFork, vec3 offset) {
  ${crownLobe("offset")}
  return at;
}
vec2 oakUV(vec2 vMapUv, vec4 vBough) {
  vec2 sprayUv = vMapUv;
${sprayWarp(true)}
  return sprayUv;
}
vec2 pineUV(vec2 vMapUv, vec4 vBough) {
  vec2 sprayUv = vMapUv;
${sprayWarp(false)}
  return sprayUv;
}
`);

const mirror = glsl(`
uniform bool uRiverDetail;
uniform sampler2D riverLand;
uniform vec2 riverGrid;
${MIRROR}
void paintReflection(vec3 surface, out vec4 bankValue, out vec4 cloudValue) {
${captureMirror("bankValue", "cloudValue")}
}
`);

// vRiverWorld, vRiverUv, vViewPosition are fragment inputs supplied by
// the caller. A capture and a native draw compile different fast paths.
const river = glsl(`
#define USE_FOG
uniform mat4 viewMatrix;
uniform sampler2D uShoreHeights;
uniform vec2 uShoreOrigin, uShoreSize;
uniform float uShoreBase, uWidth, uRiverScroll;
uniform bool uRiverDetail;
uniform vec3 uSky;
${RIVER_PAINT}
${BANK}
#undef USE_FOG
`);

const layer = glsl(`
void paintLayer(out vec4 baseValue, out vec2 bedValue) {
${captureLayer("baseValue", "bedValue")}
}
`);

const water = glsl(`
${surfaceDetail("exposed", "pixel", ", float exposed, vec2 pixel")}
vec4 paintWater(float exposed, vec2 pixel) {
  vec2 at = (vRiverWorld.xz - uShoreOrigin) / uShoreSize;
  float depth = vRiverWorld.y - uShoreBase - texture(uShoreHeights,at).r;
  vec4 rgba = riverSurface(at, depth, exposed, pixel);
  rgba.a *= ${riverEdgeFade("depth")};
  return rgba;
}
`);

export const library = { shared, mirrorSky, air, airVertex, lighting, tints, ground, bed, stems, petals, sprays, wind, woods, mirror, river, layer, water };
export const stages = {
  vertexFog: ["airVertex"],
  sky: ["mirrorSky", "air"],
  soil: ["shared", "lighting", "ground"],
  trees: ["shared", "lighting", "tints", "wind", "woods"],
  stems: ["shared", "sprays", "lighting"],
  reflection: ["mirrorSky", "mirror"],
  base: ["shared", "river", "layer"],
  surface: ["shared", "river", "water"],
};
