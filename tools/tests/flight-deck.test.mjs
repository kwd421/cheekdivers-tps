import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the complete cabin stays within its geometry budget and retains the interactive mounts", () => {
  // Draco leaves the counts and mount transforms in the GLB header.
  // Charge the whole room, independent of frustum culling and draw passes.
  const bytes = readFileSync(new URL("../../dist/assets/props/bread.glb", import.meta.url));
  const { accessors, meshes, nodes } = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  let triangles = 0, draws = 0;
  for (const { mesh } of nodes) {
    if (mesh === undefined) continue;
    for (const { attributes, indices, mode = 4 } of meshes[mesh].primitives) {
      draws++;
      assert.equal(mode, 4);
      const vertices = accessors[attributes.POSITION].count;
      for (const channel of ["NORMAL", "COLOR_0", "TEXCOORD_0", "TEXCOORD_1"]) {
        assert.equal(accessors[attributes[channel]]?.count, vertices, meshes[mesh].name + " " + channel);
      }
      triangles += (indices === undefined ? vertices : accessors[indices].count) / 3;
    }
  }
  assert.ok(draws <= 20, `static cabin has ${draws} draw primitives`);
  assert.ok(triangles > 0 && triangles <= 50_000, `static cabin has ${triangles} triangles`);
  const anchors = nodes.filter(n => n.mesh === undefined).map(n => n.name);
  for (const name of ["Issue", "Route", "Orrery", "Slate",
    ...[0, 1, 2, 3, 4, 5].map(i => "Rack" + i),
    ...[1, 2, 3, 5, 7, 8, 9].map(i => "Scope" + i)]) {
    assert.equal(anchors.filter(n => n === name).length, 1, name);
  }
});
