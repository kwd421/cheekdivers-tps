import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Scene } from "three";
import { prepareRuntimeObjects } from "../../dist/js/view/core/runtime-objects.js";

// A page that records what is drawn on each canvas. As in a browser, an SVG
// read as an image shows nothing of the files it names inside.
const drawn = [];
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({ drawImage: image => drawn.push(image) },
  { get: (ctx, name) => ctx[name] ?? (() => {}), set: () => true }) }) };
let missing = null, silent = null;
globalThis.Image = class {
  naturalWidth = 128;
  naturalHeight = 64;
  async decode() {
    if (this.src === silent) await new Promise(() => {}); // a server that never answers
    await new Promise(done => setTimeout(done, 5));
    if (this.src === missing) throw new Error("no such file");
    assert.ok(!decodeURIComponent(this.src).includes("<image"), "a picture file named inside an SVG is never shown");
  }
};

const { groundItem } = await import("../../dist/js/view/world/geometry/ground-items.js");
const { ITEMS } = await import("../../dist/js/content/inventory/items.js");
const { itemArt } = await import("../../dist/js/ui/inventory/icons.js");

test("every item's own picture is on its floor card before the loading screen goes", async t => {
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => wait(fn, ms > 1000 ? 50 : ms, ...args));
  const kinds = Object.keys(ITEMS), pictured = kinds.filter(itemArt);
  assert.ok(pictured.length > 20);
  missing = itemArt(pictured.at(-1));
  silent = itemArt(pictured[0]);
  assert.notEqual(missing, silent);
  const gone = kind => itemArt(kind) === missing || itemArt(kind) === silent;
  const lost = kinds.filter(kind => itemArt(kind) && gone(kind)).length, warnings = [], warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  const scene = new Scene(), ready = prepareRuntimeObjects(scene, new Group());
  assert.equal(drawn.length, 0);
  await ready; // raid-render-warmup.js draws after this
  console.warn = warn;
  for (const kind of pictured) if (!gone(kind)) assert.ok(drawn.some(image => image.src === itemArt(kind)), kind);
  assert.equal(drawn.length, kinds.length - lost, "one picture a card, made once");
  assert.equal(warnings.length, lost, "a picture that fails is told, and its card still comes");
  const card = groundItem(scene, 0, 0, 0, { kind: "bandage" });
  assert.equal(card.cardSlots.size, 1, "all cards on one page: one batch");
  assert.equal(drawn.length, kinds.length - lost, "a drop draws nothing new");
});
