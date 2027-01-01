// Native Godot ShaderMaterial bindings. The RenderingDevice replay runs
// the MRT path. A material by itself starts with a direct sky and no base.
import { library } from "./library.mjs";
import { crownForm, grassForm, grassSample, leafSample } from "./plants.mjs";
import { samplerSources } from "./slots.mjs";

function dialect(text, textures) {
  // Godot requires a column vector per matrix argument.
  const columns = text.replace(/\bmat2\(([^(),]+),([^(),]+),([^(),]+),([^(),]+)\)/g,
    "mat2(vec2($1,$2),vec2($3,$4))");
  return columns.replace(/^uniform (\w+) ([^;]+);/gm, (_, type, list) =>
    list.split(",").map(key => {
      const name = key.trim();
      if (name === "cameraPosition") return "varying vec3 cameraPosition;";
      if (type !== "sampler2D") return `uniform ${type} ${name};`;
      const spec = textures[samplerSources[name]];
      const wrap = spec?.repeat ? "repeat_enable" : "repeat_disable";
      const sampler = spec?.levels > 1 ? "filter_linear_mipmap" : "filter_linear";
      return `uniform sampler2D ${name} : ${sampler}, ${wrap};`;
    }).join("\n"));
}

const header = `shader_type spatial;
render_mode unshaded, fog_disabled, cull_disabled;
varying vec3 worldPoint;
#include "shared.gdshaderinc"
#include "air.gdshaderinc"
`;
// One directional light supplies host shadow visibility. The shared
// functions own both incident radiance and the diffuse colour bands.
const lit = header.replace("unshaded", "ambient_light_disabled, specular_disabled");
const eye = `  cameraPosition = CAMERA_POSITION_WORLD;
  worldPoint = (MODEL_MATRIX * vec4(VERTEX,1.)).xyz;
  vec3 away = worldPoint - cameraPosition;
  airDepth = reedlineFogDepth(length(away),away.y);`;
const vertex = `${eye}
  vViewPosition = -(MODELVIEW_MATRIX * vec4(VERTEX,1.)).xyz;`;

