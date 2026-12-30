import test from "node:test";
import assert from "node:assert/strict";
import { Color, Group, Mesh, PlaneGeometry, ShaderLib, ShaderMaterial } from "three";
import { animeRealism, gouache } from "../../dist/js/engine/core/scene-look.js";
import { shaderTime } from "../../dist/js/engine/render/shader-basics.js";
import { attachOutlines } from "../../dist/js/engine/render/actors/outline.js";
import { WorldVisibility } from "../../dist/js/view/game/visibility.js";
import { RenderSystem } from "../../dist/js/view/core/renderer.js";
import { treeBatch } from "../../dist/js/view/world/geometry/landscape.js";
import { fieldContact, meadowLight } from "../../dist/js/view/world/ground-paint.js";
import { fieldTrunk, treeModelVariants, crownMaterial, treeImpostors } from "../../dist/js/view/world/geometry/tree-models.js";

test("tree crowns share their live shape with their distant cards and shadow casters", () => {
  const color = new Color(0x658647);
  const oak = treeImpostors("oak", color).geometries[0], cedar = treeImpostors("cedar", color).geometries[0];
  assert.notEqual(oak.material.customProgramCacheKey(), cedar.material.customProgramCacheKey());
  for (const kind of ["oak", "cedar"]) {
    const near = crownMaterial(kind, color), far = treeImpostors(kind, color).geometries[0];
    for (const material of [near.fill, near.depth, far.material, far.depth]) {
      const shader = { ...(material.isMeshDepthMaterial ? ShaderLib.depth : ShaderLib.toon), uniforms:{} };
      material.onBeforeCompile(shader, null);
      assert.equal(shader.uniforms.animeRealism, animeRealism);
      assert.equal(shader.uniforms.gouache, gouache);
      assert.equal(shader.vertexShader.match(/uniform bool gouache;/g)?.length, 1);
      assert.match(shader.vertexShader, /if \(animeRealism \|\| gouache\)/);
      assert.equal(shader.uniforms.foliageTime, material === near.fill ? shaderTime : undefined);
      assert.equal(shader.fragmentShader.includes("sprayUv.x +="), material === near.fill);
      assert.equal(shader.fragmentShader.includes("dot(core,core)"), kind === "oak" && (material === near.fill || material === near.depth));
      assert.equal(shader.fragmentShader.includes("vBough.xyz"), !material.isMeshDepthMaterial);
      assert.equal(shader.vertexShader.match(/uniform bool animeRealism;/g)?.length, 1);
      assert.ok(shader.vertexShader.includes("instanceMatrix[0].xz"));
      assert.ok(shader.vertexShader.includes("treeGrowth("));
      assert.equal(shader.vertexShader.includes("attribute vec4 crownFork;"),
        kind === "oak" && (material === near.fill || material === near.depth));
      const distant = material === far.material || material === far.depth;
      assert.equal(shader.vertexShader.includes("attribute vec4 cardTop;"), distant);
      assert.equal(shader.fragmentShader.includes("texture2D(map, vCardTop.xy)"), distant);
      assert.ok(shader.vertexShader.indexOf("vCrown = vec2(tip") < shader.vertexShader.indexOf("#include <project_vertex>"));
      if (!material.isMeshDepthMaterial) assert.ok(shader.fragmentShader.includes("#define TOON_FOLIAGE"));
    }
  }
});

test("a distant crown keeps one quad and one atlas, with separate side and top views", () => {
  for (const kind of ["oak", "cedar", "leaf", "pine"]) {
    const variants = treeImpostors(kind, new Color(0x658647)).geometries;
    const atlas = variants[0].material.map, { width, height } = atlas.image;
    assert.equal(width, 256 * (variants.length + 1));
    assert.equal(height, 256);
    const tiles = new Set();
    for (const [i, { geometry, material, depth }] of variants.entries()) {
      assert.equal(material.map, atlas);
      assert.equal(depth.map, atlas);
      assert.equal(geometry.index.count, 6);
      const { uv, cardTop } = geometry.attributes;
      assert.ok(Math.abs(uv.getX(0) * width - i * 256) < .001);
      assert.ok(Math.abs(uv.getX(1) * width - (i + 1) * 256) < .001);
      const x = cardTop.getX(0) * width, y = cardTop.getY(0) * height;
      assert.ok(x >= width - 192 && x <= width - 64 && y >= 64 && y <= height - 64);
      // A corner rotated 45 degrees must stay inside its 128 px tile.
      assert.ok(Math.abs(cardTop.getZ(0) * width * Math.SQRT2 - 64) < .001);
      assert.ok(Math.abs(cardTop.getW(0) * height * Math.SQRT2 - 64) < .001);
      tiles.add(x + "/" + y);
    }
    assert.equal(tiles.size, variants.length);
  }
});

