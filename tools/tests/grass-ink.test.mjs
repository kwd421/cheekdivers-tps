import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { createCanvas, Path2D } from "@napi-rs/canvas";
import { attachOutlines } from "../../dist/js/engine/render/actors/outline.js";
import { GrassBend } from "../../dist/js/engine/render/grass-bend.js";
import { applyGrassInk } from "../../dist/js/engine/render/grass-ink.js";
import { cloudField } from "../../dist/js/engine/render/cloud-field.js";
import { registerSurfaceTextures } from "../../dist/js/engine/world/surface-slots.js";
import { addGroundCover, animateGroundCover } from "../../dist/js/view/world/ground-cover.js";
import { SPROUT_TURN } from "../../dist/js/view/world/meadow-blades.js";
import { groundPaint, meadowCover } from "../../dist/js/view/world/ground-paint.js";
import { MEADOW_LIGHT, MEADOW_PAINT } from "../../dist/js/view/world/gouache.js";
import { animeRealism, gouache } from "../../dist/js/engine/core/scene-look.js";
import { RenderSystem } from "../../dist/js/view/core/renderer.js";

test("blast fronts yield to wheels and the local player, then release the same grass slots", async (t) => {
  const previous = globalThis.document;
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  globalThis.document = { createElement: () => createCanvas(64, 64) };
  const { PuffBlastFX } = await import("../../dist/js/view/combat/puff-blast-fx.js");
  const root = new THREE.Group(), bend = new GrassBend(root), at = root.position;
  const fx = Object.create(PuffBlastFX.prototype);
  fx.blasts = [1, 2, 3, 4].map(x => ({ at: new THREE.Vector3(x, 0, 0), age: .18, weight: 1, reach: 8, yield: 0 }));
  fx.blasts[3].only = "air";
  const enemies = [5, 6, 7, 8].map(x => ({ alive: true, root: { position: new THREE.Vector3(x, 0, 0) } }));
  const tyreMarks = { bendGrass(b) { b.press(at, at, 1); b.press(at, at, 1); } };
  const raid = { player: { root }, tyreMarks, ai: { enemies }, combat: { grenades: { view: { fx } } } };
  const { grassActorCount, grassHeads, grassTails } = bend.uniforms;
  animateGroundCover(root, raid, 1 / 60);
  assert.equal(grassActorCount.value, 6);
  assert.deepEqual(grassHeads.value.map(h => Math.sign(h.w)), [1, 1, -1, -1, 0, 0]);
  assert.deepEqual(grassHeads.value.slice(2, 5).map(h => h.x), [3, 2, 0]);
  assert.ok(Math.abs(grassTails.value[2].x - 7.2) < .001);
  for (const blast of fx.blasts) blast.age = .75;
  animateGroundCover(root, raid, 1 / 60);
  assert.equal(grassActorCount.value, 6);
  assert.ok(grassHeads.value.every(h => h.w >= 0));
});

test("the field style hides only the scenery hulls, including after changing back", () => {
  const root = new THREE.Group(), render = Object.create(RenderSystem.prototype);
  const trunk = new THREE.InstancedMesh(blade(), new THREE.MeshBasicMaterial(), 2);
  const wall = new THREE.BatchedMesh(1, 3, 3, new THREE.MeshBasicMaterial());
  const actor = new THREE.Mesh(), crowd = trunk.clone();
  root.add(trunk, wall, actor, crowd);
  for (const mesh of root.children) mesh.userData.outline = true;
  crowd.userData.liveInstanceBatch = true;
  const saved = animeRealism.value, painted = gouache.value;
  try {
    for (const style of ["anime", "classic", "gouache", "classic"]) {
      animeRealism.value = style === "anime";
      gouache.value = style === "gouache";
      render.applyWorldDetails(root);
      assert.deepEqual(root.children.map(mesh => mesh.visible), [style === "classic", style === "classic", true, true]);
    }
  } finally { animeRealism.value = saved; gouache.value = painted; }
});

