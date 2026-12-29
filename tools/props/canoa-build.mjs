// Reproduce from the user-supplied Canoa v6 layer pack, without the game.
// node tools/props/canoa-build.mjs PATH_TO_UNZIPPED_PACK [output.glb]
import { writeFile } from "node:fs/promises";
import { createCanvas, ImageData } from "@napi-rs/canvas";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { assemble } from "./canoa-surface.mjs";
import { face, headwear } from "./canoa-head.mjs";
import { skeleton, sailor } from "./canoa-sailor.mjs";
import { canoaMotion } from "./canoa-motion.mjs";

// GLTFExporter in Node, following tools/export-world.mjs.
globalThis.ImageData = ImageData;
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
skeleton();
sailor();
face();
headwear();
const scene = assemble(), mesh = scene.getObjectByName("Canoa");
const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: canoaMotion(mesh) });
const { width, height } = mesh.material.map.image;
const triangles = scene.children.reduce((n,m) => n+m.geometry.index.count/3,0);
console.log(triangles, "triangles,", mesh.skeleton.bones.length, "bones,", width, "x", height, "atlas,", glb.byteLength, "bytes");
await writeFile(process.argv[3] || new URL("../../dist/assets/props/canoa.glb", import.meta.url), Buffer.from(glb));
