// Only the native sample needs mesh data. Write the field's procedural
// crowns once, without an engine dependency in either shader library.
import { createCanvas } from "@napi-rs/canvas";
import { fieldTrunk, treeModelVariants } from "../../../dist/js/view/world/geometry/tree-models.js";
import { leafClumpTexture } from "../../../dist/js/engine/render/leaf-cards.js";

function leafSheet(kind) {
  // The browser painter requests its own <canvas> synchronously.
  const saved = Object.getOwnPropertyDescriptor(globalThis,"document");
  try {
    globalThis.document = {createElement: name => {
      if (name === "canvas") return createCanvas(1,1);
      throw Error("Unsupported element " + name);
    }};
    return leafClumpTexture(kind).image;
  } finally {
    if (saved) Object.defineProperty(globalThis,"document",saved);
    else delete globalThis.document;
  }
}

function mesh(geometry, name, store) {
  const count = geometry.attributes.position.count;
  const columns = {};
  const pieces = [];
  let offset = 0;
  function add(key, data, size, type = "f32") {
    const bytes = Buffer.from(data.buffer,data.byteOffset,data.byteLength);
    columns[key] = {type,offset,size,bytes:bytes.length};
    pieces.push(bytes);
    offset += bytes.length;
  }
  for (const [key, attr] of Object.entries(geometry.attributes)) {
    if (attr.count !== count || !(attr.array instanceof Float32Array)) throw Error(name + " " + key);
    add(key, attr.array, attr.itemSize);
  }
  if (geometry.index) add("index",Int32Array.from(geometry.index.array),1,"i32");
  const file = "grove/"+name+".bin";
  store(file,Buffer.concat(pieces));
  return {file,count,columns};
}

export function trees(write, texture) {
  const grove = {};
  for (const kind of ["cedar","oak"]) {
    const image = leafSheet(kind);
    const {bytes,...format} = texture(image);
    const file = "grove/"+kind+".rgba8";
    write(file,bytes);
    grove[kind] = {
      leaves:{file,...format},
      wood:mesh(fieldTrunk(0,kind === "cedar"),kind+"-trunk",write),
      variants:treeModelVariants(kind).map((g,i) => mesh(g,kind+"-"+i,write)),
    };
  }
  write("grove/models.json",JSON.stringify(grove,null,2)+"\n");
  return Object.fromEntries(Object.entries(grove).map(([k,v]) => [k,{...v.leaves,meshOnly:true}]));
}
