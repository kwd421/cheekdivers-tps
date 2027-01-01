// The game exporter and the exported kit run exactly the same compiler.
import fs from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { RAMP_WIDTH, rampBytes } from "../../../dist/js/engine/render/actors/toon-tints.js";
import { setClimate } from "./climate.mjs";
import { library, stages } from "./library.mjs";
import { compilePass, passes, triangles } from "./programs.mjs";
import { materials } from "./materials.mjs";
import { spatial } from "./spatial.mjs";
import { fieldSwatches, samplerSources } from "./slots.mjs";
import { translate } from "./native.mjs";
import * as inputs from "./inputs.mjs";

export function outputFolder(out) {
  if (!out?.trim()) throw Error("Pass --out <empty folder>");
  fs.mkdirSync(out,{recursive:true});
  if (fs.readdirSync(out).length) throw Error("Choose an empty output directory");
  return (file, data) => {
    const target = path.join(out,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,data,{flag:"wx"});
  };
}

// A Godot project's export filters can drop non-resource files. Package only
// what the two demo scenes read. The source folders stay outside res://.
function godotData(read, write, manifest, resources) {
  const files = new Set(["paint.json","probe/device/full.vert",...resources]);
  for (const pass of manifest.passes) files.add("probe/device/"+pass.name+".frag");
  for (const name of ["bank","layer"])
    for (const stage of ["vert","frag"]) files.add("mesh/device/"+name+"."+stage);
  const entries = [...files].map(file => {
    const bytes = read(file);
    const block = deflateSync(bytes,{level:2}).toString("base64");
    return `${JSON.stringify(file)}: [${bytes.length}, PackedByteArray("${block}")]`;
  });
  write("godot/land.tres", '[gd_resource type="Resource" format=3]\n\n[resource]\nmetadata/files = {\n'+entries.join(",\n")+"\n}\n");
}

export function compileKit(out, write, manifest, native) {
  const source = {vertex:triangles.webgl,mesh:{}}, payload = {};
  const profile = Object.fromEntries(Object.keys(inputs).sort().filter(k => typeof inputs[k] !== "function").map(k => [k, inputs[k]]));
  Object.assign(manifest, {profile, stages, samplerSources, mesh:{}, passes:[], native});
  Object.assign(manifest.defaults,fieldSwatches());
  const read = file => fs.readFileSync(path.join(out,file));
  setClimate(manifest,read(manifest.textures.noise.file));
  const resources = manifest.originals.filter(file => /^(?:textures|grove)\//.test(file) && !file.endsWith("/.gdignore"));
  // Regenerate this one-row lookup when the palette is edited. The
  // other rows of the game texture belong to actors and machinery.
  const file = "textures/tints.rgba8";
  write(file,rampBytes({surface:inputs.SURFACE_STOPS}));
  manifest.textures.tints = {file, width:RAMP_WIDTH, height:1, levels:1, repeat:false, format:"rgba8"};
  resources.push(file);
  for (const file of resources) payload[file] = read(file).toString("base64");
  for (const [name,body] of Object.entries(library)) write("glsl/"+name+".glsl",body);
  for (const program of materials()) {
    const {name} = program.description;
    manifest.mesh[name] = program.description;
    source.mesh[name] = [program.webglVertex,program.webgl];
    for (const platform of ["webgl","device"]) {
      write(`mesh/${platform}/${name}.vert`,program[platform+"Vertex"]);
      write(`mesh/${platform}/${name}.frag`,program[platform]);
    }
  }
  if (native) translate(out,Object.keys(manifest.mesh));
  for (const p of passes(manifest)) {
    const shader = compilePass(p,{...manifest.defaults,...manifest.frames.noon,targetSize:p.size});
    manifest.passes.push({...shader.description,targets:Object.keys(p.outputs)});
    source[p.name] = shader.webgl;
    for (const platform of ["webgl","device"]) write(`probe/${platform}/${p.name}.frag`,shader[platform]);
  }
  for (const [platform,body] of Object.entries(triangles)) write(`probe/${platform}/full.vert`,body);
  write("paint.json",JSON.stringify(manifest,null,2)+"\n");
  spatial(write,manifest.textures);
  godotData(read,write,manifest,resources);
  const args = [manifest,source,payload].map(value => JSON.stringify(value).replaceAll("<","\\u003c"));
  write("index.html",read("viewer.txt")+"\nPaintPreview.openPreview("+args.join(",")+");\n</script>\n</html>\n");
  return manifest;
}
