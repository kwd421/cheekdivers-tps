// Node loader hooks for the tests: the build turns asset imports (art, models,
// sounds) into bundle files (build.mjs loader); under Node they become their file URL.
// The other build loaders are matched too: JSON (map documents) as its data,
// `?raw` as text and .wasm as bytes.
import fs from "node:fs";
const ASSET = /\.(png|jpe?g|webp|glb|bin|mp3|wav|mp4)$/i;
const file = (url) => { const u = new URL(url); u.search = ""; return u; };
export async function load(url, context, next) {
  const { pathname, search } = new URL(url);
  const module = (source) => ({ format: "module", source, shortCircuit: true });
  if (search === "?raw") return module(`export default ${JSON.stringify(fs.readFileSync(file(url), "utf8"))};`);
  if (ASSET.test(pathname)) return module(`export default ${JSON.stringify(url)};`);
  if (/\.wasm$/i.test(pathname))
    return module(`export default Uint8Array.from(atob(${JSON.stringify(fs.readFileSync(file(url)).toString("base64"))}), (c) => c.charCodeAt(0));`);
  if (/\.json$/i.test(pathname) && !context.importAttributes?.type) return module(`export default ${fs.readFileSync(file(url), "utf8")};`);
  return next(url, context);
}

// Mirror game-bundle's paired ?rig imports in tests that actually preload
// a dressed actor. Don't simplify a character on every unrelated import.
// The loader and the test run on separate threads, so replace the layout
// and serve its matching points together in the test's own module graph.
export async function installRigAssets(t, { rig, bin: url }) {
  const { packWebRig } = await import("../rig/pack-rig.mjs");
  const { RIG_FACES } = await import("../../dist/js/content/actors/rig-faces.js");
  const root = new URL("../../dist/assets/characters/", import.meta.url);
  if (!url.startsWith(root.href) || !url.endsWith(".bin?rig")) throw new Error("Expected a character ?rig pair");
  const profile = RIG_FACES[url.slice(root.href.length, -".bin?rig".length)];
  const topology = profile?.topology && JSON.parse(await fs.promises.readFile(new URL("../rig/" + profile.topology, import.meta.url)));
  const { data, bin } = await packWebRig(rig, await fs.promises.readFile(file(url)), profile, topology);
  const original = { ...rig }, fetch = globalThis.fetch;
  Object.assign(rig, data);
  t.after(() => {
    for (const key of Object.keys(rig)) if (!Object.hasOwn(original, key)) delete rig[key];
    Object.assign(rig, original);
  });
  t.mock.method(globalThis, "fetch", async (request, init) =>
    String(request?.url ?? request) === url ? new Response(bin) : fetch(request, init));

  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const { Texture, TextureLoader } = await import("three");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const saved = ["self", "document"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  globalThis.self = globalThis;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  t.mock.method(TextureLoader.prototype, "loadAsync", async url => new Texture(await loadImage(await fs.promises.readFile(file(url)))));
  t.mock.method(GLTFLoader.prototype, "loadAsync", async function (url) {
    return this.parseAsync(Uint8Array.from(await fs.promises.readFile(file(url))).buffer, "");
  });
}
