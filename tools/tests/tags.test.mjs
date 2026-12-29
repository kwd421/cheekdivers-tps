// node tools/tests/tags.test.mjs
// TagRegistry: tag/name lookups, tag removal, and full removal.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const { TagRegistry } = await import(new URL(root + "/engine/core/tags.js", import.meta.url));

const t = new TagRegistry();
const wall = t.add({ x: 1 }, ["wall"]);
const door = t.add({ x: 2 }, ["door", "locked", null], "RANGER POST 문");
const crate = t.add({ x: 3 }, ["crate"], "물자 보관함");

assert.ok(t.hasTag(door, "locked"));
assert.ok(!t.hasTag(wall, "door"));
assert.deepEqual([...t.findByTag("door")], [door]);
assert.equal(t.findByTag("nothing").size, 0);
assert.equal(t.findByName("RANGER POST 문"), door);
assert.equal(t.findByName("없음"), null);
assert.equal(t.name(crate), "물자 보관함");
assert.deepEqual(t.tags(door).sort(), ["door", "locked"]);

t.removeTag(door, "locked");
assert.ok(!t.hasTag(door, "locked"));
assert.equal(t.findByTag("locked").size, 0);

t.remove(crate);
assert.equal(t.findByTag("crate").size, 0);
assert.equal(t.findByName("물자 보관함"), null);
assert.deepEqual(t.tags(crate), []);
console.log("tags ok");
