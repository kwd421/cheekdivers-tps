// An offline entry point in the exported kit. No game host, bundler or
// native image decoder are needed to recolour the original prepared world.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import * as paint from "../../../dist/js/content/look/paint.js";
import { PAPER, SKY_WASH, SURFACE_STOPS } from "./inputs.mjs";
import { replaceRiver } from "./terrain.mjs";
import { compileKit, outputFolder } from "./assembly.mjs";

function validate(key, baseline, edited) {
  if (typeof baseline === "number" && Number.isFinite(edited)) return;
  if (typeof baseline === "string" && /^#[\da-f]{6}$/i.test(edited)) return;
  if (baseline && edited && typeof baseline === "object" && typeof edited === "object") {
    if (Array.isArray(baseline) === Array.isArray(edited) &&
        isDeepStrictEqual(Object.keys(baseline).sort(), Object.keys(edited).sort())) {
      for (const [name,value] of Object.entries(baseline)) validate(key+"."+name,value,edited[name]);
      return;
    }
  }
  throw Error("Unexpected value shape for "+key);
}

export function rebuild(entry, terrain) {
  const {values} = parseArgs({options:{out:{type:"string"},native:{type:"boolean"}}});
  const source = path.dirname(fileURLToPath(entry));
  const manifest = JSON.parse(fs.readFileSync(path.join(source,"paint.json"),"utf8"));

  for (const [key,pigment] of Object.entries({...paint,PAPER,SKY_WASH,SURFACE_STOPS})) validate(key,manifest.profile[key],pigment);
  for (const key of ["CURRENT","RIVER_PASSES"])
    if (!isDeepStrictEqual(manifest.profile[key],paint[key])) throw Error("The prepared scene expects the original "+key);

  const replacements = new Map();
  if (terrain) {
    for (const [key, {bytes, ...spec}] of Object.entries(replaceRiver(manifest,terrain))) {
      const item = manifest.textures[key];
      Object.assign(item,spec);
      replacements.set(item.file,bytes);
    }
  }
  const write = outputFolder(values.out);
  const originals = new Set(manifest.originals);
  delete manifest.textures.tints; // generated from the current colour stops
  for (const tex of Object.values(manifest.textures))
    if (!originals.has(tex.file)) throw Error("Unlisted input "+tex.file);
  for (const file of originals) {
    if (file.split("/").some(part => !/^[a-zA-Z0-9_.-]+$/.test(part) || part === "." || part === ".."))
      throw Error("Invalid input path "+file);
    const input = path.join(source,file);
    if (fs.realpathSync(input) !== input) throw Error("Unexpected symlink "+file);
    write(file,replacements.get(file) ?? fs.readFileSync(input));
  }
  compileKit(values.out,write,manifest,!!values.native);
  console.log("Wrote",manifest.format,manifest.version,"to",path.resolve(values.out));
}
