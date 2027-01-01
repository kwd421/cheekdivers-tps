// node tools/porting/export-paint.mjs --out <empty folder> [--native]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildSync } from "esbuild";
import { outputFolder, compileKit } from "./paint/assembly.mjs";
import { trees } from "./paint/trees.mjs";
import { fixture, sheet } from "./paint/fixture.mjs";
import { COLOR_GRADES, DEFAULT_COLOR_GRADE } from "../../dist/js/content/look/color-grade.js";

const template = file => fileURLToPath(new URL("./paint/"+file, import.meta.url));
const textFile = file => fs.readFileSync(template(file), "utf8");
const project = `config_version=5
[application]
config/name="Paint · River"
run/main_scene="res://godot/paint.tscn"
[display]
window/size/viewport_width=1152
window/size/viewport_height=648
[rendering]
renderer/rendering_method="mobile"
`;
const scene = `[gd_scene load_steps=2 format=3]
[ext_resource type="Script" path="render.gd" id="1"]
[node name="Paint" type="Node"]
script = ExtResource("1")
`;

// Keep the editable modules and relative imports. Ask the resolver which
// files are needed, and never include a game host or a package dependency.
function sources(write) {
  const root = template("../../..");
  const {metafile} = buildSync({
    absWorkingDir:root, entryPoints:["tools/porting/paint/inputs.mjs","tools/porting/paint/rebuild.mjs"],
    format:"esm", bundle:true, platform:"node", outdir:"source", write:false, metafile:true,
  });
  for (const file of Object.keys(metafile.inputs).sort()) {
    if (!/^(?:dist\/js\/|tools\/porting\/paint\/)[\w./-]+\.m?js$/.test(file) || file.split("/").includes(".."))
      throw Error("Expected a standalone module, received "+file);
    const bytes = fs.readFileSync(path.join(root,file));
    if (file === "dist/js/content/look/paint.js") {
      write("paint.js",bytes);
      write("source/"+file,'export * from "../../../../../paint.js";\n');
    } else write("source/"+file,bytes);
  }
  write("inputs.mjs",'export * from "./source/tools/porting/paint/inputs.mjs";\n');
  write("rebuild.mjs",'import { rebuild } from "./source/tools/porting/paint/rebuild.mjs";\nrebuild(import.meta.url);\n');
  write("terrain.mjs",'import { rebuild } from "./source/tools/porting/paint/rebuild.mjs";\n'+
    'export const buildRiver = map => rebuild(import.meta.url, map);\n');
  write("package.json",JSON.stringify({private:true,type:"module"})+"\n");
}

export function exportPaint(out, {native = false} = {}) {
  const put = outputFolder(out);
  const originals = [];
  function write(file, data) {
    put(file,data);
    originals.push(file);
  }

  sources(write);
  const viewer = buildSync({entryPoints:[template("webgl.js")], platform:"browser", format:"iife",
    bundle:true, globalName:"PaintPreview", write:false, treeShaking:true, legalComments:"none"});
  write("viewer.txt",textFile("view.html")+"\n<script>\n"+viewer.outputFiles[0].text);
  const {defaults,frames,textures,...sizes} = fixture();
  const manifest = {
    format:"paint-kit", version:1, axes:"right handed, +Y up, metres, XZ ground, camera looks down -Z",
    matrices:"column-major", data:"linear sRGB or raw data, little-endian, row 0 at v=0, largest mip first",
    screen:"lower-left pixel centres, positive view depth, straight alpha, sRGB display",
    grade:COLOR_GRADES[DEFAULT_COLOR_GRADE], ...sizes, defaults, frames,
    textures:{}, originals,
  };
  for (const [key, {bytes,...info}] of Object.entries(textures)) {
    const file = "textures/"+key+"."+info.format;
    write(file,bytes);
    manifest.textures[key] = {file,...info};
  }
  Object.assign(manifest.textures,trees(write,sheet));
  for (const file of ["specimen.mjs","metal.mjs","Field.swift"]) write("examples/"+file,textFile(file));
  write("examples/bend.mjs",textFile("bend.mjs.in"));
  write("project.godot",project);
  write("godot/paint.tscn",scene);
  for (const file of ["render.gd","data.gd","draws.gd","trees.gd","materials.gd","river.gd","field.gd","field.tscn"])
    write("godot/"+file,textFile(file));
  for (const dir of ["glsl","grove","mesh","probe","textures","examples","source"]) write(dir+"/.gdignore","");
  write("README.md",textFile("../../../docs/porting/paint.md"));
  return compileKit(out,put,manifest,native);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {values} = parseArgs({options: {out:{type:"string"}, native:{type:"boolean"}}});
  const kit = exportPaint(values.out,values);
  console.log("Wrote",kit.format,kit.version,"to",path.resolve(values.out));
}
