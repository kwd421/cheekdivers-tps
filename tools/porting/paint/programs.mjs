// The test draw uses a single unbounded triangle and a ray/plane
// intersection. It exercises the real passes without importing game geometry.
import { library, stages } from "./library.mjs";
import { RIVER_PASSES } from "./inputs.mjs";
import { samplerSources } from "./slots.mjs";

const ray = `
uniform vec2 probeFocal, targetSize;
uniform float probeWaterY;
vec3 viewRay(vec2 ndc) {
  return vec3(ndc/probeFocal,-1.);
}
`;
const plane = `
vec3 vRiverWorld, vViewPosition;
vec2 vRiverUv;
`;
const intersect = `
  vec2 pixel = gl_FragCoord.xy;
  vec3 eyeRay = viewRay(2.*pixel/targetSize-1.);
  vec3 dir = transpose(mat3(viewMatrix))*eyeRay;
  float travel = (probeWaterY-cameraPosition.y)/min(-.0001,dir.y);
  vRiverWorld = cameraPosition + travel*dir;
  vViewPosition = -travel*eyeRay;
  vRiverUv = vec2(.5,0.) + vec2(vRiverWorld.x,-vRiverWorld.z)/uWidth;
`;
const reflect = `
uniform mat4 viewMatrix;
layout(location=0) out vec4 bankOut;
layout(location=1) out vec4 skyOut;
void main() {
  vec3 ray = transpose(mat3(viewMatrix))*viewRay((2.*gl_FragCoord.xy/targetSize-1.) / ${RIVER_PASSES.border});
  if (ray.y >= -.001) discard;
  vec3 surface = cameraPosition - ray*((cameraPosition.y-probeWaterY)/ray.y);
  paintReflection(surface,bankOut,skyOut);
}`;
const capture = `
layout(location=0) out vec4 baseOut;
layout(location=1) out vec2 coverOut;
void main() {
${intersect}
  if (dir.y >= -.001) discard;
  paintLayer(baseOut,coverOut);
}`;
const field = `
uniform vec3 probeBeam, probeSky;
layout(location=0) out vec4 result;
void main() {
${intersect}
  vec3 sky = paintDome(normalize(dir));
  vec2 p = vRiverWorld.xz;
  vec2 uv = (p-uShoreOrigin)/uShoreSize;
  float h = uShoreBase + textureLod(uShoreHeights,uv,0.).r;
  vec3 at = vec3(p.x,h,p.y);
  vec3 norm = normalize(cross(dFdx(at),dFdy(at)));
  if (norm.y < 0.) norm = -norm;
  vec3 away = at-cameraPosition;
  float meadow;
  vec3 albedo = paintGround(at,vec4(norm,.47),vec4(0.,0.,.5,0.),-(mat3(viewMatrix)*away),meadow);
  float visibility = paintSun(p);
  float lit = 1.;
  if (riverContactCount > 0) {
    vec2 d = p - riverContact[0].xy;
    lit = smoothstep(.12,.37,length(vec2(d.x+.28*d.y,d.y*.55)));
  }
  vec3 land = shadeGround(albedo,norm,fogSunDir,probeBeam,probeSky,visibility*lit,meadow);
  vec3 rgb = paintOutput(land,away);
  vec3 bedColor;
  if (paintBed(at,-(mat3(viewMatrix)*away),pixel,vec3(1.),probeBeam,probeSky,bedColor))
    rgb = paintSRGB(bedColor);
  vec4 pool = paintWater(lit,pixel);
  rgb = mix(rgb,paintOutput(pool.rgb,vRiverWorld-cameraPosition),pool.a);
  result = vec4(mix(rgb,paintSRGB(sky),smoothstep(45.,150.,travel)),1.);
}`;

