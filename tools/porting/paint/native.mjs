// Optional offline translation. Never download SDKs or invoke these tools
// during the game build. Preserve descriptor numbers in Metal output.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function translate(root, names) {
  const dir = path.join(root, "native");
  fs.mkdirSync(dir);
  for (const name of names) for (const stage of ["vert","frag"]) {
    const src = name+"."+stage, base = path.join(dir,src);
    const temp = base+".raw.spv", binary = base+".spv";
    execFileSync("glslang", ["-V",path.join(root,"mesh","device",src),"-o",temp]);
    execFileSync("spirv-opt", ["--eliminate-dead-code-aggressive",temp,"-o",binary]);
    execFileSync("spirv-val", [binary]);
    fs.unlinkSync(temp);
    execFileSync("spirv-cross", [binary,"--hlsl","--shader-model","50","--output",base+".hlsl"]);
    execFileSync("spirv-cross", [binary,"--msl","--msl-version","22000","--msl-decoration-binding",
      "--rename-entry-point","main","paint_"+name+"_"+stage,stage,"--output",base+".metal"]);
  }
}