// Mobile and Forward+ take linear material outputs. Apply their final
// display transfer once, after alpha blending and any host post effects.
const finish = `
varying float airDepth;
vec3 paintLinear(vec3 radiance, vec3 toPoint) {
  vec3 rgb = paintGrade(radiance);
  float depth = airDepth;
  if (depth <= fogNear || fogSky.x < .5) return rgb;
  float t = reedlineFog(depth,fogNear,fogFar,fogSky.w);
  vec3 sky = mix(fogHorizon * fogTint,reedlineSky(normalize(toPoint)),t);
  return mix(rgb,sky,t);
}
`;
const water = `${lit}
varying vec3 vRiverWorld;
varying vec3 vViewPosition;
varying vec2 vRiverUv;
uniform float sunMask = 1.0;
#include "river.gdshaderinc"
#include "water.gdshaderinc"
void vertex() {
${vertex}
  vRiverWorld = worldPoint;
  vRiverUv = UV;
}
void fragment() {
  ALBEDO = vec3(1.);
  ALPHA = 1.;
}
void light() {
  vec4 rgba = paintWater(sunMask * ATTENUATION,vec2(FRAGCOORD.x,VIEWPORT_SIZE.y-FRAGCOORD.y));
  DIFFUSE_LIGHT = paintLinear(rgba.rgb,worldPoint-cameraPosition);
  ALPHA = rgba.a;
}
`;
const ground = `${lit}
varying vec3 groundView;
varying vec4 terrain;
varying vec4 contact;
varying vec3 terrainTint;
uniform vec3 incidentSun;
uniform vec3 skyIrradiance;
uniform float sunMask = 1.0;
uniform vec2 riverScreen;
#include "lighting.gdshaderinc"
#include "ground.gdshaderinc"
#include "bed.gdshaderinc"
void vertex() {
${eye}
  groundView = -(MODELVIEW_MATRIX * vec4(VERTEX,1.)).xyz;
  terrain = vec4(normalize(MODEL_NORMAL_MATRIX * NORMAL),COLOR.a);
  contact = CUSTOM0;
  terrainTint = COLOR.rgb;
}
void fragment() {
  ALBEDO = vec3(1.);
}
void light() {
  vec3 bed;
  vec2 pixel = vec2(FRAGCOORD.x,VIEWPORT_SIZE.y-FRAGCOORD.y);
  if (paintBed(worldPoint,groundView,pixel,terrainTint,incidentSun,skyIrradiance,bed)) {
    DIFFUSE_LIGHT = bed;
  } else {
    float amount;
    vec3 pigment = paintGround(worldPoint,terrain,contact,groundView,amount);
    pigment *= tintGround(terrainTint,amount);
    vec3 land = shadeGround(pigment,normalize(terrain.xyz),fogSunDir,incidentSun,skyIrradiance,
                             sunMask * ATTENUATION * paintSun(worldPoint.xz),amount);
    DIFFUSE_LIGHT = paintLinear(land,worldPoint-cameraPosition);
  }
}
`;
const sky = `${header.replace("shared.gdshaderinc","mirrorSky.gdshaderinc")}
void vertex() {
${eye}
}
void fragment() {
  ALBEDO = paintDome(normalize(worldPoint-cameraPosition));
}
`;
const foliage = `${lit}
#include "lighting.gdshaderinc"
#include "tints.gdshaderinc"
#include "woods.gdshaderinc"
#include "wind.gdshaderinc"
uniform vec3 incidentSun;
uniform vec3 skyIrradiance;
uniform float foliageTime;
uniform int materialKind;
uniform vec3 woodColor;
uniform vec3 stoneGrowth;
uniform sampler2D leafAtlas : filter_linear_mipmap, repeat_disable;
varying vec3 objectPoint;
varying vec3 worldNormal;
varying vec4 bough;
varying vec3 tint;
varying float heat;
varying vec3 surface;
${crownForm}
void vertex() {
  vec3 mask;
  float warmth;
  vec4 canopy;
  VERTEX = paintBranch(materialKind == 2, MODEL_MATRIX, MODELVIEW_MATRIX, CAMERA_POSITION_WORLD,
                       foliageTime, VERTEX, NORMAL, UV2, CUSTOM0, mask, warmth, canopy);
  heat = warmth;
  bough = canopy;
${eye}
  objectPoint = VERTEX;
  worldNormal = normalize(MODEL_NORMAL_MATRIX * mask);
  tint = materialKind < 2 ? COLOR.rgb : CUSTOM1.rgb;
}
void fragment() {
  vec3 n = normalize(worldNormal);
  vec3 pigment = tint;
  if (materialKind == 0 || materialKind == 4) {
    pigment = paintBark(objectPoint,pigment * woodColor,n,fogSunDir);
  } else if (materialKind == 1) {
    pigment = paintStone(worldPoint,n,stoneGrowth);
  } else {
    bool oak = materialKind == 2;
    vec2 leafUV = UV;${leafSample}
  }
  surface = pigment;
  ALBEDO = vec3(1.);
}
void light() {
  float vis = ATTENUATION * paintSun(worldPoint.xz);
  vec3 light = shadeProp(surface,normalize(worldNormal),fogSunDir,incidentSun,skyIrradiance,vis);
  if (materialKind == 0 || materialKind == 4) light = shadeBark(light,incidentSun.r,vis);
  DIFFUSE_LIGHT = paintLinear(light,worldPoint-cameraPosition);
}
`;

// Native upright quads. Their UV origin is the top left. Moving the
// vertices in world space keeps wind direction across rotated instances.
const grass = `${lit}
#include "lighting.gdshaderinc"
#include "sprays.gdshaderinc"
uniform vec3 incidentSun;
uniform vec3 skyIrradiance;
uniform sampler2D meadowSheet : filter_linear_mipmap, repeat_disable;
varying vec3 leaves;
varying vec3 petal;
varying vec3 flower;
${grassForm}
void vertex() {
  vec3 pigment;
  vec3 tile;
  vec3 sweep = paintFan(MODEL_MATRIX, UV, pigment, tile);
  leaves = pigment;
  petal = tile;
  VERTEX += inverse(mat3(MODEL_MATRIX)) * sweep;
${eye}
}
void fragment() {${grassSample}
  ALBEDO = vec3(1.);
}
void light() {
  vec3 color = shadeSpray(flower,vec3(0.,1.,0.),fogSunDir,incidentSun,skyIrradiance,ATTENUATION*paintSun(worldPoint.xz));
  DIFFUSE_LIGHT = paintLinear(color,worldPoint-cameraPosition);
}
`;

function include(key) {
  if (key === "wind") return library.wind.replaceAll("cameraPosition","windEye");
  if (key === "air") return library.air+finish;
  return library[key];
}

export function spatial(write, textures) {
  for (const key of ["shared","mirrorSky","air","river","water","ground","bed","lighting","tints","woods","wind","sprays"])
    write("godot/"+key+".gdshaderinc",dialect(include(key),textures));
  for (const [key,text] of Object.entries({sky,ground,water,foliage,grass}))
    write("godot/"+key+".gdshader",text);
}