function blade() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-.1, 0, 0, .1, 0, 0, 0, .4, 0], 3));
  geometry.computeVertexNormals();
  return geometry;
}

test("grass ink uses the same tint as the world hull and keeps the bend hook", () => {
  const geometry = blade();
  geometry.setAttribute("color", new THREE.Float32BufferAttribute([.2, .4, .1, .2, .4, .1, .3, .5, .2], 3));
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const twinSource = new THREE.Mesh(geometry, material);
  twinSource.castShadow = true;
  attachOutlines(twinSource);

  const bend = new GrassBend(new THREE.Group());
  bend.apply(material);
  const bendKey = material.customProgramCacheKey();
  applyGrassInk(material, geometry);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);

  const edges = geometry.getAttribute("grassBladeEdges");
  assert.deepEqual([0, 1, 2].map(i => [edges.getX(i), edges.getY(i)]), [[1, 0], [0, 1], [0, 0]]);
  assert.ok(shader.uniforms.grassInkColor.value.equals(twinSource.children[0].material.color));
  assert.equal(shader.uniforms.grassActorCount, bend.uniforms.grassActorCount);
  assert.match(shader.vertexShader, /transformed\.y \*= .*lean/);
  assert.match(shader.vertexShader, /mvPosition\.z/);
  assert.ok(shader.fragmentShader.indexOf("mix(gl_FragColor.rgb, grassInkColor") <
    shader.fragmentShader.indexOf("#include <tonemapping_fragment>"));
  assert.notEqual(material.customProgramCacheKey(), bendKey);
});

test("the coastal grass material can use ink without bend attributes or uniforms", () => {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  applyGrassInk(material, blade());
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.grassInkColor.value.isColor);
  assert.doesNotMatch(shader.vertexShader, /grassBladeRoot|grassActorCount/);
});

