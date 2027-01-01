// Shared by mesh passes and the native Godot material. Mesh layout and
// billboarding live here. Brushwork comes from the field's shader library.
import { SPRAY_TILES } from "./inputs.mjs";

export const grassForm = `
vec3 paintFan(mat4 model, vec2 uv, out vec3 leavesResult, out vec3 petalResult) {
  vec3 at = model[3].xyz;
  float seed = fract(dot(at.xz,vec2(2.73,1.96)) + model[0].x);
  float curl;
  float band;
  vec3 gust = sprayMotion(at,seed,0.,curl,band);
  float tip = 1.-uv.y;
  vec2 tile = sprayTile(false,seed,curl,band);
  petalResult = vec3((tile.x+.5+(uv.x-.5)*.988)/${SPRAY_TILES}.,tip,tile.y);
  leavesResult = sprayPaint(at.xz,tip,seed,gust.z,0.);
  return vec3(gust.x,0.,gust.y) * tip * length(model[1].xyz);
}`;
export const grassSample = `
  vec4 ink = texture(meadowSheet,petal.xy);
  if (ink.a < .38) discard;
  flower = flowerPaint(leaves,ink.rgb,petal.z);`;

export const crownForm = `
vec3 paintBranch(bool oak, mat4 model, mat4 modelView, vec3 viewer, float seconds,
                 vec3 stem, vec3 originalNormal, vec2 card, vec4 fork,
                 out vec3 mask, out float heatResult, out vec4 boughResult) {
  vec3 pos = stem;
  vec3 lobe = stem;
  mask = originalNormal;
  if (oak) {
    vec3 right = normalize(vec3(modelView[0].x, modelView[1].x, modelView[2].x));
    vec3 top = normalize(vec3(modelView[0].y, modelView[1].y, modelView[2].y));
    vec3 offset = right*card.x + top*card.y;
    pos += offset;
    if (fork.w > 0.) pos = fork.xyz + offset*fork.w + .28*cross(right,top);
    mask += offset;
    lobe = oakLobe(pos,stem,fork.xyz,offset);
  }
  vec2 form = normalize(model[0].xz);
  heatResult = form.x - .44 * form.y;
  vec3 anchor = (model*vec4(stem,1.)).xyz;
  lobe.y -= oak ? 5.38 : 5.8;
  vec3 axis = mat3(model)*lobe/max(.001,length(model[0].xyz));
  boughResult = vec4(axis,paintWind(anchor,stem,viewer,seconds));
  return pos;
}`;

export const leafSample = `
    vec2 st = oak ? oakUV(leafUV,bough) : pineUV(leafUV,bough);
    vec4 sprig = texture(leafAtlas,st);
    if (oak) sprig = paintSprig(sprig,st);
    if (sprig.a < .41) discard;
    float leaf = sprig.g * tint.g * .45;
    vec3 up = vec3(0.,1.,0.);
    if (oak) pigment = paintOak(bough,up,fogSunDir,n,st,heat,leafUV.y,leaf);
    else pigment = paintPine(bough,up,fogSunDir,n,st,heat,leafUV.y,leaf);`;

const sun = "uniform vec3 sunIrradiance, skyIrradiance;";
const nature = ["shared","lighting","air"];
const grove = [...nature,"tints","wind","woods"];
const normal = `
vec3 worldAxis(mat4 model, vec3 axis) {
  mat3 m = mat3(model);
  return normalize(m * (axis / vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
}`;
function finish(shade, bark = false) {
  return `  float vis = vSun * paintSun(vWorld.xz);
  vec3 light = ${shade}(pigment,n,fogSunDir,sunIrradiance,skyIrradiance,vis);${bark ? `
  light = shadeBark(light,sunIrradiance.r,vis);` : ""}
  colorOut = vec4(paintAtDepth(light,vAir.xyz,vAir.w),1.);`;
}

// Model matrices describe affine transforms without shear. A fan is one
// upright quad. The two crown programs read the native grove mesh columns.
const grass = {
  attributes: [["vec2","uv"]],
  outputs: [["vec3","leaves"],["vec3","petal"]],
  chunks: [...nature,"petals"],
  vertexChunks: ["stems"],
  vertex: `const bool gouache = true;`,
  form: grassForm,
  place: `  vec3 sweep = paintFan(modelToWorld,uv,leaves,petal);
  vWorld = (modelToWorld * vec4(position,1.)).xyz + sweep;`,
  input: sun + "\nuniform sampler2D meadowSheet;",
  body: `  vec3 flower;${grassSample}
  vec3 pigment = flower;
  vec3 n = vec3(0.,1.,0.);
${finish("shadeSpray")}`,
};

const surface = [["vec3","normal"],["vec3","color"]];
const attributes = [["vec3","worldNormal"],["vec3","tint","color"]];
function crown(oak) {
  return {
    attributes: [...surface,["vec2","uv"],...oak ? [["vec2","card"],["vec4","crownFork"]] : []],
    outputs: [...attributes,["vec4","bough"],["float","heat"],["vec2","leafUV","uv"]],
    chunks: grove,
    vertexChunks: ["wind"],
    vertex: "uniform float foliageTime;",
    form: normal + crownForm,
    place: `  vec3 mask;
  vec3 viewer = -worldToView[3].xyz * mat3(worldToView);
  vec3 at = paintBranch(${oak},modelToWorld,worldToView*modelToWorld,viewer,
                        foliageTime,position,normal,${oak ? "card,crownFork" : "vec2(0.),vec4(0.)"},mask,heat,bough);
  worldNormal = worldAxis(modelToWorld,mask);
  vWorld = (modelToWorld * vec4(at,1.)).xyz;`,
    input: sun + "\nuniform sampler2D leafAtlas;",
    sources: {leafAtlas:oak ? "oak" : "cedar"},
    body: `  vec3 n = normalize(worldNormal);
  vec3 pigment;
  const bool oak = ${oak};${leafSample}
${finish("shadeProp")}`,
  };
}

function solid(bark) {
  return {
    attributes: bark ? surface : [["vec3","normal"]],
    outputs: bark ? [...attributes,["vec3","objectPoint","position"]] : [["vec3","worldNormal"]],
    chunks: [...nature,"tints","woods"],
    form: normal,
    place: `  worldNormal = worldAxis(modelToWorld,normal);
  vWorld = (modelToWorld * vec4(position,1.)).xyz;`,
    input: sun + (bark ? "\nuniform vec3 woodColor;" : "\nuniform vec3 stoneGrowth;"),
    body: `  vec3 n = normalize(worldNormal);
  vec3 pigment = ${bark ? "paintBark(objectPoint,tint*woodColor,n,fogSunDir)" :
      "paintStone(vWorld,n,stoneGrowth)"};
${finish("shadeProp",bark)}`,
  };
}

export const fieldMaterials = {grass,oak:crown(true),pine:crown(false),bark:solid(true),stone:solid(false)};
