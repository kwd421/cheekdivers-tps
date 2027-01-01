// From an exported kit made with --native, run this example on Apple
// silicon with Node 24, Xcode and the Metal toolchain. No npm dependencies.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { meshValues, specimen } from "./specimen.mjs";

const {values} = parseArgs({options:{out:{type:"string"}}});
if (!values.out?.trim()) throw Error("Use node examples/metal.mjs --out <empty folder>");
const out=path.resolve(values.out);
const example=path.dirname(fileURLToPath(import.meta.url)), root=path.dirname(example);
const read=file=>fs.readFileSync(path.join(root,file));
const kit=JSON.parse(read("paint.json"));
if (!kit.native) throw Error("Rebuild this kit with --native first");
if (process.platform !== "darwin") throw Error("The Metal example requires macOS");
fs.mkdirSync(out,{recursive:true});
if (fs.readdirSync(out).length) throw Error("Choose an empty output folder");
const work=fs.mkdtempSync(path.join(tmpdir(),"field-metal-"));
const local=file=>path.join(work,file);
const save=(file,data)=>fs.writeFileSync(local(file),data,{flag:"wx"});
const run=(...args)=>execFileSync("xcrun",["--sdk","macosx",...args],{stdio:"inherit",cwd:work});

function block(layout, data) {
  const bytes=Buffer.alloc(layout.bytes);
  for (const [key,{type,width,count,offset}] of Object.entries(layout.uniforms)) {
    const items=Array.isArray(data[key]) ? data[key] : [data[key]];
    if (items.length>width*count || items.length%width) throw Error("Invalid size for "+key);
    for (let i=0;i<items.length;i++) {
      const value=Number(items[i]);
      if (!Number.isFinite(value)) throw Error("Missing or invalid value for "+key);
      if (type==="bool" || type==="int") bytes.writeInt32LE(value,offset+4*i);
      else bytes.writeFloatLE(value,offset+4*i);
    }
  }
  return bytes;
}

try {
  const scene=specimen(kit,read);
  const items=scene.map(({vertices,indices,...layout},i)=>{
    save(i+".vertices",vertices);
    save(i+".indices",indices);
    return {...layout,count:indices.length};
  });
  save("scene.json",JSON.stringify(items));
  const objects=[];
  for (const name of new Set(items.map(item=>item.name))) {
    const desc=kit.mesh[name];
    for (const [tag,frame] of Object.entries(kit.frames)) {
      const input=meshValues(kit,frame,true);
      save(name+"-"+tag+".vert",block(desc.vertex,input));
      save(name+"-"+tag+".frag",block(desc,input));
    }
    for (const stage of ["vert","frag"]) {
      const file=name+"."+stage;
      const src=path.join(root,"native",file+".metal");
      run("metal","-Werror","-std=macos-metal2.2","-c",src,"-o",file+".air");
      objects.push(file+".air");
    }
  }
  run("metallib",...objects,"-o","field.metallib");
  run("swiftc","-O",path.join(example,"Field.swift"),"-o","Field");
  execFileSync(local("Field"),[root,out],{cwd:work,stdio:"inherit"});
} finally {
  fs.rmSync(work,{recursive:true,force:true});
}