function compileMeadow(material) {
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
  const previous = globalThis.document, path = globalThis.Path2D;
  try {
    globalThis.document = { createElement: () => createCanvas(1, 1) };
    globalThis.Path2D = Path2D;
    material.onBeforeCompile(shader);
    return shader;
  } finally {
    if (path === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = path;
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

function checkMeadowLight(shader) {
  const f = shader.fragmentShader;
  assert.ok(f.includes(MEADOW_LIGHT));
  // A later fill light cannot put a sunlit streak back under the tree.
  const clouds = f.indexOf("niloShadow *= cloudShade();");
  const sun = f.indexOf("toonSunVisibility = niloShadow;");
  assert.ok(clouds > 0 && sun > clouds);
  assert.match(f.slice(clouds,sun), /UNROLLED_LOOP_INDEX == 0/);
  assert.doesNotMatch(MEADOW_LIGHT, /getShadow\(|texture(2D|Lod)?\(/);
  const output = f.indexOf("vec3 outgoingLight =");
  const paint = f.indexOf(MEADOW_LIGHT);
  assert.ok(output >= 0 && output < paint && paint < f.indexOf("#include <opaque_fragment>"));
}

test("meadow shade follows the planted grid without locking terrain detail or touching gate marks", () => {
  const grid = new THREE.PlaneGeometry(6, 4, 6, 2).rotateX(-Math.PI / 2);
  const texture = new THREE.Texture();
  const mesh = new THREE.Mesh(grid, new THREE.MeshToonMaterial({ map: texture }));
  const tiles = ["rock", "bank", "yard", "trail"];
  let shader;
  registerSurfaceTextures(new Map([...tiles, "field_relief"].map(tile => [tile, { texture }])));
  try {
    groundPaint(mesh, { step: 1, tiles, cells: "24." }, 6, 4, 0, {
      rock: tiles[0], bank: tiles[1], yard: tiles[2], trail: tiles[3], palette: {},
      gates: [{ x: 0, z: 0, dx: 0, dz: 1 }],
    });
    shader = compileMeadow(mesh.material);
  } finally {
    registerSurfaceTextures(new Map());
  }
  assert.equal(shader.uniforms.gouache, gouache);
  assert.equal(shader.uniforms.groundNoise.value, cloudField().texture);
  assert.ok(shader.fragmentShader.includes(MEADOW_PAINT));
  checkMeadowLight(shader);
  const { fieldGrass, fieldContact } = grid.attributes;
  const gate = fieldContact.array.slice();
  const tuft = { x: -1.5, z: 1, scale: 1 };
  meadowCover(grid, [tuft, { x: 4, z: 0, scale: 1 }]);
  assert.ok(fieldGrass.normalized && fieldGrass.array instanceof Uint8Array);
  const occupied = Array.from(fieldGrass.array.keys()).filter(i => fieldGrass.array[i]);
  assert.deepEqual(occupied, [8, 9, 15, 16], "only the four corners below the tuft");
  assert.ok(occupied.every(i => fieldGrass.getX(i) === fieldGrass.getX(8)));
  meadowCover(grid, Array(20).fill(tuft));
  assert.equal(fieldGrass.getX(8), 1, "dense clumps saturate instead of wrapping");
  assert.deepEqual(fieldContact.array, gate);
  assert.equal(mesh.userData.gridDetailMask, "fieldContact");
});

test("short turf avoids roads, masked floors and steps without moving existing growth", () => {
  const width = 48, depth = 48;
  const growth = { paint: { step: 1, tiles: [], cells: new Uint8Array(width * depth) }, surfaces: {}, blocks: [] };
  const floor = (x, z) => .025 * x + (z < 6 ? 0 : 1);
  function field(distanceDetail) {
    const root = new THREE.Group();
    addGroundCover({ root, width, depth, height: floor, mapDocument: { terrain: { seed: 3 } },
      paths: [{ w: 2, p: [[0, -24], [0, 24]] }], clearings: [], buildings: [],
      groundCoverHoles: [{ at: (x, z) => z < -7 }] }, () => 1e9,
    { allSides: true, distanceDetail, moisture: () => .8, growth });
    return root.children;
  }
  const original = field(false), layered = field(true);
  assert.equal(layered.length, original.length + 1);
  original.forEach((mesh, i) => {
    assert.deepEqual(layered[i].instanceMatrix.array, mesh.instanceMatrix.array);
    assert.deepEqual(layered[i].instanceColor.array, mesh.instanceColor.array);
  });
  const [turf] = layered.at(-1).children, m = new THREE.Matrix4(), p = new THREE.Vector3();
  const roots = turf.geometry.attributes.grassBladeRoot;
  assert.ok(turf.count > 0);
  for (let i = 0; i < turf.count; i++) {
    turf.getMatrixAt(i, m);
    for (let j = 0; j < roots.count; j += 6) {
      p.set(roots.getX(j), 0, roots.getY(j)).applyMatrix4(m);
      assert.ok(Math.abs(p.x) >= 1.25 && p.z >= -7);
      assert.ok(Math.abs(floor(p.x, p.z) - p.y) < .061);
    }
  }
});

test("distant field grass, leaves and flowers collapse to a point on a slope", () => {
  const root = new THREE.Group(), width = 48, depth = 48;
  const growth = { paint: { step: 1, tiles: [], cells: new Uint8Array(width * depth) }, surfaces: {},
    blocks: [{ kind: "woods", parts: [[4, 7, 1], [2, 3, 1]] }] };
  addGroundCover({ root, width, depth, paths: [], clearings: [], buildings: [],
    mapDocument: { terrain: { seed: 3 } }, height: (x, z) => .2 * x - .1 * z }, () => 1e9,
    { allSides: true, distanceDetail: true, moisture: () => .8, growth });
  assert.equal(root.children.length, 4);
  const short = root.children[3], [turf] = short.children;
  assert.ok(turf.isInstancedMesh && turf.userData.grass);
  assert.equal(turf.material, root.children[0].material);
  assert.equal(turf.geometry.attributes.position.count, 16 * 3);
  const before = animeRealism.value, painted = gouache.value;
  try {
    GrassBend.forRoot(root).setEnabled(false);
    for (const style of ["anime", "gouache", "classic"]) {
      animeRealism.value = style === "anime";
      gouache.value = style === "gouache";
      animateGroundCover(root, null, 0);
      assert.equal(short.visible, style !== "classic");
    }
  } finally {
    animeRealism.value = before;
    gouache.value = painted;
  }
  const shader = compileMeadow(root.children[0].material);
  assert.ok(shader.vertexShader.includes(`float angle = ${SPROUT_TURN} * (grassSpray.z - 1.)`));
  assert.equal(shader.uniforms.animeRealism, animeRealism);
  assert.equal(shader.uniforms.gouache, gouache);
  assert.equal(shader.uniforms.meadowNoise.value, cloudField().texture);
  assert.ok(shader.vertexShader.includes(MEADOW_PAINT));
  checkMeadowLight(shader);
  assert.match(shader.vertexShader, /cross\(instanceMatrix\[2\].xyz,instanceMatrix\[0\].xyz\)/);
  const sheet = shader.uniforms.meadowSheet.value;
  assert.ok(sheet.userData.shared && sheet.generateMipmaps);
  assert.equal(sheet.colorSpace, THREE.NoColorSpace);
  const { image } = sheet, context = image.getContext("2d");
  assert.equal(image.width, 14 * image.height);
  for (let i = 0; i < 14; i++) {
    const pixels = context.getImageData(i*image.height, 0, image.height, image.height).data;
    let petals = 0, leaves = 0, holes = 0, pollen = 0;
    const cover = [0, 0, 0, 0]; // horizontal bands from tip to root
    for (let j = 0; j < pixels.length; j += 4) {
      if (pixels[j+3] < 97) holes++;
      else if (pixels[j+2] > 127) pollen++;
      else if (pixels[j+1] > 127) petals++;
      else {
        cover[Math.floor(4*j/pixels.length)]++;
        leaves++;
      }
    }
    if (i < 2) {
      assert.ok(cover[3] > 1.2 * cover[2] && cover[0] < .25 * cover[1], "rooted, tapered blades");
      const coverage = leaves / (image.height ** 2);
      assert.ok(coverage > .24 && coverage < .35, "preserve gaps between blades at the alpha cutoff");
    }
    if (i >= 6 && i < 12) {
      assert.ok(cover[0] < .25 * cover[1] && cover[1] < cover[2], "long, distinct tips");
      assert.ok(cover[2] > cover[3], "irregular heels break up the straight base");
      assert.ok(leaves > .26 * image.height ** 2 && holes > .46 * image.height ** 2);
      if (i >= 8) assert.ok(i >= 10 ? petals < 55 : petals > 72, "small seeds and larger wildflowers");
    }
    if (i >= 12) assert.ok(cover[1] > cover[0] && cover[2] > cover[3], "rounded leaf clusters");
    const blooms = (i >= 2 && i < 6) || (i >= 8 && i < 12);
    assert.ok(holes > 0);
    assert.equal(leaves > 0, i < 4 || i >= 6);
    assert.equal(petals > 0, blooms);
    assert.equal(pollen > 0, blooms);
  }
  const reshape = shader.vertexShader.indexOf("transformed.y = grassSpray.y");
  assert.ok(reshape >= 0 && reshape < shader.vertexShader.indexOf("grassActorCount > 0"));
  const wind = shader.vertexShader.indexOf("grassWind = grassFront(");
  const paint = shader.vertexShader.indexOf("if (animeRealism || gouache)");
  assert.ok(paint >= 0 && paint < wind && wind < reshape);
  assert.ok(shader.vertexShader.indexOf("vec3 grassWind = vec3(") >= 0);
  assert.match(shader.vertexShader, /if \(grassWind.z < 0\.\)/);
  assert.equal(shader.uniforms.grassTime, GrassBend.forRoot(root).uniforms.grassTime);
  assert.ok(shader.vertexShader.indexOf("grassWind.xy * max(transformed.y") >
    shader.vertexShader.indexOf("grassActorCount > 0"));
  // The lens can dip below the petals in either style. The shared fold
  // must run after the optional meadow reshape, even with contacts off.
  assert.match(shader.vertexShader, /growth = smoothstep\(1\.25, 2\.72, rangeToEye\) - smoothstep\(44\.0, 72\.0, rangeToEye\)/);
  assert.match(shader.vertexShader, /transformed\.xz = mix\(grassBladeRoot, transformed\.xz, growth\)/);
  assert.match(shader.vertexShader, /transformed\.y \*= growth/);
  for (const mesh of [...root.children.slice(0, 3), turf]) {
    const { grassBladeRoot: anchors, grassSpray } = mesh.geometry.attributes;
    assert.equal(grassSpray.count, anchors.count);
    if (mesh === root.children[0] || mesh === turf) {
      assert.equal(anchors.count, 16 * 3);
      for (let i = 0; i < anchors.count; i += 6) {
        // Both halves of a spray share their planted anchor. Every detail
        // level retains two triangles per spray and four per fan.
        const positions = new Set();
        for (let j = i; j < i + 6; j++) {
          assert.equal(anchors.getX(i), anchors.getX(j));
          assert.equal(anchors.getY(i), anchors.getY(j));
          assert.equal(Math.abs(grassSpray.getW(j)), mesh === turf ? 3 : i % 12 ? 2 : 1);
          positions.add(grassSpray.getW(j) + "," + Math.sign(grassSpray.getY(j)));
        }
        assert.equal(positions.size, 4);
      }
    } else {
      let sectors = 0, stems = 0, leaves = 0;
      for (let i = 0; i < anchors.count; i += 3) {
        if (grassSpray.getW(i) === 0) {
          if (grassSpray.getZ(i) > 0) {
            // All four faces of a painted leaf meet at the same UV centre.
            const centre = [i, i + 1, i + 2].filter(j =>
              grassSpray.getX(j) === 0 && grassSpray.getY(j) === 0);
            assert.equal(centre.length, 1);
            const j = centre[0], p = mesh.geometry.attributes.position;
            const angle = SPROUT_TURN * (grassSpray.getZ(j) - 1);
            const dot = p.getX(j) * Math.cos(angle) + p.getZ(j) * Math.sin(angle);
            assert.ok(dot > 0 && Math.abs(dot - Math.hypot(p.getX(j), p.getZ(j))) < 1e-6);
            leaves++;
          }
          continue;
        }
        if (grassSpray.getW(i) < 0) { stems++; continue; }
        // Each daisy fan meets one stem and closes at a unit radius.
        const stem = i - 12 - sectors % 12 * 3;
        assert.equal(grassSpray.getX(i), 0);
        assert.equal(grassSpray.getY(i), 0);
        const height = grassSpray.getZ(i);
        assert.equal(height, mesh.geometry.attributes.position.getY(stem + 2));
        for (const top of [2,5,8,11]) assert.equal(grassSpray.getY(stem + top), height);
        assert.ok(grassSpray.getX(stem + 2) < grassSpray.getX(stem + 5));
        assert.ok(grassSpray.getZ(stem + 8) < grassSpray.getZ(stem + 11));
        assert.ok(grassSpray.getW(i) > 0 && grassSpray.getW(i) < 1);
        for (const j of [i+1,i+2]) {
          assert.ok(Math.abs(Math.hypot(grassSpray.getX(j), grassSpray.getY(j)) - 1) < .00001);
          assert.equal(anchors.getX(j), anchors.getX(stem));
          assert.equal(anchors.getY(j), anchors.getY(stem));
        }
        sectors++;
      }
      assert.equal(sectors, mesh === root.children[2] ? 5 * 12 : 0);
      assert.equal(stems, mesh === root.children[2] ? 5 * 4 : 0);
      assert.equal(leaves, mesh === root.children[1] ? 7 * 4 : 0);
    }
    for (let i = 0; i < anchors.count; i += 3) {
      for (const j of [i + 1, i + 2]) {
        assert.equal(anchors.getX(i), anchors.getX(j));
        assert.equal(anchors.getY(i), anchors.getY(j));
      }
    }
  }
});