// A material chart also exercises the near/far branches of both crowns,
// stem wind, leaf seams, the trunk's local grain, petals and world stone.
const chart = `
uniform vec3 probeBeam, probeSky;
uniform float probeSeconds;
layout(location=0) out vec4 result;
void main() {
  vec2 uv = gl_FragCoord.xy / targetSize;
  vec2 tiled = uv * vec2(4.,2.);
  vec2 f = fract(tiled);
  vec2 p = (f-.5)*2.25;
  float r = length(p);
  float z = sqrt(max(0.,1.-r*r));
  vec3 n = normalize(vec3(p,z)+vec3(.0001));
  vec3 sun = normalize(vec3(fogSunDir.xy,-fogSunDir.z));
  vec3 world = vec3(n.x,n.y+1.,n.z);
  vec3 grass = sprayPaint(n.xz*6.,f.y,f.x,f.y*.4,.19);
  float family = petalFamily(p.x*1.44,p.y,fract(f.y*5.));
  vec3 ink = texture(meadowNoise,f).rgb;
  float wind = paintWind(world,n,cameraPosition,probeSeconds);
  vec3 apex = oakLobe(n,n,vec3(0.),vec3(0.));
  vec4 branch = vec4(n+.31*apex,wind);
  vec2 oak = oakUV(f,branch), pine = pineUV(f,branch);
  vec4 sampleOak = paintSprig(texture(meadowNoise,oak),oak);
  float samplePine = texture(meadowNoise,pine).g;
  vec3 up = vec3(0.,1.,0.);
  vec3 a = paintOak(branch,up,sun,n,oak,.13,f.y,sampleOak.g);
  vec3 b = paintFarOak(branch,up,sun,n,oak,.13,f.y,sampleOak.g);
  vec3 c = paintPine(branch,up,sun,n,pine,.24,f.y,samplePine);
  vec3 d = paintFarPine(branch,up,sun,n,pine,.24,f.y,samplePine);
  vec3 bark = paintBark(world*vec3(.4,2.,.4),vec3(.25,.14,.095),n,sun);
  vec3 rock = paintStone(2.*world,n,vec3(.13,.3,.07));
  vec3 grassLit = shadeSpray(grass,n,sun,probeBeam,probeSky,1.);
  vec3 petals = flowerPaint(grass,ink,family);
  vec3 leaf = leafPaint(grass,ink);
  float col = floor(tiled.x);
  vec3 hue = col < .5 ? a : col < 1.5 ? b : col < 2.5 ? c : d;
  vec3 rockLight = .28*probeSky + .29*probeBeam*smoothstep(-.2,.65,dot(n,sun));
  vec3 trunk = shadeBark(bark*rockLight,probeBeam.r,smoothstep(-.1,.1,n.x));
  vec3 paint = tiled.y >= 1. ? hue*rockLight :
    col < .5 ? trunk : col < 1.5 ? rock*rockLight : col < 2.5 ? mix(leaf,petals,step(.5,f.x))*rockLight : grassLit;
  vec3 background = paintDome(normalize(vec3(p.x*.3,uv.y,-1.)));
  result = vec4(paintSRGB(mix(background,paintGrade(paint),1.-smoothstep(.99,1.,r))),1.);
}`;

const pack = names => Array.from(new Set(names),k => library[k]).join("\n");
export function passes(fixture) {
  const {size, layer, mirror} = fixture;
  return [
    {name: "mirror", size: mirror, outputs: {riverMirror: "rgba16f", riverClouds: "rgba16f"},
      code: ray + pack(stages.reflection) + reflect},
    {name: "layer", size: layer, outputs: {riverBase: "rgba16f", riverShield: "rg16f"},
      code: ray + plane + "#define RIVER_LAYER\n" + pack(stages.base) + capture},
    {name: "channel", size, outputs: {river: "rgba8"},
      code: ray + plane + pack([...stages.surface, "air", "lighting", "ground", "bed"]) + field},
    {name: "materials", size: [1024, 512], outputs: {swatches: "rgba8"},
      code: ray + pack([...stages.trees, "air", ...stages.stems]) + chart},
  ];
}

export const es = "#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n";
export const vk = "#version 450\n";
function vertex(id) {
  return `void main() {
  vec2 p = vec2((${id} << 1) & 2, ${id} & 2);
  gl_Position = vec4(p*2.-1.,0.,1.);
}\n`;
}
export const triangles = { webgl: es+vertex("gl_VertexID"), device: vk+vertex("gl_VertexIndex") };

// Only the portable uniform declarations are adapted here. std140 slots
// are explicitly aligned so the same JSON also describes the binary layout.
export function compilePass({name, size, outputs, code, sources, vertex = false}, frame = null) {
  const set = vertex ? 1 : 0;
  const uniforms = {}, samplers = {};
  let offset = 0, binding = 1;
  const fields = [], textures = [];
  const body = code.replace(/^uniform (\w+) ([^;]+);/gm, (_, type, list) => {
    for (const item of list.split(",")) {
      const [, key, count] = /^(\w+)(?:\[(\d+)\])?$/.exec(item.trim()) ?? [];
      if (!key || uniforms[key] || samplers[key]) throw Error("Invalid input "+item);
      if (type === "sampler2D") {
        const source = sources?.[key] ?? samplerSources[key];
        if (!source) throw Error("Missing texture "+item);
        textures.push(`layout(set=${set},binding=${binding}) uniform sampler2D ${key};`);
        samplers[key] = {binding: binding++, source};
        continue;
      }
      if (frame && !(key in frame)) throw Error("Missing parameter "+key);
      const width = {float:1, int:1, bool:1, vec2:2, vec3:3, vec4:4, mat4:16}[type];
      if (!width || count && width !== 4) throw Error("Unknown layout for "+item);
      uniforms[key] = {type, width, count: Number(count??1), offset};
      fields.push(`  layout(offset=${offset}) ${type} ${item.trim()};`);
      offset += Math.max(width,4)*4*uniforms[key].count;
    }
    return "";
  });
  // Camera and Paint can both contain the same fog constants. They are
  // separate descriptor sets. Keep the vertex names local to its block.
  const stage = vertex ? "Camera" : "Paint";
  const aliases = vertex ? Object.keys(uniforms).map(k => `#define ${k} vs_${k}\n`).join("") : "";
  const parameters = `${aliases}layout(set=${set},binding=0,std140) uniform ${stage} {\n${fields.join("\n")}\n};\n`;
  const varying = vertex ? /^layout\(location=\d+\) out /gm : /^layout\(location=\d+\) in /gm;
  const description = {set, uniforms, samplers, bytes: offset};
  return {
    description: vertex ? description : {name, size, outputs, ...description},
    webgl: es+code.replace(varying, vertex ? "out " : "in ")+"\n", device: vk+parameters+textures.join("\n")+"\n"+body+"\n",
  };
}
