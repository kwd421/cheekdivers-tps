// Drop-in surface passes. Positions and normals are world-space attributes.
// Replace the incoming shadow with the engine's per-fragment sample wherever
// one is available. It must not yet include the cloud field.
import { library, stages } from "./library.mjs";
import { RIVER_PASSES } from "./inputs.mjs";
import { fieldMaterials } from "./plants.mjs";
import { compilePass } from "./programs.mjs";

const names = {
  bank: {
    chunks: stages.reflection, outputs: {riverMirror: "rgba16f", riverClouds: "rgba16f"},
    body: "  paintReflection(vRiverWorld,riverMirror,riverClouds);",
  },
  layer: {
    chunks: stages.base, outputs: {riverBase: "rgba16f", riverShield: "rg16f"},
    body: "  paintLayer(riverBase,riverShield);",
  },
  water: {
    chunks: [...stages.surface, "air"], outputs: {waterOut: "rgba8"},
    body: `  vec4 paint = paintWater(vSun,gl_FragCoord.xy);
  waterOut = vec4(paintAtDepth(paint.rgb,vAir.xyz,vAir.w),paint.a);`,
  },
  ground: {
    chunks: [...stages.soil, "air", "bed"], outputs: {groundOut: "rgba8"},
    input: `uniform vec3 sunIrradiance, skyIrradiance;
uniform vec2 riverScreen;`,
    body: `  vec3 earth;
  if (paintBed(vRiverWorld,vViewPosition,gl_FragCoord.xy,vTint,sunIrradiance,skyIrradiance,earth)) {
    groundOut = vec4(paintSRGB(earth),1.);
    return;
  }
  float grass;
  vec3 pigment = paintGround(vRiverWorld,vTerrain,vContact,vViewPosition,grass);
  pigment *= tintGround(vTint,grass);
  float light = vSun * paintSun(vRiverWorld.xz);
  earth = shadeGround(pigment,normalize(vTerrain.xyz),fogSunDir,sunIrradiance,skyIrradiance,light,grass);
  groundOut = vec4(paintAtDepth(earth,vAir.xyz,vAir.w),1.);`,
  },
  sky: {
    chunks: stages.sky, outputs: {skyOut: "rgba8"},
    body: "  skyOut = vec4(paintSRGB(paintDome(normalize(vRiverWorld-cameraPosition))),1.);",
  },
};

function io(qualifier, fields) {
  return fields.map(([type, name],i) => `layout(location=${i}) ${qualifier} ${type} ${name};`).join("\n");
}

function pair(name, attributes, varying, vert, spec) {
  const fields = Object.entries(spec.outputs).map(([n,t]) => [t === "rg16f" ? "vec2" : "vec4",n]);
  const frag = `${io("in",varying)}
${io("out",fields)}
${name === "layer" ? "#define RIVER_LAYER" : ""}
${spec.input ?? ""}
${spec.chunks.map(k => library[k]).join("\n")}
void main() {
${spec.body}
}`;
  const compiled = compilePass({name, code: frag, outputs: spec.outputs, sources: spec.sources});
  const vertex = compilePass({name, code: "uniform mat4 worldToView, viewToClip;\n"+vert, vertex:true});
  return {
    ...compiled,
    description: {...compiled.description, attributes, varying, vertex:vertex.description},
    webglVertex: vertex.webgl,
    deviceVertex: vertex.device,
  };
}

export function materials() {
  const materials = [];
  for (const [name, spec] of Object.entries(names)) {
    const attributes = [["vec3","world"]];
    const varying = [["vec3","vRiverWorld","world"]];
    if (["layer","water","ground"].includes(name)) varying.push(["vec3","vViewPosition","-eye.xyz"]);
    function attribute(type, key, dst) {
      attributes.push([type, key]);
      varying.push([type, dst, key]);
    }
    if (name === "water" || name === "layer") attribute("vec2","channelUV","vRiverUv");
    if (name === "water" || name === "ground") attribute("float","sunMask","vSun");
    if (name === "ground") {
      attribute("vec4","normalGrowth","vTerrain");
      attribute("vec4","contactMask","vContact");
      attribute("vec3","terrainTint","vTint");
    }
    const fog = name === "water" || name === "ground";
    if (fog) varying.push(["vec4","vAir","paintFogCoord(worldToView,eye.xyz)"]);
    const vert = `${io("in",attributes)}
${io("out",varying)}
${name === "bank" ? "invariant gl_Position;" : ""}
${fog ? library.airVertex : ""}
void main() {
  vec4 eye = worldToView * vec4(world,1.);
${varying.map(([,to,from]) => `  ${to} = ${from};`).join("\n")}
  gl_Position = viewToClip * eye;${name === "bank" ? `\n  gl_Position.xy *= ${RIVER_PASSES.border};` : ""}
}\n`;
    materials.push(pair(name,attributes,varying,vert,spec));
  }
  for (const [name,spec] of Object.entries(fieldMaterials)) {
    const attributes = [["vec3","position"],["float","sunMask"],...spec.attributes];
    const varying = [["vec3","vWorld"],["float","vSun","sunMask"],...spec.outputs,["vec4","vAir"]];
    // A second stream carries four float4 columns per placed mesh.
    const columns = ["axisX","axisY","axisZ","origin"];
    const instance = columns.map(key => ["vec4","place_"+key]);
    const vert = `${io("in",[...attributes,...instance])}
${io("out",varying)}
${spec.vertex ?? ""}
${spec.vertexChunks?.map(k => library[k]).join("\n") ?? ""}
${spec.form}
${library.airVertex}
void main() {
  mat4 modelToWorld = mat4(${instance.map(([,key]) => key).join(",")});
${varying.filter(([, ,src]) => src).map(([,to,src]) => `  ${to} = ${src};`).join("\n")}
${spec.place}
  vec4 eye = worldToView * vec4(vWorld,1.);
  vAir = paintFogCoord(worldToView,eye.xyz);
  gl_Position = viewToClip * eye;
}`;
    const pass = pair(name,attributes,varying,vert,{...spec,outputs:{colorOut:"rgba8"}});
    pass.description.instance = instance;
    materials.push(pass);
  }
  return materials;
}