test("a material without a canopy cut keeps its own projection shader", () => {
  const root = new Group(), plane = new Mesh(new PlaneGeometry(), new ShaderMaterial());
  root.add(plane);
  const view = new WorldVisibility({ root });
  // The portal uses project_vertex but has no common chunk for world varyings.
  const shader = { uniforms: {}, vertexShader: "#include <project_vertex>", fragmentShader: "void main(){}" };
  plane.material.onBeforeCompile(shader);
  assert.equal(shader.vertexShader, "#include <project_vertex>");
  assert.deepEqual(shader.uniforms, {});
  view.dispose();
});

test("oak forks, bark, depth and cut outlines share a live shape without moving the collider", () => {
  const root = new Group(), tree = { x: 7, y: .25, z: -3, rot: .64, s: 1.2 };
  const make = look => treeBatch(root, [tree], "#536f39", false, { look }).trunk;
  const trunk = make("canopy"), sibling = make("canopy"), plain = make("model");
  assert.deepEqual(trunk.userData.collisionInstances, plain.userData.collisionInstances);
  assert.deepEqual(trunk.instanceMatrix.array, plain.instanceMatrix.array);
  assert.equal(trunk.customDepthMaterial, sibling.customDepthMaterial);
  assert.equal(plain.userData.placed, undefined);
  const previous = gouache.value;
  try {
    for (const enabled of [false, true, false]) {
      gouache.value = enabled;
      RenderSystem.prototype.applyWorldDetails(root);
      assert.equal(trunk.receiveShadow, gouache.value);
      assert.equal(plain.receiveShadow, false);
      assert.ok(trunk.castShadow);
    }
  } finally {
    gouache.value = previous;
  }
  const view = new WorldVisibility({ root });
  attachOutlines(root, o => o.userData.foliage);
  view.cutOutlines(root);
  const passes = [trunk.material, trunk.customDepthMaterial, trunk.children[0].material];
  for (const [i, lib] of [ShaderLib.toon, ShaderLib.depth, ShaderLib.basic].entries()) {
    const shader = { ...lib, uniforms: {} };
    passes[i].onBeforeCompile(shader, null);
    assert.equal(shader.uniforms.animeRealism, animeRealism);
    assert.equal(shader.uniforms.gouache, gouache);
    const code = shader.vertexShader;
    assert.equal(code.match(/uniform bool animeRealism;/g)?.length, 1);
    assert.ok(code.includes(trunk.userData.placed.pars));
    const shape = code.indexOf("transformed = placed(");
    assert.ok(shape > 0 && shape < code.indexOf(i === 1 ? "#include <project_vertex>" : "reedWorld=vec4"));
  }
  view.dispose();
});

test("gate wear is local and turns with the opening, rotated solids shade only their base", () => {
  const plane = new PlaneGeometry(32, 32, 32, 32);
  const index = (x,z) => (z+16)*33+x+16;
  const apron = (dx,dz) => fieldContact(plane, [], [{ x: 0, z: 0, dx, dz }]);
  const alongZ = apron(0,1), alongX = apron(1,0);
  for (let x=-16; x<=16; x++) for (let z=-16; z<=16; z++) {
    const k = index(x,z), r = index(z,-x);
    assert.equal(alongZ.getZ(k), alongX.getZ(r));
    assert.equal(alongZ.getW(k), alongX.getW(r));
    if (Math.abs(z)>10 || Math.abs(x)>5) assert.equal(alongZ.getW(k), 0);
  }
  assert.equal(alongZ.getW(index(0,2)), 1);
  const wall = { kind: "rampart", x: 0, z: 0, w: 8, d: 2 };
  const base = fieldContact(plane, [wall]);
  const turn = fieldContact(plane, [{ ...wall, rotation: Math.PI/2 }]);
  assert.equal(base.getX(index(4,0)), 1);
  assert.equal(base.getX(index(0,4)), 0);
  assert.equal(turn.getX(index(4,0)), 0);
  assert.equal(turn.getX(index(0,4)), 1);
  assert.equal(turn.getY(index(0,8)), 0);
  assert.deepEqual(base.array, fieldContact(plane, [wall,wall]).array);
  plane.dispose();
});

// The modelled crowns (tools/props/trees.py) decode whole, stand on the
// tree's base and stay low-poly.
test("tree crown variants decode to whole meshes within the triangle budget", () => {
  for (const kind of ["pine", "leaf"]) {
    const variants = treeModelVariants(kind);
    assert.ok(variants.length >= 3);
    for (const geometry of variants) {
      const count = geometry.attributes.position.count, index = geometry.index.array;
      assert.ok(index.every((i) => i < count));
      assert.ok(index.length / 3 <= 200, `${kind}: ${index.length / 3} triangles`);
      for (const name of ["normal"]) assert.equal(geometry.attributes[name].count, count);
      assert.ok(geometry.boundingBox.min.y > 3 && geometry.boundingBox.max.y < 11);
    }
  }
});

