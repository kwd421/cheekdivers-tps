// What every bundle of the game takes from esbuild, whoever builds it
// (build.mjs): the three patches, "?raw"
// imports, the garbage-free Math.hypot and the defines. Kept here because
// importing build.mjs would run the build.
import { gzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { RIG_FACES } from "../dist/js/content/actors/rig-faces.js";
import { packWebRig } from "./rig/pack-rig.mjs";
import { threeWebGL } from "./three-webgl.mjs";

// "file?raw" imports the file's text (the Draco decoder wrapper).
export const rawText = {
  name: "raw-text",
  setup(context) {
    context.onResolve({ filter: /\?raw$/ }, async (args) => {
      const found = await context.resolve(args.path.slice(0, -4), { resolveDir: args.resolveDir, kind: args.kind });
      return { path: found.path, namespace: "raw-text" };
    });
    context.onLoad({ filter: /.*/, namespace: "raw-text" }, async (args) => ({ contents: await readFile(args.path, "utf8"), loader: "text" }));
  },
};

// "file?gzip" is still a hashed asset. Its .gz suffix travels with the
// URL so a rig can be served from a plain static folder without encoding
// headers. Keep the authored file and the porting tools byte-for-byte raw.
const gzipFile = {
  name: "gzip-file",
  setup(context) {
    // A pair of "?rig" imports share one layout. A rebuild sees both new
    // inputs, even if the artist only changed the point buffer.
    const rigs = new Map();
    const characters = fileURLToPath(new URL("../dist/assets/characters/", import.meta.url));
    context.onStart(() => { rigs.clear(); });
    context.onResolve({ filter: /\.(json|bin)\?rig$/ }, async args => {
      const found = await context.resolve(args.path.slice(0, -4), { resolveDir: args.resolveDir, kind: args.kind });
      if (found.errors.length) return { errors: found.errors };
      return { path: found.path + (found.path.endsWith(".bin") ? ".gz" : ""), namespace: "web-rig" };
    });
    context.onLoad({ filter: /.*/, namespace: "web-rig" }, async args => {
      const base = args.path.replace(/\.(json|bin\.gz)$/, ""), watchFiles = [base + ".json", base + ".bin"];
      const profile = RIG_FACES[relative(characters, base).replaceAll("\\", "/")];
      if (profile?.topology) watchFiles.push(fileURLToPath(new URL("./rig/" + profile.topology, import.meta.url)));
      if (!rigs.has(base)) rigs.set(base, Promise.all(watchFiles.map(file => readFile(file)))
        .then(([json, bin, topology]) => packWebRig(JSON.parse(json), bin, profile, topology && JSON.parse(topology))));
      const { data, bin } = await rigs.get(base);
      return args.path.endsWith(".gz")
        ? { contents: gzipSync(bin), loader: "file", watchFiles }
        : { contents: JSON.stringify(data), loader: "json", watchFiles };
    });
    context.onResolve({ filter: /\?gzip$/ }, async args => {
      const found = await context.resolve(args.path.slice(0, -5), { resolveDir: args.resolveDir, kind: args.kind });
      if (found.errors.length) return { errors: found.errors };
      return { path: found.path + ".gz", namespace: "gzip-file" };
    });
    context.onLoad({ filter: /.*/, namespace: "gzip-file" }, async args => {
      const path = args.path.slice(0, -3);
      return { contents: gzipSync(await readFile(path)), loader: "file", watchFiles: [path] };
    });
  },
};

// Node uses the self-contained module in engine/physics.js. Browser
// bundles share Jolt's own separate wasm file, emitted under a content
// hash by esbuild. Both the main thread and a worker resolve it relative
// to the game (no absolute host, script tag or document needed).
const browserJolt = {
  name: "jolt-asset",
  setup(context) {
    context.onResolve({ filter: /^jolt-physics\/wasm-compat$/ }, ({ path }) => ({ path, namespace: "jolt-asset" }));
    context.onLoad({ filter: /.*/, namespace: "jolt-asset" }, () => ({
      resolveDir: context.initialOptions.absWorkingDir || process.cwd(),
      contents: `import init from "jolt-physics/wasm";
        import url from "jolt-physics/jolt-physics.wasm.wasm";
        export default () => init({ locateFile: () => url });`,
    }));
  },
};
export const gamePlugins = [rawText, gzipFile, threeWebGL, browserJolt];

// developmentFeatures: the dev API (build.mjs --dev-api).
export function gameDefine(developmentFeatures) {
  return {
    "globalThis.__REEDLINE_DEV_API__": JSON.stringify(developmentFeatures),
    // three's DRACOLoader builds default decoder URLs from import.meta.url at load.
    "import.meta.url": JSON.stringify("https://reedline.invalid/"),
  };
}

// Every Math.hypot in the bundles is the engine's garbage-free one.
export const gameInject = ["dist/js/engine/lib/math/hypot.js"];

// Draco stays embedded. Jolt ships its own .wasm.wasm. The node-only import its
// loader names but never runs in a browser.
export const gameWasmLoader = { ".wasm": "binary", ".wasm.wasm": "file" };
export const gameExternal = ["node:module"];
