import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import dracoWrapper from "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?raw";
import dracoWasm from "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm";

// Every GLB loads through this: a Draco-compressed mesh decodes with the
// decoder bundled into game.js (the build inlines every asset, so it cannot
// fetch the decoder files the way DRACOLoader normally does).
class BundledDracoLoader extends DRACOLoader {
  _loadLibrary(url, responseType) {
    return Promise.resolve(responseType === "arraybuffer" ? dracoWasm.slice().buffer : dracoWrapper);
  }
}
let draco = null;
export function gltfLoader() {
  draco ||= new BundledDracoLoader();
  return new GLTFLoader().setDRACOLoader(draco);
}