// Procedural field crowns: the full card (including its cutout) clears
// the standing player's eye. LOD trimmings may not float above the foot.
test("field crowns keep clear sight under the canopy within the near mesh budget", () => {
  for (const kind of ["oak", "cedar"]) {
    const variants = treeModelVariants(kind);
    assert.equal(variants.length, 3);
    assert.equal(treeModelVariants(kind), variants);
    for (const geometry of variants) {
      const { position, normal, color, uv } = geometry.attributes;
      const count = geometry.index?.count ?? position.count;
      assert.equal(count % 3, 0);
      assert.ok(count / 3 <= 600);
      assert.ok(geometry.boundingBox.min.y >= 2.8 && geometry.boundingBox.max.y <= 13);
      assert.ok(uv.array.every(t => t >= 0 && t <= 1));
      for (const attr of [normal, color, uv]) assert.equal(attr.count, position.count);
      // The overhead cutaway uses the same seed across each leaf spray,
      // including the two separate triangles of a cedar shoot.
      const stride = kind === "oak" ? 4 : 6;
      for (let i = 0; i < color.count; i++) {
        assert.equal(color.getX(i), color.getX(i - i % stride));
        assert.equal(color.getY(i), color.getY(i - i % stride));
      }
      if (kind === "oak") {
        const { card, crownFork } = geometry.attributes;
        assert.equal(card.count, position.count);
        assert.equal(crownFork.count, position.count);
        assert.equal(count, card.count / 4 * 6);
        const tiles = new Set();
        for (let i = 0; i < card.count; i++) {
          const extent = Math.hypot(card.getX(i), card.getY(i));
          assert.ok(extent > 0 && position.getY(i) - extent >= 2.8);
          if (crownFork.getW(i)) {
            assert.ok(crownFork.getY(i) - extent * crownFork.getW(i) >= 2.8199);
            assert.equal(crownFork.getZ(i - i % 4), crownFork.getZ(i));
          }
          assert.equal(position.getX(i - i % 4), position.getX(i));
          if (!(i % 4)) tiles.add(uv.getX(i) + 2 * uv.getY(i));
        }
        assert.equal(tiles.size, 4);
      } else {
        // A solid centre mapped every corner to one white texel. Each
        // cedar triangle now covers a non-degenerate needle cutout.
        for (let i = 0; i < uv.count; i += 3) {
          const area = (uv.getX(i + 1) - uv.getX(i)) * (uv.getY(i + 2) - uv.getY(i)) -
            (uv.getY(i + 1) - uv.getY(i)) * (uv.getX(i + 2) - uv.getX(i));
          assert.ok(Math.abs(area) > 0, "solid cedar facet " + i / 3);
        }
      }
      for (let i = 0; i < normal.count; i++) {
        const n = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
        assert.ok(Math.abs(n - 1) < .01, `${kind} normal ${i}: ${n}`);
      }
    }
    for (const far of [false, true]) {
      const middle = 1.85;
      const trunk = fieldTrunk(middle, kind === "cedar", far);
      assert.ok(trunk.index.count / 3 <= (far ? 12 : 160));
      assert.ok(trunk.attributes.position.count <= (far ? 12 : 110));
      assert.ok(trunk.attributes.normal.array.every(Number.isFinite));
      assert.equal(trunk.attributes.color.count, trunk.attributes.position.count);
      assert.ok(trunk.boundingBox.min.y + middle <= -.25);
      assert.ok(trunk.boundingBox.max.y + middle >= 4.5);
      // Rotate a planar planting slope until each edge is downhill.
      const p = trunk.attributes.position;
      let roots = 0;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + middle;
        if (y >= 0) continue;
        roots++;
        assert.ok(y < -.62 * Math.hypot(p.getX(i), p.getZ(i)), kind + " exposed root");
      }
      assert.ok(roots >= (far ? 6 : 8));
    }
  }
});

test("field blades follow the same periodic light pools on both sides of the origin", () => {
  const values = [];
  for (let i = -420; i < 420; i += 3) {
    const sun = meadowLight(i, 5 - i);
    assert.ok(Number.isFinite(sun) && sun >= 0 && sun <= 1);
    assert.equal(meadowLight(i + 154 * 13, 5 - i), sun);
    values.push(sun);
  }
  assert.ok(Math.max(...values) - Math.min(...values) > .8);
});

test("soil contact follows tree and stone parts even on a clipped non-square grid", () => {
  const plane = new PlaneGeometry(28, 12, 14, 12).rotateX(-Math.PI / 2);
  const wood = { kind: "woods", parts: [[-4, -3, 1], [-14, 6, .86]] };
  const stone = { kind: "stones", parts: [[8, 2, 2], [-4, -3, .6]] };
  const attr = fieldContact(plane, [wood, stone]);
  assert.equal(attr.count, plane.attributes.position.count);
  assert.equal(attr.normalized, true);
  const read = (x, z) => {
    const i = (z + 6) * 15 + (x + 14) / 2;
    return [attr.getX(i), attr.getY(i)];
  };
  assert.deepEqual(read(-4, -3), [1, 1]);
  assert.deepEqual(read(-14, 6), [1, 1]);
  assert.ok(read(-4, -1)[0] > .6);
  assert.equal(read(-4, -1)[1], 0);
  assert.deepEqual(read(8, 2), [0, 1]);
  assert.deepEqual(read(14, 5), [0, 0]);
  assert.deepEqual(attr.array, fieldContact(plane, [stone, wood, wood]).array);
});
